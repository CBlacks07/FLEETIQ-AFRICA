'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icone } from './icone';

// Les actions d'une fiche rangées dans un menu. Les actions qui coupent, arrêtent ou retirent sont à part, en rouge
export function MenuActions({ children, danger }: { children?: ReactNode; danger?: ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  const boite = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const b = boite.current!;
    // Une fenêtre ouverte depuis le menu y reste attachée : on ne ferme pas le menu sous elle
    const fenetreOuverte = () => !!b.querySelector('dialog[open]');
    const dehors = (e: PointerEvent) => { if (!b.contains(e.target as Node) && !fenetreOuverte()) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape' && !fenetreOuverte()) setOuvert(false); };
    // La fenêtre d'une action se ferme : le menu aussi
    const fin = () => setOuvert(false);
    document.addEventListener('pointerdown', dehors);
    document.addEventListener('keydown', echap);
    b.addEventListener('close', fin, true);
    return () => {
      document.removeEventListener('pointerdown', dehors);
      document.removeEventListener('keydown', echap);
      b.removeEventListener('close', fin, true);
    };
  }, [ouvert]);

  return (
    <div className="menu-actions" ref={boite}>
      <button type="button" className="bouton" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
        Actions<Icone nom="bas" />
      </button>
      <div className="menu-actions-liste" hidden={!ouvert}>
        {children}
        {danger && <div className="menu-actions-danger">{danger}</div>}
      </div>
    </div>
  );
}
