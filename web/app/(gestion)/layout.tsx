import type { ReactNode } from 'react';
import { TransitionPage } from '@/composants/transition-page';
import { Menu } from '@/composants/menu';
import { api, moiDans } from '@/lib/api';
import type { DemandeProfilGestion, LigneCandidature, Notification } from '@/lib/types';

export default async function Gestion({ children }: { children: ReactNode }) {
  const [moi, notifications, candidatures, demandes] = await Promise.all([
    moiDans('gestionnaire'), api<Notification[]>('notifications'), api<LigneCandidature[]>('candidatures'),
    // Un serveur pas encore relancé ne connaît pas les demandes : le menu s'affiche quand même
    api<DemandeProfilGestion[]>('demandes-profil').catch(() => []),
  ]);
  const effacements = await api<unknown[]>('effacements').catch(() => []);
  // Les compteurs ne doivent jamais empêcher la page de s'afficher
  const compteurs = await api<{ retards: number; aReverser: number }>('compteurs').catch(() => ({ retards: 0, aReverser: 0 }));
  return (
    <div className="cadre">
      <Menu nom={moi.nom} nonLues={notifications.filter((n) => !n.lu).length} candidatures={candidatures.filter((c) => c.statut === 'envoyee').length} demandes={demandes.length + effacements.length} retards={compteurs.retards} aReverser={compteurs.aReverser} />
      <TransitionPage><main className="page">{children}</main></TransitionPage>
    </div>
  );
}
