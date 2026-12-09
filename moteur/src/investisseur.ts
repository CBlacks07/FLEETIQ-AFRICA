import { verifierMontant, type EtatContrat, type Part } from './contrat.ts';

export interface Reversement {
  id: string;
  date: Date;
  montant: number;
  reference: string;
  preuve: string;
  annule?: boolean;
}

export interface PartMoto extends Part {
  moto: string;
}

export interface Moto {
  id: string;
  prixAchat: number;
  // Plusieurs si la moto a changé de conducteur
  contrats: readonly Pick<EtatContrat, 'parts'>[];
}

export interface SommeAReverser {
  moto: string;
  echeance: number;
  depuis: Date;
  montant: number;
}

export interface EtatInvestisseur {
  capitalInvesti: number;
  acquis: number;
  reverse: number;
  // Peut être négatif si on annule un paiement déjà reversé
  aReverser: number;
  detail: SommeAReverser[];
  // 6750 = 67,5 %
  capitalRecupere: number;
  gainNet: number;
  seuilAtteint: boolean;
}

export function calculerInvestisseur(motos: readonly Moto[], reversements: readonly Reversement[]): EtatInvestisseur {
  const parts: PartMoto[] = motos
    .flatMap((m) => m.contrats.flatMap((c) => c.parts.map((p) => ({ ...p, moto: m.id }))))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const capitalInvesti = motos.reduce((s, m) => s + m.prixAchat, 0);
  const acquis = parts.reduce((s, p) => s + p.investisseur, 0);
  const reverse = reversements.filter((r) => !r.annule).reduce((s, r) => s + r.montant, 0);

  // On paie d'abord les sommes les plus anciennes
  let couvert = reverse;
  const detail: SommeAReverser[] = [];
  for (const p of parts) {
    const m = Math.min(couvert, p.investisseur);
    couvert -= m;
    if (p.investisseur > m) {
      detail.push({ moto: p.moto, echeance: p.echeance, depuis: p.date, montant: p.investisseur - m });
    }
  }
  return {
    capitalInvesti,
    acquis,
    reverse,
    aReverser: acquis - reverse,
    detail,
    capitalRecupere: capitalInvesti === 0 ? 0 : Math.floor((reverse * 10_000) / capitalInvesti),
    gainNet: acquis - capitalInvesti,
    seuilAtteint: capitalInvesti > 0 && acquis > capitalInvesti,
  };
}

// Quelles motos chaque reversement a payées, en partant des sommes les plus anciennes
export function motosParReversement(motos: readonly Moto[], reversements: readonly Reversement[]): Map<string, { moto: string; montant: number }[]> {
  const parts = motos
    .flatMap((m) => m.contrats.flatMap((c) => c.parts.map((p) => ({ moto: m.id, date: p.date, reste: p.investisseur }))))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const resultat = new Map<string, { moto: string; montant: number }[]>();
  let i = 0;
  for (const r of reversements.filter((x) => !x.annule).sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const parMoto = new Map<string, number>();
    let reste = r.montant;
    for (let p = parts[i]; p && reste > 0; p = parts[i]) {
      const m = Math.min(reste, p.reste);
      parMoto.set(p.moto, (parMoto.get(p.moto) ?? 0) + m);
      reste -= m;
      p.reste -= m;
      if (p.reste === 0) i++;
    }
    resultat.set(r.id, [...parMoto].map(([moto, montant]) => ({ moto, montant })));
  }
  return resultat;
}

// À vérifier avant d'enregistrer un reversement
export function verifierReversement(aReverser: number, r: Reversement): void {
  verifierMontant(r.montant, 'Reversement');
  if (!r.preuve.trim()) throw new Error('La preuve du reversement est obligatoire');
  if (!r.reference.trim()) throw new Error('La référence de la transaction est obligatoire');
  if (r.montant > aReverser) throw new Error(`Montant supérieur au solde à reverser (${aReverser} FCFA)`);
}
