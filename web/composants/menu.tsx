'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { initiales } from '@/lib/format';
import { Icone } from './icone';
import { Marque } from './marque';
import { Quitter } from './quitter';
import { Recherche } from './recherche';

const TITRES = ['Pilotage', 'Parc', 'Suivi'];
const GROUPES = [
  [['/', 'Accueil', 'accueil'], ['/retards', 'Retards', 'alerte'], ['/a-reverser', 'À reverser', 'reverser'], ['/caisse', 'Caisse des agents', 'caisse']],
  [['/candidatures', 'Candidatures', 'candidature'], ['/motos', 'Motos', 'moto'], ['/conducteurs', 'Conducteurs', 'conducteur'], ['/investisseurs', 'Investisseurs', 'investisseurs']],
  [['/demandes', 'Demandes de modification', 'candidature'], ['/journal', 'Journal', 'journal'], ['/exports', 'Exports Excel', 'fichier'], ['/notifications', 'Notifications', 'message'], ['/parametres', 'Réglages', 'reglages'], ['/compte', 'Mon compte', 'conducteur']],
] as const;

interface Props { nom: string; nonLues: number; candidatures: number; demandes: number; retards: number; aReverser: number }

export function Menu({ nom, nonLues, candidatures, demandes, retards, aReverser }: Props) {
  const ici = usePathname();
  const [ouvert, setOuvert] = useState(false);
  const nav = useRef<HTMLElement>(null);

  // Le menu ouvert se referme seul : clic ou toucher en dehors, touche Échap
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => { if (!nav.current?.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('pointerdown', dehors);
    document.addEventListener('keydown', echap);
    return () => { document.removeEventListener('pointerdown', dehors); document.removeEventListener('keydown', echap); };
  }, [ouvert]);

  const actif = (lien: string) => (lien === '/' ? ici === '/' : ici.startsWith(lien)) ? 'page' : undefined;

  return (
    <>
    <nav className="menu" aria-label="Menu principal" ref={nav}>
      <div className="menu-haut">
        <span onClick={() => setOuvert(false)}><Marque clair lien='/' /></span>
        <span className="espace">Espace gestionnaire</span>
        <Recherche />
        <button type="button" className="rond" aria-label={ouvert ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}><Icone nom={ouvert ? 'fermer' : 'menu'} /></button>
      </div>
      <div className={`menu-liste ${ouvert ? 'ouverte' : ''}`}>
        {GROUPES.map((pages, i) => (
          <div className="menu-groupe" key={pages[0][0]}>
            <span className="menu-titre" aria-hidden>{TITRES[i]}</span>
            <ul>
              {pages.map(([lien, label, icone]) => (
                <li key={lien}>
                  <Link href={lien} prefetch={false} onClick={() => setOuvert(false)} aria-current={actif(lien)}>
                    <Icone nom={icone} />{label}
                    {lien === '/retards' && retards > 0 && <span className="compteur">{retards}<span className="cache"> en retard</span></span>}
                    {lien === '/a-reverser' && aReverser > 0 && <span className="compteur">{aReverser}<span className="cache"> investisseurs à payer</span></span>}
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
    {/* Sur téléphone : les pages de tous les jours sous le pouce */}
    <nav className="bas barre-gestion" aria-label="Raccourcis">
      <Link href='/' prefetch={false} aria-current={actif('/')}><Icone nom="accueil" />Accueil</Link>
      <Link href="/retards" prefetch={false} aria-current={actif("/retards")}>
        <Icone nom="alerte" />Retards
        {retards > 0 && <span className="compteur">{retards}<span className="cache"> en retard</span></span>}
      </Link>
      <Link href="/a-reverser" prefetch={false} aria-current={actif("/a-reverser")}>
        <Icone nom="reverser" />À reverser
        {aReverser > 0 && <span className="compteur">{aReverser}<span className="cache"> investisseurs à payer</span></span>}
      </Link>
      <button type="button" onClick={() => window.dispatchEvent(new Event('ouvrir-recherche'))}><Icone nom="chercher" />Rechercher</button>
    </nav>
    </>
  );
}
