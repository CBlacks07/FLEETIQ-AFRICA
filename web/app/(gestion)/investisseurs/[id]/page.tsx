import Link from 'next/link';
import { Action } from '@/composants/action';
import { Chiffres, Entete, Journal, LienConducteur, MotoAvecPhoto, Progression, StatutDeMoto, Telephone, Vide } from '@/composants/affichage';
import { AlertesComptes, ListeComptes } from '@/composants/comptes';
import { Icone } from '@/composants/icone';
import { Reverser } from '@/composants/reverser';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { date, fcfa, FREQUENCES, MODES, PIECES_IDENTITE } from '@/lib/format';
import type { FicheInvestisseur, LigneJournal, Reversement } from '@/lib/types';

export const metadata = { title: 'Fiche investisseur' };

const STATUTS: Record<Reversement['statut'], [string, string]> = {
  confirme: ['Envoyé', ''], recu: ['Bien reçu', 'bon'], signale: ['Problème signalé', 'mauvais'], annule: ['Annulé', 'neutre'],
};

export default async function PageInvestisseur({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [i, activite] = await Promise.all([
    api<FicheInvestisseur>(`investisseurs/${id}`), api<LigneJournal[]>(`journal?investisseur=${encodeURIComponent(id)}&limite=15`),
  ]);
  const { compte } = i;
  return (
    <>
      <Entete titre={i.nom} retour={['/investisseurs', 'Tous les investisseurs']} texte={<><Telephone numero={i.telephone} />{i.email && `, ${i.email}`}{i.adresse && `, ${i.adresse}`}. Reversé {FREQUENCES[i.frequence].toLowerCase()}.</>}>
        <Action bouton="Téléphone perdu" icone="cadenas" style="leger" chemin={`utilisateurs/${id}/appareils/retirer`} titre={`Retirer les appareils de ${i.nom} ?`}
          valider="Retirer ses appareils" fait="Appareils retirés"
          texte="Ses téléphones ne s’ouvriront plus avec l’empreinte ou le code : il devra se reconnecter avec un code SMS sur son numéro." />
        {compte.aReverser > 0 && <Reverser investisseur={id} nom={i.nom} total={compte.aReverser} comptes={i} />}
      </Entete>
      <Confiance i={i} />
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
        <h2>Ses motos</h2>
        {i.motos.length ? (
          <Tableau lignes={i.motos} cle={(m) => m.id} colonnes={[
            { titre: 'Moto', cellule: (m) => <MotoAvecPhoto moto={m} /> },
            { titre: 'État', cellule: (m) => <StatutDeMoto statut={m.statut} /> },
            { titre: 'Conducteur', cellule: (m) => m.conducteur ? <LienConducteur c={m.conducteur} /> : <span className="doux">Aucun</span> },
            { titre: 'Semaines payées', cellule: (m) => <Progression moto={m} /> },
            { titre: 'Part gagnée', nombre: true, cellule: (m) => fcfa(m.partAcquise) },
            { titre: 'Retard', nombre: true, cellule: (m) => m.retard ? <strong className="rouge">{fcfa(m.retard)}</strong> : <span className="doux">Aucun</span> },
          ]} />
        ) : <Vide icone="moto">Aucune moto. Ajoutez-en une dans la page Motos.</Vide>}
      </section>
      <section className="bloc">
        <h2>Reversements</h2>
        {i.reversements.length ? (
          <Tableau lignes={i.reversements} cle={(r) => r.id} colonnes={[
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
      <section className="bloc">
        <div className="bloc-titre"><h2>Activité</h2><Link href={`/journal?investisseur=${id}`} prefetch={false}>Tout voir dans le journal</Link></div>
        <Journal lignes={activite} />
      </section>
    </>
  );
}

const JOUR = 24 * 3600 * 1000;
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
