import { date, MODES, telephone } from '@/lib/format';
import type { ComptesReversement, ModeReversement } from '@/lib/types';
import { Icone } from './icone';

const ORDRE: ModeReversement[] = ['yas', 'flooz', 'banque'];

// Les modes qui ont un compte, l'habituel en premier
export function modesDisponibles(c: ComptesReversement): ModeReversement[] {
  return [c.modeReversement, ...ORDRE.filter((m) => m !== c.modeReversement)].filter((m) => c.comptes[m]);
}

export function compteLisible(c: ComptesReversement, m: ModeReversement) {
  const v = c.comptes[m];
  if (!v) return '';
  return m === 'banque' ? `${c.banque ?? 'Banque'}, ${v}` : telephone(v);
}

// Changé il y a moins de 7 jours : on vérifie avant d'envoyer
export function changeRecemment(c: ComptesReversement) {
  return c.comptesModifiesLe !== null && Date.now() - new Date(c.comptesModifiesLe).getTime() < 7 * 24 * 3600 * 1000;
}

export function ListeComptes({ c }: { c: ComptesReversement }) {
  return (
    <ul className="comptes-liste">
      {modesDisponibles(c).map((m) => (
        <li key={m}>
          <strong>{MODES[m]}</strong>
          <span className="reference">{compteLisible(c, m)}</span>
          {m === c.modeReversement && <span className="statut bon">Habituel</span>}
        </li>
      ))}
    </ul>
  );
}

// Ce qu'il faut savoir avant d'envoyer de l'argent sur ces comptes
export function AlertesComptes({ c, nom }: { c: ComptesReversement; nom: string }) {
  return (
    <>
      {changeRecemment(c) && (
        <p className="confiance danger"><Icone nom="alerte" />
          <span>Comptes changés le {date(c.comptesModifiesLe!)}. Appelez {nom} sur son numéro habituel pour confirmer avant d’envoyer.</span></p>
      )}
      {c.titulaire && (
        <p className="confiance attention"><Icone nom="alerte" />
          <span>Ces comptes sont au nom de <strong>{c.titulaire}</strong>, pas de {nom}.</span></p>
      )}
    </>
  );
}
