'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { prevenir } from '@/lib/avis';
import { envoyer } from '@/lib/envoyer';
import { date, dateHeure, fcfa } from '@/lib/format';
import { alleger } from '@/lib/photo';
import { ChoisirPhotos } from './choisir-photos';
import { Fenetre, Recap, type Ligne } from './fenetre';
import { Icone, type NomIcone } from './icone';
import { ChampSecret } from './champ-secret';

export interface Champ {
  nom: string;
  label: string;
  // 'groupe' n'est pas un champ : un titre de partie, avec son explication dans aide
  // jours : un nombre de jours, pas un montant
  type?: 'text' | 'tel' | 'email' | 'nombre' | 'jours' | 'pourcent' | 'date' | 'instant' | 'texte' | 'choix' | 'fichier' | 'photos' | 'password' | 'ancien-password' | 'groupe';
  icone?: NomIcone;
  options?: { valeur: string; label: string }[];
  valeur?: string | number;
  facultatif?: boolean;
  aide?: string;
  max?: number;
}

interface Props {
  bouton: string;
  icone?: NomIcone;
  titre?: string;
  texte?: string;
  // Ce qu'il faut avoir sous les yeux pendant toute l'action (comptes, avertissements)
  encart?: ReactNode;
  valider?: string;
  // Le message affiché quand c'est enregistré
  fait?: string;
  chemin: string;
  methode?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  champs?: Champ[];
  // Valeurs envoyées en plus de ce que l'utilisateur remplit
  fixe?: Record<string, unknown>;
  // Ajoute un id pour ne pas enregistrer deux fois le même paiement
  avecId?: boolean;
  style?: 'principal' | 'danger' | 'leger';
}

function convertir(champ: Champ, v: string): unknown {
  if (champ.type === 'nombre' || champ.type === 'jours') return Number(v.replace(/\s/g, ''));
  if (champ.type === 'pourcent') return Math.round(Number(v.replace(',', '.')) * 100);
  // L'heure de Lomé est l'heure UTC
  if (champ.type === 'instant') return `${v}:00Z`;
  return v;
}

// Ce que l'utilisateur relit avant de confirmer
function relire(champ: Champ, v: unknown): ReactNode {
  switch (champ.type) {
    case 'nombre': return fcfa(v as number);
    case 'jours': return `${v as number} jour${(v as number) > 1 ? 's' : ''}`;
    case 'pourcent': return `${((v as number) / 100).toLocaleString('fr-FR')} %`;
    case 'date': return date(v as string);
    case 'instant': return dateHeure(v as string);
    case 'choix': return champ.options!.find((o) => o.valeur === v)?.label;
    case 'fichier': return (v as File).name;
    case 'photos': return (v as File[]).length;
    case 'password': case 'ancien-password': return 'Masqué';
    default: return v as string;
  }
}

function Saisie({ champ, id, choisir }: { champ: Champ; id: string; choisir: (f: File[]) => void }) {
  const communs = { id, name: champ.nom, required: !champ.facultatif, defaultValue: champ.valeur };
  switch (champ.type) {
    case 'choix':
      return (
        <select {...communs}>
          {champ.valeur === undefined && <option value="">Choisir</option>}
          {champ.options!.map((o) => <option key={o.valeur} value={o.valeur}>{o.label}</option>)}
        </select>
      );
    case 'texte':
      return <textarea {...communs} maxLength={champ.max ?? 500} />;
    case 'photos':
      return <ChoisirPhotos id={id} max={champ.max ?? 6} changer={choisir} />;
    case 'fichier':
      return <input id={id} name={champ.nom} type="file" required={!champ.facultatif} accept="image/jpeg,image/png,application/pdf" />;
    case 'nombre':
      return <input {...communs} inputMode="numeric" pattern="[0-9\s]+" title="Un montant en chiffres" />;
    case 'jours':
      return <input {...communs} inputMode="numeric" pattern="[0-9]{1,2}" title="Un nombre de jours, par exemple 7" />;
    case 'pourcent':
      return <input {...communs} inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" title="Un pourcentage, par exemple 10" />;
    case 'password':
      return <ChampSecret {...communs} minLength={8} autoComplete="new-password" />;
    case 'ancien-password':
      return <ChampSecret {...communs} autoComplete="current-password" />;
    default:
      return <input {...communs} type={champ.type === 'instant' ? 'datetime-local' : champ.type ?? 'text'} />;
  }
}

// Un bouton qui ouvre une fenêtre : on remplit, on relit, on confirme
export function Action({ bouton, icone, titre = bouton, texte, encart, valider = bouton, fait = 'C’est enregistré', chemin, methode = 'POST', champs = [], fixe, avecId, style }: Props) {
  const router = useRouter();
  const idPaiement = useRef('');
  const photos = useRef<Record<string, File[]>>({});
  const aRelire = useRef<HTMLParagraphElement>(null);
  const base = useId();
  const [ouvert, setOuvert] = useState(false);
  const [pret, setPret] = useState<{ corps: Record<string, unknown>; lignes: Ligne[] } | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  // Si la touche Entrée reste appuyée, elle ne doit pas confirmer toute seule
  useEffect(() => { if (pret) aRelire.current?.focus(); }, [pret]);

  function ouvrir() {
    idPaiement.current = crypto.randomUUID();
    photos.current = {};
    setErreur('');
    setPret(null);
    setOuvert(true);
  }

  function verifier(formulaire: HTMLFormElement) {
    const donnees = new FormData(formulaire);
    const corps: Record<string, unknown> = { ...fixe, ...(avecId && { id: idPaiement.current }) };
    const lignes: Ligne[] = [];
    for (const c of champs) {
      if (c.type === 'groupe') continue;
      const v = c.type === 'photos' ? photos.current[c.nom] ?? [] : donnees.get(c.nom);
      if (Array.isArray(v)) {
        if (v.length) corps[c.nom] = v;
        else if (!c.facultatif) return setErreur('Choisissez au moins une photo.');
      } else if (v instanceof File) {
        if (v.size > 0) corps[c.nom] = v;
      } else if (v?.trim()) corps[c.nom] = c.type?.endsWith('password') ? v : convertir(c, v.trim());
      if (corps[c.nom] !== undefined) lignes.push([c.label.replace(/ \((FCFA|%)\)$/, ''), relire(c, corps[c.nom])]);
    }
    setErreur('');
    setPret({ corps, lignes });
  }

  async function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (champs.length && !pret) return verifier(e.currentTarget);
    const corps = { ...(pret?.corps ?? { ...fixe, ...(avecId && { id: idPaiement.current }) }) };
    setEnvoi(true);
    setErreur('');
    for (const [cle, v] of Object.entries(corps)) if (v instanceof File && v.size > 1_500_000) corps[cle] = await alleger(v);
    const r = await envoyer(chemin, methode, corps);
    setEnvoi(false);
    if (r.erreur) {
      setErreur(r.erreur);
      return;
    }
    setOuvert(false);
    prevenir(fait);
    router.refresh();
  }

  const derniere = !champs.length || pret !== null;
  return (
    <>
      <button type="button" className={`bouton ${style ?? ''}`} onClick={ouvrir}>{icone && <Icone nom={icone} />}{bouton}</button>
      <Fenetre ouverte={ouvert} fermer={() => setOuvert(false)} titre={titre} occupee={envoi} classe={champs.length > 5 ? 'large' : undefined}>
        <form className="formulaire" onSubmit={soumettre}>
          {texte && <p className="doux">{texte}</p>}
          {encart}
          <div className="champs" hidden={pret !== null}>
            {champs.map((c) => c.type === 'groupe' ? (
              <div className="champs-groupe entier" key={c.nom}>
                <h3>{c.icone && <Icone nom={c.icone} />}{c.label}</h3>
                {c.aide && <p>{c.aide}</p>}
              </div>
            ) : (
              <div className={`champ ${c.type === 'texte' || c.type === 'photos' || c.type === 'fichier' ? 'entier' : ''}`} key={c.nom}>
                <label htmlFor={`${base}-${c.nom}`}>{c.label}{c.facultatif && <span className="doux"> (facultatif)</span>}</label>
                <Saisie champ={c} id={`${base}-${c.nom}`} choisir={(f) => { photos.current[c.nom] = f; }} />
                {c.aide && <small>{c.aide}</small>}
              </div>
            ))}
          </div>
          {pret && (
            <>
              <p className="a-relire" ref={aRelire} tabIndex={-1}>Vérifiez, puis confirmez.</p>
              <Recap lignes={pret.lignes} />
            </>
          )}
          {erreur && <p className="erreur" role="alert">{erreur}</p>}
          <div className="actions fin">
            {pret
              ? <button type="button" className="bouton" disabled={envoi} onClick={() => { setErreur(''); setPret(null); }}>Modifier</button>
              : <button type="button" className="bouton" disabled={envoi} onClick={() => setOuvert(false)}>Fermer</button>}
            <button className={`bouton ${style === 'danger' && derniere ? 'danger plein' : 'principal'}`} disabled={envoi} aria-busy={envoi}>
              {envoi ? 'Envoi…' : derniere ? valider : 'Continuer'}
            </button>
          </div>
        </form>
      </Fenetre>
    </>
  );
}
