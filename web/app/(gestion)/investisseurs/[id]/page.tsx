import Link from 'next/link';
import { Action } from '@/composants/action';
import { Chiffres, Entete, Journal, LienConducteur, MotoAvecPhoto, Progression, StatutDeMoto, Telephone, Vide } from '@/composants/affichage';
import { AlertesComptes, ListeComptes } from '@/composants/comptes';
import { BlocDonnees } from '@/composants/effacement';
import { Icone } from '@/composants/icone';
import { MenuActions } from '@/composants/menu-actions';
import { Onglets, ongletActif } from '@/composants/onglets';
import { Reverser } from '@/composants/reverser';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { date, dateHeure, fcfa, FREQUENCES, mois, MODES, PIECES_IDENTITE } from '@/lib/format';
import type { FicheInvestisseur, LigneJournal, ReleveEnvoye, Reversement } from '@/lib/types';

export const metadata = { title: 'Fiche investisseur' };

const nomMois = (p: string) => { const t = mois(p); return t.charAt(0).toUpperCase() + t.slice(1); };

const STATUTS: Record<Reversement['statut'], [string, string]> = {
  confirme: ['Envoyé', ''], recu: ['Bien reçu', 'bon'], signale: ['Problème signalé', 'mauvais'], annule: ['Annulé', 'neutre'],
};

const JOUR = 24 * 3600 * 1000;

// Ce qui manque au dossier : pièce absente ou expirée, pas de convention signée
function manques(i: FicheInvestisseur) {
  const expiree = i.pieceExpire && new Date(i.pieceExpire).getTime() <= Date.now();
  return [!i.pieces?.identite && 'la pièce d’identité', expiree && 'une pièce encore valable', !i.pieces?.convention && 'la convention signée'].filter(Boolean) as string[];
}

export default async function PageInvestisseur({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ onglet?: string }> }) {
  const [{ id }, { onglet }] = await Promise.all([params, searchParams]);
  const [i, activite, releves] = await Promise.all([
    api<FicheInvestisseur>(`investisseurs/${id}`), api<LigneJournal[]>(`journal?investisseur=${encodeURIComponent(id)}&limite=30`),
    // Un serveur pas encore relancé ne connaît pas les relevés : la fiche s'affiche quand même
    api<{ mois: ReleveEnvoye[]; annees: ReleveEnvoye[] }>(`investisseurs/${id}/releves`).catch(() => null),
  ]);
  const ceMois = new Date().toISOString().slice(0, 7);
  const { compte } = i;
  const aFaire = manques(i);
  const signales = i.reversements.filter((r) => r.statut === 'signale').length;

  const onglets = [
    { id: 'resume', titre: 'Résumé' },
    { id: 'motos', titre: 'Motos', nombre: i.motos.length },
    { id: 'reversements', titre: 'Reversements', nombre: signales || i.reversements.length, alerte: signales > 0 },
    ...(releves ? [{ id: 'releves', titre: 'Relevés' }] : []),
    { id: 'dossier', titre: 'Dossier', nombre: aFaire.length, alerte: true },
  ];
  const actif = ongletActif(onglets, onglet);

  return (
    <>
      <Entete titre={i.nom} retour={['/investisseurs', 'Tous les investisseurs']} texte={<><Telephone numero={i.telephone} />{i.email && `, ${i.email}`}{i.adresse && `, ${i.adresse}`}. Reversé {FREQUENCES[i.frequence].toLowerCase()}.</>}>
        {compte.aReverser > 0 && <Reverser investisseur={id} nom={i.nom} total={compte.aReverser} comptes={i} />}
        <a className="bouton" href={`tel:${i.telephone}`}><Icone nom="appeler" />Appeler</a>
        <MenuActions danger={
          <Action bouton="Téléphone perdu" icone="cadenas" style="danger" chemin={`utilisateurs/${id}/appareils/retirer`} titre={`Retirer les appareils de ${i.nom} ?`}
            valider="Retirer ses appareils" fait="Appareils retirés"
            texte="Ses téléphones ne s’ouvriront plus avec l’empreinte ou le code : il devra se reconnecter avec un code SMS sur son numéro." />
        } />
      </Entete>

      <Onglets base={`/investisseurs/${id}`} liste={onglets} actif={actif} />

      {actif === 'resume' && (
        <>
          {aFaire.length > 0 && (
            <p className="confiance attention"><Icone nom="alerte" /><span>Il manque au dossier : {aFaire.join(', ')}. Complétez-le dans l’onglet <Link href={`/investisseurs/${id}?onglet=dossier`} scroll={false} prefetch={false}>Dossier</Link>.</span></p>
          )}
          {signales > 0 && (
            <p className="confiance danger"><Icone nom="alerte" /><span>{i.nom} a signalé un problème sur {signales > 1 ? `${signales} reversements` : 'un reversement'}. Répondez dans l’onglet <Link href={`/investisseurs/${id}?onglet=reversements`} scroll={false} prefetch={false}>Reversements</Link>.</span></p>
          )}
          <section className="semaine">
            <div><h2>À reverser</h2><p className="du">{fcfa(compte.aReverser)}</p></div>
            <Chiffres liste={[
              { label: 'Déjà reversé', valeur: fcfa(compte.reverse) },
              { label: 'Part gagnée', valeur: fcfa(compte.acquis) },
              { label: 'Capital investi', valeur: fcfa(compte.capitalInvesti) },
              { label: 'Capital récupéré', valeur: `${(compte.capitalRecupere / 100).toLocaleString('fr-FR')} %` },
              { label: 'Revenus à venir', valeur: fcfa(i.motos.reduce((s, m) => s + m.revenusAVenir, 0)) },
            ]} />
            {compte.aReverser < 0 && <p className="rouge">Un paiement déjà reversé a été annulé. Les {fcfa(-compte.aReverser)} de trop seront déduits des prochains reversements.</p>}
          </section>
          <section className="bloc">
            <div className="bloc-titre"><h2>Activité</h2><Link href={`/journal?investisseur=${id}`} prefetch={false}>Tout voir dans le journal</Link></div>
            <Journal lignes={activite} max={10} />
          </section>
        </>
      )}

      {actif === 'motos' && (
        <section className="bloc">
          <h2>Ses motos</h2>
          {i.motos.length ? (
            <Tableau lignes={i.motos} max={10} cle={(m) => m.id} colonnes={[
              { titre: 'Moto', cellule: (m) => <MotoAvecPhoto moto={m} /> },
              { titre: 'État', cellule: (m) => <StatutDeMoto statut={m.statut} /> },
              { titre: 'Conducteur', cellule: (m) => m.conducteur ? <LienConducteur c={m.conducteur} /> : <span className="doux">Aucun</span> },
              { titre: 'Semaines payées', cellule: (m) => <Progression moto={m} /> },
              { titre: 'Part gagnée', nombre: true, cellule: (m) => fcfa(m.partAcquise) },
              { titre: 'Retard', nombre: true, cellule: (m) => m.retard ? <strong className="rouge">{fcfa(m.retard)}</strong> : <span className="doux">Aucun</span> },
            ]} />
          ) : <Vide icone="moto">Aucune moto. Ajoutez-en une dans la page Motos.</Vide>}
        </section>
      )}

      {actif === 'reversements' && (
        <section className="bloc">
          <div className="bloc-titre"><h2>Reversements</h2><span className="doux">{fcfa(compte.reverse)} reversés en tout</span></div>
          {i.reversements.length ? (
            <Tableau lignes={i.reversements} max={10} cle={(r) => r.id} colonnes={[
              { titre: 'Date', cellule: (r) => date(r.date) },
              { titre: 'Montant', nombre: true, cellule: (r) => <strong>{fcfa(r.montant)}</strong> },
              { titre: 'Mode', cellule: (r) => MODES[r.mode] },
              { titre: 'Référence', cellule: (r) => <span className="reference">{r.reference}</span> },
              { titre: 'Preuve', cellule: (r) => r.preuve ? <a href={`/api/fichiers/${r.preuve}`} target="_blank" rel="noreferrer">Ouvrir</a> : <span className="doux">Historique</span> },
              { titre: 'État', cellule: (r) => (
                <div>
                  <span className={`statut ${STATUTS[r.statut][1]}`}>{STATUTS[r.statut][0]}</span>
                  {r.motif_annulation && <div className="petit">{r.motif_annulation}</div>}
                  {r.message && <div className="petit">« {r.message} »</div>}
                  {r.reponse && <div className="petit">Votre réponse : {r.reponse}</div>}
                </div>
              ) },
              { titre: 'Actions', muet: true, cellule: (r) => r.statut !== 'annule' && (
                <div className="actions">
                  {r.statut === 'signale' && <Action bouton="Répondre" valider="Envoyer la réponse" fait="Réponse envoyée" style="leger" chemin={`reversements/${r.id}/repondre`} texte={`${i.nom} a écrit : « ${r.message} »`} champs={[{ nom: 'reponse', label: 'Votre réponse', type: 'texte' }]} />}
                  <Action bouton="Annuler" titre="Annuler ce reversement" valider="Annuler le reversement" fait="Reversement annulé" style="danger" chemin={`reversements/${r.id}/annuler`}
                    texte={`Les ${fcfa(r.montant)} reviendront dans la somme à reverser. ${i.nom} recevra une notification.`} champs={[{ nom: 'motif', label: 'Motif', type: 'texte' }]} />
                </div>
              ) },
            ]} />
          ) : <Vide icone="reverser">Aucun reversement pour l’instant.</Vide>}
        </section>
      )}

      {actif === 'releves' && releves && (
        <section className="bloc">
          <div className="bloc-titre">
            <h2>Relevés</h2>
            {releves.annees.length > 0 && (
              <span className="actions">
                {releves.annees.map((a) => <a key={a.periode} className="bouton" href={`/api/investisseurs/${id}/releves/${a.periode}`}>Année {a.periode}</a>)}
              </span>
            )}
          </div>
          <p className="doux">Chaque mois, le 1er à 8h, {i.nom} reçoit un SMS avec les chiffres du mois passé ; le PDF est dans son application.</p>
          {releves.mois.length ? (
            <Tableau lignes={releves.mois} max={10} cle={(r) => r.periode} colonnes={[
              { titre: 'Mois', cellule: (r) => <strong>{nomMois(r.periode)}</strong> },
              { titre: 'Sa part', nombre: true, cellule: (r) => fcfa(r.gagne) },
              { titre: 'Reversé', nombre: true, cellule: (r) => fcfa(r.recu) },
              { titre: 'Reste à la fin', nombre: true, cellule: (r) => <strong>{fcfa(r.apres)}</strong> },
              { titre: 'Envoi', cellule: (r) => r.periode === ceMois ? <span className="statut neutre">Mois en cours</span>
                : r.envoyeLe ? <span className="petit">Envoyé le {dateHeure(r.envoyeLe)}</span> : <span className="doux petit">Pas encore envoyé</span> },
              { titre: 'Actions', nombre: true, muet: true, cellule: (r) => (
                <div className="actions sur-une-ligne en-ligne">
                  <a className="bouton" href={`/api/investisseurs/${id}/releves/${r.periode}`}>PDF</a>
                  {r.periode !== ceMois && (
                    <Action bouton={r.envoyeLe ? 'Renvoyer' : 'Envoyer'} style="leger" chemin={`investisseurs/${id}/releves/${r.periode}/envoyer`}
                      titre={`Envoyer le relevé de ${mois(r.periode)} ?`} valider="Envoyer le SMS" fait="Relevé envoyé"
                      texte={`${i.nom} recevra un SMS avec sa part (${fcfa(r.gagne)}), ce qui a été reversé (${fcfa(r.recu)}) et le reste à recevoir (${fcfa(r.apres)}). Le PDF est dans son application.`} />
                  )}
                </div>
              ) },
            ]} />
          ) : <Vide icone="fichier">Pas encore de relevé : il apparaîtra après le premier paiement.</Vide>}
        </section>
      )}

      {actif === 'dossier' && (
        <>
          <Confiance i={i} />
          <BlocDonnees id={id} nom={i.nom} />
        </>
      )}
    </>
  );
}

const valeur = (v: string | null | undefined) => v || <span className="doux">Non renseigné</span>;

// Identité, comptes, personne à prévenir, convention : ce qui protège l'investisseur et le gestionnaire
function Confiance({ i }: { i: FicheInvestisseur }) {
  const piece = i.pieces?.identite;
  const reste = i.pieceExpire ? Math.ceil((new Date(i.pieceExpire).getTime() - Date.now()) / JOUR) : null;
  return (
    <div className="grille-confiance">
      <section className="bloc">
        <div className="bloc-titre"><h2>Identité</h2>
          <Action bouton={piece ? 'Remplacer la pièce' : 'Ajouter la pièce'} style="leger" chemin={`investisseurs/${i.id}/pieces/identite`} valider="Enregistrer la pièce" fait="Pièce enregistrée"
            texte="L’ancienne pièce reste gardée dans le dossier." champs={[
              { nom: 'pieceType', label: 'Pièce d’identité', type: 'choix', valeur: i.pieceType ?? undefined, options: Object.entries(PIECES_IDENTITE).map(([valeur, label]) => ({ valeur, label })) },
              { nom: 'pieceIdentite', label: 'Numéro de la pièce', valeur: i.pieceIdentite ?? undefined },
              { nom: 'pieceExpire', label: 'Valable jusqu’au', type: 'date' },
              { nom: 'fichier', label: 'Photo de la pièce', type: 'fichier', aide: 'Photo nette du recto, ou PDF recto verso. 5 Mo maximum.' },
            ]} />
        </div>
        {!piece && <p className="confiance danger"><Icone nom="alerte" /><span>Pas de pièce d’identité dans le dossier. Ajoutez-la avant le prochain reversement.</span></p>}
        {reste !== null && reste <= 0 && <p className="confiance danger"><Icone nom="alerte" /><span>Pièce expirée depuis le {date(i.pieceExpire!)}. Demandez une pièce valide.</span></p>}
        {reste !== null && reste > 0 && reste <= 60 && <p className="confiance attention"><Icone nom="horloge" /><span>La pièce expire le {date(i.pieceExpire!)}. Pensez à demander la nouvelle.</span></p>}
        <dl className="detail">
          <div><dt>Né(e) le</dt><dd>{i.dateNaissance ? date(i.dateNaissance) : valeur(null)}</dd></div>
          <div><dt>Adresse</dt><dd>{valeur(i.adresse)}</dd></div>
          <div><dt>Pièce</dt><dd>{i.pieceType ? `${PIECES_IDENTITE[i.pieceType]}, ${i.pieceIdentite}` : valeur(i.pieceIdentite)}</dd></div>
          <div><dt>Valable jusqu’au</dt><dd>{i.pieceExpire ? date(i.pieceExpire) : valeur(null)}</dd></div>
          {piece && <div><dt>Photo</dt><dd><a href={`/api/fichiers/${piece}`} target="_blank" rel="noreferrer">Ouvrir la pièce</a></dd></div>}
        </dl>
      </section>

      <section className="bloc">
        <div className="bloc-titre"><h2>Comptes de reversement</h2>
          <Action bouton="Changer les comptes" style="leger" chemin={`investisseurs/${i.id}/comptes`} methode="PATCH" valider="Changer les comptes" fait={`Comptes changés. ${i.nom} a reçu un SMS.`}
            texte={`Changement sensible : appelez ${i.nom} sur son numéro habituel pour confirmer. Il recevra un SMS, et l’ancien compte reste au journal.`}
            champs={[
              { nom: 'compteYas', label: 'Numéro YAS', type: 'tel', facultatif: true, valeur: i.comptes.yas ?? undefined },
              { nom: 'compteFlooz', label: 'Numéro Flooz', type: 'tel', facultatif: true, valeur: i.comptes.flooz ?? undefined },
              { nom: 'banque', label: 'Banque', facultatif: true, valeur: i.banque ?? undefined },
              { nom: 'compteBanque', label: 'RIB', facultatif: true, valeur: i.comptes.banque ?? undefined },
              { nom: 'modeReversement', label: 'Mode habituel', type: 'choix', valeur: i.modeReversement, options: (['yas', 'flooz', 'banque'] as const).map((m) => ({ valeur: m, label: MODES[m] })) },
              { nom: 'titulaire', label: 'Comptes au nom de', facultatif: true, valeur: i.titulaire ?? undefined, aide: 'Seulement si ce n’est pas l’investisseur.' },
              { nom: 'motif', label: 'Pourquoi ce changement ?', type: 'texte', aide: 'Par exemple : nouveau numéro, demandé par appel le 09/12.' },
            ]} />
        </div>
        <ListeComptes c={i} />
        <AlertesComptes c={i} nom={i.nom} />
        <p className="confiance"><Icone nom="cadenas" /><span>Chaque changement demande un motif, reste au journal et prévient l’investisseur par SMS.</span></p>
      </section>

      <section className="bloc">
        <div className="bloc-titre"><h2>Personne à prévenir</h2>
          <Action bouton={i.procheNom ? 'Changer' : 'Ajouter'} style="leger" chemin={`investisseurs/${i.id}/proche`} methode="PATCH" valider="Enregistrer" fait="Personne à prévenir enregistrée" champs={[
            { nom: 'procheNom', label: 'Nom et prénoms', valeur: i.procheNom ?? undefined },
            { nom: 'procheTelephone', label: 'Téléphone', type: 'tel', valeur: i.procheTelephone ?? undefined },
            { nom: 'procheLien', label: 'Lien avec l’investisseur', valeur: i.procheLien ?? undefined, aide: 'Épouse, frère, associé…' },
          ]} />
        </div>
        {i.procheNom ? (
          <dl className="detail">
            <div><dt>Nom</dt><dd>{i.procheNom}{i.procheLien && `, ${i.procheLien.toLowerCase()}`}</dd></div>
            <div><dt>Téléphone</dt><dd><Telephone numero={i.procheTelephone!} /></dd></div>
          </dl>
        ) : <p className="doux">Personne à joindre si l’investisseur ne répond plus. Pas encore renseignée.</p>}
      </section>

      <section className="bloc">
        <div className="bloc-titre"><h2>Convention d’investissement</h2>
          <Action bouton={i.pieces?.convention ? 'Remplacer' : 'Ajouter'} style="leger" chemin={`investisseurs/${i.id}/pieces/convention`} valider="Enregistrer" fait="Convention enregistrée"
            texte="Le document signé par vous deux. L’ancienne version reste gardée." champs={[
              { nom: 'fichier', label: 'Convention signée', type: 'fichier', aide: 'Photo ou PDF, 5 Mo maximum.' },
            ]} />
        </div>
        {i.pieces?.convention
          ? <p><a href={`/api/fichiers/${i.pieces.convention}`} target="_blank" rel="noreferrer">Ouvrir la convention signée</a></p>
          : <p className="confiance attention"><Icone nom="fichier" /><span>Pas encore de convention signée. Elle protège l’investisseur et vous en cas de désaccord.</span></p>}
      </section>
    </div>
  );
}
