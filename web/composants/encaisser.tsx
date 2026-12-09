'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { envoyer } from '@/lib/envoyer';
import { dateHeure, fcfa } from '@/lib/format';
import { alleger } from '@/lib/photo';
import type { Encaissement, Paiement } from '@/lib/types';
import { Confirmation } from './fenetre';
import { lireMontant, Montant } from './montant';

export function Encaisser({ e }: { e: Encaissement }) {
  const router = useRouter();
  const base = Math.min(e.montantDu || e.montantHebdo, e.maximum);
  const [saisie, setSaisie] = useState(String(base));
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [pret, setPret] = useState<{ date?: string; photo?: File } | null>(null);
  const [fait, setFait] = useState<{ montant: number; recu: Paiement['recu']; montantDu: number } | null>(null);
  // Même demande renvoyée = même id, pour ne pas encaisser deux fois
  const demande = useRef({ id: '', contenu: '' });
  const montant = lireMontant(saisie);

  function soumettre(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const date = f.get('date');
    const photo = f.get('photo');
    setErreur('');
    // L'heure de Lomé est l'heure UTC
    setPret({ ...(date && { date: `${date}:00Z` }), ...(photo instanceof File && photo.size > 0 && { photo }) });
  }

  async function encaisser() {
    const corps = { contrat: e.contrat, montant, ...(pret?.date && { date: pret.date }) };
    const contenu = JSON.stringify(corps);
    if (demande.current.contenu !== contenu) demande.current = { id: crypto.randomUUID(), contenu };
    setEnvoi(true);
    setErreur('');
    const r = await envoyer('paiements/especes', 'POST', {
      id: demande.current.id, ...corps, ...(pret?.photo && { photo: await alleger(pret.photo) }),
    });
    setEnvoi(false);
    if (r.erreur) setErreur(r.erreur);
    else {
      setFait({ montant, ...r.donnees });
      router.refresh();
    }
  }

  if (fait) {
    const parts = [['Retard', fait.recu?.retard], ['Pénalités', fait.recu?.penalites], ['Semaine en cours', fait.recu?.echeance], ['Avance', fait.recu?.surplus]] as const;
    return (
      <section className="semaine" role="status">
        <div><h1>Argent enregistré</h1><p className="du">{fcfa(fait.montant)}</p></div>
        <p>{e.conducteur.nom} reçoit un SMS avec le détail.</p>
        <dl className="detail">
          {parts.map(([label, n]) => !!n && <div key={label}><dt>{label}</dt><dd>{fcfa(n)}</dd></div>)}
          <div><dt>Encore à payer</dt><dd>{fcfa(fait.montantDu)}</dd></div>
        </dl>
        <Link className="bouton principal grand" href="/agent">Encaisser un autre conducteur</Link>
        <Link href="/agent/caisse">Voir ma caisse</Link>
      </section>
    );
  }
  return (
    <form className="bloc" onSubmit={soumettre}>
      <Montant du={e.montantDu} base={base} semaine={e.montantHebdo} maximum={e.maximum} saisie={saisie} changer={setSaisie} />
      <div className="champ">
        <label htmlFor="photo">Photo du reçu papier <span className="doux">(facultatif)</span></label>
        <input id="photo" name="photo" type="file" accept="image/jpeg,image/png,application/pdf" />
      </div>
      <details>
        <summary>J’ai reçu l’argent plus tôt</summary>
        <div className="champ">
          <label htmlFor="date">Date et heure</label>
          <input id="date" name="date" type="datetime-local" />
          <small>24 heures en arrière au maximum. Après, voyez avec le gestionnaire.</small>
        </div>
      </details>
      <button className="bouton principal grand" disabled={montant <= 0 || montant > e.maximum}>J’ai reçu {fcfa(montant)}</button>
      <p className="doux petit">{e.conducteur.nom} recevra un SMS avec le détail.</p>
      <Confirmation ouverte={pret !== null} fermer={() => setPret(null)} titre={`Vous avez bien ${fcfa(montant)} en main ?`} valider="Oui, enregistrer" envoi={envoi} erreur={erreur} confirmer={encaisser}
        lignes={[
          ['Conducteur', e.conducteur.nom], ['Moto', e.plaque], ['Montant reçu', fcfa(montant)],
          ...(pret?.date ? [['Reçu le', dateHeure(pret.date)] as [string, string]] : []), ...(pret?.photo ? [['Reçu papier', pret.photo.name] as [string, string]] : []),
        ]} texte="Comptez l’argent avant de confirmer. Seul le gestionnaire peut annuler." />
    </form>
  );
}
