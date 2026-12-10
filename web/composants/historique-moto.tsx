import { Action } from './action';
import { Vide } from './affichage';
import { Icone } from './icone';
import { Tableau } from './tableau';
import { date, dateHeure, fcfa } from '@/lib/format';
import type { IncidentMoto, PapierMoto } from '@/lib/types';

export const TYPES_PAPIER: Record<PapierMoto['type'], string> = {
  assurance: 'Assurance', carte_grise: 'Carte grise', visite_technique: 'Visite technique', vignette: 'Vignette', autre: 'Autre pièce',
};
export const TYPES_INCIDENT: Record<IncidentMoto['type'], string> = {
  accident: 'Accident', infraction: 'Infraction', vol: 'Vol', panne: 'Panne', autre: 'Autre',
};
// Les papiers que chaque moto doit avoir : une ligne même s'ils manquent
const ESSENTIELS: PapierMoto['type'][] = ['assurance', 'carte_grise', 'visite_technique', 'vignette'];
const BIENTOT = 30 * 86_400_000;

const nomPapier = (p: PapierMoto) => (p.type === 'autre' ? p.libelle ?? 'Autre pièce' : TYPES_PAPIER[p.type]);

function Document({ fichier, pdf }: { fichier: string | null; pdf: boolean | null }) {
  if (!fichier) return <span className="doux">Aucun</span>;
  return <a href={`/api/fichiers/${fichier}`} target="_blank" rel="noreferrer"><Icone nom={pdf ? 'fichier' : 'photo'} />{pdf ? 'PDF' : 'Photo'}</a>;
}

function Validite({ p }: { p: PapierMoto }) {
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
