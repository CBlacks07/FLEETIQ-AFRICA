import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, journaliser, jour, montantOuTexte, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { avecFichier, UN_FICHIER } from './fichiers.js';

// L'historique de chaque moto : ses papiers (assurance, carte grise…), ce qui lui est arrivé (accidents, infractions…)
// et son entretien. On ajoute seulement : rien ne s'efface, un papier renouvelé s'ajoute à l'ancien.
// Seul le remboursement d'une amende par le conducteur se note après coup

const aujourdhui = () => horloge.maintenant().toISOString().slice(0, 10);

const nouveauPapier = z.object({
  type: z.enum(['assurance', 'carte_grise', 'visite_technique', 'vignette', 'autre']),
  libelle: texte.optional(),
  numero: texte.optional(),
  organisme: texte.optional(),
  debut: jour.optional(),
  fin: jour.optional(),
  montant: montantOuTexte.optional(),
  note: texte.optional(),
}).superRefine((b, ctx) => {
  if (b.type === 'autre' && !b.libelle) ctx.addIssue({ code: 'custom', path: ['libelle'], message: 'Donnez le nom de la pièce' });
  if (b.debut && b.fin && b.fin < b.debut) ctx.addIssue({ code: 'custom', path: ['fin'], message: 'La fin doit venir après le début' });
});

const nouvelIncident = z.object({
  type: z.enum(['accident', 'infraction', 'vol', 'panne', 'autre']),
  date: jour,
  lieu: texte.optional(),
  description: texte,
  montant: montantOuTexte.optional(),
  // Qui paie le montant : l'entreprise, ou le conducteur qui devra le rembourser
  charge: z.enum(['entreprise', 'conducteur']).optional(),
}).superRefine((b, ctx) => {
  if (b.charge === 'conducteur' && !b.montant) ctx.addIssue({ code: 'custom', path: ['montant'], message: 'Donnez le montant à rembourser' });
  if (b.date > aujourdhui()) ctx.addIssue({ code: 'custom', path: ['date'], message: 'La date ne peut pas être dans le futur' });
});

const kilometres = z.number().int().min(0).max(10_000_000);

const nouvelEntretien = z.object({
  type: z.enum(['vidange', 'pneus', 'freins', 'revision', 'reparation', 'autre']),
  date: jour,
  kilometrage: z.union([kilometres, z.string().regex(/^\d+$/).transform(Number).pipe(kilometres)]).optional(),
  prestataire: texte.optional(),
  description: texte.optional(),
  montant: montantOuTexte.optional(),
  prochain: jour.optional(),
}).superRefine((b, ctx) => {
  if (b.date > aujourdhui()) ctx.addIssue({ code: 'custom', path: ['date'], message: 'La date ne peut pas être dans le futur' });
  if (b.prochain && b.prochain < b.date) ctx.addIssue({ code: 'custom', path: ['prochain'], message: 'Le prochain passage vient après celui-ci' });
});

export async function papiersMoto(q: Requeteur, moto: string) {
  const { rows } = await q.query(
    `SELECT p.id, p.type, p.libelle, p.numero, p.organisme, p.debut, p.fin, p.montant, p.fichier, p.note, p.cree_le AS "creeLe",
            u.nom AS auteur, f.type = 'application/pdf' AS pdf
     FROM moto_papier p JOIN utilisateur u ON u.id = p.auteur LEFT JOIN fichier f ON f.id = p.fichier
     WHERE p.moto = $1 ORDER BY p.cree_le DESC`, [moto]);
  return rows;
}

export async function incidentsMoto(q: Requeteur, moto: string) {
  const { rows } = await q.query(
    `SELECT i.id, i.type, i.date, i.lieu, i.description, i.montant, i.fichier, i.cree_le AS "creeLe",
            i.a_rembourser AS "aRembourser", i.rembourse_le AS "rembourseLe",
            c.nom AS conducteur, u.nom AS auteur, f.type = 'application/pdf' AS pdf
     FROM moto_incident i JOIN utilisateur u ON u.id = i.auteur LEFT JOIN utilisateur c ON c.id = i.conducteur
     LEFT JOIN fichier f ON f.id = i.fichier
     WHERE i.moto = $1 ORDER BY i.date DESC, i.cree_le DESC`, [moto]);
  return rows;
}

// Le dernier papier de chaque sorte : ce qu'on montre au conducteur et à l'investisseur
export async function derniersPapiers(q: Requeteur, moto: string) {
  const { rows } = await q.query(
    `SELECT * FROM (
       SELECT DISTINCT ON (p.type, lower(coalesce(p.libelle, ''))) p.id, p.type, p.libelle, p.numero, p.organisme, p.debut, p.fin,
              p.fichier, f.type = 'application/pdf' AS pdf, p.cree_le AS "creeLe"
       FROM moto_papier p LEFT JOIN fichier f ON f.id = p.fichier WHERE p.moto = $1
       ORDER BY p.type, lower(coalesce(p.libelle, '')), p.cree_le DESC) d
     ORDER BY array_position(ARRAY['assurance', 'carte_grise', 'visite_technique', 'vignette', 'autre'], type), libelle`, [moto]);
  return rows;
}

// Les incidents survenus pendant que ce conducteur avait une moto
export async function incidentsConducteur(q: Requeteur, conducteur: string) {
  const { rows } = await q.query(
    `SELECT i.id, i.type, i.date, i.lieu, i.description, i.montant, i.fichier, i.cree_le AS "creeLe",
            i.a_rembourser AS "aRembourser", i.rembourse_le AS "rembourseLe", m.id AS moto, m.plaque,
            u.nom AS auteur, f.type = 'application/pdf' AS pdf
     FROM moto_incident i JOIN moto m ON m.id = i.moto JOIN utilisateur u ON u.id = i.auteur
     LEFT JOIN fichier f ON f.id = i.fichier
     WHERE i.conducteur = $1 ORDER BY i.date DESC, i.cree_le DESC`, [conducteur]);
  return rows;
}

export async function entretiensMoto(q: Requeteur, moto: string) {
  const { rows } = await q.query(
    `SELECT e.id, e.type, e.date, e.kilometrage, e.prestataire, e.description, e.montant, e.prochain, e.fichier,
            e.cree_le AS "creeLe", u.nom AS auteur, f.type = 'application/pdf' AS pdf
     FROM moto_entretien e JOIN utilisateur u ON u.id = e.auteur LEFT JOIN fichier f ON f.id = e.fichier
     WHERE e.moto = $1 ORDER BY e.date DESC, e.cree_le DESC`, [moto]);
  return rows;
}

const NOMS_PAPIER: Record<string, string> = {
  assurance: 'Assurance', carte_grise: 'Carte grise', visite_technique: 'Visite technique', vignette: 'Vignette',
};
// Combien de jours avant l'échéance on prévient
export const PAPIER_AVANT = 30;
export const ENTRETIEN_AVANT = 7;

export interface Echeance { cle: string; moto: string; plaque: string; quoi: string; sorte: 'papier' | 'entretien'; date: string; passe: boolean }

// Ce qui arrive à échéance sur les motos que l'entreprise suit encore (une moto cédée au conducteur n'est plus suivie) :
// le dernier papier de chaque sorte, s'il expire dans les 30 jours ou a expiré ; le prochain entretien, s'il tombe dans les 7 jours ou est passé
export async function echeancesParc(q: Requeteur): Promise<Echeance[]> {
  const ajd = aujourdhui();
  const suivie = `NOT EXISTS (SELECT 1 FROM contrat c WHERE c.moto = m.id AND c.statut = 'solde')`;
  const { rows: papiers } = await q.query(
    `SELECT * FROM (
       SELECT DISTINCT ON (p.moto, p.type, lower(coalesce(p.libelle, ''))) p.id, p.type, p.libelle, p.fin, m.id AS moto, m.plaque
       FROM moto_papier p JOIN moto m ON m.id = p.moto WHERE ${suivie}
       ORDER BY p.moto, p.type, lower(coalesce(p.libelle, '')), p.cree_le DESC) d
     WHERE fin IS NOT NULL AND fin <= $1::date + $2::int`, [ajd, PAPIER_AVANT]);
  const { rows: entretiens } = await q.query(
    `SELECT * FROM (
       SELECT DISTINCT ON (e.moto) e.id, e.prochain, m.id AS moto, m.plaque
       FROM moto_entretien e JOIN moto m ON m.id = e.moto WHERE ${suivie}
       ORDER BY e.moto, e.date DESC, e.cree_le DESC) d
     WHERE prochain IS NOT NULL AND prochain <= $1::date + $2::int`, [ajd, ENTRETIEN_AVANT]);
  return [
    ...papiers.map((p): Echeance => ({
      cle: p.id, moto: p.moto, plaque: p.plaque, quoi: p.type === 'autre' ? p.libelle : NOMS_PAPIER[p.type]!,
      sorte: 'papier', date: p.fin, passe: p.fin < ajd,
    })),
    ...entretiens.map((e): Echeance => ({
      cle: e.id, moto: e.moto, plaque: e.plaque, quoi: 'Entretien', sorte: 'entretien', date: e.prochain, passe: e.prochain < ajd,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}

@Controller()
@Roles('gestionnaire')
export class HistoriqueMotoController {
  constructor(private readonly bd: Bd) {}

  @Post('motos/:id/papiers') @HttpCode(204) @UseInterceptors(FileInterceptor('fichier', UN_FICHIER))
  async papier(
    @Moi() s: Session, @Param('id', Identifiant) id: string,
    @Body(new Valider(nouveauPapier)) b: z.infer<typeof nouveauPapier>, @UploadedFile() fichier?: Express.Multer.File,
  ) {
    await avecFichier(fichier, (enregistrer) => this.bd.tx(async (q) => {
      const { rows: [m] } = await q.query('SELECT plaque, investisseur FROM moto WHERE id = $1', [id]);
      if (!m) throw new NotFoundException('Moto introuvable');
      await q.query(
        `INSERT INTO moto_papier (moto, type, libelle, numero, organisme, debut, fin, montant, fichier, note, auteur)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [id, b.type, b.type === 'autre' ? b.libelle : null, b.numero ?? null, b.organisme ?? null, b.debut ?? null, b.fin ?? null,
          b.montant ?? null, await enregistrer(q), b.note ?? null, s.id]);
      await journaliser(q, s.id, 'papier_ajoute', {
        moto: id, investisseur: m.investisseur, details: { type: b.type, libelle: b.libelle, numero: b.numero, fin: b.fin },
      });
    }));
  }

  @Post('motos/:id/incidents') @HttpCode(204) @UseInterceptors(FileInterceptor('fichier', UN_FICHIER))
  async incident(
    @Moi() s: Session, @Param('id', Identifiant) id: string,
    @Body(new Valider(nouvelIncident)) b: z.infer<typeof nouvelIncident>, @UploadedFile() fichier?: Express.Multer.File,
  ) {
    if (!b.description.trim()) throw new BadRequestException('Décrivez ce qui s’est passé');
    await avecFichier(fichier, (enregistrer) => this.bd.tx(async (q) => {
      const { rows: [m] } = await q.query('SELECT plaque, investisseur FROM moto WHERE id = $1', [id]);
      if (!m) throw new NotFoundException('Moto introuvable');
      // Le conducteur qui avait la moto ce jour-là
      const { rows: [c] } = await q.query(
        `SELECT conducteur FROM contrat WHERE moto = $1 AND debut::date <= $2 AND (arrete_le IS NULL OR arrete_le::date >= $2)
         ORDER BY debut DESC LIMIT 1`, [id, b.date]);
      const aRembourser = b.charge === 'conducteur';
      if (aRembourser && !c) throw new BadRequestException('Personne n’avait cette moto ce jour-là : aucun conducteur ne peut rembourser.');
      await q.query(
        `INSERT INTO moto_incident (moto, type, date, conducteur, lieu, description, montant, fichier, auteur, a_rembourser)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, b.type, b.date, c?.conducteur ?? null, b.lieu ?? null, b.description, b.montant ?? null, await enregistrer(q), s.id, aRembourser]);
      await journaliser(q, s.id, 'incident_note', {
        moto: id, investisseur: m.investisseur, ...(c && { conducteur: c.conducteur }),
        details: { type: b.type, date: b.date, montant: b.montant, ...(aRembourser && { aRembourser: true }) },
      });
    }));
  }

  // Le conducteur a remboursé l'amende ou les frais mis à sa charge
  @Post('incidents/:id/rembourse') @HttpCode(204)
  async rembourse(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx(async (q) => {
      const { rows: [i] } = await q.query(
        `UPDATE moto_incident SET rembourse_le = now(), rembourse_par = $2
         WHERE id = $1 AND a_rembourser AND rembourse_le IS NULL RETURNING moto, conducteur, montant`, [id, s.id]);
      if (!i) throw new NotFoundException('Rien à rembourser sur cet incident');
      await journaliser(q, s.id, 'incident_rembourse', { moto: i.moto, conducteur: i.conducteur, details: { montant: i.montant } });
    });
  }

  @Post('motos/:id/entretiens') @HttpCode(204) @UseInterceptors(FileInterceptor('fichier', UN_FICHIER))
  async entretien(
    @Moi() s: Session, @Param('id', Identifiant) id: string,
    @Body(new Valider(nouvelEntretien)) b: z.infer<typeof nouvelEntretien>, @UploadedFile() fichier?: Express.Multer.File,
  ) {
    await avecFichier(fichier, (enregistrer) => this.bd.tx(async (q) => {
      const { rows: [m] } = await q.query('SELECT investisseur FROM moto WHERE id = $1', [id]);
      if (!m) throw new NotFoundException('Moto introuvable');
      await q.query(
        `INSERT INTO moto_entretien (moto, type, date, kilometrage, prestataire, description, montant, prochain, fichier, auteur)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, b.type, b.date, b.kilometrage ?? null, b.prestataire ?? null, b.description ?? null, b.montant ?? null,
          b.prochain ?? null, await enregistrer(q), s.id]);
      await journaliser(q, s.id, 'entretien_note', {
        moto: id, investisseur: m.investisseur, details: { type: b.type, date: b.date, montant: b.montant, prochain: b.prochain },
      });
    }));
  }
}
