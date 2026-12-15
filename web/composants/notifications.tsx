import { Action } from './action';
import { Entete, Vide } from './affichage';
import { api } from '@/lib/api';
import { dateHeure } from '@/lib/format';
import type { Notification } from '@/lib/types';
import { Icone } from './icone';
import { VoirPlus } from './onglets';

export function Messages({ liste }: { liste: Notification[] }) {
  return (
    <VoirPlus total={liste.length} max={10}>
    <ul className="journal">
      {liste.map((n, i) => (
        <li key={n.id} className={i >= 10 ? 'en-plus' : undefined}>
          <span className={`pastille ${/annul|retard|pénalité|problème|coup/i.test(n.titre) ? 'mauvais' : ''}`}><Icone nom={/paiement|reversement|remise|espèces/i.test(n.titre) ? 'billet' : 'message'} /></span>
          <div>
            <div className="bloc-titre"><strong>{n.titre}</strong>{!n.lu && <span className="statut attention">Nouveau</span>}</div>
            <span>{n.message}</span>
            <span className="doux petit">{dateHeure(n.date)}</span>
          </div>
        </li>
      ))}
    </ul>
    </VoirPlus>
  );
}

export async function ListeNotifications({ titre = 'Messages' }: { titre?: string }) {
  const liste = await api<Notification[]>('notifications');
  return (
    <>
      <Entete titre={titre}>
        {liste.some((n) => !n.lu) && <Action bouton="Tout marquer comme lu" icone="valide" titre="Tout marquer comme lu ?" valider="Marquer comme lu" chemin="notifications/lues"
          texte="Les messages restent dans la liste." fait="Tout est marqué comme lu" />}
      </Entete>
      <section className="bloc">
        {liste.length ? <Messages liste={liste} /> : <Vide icone="message">Aucun message pour l’instant.</Vide>}
      </section>
    </>
  );
}
