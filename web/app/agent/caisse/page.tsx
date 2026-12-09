import { Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { api } from '@/lib/api';
import { dateHeure, fcfa } from '@/lib/format';
import type { Caisse } from '@/lib/types';

export const metadata = { title: 'Ma caisse' };

interface Remise { date: string; total: number; paiements: number }

function Remises({ liste }: { liste: Remise[] }) {
  return (
    <ul className="journal">
      {liste.map((r) => (
        <li key={r.date}>
          <span className="pastille"><Icone nom="valide" /></span>
          <div>
            <div className="bloc-titre"><span>{dateHeure(r.date)}</span><strong>{fcfa(r.total)}</strong></div>
            <span className="doux petit">{r.paiements} paiement{r.paiements > 1 && 's'}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function MaCaisse() {
  const [caisse, remises] = await Promise.all([api<Caisse>('caisse'), api<Remise[]>('caisse/remises')]);
  return (
    <>
      <h1>Ma caisse</h1>
      <section className="semaine">
        <div><h2>À remettre au gestionnaire</h2><p className="du">{fcfa(caisse.total)}</p></div>
        <p>{caisse.total > 0 ? 'Le gestionnaire confirme dans l’application quand vous lui donnez l’argent, et votre caisse revient à zéro.' : 'Vous ne gardez pas d’argent.'}</p>
      </section>
      {caisse.paiements.length > 0 && (
        <section className="bloc">
          <h2>Encaissé</h2>
          <ul className="journal">
            {caisse.paiements.map((p) => (
              <li key={p.id}>
                <span className="pastille bon"><Icone nom="billet" /></span>
                <div>
                  <div className="bloc-titre"><strong>{p.conducteur}</strong><strong>{fcfa(p.montant)}</strong></div>
                  <span className="doux petit">{dateHeure(p.date)}, {p.plaque}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="bloc">
        <h2>Déjà remis</h2>
        {!remises.length && <Vide icone="caisse">Aucune remise pour l’instant.</Vide>}
        <Remises liste={remises.slice(0, 5)} />
        {remises.length > 5 && <details><summary>Voir les remises plus anciennes ({remises.length - 5})</summary><Remises liste={remises.slice(5)} /></details>}
      </section>
    </>
  );
}
