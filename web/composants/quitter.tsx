'use client';

import { useState } from 'react';
import { quitter } from '@/lib/envoyer';
import { Fenetre } from './fenetre';
import { Icone } from './icone';

export function Quitter() {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [oublier, setOublier] = useState(false);
  const fermer = () => { setOuvert(false); setOublier(false); };
  return (
    <>
      <button type="button" className="rond" aria-label="Se déconnecter" title="Se déconnecter" onClick={() => setOuvert(true)}><Icone nom="sortir" /></button>
      <Fenetre ouverte={ouvert} fermer={fermer} titre="Se déconnecter ?" occupee={envoi}>
        <div className="formulaire">
          <p className="doux">
            {oublier
              ? 'Ce téléphone sera oublié : il faudra un code SMS pour revenir.'
              : 'Ce téléphone reste reconnu : pour revenir, votre empreinte ou votre code secret suffira.'}
          </p>
          <label className="case">
            <input type="checkbox" checked={oublier} onChange={(e) => setOublier(e.target.checked)} />
            <span>Oublier ce téléphone (prêté, partagé ou que je vais donner)</span>
          </label>
          <div className="actions fin">
            <button type="button" className="bouton" disabled={envoi} onClick={fermer}>Revenir</button>
            <button type="button" className="bouton principal" disabled={envoi}
              onClick={() => { setEnvoi(true); quitter(oublier).catch(() => setEnvoi(false)); }}>
              {envoi ? 'Envoi…' : 'Se déconnecter'}
            </button>
          </div>
        </div>
      </Fenetre>
    </>
  );
}
