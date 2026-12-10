import {
  BadRequestException, Body, Controller, createParamDecorator, ForbiddenException, Get, HttpCode, HttpException, Injectable, NotFoundException, Post, Put,
  SetMetadata, UnauthorizedException, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { Bd, type Requeteur } from './bd.js';
import { config } from './config.js';
import { journaliser, notifierGestionnaire, telephone, Valider } from './commun.js';
import { ABSENCE_MAX_JOURS, confierAppareil, ESSAIS_APPAREIL, hacherCle, nommerAppareil, signatureValide, site, type PreuveEmpreinte } from './appareil-outils.js';
import { ParMinute } from './limite.js';
import { Sms } from './sms.js';

export type Role = 'gestionnaire' | 'agent' | 'investisseur' | 'conducteur';
export interface Session {
  id: string;
  nom: string;
  telephone: string;
  role: Role;
  jetonHash: string;
  motDePasseDefini: boolean;
  // L'appareil de confiance d'où vient la session
  appareil: string | null;
}
// Ce que le site envoie pour reconnaître le téléphone
export interface Appareil { cle?: string | undefined; nom?: string | undefined }

// Sans @Public ou @Roles, la route est fermée à tout le monde
export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
// Pages ouvertes au gestionnaire qui n'a pas encore choisi son mot de passe
const SansMotDePasse = () => SetMetadata('sansMotDePasse', true);
export const Moi = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Session => ctx.switchToHttp().getRequest().session,
);

const deriver = promisify(scrypt) as (m: string, sel: Buffer, taille: number) => Promise<Buffer>;
export const hacher = (v: string) => createHash('sha256').update(v).digest('hex');
const ESSAIS_MAX = 5;
// Conducteurs et investisseurs : 2 appareils connectés à la fois au plus
const SESSIONS_MAX = 2;
// L'heure comme au Togo (UTC), par exemple 22h26
const heure = (d: Date) => d.toISOString().slice(11, 16).replace(':', 'h');

// Les mots de passe que tout le monde essaie en premier
const COURANTS = new Set([
  'password', 'password1', 'motdepasse', 'motdepasse1', 'azertyui', 'azertyuiop', 'azerty123', 'qwertyui', 'qwertyuiop', 'qwerty123',
  'abcdefgh', 'abcd1234', 'abc12345', 'admin123', 'iloveyou', 'jetaime1', 'bonjour1', 'bienvenue', 'soleil123', 'togo2026', 'lome2026', 'motomoto',
]);
const sansAccents = (v: string) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Renvoie la raison du refus, ou null si le mot de passe convient
export function motDePasseFaible(motDePasse: string, qui: { nom: string; telephone: string }): string | null {
  const simple = sansAccents(motDePasse);
  const lettres = simple.replace(/[^a-z0-9]/g, '');
  if (lettres.includes('fleetiq')) return 'Évitez le nom du site dans le mot de passe.';
  if (lettres.includes(qui.telephone.replace(/\D/g, '').slice(-8))) return 'Évitez votre numéro de téléphone dans le mot de passe.';
  // Les noms trop courts (Afi, Yao…) se retrouvent dans trop de mots ordinaires
  if (sansAccents(qui.nom).split(/[^a-z]+/).some((m) => m.length >= 4 && lettres.includes(m))) return 'Évitez votre nom dans le mot de passe.';
  const suite = /^\d+$/.test(lettres) && ('01234567890123456789'.includes(lettres) || '98765432109876543210'.includes(lettres));
  if (COURANTS.has(lettres) || suite || new Set(simple).size < 4) {
    return 'Mot de passe trop facile à deviner. Une petite phrase à vous est plus sûre.';
  }
  return null;
}

export async function chiffrerMotDePasse(motDePasse: string): Promise<string> {
  const sel = randomBytes(16);
  return `${sel.toString('hex')}:${(await deriver(motDePasse, sel, 64)).toString('hex')}`;
}

export async function motDePasseValide(motDePasse: string, stocke: string | null): Promise<boolean> {
  // On fait le calcul même si le compte n'existe pas, sinon on devine les numéros inscrits
  const [sel, cle] = (stocke ?? `${'00'.repeat(16)}:${'00'.repeat(64)}`).split(':');
  const egal = timingSafeEqual(await deriver(motDePasse, Buffer.from(sel!, 'hex'), 64), Buffer.from(cle!, 'hex'));
  return egal && stocke !== null;
}

@Injectable()
export class Auth {
  constructor(private readonly bd: Bd, private readonly sms: Sms) {}

  async envoyerCode(tel: string): Promise<void> {
    const { rows: [u] } = await this.bd.pool.query('SELECT id, role, mot_de_passe FROM utilisateur WHERE telephone = $1 AND actif', [tel]);
    // Le gestionnaire doit donner son mot de passe avant de recevoir un code
    if (!u || (u.role === 'gestionnaire' && u.mot_de_passe !== null)) return;
    await this.creerCode(u.id, tel);
  }

  // Un code par minute et 10 par jour au maximum.
  // Renvoie l'heure du prochain code possible quand la limite du jour est atteinte
  private async creerCode(id: string, tel: string): Promise<Date | null> {
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const r = await this.bd.tx(async (q) => {
      await q.query('SELECT 1 FROM utilisateur WHERE id = $1 FOR UPDATE', [id]);
      const { rows: [recents] } = await q.query(
        `SELECT count(*) FILTER (WHERE cree_le > now() - interval '1 minute' AND NOT utilise) AS minute, count(*) AS jour,
                min(cree_le) + interval '1 day' AS prochain
         FROM code_sms WHERE utilisateur = $1 AND cree_le > now() - interval '1 day'`, [id]);
      if (recents.jour >= 10) return { envoyer: false, prochain: recents.prochain as Date };
      if (recents.minute >= 1) return { envoyer: false, prochain: null };
      await q.query(
        "INSERT INTO code_sms (utilisateur, code_hash, expire_le) VALUES ($1, $2, now() + interval '10 minutes')",
        [id, hacher(`${id}:${code}`)]);
      return { envoyer: true, prochain: null };
    });
    if (r.envoyer) await this.sms.envoyer(tel, `Fleetiq Africa, votre code de connexion : ${code}. Ne le donnez à personne.`);
    return r.prochain;
  }

  async connecter(tel: string, secret: { motDePasse?: string | undefined; code?: string | undefined }, appareil: Appareil = {}) {
    const { rows: [u] } = await this.bd.pool.query(
      'SELECT *, coalesce(verrouille_jusqu > now(), false) AS verrouille FROM utilisateur WHERE telephone = $1', [tel]);
    const refus = () => new UnauthorizedException('Téléphone, mot de passe ou code incorrect');
    let ok = false;
    if (secret.motDePasse !== undefined) ok = await motDePasseValide(secret.motDePasse, u?.mot_de_passe ?? null);
    // Même message dans tous les cas, pour ne pas dire quels numéros existent
    if (!u || !u.actif) throw refus();
    if (u.verrouille) {
      // Le bon mot de passe prouve que c'est bien lui : on peut lui dire jusqu'à quand attendre
      if (ok) throw new HttpException({ statusCode: 423, message: `Compte bloqué après ${ESSAIS_MAX} essais ratés. Réessayez après ${heure(u.verrouille_jusqu)}.` }, 423);
      throw refus();
    }

    // Le gestionnaire peut tout faire : il lui faut le mot de passe et le code
    if (u.role === 'gestionnaire' && u.mot_de_passe !== null) {
      if (ok && secret.code === undefined) {
        // Il a donné le bon mot de passe : on peut lui dire que la limite est atteinte
        const prochain = await this.creerCode(u.id, tel);
        if (prochain) {
          throw new HttpException({ statusCode: 429, message: `Trop de codes demandés depuis hier. Réessayez après ${heure(prochain)}.` }, 429);
        }
        return { codeEnvoye: true as const };
      }
      ok = ok && (await this.codeValide(u.id, secret.code!));
    } else if (secret.motDePasse === undefined) {
      ok = await this.codeValide(u.id, secret.code!);
    }
    if (!ok) {
      await this.compterEchec(u.id, u.nom);
      throw refus();
    }
    const ouverte = await this.bd.tx(async (q) => {
      await q.query('UPDATE utilisateur SET essais_rates = 0, verrouille_jusqu = NULL WHERE id = $1', [u.id]);
      if (u.role === 'gestionnaire' || u.role === 'agent') await journaliser(q, u.id, 'connexion');
      return this.ouvrirAvecAppareil(q, u.id, appareil);
    });
    return {
      ...ouverte,
      utilisateur: { id: u.id as string, nom: u.nom as string, role: u.role as Role },
      motDePasseDefini: u.mot_de_passe !== null,
    };
  }

  async ouvrirSession(q: Requeteur, id: string, appareil: string | null = null): Promise<string> {
    const jeton = randomBytes(32).toString('base64url');
    // Une seule session par appareil : la nouvelle remplace celle qui traînait sur ce téléphone
    if (appareil) await q.query('DELETE FROM session WHERE appareil = $1', [appareil]);
    await q.query('INSERT INTO session (jeton_hash, utilisateur, appareil) VALUES ($1, $2, $3)', [hacher(jeton), id, appareil]);
    // Au-delà, la session restée le plus longtemps sans servir est fermée. Le téléphone reste reconnu :
    // son empreinte ou son code suffira pour revenir
    await q.query(
      `DELETE FROM session WHERE utilisateur = $1
         AND (SELECT role FROM utilisateur WHERE id = $1) IN ('conducteur', 'investisseur')
         AND jeton_hash NOT IN (SELECT jeton_hash FROM session WHERE utilisateur = $1 ORDER BY vu_le DESC LIMIT $2)`, [id, SESSIONS_MAX]);
    return jeton;
  }

  // Connexion complète : le téléphone devient (ou reste) un appareil de confiance
  async ouvrirAvecAppareil(q: Requeteur, id: string, appareil: Appareil) {
    const a = await confierAppareil(q, id, appareil.cle, nommerAppareil(appareil.nom));
    return { jeton: await this.ouvrirSession(q, id, a.id), appareil: a.cle, appareilPret: a.pret };
  }

  // Ce que la page de connexion montre quand le téléphone est déjà connu
  async infosAppareil(cle: string) {
    const { rows: [a] } = await this.bd.pool.query(
      `SELECT a.id, a.code_hash IS NOT NULL AS code, a.empreinte_id AS "empreinteId", a.utilise_le < now() - make_interval(days => $2) AS trop_vieux,
              u.nom, u.role, u.mot_de_passe IS NOT NULL AS "motDePasse"
       FROM appareil a JOIN utilisateur u ON u.id = a.utilisateur WHERE a.cle_hash = $1 AND a.retire_le IS NULL AND u.actif`,
      [hacherCle(cle), ABSENCE_MAX_JOURS]);
    if (!a || a.trop_vieux || (!a.code && !a.empreinteId)) {
      if (a?.trop_vieux) await this.bd.pool.query('UPDATE appareil SET retire_le = now() WHERE id = $1', [a.id]);
      throw new NotFoundException('Appareil inconnu');
    }
    const s = site();
    let defi: string | null = null;
    if (a.empreinteId && s) {
      defi = randomBytes(32).toString('base64url');
      await this.bd.pool.query("UPDATE appareil SET defi = $2, defi_expire = now() + interval '5 minutes' WHERE id = $1", [a.id, defi]);
    }
    return {
      nom: a.nom as string, code: a.code as boolean, empreinte: defi !== null, empreinteId: a.empreinteId as string | null, defi, rpId: s?.rpId ?? null,
      motDePasse: a.role === 'gestionnaire' && a.motDePasse,
    };
  }

  // Rouvrir la session sans SMS : empreinte ou code, plus le mot de passe pour le gestionnaire
  async deverrouiller(b: { appareil: string; code?: string | undefined; empreinte?: PreuveEmpreinte | undefined; motDePasse?: string | undefined }) {
    const smsRequis = (message: string) => new UnauthorizedException({ message, smsRequis: true });
    const { rows: [a] } = await this.bd.pool.query(
      `SELECT a.*, a.utilise_le < now() - make_interval(days => $2) AS trop_vieux, u.nom, u.role, u.mot_de_passe, u.actif, u.verrouille_jusqu,
              coalesce(u.verrouille_jusqu > now(), false) AS verrouille
       FROM appareil a JOIN utilisateur u ON u.id = a.utilisateur WHERE a.cle_hash = $1 AND a.retire_le IS NULL`,
      [hacherCle(b.appareil), ABSENCE_MAX_JOURS]);
    if (!a || !a.actif) throw smsRequis('Cet appareil n’est plus reconnu. Connectez-vous avec un code SMS.');
    const retirer = () => this.bd.pool.query('UPDATE appareil SET retire_le = now() WHERE id = $1', [a.id]);
    if (a.trop_vieux) {
      await retirer();
      throw smsRequis(`Vous n’êtes pas venu depuis plus de ${ABSENCE_MAX_JOURS} jours. Pour votre sécurité, reconnectez-vous avec un code SMS.`);
    }
    if (a.verrouille) throw new UnauthorizedException(`Compte bloqué après ${ESSAIS_MAX} essais ratés. Réessayez après ${heure(a.verrouille_jusqu)}.`);
    if (a.role === 'gestionnaire' && a.mot_de_passe !== null && !(await motDePasseValide(b.motDePasse ?? '', a.mot_de_passe))) {
      // Le téléphone est déjà reconnu : on peut dire combien d'essais il reste
      const reste = await this.compterEchec(a.utilisateur, a.nom);
      throw new UnauthorizedException(reste > 0
        ? `Mot de passe incorrect. Encore ${reste} essai${reste > 1 ? 's' : ''} avant le blocage.`
        : `Mot de passe incorrect. Compte bloqué 15 minutes après ${ESSAIS_MAX} essais ratés.`);
    }

    let compteur: number | null = null;
    let ok = false;
    if (b.empreinte) {
      if (!a.empreinte_cle || !a.defi || a.defi_expire < new Date()) throw new UnauthorizedException('L’empreinte a pris trop de temps. Réessayez.');
      compteur = signatureValide({ cle: a.empreinte_cle, alg: a.empreinte_alg, compteur: Number(a.empreinte_compteur) }, b.empreinte, a.defi);
      ok = compteur !== null;
    } else if (b.code) {
      if (!a.code_hash) throw new BadRequestException('Aucun code choisi sur cet appareil');
      ok = await motDePasseValide(b.code, a.code_hash);
    } else {
      throw new BadRequestException('Empreinte ou code attendu');
    }

    if (!ok) {
      const { rows: [e] } = await this.bd.pool.query('UPDATE appareil SET essais = essais + 1, defi = NULL WHERE id = $1 RETURNING essais', [a.id]);
      if (e.essais >= ESSAIS_APPAREIL) {
        await retirer();
        throw smsRequis(`${ESSAIS_APPAREIL} essais ratés : pour votre sécurité, reconnectez-vous avec un code SMS.`);
      }
      const reste = ESSAIS_APPAREIL - e.essais;
      throw new UnauthorizedException(`${b.empreinte ? 'Empreinte non reconnue' : 'Code incorrect'}. Encore ${reste} essai${reste > 1 ? 's' : ''}.`);
    }

    const jeton = await this.bd.tx(async (q) => {
      await q.query(
        'UPDATE appareil SET essais = 0, utilise_le = now(), defi = NULL, empreinte_compteur = coalesce($2, empreinte_compteur) WHERE id = $1',
        [a.id, compteur]);
      await q.query('UPDATE utilisateur SET essais_rates = 0 WHERE id = $1', [a.utilisateur]);
      if (a.role === 'gestionnaire' || a.role === 'agent') {
        await journaliser(q, a.utilisateur, 'connexion', { details: { appareil: a.nom, par: b.empreinte ? 'empreinte' : 'code' } });
      }
      return this.ouvrirSession(q, a.utilisateur, a.id);
    });
    return {
      jeton, appareil: b.appareil, appareilPret: true,
      utilisateur: { id: a.utilisateur as string, nom: a.nom as string, role: a.role as Role },
      motDePasseDefini: a.mot_de_passe !== null,
    };
  }

  // Renvoie le nombre d'essais qui restent, 0 quand le compte vient d'être bloqué
  async compterEchec(id: string, nom: string): Promise<number> {
    return this.bd.tx(async (q) => {
      const { rows: [u] } = await q.query(
        `UPDATE utilisateur SET
           verrouille_jusqu = CASE WHEN essais_rates + 1 >= $2 THEN now() + interval '15 minutes' ELSE verrouille_jusqu END,
           essais_rates = CASE WHEN essais_rates + 1 >= $2 THEN 0 ELSE essais_rates + 1 END
         WHERE id = $1 RETURNING essais_rates`, [id, ESSAIS_MAX]);
      if (u.essais_rates > 0) return ESSAIS_MAX - u.essais_rates;
      await journaliser(q, null, 'compte_bloque', { details: { utilisateur: id, nom } });
      await notifierGestionnaire(q, 'Compte bloqué', `Le compte de ${nom} est bloqué 15 minutes après ${ESSAIS_MAX} essais ratés.`);
      return 0;
    });
  }

  private async codeValide(utilisateur: string, code: string): Promise<boolean> {
    const { rows: [c] } = await this.bd.pool.query(
      `UPDATE code_sms SET essais = essais + 1, utilise = (code_hash = $2)
       WHERE id = (SELECT id FROM code_sms WHERE utilisateur = $1 ORDER BY id DESC LIMIT 1)
         AND NOT utilise AND expire_le > now() AND essais < $3
       RETURNING utilise`, [utilisateur, hacher(`${utilisateur}:${code}`), ESSAIS_MAX]);
    return c?.utilise === true;
  }

  // Déconnexion après 2h sans activité pour l'équipe, 30 jours pour les autres
  async session(jeton: string): Promise<Session | null> {
    const jetonHash = hacher(jeton);
    const { rows: [s] } = await this.bd.pool.query(
      `UPDATE session s SET vu_le = now() FROM utilisateur u
       WHERE s.jeton_hash = $1 AND u.id = s.utilisateur AND u.actif
         AND s.vu_le > now() - CASE WHEN u.role IN ('gestionnaire', 'agent') THEN interval '2 hours' ELSE interval '30 days' END
       RETURNING u.id, u.nom, u.telephone, u.role, u.mot_de_passe IS NOT NULL AS "motDePasseDefini", s.appareil`, [jetonHash]);
    return s ? { ...s, jetonHash } : null;
  }

  async changerMotDePasse(s: Session, motDePasse: string, ancien: string | undefined) {
    const { rows: [u] } = await this.bd.pool.query('SELECT mot_de_passe FROM utilisateur WHERE id = $1', [s.id]);
    if (u.mot_de_passe !== null && !(await motDePasseValide(ancien ?? '', u.mot_de_passe))) {
      throw new BadRequestException('Mot de passe actuel incorrect');
    }
    const faible = motDePasseFaible(motDePasse, s);
    if (faible) throw new BadRequestException(faible);
    const chiffre = await chiffrerMotDePasse(motDePasse);
    await this.bd.tx(async (q) => {
      await q.query('UPDATE utilisateur SET mot_de_passe = $2 WHERE id = $1', [s.id, chiffre]);
      await q.query('DELETE FROM session WHERE utilisateur = $1 AND jeton_hash <> $2', [s.id, s.jetonHash]);
      await journaliser(q, s.id, 'mot_de_passe_change');
    });
  }

  async changerNom(s: Session, nom: string) {
    await this.bd.tx(async (q) => {
      await q.query('UPDATE utilisateur SET nom = $2 WHERE id = $1', [s.id, nom]);
      await journaliser(q, s.id, 'nom_change', { details: { avant: s.nom, apres: nom } });
    });
  }

  // Le téléphone reste reconnu : la prochaine fois, l'empreinte ou le code suffit.
  // « Oublier ce téléphone » (prêté, partagé) le retire : il faudra un code SMS
  async deconnecter(s: Session, oublier = false) {
    await this.bd.tx(async (q) => {
      await q.query('DELETE FROM session WHERE jeton_hash = $1', [s.jetonHash]);
      if (oublier && s.appareil) {
        const r = await q.query('UPDATE appareil SET retire_le = now() WHERE id = $1 AND retire_le IS NULL RETURNING nom', [s.appareil]);
        if (r.rowCount) await journaliser(q, s.id, 'appareil_retire', { details: { appareil: r.rows[0].nom, par: 'deconnexion' } });
      }
    });
  }
}

@Injectable()
export class Garde implements CanActivate {
  constructor(private readonly reflecteur: Reflector, private readonly auth: Auth) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const cibles = [ctx.getHandler(), ctx.getClass()];
    if (this.reflecteur.getAllAndOverride<boolean>('public', cibles)) return true;
    const req = ctx.switchToHttp().getRequest();
    const jeton = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const session = jeton ? await this.auth.session(jeton) : null;
    if (!session) throw new UnauthorizedException('Connexion requise');
    const roles = this.reflecteur.getAllAndOverride<Role[]>('roles', cibles) ?? [];
    if (!roles.includes(session.role)) throw new ForbiddenException('Accès refusé');
    if (session.role === 'gestionnaire' && !session.motDePasseDefini && !this.reflecteur.get('sansMotDePasse', ctx.getHandler())) {
      throw new ForbiddenException({ message: "Choisissez d'abord un mot de passe", motDePasseRequis: true });
    }
    req.session = session;
    return true;
  }
}

export const TOUS: Role[] = ['gestionnaire', 'agent', 'investisseur', 'conducteur'];
const connexion = z
  .object({
    telephone, motDePasse: z.string().max(200).optional(), code: z.string().regex(/^\d{6}$/).optional(),
    appareil: z.string().max(100).optional(), nomAppareil: z.string().max(500).optional(),
  })
  .refine((v) => v.motDePasse !== undefined || v.code !== undefined, 'Mot de passe ou code attendu');
const demandeCode = z.object({ telephone });
const nouveauNom = z.object({ nom: z.string().trim().min(1, 'Champ obligatoire').max(200) });
const nouveauMotDePasse = z.object({
  ancien: z.string().max(200).optional(),
  motDePasse: z.string().min(8, '8 caractères minimum').max(200),
});

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: Auth, private readonly sms: Sms) {}

  // Pendant les essais, la page affiche le SMS reçu. Impossible en production, sauf sur le site d'essai
  @Public() @ParMinute(30) @Post('sms-test') @HttpCode(200)
  async smsTest(@Body(new Valider(demandeCode)) b: z.infer<typeof demandeCode>) {
    if (config.SMS !== 'simule' || (config.NODE_ENV === 'production' && config.MODE_ESSAI !== 'oui')) throw new NotFoundException();
    return (await this.sms.dernier(b.telephone)) ?? { message: null, le: null };
  }

  @Public() @ParMinute(15) @Post('code') @HttpCode(204)
  async code(@Body(new Valider(demandeCode)) b: z.infer<typeof demandeCode>) {
    await this.auth.envoyerCode(b.telephone);
  }

  @Public() @ParMinute(30) @Post('connexion') @HttpCode(200)
  connexion(@Body(new Valider(connexion)) b: z.infer<typeof connexion>) {
    return this.auth.connecter(b.telephone, b, { cle: b.appareil, nom: b.nomAppareil });
  }

  @Roles(...TOUS) @SansMotDePasse() @Get('moi')
  moi(@Moi() s: Session) {
    return { id: s.id, nom: s.nom, telephone: s.telephone, role: s.role, motDePasseDefini: s.motDePasseDefini };
  }

  @Roles(...TOUS) @SansMotDePasse() @ParMinute(10) @Post('mot-de-passe') @HttpCode(204)
  async motDePasse(@Moi() s: Session, @Body(new Valider(nouveauMotDePasse)) b: z.infer<typeof nouveauMotDePasse>) {
    await this.auth.changerMotDePasse(s, b.motDePasse, b.ancien);
  }

  // Le gestionnaire corrige son propre nom. Celui des autres reste fixé par lui
  @Roles('gestionnaire') @Put('nom') @HttpCode(204)
  async nom(@Moi() s: Session, @Body(new Valider(nouveauNom)) b: z.infer<typeof nouveauNom>) {
    await this.auth.changerNom(s, b.nom);
  }

  @Roles(...TOUS) @SansMotDePasse() @Post('deconnexion') @HttpCode(204)
  async deconnexion(@Moi() s: Session, @Body() b?: { oublier?: unknown }) {
    await this.auth.deconnecter(s, b?.oublier === true);
  }
}
