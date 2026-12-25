import Link from 'next/link';
import { Accuse } from '@/composants/accuse';
import { Chiffres, StatutDeMoto, Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { RepondreReinvestir } from '@/composants/reinvestir';
import { api } from '@/lib/api';
import { date, fcfa, MODES, moisAbrege, prenom } from '@/lib/format';
import type { Frequence, Reversement, SemaineMoto, TableauInvestisseur } from '@/lib/types';
import { MontantAnime } from '@/composants/montant-anime';

export const metadata = { title: 'Mon investissement' };

const RYTHME: Record<Frequence, string> = { semaine: 'Versé chaque semaine', mois: 'Versé chaque mois', demande: 'Versé à votre demande' };
const ETATS: Record<Reversement['statut'], [string, string]> = {
  confirme: ['À confirmer', 'attention'], recu: ['Reçu', 'bon'], signale: ['Signalé', 'mauvais'], annule: ['Annulé', ''],
};
const CASES: [SemaineMoto, string][] = [['payee', 'Payée'], ['partielle', 'Partielle'], ['impayee', 'Impayée'], ['en_cours', 'Cette semaine'], ['vide', 'Sans conducteur']];
const court = (n: number) => n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n);

// Une colonne par mois, le montant écrit au-dessus
function ParMois({ liste }: { liste: TableauInvestisseur['parMois'] }) {
  const max = Math.max(...liste.map((m) => m.recu), 1);
  return (
    <ol className="colonnes-mois">
      {liste.map((m, i) => (
        <li key={m.mois} className={i === liste.length - 1 ? 'en-cours' : undefined} style={{ '--i': i } as React.CSSProperties} aria-label={`${moisAbrege(m.mois)} : ${fcfa(m.recu)}`}>
          <span aria-hidden>{m.recu ? court(m.recu) : ''}</span>
          <i style={{ height: `${(m.recu / max) * 100}%` }} aria-hidden />
          <span aria-hidden>{moisAbrege(m.mois).replace(/ \d+$/, '')}</span>
        </li>
      ))}
    </ol>
  );
}

export default async function Accueil() {
  const [t, moi, offre] = await Promise.all([
    api<TableauInvestisseur>('investisseur/tableau'), api<{ nom: string }>('auth/moi'),
    api<{ proposition: { id: string; plaque: string; gain: number } | null }>('investisseur/reinvestissement').catch(() => ({ proposition: null })),
  ]);
  const dernier = t.dernierReversement;
  const retour = t.retourInvestissement;
  const enAttente = Math.max(t.resteARecevoir, 0);
  const mois = t.parMois.slice(-6);
  const recus = mois.filter((m) => m.recu > 0);
  return (
    <>
      <h1>Mon investissement</h1>
      <section className="semaine portefeuille">
        <div>
          <p className="doux"><strong>Bonjour {prenom(moi.nom)}</strong>, reste à recevoir</p>
          <p className="du"><MontantAnime valeur={enAttente + t.revenusAVenir} /></p>
          {t.resteARecevoir < 0 && <p>Un paiement déjà reversé a été annulé. Les {fcfa(-t.resteARecevoir)} de trop seront déduits des prochains reversements.</p>}
        </div>
        <dl className="deux">
          <div><dt>Déjà reçu</dt><dd>{fcfa(t.sommesReglees)}</dd></div>
          <div><dt>Prochain reversement</dt><dd>{fcfa(enAttente)}</dd><dd className="petit">{enAttente ? `En attente. ${RYTHME[t.frequence]}.` : RYTHME[t.frequence]}</dd></div>
        </dl>
      </section>

      {offre.proposition && <RepondreReinvestir p={offre.proposition} />}

      <div className="colonnes">
        <section className="bloc">
          <div className="bloc-titre">
            <h2>{t.motos.length > 1 ? `Vos ${t.motos.length} motos` : 'Votre moto'}</h2>
            {t.motos.length > 0 && <span className="doux petit">12 dernières semaines</span>}
          </div>
          {t.motos.length ? (
            <>
              <ul className="motos-semaines">
                {t.motos.map((m) => (
                  <li key={m.id}>
                    <Link href={`/investisseur/motos/${m.id}`} prefetch={false}>
                      <span className="ligne">
                        <span className="plaque">{m.plaque}</span>
                        <span className="doux">{m.conducteur?.nom ?? (m.statut === 'cedee' ? 'Contrat terminé' : 'Pas de conducteur')}</span>
                        <StatutDeMoto statut={m.statut} />
                      </span>
                      <span className="douze" role="img" aria-label={CASES.map(([k, l]) => `${l} : ${m.semaines.filter((x) => x === k).length}`).join(', ')}>
                        {m.semaines.map((s, i) => <i key={i} className={s} style={{ '--i': i } as React.CSSProperties} />)}
                      </span>
                      <span className="ligne petit">
                        <span className="doux">{m.semainesTotal ? `${m.semainesPayees}/${m.semainesTotal} semaines` : 'Pas de contrat'}</span>
                        <span><span className="doux">À recevoir </span><strong>{fcfa(m.resteARecevoir)}</strong></span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <ul className="legende-cases">
                {CASES.map(([k, l]) => <li key={k}><i className={k} />{l}</li>)}
              </ul>
            </>
          ) : <Vide icone="moto">Vos motos s’afficheront ici dès que le gestionnaire les aura ajoutées.</Vide>}
        </section>

        <div className="pile">
          {dernier && (
            <section className="bloc dernier">
              <div className="bloc-titre">
                <h2>Dernier reversement</h2>
                <span className={`statut ${ETATS[dernier.statut][1]}`}>{ETATS[dernier.statut][0]}</span>
              </div>
              <div className="ligne-reversement">
                <span className="pastille bon"><Icone nom="reverser" /></span>
                <span><strong>{fcfa(dernier.montant)}</strong><span className="doux petit">{MODES[dernier.mode]}, le {date(dernier.date)}</span></span>
                {dernier.preuve && <a href={`/api/fichiers/${dernier.preuve}`} target="_blank" rel="noreferrer">Preuve</a>}
              </div>
              {dernier.statut === 'confirme' ? <Accuse r={dernier} /> : <Link href="/investisseur/reversements">Tous les reversements</Link>}
            </section>
          )}
          {recus.length > 0 && (
            <section className="bloc">
              <div className="bloc-titre">
                <h2>Reçu chaque mois</h2>
                <span className="doux petit">moyenne <strong className="noir">{fcfa(Math.round(recus.reduce((a, m) => a + m.recu, 0) / recus.length))}</strong></span>
              </div>
              <ParMois liste={mois} />
            </section>
          )}
          {t.capitalInvesti > 0 && (
            <section className="bloc">
              <h2>Votre mise</h2>
              <div className="progres">
                <span>{(t.capitalRecupere / 100).toLocaleString('fr-FR')} % du capital récupéré</span>
                <div className="barre" aria-hidden><div style={{ width: `${Math.min(t.capitalRecupere / 100, 100)}%` }} /></div>
              </div>
              <Chiffres liste={[
                { label: 'Capital investi', valeur: fcfa(t.capitalInvesti) },
                t.gainNet > 0 ? { label: 'Gain net', valeur: fcfa(t.gainNet) } : { label: 'Encore à gagner pour couvrir la mise', valeur: fcfa(-t.gainNet) },
              ]} />
              {retour && (
                <p className="doux petit">{new Date(retour) < new Date() ? `Votre mise est couverte depuis le ${date(retour)}.` : `Votre mise sera couverte vers le ${date(retour)}, si les conducteurs paient à l’heure.`}</p>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
