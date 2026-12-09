import { fcfa } from '@/lib/format';
import type { Reversement } from '@/lib/types';
import { Action } from './action';

// L'investisseur dit s'il a bien reçu l'argent
export function Accuse({ r }: { r: Reversement }) {
  if (r.statut === 'annule') return null;
  return (
    <div className="actions">
      {r.statut !== 'recu' && (
        <Action bouton="Bien reçu" titre="Vous avez reçu cet argent ?" valider="Oui, bien reçu" icone="valide" fait="Merci, c’est noté" style="principal" chemin={`reversements/${r.id}/recu`}
          texte={`${fcfa(r.montant)}, référence ${r.reference}.`} />
      )}
      {r.statut !== 'signale' && (
        <Action bouton="Signaler un problème" valider="Envoyer" fait="Le gestionnaire est prévenu" chemin={`reversements/${r.id}/signaler`} texte="Le gestionnaire est prévenu et vous répondra ici."
          champs={[{ nom: 'message', label: 'Que se passe-t-il ?', type: 'texte' }]} />
      )}
    </div>
  );
}
