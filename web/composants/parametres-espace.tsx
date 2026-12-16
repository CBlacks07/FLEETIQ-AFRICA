import type { ReactNode } from 'react';
import { CetAppareil } from './application';
import { MesAppareils } from './mes-appareils';
import { Onglets, ongletActif } from './onglets';

const ONGLETS = [
  { id: 'profil', titre: 'Mon profil' },
  { id: 'telephone', titre: 'Téléphone et notifications' },
];

// Les Paramètres des espaces conducteur, investisseur et agent : d'un côté qui je suis, de l'autre ce téléphone
export function ParametresEspace({ espace, onglet, children }: { espace: 'conducteur' | 'investisseur' | 'agent'; onglet?: string; children: ReactNode }) {
  const base = `/${espace}/parametres`;
  const actif = ongletActif(ONGLETS, onglet);
  return (
    <>
      <h1>Paramètres</h1>
      <Onglets base={base} liste={ONGLETS} actif={actif} />
      {actif === 'profil' ? children : (
        <>
          <CetAppareil />
          <MesAppareils retour={`${base}?onglet=telephone`} />
        </>
      )}
    </>
  );
}
