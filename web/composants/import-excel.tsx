'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Chiffres } from './affichage';
import { Icone } from './icone';
import { Tableau } from './tableau';
import { envoyer } from '@/lib/envoyer';
import { fcfa } from '@/lib/format';

interface Erreur { feuille: string; ligne: number; colonne?: string; message: string }
interface Resume {
  investisseurs: number;
  motos: number;
  conducteurs: number;
  contrats: { plaque: string; conducteur: string; investisseur: string; semainesPayees: number; semaines: number; retard: number; surplus: number; resteAPayer: number }[];
  comptes: { nom: string; motos: number; acquis: number; reverse: number; aReverser: number }[];
}
type Etat =
  | { etape: 'choix' }
  | { etape: 'attente'; quoi: string }
  | { etape: 'erreurs'; erreurs: Erreur[] }
  | { etape: 'pret'; resume: Resume }
  | { etape: 'fait'; resume: Resume };

// On vérifie d'abord (rien n'est gardé), on montre le résultat, puis on importe pour de vrai
export function ImportExcel() {
  const [fichier, setFichier] = useState<File | null>(null);
  const [etat, setEtat] = useState<Etat>({ etape: 'choix' });
  const [probleme, setProbleme] = useState('');
  const [sur, setSur] = useState(false);

  async function lancer(chemin: 'import/verifier' | 'import/confirmer', f: File) {
    setProbleme('');
    setEtat({ etape: 'attente', quoi: chemin === 'import/verifier' ? 'Vérification du fichier…' : 'Import en cours…' });
    const r = await envoyer(chemin, 'POST', { fichier: f });
    if (r.erreur) {
      setProbleme(r.erreur);
      setEtat({ etape: 'choix' });
      return;
    }
    const d = r.donnees as { erreurs: Erreur[]; resume: Resume | null; fait?: boolean };
    if (d.erreurs.length || !d.resume) setEtat({ etape: 'erreurs', erreurs: d.erreurs });
    else setEtat(d.fait ? { etape: 'fait', resume: d.resume } : { etape: 'pret', resume: d.resume });
    setSur(false);
  }

  function choisir(f: File | null) {
    setFichier(f);
    if (f) lancer('import/verifier', f);
  }

  if (etat.etape === 'fait') {
    const r = etat.resume;
    return (
      <section className="bloc">
        <p className="confiance"><Icone nom="valide" />
          <span><strong>Import terminé.</strong> {r.investisseurs} investisseur(s), {r.motos} moto(s), {r.conducteurs} conducteur(s) et {r.contrats.length} contrat(s) sont enregistrés. Chacun reçoit un SMS de bienvenue. Tout est inscrit au journal.</span></p>
        <p className="doux">Pensez à ajouter la photo de la pièce d’identité de chaque investisseur importé, depuis sa fiche.</p>
        <div className="actions">
          <Link className="bouton principal" href="/motos">Voir les motos</Link>
          <Link className="bouton" href="/investisseurs">Voir les investisseurs</Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="bloc">
        <div className="bloc-titre">
          <h2>1. Le modèle Excel</h2>
          <a className="bouton" href="/api/import/modele"><Icone nom="fichier" />Télécharger le modèle</a>
        </div>
        <p>Une feuille par sujet : investisseurs, motos, conducteurs, contrats en cours. La première feuille, « À lire », explique chaque colonne.</p>
        <p>Pour voir comment le remplir : <a href="/api/import/modele?exemple=oui">télécharger un exemple déjà rempli</a>, avec des personnes inventées.</p>
        <p className="doux">Pour chaque contrat, indiquez ce que le conducteur a déjà payé. Pour chaque investisseur, ce qui lui a déjà été reversé. L’application en déduit les semaines payées, le retard et ce qui reste à reverser.</p>
      </section>

      <section className="bloc">
        <div className="bloc-titre"><h2>2. Le fichier rempli</h2></div>
        <div className="champ">
          <label htmlFor="fichier-excel">Fichier Excel (.xlsx)</label>
          <input id="fichier-excel" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={etat.etape === 'attente'} onChange={(e) => choisir(e.target.files?.[0] ?? null)} />
          <small>Il est d’abord vérifié : rien n’est enregistré tant que vous n’avez pas confirmé.</small>
        </div>
        {etat.etape === 'attente' && <p className="attente" role="status">{etat.quoi}</p>}
        {probleme && <p className="erreur" role="alert">{probleme}</p>}
      </section>

      {etat.etape === 'erreurs' && (
        <section className="bloc">
          <p className="confiance danger"><Icone nom="alerte" />
            <span><strong>{etat.erreurs.length} point(s) à corriger dans le fichier.</strong> Rien n’a été enregistré. Corrigez ces lignes dans Excel, enregistrez, puis choisissez à nouveau le fichier.</span></p>
          <Tableau lignes={etat.erreurs} cle={(_, i) => i} colonnes={[
            { titre: 'Feuille', cellule: (e) => <strong>{e.feuille}</strong> },
            { titre: 'Ligne', nombre: true, cellule: (e) => e.ligne },
            { titre: 'Colonne', cellule: (e) => e.colonne ?? '' },
            { titre: 'À corriger', cellule: (e) => e.message },
          ]} />
          {fichier && <button type="button" className="bouton" onClick={() => lancer('import/verifier', fichier)}>Vérifier à nouveau le même fichier</button>}
        </section>
      )}

      {etat.etape === 'pret' && (
        <section className="bloc import-resultat">
          <p className="confiance"><Icone nom="valide" />
            <span><strong>Le fichier est correct.</strong> Voici ce qui sera enregistré. Rien ne l’est encore.</span></p>
          <Chiffres liste={[
            { label: 'Investisseurs', valeur: etat.resume.investisseurs },
            { label: 'Motos', valeur: etat.resume.motos },
            { label: 'Conducteurs', valeur: etat.resume.conducteurs },
            { label: 'Contrats en cours', valeur: etat.resume.contrats.length },
          ]} />
          {etat.resume.contrats.length > 0 && <>
            <h3>Contrats repris</h3>
            <Tableau lignes={etat.resume.contrats} cle={(c) => c.plaque} colonnes={[
              { titre: 'Moto', cellule: (c) => <strong>{c.plaque}</strong> },
              { titre: 'Conducteur', cellule: (c) => c.conducteur },
              { titre: 'Investisseur', cellule: (c) => c.investisseur },
              { titre: 'Semaines payées', nombre: true, cellule: (c) => `${c.semainesPayees} / ${c.semaines}` },
              { titre: 'En retard', nombre: true, cellule: (c) => c.retard ? <span className="statut attention">{fcfa(c.retard)}</span> : '0 F' },
              { titre: 'Reste à payer', nombre: true, cellule: (c) => fcfa(c.resteAPayer) },
            ]} />
          </>}
          {etat.resume.comptes.length > 0 && <>
            <h3>Comptes des investisseurs</h3>
            <Tableau lignes={etat.resume.comptes} cle={(c) => c.nom} colonnes={[
              { titre: 'Investisseur', cellule: (c) => <strong>{c.nom}</strong> },
              { titre: 'Motos', nombre: true, cellule: (c) => c.motos },
              { titre: 'Sa part gagnée', nombre: true, cellule: (c) => fcfa(c.acquis) },
              { titre: 'Déjà reversé', nombre: true, cellule: (c) => fcfa(c.reverse) },
              { titre: 'Reste à reverser', nombre: true, cellule: (c) => fcfa(c.aReverser) },
            ]} />
          </>}
          <p className="confiance attention"><Icone nom="alerte" />
            <span>Les semaines passées non couvertes apparaissent en retard, sans pénalité. Chaque personne importée recevra un SMS de bienvenue. Vérifiez les chiffres avant d’importer.</span></p>
          <label className="case">
            <input type="checkbox" checked={sur} onChange={(e) => setSur(e.target.checked)} />
            <span>J’ai vérifié ces chiffres : ils correspondent à mes registres.</span>
          </label>
          <div className="actions">
            <button type="button" className="bouton principal" disabled={!sur || !fichier} onClick={() => fichier && lancer('import/confirmer', fichier)}>Importer ces données</button>
          </div>
        </section>
      )}
    </>
  );
}
