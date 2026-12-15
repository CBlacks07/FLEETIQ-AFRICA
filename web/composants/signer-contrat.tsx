'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { envoyer } from '@/lib/envoyer';
import { date } from '@/lib/format';
import type { ContratASigner } from '@/lib/types';
import { Icone } from './icone';
import { SmsTest } from './sms-test';

// Le cadre où l'on signe au doigt. Renvoie l'image PNG, ou null tant que rien n'est tracé
function Pad({ changer }: { changer: (image: string | null) => void }) {
  const toile = useRef<HTMLCanvasElement>(null);
  const trace = useRef(0);

  useEffect(() => {
    const c = toile.current!;
    const echelle = Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.clientWidth * echelle;
    c.height = c.clientHeight * echelle;
    const g = c.getContext('2d')!;
    g.scale(echelle, echelle);
    g.lineWidth = 2.5;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#0b2a6b';
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  function debut(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const g = e.currentTarget.getContext('2d')!;
    g.beginPath();
    g.moveTo(...point(e));
  }

  function bouger(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const g = e.currentTarget.getContext('2d')!;
    g.lineTo(...point(e));
    g.stroke();
    trace.current += 1;
  }

  // Quelques traits suffisent : un simple point ne compte pas comme une signature
  function fin(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.releasePointerCapture(e.pointerId);
    changer(trace.current > 15 ? e.currentTarget.toDataURL('image/png') : null);
  }

  function effacer() {
    const c = toile.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    trace.current = 0;
    changer(null);
  }

  return (
    <div className="pad-signature">
      <canvas ref={toile} aria-label="Cadre de signature : signez avec le doigt" onPointerDown={debut} onPointerMove={bouger} onPointerUp={fin} onPointerCancel={fin} />
      <span className="ligne-signature" aria-hidden="true">Signez ici</span>
      <button type="button" className="lien" onClick={effacer}>Effacer et recommencer</button>
    </div>
  );
}

export function SignerContrat({ contrat, telephone }: { contrat: ContratASigner; telephone: string }) {
  const router = useRouter();
  const [lu, setLu] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [codeEnvoye, setCodeEnvoye] = useState(false);
  const [code, setCode] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const pdf = `/api/signature/${contrat.id}/pdf`;

  if (contrat.signeLe) {
    return (
      <section className="bloc signature-faite">
        <span className="pastille bon"><Icone nom="valide" /></span>
        <div>
          <h2>Contrat signé sur votre téléphone</h2>
          <p className="doux">Le {date(contrat.signeLe)}. Le gestionnaire va l’activer. Venez avec votre garant pour récupérer la moto {contrat.plaque}.</p>
        </div>
        <a className="bouton" href={pdf} target="_blank" rel="noreferrer"><Icone nom="fichier" />Voir mon contrat signé</a>
      </section>
    );
  }

  async function demanderCode() {
    setEnvoi(true);
    setErreur('');
    const r = await envoyer(`signature/${contrat.id}/code`, 'POST', {});
    setEnvoi(false);
    if (r.erreur) return setErreur(r.erreur);
    setCodeEnvoye(true);
  }

  async function signer(e: React.FormEvent) {
    e.preventDefault();
    if (!image) return setErreur('Signez dans le cadre avec le doigt.');
    setEnvoi(true);
    setErreur('');
    const r = await envoyer(`signature/${contrat.id}`, 'POST', { code, lu, image });
    setEnvoi(false);
    if (r.erreur) return setErreur(r.erreur);
    router.refresh();
  }

  return (
    <form className="bloc signer-contrat" onSubmit={signer}>
      <div>
        <h2>Signer mon contrat ici</h2>
        <p className="doux petit">Contrat {contrat.numero}. Vous pouvez aussi le signer sur papier chez le gestionnaire.</p>
      </div>
      <ul className="morceaux">
        <li><span>Moto</span> <strong>{contrat.plaque}</strong></li>
        {contrat.montantHebdo && <li><span>Chaque semaine</span> <strong>{contrat.montantHebdo}</strong></li>}
        {contrat.semaines && <li><span>Durée</span> <strong>{contrat.semaines} semaines</strong></li>}
        {contrat.debut && <li><span>Début</span> <strong>{contrat.debut}</strong></li>}
      </ul>
      <a className="bouton" href={pdf} target="_blank" rel="noreferrer"><Icone nom="fichier" />Lire tout le contrat</a>
      <label className="case">
        <input type="checkbox" required checked={lu} onChange={(e) => setLu(e.target.checked)} />
        <span>J’ai lu tout le contrat, je l’ai compris et je suis d’accord.</span>
      </label>
      <Pad changer={setImage} />
      {!codeEnvoye ? (
        <button type="button" className="bouton principal grand" disabled={envoi || !lu || !image} onClick={demanderCode}>
          {envoi ? 'Un instant…' : 'Recevoir le code par SMS'}
        </button>
      ) : (
        <>
          <label>
            Code reçu par SMS
            <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          <SmsTest telephone={telephone} />
          <button className="bouton principal grand" disabled={envoi || code.length !== 6 || !image}>{envoi ? 'Un instant…' : 'Signer le contrat'}</button>
          <button type="button" className="lien" disabled={envoi} onClick={demanderCode}>Je n’ai pas reçu le code</button>
        </>
      )}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <p className="confiance"><Icone nom="cadenas" /><span>Votre signature, la date et votre numéro sont gardés avec le contrat. Ne donnez le code à personne, même au gestionnaire.</span></p>
    </form>
  );
}
