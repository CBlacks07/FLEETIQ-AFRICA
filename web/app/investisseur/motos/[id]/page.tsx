import { Carnet, Chiffres, Retour, StatutDeMoto, Telephone, Vide } from '@/composants/affichage';
import { Galerie } from '@/composants/galerie';
import { EntretiensLecture, ListePapiers } from '@/composants/suivi';
import { api } from '@/lib/api';
import { date, fcfa, MODES, rythme } from '@/lib/format';
import type { FicheMotoInvestisseur, Paiement } from '@/lib/types';

export const metadata = { title: 'Fiche moto' };

function Paiements({ liste }: { liste: Paiement[] }) {
  return (
    <table>
      <thead><tr><th>Date</th><th>Moyen</th><th className="nombre">Montant</th></tr></thead>
      <tbody>
        {liste.map((p) => (
          <tr key={p.id}>
            <td>{date(p.date)}</td>
            <td>{MODES[p.mode]}</td>
            <td className="nombre">
              <strong className={p.annule ? 'barre-texte' : undefined}>{fcfa(p.montant)}</strong>
              {p.annule ? <div><span className="statut mauvais">Annulé</span></div>
                : !!p.recu?.surplus && <div className="doux petit">{fcfa(p.montant - p.recu.surplus)} + {fcfa(p.recu.surplus)} d’avance</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function PageMoto({ params }: { params: Promise<{ id: string }> }) {
  const m = await api<FicheMotoInvestisseur>(`investisseur/motos/${encodeURIComponent((await params).id)}`);
  const actuel = m.conducteur ? m.conducteurs[0] : undefined;
  const anciens = m.conducteurs.slice(actuel ? 1 : 0);
  return (
    <>
      <Retour lien="/investisseur">Toutes mes motos</Retour>
      <div className="bloc-titre">
        <h1><span className="plaque">{m.plaque}</span></h1>
        <StatutDeMoto statut={m.statut} />
      </div>
      <Galerie photos={m.photos} plaque={m.plaque} />
      <section className="semaine">
        <div><h2>Reste à recevoir sur cette moto</h2><p className="du">{fcfa(m.resteARecevoir)}</p></div>
        <Chiffres liste={[
          { label: 'Déjà reçu', valeur: fcfa(m.sommesReglees) },
          { label: 'Part gagnée', valeur: fcfa(m.partAcquise) },
          { label: 'Revenus à venir', valeur: fcfa(m.revenusAVenir) },
          { label: 'Prix d’achat', valeur: fcfa(m.prixAchat) },
        ]} />
      </section>
      <section className="bloc">
        <h2>Conducteur</h2>
        {m.conducteur && actuel
          ? <p><strong>{m.conducteur.nom}</strong>, <Telephone numero={m.conducteur.telephone} /><br /><span className="doux">Contrat commencé le {date(actuel.du)}</span></p>
          : <p className="doux">{m.statut === 'cedee' ? 'Le contrat est entièrement payé, la moto appartient au conducteur.' : 'Pas de conducteur en ce moment.'}</p>}
        {anciens.length > 0 && (
          <div>
            <p className="doux">{m.statut === 'cedee' ? 'Conducteurs' : 'Avant'}</p>
            <ul>{anciens.map((c) => <li key={c.du}>{c.nom}, {c.au ? `du ${date(c.du)} au ${date(c.au)}` : `depuis le ${date(c.du)}`}</li>)}</ul>
          </div>
        )}
      </section>
      {m.semainesTotal > 0 && (
        <section className="bloc">
          <h2>Remboursement du conducteur</h2>
          <div className="progres">
            <span>{m.semainesPayees} semaines payées sur {m.semainesTotal}</span>
            <div className="barre" aria-hidden><div style={{ width: `${(m.semainesPayees / m.semainesTotal) * 100}%` }} /></div>
          </div>
          <Chiffres liste={[
            { label: 'Total payé', valeur: fcfa(m.totalPaye) },
            { label: 'Reste à payer', valeur: fcfa(m.resteAPayer) },
            { label: 'Retard', valeur: fcfa(m.retard), alerte: m.retard > 0 },
            { label: 'Avance', valeur: fcfa(m.surplus) },
            ...(m.finPrevue && m.semainesRestantes > 0 ? [
              { label: 'Fin prévue', valeur: date(m.finPrevue) },
              { label: 'Rythme', valeur: rythme(m.semainesEnRetard, m.semainesDAvance), alerte: m.semainesEnRetard > 0 },
            ] : []),
          ]} />
          <Carnet echeances={m.echeances} enCours={m.conducteur !== null} />
        </section>
      )}
      <section className="bloc">
        <h2>Papiers de la moto</h2>
        <ListePapiers papiers={m.papiers} vide="Les papiers de cette moto n’ont pas encore été ajoutés." />
      </section>
      <section className="bloc">
        <h2>Entretien</h2>
        <EntretiensLecture entretiens={m.entretiens} />
      </section>
      <section className="bloc">
        <h2>Paiements</h2>
        {m.paiements.length ? <Paiements liste={m.paiements.slice(0, 10)} /> : <Vide icone="billet">Aucun paiement pour l’instant.</Vide>}
        {m.paiements.length > 10 && <details><summary>Voir les paiements plus anciens ({m.paiements.length - 10})</summary><Paiements liste={m.paiements.slice(10)} /></details>}
      </section>
    </>
  );
}
