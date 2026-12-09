'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';
import { telephone as lisible } from '@/lib/format';
import { SmsTest } from './sms-test';
import { ChampSecret } from './champ-secret';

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
  // Secondes avant de pouvoir redemander un code (un par minute)
  const [attente, setAttente] = useState(0);
  const [renvoye, setRenvoye] = useState(false);
  const champCode = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (attente <= 0) return;
    const t = setTimeout(() => setAttente(attente - 1), 1000);
    return () => clearTimeout(t);
  }, [attente]);

  function changer(e: Etape) {
    setErreur('');
    setCode('');
    setRenvoye(false);
    if (e === 'code' || e === 'codeSeul') setAttente(60);
    setEtape(e);
  }

  // Code expiré ou jamais reçu : on en redemande un, sans tout recommencer
  async function renvoyer() {
    setEnvoi(true);
    setErreur('');
    const r = etape === 'codeSeul'
      ? await envoyer('auth/code', 'POST', { telephone })
      : await envoyer('connexion', 'POST', { telephone, motDePasse });
    setEnvoi(false);
    if (r.erreur) return setErreur(r.erreur);
    setCode('');
    setAttente(60);
    setRenvoye(true);
    champCode.current?.focus();
  }

  async function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnvoi(true);
    setErreur('');
    const r = etape === 'telephone'
      ? await envoyer('auth/code', 'POST', { telephone })
      : await envoyer('connexion', 'POST', { telephone, ...(etape !== 'codeSeul' && { motDePasse }), ...(attendCode && { code }) });
    setEnvoi(false);
    if (r.erreur) {
      // Rappel du blocage : sans dire si le numéro existe, on prévient avant le 5e essai
      const rappel = ' Après 5 essais ratés, le compte est bloqué 15 minutes.';
      setErreur(!r.erreur.endsWith('incorrect') ? r.erreur
        : attendCode ? `${r.erreur}. Vérifiez le dernier SMS reçu, ou demandez un nouveau code.${rappel}`
        : `${r.erreur}.${rappel}`);
      // Le mauvais code est effacé, prêt pour un nouvel essai
      if (attendCode) {
        setCode('');
        champCode.current?.focus();
      }
    } else if (etape === 'telephone') changer('codeSeul');
    else if (r.donnees?.codeEnvoye) changer('code');
    else window.location.assign(suite(r.donnees));
  }

  return (
    <form className="formulaire" onSubmit={soumettre}>
      {attendCode ? (
        <div className="champ">
          <label htmlFor="code">Code reçu par SMS</label>
          <input id="code" ref={champCode} inputMode="numeric" pattern="[0-9]{6}" title="6 chiffres" autoComplete="one-time-code" required autoFocus
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <small>
            {etape === 'code'
              ? `Le code est envoyé au ${lisible(telephone)}. Il est valable 10 minutes.`
              : `Si le ${lisible(telephone)} a un compte, le code arrive par SMS. Vous avez un mot de passe ? Choisissez « J’ai un mot de passe ».`}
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
          <ChampSecret id="mdp" autoComplete="current-password" required value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} />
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
      {attendCode && (
        <button type="button" className="bouton" disabled={envoi || attente > 0} onClick={renvoyer}>
          {attente > 0 ? `Nouveau code possible dans ${attente} s` : 'Recevoir un nouveau code'}
        </button>
      )}
      {renvoye && <p className="doux petit" role="status">Un nouveau code est parti. Seul le dernier code reçu marche.</p>}
      {etape !== 'telephone' && <button type="button" className="lien" onClick={() => changer('telephone')}>Revenir au début</button>}
    </form>
  );
}
