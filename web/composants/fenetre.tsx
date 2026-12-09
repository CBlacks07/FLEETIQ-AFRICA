'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icone } from './icone';

interface PropsFenetre { ouverte: boolean; fermer: () => void; titre: string; classe?: string; occupee?: boolean; children: ReactNode }

export function Fenetre({ ouverte, fermer, titre, classe, occupee, children }: PropsFenetre) {
  const boite = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = boite.current!;
    if (ouverte && !d.open) d.showModal();
    if (!ouverte && d.open) d.close();
  }, [ouverte]);
  return (
    <dialog ref={boite} className={classe} aria-labelledby={id}
      onClose={(e) => { if (e.target === e.currentTarget) fermer(); }}
      onCancel={(e) => { if (e.target === e.currentTarget && occupee) e.preventDefault(); }}>
      {ouverte && (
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
          <button type="button" className="bouton principal" disabled={envoi} onClick={confirmer}>{envoi ? 'Envoi…' : valider}</button>
        </div>
      </div>
    </Fenetre>
  );
}
