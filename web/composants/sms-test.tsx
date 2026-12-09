'use client';

import { useEffect, useState } from 'react';
import { envoyer } from '@/lib/envoyer';

// Pendant les essais, montre le SMS simulé envoyé à ce numéro. Le serveur refuse en production, et rien ne s'affiche
export function SmsTest({ telephone }: { telephone: string }) {
  const [sms, setSms] = useState<{ message: string | null; le: string | null }>({ message: null, le: null });
  const [actif, setActif] = useState(false);

  async function lire() {
    const r = await envoyer('auth/sms-test', 'POST', { telephone });
    if (r.erreur) return;
    setActif(true);
    setSms({ message: r.donnees?.message ?? null, le: r.donnees?.le ?? null });
  }

  useEffect(() => {
    lire();
  }, [telephone]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!actif) return null;
  return (
    <div className="sms-test" role="status">
      <strong>SMS de test{sms.le && `, reçu à ${new Date(sms.le).toISOString().slice(11, 16).replace(':', 'h')}`}</strong>
      <p>{sms.message ?? 'Aucun SMS pour ce numéro. Le numéro n’a peut-être pas de compte.'}</p>
      <button type="button" className="lien" onClick={lire}>Actualiser</button>
    </div>
  );
}
