import { Accuse } from '@/composants/accuse';
import { Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { api } from '@/lib/api';
import { date, fcfa, mois, MODES } from '@/lib/format';
import type { Releve, ReversementRecu } from '@/lib/types';

export const metadata = { title: 'Mes reversements' };

const STATUTS: Record<ReversementRecu['statut'], [string, string]> = {
  confirme: ['À confirmer', 'attention'], recu: ['Bien reçu', 'bon'], signale: ['Problème signalé', 'mauvais'], annule: ['Annulé', 'neutre'],
};

function Releves({ liste, nom }: { liste: Releve[]; nom: (p: string) => string }) {
  return (
    <ul className="a-faire">
      {liste.map((r) => (
        <li key={r.periode}>
          <a href={`/api/investisseur/releves/${r.periode}`} download>
            <span className="pastille"><Icone nom="fichier" /></span>
            <span>{nom(r.periode)}<br /><span className="doux petit">Gagné {fcfa(r.gagne)}, reçu {fcfa(r.recu)}</span></span>
            <strong>PDF</strong>
            <Icone nom="suite" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function UnReversement({ r }: { r: ReversementRecu }) {
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2 className={`somme ${r.statut === 'annule' ? 'barre-texte' : ''}`}>{fcfa(r.montant)}</h2>
        <span className={`statut ${STATUTS[r.statut][1]}`}>{STATUTS[r.statut][0]}</span>
      </div>
      <p>
        {MODES[r.mode]}, le {date(r.date)}<br />
        <span className="doux reference">Référence {r.reference}</span><br />
        {r.preuve ? <a href={`/api/fichiers/${r.preuve}`} target="_blank" rel="noreferrer">Voir la preuve</a> : <span className="doux petit">Versé avant l’application, sans preuve enregistrée</span>}
      </p>
      {r.motif_annulation && <p className="erreur">Annulé par le gestionnaire : {r.motif_annulation}</p>}
      {r.message && <p>Votre message : « {r.message} »</p>}
      {r.reponse && <p>Réponse du gestionnaire : « {r.reponse} »</p>}
      {r.motos.length > 0 && (
        <details>
          <summary>{r.motos.length > 1 ? `${r.motos.length} motos couvertes` : '1 moto couverte'}</summary>
          <dl className="detail">{r.motos.map((m) => <div key={m.plaque}><dt>{m.plaque}</dt><dd>{fcfa(m.montant)}</dd></div>)}</dl>
        </details>
      )}
      {r.statut === 'recu' ? <details><summary>Un problème ?</summary><Accuse r={r} /></details> : <Accuse r={r} />}
    </section>
  );
}

export default async function Reversements() {
  const [liste, releves] = await Promise.all([
    api<ReversementRecu[]>('investisseur/reversements'), api<{ mois: Releve[]; annees: Releve[] }>('investisseur/releves'),
  ]);
  return (
    <>
      <h1>Mes reversements</h1>
      {!liste.length && <section className="bloc"><Vide icone="reverser">Aucun reversement pour l’instant. Vous recevrez un message dès que le gestionnaire vous enverra de l’argent.</Vide></section>}
      {liste.slice(0, 5).map((r) => <UnReversement key={r.id} r={r} />)}
      {liste.length > 5 && (
        <details>
          <summary>Voir les reversements plus anciens ({liste.length - 5})</summary>
          <div className="pile">{liste.slice(5).map((r) => <UnReversement key={r.id} r={r} />)}</div>
        </details>
      )}
      {releves.mois.length > 0 && (
        <section className="bloc">
          <h2>Relevés à télécharger</h2>
          <Releves liste={releves.mois.slice(0, 3)} nom={mois} />
          {releves.mois.length > 3 && <details><summary>Voir les mois plus anciens ({releves.mois.length - 3})</summary><Releves liste={releves.mois.slice(3)} nom={mois} /></details>}
          <Releves liste={releves.annees} nom={(a) => `Année ${a}`} />
        </section>
      )}
    </>
  );
}
