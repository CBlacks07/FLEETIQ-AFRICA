import { cookies } from 'next/headers';
import { adresse, COOKIE, memeSite, SERVEUR } from '@/lib/session';

// Un lien ouvert directement (un téléchargement) qui échoue : une vraie page, pas du JSON enregistré comme fichier
async function pageErreur(r: Response) {
  const message = r.status === 401 ? 'Votre session a expiré. Reconnectez-vous, puis recommencez.'
    : String((await r.json().catch(() => null))?.message ?? 'Le fichier n’a pas pu être préparé. Réessayez dans un instant.');
  const sur = message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fleetiq Africa</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f7f5;color:#0b3b2f;display:grid;place-items:center;min-height:100vh;margin:0;padding:1.5rem}main{background:#fff;border-radius:12px;padding:2rem;max-width:28rem;box-shadow:0 1px 3px rgb(11 59 47/.15)}h1{font-size:1.25rem;margin:0 0 .75rem}a{display:inline-block;margin-top:1.25rem;background:#0b3b2f;color:#fff;padding:.7rem 1.1rem;border-radius:8px;text-decoration:none;font-weight:600}</style></head>
<body><main><h1>Téléchargement impossible</h1><p>${sur}</p><a href="${r.status === 401 ? '/connexion' : 'javascript:history.back()'}">${r.status === 401 ? 'Se reconnecter' : 'Revenir'}</a></main></body></html>`,
    { status: r.status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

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
  // Le modèle de téléphone, gardé comme preuve quand un contrat est signé
  const appareil = req.headers.get('user-agent');
  if (appareil) headers.set('x-appareil', appareil.slice(0, 300));
  try {
    const r = await fetch(`${SERVEUR}/${chemin}${new URL(req.url).search}`, {
      method: req.method, headers, cache: 'no-store', ...(req.method !== 'GET' && { body: await req.arrayBuffer() }),
    });
    if (!r.ok && req.method === 'GET' && req.headers.get('sec-fetch-dest') === 'document') return pageErreur(r);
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
