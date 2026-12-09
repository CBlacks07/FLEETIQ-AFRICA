import Link from 'next/link';
import { api } from '@/lib/api';
import { dateHeure } from '@/lib/format';
import { Action } from './action';
import { Vide } from './affichage';
import { Icone } from './icone';

interface Appareil { id: string; nom: string; creeLe: string; utiliseLe: string; code: boolean; empreinte: boolean; actuel: boolean }

// Les téléphones qui s'ouvrent sans SMS. On en retire un s'il est perdu, vendu ou prêté
export async function MesAppareils({ retour }: { retour: string }) {
  const liste = await api<Appareil[]>('auth/appareils');
  const actuel = liste.find((a) => a.actuel);
  return (
    <section className="bloc">
      <div className="bloc-titre">
        <h2>Mes appareils</h2>
        <Link className="bouton leger" href={`/securite?suite=${encodeURIComponent(retour)}`}>
          {actuel && (actuel.code || actuel.empreinte) ? 'Changer mon empreinte ou mon code' : 'Ouvrir sans SMS'}
        </Link>
      </div>
      <p className="confiance"><Icone nom="cadenas" />
        <span>Ces appareils s’ouvrent avec votre empreinte ou votre code, sans SMS. Un téléphone perdu ou prêté ? Retirez-le : il faudra un code SMS pour y revenir.</span></p>
      {liste.length ? (
        <ul className="appareils">
          {liste.map((a) => (
            <li key={a.id}>
              <div>
                <strong>{a.nom}{a.actuel && <span className="statut bon">Ce téléphone</span>}</strong>
                <span className="puces-etat">
                  {a.empreinte && <span className="statut neutre">Empreinte</span>}
                  {a.code && <span className="statut neutre">Code secret</span>}
                  {!a.empreinte && !a.code && <span className="statut attention">Code SMS à chaque fois</span>}
                </span>
                <span className="doux petit">Utilisé le {dateHeure(a.utiliseLe)}, ajouté le {dateHeure(a.creeLe)}</span>
              </div>
              <Action bouton="Retirer" style="leger" chemin={`auth/appareils/${a.id}/retirer`} titre={`Retirer ${a.nom} ?`} valider="Retirer l’appareil"
                fait="Appareil retiré" texte={a.actuel ? 'C’est ce téléphone : vous serez déconnecté, et il faudra un code SMS pour revenir.' : 'Il faudra un code SMS pour se connecter depuis cet appareil.'} />
            </li>
          ))}
        </ul>
      ) : <Vide icone="cadenas">Aucun appareil reconnu. Connectez-vous avec un code SMS pour en ajouter un.</Vide>}
    </section>
  );
}
