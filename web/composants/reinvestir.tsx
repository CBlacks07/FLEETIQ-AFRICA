'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { prevenir } from '@/lib/avis';
import { envoyer } from '@/lib/envoyer';
import { date, fcfa } from '@/lib/format';
import type { Investisseur, Reinvestissement } from '@/lib/types';
import { Action } from './action';
import { AjouterMoto } from './actions-rapides';
import { Icone } from './icone';

function Etat({ r }: { r: Reinvestissement }) {
  switch (r.statut) {
    case 'a_proposer': return <span className="statut attention">À proposer</span>;
    case 'propose': return <span className="statut neutre long">Proposé le {date(r.proposeLe!)}, sans réponse</span>;
    case 'interesse': return <span className="statut bon long">A dit oui le {date(r.reponseLe!)} : rappelez-le</span>;
    case 'pas_maintenant': return <span className="statut neutre">Pas maintenant ({date(r.reponseLe!)})</span>;
  }
}

// Sur l'accueil du gestionnaire : les investisseurs dont une moto est soldée
export function PropositionsReinvestir({ liste, investisseurs }: { liste: Reinvestissement[]; investisseurs: Investisseur[] }) {
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Réinvestir</h2>
        <span className="doux petit">Motos soldées : proposez une nouvelle moto à leur investisseur</span>
      </div>
      <ul className="reinvestir">
        {liste.map((r) => (
          <li key={r.id}>
            <span className={`pastille ${r.statut === 'interesse' ? 'bon' : ''}`}><Icone nom="moto" /></span>
            <div>
              <strong>{r.investisseur.nom}</strong>
              <span className="doux">La moto {r.plaque} est soldée depuis le {date(r.soldeLe)}. Elle lui a rapporté {fcfa(r.gain)}.</span>
              <Etat r={r} />
            </div>
            <div className="actions">
              {r.statut === 'interesse' && <a className="bouton principal" href={`tel:${r.investisseur.telephone}`}><Icone nom="appeler" />Appeler</a>}
              {(r.statut === 'a_proposer' || r.statut === 'pas_maintenant') && (
                <Action bouton={r.statut === 'a_proposer' ? 'Proposer par SMS' : 'Proposer à nouveau'} style={r.statut === 'a_proposer' ? 'principal' : 'leger'}
                  chemin={`reinvestissements/${r.id}/proposer`} titre={`Proposer une nouvelle moto à ${r.investisseur.nom} ?`} valider="Envoyer le SMS" fait="Proposition envoyée"
                  texte={`Il recevra un SMS rappelant que la moto ${r.plaque} lui a rapporté ${fcfa(r.gain)}, et pourra répondre « oui » ou « pas maintenant » dans son application. Le texte se modifie dans Paramètres, Messages SMS.`} />
              )}
              <AjouterMoto investisseurs={investisseurs} investisseur={r.investisseur.id} reinvestissement={r.id} bouton="Ajouter sa nouvelle moto" style="leger" />
              <Action bouton="Laisser tomber" style="leger" chemin={`reinvestissements/${r.id}/ecarter`} titre="Laisser tomber cette proposition ?" valider="Laisser tomber" fait="Proposition retirée"
                texte={`Elle disparaîtra de l’accueil. ${r.investisseur.nom} pourra toujours financer une moto plus tard.`} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Sur l'accueil de l'investisseur, quand le gestionnaire lui a proposé une nouvelle moto
export function RepondreReinvestir({ p }: { p: { id: string; plaque: string; gain: number } }) {
  const router = useRouter();
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function repondre(interesse: boolean) {
    setEnvoi(true);
    const r = await envoyer(`investisseur/reinvestissement/${p.id}`, 'POST', { interesse });
    setEnvoi(false);
    if (r.erreur) { setErreur(r.erreur); return; }
    prevenir(interesse ? 'Merci ! Le gestionnaire va vous appeler.' : 'C’est noté. Vous pourrez toujours en parler au gestionnaire.');
    router.refresh();
  }

  return (
    <section className="bloc proposition">
      <h2>Votre moto {p.plaque} est payée</h2>
      <p>Elle vous a rapporté <strong>{fcfa(p.gain)}</strong>. Voulez-vous financer une nouvelle moto ? Le gestionnaire vous rappelle pour en parler, rien n’est engagé.</p>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <div className="actions">
        <button type="button" className="bouton principal" disabled={envoi} onClick={() => repondre(true)}>Oui, rappelez-moi</button>
        <button type="button" className="bouton" disabled={envoi} onClick={() => repondre(false)}>Pas maintenant</button>
      </div>
    </section>
  );
}
