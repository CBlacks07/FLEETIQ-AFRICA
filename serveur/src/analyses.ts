import type { Requeteur } from './bd.js';
import { somme, type MotoCalculee } from './etats.js';

const JOUR = 86_400_000;

// ---------- Rentabilité : ce que chaque moto rapporte à l'entreprise, frais notés déduits ----------

export interface Couts { papiers: number; entretien: number; incidents: number; aRecuperer: number }
const AUCUN: Couts = { papiers: 0, entretien: 0, incidents: 0, aRecuperer: 0 };

// Papiers et entretien payés ; incidents payés par l'entreprise, et ce que les conducteurs doivent encore rembourser
export async function coutsParMoto(q: Requeteur, moto?: string): Promise<Map<string, Couts>> {
  const { rows } = await q.query(
    `SELECT m.id,
       coalesce((SELECT sum(montant) FROM moto_papier WHERE moto = m.id), 0)::int AS papiers,
       coalesce((SELECT sum(montant) FROM moto_entretien WHERE moto = m.id), 0)::int AS entretien,
       coalesce((SELECT sum(montant) FROM moto_incident WHERE moto = m.id AND NOT a_rembourser), 0)::int AS incidents,
       coalesce((SELECT sum(montant) FROM moto_incident WHERE moto = m.id AND a_rembourser AND rembourse_le IS NULL), 0)::int AS "aRecuperer"
     FROM moto m WHERE $1::uuid IS NULL OR m.id = $1`, [moto ?? null]);
  return new Map(rows.map((r) => [r.id as string, { papiers: r.papiers, entretien: r.entretien, incidents: r.incidents, aRecuperer: r.aRecuperer }]));
}

export function rentabilite(m: MotoCalculee, couts: Couts = AUCUN) {
  const parts = m.contrats.flatMap((c) => c.etat.parts);
  const encaisse = somme(parts, (p) => p.montant);
  const partInvestisseur = somme(parts, (p) => p.investisseur);
  const commission = somme(parts, (p) => p.commission);
  const fraisOperateur = somme(m.contrats.flatMap((c) => c.paiements.filter((p) => !p.annule_le)), (p) => p.frais);
  const frais = couts.papiers + couts.entretien + couts.incidents;
  return {
    encaisse, partInvestisseur, commission, fraisOperateur,
    papiers: couts.papiers, entretien: couts.entretien, incidents: couts.incidents, aRecuperer: couts.aRecuperer,
    resultat: commission - fraisOperateur - frais,
  };
}

// ---------- Prévision : ce qui devrait rentrer dans les semaines qui viennent ----------

export interface SemaineHistorique { attendu: number; mobile: number; especes: number }

// Semaine par semaine, ce que les contrats en cours doivent encore (avance déduite), puis le probable au rythme des semaines terminées
export function prevision(motos: MotoCalculee[], debutSemaine: Date, historique: SemaineHistorique[], semaines = 12) {
  const enCours = motos.map((m) => m.enCours).filter((c) => c !== undefined);
  const liste = Array.from({ length: semaines }, (_, i) => {
    const debut = new Date(debutSemaine.getTime() + i * 7 * JOUR);
    const fin = new Date(debut.getTime() + 7 * JOUR);
    const attendu = somme(enCours.flatMap((c) => c.etat.echeances.filter((e) => e.cloture > debut && e.cloture <= fin)),
      (e) => Math.max(e.montant - e.couvert, 0));
    return { debut, attendu };
  });
  const attenduAvant = somme(historique, (h) => h.attendu);
  // Comme sur le graphique : une avance ou un retard rattrapé ne compte pas au-delà de ce que la semaine attendait
  const recuAvant = somme(historique, (h) => Math.min(h.attendu, h.mobile + h.especes));
  const taux = attenduAvant > 0 ? recuAvant / attenduAvant : null;
  const total = (n: number) => somme(liste.slice(0, n), (s) => s.attendu);
  return {
    semaines: liste,
    taux: taux === null ? null : Math.round(taux * 100),
    quatre: { attendu: total(4), probable: taux === null ? null : Math.round(total(4) * taux) },
    douze: { attendu: total(semaines), probable: taux === null ? null : Math.round(total(semaines) * taux) },
    // Les retards déjà dus, qui peuvent encore rentrer
    arriere: somme(enCours, (c) => c.etat.retard + c.etat.penalitesDues),
  };
}

// ---------- Fiabilité : un repère simple pour décider à qui confier une moto ----------

export type Niveau = 'bon' | 'surveiller' | 'risque' | 'nouveau';
export interface IncidentPourFiabilite { conducteur: string; type: string; date: string; aRembourser: boolean; rembourseLe: Date | null; creeLe: Date }

export async function incidentsPourFiabilite(q: Requeteur, conducteur?: string): Promise<IncidentPourFiabilite[]> {
  const { rows } = await q.query(
    `SELECT conducteur, type, date, a_rembourser AS "aRembourser", rembourse_le AS "rembourseLe", cree_le AS "creeLe"
     FROM moto_incident WHERE conducteur IS NOT NULL AND ($1::uuid IS NULL OR conducteur = $1)`, [conducteur ?? null]);
  return rows;
}

export function fiabilite(conducteur: string, motos: MotoCalculee[], incidents: IncidentPourFiabilite[], maintenant: Date): { niveau: Niveau; raisons: string[] } {
  const contrats = motos.flatMap((m) => m.contrats).filter((c) => c.conducteur.id === conducteur);
  const siens = incidents.filter((i) => i.conducteur === conducteur);
  if (!contrats.length && !siens.length) return { niveau: 'nouveau', raisons: ['Pas encore d’historique'] };

  const enCours = contrats.find((c) => c.statut === 'actif' || c.statut === 'suspendu');
  const retard = enCours?.etat.semainesEnRetard ?? 0;
  const depuis = (jours: number) => maintenant.getTime() - jours * JOUR;
  const penalites = contrats.flatMap((c) => c.etat.penalites).filter((p) => p.statut !== 'annulee' && p.date.getTime() >= depuis(84)).length;
  const dateIncident = (i: IncidentPourFiabilite) => new Date(`${i.date}T00:00:00Z`).getTime();
  const accidents12 = siens.filter((i) => i.type === 'accident' && dateIncident(i) >= depuis(365)).length;
  const graves6 = siens.filter((i) => ['accident', 'infraction', 'vol'].includes(i.type) && dateIncident(i) >= depuis(182)).length;
  const dues = siens.filter((i) => i.aRembourser && !i.rembourseLe);
  // Compté depuis le jour de l’incident
  const vieilles = dues.filter((i) => dateIncident(i) < depuis(30)).length;

  const risque: string[] = [];
  const surveiller: string[] = [];
  const s = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  if (enCours?.statut === 'suspendu') risque.push('Moteur coupé en ce moment');
  if (retard >= 2) risque.push(`${s(retard, 'semaine')} de retard`);
  else if (retard === 1) surveiller.push('1 semaine de retard');
  if (penalites >= 3) risque.push(`${s(penalites, 'pénalité')} en 12 semaines`);
  else if (penalites > 0) surveiller.push(`${s(penalites, 'pénalité')} en 12 semaines`);
  if (accidents12 >= 2) risque.push(`${accidents12} accidents en 12 mois`);
  else if (graves6 > 0) surveiller.push(`${s(graves6, 'accident ou infraction')} en 6 mois`.replace('accident ou infractions', 'accidents ou infractions'));
  if (vieilles > 0) risque.push(vieilles > 1 ? `${vieilles} amendes non remboursées depuis plus d’un mois` : 'Une amende non remboursée depuis plus d’un mois');
  else if (dues.length) surveiller.push(dues.length > 1 ? `${dues.length} amendes à rembourser` : 'Une amende à rembourser');

  if (risque.length) return { niveau: 'risque', raisons: [...risque, ...surveiller] };
  if (surveiller.length) return { niveau: 'surveiller', raisons: surveiller };
  const payees = somme(contrats, (c) => c.etat.semainesPayees);
  return { niveau: 'bon', raisons: [payees ? `${s(payees, 'semaine')} payées, sans retard récent` : 'Aucun retard ni incident'] };
}
