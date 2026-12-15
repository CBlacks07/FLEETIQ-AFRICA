import Link from 'next/link';
import { Action } from '@/composants/action';
import { Chiffres, Entete, Journal, Plaque, Telephone, Vide } from '@/composants/affichage';
import { BlocDonnees } from '@/composants/effacement';
import { Document, Remboursement, TYPES_INCIDENT } from '@/composants/historique-moto';
import { Icone } from '@/composants/icone';
import { MenuActions } from '@/composants/menu-actions';
import { Onglets, ongletActif } from '@/composants/onglets';
import { RelanceSms } from '@/composants/relance-sms';
import { PastilleFiabilite } from '@/composants/suivi';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { EXPERIENCES } from '@/lib/candidature';
import { date, fcfa, MODES, PIECES_IDENTITE } from '@/lib/format';
import type { FicheConducteur, LigneJournal, Retard } from '@/lib/types';

export const metadata = { title: 'Fiche conducteur' };

const STATUTS: Record<FicheConducteur['contrats'][number]['statut'], [string, string]> = {
  actif: ['En cours', 'bon'], suspendu: ['Suspendu, moteur coupé', 'attention'], solde: ['Soldé, moto cédée', ''],
  remplace: ['Remplacé', 'neutre'], resilie: ['Résilié', 'neutre'],
};

// Une ligne « titre : valeur », seulement si la valeur est connue
const Info = ({ titre, children }: { titre: string; children: React.ReactNode }) =>
  children ? <div><dt>{titre}</dt><dd>{children}</dd></div> : null;

export default async function PageConducteur({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string }> }) {
  const [{ id }, { onglet }] = await Promise.all([params, searchParams]);
  const [c, activite, retards] = await Promise.all([
    api<FicheConducteur>(`conducteurs/${id}`),
    api<LigneJournal[]>(`journal?conducteur=${encodeURIComponent(id)}&limite=30`),
    api<Retard[]>('retards'),
  ]);
  const enCours = c.contrats.find((x) => x.statut === 'actif' || x.statut === 'suspendu');
  const retard = retards.find((r) => r.conducteur.id === id);
  const valides = c.paiements.filter((p) => !p.annule);
  const aRembourser = c.incidents.filter((i) => i.aRembourser && !i.rembourseLe);
  const dette = aRembourser.reduce((s, i) => s + (i.montant ?? 0), 0);

  const onglets = [
    { id: 'resume', titre: 'Résumé' },
    { id: 'paiements', titre: 'Paiements', nombre: c.paiements.length },
    { id: 'contrats', titre: 'Contrats', nombre: c.contrats.length },
    { id: 'incidents', titre: 'Incidents', nombre: c.incidents.length, alerte: dette > 0 },
    { id: 'historique', titre: 'Historique' },
  ];
  const actif = ongletActif(onglets, onglet);

  return (
    <>
      <Entete titre={c.nom} retour={['/conducteurs', 'Tous les conducteurs']}
        texte={<><Telephone numero={c.telephone} />{c.adresse && `, ${c.adresse}`}. {c.especesAutorisees ? 'Peut payer en espèces.' : 'Paie en mobile money.'}</>}>
        <a className="bouton" href={`tel:${c.telephone}`}><Icone nom="appeler" />Appeler</a>
        {retard && <RelanceSms r={retard} />}
        <MenuActions danger={
          <Action bouton="Téléphone perdu" icone="cadenas" style="danger" chemin={`utilisateurs/${id}/appareils/retirer`} titre={`Retirer les appareils de ${c.nom} ?`}
            valider="Retirer ses appareils" fait="Appareils retirés" texte="Ses téléphones ne s’ouvriront plus avec l’empreinte ou le code : il devra se reconnecter avec un code SMS sur son numéro." />
        }>
          {c.candidature && <Link className="bouton" href={`/candidatures/${id}`} prefetch={false}><Icone nom="fichier" />Son dossier de candidature</Link>}
          {c.especesAutorisees
            ? <Action bouton="Interdire les espèces" icone="billet" titre="Interdire les espèces ?" valider="Interdire les espèces" fait="Espèces interdites" methode="PATCH" chemin={`conducteurs/${id}/especes`} fixe={{ autorisees: false }} texte={`${c.nom} devra payer en mobile money.`} />
            : <Action bouton="Autoriser les espèces" icone="billet" fait="Espèces autorisées" methode="PATCH" chemin={`conducteurs/${id}/especes`} fixe={{ autorisees: true }}
                texte={`${c.nom} pourra payer en espèces, auprès de vous ou d’un agent.`} champs={[{ nom: 'motif', label: 'Motif', type: 'texte', aide: 'Par exemple : pas de smartphone.' }]} />}
        </MenuActions>
      </Entete>

      <Onglets base={`/conducteurs/${id}`} liste={onglets} actif={actif} />

      {actif === 'resume' && (
        <>
          <p className="repere-fiabilite"><strong>Fiabilité</strong> <PastilleFiabilite f={c.fiabilite} details /></p>

          {!c.actif && <p className="confiance attention"><Icone nom="cadenas" /><span>Ce compte est désactivé : {c.nom} ne peut plus se connecter.</span></p>}
          {dette > 0 && <p className="confiance attention"><Icone nom="alerte" /><span>{fcfa(dette)} à rembourser pour des accidents ou infractions. Le détail est dans l’onglet <Link href={`/conducteurs/${id}?onglet=incidents`} scroll={false} prefetch={false}>Incidents</Link>.</span></p>}

          {enCours ? (
            <section className="semaine">
              <div>
                <h2>Moto <Plaque id={enCours.moto} plaque={enCours.plaque} /></h2>
                <p className="du">{enCours.retard + enCours.penalitesDues > 0 ? `${fcfa(enCours.retard + enCours.penalitesDues)} en retard` : 'À jour'}</p>
              </div>
              <Chiffres liste={[
                { label: 'Semaines payées', valeur: enCours.semainesPayees },
                { label: 'Déjà payé', valeur: fcfa(enCours.totalPaye) },
                { label: 'Reste à payer', valeur: fcfa(enCours.resteAPayer) },
                { label: 'Par semaine', valeur: fcfa(enCours.montantHebdo) },
                { label: 'Fin prévue', valeur: enCours.finPrevue ? date(enCours.finPrevue) : '–' },
                ...(enCours.penalitesDues > 0 ? [{ label: 'Pénalités', valeur: fcfa(enCours.penalitesDues), alerte: true }] : []),
              ]} />
            </section>
          ) : <section className="bloc"><Vide icone="moto">Pas de moto en ce moment. Un conducteur sans contrat peut recevoir une moto depuis sa fiche moto.</Vide></section>}

          <div className="colonnes">
            <section className="bloc">
              <h2>Identité</h2>
              <dl className="detail">
                <Info titre="Né le">{c.dateNaissance && `${date(c.dateNaissance)}${c.lieuNaissance ? `, à ${c.lieuNaissance}` : ''}`}</Info>
                <Info titre="Pièce">{c.pieceIdentite && `${c.pieceType ? PIECES_IDENTITE[c.pieceType] : 'Pièce'} n° ${c.pieceIdentite}${c.pieceExpire ? `, valable jusqu’au ${date(c.pieceExpire)}` : ''}`}</Info>
                <Info titre="Permis">{c.permis}</Info>
                <Info titre="Expérience">{c.experience && EXPERIENCES[c.experience]}</Info>
                <Info titre="YAS">{c.yas && <Telephone numero={c.yas} />}</Info>
                <Info titre="Flooz">{c.flooz && <Telephone numero={c.flooz} />}</Info>
                <Info titre="Espèces">{c.especesAutorisees && (c.especesMotif ?? 'Autorisées')}</Info>
              </dl>
            </section>
            <div className="pile">
              <section className="bloc">
                <h2>Garant</h2>
                {c.garantNom ? (
                  <dl className="detail">
                    <Info titre="Nom">{c.garantNom}{c.garantLien && `, ${c.garantLien}`}</Info>
                    <Info titre="Téléphone">{c.garantTelephone && <Telephone numero={c.garantTelephone} />}</Info>
                    <Info titre="Adresse">{c.garantAdresse}</Info>
                  </dl>
                ) : <p className="doux">Aucun garant renseigné.</p>}
              </section>
              <BlocDonnees id={id} nom={c.nom} />
            </div>
          </div>
        </>
      )}

      {actif === 'paiements' && (
        <section className="bloc">
          <div className="bloc-titre"><h2>Paiements</h2>{valides.length > 0 && <span className="doux">{fcfa(valides.reduce((s, p) => s + p.montant, 0))} au total</span>}</div>
          {c.paiements.length ? (
            <Tableau lignes={c.paiements} max={10} cle={(p) => p.id} colonnes={[
              { titre: 'Date', cellule: (p) => date(p.date) },
              { titre: 'Moto', cellule: (p) => <Plaque id={p.moto} plaque={p.plaque} /> },
              { titre: 'Moyen', cellule: (p) => MODES[p.mode] },
              { titre: 'Montant', nombre: true, cellule: (p) => p.annule ? <span className="doux"><s>{fcfa(p.montant)}</s> annulé</span> : <strong>{fcfa(p.montant)}</strong> },
            ]} />
          ) : <Vide icone="recu">Aucun paiement pour l’instant.</Vide>}
        </section>
      )}

      {actif === 'contrats' && (
        <section className="bloc">
          <h2>Contrats</h2>
          {c.contrats.length ? (
            <Tableau lignes={c.contrats} cle={(x) => x.id} colonnes={[
              { titre: 'Moto', cellule: (x) => <Plaque id={x.moto} plaque={x.plaque} /> },
              { titre: 'Début', cellule: (x) => date(x.debut) },
              { titre: 'État', cellule: (x) => <span><span className={`statut ${STATUTS[x.statut][1]}`}>{STATUTS[x.statut][0]}</span>{x.motifFin && <><br /><span className="doux petit">{x.motifFin}</span></>}</span> },
              { titre: 'Semaines payées', nombre: true, cellule: (x) => x.semainesPayees },
              { titre: 'Payé', nombre: true, cellule: (x) => fcfa(x.totalPaye) },
            ]} />
          ) : <Vide icone="fichier">Aucun contrat pour l’instant.</Vide>}
        </section>
      )}

      {actif === 'incidents' && (
        <section className="bloc">
          <div className="bloc-titre">
            <h2>Accidents et infractions</h2>
            {dette > 0 && <span className="statut attention">{fcfa(dette)} à rembourser</span>}
          </div>
          {c.incidents.length ? (
            <>
              <p className="doux">
                {c.incidents.length} en tout pendant qu’il avait une moto
                {c.incidents.some((i) => i.montant) && `, ${fcfa(c.incidents.reduce((s, i) => s + (i.montant ?? 0), 0))} de frais et d’amendes`}.
                {' '}Un incident se note depuis la fiche de la moto.
              </p>
              <Tableau lignes={c.incidents} max={10} cle={(i) => i.id} colonnes={[
                { titre: 'Date', cellule: (i) => <span className="insecable">{date(i.date)}</span> },
                { titre: 'Moto', cellule: (i) => <Plaque id={i.moto} plaque={i.plaque} /> },
                { titre: 'Quoi', cellule: (i) => <span><strong>{TYPES_INCIDENT[i.type]}</strong><br /><span className="doux petit">{[i.description, i.lieu].filter(Boolean).join(', ')}</span></span> },
                { titre: 'Montant', nombre: true, cellule: (i) => (i.montant ? fcfa(i.montant) : '') },
                { titre: 'Qui paie', cellule: (i) => (i.aRembourser ? <Remboursement i={i} /> : <span className="doux">L’entreprise</span>) },
                { titre: 'Pièce', cellule: (i) => <Document fichier={i.fichier} pdf={i.pdf} /> },
                { titre: '', cellule: (i) => (i.aRembourser && !i.rembourseLe
                  ? <Action bouton="Remboursé" icone="valide" style="leger" chemin={`incidents/${i.id}/rembourse`} titre="Noter le remboursement ?"
                      valider="C’est remboursé" fait="Remboursement noté" texte={`${c.nom} vous a rendu ${fcfa(i.montant ?? 0)} pour : ${TYPES_INCIDENT[i.type].toLowerCase()} du ${date(i.date)}.`} />
                  : null) },
              ]} />
            </>
          ) : <Vide icone="valide">Aucun accident ni infraction.</Vide>}
        </section>
      )}

      {actif === 'historique' && (
        <section className="bloc">
          <div className="bloc-titre"><h2>Activité</h2><Link href={`/journal?conducteur=${id}`} prefetch={false}>Tout voir dans le journal</Link></div>
          <Journal lignes={activite} max={10} />
        </section>
      )}
    </>
  );
}
