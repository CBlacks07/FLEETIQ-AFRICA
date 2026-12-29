import { Action } from './action';
import { fcfa } from '@/lib/format';
import type { Conducteur, Investisseur, MotoAvecInvestisseur } from '@/lib/types';

interface PropsMoto {
  investisseurs: Investisseur[];
  style?: 'principal' | 'leger';
  // Pour un réinvestissement : l'investisseur est déjà choisi et la proposition se ferme
  investisseur?: string;
  reinvestissement?: string;
  bouton?: string;
}

export function AjouterMoto({ investisseurs, style, investisseur, reinvestissement, bouton = 'Ajouter une moto' }: PropsMoto) {
  return (
    <Action bouton={bouton} icone="ajouter" style={style} chemin="motos" valider="Ajouter la moto" fait="Moto ajoutée" {...(reinvestissement && { fixe: { reinvestissement } })} champs={[
      { nom: 'investisseur', label: 'Investisseur', type: 'choix', options: investisseurs.map((i) => ({ valeur: i.id, label: i.nom })), ...(investisseur && { valeur: investisseur }) },
      { nom: 'plaque', label: 'Plaque' },
      { nom: 'chassis', label: 'Numéro de châssis' },
      { nom: 'marque', label: 'Marque' },
      { nom: 'modele', label: 'Modèle' },
      { nom: 'dateAchat', label: 'Date d’achat', type: 'date' },
      { nom: 'prixAchat', label: 'Prix d’achat (FCFA)', type: 'nombre', valeur: 1300000 },
      { nom: 'gpsImei', label: 'IMEI du boîtier GPS', facultatif: true, aide: '15 chiffres, sur l’étiquette du boîtier.' },
      { nom: 'gpsPuce', label: 'Numéro de la puce du boîtier', type: 'tel', facultatif: true, aide: 'La carte SIM glissée dans le boîtier.' },
      { nom: 'photos', label: 'Photos', type: 'photos', facultatif: true, max: 6, aide: '6 au maximum. Par exemple : devant, côté et arrière.' },
    ]} />
  );
}

// Les espèces d'un conducteur autorisé, sans passer par la fiche de sa moto
export function EncaisserEspeces({ motos, conducteurs }: { motos: MotoAvecInvestisseur[]; conducteurs: Conducteur[] }) {
  const autorises = new Set(conducteurs.filter((c) => c.especesAutorisees && c.contrat).map((c) => c.id));
  const options = motos
    .filter((m) => m.conducteur && autorises.has(m.conducteur.id))
    .sort((a, b) => b.montantDu - a.montantDu)
    .map((m) => ({ valeur: conducteurs.find((c) => c.id === m.conducteur!.id)!.contrat!, label: `${m.plaque}, ${m.conducteur!.nom}${m.montantDu ? `, doit ${fcfa(m.montantDu)}` : ''}` }));
  return (
    <Action bouton="Encaisser des espèces" icone="billet" valider="Enregistrer le paiement" fait="Paiement enregistré" chemin="paiements/especes" avecId
      texte="Seuls les conducteurs autorisés à payer en espèces sont proposés."
      champs={[
        { nom: 'contrat', label: 'Conducteur', type: 'choix', options, ...(!options.length && { aide: 'Aucun conducteur n’est autorisé à payer en espèces.' }) },
        { nom: 'montant', label: 'Montant reçu (FCFA)', type: 'nombre' },
        { nom: 'date', label: 'Date et heure', type: 'instant', facultatif: true, aide: 'Laissez vide si vous venez de recevoir l’argent.' },
        { nom: 'photo', label: 'Photo du reçu papier', type: 'fichier', facultatif: true },
      ]} />
  );
}
