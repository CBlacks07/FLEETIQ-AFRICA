'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { prevenir } from '@/lib/avis';
import { creerEmpreinte, empreintePossible, erreurEmpreinte } from '@/lib/empreinte';
import { envoyer } from '@/lib/envoyer';
import { Icone } from './icone';

// Empreinte (si le téléphone sait faire) ou code de 4 à 6 chiffres
export function ChoisirDeverrouillage({ suite, gestionnaire }: { suite: string; gestionnaire: boolean }) {
  const [possible, setPossible] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [encore, setEncore] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  useEffect(() => { empreintePossible().then(setPossible); }, []);

  function fini(message: string) {
    prevenir(message);
    window.location.assign(suite);
  }

  async function empreinte() {
    setEnvoi(true);
    setErreur('');
    const d = await envoyer('auth/appareil/empreinte/defi', 'POST', {});
    if (d.erreur) {
      setEnvoi(false);
      return setErreur(d.erreur);
    }
    try {
      const r = await envoyer('auth/appareil/empreinte', 'POST', await creerEmpreinte(d.donnees));
      if (r.erreur) throw new Error(r.erreur);
      fini('Empreinte enregistrée');
    } catch (e) {
      setEnvoi(false);
      setErreur(e instanceof Error && e.message !== 'getPublicKey' && !(e instanceof DOMException) ? e.message : erreurEmpreinte(e));
    }
  }

  async function choisirCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (code !== encore) return setErreur('Les deux codes ne sont pas pareils.');
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('auth/appareil/code', 'POST', { code });
    if (r.erreur) {
      setEnvoi(false);
      return setErreur(r.erreur);
    }
    fini('Code secret enregistré');
  }

  return (
    <div className="formulaire">
      {possible && (
        <section className="choix-ouverture">
          <h2><Icone nom="cadenas" />Avec mon empreinte</h2>
          <p className="doux">Le plus simple : posez le doigt, ou montrez votre visage. Votre empreinte reste dans le téléphone, Fleetiq Africa ne la voit jamais.</p>
          <button type="button" className="bouton principal" disabled={envoi} onClick={empreinte}>{envoi ? 'Un instant…' : 'Utiliser mon empreinte'}</button>
        </section>
      )}
      <form className="choix-ouverture" onSubmit={choisirCode}>
        <h2><Icone nom="cadenas" />{possible ? 'Ou avec un code secret' : 'Avec un code secret'}</h2>
        <p className="doux">4 à 6 chiffres, faciles à retenir pour vous seul. Évitez 1234, votre date de naissance ou votre numéro.</p>
        <div className="champ">
          <label htmlFor="code1">Mon code</label>
          <input id="code1" type="password" inputMode="numeric" pattern="[0-9]{4,6}" title="4 à 6 chiffres" autoComplete="new-password" required
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <div className="champ">
          <label htmlFor="code2">Le même code, encore</label>
          <input id="code2" type="password" inputMode="numeric" pattern="[0-9]{4,6}" title="4 à 6 chiffres" autoComplete="new-password" required
            value={encore} onChange={(e) => setEncore(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <button className={`bouton ${possible ? '' : 'principal'}`} disabled={envoi}>{envoi ? 'Un instant…' : 'Enregistrer mon code'}</button>
      </form>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <p className="confiance"><Icone nom="cadenas" />
        <span>Ne donnez votre code à personne, même pas au gestionnaire.{gestionnaire ? ' Votre mot de passe restera demandé à chaque ouverture.' : ''} Un code SMS sera redemandé après 60 jours sans venir ou 5 essais ratés.</span></p>
      <a className="lien" href={suite}>Plus tard (un code SMS sera demandé à la prochaine connexion)</a>
    </div>
  );
}
