import { cookies } from 'next/headers';
import { ouvrirSession } from '@/lib/ouvrir';
import { adresse, APPAREIL, memeSite, SERVEUR } from '@/lib/session';

// Ce téléphone est-il déjà connu ? Si oui, la page propose l'empreinte ou le code au lieu du SMS
export async function GET(req: Request) {
  const c = await cookies();
  const appareil = c.get(APPAREIL)?.value;
  if (!appareil) return Response.json({ connu: false });
  try {
    const r = await fetch(`${SERVEUR}/auth/deverrouiller/infos`, {
      method: 'POST', headers: { ...adresse(req.headers), 'content-type': 'application/json' }, body: JSON.stringify({ appareil }), cache: 'no-store',
    });
    if (r.status === 404) {
      c.delete(APPAREIL);
      return Response.json({ connu: false });
    }
    if (!r.ok) return Response.json({ connu: false });
    return Response.json({ connu: true, ...(await r.json()) });
  } catch {
    return Response.json({ connu: false });
  }
}

export const POST = (req: Request) => (memeSite(req) ? ouvrirSession(req, 'auth/deverrouiller') : Response.json({ message: 'Demande refusée' }, { status: 403 }));
