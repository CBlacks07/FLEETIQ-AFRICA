'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { envoyer } from '@/lib/envoyer';

// Demande toutes les 4 secondes si l'opérateur a répondu
export function SuivrePaiement({ id, simulation }: { id: string; simulation: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const minuteur = setInterval(async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/conducteur/paiements/${id}`);
        if (r.ok && (await r.json()).statut !== 'en_attente') router.refresh();
      } catch {
        // Plus de réseau, on réessaie au prochain tour
      }
    }, 4000);
    return () => clearInterval(minuteur);
  }, [id, router]);

  if (!simulation) return null;
  const repondre = async (statut: string) => {
    await envoyer(`simulateur/paiements/${id}`, 'POST', { statut });
    router.refresh();
  };
  return (
    <div className="essai">
      <p>Mode essai : aucun argent ne bouge. Choisissez la réponse de l’opérateur.</p>
      <div className="actions">
        <button type="button" className="bouton" onClick={() => repondre('reussi')}>Accepter</button>
        <button type="button" className="bouton" onClick={() => repondre('echoue')}>Refuser</button>
      </div>
    </div>
  );
}
