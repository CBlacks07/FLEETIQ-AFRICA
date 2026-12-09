import 'server-only';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ACCUEILS, adresse, COOKIE, SERVEUR } from './session';

// Vérifie qu'on est dans le bon espace, sinon renvoie vers le sien
export async function moiDans(role: string): Promise<{ nom: string }> {
  const moi = await api<{ nom: string; role: string }>('auth/moi');
  if (moi.role !== role) redirect(ACCUEILS[moi.role] ?? '/connexion');
  return moi;
}

// Lit une page du serveur avec la session de l'utilisateur
export async function api<T>(chemin: string): Promise<T> {
  const jeton = (await cookies()).get(COOKIE)?.value;
  if (!jeton) redirect('/connexion');
  const r = await fetch(`${SERVEUR}/${chemin}`, { headers: { ...adresse(await headers()), authorization: `Bearer ${jeton}` }, cache: 'no-store' });
  if (r.status === 403 && (await r.json()).motDePasseRequis) redirect('/mot-de-passe');
  if (r.status === 403) {
    const { role } = await api<{ role: string }>('auth/moi');
    redirect(ACCUEILS[role] ?? '/connexion');
  }
  if (r.status === 401) redirect('/connexion');
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`Le serveur a répondu ${r.status} pour ${chemin}`);
  return r.json();
}
