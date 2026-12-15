import Link from 'next/link';
import { Action } from '@/composants/action';
import { Entete, Vide } from '@/composants/affichage';
import { DemandesEffacement, type DemandeEffacement } from '@/composants/effacement';
import { CHAMPS_PROFIL, lisible } from '@/composants/mon-profil';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { dateHeure } from '@/lib/format';
import type { DemandeProfilGestion } from '@/lib/types';

export const metadata = { title: 'Demandes de modification' };

const ETATS = { acceptee: ['Acceptée', 'bon'], refusee: ['Refusée', 'mauvais'], annulee: ['Annulée par la personne', 'neutre'], en_attente: ['En attente', 'attention'] } as const;
const ROLES = { investisseur: ['Investisseur', '/investisseurs'], conducteur: ['Conducteur', '/conducteurs'] } as const;

function Qui({ d }: { d: DemandeProfilGestion }) {
  const [role, lien] = ROLES[d.role];
  return <span className="pile-texte"><Link href={`${lien}/${d.utilisateur}`} prefetch={false}><strong>{d.nom}</strong></Link><span className="doux petit">{role}</span></span>;
}

export default async function Demandes() {
  const [attente, traitees, effacements] = await Promise.all([
    api<DemandeProfilGestion[]>('demandes-profil'), api<DemandeProfilGestion[]>('demandes-profil?statut=traitees'),
    // Un serveur pas encore relancé ne connaît pas les effacements : la page s'affiche quand même
    api<DemandeEffacement[]>('effacements').catch(() => null),
  ]);
  return (
    <>
      <Entete titre="Demandes de modification" texte="Les investisseurs et les conducteurs demandent à changer leur nom, leur téléphone ou leur adresse. Accepter fait le changement tout de suite et prévient la personne par SMS." />
      {effacements && effacements.length > 0 && <DemandesEffacement liste={effacements} />}
      <section className="bloc">
        <h2>À traiter</h2>
        {attente.length ? (
          <Tableau lignes={attente} cle={(d) => d.id} colonnes={[
              { titre: 'Qui', cellule: (d) => <Qui d={d} /> },
              { titre: 'Information', cellule: (d) => CHAMPS_PROFIL[d.champ] },
              { titre: 'Avant', cellule: (d) => <span className="barre-texte">{lisible(d.champ, d.ancienne)}</span> },
              { titre: 'Demandé', cellule: (d) => <strong>{lisible(d.champ, d.valeur)}</strong> },
              { titre: 'Motif', cellule: (d) => d.motif ?? <span className="doux">Aucun</span> },
              { titre: 'Reçue le', cellule: (d) => dateHeure(d.date) },
              { titre: 'Actions', nombre: true, muet: true, cellule: (d) => (
                <span className="actions sur-une-ligne">
                  <Action bouton="Accepter" style="principal" icone="valide" chemin={`demandes-profil/${d.id}/accepter`} titre="Accepter le changement ?" valider="Oui, changer" fait="Changement fait"
                    texte={`${CHAMPS_PROFIL[d.champ]} de ${d.nom} : ${lisible(d.champ, d.ancienne)} devient ${lisible(d.champ, d.valeur)}.${d.champ === 'telephone' ? ' La personne se connectera avec ce nouveau numéro.' : ''}`} />
                  <Action bouton="Refuser" style="danger" chemin={`demandes-profil/${d.id}/refuser`} titre="Refuser la demande ?" valider="Refuser" fait="Demande refusée"
                    texte="La personne reçoit votre explication par SMS." champs={[{ nom: 'reponse', label: 'Pourquoi ?', type: 'texte', aide: 'Par exemple : envoyez une pièce d’identité au nouveau nom.' }]} />
                </span>
              ) },
            ]} />
        ) : <Vide icone="valide">Aucune demande en attente.</Vide>}
      </section>
      {traitees.length > 0 && (
        <section className="bloc">
          <h2>Déjà traitées</h2>
          <Tableau lignes={traitees} cle={(d) => d.id} colonnes={[
              { titre: 'Qui', cellule: (d) => <Qui d={d} /> },
              { titre: 'Information', cellule: (d) => CHAMPS_PROFIL[d.champ] },
              { titre: 'Demandé', cellule: (d) => lisible(d.champ, d.valeur) },
              { titre: 'Décision', cellule: (d) => <span className={`statut ${ETATS[d.statut][1]}`}>{ETATS[d.statut][0]}</span> },
              { titre: 'Réponse', cellule: (d) => d.reponse ?? '' },
              { titre: 'Le', cellule: (d) => `${d.traiteLe ? dateHeure(d.traiteLe) : ''}${d.traitePar && d.statut !== 'annulee' ? `, par ${d.traitePar}` : ''}` },
            ]} />
        </section>
      )}
    </>
  );
}
