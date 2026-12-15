import Link from 'next/link';
import { Action } from './action';
import { Telephone, Vide } from './affichage';
import { Icone } from './icone';
import { api } from '@/lib/api';
import { date, dateHeure } from '@/lib/format';

interface MaDemande { statut: 'en_attente' | 'faite' | 'refusee'; reponse: string | null; creeLe: string; traiteLe: string | null }

const GARDE = 'Les paiements, les reversements et les contrats signés sont gardés, sans votre nom : la loi oblige à garder les comptes.';

// Dans les paramètres du conducteur ou de l'investisseur : demander l'effacement de ses données
export async function MesDonnees() {
  const r = await api<{ demande: MaDemande | null }>('effacement').catch(() => null);
  if (!r) return null;
  const d = r.demande;
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Vos données personnelles</h2>
        {d?.statut !== 'en_attente' && (
          <Action bouton="Demander l’effacement" style="leger" chemin="effacement" titre="Effacer vos données personnelles ?" valider="Envoyer la demande" fait="Demande envoyée"
            texte={`Le gestionnaire effacera votre nom, votre numéro, vos pièces et vos comptes, puis fermera votre compte : vous ne pourrez plus vous connecter. ${GARDE} Si un contrat est en cours ou si de l’argent reste à régler, il faudra d’abord le terminer.`}
            champs={[{ nom: 'motif', label: 'Pourquoi ? (facultatif)', type: 'texte', facultatif: true, max: 300 }]} />
        )}
      </div>
      <p className="doux">Vous pouvez demander à tout moment que vos données soient effacées. {GARDE}</p>
      {d?.statut === 'en_attente' && <p className="statut attention long">Demande envoyée le {date(d.creeLe)}, le gestionnaire va vous répondre</p>}
      {d?.statut === 'refusee' && <p className="erreur">Demande du {date(d.creeLe)} refusée pour l’instant : {d.reponse}</p>}
    </section>
  );
}

export interface DemandeEffacement {
  id: string;
  motif: string | null;
  creeLe: string;
  blocage: string | null;
  personne: { id: string; nom: string; role: 'conducteur' | 'investisseur'; telephone: string };
}

// Le bouton du gestionnaire, avec ce qui part et ce qui reste
export function EffacerPersonne({ id, nom, blocage }: { id: string; nom: string; blocage: string | null }) {
  if (blocage) return <p className="doux petit">Effacement impossible pour l’instant : {blocage}</p>;
  return (
    <Action bouton="Effacer ses données" style="danger" chemin={`utilisateurs/${id}/effacer`} titre={`Effacer les données de ${nom} ?`} valider="Effacer pour de bon" fait="Données effacées"
      texte={`Son nom, son téléphone, ses pièces d’identité, ses adresses, ses comptes, son garant et ses appareils seront effacés, et son compte fermé. Ses paiements, contrats et le journal restent, sous un nom anonyme. Il recevra un dernier SMS. On ne peut pas revenir en arrière.`}
      champs={[{ nom: 'confirmation', label: 'Écrivez EFFACER pour confirmer', aide: 'En majuscules.' }]} />
  );
}

// Sur la page des demandes du gestionnaire
export function DemandesEffacement({ liste }: { liste: DemandeEffacement[] }) {
  return (
    <section className="bloc">
      <h2>Demandes d’effacement des données</h2>
      {liste.length ? (
        <ul className="reinvestir">
          {liste.map((d) => (
            <li key={d.id}>
              <span className="pastille attention"><Icone nom="cadenas" /></span>
              <div>
                <Link href={`/${d.personne.role}s/${d.personne.id}`} prefetch={false}><strong>{d.personne.nom}</strong></Link>
                <span className="doux">{d.personne.role === 'conducteur' ? 'Conducteur' : 'Investisseur'}, <Telephone numero={d.personne.telephone} />. Demande du {dateHeure(d.creeLe)}.</span>
                {d.motif && <span>« {d.motif} »</span>}
              </div>
              <div className="actions">
                <EffacerPersonne id={d.personne.id} nom={d.personne.nom} blocage={d.blocage} />
                <Action bouton="Refuser" style="leger" chemin={`effacements/${d.id}/refuser`} titre="Refuser pour l’instant" valider="Envoyer la réponse" fait="Réponse envoyée"
                  texte="La personne reçoit votre réponse par SMS et pourra redemander plus tard."
                  champs={[{ nom: 'reponse', label: 'Pourquoi', type: 'texte', ...(d.blocage && { valeur: d.blocage }) }]} />
              </div>
            </li>
          ))}
        </ul>
      ) : <Vide icone="valide">Aucune demande d’effacement.</Vide>}
    </section>
  );
}

// En bas des fiches conducteur et investisseur
export async function BlocDonnees({ id, nom }: { id: string; nom: string }) {
  const r = await api<{ blocage: string | null }>(`utilisateurs/${id}/effacement`).catch(() => null);
  if (!r) return null;
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Données personnelles</h2>
        {!r.blocage && <EffacerPersonne id={id} nom={nom} blocage={null} />}
      </div>
      <p className="doux">Sur sa demande, ses données peuvent être effacées. Ses paiements, contrats et le journal restent, sous un nom anonyme.</p>
      {r.blocage && <p className="doux petit">Effacement impossible pour l’instant : {r.blocage}</p>}
    </section>
  );
}
