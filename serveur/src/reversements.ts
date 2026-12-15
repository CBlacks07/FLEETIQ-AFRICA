import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, StreamableFile,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { verifierReversement } from 'moteur-tricycles';
import { z } from 'zod';
import { Moi, Roles, TOUS, type Session } from './auth.js';
import { Bd } from './bd.js';
import { ecrire } from './messages.js';
import { fcfa, Identifiant, instant, journaliser, montantOuTexte, notifier, notifierGestionnaire, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, chargerReversements, compteInvestisseur } from './etats.js';
import { avecFichier, lireFichier, UN_FICHIER } from './fichiers.js';

const nouveau = z.object({
  investisseur: z.uuid(),
  montant: montantOuTexte,
  date: instant.optional(),
  mode: z.enum(['yas', 'flooz', 'banque']),
  reference: texte,
});
const avecMotif = z.object({ motif: texte });
const signalement = z.object({ message: texte });
const reponse = z.object({ reponse: texte });

@Controller()
export class ReversementsController {
  constructor(private readonly bd: Bd) {}

  @Roles('gestionnaire') @Post('reversements')
  @UseInterceptors(FileInterceptor('preuve', UN_FICHIER))
  async creer(
    @Moi() s: Session, @Body(new Valider(nouveau)) b: z.infer<typeof nouveau>, @UploadedFile() preuve?: Express.Multer.File,
  ) {
    if (!preuve) throw new BadRequestException('La preuve du reversement est obligatoire');
    const maintenant = horloge.maintenant();
    const date = b.date ?? maintenant;
    if (date > maintenant) throw new BadRequestException('La date est dans le futur');

    return avecFichier(preuve, (enregistrer) => this.bd.tx(async (q) => {
      const { rows: [i] } = await q.query(
        'SELECT compte_yas AS yas, compte_flooz AS flooz, compte_banque AS banque FROM investisseur WHERE id = $1 FOR UPDATE', [b.investisseur]);
      if (!i) throw new NotFoundException('Investisseur introuvable');
      // On n'envoie que sur un compte connu de l'investisseur
      const destination = (i as Record<string, string | null>)[b.mode] ?? null;
      if (!destination) throw new BadRequestException('Cet investisseur n’a pas de compte pour ce mode. Ajoutez-le d’abord sur sa fiche.');
      const compte = compteInvestisseur(
        await chargerMotos(q, { investisseur: b.investisseur }, maintenant), await chargerReversements(q, b.investisseur));
      try {
        verifierReversement(compte.aReverser, { id: '', date, montant: b.montant, reference: b.reference, preuve: 'jointe' });
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
      const fichier = await enregistrer(q);
      const { rows: [r] } = await q.query(
        `INSERT INTO reversement (investisseur, date, montant, mode, reference, preuve, saisi_par)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [b.investisseur, date, b.montant, b.mode, b.reference, fichier, s.id]);
      await journaliser(q, s.id, 'reversement_confirme', {
        investisseur: b.investisseur, details: { reversement: r.id, montant: b.montant, mode: b.mode, compte: destination, reference: b.reference },
      });
      const { rows: [u] } = await q.query('SELECT nom FROM utilisateur WHERE id = $1', [b.investisseur]);
      await notifier(q, b.investisseur, 'Reversement effectué',
        await ecrire(q, 'reversement', { montant: fcfa(b.montant), reference: b.reference, nom: u?.nom }), { sms: true });
      return { id: r.id as string, resteAReverser: compte.aReverser - b.montant };
    }));
  }

  @Roles('gestionnaire') @Post('reversements/:id/annuler') @HttpCode(204)
  async annuler(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(avecMotif)) b: z.infer<typeof avecMotif>) {
    await this.bd.tx(async (q) => {
      const { rows: [r] } = await q.query(
        "UPDATE reversement SET statut = 'annule', motif_annulation = $2 WHERE id = $1 AND statut <> 'annule' RETURNING investisseur, montant, reference",
        [id, b.motif]);
      if (!r) throw new ConflictException('Reversement introuvable ou déjà annulé');
      await journaliser(q, s.id, 'reversement_annule', { investisseur: r.investisseur, details: { reversement: id, montant: r.montant, motif: b.motif } });
      await notifier(q, r.investisseur, 'Reversement annulé', `Le reversement de ${fcfa(r.montant)} (référence ${r.reference}) est annulé : ${b.motif}`);
    });
  }

  @Roles('gestionnaire') @Post('reversements/:id/repondre') @HttpCode(204)
  async repondre(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(reponse)) b: z.infer<typeof reponse>) {
    await this.bd.tx(async (q) => {
      const { rows: [r] } = await q.query(
        "UPDATE reversement SET reponse = $2 WHERE id = $1 AND statut = 'signale' RETURNING investisseur", [id, b.reponse]);
      if (!r) throw new ConflictException('Aucun signalement ouvert sur ce reversement');
      await journaliser(q, s.id, 'signalement_repondu', { investisseur: r.investisseur, details: { reversement: id, reponse: b.reponse } });
      await notifier(q, r.investisseur, 'Réponse à votre signalement', b.reponse);
    });
  }

  @Roles('investisseur') @Post('reversements/:id/recu') @HttpCode(204)
  async recu(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx(async (q) => {
      const { rowCount } = await q.query(
        "UPDATE reversement SET statut = 'recu' WHERE id = $1 AND investisseur = $2 AND statut IN ('confirme', 'signale')", [id, s.id]);
      if (!rowCount) throw new NotFoundException('Reversement introuvable ou déjà traité');
      await journaliser(q, s.id, 'reversement_recu', { investisseur: s.id, details: { reversement: id } });
    });
  }

  @Roles('investisseur') @Post('reversements/:id/signaler') @HttpCode(204)
  async signaler(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(signalement)) b: z.infer<typeof signalement>) {
    await this.bd.tx(async (q) => {
      const { rows: [r] } = await q.query(
        `UPDATE reversement SET statut = 'signale', message = $3, reponse = NULL
         WHERE id = $1 AND investisseur = $2 AND statut <> 'annule' RETURNING montant`, [id, s.id, b.message]);
      if (!r) throw new NotFoundException('Reversement introuvable');
      await journaliser(q, s.id, 'reversement_signale', { investisseur: s.id, details: { reversement: id, message: b.message } });
      await notifierGestionnaire(q, 'Problème signalé', `${s.nom}, reversement de ${fcfa(r.montant)} : ${b.message}`);
    });
  }

  // Chacun ouvre ce qui le concerne : ses preuves, ses reçus, les photos de ses motos, ses pièces, son contrat signé
  @Roles(...TOUS) @Get('fichiers/:id')
  async fichier(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    const { rows: [f] } = await this.bd.pool.query(
      `SELECT f.* FROM fichier f WHERE f.id = $1
         AND ($2 = 'gestionnaire' OR EXISTS (SELECT 1 FROM reversement r WHERE r.preuve = f.id AND r.investisseur = $3)
           OR EXISTS (SELECT 1 FROM paiement p WHERE p.recu_papier = f.id AND p.saisi_par = $3)
           OR EXISTS (SELECT 1 FROM conducteur_piece k WHERE k.fichier = f.id AND k.conducteur = $3 AND k.remplacee_le IS NULL)
           OR EXISTS (SELECT 1 FROM contrat c WHERE c.signe = f.id AND c.conducteur = $3)
           OR EXISTS (SELECT 1 FROM investisseur_piece k WHERE k.fichier = f.id AND k.investisseur = $3 AND k.remplacee_le IS NULL)
           -- Papiers : l'investisseur de la moto, et le conducteur qui l'a en ce moment (contrôle routier)
           OR EXISTS (SELECT 1 FROM moto_papier p JOIN moto m ON m.id = p.moto WHERE p.fichier = f.id AND (
             m.investisseur = $3 OR EXISTS (SELECT 1 FROM contrat c WHERE c.moto = m.id AND c.conducteur = $3 AND c.statut IN ('actif', 'suspendu'))))
           -- Factures d'entretien et pièces d'incident : l'investisseur de la moto
           OR EXISTS (SELECT 1 FROM moto_entretien e JOIN moto m ON m.id = e.moto WHERE e.fichier = f.id AND m.investisseur = $3)
           OR EXISTS (SELECT 1 FROM moto_incident i JOIN moto m ON m.id = i.moto WHERE i.fichier = f.id AND m.investisseur = $3)
           -- La photo d'un signalement : le conducteur qui l'a envoyée
           OR EXISTS (SELECT 1 FROM signalement g WHERE g.fichier = f.id AND g.conducteur = $3)
           OR EXISTS (SELECT 1 FROM moto_photo mp JOIN moto m ON m.id = mp.moto WHERE mp.fichier = f.id AND mp.retiree_le IS NULL AND (
             m.investisseur = $3 OR EXISTS (SELECT 1 FROM contrat c WHERE c.moto = m.id AND c.conducteur = $3 AND c.statut IN ('actif', 'suspendu', 'solde')))))`,
      [id, s.role, s.id]);
    const contenu = f ? await lireFichier(this.bd.pool, id) : null;
    if (!contenu) throw new NotFoundException('Fichier introuvable');
    return new StreamableFile(contenu, {
      type: f.type, length: f.taille, disposition: `inline; filename*=UTF-8''${encodeURIComponent(f.nom).replace(/['()*]/g, '_')}`,
    });
  }
}
