import { BadRequestException, Controller, Get, HttpCode, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { genererEcheances, type Contrat } from 'moteur-tricycles';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import readXlsxFile from 'read-excel-file/node';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { dateFr, fcfa, jour, journaliser, montant, telephone, texte } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, chargerReversements, compteInvestisseur } from './etats.js';
import { classeur, nomFichier, telechargement, type Colonne, type Feuille, type Valeur } from './excel.js';
import { insererConducteur, insererInvestisseur, insererMoto, nouveauConducteur, nouvelInvestisseur, nouvelleMoto } from './gestion.js';

// Reprise des données existantes : investisseurs, motos, conducteurs et contrats en cours, avec ce qui a déjà été payé et reversé.
// On vérifie tout, on montre le résultat, et on n'enregistre que si le gestionnaire confirme. Tout passe, ou rien

const PIECES: Record<string, string> = { CNI: 'cni', Passeport: 'passeport', 'Carte d’électeur': 'electeur', 'Carte de séjour': 'sejour' };
const MODES: Record<string, string> = { YAS: 'yas', Flooz: 'flooz', Banque: 'banque' };
const FREQUENCES: Record<string, string> = { 'Chaque semaine': 'semaine', 'Chaque mois': 'mois', 'À la demande': 'demande' };

interface Champ extends Colonne {
  cle: string;
  // Libellé affiché → valeur enregistrée
  valeurs?: Record<string, string>;
}

const choix = (valeurs: Record<string, string>) => ({ valeurs, choix: Object.keys(valeurs) });

const INVESTISSEURS: Champ[] = [
  { cle: 'nom', titre: 'Nom et prénoms', largeur: 28, obligatoire: true, aide: 'Comme sur la pièce d’identité' },
  { cle: 'telephone', titre: 'Téléphone', largeur: 19, type: 'telephone', obligatoire: true, aide: '8 chiffres, ex. 90 12 34 56' },
  { cle: 'email', titre: 'E-mail', largeur: 26, aide: 'Facultatif' },
  { cle: 'dateNaissance', titre: 'Date de naissance', largeur: 14, type: 'date', obligatoire: true, aide: 'JJ/MM/AAAA, 18 ans au moins' },
  { cle: 'adresse', titre: 'Adresse', largeur: 26, obligatoire: true, aide: 'Quartier et ville' },
  { cle: 'pieceType', titre: 'Type de pièce', largeur: 17, obligatoire: true, aide: 'Choisir dans la liste', ...choix(PIECES) },
  { cle: 'pieceIdentite', titre: 'Numéro de pièce', largeur: 18, obligatoire: true },
  { cle: 'pieceExpire', titre: 'Pièce valable jusqu’au', largeur: 14, type: 'date', obligatoire: true, aide: 'Pas encore expirée' },
  { cle: 'modeReversement', titre: 'Reçoit son argent par', largeur: 15, obligatoire: true, aide: 'Son mode habituel', ...choix(MODES) },
  { cle: 'compteYas', titre: 'Numéro YAS', largeur: 15, type: 'telephone', aide: 'Obligatoire si YAS' },
  { cle: 'compteFlooz', titre: 'Numéro Flooz', largeur: 15, type: 'telephone', aide: 'Obligatoire si Flooz' },
  { cle: 'banque', titre: 'Banque', largeur: 16, aide: 'Obligatoire si Banque' },
  { cle: 'compteBanque', titre: 'RIB', largeur: 26, aide: 'Obligatoire si Banque' },
  { cle: 'titulaire', titre: 'Titulaire du compte', largeur: 22, aide: 'Si ce n’est pas l’investisseur' },
  { cle: 'frequence', titre: 'Fréquence des reversements', largeur: 17, aide: 'Chaque semaine si vide', ...choix(FREQUENCES) },
  { cle: 'procheNom', titre: 'Personne à prévenir', largeur: 22, aide: 'Facultatif' },
  { cle: 'procheTelephone', titre: 'Son téléphone', largeur: 15, type: 'telephone' },
  { cle: 'procheLien', titre: 'Son lien', largeur: 13, aide: 'Ex. épouse, frère' },
  { cle: 'dejaReverse', titre: 'Déjà reversé (FCFA)', largeur: 16, type: 'montant', aide: 'Total versé à l’investisseur avant l’application, 0 si rien' },
];

const MOTOS: Champ[] = [
  { cle: 'plaque', titre: 'Plaque', largeur: 14, obligatoire: true, aide: 'Ex. TG-1234-AB' },
  { cle: 'chassis', titre: 'Numéro de châssis', largeur: 22, obligatoire: true },
  { cle: 'marque', titre: 'Marque', largeur: 14, obligatoire: true, aide: 'Ex. Haojue' },
  { cle: 'modele', titre: 'Modèle', largeur: 14, obligatoire: true, aide: 'Ex. Cargo' },
  { cle: 'dateAchat', titre: 'Date d’achat', largeur: 14, type: 'date', obligatoire: true, aide: 'JJ/MM/AAAA' },
  { cle: 'prixAchat', titre: 'Prix d’achat (FCFA)', largeur: 16, type: 'montant', aide: '1 300 000 si vide' },
  { cle: 'investisseur', titre: 'Téléphone de l’investisseur', largeur: 18, type: 'telephone', obligatoire: true, aide: 'Investisseur de la feuille Investisseurs ou déjà enregistré' },
  { cle: 'gpsImei', titre: 'IMEI du boîtier GPS', largeur: 20, type: 'code', aide: '15 chiffres, sur l’étiquette du boîtier. Facultatif' },
  { cle: 'gpsPuce', titre: 'Puce du boîtier GPS', largeur: 17, type: 'telephone', aide: 'Numéro de la carte SIM du boîtier. Facultatif' },
];

const CONDUCTEURS: Champ[] = [
  { cle: 'nom', titre: 'Nom et prénoms', largeur: 28, obligatoire: true, aide: 'Comme sur la pièce d’identité' },
  { cle: 'telephone', titre: 'Téléphone', largeur: 19, type: 'telephone', obligatoire: true, aide: '8 chiffres, ex. 91 12 34 56' },
  { cle: 'adresse', titre: 'Adresse', largeur: 26, aide: 'Quartier et ville' },
  { cle: 'pieceIdentite', titre: 'Numéro de pièce', largeur: 18 },
  { cle: 'permis', titre: 'Numéro de permis', largeur: 18 },
  { cle: 'yas', titre: 'Numéro YAS', largeur: 15, type: 'telephone', aide: 'Pour payer par YAS' },
  { cle: 'flooz', titre: 'Numéro Flooz', largeur: 15, type: 'telephone', aide: 'Pour payer par Flooz' },
  { cle: 'garantNom', titre: 'Garant', largeur: 24, aide: 'Nom et prénoms' },
  { cle: 'garantTelephone', titre: 'Téléphone du garant', largeur: 16, type: 'telephone' },
];

const CONTRATS: Champ[] = [
  { cle: 'plaque', titre: 'Plaque', largeur: 14, obligatoire: true, aide: 'Moto de la feuille Motos ou déjà enregistrée' },
  { cle: 'conducteur', titre: 'Téléphone du conducteur', largeur: 18, type: 'telephone', obligatoire: true, aide: 'Conducteur de la feuille Conducteurs ou déjà enregistré' },
  { cle: 'debut', titre: 'Début du contrat', largeur: 14, type: 'date', obligatoire: true, aide: 'JJ/MM/AAAA' },
  { cle: 'premiereEcheance', titre: 'Première échéance', largeur: 15, type: 'date', aide: 'Un samedi. Si vide : 7 jours au moins après le début' },
  { cle: 'montantTotal', titre: 'Montant total (FCFA)', largeur: 16, type: 'montant', aide: 'Réglage actuel si vide' },
  { cle: 'montantHebdo', titre: 'Par semaine (FCFA)', largeur: 15, type: 'montant', aide: 'Réglage actuel si vide' },
  { cle: 'commission', titre: 'Commission (%)', largeur: 13, type: 'pourcent', aide: 'Réglage actuel si vide' },
  { cle: 'dejaPaye', titre: 'Déjà payé par le conducteur (FCFA)', largeur: 20, type: 'montant', obligatoire: true, aide: 'Total versé depuis le début, sans les pénalités. 0 si rien' },
];

const FEUILLES = [
  { nom: 'Investisseurs', champs: INVESTISSEURS, titre: 'Investisseurs', but: 'Un investisseur par ligne.' },
  { nom: 'Motos', champs: MOTOS, titre: 'Motos', but: 'Une moto par ligne, avec le téléphone de son investisseur.' },
  { nom: 'Conducteurs', champs: CONDUCTEURS, titre: 'Conducteurs', but: 'Un conducteur par ligne.' },
  { nom: 'Contrats', champs: CONTRATS, titre: 'Contrats en cours', but: 'Un contrat en cours par ligne : quelle moto, quel conducteur, ce qu’il a déjà payé.' },
] as const;

const LOGO = fileURLToPath(new URL('../../images/logo.png', import.meta.url));

// Un exemple rempli, avec des personnes inventées, pour montrer comment recopier ses comptes.
// Les dates suivent le jour du téléchargement, pour que l'exemple passe toujours la vérification
function exemple(maintenant: Date): Record<string, Valeur[][]> {
  const jour0 = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  const dans = (jours: number) => new Date(jour0 + jours * 86_400_000);
  // Le dernier samedi passé
  const samedi = -((maintenant.getUTCDay() + 1) % 7) - 7;
  const ne = (a: number, m: number, j: number) => new Date(Date.UTC(a, m - 1, j));
  return {
    Investisseurs: [
      ['Exemple Ama Kokou', '99 00 00 01', '', ne(1978, 4, 12), 'Bè, Lomé', 'CNI', 'EX-0001', dans(4 * 365), 'YAS', '99 00 00 01', '', '', '', '', 'Chaque semaine', 'Exemple Koffi Kokou', '99 00 00 11', 'époux', 150_000],
      ['Exemple Edem Lawson', '99 00 00 02', 'exemple@exemple.com', ne(1985, 9, 3), 'Agoè, Lomé', 'Passeport', 'EX-0002', dans(6 * 365), 'Banque', '', '', 'Ecobank', 'TG000 00000 00000000000 00', '', 'Chaque mois', '', '', '', 0],
    ],
    Motos: [
      ['TG-0001-EX', 'EXCH000000001', 'Haojue', 'Cargo', dans(samedi - 7 * 20), 1_300_000, '99 00 00 01', '', ''],
      ['TG-0002-EX', 'EXCH000000002', 'Haojue', 'Cargo', dans(samedi - 7 * 14), 1_300_000, '99 00 00 01', '999999000000002', '97 00 00 02'],
      ['TG-0003-EX', 'EXCH000000003', 'Haojue', 'Cargo', dans(samedi - 7 * 8), '', '99 00 00 02', '999999000000003', ''],
    ],
    Conducteurs: [
      ['Exemple Kossi Agbo', '98 00 00 01', 'Adidogomé, Lomé', 'EX-C-0001', 'EX-P-0001', '98 00 00 01', '', 'Exemple Yawa Agbo', '98 00 00 11'],
      ['Exemple Komi Dosseh', '98 00 00 02', 'Kégué, Lomé', '', '', '', '98 00 00 02', '', ''],
      ['Exemple Mawuli Ahadji', '98 00 00 03', '', '', '', '', '', '', ''],
    ],
    // Le premier contrat suit les réglages ; les deux autres donnent leurs propres montants
    Contrats: [
      ['TG-0001-EX', '98 00 00 01', dans(samedi - 7 * 19 - 3), '', '', '', '', 425_000],
      ['TG-0002-EX', '98 00 00 02', dans(samedi - 7 * 13 - 2), dans(samedi - 7 * 12), 2_250_000, 25_000, 10, 250_000],
      ['TG-0003-EX', '98 00 00 03', dans(samedi - 7 * 7 - 1), dans(samedi - 7 * 6), 2_400_000, 30_000, 10, 0],
    ],
  };
}

async function modele(maintenant: Date, avecExemple = false): Promise<Buffer> {
  const ex = avecExemple ? exemple(maintenant) : {};
  const feuilles: Feuille[] = FEUILLES.map((f) => ({
    nom: f.nom, titre: `${f.titre} à importer`, colonnes: f.champs, aRemplir: 200, lignes: ex[f.nom],
    info: avecExemple
      ? `EXEMPLE avec des personnes inventées : remplacez ces lignes par les vôtres. ${f.but} Colonnes soulignées en jaune : obligatoires.`
      : `${f.but} Colonnes soulignées en jaune : obligatoires. Modèle Fleetiq Africa du ${dateFr(maintenant)}.`,
  }));
  const tableau = (champs: Champ[]) => [
    ['Colonne', 'Obligatoire', 'Ce qu’il faut mettre'],
    ...champs.map((c) => [c.titre, c.obligatoire ? 'Oui' : 'Non', [c.aide, c.choix && `Valeurs : ${c.choix.join(', ')}.`].filter(Boolean).join('. ')]),
  ];
  return classeur(feuilles, {
    nom: 'À lire',
    titre: 'Reprise de vos données dans Fleetiq Africa',
    logo: await readFile(LOGO),
    blocs: [
      ...(avecExemple ? [
        { intertitre: 'Ce fichier est un exemple' },
        { texte: 'Les feuilles sont déjà remplies avec 2 investisseurs, 3 motos, 3 conducteurs et 3 contrats inventés (leurs noms commencent par « Exemple »). Elles montrent comment recopier vos comptes. Effacez ces lignes et mettez les vôtres à la place : ne les importez pas telles quelles.' },
      ] : []),
      { texte: 'Ce fichier sert à entrer d’un coup les motos déjà en circulation : leurs investisseurs, leurs conducteurs et leurs contrats en cours, avec ce qui a déjà été payé et reversé.' },
      { intertitre: 'Comment faire' },
      { texte: '1. Remplissez les feuilles dans l’ordre : Investisseurs, Motos, Conducteurs, puis Contrats. Une ligne par personne, moto ou contrat. Ne changez pas les titres des colonnes.' },
      { texte: '2. Les motos sont reliées à leur investisseur par son numéro de téléphone, et les contrats à leur moto par la plaque et à leur conducteur par son téléphone.' },
      { texte: '3. Dans Fleetiq Africa, ouvrez Réglages, puis l’onglet Reprise des données, et choisissez ce fichier. L’application vérifie tout et vous montre le résultat sans rien enregistrer.' },
      { texte: '4. Corrigez les lignes signalées s’il y en a, puis importez. Tout est enregistré d’un coup, ou rien si une erreur reste.' },
      { intertitre: 'Ce que fait l’application' },
      { texte: 'Le montant « Déjà payé » couvre les semaines dans l’ordre, de la première à la plus récente. Les semaines passées qu’il ne couvre pas apparaissent en retard, sans pénalité : les pénalités ne comptent qu’à partir de l’import.' },
      { texte: 'Le montant « Déjà reversé » est retiré de ce que l’investisseur doit encore recevoir. Il apparaît comme un reversement « Avant l’application », sans preuve à joindre.' },
      { texte: 'Chaque personne importée reçoit un SMS de bienvenue pour se connecter. Les photos des pièces d’identité s’ajoutent ensuite sur la fiche de chacun.' },
      { intertitre: 'Feuille Investisseurs' }, { tableau: tableau(INVESTISSEURS) },
      { intertitre: 'Feuille Motos' }, { tableau: tableau(MOTOS) },
      { intertitre: 'Feuille Conducteurs' }, { tableau: tableau(CONDUCTEURS) },
      { intertitre: 'Feuille Contrats' }, { tableau: tableau(CONTRATS) },
    ],
  });
}

// --- Lecture du fichier ---

export interface ErreurImport { feuille: string; ligne: number; colonne?: string; message: string }

const sansAccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

// Les dates arrivent en date Excel, en nombre ou en texte JJ/MM/AAAA
function enJour(v: unknown): string | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000).toISOString().slice(0, 10);
  const s = String(v).trim();
  const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (fr) return `${fr[3]}-${fr[2]!.padStart(2, '0')}-${fr[1]!.padStart(2, '0')}`;
  return s;
}

function convertir(v: unknown, c: Champ): unknown {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return undefined;
  if (c.valeurs) {
    const trouve = Object.entries(c.valeurs).find(([libelle, cle]) => sansAccent(libelle) === sansAccent(String(v)) || cle === sansAccent(String(v)));
    return trouve ? trouve[1] : `?${String(v)}`;
  }
  switch (c.type) {
    case 'date': return enJour(v);
    case 'telephone': case 'code': return typeof v === 'number' ? String(v) : String(v).trim();
    case 'montant': return typeof v === 'number' ? v : /^[\d\s.]+$/.test(String(v).trim()) ? Number(String(v).replace(/[\s.]/g, '')) : String(v);
    case 'pourcent': {
      const n = typeof v === 'number' ? v : Number(String(v).replace('%', '').replace(',', '.').trim());
      // 10 % tapé comme pourcentage Excel arrive en 0,1
      return Number.isNaN(n) ? String(v) : n > 0 && n < 1 ? n * 100 : n;
    }
    default: return v instanceof Date ? dateFr(v) : String(v).trim();
  }
}

interface LigneLue { ligne: number; valeurs: Record<string, unknown> }

function lireFeuille(donnees: unknown[][] | undefined, nom: string, champs: Champ[], erreurs: ErreurImport[]): LigneLue[] {
  if (!donnees) return [];
  const titres = champs.map((c) => sansAccent(c.titre));
  const indexTitres = donnees.findIndex((l) => l.slice(0, 3).some((v) => typeof v === 'string' && titres.includes(sansAccent(v))));
  if (indexTitres < 0) {
    if (donnees.some((l) => l.some((v) => v !== null && v !== ''))) erreurs.push({ feuille: nom, ligne: 1, message: 'Titres de colonnes introuvables : repartez du modèle' });
    return [];
  }
  const ligneTitres = donnees[indexTitres]!.map((v) => (typeof v === 'string' ? sansAccent(v) : ''));
  const position = new Map(champs.map((c) => [c.cle, ligneTitres.indexOf(sansAccent(c.titre))]));
  for (const c of champs) {
    if (c.obligatoire && position.get(c.cle)! < 0) erreurs.push({ feuille: nom, ligne: indexTitres + 1, colonne: c.titre, message: 'Colonne absente' });
  }
  const lignes: LigneLue[] = [];
  donnees.slice(indexTitres + 1).forEach((l, i) => {
    const numero = indexTitres + 2 + i;
    // La ligne d'aide du modèle n'est pas une donnée
    if (i === 0 && sansAccent(String(l[0] ?? '')) === sansAccent(champs[0]!.aide ?? '')) return;
    if (!l.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) return;
    const valeurs: Record<string, unknown> = {};
    for (const c of champs) {
      const p = position.get(c.cle)!;
      if (p >= 0) valeurs[c.cle] = convertir(l[p], c);
    }
    lignes.push({ ligne: numero, valeurs });
  });
  return lignes;
}

// Les messages de base de la bibliothèque sont en anglais : on les remplace par des consignes claires
function enFrancais(i: z.core.$ZodIssue, c: Champ | undefined): string {
  if (!/^(Invalid|Too|Expected)/.test(i.message)) return i.message;
  if (c?.type === 'date') return 'Date invalide : tapez JJ/MM/AAAA, par exemple 15/03/2026';
  if (c?.type === 'montant' || c?.type === 'nombre') return i.code === 'too_small' ? 'Le montant doit être plus grand que 0' : 'Tapez un montant en chiffres, sans lettre ni espace, par exemple 450000';
  if (c?.type === 'pourcent') return 'Tapez un pourcentage entre 0 et 100, par exemple 10';
  if (c?.cle === 'email') return 'Adresse e-mail invalide';
  if (i.code === 'too_big') return 'Texte trop long';
  return 'Valeur invalide';
}

// Valide une ligne avec le même schéma que le formulaire, et traduit les erreurs en noms de colonnes
function valider<S extends z.ZodType>(schema: S, l: LigneLue, nom: string, champs: Champ[], erreurs: ErreurImport[]): z.infer<S> | null {
  for (const c of champs) {
    const v = l.valeurs[c.cle];
    if (typeof v === 'string' && v.startsWith('?') && c.choix) {
      erreurs.push({ feuille: nom, ligne: l.ligne, colonne: c.titre, message: `« ${v.slice(1)} » n’est pas prévu. Choisissez : ${c.choix.join(', ')}` });
      return null;
    }
  }
  const r = schema.safeParse(l.valeurs);
  if (r.success) return r.data;
  for (const i of r.error.issues) {
    const c = champs.find((x) => x.cle === i.path[0]);
    const vide = l.valeurs[String(i.path[0])] === undefined;
    erreurs.push({ feuille: nom, ligne: l.ligne, ...(c && { colonne: c.titre }), message: vide && c?.obligatoire ? 'À remplir' : enFrancais(i, c) });
  }
  return null;
}

const montantOuZero = z.number().int().min(0, 'Montant négatif').max(100_000_000);
const contratLu = z.object({
  plaque: texte.transform((v) => v.toUpperCase()),
  conducteur: telephone,
  debut: jour,
  premiereEcheance: jour.optional(),
  montantTotal: montant.optional(),
  montantHebdo: montant.optional(),
  commission: z.number().min(0).max(100).optional(),
  dejaPaye: montantOuZero,
});
const motoLue = nouvelleMoto.omit({ investisseur: true }).extend({ investisseur: telephone });

interface Lu {
  investisseurs: { ligne: number; b: z.infer<typeof nouvelInvestisseur>; dejaReverse: number }[];
  motos: { ligne: number; b: z.infer<typeof motoLue> }[];
  conducteurs: { ligne: number; b: z.infer<typeof nouveauConducteur> }[];
  contrats: { ligne: number; b: z.infer<typeof contratLu> }[];
}

async function lireFichier(contenu: Buffer, erreurs: ErreurImport[]): Promise<Lu> {
  let feuilles: { sheet: string; data: unknown[][] }[];
  try {
    feuilles = await readXlsxFile(contenu);
  } catch {
    throw new BadRequestException('Ce fichier n’est pas un classeur Excel (.xlsx) lisible. Repartez du modèle.');
  }
  const donnees = (nom: string) => feuilles.find((f) => sansAccent(f.sheet) === sansAccent(nom))?.data;
  if (!FEUILLES.some((f) => donnees(f.nom))) throw new BadRequestException('Aucune feuille Investisseurs, Motos, Conducteurs ou Contrats : repartez du modèle.');

  const lu: Lu = { investisseurs: [], motos: [], conducteurs: [], contrats: [] };
  for (const l of lireFeuille(donnees('Investisseurs'), 'Investisseurs', INVESTISSEURS, erreurs)) {
    const { dejaReverse, ...reste } = l.valeurs;
    const b = valider(nouvelInvestisseur, { ligne: l.ligne, valeurs: reste }, 'Investisseurs', INVESTISSEURS, erreurs);
    const d = montantOuZero.optional().safeParse(dejaReverse);
    if (!d.success) erreurs.push({ feuille: 'Investisseurs', ligne: l.ligne, colonne: 'Déjà reversé (FCFA)', message: 'Tapez un montant entier en chiffres, par exemple 450000' });
    else if (b) lu.investisseurs.push({ ligne: l.ligne, b, dejaReverse: d.data ?? 0 });
  }
  for (const l of lireFeuille(donnees('Motos'), 'Motos', MOTOS, erreurs)) {
    const b = valider(motoLue, l, 'Motos', MOTOS, erreurs);
    if (b) lu.motos.push({ ligne: l.ligne, b });
  }
  for (const l of lireFeuille(donnees('Conducteurs'), 'Conducteurs', CONDUCTEURS, erreurs)) {
    const b = valider(nouveauConducteur, l, 'Conducteurs', CONDUCTEURS, erreurs);
    if (b) lu.conducteurs.push({ ligne: l.ligne, b });
  }
  for (const l of lireFeuille(donnees('Contrats'), 'Contrats', CONTRATS, erreurs)) {
    const b = valider(contratLu, l, 'Contrats', CONTRATS, erreurs);
    if (b) lu.contrats.push({ ligne: l.ligne, b });
  }

  // Doublons dans le fichier
  const vus = new Map<string, string>();
  const unique = (cle: string, feuille: string, ligne: number, colonne: string, quoi: string) => {
    const deja = vus.get(cle);
    if (deja) erreurs.push({ feuille, ligne, colonne, message: `${quoi} déjà utilisé ${deja}` });
    else vus.set(cle, `ligne ${ligne} de la feuille ${feuille}`);
  };
  for (const x of lu.investisseurs) unique(`tel:${x.b.telephone}`, 'Investisseurs', x.ligne, 'Téléphone', 'Numéro');
  for (const x of lu.conducteurs) unique(`tel:${x.b.telephone}`, 'Conducteurs', x.ligne, 'Téléphone', 'Numéro');
  for (const x of lu.motos) {
    unique(`plaque:${x.b.plaque}`, 'Motos', x.ligne, 'Plaque', 'Plaque');
    unique(`chassis:${x.b.chassis}`, 'Motos', x.ligne, 'Numéro de châssis', 'Châssis');
    if (x.b.gpsImei) unique(`imei:${x.b.gpsImei}`, 'Motos', x.ligne, 'IMEI du boîtier GPS', 'IMEI');
    if (x.b.gpsPuce) unique(`puce:${x.b.gpsPuce}`, 'Motos', x.ligne, 'Puce du boîtier GPS', 'Numéro de puce');
  }
  for (const x of lu.contrats) {
    unique(`contrat-moto:${x.b.plaque}`, 'Contrats', x.ligne, 'Plaque', 'Cette moto a déjà un contrat :');
    unique(`contrat-conducteur:${x.b.conducteur}`, 'Contrats', x.ligne, 'Téléphone du conducteur', 'Ce conducteur a déjà un contrat :');
  }
  return lu;
}

// --- Enregistrement ---

export interface ResumeImport {
  investisseurs: number;
  motos: number;
  conducteurs: number;
  contrats: { plaque: string; conducteur: string; investisseur: string; semainesPayees: number; semaines: number; retard: number; surplus: number; resteAPayer: number }[];
  comptes: { nom: string; motos: number; acquis: number; reverse: number; aReverser: number }[];
}

async function enregistrer(q: Requeteur, s: Session, lu: Lu, maintenant: Date, erreurs: ErreurImport[]): Promise<ResumeImport | null> {
  await q.query('SELECT pg_advisory_xact_lock(721002)');
  // Ce qui existe déjà dans l'application
  const tels = [...lu.investisseurs, ...lu.conducteurs].map((x) => x.b.telephone);
  for (const { telephone: t } of (await q.query('SELECT telephone FROM utilisateur WHERE telephone = ANY($1)', [tels])).rows) {
    const x = [...lu.investisseurs.map((i) => ({ ...i, f: 'Investisseurs' })), ...lu.conducteurs.map((c) => ({ ...c, f: 'Conducteurs' }))].find((y) => y.b.telephone === t)!;
    erreurs.push({ feuille: x.f, ligne: x.ligne, colonne: 'Téléphone', message: 'Ce numéro a déjà un compte dans l’application' });
  }
  const { rows: motosExistantes } = await q.query(
    'SELECT plaque, chassis, gps_imei, gps_puce FROM moto WHERE plaque = ANY($1) OR chassis = ANY($2) OR gps_imei = ANY($3) OR gps_puce = ANY($4)',
    [lu.motos.map((m) => m.b.plaque), lu.motos.map((m) => m.b.chassis), lu.motos.map((m) => m.b.gpsImei), lu.motos.map((m) => m.b.gpsPuce)]);
  for (const m of lu.motos) {
    if (motosExistantes.some((e) => e.plaque === m.b.plaque)) erreurs.push({ feuille: 'Motos', ligne: m.ligne, colonne: 'Plaque', message: 'Cette plaque est déjà enregistrée' });
    else if (motosExistantes.some((e) => e.chassis === m.b.chassis)) erreurs.push({ feuille: 'Motos', ligne: m.ligne, colonne: 'Numéro de châssis', message: 'Ce châssis est déjà enregistré' });
    else if (m.b.gpsImei && motosExistantes.some((e) => e.gps_imei === m.b.gpsImei)) erreurs.push({ feuille: 'Motos', ligne: m.ligne, colonne: 'IMEI du boîtier GPS', message: 'Ce boîtier est déjà sur une autre moto' });
    else if (m.b.gpsPuce && motosExistantes.some((e) => e.gps_puce === m.b.gpsPuce)) erreurs.push({ feuille: 'Motos', ligne: m.ligne, colonne: 'Puce du boîtier GPS', message: 'Ce numéro de puce est déjà sur une autre moto' });
  }
  if (erreurs.length) return null;

  // Les personnes et les motos
  const investisseurs = new Map<string, string>();
  for (const x of lu.investisseurs) {
    const id = await insererInvestisseur(q, x.b);
    investisseurs.set(x.b.telephone, id);
    await journaliser(q, s.id, 'investisseur_cree', { investisseur: id, details: { nom: x.b.nom, import: true } });
  }
  const { rows: invDeja } = await q.query(
    "SELECT id, telephone FROM utilisateur WHERE role = 'investisseur' AND telephone = ANY($1)", [lu.motos.map((m) => m.b.investisseur)]);
  for (const r of invDeja) investisseurs.set(r.telephone, r.id);
  const motos = new Map<string, string>();
  for (const x of lu.motos) {
    const inv = investisseurs.get(x.b.investisseur);
    if (!inv) {
      erreurs.push({ feuille: 'Motos', ligne: x.ligne, colonne: 'Téléphone de l’investisseur', message: 'Aucun investisseur avec ce numéro, ni dans le fichier ni dans l’application' });
      continue;
    }
    const id = await insererMoto(q, { ...x.b, investisseur: inv });
    motos.set(x.b.plaque, id);
    await journaliser(q, s.id, 'moto_creee', { moto: id, investisseur: inv, details: { plaque: x.b.plaque, prix: x.b.prixAchat, import: true } });
  }
  const conducteurs = new Map<string, string>();
  for (const x of lu.conducteurs) {
    const id = await insererConducteur(q, x.b);
    conducteurs.set(x.b.telephone, id);
    await journaliser(q, s.id, 'conducteur_cree', { conducteur: id, details: { nom: x.b.nom, import: true } });
  }

  // Les contrats en cours, avec ce qui a déjà été payé
  const { rows: [g] } = await q.query(
    'SELECT montant_total AS "montantTotal", montant_hebdo AS "montantHebdo", taux_commission AS "tauxCommission", penalite FROM parametres');
  const { rows: motosDeja } = await q.query('SELECT id, plaque FROM moto WHERE plaque = ANY($1)', [lu.contrats.map((c) => c.b.plaque)]);
  for (const r of motosDeja) if (!motos.has(r.plaque)) motos.set(r.plaque, r.id);
  const { rows: condDeja } = await q.query(
    "SELECT id, telephone, actif FROM utilisateur WHERE role = 'conducteur' AND telephone = ANY($1)", [lu.contrats.map((c) => c.b.conducteur)]);
  for (const r of condDeja) if (!conducteurs.has(r.telephone)) conducteurs.set(r.telephone, r.actif ? r.id : '');

  for (const x of lu.contrats) {
    const err = (colonne: string, message: string) => erreurs.push({ feuille: 'Contrats', ligne: x.ligne, colonne, message });
    const moto = motos.get(x.b.plaque);
    const conducteur = conducteurs.get(x.b.conducteur);
    if (!moto) { err('Plaque', 'Aucune moto avec cette plaque, ni dans le fichier ni dans l’application'); continue; }
    if (conducteur === undefined) { err('Téléphone du conducteur', 'Aucun conducteur avec ce numéro, ni dans le fichier ni dans l’application'); continue; }
    if (!conducteur) { err('Téléphone du conducteur', 'Ce conducteur est désactivé'); continue; }
    const enCours = await q.query("SELECT 1 FROM contrat WHERE (moto = $1 OR conducteur = $2) AND statut IN ('actif', 'suspendu')", [moto, conducteur]);
    if (enCours.rowCount) { err('Plaque', 'Cette moto ou ce conducteur a déjà un contrat en cours dans l’application'); continue; }

    const p: Contrat = {
      debut: new Date(`${x.b.debut}T08:00:00Z`),
      ...(x.b.premiereEcheance && { premiereEcheance: new Date(`${x.b.premiereEcheance}T00:00:00Z`) }),
      montantTotal: x.b.montantTotal ?? g.montantTotal,
      montantHebdo: x.b.montantHebdo ?? g.montantHebdo,
      tauxCommission: x.b.commission !== undefined ? Math.round(x.b.commission * 100) : g.tauxCommission,
      penalite: g.penalite,
    };
    if (p.debut > maintenant) { err('Début du contrat', 'Date dans le futur : créez plutôt ce contrat depuis la fiche de la moto'); continue; }
    let premiere: Date;
    try {
      premiere = genererEcheances(p)[0]!.date;
    } catch (e) {
      err('Première échéance', (e as Error).message);
      continue;
    }
    if (premiere < p.debut) { err('Première échéance', 'Elle tombe avant le début du contrat'); continue; }
    if (x.b.dejaPaye >= p.montantTotal) { err('Déjà payé par le conducteur (FCFA)', `Le contrat est déjà soldé (${fcfa(p.montantTotal)}) : inutile de l’importer`); continue; }

    const { rows: [c] } = await q.query(
      `INSERT INTO contrat (moto, conducteur, debut, premiere_echeance, montant_total, montant_hebdo, taux_commission, penalite, penalites_depuis)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      // Pas de pénalité sur la période d'avant l'application
      [moto, conducteur, p.debut, premiere.toISOString().slice(0, 10), p.montantTotal, p.montantHebdo, p.tauxCommission, p.penalite, maintenant]);
    const { rows: [inv] } = await q.query('SELECT investisseur FROM moto WHERE id = $1', [moto]);
    await journaliser(q, s.id, 'contrat_cree', { moto, investisseur: inv.investisseur, conducteur, details: { contrat: c.id, ...p, import: true } });
    if (x.b.dejaPaye > 0) {
      // Daté du début : le moteur le répartit sur les semaines dans l'ordre, à l'heure
      const { rows: [pay] } = await q.query(
        `INSERT INTO paiement (contrat, montant, mode, statut, lance_le, date, saisi_par)
         VALUES ($1, $2, 'reprise', 'reussi', $3, $3, $4) RETURNING id`, [c.id, x.b.dejaPaye, p.debut, s.id]);
      await journaliser(q, s.id, 'paiement_reprise', { moto, investisseur: inv.investisseur, conducteur, details: { paiement: pay.id, montant: x.b.dejaPaye } });
    }
  }
  if (erreurs.length) return null;

  // Ce qui a déjà été reversé aux investisseurs
  for (const x of lu.investisseurs.filter((i) => i.dejaReverse > 0)) {
    const id = investisseurs.get(x.b.telephone)!;
    const ses = await chargerMotos(q, { investisseur: id }, maintenant);
    const { acquis } = compteInvestisseur(ses, await chargerReversements(q, id));
    if (x.dejaReverse > acquis) {
      erreurs.push({ feuille: 'Investisseurs', ligne: x.ligne, colonne: 'Déjà reversé (FCFA)',
        message: `Plus que ce que ses motos lui ont rapporté jusqu’ici (${fcfa(acquis)}, d’après les montants déjà payés de la feuille Contrats)` });
      continue;
    }
    const debut = ses.flatMap((m) => m.contrats.map((c) => c.parametres.debut)).sort((a, b) => a.getTime() - b.getTime())[0] ?? maintenant;
    const { rows: [r] } = await q.query(
      `INSERT INTO reversement (investisseur, date, montant, mode, reference, statut, saisi_par)
       VALUES ($1, $2, $3, 'reprise', 'Avant l’application', 'recu', $4) RETURNING id`, [id, debut, x.dejaReverse, s.id]);
    await journaliser(q, s.id, 'reversement_reprise', { investisseur: id, details: { reversement: r.id, montant: x.dejaReverse } });
  }
  if (erreurs.length) return null;

  // Le résultat, calculé comme partout dans l'application
  const plaques = new Set(lu.contrats.map((c) => c.b.plaque));
  const touches = new Set([...investisseurs.values()]);
  const toutes = await chargerMotos(q, {}, maintenant);
  const resume: ResumeImport = {
    investisseurs: lu.investisseurs.length, motos: lu.motos.length, conducteurs: lu.conducteurs.length,
    contrats: toutes.filter((m) => plaques.has(m.plaque) && m.enCours).map((m) => {
      const e = m.enCours!.etat;
      return {
        plaque: m.plaque, conducteur: m.enCours!.conducteur.nom, investisseur: m.investisseur.nom, semainesPayees: e.semainesPayees,
        semaines: e.echeances.length, retard: e.retard, surplus: e.surplus, resteAPayer: e.resteAPayer,
      };
    }),
    comptes: [],
  };
  for (const id of touches) {
    const ses = toutes.filter((m) => m.investisseur.id === id);
    const c = compteInvestisseur(ses, await chargerReversements(q, id));
    const { rows: [u] } = await q.query('SELECT nom FROM utilisateur WHERE id = $1', [id]);
    resume.comptes.push({ nom: u.nom, motos: ses.length, acquis: c.acquis, reverse: c.reverse, aReverser: c.aReverser });
  }
  resume.comptes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return resume;
}

const UN_EXCEL = { limits: { fileSize: 5 * 1024 * 1024, files: 1 } };

@Controller('import')
@Roles('gestionnaire')
export class ImportController {
  constructor(private readonly bd: Bd) {}

  // ?exemple=oui : le même modèle, déjà rempli avec un exemple
  @Get('modele')
  async modele(@Query('exemple') exemple?: string) {
    const maintenant = horloge.maintenant();
    const avecExemple = exemple === 'oui';
    return new StreamableFile(await modele(maintenant, avecExemple), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: telechargement(nomFichier(avecExemple ? 'Exemple d’import rempli' : 'Modèle d’import', maintenant)),
    });
  }

  // Vérifie tout en faisant l'import pour de vrai, puis annule : rien n'est gardé
  @Post('verifier') @HttpCode(200) @UseInterceptors(FileInterceptor('fichier', UN_EXCEL))
  verifier(@Moi() s: Session, @UploadedFile() fichier?: Express.Multer.File) {
    return this.importer(s, fichier, false);
  }

  @Post('confirmer') @HttpCode(200) @UseInterceptors(FileInterceptor('fichier', UN_EXCEL))
  confirmer(@Moi() s: Session, @UploadedFile() fichier?: Express.Multer.File) {
    return this.importer(s, fichier, true);
  }

  private async importer(s: Session, fichier: Express.Multer.File | undefined, garder: boolean) {
    if (!fichier) throw new BadRequestException('Choisissez le fichier Excel rempli');
    const erreurs: ErreurImport[] = [];
    const lu = await lireFichier(fichier.buffer, erreurs);
    const total = lu.investisseurs.length + lu.motos.length + lu.conducteurs.length + lu.contrats.length;
    if (!total && !erreurs.length) throw new BadRequestException('Le fichier ne contient aucune ligne à importer');
    if (erreurs.length) return { erreurs, resume: null };

    const maintenant = horloge.maintenant();
    const client = await this.bd.pool.connect();
    try {
      await client.query('BEGIN');
      const resume = await enregistrer(client, s, lu, maintenant, erreurs);
      if (!resume || !garder) {
        await client.query('ROLLBACK');
        return { erreurs, resume };
      }
      await journaliser(client, s.id, 'import_excel', {
        details: { fichier: fichier.originalname.slice(0, 200), investisseurs: resume.investisseurs, motos: resume.motos, conducteurs: resume.conducteurs, contrats: resume.contrats.length },
      });
      await client.query('COMMIT');
      return { erreurs, resume, fait: true };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
}
