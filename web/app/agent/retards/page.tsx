import { Action } from '@/composants/action';
import { Telephone, Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { api } from '@/lib/api';
import { date, fcfa } from '@/lib/format';
import { RelanceSms, dernierSms } from '@/composants/relance-sms';
import type { Retard } from '@/lib/types';

export const metadata = { title: 'Retards' };

export default async function Retards() {
  const retards = await api<Omit<Retard, 'investisseur'>[]>('retards');
  return (
    <>
      <h1>Conducteurs en retard</h1>
      {!retards.length && <section className="bloc"><Vide icone="valide">Aucun retard. Tous les conducteurs sont à jour.</Vide></section>}
      {retards.map((r) => (
        <section className="bloc" key={r.contrat}>
          <div className="bloc-titre"><h2>{r.conducteur.nom}</h2><strong className="rouge somme">{fcfa(r.total)}</strong></div>
          <p>
            <span className="plaque">{r.plaque}</span> <Telephone numero={r.conducteur.telephone} />
            {r.moteurCoupe && <> <span className="statut attention">Moteur coupé</span></>}
          </p>
          <p className="doux">
            {r.depuis ? `En retard depuis le ${date(r.depuis)}.` : 'Il ne reste que des pénalités.'}{' '}
            {r.derniereRelance ? `Dernière relance le ${date(r.derniereRelance)}.` : 'Jamais relancé.'} {dernierSms(r, date)}
          </p>
          <div className="actions">
            <RelanceSms r={r} />
            <a className="bouton principal" href={`tel:${r.conducteur.telephone}`}><Icone nom="appeler" />Appeler</a>
            <Action bouton="Noter une relance" valider="Noter la relance" fait="Relance notée" chemin={`motos/${r.moto}/evenements`} fixe={{ type: 'relance' }}
              champs={[{ nom: 'note', label: 'Ce que le conducteur a répondu', type: 'texte' }]} />
          </div>
        </section>
      ))}
    </>
  );
}
