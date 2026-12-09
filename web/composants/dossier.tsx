'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { prevenir } from '@/lib/avis';
import { EXPERIENCES, PIECES } from '@/lib/candidature';
import { PIECES_IDENTITE } from '@/lib/format';
import { envoyer } from '@/lib/envoyer';
import { alleger } from '@/lib/photo';
import type { Candidature, Piece, TypePiece } from '@/lib/types';
import { Confirmation } from './fenetre';
import { Icone } from './icone';

function Champ({ nom, label, aide, children }: { nom: string; label: string; aide?: string; children: ReactNode }) {
  return <div className="champ"><label htmlFor={nom}>{label}</label>{children}{aide && <small>{aide}</small>}</div>;
}

// Une pièce part dès qu'elle est choisie, pour ne rien perdre si le réseau coupe
function AjoutPiece({ type, piece, changer }: { type: TypePiece; piece?: Piece; changer: (p: Piece) => void }) {
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [nom, aide] = PIECES[type];

  async function choisir(f: File) {
    setEnvoi(true);
    setErreur('');
    const r = await envoyer(`conducteur/candidature/pieces/${type}`, 'POST', { fichier: await alleger(f) });
    setEnvoi(false);
    if (r.erreur) setErreur(r.erreur);
    else changer(r.donnees);
  }

  return (
    <li className="piece">
      <label className="ajout-piece">
        {piece && !piece.pdf ? <img src={`/api/fichiers/${piece.fichier}`} alt="" /> : <Icone nom={piece ? 'fichier' : 'photo'} />}
        <input type="file" disabled={envoi} aria-label={`${piece ? 'Changer' : 'Ajouter'} : ${nom}`}
          accept={type === 'visage' ? 'image/jpeg,image/png' : 'image/jpeg,image/png,application/pdf'} {...(type === 'visage' && { capture: 'user' })}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choisir(f); }} />
      </label>
      <div>
        <strong>{nom}</strong>
        {erreur ? <span className="rouge petit" role="alert">{erreur}</span> : <span className="doux petit">{aide}</span>}
        <span className="petit" role="status">
          {envoi ? 'Envoi…' : piece ? <span className="statut bon"><Icone nom="valide" />Ajoutée</span> : <span className="statut neutre">À ajouter</span>}
        </span>
      </div>
    </li>
  );
}

// Le dossier du candidat. Il peut l'enregistrer à moitié et revenir plus tard
export function Dossier({ c }: { c: Candidature }) {
  const router = useRouter();
  const formulaire = useRef<HTMLFormElement>(null);
  const [pieces, setPieces] = useState(c.pieces);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [confirme, setConfirme] = useState(false);
  const [exact, setExact] = useState(false);
  const [garantInforme, setGarantInforme] = useState(false);
  const complement = c.statut === 'complement';

  async function enregistrer() {
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('conducteur/candidature', 'PUT', Object.fromEntries(new FormData(formulaire.current!)));
    setEnvoi(false);
    if (r.erreur) setErreur(r.erreur);
    return !r.erreur;
  }

  async function plusTard() {
    if (await enregistrer()) prevenir('Dossier enregistré');
  }

  async function verifier() {
    if (!formulaire.current!.reportValidity()) return;
    const manque = (Object.keys(PIECES) as TypePiece[]).filter((t) => !pieces.some((p) => p.type === t)).map((t) => PIECES[t][0].toLowerCase());
    if (manque.length) return setErreur(`Il manque : ${manque.join(', ')}.`);
    if (await enregistrer()) setConfirme(true);
  }

  async function partir() {
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('conducteur/candidature/envoyer', 'POST', { exact, garantInforme });
    setEnvoi(false);
    if (r.erreur) return setErreur(r.erreur);
    setConfirme(false);
    prevenir('Candidature envoyée');
    router.refresh();
  }

  return (
    <form ref={formulaire} className="pile" noValidate onSubmit={(e) => { e.preventDefault(); verifier(); }}>
      <section className="bloc">
        <h2>Vous</h2>
        <p className="doux">Exactement comme sur votre pièce d’identité. Le gestionnaire compare avec l’originale à la signature.</p>
        <Champ nom="nom" label="Nom et prénoms"><input id="nom" name="nom" required maxLength={200} defaultValue={c.nom} /></Champ>
        <Champ nom="dateNaissance" label="Date de naissance"><input id="dateNaissance" name="dateNaissance" type="date" required defaultValue={c.dateNaissance ?? ''} /></Champ>
        <Champ nom="lieuNaissance" label="Lieu de naissance"><input id="lieuNaissance" name="lieuNaissance" required maxLength={200} defaultValue={c.lieuNaissance ?? ''} /></Champ>
        <Champ nom="adresse" label="Quartier et adresse"><input id="adresse" name="adresse" required maxLength={300} defaultValue={c.adresse ?? ''} /></Champ>
        <Champ nom="experience" label="Expérience en tricycle">
          <select id="experience" name="experience" required defaultValue={c.experience ?? ''}>
            <option value="">Choisir</option>
            {Object.entries(EXPERIENCES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </Champ>
        <Champ nom="pieceType" label="Pièce d’identité">
          <select id="pieceType" name="pieceType" required defaultValue={c.pieceType ?? ''}>
            <option value="">Choisir</option>
            {Object.entries(PIECES_IDENTITE).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </Champ>
        <Champ nom="pieceIdentite" label="Numéro de la pièce d’identité"><input id="pieceIdentite" name="pieceIdentite" required maxLength={100} defaultValue={c.pieceIdentite ?? ''} /></Champ>
        <Champ nom="pieceExpire" label="Valable jusqu’au" aide="La date de fin écrite sur la pièce. Une pièce expirée est refusée.">
          <input id="pieceExpire" name="pieceExpire" type="date" required defaultValue={c.pieceExpire ?? ''} /></Champ>
        <Champ nom="permis" label="Numéro du permis (facultatif)"><input id="permis" name="permis" maxLength={100} defaultValue={c.permis ?? ''} /></Champ>
      </section>
      <section className="bloc">
        <h2>Vos numéros de paiement</h2>
        <p className="doux">Laissez vide si vous n’en avez pas encore.</p>
        <Champ nom="yas" label="Numéro YAS (facultatif)"><input id="yas" name="yas" type="tel" defaultValue={c.yas?.replace('+228', '') ?? ''} /></Champ>
        <Champ nom="flooz" label="Numéro Flooz (facultatif)"><input id="flooz" name="flooz" type="tel" defaultValue={c.flooz?.replace('+228', '') ?? ''} /></Champ>
      </section>
      <section className="bloc">
        <h2>Votre garant</h2>
        <p className="doux">Une personne de confiance qui s’engage avec vous : si vous ne payez plus, elle répond pour vous. Elle signera aussi le contrat, et le gestionnaire l’appellera.</p>
        <Champ nom="garantNom" label="Nom et prénoms du garant"><input id="garantNom" name="garantNom" required maxLength={200} defaultValue={c.garantNom ?? ''} /></Champ>
        <Champ nom="garantTelephone" label="Téléphone du garant"><input id="garantTelephone" name="garantTelephone" type="tel" required defaultValue={c.garantTelephone?.replace('+228', '') ?? ''} /></Champ>
        <Champ nom="garantLien" label="Votre lien avec le garant" aide="Par exemple : oncle, ancien patron, voisin depuis 10 ans.">
          <input id="garantLien" name="garantLien" required maxLength={200} defaultValue={c.garantLien ?? ''} /></Champ>
        <Champ nom="garantAdresse" label="Quartier du garant"><input id="garantAdresse" name="garantAdresse" required maxLength={300} defaultValue={c.garantAdresse ?? ''} /></Champ>
      </section>
      <section className="bloc">
        <h2>Vos pièces</h2>
        <p className="doux">Touchez une case pour prendre la photo. Elle est enregistrée tout de suite.</p>
        <p className="confiance"><Icone nom="cadenas" /><span>Seul le gestionnaire voit vos pièces et celles de votre garant. Elles servent à vérifier votre dossier et à préparer le contrat.</span></p>
        <ul className="pieces-liste">
          {(Object.keys(PIECES) as TypePiece[]).map((t) => (
            <AjoutPiece key={t} type={t} piece={pieces.find((p) => p.type === t)} changer={(n) => setPieces((l) => [...l.filter((p) => p.type !== t), n])} />
          ))}
        </ul>
      </section>
      <section className="bloc">
        <h2>Votre engagement</h2>
        <label className="case">
          <input type="checkbox" required checked={exact} onChange={(e) => setExact(e.target.checked)} />
          <span>Je certifie que mes informations et mes pièces sont exactes. Une fausse information entraîne le refus du dossier ou la fin du contrat.</span>
        </label>
        <label className="case">
          <input type="checkbox" required checked={garantInforme} onChange={(e) => setGarantInforme(e.target.checked)} />
          <span>Mon garant est d’accord pour s’engager avec moi et pour que je donne son nom, son numéro et sa pièce.</span>
        </label>
        <p className="confiance attention"><Icone nom="alerte" /><span><strong>Tout est gratuit.</strong> Personne ne doit vous demander d’argent pour étudier votre dossier ou réserver une moto.</span></p>
      </section>
      {erreur && !confirme && <p className="erreur" role="alert">{erreur}</p>}
      <div className="pied-dossier">
        <button className="bouton principal grand" disabled={envoi}>{envoi ? 'Un instant…' : complement ? 'Renvoyer mon dossier' : 'Envoyer ma candidature'}</button>
        <button type="button" className="bouton" disabled={envoi} onClick={plusTard}>Enregistrer et finir plus tard</button>
      </div>
      <Confirmation ouverte={confirme} fermer={() => { setErreur(''); setConfirme(false); }} titre={complement ? 'Renvoyer votre dossier ?' : 'Envoyer votre candidature ?'}
        texte="Après l’envoi, vous ne pourrez plus rien changer, sauf si le gestionnaire vous le demande."
        valider="Envoyer" confirmer={partir} envoi={envoi} erreur={erreur} />
    </form>
  );
}
