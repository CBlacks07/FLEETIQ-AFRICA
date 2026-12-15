import Link from 'next/link';
import { ACTIONS, Entete, Journal } from '@/composants/affichage';
import { api } from '@/lib/api';
import type { LigneJournal } from '@/lib/types';

export const metadata = { title: 'Journal' };
const LIMITE = 50;

type Choix = { id: string; nom: string }[];
interface ChoixJournal { investisseurs: Choix; motos: Choix; conducteurs: Choix; auteurs: Choix }

// Les filtres qui désignent une personne ou une moto
const PAR_ID = [
  ['investisseur', 'Investisseur', 'investisseurs'],
  ['moto', 'Moto', 'motos'],
  ['conducteur', 'Conducteur', 'conducteurs'],
  ['auteur', 'Fait par', 'auteurs'],
] as const;

type Filtres = Partial<Record<'action' | 'du' | 'au' | 'avant' | (typeof PAR_ID)[number][0], string>>;

export default async function PageJournal({ searchParams }: { searchParams: Promise<Filtres> }) {
  const f = await searchParams;
  const jour = /^\d{4}-\d{2}-\d{2}$/;
  const uuid = /^[0-9a-f-]{36}$/i;
  // On ne garde que les filtres bien formés
  const gardes: Filtres = {
    ...(f.action && f.action in ACTIONS && { action: f.action }),
    ...Object.fromEntries(PAR_ID.filter(([c]) => uuid.test(f[c] ?? '')).map(([c]) => [c, f[c]!])),
    ...(f.du && jour.test(f.du) && { du: f.du }),
    ...(f.au && jour.test(f.au) && { au: f.au }),
  };
  const requete = new URLSearchParams({ limite: String(LIMITE) });
  for (const [c, v] of Object.entries(gardes)) requete.set(c, v);
  if (gardes.du) requete.set('du', `${gardes.du}T00:00:00Z`);
  // Le dernier jour est compris
  if (gardes.au) requete.set('au', new Date(Date.parse(gardes.au) + 86_400_000).toISOString());
  if (f.avant && /^\d+$/.test(f.avant)) requete.set('avant', f.avant);

  const [lignes, choix] = await Promise.all([api<LigneJournal[]>(`journal?${requete}`), api<ChoixJournal>('journal/choix')]);
  const suite = new URLSearchParams({ ...gardes, avant: String(lignes.at(-1)?.id) });
  const filtre = Object.keys(gardes).length > 0;

  return (
    <>
      <Entete titre="Journal" texte="Tout ce qui a été fait, par qui et quand. Rien ne peut être effacé." />
      <form className="filtres">
        <div className="champ">
          <label htmlFor="action">Type</label>
          <select id="action" name="action" defaultValue={gardes.action ?? ''}>
            <option value="">Tout</option>
            {Object.entries(ACTIONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {PAR_ID.map(([cle, label, liste]) => (
          <div className="champ" key={cle}>
            <label htmlFor={cle}>{label}</label>
            <select id={cle} name={cle} defaultValue={gardes[cle] ?? ''}>
              <option value="">Tous</option>
              {choix[liste].map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </div>
        ))}
        <div className="champ"><label htmlFor="du">Du</label><input id="du" name="du" type="date" defaultValue={gardes.du} /></div>
        <div className="champ"><label htmlFor="au">Au <span className="doux">(inclus)</span></label><input id="au" name="au" type="date" defaultValue={gardes.au} /></div>
        <button className="bouton principal">Filtrer</button>
        {filtre && <Link className="bouton" href="/journal">Effacer les filtres</Link>}
      </form>
      <section className="bloc">
        {filtre && !lignes.length
          ? <p className="doux">Rien dans le journal pour ces filtres.</p>
          : <Journal lignes={lignes} max={10} />}
        {lignes.length === LIMITE && <p><Link className="bouton" href={`/journal?${suite}`}>Voir plus ancien</Link></p>}
      </section>
    </>
  );
}
