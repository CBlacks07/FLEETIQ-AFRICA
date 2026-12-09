import { Injectable, Logger } from '@nestjs/common';
import { Bd } from './bd.js';

// Pour l'instant les SMS s'affichent juste dans la console
@Injectable()
export class Sms {
  private readonly log = new Logger('SMS simulé');
  constructor(private readonly bd: Bd) {}

  // On garde le dernier SMS de chaque numéro dans la base, pour l'afficher sur la page pendant les essais
  async envoyer(telephone: string, message: string): Promise<void> {
    this.log.log(`${telephone} : ${message}`);
    await this.bd.pool.query(
      `INSERT INTO sms_essai (telephone, message) VALUES ($1, $2)
       ON CONFLICT (telephone) DO UPDATE SET message = EXCLUDED.message, le = now()`, [telephone, message]);
  }

  // Rien après 10 minutes, comme les codes
  async dernier(telephone: string): Promise<{ message: string; le: string } | null> {
    const { rows: [d] } = await this.bd.pool.query(
      "SELECT message, le FROM sms_essai WHERE telephone = $1 AND le > now() - interval '10 minutes'", [telephone]);
    return d ? { message: d.message, le: new Date(d.le).toISOString() } : null;
  }
}
