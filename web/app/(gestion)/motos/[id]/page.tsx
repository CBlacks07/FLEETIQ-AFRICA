import Link from 'next/link';
import { Action, type Champ } from '@/composants/action';
import { ACTIONS, Carnet, Chiffres, ContratsGeneres, Entete, LienConducteur, Pastille, StatutDeMoto, Telephone, Vide } from '@/composants/affichage';
import { Galerie } from '@/composants/galerie';
import { EntretiensMoto, IncidentsMoto, PapiersMoto } from '@/composants/historique-moto';
import { MenuActions } from '@/composants/menu-actions';
import { Onglets, ongletActif, VoirPlus } from '@/composants/onglets';
import { BlocRentabilite, SignalementsATraiter } from '@/composants/suivi';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { date, dateHeure, fcfa, MODES, rythme, telephone } from '@/lib/format';
import type { Conducteur, Contrat, ContratGenere, FicheMoto, Paiement } from '@/lib/types';

export const metadata = { title: 'Fiche moto' };

const PHOTOS_MAX = 6;
const MOTIF: Champ = { nom: 'motif', label: 'Motif', type: 'texte' };
const FINS = { remplace: 'Remplacé', resilie: 'Résilié', solde: 'Soldé', actif: 'Actif', suspendu: 'Suspendu' };
const PENALITES = { due: ['À payer', 'mauvais'], reglee: ['Réglée', 'bon'], annulee: ['Annulée', 'neutre'] } as const;

function Encaisser({ contrat, style }: { contrat: Contrat; style?: 'principal' | 'leger' }) {
  return (
    <Action bouton="Encaisser des espèces" icone="billet" valider="Enregistrer le paiement" fait="Paiement enregistré" chemin="paiements/especes" fixe={{ contrat: contrat.id }} avecId style={style}
      texte={`${contrat.conducteur.nom} doit ${fcfa(contrat.montantDu)}.`}
      champs={[
        { nom: 'montant', label: 'Montant reçu (FCFA)', type: 'nombre', valeur: contrat.montantDu || undefined },
        { nom: 'date', label: 'Date et heure', type: 'instant', facultatif: true, aide: 'Laissez vide si vous venez de recevoir l’argent.' },
        { nom: 'photo', label: 'Photo du reçu papier', type: 'fichier', facultatif: true },
      ]} />
  );
}

function Paiements({ contrat }: { contrat: Contrat }) {
  const { paiements } = contrat;
  if (!paiements.length) return <Vide icone="billet">Aucun paiement pour l’instant.</Vide>;
  return <TableauPaiements paiements={paiements} />;
}

function TableauPaiements({ paiements }: { paiements: Paiement[] }) {
  const detail = (p: Paiement) => p.recu && ([['échéance', p.recu.echeance], ['retard', p.recu.retard], ['pénalités', p.recu.penalites], ['surplus', p.recu.surplus]] as const)
    .filter(([, m]) => m > 0).map(([nom, m]) => `${nom} ${fcfa(m)}`).join(', ');
  return (
    <Tableau lignes={paiements} max={10} cle={(p) => p.id} classe={(p) => p.annule ? 'annule' : undefined} colonnes={[
      { titre: 'Date', cellule: (p) => <span className="insecable">{dateHeure(p.date)}</span> },
      { titre: 'Montant', nombre: true, cellule: (p) => <strong>{fcfa(p.montant)}</strong> },
      { titre: 'Mode', cellule: (p) => <span>{MODES[p.mode]}{p.recuPapier && <><br /><a className="petit" href={`/api/fichiers/${p.recuPapier}`} target="_blank" rel="noreferrer">Reçu papier</a></>}</span> },
      { titre: 'Détail', cellule: detail },
      { titre: 'Actions', nombre: true, muet: true, cellule: (p) => p.annule
        ? <span className="doux petit">Annulé : {p.motifAnnulation}</span>
        : <Action bouton="Annuler" titre="Annuler ce paiement" valider="Annuler le paiement" fait="Paiement annulé" style="danger"
            texte={`${fcfa(p.montant)} du ${date(p.date)}. Tous les totaux seront recalculés et le paiement restera visible dans l’historique.`}
            chemin={`paiements/${p.id}/annuler`} champs={[MOTIF]} /> },
    ]} />
  );
}

export default async function PageMoto({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string }> }) {
  const [{ id }, { onglet }] = await Promise.all([params, searchParams]);
  const [moto, conducteurs, generes] = await Promise.all([
    api<FicheMoto>(`motos/${id}`), api<Conducteur[]>('conducteurs'), api<ContratGenere[]>(`contrats-generes?moto=${id}`),
  ]);
  const dernier = moto.contrats.find((c) => c.statut === 'actif' || c.statut === 'suspendu') ?? moto.contrats[0];
  const enCours = dernier?.statut === 'actif' || dernier?.statut === 'suspendu' ? dernier : undefined;
  const anciens = moto.contrats.filter((c) => c !== enCours);
  const especes = conducteurs.find((c) => c.id === enCours?.conducteur.id)?.especesAutorisees;
  const libres = conducteurs.filter((c) => c.actif && !c.contrat);
  // Un candidat accepté peut prendre la suite d'un conducteur. Pour une moto libre, il passe par sa candidature
  const choisir = (liste: Conducteur[]): Champ => ({
    nom: 'conducteur', label: 'Conducteur', type: 'choix', options: liste.map((c) => ({ valeur: c.id, label: c.candidat ? `${c.nom} (candidat accepté)` : c.nom })),
    ...(!liste.length && { aide: 'Aucun conducteur disponible. Ajoutez-en un dans la page Conducteurs.' }),
  });

  const onglets = [
    { id: 'resume', titre: 'Résumé', nombre: moto.signalements.length, alerte: true },
    { id: 'paiements', titre: 'Paiements', nombre: enCours?.paiements.length },
    { id: 'papiers', titre: 'Papiers et entretien' },
    { id: 'historique', titre: 'Historique' },
  ];
  const actif = ongletActif(onglets, onglet);

  return (
    <>
      <Entete titre={<span className="plaque">{moto.plaque}</span>} retour={['/motos', 'Toutes les motos']}
        texte={<>{moto.marque} {moto.modele}, investisseur <Link href={`/investisseurs/${moto.investisseur.id}`}>{moto.investisseur.nom}</Link></>}>
        {moto.statut === 'libre' && (
          <Action bouton="Créer un contrat" icone="fichier" fait="Contrat créé" style="principal" chemin="contrats" fixe={{ moto: id }}
            texte="Les montants habituels des paramètres s’appliquent si vous laissez les cases vides."
            champs={[
              choisir(libres.filter((c) => !c.candidat)),
              { nom: 'debut', label: 'Début du contrat', type: 'instant', facultatif: true, aide: 'Vide : le contrat commence maintenant.' },
              { nom: 'premiereEcheance', label: 'Premier samedi de paiement', type: 'date', facultatif: true, aide: 'Vide : au moins 7 jours après le début.' },
              { nom: 'montantTotal', label: 'Montant total (FCFA)', type: 'nombre', facultatif: true },
              { nom: 'montantHebdo', label: 'Montant par semaine (FCFA)', type: 'nombre', facultatif: true },
              { nom: 'tauxCommission', label: 'Commission (%)', type: 'pourcent', facultatif: true },
            ]} />
        )}
        {enCours && especes && <Encaisser contrat={enCours} style="principal" />}
        {enCours?.statut === 'suspendu' && (
          <Action bouton="Noter la remise en marche" fait="Remise en marche notée" chemin={`motos/${id}/evenements`} fixe={{ type: 'remise_en_marche' }} style="principal"
            texte="Remettez d’abord le moteur en marche sur la plateforme GPS. Le contrat redeviendra actif." />
        )}
        <MenuActions danger={enCours && (
          <>
            {enCours.statut === 'actif' && (
              <Action bouton="Noter une coupure" icone="cadenas" titre="Noter une coupure moteur" valider="Noter la coupure" fait="Coupure notée" style="danger" chemin={`motos/${id}/evenements`} fixe={{ type: 'coupure' }}
                texte="Coupez d’abord le moteur sur la plateforme GPS. Le contrat passera en suspendu."
                champs={[{ nom: 'note', label: 'Note', type: 'texte', facultatif: true }]} />
            )}
            <Action bouton="Résilier le contrat" icone="fermer" fait="Contrat résilié" style="danger" chemin={`contrats/${enCours.id}/resilier`} champs={[MOTIF]}
              texte={`La moto n’aura plus de conducteur et le compte de ${enCours.conducteur.nom} sera désactivé.`} />
          </>
        )}>
          <Action bouton="Boîtier GPS" icone="moto" titre="Boîtier GPS de la moto" valider="Enregistrer" fait="Boîtier enregistré" methode="PATCH" chemin={`motos/${id}/boitier`}
            texte="Pour un boîtier remplacé, mettez les numéros du nouveau. Videz les deux cases si la moto n’a plus de boîtier."
            champs={[
              { nom: 'gpsImei', label: 'IMEI du boîtier', facultatif: true, valeur: moto.gpsImei ?? '', aide: '15 chiffres, sur l’étiquette. Ou envoyez IMEI# par SMS à la puce : le boîtier répond avec.' },
              { nom: 'gpsPuce', label: 'Numéro de la puce', type: 'tel', facultatif: true, valeur: moto.gpsPuce ?? '', aide: 'La carte SIM glissée dans le boîtier : c’est à ce numéro qu’on envoie les commandes.' },
            ]} />
          <Action bouton="Noter une relance" icone="message" valider="Enregistrer" fait="Relance notée" chemin={`motos/${id}/evenements`} fixe={{ type: 'relance' }}
            texte="Un accident, une infraction ou une panne se notent dans l’onglet Papiers et entretien."
            champs={[{ nom: 'note', label: 'Note', type: 'texte' }]} />
          {enCours && (
            <>
              <Action bouton="Générer le contrat du remplaçant" icone="fichier" valider="Générer le PDF" fait="Contrat généré" chemin={`contrats/${enCours.id}/remplacement/contrat`}
                texte="Le PDF est rempli avec le dossier du nouveau conducteur et les montants choisis. Faites-le signer, puis remplacez le conducteur."
                champs={[
                  { ...choisir(libres), label: 'Nouveau conducteur' },
                  { nom: 'type', label: 'Contrat du nouveau conducteur', type: 'choix', valeur: 'reprise', options: [
                    { valeur: 'reprise', label: `Reprend le reste à payer (${fcfa(moto.resteAPayer)})` }, { valeur: 'nouveau', label: 'Nouveau contrat complet' }] },
                  { nom: 'dateEffet', label: 'Date du changement', type: 'instant', facultatif: true, aide: 'Vide : maintenant.' },
                  { nom: 'premiereEcheance', label: 'Premier samedi de paiement', type: 'date', facultatif: true, aide: 'Vide : au moins 7 jours après le changement.' },
                ]} />
              <Action bouton="Remplacer le conducteur" icone="conducteur" fait="Conducteur remplacé" chemin={`contrats/${enCours.id}/remplacer`}
                texte={`Le contrat de ${enCours.conducteur.nom} s’arrête et son compte est désactivé.`}
                champs={[
                  { ...choisir(libres), label: 'Nouveau conducteur' },
                  { nom: 'motif', label: 'Motif', type: 'choix', options: [
                    { valeur: 'abandon', label: 'Abandon' }, { valeur: 'faute', label: 'Faute' }, { valeur: 'accord', label: 'Accord' }, { valeur: 'autre', label: 'Autre' }] },
                  { nom: 'type', label: 'Contrat du nouveau conducteur', type: 'choix', valeur: 'reprise', options: [
                    { valeur: 'reprise', label: `Reprend le reste à payer (${fcfa(moto.resteAPayer)})` }, { valeur: 'nouveau', label: 'Nouveau contrat complet' }] },
                  { nom: 'dateEffet', label: 'Date du changement', type: 'instant', facultatif: true, aide: 'Vide : maintenant.' },
                  { nom: 'signe', label: 'Contrat signé', type: 'fichier', facultatif: true, aide: 'Obligatoire pour un candidat accepté, sauf s’il a signé sur son téléphone.' },
                  { nom: 'note', label: 'Note', type: 'texte', facultatif: true },
                ]} />
            </>
          )}
        </MenuActions>
      </Entete>

      <Onglets base={`/motos/${id}`} liste={onglets} actif={actif} />

      {actif === 'resume' && (
        <>
          <SignalementsATraiter signalements={moto.signalements} />
          <div className="colonnes">
            <section className="bloc">
              <div className="bloc-titre">
                <span className="actions">
                  <StatutDeMoto statut={moto.statut} />
                  {enCours && <span><LienConducteur c={enCours.conducteur} />, <Telephone numero={enCours.conducteur.telephone} /></span>}
                </span>
                {moto.finPrevue && moto.statut !== 'cedee' && (
                  <span className="doux">Fin prévue le {date(moto.finPrevue)}, <span className={moto.semainesEnRetard > 0 ? 'rouge' : moto.semainesDAvance > 0 ? 'vert' : undefined}>{rythme(moto.semainesEnRetard, moto.semainesDAvance)}</span></span>
                )}
              </div>
              <Chiffres liste={[
                { label: 'Déjà payé', valeur: fcfa(moto.totalPaye) },
                { label: 'Reste à payer', valeur: fcfa(moto.resteAPayer) },
                { label: 'Semaines payées', valeur: `${moto.semainesPayees} sur ${moto.semainesTotal}` },
                { label: 'Retard', valeur: fcfa(moto.retard), alerte: moto.retard > 0 },
                { label: 'Pénalités dues', valeur: fcfa(moto.penalitesDues), alerte: moto.penalitesDues > 0 },
                { label: 'Surplus', valeur: fcfa(moto.surplus) },
              ]} />
            </section>
            <section className="bloc">
              <div className="bloc-titre">
                <h2>Photos</h2>
                {moto.photos.length < PHOTOS_MAX && (
                  <Action bouton="Ajouter des photos" icone="photo" style="leger" valider="Ajouter" fait="Photos ajoutées" chemin={`motos/${id}/photos`}
                    texte="L’investisseur et le conducteur les verront aussi." champs={[{ nom: 'photos', label: 'Photos', type: 'photos', max: PHOTOS_MAX - moto.photos.length }]} />
                )}
              </div>
              {moto.photos.length ? <Galerie photos={moto.photos} plaque={moto.plaque} moto={id} /> : <Vide icone="photo">Aucune photo de cette moto.</Vide>}
            </section>
          </div>

          {dernier && (
            <section className="bloc">
              <div className="bloc-titre">
                <h2>Carnet de paiement</h2>
                <span className="doux">{dernier.conducteur.nom}, {fcfa(dernier.parametres.montantHebdo)} par semaine, {fcfa(dernier.parametres.montantTotal)} en tout</span>
              </div>
              <Carnet echeances={dernier.echeances} enCours={dernier === enCours} />
            </section>
          )}

          <div className="colonnes">
            <section className="bloc">
              <h2>La moto</h2>
              <Chiffres liste={[
                { label: 'Châssis', valeur: moto.chassis },
                { label: 'Achetée le', valeur: date(moto.dateAchat) },
                { label: 'Prix d’achat', valeur: fcfa(moto.prixAchat) },
                { label: 'IMEI du boîtier GPS', valeur: moto.gpsImei?.replace(/(\d{3})(?=\d)/g, '$1 ') ?? 'Non renseigné' },
                { label: 'Puce du boîtier', valeur: moto.gpsPuce ? telephone(moto.gpsPuce) : 'Non renseignée' },
              ]} />
            </section>
            <BlocRentabilite r={moto.rentabilite} />
          </div>
        </>
      )}

      {actif === 'paiements' && (
        <>
          {enCours && (
            <section className="bloc">
              <div className="bloc-titre"><h2>Paiements de {enCours.conducteur.nom}</h2><span className="doux">{fcfa(enCours.paiements.filter((p) => !p.annule).reduce((s, p) => s + p.montant, 0))} au total</span></div>
              {!especes && <p className="doux petit">Ce conducteur paie en mobile money. Pour encaisser des espèces, autorisez-les dans sa <Link href={`/conducteurs/${enCours.conducteur.id}`} prefetch={false}>fiche conducteur</Link>.</p>}
              <Paiements contrat={enCours} />
            </section>
          )}

          {enCours && enCours.penalites.length > 0 && (
            <section className="bloc">
              <h2>Pénalités</h2>
              <Tableau lignes={enCours.penalites.toReversed()} max={10} cle={(p) => p.echeance} colonnes={[
                { titre: 'Semaine', cellule: (p) => `Semaine ${p.echeance}` },
                { titre: 'Date', cellule: (p) => date(p.date) },
                { titre: 'Montant', nombre: true, cellule: (p) => fcfa(p.montant) },
                { titre: 'État', cellule: (p) => <span className={`statut ${PENALITES[p.statut][1]}`}>{PENALITES[p.statut][0]}</span> },
                { titre: 'Actions', nombre: true, muet: true, cellule: (p) => p.statut === 'due' && (
                  <Action bouton="Annuler" titre={`Annuler la pénalité de la semaine ${p.echeance}`} valider="Annuler la pénalité" fait="Pénalité annulée"
                    texte={`Le conducteur ne devra plus ces ${fcfa(p.montant)}.`} style="danger" chemin={`contrats/${enCours.id}/penalites/${p.echeance}/annuler`} champs={[MOTIF]} />
                ) },
              ]} />
            </section>
          )}

          {anciens.map((c) => (
            <section className="bloc" key={c.id}>
              <div className="bloc-titre">
                <h2>Ancien contrat, <LienConducteur c={c.conducteur} /></h2>
                <span className="statut neutre">{FINS[c.statut]}</span>
              </div>
              <p className="doux">
                Commencé le {date(c.parametres.debut)}{c.parametres.arreteLe && `, arrêté le ${date(c.parametres.arreteLe)} (${c.motifFin})`}.
              </p>
              {c.statut !== 'solde' && (
                <p>{c.detteAbandonnee ? 'Sa dette a été annulée.' : c.montantDu > 0
                  ? `Il reste ${fcfa(c.retard)} de retard et ${fcfa(c.penalitesDues)} de pénalités à son nom.` : 'Ce conducteur ne doit plus rien.'}</p>
              )}
              {(c.montantDu > 0 || c.surplus > 0) && (
                <div className="actions">
                  {c.montantDu > 0 && <Encaisser contrat={c} />}
                  {c.surplus > 0 && <Action bouton={`Rendre ${fcfa(c.surplus)}`} titre="Noter le surplus rendu" valider="Noter comme rendu" fait="Surplus noté comme rendu" chemin={`contrats/${c.id}/solde-sortie`}
                    fixe={{ action: 'rendre_surplus' }} texte={`Rendez d’abord ${fcfa(c.surplus)} à ${c.conducteur.nom}, puis notez-le ici.`}
                    champs={[{ nom: 'motif', label: 'Comment l’argent a été rendu', type: 'texte' }]} />}
                  {c.montantDu > 0 && <Action bouton="Annuler la dette" fait="Dette annulée" style="danger" chemin={`contrats/${c.id}/solde-sortie`} fixe={{ action: 'abandonner_dette' }}
                    texte={`${c.conducteur.nom} ne devra plus ${fcfa(c.montantDu)}. Vous ne pourrez pas revenir en arrière.`} champs={[MOTIF]} />}
                </div>
              )}
              <details><summary>Voir ses paiements ({c.paiements.length})</summary><Paiements contrat={c} /></details>
            </section>
          ))}

          {!moto.contrats.length && <section className="bloc"><Vide icone="billet">Pas encore de contrat sur cette moto, donc aucun paiement.</Vide></section>}
        </>
      )}

      {actif === 'papiers' && (
        <>
          <PapiersMoto moto={id} papiers={moto.papiers} />
          <IncidentsMoto moto={id} incidents={moto.incidents} />
          <EntretiensMoto moto={id} entretiens={moto.entretiens} />
        </>
      )}

      {actif === 'historique' && (
        <div className="colonnes">
          <section className="bloc">
            <div className="bloc-titre">
              <h2>Événements</h2>
              <Link className="pousse" href={`/journal?moto=${id}`} prefetch={false}>Tout l’historique</Link>
            </div>
            {moto.evenements.length ? (
              <VoirPlus total={moto.evenements.length} max={10}>
                <ul className="journal">
                  {moto.evenements.map((e, n) => (
                    <li key={e.id} className={n >= 10 ? 'en-plus' : undefined}>
                      <Pastille action={e.type} />
                      <div>
                        <strong>{e.type === 'changement_conducteur' ? 'Changement de conducteur' : ACTIONS[e.type]}</strong>
                        {e.note && <span>{e.note}</span>}
                        <span className="doux petit">{dateHeure(e.date)}, {e.auteur}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </VoirPlus>
            ) : <Vide icone="journal">Aucun événement.</Vide>}
          </section>
          <section className="bloc">
            <h2>Contrats générés</h2>
            {generes.length ? <ContratsGeneres liste={generes} /> : <Vide icone="fichier">Aucun contrat PDF généré pour cette moto.</Vide>}
          </section>
        </div>
      )}
    </>
  );
}
