export const COOKIE = 'session';
// Le secret qui fait reconnaître ce téléphone (appareil de confiance)
export const APPAREIL = 'appareil';
// La première page de chacun
export const ACCUEILS: Record<string, string> = { gestionnaire: '/', conducteur: '/conducteur', investisseur: '/investisseur', agent: '/agent' };
export const SERVEUR = process.env.SERVEUR_URL ?? 'http://127.0.0.1:3100';

// Transmet l'adresse du visiteur, pour que le serveur puisse freiner les robots
export function adresse(h: Headers): Record<string, string> {
  const ip = h.get('x-forwarded-for');
  return ip ? { 'x-forwarded-for': ip } : {};
}

// Refuse les demandes envoyées depuis un autre site
export function memeSite(req: Request): boolean {
  const origine = req.headers.get('origin');
  return origine !== null && URL.canParse(origine) && new URL(origine).host === req.headers.get('host');
}
