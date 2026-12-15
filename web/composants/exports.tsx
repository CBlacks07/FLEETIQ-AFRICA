'use client';

import { useState } from 'react';
import { Icone } from './icone';

type Choix = 'mois' | 'precedent' | 'annee' | 'tout' | 'autre';

const iso = (d: Date) => d.toISOString().slice(0, 10);

// Les dates de début et de fin de chaque période proposée
function bornes(choix: Choix, aujourdHui: Date): { du?: string; au?: string } {
  const a = aujourdHui.getUTCFullYear();
  const m = aujourdHui.getUTCMonth();
  if (choix === 'mois') return { du: iso(new Date(Date.UTC(a, m, 1))), au: iso(aujourdHui) };
  if (choix === 'precedent') return { du: iso(new Date(Date.UTC(a, m - 1, 1))), au: iso(new Date(Date.UTC(a, m, 0))) };
  if (choix === 'annee') return { du: iso(new Date(Date.UTC(a, 0, 1))), au: iso(aujourdHui) };
  return {};
}

const PAR_PERIODE = [
  ['paiements', 'Paiements reçus', 'Chaque paiement des conducteurs : date, moto, moyen, référence, montant et frais. Les paiements annulés sont sur une feuille à part.'],
  ['reversements', 'Reversements', 'Ce qui a été envoyé à chaque investisseur, avec la référence et le statut.'],
  ['commissions', 'Commissions', 'Ce que gagne l’entreprise, mois par mois puis moto par moto, frais des opérateurs déduits.'],
  ['incidents', 'Accidents et infractions', 'Chaque incident avec la moto, le conducteur, le montant et qui le paie.'],
  ['entretiens', 'Entretien des motos', 'Vidanges, pneus, réparations : date, garage, coût et prochain passage.'],
] as const;

const SITUATION = [
  ['retards', 'Retards', 'Les conducteurs qui doivent de l’argent, avec la date de la dernière relance.'],
  ['investisseurs', 'Comptes des investisseurs', 'Capital investi, gagné, reversé et ce qui reste à reverser.'],
  ['motos', 'Parc de motos', 'Chaque moto avec son conducteur, son statut, ce qui est payé et ce qui reste.'],
  ['rentabilite', 'Rentabilité des motos', 'Ce que chaque moto rapporte à l’entreprise : commission moins frais, papiers, entretien et incidents.'],
  ['papiers', 'Papiers des motos', 'Assurance, carte grise, visite, vignette de chaque moto, avec ce qui a expiré ou va expirer.'],
] as const;

function Ligne({ sujet, titre, texte, requete }: { sujet: string; titre: string; texte: string; requete?: string }) {
  return (
    <li>
      <span className="export-icone" aria-hidden><Icone nom="fichier" /></span>
      <div><strong>{titre}</strong><p>{texte}</p></div>
      <a className="bouton" href={`/api/exports/${sujet}${requete ? `?${requete}` : ''}`}>Télécharger<span className="cache"> : {titre}</span></a>
    </li>
  );
}

export function Exports() {
  const [choix, setChoix] = useState<Choix>('mois');
  const [autre, setAutre] = useState(() => bornes('mois', new Date()));
  const periode = choix === 'autre' ? autre : bornes(choix, new Date());
  const requete = new URLSearchParams(Object.entries(periode).filter(([, v]) => v) as [string, string][]).toString();
  const inversee = Boolean(periode.du && periode.au && periode.du > periode.au);

  return (
    <>
      <section className="bloc">
        <div className="bloc-titre"><h2>Mouvements d’argent</h2></div>
        <div className="segments" role="group" aria-label="Période">
          {([['mois', 'Ce mois'], ['precedent', 'Mois dernier'], ['annee', 'Cette année'], ['tout', 'Tout'], ['autre', 'Autres dates']] as const).map(([c, nom]) => (
            <button key={c} type="button" aria-pressed={choix === c} onClick={() => setChoix(c)}><strong>{nom}</strong></button>
          ))}
        </div>
        {choix === 'autre' && (
          <div className="export-dates">
            <div className="champ">
              <label htmlFor="export-du">Du</label>
              <input id="export-du" type="date" value={autre.du ?? ''} onChange={(e) => setAutre({ ...autre, du: e.target.value || undefined })} />
            </div>
            <div className="champ">
              <label htmlFor="export-au">Au <span className="doux">(inclus)</span></label>
              <input id="export-au" type="date" value={autre.au ?? ''} onChange={(e) => setAutre({ ...autre, au: e.target.value || undefined })} />
            </div>
          </div>
        )}
        {inversee
          ? <p className="erreur" role="alert">La date de début est après la date de fin.</p>
          : <ul className="exports-liste">{PAR_PERIODE.map(([s, t, x]) => <Ligne key={s} sujet={s} titre={t} texte={x} requete={requete} />)}</ul>}
      </section>

      <section className="bloc">
        <div className="bloc-titre"><h2>Situation aujourd’hui</h2></div>
        <ul className="exports-liste">{SITUATION.map(([s, t, x]) => <Ligne key={s} sujet={s} titre={t} texte={x} />)}</ul>
      </section>

      <p className="doux petit">Les fichiers s’ouvrent avec Excel, LibreOffice ou Google Sheets. Les montants sont en francs CFA, prêts à être additionnés ou triés.</p>
    </>
  );
}
