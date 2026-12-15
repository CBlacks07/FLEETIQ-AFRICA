import Link from 'next/link';
import { Action } from '@/composants/action';
import { Entete, LienConducteur, Telephone, Vide } from '@/composants/affichage';
import { Icone } from '@/composants/icone';
import { PastilleFiabilite } from '@/composants/suivi';
import { Tableau } from '@/composants/tableau';
import { api } from '@/lib/api';
import { contient, initiales } from '@/lib/format';
import type { Conducteur } from '@/lib/types';

export const metadata = { title: 'Conducteurs' };

function Actions({ c }: { c: Conducteur }) {
  return (
    <div className="actions">
      {c.dossier && <Link className="bouton leger" href={`/candidatures/${c.id}`} prefetch={false}>Voir son dossier</Link>}
      {c.especesAutorisees
        ? <Action bouton="Interdire les espèces" titre="Interdire les espèces ?" valider="Interdire les espèces" fait="Espèces interdites" style="leger" methode="PATCH" chemin={`conducteurs/${c.id}/especes`} fixe={{ autorisees: false }} texte={`${c.nom} devra payer en mobile money.`} />
        : <Action bouton="Autoriser les espèces" fait="Espèces autorisées" style="leger" methode="PATCH" chemin={`conducteurs/${c.id}/especes`} fixe={{ autorisees: true }}
            texte={`${c.nom} pourra payer en espèces, auprès de vous ou d’un agent.`} champs={[{ nom: 'motif', label: 'Motif', type: 'texte', aide: 'Par exemple : pas de smartphone.' }]} />}
      <Action bouton="Téléphone perdu" style="leger" chemin={`utilisateurs/${c.id}/appareils/retirer`} titre={`Retirer les appareils de ${c.nom} ?`}
        valider="Retirer ses appareils" fait="Appareils retirés" texte="Ses téléphones ne s’ouvriront plus avec l’empreinte ou le code : il devra se reconnecter avec un code SMS sur son numéro." />
      {!c.actif && <Action bouton="Réactiver le compte" titre={`Réactiver le compte de ${c.nom} ?`} valider="Réactiver" fait="Compte réactivé" style="leger" methode="PATCH" chemin={`utilisateurs/${c.id}/actif`} fixe={{ actif: true }} texte={`${c.nom} pourra se reconnecter et recevoir une moto.`} />}
    </div>
  );
}

export default async function Conducteurs({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const tous = (await api<Conducteur[]>('conducteurs')).filter((c) => !c.candidat);
  const liste = tous.filter((c) => !q || contient(q, c.nom, c.telephone, c.plaque));
  return (
    <>
      <Entete titre="Conducteurs" texte={tous.length ? `${tous.filter((c) => c.plaque).length} avec une moto, ${tous.length} en tout` : undefined}>
        <Action bouton="Ajouter un conducteur" icone="ajouter" valider="Ajouter le conducteur" fait="Conducteur ajouté" style="principal" chemin="conducteurs" champs={[
          { nom: 'nom', label: 'Nom et prénoms' },
          { nom: 'telephone', label: 'Téléphone', type: 'tel', aide: 'Il servira à se connecter et à recevoir les SMS.' },
          { nom: 'yas', label: 'Numéro YAS', type: 'tel', facultatif: true },
          { nom: 'flooz', label: 'Numéro Flooz', type: 'tel', facultatif: true },
          { nom: 'adresse', label: 'Quartier et adresse', facultatif: true },
          { nom: 'pieceIdentite', label: 'Numéro de pièce d’identité', facultatif: true },
          { nom: 'permis', label: 'Numéro de permis', facultatif: true },
          { nom: 'garantNom', label: 'Nom du garant', facultatif: true },
          { nom: 'garantTelephone', label: 'Téléphone du garant', type: 'tel', facultatif: true },
        ]} />
      </Entete>
      <form className="filtres">
        <div className="champ"><label htmlFor="q">Nom, téléphone ou plaque</label><input id="q" name="q" type="search" defaultValue={q} /></div>
        <button className="bouton"><Icone nom="chercher" />Chercher</button>
      </form>
      <section className="bloc">
        {liste.length ? (
          <Tableau lignes={liste} cle={(c) => c.id} colonnes={[
            { titre: 'Nom', cellule: (c) => <span className="moto-ligne"><span className="initiales" aria-hidden>{initiales(c.nom)}</span><span><LienConducteur c={c} /><br /><Telephone numero={c.telephone} />{!c.actif && <><br /><span className="statut neutre">Compte désactivé</span></>}</span></span> },
            { titre: 'Moto', cellule: (c) => c.plaque ? <span className="plaque">{c.plaque}</span> : <span className="doux">Aucune</span> },
            { titre: 'Fiabilité', cellule: (c) => <PastilleFiabilite f={c.fiabilite} /> },
            { titre: 'Garant', cellule: (c) => <span>{c.garantNom ?? <span className="doux">Non renseigné</span>}{c.garantTelephone && <><br /><Telephone numero={c.garantTelephone} /></>}</span> },
            { titre: 'Paiement', cellule: (c) => c.especesAutorisees ? 'Espèces ou mobile money' : 'Mobile money' },
            { titre: 'Actions', muet: true, cellule: (c) => <Actions c={c} /> },
          ]} />
        ) : <Vide icone="conducteur">{tous.length ? 'Aucun conducteur ne correspond à cette recherche.' : 'Aucun conducteur enregistré.'}</Vide>}
      </section>
    </>
  );
}
