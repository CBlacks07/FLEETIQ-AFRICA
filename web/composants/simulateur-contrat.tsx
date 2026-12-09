'use client';

import { useState } from 'react';
import { date, fcfa } from '@/lib/format';
import type { Parametres } from '@/lib/types';
import { Chiffres } from './affichage';

const JOUR = 86_400_000;
const entier = (v: string) => Number(v.replace(/[\s ]/g, '')) || 0;
const espaces = (n: number) => (n ? n.toLocaleString('fr-FR') : '');

// Mêmes règles que le moteur : premier samedi au moins 7 jours après le début, échéance le samedi
function premierSamedi(debut: string): number {
  let jour = Date.parse(`${debut}T00:00:00Z`) + 7 * JOUR;
  jour += ((6 - new Date(jour).getUTCDay() + 7) % 7) * JOUR;
  return jour;
}

// Pour essayer d'autres montants avant de les enregistrer ou de les proposer à un investisseur
export function SimulateurContrat({ p }: { p: Parametres }) {
  const [total, setTotal] = useState(espaces(p.montantTotal));
  const [hebdo, setHebdo] = useState(espaces(p.montantHebdo));
  const [taux, setTaux] = useState(String(p.tauxCommission / 100).replace('.', ','));
  const [prix, setPrix] = useState('');
  const [debut, setDebut] = useState(() => new Date().toISOString().slice(0, 10));

  const t = entier(total);
  const h = entier(hebdo);
  const pourcent = Number(taux.replace(',', '.'));
  const achat = entier(prix);
  const valide = t > 0 && h > 0 && h <= t && pourcent >= 0 && pourcent <= 100 && !Number.isNaN(Date.parse(debut));

  const champ = (id: string, label: string, valeur: string, changer: (v: string) => void, aide?: string) => (
    <div className="champ">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" value={valeur}
        onChange={(e) => changer(id === 'sim-taux' ? e.target.value.replace(/[^\d,.]/g, '') : espaces(entier(e.target.value.replace(/\D/g, ''))))} />
      {aide && <small>{aide}</small>}
    </div>
  );

  let resultats = null;
  if (valide) {
    const semaines = Math.ceil(t / h);
    const derniere = t - (semaines - 1) * h;
    const premier = premierSamedi(debut);
    const fin = new Date(premier + (semaines - 1) * 7 * JOUR).toISOString();
    const commission = Math.floor((t * Math.round(pourcent * 100)) / 10_000);
    const investisseur = t - commission;
    resultats = (
      <>
        <Chiffres liste={[
          { label: 'Durée', valeur: `${semaines} semaines, environ ${Math.round(semaines / 52 * 10) / 10} ans`.replace('.', ',') },
          { label: 'Premier samedi', valeur: date(new Date(premier).toISOString()) },
          { label: 'Moto payée le', valeur: date(fin) },
          { label: 'Commission en tout', valeur: fcfa(commission) },
          { label: 'Investisseur en tout', valeur: fcfa(investisseur) },
          ...(achat > 0 ? [{ label: 'Gain de l’investisseur', valeur: `${fcfa(investisseur - achat)} (${Math.round(((investisseur - achat) / achat) * 1000) / 10} %)`.replace('.', ','), alerte: investisseur < achat }] : []),
        ]} />
        <p className="doux">
          Chaque semaine : {fcfa(Math.floor((h * Math.round(pourcent * 100)) / 10_000))} de commission et {fcfa(h - Math.floor((h * Math.round(pourcent * 100)) / 10_000))} pour l’investisseur.
          {derniere !== h && ` La dernière semaine ne demande que ${fcfa(derniere)}.`}
          {' '}Sans retard ni avance.
        </p>
      </>
    );
  }

  return (
    <details className="simulateur">
      <summary>Simuler d’autres montants</summary>
      <p className="doux">Rien n’est enregistré : c’est pour essayer avant de modifier les montants ou de les proposer.</p>
      <div className="entrees">
        {champ('sim-total', 'Montant total (FCFA)', total, setTotal)}
        {champ('sim-hebdo', 'Par semaine (FCFA)', hebdo, setHebdo)}
        {champ('sim-taux', 'Commission (%)', taux, setTaux)}
        {champ('sim-prix', 'Prix d’achat de la moto', prix, setPrix, 'Facultatif : pour voir le gain de l’investisseur.')}
        <div className="champ">
          <label htmlFor="sim-debut">Début du contrat</label>
          <input id="sim-debut" type="date" value={debut} onChange={(e) => setDebut(e.target.value)} />
        </div>
      </div>
      {resultats ?? <p className="erreur" role="alert">Le montant par semaine doit être plus petit que le montant total, et la commission entre 0 et 100 %.</p>}
    </details>
  );
}
