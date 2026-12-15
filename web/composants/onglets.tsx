import Link from 'next/link';
import type { ReactNode } from 'react';

export interface Onglet { id: string; titre: string; nombre?: number; alerte?: boolean }

// L'onglet demandé dans l'adresse, ou le premier
export function ongletActif(liste: Onglet[], demande?: string) {
  return liste.find((o) => o.id === demande)?.id ?? liste[0].id;
}

// Les parties d'une fiche. Chaque onglet a sa propre adresse : on peut l'envoyer ou revenir dessus
export function Onglets({ base, liste, actif }: { base: string; liste: Onglet[]; actif: string }) {
  return (
    <nav className="onglets" aria-label="Parties de la fiche">
      {liste.map((o, n) => (
        <Link key={o.id} href={n ? `${base}?onglet=${o.id}` : base} scroll={false} prefetch={false} aria-current={o.id === actif ? 'page' : undefined}>
          {o.titre}
          {o.nombre ? <span className={o.alerte ? 'compte alerte' : 'compte'}>{o.nombre}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

// Les premières lignes, puis « Voir les autres » : rien n'est chargé à part, tout est déjà là
export function VoirPlus({ total, max, children }: { total: number; max: number; children: ReactNode }) {
  if (total <= max) return <>{children}</>;
  return (
    <div className="liste-courte">
      {children}
      <details className="voir-plus">
        <summary><span className="ferme">Voir les {total - max} autres</span><span className="ouvert">Voir moins</span></summary>
      </details>
    </div>
  );
}
