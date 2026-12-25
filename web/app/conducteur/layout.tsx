import type { ReactNode } from 'react';
import { TransitionPage } from '@/composants/transition-page';
import { Barre } from '@/composants/barre';
import { api, moiDans } from '@/lib/api';
import type { Candidature, Notification } from '@/lib/types';

export default async function EspaceConducteur({ children }: { children: ReactNode }) {
  const [moi, notifications, { candidature }] = await Promise.all([
    moiDans('conducteur'), api<Notification[]>('notifications'), api<{ candidature: Candidature | null }>('conducteur/candidature'),
  ]);
  return (
    <div className="mobile">
      <Barre espace="conducteur" candidat={!!candidature && candidature.statut !== 'active'} nom={moi.nom} nonLues={notifications.filter((n) => !n.lu).length} />
      <TransitionPage><main className="page">{children}</main></TransitionPage>
    </div>
  );
}
