import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';
import { Bd } from './bd.js';
import { dateFr, fcfa, journaliser, notifier, notifierGestionnaire } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, somme } from './etats.js';
import { Sms } from './sms.js';

const JOUR = 86_400_000;
const LOME = { timeZone: 'UTC' };

@Injectable()
export class Taches {
  private readonly log = new Logger('Tâches');
  private envoiEnCours = false;
  constructor(private readonly bd: Bd, private readonly sms: Sms) {}

  @Cron('0 9 * * 5', LOME)
  rappelVendredi() { return this.rappeler(); }

  @Cron('0 8,15 * * 6', LOME)
  rappelSamedi() { return this.rappeler(); }

  @Cron('0 10 * * 0', LOME)
  rappelDimanche() { return this.rappeler(); }

  async rappeler() {
    const maintenant = horloge.maintenant();
    const heure = maintenant.toISOString().slice(0, 13);
    const dernierDelai = maintenant.getUTCDay() === 0;
    await this.bd.tx(async (q) => {
      for (const m of await chargerMotos(q, {}, maintenant)) {
        const c = m.enCours;
        if (!c || c.etat.montantDu === 0) continue;
        const e = c.etat.echeances.find((x) => x.cloture > maintenant);
        // Pas de rappel si la première échéance est encore loin
        if (c.etat.retard + c.etat.penalitesDues === 0 && e && e.date.getTime() - maintenant.getTime() > 2 * JOUR) continue;
        const limite = dernierDelai ? "aujourd'hui avant 12h pour éviter une pénalité" : 'samedi avant 17h';
        await notifier(q, c.conducteur.id, 'Rappel de paiement', `Il vous reste ${fcfa(c.etat.montantDu)} à payer, ${limite}.`,
          { sms: true, cle: `rappel:${c.id}:${heure}` });
      }
    });
  }

  // Passe toutes les heures pour rattraper un arrêt du serveur le dimanche à 12h
  @Cron('0 * * * *', LOME)
  async cloturer() {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      for (const m of await chargerMotos(q, {}, maintenant)) {
        const c = m.enCours;
        if (!c) continue;
        for (const p of c.etat.penalites) {
          if (p.statut === 'annulee' || maintenant.getTime() - p.date.getTime() > 7 * JOUR) continue;
          const nouvelle = await notifier(q, c.conducteur.id, 'Pénalité de retard',
            `La semaine ${p.echeance} n'a pas été payée à temps : pénalité de ${fcfa(p.montant)}. Total à payer : ${fcfa(c.etat.retard + c.etat.penalitesDues)}.`,
            { sms: true, cle: `penalite:${c.id}:${p.echeance}` });
          if (!nouvelle) continue;
          await notifier(q, m.investisseur.id, 'Retard de paiement', `Moto ${m.plaque} : la semaine ${p.echeance} n'a pas été payée à temps.`);
          await journaliser(q, null, 'penalite_generee', {
            moto: m.id, investisseur: m.investisseur.id, conducteur: c.conducteur.id,
            details: { contrat: c.id, echeance: p.echeance, montant: p.montant },
          });
        }
      }
    });
  }

  @Cron('30 12 * * 0', LOME)
  async alerterGestionnaire() {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const retards = (await chargerMotos(q, {}, maintenant)).filter((m) => m.enCours && m.enCours.etat.retard > 0);
      const nouvelles = somme(retards, (m) =>
        m.enCours!.etat.penalites.filter((p) => p.statut === 'due' && maintenant.getTime() - p.date.getTime() < JOUR).length);
      const message = retards.length
        ? `${retards.length} moto(s) en retard pour ${fcfa(somme(retards, (m) => m.enCours!.etat.retard))}, ${nouvelles} nouvelle(s) pénalité(s).`
        : 'Aucun impayé cette semaine.';
      await notifierGestionnaire(q, `Clôture du ${dateFr(maintenant)}`, message,
        { sms: retards.length > 0, cle: `alerte:${maintenant.toISOString().slice(0, 10)}` });
    });
  }

  // Un paiement jamais confirmé est abandonné au bout de 24h.
  // S'il finit quand même par être confirmé, il sera bien crédité.
  @Cron('15 * * * *', LOME)
  async expirerPaiements() {
    const limite = new Date(horloge.maintenant().getTime() - JOUR);
    await this.bd.pool.query("UPDATE paiement SET statut = 'echoue' WHERE statut = 'en_attente' AND lance_le < $1", [limite]);
  }

  @Cron('45 3 * * *', LOME)
  async nettoyer() {
    await this.bd.pool.query("DELETE FROM session WHERE vu_le < now() - interval '30 days'");
    await this.bd.pool.query("DELETE FROM code_sms WHERE cree_le < now() - interval '2 days'");
    await this.bd.pool.query("DELETE FROM inscription_code WHERE cree_le < now() - interval '2 days'");
  }

  @Interval(10_000)
  async envoyerSms() {
    if (this.envoiEnCours) return;
    this.envoiEnCours = true;
    try {
      const { rows } = await this.bd.pool.query(
        `SELECT n.id, n.message, u.telephone FROM notification n JOIN utilisateur u ON u.id = n.utilisateur
         WHERE n.sms AND n.sms_envoye_le IS NULL AND n.sms_essais < 5 ORDER BY n.id LIMIT 50`);
      for (const n of rows) {
        await this.bd.pool.query('UPDATE notification SET sms_essais = sms_essais + 1 WHERE id = $1', [n.id]);
        try {
          await this.sms.envoyer(n.telephone, n.message);
          await this.bd.pool.query('UPDATE notification SET sms_envoye_le = now() WHERE id = $1', [n.id]);
        } catch (e) {
          this.log.warn(`SMS ${n.id} non envoyé : ${(e as Error).message}`);
        }
      }
    } catch (e) {
      this.log.error((e as Error).message);
    } finally {
      this.envoiEnCours = false;
    }
  }
}
