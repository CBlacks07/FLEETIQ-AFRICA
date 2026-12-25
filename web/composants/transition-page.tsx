'use client';

import { usePathname } from 'next/navigation';
import { ViewTransition, type ReactNode } from 'react';

// Chaque page arrive en glissant : vers la gauche quand on avance, vers la droite quand on revient.
// La clé change seulement quand on change de page : enregistrer un formulaire ne fait rien bouger
export function TransitionPage({ children }: { children: ReactNode }) {
  const chemin = usePathname();
  return (
    <ViewTransition
      key={chemin}
      enter={{ retour: 'page-retour', default: 'page-avant' }}
      exit={{ retour: 'page-retour', default: 'page-avant' }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}

// Le repère de la page ouverte glisse d'un lien du menu à l'autre
export function Repere({ nom }: { nom: string }) {
  return <ViewTransition name={nom} share="repere" default="none"><span className="repere" aria-hidden /></ViewTransition>;
}
