'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { prevenir } from '@/lib/avis';
import { envoyer } from '@/lib/envoyer';
import { dateHeure } from '@/lib/format';
import type { ModeleMessage } from '@/lib/types';

// Les lettres qu'un SMS simple sait écrire. Toute autre lettre (ê, ç, ô…) fait passer le SMS à 70 caractères
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_DOUBLE = '^{}\\[~]|€';

function compter(texte: string) {
  const speciales = [...new Set([...texte].filter((c) => !GSM.includes(c) && !GSM_DOUBLE.includes(c)))];
  if (speciales.length) return { caracteres: texte.length, sms: texte.length <= 70 ? 1 : Math.ceil(texte.length / 67), speciales };
  const n = [...texte].reduce((t, c) => t + (GSM_DOUBLE.includes(c) ? 2 : 1), 0);
  return { caracteres: n, sms: n <= 160 ? 1 : Math.ceil(n / 153), speciales };
}

// Même règle que le serveur : une valeur vide efface aussi ses parenthèses
function remplir(texte: string, m: ModeleMessage) {
  const valeurs = Object.fromEntries(m.variables.map((v) => [v.nom, v.exemple]));
  return texte.replace(/\{(\w+)\}/g, (tout, nom: string) => valeurs[nom] ?? tout).replace(/ ?\(\s*\)/g, '').replace(/ {2,}/g, ' ').trim();
}

// Les erreurs vues tout de suite, avant même d'enregistrer
function verifier(texte: string, m: ModeleMessage): string | null {
  const connues = new Set(m.variables.map((v) => v.nom));
  const inconnue = [...texte.matchAll(/\{([^}]*)\}/g)].map((x) => x[1]!).find((n) => !connues.has(n));
  if (inconnue !== undefined) return `{${inconnue}} n’existe pas : utilisez seulement les mots proposés.`;
  if (/[{}]/.test(texte.replace(/\{\w+\}/g, ''))) return 'Une accolade est seule : chaque { doit avoir son }.';
  const manquante = m.variables.find((v) => v.obligatoire && !texte.includes(`{${v.nom}}`));
  if (manquante) return `Gardez {${manquante.nom}} : sans ${manquante.sens.toLowerCase()}, le message ne sert plus à rien.`;
  if (texte.trim().length < 10) return 'Le message est trop court.';
  return null;
}

// Les montants ne se coupent pas en fin de ligne
const insecable = (t: string) => t.replace(/(\d) (?=\d{3}\b)/g, '$1 ').replace(/ F\b/g, ' F');

export function ModeleSms({ m }: { m: ModeleMessage }) {
  const router = useRouter();
  const id = useId();
  const zone = useRef<HTMLTextAreaElement>(null);
  const [edition, setEdition] = useState(false);
  const [texte, setTexte] = useState(m.texte);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const probleme = verifier(texte, m);
  const apercu = remplir(texte, m);
  // Une faute s'affiche dès qu'on commence à écrire, pas sur le texte tel qu'il était
  const alerte = erreur ?? (probleme && texte !== m.texte ? probleme : null);
  const taille = compter(apercu.replace(/[’‘]/g, "'"));

  function inserer(nom: string) {
    const z = zone.current!;
    const debut = z.selectionStart, fin = z.selectionEnd;
    const ajout = `{${nom}}`;
    setTexte(texte.slice(0, debut) + ajout + texte.slice(fin));
    requestAnimationFrame(() => { z.focus(); z.setSelectionRange(debut + ajout.length, debut + ajout.length); });
  }

  async function enregistrer() {
    if (probleme) { setErreur(probleme); zone.current?.focus(); return; }
    setEnvoi(true);
    const r = await envoyer(`modeles-messages/${m.cle}`, 'PUT', { texte });
    setEnvoi(false);
    if (r.erreur) { setErreur(r.erreur); return; }
    setEdition(false); setErreur(null);
    prevenir('Message enregistré');
    router.refresh();
  }

  function annuler() { setTexte(m.texte); setErreur(null); setEdition(false); }

  return (
    <article className="modele" aria-labelledby={`${id}-nom`}>
      <div className="modele-tete">
        <div>
          <h3 id={`${id}-nom`}>{m.nom}</h3>
          <p className="doux">{m.quand}</p>
        </div>
        {m.modifie
          ? <span className="statut neutre petit" title={`Modifié par ${m.modifie.par} le ${dateHeure(m.modifie.le)}`}>Modifié</span>
          : null}
        {!edition && <button type="button" className="bouton" onClick={() => setEdition(true)}>Modifier</button>}
      </div>

      {edition ? (
        <div className="modele-edition">
          <div className="champ">
            <label htmlFor={`${id}-texte`}>Texte du message</label>
            <textarea id={`${id}-texte`} ref={zone} value={texte} rows={4} maxLength={480} aria-invalid={!!erreur} aria-describedby={`${id}-aide ${id}-erreur`}
              onChange={(e) => { setTexte(e.target.value); setErreur(null); }} />
            <small id={`${id}-aide`}>Les mots entre accolades sont remplacés au moment de l’envoi. Touchez-en un pour l’ajouter là où se trouve le curseur.</small>
          </div>
          <ul className="modele-mots" aria-label="Mots à insérer">
            {m.variables.map((v) => (
              <li key={v.nom}>
                <button type="button" onClick={() => inserer(v.nom)}><code>{`{${v.nom}}`}</code></button>
                <span>{v.sens}{v.obligatoire && <strong> (à garder)</strong>}</span>
              </li>
            ))}
          </ul>
          <div className="modele-apercu">
            <span className="doux">Ce que recevra la personne, avec des exemples :</span>
            <p className="apercu-sms">{insecable(apercu)}</p>
            <span className={`doux ${taille.sms > 1 ? 'attention' : ''}`} aria-live="polite">
              {taille.caracteres} caractères, {taille.sms} SMS{taille.sms > 1 && ' : le message arrivera en plusieurs morceaux, chacun payé'}
              {taille.speciales.length > 0 && `. Les caractères ${taille.speciales.slice(0, 4).join(' ')} réduisent un SMS à 70 caractères`}
            </span>
          </div>
          {alerte && <p id={`${id}-erreur`} className="erreur" role="alert">{alerte}</p>}
          <div className="actions">
            <button type="button" className="bouton principal" disabled={envoi} onClick={enregistrer}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</button>
            <button type="button" className="bouton" onClick={annuler}>Annuler</button>
            {texte !== m.defaut && (
              <button type="button" className="lien pousse" onClick={() => { setTexte(m.defaut); setErreur(null); }}>Reprendre le texte de départ</button>
            )}
          </div>
        </div>
      ) : (
        <p className="apercu-sms">{insecable(remplir(m.texte, m))}</p>
      )}
    </article>
  );
}
