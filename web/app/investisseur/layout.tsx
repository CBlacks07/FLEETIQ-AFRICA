import type { ReactNode } from 'react';
import { TransitionPage } from '@/composants/transition-page';
import { Barre } from '@/composants/barre';
import { api, moiDans } from '@/lib/api';
import type { Notification } from '@/lib/types';

export default async function EspaceInvestisseur({ children }: { children: ReactNode }) {
  const [moi, notifications] = await Promise.all([moiDans('investisseur'), api<Notification[]>('notifications')]);
  return (
    <div className="mobile large">
      <Barre espace="investisseur" nom={moi.nom} nonLues={notifications.filter((n) => !n.lu).length} />
      <TransitionPage><main className="page">{children}</main></TransitionPage>
    </div>
  );
}
