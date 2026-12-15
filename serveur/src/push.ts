import { Body, Controller, Delete, Get, HttpCode, Injectable, Logger, NotFoundException, Post } from '@nestjs/common';
import webpush from 'web-push';
import { z } from 'zod';
import { Moi, Roles, TOUS, type Role, type Session } from './auth.js';
import { Bd } from './bd.js';
import { Valider } from './commun.js';
import { config } from './config.js';

// Notifications push : un avis s'affiche sur le téléphone même quand l'application est fermée.
// Elles s'ajoutent aux SMS, sans les remplacer

export const pushActif = Boolean(config.VAPID_PUBLIQUE && config.VAPID_PRIVEE);

// La page des avis de chaque espace, ouverte quand on touche la notification
const LIENS: Record<Role, string> = {
  gestionnaire: '/notifications', agent: '/agent/notifications', investisseur: '/investisseur/notifications', conducteur: '/conducteur/notifications',
};

export interface Abonnement { endpoint: string; p256dh: string; auth: string }

@Injectable()
export class Push {
  private readonly log = new Logger('Push');
  private enCours = false;

  constructor(private readonly bd: Bd) {
    if (pushActif) webpush.setVapidDetails('https://fleetiq-web.vercel.app', config.VAPID_PUBLIQUE!, config.VAPID_PRIVEE!);
  }

  // Renvoie false quand l'appareil n'existe plus (application désinstallée, notifications retirées)
  async envoyer(a: Abonnement, avis: { titre: string; message: string; lien: string }): Promise<boolean> {
    try {
      await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify(avis), { TTL: 86_400, urgency: 'high' });
      return true;
    } catch (e) {
      const statut = (e as { statusCode?: number }).statusCode;
      if (statut === 404 || statut === 410) return false;
      throw e;
    }
  }

  // Les avis pas encore partis vont vers les appareils abonnés. Une seule tentative : un push perdu reste dans la liste des avis
  async envoyerEnAttente() {
    if (this.enCours) return;
    this.enCours = true;
    try {
      const { rows } = await this.bd.pool.query(
        `UPDATE notification SET push_traite_le = now()
         WHERE id IN (SELECT id FROM notification WHERE push_traite_le IS NULL ORDER BY id LIMIT 100)
         RETURNING id, utilisateur, titre, message, cree_le`);
      if (!pushActif || !rows.length) return;
      const { rows: abonnes } = await this.bd.pool.query(
        `SELECT a.endpoint, a.p256dh, a.auth, a.utilisateur, u.role FROM abonnement_push a JOIN utilisateur u ON u.id = a.utilisateur
         WHERE a.utilisateur = ANY($1)`, [[...new Set(rows.map((r) => r.utilisateur))]]);
      for (const n of rows) {
        for (const a of abonnes.filter((x) => x.utilisateur === n.utilisateur)) {
          try {
            if (!(await this.envoyer(a, { titre: n.titre, message: n.message, lien: LIENS[a.role as Role] }))) {
              await this.bd.pool.query('DELETE FROM abonnement_push WHERE endpoint = $1', [a.endpoint]);
            }
          } catch (e) {
            this.log.warn(`Push ${n.id} non envoyé : ${(e as Error).message}`);
          }
        }
      }
    } catch (e) {
      this.log.error((e as Error).message);
    } finally {
      this.enCours = false;
    }
  }
}

const abonnement = z.object({
  endpoint: z.string().url().startsWith('https://').max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
const desabonnement = z.object({ endpoint: z.string().max(1000) });

@Controller('push')
@Roles(...TOUS)
export class PushController {
  constructor(private readonly bd: Bd, private readonly push: Push) {}

  // La clé publique dont le navigateur a besoin pour s'abonner ; null si le site n'a pas de push
  @Get('cle')
  cle() {
    return { cle: pushActif ? config.VAPID_PUBLIQUE : null };
  }

  // Cet appareil reçoit désormais les avis de la personne connectée
  @Post('abonnement') @HttpCode(204)
  async abonner(@Moi() s: Session, @Body(new Valider(abonnement)) b: z.infer<typeof abonnement>) {
    if (!pushActif) throw new NotFoundException('Les notifications ne sont pas disponibles');
    await this.bd.tx(async (q) => {
      await q.query('DELETE FROM abonnement_push WHERE endpoint = $1', [b.endpoint]);
      await q.query('INSERT INTO abonnement_push (endpoint, session, utilisateur, p256dh, auth) VALUES ($1, $2, $3, $4, $5)',
        [b.endpoint, s.jetonHash, s.id, b.keys.p256dh, b.keys.auth]);
    });
  }

  @Delete('abonnement') @HttpCode(204)
  async desabonner(@Moi() s: Session, @Body(new Valider(desabonnement)) b: z.infer<typeof desabonnement>) {
    await this.bd.pool.query('DELETE FROM abonnement_push WHERE endpoint = $1 AND utilisateur = $2', [b.endpoint, s.id]);
  }

  // Un avis d'essai, pour voir tout de suite que ça marche
  @Post('essai') @HttpCode(204)
  async essai(@Moi() s: Session, @Body(new Valider(desabonnement)) b: z.infer<typeof desabonnement>) {
    const { rows: [a] } = await this.bd.pool.query('SELECT endpoint, p256dh, auth FROM abonnement_push WHERE endpoint = $1 AND utilisateur = $2', [b.endpoint, s.id]);
    if (!a) throw new NotFoundException('Cet appareil n’est pas abonné');
    await this.push.envoyer(a, { titre: 'Fleetiq Africa', message: 'Les notifications sont activées sur cet appareil.', lien: LIENS[s.role] });
  }
}
