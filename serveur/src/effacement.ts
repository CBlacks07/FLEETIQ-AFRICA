import { Body, ConflictException, Controller, Get, HttpCode, Logger, NotFoundException, Param, Post } from '@nestjs/common';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { fcfa, Identifiant, journaliser, notifier, notifierGestionnaire, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, chargerReversements, compteInvestisseur, estEnCours } from './etats.js';
import { DANS_LA_BASE, DOSSIER } from './fichiers.js';
import { Sms } from './sms.js';

// Effacement des données personnelles sur demande. La personne devient anonyme ;
// l'argent, les contrats signés et le journal restent, comme la loi l'exige pour la comptabilité.
// Tout le travail est fait par la fonction effacer_personne de la base (migration 022)

// Ce qui empêche d'effacer maintenant, en clair ; null si rien
export async function blocage(q: Requeteur, id: string): Promise<string | null> {
  const { rows: [u] } = await q.query('SELECT role FROM utilisateur WHERE id = $1', [id]);
  if (!u) throw new NotFoundException('Personne introuvable');
  if (u.role !== 'conducteur' && u.role !== 'investisseur') return 'Seuls les comptes de conducteur ou d’investisseur peuvent être effacés.';
  const maintenant = horloge.maintenant();
  if (u.role === 'conducteur') {
    const contrats = (await chargerMotos(q, {}, maintenant)).flatMap((m) => m.contrats).filter((c) => c.conducteur.id === id);
    if (contrats.some((c) => estEnCours(c.statut))) return 'Son contrat est en cours : il doit être soldé, résilié ou repris par un autre conducteur avant.';
    const du = contrats.reduce((s, c) => s + c.etat.montantDu, 0);
    if (du > 0) return `Il doit encore ${fcfa(du)} : réglez ou annulez cette somme avant.`;
    return null;
  }
  const motos = await chargerMotos(q, { investisseur: id }, maintenant);
  if (motos.some((m) => m.statut !== 'cedee')) return 'Ses motos sont encore exploitées : on garde ses coordonnées tant qu’on lui doit des reversements.';
  const { aReverser } = compteInvestisseur(motos, await chargerReversements(q, id));
  if (aReverser !== 0) return `Il reste ${fcfa(aReverser)} à régler avec lui avant.`;
  return null;
}

const demande = z.object({ motif: texte.optional() });
const confirmation = z.object({ confirmation: z.literal('EFFACER', 'Écrivez EFFACER en majuscules pour confirmer.') });
const refus = z.object({ reponse: texte });

// Côté conducteur, candidat et investisseur
@Controller('effacement')
@Roles('conducteur', 'investisseur')
export class EffacementPersonneController {
  constructor(private readonly bd: Bd) {}

  @Get()
  async maDemande(@Moi() s: Session) {
    const { rows: [d] } = await this.bd.pool.query(
      `SELECT statut, reponse, cree_le AS "creeLe", traite_le AS "traiteLe" FROM demande_effacement
       WHERE utilisateur = $1 ORDER BY cree_le DESC LIMIT 1`, [s.id]);
    return { demande: d ?? null };
  }

  @Post() @HttpCode(204)
  async demander(@Moi() s: Session, @Body(new Valider(demande)) b: z.infer<typeof demande>) {
    await this.bd.tx(async (q) => {
      const { rows: [deja] } = await q.query("SELECT 1 FROM demande_effacement WHERE utilisateur = $1 AND statut = 'en_attente'", [s.id]);
      if (deja) throw new ConflictException('Votre demande est déjà envoyée. Le gestionnaire vous répondra.');
      await q.query('INSERT INTO demande_effacement (utilisateur, motif) VALUES ($1, $2)', [s.id, b.motif ?? null]);
      await journaliser(q, s.id, 'effacement_demande', { [s.role === 'conducteur' ? 'conducteur' : 'investisseur']: s.id });
      await notifierGestionnaire(q, 'Demande d’effacement', `${s.nom} demande l’effacement de ses données personnelles.`, { sms: true });
    });
  }
}

// Côté gestionnaire
@Controller()
@Roles('gestionnaire')
export class EffacementController {
  private readonly log = new Logger('Effacement');
  constructor(private readonly bd: Bd, private readonly sms: Sms) {}

  @Get('effacements')
  lister() {
    return this.bd.lire(async (q) => {
      const { rows } = await q.query(
        `SELECT d.id, d.motif, d.cree_le AS "creeLe", u.id AS personne, u.nom, u.role, u.telephone
         FROM demande_effacement d JOIN utilisateur u ON u.id = d.utilisateur WHERE d.statut = 'en_attente' ORDER BY d.cree_le`);
      return Promise.all(rows.map(async (r) => ({
        id: r.id, motif: r.motif, creeLe: r.creeLe, blocage: await blocage(q, r.personne),
        personne: { id: r.personne, nom: r.nom, role: r.role, telephone: r.telephone },
      })));
    });
  }

  @Get('utilisateurs/:id/effacement')
  etat(@Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => ({ blocage: await blocage(q, id) }));
  }

  @Post('utilisateurs/:id/effacer') @HttpCode(204)
  async effacer(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(confirmation)) _b: z.infer<typeof confirmation>) {
    const { telephone, fichiers } = await this.bd.tx(async (q) => {
      const { rows: [u] } = await q.query('SELECT role, telephone, actif FROM utilisateur WHERE id = $1 FOR UPDATE', [id]);
      if (!u) throw new NotFoundException('Personne introuvable');
      const raison = await blocage(q, id);
      if (raison) throw new ConflictException(raison);
      const { rows: [r] } = await q.query('SELECT effacer_personne($1) AS fichiers', [id]);
      await q.query("UPDATE demande_effacement SET statut = 'faite', traite_le = now(), traite_par = $2 WHERE utilisateur = $1 AND statut = 'en_attente'", [id, s.id]);
      // Le journal garde la trace de l'effacement, sans rien de personnel
      await journaliser(q, s.id, 'donnees_effacees', { [u.role === 'conducteur' ? 'conducteur' : 'investisseur']: id, details: { role: u.role } });
      return { telephone: u.telephone as string, fichiers: r.fichiers as string[] };
    });
    // Les photos des pièces rangées sur le disque
    if (!DANS_LA_BASE) await Promise.all(fichiers.map((f) => unlink(join(DOSSIER, f)).catch(() => {})));
    // Dernier message, sur l'ancien numéro : après, on ne le connaît plus
    await this.sms.envoyer(telephone, 'Fleetiq Africa : vos données personnelles ont été effacées comme demandé. Les paiements et contrats restent gardés, comme la loi l\'exige.')
      .catch((e: Error) => this.log.warn(`SMS de fin non envoyé : ${e.message}`));
  }

  @Post('effacements/:id/refuser') @HttpCode(204)
  async refuser(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(refus)) b: z.infer<typeof refus>) {
    await this.bd.tx(async (q) => {
      const { rows: [d] } = await q.query("SELECT utilisateur FROM demande_effacement WHERE id = $1 AND statut = 'en_attente' FOR UPDATE", [id]);
      if (!d) throw new NotFoundException('Demande introuvable ou déjà traitée');
      await q.query("UPDATE demande_effacement SET statut = 'refusee', reponse = $2, traite_le = now(), traite_par = $3 WHERE id = $1", [id, b.reponse, s.id]);
      await journaliser(q, s.id, 'effacement_refuse', { details: { reponse: b.reponse } });
      await notifier(q, d.utilisateur, 'Demande d’effacement', `Vos données ne peuvent pas encore être effacées : ${b.reponse}`, { sms: true });
    });
  }
}
