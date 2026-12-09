'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { prenom } from '@/lib/format';
import { envoyer } from '@/lib/envoyer';
import { erreurEmpreinte, prouverEmpreinte } from '@/lib/empreinte';
import { FormulaireConnexion } from './connexion';
import { Icone } from './icone';
import { ChampSecret } from './champ-secret';

interface Connu {
  nom: string; code: boolean; empreinte: boolean; empreinteId: string | null; defi: string | null; rpId: string | null; motDePasse: boolean;
}

// La page de connexion : un téléphone déjà connu s'ouvre avec l'empreinte ou le code, sinon code SMS
export function EntreeConnexion({ inviter }: { inviter: ReactNode }) {
  const [connu, setConnu] = useState<Connu | null | undefined>(undefined);
  const [avertir, setAvertir] = useState('');

  const lire = useCallback(async () => {
    const r = await fetch('/api/deverrouiller', { cache: 'no-store' }).then((x) => x.json()).catch(() => ({ connu: false }));
    setConnu(r.connu ? r : null);
    return r.connu ? (r as Connu) : null;
  }, []);
  useEffect(() => { lire(); }, [lire]);

  if (connu === undefined) return <p className="doux" role="status">Un instant…</p>;
  if (connu === null) {
    return (
      <>
        <div><h1>Connexion</h1><p>Utilisez le numéro donné au gestionnaire.</p></div>
        {avertir && <p className="confiance attention"><Icone nom="cadenas" /><span>{avertir}</span></p>}
        <FormulaireConnexion />
        {inviter}
      </>
    );
  }
  return (
    <Deverrouiller c={connu} relire={lire} autreCompte={() => setConnu(null)}
      smsRequis={(message) => { setAvertir(message); setConnu(null); }} />
  );
}

function Deverrouiller({ c, relire, autreCompte, smsRequis }: { c: Connu; relire: () => Promise<Connu | null>; autreCompte: () => void; smsRequis: (m: string) => void }) {
  const [code, setCode] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const champCode = useRef<HTMLInputElement>(null);

  async function ouvrir(preuve: Record<string, unknown>) {
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('deverrouiller', 'POST', { ...preuve, ...(c.motDePasse && { motDePasse }) });
    if (!r.erreur) return window.location.assign(r.donnees.accueil);
    setEnvoi(false);
    // Plus de confiance (60 jours, trop d'essais) : retour au code SMS
    const encore = await relire();
    if (!encore) return smsRequis(r.erreur);
    setErreur(r.erreur);
    // Le mauvais code est effacé, prêt pour un nouvel essai
    if (preuve.code !== undefined) {
      setCode('');
      champCode.current?.focus();
    }
  }

  async function empreinte() {
    if (c.motDePasse && !motDePasse) return setErreur('Donnez d’abord votre mot de passe.');
    setErreur('');
    try {
      const frais = (await relire()) ?? c;
      ouvrir({ empreinte: await prouverEmpreinte({ defi: frais.defi!, rpId: frais.rpId!, empreinteId: frais.empreinteId! }) });
    } catch (e) {
      setErreur(erreurEmpreinte(e));
    }
  }

  function parCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    ouvrir({ code });
  }

  return (
    <>
      <div><h1>Connexion</h1><p>Bon retour, {prenom(c.nom)}. Ce téléphone est reconnu : pas besoin de code SMS.</p></div>
      <form className="formulaire" onSubmit={parCode}>
        {c.motDePasse && (
          <div className="champ">
            <label htmlFor="mdp">Mot de passe</label>
            <ChampSecret id="mdp" autoComplete="current-password" required value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} />
          </div>
        )}
        {c.empreinte && (
          <button type="button" className="bouton principal empreinte" disabled={envoi} onClick={empreinte}>
            <Icone nom="cadenas" />{envoi ? 'Un instant…' : 'Ouvrir avec mon empreinte'}
          </button>
        )}
        {c.code && (
          <>
            {c.empreinte && <p className="separateur"><span>ou</span></p>}
            <div className="champ">
              <label htmlFor="code-perso">Mon code secret</label>
              <ChampSecret id="code-perso" ref={champCode} inputMode="numeric" pattern="[0-9]{4,6}" title="4 à 6 chiffres" autoComplete="off" required
                autoFocus={!c.empreinte && !c.motDePasse} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              <small>Les 4 à 6 chiffres choisis sur ce téléphone.</small>
            </div>
            <button className={`bouton ${c.empreinte ? '' : 'principal'}`} disabled={envoi}>{envoi ? 'Un instant…' : 'Ouvrir avec mon code'}</button>
          </>
        )}
        {erreur && <p className="erreur" role="alert">{erreur}</p>}
        <p className="confiance"><Icone nom="cadenas" /><span>Après 5 essais ratés, ou 60 jours sans venir, un code SMS sera demandé pour votre sécurité.</span></p>
        <button type="button" className="lien" onClick={autreCompte}>Ce n’est pas vous ? Se connecter avec un autre numéro</button>
      </form>
    </>
  );
}
