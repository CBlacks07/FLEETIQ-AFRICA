import Link from 'next/link';
import { ACTIONS, Entete, Journal } from '@/composants/affichage';
import { api } from '@/lib/api';
import type { LigneJournal } from '@/lib/types';

export const metadata = { title: 'Journal' };
const LIMITE = 50;

export default async function PageJournal({ searchParams }: { searchParams: Promise<{ action?: string; du?: string; au?: string; avant?: string }> }) {
  const { action, du, au, avant } = await searchParams;
  const filtres = new URLSearchParams({ limite: String(LIMITE) });
  const jour = /^\d{4}-\d{2}-\d{2}$/;
  if (action) filtres.set('action', action);
  if (du && jour.test(du)) filtres.set('du', `${du}T00:00:00Z`);
  // Le dernier jour est compris
  if (au && jour.test(au)) filtres.set('au', new Date(Date.parse(au) + 86_400_000).toISOString());
  if (avant && /^\d+$/.test(avant)) filtres.set('avant', avant);
  const lignes = await api<LigneJournal[]>(`journal?${filtres}`);
  const suite = new URLSearchParams({ ...(action && { action }), ...(du && { du }), ...(au && { au }), avant: String(lignes.at(-1)?.id) });
  return (
    <>
      <Entete titre="Journal" texte="Tout ce qui a été fait, par qui et quand. Rien ne peut être effacé." />
      <form className="filtres">
        <div className="champ">
          <label htmlFor="action">Type</label>
          <select id="action" name="action" defaultValue={action}>
            <option value="">Tout</option>
            {Object.entries(ACTIONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="champ"><label htmlFor="du">Du</label><input id="du" name="du" type="date" defaultValue={du} /></div>
        <div className="champ"><label htmlFor="au">Au</label><input id="au" name="au" type="date" defaultValue={au} /></div>
        <button className="bouton">Filtrer</button>
      </form>
      <section className="bloc">
        <Journal lignes={lignes} />
        {lignes.length === LIMITE && <p><Link className="bouton" href={`/journal?${suite}`}>Voir plus ancien</Link></p>}
      </section>
    </>
  );
}
