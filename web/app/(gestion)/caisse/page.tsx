import { Action } from '@/composants/action';
import { Entete, Vide } from '@/composants/affichage';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { dateHeure, fcfa, initiales } from '@/lib/format';
import type { Caisse } from '@/lib/types';

export const metadata = { title: 'Caisse des agents' };

export default async function PageCaisse() {
  const { paiements } = await api<Caisse>('caisse');
  const agents = [...new Map(paiements.map((p) => [p.agent, p.agentNom]))];
  return (
    <>
      <Entete titre="Caisse des agents" texte="Les espèces encaissées par les agents et pas encore remises." />
      {!agents.length && <section className="bloc"><Vide icone="caisse">Aucun agent ne garde d’espèces.</Vide></section>}
      {agents.map(([id, nom]) => {
        const siens = paiements.filter((p) => p.agent === id);
        const total = siens.reduce((s, p) => s + p.montant, 0);
        return (
          <section className="bloc" key={id}>
            <div className="entete">
              <div className="moto-ligne"><span className="initiales" aria-hidden>{initiales(nom)}</span><h2>{nom} garde {fcfa(total)}</h2></div>
              <Action bouton="J’ai reçu cet argent" icone="valide" titre="Confirmer la remise ?" valider="Confirmer la remise" fait="Remise confirmée" style="principal" chemin="caisse/remises"
                texte={`${nom} vous a remis ${fcfa(total)}, soit ${siens.length} paiement${siens.length > 1 ? 's' : ''}. Comptez l’argent avant de confirmer.`} fixe={{ paiements: siens.map((p) => p.id) }} />
            </div>
            <Tableau lignes={siens} cle={(p) => p.id} colonnes={[
              { titre: 'Conducteur', cellule: (p) => p.conducteur },
              { titre: 'Moto', cellule: (p) => <span className="insecable">{p.plaque}</span> },
              { titre: 'Date', cellule: (p) => <span className="insecable">{dateHeure(p.date)}</span> },
              { titre: 'Montant', nombre: true, cellule: (p) => <strong>{fcfa(p.montant)}</strong> },
            ]} />
          </section>
        );
      })}
    </>
  );
}
