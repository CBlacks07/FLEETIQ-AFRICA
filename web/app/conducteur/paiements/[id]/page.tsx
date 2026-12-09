import Link from 'next/link';
import { Retour } from '@/composants/affichage';
import { SuivrePaiement } from '@/composants/suivre-paiement';
import { api } from '@/lib/api';
import { dateHeure, fcfa, MODES } from '@/lib/format';
import type { SuiviPaiement } from '@/lib/types';

export const metadata = { title: 'Paiement' };

export default async function PagePaiement({ params }: { params: Promise<{ id: string }> }) {
  const p = await api<SuiviPaiement>(`conducteur/paiements/${encodeURIComponent((await params).id)}`);
  if (p.statut === 'en_attente') {
    return (
      <>
        <Retour lien="/conducteur/paiements">Mes paiements</Retour>
        <section className="semaine" aria-live="polite">
          <div><h1>Validez sur votre téléphone</h1><p className="du">{fcfa(p.montant)}</p></div>
          <p>Entrez votre code secret {MODES[p.mode]} sur le {p.numero?.replace('+228', '')}.</p>
          <p className="doux">Cette page se met à jour toute seule. Vous pouvez la fermer : le paiement sera enregistré dès que {MODES[p.mode]} aura confirmé.</p>
          <SuivrePaiement id={p.id} simulation={p.simulation} />
        </section>
      </>
    );
  }
  if (p.statut === 'echoue') {
    return (
      <>
        <Retour lien="/conducteur/paiements">Mes paiements</Retour>
        <section className="semaine">
          <h1 className="grand-titre">Le paiement n’est pas passé</h1>
          <p>Les {fcfa(p.montant)} n’ont pas été enregistrés. Vérifiez votre solde {MODES[p.mode]}, puis réessayez.</p>
          <Link className="bouton principal grand" href="/conducteur/payer">Réessayer</Link>
          <Link href="/conducteur">Retour à l’accueil</Link>
        </section>
      </>
    );
  }
  const parts = [['Retard', p.recu?.retard], ['Pénalités', p.recu?.penalites], ['Semaine en cours', p.recu?.echeance], ['Avance', p.recu?.surplus]] as const;
  return (
    <>
      <Retour lien="/conducteur/paiements">Mes paiements</Retour>
      <section className="semaine">
        <div>
          <h1>{p.annule ? 'Paiement annulé' : 'Paiement reçu'}</h1>
          <p className={`du ${p.annule ? 'barre-texte' : ''}`}>{fcfa(p.montant)}</p>
        </div>
        {p.annule && <p className="erreur">Motif : {p.motifAnnulation}</p>}
        <dl className="detail">
          {!p.annule && parts.map(([label, n]) => !!n && <div key={label}><dt>{label}</dt><dd>{fcfa(n)}</dd></div>)}
          <div><dt>Date</dt><dd>{dateHeure(p.date)}</dd></div>
          <div><dt>Moyen</dt><dd>{MODES[p.mode]}</dd></div>
          <div><dt>Moto</dt><dd>{p.plaque}</dd></div>
          {p.reference && <div><dt>Référence</dt><dd className="reference">{p.reference}</dd></div>}
          <div><dt>Reste à payer aujourd’hui</dt><dd>{fcfa(p.resteAPayer)}</dd></div>
        </dl>
        <Link href="/conducteur">Retour à l’accueil</Link>
      </section>
    </>
  );
}
