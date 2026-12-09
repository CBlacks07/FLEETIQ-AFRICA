'use client';

import { useEffect, useState } from 'react';
import { Icone } from './icone';

export function Avis() {
  const [texte, setTexte] = useState('');
  useEffect(() => {
    let minuteur: ReturnType<typeof setTimeout>;
    const montrer = (e: Event) => {
      setTexte((e as CustomEvent<string>).detail);
      clearTimeout(minuteur);
      minuteur = setTimeout(() => setTexte(''), 5000);
    };
    window.addEventListener('avis', montrer);
    return () => {
      window.removeEventListener('avis', montrer);
      clearTimeout(minuteur);
    };
  }, []);
  return <div className="avis" role="status">{texte && <p><Icone nom="valide" />{texte}</p>}</div>;
}
