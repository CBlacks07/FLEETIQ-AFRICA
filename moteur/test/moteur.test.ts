import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMETRES_PAR_DEFAUT, calculerChaine, calculerContrat, calculerInvestisseur, genererEcheances, remplacerConducteur,
  verifierReversement, type Contrat, type Paiement,
  motosParReversement,
} from '../src/index.ts';

const d = (s: string) => new Date(s + 'Z');
let n = 0;
const payer = (date: string, montant: number): Paiement => ({ id: `p${++n}`, date: d(date), montant });
// Mêmes dates que les exemples du cahier des charges
const contrat: Contrat = { ...PARAMETRES_PAR_DEFAUT, debut: d('2026-11-28T08:00'), premiereEcheance: d('2026-12-05T00:00') };
// Paie nb semaines, le samedi à 10h
const semaines = (nb: number, depuis = 0): Paiement[] =>
  Array.from({ length: nb }, (_, i) => ({
    id: `s${depuis + i}`, montant: 25_000, date: new Date(Date.UTC(2026, 11, 5 + 7 * (depuis + i), 10)),
  }));

test('100 échéances de 25 000 F, le samedi à 17h, clôture le dimanche à 12h', () => {
  const e = genererEcheances(contrat);
  assert.equal(e.length, 100);
  assert.equal(e.reduce((s, x) => s + x.montant, 0), 2_500_000);
  assert.ok(e.every((x) => x.montant === 25_000 && x.date.getUTCDay() === 6 && x.date.getUTCHours() === 17));
  assert.deepEqual(e[0]!.cloture, d('2026-12-06T12:00'));
});

test('montant non divisible : la somme tombe juste', () => {
  const e = genererEcheances({ ...contrat, montantTotal: 1_000_000, montantHebdo: 30_000 });
  assert.equal(e.length, 34);
  assert.equal(e.at(-1)!.montant, 10_000);
  assert.equal(e.reduce((s, x) => s + x.montant, 0), 1_000_000);
});

test('première échéance par défaut : au moins une semaine pleine de travail', () => {
  const premiere = (debut: string) => genererEcheances({ ...PARAMETRES_PAR_DEFAUT, debut: d(debut) })[0]!.date;
  assert.deepEqual(premiere('2026-12-04T09:00'), d('2026-12-12T17:00'));
  assert.deepEqual(premiere('2026-12-05T09:00'), d('2026-12-12T17:00'));
  assert.deepEqual(premiere('2026-12-06T09:00'), d('2026-12-19T17:00'));
});

test('25 000 F = 2 500 F de commission + 22 500 F investisseur', () => {
  const e = calculerContrat(contrat, [payer('2026-12-05T10:00', 25_000)], d('2026-12-05T11:00'));
  assert.equal(e.commission, 2_500);
  assert.equal(e.partInvestisseur, 22_500);
  assert.equal(e.montantDu, 0);
});

test('paiements partiels impairs : aucun franc perdu dans les arrondis', () => {
  const p = [3_333, 3_333, 18_334].map((m, i) => payer(`2026-12-05T1${i}:00`, m));
  const e = calculerContrat(contrat, p, d('2026-12-05T16:00'));
  assert.equal(e.parts.reduce((s, x) => s + x.commission, 0), 2_500);
  assert.equal(e.parts.reduce((s, x) => s + x.investisseur, 0), 22_500);
});

test('tolérance : 11h59 est à l’heure, 12h00 est en retard', () => {
  assert.equal(calculerContrat(contrat, [], d('2026-12-05T18:00')).echeances[0]!.statut, 'en_tolerance');
  const aLHeure = calculerContrat(contrat, [payer('2026-12-06T11:59', 25_000)], d('2026-12-06T12:30'));
  assert.equal(aLHeure.penalites.length, 0);
  assert.equal(aLHeure.echeances[0]!.statut, 'payee');
  const tard = calculerContrat(contrat, [payer('2026-12-06T12:00', 25_000)], d('2026-12-06T12:30'));
  assert.equal(tard.penalitesDues, 1_000);
  assert.equal(tard.recus[0]!.retard, 25_000);
});

test('tableau des pénalités de la section 2.6', () => {
  const p = [payer('2026-12-19T10:00', 25_000), payer('2026-12-21T09:00', 53_000)];
  const a = (date: string) => {
    const e = calculerContrat(contrat, p, d(date));
    return [e.retard, e.penalitesDues];
  };
  assert.deepEqual(a('2026-12-06T12:00'), [25_000, 1_000]);
  assert.deepEqual(a('2026-12-13T12:00'), [50_000, 2_000]);
  assert.deepEqual(a('2026-12-20T12:00'), [50_000, 3_000]);
  assert.deepEqual(a('2026-12-21T09:00'), [0, 0]);
});

test('deux échéances impayées : 52 000 F remettent le conducteur à jour', () => {
  const e = calculerContrat(contrat, [payer('2026-12-14T09:00', 52_000)], d('2026-12-14T10:00'));
  assert.deepEqual([e.retard, e.penalitesDues, e.surplus], [0, 0, 0]);
  assert.deepEqual(e.recus[0], { paiement: e.recus[0]!.paiement, montant: 52_000, retard: 50_000, penalites: 2_000, echeance: 0, surplus: 0 });
  assert.equal(e.partInvestisseur, 45_000, 'les pénalités ne sont pas partagées');
});

test('paiement partiel puis rattrapage dans l’ordre', () => {
  const p = [payer('2026-12-05T10:00', 10_000), payer('2026-12-12T10:00', 41_000)];
  assert.equal(calculerContrat(contrat, p, d('2026-12-07T00:00')).echeances[0]!.statut, 'partielle');
  const e = calculerContrat(contrat, p, d('2026-12-13T13:00'));
  assert.deepEqual(e.echeances.slice(0, 2).map((x) => x.statut), ['payee', 'payee']);
  assert.deepEqual([e.retard, e.penalitesDues, e.surplus], [0, 0, 0]);
});

test('40 000 F = 25 000 F + 15 000 F de surplus, partagé seulement la semaine suivante', () => {
  const p = [...semaines(40), payer('2027-09-11T10:00', 40_000)];
  const avant = calculerContrat(contrat, p, d('2027-09-11T11:00'));
  assert.deepEqual([avant.recus.at(-1)!.echeance, avant.recus.at(-1)!.surplus], [25_000, 15_000]);
  assert.equal(avant.semainesPayees, 41);
  assert.equal(avant.partInvestisseur, 41 * 22_500);
  const apres = calculerContrat(contrat, p, d('2027-09-12T12:00'));
  assert.deepEqual([apres.surplus, apres.montantDu], [0, 10_000]);
  assert.equal(apres.partInvestisseur, 41 * 22_500 + 13_500);
});

test('pénalité annulée : plus due, mais gardée dans l’historique', () => {
  const e = calculerContrat(contrat, [], d('2026-12-06T13:00'), new Set([1]));
  assert.equal(e.penalitesDues, 0);
  assert.equal(e.penalites[0]!.statut, 'annulee');
});

test('paiement annulé : tous les totaux sont corrigés ; doublon refusé', () => {
  const p = payer('2026-12-05T10:00', 25_000);
  const e = calculerContrat(contrat, [{ ...p, annule: true }], d('2026-12-05T12:00'));
  assert.deepEqual([e.totalPaye, e.partInvestisseur], [0, 0]);
  assert.throws(() => calculerContrat(contrat, [p, p], d('2026-12-05T12:00')), /deux fois/);
  assert.throws(() => calculerContrat(contrat, [payer('2026-12-05T10:00', 0.5)], d('2026-12-05T12:00')), RangeError);
});

test('fin de contrat : soldé seulement si les pénalités sont réglées', () => {
  const p = [...semaines(99, 1)]; // première semaine ratée, toujours une échéance de retard
  const fin = d('2028-12-01T00:00');
  const dernier = payer('2028-11-20T10:00', 25_000);
  const presque = calculerContrat(contrat, [...p, dernier], fin);
  assert.equal(presque.resteAPayer, 0);
  assert.equal(presque.penalitesDues, 100_000);
  assert.equal(presque.solde, false);
  const fini = calculerContrat(contrat, [...p, dernier, payer('2028-11-21T10:00', 100_500)], fin);
  assert.equal(fini.solde, true);
  assert.equal(fini.surplus, 500);
  assert.deepEqual([fini.commission, fini.partInvestisseur], [250_000, 2_250_000]);
});

test('paiement anticipé de tout le contrat : soldé immédiatement', () => {
  const e = calculerContrat(contrat, [payer('2026-12-01T10:00', 2_500_000)], d('2026-12-01T10:00'));
  assert.deepEqual([e.solde, e.surplus, e.partInvestisseur], [true, 0, 2_250_000]);
});

test('reprise d’un contrat en cours : pas de pénalité sur le passé', () => {
  const e = calculerContrat({ ...contrat, penalitesDepuis: d('2026-12-10T00:00') }, [], d('2026-12-13T13:00'));
  assert.deepEqual(e.penalites.map((p) => p.echeance), [2]);
});

test('remplacement : le nouveau conducteur reprend le reste, l’investisseur touche tout', () => {
  const paiements = semaines(40);
  const r = remplacerConducteur(contrat, paiements, d('2027-09-20T08:00')); // semaines 41 et 42 impayées
  assert.deepEqual(r.laisse, { retard: 50_000, penalites: 2_000, surplus: 0 });
  assert.equal(r.nouveau.montantTotal, 1_500_000);
  assert.equal(genererEcheances(r.nouveau).length, 60);
  const plusTard = d('2028-01-01T00:00');
  assert.equal(calculerContrat(r.cloture, paiements, plusTard).penalitesDues, 2_000, 'le sortant n’accumule plus rien');
  const suite = calculerContrat(r.nouveau, [payer('2027-09-21T08:00', 1_500_000)], plusTard);
  const inv = calculerInvestisseur([{ id: 'M1', prixAchat: 1_300_000, contrats: [calculerContrat(r.cloture, paiements, plusTard), suite] }], []);
  assert.equal(inv.acquis, 2_250_000);
});

test('exemple 7.4 : moto à la 40e semaine', () => {
  const e = calculerContrat(contrat, semaines(40), d('2027-09-04T18:00'));
  assert.deepEqual([e.totalPaye, e.resteAPayer, e.semainesRestantes], [1_000_000, 1_500_000, 60]);
  const rev = { id: 'r', date: d('2027-09-01T00:00'), montant: 877_500, reference: 'x', preuve: 'x.pdf' };
  const i = calculerInvestisseur([{ id: 'M1', prixAchat: 1_300_000, contrats: [e] }], [rev]);
  assert.deepEqual([i.acquis, i.aReverser, i.capitalRecupere], [900_000, 22_500, 6_750]);
  assert.deepEqual(i.detail.map((x) => [x.echeance, x.montant]), [[40, 22_500]]);
});

test('seuil de rentabilité à la 58e semaine', () => {
  const apres = (nb: number) => calculerInvestisseur(
    [{ id: 'M1', prixAchat: 1_300_000, contrats: [calculerContrat(contrat, semaines(nb), d('2029-01-01T00:00'))] }], []);
  assert.equal(apres(57).seuilAtteint, false);
  assert.equal(apres(58).seuilAtteint, true);
});

test('reversement refusé sans preuve ou au-dessus du solde', () => {
  const r = { id: 'r', date: d('2026-12-07T00:00'), montant: 22_500, reference: 'TM1', preuve: 'p.jpg' };
  assert.doesNotThrow(() => verifierReversement(22_500, r));
  assert.throws(() => verifierReversement(22_500, { ...r, preuve: ' ' }), /preuve/);
  assert.throws(() => verifierReversement(22_499, r), /supérieur/);
});

test('retard réglé par le sortant : déduit de la fin du nouveau contrat, compté une seule fois', () => {
  const paiements = semaines(40);
  const r = remplacerConducteur(contrat, paiements, d('2027-09-20T08:00'));
  const tardif = payer('2027-10-01T08:00', 52_500);
  const [sortant, nouveau] = calculerChaine(
    [{ contrat: r.cloture, paiements: [...paiements, tardif] }, { contrat: r.nouveau, paiements: [] }],
    d('2027-10-01T09:00'),
  );
  assert.deepEqual([sortant!.retard, sortant!.penalitesDues, sortant!.surplus, sortant!.montantDu], [0, 0, 500, 0]);
  assert.equal(nouveau!.resteAPayer, 1_450_000);
  assert.deepEqual(nouveau!.echeances.slice(-3).map((e) => e.statut), ['a_venir', 'payee', 'payee']);
  assert.deepEqual(nouveau!.finPrevue, nouveau!.echeances[57]!.date);
  assert.equal(sortant!.partInvestisseur + nouveau!.partInvestisseur, 42 * 22_500);
});

test('contrat résilié sans suite : le retard réglé après coup est partagé, la semaine en cours n’est plus due', () => {
  const c = { ...contrat, arreteLe: d('2026-12-08T08:00') };
  assert.equal(calculerContrat(c, [], d('2026-12-20T00:00')).montantDu, 26_000);
  const e = calculerContrat(c, [payer('2026-12-15T08:00', 26_000)], d('2026-12-20T00:00'));
  assert.deepEqual([e.montantDu, e.surplus, e.partInvestisseur], [0, 0, 22_500]);
});

test('chaque reversement couvre les sommes les plus anciennes, moto par moto', () => {
  const part = (jour: number, investisseur: number) => ({ date: new Date(Date.UTC(2026, 0, jour)), echeance: 1, montant: investisseur, commission: 0, investisseur });
  const motos = [
    { id: 'A', prixAchat: 1, contrats: [{ parts: [part(1, 100), part(8, 100)] }] },
    { id: 'B', prixAchat: 1, contrats: [{ parts: [part(2, 100)] }] },
  ];
  const rev = (id: string, jour: number, montant: number, annule = false) => ({ id, date: new Date(Date.UTC(2026, 1, jour)), montant, reference: id, preuve: id, annule });
  const m = motosParReversement(motos, [rev('r2', 2, 120), rev('r1', 1, 150), rev('annule', 1, 100, true)]);
  assert.deepEqual(m.get('r1'), [{ moto: 'A', montant: 100 }, { moto: 'B', montant: 50 }]);
  assert.deepEqual(m.get('r2'), [{ moto: 'B', montant: 50 }, { moto: 'A', montant: 70 }]);
  assert.equal(m.has('annule'), false);
});

test('fin prévue au rythme actuel : reculée par le retard, avancée par les semaines payées d’avance', () => {
  const fin = genererEcheances(contrat).at(-1)!.date;
  const semaine = 7 * 24 * 3_600_000;
  // À l'heure : la date de la signature
  const aLHeure = calculerContrat(contrat, semaines(3), d('2026-12-20T13:00'));
  assert.deepEqual([aLHeure.finPrevue, aLHeure.finInitiale, aLHeure.semainesDAvance], [fin, fin, 0]);
  // Deux semaines sans payer : deux semaines plus tard
  const enRetard = calculerContrat(contrat, semaines(1), d('2026-12-20T13:00'));
  assert.equal(enRetard.semainesEnRetard, 2);
  assert.deepEqual(enRetard.finPrevue, new Date(fin.getTime() + 2 * semaine));
  // 85 000 F le premier samedi : la semaine, plus 60 000 F d'avance, soit 2 semaines pleines
  const enAvance = calculerContrat(contrat, [payer('2026-12-05T10:00', 85_000)], d('2026-12-05T18:00'));
  assert.deepEqual([enAvance.surplus, enAvance.semainesDAvance], [60_000, 2]);
  assert.deepEqual(enAvance.finPrevue, new Date(fin.getTime() - 2 * semaine));
});
