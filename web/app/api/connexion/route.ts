import { cookies } from 'next/headers';
import { ouvrirSession } from '@/lib/ouvrir';
import { APPAREIL, COOKIE, memeSite, SERVEUR } from '@/lib/session';

export const POST = (req: Request) => ouvrirSession(req, 'auth/connexion');

export async function DELETE(req: Request) {
  if (!memeSite(req)) return Response.json({ message: 'Demande refusée' }, { status: 403 });
  const c = await cookies();
  const jeton = c.get(COOKIE)?.value;
  if (jeton) await fetch(`${SERVEUR}/auth/deconnexion`, { method: 'POST', headers: { authorization: `Bearer ${jeton}` } }).catch(() => {});
  c.delete(COOKIE);
  // Se déconnecter, c'est aussi oublier ce téléphone
  c.delete(APPAREIL);
  return new Response(null, { status: 204 });
}
