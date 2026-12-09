import { Action } from './action';
import { AlertesComptes, ListeComptes, modesDisponibles } from './comptes';
import { Icone } from './icone';
import { fcfa, MODES } from '@/lib/format';
import type { ComptesReversement } from '@/lib/types';

export function Reverser({ investisseur, nom, total, comptes }: { investisseur: string; nom: string; total: number; comptes: ComptesReversement }) {
  return (
    <Action bouton="Confirmer un reversement" icone="reverser" fait="Reversement enregistré" style="principal" chemin="reversements" fixe={{ investisseur }}
      texte={`Envoyez d’abord l’argent à ${nom} sur un de ses comptes, puis notez-le ici. Vous lui devez ${fcfa(total)}.`}
      encart={(
        <>
          <ListeComptes c={comptes} />
          <AlertesComptes c={comptes} nom={nom} />
          <p className="confiance"><Icone nom="cadenas" />
            <span>{nom} reçoit un SMS avec le montant et confirme la réception. La preuve reste jointe au reversement.</span></p>
        </>
      )}
      champs={[
        { nom: 'montant', label: 'Montant envoyé (FCFA)', type: 'nombre', valeur: total },
        { nom: 'mode', label: 'Envoyé par', type: 'choix', valeur: comptes.modeReversement, options: modesDisponibles(comptes).map((m) => ({ valeur: m, label: MODES[m] })) },
        { nom: 'reference', label: 'Référence de la transaction' },
        { nom: 'date', label: 'Date de l’envoi', type: 'instant', facultatif: true, aide: 'Vide : maintenant.' },
        { nom: 'preuve', label: 'Preuve', type: 'fichier', aide: 'Capture du SMS, reçu ou avis de virement. Photo ou PDF, 5 Mo maximum.' },
      ]} />
  );
}
