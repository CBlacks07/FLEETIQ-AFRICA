import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3100),
    HOTE: z.string().default('127.0.0.1'),
    DATABASE_URL: z.string().min(1),
    PROXY: z.string().default('loopback'),
    STOCKAGE: z.string().default('./stockage'),
    // À compléter quand on aura choisi les vrais fournisseurs
    AGREGATEUR: z.enum(['simule']),
    SECRET_WEBHOOK: z.string().min(32),
    SMS: z.enum(['simule']),
    ORIGINE_WEB: z.string().optional(),
  })
  // Le simulateur crée de faux paiements, jamais en production
  .refine((c) => c.NODE_ENV !== 'production' || (c.AGREGATEUR !== 'simule' && c.SMS !== 'simule'), {
    message: "L'agrégateur et les SMS simulés sont interdits en production",
  });

export const config = schema.parse(process.env);

// Les tests changent l'heure ici
export const horloge = { maintenant: (): Date => new Date() };
