import { date } from '@/lib/format';
import type { Candidature, ContratASigner, StatutCandidature } from '@/lib/types';
import { Dossier } from './dossier';
import { Icone } from './icone';
import { SignerContrat } from './signer-contrat';

const ETAPES = ['Dossier envoyé', 'En examen', 'Candidature acceptée', 'Moto réservée', 'Contrat à signer', 'Conducteur actif'];
// Le numéro de l'étape en cours, celles d'avant sont faites
const RANG: Record<StatutCandidature, number> = { brouillon: 0, envoyee: 0, en_examen: 1, complement: 1, acceptee: 2, a_signer: 4, active: 5, refusee: -1 };

const TEXTES: Record<StatutCandidature, [titre: string, texte: string]> = {
  brouillon: ['Complétez votre dossier', 'Remplissez le formulaire et ajoutez vos pièces, puis envoyez votre candidature.'],
  envoyee: ['Votre candidature est envoyée', 'Le gestionnaire va l’étudier. Vous recevrez un SMS à chaque étape.'],
  en_examen: ['Votre dossier est en examen', 'Vous recevrez un SMS dès que le gestionnaire aura décidé.'],
  complement: ['Votre dossier est à compléter', 'Corrigez ce qui est demandé ci-dessous, puis renvoyez votre dossier.'],
  acceptee: ['Votre candidature est acceptée', 'Le gestionnaire vous cherche une moto. Vous recevrez un SMS.'],
  a_signer: ['Votre contrat est à signer', 'Une moto vous est réservée. Venez avec votre garant et vos pièces d’identité.'],
  active: ['Votre contrat est signé', 'Vos paiements s’affichent ici.'],
  refusee: ['Votre candidature n’est pas retenue', 'Vous pouvez appeler le gestionnaire pour en parler.'],
};

export function MaCandidature({ c, signature }: { c: Candidature; signature?: { contrat: ContratASigner | null; telephone: string } }) {
  const [titre, texte] = TEXTES[c.statut];
  const rang = RANG[c.statut];
  const message = ['complement', 'a_signer', 'refusee', 'acceptee'].includes(c.statut) ? c.etapes[0]?.message : null;
  return (
    <>
      <h1>Ma candidature</h1>
      <section className="semaine">
        <h2 className="grand-titre">{titre}</h2>
        <p>{texte}</p>
        {message && <p className="mot"><strong>Message du gestionnaire</strong>{message}</p>}
        {rang >= 0 && (
          <ol className="etapes">
            {ETAPES.map((nom, n) => {
              const fait = n < rang || (n === rang && c.statut !== 'brouillon' && c.statut !== 'complement' && c.statut !== 'en_examen' && c.statut !== 'a_signer');
              return (
                <li key={nom} className={fait ? 'faite' : n === rang ? 'courante' : undefined} aria-current={n === rang ? 'step' : undefined}>
                  <i>{fait && <Icone nom="valide" />}</i>{n === 0 && !fait ? 'Dossier à envoyer' : nom}<span className="cache">{fait ? ', fait' : n === rang ? ', en cours' : ', à venir'}</span>
                </li>
              );
            })}
          </ol>
        )}
        {c.envoyeeLe && <p className="doux petit">Envoyée le {date(c.envoyeeLe)}</p>}
      </section>
      {signature?.contrat && <SignerContrat contrat={signature.contrat} telephone={signature.telephone} />}
      {(c.statut === 'brouillon' || c.statut === 'complement') && <Dossier c={c} />}
    </>
  );
}
