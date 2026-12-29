import { calculerChaine, calculerInvestisseur, motosParReversement, type Contrat, type EtatContrat, type Reversement } from 'moteur-tricycles';
import type { Requeteur } from './bd.js';

export type StatutContrat = 'actif' | 'suspendu' | 'remplace' | 'solde' | 'resilie';
export type StatutMoto = 'libre' | 'a_jour' | 'en_retard' | 'suspendue' | 'cedee';
export type Mode = 'yas' | 'flooz' | 'especes';

export interface LignePaiement {
  id: string;
  contrat: string;
  montant: number;
  mode: Mode;
  date: Date;
  frais: number;
  reference_operateur: string | null;
  annule_le: Date | null;
  motif_annulation: string | null;
  recu_papier: string | null;
}

export interface ContratCalcule {
  id: string;
  statut: StatutContrat;
  conducteur: { id: string; nom: string; telephone: string };
  parametres: Contrat;
  precedent: string | null;
  motifFin: string | null;
  detteAbandonnee: boolean;
  paiements: LignePaiement[];
  etat: EtatContrat;
}

export interface MotoCalculee {
  id: string;
  plaque: string;
  chassis: string;
  marque: string;
  modele: string;
  dateAchat: string;
  prixAchat: number;
  gpsImei: string | null;
  gpsPuce: string | null;
  photos: string[];
  investisseur: { id: string; nom: string };
  statut: StatutMoto;
  // Du plus ancien au plus récent
  contrats: ContratCalcule[];
  enCours: ContratCalcule | undefined;
}

export const estEnCours = (s: StatutContrat) => s === 'actif' || s === 'suspendu';
export const somme = <T>(liste: readonly T[], f: (x: T) => number) => liste.reduce((s, x) => s + f(x), 0);

function grouper<T>(liste: T[], cle: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of liste) {
    const k = cle(x);
    const g = m.get(k);
    if (g) g.push(x);
    else m.set(k, [x]);
  }
  return m;
}

// Charge les motos et refait tous les calculs
export async function chargerMotos(
  q: Requeteur, filtre: { moto?: string; investisseur?: string }, maintenant: Date,
): Promise<MotoCalculee[]> {
  const { rows: motos } = await q.query(
    `SELECT m.*, m.date_achat AS achat, u.nom AS investisseur_nom,
            ARRAY(SELECT p.fichier::text FROM moto_photo p WHERE p.moto = m.id AND p.retiree_le IS NULL ORDER BY p.ordre) AS photos
     FROM moto m JOIN utilisateur u ON u.id = m.investisseur
     WHERE ($1::uuid IS NULL OR m.id = $1) AND ($2::uuid IS NULL OR m.investisseur = $2) ORDER BY m.plaque`,
    [filtre.moto ?? null, filtre.investisseur ?? null]);
  const ids = motos.map((m) => m.id);
  const { rows: contrats } = await q.query(
    `SELECT c.*, u.nom, u.telephone FROM contrat c JOIN utilisateur u ON u.id = c.conducteur
     WHERE c.moto = ANY($1::uuid[]) ORDER BY c.debut, c.cree_le`, [ids]);
  const idsContrats = contrats.map((c) => c.id);
  const { rows: paiements } = await q.query(
    `SELECT id, contrat, montant, mode, date, frais, reference_operateur, annule_le, motif_annulation, recu_papier
     FROM paiement WHERE statut = 'reussi' AND contrat = ANY($1::uuid[]) ORDER BY date, cree_le`, [idsContrats]);
  const { rows: annulees } = await q.query(
    'SELECT contrat, echeance FROM penalite_annulee WHERE contrat = ANY($1::uuid[])', [idsContrats]);

  const contratsParMoto = grouper(contrats, (c) => c.moto);
  const paiementsParContrat = grouper(paiements as LignePaiement[], (p) => p.contrat);
  const annuleesParContrat = grouper(annulees, (p) => p.contrat);

  return motos.map((m) => {
    const lignes = contratsParMoto.get(m.id) ?? [];
    const chaines: (typeof lignes)[] = [];
    for (const c of lignes) {
      const chaine = c.contrat_precedent && chaines.find((ch) => ch.at(-1)!.id === c.contrat_precedent);
      if (chaine) chaine.push(c);
      else chaines.push([c]);
    }
    const etats = new Map<string, EtatContrat>();
    const parametres = (c: (typeof lignes)[number]): Contrat => ({
      debut: c.debut,
      premiereEcheance: new Date(`${c.premiere_echeance}T00:00:00Z`),
      montantTotal: c.montant_total,
      montantHebdo: c.montant_hebdo,
      tauxCommission: c.taux_commission,
      penalite: c.penalite,
      ...(c.penalites_depuis && { penalitesDepuis: c.penalites_depuis }),
      ...(c.arrete_le && { arreteLe: c.arrete_le }),
    });
    for (const chaine of chaines) {
      const resultat = calculerChaine(
        chaine.map((c) => ({
          contrat: parametres(c),
          paiements: (paiementsParContrat.get(c.id) ?? []).map((p) => ({
            id: p.id, date: p.date, montant: p.montant, annule: p.annule_le !== null,
          })),
          penalitesAnnulees: new Set((annuleesParContrat.get(c.id) ?? []).map((a) => a.echeance as number)),
        })),
        maintenant,
      );
      chaine.forEach((c, i) => {
        const etat = resultat[i]!;
        etat.surplus -= c.surplus_rendu;
        if (c.dette_abandonnee) etat.retard = etat.semainesEnRetard = etat.penalitesDues = etat.montantDu = 0;
        etats.set(c.id, etat);
      });
    }
    const calcules: ContratCalcule[] = lignes.map((c) => ({
      id: c.id,
      statut: c.statut,
      conducteur: { id: c.conducteur, nom: c.nom, telephone: c.telephone },
      parametres: parametres(c),
      precedent: c.contrat_precedent,
      motifFin: c.motif_fin,
      detteAbandonnee: c.dette_abandonnee,
      paiements: paiementsParContrat.get(c.id) ?? [],
      etat: etats.get(c.id)!,
    }));
    const enCours = calcules.find((c) => estEnCours(c.statut));
    let statut: StatutMoto = 'libre';
    if (enCours) statut = enCours.statut === 'suspendu' ? 'suspendue' : enCours.etat.retard > 0 ? 'en_retard' : 'a_jour';
    else if (calcules.some((c) => c.statut === 'solde')) statut = 'cedee';
    return {
      id: m.id, plaque: m.plaque, chassis: m.chassis, marque: m.marque, modele: m.modele, dateAchat: m.achat,
      prixAchat: m.prix_achat, gpsImei: m.gps_imei, gpsPuce: m.gps_puce, photos: m.photos, investisseur: { id: m.investisseur, nom: m.investisseur_nom },
      statut, contrats: calcules, enCours,
    };
  });
}

// Les chiffres de la moto, tous conducteurs confondus
export function synthese(m: MotoCalculee) {
  const dernier = m.contrats.at(-1);
  const chaine: ContratCalcule[] = [];
  for (let c = dernier; c; c = m.contrats.find((x) => x.id === c!.precedent)) chaine.unshift(c);
  const ouvert = dernier && (estEnCours(dernier.statut) || dernier.statut === 'solde') ? dernier : undefined;
  const e = ouvert?.etat;
  const semainesPayees = somme(chaine, (c) => c.etat.semainesPayees);
  const commissionTotale = ouvert
    ? Math.floor((ouvert.parametres.montantTotal * ouvert.parametres.tauxCommission) / 10_000)
    : 0;
  return {
    totalPaye: somme(chaine, (c) => c.etat.totalPaye),
    resteAPayer: e?.resteAPayer ?? 0,
    semainesPayees,
    semainesRestantes: e?.semainesRestantes ?? 0,
    semainesTotal: semainesPayees + (e?.semainesRestantes ?? 0),
    finPrevue: e?.finPrevue ?? null,
    finInitiale: e?.finInitiale ?? null,
    semainesDAvance: e?.semainesDAvance ?? 0,
    retard: e?.retard ?? 0,
    semainesEnRetard: e?.semainesEnRetard ?? 0,
    penalitesDues: e?.penalitesDues ?? 0,
    surplus: e?.surplus ?? 0,
    montantDu: e?.montantDu ?? 0,
    partAcquise: somme(m.contrats, (c) => c.etat.partInvestisseur),
    revenusAVenir: e ? e.resteAPayer - (commissionTotale - e.commission) : 0,
  };
}

export interface LigneReversement {
  id: string;
  investisseur: string;
  date: Date;
  montant: number;
  mode: string;
  reference: string;
  preuve: string | null;
  statut: 'confirme' | 'recu' | 'signale' | 'annule';
  message: string | null;
  reponse: string | null;
  motif_annulation: string | null;
}

export async function chargerReversements(q: Requeteur, investisseur?: string): Promise<LigneReversement[]> {
  const { rows } = await q.query(
    `SELECT id, investisseur, date, montant, mode, reference, preuve, statut, message, reponse, motif_annulation
     FROM reversement WHERE $1::uuid IS NULL OR investisseur = $1 ORDER BY date DESC, cree_le DESC`, [investisseur ?? null]);
  return rows;
}

const pourMoteur = (motos: readonly MotoCalculee[], reversements: readonly LigneReversement[]) => [
  motos.map((m) => ({ id: m.id, prixAchat: m.prixAchat, contrats: m.contrats.map((c) => c.etat) })),
  reversements.map((r): Reversement => ({
    id: r.id, date: r.date, montant: r.montant, reference: r.reference, preuve: r.preuve ?? '', annule: r.statut === 'annule',
  })),
] as const;

export function compteInvestisseur(motos: readonly MotoCalculee[], reversements: readonly LigneReversement[]) {
  return calculerInvestisseur(...pourMoteur(motos, reversements));
}

// Ajoute à chaque reversement les plaques qu'il couvre
export function avecMotos(motos: readonly MotoCalculee[], reversements: readonly LigneReversement[]) {
  const plaques = new Map(motos.map((m) => [m.id, m.plaque]));
  // Ils arrivent du plus récent au plus ancien, le moteur les veut dans l'autre sens
  const couverts = motosParReversement(...pourMoteur(motos, reversements.toReversed()));
  return reversements.map((r) => ({ ...r, motos: (couverts.get(r.id) ?? []).map((x) => ({ plaque: plaques.get(x.moto)!, montant: x.montant })) }));
}

// Quand l'investisseur aura récupéré sa mise, si tout le monde paie à l'heure
export function dateRetourInvestissement(motos: readonly MotoCalculee[], maintenant: Date): Date | null {
  const capital = somme(motos, (m) => m.prixAchat);
  const parts = motos.flatMap((m) => [
    ...m.contrats.flatMap((c) => c.etat.parts.map((p) => ({ date: p.date, montant: p.investisseur }))),
    ...(m.enCours?.etat.echeances ?? [])
      .filter((e) => e.couvert < e.montant)
      .map((e) => ({
        date: e.date > maintenant ? e.date : maintenant,
        montant: ((e.montant - e.couvert) * (10_000 - m.enCours!.parametres.tauxCommission)) / 10_000,
      })),
  ]);
  let cumul = 0;
  for (const p of parts.sort((a, b) => a.date.getTime() - b.date.getTime())) {
    cumul += p.montant;
    if (cumul > capital) return p.date;
  }
  return null;
}
