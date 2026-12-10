import Link from 'next/link';
import { Action } from '@/composants/action';
import { Chiffres, Entete, LienConducteur, Plaque, Telephone, Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { RelanceSms, dernierSms } from '@/composants/relance-sms';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { date, fcfa } from '@/lib/format';
import type { Retard } from '@/lib/types';

export const metadata = { title: 'Retards' };

function Actions({ r }: { r: Retard }) {
  return (
    <div className="actions">
      <RelanceSms r={r} principal />
      <Action bouton="Relancé" titre={`Noter une relance de ${r.conducteur.nom}`} valider="Noter la relance" fait="Relance notée" style="leger" chemin={`motos/${r.moto}/evenements`} fixe={{ type: 'relance' }}
        champs={[{ nom: 'note', label: 'Ce que le conducteur a répondu', type: 'texte' }]} />
      {!r.moteurCoupe && <Action bouton="Moteur coupé" titre={`Noter une coupure, ${r.plaque}`} valider="Noter la coupure" fait="Coupure notée" style="danger" chemin={`motos/${r.moto}/evenements`} fixe={{ type: 'coupure' }}
        texte="Coupez d’abord le moteur sur la plateforme GPS. Le contrat passera en suspendu."
        champs={[{ nom: 'note', label: 'Note', type: 'texte', facultatif: true }]} />}
    </div>
  );
}

export default async function Retards() {
  const retards = await api<Retard[]>('retards');
  const total = (f: (r: Retard) => number) => fcfa(retards.reduce((s, r) => s + f(r), 0));
  if (!retards.length) {
    return <><Entete titre="Retards" /><section className="bloc"><Vide icone="valide">Aucun retard. Tous les conducteurs sont à jour.</Vide></section></>;
  }
  return (
    <>
      <Entete titre="Retards" texte="Les conducteurs qui doivent une semaine passée ou une pénalité.">
        <a className="bouton" href="/api/exports/retards"><Icone nom="fichier" />Exporter en Excel</a>
      </Entete>
      <section className="semaine">
        <div><h2>Total à récupérer</h2><p className="du">{total((r) => r.total)}</p></div>
        <Chiffres liste={[
          { label: 'Conducteurs', valeur: retards.length },
          { label: 'Semaines impayées', valeur: total((r) => r.retard) },
          { label: 'Pénalités', valeur: total((r) => r.penalites) },
        ]} />
      </section>
      <section className="bloc">
        <Tableau lignes={retards} cle={(r) => r.contrat} colonnes={[
          { titre: 'Conducteur', cellule: (r) => <span className="insecable"><LienConducteur c={r.conducteur} /><br /><Telephone numero={r.conducteur.telephone} /></span> },
          { titre: 'Moto', cellule: (r) => <span><Plaque id={r.moto} plaque={r.plaque} />{r.moteurCoupe && <><br /><span className="statut attention">Moteur coupé</span></>}</span> },
          { titre: 'Investisseur', cellule: (r) => <Link prefetch={false} href={`/investisseurs/${r.investisseur.id}`}>{r.investisseur.nom}</Link> },
          { titre: 'En retard depuis', cellule: (r) => <span>{r.depuis ? date(r.depuis) : 'Pénalité seule'}<br /><span className="doux petit">{r.derniereRelance ? `Relancé le ${date(r.derniereRelance)}` : 'Jamais relancé'}{dernierSms(r, date) && <><br />{dernierSms(r, date)}</>}</span></span> },
          { titre: 'Impayé', nombre: true, cellule: (r) => <span>{fcfa(r.retard)}{r.semainesEnRetard > 0 && <><br /><span className="petit doux">{r.semainesEnRetard} semaine{r.semainesEnRetard > 1 && 's'}</span></>}</span> },
          { titre: 'Pénalités', nombre: true, cellule: (r) => fcfa(r.penalites) },
          { titre: 'Total', nombre: true, cellule: (r) => <strong className="rouge">{fcfa(r.total)}</strong> },
          { titre: 'Actions', muet: true, cellule: (r) => <Actions r={r} /> },
        ]} />
      </section>
    </>
  );
}
