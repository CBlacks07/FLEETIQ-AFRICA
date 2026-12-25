'use client';

import { useEffect, useState } from 'react';
import { Icone } from './icone';

export function Avis() {
  const [texte, setTexte] = useState('');
  // Le message garde son texte le temps de partir en douceur
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let minuteur: ReturnType<typeof setTimeout>;
    const montrer = (e: Event) => {
      setTexte((e as CustomEvent<string>).detail);
      setVisible(true);
      clearTimeout(minuteur);
      minuteur = setTimeout(() => {
        setVisible(false);
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) setTexte('');
      }, 5000);
    };
    window.addEventListener('avis', montrer);
    return () => {
      window.removeEventListener('avis', montrer);
      clearTimeout(minuteur);
    };
  }, []);
  return <div className="avis" role="status">{texte && <p key={texte} className={visible ? undefined : 'part'} onAnimationEnd={() => { if (!visible) setTexte(''); }}><Icone nom="valide" />{texte}</p>}</div>;
}
