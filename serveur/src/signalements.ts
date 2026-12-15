import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { fcfa, Identifiant, journaliser, jour, montantOuTexte, notifier, notifierGestionnaire, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { avecFichier, UN_FICHIER } from './fichiers.js';

// Le conducteur signale un problème sur sa moto ; le gestionnaire le valide (il devient un incident de la moto) ou le rejette

const aujourdhui = () => horloge.maintenant().toISOString().slice(0, 10);
const NOMS: Record<string, string> = { panne: 'une panne', accident: 'un accident', vol: 'un vol', infraction: 'une infraction', autre: 'un problème' };

const nouveau = z.object({
  type: z.enum(['panne', 'accident', 'vol', 'infraction', 'autre']),
  date: jour.optional(),
  lieu: texte.optional(),
  description: texte,
}).superRefine((b, ctx) => {
  if (b.date && b.date > aujourdhui()) ctx.addIssue({ code: 'custom', path: ['date'], message: 'La date ne peut pas être dans le futur' });
});

const validation = z.object({
  montant: montantOuTexte.optional(),
  charge: z.enum(['entreprise', 'conducteur']).optional(),
}).superRefine((b, ctx) => {
  if (b.charge === 'conducteur' && !b.montant) ctx.addIssue({ code: 'custom', path: ['montant'], message: 'Donnez le montant à rembourser' });
});

const rejet = z.object({ motif: texte });

const COLONNES = `s.id, s.type, s.date, s.lieu, s.description, s.fichier, s.cree_le AS "creeLe", s.statut, s.traite_le AS "traiteLe",
  s.motif, f.type = 'application/pdf' AS pdf`;

// Les signalements pas encore traités d'une moto, ou de tout le parc
export async function signalementsEnAttente(q: Requeteur, moto?: string) {
  const { rows } = await q.query(
    `SELECT ${COLONNES}, s.moto, m.plaque, u.nom AS conducteur
     FROM signalement s JOIN moto m ON m.id = s.moto JOIN utilisateur u ON u.id = s.conducteur LEFT JOIN fichier f ON f.id = s.fichier
     WHERE s.statut = 'en_attente' AND ($1::uuid IS NULL OR s.moto = $1) ORDER BY s.cree_le`, [moto ?? null]);
  return rows;
}

@Controller()
export class SignalementsController {
  constructor(private readonly bd: Bd) {}

  @Roles('conducteur') @Get('conducteur/signalements')
  async miens(@Moi() s: Session) {
    const { rows } = await this.bd.pool.query(
      `SELECT ${COLONNES}, m.plaque FROM signalement s JOIN moto m ON m.id = s.moto LEFT JOIN fichier f ON f.id = s.fichier
       WHERE s.conducteur = $1 ORDER BY s.cree_le DESC LIMIT 20`, [s.id]);
    return rows;
  }

  @Roles('conducteur') @Post('conducteur/signalements') @HttpCode(204) @UseInterceptors(FileInterceptor('fichier', UN_FICHIER))
  async signaler(@Moi() s: Session, @Body(new Valider(nouveau)) b: z.infer<typeof nouveau>, @UploadedFile() fichier?: Express.Multer.File) {
    await avecFichier(fichier, (enregistrer) => this.bd.tx(async (q) => {
      // Seulement sur la moto qu'il a en ce moment
      const { rows: [c] } = await q.query(
        `SELECT c.moto, m.plaque, m.investisseur FROM contrat c JOIN moto m ON m.id = c.moto
         WHERE c.conducteur = $1 AND c.statut IN ('actif', 'suspendu')`, [s.id]);
      if (!c) throw new ConflictException('Vous n’avez pas de moto en ce moment');
      // Pas deux fois la même chose si le bouton est touché deux fois
      const { rows: [double] } = await q.query(
        `SELECT 1 FROM signalement WHERE conducteur = $1 AND type = $2 AND description = $3 AND cree_le > now() - interval '10 minutes'`,
        [s.id, b.type, b.description]);
      if (double) return;
      const { rows: [n] } = await q.query(
        `INSERT INTO signalement (moto, conducteur, type, date, lieu, description, fichier) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [c.moto, s.id, b.type, b.date ?? aujourdhui(), b.lieu ?? null, b.description, await enregistrer(q)]);
      await journaliser(q, s.id, 'signalement_recu', {
        moto: c.moto, investisseur: c.investisseur, conducteur: s.id, details: { type: b.type, date: b.date ?? aujourdhui() },
      });
      const resume = b.description.length > 120 ? `${b.description.slice(0, 117)}…` : b.description;
      await notifierGestionnaire(q, 'Problème signalé', `${s.nom} signale ${NOMS[b.type]} sur la moto ${c.plaque} : ${resume}`,
        { cle: `signalement:${n.id}` });
    }));
  }

  // Validé : il devient un incident de la moto, avec le conducteur qui l'a signalé
  @Roles('gestionnaire') @Post('signalements/:id/valider') @HttpCode(204)
  async valider(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(validation)) b: z.infer<typeof validation>) {
    await this.bd.tx(async (q) => {
      const { rows: [x] } = await q.query(
        `SELECT s.*, m.plaque, m.investisseur FROM signalement s JOIN moto m ON m.id = s.moto WHERE s.id = $1 FOR UPDATE OF s`, [id]);
      if (!x) throw new NotFoundException('Signalement introuvable');
      if (x.statut !== 'en_attente') throw new ConflictException('Ce signalement est déjà traité');
      const aRembourser = b.charge === 'conducteur';
      const { rows: [i] } = await q.query(
        `INSERT INTO moto_incident (moto, type, date, conducteur, lieu, description, montant, fichier, auteur, a_rembourser)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [x.moto, x.type, x.date, x.conducteur, x.lieu, `${x.description} (signalé par le conducteur)`, b.montant ?? null, x.fichier, s.id, aRembourser]);
      await q.query(
        "UPDATE signalement SET statut = 'valide', traite_le = now(), traite_par = $2, incident = $3 WHERE id = $1", [id, s.id, i.id]);
      await journaliser(q, s.id, 'signalement_valide', {
        moto: x.moto, investisseur: x.investisseur, conducteur: x.conducteur,
        details: { type: x.type, montant: b.montant, ...(aRembourser && { aRembourser: true }) },
      });
      await notifier(q, x.conducteur, 'Signalement pris en compte',
        `Votre signalement sur la moto ${x.plaque} est enregistré par le gestionnaire.${aRembourser && b.montant ? ` Montant à votre charge : ${fcfa(b.montant)}.` : ''}`);
    });
  }

  @Roles('gestionnaire') @Post('signalements/:id/rejeter') @HttpCode(204)
  async rejeter(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(rejet)) b: z.infer<typeof rejet>) {
    if (!b.motif.trim()) throw new BadRequestException('Donnez le motif');
    await this.bd.tx(async (q) => {
      const { rows: [x] } = await q.query(
        `UPDATE signalement s SET statut = 'rejete', traite_le = now(), traite_par = $2, motif = $3 FROM moto m
         WHERE s.id = $1 AND s.statut = 'en_attente' AND m.id = s.moto RETURNING s.moto, s.conducteur, s.type, m.plaque, m.investisseur`,
        [id, s.id, b.motif]);
      if (!x) throw new ConflictException('Ce signalement est introuvable ou déjà traité');
      await journaliser(q, s.id, 'signalement_rejete', {
        moto: x.moto, investisseur: x.investisseur, conducteur: x.conducteur, details: { type: x.type, motif: b.motif },
      });
      await notifier(q, x.conducteur, 'Signalement non retenu', `Votre signalement sur la moto ${x.plaque} n’est pas retenu : ${b.motif}`);
    });
  }
}
