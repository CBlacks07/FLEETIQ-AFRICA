import { Action } from '@/composants/action';
import { Entete } from '@/composants/affichage';
import { CetAppareil } from '@/composants/application';
import { MesAppareils } from '@/composants/mes-appareils';
import { api } from '@/lib/api';

export const metadata = { title: 'Mon compte' };

// Ce qui ne concerne que la personne connectée : son nom, son mot de passe, ses appareils
export default async function PageCompte() {
  const moi = await api<{ nom: string }>('auth/moi');
  return (
    <>
      <Entete titre="Mon compte" texte="Votre nom, votre mot de passe et les appareils qui s’ouvrent sans SMS." />
      <div className="colonnes">
        <section className="bloc">
          <div className="bloc-titre">
            <h2>Votre nom</h2>
            <Action bouton="Modifier" titre="Modifier votre nom" valider="Enregistrer" fait="Nom modifié" methode="PUT" chemin="auth/nom"
              texte="Il s’affiche en haut des pages et dans le journal."
              champs={[{ nom: 'nom', label: 'Nom et prénoms', valeur: moi.nom, max: 200 }]} />
          </div>
          <p>{moi.nom}</p>
        </section>
        <section className="bloc">
          <div className="bloc-titre">
            <h2>Votre mot de passe</h2>
            <Action bouton="Changer" titre="Choisir un mot de passe" valider="Enregistrer" fait="Mot de passe changé" chemin="auth/mot-de-passe" texte="Vos autres appareils seront déconnectés."
              champs={[
                { nom: 'ancien', label: 'Mot de passe actuel', type: 'ancien-password' },
                { nom: 'motDePasse', label: 'Nouveau mot de passe', type: 'password', aide: '8 caractères minimum, sans votre nom, votre numéro ni le nom du site.' },
              ]} />
          </div>
          <p className="doux">Il est demandé à chaque connexion, avec un code envoyé par SMS.</p>
        </section>
      </div>
      <CetAppareil />
      <MesAppareils retour="/compte" />
    </>
  );
}
