'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';
import { suite } from './connexion';
import { Icone } from './icone';
import { SmsTest } from './sms-test';

export function FormulaireInscription() {
  const [nom, setNom] = useState('');
  const [telephone, setTelephone] = useState('');
  const [accepte, setAccepte] = useState(false);
  const [honnete, setHonnete] = useState(false);
  const [code, setCode] = useState('');
  const [attendCode, setAttendCode] = useState(false);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  async function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnvoi(true);
    setErreur('');
    const r = attendCode
      ? await envoyer('inscription', 'POST', { nom, telephone, code, consentement: accepte })
      : await envoyer('auth/inscription/code', 'POST', { telephone });
    if (r.erreur) setErreur(r.erreur);
    else if (attendCode) return window.location.assign(suite(r.donnees));
    else setAttendCode(true);
    setEnvoi(false);
  }

  if (attendCode) {
    return (
      <form className="formulaire" onSubmit={soumettre}>
        <div className="champ">
          <label htmlFor="code">Code reçu par SMS</label>
          <input id="code" inputMode="numeric" pattern="[0-9]{6}" title="6 chiffres" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
          <small>Envoyé au {telephone}, valable 10 minutes. Si ce numéro a déjà un compte, le SMS vous le dit.</small>
        </div>
        <SmsTest telephone={telephone} />
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <button className="bouton principal" disabled={envoi}>{envoi ? 'Un instant…' : 'Créer mon compte'}</button>
        <button type="button" className="lien" onClick={() => { setErreur(''); setCode(''); setAttendCode(false); }}>Changer de numéro</button>
      </form>
    );
  }
  return (
    <form className="formulaire" onSubmit={soumettre}>
      <div className="champ">
        <label htmlFor="nom">Nom et prénoms</label>
        <input id="nom" autoComplete="name" required maxLength={200} pattern="\s*\S+(\s+\S+)+\s*" title="Votre nom et vos prénoms, comme sur la pièce" value={nom} onChange={(e) => setNom(e.target.value)} />
        <small>Nom et prénoms exactement comme sur votre pièce d’identité.</small>
      </div>
      <div className="champ">
        <label htmlFor="telephone">Numéro de téléphone</label>
        <input id="telephone" type="tel" autoComplete="tel-national" required value={telephone} onChange={(e) => setTelephone(e.target.value)} />
        <small>Un numéro à votre nom, que vous gardez. Il servira à vous connecter et à recevoir les SMS.</small>
      </div>
      <section className="conditions">
        <h2><Icone nom="cadenas" />Vos informations sont protégées</h2>
        <ul>
          <li>Votre inscription est une demande. Le gestionnaire peut l’accepter ou la refuser.</li>
          <li>Nous gardons vos informations, vos pièces et celles de votre garant pour étudier votre dossier et préparer le contrat.</li>
          <li>Seul le gestionnaire voit vos pièces. Si vous recevez une moto, son propriétaire verra votre nom et votre téléphone.</li>
          <li>Votre garant doit être d’accord pour que vous donniez son nom, son numéro et sa pièce d’identité.</li>
          <li>Vous pouvez demander au gestionnaire de consulter, corriger ou supprimer vos informations.</li>
        </ul>
      </section>
      <label className="case">
        <input type="checkbox" required checked={accepte} onChange={(e) => setAccepte(e.target.checked)} />
        <span>J’accepte ces conditions et l’utilisation de mes informations pour ma candidature.</span>
      </label>
      <label className="case">
        <input type="checkbox" required checked={honnete} onChange={(e) => setHonnete(e.target.checked)} />
        <span>Je donnerai des informations exactes. Je sais qu’une fausse information entraîne le refus du dossier ou la fin du contrat.</span>
      </label>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <button className="bouton principal" disabled={envoi}>{envoi ? 'Un instant…' : 'Recevoir un code'}</button>
      <p>Déjà inscrit ? <Link href="/connexion">Se connecter</Link></p>
    </form>
  );
}
