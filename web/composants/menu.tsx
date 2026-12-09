'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { initiales } from '@/lib/format';
import { Icone } from './icone';
import { Marque } from './marque';
import { Quitter } from './quitter';

const TITRES = ['Pilotage', 'Parc', 'Suivi'];
const GROUPES = [
  [['/', 'Accueil', 'accueil'], ['/retards', 'Retards', 'alerte'], ['/a-reverser', 'À reverser', 'reverser'], ['/caisse', 'Caisse des agents', 'caisse']],
  [['/candidatures', 'Candidatures', 'candidature'], ['/motos', 'Motos', 'moto'], ['/conducteurs', 'Conducteurs', 'conducteur'], ['/investisseurs', 'Investisseurs', 'investisseurs']],
  [['/demandes', 'Demandes de modification', 'candidature'], ['/journal', 'Journal', 'journal'], ['/exports', 'Exports Excel', 'fichier'], ['/notifications', 'Notifications', 'message'], ['/parametres', 'Paramètres', 'reglages']],
] as const;

export function Menu({ nom, nonLues, candidatures, demandes }: { nom: string; nonLues: number; candidatures: number; demandes: number }) {
  const ici = usePathname();
  const [ouvert, setOuvert] = useState(false);
  return (
    <nav className="menu" aria-label="Menu principal">
      <div className="menu-haut">
        <Marque clair />
        <span className="espace">Espace gestionnaire</span>
        <button type="button" className="rond" aria-label={ouvert ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}><Icone nom={ouvert ? 'fermer' : 'menu'} /></button>
      </div>
      <div className={`menu-liste ${ouvert ? 'ouverte' : ''}`}>
        {GROUPES.map((pages, i) => (
          <div className="menu-groupe" key={pages[0][0]}>
            <span className="menu-titre" aria-hidden>{TITRES[i]}</span>
            <ul>
              {pages.map(([lien, label, icone]) => (
                <li key={lien}>
                  <Link href={lien} prefetch={false} onClick={() => setOuvert(false)} aria-current={(lien === '/' ? ici === '/' : ici.startsWith(lien)) ? 'page' : undefined}>
                    <Icone nom={icone} />{label}
                    {lien === '/candidatures' && candidatures > 0 && <span className="compteur">{candidatures}<span className="cache"> nouvelles</span></span>}
                    {lien === '/demandes' && demandes > 0 && <span className="compteur">{demandes}<span className="cache"> en attente</span></span>}
                    {lien === '/notifications' && nonLues > 0 && <span className="compteur">{nonLues}<span className="cache"> non lues</span></span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="menu-pied"><span className="initiales" aria-hidden>{initiales(nom)}</span><span className="qui"><strong>{nom}</strong><span>Gestionnaire</span></span><Quitter /></div>
      </div>
    </nav>
  );
}
