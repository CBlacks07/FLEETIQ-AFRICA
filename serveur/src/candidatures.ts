import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, HttpException, NotFoundException, Param, Post, Put,
  UnauthorizedException, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { Auth, hacher, Moi, Public, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, jour, journaliser, notifier, notifierGestionnaire, telephone, texte, Valider } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos } from './etats.js';
import { avecFichiers, UN_FICHIER } from './fichiers.js';
import { ParMinute } from './limite.js';
import { Sms } from './sms.js';

type Statut = 'brouillon' | 'envoyee' | 'en_examen' | 'complement' | 'acceptee' | 'a_signer' | 'active' | 'refusee';

const PIECES = {
  visage: 'la photo de votre visage', identite_recto: "le recto de la pièce d'identité", identite_verso: "le verso de la pièce d'identité",
  permis: 'le permis de conduire', garant: "la pièce d'identité du garant",
};
const OBLIGATOIRES = {
  dateNaissance: 'la date de naissance', lieuNaissance: 'le lieu de naissance', adresse: "le quartier et l'adresse",
  experience: "l'expérience de conduite", pieceType: "le type de pièce d'identité", pieceIdentite: "le numéro de la pièce d'identité",
  pieceExpire: "la date de fin de la pièce d'identité", garantNom: 'le nom du garant', garantTelephone: 'le téléphone du garant',
  garantLien: 'le lien avec le garant', garantAdresse: 'le quartier du garant',
};

const CODES_PAR_JOUR = 5;
// Pour qu'un robot ne nous fasse pas payer des milliers de SMS
const CODES_POUR_TOUS = 300;
const ESSAIS_MAX = 5;
const PIECES_MAX = 40;

// L'inscription est ouverte à tous : on n'envoie des SMS qu'au Togo
const numeroTogo = telephone.pipe(z.string().regex(/^\+228\d{8}$/, 'Utilisez un numéro du Togo, à 8 chiffres'));
const demandeCode = z.object({ telephone: numeroTogo });
const inscription = z.object({
  telephone: numeroTogo, nom: texte.refine((v) => v.split(/\s+/).length >= 2, 'Donnez votre nom et vos prénoms, comme sur la pièce'), code: z.string().regex(/^\d{6}$/, 'Le code a 6 chiffres'),
  consentement: z.literal(true, 'Vous devez accepter les conditions'),
  appareil: z.string().max(100).optional(),
  nomAppareil: z.string().max(500).optional(),
});

// Le dossier peut être enregistré à moitié, on vérifie tout à l'envoi
const ouVide = <T extends z.ZodType>(schema: T) => z.union([z.literal(''), schema]).optional().transform((v) => v || null);
const dossier = z.object({
  nom: texte,
  dateNaissance: ouVide(jour),
  lieuNaissance: ouVide(texte),
  adresse: ouVide(texte),
  experience: ouVide(z.enum(['aucune', 'moins_1', '1_a_3', 'plus_3'])),
  pieceType: ouVide(z.enum(['cni', 'passeport', 'electeur', 'sejour'])),
  pieceIdentite: ouVide(texte),
  pieceExpire: ouVide(jour),
  permis: ouVide(texte),
  yas: ouVide(telephone),
  flooz: ouVide(telephone),
  garantNom: ouVide(texte),
  garantTelephone: ouVide(telephone),
  garantLien: ouVide(texte),
  garantAdresse: ouVide(texte),
});
// À l'envoi, le candidat certifie ses informations et l'accord de son garant
const declaration = z.object({
  exact: z.literal(true, 'Certifiez que vos informations sont exactes'),
  garantInforme: z.literal(true, 'Confirmez que votre garant est d’accord'),
});
const avecMessage = z.object({ message: texte });
const choixMoto = z.object({ moto: z.uuid(), message: texte.optional() });

export async function ajouterEtape(q: Requeteur, conducteur: string, statut: Statut, auteur: string, message?: string) {
  await q.query('INSERT INTO candidature_etape (conducteur, statut, message, auteur) VALUES ($1, $2, $3, $4)', [conducteur, statut, message ?? null, auteur]);
}

async function lireDossier(q: Requeteur, id: string) {
  const { rows: [c] } = await q.query(
    `SELECT k.statut, k.envoyee_le AS "envoyeeLe", u.nom, u.telephone, d.date_naissance AS "dateNaissance", d.lieu_naissance AS "lieuNaissance",
            d.adresse, d.experience, d.piece_type AS "pieceType", d.piece_identite AS "pieceIdentite", d.piece_expire AS "pieceExpire",
            d.permis, d.yas, d.flooz, d.garant_nom AS "garantNom", d.garant_telephone AS "garantTelephone",
            d.garant_lien AS "garantLien", d.garant_adresse AS "garantAdresse", k.declaration_le AS "declarationLe"
     FROM candidature k JOIN conducteur d ON d.id = k.conducteur JOIN utilisateur u ON u.id = d.id WHERE k.conducteur = $1`, [id]);
  if (!c) return null;
  const { rows: pieces } = await q.query(
    `SELECT p.type, p.fichier, f.type = 'application/pdf' AS pdf FROM conducteur_piece p JOIN fichier f ON f.id = p.fichier
     WHERE p.conducteur = $1 AND p.remplacee_le IS NULL`, [id]);
  const { rows: etapes } = await q.query(
    'SELECT id, statut, message, cree_le AS date FROM candidature_etape WHERE conducteur = $1 ORDER BY id DESC', [id]);
  return { ...c, pieces, etapes };
}

@Controller('auth/inscription')
@Public()
export class InscriptionController {
  constructor(private readonly bd: Bd, private readonly sms: Sms, private readonly auth: Auth) {}

  // La réponse est la même si le numéro a déjà un compte, pour ne pas dire qui est inscrit
  @ParMinute(10) @Post('code') @HttpCode(204)
  async code(@Body(new Valider(demandeCode)) b: z.infer<typeof demandeCode>) {
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const message = await this.bd.tx(async (q) => {
      // Une demande à la fois, sinon deux demandes ensemble passeraient la limite
      await q.query('SELECT pg_advisory_xact_lock(721002)');
      const { rows: [n] } = await q.query(
        `SELECT count(*) AS tous, count(*) FILTER (WHERE telephone = $1) AS jour,
                count(*) FILTER (WHERE telephone = $1 AND cree_le > now() - interval '1 minute') AS minute
         FROM inscription_code WHERE cree_le > now() - interval '1 day'`, [b.telephone]);
      if (n.minute >= 1 || n.jour >= CODES_PAR_JOUR) return null;
      if (n.tous >= CODES_POUR_TOUS) throw new HttpException({ statusCode: 429, message: "Trop d'inscriptions aujourd'hui. Réessayez demain." }, 429);
      const compte = (await q.query('SELECT 1 FROM utilisateur WHERE telephone = $1', [b.telephone])).rowCount === 1;
      await q.query("INSERT INTO inscription_code (telephone, code_hash, expire_le, utilise) VALUES ($1, $2, now() + interval '10 minutes', $3)",
        [b.telephone, hacher(`${b.telephone}:${code}`), compte]);
      return compte
        ? 'Fleetiq Africa : ce numéro a déjà un compte. Connectez-vous, sans vous inscrire à nouveau.'
        : `Fleetiq Africa, votre code d'inscription : ${code}. Ne le donnez à personne.`;
    });
    if (message) await this.sms.envoyer(b.telephone, message);
  }

  @ParMinute(20) @Post()
  async inscrire(@Body(new Valider(inscription)) b: z.infer<typeof inscription>) {
    const { rows: [c] } = await this.bd.pool.query(
      `UPDATE inscription_code SET essais = essais + 1, utilise = (code_hash = $2)
       WHERE id = (SELECT id FROM inscription_code WHERE telephone = $1 ORDER BY id DESC LIMIT 1)
         AND NOT utilise AND expire_le > now() AND essais < $3
       RETURNING utilise`, [b.telephone, hacher(`${b.telephone}:${b.code}`), ESSAIS_MAX]);
    if (!c?.utilise) throw new UnauthorizedException('Code incorrect ou trop ancien');
    return this.bd.tx(async (q) => {
      const { rows: [u] } = await q.query(
        "INSERT INTO utilisateur (nom, telephone, role) VALUES ($1, $2, 'conducteur') RETURNING id, nom, role", [b.nom, b.telephone]);
      await q.query('INSERT INTO conducteur (id) VALUES ($1)', [u.id]);
      await q.query('INSERT INTO candidature (conducteur) VALUES ($1)', [u.id]);
      await journaliser(q, u.id, 'candidat_inscrit', { conducteur: u.id });
      return { ...(await this.auth.ouvrirAvecAppareil(q, u.id, { cle: b.appareil, nom: b.nomAppareil })), utilisateur: u };
    });
  }
}

@Controller('conducteur/candidature')
@Roles('conducteur')
export class CandidatController {
  constructor(private readonly bd: Bd) {}

  @Get()
  async lire(@Moi() s: Session) {
    return { candidature: await this.bd.lire((q) => lireDossier(q, s.id)) };
  }

  // Une fois le dossier envoyé, le candidat n'y touche plus, sauf si on lui demande un complément
  private async ouvert(q: Requeteur, id: string): Promise<'brouillon' | 'complement'> {
    const { rows: [c] } = await q.query('SELECT statut FROM candidature WHERE conducteur = $1 FOR UPDATE', [id]);
    if (!c) throw new NotFoundException('Aucune candidature');
    if (c.statut !== 'brouillon' && c.statut !== 'complement') throw new ConflictException('Votre dossier est déjà envoyé, vous ne pouvez plus le modifier');
    return c.statut;
  }

  @Put() @HttpCode(204)
  async enregistrer(@Moi() s: Session, @Body(new Valider(dossier)) b: z.infer<typeof dossier>) {
    await this.bd.tx(async (q) => {
      await this.ouvert(q, s.id);
      await q.query('UPDATE utilisateur SET nom = $2 WHERE id = $1', [s.id, b.nom]);
      await q.query(
        `UPDATE conducteur SET date_naissance = $2, lieu_naissance = $3, adresse = $4, experience = $5, piece_identite = $6, permis = $7,
           yas = $8, flooz = $9, garant_nom = $10, garant_telephone = $11, piece_type = $12, piece_expire = $13, garant_lien = $14, garant_adresse = $15
         WHERE id = $1`,
        [s.id, b.dateNaissance, b.lieuNaissance, b.adresse, b.experience, b.pieceIdentite, b.permis, b.yas, b.flooz, b.garantNom, b.garantTelephone,
          b.pieceType, b.pieceExpire, b.garantLien, b.garantAdresse]);
    });
  }

  @ParMinute(20) @Post('pieces/:type') @UseInterceptors(FileInterceptor('fichier', UN_FICHIER))
  async piece(@Moi() s: Session, @Param('type') type: string, @UploadedFile() f?: Express.Multer.File) {
    if (!Object.hasOwn(PIECES, type)) throw new NotFoundException('Pièce inconnue');
    if (!f) throw new BadRequestException('Choisissez une photo');
    return avecFichiers([f], (enregistrer) => this.bd.tx(async (q) => {
      await this.ouvert(q, s.id);
      const { rows: [n] } = await q.query('SELECT count(*) AS total FROM conducteur_piece WHERE conducteur = $1', [s.id]);
      if (n.total >= PIECES_MAX) throw new ConflictException('Trop de photos envoyées. Appelez le gestionnaire.');
      const [id] = await enregistrer(q);
      await q.query('UPDATE conducteur_piece SET remplacee_le = now() WHERE conducteur = $1 AND type = $2 AND remplacee_le IS NULL', [s.id, type]);
      await q.query('INSERT INTO conducteur_piece (fichier, conducteur, type) VALUES ($1, $2, $3)', [id, s.id, type]);
      const { rows: [r] } = await q.query("SELECT type = 'application/pdf' AS pdf FROM fichier WHERE id = $1", [id]);
      return { type, fichier: id, pdf: r.pdf as boolean };
    }), type === 'visage');
  }

  @Post('envoyer') @HttpCode(204)
  async envoyer(@Moi() s: Session, @Body(new Valider(declaration)) _b: z.infer<typeof declaration>) {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const premier = (await this.ouvert(q, s.id)) === 'brouillon';
      const d = (await lireDossier(q, s.id))!;
      const manque = [
        ...Object.entries(OBLIGATOIRES).filter(([champ]) => !d[champ]),
        ...Object.entries(PIECES).filter(([type]) => !d.pieces.some((p: { type: string }) => p.type === type)),
      ].map(([, nom]) => nom);
      if (manque.length) throw new BadRequestException(`Il manque : ${manque.join(', ')}.`);
      // Les dates sont en texte, 2008-12-08 vient après 2008-12-07
      const majorite = `${maintenant.getUTCFullYear() - 18}${maintenant.toISOString().slice(4, 10)}`;
      if (d.dateNaissance > majorite) throw new BadRequestException('Il faut avoir 18 ans pour devenir conducteur');
      if (d.garantTelephone === d.telephone) throw new BadRequestException('Le garant doit avoir un autre numéro que le vôtre');
      if (d.pieceExpire <= maintenant.toISOString().slice(0, 10)) throw new BadRequestException('Votre pièce d’identité est expirée. Faites-la refaire, puis renvoyez votre dossier.');

      // Un dossier complété revient directement en examen
      const statut = premier ? 'envoyee' : 'en_examen';
      await q.query('UPDATE candidature SET statut = $2, envoyee_le = coalesce(envoyee_le, $3), declaration_le = $3 WHERE conducteur = $1', [s.id, statut, maintenant]);
      await ajouterEtape(q, s.id, statut, s.id, premier ? undefined : 'Dossier complété par le candidat');
      await journaliser(q, s.id, premier ? 'candidature_envoyee' : 'candidature_completee', { conducteur: s.id });
      await notifier(q, s.id, premier ? 'Candidature envoyée' : 'Dossier complété',
        'Nous avons bien reçu votre dossier. Vous serez prévenu de la suite ici et par SMS.', { sms: true });
      await notifierGestionnaire(q, premier ? 'Nouvelle candidature' : 'Dossier complété', `${d.nom} a envoyé son dossier de conducteur.`);
    });
  }
}

interface Suite { depuis: Statut[]; vers: Statut; titre: string; texte: string; message?: string | undefined; moto?: string }

@Controller('candidatures')
@Roles('gestionnaire')
export class CandidaturesController {
  constructor(private readonly bd: Bd) {}

  @Get()
  async liste() {
    const { rows } = await this.bd.pool.query(
      `SELECT k.conducteur AS id, k.statut, u.nom, u.telephone, d.adresse, k.envoyee_le AS "envoyeeLe", m.plaque, p.fichier AS photo
       FROM candidature k JOIN conducteur d ON d.id = k.conducteur JOIN utilisateur u ON u.id = d.id LEFT JOIN moto m ON m.id = k.moto
       LEFT JOIN conducteur_piece p ON p.conducteur = d.id AND p.type = 'visage' AND p.remplacee_le IS NULL
       WHERE k.statut NOT IN ('brouillon', 'active') ORDER BY k.envoyee_le`);
    return rows;
  }

  @Get(':id')
  dossier(@Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => {
      const d = await lireDossier(q, id);
      if (!d || d.statut === 'brouillon') throw new NotFoundException('Candidature introuvable');
      const { rows: [moto] } = await q.query('SELECT m.id, m.plaque FROM candidature k JOIN moto m ON m.id = k.moto WHERE k.conducteur = $1', [id]);
      const { rows: [contrat] } = await q.query(
        'SELECT c.signe, m.id AS moto, m.plaque FROM contrat c JOIN moto m ON m.id = c.moto WHERE c.conducteur = $1 AND c.signe IS NOT NULL ORDER BY c.debut DESC LIMIT 1', [id]);
      const { rows: prises } = await q.query('SELECT moto FROM candidature WHERE moto IS NOT NULL');
      const motos = d.statut === 'acceptee' || d.statut === 'a_signer' ? await chargerMotos(q, {}, horloge.maintenant()) : [];
      return {
        id, ...d, moto: moto ?? null, contrat: contrat ?? null,
        motosLibres: motos.filter((m) => m.statut === 'libre' && !prises.some((p) => p.moto === m.id))
          .map((m) => ({ id: m.id, plaque: m.plaque, investisseur: m.investisseur.nom })),
      };
    });
  }

  private async avancer(q: Requeteur, s: Session, id: string, n: Suite) {
    const { rows: [k] } = await q.query('SELECT statut FROM candidature WHERE conducteur = $1 FOR UPDATE', [id]);
    if (!k || k.statut === 'brouillon') throw new NotFoundException('Candidature introuvable');
    if (!n.depuis.includes(k.statut)) throw new ConflictException("Ce dossier a changé d'état entre-temps. Rechargez la page.");
    await q.query('UPDATE candidature SET statut = $2, moto = $3 WHERE conducteur = $1', [id, n.vers, n.moto ?? null]);
    await ajouterEtape(q, id, n.vers, s.id, n.message);
    await journaliser(q, s.id, `candidature_${n.vers}`, { conducteur: id, ...(n.moto && { moto: n.moto }), details: { message: n.message } });
    await notifier(q, id, n.titre, n.texte, { sms: true });
  }

  // Sert aussi à reprendre un dossier refusé par erreur
  @Post(':id/examiner') @HttpCode(204)
  async examiner(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx((q) => this.avancer(q, s, id, {
      depuis: ['envoyee', 'refusee'], vers: 'en_examen', titre: 'Candidature en examen', texte: 'Le gestionnaire étudie votre dossier.',
    }));
  }

  @Post(':id/accepter') @HttpCode(204)
  async accepter(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx((q) => this.avancer(q, s, id, {
      depuis: ['envoyee', 'en_examen'], vers: 'acceptee', titre: 'Candidature acceptée',
      texte: "Bonne nouvelle, votre candidature est acceptée. Nous vous préviendrons dès qu'une moto vous est réservée.",
    }));
  }

  @Post(':id/complement') @HttpCode(204)
  async complement(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(avecMessage)) b: z.infer<typeof avecMessage>) {
    await this.bd.tx((q) => this.avancer(q, s, id, {
      depuis: ['envoyee', 'en_examen'], vers: 'complement', titre: 'Dossier à compléter', message: b.message,
      texte: `Il faut compléter votre dossier dans l'application, puis le renvoyer. Message du gestionnaire : ${b.message}`,
    }));
  }

  @Post(':id/refuser') @HttpCode(204)
  async refuser(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(avecMessage)) b: z.infer<typeof avecMessage>) {
    await this.bd.tx((q) => this.avancer(q, s, id, {
      depuis: ['envoyee', 'en_examen', 'complement', 'acceptee', 'a_signer'], vers: 'refusee', titre: 'Candidature refusée', message: b.message,
      texte: `Votre candidature n'est pas retenue. Motif : ${b.message}`,
    }));
  }

  // Réserve une moto, ou en change avant la signature
  @Post(':id/moto') @HttpCode(204)
  async reserver(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(choixMoto)) b: z.infer<typeof choixMoto>) {
    await this.bd.tx(async (q) => {
      await q.query('SELECT 1 FROM moto WHERE id = $1 FOR UPDATE', [b.moto]);
      const [moto] = await chargerMotos(q, { moto: b.moto }, horloge.maintenant());
      if (!moto) throw new NotFoundException('Moto introuvable');
      if (moto.statut !== 'libre') throw new ConflictException("Cette moto n'est pas libre");
      await this.avancer(q, s, id, {
        depuis: ['acceptee', 'a_signer'], vers: 'a_signer', moto: b.moto, message: b.message, titre: 'Contrat à signer',
        texte: `Une moto vous est réservée, il reste à signer le contrat. ${b.message ?? 'Le gestionnaire vous dira quand venir.'}`,
      });
    });
  }

  @Post(':id/liberer') @HttpCode(204)
  async liberer(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(avecMessage)) b: z.infer<typeof avecMessage>) {
    await this.bd.tx((q) => this.avancer(q, s, id, {
      depuis: ['a_signer'], vers: 'acceptee', titre: 'Moto plus réservée', message: b.message,
      texte: `La moto ne vous est plus réservée, mais votre candidature reste acceptée. Motif : ${b.message}`,
    }));
  }
}
