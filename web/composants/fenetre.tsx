'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icone } from './icone';

interface PropsFenetre { ouverte: boolean; fermer: () => void; titre: string; classe?: string; occupee?: boolean; children: ReactNode }

export function Fenetre({ ouverte, fermer, titre, classe, occupee, children }: PropsFenetre) {
  const boite = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Le contenu reste affiché pendant que la fenêtre se ferme, pour qu'elle parte en douceur
  const [rendue, setRendue] = useState(ouverte);
  const voulue = useRef(ouverte);
  voulue.current = ouverte;
  useEffect(() => {
    const d = boite.current!;
    if (ouverte) {
      setRendue(true);
      delete d.dataset.fermeture;
      if (!d.open) d.showModal();
      return;
    }
    if (!d.open || matchMedia('(prefers-reduced-motion: reduce)').matches) { d.close(); setRendue(false); return; }
    d.dataset.fermeture = '';
    const minuteur = setTimeout(() => { delete d.dataset.fermeture; d.close(); setRendue(false); }, 170);
    return () => clearTimeout(minuteur);
  }, [ouverte]);
  return (
    <dialog ref={boite} className={classe} aria-labelledby={id}
      onClose={(e) => { if (e.target === e.currentTarget && voulue.current) fermer(); }}
      // Échap : la fenêtre se ferme avec la même animation que le bouton Fermer
      onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); if (!occupee) fermer(); }}>
      {(ouverte || rendue) && (
        <>
          <div className="fenetre-titre">
            <h2 id={id}>{titre}</h2>
            <button type="button" className="rond" aria-label="Fermer" disabled={occupee} onClick={fermer}><Icone nom="fermer" /></button>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}

export type Ligne = [label: string, valeur: ReactNode];

export function Recap({ lignes }: { lignes: Ligne[] }) {
  return <dl className="detail recap">{lignes.map(([label, valeur]) => <div key={label}><dt>{label}</dt><dd>{valeur}</dd></div>)}</dl>;
}

interface PropsConfirmation {
  ouverte: boolean; fermer: () => void; titre: string; texte?: ReactNode; lignes?: Ligne[]; valider: string;
  confirmer: () => void; envoi: boolean; erreur?: string;
}

// La question posée avant d'envoyer pour de bon
export function Confirmation({ ouverte, fermer, titre, texte, lignes = [], valider, confirmer, envoi, erreur }: PropsConfirmation) {
  return (
    <Fenetre ouverte={ouverte} fermer={fermer} titre={titre} occupee={envoi}>
      <div className="formulaire">
        {lignes.length > 0 && <Recap lignes={lignes} />}
        {texte && <p className="doux">{texte}</p>}
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <div className="actions fin">
          <button type="button" className="bouton" disabled={envoi} onClick={fermer}>Revenir</button>
          <button type="button" className="bouton principal" disabled={envoi} aria-busy={envoi} onClick={confirmer}>{envoi ? 'Envoi…' : valider}</button>
        </div>
      </div>
    </Fenetre>
  );
}
