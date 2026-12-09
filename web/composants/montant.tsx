'use client';

import { fcfa } from '@/lib/format';

interface Props { du: number; base: number; semaine: number; maximum: number; saisie: string; changer: (v: string) => void }

export const lireMontant = (saisie: string) => Number(saisie.replace(/[^0-9]/g, ''));

export function Montant({ du, base, semaine, maximum, saisie, changer }: Props) {
  const montant = lireMontant(saisie);
  const choix = [...new Set([0, 1, 2, 3].map((n) => Math.min(base + n * semaine, maximum)))];
  let effet = '';
  if (montant > maximum) effet = `Il reste ${fcfa(maximum)} à payer, pas plus.`;
  else if (montant > 0 && montant < du) effet = `Il restera ${fcfa(du - montant)} à payer.`;
  else if (montant > du && du > 0) effet = `${fcfa(du)} pour ce qui est dû et ${fcfa(montant - du)} d’avance.`;
  else if (montant > 0 && du === 0) effet = 'Tout compte comme avance sur les prochaines semaines.';
  return (
    <div className="champ">
      <label htmlFor="montant">Montant (FCFA)</label>
      <input id="montant" className="gros" inputMode="numeric" autoComplete="off" required value={saisie} onChange={(e) => changer(e.target.value)} />
      <div className="choix-montant">
        {choix.map((m) => (
          <button key={m} type="button" className="bouton leger" aria-pressed={m === montant} onClick={() => changer(String(m))}>{fcfa(m)}</button>
        ))}
      </div>
      <small aria-live="polite">{effet}</small>
    </div>
  );
}
