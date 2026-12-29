import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/node';

// Tous les fichiers Excel de Fleetiq Africa ont la même présentation :
// un titre, une ligne d'information, puis un tableau aux titres verts qui restent visibles

const NUIT = '#0B3B2F';
const ENCRE_PALE = '#E4EFEB';
const JAUNE = '#F5A623';
const LIGNE = '#D5DED9';
const DOUX = '#5E6B66';
const POLICE = 'Calibri';

// code : une suite de chiffres gardée en texte (IMEI…), qu'Excel ne doit pas arrondir
export type TypeColonne = 'texte' | 'telephone' | 'code' | 'date' | 'montant' | 'nombre' | 'pourcent';
export type Valeur = string | number | Date | null | undefined;

export interface Colonne {
  titre: string;
  largeur: number;
  type?: TypeColonne;
  obligatoire?: boolean;
  // Une courte aide sous le titre, dans le modèle à remplir
  aide?: string;
  // Valeurs permises : deviennent une liste déroulante dans le modèle
  choix?: string[];
}

export interface Feuille {
  nom: string;
  titre: string;
  info: string;
  colonnes: Colonne[];
  lignes?: Valeur[][];
  // Modèle à remplir : lignes vides déjà mises en forme (les premières peuvent venir de lignes, pour un exemple)
  aRemplir?: number;
  // Additionne ces colonnes sur une dernière ligne
  totaux?: number[];
}

// Ligne où commencent les titres de colonnes (1 = première ligne)
export const LIGNE_TITRES = 4;

const FORMATS: Partial<Record<TypeColonne, string>> = {
  date: 'dd/mm/yyyy', montant: '#,##0', nombre: '#,##0', pourcent: '0.0" %"', telephone: '@', code: '@',
};

const bordure = { borderStyle: 'thin', borderColor: LIGNE } as const;

// Montants à droite, dates et petits nombres au centre, texte à gauche
const alignement = (c: Colonne) => c.type === 'montant' ? 'right' as const : c.type === 'date' || c.type === 'nombre' ? 'center' as const : 'left' as const;

function cellule(v: Valeur, c: Colonne, gras = false): Cell {
  const style = { ...bordure, fontFamily: POLICE, fontSize: 11, alignVertical: 'center' as const, align: alignement(c), indent: 1, ...(gras && { fontWeight: 'bold' as const }) };
  const format = FORMATS[c.type ?? 'texte'];
  if (v === null || v === undefined || v === '') return { ...style, ...(format && { format, type: c.type === 'date' ? Date : c.type === 'telephone' || c.type === 'code' ? String : Number }) } as Cell;
  if (v instanceof Date) return { ...style, value: v, type: Date, format: FORMATS.date! };
  if (typeof v === 'number') return { ...style, value: v, type: Number, ...(format && { format }) };
  if (c.type === 'telephone') return { ...style, value: lisible(v), type: String, format: '@' };
  return { ...style, value: v, type: String };
}

// « +22890000001 » devient « +228 90 00 00 01 » : plus lisible, et Excel ne le prend plus pour un nombre mal saisi
const lisible = (t: string) => t.replace(/^\+228(\d{2})(\d{2})(\d{2})(\d{2})$/, '+228 $1 $2 $3 $4');

// Largeur qui laisse le titre sur une ligne et chaque valeur entière
function largeur(f: Feuille, i: number): number {
  const c = f.colonnes[i]!;
  if (f.aRemplir) return c.largeur;
  const taille = (v: Valeur) => v instanceof Date ? 10
    : typeof v === 'number' ? Math.round(v).toLocaleString('fr-FR').length
    : typeof v === 'string' ? (c.type === 'telephone' ? lisible(v) : v).length : 0;
  const lignes = [...(f.lignes ?? []).map((l) => l[i]), ...(f.totaux?.includes(i) ? [somme(f, i)] : [])];
  const plusLongue = Math.max(0, ...lignes.map(taille));
  return Math.min(50, Math.ceil(Math.max(c.largeur, c.titre.length * 1.15 + 3, plusLongue * 1.1 + 3)));
}

const somme = (f: Feuille, i: number) => (f.lignes ?? []).reduce((s: number, l) => s + (typeof l[i] === 'number' ? (l[i] as number) : 0), 0);

function lignesFeuille(f: Feuille): Row[] {
  const n = f.colonnes.length;
  const titre: Row = [{ value: f.titre, fontFamily: POLICE, fontSize: 16, fontWeight: 'bold', textColor: NUIT, columnSpan: n, height: 30, alignVertical: 'center' }];
  const info: Row = [{ value: f.info, fontFamily: POLICE, fontSize: 10, fontStyle: 'italic', textColor: DOUX, columnSpan: n, height: 18 }];
  const vide: Row = [{ value: '', height: 8 }];
  const titres: Row = f.colonnes.map((c) => ({
    value: c.titre, fontFamily: POLICE, fontSize: 11, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: NUIT,
    wrap: Boolean(f.aRemplir), alignVertical: 'center', align: f.aRemplir ? 'left' : alignement(c), indent: 1, height: f.aRemplir ? 34 : 28, borderStyle: 'thin', borderColor: NUIT,
    // Les colonnes obligatoires sont soulignées en jaune
    ...(c.obligatoire && { bottomBorderStyle: 'thick', bottomBorderColor: JAUNE }),
  }));
  const lignes: Row[] = [titre, info, vide, titres];
  if (f.aRemplir) {
    lignes.push(f.colonnes.map((c) => ({
      value: c.aide ?? '', fontFamily: POLICE, fontSize: 9, fontStyle: 'italic', textColor: DOUX, backgroundColor: ENCRE_PALE,
      wrap: true, alignVertical: 'top', height: 42, ...bordure,
    })));
    for (let i = 0; i < f.aRemplir; i++) lignes.push(f.colonnes.map((c, j) => cellule(f.lignes?.[i]?.[j] ?? null, c)));
    return lignes;
  }
  // Des lignes un peu plus hautes que celles d'Excel, pour respirer
  for (const l of f.lignes ?? []) lignes.push(f.colonnes.map((c, i) => ({ ...(cellule(l[i], c) as object), height: 21 }) as Cell));
  if (!f.aRemplir && !f.lignes?.length) {
    lignes.push([{ value: 'Rien à afficher pour cette période.', fontFamily: POLICE, fontSize: 11, fontStyle: 'italic', textColor: DOUX, columnSpan: n, height: 24, alignVertical: 'center', ...bordure }]);
  }
  if (f.totaux?.length && f.lignes?.length) {
    lignes.push(f.colonnes.map((c, i) => {
      const total = f.totaux!.includes(i) ? somme(f, i) : i === 0 ? 'Total' : null;
      return { ...(cellule(total, c, true) as object), backgroundColor: ENCRE_PALE, topBorderStyle: 'medium', topBorderColor: NUIT, height: 24 } as Cell;
    }));
  }
  return lignes;
}

// Une page de présentation : logo, titre et blocs de texte
export interface Notice {
  nom: string;
  titre: string;
  logo?: Buffer;
  blocs: ({ intertitre: string } | { texte: string } | { tableau: string[][] })[];
}

function lignesNotice(n: Notice): Row[] {
  const lignes: Row[] = [];
  const marge: Cell = { value: '' };
  if (n.logo) lignes.push([marge, { value: '', height: 60 }], [marge, { value: '', height: 8 }]);
  lignes.push([marge, { value: n.titre, fontFamily: POLICE, fontSize: 18, fontWeight: 'bold', textColor: NUIT, columnSpan: 3, height: 32 }]);
  for (const b of n.blocs) {
    if ('intertitre' in b) {
      lignes.push([marge, { value: '', height: 10 }]);
      lignes.push([marge, { value: b.intertitre, fontFamily: POLICE, fontSize: 13, fontWeight: 'bold', textColor: NUIT, columnSpan: 3, height: 24, bottomBorderStyle: 'medium', bottomBorderColor: JAUNE }]);
    } else if ('texte' in b) {
      lignes.push([marge, { value: b.texte, fontFamily: POLICE, fontSize: 11, columnSpan: 3, wrap: true, alignVertical: 'top', height: Math.max(18, Math.ceil(b.texte.length / 160) * 16) }]);
    } else {
      const [entete, ...reste] = b.tableau;
      lignes.push([marge, ...entete!.map((v): Cell => ({ value: v, fontFamily: POLICE, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: NUIT, height: 22, alignVertical: 'center', borderStyle: 'thin', borderColor: NUIT }))]);
      for (const l of reste) {
        const hauteur = Math.max(18, Math.ceil(Math.max(...l.map((v) => v.length)) / 85) * 15);
        lignes.push([marge, ...l.map((v, i): Cell => ({
          value: v, fontFamily: POLICE, fontSize: 10, wrap: true, alignVertical: 'top', height: hauteur, ...bordure,
          ...(i === 0 && { fontWeight: 'bold' as const }), ...(i === 1 && { align: 'center' as const }),
        }))]);
      }
    }
  }
  return lignes;
}

const lettre = (i: number): string => (i >= 26 ? lettre(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// La bibliothèque ne sait pas faire de listes déroulantes : on les ajoute dans le fichier
function controles(f: Feuille): string {
  if (!f.aRemplir) return '';
  const debut = LIGNE_TITRES + 2;
  const fin = debut + f.aRemplir - 1;
  const regles = f.colonnes.flatMap((c, i) => {
    const plage = `${lettre(i)}${debut}:${lettre(i)}${fin}`;
    const commun = `allowBlank="1" showErrorMessage="1" showInputMessage="1" sqref="${plage}"`;
    if (c.choix) {
      return [`<dataValidation type="list" ${commun} errorTitle="${xml(c.titre)}" error="${xml(`Choisissez dans la liste : ${c.choix.join(', ')}.`)}"><formula1>"${xml(c.choix.join(','))}"</formula1></dataValidation>`];
    }
    if (c.type === 'date') {
      return [`<dataValidation type="date" operator="between" ${commun} errorTitle="${xml(c.titre)}" error="Tapez une date, par exemple 15/03/2026."><formula1>1</formula1><formula2>73051</formula2></dataValidation>`];
    }
    if (c.type === 'montant' || c.type === 'nombre') {
      return [`<dataValidation type="whole" operator="between" ${commun} errorTitle="${xml(c.titre)}" error="Tapez un nombre entier, sans espace ni lettre. Par exemple 1300000."><formula1>0</formula1><formula2>100000000</formula2></dataValidation>`];
    }
    if (c.type === 'pourcent') {
      return [`<dataValidation type="decimal" operator="between" ${commun} errorTitle="${xml(c.titre)}" error="Tapez un pourcentage entre 0 et 100, par exemple 10."><formula1>0</formula1><formula2>100</formula2></dataValidation>`];
    }
    return [];
  });
  return regles.length ? `<dataValidations count="${regles.length}">${regles.join('')}</dataValidations>` : '';
}

const APRES_CONTROLES = ['<hyperlinks', '<printOptions', '<pageMargins', '<pageSetup', '<headerFooter', '<rowBreaks', '<colBreaks', '<drawing', '<legacyDrawing', '<tableParts', '<extLst'];

export async function classeur(feuilles: Feuille[], notice?: Notice): Promise<Buffer> {
  const donnees = [
    ...(notice ? [{
      sheet: notice.nom, data: lignesNotice(notice), showGridLines: false,
      columns: [{ width: 3 }, { width: 30 }, { width: 12 }, { width: 82 }],
      ...(notice.logo && { images: [{ content: notice.logo, contentType: 'image/png', width: 180, height: 63, dpi: 96, anchor: { row: 1, column: 2 } }] }),
    }] : []),
    ...feuilles.map((f) => ({
      sheet: f.nom, data: lignesFeuille(f), showGridLines: false, orientation: 'landscape' as const,
      columns: f.colonnes.map((_, i) => ({ width: largeur(f, i) })),
      stickyRowsCount: LIGNE_TITRES + (f.aRemplir ? 1 : 0),
    })),
  ];
  const brut = await writeXlsxFile(donnees as never).toBuffer();
  if (!feuilles.some((f) => f.aRemplir)) return brut;

  const fichiers = unzipSync(new Uint8Array(brut));
  feuilles.forEach((f, i) => {
    const regles = controles(f);
    if (!regles) return;
    const chemin = `xl/worksheets/sheet${i + 1 + (notice ? 1 : 0)}.xml`;
    let s = strFromU8(fichiers[chemin]!);
    const ou = APRES_CONTROLES.map((b) => s.indexOf(b)).filter((x) => x >= 0);
    const position = ou.length ? Math.min(...ou) : s.lastIndexOf('</worksheet>');
    s = s.slice(0, position) + regles + s.slice(position);
    fichiers[chemin] = strToU8(s);
  });
  return Buffer.from(zipSync(fichiers));
}

// Nom de fichier propre : « Fleetiq Africa - Paiements - 2026-12-09.xlsx »
export const nomFichier = (sujet: string, d: Date) => `Fleetiq Africa - ${sujet} - ${d.toISOString().slice(0, 10)}.xlsx`;

// En-tête de téléchargement qui garde les accents du nom de fichier
export const telechargement = (nom: string) =>
  `attachment; filename="${nom.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(nom)}`;
