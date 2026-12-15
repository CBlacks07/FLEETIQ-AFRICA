import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3100),
    HOTE: z.string().default('127.0.0.1'),
    DATABASE_URL: z.string().min(1),
    PROXY: z.string().default('loopback'),
    // Un dossier, ou « base » pour ranger les fichiers dans Postgres (site en ligne, sans disque)
    STOCKAGE: z.string().default('./stockage'),
    // À compléter quand on aura choisi les vrais fournisseurs
    AGREGATEUR: z.enum(['simule']),
    SECRET_WEBHOOK: z.string().min(32),
    SMS: z.enum(['simule']),
    ORIGINE_WEB: z.string().optional(),
    // Site d'essai en ligne : SMS et paiements simulés permis, avec un bandeau sur chaque page
    MODE_ESSAI: z.enum(['oui', 'non']).default('non'),
    // Partagé avec le site : lui seul peut nous donner l'adresse du visiteur
    CLE_SITE: z.string().min(32).optional(),
    // Donné par Vercel pour lancer les tâches planifiées
    CRON_SECRET: z.string().min(16).optional(),
    // Clés des notifications push (npx web-push generate-vapid-keys). Sans elles, pas de push
    VAPID_PUBLIQUE: z.string().min(80).optional(),
    VAPID_PRIVEE: z.string().min(40).optional(),
  })
  // Le simulateur crée de faux paiements, jamais en production, sauf sur le site d'essai
  .refine((c) => c.NODE_ENV !== 'production' || c.MODE_ESSAI === 'oui' || (c.AGREGATEUR !== 'simule' && c.SMS !== 'simule'), {
    message: "L'agrégateur et les SMS simulés sont interdits en production",
  });

export const config = schema.parse(process.env);

// Les tests changent l'heure ici
export const horloge = { maintenant: (): Date => new Date() };
