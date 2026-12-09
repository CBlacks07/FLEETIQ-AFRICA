import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Retour } from '@/composants/affichage';
import { Payer } from '@/composants/payer';
import { api } from '@/lib/api';
import { fcfa } from '@/lib/format';
import type { AccueilConducteur } from '@/lib/types';

export const metadata = { title: 'Payer' };

export default async function PagePayer({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const mode = (await searchParams).mode === 'flooz' ? 'flooz' : 'yas';
  const a = await api<AccueilConducteur | { contrat: null }>('conducteur/accueil');
  if (!a.contrat || !['actif', 'suspendu'].includes(a.contrat.statut) || a.maximum <= 0) redirect('/conducteur');
  return (
    <>
      <Retour lien="/conducteur">Accueil</Retour>
      <h1>Payer</h1>
      {a.enAttente[0] && (
        <Link className="attente" href={`/conducteur/paiements/${a.enAttente[0].id}`}>
          Un paiement de {fcfa(a.enAttente[0].montant)} est déjà en attente. Vérifiez-le avant de payer encore
        </Link>
      )}
      <section className="bloc">
        <Payer du={a.montantDu} prochain={a.prochaineEcheance?.reste ?? 0} semaine={a.montantHebdo} maximum={a.maximum} numeros={a.numeros} mode={mode}
          detail={[['Retard et pénalités', a.retard + a.penalitesDues], [a.prochaineEcheance ? `Semaine ${a.prochaineEcheance.numero}` : 'Cette semaine', a.montantDu - a.retard - a.penalitesDues]]} />
      </section>
    </>
  );
}
