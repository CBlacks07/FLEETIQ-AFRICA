'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { prevenir } from '@/lib/avis';
import { envoyer } from '@/lib/envoyer';
import { Icone } from './icone';

interface Props {
  texte: string;
  champs: { cle: string; label: string }[];
  conducteurs?: { id: string; nom: string }[];
}

// Le texte du contrat, avec les champs remplis tout seuls à la génération
export function EditeurContrat({ texte: depart, champs, conducteurs = [] }: Props) {
  const router = useRouter();
  const zone = useRef<HTMLTextAreaElement>(null);
  const [texte, setTexte] = useState(depart);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [pour, setPour] = useState('');
  const change = texte.trim() !== depart.trim();

  // Le champ arrive là où se trouve le curseur
  function inserer(cle: string) {
    const z = zone.current!;
    const debut = z.selectionStart;
    const suite = `${texte.slice(0, debut)}{${cle}}${texte.slice(z.selectionEnd)}`;
    setTexte(suite);
    requestAnimationFrame(() => {
      z.focus();
      z.selectionStart = z.selectionEnd = debut + cle.length + 2;
    });
  }

  async function apercu() {
    setErreur('');
    // La fenêtre s'ouvre tout de suite, sinon le navigateur la bloque
    const fenetre = window.open('', '_blank');
    try {
      const r = await fetch('/api/modele-contrat/apercu', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texte, ...(pour && { conducteur: pour }) }) });
      if (!r.ok) {
        fenetre?.close();
        const e = await r.json().catch(() => null);
        setErreur(e?.erreurs?.[0]?.message ?? e?.message ?? 'Aperçu impossible. Réessayez.');
        return;
      }
      const lien = URL.createObjectURL(await r.blob());
      if (fenetre) fenetre.location.href = lien;
      else window.location.href = lien;
    } catch {
      fenetre?.close();
      setErreur('Pas de connexion. Vérifiez le réseau puis réessayez.');
    }
  }

  async function enregistrer() {
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('modele-contrat', 'PUT', { texte });
    setEnvoi(false);
    if (r.erreur) return setErreur(r.erreur);
    prevenir(`Version ${r.donnees.version} enregistrée`);
    router.refresh();
  }

  return (
    <div className="editeur-contrat">
      <div className="formulaire">
        <div className="champ">
          <label htmlFor="modele">Texte du contrat</label>
          <textarea id="modele" ref={zone} value={texte} onChange={(e) => setTexte(e.target.value)} spellCheck maxLength={30_000} />
          <small>
            Une ligne qui commence par <code>#</code> est le titre, par <code>##</code> un article, par <code>-</code> une liste.
            Laissez une ligne vide entre deux paragraphes. Les signatures du gestionnaire, du conducteur et du garant sont ajoutées à la fin.
          </small>
        </div>
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <div className="champ">
          <label htmlFor="apercu-pour">Aperçu avec</label>
          <select id="apercu-pour" value={pour} onChange={(e) => setPour(e.target.value)}>
            <option value="">Un conducteur d’exemple</option>
            {conducteurs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>
          <small>Votre nom est toujours le vrai. Choisissez un conducteur pour voir son nom et celui de son garant. Ce qui manque dans son dossier reste en pointillés, à remplir à la main.</small>
        </div>
        <div className="actions">
          <button type="button" className="bouton" onClick={apercu}><Icone nom="fichier" />Voir l’aperçu</button>
          <button type="button" className="bouton principal" disabled={!change || envoi} onClick={enregistrer}>
            {envoi ? 'Envoi…' : 'Enregistrer une nouvelle version'}
          </button>
          {change && <button type="button" className="lien" onClick={() => { setTexte(depart); setErreur(''); }}>Annuler mes changements</button>}
        </div>
      </div>
      <aside className="champs-contrat">
        <h2>Champs remplis tout seuls</h2>
        <p className="doux petit">Cliquez pour l’ajouter à l’endroit du curseur.</p>
        <ul>
          {champs.map((c) => (
            <li key={c.cle}><button type="button" onClick={() => inserer(c.cle)}><span>{c.label}</span><code>{`{${c.cle}}`}</code></button></li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
