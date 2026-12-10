import Link from 'next/link';

// Le logo blanc va sur fond vert, le logo couleur sur fond clair. Avec un lien, il ramène à l'accueil
export function Marque({ clair, lien }: { clair?: boolean; lien?: string }) {
  const logo = <img className="marque" src={`/fleetiq-logo-horizontal-${clair ? 'blanc' : 'couleur'}.svg`} alt={lien ? 'Fleetiq Africa, accueil' : 'Fleetiq Africa'} width={253} height={88} />;
  return lien ? <Link href={lien} prefetch={false} className="marque-lien">{logo}</Link> : logo;
}
