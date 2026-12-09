import { Action } from '@/composants/action';
import { Entete } from '@/composants/affichage';
import { EditeurContrat } from '@/composants/editeur-contrat';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { dateHeure } from '@/lib/format';
import type { ModeleContrat } from '@/lib/types';

export const metadata = { title: 'Modèle de contrat' };

export default async function PageModeleContrat() {
  const m = await api<ModeleContrat>('modele-contrat');
  const [actuelle] = m.versions;
  return (
    <>
      <Entete titre="Modèle de contrat" retour={['/parametres', 'Paramètres']}
        texte={`Version ${actuelle!.version} en vigueur. Une modification crée une nouvelle version : les contrats déjà sortis gardent la leur.`} />
      <EditeurContrat key={actuelle!.version} texte={m.texte} champs={m.champs} conducteurs={m.conducteurs} />
      <section className="bloc">
        <h2>Versions</h2>
        <Tableau lignes={m.versions} cle={(v) => String(v.version)} colonnes={[
          { titre: 'Version', cellule: (v) => <strong>{v.version}{v === actuelle && <span className="statut bon">En vigueur</span>}</strong> },
          { titre: 'Date', cellule: (v) => dateHeure(v.date) },
          { titre: 'Par', cellule: (v) => v.auteur ?? 'Modèle de départ' },
          { titre: 'Contrats sortis', nombre: true, cellule: (v) => v.contrats },
          { titre: 'Actions', nombre: true, muet: true, cellule: (v) => (
            <span className="actions sur-une-ligne">
              <a className="bouton" href={`/api/modele-contrat/${v.version}/apercu`} target="_blank" rel="noreferrer">Voir</a>
              {v.contrats === 0 && m.versions.length > 1 && (
                <Action bouton="Effacer" style="danger" methode="DELETE" chemin={`modele-contrat/${v.version}`} titre={`Effacer la version ${v.version} ?`} valider="Oui, effacer" fait="Version effacée"
                  texte={v === actuelle ? `La version ${m.versions[1]!.version} redeviendra celle en vigueur. On ne peut pas revenir en arrière.` : 'On ne peut pas revenir en arrière.'} />
              )}
            </span>
          ) },
        ]} />
      </section>
    </>
  );
}
