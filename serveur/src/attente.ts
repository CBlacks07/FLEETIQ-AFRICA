import type { Requeteur } from './bd.js';
import { chargerMotos, chargerReversements, compteInvestisseur } from './etats.js';

const JOUR = 86_400_000;

// R8 : une somme due attend trop longtemps. Le délai réglé vaut pour un investisseur payé chaque semaine ;
// payé chaque mois, on lui laisse un mois de plus ; payé à sa demande, il n'y a pas d'alerte
const MARGE: Record<string, number | null> = { semaine: 0, mois: 30, demande: null };

export async function delaiReversement(q: Requeteur): Promise<number> {
  const { rows: [p] } = await q.query('SELECT delai_reversement AS d FROM parametres');
  return p.d as number;
}

export const seuilAttente = (frequence: string, delai: number): number | null => {
  const marge = MARGE[frequence];
  return marge === null || marge === undefined ? null : delai + marge;
};

// Les investisseurs dont la plus vieille somme due dépasse le délai, la plus ancienne d'abord
export async function sommesQuiAttendent(q: Requeteur, maintenant: Date) {
  const delai = await delaiReversement(q);
  const motos = await chargerMotos(q, {}, maintenant);
  const revs = await chargerReversements(q);
  const { rows } = await q.query('SELECT u.id, u.nom, i.frequence FROM investisseur i JOIN utilisateur u ON u.id = i.id WHERE u.actif');
  return rows
    .map((i) => {
      const c = compteInvestisseur(motos.filter((m) => m.investisseur.id === i.id), revs.filter((r) => r.investisseur === i.id));
      const plusVieille = c.detail.reduce<Date | null>((min, d) => (!min || d.depuis < min ? d.depuis : min), null);
      const jours = plusVieille ? Math.floor((maintenant.getTime() - plusVieille.getTime()) / JOUR) : 0;
      return { id: i.id as string, nom: i.nom as string, total: c.aReverser, jours, seuil: seuilAttente(i.frequence, delai) };
    })
    .filter((i) => i.total > 0 && i.seuil !== null && i.jours > i.seuil)
    .sort((a, b) => b.jours - a.jours);
}
