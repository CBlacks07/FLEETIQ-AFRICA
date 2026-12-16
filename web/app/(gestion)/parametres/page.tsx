import Link from 'next/link';
import { Action } from '@/composants/action';
import { Chiffres, Entete, Telephone, Vide } from '@/composants/affichage';
import { ImportExcel } from '@/composants/import-excel';
import { ModeleSms } from '@/composants/modeles-messages';
import { Onglets, ongletActif } from '@/composants/onglets';
import { SimulateurContrat } from '@/composants/simulateur-contrat';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { dateHeure, fcfa, initiales } from '@/lib/format';
import type { ModeleContrat, ModeleMessage, Parametres, Personne } from '@/lib/types';

export const metadata = { title: 'Réglages' };

const GROUPES = [
  ['conducteur', 'Aux conducteurs'],
  ['investisseur', 'Aux investisseurs'],
  ['tous', 'À tout nouveau compte'],
] as const;

// Les réglages de l'activité. Ce qui touche à la personne connectée est dans Mon compte
export default async function PageReglages({ searchParams }: { searchParams: Promise<{ onglet?: string }> }) {
  const { onglet } = await searchParams;
  const [p, agents, modele, messages] = await Promise.all([
    api<Parametres>('parametres'), api<(Personne & { actif: boolean })[]>('agents'), api<ModeleContrat>('modele-contrat'),
    // Un serveur pas encore relancé ne connaît pas les messages : la page s'affiche quand même
    api<ModeleMessage[]>('modeles-messages').catch(() => null),
  ]);
  const version = modele.versions[0]!;
  const onglets = [
    { id: 'contrats', titre: 'Contrats et modèle' },
    ...(messages ? [{ id: 'messages', titre: 'Messages SMS' }] : []),
    { id: 'especes', titre: 'Espèces et agents', nombre: agents.filter((a) => a.actif).length },
    ...(p.delaiReversement !== undefined ? [{ id: 'reversements', titre: 'Reversements' }] : []),
    { id: 'reprise', titre: 'Reprise des données' },
  ];
  const actif = ongletActif(onglets, onglet);

  return (
    <>
      <Entete titre="Réglages" texte={<>Les règles de l’activité, valables pour tous. Votre nom, votre mot de passe et vos appareils sont dans <Link href="/compte" prefetch={false}>Mon compte</Link>.</>} />
      <Onglets base="/parametres" liste={onglets} actif={actif} />

      {actif === 'contrats' && (
        <>
          <section className="bloc">
            <div className="bloc-titre">
              <h2>Nouveaux contrats</h2>
              <Action bouton="Modifier" titre="Modifier les montants habituels" valider="Enregistrer" fait="Montants modifiés" methode="PUT" chemin="parametres" texte="Les contrats déjà signés ne changent pas."
                champs={[
                  { nom: 'montantTotal', label: 'Montant total (FCFA)', type: 'nombre', valeur: p.montantTotal },
                  { nom: 'montantHebdo', label: 'Montant par semaine (FCFA)', type: 'nombre', valeur: p.montantHebdo },
                  { nom: 'tauxCommission', label: 'Commission (%)', type: 'pourcent', valeur: p.tauxCommission / 100 },
                  { nom: 'penalite', label: 'Pénalité par semaine en retard (FCFA)', type: 'nombre', valeur: p.penalite },
                ]} />
            </div>
            <Chiffres liste={[
              { label: 'Montant total', valeur: fcfa(p.montantTotal) },
              { label: 'Par semaine', valeur: fcfa(p.montantHebdo) },
              { label: 'Durée', valeur: `${Math.ceil(p.montantTotal / p.montantHebdo)} semaines` },
              { label: 'Commission', valeur: `${(p.tauxCommission / 100).toLocaleString('fr-FR')} %` },
              { label: 'Pénalité', valeur: fcfa(p.penalite) },
            ]} />
            <SimulateurContrat p={p} />
          </section>
          <section className="bloc">
            <div className="bloc-titre">
              <h2>Modèle de contrat</h2>
              <span className="actions">
                <a className="bouton" href={`/api/modele-contrat/${version.version}/apercu`} target="_blank" rel="noreferrer">Voir l’aperçu</a>
                <Link className="bouton" href="/parametres/contrat">Modifier le modèle</Link>
              </span>
            </div>
            <p>Version {version.version}, {version.auteur ? `modifiée par ${version.auteur} le ${dateHeure(version.date)}` : 'modèle de départ, à faire relire par un juriste'}.</p>
            <p className="doux">Le bouton « Générer le contrat » d’un candidat ou d’un remplacement le remplit avec le dossier, la moto et les montants.</p>
          </section>
        </>
      )}

      {actif === 'messages' && messages && (
        <>
          <p className="doux">Les SMS que l’application envoie toute seule. Un message modifié sert dès le prochain envoi ; ceux déjà partis ne changent pas.</p>
          {GROUPES.map(([pour, titre]) => (
            <section className="bloc modeles" key={pour}>
              <h2>{titre}</h2>
              {messages.filter((m) => m.pour === pour).map((m) => <ModeleSms key={`${m.cle}:${m.texte}`} m={m} />)}
            </section>
          ))}
          <p className="doux">Les messages de sécurité (codes de connexion, comptes de reversement changés, nouvel appareil) ne se modifient pas : leur texte doit rester celui que chacun connaît.</p>
        </>
      )}

      {actif === 'especes' && (
        <>
          <section className="bloc">
            <div className="bloc-titre">
              <h2>Collecte des espèces</h2>
              <Action bouton="Modifier" titre="Lieu et heure de collecte" valider="Enregistrer" fait="Collecte modifiée" methode="PUT" chemin="parametres/collecte"
                texte="Les conducteurs autorisés à payer en espèces verront ce texte."
                champs={[{ nom: 'collecte', label: 'Lieu, jour et heure', type: 'texte', valeur: p.collecte, facultatif: true, aide: 'Par exemple : Station de Bè, samedi de 14h à 17h.', max: 300 }]} />
            </div>
            <p className={p.collecte ? undefined : 'doux'}>{p.collecte || 'Pas encore indiqué.'}</p>
          </section>
          <section className="bloc">
            <div className="bloc-titre">
              <h2>Agents de collecte</h2>
              <Action bouton="Ajouter un agent" icone="ajouter" valider="Ajouter l’agent" fait="Agent ajouté" chemin="agents" champs={[{ nom: 'nom', label: 'Nom et prénoms' }, { nom: 'telephone', label: 'Téléphone', type: 'tel' }]} />
            </div>
            {agents.length ? (
              <Tableau lignes={agents} max={10} cle={(a) => a.id} colonnes={[
                { titre: 'Nom', cellule: (a) => <span className="moto-ligne"><span className="initiales" aria-hidden>{initiales(a.nom)}</span>{a.nom}</span> },
                { titre: 'Téléphone', cellule: (a) => <Telephone numero={a.telephone} /> },
                { titre: 'Compte', cellule: (a) => <span className={`statut ${a.actif ? 'bon' : 'neutre'}`}>{a.actif ? 'Actif' : 'Désactivé'}</span> },
                { titre: 'Actions', nombre: true, muet: true, cellule: (a) => a.actif
                  ? <div className="actions sur-une-ligne">
                    <Action bouton="Téléphone perdu" style="leger" chemin={`utilisateurs/${a.id}/appareils/retirer`} titre={`Retirer les appareils de ${a.nom} ?`}
                      valider="Retirer ses appareils" fait="Appareils retirés" texte="Ses téléphones ne s’ouvriront plus avec l’empreinte ou le code : il devra se reconnecter avec un code SMS sur son numéro." />
                    <Action bouton="Désactiver" titre={`Désactiver le compte de ${a.nom} ?`} valider="Désactiver" fait="Compte désactivé" style="danger" methode="PATCH" chemin={`utilisateurs/${a.id}/actif`} fixe={{ actif: false }} texte="Cet agent ne pourra plus se connecter." />
                  </div>
                  : <Action bouton="Réactiver" titre={`Réactiver le compte de ${a.nom} ?`} valider="Réactiver" fait="Compte réactivé" style="leger" methode="PATCH" chemin={`utilisateurs/${a.id}/actif`} fixe={{ actif: true }} texte="Cet agent pourra de nouveau se connecter et encaisser." /> },
              ]} />
            ) : <Vide icone="conducteur">Aucun agent.</Vide>}
          </section>
        </>
      )}

      {actif === 'reversements' && p.delaiReversement !== undefined && (
        <section className="bloc">
          <div className="bloc-titre">
            <h2>Reversements en attente</h2>
            <Action bouton="Modifier" titre="Délai avant l’alerte" valider="Enregistrer" fait="Délai modifié" methode="PUT" chemin="parametres/delai-reversement"
              texte="Au-delà, l’accueil et un message vous préviennent qu’un investisseur attend son argent."
              champs={[{ nom: 'delaiReversement', label: 'Nombre de jours', type: 'jours', valeur: p.delaiReversement, aide: 'Entre 1 et 90 jours.' }]} />
          </div>
          <p>Alerte quand une somme due attend depuis plus de <strong>{p.delaiReversement} jours</strong>.</p>
          <p className="doux">Pour un investisseur payé chaque mois, on compte un mois de plus. Payé à sa demande : pas d’alerte. Le message arrive chaque matin ; par SMS le lundi seulement.</p>
        </section>
      )}

      {actif === 'reprise' && (
        <>
          <p className="doux">Pour entrer d’un coup les motos déjà en circulation : investisseurs, conducteurs, contrats en cours, et ce qui a déjà été payé et reversé. Le fichier est vérifié et le résultat montré avant tout enregistrement.</p>
          <ImportExcel />
        </>
      )}
    </>
  );
}
