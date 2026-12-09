'use client';

import { useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';

export function ChoisirMotDePasse() {
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  async function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('motDePasse') !== f.get('encore')) {
      setErreur('Les deux mots de passe sont différents.');
      return;
    }
    setEnvoi(true);
    const r = await envoyer('auth/mot-de-passe', 'POST', { motDePasse: f.get('motDePasse') });
    setEnvoi(false);
    if (r.erreur) setErreur(r.erreur);
    else window.location.assign('/');
  }

  return (
    <form className="formulaire" onSubmit={soumettre}>
      <div className="champ">
        <label htmlFor="motDePasse">Mot de passe</label>
        <input id="motDePasse" name="motDePasse" type="password" minLength={12} autoComplete="new-password" required />
        <small>12 caractères minimum. Une petite phrase est plus facile à retenir.</small>
      </div>
      <div className="champ">
        <label htmlFor="encore">Encore une fois</label>
        <input id="encore" name="encore" type="password" autoComplete="new-password" required />
      </div>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <button className="bouton principal" disabled={envoi}>Enregistrer</button>
    </form>
  );
}
