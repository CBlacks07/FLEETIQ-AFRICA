import Link from 'next/link';
import { CoteConnexion } from '@/composants/cote-connexion';
import { EntreeConnexion } from '@/composants/entree';

export const metadata = { title: 'Connexion' };

export default function Connexion() {
  return (
    <div className="connexion">
      <CoteConnexion />
      <main>
        <EntreeConnexion inviter={<p className="inviter">Vous voulez conduire une moto et en devenir propriétaire ? <Link href="/inscription">Devenir conducteur</Link></p>} />
      </main>
    </div>
  );
}
