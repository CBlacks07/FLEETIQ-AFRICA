import Link from 'next/link';
import { AjouterMoto } from '@/composants/actions-rapides';
import { Entete, LienConducteur, MotoAvecPhoto, Progression, StatutDeMoto, STATUTS_MOTO, Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { contient, fcfa } from '@/lib/format';
import type { Investisseur, MotoAvecInvestisseur } from '@/lib/types';

export const metadata = { title: 'Motos' };

export default async function Motos({ searchParams }: { searchParams: Promise<{ q?: string; statut?: string }> }) {
  const { q = '', statut = '' } = await searchParams;
  const [toutes, investisseurs] = await Promise.all([api<MotoAvecInvestisseur[]>('motos'), api<Investisseur[]>('investisseurs')]);
  const motos = toutes.filter((m) =>
    (!statut || m.statut === statut) && (!q || contient(q, m.plaque, m.conducteur?.nom, m.investisseur.nom)));
  return (
    <>
      <Entete titre="Motos" texte={toutes.length ? `${toutes.length} moto${toutes.length > 1 ? 's' : ''} dans le parc` : undefined}>
        {investisseurs.length > 0 && (
          <AjouterMoto investisseurs={investisseurs} style="principal" />
        )}
        {toutes.length > 0 && <a className="bouton" href="/api/exports/motos"><Icone nom="fichier" />Exporter en Excel</a>}
      </Entete>
      {!investisseurs.length && <p>Une moto appartient à un investisseur. <Link href="/investisseurs">Ajoutez d’abord un investisseur.</Link></p>}
      <form className="filtres">
        <div className="champ"><label htmlFor="q">Plaque, conducteur ou investisseur</label><input id="q" name="q" type="search" defaultValue={q} /></div>
        <div className="champ">
          <label htmlFor="statut">État</label>
          <select id="statut" name="statut" defaultValue={statut}>
            <option value="">Toutes</option>
            {Object.entries(STATUTS_MOTO).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <button className="bouton"><Icone nom="chercher" />Chercher</button>
      </form>
      <section className="bloc">
        {motos.length ? (
          <Tableau lignes={motos} cle={(m) => m.id} colonnes={[
            { titre: 'Moto', cellule: (m) => <MotoAvecPhoto moto={m} /> },
            { titre: 'État', cellule: (m) => <StatutDeMoto statut={m.statut} /> },
            { titre: 'Conducteur', cellule: (m) => m.conducteur ? <LienConducteur c={m.conducteur} /> : <span className="doux">Aucun</span> },
            { titre: 'Investisseur', cellule: (m) => <Link prefetch={false} href={`/investisseurs/${m.investisseur.id}`}>{m.investisseur.nom}</Link> },
            { titre: 'Semaines payées', cellule: (m) => <Progression moto={m} /> },
            { titre: 'Reste à payer', nombre: true, cellule: (m) => fcfa(m.resteAPayer) },
            { titre: 'Retard', nombre: true, cellule: (m) => m.retard ? <strong className="rouge">{fcfa(m.retard)}</strong> : <span className="doux">Aucun</span> },
          ]} />
        ) : <Vide icone="moto">{toutes.length ? 'Aucune moto ne correspond à cette recherche.' : 'Aucune moto enregistrée.'}</Vide>}
      </section>
    </>
  );
}
