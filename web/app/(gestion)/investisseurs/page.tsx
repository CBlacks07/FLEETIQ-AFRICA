import Link from 'next/link';
import { Action, type Champ } from '@/composants/action';
import { Entete, Telephone, Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { date, fcfa, FREQUENCES, initiales, MODES, PIECES_IDENTITE } from '@/lib/format';
import type { Investisseur } from '@/lib/types';

export const metadata = { title: 'Investisseurs' };

// Chaque partie dit pourquoi on demande ces informations
const CHAMPS_INVESTISSEUR: Champ[] = [
  { nom: 'g-identite', type: 'groupe', icone: 'investisseurs', label: 'Identité vérifiée',
    aide: 'Comparez la pièce originale avec la personne. La photo de la pièce n’est visible que par vous et l’investisseur.' },
  { nom: 'nom', label: 'Nom et prénoms', aide: 'Exactement comme sur la pièce d’identité.' },
  { nom: 'dateNaissance', label: 'Date de naissance', type: 'date', aide: '18 ans au moins.' },
  { nom: 'telephone', label: 'Téléphone', type: 'tel', aide: 'Pour se connecter et recevoir les SMS. Appelez-le pour vérifier qu’il répond.' },
  { nom: 'email', label: 'E-mail', type: 'email', facultatif: true },
  { nom: 'adresse', label: 'Adresse', aide: 'Quartier et ville, par exemple Tokoin, Lomé.' },
  { nom: 'pieceType', label: 'Pièce d’identité', type: 'choix', options: Object.entries(PIECES_IDENTITE).map(([valeur, label]) => ({ valeur, label })) },
  { nom: 'pieceIdentite', label: 'Numéro de la pièce' },
  { nom: 'pieceExpire', label: 'Valable jusqu’au', type: 'date', aide: 'Une pièce expirée est refusée.' },
  { nom: 'identite', label: 'Photo de la pièce', type: 'fichier', aide: 'Photo nette du recto, ou PDF recto verso. 5 Mo maximum.' },

  { nom: 'g-comptes', type: 'groupe', icone: 'cadenas', label: 'Où il reçoit son argent',
    aide: 'Remplissez au moins un compte, à son nom de préférence. Plus tard, chaque changement demandera un motif et l’investisseur recevra un SMS.' },
  { nom: 'compteYas', label: 'Numéro YAS', type: 'tel', facultatif: true },
  { nom: 'compteFlooz', label: 'Numéro Flooz', type: 'tel', facultatif: true },
  { nom: 'banque', label: 'Banque', facultatif: true, aide: 'Par exemple Orabank, Ecobank.' },
  { nom: 'compteBanque', label: 'RIB', facultatif: true },
  { nom: 'modeReversement', label: 'Mode habituel', type: 'choix', options: (['yas', 'flooz', 'banque'] as const).map((m) => ({ valeur: m, label: MODES[m] })),
    aide: 'Celui proposé à chaque reversement. Son compte doit être rempli.' },
  { nom: 'frequence', label: 'Fréquence', type: 'choix', valeur: 'semaine', options: Object.entries(FREQUENCES).map(([valeur, label]) => ({ valeur, label })) },
  { nom: 'titulaire', label: 'Comptes au nom de', facultatif: true, aide: 'Seulement si ce n’est pas l’investisseur, par exemple un parent quand il vit à l’étranger.' },

  { nom: 'g-proche', type: 'groupe', icone: 'appeler', label: 'Personne à prévenir',
    aide: 'Une personne de confiance à joindre si l’investisseur ne répond plus.' },
  { nom: 'procheNom', label: 'Nom et prénoms', facultatif: true },
  { nom: 'procheTelephone', label: 'Téléphone', type: 'tel', facultatif: true },
  { nom: 'procheLien', label: 'Lien avec l’investisseur', facultatif: true, aide: 'Épouse, frère, associé…' },

  { nom: 'g-convention', type: 'groupe', icone: 'fichier', label: 'Convention d’investissement',
    aide: 'Le document signé par vous deux : motos, montants, part reversée. Vous pourrez l’ajouter plus tard depuis sa fiche.' },
  { nom: 'convention', label: 'Convention signée', type: 'fichier', facultatif: true },
];

export default async function Investisseurs() {
  const liste = await api<Investisseur[]>('investisseurs');
  return (
    <>
      <Entete titre="Investisseurs" texte={liste.length ? `${fcfa(liste.reduce((s, i) => s + i.capitalInvesti, 0))} investis au total` : undefined}>
        <Action bouton="Ajouter un investisseur" icone="ajouter" valider="Créer la fiche" fait="Investisseur ajouté. Il a reçu un SMS de bienvenue." style="principal" chemin="investisseurs"
          texte="Remplissez la fiche avec l’investisseur en face de vous, sa pièce d’identité originale en main."
          champs={CHAMPS_INVESTISSEUR} />
        {liste.length > 0 && <a className="bouton" href="/api/exports/investisseurs" download><Icone nom="fichier" />Exporter en Excel</a>}
      </Entete>
      <section className="bloc">
        {liste.length ? (
          <Tableau lignes={liste} cle={(i) => i.id} colonnes={[
            { titre: 'Nom', cellule: (i) => (
              <span className="moto-ligne">
                <span className="initiales" aria-hidden>{initiales(i.nom)}</span>
                <span><Link prefetch={false} href={`/investisseurs/${i.id}`}>{i.nom}</Link>{i.signalements > 0 && <><br /><span className="statut mauvais">Problème signalé</span></>}</span>
              </span>
            ) },
            { titre: 'Téléphone', cellule: (i) => <Telephone numero={i.telephone} /> },
            { titre: 'Motos', nombre: true, cellule: (i) => i.motos },
            { titre: 'Investi', nombre: true, cellule: (i) => fcfa(i.capitalInvesti) },
            { titre: 'Gagné', nombre: true, cellule: (i) => fcfa(i.acquis) },
            { titre: 'Reversé', nombre: true, cellule: (i) => fcfa(i.reverse) },
            { titre: 'À reverser', nombre: true, cellule: (i) => <strong>{fcfa(i.aReverser)}</strong> },
            { titre: 'Dernier envoi', nombre: true, cellule: (i) => i.dernierReversement ? date(i.dernierReversement) : <span className="doux">Jamais</span> },
          ]} />
        ) : <Vide icone="investisseurs">Aucun investisseur enregistré. Commencez par en ajouter un, puis ajoutez ses motos.</Vide>}
      </section>
    </>
  );
}
