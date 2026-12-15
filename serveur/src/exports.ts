import { Controller, Get, NotFoundException, Param, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { dateFr, jour, Valider } from './commun.js';
import { horloge } from './config.js';
import { coutsParMoto, rentabilite as calculerRentabilite } from './analyses.js';
import { chargerMotos, chargerReversements, compteInvestisseur, somme, synthese, type MotoCalculee } from './etats.js';
import { classeur, nomFichier, telechargement, type Feuille, type Valeur } from './excel.js';

// Les listes du gestionnaire en fichier Excel, avec la même présentation que le modèle d'import

const MOYENS: Record<string, string> = { yas: 'YAS', flooz: 'Flooz', especes: 'Espèces', banque: 'Banque', reprise: 'Avant l’application' };
const STATUTS_MOTO: Record<string, string> = { a_jour: 'À jour', en_retard: 'En retard', suspendue: 'Suspendue', libre: 'Sans conducteur', cedee: 'Cédée' };
const STATUTS_REVERSEMENT: Record<string, string> = { confirme: 'Envoyé', recu: 'Reçu par l’investisseur', signale: 'Problème signalé', annule: 'Annulé' };
const MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const periode = z.object({ du: jour.optional(), au: jour.optional() });
type Periode = z.infer<typeof periode>;

interface Contexte {
  q: Requeteur;
  maintenant: Date;
  du: Date | null;
  // Exclu : le lendemain du dernier jour choisi
  au: Date | null;
  info: string;
}

const dans = (x: Contexte, d: Date) => (!x.du || d >= x.du) && (!x.au || d < x.au);

// Une ligne par paiement, avec la moto, le conducteur et l'investisseur
function lignesPaiements(motos: MotoCalculee[], x: Contexte) {
  return motos.flatMap((m) => m.contrats.flatMap((c) => c.paiements.filter((p) => dans(x, p.date)).map((p) => ({ m, c, p }))))
    .sort((a, b) => a.p.date.getTime() - b.p.date.getTime());
}

async function paiements(x: Contexte): Promise<Feuille[]> {
  const tous = lignesPaiements(await chargerMotos(x.q, {}, x.maintenant), x);
  const colonnes = [
    { titre: 'Date', largeur: 12, type: 'date' as const },
    { titre: 'Moto', largeur: 13 },
    { titre: 'Conducteur', largeur: 26 },
    { titre: 'Téléphone', largeur: 14, type: 'telephone' as const },
    { titre: 'Investisseur', largeur: 26 },
    { titre: 'Moyen', largeur: 18 },
    { titre: 'Référence', largeur: 40 },
    { titre: 'Montant (F)', largeur: 14, type: 'montant' as const },
    { titre: 'Frais opérateur (F)', largeur: 14, type: 'montant' as const },
  ];
  const ligne = ({ m, c, p }: (typeof tous)[number]): Valeur[] => [
    p.date, m.plaque, c.conducteur.nom, c.conducteur.telephone, m.investisseur.nom, MOYENS[p.mode] ?? p.mode,
    p.reference_operateur ?? '', p.montant, p.frais,
  ];
  const valides = tous.filter((t) => !t.p.annule_le);
  const annules = tous.filter((t) => t.p.annule_le);
  const feuilles: Feuille[] = [{
    nom: 'Paiements', titre: 'Paiements reçus', info: x.info, colonnes,
    lignes: valides.map(ligne), totaux: [7, 8],
  }];
  if (annules.length) {
    feuilles.push({
      nom: 'Annulés', titre: 'Paiements annulés', info: `${x.info}. Ces paiements ne comptent dans aucun total.`,
      colonnes: [...colonnes, { titre: 'Annulé le', largeur: 12, type: 'date' }, { titre: 'Motif', largeur: 40 }],
      lignes: annules.map((t) => [...ligne(t), t.p.annule_le, t.p.motif_annulation ?? '']),
    });
  }
  return feuilles;
}

async function reversements(x: Contexte): Promise<Feuille[]> {
  const { rows } = await x.q.query('SELECT u.id, u.nom, u.telephone FROM utilisateur u JOIN investisseur i ON i.id = u.id');
  const personnes = new Map(rows.map((r) => [r.id as string, r as { nom: string; telephone: string }]));
  const tous = (await chargerReversements(x.q)).filter((r) => dans(x, r.date)).sort((a, b) => a.date.getTime() - b.date.getTime());
  const colonnes = [
    { titre: 'Date', largeur: 12, type: 'date' as const },
    { titre: 'Investisseur', largeur: 28 },
    { titre: 'Téléphone', largeur: 14, type: 'telephone' as const },
    { titre: 'Moyen', largeur: 18 },
    { titre: 'Référence', largeur: 22 },
    { titre: 'Montant (F)', largeur: 14, type: 'montant' as const },
    { titre: 'Statut', largeur: 24 },
  ];
  const ligne = (r: (typeof tous)[number]): Valeur[] => [
    r.date, personnes.get(r.investisseur)?.nom ?? '', personnes.get(r.investisseur)?.telephone ?? '',
    MOYENS[r.mode] ?? r.mode, r.reference, r.montant, STATUTS_REVERSEMENT[r.statut] ?? r.statut,
  ];
  const valides = tous.filter((r) => r.statut !== 'annule');
  const annules = tous.filter((r) => r.statut === 'annule');
  const feuilles: Feuille[] = [{ nom: 'Reversements', titre: 'Reversements aux investisseurs', info: x.info, colonnes, lignes: valides.map(ligne), totaux: [5] }];
  if (annules.length) {
    feuilles.push({
      nom: 'Annulés', titre: 'Reversements annulés', info: `${x.info}. Ces reversements ne comptent dans aucun total.`,
      colonnes: [...colonnes, { titre: 'Motif', largeur: 40 }],
      lignes: annules.map((r) => [...ligne(r), r.motif_annulation ?? '']),
    });
  }
  return feuilles;
}

// Ce que gagne l'entreprise : par mois, puis par moto
async function commissions(x: Contexte): Promise<Feuille[]> {
  const motos = await chargerMotos(x.q, {}, x.maintenant);
  const parts = motos.flatMap((m) => m.contrats.flatMap((c) => c.etat.parts.filter((p) => dans(x, p.date)).map((p) => ({ m, p }))));
  const frais = lignesPaiements(motos, x).filter((t) => !t.p.annule_le);
  const cleMois = (d: Date) => d.toISOString().slice(0, 7);
  const mois = [...new Set([...parts.map((t) => cleMois(t.p.date)), ...frais.map((t) => cleMois(t.p.date))])].sort();
  const montants = [
    { titre: 'Encaissé (F)', largeur: 15, type: 'montant' as const },
    { titre: 'Part des investisseurs (F)', largeur: 17, type: 'montant' as const },
    { titre: 'Commission (F)', largeur: 15, type: 'montant' as const },
    { titre: 'Frais opérateur (F)', largeur: 15, type: 'montant' as const },
    { titre: 'Commission nette (F)', largeur: 16, type: 'montant' as const },
  ];
  const chiffres = (ps: typeof parts, fs: typeof frais): number[] => {
    const commission = somme(ps, (t) => t.p.commission);
    const f = somme(fs, (t) => t.p.frais);
    return [somme(ps, (t) => t.p.montant), somme(ps, (t) => t.p.investisseur), commission, f, commission - f];
  };
  const parMois = mois.map((k) => {
    const nom = MOIS.format(new Date(`${k}-01T00:00:00Z`));
    return [nom[0]!.toUpperCase() + nom.slice(1), ...chiffres(parts.filter((t) => cleMois(t.p.date) === k), frais.filter((t) => cleMois(t.p.date) === k))];
  });
  const parMoto = motos
    .map((m) => [m.plaque, m.investisseur.nom, ...chiffres(parts.filter((t) => t.m.id === m.id), frais.filter((t) => t.m.id === m.id))] as Valeur[])
    .filter((l) => l.slice(2).some((v) => v !== 0));
  const note = `${x.info}. Les pénalités de retard ne sont pas comptées ici.`;
  return [
    { nom: 'Par mois', titre: 'Commissions par mois', info: note, colonnes: [{ titre: 'Mois', largeur: 18 }, ...montants], lignes: parMois, totaux: [1, 2, 3, 4, 5] },
    { nom: 'Par moto', titre: 'Commissions par moto', info: note, colonnes: [{ titre: 'Moto', largeur: 13 }, { titre: 'Investisseur', largeur: 26 }, ...montants], lignes: parMoto, totaux: [2, 3, 4, 5, 6] },
  ];
}

async function retards(x: Contexte): Promise<Feuille[]> {
  const motos = await chargerMotos(x.q, {}, x.maintenant);
  const { rows } = await x.q.query("SELECT moto, max(date) AS date FROM evenement_moto WHERE type = 'relance' GROUP BY moto");
  const relances = new Map(rows.map((r) => [r.moto as string, r.date as Date]));
  const lignes = motos
    .filter((m) => m.enCours && m.enCours.etat.retard + m.enCours.etat.penalitesDues > 0)
    .map((m) => {
      const c = m.enCours!;
      const depuis = c.etat.echeances.find((e) => e.statut === 'impayee' || e.statut === 'partielle')?.date ?? null;
      return [
        m.plaque, c.conducteur.nom, c.conducteur.telephone, m.investisseur.nom, depuis, c.etat.semainesEnRetard,
        c.etat.retard, c.etat.penalitesDues, c.etat.retard + c.etat.penalitesDues, relances.get(m.id) ?? null,
        c.statut === 'suspendu' ? 'Oui' : 'Non',
      ] as Valeur[];
    })
    .sort((a, b) => (b[8] as number) - (a[8] as number));
  return [{
    nom: 'Retards', titre: 'Conducteurs en retard', info: x.info,
    colonnes: [
      { titre: 'Moto', largeur: 13 },
      { titre: 'Conducteur', largeur: 26 },
      { titre: 'Téléphone', largeur: 14, type: 'telephone' },
      { titre: 'Investisseur', largeur: 26 },
      { titre: 'Impayé depuis', largeur: 13, type: 'date' },
      { titre: 'Semaines en retard', largeur: 11, type: 'nombre' },
      { titre: 'Retard (F)', largeur: 13, type: 'montant' },
      { titre: 'Pénalités (F)', largeur: 13, type: 'montant' },
      { titre: 'Total dû (F)', largeur: 14, type: 'montant' },
      { titre: 'Dernière relance', largeur: 13, type: 'date' },
      { titre: 'Moteur coupé', largeur: 10 },
    ],
    lignes, totaux: [6, 7, 8],
  }];
}

async function investisseurs(x: Contexte): Promise<Feuille[]> {
  const motos = await chargerMotos(x.q, {}, x.maintenant);
  const tous = await chargerReversements(x.q);
  const { rows } = await x.q.query(
    `SELECT u.id, u.nom, u.telephone, i.mode_reversement AS mode, i.frequence
     FROM investisseur i JOIN utilisateur u ON u.id = i.id ORDER BY u.nom`);
  const frequences: Record<string, string> = { semaine: 'Chaque semaine', mois: 'Chaque mois', demande: 'À la demande' };
  const lignes = rows.map((i): Valeur[] => {
    const siennes = motos.filter((m) => m.investisseur.id === i.id);
    const siens = tous.filter((r) => r.investisseur === i.id);
    const c = compteInvestisseur(siennes, siens);
    const dernier = siens.filter((r) => r.statut !== 'annule').sort((a, b) => b.date.getTime() - a.date.getTime())[0];
    return [
      i.nom, i.telephone, siennes.length, c.capitalInvesti, c.acquis, c.reverse, c.aReverser,
      dernier?.date ?? null, MOYENS[i.mode] ?? i.mode, frequences[i.frequence] ?? i.frequence,
    ];
  });
  return [{
    nom: 'Investisseurs', titre: 'Comptes des investisseurs', info: x.info,
    colonnes: [
      { titre: 'Investisseur', largeur: 28 },
      { titre: 'Téléphone', largeur: 14, type: 'telephone' },
      { titre: 'Motos', largeur: 8, type: 'nombre' },
      { titre: 'Capital investi (F)', largeur: 15, type: 'montant' },
      { titre: 'Gagné (F)', largeur: 14, type: 'montant' },
      { titre: 'Reversé (F)', largeur: 14, type: 'montant' },
      { titre: 'À reverser (F)', largeur: 14, type: 'montant' },
      { titre: 'Dernier reversement', largeur: 13, type: 'date' },
      { titre: 'Reçoit par', largeur: 11 },
      { titre: 'Fréquence', largeur: 16 },
    ],
    lignes, totaux: [2, 3, 4, 5, 6],
  }];
}

async function motos(x: Contexte): Promise<Feuille[]> {
  const lignes = (await chargerMotos(x.q, {}, x.maintenant))
    .sort((a, b) => a.plaque.localeCompare(b.plaque, 'fr'))
    .map((m): Valeur[] => {
      const s = synthese(m);
      return [
        m.plaque, `${m.marque} ${m.modele}`.trim(), m.investisseur.nom, m.enCours?.conducteur.nom ?? '', STATUTS_MOTO[m.statut] ?? m.statut,
        new Date(`${m.dateAchat}T00:00:00Z`), m.prixAchat, s.semainesPayees, s.semainesTotal, s.totalPaye, s.resteAPayer, s.retard + s.penalitesDues, s.finPrevue,
      ];
    });
  return [{
    nom: 'Motos', titre: 'Parc de motos', info: x.info,
    colonnes: [
      { titre: 'Moto', largeur: 13 },
      { titre: 'Marque et modèle', largeur: 20 },
      { titre: 'Investisseur', largeur: 26 },
      { titre: 'Conducteur', largeur: 26 },
      { titre: 'Statut', largeur: 15 },
      { titre: 'Achetée le', largeur: 12, type: 'date' },
      { titre: 'Prix d’achat (F)', largeur: 14, type: 'montant' },
      { titre: 'Semaines payées', largeur: 10, type: 'nombre' },
      { titre: 'Semaines au total', largeur: 10, type: 'nombre' },
      { titre: 'Déjà payé (F)', largeur: 14, type: 'montant' },
      { titre: 'Reste à payer (F)', largeur: 14, type: 'montant' },
      { titre: 'En retard (F)', largeur: 13, type: 'montant' },
      { titre: 'Fin prévue', largeur: 12, type: 'date' },
    ],
    lignes, totaux: [6, 9, 10, 11],
  }];
}

const TYPES_PAPIER: Record<string, string> = {
  assurance: 'Assurance', carte_grise: 'Carte grise', visite_technique: 'Visite technique', vignette: 'Vignette', autre: 'Autre pièce',
};
const TYPES_INCIDENT: Record<string, string> = { accident: 'Accident', infraction: 'Infraction', vol: 'Vol', panne: 'Panne', autre: 'Autre' };
const TYPES_ENTRETIEN: Record<string, string> = {
  vidange: 'Vidange', pneus: 'Pneus', freins: 'Freins', revision: 'Révision', reparation: 'Réparation', autre: 'Autre',
};
// Une date de la base (« 2026-12-10 ») en date Excel
const date = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
const iso = (d: Date) => d.toISOString().slice(0, 10);
// La période choisie, pour un champ date de la base
const dansJour = (x: Contexte, d: string) => (!x.du || d >= iso(x.du)) && (!x.au || d < iso(x.au));

// Tous les papiers de toutes les motos, avec leur validité au jour de l'export
async function papiers(x: Contexte): Promise<Feuille[]> {
  const ajd = iso(x.maintenant);
  const { rows } = await x.q.query(
    `SELECT DISTINCT ON (p.moto, p.type, lower(coalesce(p.libelle, ''))) p.type, p.libelle, p.numero, p.organisme, p.debut, p.fin, p.montant, m.plaque
     FROM moto_papier p JOIN moto m ON m.id = p.moto
     ORDER BY p.moto, p.type, lower(coalesce(p.libelle, '')), p.cree_le DESC`);
  const validite = (fin: string | null) => {
    if (!fin) return 'Sans date de fin';
    if (fin < ajd) return 'Expiré';
    return (Date.parse(fin) - Date.parse(ajd)) / 86_400_000 <= 30 ? 'Expire bientôt' : 'Valable';
  };
  const lignes = rows
    .sort((a, b) => a.plaque.localeCompare(b.plaque, 'fr') || String(a.fin ?? '9').localeCompare(String(b.fin ?? '9')))
    .map((p): Valeur[] => [
      p.plaque, p.type === 'autre' ? p.libelle : TYPES_PAPIER[p.type], p.numero ?? '', p.organisme ?? '',
      date(p.debut), date(p.fin), validite(p.fin), p.montant,
    ]);
  return [{
    nom: 'Papiers', titre: 'Papiers des motos', info: `${x.info}. Le dernier papier enregistré de chaque sorte, pour chaque moto.`,
    colonnes: [
      { titre: 'Moto', largeur: 13 },
      { titre: 'Papier', largeur: 22 },
      { titre: 'Numéro', largeur: 20 },
      { titre: 'Organisme', largeur: 22 },
      { titre: 'Début', largeur: 12, type: 'date' },
      { titre: 'Fin', largeur: 12, type: 'date' },
      { titre: 'Validité', largeur: 16 },
      { titre: 'Montant (F)', largeur: 14, type: 'montant' },
    ],
    lignes, totaux: [7],
  }];
}

async function incidents(x: Contexte): Promise<Feuille[]> {
  const { rows } = await x.q.query(
    `SELECT i.type, i.date, i.lieu, i.description, i.montant, i.a_rembourser, i.rembourse_le, m.plaque, c.nom AS conducteur
     FROM moto_incident i JOIN moto m ON m.id = i.moto LEFT JOIN utilisateur c ON c.id = i.conducteur ORDER BY i.date, i.cree_le`);
  const lignes = rows.filter((i) => dansJour(x, i.date)).map((i): Valeur[] => [
    date(i.date), i.plaque, TYPES_INCIDENT[i.type] ?? i.type, i.conducteur ?? '', i.lieu ?? '', i.description, i.montant,
    !i.a_rembourser ? 'Entreprise' : i.rembourse_le ? 'Conducteur, remboursé' : 'Conducteur, à rembourser',
  ]);
  return [{
    nom: 'Incidents', titre: 'Accidents et infractions', info: x.info,
    colonnes: [
      { titre: 'Date', largeur: 12, type: 'date' },
      { titre: 'Moto', largeur: 13 },
      { titre: 'Quoi', largeur: 12 },
      { titre: 'Conducteur', largeur: 26 },
      { titre: 'Lieu', largeur: 20 },
      { titre: 'Ce qui s’est passé', largeur: 45 },
      { titre: 'Montant (F)', largeur: 14, type: 'montant' },
      { titre: 'À la charge de', largeur: 24 },
    ],
    lignes, totaux: [6],
  }];
}

async function entretiens(x: Contexte): Promise<Feuille[]> {
  const { rows } = await x.q.query(
    `SELECT e.type, e.date, e.kilometrage, e.prestataire, e.description, e.montant, e.prochain, m.plaque
     FROM moto_entretien e JOIN moto m ON m.id = e.moto ORDER BY e.date, e.cree_le`);
  const lignes = rows.filter((e) => dansJour(x, e.date)).map((e): Valeur[] => [
    date(e.date), e.plaque, TYPES_ENTRETIEN[e.type] ?? e.type, e.kilometrage, e.prestataire ?? '', e.description ?? '', e.montant, date(e.prochain),
  ]);
  return [{
    nom: 'Entretien', titre: 'Entretien des motos', info: x.info,
    colonnes: [
      { titre: 'Date', largeur: 12, type: 'date' },
      { titre: 'Moto', largeur: 13 },
      { titre: 'Quoi', largeur: 13 },
      { titre: 'Kilomètres', largeur: 11, type: 'nombre' },
      { titre: 'Garage', largeur: 22 },
      { titre: 'Détail', largeur: 40 },
      { titre: 'Coût (F)', largeur: 14, type: 'montant' },
      { titre: 'Prochain passage', largeur: 13, type: 'date' },
    ],
    lignes, totaux: [6],
  }];
}

// Ce que chaque moto rapporte à l'entreprise depuis le début, frais notés déduits
async function rentabilite(x: Contexte): Promise<Feuille[]> {
  const couts = await coutsParMoto(x.q);
  const lignes = (await chargerMotos(x.q, {}, x.maintenant))
    .sort((a, b) => a.plaque.localeCompare(b.plaque, 'fr'))
    .map((m): Valeur[] => {
      const r = calculerRentabilite(m, couts.get(m.id));
      return [m.plaque, m.investisseur.nom, STATUTS_MOTO[m.statut] ?? m.statut, r.encaisse, r.partInvestisseur, r.commission, r.fraisOperateur,
        r.papiers, r.entretien, r.incidents, r.resultat, r.aRecuperer];
    });
  return [{
    nom: 'Rentabilité', titre: 'Rentabilité des motos',
    info: `${x.info}. Depuis le début. Résultat = commission − frais opérateur − papiers, entretien et incidents payés par l’entreprise.`,
    colonnes: [
      { titre: 'Moto', largeur: 13 },
      { titre: 'Investisseur', largeur: 26 },
      { titre: 'Statut', largeur: 15 },
      { titre: 'Encaissé (F)', largeur: 14, type: 'montant' },
      { titre: 'Part des investisseurs (F)', largeur: 16, type: 'montant' },
      { titre: 'Commission (F)', largeur: 14, type: 'montant' },
      { titre: 'Frais opérateur (F)', largeur: 14, type: 'montant' },
      { titre: 'Papiers (F)', largeur: 13, type: 'montant' },
      { titre: 'Entretien (F)', largeur: 13, type: 'montant' },
      { titre: 'Incidents (F)', largeur: 13, type: 'montant' },
      { titre: 'Résultat (F)', largeur: 14, type: 'montant' },
      { titre: 'À récupérer des conducteurs (F)', largeur: 16, type: 'montant' },
    ],
    lignes, totaux: [3, 4, 5, 6, 7, 8, 9, 10, 11],
  }];
}

// Sujet → titre du fichier, construction, et si la période choisie s'applique
export const EXPORTS: Record<string, { nom: string; feuilles: (x: Contexte) => Promise<Feuille[]>; parPeriode: boolean }> = {
  paiements: { nom: 'Paiements', feuilles: paiements, parPeriode: true },
  reversements: { nom: 'Reversements', feuilles: reversements, parPeriode: true },
  commissions: { nom: 'Commissions', feuilles: commissions, parPeriode: true },
  retards: { nom: 'Retards', feuilles: retards, parPeriode: false },
  investisseurs: { nom: 'Investisseurs', feuilles: investisseurs, parPeriode: false },
  motos: { nom: 'Motos', feuilles: motos, parPeriode: false },
  rentabilite: { nom: 'Rentabilité des motos', feuilles: rentabilite, parPeriode: false },
  papiers: { nom: 'Papiers des motos', feuilles: papiers, parPeriode: false },
  incidents: { nom: 'Accidents et infractions', feuilles: incidents, parPeriode: true },
  entretiens: { nom: 'Entretien des motos', feuilles: entretiens, parPeriode: true },
};

function texteInfo(sujet: { parPeriode: boolean }, p: Periode, maintenant: Date, auteur: string) {
  const heure = maintenant.toISOString().slice(11, 16).replace(':', 'h');
  const quand = `Exporté le ${dateFr(maintenant)} à ${heure} par ${auteur}`;
  if (!sujet.parPeriode) return `Situation au ${dateFr(maintenant)}. ${quand}`;
  const fr = (d: string) => d.split('-').reverse().join('/');
  const p2 = p.du && p.au ? `Du ${fr(p.du)} au ${fr(p.au)}` : p.du ? `Depuis le ${fr(p.du)}` : p.au ? `Jusqu’au ${fr(p.au)}` : 'Depuis le début';
  return `${p2}. ${quand}`;
}

@Controller('exports')
@Roles('gestionnaire')
export class ExportsController {
  constructor(private readonly bd: Bd) {}

  @Get(':sujet')
  exporter(@Moi() s: Session, @Param('sujet') cle: string, @Query(new Valider(periode)) p: Periode) {
    const sujet = Object.hasOwn(EXPORTS, cle) ? EXPORTS[cle]! : null;
    if (!sujet) throw new NotFoundException('Export inconnu');
    const maintenant = horloge.maintenant();
    return this.bd.lire(async (q) => {
      const x: Contexte = {
        q, maintenant,
        du: sujet.parPeriode && p.du ? new Date(`${p.du}T00:00:00Z`) : null,
        au: sujet.parPeriode && p.au ? new Date(new Date(`${p.au}T00:00:00Z`).getTime() + 86_400_000) : null,
        info: texteInfo(sujet, p, maintenant, s.nom),
      };
      return new StreamableFile(await classeur(await sujet.feuilles(x)), {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: telechargement(nomFichier(sujet.nom, maintenant)),
      });
    });
  }
}
