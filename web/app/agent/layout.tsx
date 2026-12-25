import type { ReactNode } from 'react';
import { TransitionPage } from '@/composants/transition-page';
import { Barre } from '@/composants/barre';
import { api, moiDans } from '@/lib/api';
import type { Notification } from '@/lib/types';

export default async function EspaceAgent({ children }: { children: ReactNode }) {
  const [moi, notifications] = await Promise.all([moiDans('agent'), api<Notification[]>('notifications')]);
  return (
    <div className="mobile">
      <Barre espace="agent" nom={moi.nom} nonLues={notifications.filter((n) => !n.lu).length} />
      <TransitionPage><main className="page">{children}</main></TransitionPage>
    </div>
  );
}
