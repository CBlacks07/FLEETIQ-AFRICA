import { redirect } from 'next/navigation';
import { ChoisirMotDePasse } from '@/composants/choisir-mot-de-passe';
import { CoteConnexion } from '@/composants/cote-connexion';
import { api } from '@/lib/api';

export const metadata = { title: 'Choisir un mot de passe' };

export default async function MotDePasse() {
  const moi = await api<{ motDePasseDefini: boolean }>('auth/moi');
  if (moi.motDePasseDefini) redirect('/');
  return (
    <div className="connexion">
      <CoteConnexion />
      <main>
        <div>
          <h1>Choisissez un mot de passe</h1>
          <p>À chaque connexion, on vous demandera ce mot de passe puis un code par SMS.</p>
        </div>
        <ChoisirMotDePasse />
      </main>
    </div>
  );
}
