import { Action } from './action';
import { Vide } from './affichage';
import { Icone } from './icone';
import { Tableau } from './tableau';
import { date, dateHeure, fcfa } from '@/lib/format';
import type { EntretienMoto, IncidentMoto, PapierMoto } from '@/lib/types';

export const TYPES_PAPIER: Record<PapierMoto['type'], string> = {
  assurance: 'Assurance', carte_grise: 'Carte grise', visite_technique: 'Visite technique', vignette: 'Vignette', autre: 'Autre pièce',
};
export const TYPES_INCIDENT: Record<IncidentMoto['type'], string> = {
  accident: 'Accident', infraction: 'Infraction', vol: 'Vol', panne: 'Panne', autre: 'Autre',
};
export const TYPES_ENTRETIEN: Record<EntretienMoto['type'], string> = {
  vidange: 'Vidange', pneus: 'Pneus', freins: 'Freins', revision: 'Révision', reparation: 'Réparation', autre: 'Autre',
};
// Les papiers que chaque moto doit avoir : une ligne même s'ils manquent
const ESSENTIELS: PapierMoto['type'][] = ['assurance', 'carte_grise', 'visite_technique', 'vignette'];
const BIENTOT = 30 * 86_400_000;

export const nomPapier = (p: Pick<PapierMoto, 'type' | 'libelle'>) => (p.type === 'autre' ? p.libelle ?? 'Autre pièce' : TYPES_PAPIER[p.type]);

export function Document({ fichier, pdf }: { fichier: string | null; pdf: boolean | null }) {
  if (!fichier) return <span className="doux">Aucun</span>;
  return <a href={`/api/fichiers/${fichier}`} target="_blank" rel="noreferrer"><Icone nom={pdf ? 'fichier' : 'photo'} />{pdf ? 'PDF' : 'Photo'}</a>;
}

export function Validite({ p }: { p: Pick<PapierMoto, 'fin'> }) {
  if (!p.fin) return <span className="statut neutre">Sans date de fin</span>;
  const reste = Date.parse(`${p.fin}T23:59:59Z`) - Date.now();
  if (reste < 0) return <span className="statut mauvais">Expiré le {date(p.fin)}</span>;
  if (reste < BIENTOT) return <span className="statut attention">Expire le {date(p.fin)}</span>;
  return <span className="statut bon">Valable jusqu’au {date(p.fin)}</span>;
}

// Assurance, carte grise et autres pièces : le dernier enregistré de chaque sorte, puis tout l'historique
export function PapiersMoto({ moto, papiers }: { moto: string; papiers: PapierMoto[] }) {
  const derniers = new Map<string, PapierMoto>();
  for (const p of papiers) {
    const cle = p.type === 'autre' ? `autre:${(p.libelle ?? '').toLowerCase()}` : p.type;
    if (!derniers.has(cle)) derniers.set(cle, p);
  }
  const lignes = [
    ...ESSENTIELS.map((t) => derniers.get(t) ?? { type: t, manquant: true as const }),
    ...[...derniers.values()].filter((p) => p.type === 'autre'),
  ];
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Papiers de la moto</h2>
        <Action bouton="Ajouter un papier" icone="fichier" style="leger" valider="Enregistrer" fait="Papier enregistré" chemin={`motos/${moto}/papiers`}
          texte="Un papier renouvelé s’ajoute : l’ancien reste dans l’historique."
          champs={[
            { nom: 'type', label: 'Quel papier', type: 'choix', options: Object.entries(TYPES_PAPIER).map(([valeur, label]) => ({ valeur, label })) },
            { nom: 'libelle', label: 'Nom de la pièce', facultatif: true, aide: 'Seulement pour « Autre pièce », par exemple « Attestation de vente ».' },
            { nom: 'numero', label: 'Numéro', facultatif: true, aide: 'Numéro de police, de carte grise…' },
            { nom: 'organisme', label: 'Assureur ou organisme', facultatif: true },
            { nom: 'debut', label: 'Valable à partir du', type: 'date', facultatif: true },
            { nom: 'fin', label: 'Valable jusqu’au', type: 'date', facultatif: true },
            { nom: 'montant', label: 'Montant payé (FCFA)', type: 'nombre', facultatif: true, aide: 'Prime d’assurance, prix de la vignette…' },
            { nom: 'fichier', label: 'Photo ou PDF du papier', type: 'fichier', facultatif: true },
            { nom: 'note', label: 'Note', type: 'texte', facultatif: true },
          ]} />
      </div>
      <Tableau lignes={lignes} cle={(p) => ('manquant' in p ? p.type : p.id)} colonnes={[
        { titre: 'Papier', cellule: (p) => <strong>{'manquant' in p ? TYPES_PAPIER[p.type] : nomPapier(p)}</strong> },
        { titre: 'Numéro', cellule: (p) => ('manquant' in p ? '' : [p.numero, p.organisme].filter(Boolean).join(', ')) },
        { titre: 'Validité', cellule: (p) => ('manquant' in p ? <span className="statut neutre">Pas encore enregistré</span> : <Validite p={p} />) },
        { titre: 'Document', cellule: (p) => ('manquant' in p ? '' : <Document fichier={p.fichier} pdf={p.pdf} />) },
      ]} />
      {papiers.length > 0 && (
        <details>
          <summary>Tout l’historique des papiers ({papiers.length})</summary>
          <Tableau lignes={papiers} cle={(p) => p.id} colonnes={[
            { titre: 'Ajouté le', cellule: (p) => <span className="insecable">{dateHeure(p.creeLe)}</span> },
            { titre: 'Papier', cellule: (p) => <span><strong>{nomPapier(p)}</strong>{p.note && <><br /><span className="doux petit">{p.note}</span></>}</span> },
            { titre: 'Numéro', cellule: (p) => [p.numero, p.organisme].filter(Boolean).join(', ') },
            { titre: 'Période', cellule: (p) => [p.debut && `du ${date(p.debut)}`, p.fin && `au ${date(p.fin)}`].filter(Boolean).join(' ') },
            { titre: 'Montant', nombre: true, cellule: (p) => (p.montant ? fcfa(p.montant) : '') },
            { titre: 'Document', cellule: (p) => <Document fichier={p.fichier} pdf={p.pdf} /> },
            { titre: 'Par', cellule: (p) => p.auteur },
          ]} />
        </details>
      )}
    </section>
  );
}

// Un montant mis à la charge du conducteur : à rembourser, ou remboursé
export function Remboursement({ i }: { i: Pick<IncidentMoto, 'aRembourser' | 'rembourseLe' | 'montant'> }) {
  if (!i.aRembourser) return null;
  return i.rembourseLe
    ? <span className="statut bon">Remboursé par le conducteur le {date(i.rembourseLe)}</span>
    : <span className="statut attention">{fcfa(i.montant ?? 0)} à rembourser par le conducteur</span>;
}

// Accidents, infractions, vols, pannes : avec le conducteur qui avait la moto ce jour-là
export function IncidentsMoto({ moto, incidents }: { moto: string; incidents: IncidentMoto[] }) {
  const total = incidents.reduce((s, i) => s + (i.montant ?? 0), 0);
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Accidents et infractions</h2>
        <Action bouton="Noter un incident" icone="alerte" style="leger" valider="Enregistrer" fait="Incident noté" chemin={`motos/${moto}/incidents`}
          texte="Le conducteur qui avait la moto ce jour-là est retrouvé tout seul."
          champs={[
            { nom: 'type', label: 'Quoi', type: 'choix', options: Object.entries(TYPES_INCIDENT).map(([valeur, label]) => ({ valeur, label })) },
            { nom: 'date', label: 'Date', type: 'date' },
            { nom: 'lieu', label: 'Lieu', facultatif: true },
            { nom: 'description', label: 'Ce qui s’est passé', type: 'texte' },
            { nom: 'montant', label: 'Montant (FCFA)', type: 'nombre', facultatif: true, aide: 'Amende, réparation, franchise…' },
            { nom: 'charge', label: 'Qui paie ce montant', type: 'choix', valeur: 'entreprise', options: [
              { valeur: 'entreprise', label: 'L’entreprise' }, { valeur: 'conducteur', label: 'Le conducteur, qui devra rembourser' },
            ], aide: 'Si le conducteur paie, le montant reste sur sa fiche jusqu’à ce que vous notiez le remboursement.' },
            { nom: 'fichier', label: 'Photo, constat ou procès-verbal', type: 'fichier', facultatif: true },
          ]} />
      </div>
      {!incidents.length && <Vide icone="alerte">Aucun accident ni infraction.</Vide>}
      {incidents.length > 0 && (
        <p className="doux">
          {incidents.length} en tout : {Object.entries(TYPES_INCIDENT)
            .map(([t, nom]) => [nom, incidents.filter((i) => i.type === t).length] as const)
            .filter(([, n]) => n > 0).map(([nom, n]) => `${n} ${nom.toLowerCase()}${n > 1 && !nom.endsWith('s') ? 's' : ''}`).join(', ')}
          {total > 0 && `, ${fcfa(total)} de frais`}.
        </p>
      )}
      <ul className="journal">
        {incidents.map((i) => (
          <li key={i.id}>
            <span className={`pastille ${i.type === 'accident' || i.type === 'vol' ? 'mauvais' : 'attention'}`}><Icone nom="alerte" /></span>
            <div>
              <div className="bloc-titre">
                <strong>{TYPES_INCIDENT[i.type]}, le {date(i.date)}</strong>
                {i.montant ? <span>{fcfa(i.montant)}</span> : null}
              </div>
              <span>{i.description}</span>
              {i.aRembourser && <span><Remboursement i={i} /></span>}
              <span className="doux petit">
                {[i.conducteur ? `Conducteur : ${i.conducteur}` : 'Pas de conducteur ce jour-là', i.lieu].filter(Boolean).join(', ')}
                {i.fichier && <> · <a href={`/api/fichiers/${i.fichier}`} target="_blank" rel="noreferrer">{i.pdf ? 'Voir le PDF' : 'Voir la photo'}</a></>}
              </span>
              <span className="doux petit">Noté le {dateHeure(i.creeLe)} par {i.auteur}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Vidanges, pneus, réparations : ce que coûte chaque moto, et quand la faire repasser au garage
export function EntretiensMoto({ moto, entretiens }: { moto: string; entretiens: EntretienMoto[] }) {
  const total = entretiens.reduce((s, e) => s + (e.montant ?? 0), 0);
  // Le prochain passage est celui prévu au dernier entretien
  const prochain = entretiens[0]?.prochain ?? null;
  const enRetard = prochain !== null && Date.parse(`${prochain}T23:59:59Z`) < Date.now();
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Entretien</h2>
        <Action bouton="Noter un entretien" icone="reglages" style="leger" valider="Enregistrer" fait="Entretien noté" chemin={`motos/${moto}/entretiens`}
          texte="Donnez la date du prochain passage : vous serez prévenu une semaine avant."
          champs={[
            { nom: 'type', label: 'Quoi', type: 'choix', options: Object.entries(TYPES_ENTRETIEN).map(([valeur, label]) => ({ valeur, label })) },
            { nom: 'date', label: 'Fait le', type: 'date' },
            { nom: 'kilometrage', label: 'Kilomètres au compteur', facultatif: true },
            { nom: 'prestataire', label: 'Garage ou mécanicien', facultatif: true },
            { nom: 'description', label: 'Détail', type: 'texte', facultatif: true, aide: 'Pièces changées, travaux faits…' },
            { nom: 'montant', label: 'Coût (FCFA)', type: 'nombre', facultatif: true },
            { nom: 'prochain', label: 'Prochain passage prévu le', type: 'date', facultatif: true },
            { nom: 'fichier', label: 'Photo ou PDF de la facture', type: 'fichier', facultatif: true },
          ]} />
      </div>
      {entretiens.length > 0 && (
        <p className="doux">
          {entretiens.length} passage{entretiens.length > 1 ? 's' : ''} au garage{total > 0 && `, ${fcfa(total)} en tout`}.
          {prochain && <> Prochain passage {enRetard ? <span className="statut mauvais">prévu le {date(prochain)}, en retard</span> : <strong>le {date(prochain)}</strong>}.</>}
        </p>
      )}
      {entretiens.length ? (
        <Tableau lignes={entretiens} cle={(e) => e.id} colonnes={[
          { titre: 'Date', cellule: (e) => <span className="insecable">{date(e.date)}</span> },
          { titre: 'Quoi', cellule: (e) => <span><strong>{TYPES_ENTRETIEN[e.type]}</strong>{e.description && <><br /><span className="doux petit">{e.description}</span></>}</span> },
          { titre: 'Kilomètres', nombre: true, cellule: (e) => (e.kilometrage !== null ? `${e.kilometrage.toLocaleString('fr-FR')} km` : '') },
          { titre: 'Garage', cellule: (e) => e.prestataire ?? '' },
          { titre: 'Coût', nombre: true, cellule: (e) => (e.montant ? fcfa(e.montant) : '') },
          { titre: 'Facture', cellule: (e) => <Document fichier={e.fichier} pdf={e.pdf} /> },
        ]} />
      ) : <Vide icone="reglages">Aucun entretien noté.</Vide>}
    </section>
  );
}
