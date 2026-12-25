import Link from 'next/link';
import { Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { api } from '@/lib/api';
import { contient, fcfa, initiales } from '@/lib/format';
import type { Caisse, Encaissement } from '@/lib/types';
import { MontantAnime } from '@/composants/montant-anime';

export const metadata = { title: 'Encaisser' };

export default async function Accueil({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const [tous, caisse] = await Promise.all([api<Encaissement[]>('encaissements'), api<Caisse>('caisse')]);
  const liste = tous.filter((e) => !q || contient(q, e.plaque, e.conducteur.nom, e.conducteur.telephone));
  return (
    <>
      <h1>Encaisser</h1>
      <section className="semaine">
        <div><h2>Dans votre caisse</h2><p className="du"><MontantAnime valeur={caisse.total} /></p></div>
        {caisse.total > 0 && <p>À remettre au gestionnaire. <Link href="/agent/caisse">Voir le détail</Link></p>}
      </section>
      <section className="bloc">
        <h2>Choisissez un conducteur</h2>
        {(tous.length > 5 || q) && (
          <form className="filtres">
            <div className="champ"><label htmlFor="q">Nom, plaque ou téléphone</label><input id="q" name="q" type="search" defaultValue={q} /></div>
            <button className="bouton"><Icone nom="chercher" />Chercher</button>
          </form>
        )}
        {!liste.length && <Vide icone="conducteur">{q ? 'Personne ne correspond à cette recherche.' : 'Aucun conducteur n’est autorisé à payer en espèces.'}</Vide>}
        <ul className="a-faire">
          {liste.map((e) => (
            <li key={e.contrat}>
              <Link href={`/agent/encaisser/${e.contrat}`} prefetch={false}>
                <span className="initiales" aria-hidden>{initiales(e.conducteur.nom)}</span>
                <span>{e.conducteur.nom}<br /><span className="doux petit">{e.plaque}</span></span>
                <span className="droite">
                  {e.montantDu > 0 ? <strong>{fcfa(e.montantDu)}</strong> : <span className="statut bon">À jour</span>}
                  {e.retard > 0 && <><br /><span className="statut mauvais">En retard</span></>}
                </span>
                <Icone nom="suite" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <p className="doux petit">Un conducteur manque ? Le gestionnaire doit d’abord l’autoriser à payer en espèces.</p>
    </>
  );
}
