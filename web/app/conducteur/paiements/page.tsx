import Link from 'next/link';
import { Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { api } from '@/lib/api';
import { date, fcfa, MODES } from '@/lib/format';
import type { AccueilConducteur } from '@/lib/types';

export const metadata = { title: 'Mes paiements' };

const PENALITES = { due: ['À payer', 'mauvais'], reglee: ['Réglée', 'bon'], annulee: ['Annulée', 'neutre'] } as const;

export default async function Paiements() {
  const a = await api<AccueilConducteur | { contrat: null }>('conducteur/accueil');
  const { paiements, penalites, enAttente } = a.contrat ? a : { paiements: [], penalites: [], enAttente: [] };
  return (
    <>
      <h1>Mes paiements</h1>
      <section className="bloc">
        {!paiements.length && !enAttente.length && <Vide icone="recu">Aucun paiement pour l’instant.</Vide>}
        <ul className="a-faire">
          {enAttente.map((p) => (
            <li key={p.id}>
              <Link href={`/conducteur/paiements/${p.id}`} prefetch={false}>
                <span>{date(p.date)}<br /><span className="doux petit">{MODES[p.mode]}</span></span>
                <span><strong>{fcfa(p.montant)}</strong><br /><span className="statut attention">En attente</span></span>
                <Icone nom="suite" />
              </Link>
            </li>
          ))}
          {paiements.map((p) => (
            <li key={p.id}>
              <Link href={`/conducteur/paiements/${p.id}`} prefetch={false}>
                <span>{date(p.date)}<br /><span className="doux petit">{MODES[p.mode]}</span></span>
                <span className="droite">
                  <strong className={p.annule ? 'barre-texte' : undefined}>{fcfa(p.montant)}</strong><br />
                  {p.annule ? <span className="statut mauvais">Annulé</span>
                    : !!p.recu?.surplus && <span className="doux petit">dont {fcfa(p.recu.surplus)} d’avance</span>}
                </span>
                <Icone nom="suite" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {penalites.length > 0 && (
        <section className="bloc">
          <h2>Pénalités</h2>
          <ul className="journal">
            {penalites.toReversed().map((p) => (
              <li key={p.echeance}>
                <div>
                  <div className="bloc-titre"><span>Semaine {p.echeance}, {fcfa(p.montant)}</span><span className={`statut ${PENALITES[p.statut][1]}`}>{PENALITES[p.statut][0]}</span></div>
                  <span className="doux petit">{date(p.date)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
