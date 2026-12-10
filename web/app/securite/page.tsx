import { redirect } from 'next/navigation';
import { ChoisirDeverrouillage } from '@/composants/choisir-deverrouillage';
import { CoteConnexion } from '@/composants/cote-connexion';
import { api } from '@/lib/api';
import { prenom } from '@/lib/format';
import { ACCUEILS } from '@/lib/session';

export const metadata = { title: 'Ouvrir plus vite' };

// Après le premier code SMS sur ce téléphone : empreinte ou code personnel pour les fois suivantes
export default async function Securite({ searchParams }: { searchParams: Promise<{ suite?: string }> }) {
  const moi = await api<{ nom: string; role: string; motDePasseDefini: boolean }>('auth/moi');
  if (moi.role === 'gestionnaire' && !moi.motDePasseDefini) redirect('/mot-de-passe');
  const { suite } = await searchParams;
  // Seulement une page de notre site
  const apres = suite?.startsWith('/') && !suite.startsWith('//') ? suite : ACCUEILS[moi.role] ?? '/';
  return (
    <div className="connexion">
      <CoteConnexion />
      <main className="inscription">
        <div>
          <p className="espace">Fleetiq Africa, sécurité</p>
          <h1>Ouvrir plus vite</h1>
          <p>{prenom(moi.nom)}, cet appareil est maintenant reconnu. Choisissez comment l’ouvrir la prochaine fois, sans attendre de code SMS.</p>
        </div>
        <ChoisirDeverrouillage suite={apres} gestionnaire={moi.role === 'gestionnaire'} />
      </main>
    </div>
  );
}
