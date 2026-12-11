import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { Requeteur } from './bd.js';
import { dateFr, fcfa, journaliser, notifier } from './commun.js';
import { chargerMotos, chargerReversements, somme, type LigneReversement, type MotoCalculee } from './etats.js';
import { ecrire } from './messages.js';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MODES: Record<string, string> = { yas: 'YAS', flooz: 'Flooz', banque: 'Banque' };
const STATUTS: Record<string, string> = { confirme: 'Envoyé', recu: 'Bien reçu', signale: 'Problème signalé' };

// Une période s'écrit 2026 pour l'année ou 2026-12 pour le mois
function bornes(periode: string): [Date, Date] {
  const [a, m] = periode.split('-').map(Number) as [number, number | undefined];
  return m ? [new Date(Date.UTC(a, m - 1)), new Date(Date.UTC(a, m))] : [new Date(Date.UTC(a, 0)), new Date(Date.UTC(a + 1, 0))];
}

export const nomPeriode = (periode: string) => {
  const [a, m] = periode.split('-');
  return m ? `${MOIS[Number(m) - 1]} ${a}` : `année ${a}`;
};

export function calculerReleve(periode: string, motos: readonly MotoCalculee[], tous: readonly LigneReversement[]) {
  const [debut, fin] = bornes(periode);
  const dedans = (x: { date: Date }) => x.date >= debut && x.date < fin;
  const reversements = tous.filter((r) => r.statut !== 'annule');
  const parts = motos.flatMap((m) => m.contrats.flatMap((c) => c.etat.parts));
  const avant = somme(parts.filter((p) => p.date < debut), (p) => p.investisseur) - somme(reversements.filter((r) => r.date < debut), (r) => r.montant);
  const gagne = somme(parts.filter(dedans), (p) => p.investisseur);
  const recu = somme(reversements.filter(dedans), (r) => r.montant);
  return {
    periode, avant, gagne, recu, apres: avant + gagne - recu,
    motos: motos.flatMap((m) => m.contrats.map((c) => {
      const p = c.etat.parts.filter(dedans);
      return { plaque: m.plaque, conducteur: c.conducteur.nom, paye: somme(p, (x) => x.montant), commission: somme(p, (x) => x.commission), part: somme(p, (x) => x.investisseur) };
    })).filter((l) => l.paye > 0),
    reversements: reversements.filter(dedans).reverse(),
  };
}

// Toutes les périodes depuis le premier mouvement, la plus récente en premier
export function periodes(motos: readonly MotoCalculee[], reversements: readonly LigneReversement[], maintenant: Date) {
  const dates = [...motos.flatMap((m) => m.contrats.flatMap((c) => c.etat.parts)), ...reversements.filter((r) => r.statut !== 'annule')].map((x) => x.date.getTime());
  const mois: string[] = [];
  const annees: string[] = [];
  if (!dates.length) return { mois, annees };
  const premier = new Date(dates.reduce((a, b) => Math.min(a, b)));
  for (let d = new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth())); d <= maintenant; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1))) {
    mois.unshift(d.toISOString().slice(0, 7));
  }
  for (const m of mois) if (!annees.includes(m.slice(0, 4))) annees.push(m.slice(0, 4));
  return { mois, annees };
}

// Le logo et la police de la charte
const LOGO = fileURLToPath(new URL('../../images/logo.png', import.meta.url));
const police = (poids: number) => createRequire(import.meta.url).resolve(`@fontsource/inter/files/inter-latin-${poids}-normal.woff`);

type Colonne = [titre: string, largeur: number, aDroite?: boolean];

export function dessinerReleve(nom: string, r: ReturnType<typeof calculerReleve>, maintenant: Date) {
  const titre = `Relevé ${nomPeriode(r.periode)}`;
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: titre, Author: 'Fleetiq Africa' } });
  doc.registerFont('texte', police(400)).registerFont('gras', police(600)).registerFont('titre', police(800));
  const GAUCHE = 50;
  const BAS = 770;
  let y = 50;

  const ligne = (colonnes: Colonne[], textes: string[], gras = false) => {
    doc.font(gras ? 'gras' : 'texte').fontSize(9).fillColor('#12241e');
    const hauteur = Math.max(...textes.map((t, i) => doc.heightOfString(t, { width: colonnes[i]![1] - 8 })));
    if (y + hauteur > BAS) {
      doc.addPage();
      y = 50;
    }
    let x = GAUCHE;
    textes.forEach((t, i) => {
      const [, largeur, aDroite] = colonnes[i]!;
      doc.text(t, x, y, { width: largeur - 8, align: aDroite ? 'right' : 'left' });
      x += largeur;
    });
    y += hauteur + 5;
    doc.moveTo(GAUCHE, y).lineTo(545, y).lineWidth(0.5).strokeColor('#dde4e1').stroke();
    y += 6;
  };
  const tableau = (nomTableau: string, colonnes: Colonne[], lignes: string[][], vide: string) => {
    if (y > BAS - 70) {
      doc.addPage();
      y = 50;
    }
    y += 16;
    doc.font('titre').fontSize(12).fillColor('#0B3B2F').text(nomTableau, GAUCHE, y);
    y += 22;
    if (!lignes.length) ligne([['', 495]], [vide]);
    else {
      ligne(colonnes, colonnes.map((c) => c[0]), true);
      for (const l of lignes) ligne(colonnes, l);
    }
  };

  doc.image(LOGO, GAUCHE, y - 6, { width: 106 });
  y += 46;
  doc.moveTo(GAUCHE, y).lineTo(545, y).lineWidth(1.5).strokeColor('#F5A623').stroke();
  doc.font('titre').fontSize(20).fillColor('#0B3B2F').text(titre, GAUCHE, y + 18);
  doc.font('texte').fontSize(11).fillColor('#12241e').text(nom, GAUCHE, y + 48);
  const enCours = bornes(r.periode)[1] > maintenant ? ' Période en cours, les chiffres vont encore changer.' : '';
  doc.fontSize(9.5).fillColor('#5E6B66').text(`Établi le ${dateFr(maintenant)}.${enCours}`, GAUCHE, y + 64);
  y += 92;

  const resume: Colonne[] = [['', 345], ['', 150, true]];
  ligne(resume, ['Reste à recevoir au début', fcfa(r.avant)]);
  ligne(resume, ['Votre part gagnée sur la période', fcfa(r.gagne)]);
  ligne(resume, ['Reversements sur la période', fcfa(-r.recu)]);
  ligne(resume, ['Reste à recevoir à la fin', fcfa(r.apres)], true);

  tableau('Vos motos', [['Moto', 85], ['Conducteur', 150], ['Payé par le conducteur', 90, true], ['Commission', 80, true], ['Votre part', 90, true]],
    r.motos.map((m) => [m.plaque, m.conducteur, fcfa(m.paye), fcfa(m.commission), fcfa(m.part)]), 'Aucun paiement sur la période.');
  tableau('Reversements', [['Date', 70], ['Moyen', 65], ['Référence', 170], ['État', 100], ['Montant', 90, true]],
    r.reversements.map((v) => [dateFr(v.date), MODES[v.mode] ?? v.mode, v.reference, STATUTS[v.statut] ?? '', fcfa(v.montant)]), 'Aucun reversement sur la période.');
  doc.end();
  return doc;
}

// Le mois qui vient de finir, par exemple 2026-11 le 1er décembre
export function moisPasse(maintenant: Date): string {
  return new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - 1)).toISOString().slice(0, 7);
}

// Prévient l'investisseur que son relevé est prêt, avec les chiffres du mois dans le SMS.
// La clé empêche d'envoyer deux fois le même relevé
export async function annoncerReleve(
  q: Requeteur, investisseur: { id: string; nom: string }, periode: string,
  motos: readonly MotoCalculee[], revs: readonly LigneReversement[], cle: string,
): Promise<string | null> {
  const r = calculerReleve(periode, motos, revs);
  const texte = await ecrire(q, 'releve', {
    mois: nomPeriode(periode), gagne: fcfa(r.gagne), recu: fcfa(r.recu), reste: fcfa(r.apres), nom: investisseur.nom,
  });
  return await notifier(q, investisseur.id, `Relevé de ${nomPeriode(periode)}`, texte, { sms: true, cle }) ? texte : null;
}

// Le 1er du mois, chaque investisseur reçoit le relevé du mois passé.
// Si le serveur était arrêté, on rattrape pendant la première semaine, pas au-delà
export async function envoyerRelevesDuMois(q: Requeteur, maintenant: Date): Promise<number> {
  if (maintenant.getUTCDate() > 7) return 0;
  const periode = moisPasse(maintenant);
  const { rows } = await q.query("SELECT id, nom FROM utilisateur WHERE role = 'investisseur' AND actif ORDER BY nom");
  let envoyes = 0;
  for (const inv of rows as { id: string; nom: string }[]) {
    const motos = await chargerMotos(q, { investisseur: inv.id }, maintenant);
    const revs = await chargerReversements(q, inv.id);
    // Rien encore à ce mois-là : pas de relevé
    if (!periodes(motos, revs, maintenant).mois.includes(periode)) continue;
    if (!await annoncerReleve(q, inv, periode, motos, revs, `releve:${inv.id}:${periode}`)) continue;
    await journaliser(q, null, 'releve_envoye', { investisseur: inv.id, details: { periode } });
    envoyes++;
  }
  return envoyes;
}
