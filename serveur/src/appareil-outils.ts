import { constants, createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import type { Requeteur } from './bd.js';
import { journaliser, notifier } from './commun.js';
import { config } from './config.js';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const b64 = (v: string) => Buffer.from(v, 'base64url');

// Sans visite pendant ce temps, l'appareil n'est plus de confiance : il faut un nouveau code SMS
export const ABSENCE_MAX_JOURS = 60;
export const ESSAIS_APPAREIL = 5;

// Un nom lisible pour la liste des appareils, d'après le navigateur
export function nommerAppareil(agent = ''): string {
  const systeme = /Android/i.test(agent) ? 'Android' : /iPhone|iPad/i.test(agent) ? 'iPhone' : /Windows/i.test(agent) ? 'Windows'
    : /Mac OS/i.test(agent) ? 'Mac' : /Linux/i.test(agent) ? 'Linux' : 'Appareil';
  const navigateur = /Edg\//.test(agent) ? 'Edge' : /SamsungBrowser/.test(agent) ? 'Samsung Internet' : /OPR\//.test(agent) ? 'Opera'
    : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : '';
  return navigateur ? `${systeme}, ${navigateur}` : systeme;
}

// Après une connexion complète (code SMS ou mot de passe) : on garde l'appareil s'il est déjà connu, sinon on l'ajoute
export async function confierAppareil(q: Requeteur, utilisateur: string, cle: string | undefined, nom: string) {
  if (cle) {
    const { rows: [a] } = await q.query(
      `UPDATE appareil SET utilise_le = now(), essais = 0 WHERE cle_hash = $1 AND utilisateur = $2 AND retire_le IS NULL
       RETURNING id, code_hash IS NOT NULL OR empreinte_cle IS NOT NULL AS pret`, [sha(cle), utilisateur]);
    if (a) return { id: a.id as string, cle, pret: a.pret as boolean };
  }
  const nouvelle = randomBytes(32).toString('base64url');
  const id = randomUUID();
  const { rows: [deja] } = await q.query(
    'SELECT (SELECT count(*)::int FROM appareil WHERE utilisateur = $1) AS n, (SELECT role FROM utilisateur WHERE id = $1) AS role', [utilisateur]);
  await q.query('INSERT INTO appareil (id, utilisateur, nom, cle_hash) VALUES ($1, $2, $3, $4)', [id, utilisateur, nom.slice(0, 100), sha(nouvelle)]);
  await journaliser(q, utilisateur, 'appareil_ajoute', { details: { appareil: nom } });
  // Le tout premier appareil, c'est l'inscription : pas besoin de prévenir
  if (deja.n > 0) {
    await notifier(q, utilisateur, 'Nouvel appareil connecté',
      `${nom} vient de se connecter à votre compte. Si ce n’est pas vous, ${deja.role === 'gestionnaire'
        ? 'retirez cet appareil dans Paramètres et changez votre mot de passe tout de suite.'
        : 'prévenez le gestionnaire tout de suite.'}`);
  }
  return { id, cle: nouvelle, pret: false };
}

// Les codes trop faciles à deviner : 0000, 1111, 1234, 4321…
export function codeTropFacile(code: string): boolean {
  return /^(\d)\1+$/.test(code) || '01234567890'.includes(code) || '09876543210'.includes(code);
}

// L'adresse du site, qui doit être celle vue par le téléphone au moment de l'empreinte
export function site(): { origine: string; rpId: string } | null {
  if (!config.ORIGINE_WEB || !URL.canParse(config.ORIGINE_WEB)) return null;
  const u = new URL(config.ORIGINE_WEB);
  return { origine: u.origin, rpId: u.hostname };
}

function lireClient(clientDataJSON: string): { type?: string; challenge?: string; origin?: string } | null {
  try {
    return JSON.parse(b64(clientDataJSON).toString('utf8'));
  } catch {
    return null;
  }
}

// À l'enregistrement de l'empreinte : la demande vient bien de notre site et répond à notre défi
export function creationValide(clientDataJSON: string, defi: string): boolean {
  const s = site();
  const c = lireClient(clientDataJSON);
  return s !== null && c?.type === 'webauthn.create' && c.challenge === defi && c.origin === s.origine;
}

export interface PreuveEmpreinte { clientDataJSON: string; authenticatorData: string; signature: string }

// À l'ouverture : le téléphone a signé notre défi avec la clé de l'empreinte.
// Renvoie le nouveau compteur, ou null si la preuve est mauvaise
export function signatureValide(a: { cle: string; alg: number; compteur: number }, p: PreuveEmpreinte, defi: string): number | null {
  const s = site();
  const c = lireClient(p.clientDataJSON);
  if (!s || c?.type !== 'webauthn.get' || c.challenge !== defi || c.origin !== s.origine) return null;
  const donneesAuth = b64(p.authenticatorData);
  if (donneesAuth.length < 37 || !donneesAuth.subarray(0, 32).equals(createHash('sha256').update(s.rpId).digest())) return null;
  // Présence (bit 1) et vérification de la personne, empreinte ou visage (bit 3)
  const drapeaux = donneesAuth[32]!;
  if (!(drapeaux & 0x01) || !(drapeaux & 0x04)) return null;
  // Un compteur qui recule trahit une clé copiée. Beaucoup de téléphones laissent 0 : on l'accepte
  const compteur = donneesAuth.readUInt32BE(33);
  if (a.compteur > 0 && compteur <= a.compteur) return null;
  const signe = Buffer.concat([donneesAuth, createHash('sha256').update(b64(p.clientDataJSON)).digest()]);
  try {
    const cle = createPublicKey({ key: b64(a.cle), format: 'der', type: 'spki' });
    const ok = a.alg === -257
      ? verify('sha256', signe, { key: cle, padding: constants.RSA_PKCS1_PADDING }, b64(p.signature))
      : a.alg === -7 ? verify('sha256', signe, cle, b64(p.signature)) : false;
    return ok ? compteur : null;
  } catch {
    return null;
  }
}

export const hacherCle = sha;
