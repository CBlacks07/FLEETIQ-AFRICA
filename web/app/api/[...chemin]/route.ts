import { cookies } from 'next/headers';
import { adresse, COOKIE, memeSite, SERVEUR } from '@/lib/session';

// Assez pour les 6 photos d'une moto
const TAILLE_MAX = 12 * 1024 * 1024;

// Passe les demandes de la page au serveur, en ajoutant la session
async function relayer(req: Request, { params }: { params: Promise<{ chemin: string[] }> }) {
  if (req.method !== 'GET' && !memeSite(req)) return Response.json({ message: 'Demande refusée' }, { status: 403 });
  const segments = (await params).chemin;
  const chemin = segments.map(encodeURIComponent).join('/');
  // La connexion et l'inscription ont leur propre route, pour que le jeton reste dans le cookie
  if (chemin === 'auth/connexion' || chemin === 'auth/inscription' || segments.some((s) => s === '.' || s === '..')) return Response.json({ message: 'Introuvable' }, { status: 404 });
  if (Number(req.headers.get('content-length') ?? 0) > TAILLE_MAX) return Response.json({ message: 'Fichier trop lourd' }, { status: 413 });

  const jeton = (await cookies()).get(COOKIE)?.value;
  const headers = new Headers(adresse(req.headers));
  if (jeton) headers.set('authorization', `Bearer ${jeton}`);
  const type = req.headers.get('content-type');
  if (type) headers.set('content-type', type);
  try {
    const r = await fetch(`${SERVEUR}/${chemin}${new URL(req.url).search}`, {
      method: req.method, headers, cache: 'no-store', ...(req.method !== 'GET' && { body: await req.arrayBuffer() }),
    });
    // Seules les photos des motos restent dans le navigateur, pour ne pas les retélécharger à chaque page
    const photo = r.ok && segments[0] === 'fichiers' && new URL(req.url).searchParams.has('photo');
    const retour = new Headers({ 'cache-control': photo ? 'private, max-age=86400' : 'private, no-store' });
    for (const h of ['content-type', 'content-disposition']) {
      const v = r.headers.get(h);
      if (v) retour.set(h, v);
    }
    return new Response(r.body, { status: r.status, headers: retour });
  } catch {
    return Response.json({ message: 'Le serveur ne répond pas. Vérifiez qu’il est démarré.' }, { status: 502 });
  }
}

export { relayer as GET, relayer as POST, relayer as PUT, relayer as PATCH, relayer as DELETE };
