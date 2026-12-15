import Link from 'next/link';
import { Entete, LienConducteur, Plaque, Vide } from '@/composants/affichage';
import { AlertesComptes, compteLisible } from '@/composants/comptes';
import { Reverser } from '@/composants/reverser';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { date, fcfa, FREQUENCES, MODES } from '@/lib/format';
import type { AReverser } from '@/lib/types';

export const metadata = { title: 'À reverser' };

// La plus vieille somme de l'investisseur, et si elle attend trop (R8)
const attente = (i: AReverser) => Math.max(0, ...i.detail.map((d) => d.jours));
const tropLong = (i: AReverser) => i.seuil != null && attente(i) > i.seuil;

export default async function PageAReverser() {
  // Ceux qui attendent trop passent en premier
  const liste = (await api<AReverser[]>('a-reverser')).sort((a, b) => Number(tropLong(b)) - Number(tropLong(a)));
  const enRetard = liste.filter(tropLong).length;
  return (
    <>
      <Entete titre="À reverser" texte="La part des investisseurs sur les semaines déjà payées." />
      {liste.length > 0 && (
        <section className="semaine">
          <div><h2>Total à envoyer</h2><p className="du">{fcfa(liste.reduce((s, i) => s + i.total, 0))}</p></div>
          <p>Pour {liste.length} investisseur{liste.length > 1 && 's'}.{enRetard > 0 && <> <strong>{enRetard} attend{enRetard > 1 && 'ent'} depuis trop longtemps.</strong></>}</p>
        </section>
      )}
      {!liste.length && <section className="bloc"><Vide icone="valide">Rien à reverser. Tous les investisseurs ont reçu leur part.</Vide></section>}
      {liste.map((i) => (
        <section className="bloc" key={i.id}>
          <div className="entete">
            <div>
              <h2><Link prefetch={false} href={`/investisseurs/${i.id}`}>{i.nom}</Link></h2>
              <p>{MODES[i.modeReversement]} {compteLisible(i, i.modeReversement)}, {FREQUENCES[i.frequence].toLowerCase()}</p>
              {tropLong(i) && <p className="statut mauvais long">Attend depuis {attente(i)} jours, le délai est de {i.seuil} jours</p>}
            </div>
            <div className="actions"><strong className="somme">{fcfa(i.total)}</strong><Reverser investisseur={i.id} nom={i.nom} total={i.total} comptes={i} /></div>
          </div>
          <AlertesComptes c={i} nom={i.nom} />
          <details>
            <summary>Voir le détail ({i.detail.length})</summary>
            <Tableau lignes={i.detail} cle={(_, n) => n} colonnes={[
              { titre: 'Moto', cellule: (d) => <Plaque id={d.moto} plaque={d.plaque} /> },
              { titre: 'Conducteur', cellule: (d) => d.conducteur ? <LienConducteur c={d.conducteur} /> : <span className="doux">Inconnu</span> },
              { titre: 'Semaine', cellule: (d) => d.echeance },
              { titre: 'Payée le', cellule: (d) => date(d.depuis) },
              { titre: 'Attente', cellule: (d) => <span className={i.seuil != null && d.jours > i.seuil ? 'rouge' : undefined}>{d.jours ? `${d.jours} jour${d.jours > 1 ? 's' : ''}` : 'Aujourd’hui'}</span> },
              { titre: 'Part à reverser', nombre: true, cellule: (d) => <strong>{fcfa(d.montant)}</strong> },
            ]} />
          </details>
        </section>
      ))}
    </>
  );
}
