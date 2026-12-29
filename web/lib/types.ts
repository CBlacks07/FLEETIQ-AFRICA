// Ce que renvoie le serveur. Les dates arrivent en texte.

export type StatutMoto = 'libre' | 'a_jour' | 'en_retard' | 'suspendue' | 'cedee';
// reprise : payé ou reversé avant l'application, repris par l'import Excel
export type Mode = 'yas' | 'flooz' | 'especes' | 'banque' | 'reprise';

export interface Personne {
  id: string;
  nom: string;
  telephone: string;
}

export interface LigneJournal {
  id: number;
  date: string;
  action: string;
  details: Record<string, unknown>;
  auteur: string | null;
  plaque: string | null;
  investisseur: string | null;
  conducteur: string | null;
}

interface Commission { brute: number; frais: number; nette: number }

export interface Tableau {
  motos: Record<StatutMoto, number>;
  semaine: {
    debut: string; attendu: number; couvert: number; resteAEncaisser: number; tauxRecouvrement: number | null;
    encaisseMobile: number; encaisseEspeces: number;
  };
  reversements: { aReverser: number; reverseCetteSemaine: number; enAttentePlusDe7Jours: number };
  commission: Record<'semaine' | 'mois' | 'annee' | 'total', Commission>;
  retards: { motos: number; montant: number; penalites: number };
  activite: LigneJournal[];
  historique: Record<'semaines' | 'mois', PeriodeEncaissement[]>;
  echeances: EcheanceParc[];
  signalements: SignalementEnAttente[];
  prevision: Prevision;
}

export interface Prevision {
  semaines: { debut: string; attendu: number }[];
  // Part de l'attendu vraiment arrivée sur les 7 dernières semaines terminées, en %
  taux: number | null;
  quatre: { attendu: number; probable: number | null };
  douze: { attendu: number; probable: number | null };
  arriere: number;
}

export type TypeSignalement = 'panne' | 'accident' | 'vol' | 'infraction' | 'autre';

export interface Signalement {
  id: string;
  type: TypeSignalement;
  date: string;
  lieu: string | null;
  description: string;
  fichier: string | null;
  pdf: boolean | null;
  creeLe: string;
  statut: 'en_attente' | 'valide' | 'rejete';
  traiteLe: string | null;
  motif: string | null;
  plaque: string;
}

export interface SignalementEnAttente extends Signalement { moto: string; conducteur: string }

export interface Rentabilite {
  encaisse: number; partInvestisseur: number; commission: number; fraisOperateur: number;
  papiers: number; entretien: number; incidents: number; aRecuperer: number; resultat: number;
}

export interface Fiabilite { niveau: 'bon' | 'surveiller' | 'risque' | 'nouveau'; raisons: string[] }

// Le dernier papier de chaque sorte, tel que le voient le conducteur et l'investisseur
export type PapierCourant = Pick<PapierMoto, 'id' | 'type' | 'libelle' | 'numero' | 'organisme' | 'debut' | 'fin' | 'fichier' | 'pdf' | 'creeLe'>;

// Un papier qui expire ou un entretien à faire, sur une moto
export interface EcheanceParc { cle: string; moto: string; plaque: string; quoi: string; sorte: 'papier' | 'entretien'; date: string; passe: boolean }

export interface PeriodeEncaissement { debut: string; fin: string; mobile: number; especes: number; attendu: number }

export interface Moto {
  id: string;
  plaque: string;
  marque: string;
  modele: string;
  photos: string[];
  statut: StatutMoto;
  conducteur: Personne | null;
  totalPaye: number;
  resteAPayer: number;
  semainesPayees: number;
  semainesRestantes: number;
  semainesTotal: number;
  finPrevue: string | null;
  finInitiale: string | null;
  retard: number;
  semainesEnRetard: number;
  semainesDAvance: number;
  penalitesDues: number;
  surplus: number;
  montantDu: number;
  partAcquise: number;
  revenusAVenir: number;
}

export interface MotoAvecInvestisseur extends Moto {
  investisseur: { id: string; nom: string };
}

export interface Echeance {
  numero: number;
  date: string;
  cloture: string;
  montant: number;
  couvert: number;
  statut: 'a_venir' | 'en_tolerance' | 'payee' | 'partielle' | 'impayee';
}

export interface Paiement {
  id: string;
  date: string;
  montant: number;
  mode: Mode;
  annule: boolean;
  motifAnnulation: string | null;
  recuPapier: string | null;
  recu: { retard: number; penalites: number; echeance: number; surplus: number } | null;
}

export interface Contrat {
  id: string;
  statut: 'actif' | 'suspendu' | 'remplace' | 'solde' | 'resilie';
  conducteur: Personne;
  parametres: { debut: string; montantTotal: number; montantHebdo: number; tauxCommission: number; penalite: number; arreteLe?: string };
  motifFin: string | null;
  detteAbandonnee: boolean;
  retard: number;
  penalitesDues: number;
  surplus: number;
  montantDu: number;
  echeances: Echeance[];
  penalites: { echeance: number; date: string; montant: number; statut: 'due' | 'reglee' | 'annulee' }[];
  paiements: Paiement[];
}

export interface FicheMoto extends MotoAvecInvestisseur {
  chassis: string;
  dateAchat: string;
  prixAchat: number;
  gpsImei: string | null;
  gpsPuce: string | null;
  contrats: Contrat[];
  evenements: { id: string; type: string; note: string | null; date: string; auteur: string }[];
  papiers: PapierMoto[];
  incidents: IncidentMoto[];
  entretiens: EntretienMoto[];
  signalements: SignalementEnAttente[];
  rentabilite: Rentabilite;
}

export interface PapierMoto {
  id: string;
  type: 'assurance' | 'carte_grise' | 'visite_technique' | 'vignette' | 'autre';
  libelle: string | null;
  numero: string | null;
  organisme: string | null;
  debut: string | null;
  fin: string | null;
  montant: number | null;
  fichier: string | null;
  pdf: boolean | null;
  note: string | null;
  creeLe: string;
  auteur: string;
}

export interface IncidentMoto {
  id: string;
  type: 'accident' | 'infraction' | 'vol' | 'panne' | 'autre';
  date: string;
  lieu: string | null;
  description: string;
  montant: number | null;
  fichier: string | null;
  pdf: boolean | null;
  conducteur: string | null;
  creeLe: string;
  auteur: string;
  // Le montant est à la charge du conducteur, jusqu'à ce qu'il le rembourse
  aRembourser: boolean;
  rembourseLe: string | null;
}

export interface IncidentConducteur extends Omit<IncidentMoto, 'conducteur'> { moto: string; plaque: string }

export interface EntretienMoto {
  id: string;
  type: 'vidange' | 'pneus' | 'freins' | 'revision' | 'reparation' | 'autre';
  date: string;
  kilometrage: number | null;
  prestataire: string | null;
  description: string | null;
  montant: number | null;
  prochain: string | null;
  fichier: string | null;
  pdf: boolean | null;
  creeLe: string;
  auteur: string;
}

export interface Investisseur extends Personne {
  actif: boolean;
  motos: number;
  capitalInvesti: number;
  acquis: number;
  reverse: number;
  aReverser: number;
  dernierReversement: string | null;
  signalements: number;
}

export interface Reversement {
  id: string;
  date: string;
  montant: number;
  mode: Mode;
  reference: string;
  // Pas de preuve pour ce qui a été reversé avant l'application
  preuve: string | null;
  statut: 'confirme' | 'recu' | 'signale' | 'annule';
  message: string | null;
  reponse: string | null;
  motif_annulation: string | null;
}

export interface MotoInvestisseur extends Moto {
  resteARecevoir: number;
  sommesReglees: number;
}

export type SemaineMoto = 'payee' | 'partielle' | 'impayee' | 'en_cours' | 'vide';

export interface TableauInvestisseur {
  frequence: Frequence;
  parMois: { mois: string; recu: number }[];
  capitalInvesti: number;
  sommesReglees: number;
  resteARecevoir: number;
  revenusAVenir: number;
  capitalRecupere: number;
  gainNet: number;
  retourInvestissement: string | null;
  statuts: Record<StatutMoto, number>;
  dernierReversement: Reversement | null;
  motos: (MotoInvestisseur & { semaines: SemaineMoto[] })[];
}

export interface FicheMotoInvestisseur extends MotoInvestisseur {
  prixAchat: number;
  conducteurs: { nom: string; du: string; au: string | null }[];
  echeances: Echeance[];
  paiements: Paiement[];
  papiers: PapierCourant[];
  entretiens: EntretienMoto[];
}

export interface ReversementRecu extends Reversement {
  motos: { plaque: string; montant: number }[];
}

// Vu par le gestionnaire : avec la date du dernier envoi à l'investisseur
export interface ReleveEnvoye extends Releve { envoyeLe: string | null }

export interface Releve {
  periode: string;
  avant: number;
  gagne: number;
  recu: number;
  apres: number;
}

export type Frequence = 'semaine' | 'mois' | 'demande';

// Où l'investisseur reçoit son argent : un compte par mode, et son mode habituel
export type ModeReversement = 'yas' | 'flooz' | 'banque';
export interface ComptesReversement {
  modeReversement: ModeReversement;
  comptes: Record<ModeReversement, string | null>;
  // Le nom de la banque
  banque: string | null;
  // Rempli seulement si les comptes ne sont pas à son nom
  titulaire: string | null;
  comptesModifiesLe: string | null;
}
export type TypePieceIdentite = 'cni' | 'passeport' | 'electeur' | 'sejour';

export interface FicheInvestisseur extends Personne, ComptesReversement {
  email: string | null;
  adresse: string | null;
  actif: boolean;
  dateNaissance: string | null;
  pieceType: TypePieceIdentite | null;
  pieceIdentite: string | null;
  pieceExpire: string | null;
  procheNom: string | null;
  procheTelephone: string | null;
  procheLien: string | null;
  pieces: Partial<Record<'identite' | 'convention', string>> | null;
  frequence: Frequence;
  compte: { capitalInvesti: number; acquis: number; reverse: number; aReverser: number; capitalRecupere: number; gainNet: number };
  motos: Moto[];
  reversements: Reversement[];
}

export interface AReverser extends Personne, ComptesReversement {
  frequence: Frequence;
  total: number;
  // Au-delà de ce nombre de jours, la somme attend trop ; null : payé à sa demande
  seuil?: number | null;
  detail: { moto: string; plaque: string; conducteur: { id: string; nom: string } | null; echeance: number; depuis: string; montant: number; jours: number }[];
}

export type StatutCandidature = 'brouillon' | 'envoyee' | 'en_examen' | 'complement' | 'acceptee' | 'a_signer' | 'active' | 'refusee';
export type TypePiece = 'visage' | 'identite_recto' | 'identite_verso' | 'permis' | 'garant';
export interface Piece { type: TypePiece; fichier: string; pdf: boolean }

// A12 : le contrat préparé que le conducteur peut signer sur son téléphone
export interface ContratASigner {
  id: string; numero: string; plaque: string; signeLe: string | null;
  montantHebdo: string | null; semaines: string | null; debut: string | null;
}

export interface Candidature {
  statut: StatutCandidature;
  envoyeeLe: string | null;
  nom: string;
  telephone: string;
  dateNaissance: string | null;
  lieuNaissance: string | null;
  adresse: string | null;
  experience: 'aucune' | 'moins_1' | '1_a_3' | 'plus_3' | null;
  pieceType: TypePieceIdentite | null;
  pieceIdentite: string | null;
  pieceExpire: string | null;
  permis: string | null;
  yas: string | null;
  flooz: string | null;
  garantNom: string | null;
  garantTelephone: string | null;
  garantLien: string | null;
  garantAdresse: string | null;
  declarationLe: string | null;
  pieces: Piece[];
  etapes: { id: number; statut: StatutCandidature; message: string | null; date: string }[];
}

export interface DossierCandidat extends Candidature {
  id: string;
  moto: { id: string; plaque: string } | null;
  contrat: { signe: string; moto: string; plaque: string } | null;
  motosLibres: { id: string; plaque: string; investisseur: string }[];
}

export interface LigneCandidature extends Personne {
  statut: StatutCandidature;
  adresse: string | null;
  envoyeeLe: string | null;
  plaque: string | null;
  photo: string | null;
}

export interface Conducteur extends Personne {
  // Accepté, mais pas encore de contrat signé
  candidat: boolean;
  // Il s'est inscrit lui-même, on a ses pièces
  dossier: boolean;
  actif: boolean;
  especesAutorisees: boolean;
  adresse: string | null;
  garantNom: string | null;
  garantTelephone: string | null;
  contrat: string | null;
  plaque: string | null;
  fiabilite: Fiabilite;
}

export interface Retard {
  moto: string;
  plaque: string;
  contrat: string;
  conducteur: Personne;
  investisseur: { id: string; nom: string };
  semainesEnRetard: number;
  retard: number;
  penalites: number;
  total: number;
  depuis: string | null;
  derniereRelance: string | null;
  // Le dernier SMS de relance, et celui qui partirait maintenant
  dernierSms: string | null;
  messageRelance: string;
  moteurCoupe: boolean;
}

export interface Encaissement {
  contrat: string;
  plaque: string;
  conducteur: Personne;
  montantDu: number;
  retard: number;
  montantHebdo: number;
  maximum: number;
}

export interface Caisse {
  total: number;
  paiements: { id: string; montant: number; date: string; agent: string; agentNom: string; conducteur: string; plaque: string }[];
}

export interface Notification {
  id: number;
  titre: string;
  message: string;
  date: string;
  lu: boolean;
}

// Un SMS que le gestionnaire peut réécrire
export interface ModeleMessage {
  cle: string;
  nom: string;
  pour: 'conducteur' | 'investisseur' | 'tous';
  quand: string;
  texte: string;
  defaut: string;
  variables: { nom: string; sens: string; exemple: string; obligatoire: boolean }[];
  modifie: { le: string; par: string } | null;
}

// Fin de contrat : la proposition de financer une nouvelle moto
export interface Reinvestissement {
  id: string;
  statut: 'a_proposer' | 'propose' | 'interesse' | 'pas_maintenant';
  soldeLe: string;
  proposeLe: string | null;
  reponseLe: string | null;
  investisseur: { id: string; nom: string; telephone: string };
  plaque: string;
  conducteur: string;
  gain: number;
}

export interface Parametres {
  montantTotal: number;
  montantHebdo: number;
  tauxCommission: number;
  penalite: number;
  collecte: string;
  delaiReversement?: number;
}

export interface PaiementLance {
  id: string;
  montant: number;
  mode: 'yas' | 'flooz';
  date: string;
}

export interface AccueilConducteur {
  contrat: { id: string; statut: Contrat['statut']; debut: string; signe: string | null };
  moto: { plaque: string; marque: string; modele: string; photos: string[] };
  montantDu: number;
  montantHebdo: number;
  maximum: number;
  numeros: { yas: string; flooz: string };
  retard: number;
  penalitesDues: number;
  surplus: number;
  prochaineEcheance: { numero: number; date: string; reste: number; statut: Echeance['statut'] } | null;
  totalPaye: number;
  resteAPayer: number;
  semainesPayees: number;
  semainesRestantes: number;
  finPrevue: string;
  finInitiale: string;
  semainesEnRetard: number;
  semainesDAvance: number;
  especesAutorisees: boolean;
  collecte: string;
  enAttente: PaiementLance[];
  echeances: Echeance[];
  penalites: Contrat['penalites'];
  paiements: Paiement[];
  papiers: PapierCourant[];
}

export interface SuiviPaiement extends Paiement {
  statut: 'en_attente' | 'reussi' | 'echoue';
  numero: string | null;
  reference: string | null;
  plaque: string;
  resteAPayer: number;
  simulation: boolean;
}

export type ChampProfil = 'nom' | 'telephone' | 'adresse';

export interface DemandeProfil {
  id: string;
  champ: ChampProfil;
  ancienne: string | null;
  valeur: string;
  motif: string | null;
  statut: 'en_attente' | 'acceptee' | 'refusee' | 'annulee';
  reponse: string | null;
  date: string;
  traiteLe: string | null;
}

export interface DemandeProfilGestion extends DemandeProfil {
  utilisateur: string;
  nom: string;
  role: 'investisseur' | 'conducteur';
  traitePar: string | null;
}

export interface Profil {
  role: 'investisseur' | 'conducteur';
  nom: string;
  telephone: string;
  email: string | null;
  adresse: string | null;
  modeReversement?: ModeReversement;
  comptes?: Record<ModeReversement, string | null>;
  banque?: string | null;
  titulaire?: string | null;
  frequence?: Frequence;
  pieceIdentite?: string | null;
  permis?: string | null;
  yas?: string | null;
  flooz?: string | null;
  garantNom?: string | null;
  garantTelephone?: string | null;
  demandes: DemandeProfil[];
}

export interface ModeleContrat {
  texte: string;
  versions: { version: number; date: string; auteur: string | null; contrats: number }[];
  champs: { cle: string; label: string }[];
  conducteurs: { id: string; nom: string }[];
}

export interface ContratGenere {
  id: string;
  numero: string;
  date: string;
  version: number;
  conducteur: string;
  plaque: string;
  moto: string;
  debut: string;
  premiereEcheance: string;
  // Déjà rattaché à un contrat signé
  signe: boolean;
  // A12 : signé par le conducteur sur son téléphone
  signeTelephone: { le: string; document: string } | null;
}

export interface FicheConducteur extends Personne {
  actif: boolean;
  adresse: string | null;
  yas: string | null;
  flooz: string | null;
  permis: string | null;
  pieceIdentite: string | null;
  pieceType: 'cni' | 'passeport' | 'electeur' | 'sejour' | null;
  pieceExpire: string | null;
  dateNaissance: string | null;
  lieuNaissance: string | null;
  experience: 'aucune' | 'moins_1' | '1_a_3' | 'plus_3' | null;
  garantNom: string | null;
  garantTelephone: string | null;
  garantLien: string | null;
  garantAdresse: string | null;
  especesAutorisees: boolean;
  especesMotif: string | null;
  candidature: string | null;
  contrats: {
    id: string; moto: string; plaque: string; statut: Contrat['statut']; debut: string; montantHebdo: number; totalPaye: number;
    resteAPayer: number; semainesPayees: number; semainesEnRetard: number; retard: number; penalitesDues: number;
    finPrevue: string | null; motifFin: string | null;
  }[];
  paiements: { id: string; date: string; montant: number; mode: Mode; plaque: string; moto: string; annule: boolean }[];
  incidents: IncidentConducteur[];
  fiabilite: Fiabilite;
}
