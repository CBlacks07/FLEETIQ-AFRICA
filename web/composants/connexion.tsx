'use client';

import { useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';
import { SmsTest } from './sms-test';

// telephone puis codeSeul : les conducteurs, et le gestionnaire la première fois
// motDePasse puis code : le gestionnaire ensuite
type Etape = 'telephone' | 'codeSeul' | 'motDePasse' | 'code';

// Première fois sur ce téléphone : on propose l'empreinte ou un code avant d'entrer
export const suite = (d: { accueil: string; choisir?: boolean }) => (d.choisir ? `/securite?suite=${encodeURIComponent(d.accueil)}` : d.accueil);

export function FormulaireConnexion() {
  const [telephone, setTelephone] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [code, setCode] = useState('');
  const [etape, setEtape] = useState<Etape>('telephone');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const attendCode = etape === 'code' || etape === 'codeSeul';

  function changer(e: Etape) {
    setErreur('');
    setCode('');
    setEtape(e);
  }

  async function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnvoi(true);
    setErreur('');
    const r = etape === 'telephone'
      ? await envoyer('auth/code', 'POST', { telephone })
      : await envoyer('connexion', 'POST', { telephone, ...(etape !== 'codeSeul' && { motDePasse }), ...(attendCode && { code }) });
    setEnvoi(false);
    if (r.erreur) setErreur(r.erreur);
    else if (etape === 'telephone') changer('codeSeul');
    else if (r.donnees?.codeEnvoye) changer('code');
    else window.location.assign(suite(r.donnees));
  }

  return (
    <form className="formulaire" onSubmit={soumettre}>
      {attendCode ? (
        <div className="champ">
          <label htmlFor="code">Code reçu par SMS</label>
          <input id="code" inputMode="numeric" pattern="[0-9]{6}" title="6 chiffres" autoComplete="one-time-code" required autoFocus
            value={code} onChange={(e) => setCode(e.target.value)} />
          <small>
            {etape === 'code'
              ? `Le code est envoyé au ${telephone}. Il est valable 10 minutes.`
              : `Si le ${telephone} se connecte par SMS, le code arrive. Le gestionnaire doit d’abord donner son mot de passe.`}
          </small>
        </div>
      ) : (
        <div className="champ">
          <label htmlFor="telephone">Numéro de téléphone</label>
          <input id="telephone" type="tel" autoComplete="username" required value={telephone} onChange={(e) => setTelephone(e.target.value)} />
        </div>
      )}
      {etape === 'motDePasse' && (
        <div className="champ">
          <label htmlFor="mdp">Mot de passe</label>
          <input id="mdp" type="password" autoComplete="current-password" required value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} />
        </div>
      )}
      {attendCode && <SmsTest telephone={telephone} />}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <button className="bouton principal" disabled={envoi}>
        {envoi ? 'Un instant…' : etape === 'motDePasse' ? 'Continuer' : etape === 'telephone' ? 'Recevoir un code' : 'Se connecter'}
      </button>
      {(etape === 'telephone' || etape === 'codeSeul') && (
        <button type="button" className="bouton" disabled={envoi} onClick={() => changer('motDePasse')}>J’ai un mot de passe</button>
      )}
      {etape !== 'telephone' && <button type="button" className="lien" onClick={() => changer('telephone')}>Revenir au début</button>}
    </form>
  );
}
