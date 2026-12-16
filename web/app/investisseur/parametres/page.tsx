import { MesDonnees } from '@/composants/effacement';
import { MonProfil } from '@/composants/mon-profil';
import { ParametresEspace } from '@/composants/parametres-espace';

export const metadata = { title: 'Paramètres' };

export default async function Parametres({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const { onglet } = await searchParams;
  return (
    <ParametresEspace espace="investisseur" onglet={onglet}>
      <MonProfil />
      <MesDonnees />
    </ParametresEspace>
  );
}
