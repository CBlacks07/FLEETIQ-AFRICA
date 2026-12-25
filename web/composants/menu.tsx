'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { initiales } from '@/lib/format';
import { Icone } from './icone';
import { Marque } from './marque';
import { Quitter } from './quitter';
import { Recherche } from './recherche';
import { Repere } from './transition-page';

// Rangé par usage : ce qu'on fait chaque jour, les personnes, les motos, les rapports. Les réglages à part, en bas, et Mon compte sous votre nom
const GROUPES = [
  ['Aujourd’hui', [['/', 'Accueil', 'accueil'], ['/retards', 'Retards', 'alerte'], ['/a-reverser', 'À reverser', 'reverser'], ['/caisse', 'Caisse des agents', 'caisse']]],
  ['Personnes', [['/candidatures', 'Candidatures', 'candidature'], ['/conducteurs', 'Conducteurs', 'conducteur'], ['/investisseurs', 'Investisseurs', 'investisseurs'], ['/demandes', 'Demandes', 'message']]],
  ['Parc', [['/motos', 'Motos', 'moto']]],
  ['Rapports', [['/journal', 'Journal', 'journal'], ['/exports', 'Exports Excel', 'fichier']]],
  ['', [['/parametres', 'Réglages', 'reglages']]],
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
        <Link className="cloche" href="/notifications" prefetch={false} onClick={() => setOuvert(false)} aria-current={actif('/notifications')}
          aria-label={nonLues ? `Notifications, ${nonLues} non lues` : 'Notifications'} title="Notifications">
          <Icone nom="cloche" />{nonLues > 0 && <span className="compteur" aria-hidden>{nonLues > 99 ? '99+' : nonLues}</span>}
        </Link>
        <button type="button" className="rond" aria-label={ouvert ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}><Icone nom={ouvert ? 'fermer' : 'menu'} /></button>
      </div>
      <div className={`menu-liste ${ouvert ? 'ouverte' : ''}`}>
        {GROUPES.map(([titre, pages]) => (
          <div className={titre ? 'menu-groupe' : 'menu-groupe menu-reglages'} key={pages[0][0]}>
            {titre && <span className="menu-titre" aria-hidden>{titre}</span>}
            <ul>
              {pages.map(([lien, label, icone]) => (
                <li key={lien}>
                  <Link href={lien} prefetch={false} onClick={() => setOuvert(false)} aria-current={actif(lien)}>
                    {actif(lien) && <Repere nom="repere-menu" />}<Icone nom={icone} />{label}
                    {lien === '/retards' && retards > 0 && <span className="compteur">{retards}<span className="cache"> en retard</span></span>}
                    {lien === '/a-reverser' && aReverser > 0 && <span className="compteur">{aReverser}<span className="cache"> investisseurs à payer</span></span>}
                    {lien === '/candidatures' && candidatures > 0 && <span className="compteur">{candidatures}<span className="cache"> nouvelles</span></span>}
                    {lien === '/demandes' && demandes > 0 && <span className="compteur">{demandes}<span className="cache"> en attente</span></span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="menu-pied">
          <Link className="menu-moi" href="/compte" prefetch={false} onClick={() => setOuvert(false)} aria-current={actif('/compte')}>
            <span className="initiales" aria-hidden>{initiales(nom)}</span><span className="qui"><strong>{nom}</strong><span>Mon compte</span></span>
          </Link>
          <Quitter />
        </div>
      </div>
    </nav>
    {/* Sur téléphone : les pages de tous les jours sous le pouce */}
    <nav className="bas barre-gestion" aria-label="Raccourcis">
      <Link href='/' prefetch={false} aria-current={actif('/')}>{actif('/') && <Repere nom="repere-bas" />}<Icone nom="accueil" />Accueil</Link>
      <Link href="/retards" prefetch={false} aria-current={actif("/retards")}>
        {actif('/retards') && <Repere nom="repere-bas" />}<Icone nom="alerte" />Retards
        {retards > 0 && <span className="compteur">{retards}<span className="cache"> en retard</span></span>}
      </Link>
      <Link href="/a-reverser" prefetch={false} aria-current={actif("/a-reverser")}>
        {actif('/a-reverser') && <Repere nom="repere-bas" />}<Icone nom="reverser" />À reverser
        {aReverser > 0 && <span className="compteur">{aReverser}<span className="cache"> investisseurs à payer</span></span>}
      </Link>
      <button type="button" onClick={() => window.dispatchEvent(new Event('ouvrir-recherche'))}><Icone nom="chercher" />Rechercher</button>
    </nav>
    </>
  );
}
