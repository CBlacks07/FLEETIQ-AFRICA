import {
  BadRequestException, Body, ConflictException, Controller, Get, Headers, HttpCode, HttpException, Ip, NotFoundException, Param, Post, StreamableFile,
} from '@nestjs/common';
import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import { hacher, Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, journaliser, notifierGestionnaire, Valider } from './commun.js';
import { horloge } from './config.js';
import { dessinerContrat, enBuffer, numeroContrat, remplir, type Valeurs } from './contrat-pdf.js';
import { avecFichiers, lireFichier } from './fichiers.js';
import { Sms } from './sms.js';

// A12 : le conducteur signe son contrat sur son téléphone, en plus de l'exemplaire papier.
// Il lit le contrat, signe au doigt, confirme avec un code reçu par SMS ; on garde un PDF signé avec la preuve

const ESSAIS_MAX = 5;
const IMAGE_MAX = 300 * 1024;

interface Genere { id: string; numero: number; cree_le: Date; valeurs: Valeurs; texte: string; plaque: string }

// Le contrat à signer : le dernier préparé pour lui et pas encore devenu un contrat actif
async function aSigner(q: Requeteur, conducteur: string, id?: string): Promise<Genere | null> {
  const { rows: [g] } = await q.query(
    `SELECT g.id, g.numero, g.cree_le, g.valeurs, m.texte, mo.plaque
     FROM contrat_genere g JOIN modele_contrat m ON m.version = g.modele JOIN moto mo ON mo.id = g.moto
     WHERE g.conducteur = $1 AND ($2::uuid IS NULL OR g.id = $2)
       AND NOT EXISTS (SELECT 1 FROM contrat c WHERE c.genere = g.id)
     ORDER BY g.numero DESC LIMIT 1`, [conducteur, id ?? null]);
  return g ?? null;
}

// Ce que le conducteur a lu : le numéro et le texte rempli. La moindre virgule changée change l'empreinte
export function empreinteContrat(g: Pick<Genere, 'numero' | 'cree_le' | 'valeurs' | 'texte'>): string {
  const numero = numeroContrat(g.numero, g.cree_le);
  return createHash('sha256').update(`${numero}\n${remplir(g.texte, { ...g.valeurs, numero })}`).digest('hex');
}

// Le PDF signé, si le conducteur a signé sur son téléphone ce contrat préparé
export async function signatureDe(q: Requeteur, genere: string): Promise<{ document: string; le: Date } | null> {
  const { rows: [s] } = await q.query('SELECT document, signe_le FROM signature_contrat WHERE genere = $1', [genere]);
  return s ? { document: s.document, le: s.signe_le } : null;
}

const signer = z.object({
  code: z.string().regex(/^\d{6}$/, 'Le code a 6 chiffres'),
  lu: z.literal(true, 'Cochez la case pour dire que vous avez lu le contrat'),
  image: z.string().max(Math.ceil(IMAGE_MAX * 1.4)).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'La signature est illisible, recommencez'),
});

@Controller('signature')
@Roles('conducteur')
export class SignatureController {
  constructor(private readonly bd: Bd, private readonly sms: Sms) {}

  @Get()
  async etat(@Moi() s: Session) {
    return this.bd.lire(async (q) => {
      const g = await aSigner(q, s.id);
      const { rows: [u] } = await q.query('SELECT telephone FROM utilisateur WHERE id = $1', [s.id]);
      if (!g) return { contrat: null, telephone: u.telephone };
      const signe = await signatureDe(q, g.id);
      return {
        telephone: u.telephone,
        contrat: {
          id: g.id, numero: numeroContrat(g.numero, g.cree_le), plaque: g.plaque, signeLe: signe?.le ?? null,
          montantHebdo: g.valeurs.montant_hebdo ?? null, semaines: g.valeurs.semaines ?? null, debut: g.valeurs.date_debut ?? null,
        },
      };
    });
  }

  // Le contrat à lire, ou le PDF signé une fois signé
  @Get(':id/pdf')
  async pdf(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => {
      const { rows: [g] } = await q.query(
        `SELECT g.id, g.numero, g.cree_le, g.valeurs, m.texte FROM contrat_genere g JOIN modele_contrat m ON m.version = g.modele
         WHERE g.id = $1 AND g.conducteur = $2`, [id, s.id]);
      if (!g) throw new NotFoundException('Contrat introuvable');
      const numero = numeroContrat(g.numero, g.cree_le);
      const signe = await signatureDe(q, id);
      const flux = signe ? await lireFichier(q, signe.document) : dessinerContrat({ numero, texte: g.texte, valeurs: { ...g.valeurs, numero } });
      if (!flux) throw new NotFoundException('Document introuvable');
      return new StreamableFile(flux, { type: 'application/pdf', disposition: `inline; filename="contrat-${numero}${signe ? '-signe' : ''}.pdf"` });
    });
  }

  // Un code par minute, 5 par jour : de quoi se tromper sans permettre d'inonder le téléphone
  @Post(':id/code') @HttpCode(204)
  async code(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const { telephone, numero } = await this.bd.tx(async (q) => {
      const g = await aSigner(q, s.id, id);
      if (!g) throw new NotFoundException('Aucun contrat à signer');
      if (await signatureDe(q, id)) throw new ConflictException('Ce contrat est déjà signé');
      await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const { rows: [n] } = await q.query(
        `SELECT count(*) FILTER (WHERE cree_le > now() - interval '1 minute')::int AS minute, count(*)::int AS jour
         FROM code_signature WHERE genere = $1 AND cree_le > now() - interval '1 day'`, [id]);
      if (n.minute >= 1) throw new HttpException({ statusCode: 429, message: 'Un code vient de partir. Attendez une minute avant d’en demander un autre.' }, 429);
      if (n.jour >= 5) throw new HttpException({ statusCode: 429, message: 'Trop de codes demandés aujourd’hui. Réessayez demain ou appelez le gestionnaire.' }, 429);
      await q.query("INSERT INTO code_signature (genere, code_hash, expire_le) VALUES ($1, $2, now() + interval '10 minutes')", [id, hacher(`${id}:${code}`)]);
      const { rows: [u] } = await q.query('SELECT telephone FROM utilisateur WHERE id = $1', [s.id]);
      return { telephone: u.telephone as string, numero: numeroContrat(g.numero, g.cree_le) };
    });
    await this.sms.envoyer(telephone, `Fleetiq Africa : code pour signer le contrat ${numero} : ${code}. Ne le donnez à personne, même au gestionnaire.`);
  }

  @Post(':id') @HttpCode(204)
  async signer(
    @Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(signer)) b: z.infer<typeof signer>,
    @Ip() ip: string, @Headers('x-appareil') appareil?: string,
  ) {
    const image = Buffer.from(b.image.slice(b.image.indexOf(',') + 1), 'base64');
    if (image.length > IMAGE_MAX || !image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      throw new BadRequestException('La signature est illisible, recommencez');
    }
    // Le code se vérifie à part : un essai raté compte même si la suite échoue
    const { rows: [c] } = await this.bd.pool.query(
      `UPDATE code_signature SET essais = essais + 1, utilise = (code_hash = $2)
       WHERE id = (SELECT id FROM code_signature WHERE genere = $1 ORDER BY id DESC LIMIT 1)
         AND NOT utilise AND expire_le > now() AND essais < $3
       RETURNING utilise, essais`, [id, hacher(`${id}:${b.code}`), ESSAIS_MAX]);
    if (!c) throw new BadRequestException('Ce code n’est plus valable. Demandez-en un nouveau.');
    if (!c.utilise) {
      const reste = ESSAIS_MAX - c.essais;
      throw new BadRequestException(reste > 0 ? `Code incorrect. Encore ${reste} essai${reste > 1 ? 's' : ''}.` : 'Code incorrect. Demandez-en un nouveau.');
    }

    const maintenant = horloge.maintenant();
    const g = await this.bd.lire((q) => aSigner(q, s.id, id));
    if (!g) throw new NotFoundException('Aucun contrat à signer');
    const { rows: [u] } = await this.bd.pool.query('SELECT telephone FROM utilisateur WHERE id = $1', [s.id]);
    const numero = numeroContrat(g.numero, g.cree_le);
    const empreinte = empreinteContrat(g);
    const preuve = { image, le: maintenant, telephone: u.telephone as string, empreinte, ip: ip || null, appareil: appareil?.slice(0, 300) ?? null };
    const pdf = await enBuffer(dessinerContrat({ numero, texte: g.texte, valeurs: { ...g.valeurs, numero }, signature: preuve }));

    const fichiers = [
      { buffer: image, originalname: `signature-${numero}.png`, size: image.length },
      { buffer: pdf, originalname: `contrat-${numero}-signe.pdf`, size: pdf.length },
    ] as Express.Multer.File[];
    await avecFichiers(fichiers, (enregistrer) => this.bd.tx(async (q) => {
      await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      if (await signatureDe(q, id)) throw new ConflictException('Ce contrat est déjà signé');
      const [img, doc] = await enregistrer(q);
      await q.query(
        `INSERT INTO signature_contrat (genere, conducteur, image, document, empreinte, telephone, ip, appareil, signe_le)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, s.id, img, doc, empreinte, preuve.telephone, preuve.ip, preuve.appareil, maintenant]);
      await journaliser(q, s.id, 'contrat_signe_telephone', { conducteur: s.id, details: { numero, empreinte } });
      await notifierGestionnaire(q, 'Contrat signé sur téléphone',
        `${s.nom} a signé le contrat ${numero} (moto ${g.plaque}) sur son téléphone. Vous pouvez l’activer depuis son dossier.`, { sms: true });
    }));
  }
}

// Pour activer le contrat sans photo du papier : le PDF signé sur téléphone du dernier contrat préparé
export async function documentSigne(q: Requeteur, conducteur: string, moto: string): Promise<string | null> {
  const { rows: [s] } = await q.query(
    `SELECT s.document FROM contrat_genere g LEFT JOIN signature_contrat s ON s.genere = g.id
     WHERE g.conducteur = $1 AND g.moto = $2 AND NOT EXISTS (SELECT 1 FROM contrat c WHERE c.genere = g.id)
     ORDER BY g.numero DESC LIMIT 1`, [conducteur, moto]);
  return s?.document ?? null;
}
