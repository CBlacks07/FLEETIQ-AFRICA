import type { ReactNode } from 'react';
import { Menu } from '@/composants/menu';
import { api, moiDans } from '@/lib/api';
import type { DemandeProfilGestion, LigneCandidature, Notification } from '@/lib/types';

export default async function Gestion({ children }: { children: ReactNode }) {
  const [moi, notifications, candidatures, demandes] = await Promise.all([
    moiDans('gestionnaire'), api<Notification[]>('notifications'), api<LigneCandidature[]>('candidatures'),
    // Un serveur pas encore relancé ne connaît pas les demandes : le menu s'affiche quand même
    api<DemandeProfilGestion[]>('demandes-profil').catch(() => []),
  ]);
  return (
    <div className="cadre">
      <Menu nom={moi.nom} nonLues={notifications.filter((n) => !n.lu).length} candidatures={candidatures.filter((c) => c.statut === 'envoyee').length} demandes={demandes.length} />
      <main className="page">{children}</main>
    </div>
  );
}
