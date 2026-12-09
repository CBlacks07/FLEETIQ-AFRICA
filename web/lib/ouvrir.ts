import 'server-only';
import { cookies } from 'next/headers';
import { ACCUEILS, adresse, APPAREIL, COOKIE, memeSite, SERVEUR } from './session';

const DISCRET = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/' };

// Connexion, inscription ou déverrouillage : le jeton va dans un cookie que le code de la page ne peut pas lire.
// Le cookie de l'appareil fait reconnaître ce téléphone la prochaine fois
export async function ouvrirSession(req: Request, chemin: string): Promise<Response> {
  if (!memeSite(req)) return Response.json({ message: 'Demande refusée' }, { status: 403 });
  const c = await cookies();
  let corps: Record<string, unknown>;
  try {
    corps = { ...(await req.json()), appareil: c.get(APPAREIL)?.value, nomAppareil: req.headers.get('user-agent')?.slice(0, 500) };
  } catch {
    return Response.json({ message: 'Demande illisible' }, { status: 400 });
  }
  let r: Response;
  try {
    r = await fetch(`${SERVEUR}/${chemin}`, {
      method: 'POST', headers: { ...adresse(req.headers), 'content-type': 'application/json' }, body: JSON.stringify(corps), cache: 'no-store',
    });
  } catch {
    return Response.json({ message: 'Le serveur ne répond pas. Vérifiez qu’il est démarré.' }, { status: 502 });
  }
  const d = await r.json();
  if (!r.ok) {
    // Le téléphone n'est plus de confiance : on l'oublie, la page passe au code SMS
    if (d?.smsRequis) c.delete(APPAREIL);
    return Response.json(d, { status: r.status });
  }
  if (d.codeEnvoye) return Response.json({ codeEnvoye: true });
  c.set(COOKIE, d.jeton, {
    ...DISCRET,
    // Les conducteurs et les investisseurs restent connectés, le serveur coupe après 30 jours sans visite
    ...(['conducteur', 'investisseur'].includes(d.utilisateur.role) && { maxAge: 365 * 86_400 }),
  });
  if (d.appareil) c.set(APPAREIL, d.appareil, { ...DISCRET, maxAge: 400 * 86_400 });
  return Response.json({ accueil: ACCUEILS[d.utilisateur.role], choisir: d.appareilPret === false });
}
