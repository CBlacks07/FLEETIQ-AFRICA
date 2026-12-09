// Tous les calculs d'un contrat : échéances, pénalités, surplus, commission
// Les montants sont en FCFA, sans virgule. Les dates sont en UTC, c'est l'heure de Lomé
// On ne garde aucun total, on recalcule tout à partir des paiements

const HEURE = 3_600_000;
const JOUR = 24 * HEURE;
const SEMAINE = 7 * JOUR;

export interface Contrat {
  debut: Date;
  // Un samedi. Si vide, on laisse au moins 7 jours au conducteur
  premiereEcheance?: Date;
  montantTotal: number;
  montantHebdo: number;
  // 1000 = 10 %
  tauxCommission: number;
  penalite: number;
  // Pas de pénalité avant cette date (contrats commencés avant l'application)
  penalitesDepuis?: Date;
  // Date de fin si le conducteur est remplacé ou le contrat résilié
  arreteLe?: Date;
}

export const PARAMETRES_PAR_DEFAUT = {
  montantTotal: 2_500_000,
  montantHebdo: 25_000,
  tauxCommission: 1_000,
  penalite: 1_000,
} as const;

export interface Paiement {
  id: string;
  date: Date;
  montant: number;
  annule?: boolean;
  // Retard payé par l'ancien conducteur, on l'enlève de la fin du contrat
  recouvrement?: boolean;
}

export type StatutEcheance = 'a_venir' | 'en_tolerance' | 'payee' | 'partielle' | 'impayee';

export interface Echeance {
  numero: number;
  // samedi 17h
  date: Date;
  // dimanche 12h
  cloture: Date;
  montant: number;
  couvert: number;
  statut: StatutEcheance;
}

export interface Penalite {
  echeance: number;
  date: Date;
  montant: number;
  regle: number;
  statut: 'due' | 'reglee' | 'annulee';
}

// Ce que chacun gagne sur une somme payée
export interface Part {
  date: Date;
  echeance: number;
  montant: number;
  commission: number;
  investisseur: number;
}

// Le détail qu'on met sur le reçu
export interface Recu {
  paiement: string;
  montant: number;
  retard: number;
  penalites: number;
  echeance: number;
  surplus: number;
}

export interface EtatContrat {
  echeances: Echeance[];
  penalites: Penalite[];
  parts: Part[];
  recus: Recu[];
  // Sans les pénalités ni le surplus
  totalPaye: number;
  resteAPayer: number;
  semainesPayees: number;
  semainesRestantes: number;
  retard: number;
  semainesEnRetard: number;
  penalitesDues: number;
  surplus: number;
  // Retard + pénalités + semaine en cours
  montantDu: number;
  // Au rythme actuel : décalée des semaines de retard, avancée des semaines payées d'avance
  finPrevue: Date;
  // La date de la dernière semaine, telle que prévue à la signature
  finInitiale: Date;
  // Semaines de surplus d'avance (le surplus couvre les semaines suivantes, une à une)
  semainesDAvance: number;
  commission: number;
  partInvestisseur: number;
  solde: boolean;
}

export function verifierMontant(montant: number, nom: string): void {
  if (!Number.isSafeInteger(montant) || montant <= 0) {
    throw new RangeError(`${nom} : un montant entier positif en FCFA est attendu (reçu : ${montant})`);
  }
}

function verifierDate(date: Date, nom: string): void {
  if (Number.isNaN(date.getTime())) throw new RangeError(`${nom} : date invalide`);
}

function minuit(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function genererEcheances(c: Contrat): Echeance[] {
  verifierMontant(c.montantTotal, 'Montant total');
  verifierMontant(c.montantHebdo, 'Montant hebdomadaire');
  verifierDate(c.debut, 'Début du contrat');
  let samedi: number;
  if (c.premiereEcheance) {
    verifierDate(c.premiereEcheance, 'Première échéance');
    samedi = minuit(c.premiereEcheance);
    if (new Date(samedi).getUTCDay() !== 6) throw new RangeError('La première échéance doit être un samedi');
  } else {
    samedi = minuit(c.debut) + 7 * JOUR;
    samedi += ((6 - new Date(samedi).getUTCDay() + 7) % 7) * JOUR;
  }
  const nombre = Math.ceil(c.montantTotal / c.montantHebdo);
  return Array.from({ length: nombre }, (_, i) => {
    const jour = samedi + i * SEMAINE;
    return {
      numero: i + 1,
      date: new Date(jour + 17 * HEURE),
      cloture: new Date(jour + 36 * HEURE),
      // La dernière semaine prend ce qui reste
      montant: Math.min(c.montantHebdo, c.montantTotal - i * c.montantHebdo),
      couvert: 0,
      statut: 'a_venir' as StatutEcheance,
    };
  });
}

export function calculerContrat(
  c: Contrat,
  paiements: readonly Paiement[],
  maintenant: Date,
  // Numéros des semaines dont la pénalité a été annulée
  penalitesAnnulees: ReadonlySet<number> = new Set(),
): EtatContrat {
  verifierDate(maintenant, 'Date de calcul');
  if (!Number.isInteger(c.tauxCommission) || c.tauxCommission < 0 || c.tauxCommission > 10_000) {
    throw new RangeError('Taux de commission invalide');
  }
  if (!Number.isSafeInteger(c.penalite) || c.penalite < 0) throw new RangeError('Pénalité invalide');

  const echeances = genererEcheances(c);
  const penalites: Penalite[] = [];
  const parts: Part[] = [];
  const recus: Recu[] = [];
  let totalPaye = 0;
  let surplus = 0;
  // Combien de semaines ont déjà commencé
  let ouvertes = 1;

  // On calcule sur le total payé pour ne pas perdre un franc dans les arrondis
  const commissionSur = (cumul: number) => Math.floor((cumul * c.tauxCommission) / 10_000);

  const couvrir = (e: Echeance, disponible: number, date: Date): number => {
    const montant = Math.min(disponible, e.montant - e.couvert);
    if (montant === 0) return 0;
    const commission = commissionSur(totalPaye + montant) - commissionSur(totalPaye);
    e.couvert += montant;
    totalPaye += montant;
    parts.push({ date, echeance: e.numero, montant, commission, investisseur: montant - commission });
    return montant;
  };

  const encaisser = (p: Paiement): void => {
    const t = p.date.getTime();
    const recu: Recu = { paiement: p.id, montant: p.montant, retard: 0, penalites: 0, echeance: 0, surplus: 0 };
    let reste = p.montant;
    const affecter = (e: Echeance) => {
      const m = couvrir(e, reste, p.date);
      reste -= m;
      if (e.cloture.getTime() <= t) recu.retard += m;
      else recu.echeance += m;
    };
    if (p.recouvrement) {
      for (const e of echeances.toReversed()) affecter(e);
    }
    // Après la fin du contrat, il ne doit plus que son retard
    const arrete = c.arreteLe !== undefined && p.date > c.arreteLe;
    const accessibles = echeances.slice(0, ouvertes).filter((e) => !arrete || e.cloture <= c.arreteLe!);
    // 1. les semaines dues, la plus ancienne d'abord
    for (const e of accessibles) if (minuit(e.date) <= t) affecter(e);
    // 2. les pénalités
    for (const pen of penalites) {
      if (pen.statut !== 'due') continue;
      const m = Math.min(reste, pen.montant - pen.regle);
      pen.regle += m;
      reste -= m;
      recu.penalites += m;
      if (pen.regle === pen.montant) pen.statut = 'reglee';
    }
    // 3. la semaine en cours
    for (const e of accessibles) affecter(e);
    // 4. le reste part en surplus
    recu.surplus = reste;
    surplus += reste;
    recus.push(recu);
    // Il a tout payé d'avance, pas besoin d'attendre les semaines suivantes
    if (!arrete && surplus > 0 && surplus >= c.montantTotal - totalPaye) {
      for (const e of echeances) surplus -= couvrir(e, surplus, p.date);
    }
  };

  const cloturer = (e: Echeance): void => {
    if (e.couvert < e.montant && c.penalite > 0 && !(c.penalitesDepuis && e.cloture < c.penalitesDepuis)) {
      penalites.push({
        echeance: e.numero,
        date: e.cloture,
        montant: c.penalite,
        regle: 0,
        statut: penalitesAnnulees.has(e.numero) ? 'annulee' : 'due',
      });
    }
    const suivante = echeances[e.numero];
    if (suivante) {
      ouvertes = suivante.numero;
      surplus -= couvrir(suivante, surplus, e.cloture);
    }
  };

  const ids = new Set<string>();
  for (const p of paiements) {
    verifierMontant(p.montant, `Paiement ${p.id}`);
    verifierDate(p.date, `Paiement ${p.id}`);
    if (ids.has(p.id)) throw new Error(`Paiement ${p.id} compté deux fois`);
    ids.add(p.id);
  }

  const finCalendrier = Math.min(maintenant.getTime(), c.arreteLe?.getTime() ?? Infinity);
  const aTraiter = paiements
    .filter((p) => !p.annule && p.date <= maintenant)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  let i = 0;
  for (const e of echeances) {
    if (e.cloture.getTime() > finCalendrier) break;
    // À 12h pile c'est trop tard, donc on clôture avant de compter le paiement
    for (let p = aTraiter[i]; p && p.date < e.cloture; p = aTraiter[++i]) encaisser(p);
    cloturer(e);
  }
  for (let p = aTraiter[i]; p; p = aTraiter[++i]) encaisser(p);

  let retard = 0;
  let semainesEnRetard = 0;
  let semainesPayees = 0;
  for (const e of echeances) {
    if (e.couvert === e.montant) {
      e.statut = 'payee';
      semainesPayees++;
    } else if (e.cloture.getTime() <= finCalendrier) {
      e.statut = e.couvert > 0 ? 'partielle' : 'impayee';
      retard += e.montant - e.couvert;
      semainesEnRetard++;
    } else if (e.date.getTime() <= finCalendrier) {
      e.statut = 'en_tolerance';
    }
  }
  const penalitesDues = penalites
    .filter((p) => p.statut === 'due')
    .reduce((s, p) => s + p.montant - p.regle, 0);
  const courante = echeances[ouvertes - 1]!;
  const estArrete = c.arreteLe !== undefined && c.arreteLe <= maintenant;
  const resteCourante = !estArrete && courante.cloture > maintenant ? courante.montant - courante.couvert : 0;
  const derniere = echeances.findLast((e) => e.couvert < e.montant) ?? echeances.at(-1)!;
  const commission = commissionSur(totalPaye);
  const semainesDAvance = Math.floor(surplus / c.montantHebdo);

  return {
    echeances,
    penalites,
    parts,
    recus,
    totalPaye,
    resteAPayer: c.montantTotal - totalPaye,
    semainesPayees,
    semainesRestantes: echeances.length - semainesPayees,
    retard,
    semainesEnRetard,
    penalitesDues,
    surplus,
    montantDu: retard + penalitesDues + resteCourante,
    finPrevue: new Date(derniere.date.getTime() + (semainesEnRetard - semainesDAvance) * SEMAINE),
    finInitiale: echeances.at(-1)!.date,
    semainesDAvance,
    commission,
    partInvestisseur: totalPaye - commission,
    solde: totalPaye === c.montantTotal && penalitesDues === 0,
  };
}

// Le nouveau conducteur reprend tout ce qui reste, même le retard de l'ancien.
// Comme ça l'investisseur ne perd rien
export function remplacerConducteur(
  ancien: Contrat,
  paiements: readonly Paiement[],
  dateEffet: Date,
  penalitesAnnulees: ReadonlySet<number> = new Set(),
) {
  const cloture: Contrat = { ...ancien, arreteLe: dateEffet };
  const etat = calculerContrat(cloture, paiements, dateEffet, penalitesAnnulees);
  if (etat.resteAPayer === 0) throw new Error('Contrat déjà payé : rien à reprendre');
  const { premiereEcheance: _p, penalitesDepuis: _d, arreteLe: _a, ...parametres } = ancien;
  const nouveau: Contrat = { ...parametres, debut: dateEffet, montantTotal: etat.resteAPayer };
  return {
    cloture,
    nouveau,
    laisse: { retard: etat.retard, penalites: etat.penalitesDues, surplus: etat.surplus },
  };
}

export interface Maillon {
  contrat: Contrat;
  paiements: readonly Paiement[];
  penalitesAnnulees?: ReadonlySet<number>;
}

// Calcule les contrats d'une moto qui a changé de conducteur.
// Si l'ancien paie son retard plus tard, on le déduit chez le nouveau
export function calculerChaine(maillons: readonly Maillon[], maintenant: Date): EtatContrat[] {
  let recouvrements: Paiement[] = [];
  return maillons.map(({ contrat, paiements, penalitesAnnulees }, i) => {
    const fin = i < maillons.length - 1 ? contrat.arreteLe : undefined;
    if (i < maillons.length - 1 && !fin) throw new Error('Un contrat remplacé doit avoir une date de fin');
    const avant = (p: Paiement) => !fin || p.date <= fin;
    const etat = calculerContrat(
      contrat, [...paiements.filter(avant), ...recouvrements.filter(avant)], maintenant, penalitesAnnulees,
    );
    recouvrements = recouvrements.filter((p) => !avant(p));

    const tardifs = paiements
      .filter((p) => !avant(p) && !p.annule && p.date <= maintenant)
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    for (const p of tardifs) {
      verifierMontant(p.montant, `Paiement ${p.id}`);
      const retard = Math.min(p.montant, etat.retard);
      let reste = p.montant - retard;
      let penalites = 0;
      for (const pen of etat.penalites) {
        if (pen.statut !== 'due') continue;
        const m = Math.min(reste, pen.montant - pen.regle);
        pen.regle += m;
        reste -= m;
        penalites += m;
        if (pen.regle === pen.montant) pen.statut = 'reglee';
      }
      etat.retard -= retard;
      etat.penalitesDues -= penalites;
      etat.montantDu -= retard + penalites;
      etat.surplus += reste;
      etat.recus.push({ paiement: p.id, montant: p.montant, retard, penalites, echeance: 0, surplus: reste });
      if (retard > 0) {
        recouvrements.push({ id: `recouvrement:${p.id}`, date: p.date, montant: retard, recouvrement: true });
      }
    }
    return etat;
  });
}
