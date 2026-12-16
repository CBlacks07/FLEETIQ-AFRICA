import { Accuse } from '@/composants/accuse';
import { Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { Onglets, ongletActif, VoirPlus } from '@/composants/onglets';
import { api } from '@/lib/api';
import { date, fcfa, mois, MODES } from '@/lib/format';
import type { Releve, ReversementRecu } from '@/lib/types';

export const metadata = { title: 'Mes reversements' };

const STATUTS: Record<ReversementRecu['statut'], [string, string]> = {
  confirme: ['À confirmer', 'attention'], recu: ['Bien reçu', 'bon'], signale: ['Problème signalé', 'mauvais'], annule: ['Annulé', 'neutre'],
};

function Releves({ liste, nom, max = Infinity }: { liste: Releve[]; nom: (p: string) => string; max?: number }) {
  return (
    <ul className="a-faire">
      {liste.map((r, n) => (
        <li key={r.periode} className={n >= max ? 'en-plus' : undefined}>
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

function UnReversement({ r, cache }: { r: ReversementRecu; cache?: boolean }) {
  return (
    <section className={cache ? 'bloc en-plus' : 'bloc'}>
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

export default async function Reversements({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const [{ onglet }, liste, releves] = await Promise.all([
    searchParams, api<ReversementRecu[]>('investisseur/reversements'), api<{ mois: Releve[]; annees: Releve[] }>('investisseur/releves'),
  ]);
  const aConfirmer = liste.filter((r) => r.statut === 'confirme').length;
  const onglets = [
    { id: 'reversements', titre: 'Reversements', nombre: aConfirmer, alerte: true },
    { id: 'releves', titre: 'Relevés', nombre: releves.mois.length },
  ];
  const actif = ongletActif(onglets, onglet);
  return (
    <>
      <h1>Mes reversements</h1>
      <Onglets base="/investisseur/reversements" liste={onglets} actif={actif} />
      {actif === 'reversements' && (
        <>
          {aConfirmer > 0 && <p className="confiance attention"><Icone nom="alerte" /><span>{aConfirmer > 1 ? `${aConfirmer} reversements attendent` : 'Un reversement attend'} votre confirmation : dites si vous avez bien reçu l’argent.</span></p>}
          {liste.length ? (
            <VoirPlus total={liste.length} max={5}>
              <div className="pile">{liste.map((r, n) => <UnReversement key={r.id} r={r} cache={n >= 5} />)}</div>
            </VoirPlus>
          ) : <section className="bloc"><Vide icone="reverser">Aucun reversement pour l’instant. Vous recevrez un message dès que le gestionnaire vous enverra de l’argent.</Vide></section>}
        </>
      )}
      {actif === 'releves' && (
        <section className="bloc">
          <h2>Relevés à télécharger</h2>
          {releves.mois.length ? (
            <>
              <VoirPlus total={releves.mois.length} max={6}>
                <Releves liste={releves.mois} nom={mois} max={6} />
              </VoirPlus>
              {releves.annees.length > 0 && <><h3>Par année</h3><Releves liste={releves.annees} nom={(a) => `Année ${a}`} /></>}
            </>
          ) : <Vide icone="fichier">Pas encore de relevé : il apparaîtra après le premier paiement de vos motos.</Vide>}
        </section>
      )}
    </>
  );
}
