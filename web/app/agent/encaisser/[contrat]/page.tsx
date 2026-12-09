import { notFound } from 'next/navigation';
import { Retour, Telephone } from '@/composants/affichage';
import { Encaisser } from '@/composants/encaisser';
import { api } from '@/lib/api';
import type { Encaissement } from '@/lib/types';

export const metadata = { title: 'Encaisser' };

export default async function PageEncaisser({ params }: { params: Promise<{ contrat: string }> }) {
  const { contrat } = await params;
  const e = (await api<Encaissement[]>('encaissements')).find((x) => x.contrat === contrat);
  if (!e) notFound();
  return (
    <>
      <Retour lien="/agent">Tous les conducteurs</Retour>
      <div>
        <h1>{e.conducteur.nom}</h1>
        <p className="actions"><span className="plaque">{e.plaque}</span> <Telephone numero={e.conducteur.telephone} /></p>
      </div>
      <Encaisser e={e} />
    </>
  );
}
