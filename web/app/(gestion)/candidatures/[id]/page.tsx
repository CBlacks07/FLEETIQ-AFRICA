import Link from 'next/link';
import type { ReactNode } from 'react';
import { Action, type Champ } from '@/composants/action';
import { ContratsGeneres, Entete, Telephone } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { Pieces } from '@/composants/pieces';
import { api } from '@/lib/api';
import { EXPERIENCES, STATUTS } from '@/lib/candidature';
import { date, dateHeure, PIECES_IDENTITE } from '@/lib/format';
import type { ContratGenere, DossierCandidat } from '@/lib/types';

export const metadata = { title: 'Dossier du candidat' };

const ETAPES = { ...Object.fromEntries(Object.entries(STATUTS).map(([s, [label]]) => [s, label])), envoyee: 'Candidature envoyée', acceptee: 'Acceptée', a_signer: 'Moto réservée, contrat à signer' } as Record<string, string>;

function Actions({ c, prepare }: { c: DossierCandidat; prepare?: ContratGenere }) {
  const chemin = `candidatures/${c.id}`;
  const aDecider = c.statut === 'envoyee' || c.statut === 'en_examen';
  const motos: Champ = {
    nom: 'moto', label: 'Moto libre', type: 'choix', options: c.motosLibres.map((m) => ({ valeur: m.id, label: `${m.plaque}, investisseur ${m.investisseur}` })),
    ...(!c.motosLibres.length && { aide: 'Aucune moto libre. Ajoutez-en une dans la page Motos.' }),
  };
  const rendezVous: Champ = { nom: 'message', label: 'Message au candidat', type: 'texte', facultatif: true, aide: 'Par exemple : venez signer lundi à 9h au bureau, avec votre garant.' };
  return (
    <>
      {aDecider && <Action bouton="Accepter" icone="valide" titre={`Accepter ${c.nom} ?`} valider="Accepter le candidat" fait="Candidature acceptée" style="principal" chemin={`${chemin}/accepter`}
        texte="Un SMS lui annonce la bonne nouvelle. Vous lui réserverez ensuite une moto." />}
      {c.statut === 'acceptee' && <Action bouton="Réserver une moto" icone="moto" valider="Réserver la moto" fait="Moto réservée" style="principal" chemin={`${chemin}/moto`}
        texte="La moto est gardée pour ce candidat jusqu’à la signature. Il recevra un SMS." champs={[motos, rendezVous]} />}
      {c.statut === 'a_signer' && (
        <>
          <Action bouton="Générer le contrat" icone="fichier" valider="Générer le PDF" fait="Contrat généré" style={prepare ? undefined : 'principal'} chemin={`${chemin}/contrat`}
            texte={`Le PDF est rempli avec le dossier de ${c.nom}, la moto ${c.moto?.plaque} et les montants en vigueur. Il apparaît ensuite dans le bloc Contrat, prêt à imprimer en deux exemplaires.`}
            champs={[
              { nom: 'debut', label: 'Début du contrat', type: 'instant', facultatif: true, aide: 'Vide : aujourd’hui. Mettez le jour prévu pour la signature.' },
              { nom: 'premiereEcheance', label: 'Premier samedi de paiement', type: 'date', facultatif: true, aide: 'Vide : au moins 7 jours après le début.' },
            ]} />
          <Action bouton={prepare?.signeTelephone ? 'Activer le contrat' : 'Importer le contrat signé'} icone="fichier" valider="Activer le contrat" fait="Contrat actif" style={prepare ? 'principal' : undefined} chemin={`${chemin}/signer`}
            texte={`${c.nom} devient conducteur de la moto ${c.moto?.plaque}. Son carnet de paiement est créé et l’investisseur est prévenu.${prepare ? ` Les dates sont celles du contrat ${prepare.numero}.` : ''}`}
            champs={[
              prepare?.signeTelephone
                ? { nom: 'contrat', label: 'Photo du contrat papier', type: 'fichier', facultatif: true, aide: `Signé sur son téléphone le ${dateHeure(prepare.signeTelephone.le)} : ce PDF signé sera gardé. Ajoutez une photo seulement s’il a aussi signé le papier.` }
                : { nom: 'contrat', label: 'Contrat signé (photo ou PDF)', type: 'fichier', aide: 'Il peut aussi le signer sur son téléphone, depuis son espace.' },
              { nom: 'debut', label: 'Début du contrat', type: 'instant', facultatif: true, valeur: prepare?.debut.slice(0, 16), aide: 'Vide : le contrat commence maintenant.' },
              { nom: 'premiereEcheance', label: 'Premier samedi de paiement', type: 'date', facultatif: true, valeur: prepare?.premiereEcheance, aide: 'Vide : au moins 7 jours après le début.' },
            ]} />
          {c.motosLibres.length > 0 && <Action bouton="Changer de moto" valider="Réserver cette moto" fait="Moto changée" chemin={`${chemin}/moto`} champs={[motos, rendezVous]} />}
          <Action bouton="Libérer la moto" fait="Moto libérée" chemin={`${chemin}/liberer`} texte="Le candidat reste accepté, mais sans moto. Il recevra un SMS."
            champs={[{ nom: 'message', label: 'Motif, envoyé au candidat', type: 'texte' }]} />
        </>
      )}
      {c.statut === 'envoyee' && <Action bouton="Mettre en examen" titre="Mettre ce dossier en examen ?" valider="Mettre en examen" fait="Dossier en examen" chemin={`${chemin}/examiner`} texte="Le candidat saura que vous étudiez son dossier." />}
      {c.statut === 'refusee' && <Action bouton="Reprendre le dossier" titre="Reprendre ce dossier ?" valider="Remettre en examen" fait="Dossier en examen" chemin={`${chemin}/examiner`} texte="Il repasse en examen et le candidat est prévenu." />}
      {aDecider && <Action bouton="Demander un complément" valider="Envoyer la demande" fait="Demande envoyée" chemin={`${chemin}/complement`}
        texte="Le candidat pourra corriger son dossier et le renvoyer." champs={[{ nom: 'message', label: 'Ce qu’il faut refaire', type: 'texte', aide: 'Par exemple : la photo du permis est floue.' }]} />}
      {!['refusee', 'active'].includes(c.statut) && <Action bouton="Refuser" titre={`Refuser ${c.nom}`} valider="Refuser la candidature" fait="Candidature refusée" style="danger" chemin={`${chemin}/refuser`}
        texte="Le motif est envoyé au candidat." champs={[{ nom: 'message', label: 'Motif', type: 'texte' }]} />}
    </>
  );
}

function Infos({ liste }: { liste: [string, ReactNode][] }) {
  return <dl className="detail infos">{liste.map(([label, v]) => <div key={label}><dt>{label}</dt><dd>{v || 'Non renseigné'}</dd></div>)}</dl>;
}

const age = (naissance: string) => Math.floor((Date.now() - new Date(naissance).getTime()) / (365.25 * 86_400_000));

export default async function PageCandidat({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [c, generes] = await Promise.all([api<DossierCandidat>(`candidatures/${id}`), api<ContratGenere[]>(`contrats-generes?conducteur=${id}`)]);
  // Le dernier PDF préparé pour la moto réservée, pas encore signé
  const prepare = generes.find((g) => !g.signe && g.moto === c.moto?.id);
  const [label, couleur] = STATUTS[c.statut];
  return (
    <>
      <Entete titre={c.nom} retour={['/candidatures', 'Toutes les candidatures']}
        texte={<span className="actions"><span className={`statut ${couleur}`}>{label}</span><Telephone numero={c.telephone} />{c.moto && <Link className="plaque" href={`/motos/${c.moto.id}`}>{c.moto.plaque}</Link>}</span>}>
        <Actions c={c} prepare={prepare} />
      </Entete>
      <section className="bloc">
        <h2>Pièces</h2>
        <Pieces pieces={c.pieces} candidat={c.nom} />
      </section>
      <div className="colonnes">
        <div className="pile">
          <section className="bloc">
            <h2>Identité</h2>
            <Infos liste={[
              ['Date de naissance', c.dateNaissance && `${date(c.dateNaissance)} (${age(c.dateNaissance)} ans)`], ['Lieu de naissance', c.lieuNaissance], ['Quartier et adresse', c.adresse],
              ['Expérience en tricycle', c.experience && (c.experience === 'aucune' ? 'Aucune' : EXPERIENCES[c.experience])], ['Pièce d’identité', c.pieceIdentite && `${c.pieceType ? `${PIECES_IDENTITE[c.pieceType]}, ` : ''}${c.pieceIdentite}`],
              ['Valable jusqu’au', c.pieceExpire && <span className={c.pieceExpire <= new Date().toISOString().slice(0, 10) ? 'rouge' : undefined}>{date(c.pieceExpire)}</span>], ['Permis', c.permis],
              ['Numéro YAS', c.yas && <Telephone numero={c.yas} />], ['Numéro Flooz', c.flooz && <Telephone numero={c.flooz} />],
            ]} />
          </section>
          <section className="bloc">
            <h2>Garant</h2>
            <Infos liste={[['Nom', c.garantNom], ['Lien avec le candidat', c.garantLien], ['Quartier', c.garantAdresse], ['Téléphone', c.garantTelephone && <Telephone numero={c.garantTelephone} />]]} />
            <p className="confiance"><Icone nom="appeler" /><span>Appelez le garant avant d’accepter : vérifiez qu’il connaît le candidat et qu’il est d’accord pour s’engager.</span></p>
            {c.declarationLe && <p className="doux petit">Informations certifiées exactes et accord du garant confirmé par le candidat le {date(c.declarationLe)}.</p>}
          </section>
          {(c.contrat || generes.length > 0) && (
            <section className="bloc">
              <div className="bloc-titre"><h2>Contrat</h2>{c.contrat && <Link className="plaque" href={`/motos/${c.contrat.moto}`}>{c.contrat.plaque}</Link>}</div>
              {c.contrat && <a className="bouton" href={`/api/fichiers/${c.contrat.signe}`} target="_blank" rel="noreferrer"><Icone nom="fichier" />Voir le contrat signé</a>}
              {generes.length > 0 && <ContratsGeneres liste={generes} />}
            </section>
          )}
        </div>
        <section className="bloc">
          <h2>Historique</h2>
          <ul className="journal">
            {c.etapes.map((e) => (
              <li key={e.id}><div><strong>{ETAPES[e.statut]}</strong>{e.message && <span>« {e.message} »</span>}<span className="doux petit">{dateHeure(e.date)}</span></div></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
