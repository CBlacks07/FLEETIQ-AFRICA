import { ouvrirSession } from '@/lib/ouvrir';

export const POST = (req: Request) => ouvrirSession(req, 'auth/inscription');
