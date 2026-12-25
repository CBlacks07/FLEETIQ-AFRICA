'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { initiales } from '@/lib/format';
import { Icone } from './icone';
import { Marque } from './marque';
import { Quitter } from './quitter';
import { Repere } from './transition-page';

const PAGES = {
  agent: [['', 'Encaisser', 'billet'], ['/caisse', 'Ma caisse', 'caisse'], ['/retards', 'Retards', 'alerte'], ['/notifications', 'Messages', 'message'], ['/parametres', 'Paramètres', 'reglages']],
  conducteur: [['', 'Accueil', 'accueil'], ['/paiements', 'Paiements', 'recu'], ['/notifications', 'Messages', 'message'], ['/parametres', 'Paramètres', 'reglages']],
  investisseur: [['', 'Accueil', 'accueil'], ['/reversements', 'Reversements', 'recu'], ['/notifications', 'Messages', 'message'], ['/parametres', 'Paramètres', 'reglages']],
} as const;

interface Props { espace: keyof typeof PAGES; nom: string; nonLues: number; candidat?: boolean }

export function Barre({ espace, nom, nonLues, candidat }: Props) {
  const ici = usePathname();
  // Les pages sans onglet à elles (payer, encaisser, une moto) comptent pour le premier
  const courant = PAGES[espace].find(([fin]) => fin && ici.startsWith(`/${espace}${fin}`))?.[0] ?? '';
  return (
    <>
      <header className="haut">
        <Marque lien={`/${espace}`} />
        <span className="qui"><strong>Espace {espace}</strong>{nom}</span>
        <span className="initiales" aria-hidden>{initiales(nom)}</span>
        <Quitter />
      </header>
      <nav className="bas" aria-label="Menu principal">
        {/* Un candidat n'a pas encore de paiements */}
        {PAGES[espace].filter(([fin]) => !candidat || fin !== '/paiements').map(([fin, label, icone]) => (
          <Link key={fin} href={`/${espace}${fin}`} prefetch={false} aria-current={fin === courant ? 'page' : undefined}>
            {fin === courant && <Repere nom="repere-bas" />}<Icone nom={icone} />{label}
            {fin === '/notifications' && nonLues > 0 && <span className="compteur">{nonLues}<span className="cache"> non lus</span></span>}
          </Link>
        ))}
      </nav>
    </>
  );
}
