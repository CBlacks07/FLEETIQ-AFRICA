import { Action } from './action';
import { Vide } from './affichage';
import { api } from '@/lib/api';
import { dateHeure, FREQUENCES, MODES, telephone } from '@/lib/format';
import type { ChampProfil, DemandeProfil, Profil } from '@/lib/types';
import { Icone } from './icone';

export const CHAMPS_PROFIL: Record<ChampProfil, string> = { nom: 'Nom', telephone: 'Téléphone', adresse: 'Adresse' };
const ETATS: Record<DemandeProfil['statut'], [string, string]> = {
  en_attente: ['En attente', 'attention'], acceptee: ['Acceptée', 'bon'], refusee: ['Refusée', 'mauvais'], annulee: ['Annulée', 'neutre'],
};
const NOUVEAU: Record<ChampProfil, string> = { nom: 'Nouveau nom', telephone: 'Nouveau numéro', adresse: 'Nouvelle adresse' };
const AIDE: Record<ChampProfil, string> = {
  nom: 'Écrivez-le comme sur votre pièce d’identité.',
  telephone: 'C’est avec ce numéro que vous vous connecterez et recevrez vos codes.',
  adresse: 'Quartier, rue, repère connu.',
};

export const lisible = (champ: ChampProfil, v: string | null | undefined) =>
  !v ? 'Non renseigné' : champ === 'telephone' ? v.replace(/^\+228(\d{2})(\d{2})(\d{2})(\d{2})$/, '+228 $1 $2 $3 $4') : v;

// Le profil de l'investisseur ou du conducteur : il voit tout, et demande au gestionnaire pour changer
export async function MonProfil() {
  const p = await api<Profil>('profil');
  const attente = new Map(p.demandes.filter((d) => d.statut === 'en_attente').map((d) => [d.champ, d]));
  const autres: [string, string | null | undefined][] = p.role === 'investisseur'
    ? [
        ['Mode habituel', p.modeReversement && MODES[p.modeReversement]],
        ['Compte YAS', p.comptes?.yas && telephone(p.comptes.yas)],
        ['Compte Flooz', p.comptes?.flooz && telephone(p.comptes.flooz)],
        ['Compte bancaire', p.comptes?.banque && `${p.banque ?? 'Banque'}, ${p.comptes.banque}`],
        ['Comptes au nom de', p.titulaire],
        ['Fréquence', p.frequence && FREQUENCES[p.frequence]],
      ]
    : [['Pièce d’identité', p.pieceIdentite], ['Permis de conduire', p.permis], ['Numéro YAS', p.yas], ['Numéro Flooz', p.flooz], ['Garant', p.garantNom], ['Téléphone du garant', p.garantTelephone]];
  return (
    <>
      <h1>Paramètres</h1>
      <section className="bloc">
        <div>
          <h2>Mon profil</h2>
          <p className="doux petit">Pour changer une information, faites une demande : le gestionnaire la vérifie, puis vous recevez sa réponse par SMS.</p>
        </div>
        <dl className="profil">
          {(Object.keys(CHAMPS_PROFIL) as ChampProfil[]).map((champ) => {
            const d = attente.get(champ);
            return (
              <div key={champ}>
                <dt>{CHAMPS_PROFIL[champ]}</dt>
                <dd>
                  <strong>{lisible(champ, p[champ])}</strong>
                  {d && <span className="petit"><span className="statut attention">Demande en attente</span> {lisible(champ, d.valeur)}</span>}
                </dd>
                <dd className="actions">
                  {d ? (
                    <Action bouton="Annuler la demande" style="leger" chemin={`profil/demandes/${d.id}/annuler`} titre="Annuler votre demande ?" valider="Oui, annuler" fait="Demande annulée"
                      texte={`Vous aviez demandé : ${lisible(champ, d.valeur)}.`} />
                  ) : (
                    <Action bouton="Demander un changement" style="leger" chemin="profil/demandes" fixe={{ champ }} titre={`Changer votre ${CHAMPS_PROFIL[champ].toLowerCase()}`}
                      valider="Envoyer la demande" fait="Demande envoyée au gestionnaire"
                      champs={[
                        { nom: 'valeur', label: NOUVEAU[champ], type: champ === 'telephone' ? 'tel' : 'text', aide: AIDE[champ] },
                        { nom: 'motif', label: 'Pourquoi ce changement ?', type: 'texte', facultatif: true },
                      ]} />
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>
      <section className="bloc">
        <div>
          <h2>{p.role === 'investisseur' ? 'Mes reversements' : 'Mon dossier'}</h2>
          <p className="doux petit">Pour changer ces informations, parlez au gestionnaire.</p>
        </div>
        {p.role === 'investisseur' && (
          <p className="confiance"><Icone nom="cadenas" />
            <span>Vos comptes ne changent qu’avec le gestionnaire, et vous recevez toujours un SMS quand ils changent.
              Fleetiq Africa ne vous demandera jamais votre code secret YAS ou Flooz.</span></p>
        )}
        <dl className="detail">
          {autres.filter(([k, v]) => v || p.role !== 'investisseur' || !k.startsWith('Compte')).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Non renseigné'}</dd></div>)}
        </dl>
      </section>
      <section className="bloc">
        <h2>Mes demandes</h2>
        {p.demandes.length ? (
          <ul className="demandes">
            {p.demandes.map((d) => (
              <li key={d.id}>
                <span className="bloc-titre">
                  <strong>{CHAMPS_PROFIL[d.champ]} : {lisible(d.champ, d.valeur)}</strong>
                  <span className={`statut ${ETATS[d.statut][1]}`}>{ETATS[d.statut][0]}</span>
                </span>
                <span className="doux petit">Demandé le {dateHeure(d.date)}{d.traiteLe && d.statut !== 'en_attente' ? `, ${d.statut === 'annulee' ? 'annulé' : 'traité'} le ${dateHeure(d.traiteLe)}` : ''}</span>
                {d.reponse && <span className="petit">Réponse du gestionnaire : {d.reponse}</span>}
              </li>
            ))}
          </ul>
        ) : <Vide icone="reglages">Aucune demande pour l’instant.</Vide>}
      </section>
    </>
  );
}
