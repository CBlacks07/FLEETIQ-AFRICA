import { fcfa } from '@/lib/format';
import type { PeriodeEncaissement } from '@/lib/types';

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

// Le numéro de la semaine (norme ISO), compté sur le samedi de l'échéance
function numeroSemaine(debut: string) {
  const d = new Date(new Date(debut).getTime() + 6 * 86_400_000);
  const jeudi = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 4 - (d.getUTCDay() || 7)));
  return Math.ceil(((jeudi.getTime() - Date.UTC(jeudi.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
}

// Des graduations rondes : 0, 0,8 M, 1,6 M, 2,4 M
function graduation(max: number) {
  const brut = max / 3;
  const puissance = 10 ** Math.floor(Math.log10(brut || 1));
  const pas = [1, 2, 2.5, 5, 10].map((x) => x * puissance).find((x) => x >= brut) ?? brut;
  return pas;
}

const court = (n: number) => n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n);

export function GraphiqueEncaissements({ periodes, vue }: { periodes: PeriodeEncaissement[]; vue: 'semaines' | 'mois' }) {
  const pas = graduation(Math.max(1, ...periodes.map((p) => Math.max(p.attendu, p.mobile + p.especes))));
  const haut = pas * 3;
  const pct = (n: number) => `${Math.min(100, (n / haut) * 100)}%`;
  const nom = (p: PeriodeEncaissement) => vue === 'semaines' ? `S${numeroSemaine(p.debut)}` : MOIS[new Date(p.debut).getUTCMonth()]!;
  const longNom = (p: PeriodeEncaissement) => vue === 'semaines' ? `Semaine ${numeroSemaine(p.debut)}` : `${MOIS[new Date(p.debut).getUTCMonth()]} ${new Date(p.debut).getUTCFullYear()}`;
  const total = periodes.slice(0, -1);
  const attendu = total.reduce((a, p) => a + p.attendu, 0);
  // Le taux dit quelle part de l'attendu est arrivée : une avance ou un retard rattrapé
  // ne compte pas au-delà de ce que la période attendait, sinon le taux dépasse 100 %
  const couvert = total.reduce((a, p) => a + Math.min(p.attendu, p.mobile + p.especes), 0);
  const enPlus = total.reduce((a, p) => a + Math.max(0, p.mobile + p.especes - p.attendu), 0);
  return (
    <>
      <div className="graphique" aria-hidden>
        <div className="graduations">{[3, 2, 1, 0].map((i) => <span key={i}>{court(pas * i)}</span>)}</div>
        <ol className="barres">
          {periodes.map((p, i) => {
            const enCours = i === periodes.length - 1;
            return (
              <li key={p.debut} tabIndex={0} className={enCours ? 'en-cours' : undefined} style={{ '--i': i } as React.CSSProperties}>
                <span className="attendu" style={{ height: pct(p.attendu) }} />
                <span className="pile-barre" style={{ height: pct(p.mobile + p.especes) }}>
                  <span className="especes" style={{ flexGrow: p.especes }} />
                  <span className="momo" style={{ flexGrow: p.mobile }} />
                </span>
                <span className="info">
                  <strong>{longNom(p)}{enCours ? ', en cours' : ''}</strong>
                  <span><i className="momo" />Mobile money {fcfa(p.mobile)}</span>
                  <span><i className="especes" />Espèces {fcfa(p.especes)}</span>
                  <span><i className="attendu" />Attendu {fcfa(p.attendu)}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <span />
        <ol className="etiquettes">{periodes.map((p, i) => <li key={p.debut} className={i === periodes.length - 1 ? 'en-cours' : undefined}>{nom(p)}</li>)}</ol>
      </div>
      <div className="cache"><table>
        <caption>Encaissements par {vue === 'semaines' ? 'semaine' : 'mois'}</caption>
        <thead><tr><th>Période</th><th>Mobile money</th><th>Espèces</th><th>Attendu</th></tr></thead>
        <tbody>{periodes.map((p) => <tr key={p.debut}><td>{longNom(p)}</td><td>{fcfa(p.mobile)}</td><td>{fcfa(p.especes)}</td><td>{fcfa(p.attendu)}</td></tr>)}</tbody>
      </table></div>
      <p className="doux petit">
        {attendu > 0 ? <>Taux moyen sur les {total.length} {vue === 'semaines' ? 'semaines terminées' : 'mois terminés'} : <strong>{Math.round((couvert / attendu) * 100)} %</strong> de l’attendu est arrivé. </> : null}
        {attendu > 0 && enPlus > 0 ? <>En plus : {fcfa(enPlus)} d’avance ou de retard rattrapé. </> : null}
        {vue === 'semaines' ? 'La semaine en cours n’est pas terminée.' : 'Le mois en cours n’est pas terminé.'}
      </p>
    </>
  );
}
