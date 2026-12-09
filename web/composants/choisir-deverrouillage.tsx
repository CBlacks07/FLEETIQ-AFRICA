'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { prevenir } from '@/lib/avis';
import { creerEmpreinte, empreintePossible, erreurEmpreinte } from '@/lib/empreinte';
import { envoyer } from '@/lib/envoyer';
import { Icone } from './icone';
import { ChampSecret } from './champ-secret';

// Les mêmes règles que le serveur : on prévient avant d'envoyer
const tropFacile = (c: string) => /^(\d)\1+$/.test(c) || '01234567890'.includes(c) || '09876543210'.includes(c);

// Empreinte (si le téléphone sait faire) ou code de 4 à 6 chiffres
export function ChoisirDeverrouillage({ suite, gestionnaire }: { suite: string; gestionnaire: boolean }) {
  const [possible, setPossible] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [encore, setEncore] = useState('');
  const [erreur, setErreur] = useState('');
  const [erreurCode, setErreurCode] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const premier = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);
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
    setErreur('');
    if (code.length < 4) {
      setErreurCode('Le code doit avoir au moins 4 chiffres.');
      return premier.current?.focus();
    }
    if (tropFacile(code)) {
      // On recommence tout : le premier code n'est pas bon
      setEncore('');
      setErreurCode('Code trop facile à deviner. Évitez 1234, 0000 ou 1111.');
      return premier.current?.select();
    }
    if (code !== encore) {
      // Le premier code est gardé : il suffit de retaper le second
      setEncore('');
      setErreurCode('Les deux codes ne sont pas pareils. Tapez à nouveau le même code dans le second champ.');
      return second.current?.focus();
    }
    setErreurCode('');
    setEnvoi(true);
    const r = await envoyer('auth/appareil/code', 'POST', { code });
    if (r.erreur) {
      setEnvoi(false);
      setEncore('');
      setErreurCode(r.erreur);
      return premier.current?.select();
    }
    fini('Code secret enregistré');
  }

  // Dès que le second code est aussi long que le premier, on dit s'ils sont pareils
  const differents = encore.length >= code.length && code.length >= 4 && encore !== code;
  const pareils = code.length >= 4 && encore === code;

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
          <ChampSecret id="code1" ref={premier} inputMode="numeric" pattern="[0-9]{4,6}" title="4 à 6 chiffres" autoComplete="new-password" required
            aria-describedby={erreurCode ? 'erreur-code' : undefined}
            value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setEncore(''); setErreurCode(''); }} />
        </div>
        <div className="champ">
          <label htmlFor="code2">Le même code, encore</label>
          <ChampSecret id="code2" ref={second} inputMode="numeric" pattern="[0-9]{4,6}" title="4 à 6 chiffres" autoComplete="new-password" required
            aria-invalid={differents || undefined} aria-describedby={erreurCode ? 'erreur-code' : differents ? 'code-different' : undefined}
            value={encore} onChange={(e) => { setEncore(e.target.value.replace(/\D/g, '').slice(0, 6)); setErreurCode(''); }} />
          {differents && !erreurCode && <small id="code-different" className="rouge">Pas pareil que le premier code.</small>}
          {pareils && <small className="vert">Les deux codes sont pareils.</small>}
        </div>
        {erreurCode && <p className="erreur" id="erreur-code" role="alert">{erreurCode}</p>}
        <button className={`bouton ${possible ? '' : 'principal'}`} disabled={envoi}>{envoi ? 'Un instant…' : 'Enregistrer mon code'}</button>
      </form>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <p className="confiance"><Icone nom="cadenas" />
        <span>{gestionnaire ? 'Ne donnez votre code à personne. Votre mot de passe restera demandé à chaque ouverture.' : 'Ne donnez votre code à personne, même pas au gestionnaire.'} Un code SMS sera redemandé après 60 jours sans venir ou 5 essais ratés.</span></p>
      <a className="lien" href={suite}>Plus tard (un code SMS sera demandé à la prochaine connexion)</a>
    </div>
  );
}
