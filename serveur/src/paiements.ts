import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, HttpCode, Injectable, Logger,
  NotFoundException, Param, Post, Req, UnauthorizedException, UploadedFile, UseInterceptors, type RawBodyRequest,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Moi, Public, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { dateFr, fcfa, Identifiant, instant, journaliser, montant, montantOuTexte, notifier, notifierGestionnaire, telephone, texte, Valider } from './commun.js';
import { config, horloge } from './config.js';
import { chargerMotos, estEnCours, type ContratCalcule, type Mode, type MotoCalculee } from './etats.js';
import { avecFichier, UN_FICHIER } from './fichiers.js';
import { ecrire } from './messages.js';
import { annulerReinvestissement, ouvrirReinvestissement } from './reinvestissements.js';

const NOM_MODE: Record<Mode, string> = { yas: 'YAS', flooz: 'Flooz', especes: 'espèces' };
const JOUR = 86_400_000;

// L'id vient de l'application : si elle renvoie la demande, on ne paie pas deux fois
const demandeMobile = z.object({ id: z.uuid(), montant, mode: z.enum(['yas', 'flooz']), numero: telephone.optional() });
const demandeEspeces = z.object({ id: z.uuid(), contrat: z.uuid(), montant: montantOuTexte, date: instant.optional() });
const avecMotif = z.object({ motif: texte });
const remise = z.object({ paiements: z.array(z.uuid()).min(1).max(1000) });
const confirmation = z.object({
  reference: z.uuid(),
  statut: z.enum(['reussi', 'echoue']),
  montant: z.number().int(),
  frais: z.number().int().min(0).default(0),
  referenceOperateur: z.string().min(1).optional(),
  date: instant,
}).refine((c) => c.statut === 'echoue' || c.referenceOperateur !== undefined, 'Référence opérateur attendue');
const simulation = z.object({ statut: z.enum(['reussi', 'echoue']) });

export const signer = (corps: Buffer | string) => createHmac('sha256', config.SECRET_WEBHOOK).update(corps).digest('hex');

// Bloque la moto pour que deux paiements ne passent pas en même temps
export async function verrouiller(q: Requeteur, contratId: string, maintenant: Date) {
  const { rows: [c] } = await q.query('SELECT moto FROM contrat WHERE id = $1', [contratId]);
  if (!c) throw new NotFoundException('Contrat introuvable');
  await q.query('SELECT 1 FROM moto WHERE id = $1 FOR UPDATE', [c.moto]);
  const moto = (await chargerMotos(q, { moto: c.moto }, maintenant))[0]!;
  return { moto, contrat: moto.contrats.find((x) => x.id === contratId)! };
}

// Passe le contrat en soldé si tout est payé
export async function actualiser(q: Requeteur, motoId: string, auteur: string | null, maintenant: Date): Promise<MotoCalculee> {
  const moto = (await chargerMotos(q, { moto: motoId }, maintenant))[0]!;
  for (const c of moto.contrats) {
    const trace = { moto: moto.id, investisseur: moto.investisseur.id, conducteur: c.conducteur.id };
    if (estEnCours(c.statut) && c.etat.solde) {
      await q.query("UPDATE contrat SET statut = 'solde' WHERE id = $1", [c.id]);
      await journaliser(q, auteur, 'contrat_solde', trace);
      await notifier(q, c.conducteur.id, 'Contrat soldé', await ecrire(q, 'contrat_solde', { plaque: moto.plaque, nom: c.conducteur.nom }), { sms: true });
      await notifier(q, moto.investisseur.id, 'Contrat soldé', `Le contrat de la moto ${moto.plaque} est entièrement payé.`);
      const reste = c.etat.surplus > 0 ? ` Surplus à rendre au conducteur : ${fcfa(c.etat.surplus)}.` : '';
      await ouvrirReinvestissement(q, c.id, moto.investisseur.id, moto.id);
      await notifierGestionnaire(q, 'Contrat soldé', `${moto.plaque}, ${c.conducteur.nom}.${reste} Proposez à ${moto.investisseur.nom} de financer une nouvelle moto, depuis l'accueil.`);
    } else if (c.statut === 'solde' && !c.etat.solde) {
      await q.query("UPDATE contrat SET statut = 'actif' WHERE id = $1", [c.id]);
      await journaliser(q, auteur, 'contrat_rouvert', trace);
      await annulerReinvestissement(q, c.id);
    }
  }
  return (await chargerMotos(q, { moto: motoId }, maintenant))[0]!;
}

// Le plus que le conducteur peut encore verser
export const maximum = (c: ContratCalcule) => (estEnCours(c.statut) ? c.etat.resteAPayer + c.etat.penalitesDues - c.etat.surplus : c.etat.montantDu);

@Injectable()
export class Paiements {
  private readonly log = new Logger('Paiements');
  constructor(private readonly bd: Bd) {}

  private verifierPlafond(c: ContratCalcule, montantVerse: number) {
    const max = maximum(c);
    if (max <= 0) throw new ConflictException('Rien à payer sur ce contrat');
    if (montantVerse > max) throw new BadRequestException(`Montant trop élevé : il reste ${fcfa(max)} à payer`);
  }

  private async dejaRecu(q: Requeteur, d: { id: string; montant: number; mode: Mode; contrat: string }): Promise<boolean> {
    const { rows: [p] } = await q.query('SELECT contrat, montant, mode FROM paiement WHERE id = $1', [d.id]);
    if (!p) return false;
    if (p.contrat !== d.contrat || p.montant !== d.montant || p.mode !== d.mode) {
      throw new ConflictException('Identifiant de paiement déjà utilisé');
    }
    return true;
  }

  async lancerMobile(s: Session, d: z.infer<typeof demandeMobile>) {
    const maintenant = horloge.maintenant();
    return this.bd.tx(async (q) => {
      const { rows: [c] } = await q.query(
        `SELECT c.id, d.yas, d.flooz, u.telephone FROM contrat c
         JOIN conducteur d ON d.id = c.conducteur JOIN utilisateur u ON u.id = d.id
         WHERE c.conducteur = $1 AND (c.statut IN ('actif', 'suspendu') OR EXISTS (SELECT 1 FROM paiement WHERE id = $2 AND contrat = c.id))
         ORDER BY c.debut DESC LIMIT 1`, [s.id, d.id]);
      if (!c) throw new ConflictException('Aucun contrat en cours');
      const { moto, contrat } = await verrouiller(q, c.id, maintenant);
      if (!(await this.dejaRecu(q, { ...d, contrat: c.id }))) {
        this.verifierPlafond(contrat, d.montant);
        const numero = d.numero ?? c[d.mode] ?? c.telephone;
        // TODO : appeler le vrai agrégateur ici
        await q.query(
          `INSERT INTO paiement (id, contrat, montant, mode, statut, lance_le, numero, saisi_par)
           VALUES ($1, $2, $3, $4, 'en_attente', $5, $6, $7)`,
          [d.id, c.id, d.montant, d.mode, maintenant, numero, s.id]);
        await journaliser(q, s.id, 'paiement_lance', {
          moto: moto.id, investisseur: moto.investisseur.id, conducteur: s.id,
          details: { paiement: d.id, montant: d.montant, mode: d.mode },
        });
      }
      const { rows: [p] } = await q.query('SELECT id, montant, mode, statut FROM paiement WHERE id = $1', [d.id]);
      return p;
    });
  }

  // Un paiement mobile n'est validé que par la réponse de l'opérateur
  async confirmer(c: z.infer<typeof confirmation>): Promise<void> {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const { rows: [ref] } = await q.query("SELECT contrat FROM paiement WHERE id = $1 AND mode <> 'especes'", [c.reference]);
      if (!ref) throw new NotFoundException('Paiement inconnu');
      const { moto, contrat } = await verrouiller(q, ref.contrat, maintenant);
      const { rows: [p] } = await q.query('SELECT * FROM paiement WHERE id = $1 FOR UPDATE', [c.reference]);
      if (p.statut === 'reussi') return; // confirmation reçue deux fois
      const trace = {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id,
        details: { paiement: p.id, montant: p.montant, mode: p.mode, recu: c },
      };
      if (c.statut === 'echoue') {
        if (p.statut === 'echoue') return;
        await q.query("UPDATE paiement SET statut = 'echoue' WHERE id = $1", [p.id]);
        await journaliser(q, null, 'paiement_echoue', trace);
        await notifier(q, contrat.conducteur.id, 'Paiement échoué', `Votre paiement de ${fcfa(p.montant)} n'est pas passé. Rien n'a été enregistré.`);
        return;
      }
      if (c.montant !== p.montant) {
        await journaliser(q, null, 'paiement_montant_different', trace);
        await notifierGestionnaire(q, 'Paiement à vérifier',
          `${contrat.conducteur.nom} : ${fcfa(p.montant)} demandés, ${fcfa(c.montant)} confirmés par l'opérateur. Rien n'a été crédité.`,
          { cle: `ecart:${p.id}` });
        return;
      }
      // On prend l'heure de l'opérateur : payé à 11h59 et confirmé à 12h01, c'est à l'heure
      let date = new Date(Math.min(Math.max(c.date.getTime(), p.lance_le.getTime()), maintenant.getTime()));
      // Conducteur déjà remplacé, on compte ça comme un paiement de son retard
      if (contrat.statut === 'remplace') date = maintenant;
      await q.query(
        "UPDATE paiement SET statut = 'reussi', date = $2, reference_operateur = $3, frais = $4 WHERE id = $1",
        [p.id, date, c.referenceOperateur, c.frais]);
      await journaliser(q, null, 'paiement_recu', trace);
      await this.apresEncaissement(q, moto.id, contrat.id, p.id, null, maintenant);
    });
  }

  async encaisserEspeces(s: Session, d: z.infer<typeof demandeEspeces>, photo?: Express.Multer.File) {
    const maintenant = horloge.maintenant();
    const date = d.date ?? maintenant;
    return avecFichier(photo, (enregistrer) => this.bd.tx(async (q) => {
      const { moto, contrat } = await verrouiller(q, d.contrat, maintenant);
      if (!(await this.dejaRecu(q, { ...d, mode: 'especes' }))) {
        if (date > maintenant) throw new BadRequestException('La date est dans le futur');
        if (date < contrat.parametres.debut) throw new BadRequestException('La date précède le début du contrat');
        if (estEnCours(contrat.statut)) {
          const { rows: [c] } = await q.query('SELECT especes_autorisees FROM conducteur WHERE id = $1', [contrat.conducteur.id]);
          if (!c.especes_autorisees) throw new ForbiddenException("Les espèces ne sont pas autorisées pour ce conducteur");
          if (s.role === 'agent' && maintenant.getTime() - date.getTime() > JOUR) {
            throw new ForbiddenException('Un agent ne peut pas saisir un paiement de plus de 24 heures');
          }
        } else {
          if (s.role !== 'gestionnaire') throw new ForbiddenException('Seul le gestionnaire encaisse sur un contrat terminé');
          if (contrat.parametres.arreteLe && date <= contrat.parametres.arreteLe) {
            throw new BadRequestException('La date doit suivre la fin du contrat');
          }
        }
        this.verifierPlafond(contrat, d.montant);
        await q.query(
          `INSERT INTO paiement (id, contrat, montant, mode, statut, lance_le, date, saisi_par, remis_le, recu_papier)
           VALUES ($1, $2, $3, 'especes', 'reussi', $4, $5, $6, $7, $8)`,
          [d.id, d.contrat, d.montant, maintenant, date, s.id, s.role === 'gestionnaire' ? maintenant : null, await enregistrer(q)]);
        await journaliser(q, s.id, 'paiement_recu', {
          moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id,
          details: { paiement: d.id, montant: d.montant, mode: 'especes', date },
        });
        await this.apresEncaissement(q, moto.id, contrat.id, d.id, s.id, maintenant);
      }
      const apres = (await chargerMotos(q, { moto: moto.id }, maintenant))[0]!.contrats.find((c) => c.id === d.contrat)!;
      return { recu: apres.etat.recus.find((r) => r.paiement === d.id) ?? null, montantDu: apres.etat.montantDu };
    }));
  }

  private async apresEncaissement(
    q: Requeteur, motoId: string, contratId: string, paiementId: string, auteur: string | null, maintenant: Date,
  ) {
    const moto = await actualiser(q, motoId, auteur, maintenant);
    const contrat = moto.contrats.find((c) => c.id === contratId)!;
    const p = contrat.paiements.find((x) => x.id === paiementId)!;
    const r = contrat.etat.recus.find((x) => x.paiement === paiementId)!;
    const detail = [
      r.retard && `retard ${fcfa(r.retard)}`,
      r.penalites && `pénalités ${fcfa(r.penalites)}`,
      r.echeance && `échéance ${fcfa(r.echeance)}`,
      r.surplus && `surplus ${fcfa(r.surplus)}`,
    ].filter(Boolean).join(', ');
    await notifier(q, contrat.conducteur.id, 'Reçu de paiement',
      await ecrire(q, 'recu', {
        montant: fcfa(p.montant), mode: NOM_MODE[p.mode], date: dateFr(p.date), detail, reste: fcfa(contrat.etat.resteAPayer),
        nom: contrat.conducteur.nom, plaque: moto.plaque,
      }),
      { sms: true, cle: `recu:${paiementId}` });
    await notifier(q, moto.investisseur.id, 'Paiement reçu',
      `Moto ${moto.plaque} : ${fcfa(p.montant)} versés par ${contrat.conducteur.nom} (${NOM_MODE[p.mode]}).`);
  }

  async annuler(s: Session, id: string, motif: string) {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const { rows: [ref] } = await q.query('SELECT contrat FROM paiement WHERE id = $1', [id]);
      if (!ref) throw new NotFoundException('Paiement introuvable');
      const { moto, contrat } = await verrouiller(q, ref.contrat, maintenant);
      const p = contrat.paiements.find((x) => x.id === id);
      if (!p) throw new ConflictException("Seul un paiement réussi peut être annulé");
      if (p.annule_le) throw new ConflictException('Paiement déjà annulé');
      if (contrat.statut === 'remplace' && p.date <= contrat.parametres.arreteLe!) {
        throw new ConflictException("Le conducteur a été remplacé depuis : ce paiement a servi à fixer le montant repris par son successeur");
      }
      await q.query('UPDATE paiement SET annule_le = $2, motif_annulation = $3 WHERE id = $1', [id, maintenant, motif]);
      await journaliser(q, s.id, 'paiement_annule', {
        moto: moto.id, investisseur: moto.investisseur.id, conducteur: contrat.conducteur.id,
        details: { paiement: id, montant: p.montant, motif },
      });
      await actualiser(q, moto.id, s.id, maintenant);
      const message = `Le paiement de ${fcfa(p.montant)} du ${dateFr(p.date)} (moto ${moto.plaque}) a été annulé : ${motif}`;
      await notifier(q, contrat.conducteur.id, 'Paiement annulé', message, { sms: true });
      await notifier(q, moto.investisseur.id, 'Paiement annulé', message);
      const { rows: [agent] } = await q.query(
        "SELECT u.id FROM paiement p JOIN utilisateur u ON u.id = p.saisi_par WHERE p.id = $1 AND u.role = 'agent'", [id]);
      if (agent) await notifier(q, agent.id, 'Paiement annulé', message);
    });
  }

  // L'argent que les agents n'ont pas encore remis
  async caisse(agent?: string) {
    const { rows } = await this.bd.pool.query(
      `SELECT p.id, p.montant, p.date, p.saisi_par AS agent, a.nom AS "agentNom", c.nom AS conducteur, m.plaque
       FROM paiement p JOIN utilisateur a ON a.id = p.saisi_par JOIN contrat k ON k.id = p.contrat
       JOIN utilisateur c ON c.id = k.conducteur JOIN moto m ON m.id = k.moto
       WHERE p.mode = 'especes' AND p.statut = 'reussi' AND p.remis_le IS NULL AND p.annule_le IS NULL
         AND ($1::uuid IS NULL OR p.saisi_par = $1) ORDER BY p.date`, [agent ?? null]);
    return { total: rows.reduce((t, r) => t + r.montant, 0), paiements: rows };
  }

  // Ce que l'agent a déjà remis, une ligne par remise
  async remises(agent: string) {
    const { rows } = await this.bd.pool.query(
      `SELECT remis_le AS date, sum(montant)::int AS total, count(*)::int AS paiements FROM paiement
       WHERE saisi_par = $1 AND mode = 'especes' AND remis_le IS NOT NULL AND annule_le IS NULL
       GROUP BY remis_le ORDER BY remis_le DESC LIMIT 20`, [agent]);
    return rows;
  }

  async remettre(s: Session, ids: string[]) {
    const uniques = [...new Set(ids)];
    return this.bd.tx(async (q) => {
      const { rows } = await q.query(
        `UPDATE paiement SET remis_le = $2 WHERE id = ANY($1::uuid[]) AND mode = 'especes' AND statut = 'reussi'
           AND remis_le IS NULL AND annule_le IS NULL RETURNING montant, saisi_par`, [uniques, horloge.maintenant()]);
      if (rows.length !== uniques.length) throw new ConflictException('Un de ces paiements est déjà remis ou annulé');
      const total = rows.reduce((t, r) => t + r.montant, 0);
      await journaliser(q, s.id, 'especes_remises', { details: { paiements: uniques, total } });
      for (const agent of new Set(rows.map((r) => r.saisi_par as string))) {
        const siens = rows.filter((r) => r.saisi_par === agent).reduce((t, r) => t + r.montant, 0);
        await notifier(q, agent, 'Remise confirmée', `Le gestionnaire a bien reçu ${fcfa(siens)}.`);
      }
      return { total };
    });
  }

  // Fait comme si l'opérateur avait répondu
  async simuler(id: string, statut: 'reussi' | 'echoue') {
    const { rows: [p] } = await this.bd.pool.query("SELECT montant FROM paiement WHERE id = $1 AND mode <> 'especes'", [id]);
    if (!p) throw new NotFoundException('Paiement introuvable');
    const corps = JSON.stringify({
      reference: id, statut, montant: p.montant, frais: Math.ceil(p.montant * 0.015),
      referenceOperateur: `SIM-${randomUUID()}`, date: horloge.maintenant().toISOString(),
    });
    await this.recevoir(Buffer.from(corps), signer(corps));
  }

  async recevoir(corps: Buffer | undefined, signature: string | undefined) {
    const attendue = Buffer.from(signer(corps ?? ''));
    const recue = Buffer.from(signature ?? '');
    if (!corps || attendue.length !== recue.length || !timingSafeEqual(attendue, recue)) {
      this.log.warn('Confirmation de paiement refusée : signature invalide');
      throw new UnauthorizedException('Signature invalide');
    }
    await this.confirmer(new Valider(confirmation).transform(JSON.parse(corps.toString('utf8'))));
  }
}

@Controller()
export class PaiementsController {
  constructor(private readonly paiements: Paiements) {}

  @Roles('conducteur') @Post('paiements/mobile')
  mobile(@Moi() s: Session, @Body(new Valider(demandeMobile)) d: z.infer<typeof demandeMobile>) {
    return this.paiements.lancerMobile(s, d);
  }

  @Roles('gestionnaire', 'agent') @Post('paiements/especes') @UseInterceptors(FileInterceptor('photo', UN_FICHIER))
  especes(
    @Moi() s: Session, @Body(new Valider(demandeEspeces)) d: z.infer<typeof demandeEspeces>, @UploadedFile() photo?: Express.Multer.File,
  ) {
    return this.paiements.encaisserEspeces(s, d, photo);
  }

  @Roles('gestionnaire') @Post('paiements/:id/annuler') @HttpCode(204)
  async annuler(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(avecMotif)) b: z.infer<typeof avecMotif>) {
    await this.paiements.annuler(s, id, b.motif);
  }

  @Roles('gestionnaire', 'agent') @Get('caisse')
  caisse(@Moi() s: Session) {
    return this.paiements.caisse(s.role === 'agent' ? s.id : undefined);
  }

  @Roles('agent') @Get('caisse/remises')
  remises(@Moi() s: Session) {
    return this.paiements.remises(s.id);
  }

  @Roles('gestionnaire') @Post('caisse/remises') @HttpCode(200)
  remettre(@Moi() s: Session, @Body(new Valider(remise)) b: z.infer<typeof remise>) {
    return this.paiements.remettre(s, b.paiements);
  }

  @Public() @SkipThrottle() @Post('webhooks/agregateur') @HttpCode(204)
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-signature') signature?: string) {
    await this.paiements.recevoir(req.rawBody, signature);
  }
}

// Seulement pour les tests, jamais en production
@Controller('simulateur')
export class SimulateurController {
  constructor(private readonly paiements: Paiements) {}

  @Roles('gestionnaire', 'conducteur') @Post('paiements/:id') @HttpCode(204)
  async simuler(@Param('id', Identifiant) id: string, @Body(new Valider(simulation)) b: z.infer<typeof simulation>) {
    await this.paiements.simuler(id, b.statut);
  }
}
