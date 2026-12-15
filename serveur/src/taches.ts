import { Controller, Get, Headers, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';
import { Bd } from './bd.js';
import { dateFr, fcfa, journaliser, notifier, notifierGestionnaire } from './commun.js';
import { Public } from './auth.js';
import { config, horloge } from './config.js';
import { chargerMotos, somme } from './etats.js';
import { echeancesParc } from './historique-moto.js';
import { remplir, texteModele } from './messages.js';
import { sommesQuiAttendent } from './attente.js';
import { envoyerRelevesDuMois } from './releves.js';
import { Push } from './push.js';
import { Sms } from './sms.js';

const JOUR = 86_400_000;
const LOME = { timeZone: 'UTC' };

// Le dernier moment prévu avant maintenant, pour une tâche qui passe ces jours-là (0 = dimanche), à ces heures-là
function dernierCreneau(maintenant: Date, jours: number[] | null, heures: number[] | null, minute: number): Date {
  const t = new Date(maintenant);
  t.setUTCMinutes(minute, 0, 0);
  if (t > maintenant) t.setUTCHours(t.getUTCHours() - 1);
  for (let i = 0; i < 24 * 8; i++, t.setUTCHours(t.getUTCHours() - 1)) {
    if ((!jours || jours.includes(t.getUTCDay())) && (!heures || heures.includes(t.getUTCHours()))) break;
  }
  return t;
}

const HEURE = 3_600_000;
// Sur le site en ligne, rien ne tourne en continu : à chaque passage on lance ce qui aurait dû l'être.
// Un rappel trop vieux ne sert plus à rien, on le saute
const PLANNING = [
  { nom: 'rappelVendredi', jours: [5], heures: [9], minute: 0, delai: 3 * HEURE },
  { nom: 'rappelSamedi', jours: [6], heures: [8, 15], minute: 0, delai: 3 * HEURE },
  { nom: 'rappelDimanche', jours: [0], heures: [10], minute: 0, delai: 2 * HEURE },
  { nom: 'cloturer', jours: null, heures: null, minute: 0, delai: Infinity },
  { nom: 'alerterGestionnaire', jours: [0], heures: [12], minute: 30, delai: 6 * HEURE },
  { nom: 'alerterEcheances', jours: null, heures: [7], minute: 0, delai: Infinity },
  { nom: 'expirerPaiements', jours: null, heures: null, minute: 15, delai: Infinity },
  { nom: 'alerterAttente', jours: null, heures: [9], minute: 0, delai: 12 * HEURE },
  { nom: 'envoyerReleves', jours: null, heures: [8], minute: 0, delai: Infinity },
  { nom: 'nettoyer', jours: null, heures: [3], minute: 45, delai: Infinity },
] as const;

@Injectable()
export class Taches {
  private readonly log = new Logger('Tâches');
  private envoiEnCours = false;
  constructor(private readonly bd: Bd, private readonly sms: Sms, private readonly push: Push) {}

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
      const modele = await texteModele(q, dernierDelai ? 'rappel_dimanche' : 'rappel');
      for (const m of await chargerMotos(q, {}, maintenant)) {
        const c = m.enCours;
        if (!c || c.etat.montantDu === 0) continue;
        const e = c.etat.echeances.find((x) => x.cloture > maintenant);
        // Pas de rappel si la première échéance est encore loin
        if (c.etat.retard + c.etat.penalitesDues === 0 && e && e.date.getTime() - maintenant.getTime() > 2 * JOUR) continue;
        await notifier(q, c.conducteur.id, 'Rappel de paiement',
          remplir(modele, { montant: fcfa(c.etat.montantDu), nom: c.conducteur.nom, plaque: m.plaque }),
          { sms: true, cle: `rappel:${c.id}:${heure}` });
      }
    });
  }

  // Passe toutes les heures pour rattraper un arrêt du serveur le dimanche à 12h
  @Cron('0 * * * *', LOME)
  async cloturer() {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const modele = await texteModele(q, 'penalite');
      for (const m of await chargerMotos(q, {}, maintenant)) {
        const c = m.enCours;
        if (!c) continue;
        for (const p of c.etat.penalites) {
          if (p.statut === 'annulee' || maintenant.getTime() - p.date.getTime() > 7 * JOUR) continue;
          const nouvelle = await notifier(q, c.conducteur.id, 'Pénalité de retard',
            remplir(modele, {
              semaine: p.echeance, penalite: fcfa(p.montant), total: fcfa(c.etat.retard + c.etat.penalitesDues), nom: c.conducteur.nom, plaque: m.plaque,
            }),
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

  // Chaque matin : papiers qui expirent, entretiens à faire. Une seule alerte par papier et par étape
  // (bientôt, puis expiré), pour ne pas répéter la même chaque jour
  @Cron('0 7 * * *', LOME)
  async alerterEcheances() {
    await this.bd.tx(async (q) => {
      for (const e of await echeancesParc(q)) {
        const quand = e.date.split('-').reverse().join('/');
        const [titre, message] = e.sorte === 'entretien'
          ? [e.passe ? 'Entretien en retard' : 'Entretien à prévoir',
            `Moto ${e.plaque} : l’entretien était prévu ${e.passe ? 'le' : 'pour le'} ${quand}.`]
          : [`${e.quoi} à renouveler`,
            `Moto ${e.plaque} : ${e.quoi} ${e.passe ? 'n’est plus valable depuis le' : 'n’est valable que jusqu’au'} ${quand}.`];
        await notifierGestionnaire(q, titre, message, { cle: `echeance:${e.cle}:${e.passe ? 'passe' : 'bientot'}` });
      }
    });
  }

  // Un paiement jamais confirmé est abandonné au bout de 24h.
  // S'il finit quand même par être confirmé, il sera bien crédité.
  @Cron('15 * * * *', LOME)
  async expirerPaiements() {
    const limite = new Date(horloge.maintenant().getTime() - JOUR);
    await this.bd.pool.query("UPDATE paiement SET statut = 'echoue' WHERE statut = 'en_attente' AND lance_le < $1", [limite]);
  }

  // R8 : chaque matin, les sommes qui attendent trop. Par SMS le lundi seulement, pour ne pas lasser
  @Cron('0 9 * * *', LOME)
  async alerterAttente() {
    const maintenant = horloge.maintenant();
    await this.bd.tx(async (q) => {
      const liste = await sommesQuiAttendent(q, maintenant);
      if (!liste.length) return;
      const noms = liste.slice(0, 3).map((i) => `${i.nom} (${fcfa(i.total)}, ${i.jours} jours)`).join(', ');
      const plus = liste.length > 3 ? ` et ${liste.length - 3} autre(s)` : '';
      await notifierGestionnaire(q, 'Reversements en attente',
        `${liste.length} investisseur(s) attendent depuis trop longtemps : ${noms}${plus}. Total : ${fcfa(somme(liste, (i) => i.total))}.`,
        { sms: maintenant.getUTCDay() === 1, cle: `attente:${maintenant.toISOString().slice(0, 10)}` });
    });
  }

  // Tous les jours à 8h : ne fait quelque chose que la première semaine du mois
  @Cron('0 8 * * *', LOME)
  async envoyerReleves() {
    const n = await this.bd.tx((q) => envoyerRelevesDuMois(q, horloge.maintenant()));
    if (n) this.log.log(`${n} relevé(s) du mois annoncé(s)`);
  }

  @Cron('45 3 * * *', LOME)
  async nettoyer() {
    await this.bd.pool.query("DELETE FROM session WHERE vu_le < now() - interval '30 days'");
    await this.bd.pool.query("DELETE FROM code_sms WHERE cree_le < now() - interval '2 days'");
    await this.bd.pool.query("DELETE FROM inscription_code WHERE cree_le < now() - interval '2 days'");
  }

  async rattraper() {
    const maintenant = horloge.maintenant();
    for (const t of PLANNING) {
      const prevu = dernierCreneau(maintenant, t.jours as number[] | null, t.heures as number[] | null, t.minute);
      // On prend la tâche d'un coup : une seule copie du serveur la lance
      const { rows: [pris] } = await this.bd.pool.query(
        `WITH avant AS (SELECT le FROM tache_passage WHERE nom = $1)
         INSERT INTO tache_passage (nom, le) VALUES ($1, $2) ON CONFLICT (nom) DO UPDATE SET le = EXCLUDED.le
         WHERE tache_passage.le < $3 RETURNING (SELECT le FROM avant) AS avant`, [t.nom, maintenant, prevu]);
      // Pas pris, première fois (on ne relance pas le passé) ou trop tard
      if (!pris?.avant || maintenant.getTime() - prevu.getTime() > t.delai) continue;
      try {
        await this[t.nom]();
      } catch (e) {
        this.log.error(`${t.nom} : ${(e as Error).message}`);
        await this.bd.pool.query('UPDATE tache_passage SET le = $2 WHERE nom = $1', [t.nom, pris.avant]);
      }
    }
    await this.envoyerAvis();
  }

  // SMS et notifications push en attente
  async envoyerAvis() {
    await Promise.all([this.envoyerSms(), this.push.envoyerEnAttente()]);
  }

  @Interval(10_000)
  async envoyerPush() {
    await this.push.envoyerEnAttente();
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

// Appelé chaque jour par Vercel, au cas où personne n'utilise le site
@Controller('taches')
export class TachesController {
  constructor(private readonly taches: Taches) {}

  @Public() @Get()
  async lancer(@Headers('authorization') jeton?: string) {
    if (!config.CRON_SECRET || jeton !== `Bearer ${config.CRON_SECRET}`) throw new NotFoundException();
    await this.taches.rattraper();
    return { fait: true };
  }
}
