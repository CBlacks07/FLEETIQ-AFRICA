import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, journaliser, notifier, notifierGestionnaire, telephone, texte, Valider } from './commun.js';

const CHAMPS = { nom: 'nom', telephone: 'numéro de téléphone', adresse: 'adresse' } as const;
type Champ = keyof typeof CHAMPS;

const demande = z.discriminatedUnion('champ', [
  z.object({ champ: z.literal('nom'), valeur: z.string().trim().min(3, 'Nom trop court').max(120), motif: texte.optional() }),
  z.object({ champ: z.literal('telephone'), valeur: telephone, motif: texte.optional() }),
  z.object({ champ: z.literal('adresse'), valeur: z.string().trim().min(3, 'Adresse trop courte').max(300), motif: texte.optional() }),
]);
const refus = z.object({ reponse: texte });
const filtre = z.object({ statut: z.enum(['en_attente', 'traitees']).default('en_attente') });

// La table où se trouve l'adresse dépend du rôle
const TABLE = { investisseur: 'investisseur', conducteur: 'conducteur' } as const;

async function valeurActuelle(q: Requeteur, utilisateur: string, champ: Champ) {
  const { rows: [u] } = await q.query(
    `SELECT u.nom, u.telephone, COALESCE(i.adresse, c.adresse) AS adresse
     FROM utilisateur u LEFT JOIN investisseur i ON i.id = u.id LEFT JOIN conducteur c ON c.id = u.id WHERE u.id = $1`, [utilisateur]);
  return (u?.[champ] ?? null) as string | null;
}

const LISTE = `SELECT d.id, d.champ, d.ancienne, d.valeur, d.motif, d.statut, d.reponse, d.cree_le AS date, d.traite_le AS "traiteLe"`;

@Controller()
export class ProfilController {
  constructor(private readonly bd: Bd) {}

  // Ce que la personne voit d'elle-même. Les autres informations se changent avec le gestionnaire
  @Roles('investisseur', 'conducteur') @Get('profil')
  profil(@Moi() s: Session) {
    return this.bd.lire(async (q) => {
      const { rows: [u] } = await q.query(
        `SELECT u.nom, u.telephone, u.email,
                i.adresse AS i_adresse, i.mode_reversement AS "modeReversement", json_build_object('yas', i.compte_yas, 'flooz', i.compte_flooz, 'banque', i.compte_banque) AS comptes,
                i.banque, i.titulaire, i.frequence,
                c.adresse AS c_adresse, c.piece_identite AS "pieceIdentite", c.permis, c.yas, c.flooz,
                c.garant_nom AS "garantNom", c.garant_telephone AS "garantTelephone"
         FROM utilisateur u LEFT JOIN investisseur i ON i.id = u.id LEFT JOIN conducteur c ON c.id = u.id WHERE u.id = $1`, [s.id]);
      const { i_adresse, c_adresse, ...reste } = u;
      const { rows: demandes } = await q.query(`${LISTE} FROM demande_profil d WHERE d.utilisateur = $1 ORDER BY d.cree_le DESC LIMIT 20`, [s.id]);
      return { role: s.role, ...reste, adresse: i_adresse ?? c_adresse ?? null, demandes };
    });
  }

  @Roles('investisseur', 'conducteur') @Post('profil/demandes')
  demander(@Moi() s: Session, @Body(new Valider(demande)) b: z.infer<typeof demande>) {
    return this.bd.tx(async (q) => {
      const ancienne = await valeurActuelle(q, s.id, b.champ);
      if (ancienne === b.valeur) throw new BadRequestException(`C’est déjà votre ${CHAMPS[b.champ]}.`);
      if (b.champ === 'telephone') {
        const { rowCount } = await q.query('SELECT 1 FROM utilisateur WHERE telephone = $1', [b.valeur]);
        if (rowCount) throw new ConflictException('Ce numéro de téléphone a déjà un compte');
      }
      const { rows: [d] } = await q.query(
        'INSERT INTO demande_profil (utilisateur, champ, ancienne, valeur, motif) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [s.id, b.champ, ancienne, b.valeur, b.motif ?? null]);
      await notifierGestionnaire(q, 'Demande de modification', `${s.nom} demande à changer son ${CHAMPS[b.champ]}.`);
      await journaliser(q, s.id, 'profil_demande', { [s.role]: s.id, details: { champ: b.champ } });
      return { id: d.id as string };
    });
  }

  @Roles('investisseur', 'conducteur') @Post('profil/demandes/:id/annuler') @HttpCode(204)
  async annuler(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    const { rowCount } = await this.bd.pool.query(
      "UPDATE demande_profil SET statut = 'annulee', traite_le = now(), traite_par = $2 WHERE id = $1 AND utilisateur = $2 AND statut = 'en_attente'", [id, s.id]);
    if (!rowCount) throw new NotFoundException('Demande introuvable ou déjà traitée');
  }

  @Roles('gestionnaire') @Get('demandes-profil')
  liste(@Query(new Valider(filtre)) f: z.infer<typeof filtre>) {
    return this.bd.lire(async (q) => (await q.query(
      `${LISTE}, u.id AS utilisateur, u.nom, u.role, t.nom AS "traitePar"
       FROM demande_profil d JOIN utilisateur u ON u.id = d.utilisateur LEFT JOIN utilisateur t ON t.id = d.traite_par
       WHERE ${f.statut === 'en_attente' ? "d.statut = 'en_attente'" : "d.statut <> 'en_attente'"}
       ORDER BY d.cree_le ${f.statut === 'en_attente' ? 'ASC' : 'DESC'} LIMIT 200`)).rows);
  }

  // Accepter fait le changement tout de suite
  @Roles('gestionnaire') @Post('demandes-profil/:id/accepter') @HttpCode(204)
  accepter(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    return this.bd.tx(async (q) => {
      const d = await this.enAttente(q, id);
      if (d.champ === 'nom') await q.query('UPDATE utilisateur SET nom = $2 WHERE id = $1', [d.utilisateur, d.valeur]);
      else if (d.champ === 'telephone') {
        await q.query('UPDATE utilisateur SET telephone = $2 WHERE id = $1', [d.utilisateur, d.valeur]);
        // Nouveau numéro : les téléphones devront refaire un code SMS sur ce numéro
        await q.query('UPDATE appareil SET retire_le = now() WHERE utilisateur = $1 AND retire_le IS NULL', [d.utilisateur]);
      }
      else await q.query(`UPDATE ${TABLE[d.role as keyof typeof TABLE]} SET adresse = $2 WHERE id = $1`, [d.utilisateur, d.valeur]);
      await q.query("UPDATE demande_profil SET statut = 'acceptee', traite_le = now(), traite_par = $2 WHERE id = $1", [id, s.id]);
      await notifier(q, d.utilisateur, 'Modification acceptée', `Votre ${CHAMPS[d.champ as Champ]} est maintenant : ${d.valeur}.`, { sms: true });
      await journaliser(q, s.id, 'profil_modifie', { [d.role]: d.utilisateur, details: { champ: d.champ, avant: d.ancienne, apres: d.valeur } });
    });
  }

  @Roles('gestionnaire') @Post('demandes-profil/:id/refuser') @HttpCode(204)
  refuser(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(refus)) b: z.infer<typeof refus>) {
    return this.bd.tx(async (q) => {
      const d = await this.enAttente(q, id);
      await q.query("UPDATE demande_profil SET statut = 'refusee', reponse = $3, traite_le = now(), traite_par = $2 WHERE id = $1", [id, s.id, b.reponse]);
      await notifier(q, d.utilisateur, 'Modification refusée', `Votre demande de changement de ${CHAMPS[d.champ as Champ]} est refusée : ${b.reponse}`, { sms: true });
      await journaliser(q, s.id, 'profil_refuse', { [d.role]: d.utilisateur, details: { champ: d.champ } });
    });
  }

  // La demande, verrouillée pour que deux clics ne la traitent pas deux fois
  private async enAttente(q: Requeteur, id: string) {
    const { rows: [d] } = await q.query(
      `SELECT d.utilisateur, d.champ, d.ancienne, d.valeur, d.statut, u.role FROM demande_profil d JOIN utilisateur u ON u.id = d.utilisateur
       WHERE d.id = $1 FOR UPDATE OF d`, [id]);
    if (!d) throw new NotFoundException('Demande introuvable');
    if (d.statut !== 'en_attente') throw new ConflictException('Cette demande est déjà traitée');
    return d as { utilisateur: string; champ: Champ; ancienne: string | null; valeur: string; role: 'investisseur' | 'conducteur' };
  }
}
