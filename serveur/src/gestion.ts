import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param,
  ParseIntPipe, Patch, Post, Put, UploadedFile, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { genererEcheances, type Contrat } from 'moteur-tricycles';
import { z } from 'zod';
import { Moi, Roles, type Role, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { ajouterEtape } from './candidatures.js';
import { ecrire } from './messages.js';
import { fermerReinvestissement } from './reinvestissements.js';
import { documentSigne } from './signature.js';
import { fcfa, Identifiant, imei, instant, jour, journaliser, montant, montantOuTexte, notifier, telephone, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { fiabilite, incidentsPourFiabilite } from './analyses.js';
import { chargerMotos, estEnCours } from './etats.js';
import { avecFichier, avecFichiers, PHOTOS, PHOTOS_MAX, TAILLE_MAX, UN_FICHIER } from './fichiers.js';
import { actualiser, verrouiller } from './paiements.js';

const personne = { nom: texte, telephone, email: z.email().optional() };
const nouvelAgent = z.object(personne);
// Les comptes où l'investisseur reçoit son argent. Il peut en avoir plusieurs
const champsComptes = {
  modeReversement: z.enum(['yas', 'flooz', 'banque']),
  compteYas: telephone.optional(),
  compteFlooz: telephone.optional(),
  banque: texte.optional(),
  compteBanque: texte.optional(),
  titulaire: texte.optional(),
};
type Comptes = { modeReversement: 'yas' | 'flooz' | 'banque'; compteYas?: string | undefined; compteFlooz?: string | undefined; banque?: string | undefined; compteBanque?: string | undefined };
const NOMS_MODES = { yas: 'YAS', flooz: 'Flooz', banque: 'bancaire' } as const;
function verifierComptes(b: Comptes, ctx: z.RefinementCtx) {
  if (b.compteBanque && !b.banque) ctx.addIssue({ code: 'custom', path: ['banque'], message: 'Indiquez le nom de la banque' });
  if (b.banque && !b.compteBanque) ctx.addIssue({ code: 'custom', path: ['compteBanque'], message: 'Indiquez le RIB' });
  const habituel = { yas: b.compteYas, flooz: b.compteFlooz, banque: b.compteBanque }[b.modeReversement];
  if (!habituel) ctx.addIssue({ code: 'custom', path: ['modeReversement'], message: `Donnez le compte ${NOMS_MODES[b.modeReversement]} : c’est son mode habituel` });
}
const aujourdhui = () => horloge.maintenant().toISOString().slice(0, 10);
const typePiece = z.enum(['cni', 'passeport', 'electeur', 'sejour']);
export const nouvelInvestisseur = z.object({
  ...personne,
  dateNaissance: jour,
  adresse: texte,
  pieceType: typePiece,
  pieceIdentite: texte,
  pieceExpire: jour,
  ...champsComptes,
  frequence: z.enum(['semaine', 'mois', 'demande']).default('semaine'),
  procheNom: texte.optional(),
  procheTelephone: telephone.optional(),
  procheLien: texte.optional(),
}).superRefine((b, ctx) => {
  verifierComptes(b, ctx);
  const majeur = new Date(`${b.dateNaissance}T00:00:00Z`);
  majeur.setUTCFullYear(majeur.getUTCFullYear() + 18);
  if (majeur.toISOString().slice(0, 10) > aujourdhui()) ctx.addIssue({ code: 'custom', path: ['dateNaissance'], message: 'L’investisseur doit avoir au moins 18 ans' });
  if (b.pieceExpire <= aujourdhui()) ctx.addIssue({ code: 'custom', path: ['pieceExpire'], message: 'La pièce d’identité est expirée : demandez une pièce valide' });
  if (b.procheTelephone && b.procheTelephone === b.telephone) ctx.addIssue({ code: 'custom', path: ['procheTelephone'], message: 'La personne à prévenir doit avoir un autre numéro' });
});
// Changer un compte est sensible : on demande pourquoi, et l'investisseur est prévenu
const changementComptes = z.object({ ...champsComptes, motif: texte }).superRefine(verifierComptes);
const nouvellePiece = z.object({ pieceType: typePiece.optional(), pieceIdentite: texte.optional(), pieceExpire: jour.optional() });
const proche = z.object({ procheNom: texte, procheTelephone: telephone, procheLien: texte });
const PIECES_INVESTISSEUR = { limits: { fileSize: TAILLE_MAX, files: 2 } };
export const nouveauConducteur = z.object({
  ...personne,
  adresse: texte.optional(),
  pieceIdentite: texte.optional(),
  permis: texte.optional(),
  yas: telephone.optional(),
  flooz: telephone.optional(),
  garantNom: texte.optional(),
  garantTelephone: telephone.optional(),
});
const especes = z
  .object({ autorisees: z.boolean(), motif: texte.optional() })
  .refine((v) => !v.autorisees || v.motif, 'Un motif est obligatoire pour autoriser les espèces');
export const nouvelleMoto = z.object({
  plaque: texte.transform((v) => v.toUpperCase()),
  chassis: texte.transform((v) => v.toUpperCase()),
  marque: texte,
  modele: texte,
  dateAchat: jour,
  prixAchat: montantOuTexte.default(1_300_000),
  investisseur: z.uuid(),
  gpsImei: imei.optional(),
  gpsPuce: telephone.optional(),
  // La moto achetée suite à une proposition de réinvestissement
  reinvestissement: z.uuid().optional(),
});
// Un champ vidé retire le numéro
const vide = z.literal('').transform(() => undefined);
const boitierGps = z.object({
  gpsImei: z.union([vide, imei]).optional(),
  gpsPuce: z.union([vide, telephone]).optional(),
});
const nouveauContrat = z.object({
  moto: z.uuid(),
  conducteur: z.uuid(),
  debut: instant.optional(),
  premiereEcheance: jour.optional(),
  montantTotal: montant.optional(),
  montantHebdo: montant.optional(),
  tauxCommission: z.number().int().min(0).max(10_000).optional(),
});
const signature = z.object({ debut: instant.optional(), premiereEcheance: jour.optional() });
const remplacement = z.object({
  conducteur: z.uuid(),
  motif: z.enum(['abandon', 'faute', 'accord', 'autre']),
  note: texte.optional(),
  dateEffet: instant.optional(),
  // reprise = on continue le contrat, nouveau = on repart de zéro
  type: z.enum(['reprise', 'nouveau']).default('reprise'),
});
const avecMotif = z.object({ motif: texte });
const soldeSortie = z.object({ action: z.enum(['rendre_surplus', 'abandonner_dette']), motif: texte });
const evenement = z.object({ type: z.enum(['coupure', 'remise_en_marche', 'incident', 'relance']), note: texte.optional() });
const parametres = z.object({
  montantTotal: montant,
  montantHebdo: montant,
  tauxCommission: z.number().int().min(0).max(10_000),
  penalite: z.number().int().min(0).max(1_000_000),
});
const collecte = z.object({ collecte: z.string().trim().max(300).default('') });
const delai = z.object({ delaiReversement: z.number().int().min(1).max(90) });
const activation = z.object({ actif: z.boolean() });

export async function creerCompte(q: Requeteur, role: Role, p: { nom: string; telephone: string; email?: string | undefined }) {
  const { rows: [u] } = await q.query(
    'INSERT INTO utilisateur (nom, telephone, email, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [p.nom, p.telephone, p.email ?? null, role]);
  await notifier(q, u.id, 'Bienvenue', await ecrire(q, 'bienvenue', { nom: p.nom }), { sms: true });
  return u.id as string;
}

// Utilisé par le formulaire et par l'import Excel
export async function insererInvestisseur(q: Requeteur, b: z.infer<typeof nouvelInvestisseur>): Promise<string> {
  const id = await creerCompte(q, 'investisseur', b);
  await q.query(
    `INSERT INTO investisseur (id, mode_reversement, compte_yas, compte_flooz, banque, compte_banque, titulaire, frequence,
       date_naissance, adresse, piece_type, piece_identite, piece_expire, proche_nom, proche_telephone, proche_lien)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [id, b.modeReversement, b.compteYas ?? null, b.compteFlooz ?? null, b.banque ?? null, b.compteBanque ?? null, b.titulaire ?? null,
      b.frequence, b.dateNaissance, b.adresse, b.pieceType, b.pieceIdentite, b.pieceExpire,
      b.procheNom ?? null, b.procheTelephone ?? null, b.procheLien ?? null]);
  return id;
}

export async function insererConducteur(q: Requeteur, b: z.infer<typeof nouveauConducteur>): Promise<string> {
  const id = await creerCompte(q, 'conducteur', b);
  await q.query(
    `INSERT INTO conducteur (id, adresse, piece_identite, permis, yas, flooz, garant_nom, garant_telephone)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, b.adresse, b.pieceIdentite, b.permis, b.yas, b.flooz, b.garantNom, b.garantTelephone].map((v) => v ?? null));
  return id;
}

export async function insererMoto(q: Requeteur, b: z.infer<typeof nouvelleMoto>): Promise<string> {
  const { rows: [m] } = await q.query(
    `INSERT INTO moto (plaque, chassis, marque, modele, date_achat, prix_achat, investisseur, gps_imei, gps_puce)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [b.plaque, b.chassis, b.marque, b.modele, b.dateAchat, b.prixAchat, b.investisseur, b.gpsImei ?? null, b.gpsPuce ?? null]);
  return m.id;
}

@Controller()
@Roles('gestionnaire')
export class GestionController {
  constructor(private readonly bd: Bd) {}

  @Post('agents')
  creerAgent(@Moi() s: Session, @Body(new Valider(nouvelAgent)) b: z.infer<typeof nouvelAgent>) {
    return this.bd.tx(async (q) => {
      const id = await creerCompte(q, 'agent', b);
      await journaliser(q, s.id, 'agent_cree', { details: { agent: id, nom: b.nom } });
      return { id };
    });
  }

  @Get('agents')
  async agents() {
    const { rows } = await this.bd.pool.query("SELECT id, nom, telephone, actif FROM utilisateur WHERE role = 'agent' ORDER BY nom");
    return rows;
  }

  // La photo de la pièce d'identité est obligatoire, la convention signée peut venir plus tard
  @Post('investisseurs') @UseInterceptors(FileFieldsInterceptor([{ name: 'identite', maxCount: 1 }, { name: 'convention', maxCount: 1 }], PIECES_INVESTISSEUR))
  creerInvestisseur(
    @Moi() s: Session, @Body(new Valider(nouvelInvestisseur)) b: z.infer<typeof nouvelInvestisseur>,
    @UploadedFiles() fichiers: { identite?: Express.Multer.File[]; convention?: Express.Multer.File[] } = {},
  ) {
    const identite = fichiers.identite?.[0];
    if (!identite) throw new BadRequestException('Joignez la photo de la pièce d’identité');
    const convention = fichiers.convention?.[0];
    return avecFichiers(convention ? [identite, convention] : [identite], (enregistrer) => this.bd.tx(async (q) => {
      const id = await insererInvestisseur(q, b);
      const [idIdentite, idConvention] = await enregistrer(q);
      await q.query("INSERT INTO investisseur_piece (fichier, investisseur, type) VALUES ($1, $2, 'identite')", [idIdentite, id]);
      if (idConvention) await q.query("INSERT INTO investisseur_piece (fichier, investisseur, type) VALUES ($1, $2, 'convention')", [idConvention, id]);
      await journaliser(q, s.id, 'investisseur_cree', { investisseur: id, details: { nom: b.nom } });
      return { id };
    }));
  }

  // Nouveaux comptes : motif obligatoire, ancien et nouveau au journal, SMS à l'investisseur
  @Patch('investisseurs/:id/comptes') @HttpCode(204)
  async changerComptes(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(changementComptes)) b: z.infer<typeof changementComptes>) {
    await this.bd.tx(async (q) => {
      const { rows: [avant] } = await q.query(
        `SELECT mode_reversement AS "modeReversement", compte_yas AS "compteYas", compte_flooz AS "compteFlooz", banque,
                compte_banque AS "compteBanque", titulaire FROM investisseur WHERE id = $1 FOR UPDATE`, [id]);
      if (!avant) throw new NotFoundException('Investisseur introuvable');
      const apres = {
        modeReversement: b.modeReversement, compteYas: b.compteYas ?? null, compteFlooz: b.compteFlooz ?? null,
        banque: b.banque ?? null, compteBanque: b.compteBanque ?? null, titulaire: b.titulaire ?? null,
      };
      if (JSON.stringify(avant) === JSON.stringify(apres)) throw new BadRequestException('Rien n’a changé');
      await q.query(
        `UPDATE investisseur SET mode_reversement = $2, compte_yas = $3, compte_flooz = $4, banque = $5, compte_banque = $6, titulaire = $7,
           comptes_modifies_le = now() WHERE id = $1`,
        [id, apres.modeReversement, apres.compteYas, apres.compteFlooz, apres.banque, apres.compteBanque, apres.titulaire]);
      await journaliser(q, s.id, 'comptes_modifies', { investisseur: id, details: { motif: b.motif, avant, apres } });
      await notifier(q, id, 'Vos comptes de reversement ont changé',
        'Fleetiq Africa : vos comptes de reversement ont été modifiés. Si vous n’avez rien demandé, appelez le gestionnaire tout de suite.', { sms: true });
    });
  }

  // Une pièce refaite (pièce expirée, convention signée) remplace l'ancienne, qui reste gardée
  @Post('investisseurs/:id/pieces/:type') @HttpCode(204) @UseInterceptors(FileInterceptor('fichier', UN_FICHIER))
  async pieceInvestisseur(
    @Moi() s: Session, @Param('id', Identifiant) id: string, @Param('type') type: string,
    @Body(new Valider(nouvellePiece)) b: z.infer<typeof nouvellePiece>, @UploadedFile() fichier?: Express.Multer.File,
  ) {
    if (type !== 'identite' && type !== 'convention') throw new NotFoundException('Pièce inconnue');
    if (!fichier) throw new BadRequestException('Joignez le fichier');
    if (type === 'identite') {
      if (!b.pieceType || !b.pieceIdentite || !b.pieceExpire) throw new BadRequestException('Donnez le type, le numéro et la date d’expiration de la pièce');
      if (b.pieceExpire <= aujourdhui()) throw new BadRequestException('La pièce d’identité est expirée : demandez une pièce valide');
    }
    await avecFichier(fichier, (enregistrer) => this.bd.tx(async (q) => {
      const { rowCount } = await q.query('SELECT 1 FROM investisseur WHERE id = $1 FOR UPDATE', [id]);
      if (!rowCount) throw new NotFoundException('Investisseur introuvable');
      await q.query('UPDATE investisseur_piece SET remplacee_le = now() WHERE investisseur = $1 AND type = $2 AND remplacee_le IS NULL', [id, type]);
      await q.query('INSERT INTO investisseur_piece (fichier, investisseur, type) VALUES ($1, $2, $3)', [await enregistrer(q), id, type]);
      if (type === 'identite') {
        await q.query('UPDATE investisseur SET piece_type = $2, piece_identite = $3, piece_expire = $4 WHERE id = $1', [id, b.pieceType, b.pieceIdentite, b.pieceExpire]);
      }
      await journaliser(q, s.id, type === 'identite' ? 'piece_identite_changee' : 'convention_ajoutee', { investisseur: id });
    }));
  }

  @Patch('investisseurs/:id/proche') @HttpCode(204)
  async procheInvestisseur(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(proche)) b: z.infer<typeof proche>) {
    await this.bd.tx(async (q) => {
      const r = await q.query('UPDATE investisseur SET proche_nom = $2, proche_telephone = $3, proche_lien = $4 WHERE id = $1', [id, b.procheNom, b.procheTelephone, b.procheLien]);
      if (!r.rowCount) throw new NotFoundException('Investisseur introuvable');
      await journaliser(q, s.id, 'proche_modifie', { investisseur: id });
    });
  }

  @Post('conducteurs')
  creerConducteur(@Moi() s: Session, @Body(new Valider(nouveauConducteur)) b: z.infer<typeof nouveauConducteur>) {
    return this.bd.tx(async (q) => {
      const id = await insererConducteur(q, b);
      await journaliser(q, s.id, 'conducteur_cree', { conducteur: id, details: { nom: b.nom } });
      return { id };
    });
  }

  @Get('conducteurs')
  async conducteurs() {
    const { rows } = await this.bd.pool.query(
      `SELECT u.id, u.nom, u.telephone, u.actif, d.especes_autorisees AS "especesAutorisees", d.adresse, d.permis,
              d.piece_identite AS "pieceIdentite", d.garant_nom AS "garantNom", d.garant_telephone AS "garantTelephone",
              c.id AS contrat, m.plaque, coalesce(k.statut = 'acceptee', false) AS candidat, k.statut IS NOT NULL AS dossier
       FROM conducteur d JOIN utilisateur u ON u.id = d.id
       LEFT JOIN contrat c ON c.conducteur = d.id AND c.statut IN ('actif', 'suspendu')
       LEFT JOIN moto m ON m.id = c.moto LEFT JOIN candidature k ON k.conducteur = d.id
       -- Un candidat accepté peut remplacer un conducteur, les autres restent dans Candidatures
       WHERE k.statut IS NULL OR k.statut IN ('active', 'acceptee') ORDER BY u.nom`);
    const maintenant = horloge.maintenant();
    const { motos, incidents } = await this.bd.lire(async (q) => ({
      motos: await chargerMotos(q, {}, maintenant), incidents: await incidentsPourFiabilite(q),
    }));
    return rows.map((c) => ({ ...c, fiabilite: fiabilite(c.id, motos, incidents, maintenant) }));
  }

  @Patch('conducteurs/:id/especes') @HttpCode(204)
  async especes(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(especes)) b: z.infer<typeof especes>) {
    await this.bd.tx(async (q) => {
      const r = await q.query('UPDATE conducteur SET especes_autorisees = $2, especes_motif = $3 WHERE id = $1',
        [id, b.autorisees, b.motif ?? null]);
      if (!r.rowCount) throw new NotFoundException('Conducteur introuvable');
      await journaliser(q, s.id, b.autorisees ? 'especes_autorisees' : 'especes_interdites', { conducteur: id, details: { motif: b.motif } });
    });
  }

  @Patch('utilisateurs/:id/actif') @HttpCode(204)
  async activer(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(activation)) b: z.infer<typeof activation>) {
    if (id === s.id) throw new BadRequestException('Vous ne pouvez pas désactiver votre propre compte');
    await this.bd.tx(async (q) => {
      const r = await q.query('UPDATE utilisateur SET actif = $2 WHERE id = $1', [id, b.actif]);
      if (!r.rowCount) throw new NotFoundException('Compte introuvable');
      if (!b.actif) await q.query('DELETE FROM session WHERE utilisateur = $1', [id]);
      await journaliser(q, s.id, b.actif ? 'compte_active' : 'compte_desactive', { details: { utilisateur: id } });
    });
  }

  private async ajouterPhotos(q: Requeteur, moto: string, photos: string[]) {
    const { rows: [deja] } = await q.query('SELECT count(*)::int AS n FROM moto_photo WHERE moto = $1 AND retiree_le IS NULL', [moto]);
    if (deja.n + photos.length > PHOTOS_MAX) throw new BadRequestException(`${PHOTOS_MAX} photos au maximum par moto`);
    for (const p of photos) await q.query('INSERT INTO moto_photo (fichier, moto) VALUES ($1, $2)', [p, moto]);
  }

  @Post('motos/:id/photos') @HttpCode(204) @UseInterceptors(FilesInterceptor('photos', PHOTOS_MAX, PHOTOS))
  async photos(@Moi() s: Session, @Param('id', Identifiant) id: string, @UploadedFiles() photos: Express.Multer.File[] = []) {
    if (!photos.length) throw new BadRequestException('Choisissez au moins une photo');
    await avecFichiers(photos, (enregistrer) => this.bd.tx(async (q) => {
      const { rows: [m] } = await q.query('SELECT investisseur FROM moto WHERE id = $1 FOR UPDATE', [id]);
      if (!m) throw new NotFoundException('Moto introuvable');
      await this.ajouterPhotos(q, id, await enregistrer(q));
      await journaliser(q, s.id, 'photos_ajoutees', { moto: id, investisseur: m.investisseur, details: { nombre: photos.length } });
    }), true);
  }

  @Post('motos/:id/photos/:photo/retirer') @HttpCode(204)
  async retirerPhoto(@Moi() s: Session, @Param('id', Identifiant) id: string, @Param('photo', Identifiant) photo: string) {
    await this.bd.tx(async (q) => {
      const { rowCount } = await q.query('UPDATE moto_photo SET retiree_le = now() WHERE fichier = $1 AND moto = $2 AND retiree_le IS NULL', [photo, id]);
      if (!rowCount) throw new NotFoundException('Photo introuvable');
      await journaliser(q, s.id, 'photo_retiree', { moto: id, details: { photo } });
    });
  }

  // Boîtier posé, changé ou retiré : les deux numéros sont remplacés ensemble, vide = rien
  @Patch('motos/:id/boitier') @HttpCode(204)
  async boitier(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(boitierGps)) b: z.infer<typeof boitierGps>) {
    await this.bd.tx(async (q) => {
      const { rows: [avant] } = await q.query('SELECT investisseur, gps_imei, gps_puce FROM moto WHERE id = $1 FOR UPDATE', [id]);
      if (!avant) throw new NotFoundException('Moto introuvable');
      await q.query('UPDATE moto SET gps_imei = $2, gps_puce = $3 WHERE id = $1', [id, b.gpsImei ?? null, b.gpsPuce ?? null]);
      await journaliser(q, s.id, 'boitier_gps_change', { moto: id, investisseur: avant.investisseur, details: {
        avant: { imei: avant.gps_imei, puce: avant.gps_puce }, apres: { imei: b.gpsImei ?? null, puce: b.gpsPuce ?? null },
      } });
    });
  }

  @Post('motos') @UseInterceptors(FilesInterceptor('photos', PHOTOS_MAX, PHOTOS))
  creerMoto(
    @Moi() s: Session, @Body(new Valider(nouvelleMoto)) b: z.infer<typeof nouvelleMoto>, @UploadedFiles() photos: Express.Multer.File[] = [],
  ) {
    return avecFichiers(photos, (enregistrer) => this.bd.tx(async (q) => {
      const id = await insererMoto(q, b);
      await this.ajouterPhotos(q, id, await enregistrer(q));
      await journaliser(q, s.id, 'moto_creee', { moto: id, investisseur: b.investisseur, details: { plaque: b.plaque, prix: b.prixAchat } });
      if (b.reinvestissement) await fermerReinvestissement(q, b.reinvestissement, b.investisseur, id);
      return { id };
    }), true);
  }

  // Un candidat ne devient conducteur qu'avec un contrat signé, et sur la moto qui lui est réservée
  private async terminerCandidature(q: Requeteur, s: Session, d: { moto: string; conducteur: string; signe: string | null }) {
    const { rows: [k] } = await q.query('SELECT statut, moto FROM candidature WHERE conducteur = $1 FOR UPDATE', [d.conducteur]);
    if (!k || k.statut === 'active') return;
    if (k.statut !== 'acceptee' && !(k.statut === 'a_signer' && k.moto === d.moto)) {
      throw new ConflictException("La candidature de cette personne n'est pas acceptée, ou une autre moto lui est réservée");
    }
    if (!d.signe) throw new BadRequestException('Ajoutez le contrat signé : cette personne est encore candidate');
    await q.query("UPDATE candidature SET statut = 'active', moto = NULL WHERE conducteur = $1", [d.conducteur]);
    await ajouterEtape(q, d.conducteur, 'active', s.id);
  }

  private async insererContrat(
    q: Requeteur, s: Session,
    d: { moto: string; investisseur: string; conducteur: string; precedent?: string; signe: string | null; parametres: Contrat },
    maintenant: Date,
  ): Promise<string> {
    const { rows: [u] } = await q.query(
      "SELECT nom FROM utilisateur WHERE id = $1 AND role = 'conducteur' AND actif", [d.conducteur]);
    if (!u) throw new BadRequestException('Conducteur introuvable ou désactivé');
    await this.terminerCandidature(q, s, d);
    const p = d.parametres;
    let premiere: Date;
    try {
      premiere = genererEcheances(p)[0]!.date;
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (premiere < p.debut) throw new BadRequestException('La première échéance précède le début du contrat');
    // Le dernier PDF préparé pour ce conducteur et cette moto, s'il y en a un
    const { rows: [genere] } = await q.query(
      `SELECT g.id FROM contrat_genere g WHERE g.conducteur = $1 AND g.moto = $2 AND NOT EXISTS (SELECT 1 FROM contrat c WHERE c.genere = g.id)
       ORDER BY g.numero DESC LIMIT 1`, [d.conducteur, d.moto]);
    const { rows: [c] } = await q.query(
      `INSERT INTO contrat (moto, conducteur, debut, premiere_echeance, montant_total, montant_hebdo, taux_commission, penalite,
                            penalites_depuis, contrat_precedent, signe, genere)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      // Contrat commencé avant sa saisie : pas de pénalité sur le passé
      [d.moto, d.conducteur, p.debut, premiere.toISOString().slice(0, 10), p.montantTotal, p.montantHebdo, p.tauxCommission,
        p.penalite, p.debut < maintenant ? maintenant : null, d.precedent ?? null, d.signe, genere?.id ?? null]);
    await journaliser(q, s.id, 'contrat_cree', {
      moto: d.moto, investisseur: d.investisseur, conducteur: d.conducteur, details: { contrat: c.id, ...p },
    });
    await notifier(q, d.conducteur, 'Contrat actif',
      await ecrire(q, 'contrat_actif', { hebdo: fcfa(p.montantHebdo), debut: premiere.toISOString().slice(0, 10).split('-').reverse().join('/') }),
      { sms: true });
    return c.id;
  }

  @Post('contrats')
  creerContrat(@Moi() s: Session, @Body(new Valider(nouveauContrat)) b: z.infer<typeof nouveauContrat>) {
    return this.bd.tx((q) => this.commencerContrat(q, s, b));
  }

  private async commencerContrat(q: Requeteur, s: Session, b: z.infer<typeof nouveauContrat>, signe?: string | null) {
    const maintenant = horloge.maintenant();
    await q.query('SELECT 1 FROM moto WHERE id = $1 FOR UPDATE', [b.moto]);
    const [moto] = await chargerMotos(q, { moto: b.moto }, maintenant);
    if (!moto) throw new NotFoundException('Moto introuvable');
    if (moto.statut !== 'libre') throw new ConflictException("Cette moto n'est pas libre");
    const { rowCount: reservee } = await q.query('SELECT 1 FROM candidature WHERE moto = $1 AND conducteur <> $2', [b.moto, b.conducteur]);
    if (reservee) throw new ConflictException('Cette moto est réservée à un candidat. Libérez-la dans la page Candidatures.');
    const debut = b.debut ?? maintenant;
    const fin = moto.contrats.at(-1)?.parametres.arreteLe;
    if (fin && debut < fin) throw new BadRequestException('Le contrat précédent de cette moto se termine après ce début');
    const g = await this.parametres();
    const id = await this.insererContrat(q, s, {
      moto: moto.id, investisseur: moto.investisseur.id, conducteur: b.conducteur, signe: signe ?? null,
      parametres: {
        debut,
        ...(b.premiereEcheance && { premiereEcheance: new Date(`${b.premiereEcheance}T00:00:00Z`) }),
        montantTotal: b.montantTotal ?? g.montantTotal,
        montantHebdo: b.montantHebdo ?? g.montantHebdo,
        tauxCommission: b.tauxCommission ?? g.tauxCommission,
        penalite: g.penalite,
      },
    }, maintenant);
    await notifier(q, moto.investisseur.id, 'Nouveau contrat', `La moto ${moto.plaque} a un conducteur : le contrat est actif.`);
    return { id };
  }

  // Le contrat signé arrive : le candidat devient conducteur
  @Post('candidatures/:id/signer') @UseInterceptors(FileInterceptor('contrat', UN_FICHIER))
  signer(
    @Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(signature)) b: z.infer<typeof signature>,
    @UploadedFile() contrat?: Express.Multer.File,
  ) {
    return avecFichier(contrat, (enregistrer) => this.bd.tx(async (q) => {
      const { rows: [k] } = await q.query("SELECT moto FROM candidature WHERE conducteur = $1 AND statut = 'a_signer'", [id]);
      if (!k) throw new ConflictException("Réservez d'abord une moto à ce candidat");
      // Sans photo du papier, le contrat signé sur son téléphone suffit
      const signe = (await enregistrer(q)) ?? await documentSigne(q, id, k.moto);
      if (!signe) throw new BadRequestException('Ajoutez la photo ou le PDF du contrat signé, ou faites-le signer sur son téléphone');
      return this.commencerContrat(q, s, { ...b, moto: k.moto, conducteur: id }, signe);
    }));
  }

  private async arreter(q: Requeteur, contrat: string, conducteur: string, statut: 'remplace' | 'resilie', date: Date, motif: string) {
    await q.query('UPDATE contrat SET statut = $2, arrete_le = $3, motif_fin = $4 WHERE id = $1', [contrat, statut, date, motif]);
    await q.query('UPDATE utilisateur SET actif = false WHERE id = $1', [conducteur]);
    await q.query('DELETE FROM session WHERE utilisateur = $1', [conducteur]);
  }

  @Post('contrats/:id/remplacer') @UseInterceptors(FileInterceptor('signe', UN_FICHIER))
  remplacer(
    @Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(remplacement)) b: z.infer<typeof remplacement>,
    @UploadedFile() signe?: Express.Multer.File,
  ) {
    const maintenant = horloge.maintenant();
    const effet = b.dateEffet ?? maintenant;
    return avecFichier(signe, (enregistrer) => this.bd.tx(async (q) => {
      const { moto, contrat } = await verrouiller(q, id, maintenant);
      if (!estEnCours(contrat.statut)) throw new ConflictException("Ce contrat n'est pas en cours");
      if (b.conducteur === contrat.conducteur.id) throw new BadRequestException('Choisissez un autre conducteur');
      if (effet > maintenant) throw new BadRequestException("La date d'effet est dans le futur");
      if (effet <= contrat.parametres.debut || contrat.paiements.some((p) => p.date > effet)) {
        throw new BadRequestException("La date d'effet doit suivre le début du contrat et le dernier paiement");
      }
      // La situation à la date du changement
      const etat = (await chargerMotos(q, { moto: moto.id }, effet))[0]!.contrats.find((c) => c.id === id)!.etat;
      if (etat.resteAPayer === 0) throw new ConflictException('Le contrat est déjà payé : réglez les pénalités restantes');
      const g = await this.parametres();
      const motif = b.note ? `${b.motif} : ${b.note}` : b.motif;
      await this.arreter(q, id, contrat.conducteur.id, 'remplace', effet, motif);
      const a = contrat.parametres;
      const nouveau = await this.insererContrat(q, s, {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: b.conducteur, signe: (await enregistrer(q)) ?? await documentSigne(q, b.conducteur, moto.id),
        ...(b.type === 'reprise' && { precedent: id }),
        parametres: b.type === 'reprise'
          ? { debut: effet, montantTotal: etat.resteAPayer, montantHebdo: a.montantHebdo, tauxCommission: a.tauxCommission, penalite: a.penalite }
          : { debut: effet, ...g },
      }, maintenant);
      const laisse = { retard: etat.retard, penalites: etat.penalitesDues, surplus: etat.surplus };
      await q.query(
        "INSERT INTO evenement_moto (moto, type, note, auteur, date) VALUES ($1, 'changement_conducteur', $2, $3, $4)",
        [moto.id, motif, s.id, effet]);
      await journaliser(q, s.id, 'conducteur_remplace', {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id,
        details: { ancien: id, nouveau, motif, laisse },
      });
      await notifier(q, moto.investisseur.id, 'Changement de conducteur', `La moto ${moto.plaque} a un nouveau conducteur.`);
      return { id: nouveau, laisse };
    }));
  }

  @Post('contrats/:id/resilier') @HttpCode(204)
  async resilier(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(avecMotif)) b: z.infer<typeof avecMotif>) {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const { moto, contrat } = await verrouiller(q, id, maintenant);
      if (!estEnCours(contrat.statut)) throw new ConflictException("Ce contrat n'est pas en cours");
      await this.arreter(q, id, contrat.conducteur.id, 'resilie', maintenant, b.motif);
      await journaliser(q, s.id, 'contrat_resilie', {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id, details: { contrat: id, motif: b.motif },
      });
      await notifier(q, moto.investisseur.id, 'Contrat résilié', `Le contrat de la moto ${moto.plaque} est résilié : ${b.motif}`);
    });
  }

  // Pour un contrat terminé : rendre le surplus ou oublier la dette
  @Post('contrats/:id/solde-sortie') @HttpCode(204)
  async soldeSortie(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(soldeSortie)) b: z.infer<typeof soldeSortie>) {
    await this.bd.tx(async (q) => {
      const { moto, contrat } = await verrouiller(q, id, horloge.maintenant());
      if (estEnCours(contrat.statut)) throw new ConflictException('Ce contrat est encore en cours');
      const { surplus, montantDu } = contrat.etat;
      const valeur = b.action === 'rendre_surplus' ? surplus : montantDu;
      if (valeur <= 0) throw new ConflictException(b.action === 'rendre_surplus' ? 'Aucun surplus à rendre' : 'Aucune dette à annuler');
      if (b.action === 'rendre_surplus') {
        await q.query('UPDATE contrat SET surplus_rendu = surplus_rendu + $2 WHERE id = $1', [id, valeur]);
      } else {
        await q.query('UPDATE contrat SET dette_abandonnee = true WHERE id = $1', [id]);
      }
      await journaliser(q, s.id, b.action === 'rendre_surplus' ? 'surplus_rendu' : 'dette_abandonnee', {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id,
        details: { contrat: id, montant: valeur, motif: b.motif },
      });
    });
  }

  @Post('contrats/:id/penalites/:echeance/annuler') @HttpCode(204)
  async annulerPenalite(
    @Moi() s: Session, @Param('id', Identifiant) id: string, @Param('echeance', ParseIntPipe) echeance: number,
    @Body(new Valider(avecMotif)) b: z.infer<typeof avecMotif>,
  ) {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const { moto, contrat } = await verrouiller(q, id, maintenant);
      const p = contrat.etat.penalites.find((x) => x.echeance === echeance);
      if (!p) throw new NotFoundException('Aucune pénalité pour cette échéance');
      if (p.statut !== 'due') throw new ConflictException('Cette pénalité est déjà réglée ou annulée');
      await q.query('INSERT INTO penalite_annulee (contrat, echeance, motif, auteur) VALUES ($1, $2, $3, $4)', [id, echeance, b.motif, s.id]);
      await journaliser(q, s.id, 'penalite_annulee', {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id,
        details: { contrat: id, echeance, montant: p.montant, motif: b.motif },
      });
      await notifier(q, contrat.conducteur.id, 'Pénalité annulée', `La pénalité de ${fcfa(p.montant)} de la semaine ${echeance} est annulée.`);
      await actualiser(q, moto.id, s.id, maintenant);
    });
  }

  @Roles('gestionnaire', 'agent') @Post('motos/:id/evenements') @HttpCode(204)
  async evenement(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(evenement)) b: z.infer<typeof evenement>) {
    if (s.role === 'agent' && b.type !== 'relance') throw new ForbiddenException('Un agent ne peut noter que des relances');
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      await q.query('SELECT 1 FROM moto WHERE id = $1 FOR UPDATE', [id]);
      const [moto] = await chargerMotos(q, { moto: id }, maintenant);
      if (!moto) throw new NotFoundException('Moto introuvable');
      const c = moto.enCours;
      if (b.type === 'coupure' || b.type === 'remise_en_marche') {
        const [avant, apres] = b.type === 'coupure' ? ['actif', 'suspendu'] : ['suspendu', 'actif'];
        if (c?.statut !== avant) throw new ConflictException(b.type === 'coupure' ? "Cette moto n'a pas de contrat actif" : "Cette moto n'est pas suspendue");
        await q.query('UPDATE contrat SET statut = $2 WHERE id = $1', [c!.id, apres]);
        const texteEvenement = b.type === 'coupure' ? 'Moteur coupé : contrat suspendu.' : 'Moteur remis en marche : contrat actif.';
        await notifier(q, moto.investisseur.id, `Moto ${moto.plaque}`, texteEvenement);
        await notifier(q, c!.conducteur.id, `Moto ${moto.plaque}`, texteEvenement, { sms: true });
      }
      await q.query('INSERT INTO evenement_moto (moto, type, note, auteur, date) VALUES ($1, $2, $3, $4, $5)',
        [id, b.type, b.note ?? null, s.id, maintenant]);
      await journaliser(q, s.id, b.type, {
        moto: id, investisseur: moto.investisseur.id, ...(c && { conducteur: c.conducteur.id }), details: { note: b.note },
      });
    });
  }

  @Get('parametres')
  async parametres(): Promise<z.infer<typeof parametres> & z.infer<typeof collecte> & z.infer<typeof delai>> {
    const { rows: [p] } = await this.bd.pool.query(
      `SELECT montant_total AS "montantTotal", montant_hebdo AS "montantHebdo", taux_commission AS "tauxCommission", penalite, collecte,
              delai_reversement AS "delaiReversement" FROM parametres`);
    return p;
  }

  // Les contrats déjà signés ne changent pas
  @Put('parametres') @HttpCode(204)
  async modifierParametres(@Moi() s: Session, @Body(new Valider(parametres)) b: z.infer<typeof parametres>) {
    const avant = await this.parametres();
    await this.bd.tx(async (q) => {
      await q.query('UPDATE parametres SET montant_total = $1, montant_hebdo = $2, taux_commission = $3, penalite = $4',
        [b.montantTotal, b.montantHebdo, b.tauxCommission, b.penalite]);
      await journaliser(q, s.id, 'parametres_modifies', { details: { avant, apres: b } });
    });
  }

  @Put('parametres/delai-reversement') @HttpCode(204)
  async modifierDelai(@Moi() s: Session, @Body(new Valider(delai)) b: z.infer<typeof delai>) {
    const avant = await this.parametres();
    await this.bd.tx(async (q) => {
      await q.query('UPDATE parametres SET delai_reversement = $1', [b.delaiReversement]);
      await journaliser(q, s.id, 'parametres_modifies', { details: { avant: { delaiReversement: avant.delaiReversement }, apres: b } });
    });
  }

  @Put('parametres/collecte') @HttpCode(204)
  async modifierCollecte(@Moi() s: Session, @Body(new Valider(collecte)) b: z.infer<typeof collecte>) {
    const avant = await this.parametres();
    await this.bd.tx(async (q) => {
      await q.query('UPDATE parametres SET collecte = $1', [b.collecte]);
      await journaliser(q, s.id, 'parametres_modifies', { details: { avant: { collecte: avant.collecte }, apres: b } });
    });
  }
}
