import { cookies } from 'next/headers';
import { ouvrirSession } from '@/lib/ouvrir';
import { APPAREIL, COOKIE, memeSite, SERVEUR } from '@/lib/session';

export const POST = (req: Request) => ouvrirSession(req, 'auth/connexion');

export async function DELETE(req: Request) {
  if (!memeSite(req)) return Response.json({ message: 'Demande refusée' }, { status: 403 });
  const c = await cookies();
  // Le téléphone reste reconnu, sauf si on demande à l'oublier (prêté, partagé)
  const oublier = new URL(req.url).searchParams.get('oublier') === '1';
  const jeton = c.get(COOKIE)?.value;
  if (jeton) {
    await fetch(`${SERVEUR}/auth/deconnexion`, {
      method: 'POST', headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' }, body: JSON.stringify({ oublier }),
    }).catch(() => {});
  }
  c.delete(COOKIE);
  if (oublier) c.delete(APPAREIL);
  return new Response(null, { status: 204 });
}
