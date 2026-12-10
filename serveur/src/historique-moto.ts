import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, journaliser, jour, montantOuTexte, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { avecFichier, UN_FICHIER } from './fichiers.js';

// L'historique de chaque moto : ses papiers (assurance, carte grise…) et ce qui lui est arrivé (accidents, infractions…).
// On ajoute seulement : rien ne s'efface, un papier renouvelé s'ajoute à l'ancien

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
}).superRefine((b, ctx) => {
  if (b.date > aujourdhui()) ctx.addIssue({ code: 'custom', path: ['date'], message: 'La date ne peut pas être dans le futur' });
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
            c.nom AS conducteur, u.nom AS auteur, f.type = 'application/pdf' AS pdf
     FROM moto_incident i JOIN utilisateur u ON u.id = i.auteur LEFT JOIN utilisateur c ON c.id = i.conducteur
     LEFT JOIN fichier f ON f.id = i.fichier
     WHERE i.moto = $1 ORDER BY i.date DESC, i.cree_le DESC`, [moto]);
  return rows;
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
      await q.query(
        `INSERT INTO moto_incident (moto, type, date, conducteur, lieu, description, montant, fichier, auteur)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, b.type, b.date, c?.conducteur ?? null, b.lieu ?? null, b.description, b.montant ?? null, await enregistrer(q), s.id]);
      await journaliser(q, s.id, 'incident_note', {
        moto: id, investisseur: m.investisseur, ...(c && { conducteur: c.conducteur }),
        details: { type: b.type, date: b.date, montant: b.montant },
      });
    }));
  }
}
