'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Fenetre } from './fenetre';
import { Icone, type NomIcone } from './icone';

interface Resultat { type: 'moto' | 'investisseur' | 'conducteur' | 'candidat'; titre: string; detail: string; lien: string }

const ICONES: Record<Resultat['type'], NomIcone> = { moto: 'moto', investisseur: 'investisseurs', conducteur: 'conducteur', candidat: 'candidature' };

// Un faux champ qui ouvre la recherche rapide
export function ChampRecherche() {
  return (
    <button type="button" className="recherche" onClick={() => window.dispatchEvent(new Event('ouvrir-recherche'))}>
      <Icone nom="chercher" /><span>Plaque, nom ou téléphone…</span>
    </button>
  );
}

// Retrouver une moto, un conducteur ou un investisseur depuis n'importe quelle page (Ctrl+K)
export function Recherche() {
  const [ouverte, setOuverte] = useState(false);
  const [q, setQ] = useState('');
  const [resultats, setResultats] = useState<Resultat[] | null>(null);
  const [choisi, setChoisi] = useState(0);
  const router = useRouter();
  const champ = useRef<HTMLInputElement>(null);

  // Ctrl+K ou Cmd+K, et « / » hors d'un champ de saisie
  useEffect(() => {
    const touche = (e: globalThis.KeyboardEvent) => {
      const saisie = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]');
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !saisie)) {
        e.preventDefault();
        setOuverte(true);
      }
    };
    // Les autres boutons de recherche (accueil) ouvrent cette même fenêtre
    const ouvrir = () => setOuverte(true);
    window.addEventListener('keydown', touche);
    window.addEventListener('ouvrir-recherche', ouvrir);
    return () => { window.removeEventListener('keydown', touche); window.removeEventListener('ouvrir-recherche', ouvrir); };
  }, []);

  useEffect(() => {
    if (ouverte) setTimeout(() => champ.current?.focus(), 0);
  }, [ouverte]);

  // Les résultats suivent la frappe, dès la première lettre (une courte pause évite une demande par touche)
  useEffect(() => {
    const mot = q.trim();
    if (!mot) return setResultats(null);
    const arret = new AbortController();
    const t = setTimeout(async () => {
      const r = await fetch(`/api/recherche?q=${encodeURIComponent(mot)}`, { signal: arret.signal }).catch(() => null);
      if (r?.ok) {
        setResultats(await r.json());
        setChoisi(0);
      }
    }, 150);
    return () => { clearTimeout(t); arret.abort(); };
  }, [q]);

  function fermer() {
    setOuverte(false);
    setQ('');
    setResultats(null);
  }

  function aller(r: Resultat) {
    fermer();
    router.push(r.lien);
  }

  function clavier(e: KeyboardEvent<HTMLInputElement>) {
    if (!resultats?.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setChoisi((choisi + 1) % resultats.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setChoisi((choisi - 1 + resultats.length) % resultats.length); }
    if (e.key === 'Enter') { e.preventDefault(); aller(resultats[choisi]!); }
  }

  return (
    <>
      <button type="button" className="recherche-ouvrir" aria-label="Rechercher" aria-keyshortcuts="Control+K" onClick={() => setOuverte(true)}>
        <Icone nom="chercher" />
        <span aria-hidden>Rechercher</span><kbd aria-hidden>Ctrl K</kbd>
      </button>
      <Fenetre ouverte={ouverte} fermer={fermer} titre="Rechercher" classe="fenetre-recherche">
        <div className="champ">
          <label htmlFor="recherche" className="cache">Plaque, nom ou téléphone</label>
          <input id="recherche" ref={champ} type="search" placeholder="Plaque, nom ou téléphone" autoComplete="off"
            role="combobox" aria-expanded={Boolean(resultats?.length)} aria-controls="recherche-liste"
            aria-activedescendant={resultats?.length ? `recherche-${choisi}` : undefined}
            value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={clavier} />
        </div>
        {resultats && (resultats.length
          ? (
            <ul id="recherche-liste" role="listbox" className="recherche-liste">
              {resultats.map((r, i) => (
                <li key={r.lien + r.titre} id={`recherche-${i}`} role="option" aria-selected={i === choisi}
                  onMouseEnter={() => setChoisi(i)} onClick={() => aller(r)}>
                  <span className="export-icone" aria-hidden><Icone nom={ICONES[r.type]} /></span>
                  <span><strong>{r.titre}</strong><small>{r.detail}</small></span>
                </li>
              ))}
            </ul>
          )
          : <p className="doux">Rien ne correspond à « {q.trim()} ».</p>)}
        {!resultats && <p className="doux petit">Une plaque (TG-4521), un nom ou quelques chiffres du téléphone. Flèches pour choisir, Entrée pour ouvrir.</p>}
      </Fenetre>
    </>
  );
}
