import Link from 'next/link';
import { AjouterMoto, EncaisserEspeces } from '@/composants/actions-rapides';
import { PropositionsReinvestir } from '@/composants/reinvestir';
import { JournalCourt, STATUTS_MOTO, Vide } from '@/composants/affichage';
import { GraphiqueEncaissements } from '@/composants/graphique-encaissements';
import { Icone, type NomIcone } from '@/composants/icone';
import { ChampRecherche } from '@/composants/recherche';
import { BlocPrevision, LienMoto, TYPES_SIGNALEMENT } from '@/composants/suivi';
import { api } from '@/lib/api';
import { fcfa, prenom } from '@/lib/format';
import type { AReverser, Caisse, Conducteur, Investisseur, MotoAvecInvestisseur, Reinvestissement, StatutMoto, Tableau as TableauDeBord } from '@/lib/types';

export const metadata = { title: 'Accueil' };

const JOUR = 86_400_000;
const PERIODES = [['semaine', 'Cette semaine'], ['mois', 'Ce mois'], ['annee', 'Cette année'], ['total', 'Depuis le début']] as const;
const COULEURS: Record<StatutMoto, string> = { a_jour: 'bon', en_retard: 'mauvais', suspendue: 'attention', libre: 'libre', cedee: 'cedee' };
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

type Etat = 'ok' | 'du' | 'tard';
const etat = (m: MotoAvecInvestisseur): Etat => m.montantDu === 0 ? 'ok' : m.retard > 0 ? 'tard' : 'du';
const FILTRES: [Etat | 'tous', string][] = [['tous', 'Toutes'], ['ok', 'À jour'], ['du', 'Doit payer'], ['tard', 'En retard']];

// « Semaine du 06 au 12 décembre 2026 », ou sur deux mois
function nomSemaine(debut: Date) {
  const samedi = new Date(debut.getTime() + 6 * JOUR);
  const jour = (d: Date) => String(d.getUTCDate()).padStart(2, '0');
  const mois = (d: Date) => `${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return debut.getUTCMonth() === samedi.getUTCMonth()
    ? `Semaine du ${jour(debut)} au ${jour(samedi)} ${mois(samedi)}`
    : `Semaine du ${jour(debut)} ${mois(debut)} au ${jour(samedi)} ${mois(samedi)}`;
}

// Combien de temps reste-t-il avant samedi 17h, puis avant la clôture du dimanche 12h
function echeance(debut: Date, maintenant: Date) {
  const samedi = new Date(debut.getTime() + 5.5 * JOUR + 5 * 3_600_000);
  if (maintenant >= samedi) return 'Délai de tolérance jusqu’à dimanche 12h';
  const jours = Math.floor((samedi.getTime() - maintenant.getTime()) / JOUR);
  return `Échéance samedi 17h, ${jours === 0 ? 'aujourd’hui' : jours === 1 ? 'demain' : `dans ${jours} jours`}`;
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const jourFr = (d: string) => d.split('-').reverse().join('/');

export default async function Accueil({ searchParams }: { searchParams: Promise<{ vue?: string; parc?: string }> }) {
  const { vue: v, parc: p } = await searchParams;
  const vue = v === 'mois' ? 'mois' : 'semaines';
  const filtre = (['ok', 'du', 'tard'] as const).find((x) => x === p) ?? 'tous';
  const [t, caisse, motos, investisseurs, conducteurs, aReverser, moi] = await Promise.all([
    api<TableauDeBord>('tableau'), api<Caisse>('caisse'), api<MotoAvecInvestisseur[]>('motos'), api<Investisseur[]>('investisseurs'),
    api<Conducteur[]>('conducteurs'), api<AReverser[]>('a-reverser'), api<{ nom: string }>('auth/moi'),
  ]);
  // Un serveur pas encore relancé ne connaît pas les réinvestissements : l'accueil s'affiche quand même
  const reinvestir = await api<Reinvestissement[]>('reinvestissements').catch(() => []);
  const { semaine, reversements, retards } = t;
  const debut = new Date(semaine.debut);
  const taux = semaine.tauxRecouvrement ?? 0;
  const enRoute = motos.filter((m) => m.conducteur && m.statut !== 'cedee');
  const compte = { tous: enRoute.length, ok: 0, du: 0, tard: 0 };
  for (const m of enRoute) compte[etat(m)]++;
  const visibles = enRoute.filter((m) => filtre === 'tous' || etat(m) === filtre);
  const aPayer = aReverser.filter((i) => i.total > 0).length;
  const agents = new Set(caisse.paiements.map((x) => x.agent)).size;
  const lien = (x: { vue?: string; parc?: string }) => {
    const q = new URLSearchParams({ ...(vue === 'mois' && { vue }), ...(filtre !== 'tous' && { parc: filtre }), ...x });
    for (const [k, val] of [...q]) if (val === 'semaines' || val === 'tous') q.delete(k);
    return q.size ? `/?${q}` : '/';
  };
  type Priorite = { lien: string; icone: NomIcone; couleur: string; montant: number; label: string; bouton: string };
  const toutes: Priorite[] = [
    { lien: '/retards', icone: 'alerte', couleur: 'mauvais', montant: retards.montant + retards.penalites, label: `${pluriel(retards.motos, 'conducteur')} en retard`, bouton: 'Relancer' },
    { lien: '/a-reverser', icone: 'reverser', couleur: '', montant: reversements.aReverser, label: `${pluriel(aPayer, 'investisseur')} à payer`, bouton: 'Reverser' },
    { lien: '/caisse', icone: 'caisse', couleur: 'attention', montant: caisse.total, label: `Espèces chez ${pluriel(agents, 'agent')}`, bouton: 'Voir' },
  ];
  const priorites = toutes.filter((x) => x.montant > 0);
  const statuts = Object.keys(STATUTS_MOTO) as StatutMoto[];
  const totalMotos = statuts.reduce((a, s) => a + t.motos[s], 0);

  return (
    <>
      <div className="outils">
        <ChampRecherche />
        <span className="actions">
          <EncaisserEspeces motos={motos} conducteurs={conducteurs} />
          {investisseurs.length > 0 && <AjouterMoto investisseurs={investisseurs} style="principal" />}
        </span>
      </div>

      <header className="entete">
        <div>
          <p className="doux">{nomSemaine(debut)}</p>
          <h1>Bonjour {prenom(moi.nom)}</h1>
        </div>
        <span className="badge-echeance"><Icone nom="horloge" />{echeance(debut, new Date())}</span>
      </header>

      <div className="cartes-cles">
        <section className="carte-cle sombre" aria-label="Encaissé cette semaine">
          <div className="anneau" style={{ '--taux': `${taux}%` } as React.CSSProperties} role="img" aria-label={`${taux} % payés`}><span>{taux} %</span></div>
          <div>
            <span className="doux">Encaissé cette semaine</span>
            <strong>{fcfa(semaine.couvert)}</strong>
            <span>{semaine.attendu > 0 ? `sur ${fcfa(semaine.attendu)} attendus` : 'Aucun paiement attendu'}</span>
          </div>
        </section>
        <Link className="carte-cle" href="/?parc=du#parc">
          <span className="doux">Reste à encaisser</span>
          <strong>{fcfa(semaine.resteAEncaisser)}</strong>
          <span className="doux">{compte.du + compte.tard > 0 ? `${pluriel(compte.du + compte.tard, 'moto')} ${compte.du + compte.tard > 1 ? 'doivent' : 'doit'} encore payer` : 'Tout le monde a payé'}</span>
        </Link>
        <Link className={`carte-cle ${retards.motos > 0 ? 'alerte' : ''}`} href="/retards">
          <span className="doux">En retard</span>
          <strong>{fcfa(retards.montant)}</strong>
          <span className="doux">{retards.motos > 0 ? `${pluriel(retards.motos, 'moto')}, ${fcfa(retards.penalites)} de pénalités` : 'Aucun retard'}</span>
        </Link>
        <Link className="carte-cle" href="/a-reverser">
          <span className="doux">À reverser</span>
          <strong>{fcfa(reversements.aReverser)}</strong>
          {reversements.enAttentePlusDe7Jours > 0
            ? <span className="rouge">{fcfa(reversements.enAttentePlusDe7Jours)} en attente depuis plus de 7 jours</span>
            : <span className="doux">Reversé cette semaine : {fcfa(reversements.reverseCetteSemaine)}</span>}
        </Link>
      </div>

      <div className="rangee rangee-graphique">
        <section className="bloc">
          <div className="bloc-titre">
            <h2>Encaissements</h2>
            <div className="legende-graphique">
              <span><i className="momo" />Mobile money</span>
              <span><i className="especes" />Espèces</span>
              <span><i className="attendu" />Attendu</span>
              <span className="bascule">
                <Link href={lien({ vue: 'semaines' })} scroll={false} aria-current={vue === 'semaines' ? 'true' : undefined}>8 semaines</Link>
                <Link href={lien({ vue: 'mois' })} scroll={false} aria-current={vue === 'mois' ? 'true' : undefined}>12 mois</Link>
              </span>
            </div>
          </div>
          <GraphiqueEncaissements periodes={t.historique[vue]} vue={vue} />
        </section>
        <section className="bloc">
          <h2>Priorités</h2>
          {priorites.length ? (
            <ul className="priorites">
              {priorites.map((x) => (
                <li key={x.lien}>
                  <span className={`pastille ${x.couleur}`}><Icone nom={x.icone} /></span>
                  <span><strong>{fcfa(x.montant)}</strong><span className="doux">{x.label}</span></span>
                  <Link className="bouton petit" href={x.lien}>{x.bouton}</Link>
                </li>
              ))}
            </ul>
          ) : <Vide icone="valide">Rien d’urgent. Tout est à jour.</Vide>}
        </section>
      </div>

      {reinvestir.length > 0 && <PropositionsReinvestir liste={reinvestir} investisseurs={investisseurs} />}

      {(t.echeances.length > 0 || t.signalements.length > 0) && (
        <section className="bloc">
          <div className="bloc-titre">
            <div>
              <h2>À suivre sur les motos</h2>
              <p className="doux petit">Les problèmes signalés par les conducteurs, les papiers qui expirent dans les 30 jours et les entretiens prévus dans la semaine. Touchez une moto pour agir.</p>
            </div>
          </div>
          <ul className="priorites">
            {t.signalements.map((s) => (
              <li key={s.id}>
                <span className="pastille mauvais"><Icone nom="alerte" /></span>
                <span>
                  <strong>{s.plaque} : {TYPES_SIGNALEMENT[s.type]}</strong>
                  <span className="doux">Signalé par {s.conducteur}. {s.description.length > 90 ? `${s.description.slice(0, 87)}…` : s.description}</span>
                </span>
                <LienMoto id={s.moto} />
              </li>
            ))}
            {t.echeances.map((e) => (
              <li key={`${e.cle}`}>
                <span className={`pastille ${e.passe ? 'mauvais' : 'attention'}`}><Icone nom={e.sorte === 'papier' ? 'fichier' : 'reglages'} /></span>
                <span>
                  <strong>{e.plaque} : {e.quoi}</strong>
                  <span className={e.passe ? 'rouge' : 'doux'}>
                    {e.sorte === 'papier'
                      ? (e.passe ? `Expiré depuis le ${jourFr(e.date)}` : `Expire le ${jourFr(e.date)}`)
                      : (e.passe ? `En retard, prévu le ${jourFr(e.date)}` : `Prévu le ${jourFr(e.date)}`)}
                  </span>
                </span>
                <Link className="bouton petit" href={`/motos/${e.moto}`} prefetch={false}>Ouvrir</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <BlocPrevision p={t.prevision} />

      <div className="rangee">
        <section className="bloc" id="parc">
          <div className="bloc-titre">
            <div>
              <h2>Le parc cette semaine</h2>
              <p className="doux petit">Une case par moto qui roule. Vert : a payé sa semaine. Blanc : doit encore payer avant samedi 17h. Rouge : en retard. Touchez une case pour ouvrir la moto.</p>
            </div>
            <nav className="puces" aria-label="Filtrer le parc">
              {FILTRES.map(([cle, label]) => (
                <Link key={cle} className={cle} href={`${lien({ parc: cle })}#parc`} scroll={false} aria-current={filtre === cle ? 'true' : undefined}>{label} {compte[cle]}</Link>
              ))}
            </nav>
          </div>
          {visibles.length ? (
            <ul className="parc-cases">
              {visibles.map((m) => {
                const e = etat(m);
                const detail = `${m.plaque}, ${m.conducteur!.nom} : ${e === 'ok' ? 'à jour' : e === 'tard' ? `en retard de ${fcfa(m.retard)}` : `doit encore ${fcfa(m.montantDu)}`}`;
                return (
                  <li key={m.id}>
                    <Link className={e} prefetch={false} href={`/motos/${m.id}`} aria-label={detail}>
                      <strong>{m.plaque}</strong>
                      <span>{m.conducteur!.nom.split(/\s+/)[0]}</span>
                      <span className="etat">{e === 'ok' ? 'Payé' : e === 'tard' ? `Retard ${fcfa(m.retard)}` : `Doit ${fcfa(m.montantDu)}`}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <Vide icone="moto">{filtre === 'tard' ? 'Aucune moto en retard. Bonne nouvelle.' : filtre === 'ok' ? 'Aucune moto n’a encore payé sa semaine.' : filtre === 'du' ? 'Toutes les motos ont payé leur semaine.' : 'Aucune moto ne roule en ce moment.'}</Vide>}
        </section>
        <section className="bloc">
          <div className="bloc-titre"><h2>Activité</h2><Link href="/journal">Journal</Link></div>
          <JournalCourt lignes={t.activite.slice(0, 5)} />
        </section>
      </div>

      <div className="rangee">
        <section className="bloc">
          <div className="bloc-titre"><h2>Votre commission nette</h2><span className="doux petit">après frais mobile money</span></div>
          <dl className="commission">
            {PERIODES.map(([cle, label]) => (
              <div key={cle}>
                <dt>{label}</dt>
                <dd><strong>{fcfa(t.commission[cle].nette)}</strong><span className="doux petit">{fcfa(t.commission[cle].brute)} − {fcfa(t.commission[cle].frais)}</span></dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="bloc">
          <div className="bloc-titre"><h2>Motos, {totalMotos}</h2><Link href="/motos">Toutes</Link></div>
          <div className="repartition" role="img" aria-label={statuts.map((s) => `${STATUTS_MOTO[s]} ${t.motos[s]}`).join(', ')}>
            {statuts.filter((s) => t.motos[s] > 0).map((s) => <i key={s} className={COULEURS[s]} style={{ flexGrow: t.motos[s] }} />)}
          </div>
          <ul className="repartition-legende">
            {statuts.map((s) => <li key={s}><Link href={`/motos?statut=${s}`}><i className={COULEURS[s]} />{STATUTS_MOTO[s]}<strong>{t.motos[s]}</strong></Link></li>)}
          </ul>
        </section>
      </div>
    </>
  );
}
