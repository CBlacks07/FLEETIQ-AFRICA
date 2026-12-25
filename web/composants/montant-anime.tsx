'use client';

import { useLayoutEffect, useRef } from 'react';
import { fcfa } from '@/lib/format';

// Au premier affichage du site, la page arrive déjà dessinée : rien ne bouge.
// Ensuite, à chaque page ouverte, les grands montants se comptent en une demi-seconde
let premierAffichage = true;
if (typeof window !== 'undefined') setTimeout(() => { premierAffichage = false; }, 1500);

const ecrire = { fcfa, pourcent: (n: number) => `${n} %`, nombre: (n: number) => String(n) };

export function MontantAnime({ valeur, format = 'fcfa' }: { valeur: number; format?: keyof typeof ecrire }) {
  const el = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const noeud = el.current;
    if (!noeud || premierAffichage || valeur === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const debut = performance.now();
    const duree = 650;
    noeud.textContent = ecrire[format](0);
    let image = 0;
    const pas = (t: number) => {
      const x = Math.min(1, (t - debut) / duree);
      const doux = 1 - (1 - x) ** 3;
      noeud.textContent = ecrire[format](Math.round(valeur * doux));
      if (x < 1) image = requestAnimationFrame(pas);
    };
    image = requestAnimationFrame(pas);
    return () => { cancelAnimationFrame(image); noeud.textContent = ecrire[format](valeur); };
  }, [valeur, format]);
  // Le texte final est écrit dès le serveur : les lecteurs d'écran lisent toujours le bon montant
  // La clé recrée le texte quand le montant change : React ne réécrit jamais un texte déjà modifié ici
  return <span key={`${format}${valeur}`} ref={el} className="montant-anime">{ecrire[format](valeur)}</span>;
}
