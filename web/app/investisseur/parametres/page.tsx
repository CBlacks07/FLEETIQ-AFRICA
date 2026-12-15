import { MesDonnees } from '@/composants/effacement';
import { CetAppareil } from '@/composants/application';
import { MesAppareils } from '@/composants/mes-appareils';
import { MonProfil } from '@/composants/mon-profil';

export const metadata = { title: 'Paramètres' };

export default function Parametres() {
  return (
    <>
      <MonProfil />
      <MesAppareils retour="/investisseur/parametres" />
      <CetAppareil />
      <MesDonnees />
    </>
  );
}
