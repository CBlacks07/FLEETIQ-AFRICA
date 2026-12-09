'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';
import { fcfa, MODES, telephone } from '@/lib/format';
import { Confirmation } from './fenetre';
import { lireMontant } from './montant';

type Operateur = 'yas' | 'flooz';
interface Props {
  du: number; prochain: number; semaine: number; maximum: number; numeros: Record<Operateur, string>; mode: Operateur;
  detail: [string, number][];
}

const local = (numero: string) => numero.replace(/^[+]228/, '');

export function Payer({ du, prochain, semaine, maximum, numeros, mode: depart, detail }: Props) {
  const router = useRouter();
  const base = Math.min(du || prochain || semaine, maximum);
  const [saisie, setSaisie] = useState(String(base));
  const [mode, setMode] = useState<Operateur>(depart);
  const [autre, setAutre] = useState(false);
  const [changerNumero, setChangerNumero] = useState(false);
  const [numero, setNumero] = useState({ yas: local(numeros.yas), flooz: local(numeros.flooz) });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [aConfirmer, setAConfirmer] = useState(false);
  // Même demande renvoyée = même id, pour ne pas payer deux fois
  const demande = useRef({ id: '', contenu: '' });

  const montant = lireMontant(saisie);
  // Ce qui est dû, puis une, deux ou trois semaines d'avance en plus
  const choix = [...new Set([0, 1, 2, 3].map((n) => Math.min(base + n * semaine, maximum)))];
  const noms = choix.map((_, i) => i === 0 ? (du ? 'Ce qui est dû' : '1 semaine') : `+${i} sem.`);
  let effet = '';
  if (montant > maximum) effet = `Il reste ${fcfa(maximum)} à payer, pas plus.`;
  else if (montant > 0 && montant < du) effet = `Il restera ${fcfa(du - montant)} à payer.`;
  else if (montant > du && du > 0) effet = `Vous serez à jour, avec ${fcfa(montant - du)} d’avance.`;
  else if (montant > 0 && montant === du) effet = 'Vous serez à jour.';
  else if (montant > 0 && du === 0) effet = 'Tout compte comme avance sur les prochaines semaines.';
  const bon = montant >= du && montant <= maximum;

  function soumettre(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErreur('');
    setAConfirmer(true);
  }

  async function payer() {
    const corps = { montant, mode, numero: numero[mode] };
    const contenu = JSON.stringify(corps);
    if (demande.current.contenu !== contenu) demande.current = { id: crypto.randomUUID(), contenu };
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('paiements/mobile', 'POST', { id: demande.current.id, ...corps });
    if (!r.erreur) {
      router.replace(`/conducteur/paiements/${demande.current.id}`);
      return;
    }
    setErreur(r.erreur);
    setEnvoi(false);
  }

  return (
    <form className="payer" onSubmit={soumettre}>
      <fieldset className="bascule-operateur">
        <legend className="cache">Payer avec</legend>
        {(['yas', 'flooz'] as const).map((m) => (
          <label key={m}><input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />{MODES[m]}</label>
        ))}
      </fieldset>
      <div className="montant-choisi">
        <span className="doux">Montant</span>
        <p aria-live="polite">{fcfa(montant)}</p>
        <small className={bon ? 'vert' : montant > maximum ? 'rouge' : 'doux'} aria-live="polite">{effet}</small>
      </div>
      <div className="segments" role="group" aria-label="Montant rapide">
        {choix.map((m, i) => (
          <button key={m} type="button" aria-pressed={!autre && m === montant} onClick={() => { setAutre(false); setSaisie(String(m)); }}>
            <strong>{fcfa(m).replace(/\s?F$/, '')}</strong><span>{noms[i]}</span>
          </button>
        ))}
      </div>
      {autre ? (
        <div className="champ">
          <label htmlFor="montant">Autre montant (FCFA)</label>
          <input id="montant" className="gros" inputMode="numeric" autoComplete="off" required autoFocus value={saisie} onChange={(e) => setSaisie(e.target.value)} />
        </div>
      ) : <button type="button" className="lien" onClick={() => setAutre(true)}>Autre montant</button>}
      <dl className="detail recap">
        {detail.filter(([, v]) => v > 0).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{fcfa(v)}</dd></div>)}
        <div>
          <dt>{changerNumero ? <label htmlFor="numero">Numéro {MODES[mode]}</label> : 'Depuis le numéro'}</dt>
          <dd>
            {changerNumero
              ? <input id="numero" type="tel" autoComplete="tel" required autoFocus value={numero[mode]} onChange={(e) => setNumero({ ...numero, [mode]: e.target.value })} />
              : <>{telephone(numero[mode])} <button type="button" className="lien" onClick={() => setChangerNumero(true)}>Changer</button></>}
          </dd>
        </div>
      </dl>
      <div className="pied-payer">
        <button className="bouton principal grand" disabled={montant <= 0 || montant > maximum}>Payer {fcfa(montant)}</button>
        <p className="doux petit">Sans frais. {MODES[mode]} vous demandera votre code secret. Ne le donnez à personne.</p>
      </div>
      <Confirmation ouverte={aConfirmer} fermer={() => setAConfirmer(false)} titre={`Payer ${fcfa(montant)} ?`} valider="Oui, payer" envoi={envoi} erreur={erreur} confirmer={payer}
        lignes={[['Montant', fcfa(montant)], ['Payer avec', MODES[mode]], ['Numéro', telephone(numero[mode])]]} texte={`${MODES[mode]} va vous demander votre code secret sur ce numéro.`} />
    </form>
  );
}
