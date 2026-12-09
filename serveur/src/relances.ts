import { ConflictException, Controller, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { fcfa, Identifiant, journaliser, notifier } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, type ContratCalcule } from './etats.js';
import { Taches } from './taches.js';

// Relance d'un conducteur en retard par SMS, à la demande du gestionnaire ou d'un agent.
// Un seul SMS par moto et par jour, pour ne pas harceler le conducteur

export const NOTE_SMS = 'SMS de relance envoyé';

export function messageRelance(plaque: string, c: ContratCalcule): string {
  const { retard, penalitesDues, semainesEnRetard } = c.etat;
  const semaines = semainesEnRetard > 1 ? `${semainesEnRetard} semaines` : semainesEnRetard === 1 ? '1 semaine' : null;
  const detail = [semaines && `${semaines} impayée${semainesEnRetard > 1 ? 's' : ''}`, penalitesDues > 0 && `${fcfa(penalitesDues)} de pénalités`]
    .filter(Boolean).join(' et ');
  return `Fleetiq Africa : bonjour ${c.conducteur.nom}, le paiement de la moto ${plaque} est en retard. `
    + `Montant à régler : ${fcfa(retard + penalitesDues)}${detail ? ` (${detail})` : ''}. `
    + "Payez par YAS ou Flooz depuis l'application, ou appelez-nous en cas de difficulté. Merci.";
}

// La date du dernier SMS de relance de chaque moto
export async function derniersSms(q: Requeteur): Promise<Map<string, Date>> {
  const { rows } = await q.query(
    'SELECT moto, max(date) AS date FROM evenement_moto WHERE type = $1 AND note = $2 GROUP BY moto', ['relance', NOTE_SMS]);
  return new Map(rows.map((r) => [r.moto as string, r.date as Date]));
}

@Controller()
@Roles('gestionnaire', 'agent')
export class RelancesController {
  constructor(private readonly bd: Bd, private readonly taches: Taches) {}

  @Post('motos/:id/relance-sms') @HttpCode(200)
  async relancer(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    const maintenant = horloge.maintenant();
    const jour = maintenant.toISOString().slice(0, 10);
    const message = await this.bd.tx(async (q) => {
      await q.query('SELECT 1 FROM moto WHERE id = $1 FOR UPDATE', [id]);
      const [moto] = await chargerMotos(q, { moto: id }, maintenant);
      if (!moto) throw new NotFoundException('Moto introuvable');
      const c = moto.enCours;
      if (!c || c.etat.retard + c.etat.penalitesDues === 0) throw new ConflictException('Ce conducteur n’est pas en retard');
      const texte = messageRelance(moto.plaque, c);
      // La clé du jour empêche un deuxième SMS, même si deux personnes cliquent en même temps
      const nouveau = await notifier(q, c.conducteur.id, `Moto ${moto.plaque}`, texte, { sms: true, cle: `relance:${id}:${jour}` });
      if (!nouveau) throw new ConflictException('Un SMS de relance a déjà été envoyé aujourd’hui pour cette moto. Réessayez demain.');
      await q.query('INSERT INTO evenement_moto (moto, type, note, auteur, date) VALUES ($1, $2, $3, $4, $5)',
        [id, 'relance', NOTE_SMS, s.id, maintenant]);
      await journaliser(q, s.id, 'relance_sms', {
        moto: id, investisseur: moto.investisseur.id, conducteur: c.conducteur.id,
        details: { montant: c.etat.retard + c.etat.penalitesDues, message: texte },
      });
      return texte;
    });
    // Part tout de suite, sans attendre le prochain passage des tâches
    await this.taches.envoyerSms();
    return { message };
  }
}
