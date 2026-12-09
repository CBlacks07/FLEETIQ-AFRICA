'use client';

import { useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';
import { ChampSecret } from './champ-secret';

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
        <ChampSecret id="motDePasse" name="motDePasse" minLength={8} autoComplete="new-password" required />
        <small>8 caractères minimum, sans votre nom, votre numéro ni le nom du site. Une petite phrase est plus facile à retenir.</small>
      </div>
      <div className="champ">
        <label htmlFor="encore">Encore une fois</label>
        <ChampSecret id="encore" name="encore" autoComplete="new-password" required />
      </div>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <button className="bouton principal" disabled={envoi}>Enregistrer</button>
    </form>
  );
}
