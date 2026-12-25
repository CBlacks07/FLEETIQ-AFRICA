import Link from 'next/link';
import { Carnet, Chiffres } from '@/composants/affichage';
import { Galerie } from '@/composants/galerie';
import { Icone } from '@/composants/icone';
import { MaCandidature } from '@/composants/ma-candidature';
import { SignerContrat } from '@/composants/signer-contrat';
import { ListePapiers, MesSignalements, SignalerProbleme } from '@/composants/suivi';
import { api } from '@/lib/api';
import { date, fcfa, MODES, rythme } from '@/lib/format';
import type { AccueilConducteur, Candidature, ContratASigner, Signalement } from '@/lib/types';
import { MontantAnime } from '@/composants/montant-anime';

export const metadata = { title: 'Mon contrat' };

const JOUR = 86_400_000;
const local = (n: string) => n.replace(/^[+]228/, '').replace(/(\d{2})(?=\d)/g, '$1 ');
const moisAnnee = (d: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d));

// Combien de temps avant samedi 17h
function delai(d: string) {
  const jours = Math.floor((new Date(d).getTime() + 17 * 3_600_000 - Date.now()) / JOUR);
  return jours <= 0 ? 'samedi 17h, aujourd’hui' : jours === 1 ? 'samedi 17h, demain' : `samedi 17h, dans ${jours} jours`;
}

// Les deux boutons de paiement, l'opérateur choisi tout de suite
function Operateurs({ a }: { a: AccueilConducteur }) {
  return (
    <div className="deux-operateurs">
      <Link className="yas" href="/conducteur/payer?mode=yas"><strong>Payer par YAS</strong><span>{local(a.numeros.yas)}</span></Link>
      <Link href="/conducteur/payer?mode=flooz"><strong>Payer par Flooz</strong><span>{local(a.numeros.flooz)}</span></Link>
    </div>
  );
}

function AFaire({ a }: { a: AccueilConducteur }) {
  const p = a.prochaineEcheance;
  if (a.contrat.statut === 'solde') {
    return <><h2 className="grand-titre">Félicitations, la moto est à vous</h2><p>Vous avez payé {fcfa(a.totalPaye)}. Vous ne devez plus rien.</p></>;
  }
  if (a.contrat.statut === 'resilie' || a.contrat.statut === 'remplace') {
    return <><h2 className="grand-titre">Votre contrat est terminé</h2><p>{a.montantDu > 0 ? `Il vous reste ${fcfa(a.montantDu)} à régler avec le gestionnaire.` : 'Vous ne devez plus rien.'}</p></>;
  }
  const enRetard = a.retard + a.penalitesDues > 0;
  const semaine = a.montantDu - a.retard - a.penalitesDues;
  if (a.montantDu === 0) {
    return (
      <>
        <span className="badge-etat bon">Vous êtes à jour</span>
        <div>
          <h2>Prochain paiement</h2>
          <p className="du"><MontantAnime valeur={p ? p.reste : 0} /></p>
          {p && <p className="doux">{p.reste > 0 ? `Avant le samedi ${date(p.date)} à 17h.` : `La semaine du ${date(p.date)} est déjà couverte par votre avance.`}</p>}
        </div>
        {a.maximum > 0 && <Operateurs a={a} />}
      </>
    );
  }
  return (
    <>
      <span className={`badge-etat ${enRetard ? 'tard' : ''}`}>
        {enRetard ? 'En retard' : 'À payer'}{p && semaine > 0 ? `, ${p.statut === 'en_tolerance' ? 'dernier délai dimanche 12h' : delai(p.date)}` : ''}
      </span>
      <div>
        <h2>À payer maintenant</h2>
        <p className="du"><MontantAnime valeur={a.montantDu} /></p>
      </div>
      {enRetard && (
        <ul className="morceaux">
          {a.retard > 0 && <li><span>Retard</span> <strong>{fcfa(a.retard)}</strong></li>}
          {a.penalitesDues > 0 && <li><span>Pénalités</span> <strong>{fcfa(a.penalitesDues)}</strong></li>}
          {semaine > 0 && <li><span>{p ? `Semaine ${p.numero}` : 'Cette semaine'}</span> <strong>{fcfa(semaine)}</strong></li>}
        </ul>
      )}
      <Operateurs a={a} />
    </>
  );
}

export default async function Accueil() {
  const a = await api<AccueilConducteur | { contrat: null }>('conducteur/accueil');
  if (!a.contrat) {
    const { candidature } = await api<{ candidature: Candidature | null }>('conducteur/candidature');
    if (candidature) {
      const signature = ['acceptee', 'a_signer'].includes(candidature.statut) ? await api<{ contrat: ContratASigner | null; telephone: string }>('signature') : undefined;
      return <MaCandidature c={candidature} signature={signature} />;
    }
    // Un remplaçant choisi par le gestionnaire peut aussi avoir un contrat à signer
    const signature = await api<{ contrat: ContratASigner | null; telephone: string }>('signature');
    return (
      <>
        <h1>Mon contrat</h1>
        <section className="semaine"><h2 className="grand-titre">Votre compte est créé</h2><p>Vos paiements s’afficheront ici dès que votre contrat sera actif.</p></section>
        {signature.contrat && <SignerContrat contrat={signature.contrat} telephone={signature.telephone} />}
      </>
    );
  }
  const enCours = a.contrat.statut === 'actif' || a.contrat.statut === 'suspendu';
  const signalements = enCours ? await api<Signalement[]>('conducteur/signalements') : [];
  const total = a.semainesPayees + a.semainesRestantes;
  // Les 10 semaines qui finissent par celle en cours
  const maintenant = new Date();
  const courante = enCours ? a.echeances.find((e) => new Date(e.cloture) > maintenant)?.numero : undefined;
  const jusque = courante ?? a.echeances.findLast((e) => new Date(e.cloture) <= maintenant)?.numero ?? 0;
  const dernieres = a.echeances.filter((e) => e.numero <= jusque).slice(-10);
  return (
    <>
      <h1>Mon contrat</h1>
      {a.contrat.statut === 'suspendu' && <p className="erreur">Le moteur est coupé et votre contrat est suspendu. Payez ce que vous devez, puis appelez le gestionnaire.</p>}
      {enCours && a.enAttente.map((p) => (
        <Link key={p.id} className="attente" href={`/conducteur/paiements/${p.id}`}>
          Paiement de {fcfa(p.montant)} par {MODES[p.mode]} en attente. Voir où il en est
        </Link>
      ))}
      <section className="semaine une-action"><AFaire a={a} /></section>
      {enCours && total > 0 && (
        <section className="bloc avancee">
          <div className="anneau clair" style={{ '--taux': `${(a.semainesPayees / total) * 100}%` } as React.CSSProperties} role="img" aria-label={`${a.semainesPayees} semaines payées sur ${total}`}>
            <span><strong>{a.semainesPayees}</strong><small>sur {total}</small></span>
          </div>
          <div>
            <strong>{a.semainesRestantes > 0 ? `La moto est à vous en ${moisAnnee(a.finPrevue)}` : 'Dernière ligne droite'}</strong>
            <span className="doux petit">Encore {a.semainesRestantes} {a.semainesRestantes > 1 ? 'semaines' : 'semaine'}, {fcfa(a.resteAPayer)}</span>
            {a.semainesRestantes > 0 && a.semainesEnRetard > 0 && (
              <span className="rouge petit">{rythme(a.semainesEnRetard, 0)} : rattrapez-les pour l’avoir en {moisAnnee(a.finInitiale)}.</span>
            )}
            {a.semainesRestantes > 0 && a.semainesEnRetard === 0 && a.semainesDAvance > 0 && (
              <span className="vert petit">Bravo, {rythme(0, a.semainesDAvance)} sur le contrat.</span>
            )}
          </div>
        </section>
      )}
      {dernieres.length > 0 && (
        <section className="bloc">
          <h2>{dernieres.length > 1 ? `${dernieres.length} dernières semaines` : 'Dernière semaine'}</h2>
          <ol className="dix">
            {dernieres.map((e, i) => (
              <li key={e.numero} style={{ '--i': i } as React.CSSProperties} className={`${e.statut} ${e.numero === courante ? 'courante' : ''}`} title={`Semaine ${e.numero}, ${date(e.date)}`}>
                <i /><span>{e.numero}</span>
              </li>
            ))}
          </ol>
          {/* Le carnet entier est replié : il était affiché une deuxième fois en bas de la page */}
          <details className="voir-carnet" id="carnet">
            <summary>Voir tout le carnet ({a.echeances.length} semaines)</summary>
            <Carnet echeances={a.echeances} enCours={enCours} />
          </details>
        </section>
      )}
      {/* Contrat pas encore commencé : pas de semaines passées, on montre le carnet tel quel */}
      {!dernieres.length && a.echeances.length > 0 && (
        <section className="bloc" id="carnet">
          <h2>Votre carnet</h2>
          <Carnet echeances={a.echeances} enCours={enCours} />
        </section>
      )}
      {enCours && a.especesAutorisees && (
        <section className="bloc especes-carte">
          <span className="pastille attention"><Icone nom="billet" /></span>
          <span><strong>En espèces ?</strong><span className="doux petit">{a.collecte || 'Remettez l’argent au gestionnaire ou à l’agent de collecte.'} Vous recevez un SMS dès que l’argent est enregistré.</span></span>
        </section>
      )}
      <section className="bloc">
        <div className="bloc-titre"><h2>Votre moto</h2><span className="plaque">{a.moto.plaque}</span></div>
        <Galerie photos={a.moto.photos} plaque={a.moto.plaque} />
        <Chiffres liste={[
          { label: 'Déjà payé', valeur: fcfa(a.totalPaye) },
          { label: 'Reste à payer', valeur: fcfa(a.resteAPayer) },
          ...(a.surplus > 0 ? [{ label: 'Avance', valeur: fcfa(a.surplus) }] : []),
        ]} />
        {a.contrat.signe && <a className="bouton" href={`/api/fichiers/${a.contrat.signe}`} target="_blank" rel="noreferrer"><Icone nom="fichier" />Voir mon contrat signé</a>}
      </section>
      {enCours && (
        <section className="bloc" id="papiers">
          <h2>Papiers de la moto</h2>
          <p className="doux petit">À montrer en cas de contrôle.</p>
          <ListePapiers papiers={a.papiers} vide="Le gestionnaire n’a pas encore ajouté les papiers de la moto." />
        </section>
      )}
      {enCours && (
        <section className="bloc">
          <div className="bloc-titre"><h2>Un problème avec la moto ?</h2><SignalerProbleme /></div>
          <MesSignalements liste={signalements} />
        </section>
      )}
    </>
  );
}
