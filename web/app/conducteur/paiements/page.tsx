import Link from 'next/link';
import { Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { VoirPlus } from '@/composants/onglets';
import { api } from '@/lib/api';
import { date, fcfa, MODES } from '@/lib/format';
import type { AccueilConducteur } from '@/lib/types';

export const metadata = { title: 'Mes paiements' };

const PENALITES = { due: ['À payer', 'mauvais'], reglee: ['Réglée', 'bon'], annulee: ['Annulée', 'neutre'] } as const;

export default async function Paiements() {
  const a = await api<AccueilConducteur | { contrat: null }>('conducteur/accueil');
  const { paiements, penalites, enAttente } = a.contrat ? a : { paiements: [], penalites: [], enAttente: [] };
  const valides = paiements.filter((p) => !p.annule);
  // Les pénalités à payer d'abord : c'est ce qui compte pour le conducteur
  const dues = penalites.filter((p) => p.statut === 'due');
  const autres = penalites.filter((p) => p.statut !== 'due').toReversed();
  return (
    <>
      <h1>Mes paiements</h1>
      {dues.length > 0 && (
        <section className="bloc">
          <div className="bloc-titre"><h2>Pénalités à payer</h2><strong className="rouge">{fcfa(dues.reduce((s, p) => s + p.montant, 0))}</strong></div>
          <ul className="journal">
            {dues.toReversed().map((p) => (
              <li key={p.echeance}>
                <div>
                  <div className="bloc-titre"><span>Semaine {p.echeance}, {fcfa(p.montant)}</span><span className={`statut ${PENALITES[p.statut][1]}`}>{PENALITES[p.statut][0]}</span></div>
                  <span className="doux petit">{date(p.date)}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="doux petit">Elles s’ajoutent à votre prochain paiement.</p>
        </section>
      )}
      <section className="bloc">
        <div className="bloc-titre">
          <h2>Paiements</h2>
          {valides.length > 0 && <span className="doux">{fcfa(valides.reduce((s, p) => s + p.montant, 0))} en tout</span>}
        </div>
        {!paiements.length && !enAttente.length && <Vide icone="recu">Aucun paiement pour l’instant.</Vide>}
        <VoirPlus total={enAttente.length + paiements.length} max={10}>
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
            {paiements.map((p, n) => (
              <li key={p.id} className={enAttente.length + n >= 10 ? 'en-plus' : undefined}>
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
        </VoirPlus>
      </section>
      {autres.length > 0 && (
        <section className="bloc">
          <h2>Pénalités passées</h2>
          <VoirPlus total={autres.length} max={10}>
            <ul className="journal">
              {autres.map((p, n) => (
                <li key={p.echeance} className={n >= 10 ? 'en-plus' : undefined}>
                  <div>
                    <div className="bloc-titre"><span>Semaine {p.echeance}, {fcfa(p.montant)}</span><span className={`statut ${PENALITES[p.statut][1]}`}>{PENALITES[p.statut][0]}</span></div>
                    <span className="doux petit">{date(p.date)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </VoirPlus>
        </section>
      )}
    </>
  );
}
