'use client';

import { useState } from 'react';
import { quitter } from '@/lib/envoyer';
import { Confirmation } from './fenetre';
import { Icone } from './icone';

export function Quitter() {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  return (
    <>
      <button type="button" className="rond" aria-label="Se déconnecter" title="Se déconnecter" onClick={() => setOuvert(true)}><Icone nom="sortir" /></button>
      <Confirmation ouverte={ouvert} fermer={() => setOuvert(false)} titre="Se déconnecter ?" valider="Se déconnecter" envoi={envoi}
        texte="Vous devrez vous identifier à nouveau pour revenir."
        confirmer={() => { setEnvoi(true); quitter().catch(() => setEnvoi(false)); }} />
    </>
  );
}
