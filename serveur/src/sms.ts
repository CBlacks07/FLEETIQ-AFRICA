import { Injectable, Logger } from '@nestjs/common';

// Pour l'instant les SMS s'affichent juste dans la console
@Injectable()
export class Sms {
  private readonly log = new Logger('SMS simulé');
  // Le dernier SMS de chaque numéro, pour l'afficher sur la page pendant les essais
  private readonly derniers = new Map<string, { message: string; le: number }>();

  async envoyer(telephone: string, message: string): Promise<void> {
    this.log.log(`${telephone} : ${message}`);
    this.derniers.set(telephone, { message, le: Date.now() });
  }

  // Rien après 10 minutes, comme les codes
  dernier(telephone: string): { message: string; le: string } | null {
    const d = this.derniers.get(telephone);
    return d && Date.now() - d.le < 10 * 60_000 ? { message: d.message, le: new Date(d.le).toISOString() } : null;
  }
}
