import type { Candidature, StatutCandidature, TypePiece } from './types';

export const STATUTS: Record<StatutCandidature, [label: string, couleur: string]> = {
  brouillon: ['À envoyer', 'neutre'], envoyee: ['Nouvelle', 'attention'], en_examen: ['En examen', 'attention'],
  complement: ['Complément demandé', 'mauvais'], acceptee: ['Acceptée, sans moto', 'bon'], a_signer: ['Contrat à signer', 'bon'],
  active: ['Contrat signé', ''], refusee: ['Refusée', 'neutre'],
};

export const PIECES: Record<TypePiece, [nom: string, aide: string]> = {
  visage: ['Photo de votre visage', 'De face, sans casque ni lunettes.'],
  identite_recto: ['Pièce d’identité, recto', 'Toute la carte, bien lisible.'],
  identite_verso: ['Pièce d’identité, verso', 'Pour un passeport, reprenez la même page.'],
  permis: ['Permis de conduire', 'Le côté avec votre nom.'],
  garant: ['Pièce d’identité du garant', 'Le côté avec son nom.'],
};

export const EXPERIENCES: Record<NonNullable<Candidature['experience']>, string> = {
  aucune: 'Je n’ai jamais conduit de tricycle', moins_1: 'Moins d’un an', '1_a_3': 'De 1 à 3 ans', plus_3: 'Plus de 3 ans',
};
