import Link from 'next/link';
import { api } from '@/lib/api';
import { dateHeure } from '@/lib/format';
import { Action } from './action';
import { Vide } from './affichage';
import { Icone } from './icone';
import { VoirPlus } from './onglets';

interface Appareil { id: string; nom: string; creeLe: string; utiliseLe: string; code: boolean; empreinte: boolean; actuel: boolean }

// Les téléphones qui s'ouvrent sans SMS. On en retire un s'il est perdu, vendu ou prêté
export async function MesAppareils({ retour }: { retour: string }) {
  // Cet appareil d'abord, puis les autres
  const liste = (await api<Appareil[]>('auth/appareils')).sort((a, b) => Number(b.actuel) - Number(a.actuel));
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
        <span>Ces appareils s’ouvrent avec votre empreinte ou votre code, sans SMS. Un appareil perdu ou prêté ? Retirez-le : il faudra un code SMS pour y revenir.</span></p>
      {liste.length ? (
        <VoirPlus total={liste.length} max={10}>
        <ul className="appareils">
          {liste.map((a, n) => (
            <li key={a.id} className={n >= 10 ? 'en-plus' : undefined}>
              <div>
                <strong>{a.nom}{a.actuel && <span className="statut bon">Cet appareil</span>}</strong>
                <span className="puces-etat">
                  {a.empreinte && <span className="statut neutre">Empreinte</span>}
                  {a.code && <span className="statut neutre">Code secret</span>}
                  {!a.empreinte && !a.code && <span className="statut attention">Code SMS à chaque fois</span>}
                </span>
                <span className="doux petit">Utilisé le {dateHeure(a.utiliseLe)}, ajouté le {dateHeure(a.creeLe)}</span>
              </div>
              <Action bouton="Retirer" style="leger" chemin={`auth/appareils/${a.id}/retirer`} titre={`Retirer ${a.nom} ?`} valider="Retirer l’appareil"
                fait="Appareil retiré" texte={a.actuel ? 'C’est cet appareil : vous serez déconnecté, et il faudra un code SMS pour revenir.' : 'Il faudra un code SMS pour se connecter depuis cet appareil.'} />
            </li>
          ))}
        </ul>
        </VoirPlus>
      ) : <Vide icone="cadenas">Aucun appareil reconnu. Connectez-vous avec un code SMS pour en ajouter un.</Vide>}
    </section>
  );
}
