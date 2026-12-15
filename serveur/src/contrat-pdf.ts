import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

// Les champs qu'on peut écrire entre accolades dans le modèle, avec un exemple pour l'aperçu
export const CHAMPS = {
  numero: ['Numéro du contrat', 'FA-2026-0001'],
  date_contrat: ['Date du contrat', '14/12/2026'],
  gestionnaire: ['Nom du gestionnaire', 'Kossi Mensah'],
  conducteur: ['Nom du conducteur', 'Edoh Tchalla'],
  conducteur_telephone: ['Téléphone du conducteur', '+228 93 00 00 03'],
  conducteur_naissance: ['Date de naissance du conducteur', '12/03/1994'],
  conducteur_lieu_naissance: ['Lieu de naissance du conducteur', 'Tsévié'],
  conducteur_adresse: ['Adresse du conducteur', 'Bè Kpota, Lomé'],
  conducteur_piece: ['Pièce d’identité du conducteur', 'CNI 0123456789'],
  conducteur_permis: ['Permis du conducteur', 'TG-P-458712'],
  garant: ['Nom du garant', 'Ama Tchalla'],
  garant_telephone: ['Téléphone du garant', '+228 90 11 22 33'],
  moto: ['Marque et modèle', 'Haojue Cargo 200'],
  plaque: ['Plaque', 'TG-5612-BK'],
  chassis: ['Numéro de châssis', 'LZSPCK1002'],
  montant_total: ['Montant total', '2 500 000 F'],
  montant_total_lettres: ['Montant total en lettres', 'deux millions cinq cent mille'],
  montant_hebdo: ['Montant par semaine', '25 000 F'],
  montant_hebdo_lettres: ['Montant par semaine en lettres', 'vingt-cinq mille'],
  semaines: ['Nombre de semaines', '100'],
  penalite: ['Pénalité par semaine en retard', '1 000 F'],
  tolerance: ['Délai de tolérance', 'dimanche suivant à 12h'],
  date_debut: ['Début du contrat', '14/12/2026'],
  premiere_echeance: ['Première échéance', '26/12/2026'],
  derniere_echeance: ['Dernière échéance', '19/11/2028'],
} as const satisfies Record<string, readonly [string, string]>;

export type Valeurs = Partial<Record<keyof typeof CHAMPS, string>>;
export const EXEMPLE = Object.fromEntries(Object.entries(CHAMPS).map(([k, [, v]]) => [k, v])) as Valeurs;

const ACCOLADES = /\{([^{}\s]*)\}/g;

// Les champs inconnus, pour refuser un modèle mal écrit avant qu'il serve
export function champsInconnus(texte: string): string[] {
  return [...new Set([...texte.matchAll(ACCOLADES)].map((m) => m[1]!).filter((c) => !(c in CHAMPS)))];
}

// Un champ vide laisse des pointillés, à remplir à la main.
// Les numéros et les montants ne se coupent pas en fin de ligne
const insecable = (v: string) => (/^\+?[\d ]+( F)?$/.test(v) ? v.replace(/ /g, String.fromCharCode(160)) : v);
export const remplir = (texte: string, v: Valeurs) =>
  texte.replace(ACCOLADES, (tout, c: string) => (c in CHAMPS ? insecable(v[c as keyof Valeurs]?.trim() || '……………………') : tout));

export const numeroContrat = (numero: number, date: Date) => `FA-${date.getUTCFullYear()}-${String(numero).padStart(4, '0')}`;

// Les montants en lettres, comme sur un chèque
const UNITES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const DIZAINES = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

function moinsDeCent(n: number, fin: boolean): string {
  if (n < 20) return UNITES[n]!;
  const d = Math.floor(n / 10);
  // 70 et 90 se disent soixante-dix et quatre-vingt-dix
  const u = d === 7 || d === 9 ? (n % 10) + 10 : n % 10;
  if (u === 0) return d === 8 && fin ? 'quatre-vingts' : DIZAINES[d]!;
  const et = (u === 1 || u === 11) && d < 8 ? ' et ' : '-';
  return `${DIZAINES[d]}${et}${UNITES[u]}`;
}

function moinsDeMille(n: number, fin: boolean): string {
  const c = Math.floor(n / 100);
  const r = n % 100;
  const cent = c === 0 ? '' : c === 1 ? 'cent' : `${UNITES[c]} cent${r === 0 && fin ? 's' : ''}`;
  if (r === 0) return cent;
  return cent ? `${cent} ${moinsDeCent(r, fin)}` : moinsDeCent(r, fin);
}

export function enLettres(n: number): string {
  if (n === 0) return 'zéro';
  const morceaux: string[] = [];
  const milliards = Math.floor(n / 1e9);
  const millions = Math.floor(n / 1e6) % 1000;
  const milliers = Math.floor(n / 1000) % 1000;
  const reste = n % 1000;
  // Million et milliard prennent un s, mille jamais
  if (milliards) morceaux.push(`${moinsDeMille(milliards, true)} milliard${milliards > 1 ? 's' : ''}`);
  if (millions) morceaux.push(`${moinsDeMille(millions, true)} million${millions > 1 ? 's' : ''}`);
  if (milliers) morceaux.push(milliers === 1 ? 'mille' : `${moinsDeMille(milliers, false)} mille`);
  if (reste) morceaux.push(moinsDeMille(reste, true));
  return morceaux.join(' ');
}

const LOGO = fileURLToPath(new URL('../../images/logo.png', import.meta.url));
const police = (poids: number) => createRequire(import.meta.url).resolve(`@fontsource/inter/files/inter-latin-${poids}-normal.woff`);

const NUIT = '#0B3B2F';
const TEXTE = '#12241e';
const DOUX = '#5E6B66';
const GAUCHE = 56;
const LARGEUR = 483;
const BAS = 770;

// # titre, ## article, - liste, le reste en paragraphes
// La preuve d'une signature faite sur le téléphone du conducteur (A12)
export interface PreuveSignature {
  image: Buffer;
  le: Date;
  telephone: string;
  empreinte: string;
  ip: string | null;
  appareil: string | null;
}

export function dessinerContrat(d: { numero: string; texte: string; valeurs: Valeurs; specimen?: boolean; signature?: PreuveSignature }) {
  const doc = new PDFDocument({
    size: 'A4', margins: { top: 56, bottom: 56, left: GAUCHE, right: 56 }, bufferPages: true,
    info: { Title: `Contrat ${d.numero}`, Author: 'Fleetiq Africa' },
  });
  doc.registerFont('texte', police(400)).registerFont('gras', police(600)).registerFont('titre', police(800));
  const texte = remplir(d.texte, d.valeurs);

  const place = (hauteur: number) => {
    if (doc.y + hauteur > BAS) doc.addPage();
  };

  doc.image(LOGO, GAUCHE, 50, { width: 106 });
  doc.font('gras').fontSize(10).fillColor(NUIT).text(`Contrat n° ${d.numero}`, GAUCHE, 56, { width: LARGEUR, align: 'right' });
  doc.font('texte').fontSize(8.5).fillColor(DOUX).text('À imprimer en deux exemplaires', GAUCHE, 71, { width: LARGEUR, align: 'right' });
  doc.moveTo(GAUCHE, 100).lineTo(GAUCHE + LARGEUR, 100).lineWidth(1.5).strokeColor('#F5A623').stroke();
  doc.y = 120;

  for (const bloc of texte.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lignes = bloc.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lignes.length) continue;
    const premiere = lignes[0]!;
    if (premiere.startsWith('# ')) {
      doc.font('titre').fontSize(16).fillColor(NUIT).text(premiere.slice(2), GAUCHE, doc.y, { width: LARGEUR, align: 'center' });
      doc.moveDown(0.8);
      lignes.shift();
    } else if (premiere.startsWith('## ')) {
      // Un titre d'article ne reste pas seul en bas de page
      place(50);
      doc.moveDown(0.3);
      doc.font('gras').fontSize(11).fillColor(NUIT).text(premiere.slice(3), GAUCHE, doc.y, { width: LARGEUR });
      doc.moveDown(0.3);
      lignes.shift();
    }
    for (const l of lignes) {
      doc.font('texte').fontSize(10).fillColor(TEXTE);
      if (l.startsWith('- ')) {
        place(14);
        const y = doc.y;
        doc.text('•', GAUCHE + 6, y);
        doc.text(l.slice(2), GAUCHE + 20, y, { width: LARGEUR - 20, align: 'justify', lineGap: 2 });
      } else {
        place(14);
        doc.text(l, GAUCHE, doc.y, { width: LARGEUR, align: 'justify', lineGap: 2 });
      }
      doc.moveDown(0.45);
    }
  }

  // Les trois signatures restent ensemble
  place(150);
  doc.moveDown(1);
  const y = doc.y;
  const colonne = (LARGEUR - 24) / 3;
  const parties: [string, string | undefined][] = [
    ['Le gestionnaire', d.valeurs.gestionnaire], ['Le conducteur', d.valeurs.conducteur], ['Le garant', d.valeurs.garant],
  ];
  parties.forEach(([role, nom], i) => {
    const x = GAUCHE + i * (colonne + 12);
    doc.font('gras').fontSize(10).fillColor(NUIT).text(role, x, y, { width: colonne });
    doc.font('texte').fontSize(9).fillColor(TEXTE).text(nom?.trim() || '……………………', x, y + 15, { width: colonne });
    doc.fontSize(8).fillColor(DOUX).text('« Lu et approuvé », puis signature', x, y + 30, { width: colonne });
    doc.roundedRect(x, y + 44, colonne, 74, 4).lineWidth(0.8).strokeColor('#85928d').stroke();
    if (i === 1 && d.signature) {
      doc.image(d.signature.image, x + 6, y + 48, { fit: [colonne - 12, 52], align: 'center', valign: 'center' });
      doc.font('texte').fontSize(7).fillColor(DOUX).text(`Signé sur téléphone le ${dateHeureFr(d.signature.le)}`, x + 6, y + 104, { width: colonne - 12, align: 'center' });
    }
  });
  if (d.signature) preuve(doc, d.numero, d.valeurs, d.signature);

  // Numéro, page et paraphes en bas de chaque page
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i);
    doc.page.margins.bottom = 0;
    doc.moveTo(GAUCHE, 790).lineTo(GAUCHE + LARGEUR, 790).lineWidth(0.5).strokeColor('#dde4e1').stroke();
    doc.font('texte').fontSize(8).fillColor(DOUX)
      .text(`Fleetiq Africa, contrat n° ${d.numero}, page ${i + 1} sur ${pages.count}`, GAUCHE, 798, { width: 300, lineBreak: false });
    doc.text('Paraphes :', GAUCHE + LARGEUR - 150, 798, { width: 150, lineBreak: false });
    if (d.specimen) {
      doc.save().rotate(-35, { origin: [297, 420] }).font('titre').fontSize(90).fillColor('#0e5b47').opacity(0.07)
        .text('APERÇU', 60, 380, { width: 480, align: 'center', lineBreak: false }).restore();
    }
  }
  doc.end();
  return doc;
}

const dateHeureFr = (d: Date) => `${d.toISOString().slice(0, 10).split('-').reverse().join('/')} à ${d.toISOString().slice(11, 16).replace(':', 'h')}`;

// Dernière page : comment et quand le conducteur a signé
function preuve(doc: PDFKit.PDFDocument, numero: string, v: Valeurs, p: PreuveSignature) {
  doc.addPage();
  doc.font('titre').fontSize(16).fillColor(NUIT).text('Preuve de signature électronique', GAUCHE, 70, { width: LARGEUR });
  doc.moveDown(0.6);
  doc.font('texte').fontSize(10).fillColor(TEXTE).text(
    `Le conducteur a lu le contrat n° ${numero} sur son téléphone, l'a accepté, l'a signé au doigt, puis a confirmé avec le code à usage unique envoyé par SMS à son numéro. Les signatures du gestionnaire et du garant figurent sur l'exemplaire papier.`,
    GAUCHE, doc.y, { width: LARGEUR, align: 'justify', lineGap: 2 });
  doc.moveDown(1);
  const lignes: [string, string][] = [
    ['Contrat', `n° ${numero}`],
    ['Signataire', v.conducteur ?? ''],
    ['Téléphone qui a reçu le code', p.telephone.replace(/^\+228(\d\d)(\d\d)(\d\d)(\d\d)$/, '+228 $1 $2 $3 $4')],
    ['Date et heure (Lomé)', dateHeureFr(p.le)],
    ['Empreinte SHA-256 du texte signé', p.empreinte],
    ['Adresse IP', p.ip ?? 'Inconnue'],
    ['Appareil', p.appareil ?? 'Inconnu'],
  ];
  for (const [nom, valeur] of lignes) {
    const y = doc.y;
    doc.font('gras').fontSize(9.5).fillColor(NUIT).text(nom, GAUCHE, y, { width: 170 });
    doc.font('texte').fontSize(9.5).fillColor(TEXTE).text(valeur, GAUCHE + 180, y, { width: LARGEUR - 180 });
    doc.y = Math.max(doc.y, y + 14) + 8;
    doc.moveTo(GAUCHE, doc.y - 4).lineTo(GAUCHE + LARGEUR, doc.y - 4).lineWidth(0.5).strokeColor('#dde4e1').stroke();
  }
  doc.moveDown(1);
  doc.font('gras').fontSize(9.5).fillColor(NUIT).text('Signature', GAUCHE, doc.y);
  doc.image(p.image, GAUCHE, doc.y + 6, { fit: [220, 90] });
  doc.y += 110;
  doc.font('texte').fontSize(8.5).fillColor(DOUX).text(
    'Pour vérifier : recalculer l\'empreinte SHA-256 du numéro du contrat suivi de son texte rempli, et la comparer à celle ci-dessus. Toute modification du texte change l\'empreinte.',
    GAUCHE, doc.y, { width: LARGEUR });
}

// Le PDF en mémoire, pour l'enregistrer
export function enBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((ok, ko) => {
    const morceaux: Buffer[] = [];
    doc.on('data', (m: Buffer) => morceaux.push(m)).on('end', () => ok(Buffer.concat(morceaux))).on('error', ko);
  });
}
