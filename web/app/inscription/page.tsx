import { CoteConnexion } from '@/composants/cote-connexion';
import { Icone } from '@/composants/icone';
import { FormulaireInscription } from '@/composants/inscription';

export const metadata = { title: 'Devenir conducteur' };

const ETAPES: [string, string][] = [
  ['Créez votre compte', 'Votre numéro est vérifié par un code SMS.'],
  ['Envoyez votre dossier', 'Vos informations, vos pièces et votre garant, depuis votre téléphone.'],
  ['Le gestionnaire vérifie', 'Il étudie chaque dossier, appelle votre garant et peut vous recevoir.'],
  ['Signez et roulez', 'Contrat signé avec votre garant, puis remise de la moto.'],
];

const A_PREPARER = [
  'Avoir 18 ans ou plus',
  'Une pièce d’identité valide : carte d’identité, passeport ou carte d’électeur',
  'Votre permis de conduire, si vous en avez un',
  'Un garant : une personne de confiance qui s’engage avec vous, avec sa pièce d’identité',
];

export default function Inscription() {
  return (
    <div className="connexion">
      <CoteConnexion />
      <main className="inscription">
        <div>
          <p className="espace">Fleetiq Africa, espace candidat</p>
          <h1>Devenir conducteur</h1>
          <p>Conduisez un tricycle Fleetiq Africa et devenez-en propriétaire en payant chaque semaine.</p>
        </div>

        <ol className="parcours">
          {ETAPES.map(([titre, texte], n) => (
            <li key={titre}><i>{n + 1}</i><span><strong>{titre}</strong><span className="doux">{texte}</span></span></li>
          ))}
        </ol>

        <section className="a-preparer">
          <h2>Préparez avant de commencer</h2>
          <ul>{A_PREPARER.map((x) => <li key={x}><Icone nom="valide" />{x}</li>)}</ul>
        </section>

        <p className="confiance attention"><Icone nom="alerte" />
          <span><strong>L’inscription est gratuite.</strong> Fleetiq Africa ne demande jamais d’argent pour étudier un dossier ou réserver une moto. Si quelqu’un vous en demande, refusez.</span></p>

        <FormulaireInscription />
      </main>
    </div>
  );
}
