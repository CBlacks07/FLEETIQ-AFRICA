import Link from 'next/link';
import type { ReactNode } from 'react';
import { date, dateHeure, fcfa, mois, MODES, telephone } from '@/lib/format';
import type { ContratGenere, Echeance, LigneJournal, Mode, Moto, StatutMoto } from '@/lib/types';
import { Vignette } from './galerie';
import { Icone, type NomIcone } from './icone';
import { VoirPlus } from './onglets';

export function Retour({ lien, children }: { lien: string; children: ReactNode }) {
  return <Link className="retour" href={lien} transitionTypes={['retour']}><Icone nom="retour" />{children}</Link>;
}

export function Vide({ icone, children }: { icone: NomIcone; children: ReactNode }) {
  return <p className="vide"><Icone nom={icone} /><span>{children}</span></p>;
}

interface PropsEntete { titre: ReactNode; texte?: ReactNode; retour?: [lien: string, label: string]; children?: ReactNode }

export function Entete({ titre, texte, retour, children }: PropsEntete) {
  return (
    <header className="entete">
      <div>
        {retour && <Retour lien={retour[0]}>{retour[1]}</Retour>}
        <h1>{titre}</h1>
        {texte && <p>{texte}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

export const STATUTS_MOTO: Record<StatutMoto, string> = {
  a_jour: 'À jour', en_retard: 'En retard', suspendue: 'Suspendue', libre: 'Sans conducteur', cedee: 'Cédée',
};
const COULEURS: Record<StatutMoto, string> = { a_jour: 'bon', en_retard: 'mauvais', suspendue: 'attention', libre: 'neutre', cedee: '' };

export function StatutDeMoto({ statut }: { statut: StatutMoto }) {
  return <span className={`statut ${COULEURS[statut]}`}>{STATUTS_MOTO[statut]}</span>;
}

// Le nom d'un conducteur mène à sa fiche
export function LienConducteur({ c }: { c: { id: string; nom: string } }) {
  return <Link prefetch={false} href={`/conducteurs/${c.id}`}>{c.nom}</Link>;
}

export function Plaque({ id, plaque }: { id: string; plaque: string }) {
  return <Link className="plaque" prefetch={false} href={`/motos/${id}`}>{plaque}</Link>;
}

// La plaque avec la photo de la moto, pour les listes
export function MotoAvecPhoto({ moto }: { moto: Pick<Moto, 'id' | 'plaque' | 'photos' | 'marque' | 'modele'> }) {
  return (
    <span className="moto-ligne">
      <Vignette photo={moto.photos[0]} />
      <span><Plaque id={moto.id} plaque={moto.plaque} /><br /><span className="doux petit insecable">{moto.marque} {moto.modele}</span></span>
    </span>
  );
}

export function Telephone({ numero }: { numero: string }) {
  return <a className="insecable" href={`tel:${numero}`}>{numero.replace(/^\+228(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1 $2 $3 $4')}</a>;
}

export function Progression({ moto }: { moto: Moto }) {
  if (!moto.semainesTotal) return <span className="doux">Aucun contrat</span>;
  return (
    <div className="progres">
      <span className="insecable">{moto.semainesPayees} sur {moto.semainesTotal}</span>
      <div className="barre" aria-hidden><div style={{ width: `${(moto.semainesPayees / moto.semainesTotal) * 100}%` }} /></div>
    </div>
  );
}

export function Chiffres({ liste }: { liste: { label: string; valeur: ReactNode; alerte?: boolean }[] }) {
  return (
    <dl className="chiffres">
      {liste.map((c) => <div key={c.label} className={c.alerte ? 'alerte' : undefined}><dt>{c.label}</dt><dd>{c.valeur}</dd></div>)}
    </dl>
  );
}

const CASES: Record<Echeance['statut'], string> = {
  payee: 'Payée', partielle: 'Partielle', impayee: 'Impayée', en_tolerance: 'Délai jusqu’à dimanche 12h', a_venir: 'À venir',
};

// Le carnet de paiement, comme une carte de tontine
export function Carnet({ echeances, enCours }: { echeances: Echeance[]; enCours: boolean }) {
  const maintenant = new Date();
  const courante = enCours ? echeances.find((e) => new Date(e.cloture) > maintenant)?.numero : undefined;
  return (
    <>
      <ol className="carnet">
        {echeances.map((e) => {
          const detail = `Semaine ${e.numero}, ${date(e.date)} : ${CASES[e.statut].toLowerCase()}, ${fcfa(e.couvert)} sur ${fcfa(e.montant)}`;
          return (
            <li key={e.numero} title={detail} className={`${e.statut} ${e.numero === courante ? 'courante' : ''}`}>
              <span aria-hidden>{e.numero}</span>
              <span className="cache">{detail}</span>
            </li>
          );
        })}
      </ol>
      <ul className="legende" aria-hidden>
        <li><i style={{ background: 'var(--encre)' }} />Payée</li>
        <li><i style={{ background: 'linear-gradient(to top, var(--jaune) 50%, #fff 50%)' }} />Partielle</li>
        <li><i style={{ background: 'var(--rouge)' }} />Impayée</li>
        <li><i />À venir</li>
        {echeances.some((e) => e.statut === 'en_tolerance') && <li><i style={{ border: '2px dashed #a87d00' }} />Délai jusqu’à dimanche 12h</li>}
        {courante && <li><i style={{ outline: '2px solid var(--texte)' }} />Cette semaine</li>}
      </ul>
    </>
  );
}

export const ACTIONS: Record<string, string> = {
  paiement_lance: 'Paiement lancé', paiement_recu: 'Paiement reçu', paiement_echoue: 'Paiement échoué',
  paiement_montant_different: 'Paiement à vérifier', paiement_annule: 'Paiement annulé', especes_remises: 'Espèces remises',
  especes_autorisees: 'Espèces autorisées', especes_interdites: 'Espèces interdites', penalite_generee: 'Pénalité',
  penalite_annulee: 'Pénalité annulée', reversement_confirme: 'Reversement confirmé', reversement_recu: 'Reversement bien reçu',
  reversement_signale: 'Problème signalé', signalement_repondu: 'Réponse au signalement', reversement_annule: 'Reversement annulé',
  contrat_cree: 'Contrat créé', contrat_solde: 'Contrat soldé', contrat_rouvert: 'Contrat rouvert', contrat_resilie: 'Contrat résilié',
  conducteur_remplace: 'Conducteur remplacé', surplus_rendu: 'Surplus rendu', dette_abandonnee: 'Dette annulée',
  coupure: 'Moteur coupé', remise_en_marche: 'Moteur remis en marche', incident: 'Incident', incident_note: 'Accident ou infraction noté', papier_ajoute: 'Papier de moto ajouté', incident_rembourse: 'Amende remboursée', signalement_recu: 'Problème signalé par le conducteur', signalement_valide: 'Signalement validé', signalement_rejete: 'Signalement rejeté', entretien_note: 'Entretien noté', relance: 'Relance', relance_sms: 'SMS de relance',
  import_excel: 'Import depuis Excel', paiement_reprise: 'Déjà payé avant l’application', reversement_reprise: 'Déjà reversé avant l’application',
  agent_cree: 'Agent ajouté', investisseur_cree: 'Investisseur ajouté', conducteur_cree: 'Conducteur ajouté',
  appareil_ajoute: 'Nouvel appareil', appareil_code_choisi: 'Code secret choisi', appareil_empreinte_choisie: 'Empreinte enregistrée',
  appareil_retire: 'Appareil retiré', appareils_retires: 'Appareils retirés par le gestionnaire',
  comptes_modifies: 'Comptes de reversement changés', piece_identite_changee: 'Pièce d’identité remplacée', convention_ajoutee: 'Convention signée ajoutée', proche_modifie: 'Personne à prévenir changée',
  candidat_inscrit: 'Nouveau candidat inscrit', candidature_envoyee: 'Candidature envoyée', candidature_completee: 'Dossier complété',
  candidature_en_examen: 'Candidature en examen', candidature_complement: 'Complément demandé', candidature_acceptee: 'Candidature acceptée',
  candidature_a_signer: 'Moto réservée', candidature_refusee: 'Candidature refusée',
  moto_creee: 'Moto ajoutée', boitier_gps_change: 'Boîtier GPS changé', compte_active: 'Compte activé', compte_desactive: 'Compte désactivé',
  photos_ajoutees: 'Photos ajoutées', photo_retiree: 'Photo retirée', parametres_modifies: 'Paramètres modifiés', modele_message_modifie: 'Message SMS modifié', releve_envoye: 'Relevé envoyé', reinvestissement_propose: 'Nouvelle moto proposée', reinvestissement_interesse: 'Veut réinvestir', reinvestissement_refuse: 'Ne réinvestit pas maintenant', reinvestissement_ecarte: 'Proposition de réinvestir retirée', effacement_demande: 'Demande d’effacement des données', effacement_refuse: 'Effacement refusé', donnees_effacees: 'Données personnelles effacées', contrat_signe_telephone: 'Contrat signé sur téléphone', connexion: 'Connexion', compte_bloque: 'Compte bloqué',
  mot_de_passe_change: 'Mot de passe changé', nom_change: 'Nom changé', modele_contrat_modifie: 'Modèle de contrat modifié', modele_contrat_efface: 'Version du modèle effacée', profil_demande: 'Demande de modification', profil_modifie: 'Profil modifié', profil_refuse: 'Modification refusée', contrat_genere: 'Contrat généré', mot_de_passe_efface: 'Mot de passe effacé',
};

// Un dessin et une couleur par famille, pour lire le journal d'un coup d'œil
export function pastille(action: string): [NomIcone, string] {
  if (/candidat/.test(action)) return ['candidature', action.endsWith('refusee') ? 'mauvais' : action.endsWith('acceptee') ? 'bon' : ''];
  if (/annul|echoue|different|signale|bloque|desactive|resilie|interdite|retiree/.test(action)) return ['alerte', 'mauvais'];
  if (/rembourse/.test(action)) return ['billet', 'bon'];
  if (/signalement_valide/.test(action)) return ['valide', 'bon'];
  if (/signalement/.test(action)) return ['alerte', action.endsWith('rejete') ? '' : 'attention'];
  if (/coupure|incident|relance|penalite/.test(action)) return ['alerte', 'attention'];
  if (/paiement_recu|reversement|especes|solde|surplus/.test(action)) return ['billet', 'bon'];
  if (/paiement/.test(action)) return ['billet', ''];
  if (/moto|photo|remise_en_marche/.test(action)) return ['moto', ''];
  if (/connexion|mot_de_passe/.test(action)) return ['cadenas', ''];
  if (/parametres/.test(action)) return ['reglages', ''];
  if (/papier/.test(action)) return ['fichier', ''];
  if (/entretien/.test(action)) return ['reglages', ''];
  if (/contrat/.test(action)) return ['fichier', ''];
  return ['conducteur', ''];
}

export function Pastille({ action }: { action: string }) {
  const [icone, couleur] = pastille(action);
  return <span className={`pastille ${couleur}`}><Icone nom={icone} /></span>;
}

// Les comptes d'un investisseur en une ligne, pour comparer avant et après
function resumeComptes(c: unknown) {
  const x = (c ?? {}) as Record<string, string | null>;
  const liste = [x.compteYas && `YAS ${telephone(x.compteYas)}`, x.compteFlooz && `Flooz ${telephone(x.compteFlooz)}`, x.compteBanque && `${x.banque ?? 'Banque'} ${x.compteBanque}`];
  return liste.filter(Boolean).join(', ') + (x.titulaire ? ` (au nom de ${x.titulaire})` : '');
}

export function Journal({ lignes, max = Infinity }: { lignes: LigneJournal[]; max?: number }) {
  if (!lignes.length) return <Vide icone="journal">Rien à afficher.</Vide>;
  return (
    <VoirPlus total={lignes.length} max={max}>
    <ul className="journal">
      {lignes.map((l, n) => {
        const { montant, total, mode, motif, note, message, reponse, nom } = l.details;
        const somme = typeof montant === 'number' ? montant : total;
        const qui = [l.plaque, l.conducteur, l.investisseur && `investisseur ${l.investisseur}`].filter(Boolean).join(', ');
        const commentaire = [motif, note, message, reponse].find((x) => typeof x === 'string') as string | undefined;
        return (
          <li key={l.id} className={n >= max ? 'en-plus' : undefined}>
            <Pastille action={l.action} />
            <div>
              <div className="bloc-titre">
                <strong>{ACTIONS[l.action] ?? l.action}</strong>
                {typeof somme === 'number' && <strong>{fcfa(somme)}</strong>}
              </div>
              {(qui || typeof nom === 'string') && <span>{qui || String(nom)}</span>}
              {commentaire && <span>« {commentaire} »</span>}
              {l.action === 'releve_envoye' && typeof l.details.periode === 'string' && !commentaire && <span className="petit">Relevé de {mois(l.details.periode)}, annoncé par SMS</span>}
              {l.action === 'modele_message_modifie' && <span className="petit">{String(l.details.modele)}. Avant : « {String(l.details.avant)} » Après : « {String(l.details.apres)} »</span>}
              {l.action === 'comptes_modifies' && <span className="petit">Avant : {resumeComptes(l.details.avant)}. Après : {resumeComptes(l.details.apres)}.</span>}
              <span className="doux petit">{dateHeure(l.date)}, {typeof mode === 'string' && `${MODES[mode as Mode]}, `}{l.auteur ?? 'automatique'}</span>
            </div>
          </li>
        );
      })}
    </ul>
    </VoirPlus>
  );
}

// Le journal en une ligne par action, pour l'accueil
export function JournalCourt({ lignes }: { lignes: LigneJournal[] }) {
  if (!lignes.length) return <Vide icone="journal">Rien à afficher.</Vide>;
  return (
    <ul className="journal-court">
      {lignes.map((l) => {
        const { montant, total } = l.details;
        const somme = typeof montant === 'number' ? montant : total;
        const qui = [l.plaque, l.conducteur ?? l.investisseur].filter(Boolean).join(', ');
        return (
          <li key={l.id}>
            <i className={pastille(l.action)[1]} />
            <span><strong>{ACTIONS[l.action] ?? l.action}</strong><span className="doux">{qui || (l.auteur ?? 'automatique')}, {dateHeure(l.date)}</span></span>
            {typeof somme === 'number' && <strong>{fcfa(somme)}</strong>}
          </li>
        );
      })}
    </ul>
  );
}

// Les PDF sortis du modèle, du plus récent au plus ancien
export function ContratsGeneres({ liste }: { liste: ContratGenere[] }) {
  return (
    <ul className="contrats-generes">
      {liste.map((g) => (
        <li key={g.id}>
          <a href={`/api/contrats-generes/${g.id}`} target="_blank" rel="noreferrer"><Icone nom="fichier" />Contrat {g.numero}</a>
          <span className="doux petit">
            {g.conducteur}, {g.plaque}, sorti le {dateHeure(g.date)}, modèle version {g.version}. {g.signe ? 'Signé.' : g.signeTelephone ? '' : 'Pas encore signé.'}
          </span>
          {g.signeTelephone && (
            <a className="petit" href={`/api/fichiers/${g.signeTelephone.document}`} target="_blank" rel="noreferrer">
              <Icone nom="valide" />Signé sur son téléphone le {dateHeure(g.signeTelephone.le)}, avec la preuve
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
