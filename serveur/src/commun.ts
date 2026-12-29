import {
  BadRequestException, Catch, ConflictException, HttpException, Injectable, Logger, NotFoundException,
  type ArgumentsHost, type ExceptionFilter, type PipeTransform,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import type { Requeteur } from './bd.js';

@Injectable()
export class Valider<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(valeur: unknown): z.infer<T> {
    const r = this.schema.safeParse(valeur ?? {});
    if (!r.success) {
      throw new BadRequestException({
        message: 'Données invalides',
        erreurs: r.error.issues.map((i) => ({ champ: i.path.join('.'), message: i.message })),
      });
    }
    return r.data;
  }
}

@Injectable()
export class Identifiant implements PipeTransform {
  transform(valeur: unknown): string {
    const r = z.uuid().safeParse(valeur);
    if (!r.success) throw new NotFoundException('Introuvable');
    return r.data;
  }
}

export const telephone = z
  .string()
  .transform((v) => v.replace(/[\s.-]/g, '').replace(/^00/, '+'))
  .transform((v) => (/^\d{8}$/.test(v) ? `+228${v}` : v))
  .pipe(z.string().regex(/^\+\d{8,15}$/, 'Numéro de téléphone invalide'));
// IMEI d'un boîtier GPS : 15 chiffres, parfois 16
export const imei = z.string().transform((v) => v.replace(/[\s.-]/g, '')).pipe(z.string().regex(/^\d{15,16}$/, 'Le numéro IMEI a 15 chiffres (parfois 16), sans lettre'));
export const texte = z.string().trim().min(1, 'Champ obligatoire').max(500);
export const montant = z.number().int().positive().max(100_000_000);
// Quand un fichier est joint, les nombres arrivent en texte
export const montantOuTexte = z.union([montant, z.string().regex(/^\d+$/).transform(Number).pipe(montant)]);
export const instant = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
export const jour = z.iso.date();

export const fcfa = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} F`;
export const dateFr = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

const CONFLITS: Record<string, string> = {
  utilisateur_telephone_key: 'Ce numéro de téléphone a déjà un compte',
  moto_plaque_key: 'Cette plaque est déjà enregistrée',
  moto_chassis_key: 'Ce numéro de châssis est déjà enregistré',
  moto_gps_imei_unique: 'Ce boîtier GPS (IMEI) est déjà sur une autre moto',
  moto_gps_puce_unique: 'Ce numéro de puce est déjà sur le boîtier d’une autre moto',
  un_contrat_en_cours_par_moto: 'Cette moto a déjà un contrat en cours',
  un_contrat_en_cours_par_conducteur: 'Ce conducteur a déjà un contrat en cours',
  reference_operateur_unique: 'Cette référence opérateur est déjà enregistrée',
  reference_reversement_unique: 'Un reversement porte déjà cette référence',
  une_candidature_par_moto: 'Cette moto est déjà réservée à un autre candidat',
  une_demande_par_champ: 'Une demande est déjà en attente pour cette information. Annulez-la pour en faire une autre.',
  penalite_annulee_pkey: 'Cette pénalité est déjà annulée',
};

@Catch()
export class FiltreErreurs implements ExceptionFilter {
  private readonly log = new Logger('Erreur');
  catch(e: unknown, hote: ArgumentsHost) {
    const rep = hote.switchToHttp().getResponse<Response>();
    const pgErr = e as { code?: string; constraint?: string };
    let http: HttpException | undefined;
    if (e instanceof HttpException) http = e;
    else if (pgErr.code === '23505') http = new ConflictException(CONFLITS[pgErr.constraint ?? ''] ?? 'Déjà enregistré');
    else if (pgErr.code === '23503') http = new BadRequestException('Élément lié introuvable');
    if (http) {
      rep.status(http.getStatus()).json(http.getResponse());
      return;
    }
    // JSON illisible, fichier trop gros...
    const statut = (e as { status?: number }).status;
    if (statut && statut >= 400 && statut < 500) {
      rep.status(statut).json({ statusCode: statut, message: 'Requête invalide' });
      return;
    }
    this.log.error(e instanceof Error ? e.stack : e);
    rep.status(500).json({ statusCode: 500, message: 'Erreur interne' });
  }
}

export interface Trace {
  moto?: string;
  investisseur?: string;
  conducteur?: string;
  details?: Record<string, unknown>;
}

// Garde une trace de qui a fait quoi
export async function journaliser(q: Requeteur, auteur: string | null, action: string, t: Trace = {}) {
  await q.query(
    'INSERT INTO journal (auteur, action, moto, investisseur, conducteur, details) VALUES ($1, $2, $3, $4, $5, $6)',
    [auteur, action, t.moto ?? null, t.investisseur ?? null, t.conducteur ?? null, t.details ?? {}],
  );
}

interface OptionsNotification {
  sms?: boolean;
  // Évite d'envoyer deux fois la même chose
  cle?: string;
}

// Le SMS part un peu après, voir taches.ts
export async function notifier(
  q: Requeteur, utilisateur: string, titre: string, message: string, options: OptionsNotification = {},
): Promise<boolean> {
  const r = await q.query(
    'INSERT INTO notification (utilisateur, titre, message, sms, cle) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (cle) DO NOTHING',
    [utilisateur, titre, message, options.sms ?? false, options.cle ?? null],
  );
  return r.rowCount === 1;
}

export async function notifierGestionnaire(q: Requeteur, titre: string, message: string, options: OptionsNotification = {}) {
  const { rows } = await q.query("SELECT id FROM utilisateur WHERE role = 'gestionnaire'");
  for (const g of rows) await notifier(q, g.id, titre, message, options);
}
