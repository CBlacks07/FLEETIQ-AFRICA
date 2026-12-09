import { Entete } from '@/composants/affichage';
import { Exports } from '@/composants/exports';

export const metadata = { title: 'Exports Excel' };

export default function PageExports() {
  return (
    <>
      <Entete titre="Exports Excel" texte="Pour la comptabilité, un rapport ou un partage : chaque liste en fichier Excel, mis en forme et prêt à imprimer." />
      <Exports />
    </>
  );
}
