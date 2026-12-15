import Link from 'next/link';
import { Action } from './action';
import { Chiffres, Vide } from './affichage';
import { Document, nomPapier, TYPES_ENTRETIEN, Validite } from './historique-moto';
import { Icone } from './icone';
import { Tableau } from './tableau';
import { date, dateHeure, fcfa } from '@/lib/format';
import type { EntretienMoto, Fiabilite, PapierCourant, Prevision, Rentabilite, Signalement, SignalementEnAttente, TypeSignalement } from '@/lib/types';

export const TYPES_SIGNALEMENT: Record<TypeSignalement, string> = {
  panne: 'Panne', accident: 'Accident', vol: 'Vol', infraction: 'Contrôle ou amende', autre: 'Autre problème',
};
const JOUR = 86_400_000;

// ---------- Papiers et entretien, en lecture seule (conducteur, investisseur) ----------

export function ListePapiers({ papiers, vide }: { papiers: PapierCourant[]; vide: string }) {
  if (!papiers.length) return <Vide icone="fichier">{vide}</Vide>;
  return (
    <ul className="papiers">
      {papiers.map((p) => (
        <li key={p.id}>
          <span className="pastille"><Icone nom="fichier" /></span>
          <span>
            <strong>{nomPapier(p)}</strong>
            {(p.numero || p.organisme) && <span className="doux petit">{[p.numero && `N° ${p.numero}`, p.organisme].filter(Boolean).join(', ')}</span>}
            <Validite p={p} />
          </span>
          {p.fichier && <a className="bouton petit" href={`/api/fichiers/${p.fichier}`} target="_blank" rel="noreferrer">{p.pdf ? 'Voir le PDF' : 'Voir la photo'}</a>}
        </li>
      ))}
    </ul>
  );
}

export function EntretiensLecture({ entretiens }: { entretiens: EntretienMoto[] }) {
  if (!entretiens.length) return <Vide icone="reglages">Aucun entretien noté pour l’instant.</Vide>;
  const total = entretiens.reduce((s, e) => s + (e.montant ?? 0), 0);
  const prochain = entretiens[0]!.prochain;
  return (
    <>
      <p className="doux">
        {entretiens.length} passage{entretiens.length > 1 ? 's' : ''} au garage{total > 0 && `, ${fcfa(total)} en tout`}.
        {prochain && ` Prochain passage prévu le ${date(prochain)}.`}
      </p>
      <Tableau lignes={entretiens} cle={(e) => e.id} colonnes={[
        { titre: 'Date', cellule: (e) => <span className="insecable">{date(e.date)}</span> },
        { titre: 'Quoi', cellule: (e) => <span><strong>{TYPES_ENTRETIEN[e.type]}</strong>{e.description && <><br /><span className="doux petit">{e.description}</span></>}</span> },
        { titre: 'Coût', nombre: true, cellule: (e) => (e.montant ? fcfa(e.montant) : '') },
        { titre: 'Facture', cellule: (e) => <Document fichier={e.fichier} pdf={e.pdf} /> },
      ]} />
    </>
  );
}

// ---------- Signalements des conducteurs ----------

const CHAMPS_VALIDATION = [
  { nom: 'montant', label: 'Montant (FCFA)', type: 'nombre' as const, facultatif: true, aide: 'Réparation, amende, franchise… Laissez vide si rien n’est à payer.' },
  { nom: 'charge', label: 'Qui paie ce montant', type: 'choix' as const, valeur: 'entreprise', options: [
    { valeur: 'entreprise', label: 'L’entreprise' }, { valeur: 'conducteur', label: 'Le conducteur, qui devra rembourser' },
  ] },
];

// Pour le gestionnaire : chaque problème signalé, à valider (il rejoint les incidents de la moto) ou à rejeter
export function SignalementsATraiter({ signalements }: { signalements: SignalementEnAttente[] }) {
  if (!signalements.length) return null;
  return (
    <section className="bloc alerte-bloc">
      <div className="bloc-titre"><h2>Signalé par le conducteur</h2><span className="statut attention">{signalements.length} à traiter</span></div>
      <ul className="journal">
        {signalements.map((s) => (
          <li key={s.id}>
            <span className="pastille attention"><Icone nom="alerte" /></span>
            <div>
              <strong>{TYPES_SIGNALEMENT[s.type]}, le {date(s.date)}</strong>
              <span>{s.description}</span>
              <span className="doux petit">
                {[`Par ${s.conducteur}`, s.lieu, `envoyé le ${dateHeure(s.creeLe)}`].filter(Boolean).join(', ')}
                {s.fichier && <> · <a href={`/api/fichiers/${s.fichier}`} target="_blank" rel="noreferrer">{s.pdf ? 'Voir le PDF' : 'Voir la photo'}</a></>}
              </span>
              <span className="actions">
                <Action bouton="Valider" icone="valide" style="principal" chemin={`signalements/${s.id}/valider`} valider="Ajouter aux incidents" fait="Signalement validé"
                  titre="Valider ce signalement ?" texte="Il rejoint les accidents et infractions de la moto. Le conducteur est prévenu." champs={CHAMPS_VALIDATION} />
                <Action bouton="Rejeter" style="leger" chemin={`signalements/${s.id}/rejeter`} valider="Rejeter" fait="Signalement rejeté"
                  titre="Rejeter ce signalement ?" texte="Le conducteur verra le motif." champs={[{ nom: 'motif', label: 'Motif', type: 'texte' }]} />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Pour le conducteur : le bouton pour signaler, et ce qu'il a déjà envoyé
export function SignalerProbleme() {
  return (
    <Action bouton="Signaler un problème" icone="alerte" valider="Envoyer au gestionnaire" fait="C’est envoyé au gestionnaire" chemin="conducteur/signalements"
      texte="Une panne, un accident, un contrôle de police ? Prévenez le gestionnaire. Une photo l’aide à comprendre."
      champs={[
        { nom: 'type', label: 'Quoi', type: 'choix', options: Object.entries(TYPES_SIGNALEMENT).map(([valeur, label]) => ({ valeur, label })) },
        { nom: 'description', label: 'Ce qui s’est passé', type: 'texte' },
        { nom: 'lieu', label: 'Où', facultatif: true },
        { nom: 'date', label: 'Quand', type: 'date', facultatif: true, aide: 'Laissez vide si c’est aujourd’hui.' },
        { nom: 'fichier', label: 'Photo', type: 'fichier', facultatif: true },
      ]} />
  );
}

const ETATS: Record<Signalement['statut'], [string, string]> = {
  en_attente: ['En attente du gestionnaire', 'attention'], valide: ['Pris en compte', 'bon'], rejete: ['Non retenu', 'neutre'],
};

export function MesSignalements({ liste }: { liste: Signalement[] }) {
  if (!liste.length) return null;
  return (
    <ul className="journal">
      {liste.map((s) => (
        <li key={s.id}>
          <span className={`pastille ${ETATS[s.statut][1]}`}><Icone nom={s.statut === 'valide' ? 'valide' : 'alerte'} /></span>
          <div>
            <strong>{TYPES_SIGNALEMENT[s.type]}, le {date(s.date)}</strong>
            <span>{s.description}</span>
            <span><span className={`statut ${ETATS[s.statut][1]}`}>{ETATS[s.statut][0]}</span></span>
            {s.motif && <span className="doux petit">Motif : {s.motif}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------- Rentabilité d'une moto ----------

// Un frais : précédé de « − », sauf s’il est nul
const moins = (n: number) => (n ? `− ${fcfa(n)}` : fcfa(0));

export function BlocRentabilite({ r }: { r: Rentabilite }) {
  const frais = r.papiers + r.entretien + r.incidents;
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Rentabilité</h2>
        <span className={`statut ${r.resultat >= 0 ? 'bon' : 'mauvais'}`}>{r.resultat >= 0 ? 'Rapporte' : 'Coûte'} {fcfa(Math.abs(r.resultat))}</span>
      </div>
      <Chiffres liste={[
        { label: 'Commission', valeur: fcfa(r.commission) },
        { label: 'Frais opérateur', valeur: moins(r.fraisOperateur) },
        { label: 'Papiers', valeur: moins(r.papiers) },
        { label: 'Entretien', valeur: moins(r.entretien) },
        { label: 'Incidents', valeur: moins(r.incidents) },
        { label: 'Résultat', valeur: fcfa(r.resultat), alerte: r.resultat < 0 },
        ...(r.aRecuperer > 0 ? [{ label: 'À récupérer des conducteurs', valeur: fcfa(r.aRecuperer) }] : []),
      ]} />
      <p className="doux petit">
        Depuis le début : {fcfa(r.encaisse)} encaissés, dont {fcfa(r.partInvestisseur)} pour l’investisseur.
        {frais > 0 ? ' Les papiers, l’entretien et les incidents payés par l’entreprise sont déduits.' : ' Aucun frais noté pour l’instant.'}
      </p>
    </section>
  );
}

// ---------- Fiabilité d'un conducteur ----------

const NIVEAUX: Record<Fiabilite['niveau'], [string, string]> = {
  bon: ['Fiable', 'bon'], surveiller: ['À surveiller', 'attention'], risque: ['À risque', 'mauvais'], nouveau: ['Nouveau', 'neutre'],
};

export function PastilleFiabilite({ f, details }: { f: Fiabilite; details?: boolean }) {
  const [nom, couleur] = NIVEAUX[f.niveau];
  return (
    <span className="fiabilite">
      <span className={`statut ${couleur}`} title={f.raisons.join(' · ')}>{nom}</span>
      {details && <span className="doux petit">{f.raisons.join(' · ')}</span>}
    </span>
  );
}

// ---------- Prévision des encaissements ----------

export function BlocPrevision({ p }: { p: Prevision }) {
  const max = Math.max(...p.semaines.map((s) => s.attendu), 1);
  const jour = (d: string) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(new Date(d).getTime() + 6 * JOUR));
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <div>
          <h2>Prévision des encaissements</h2>
          <p className="doux petit">
            Ce que les contrats en cours doivent encore payer, avance déduite.
            {p.taux !== null && ` « Probable » suit le taux des 7 dernières semaines terminées : ${p.taux} % de l’attendu est arrivé.`}
          </p>
        </div>
      </div>
      <Chiffres liste={[
        { label: '4 prochaines semaines', valeur: fcfa(p.quatre.attendu) },
        ...(p.quatre.probable !== null ? [{ label: 'Probable sur 4 semaines', valeur: fcfa(p.quatre.probable) }] : []),
        { label: '12 prochaines semaines', valeur: fcfa(p.douze.attendu) },
        ...(p.douze.probable !== null ? [{ label: 'Probable sur 12 semaines', valeur: fcfa(p.douze.probable) }] : []),
        ...(p.arriere > 0 ? [{ label: 'Retards encore dus', valeur: fcfa(p.arriere), alerte: true }] : []),
      ]} />
      <ol className="prevision" aria-label="Attendu semaine par semaine">
        {p.semaines.map((s) => (
          <li key={s.debut} title={`Semaine du samedi ${jour(s.debut)} : ${fcfa(s.attendu)}`}>
            <i style={{ height: `${Math.max((s.attendu / max) * 100, 2)}%` }} />
            <span>{jour(s.debut)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Un lien vers une moto, pour les listes de l'accueil
export const LienMoto = ({ id }: { id: string }) => <Link className="bouton petit" href={`/motos/${id}`} prefetch={false}>Ouvrir</Link>;
