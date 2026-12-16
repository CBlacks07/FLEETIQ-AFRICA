import { ParametresEspace } from '@/composants/parametres-espace';
import { api } from '@/lib/api';
import { telephone } from '@/lib/format';

export const metadata = { title: 'Paramètres' };

// L'agent voit son compte et gère ses téléphones. Son nom et son numéro se changent avec le gestionnaire
export default async function Parametres({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const [{ onglet }, moi] = await Promise.all([searchParams, api<{ nom: string; telephone: string }>('auth/moi')]);
  return (
    <ParametresEspace espace="agent" onglet={onglet}>
      <section className="bloc">
        <div>
          <h2>Mon compte</h2>
          <p className="doux petit">Pour changer votre nom ou votre numéro, demandez au gestionnaire.</p>
        </div>
        <dl className="detail">
          <div><dt>Nom</dt><dd>{moi.nom}</dd></div>
          <div><dt>Téléphone</dt><dd>{telephone(moi.telephone)}</dd></div>
          <div><dt>Rôle</dt><dd>Agent d’encaissement</dd></div>
        </dl>
      </section>
    </ParametresEspace>
  );
}
