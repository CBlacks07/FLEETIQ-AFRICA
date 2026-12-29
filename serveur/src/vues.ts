import { Controller, Get, HttpCode, NotFoundException, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { Moi, Roles, TOUS, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, instant, Valider } from './commun.js';
import { config, horloge } from './config.js';
import {
  avecMotos, chargerMotos, chargerReversements, compteInvestisseur, dateRetourInvestissement, somme, synthese,
  type ContratCalcule, type MotoCalculee, type StatutMoto,
} from './etats.js';
import { coutsParMoto, fiabilite, incidentsPourFiabilite, prevision, rentabilite } from './analyses.js';
import { derniersPapiers, echeancesParc, entretiensMoto, incidentsConducteur, incidentsMoto, papiersMoto } from './historique-moto.js';
import { signalementsEnAttente } from './signalements.js';
import { maximum } from './paiements.js';
import { delaiReversement, seuilAttente } from './attente.js';
import { texteModele } from './messages.js';
import { derniersSms, messageRelance } from './relances.js';
import { calculerReleve, dessinerReleve, periodes } from './releves.js';

const JOUR = 86_400_000;

// La semaine commence le dimanche à 12h, juste après la clôture
export function debutSemaine(maintenant: Date): Date {
  const d = new Date(maintenant.getTime() - JOUR / 2);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay(), 12));
}

function parStatut(motos: MotoCalculee[]) {
  const n: Record<StatutMoto, number> = { libre: 0, a_jour: 0, en_retard: 0, suspendue: 0, cedee: 0 };
  for (const m of motos) n[m.statut]++;
  return n;
}

const resumeMoto = (m: MotoCalculee) => ({
  id: m.id, plaque: m.plaque, marque: m.marque, modele: m.modele, photos: m.photos, statut: m.statut, ...synthese(m),
  conducteur: m.enCours?.conducteur ?? null,
});

function detailPaiements(c: ContratCalcule) {
  return c.paiements.map((p) => ({
    id: p.id, date: p.date, montant: p.montant, mode: p.mode, annule: p.annule_le !== null, motifAnnulation: p.motif_annulation,
    recuPapier: p.recu_papier,
    recu: c.etat.recus.find((r) => r.paiement === p.id) ?? null,
  })).reverse();
}

const filtreJournal = z.object({
  action: z.string().optional(),
  moto: z.uuid().optional(),
  investisseur: z.uuid().optional(),
  conducteur: z.uuid().optional(),
  auteur: z.uuid().optional(),
  du: instant.optional(),
  au: instant.optional(),
  avant: z.coerce.number().int().optional(),
  limite: z.coerce.number().int().min(1).max(200).default(50),
});

async function lireJournal(q: Requeteur, f: z.infer<typeof filtreJournal>) {
  const { rows } = await q.query(
    `SELECT j.id, j.cree_le AS date, j.action, j.details, u.nom AS auteur, m.plaque, i.nom AS investisseur, c.nom AS conducteur
     FROM journal j LEFT JOIN utilisateur u ON u.id = j.auteur LEFT JOIN moto m ON m.id = j.moto
     LEFT JOIN utilisateur i ON i.id = j.investisseur LEFT JOIN utilisateur c ON c.id = j.conducteur
     WHERE ($1::text IS NULL OR j.action = $1) AND ($2::uuid IS NULL OR j.moto = $2)
       AND ($3::uuid IS NULL OR j.investisseur = $3) AND ($4::uuid IS NULL OR j.conducteur = $4)
       AND ($5::uuid IS NULL OR j.auteur = $5) AND ($6::timestamptz IS NULL OR j.cree_le >= $6)
       AND ($7::timestamptz IS NULL OR j.cree_le < $7) AND ($8::bigint IS NULL OR j.id < $8)
     ORDER BY j.id DESC LIMIT $9`,
    [f.action, f.moto, f.investisseur, f.conducteur, f.auteur, f.du, f.au, f.avant, f.limite].map((v) => v ?? null));
  return rows;
}

async function evenements(q: Requeteur, moto: string) {
  const { rows } = await q.query(
    `SELECT e.id, e.type, e.note, e.date, u.nom AS auteur FROM evenement_moto e JOIN utilisateur u ON u.id = e.auteur
     WHERE e.moto = $1 ORDER BY e.date DESC`, [moto]);
  return rows;
}

@Controller()
@Roles('gestionnaire')
export class VuesGestionnaireController {
  constructor(private readonly bd: Bd) {}

  @Get('tableau')
  tableau() {
    const maintenant = horloge.maintenant();
    const semaine = debutSemaine(maintenant);
    const mois = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1));
    const annee = new Date(Date.UTC(maintenant.getUTCFullYear(), 0, 1));
    return this.bd.lire(async (q) => {
      const motos = await chargerMotos(q, {}, maintenant);
      const reversements = (await chargerReversements(q)).filter((r) => r.statut !== 'annule');
      const comptes = this.comptes(motos, reversements);
      const contrats = motos.flatMap((m) => m.contrats);
      const paiements = contrats.flatMap((c) => c.paiements).filter((p) => !p.annule_le);
      const parts = contrats.flatMap((c) => c.etat.parts);

      // L'échéance de la semaine de chaque contrat en cours
      const echeances = motos.flatMap((m) => m.enCours?.etat.echeances ?? [])
        .filter((e) => e.cloture > maintenant && e.cloture.getTime() <= semaine.getTime() + 7 * JOUR);
      const attendu = somme(echeances, (e) => e.montant);
      const couvert = somme(echeances, (e) => e.couvert);
      const recus = paiements.filter((p) => p.date >= semaine);

      const commission = (depuis: Date) => {
        const brute = somme(parts.filter((p) => p.date >= depuis), (p) => p.commission);
        const frais = somme(paiements.filter((p) => p.date >= depuis), (p) => p.frais);
        return { brute, frais, nette: brute - frais };
      };
      const enRetard = motos.filter((m) => m.enCours && m.enCours.etat.retard + m.enCours.etat.penalitesDues > 0);

      // Pour le graphique : ce qui était attendu et ce qui est arrivé, par semaine et par mois
      const toutes = contrats.flatMap((c) => c.etat.echeances.filter((e) => !c.parametres.arreteLe || e.date < c.parametres.arreteLe));
      const periode = (debut: Date, fin: Date) => {
        const dedans = (d: Date) => d >= debut && d < fin;
        const recu = paiements.filter((p) => dedans(p.date));
        return {
          debut, fin,
          mobile: somme(recu.filter((p) => p.mode !== 'especes'), (p) => p.montant),
          especes: somme(recu.filter((p) => p.mode === 'especes'), (p) => p.montant),
          // Une semaine se clôt le dimanche à 12h, pile à la fin de la période
          attendu: somme(toutes.filter((e) => e.cloture > debut && e.cloture <= fin), (e) => e.montant),
        };
      };
      const historique = {
        semaines: Array.from({ length: 8 }, (_, i) => {
          const debut = new Date(semaine.getTime() - (7 - i) * 7 * JOUR);
          return periode(debut, new Date(debut.getTime() + 7 * JOUR));
        }),
        mois: Array.from({ length: 12 }, (_, i) => {
          const debut = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - 11 + i, 1));
          return periode(debut, new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth() + 1, 1)));
        }),
      };
      return {
        motos: parStatut(motos),
        semaine: {
          debut: semaine,
          attendu,
          couvert,
          resteAEncaisser: attendu - couvert,
          tauxRecouvrement: attendu ? Math.round((couvert / attendu) * 100) : null,
          encaisseMobile: somme(recus.filter((p) => p.mode !== 'especes'), (p) => p.montant),
          encaisseEspeces: somme(recus.filter((p) => p.mode === 'especes'), (p) => p.montant),
        },
        reversements: {
          aReverser: somme([...comptes.values()], (c) => Math.max(c.aReverser, 0)),
          reverseCetteSemaine: somme(reversements.filter((r) => r.date >= semaine), (r) => r.montant),
          enAttentePlusDe7Jours: somme(
            [...comptes.values()].flatMap((c) => c.detail).filter((d) => maintenant.getTime() - d.depuis.getTime() > 7 * JOUR),
            (d) => d.montant),
        },
        commission: { semaine: commission(semaine), mois: commission(mois), annee: commission(annee), total: commission(new Date(0)) },
        retards: {
          motos: enRetard.length,
          montant: somme(enRetard, (m) => m.enCours!.etat.retard),
          penalites: somme(enRetard, (m) => m.enCours!.etat.penalitesDues),
        },
        activite: await lireJournal(q, { limite: 10 }),
        historique,
        echeances: await echeancesParc(q),
        signalements: await signalementsEnAttente(q),
        // Les semaines terminées seulement, comme le taux affiché sous le graphique
        prevision: prevision(motos, semaine, historique.semaines.slice(0, -1)),
      };
    });
  }

  // Le compte de chaque investisseur qui a au moins une moto
  private comptes(motos: MotoCalculee[], reversements: Awaited<ReturnType<typeof chargerReversements>>) {
    const ids = new Set(motos.map((m) => m.investisseur.id));
    return new Map([...ids].map((id) => [
      id, compteInvestisseur(motos.filter((m) => m.investisseur.id === id), reversements.filter((r) => r.investisseur === id)),
    ]));
  }

  @Get('a-reverser')
  aReverser() {
    const maintenant = horloge.maintenant();
    return this.bd.lire(async (q) => {
      const motos = await chargerMotos(q, {}, maintenant);
      const comptes = this.comptes(motos, await chargerReversements(q));
      const { rows } = await q.query(
        `SELECT u.id, u.nom, u.telephone, i.mode_reversement AS "modeReversement", json_build_object('yas', i.compte_yas, 'flooz', i.compte_flooz, 'banque', i.compte_banque) AS comptes,
                i.banque, i.titulaire, i.comptes_modifies_le AS "comptesModifiesLe", i.frequence
         FROM investisseur i JOIN utilisateur u ON u.id = i.id`);
      const delai = await delaiReversement(q);
      const parId = new Map(motos.map((m) => [m.id, m]));
      // Le conducteur qui a payé cette semaine : celui du contrat où se trouve la part
      const conducteur = (moto: string, echeance: number, depuis: Date) => {
        const m = parId.get(moto);
        const c = m?.contrats.find((x) => x.etat.parts.some((p) => p.echeance === echeance && p.date.getTime() === depuis.getTime()));
        const qui = (c ?? m?.enCours)?.conducteur;
        return qui ? { id: qui.id, nom: qui.nom } : null;
      };
      return rows
        .map((i) => {
          const c = comptes.get(i.id);
          return {
            ...i,
            total: c?.aReverser ?? 0,
            // Au-delà, la somme attend trop (R8) ; null : payé à sa demande, pas d'alerte
            seuil: seuilAttente(i.frequence, delai),
            detail: (c?.detail ?? []).map((d) => ({
              ...d, plaque: parId.get(d.moto)?.plaque, conducteur: conducteur(d.moto, d.echeance, d.depuis), jours: Math.floor((maintenant.getTime() - d.depuis.getTime()) / JOUR),
            })),
          };
        })
        .filter((i) => i.total > 0)
        .sort((a, b) => b.total - a.total);
    });
  }

  @Get('investisseurs')
  investisseurs() {
    return this.bd.lire(async (q) => {
      const motos = await chargerMotos(q, {}, horloge.maintenant());
      const reversements = await chargerReversements(q);
      const comptes = this.comptes(motos, reversements);
      const { rows } = await q.query(
        'SELECT u.id, u.nom, u.telephone, u.actif FROM investisseur i JOIN utilisateur u ON u.id = i.id ORDER BY u.nom');
      return rows.map((i) => {
        const c = comptes.get(i.id);
        const siens = reversements.filter((r) => r.investisseur === i.id && r.statut !== 'annule');
        return {
          ...i,
          motos: motos.filter((m) => m.investisseur.id === i.id).length,
          capitalInvesti: c?.capitalInvesti ?? 0,
          acquis: c?.acquis ?? 0,
          reverse: c?.reverse ?? 0,
          aReverser: c?.aReverser ?? 0,
          dernierReversement: siens[0]?.date ?? null,
          signalements: siens.filter((r) => r.statut === 'signale').length,
        };
      });
    });
  }

  @Get('investisseurs/:id')
  investisseur(@Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => {
      const { rows: [i] } = await q.query(
        `SELECT u.id, u.nom, u.telephone, u.email, u.actif, i.mode_reversement AS "modeReversement", json_build_object('yas', i.compte_yas, 'flooz', i.compte_flooz, 'banque', i.compte_banque) AS comptes,
                i.banque, i.titulaire, i.comptes_modifies_le AS "comptesModifiesLe",
                i.frequence, i.piece_identite AS "pieceIdentite", i.piece_type AS "pieceType", i.piece_expire AS "pieceExpire",
                i.date_naissance AS "dateNaissance", i.adresse, i.proche_nom AS "procheNom", i.proche_telephone AS "procheTelephone",
                i.proche_lien AS "procheLien",
                (SELECT json_object_agg(p.type, p.fichier) FROM investisseur_piece p WHERE p.investisseur = i.id AND p.remplacee_le IS NULL) AS pieces
         FROM investisseur i JOIN utilisateur u ON u.id = i.id WHERE i.id = $1`, [id]);
      if (!i) throw new NotFoundException('Investisseur introuvable');
      const motos = await chargerMotos(q, { investisseur: id }, horloge.maintenant());
      const reversements = await chargerReversements(q, id);
      return { ...i, compte: compteInvestisseur(motos, reversements), motos: motos.map(resumeMoto), reversements };
    });
  }

  // Fiche conducteur : identité, garant, contrats (en cours et passés) et paiements
  @Get('conducteurs/:id')
  conducteur(@Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => {
      const { rows: [c] } = await q.query(
        `SELECT u.id, u.nom, u.telephone, u.actif, d.adresse, d.yas, d.flooz, d.permis, d.piece_identite AS "pieceIdentite",
                d.piece_type AS "pieceType", d.piece_expire AS "pieceExpire", d.date_naissance AS "dateNaissance",
                d.lieu_naissance AS "lieuNaissance", d.experience, d.garant_nom AS "garantNom", d.garant_telephone AS "garantTelephone",
                d.garant_lien AS "garantLien", d.garant_adresse AS "garantAdresse", d.especes_autorisees AS "especesAutorisees",
                d.especes_motif AS "especesMotif", k.statut AS candidature
         FROM conducteur d JOIN utilisateur u ON u.id = d.id LEFT JOIN candidature k ON k.conducteur = d.id WHERE d.id = $1`, [id]);
      if (!c) throw new NotFoundException('Conducteur introuvable');
      const motos = (await chargerMotos(q, {}, horloge.maintenant())).filter((m) => m.contrats.some((x) => x.conducteur.id === id));
      const contrats = motos.flatMap((m) => m.contrats.filter((x) => x.conducteur.id === id).map((x) => ({ m, x })));
      return {
        ...c,
        contrats: contrats.map(({ m, x }) => ({
          id: x.id, moto: m.id, plaque: m.plaque, statut: x.statut, debut: x.parametres.debut, montantHebdo: x.parametres.montantHebdo,
          totalPaye: x.etat.totalPaye, resteAPayer: x.etat.resteAPayer, semainesPayees: x.etat.semainesPayees,
          semainesEnRetard: x.etat.semainesEnRetard, retard: x.etat.retard, penalitesDues: x.etat.penalitesDues,
          finPrevue: x.etat.finPrevue, motifFin: x.motifFin,
        })).sort((a, b) => Number(b.statut === 'actif' || b.statut === 'suspendu') - Number(a.statut === 'actif' || a.statut === 'suspendu')),
        paiements: contrats.flatMap(({ m, x }) => x.paiements.map((p) => ({
          id: p.id, date: p.date, montant: p.montant, mode: p.mode, plaque: m.plaque, moto: m.id, annule: p.annule_le !== null,
        }))).sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 100),
        incidents: await incidentsConducteur(q, id),
        fiabilite: fiabilite(id, motos, await incidentsPourFiabilite(q, id), horloge.maintenant()),
      };
    });
  }

  @Get('motos')
  motos() {
    return this.bd.lire(async (q) =>
      (await chargerMotos(q, {}, horloge.maintenant())).map((m) => ({ ...resumeMoto(m), investisseur: m.investisseur })));
  }

  @Get('motos/:id')
  moto(@Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => {
      const [m] = await chargerMotos(q, { moto: id }, horloge.maintenant());
      if (!m) throw new NotFoundException('Moto introuvable');
      return {
        ...resumeMoto(m),
        chassis: m.chassis, dateAchat: m.dateAchat, prixAchat: m.prixAchat, gpsImei: m.gpsImei, gpsPuce: m.gpsPuce, investisseur: m.investisseur,
        contrats: m.contrats.map((c) => ({
          id: c.id, statut: c.statut, conducteur: c.conducteur, parametres: c.parametres, motifFin: c.motifFin,
          detteAbandonnee: c.detteAbandonnee, retard: c.etat.retard, penalitesDues: c.etat.penalitesDues,
          surplus: c.etat.surplus, montantDu: c.etat.montantDu, echeances: c.etat.echeances, penalites: c.etat.penalites,
          paiements: detailPaiements(c),
        })).reverse(),
        evenements: await evenements(q, id),
        papiers: await papiersMoto(q, id),
        incidents: await incidentsMoto(q, id),
        entretiens: await entretiensMoto(q, id),
        signalements: await signalementsEnAttente(q, id),
        rentabilite: rentabilite(m, (await coutsParMoto(q, id)).get(id)),
      };
    });
  }

  // Les listes pour filtrer le journal : qui a agi, et sur quoi
  @Get('journal/choix')
  journalChoix() {
    return this.bd.lire(async (q) => {
      const liste = async (sql: string) => (await q.query(sql)).rows;
      return {
        investisseurs: await liste('SELECT u.id, u.nom FROM investisseur i JOIN utilisateur u ON u.id = i.id ORDER BY u.nom'),
        motos: await liste('SELECT id, plaque AS nom FROM moto ORDER BY plaque'),
        conducteurs: await liste('SELECT u.id, u.nom FROM conducteur c JOIN utilisateur u ON u.id = c.id ORDER BY u.nom'),
        auteurs: await liste('SELECT u.id, u.nom FROM utilisateur u WHERE EXISTS (SELECT 1 FROM journal j WHERE j.auteur = u.id) ORDER BY u.nom'),
      };
    });
  }

  @Get('journal')
  journal(@Query(new Valider(filtreJournal)) f: z.infer<typeof filtreJournal>) {
    return lireJournal(this.bd.pool, f);
  }
}

// L'agent voit qui doit payer, mais rien sur les investisseurs
@Controller()
@Roles('gestionnaire', 'agent')
export class VuesEquipeController {
  constructor(private readonly bd: Bd) {}

  @Get('retards')
  retards(@Moi() s: Session) {
    return this.bd.lire(async (q) => {
      const motos = await chargerMotos(q, {}, horloge.maintenant());
      const { rows } = await q.query("SELECT moto, max(date) AS date FROM evenement_moto WHERE type = 'relance' GROUP BY moto");
      const relances = new Map(rows.map((r) => [r.moto, r.date]));
      const sms = await derniersSms(q);
      const modele = await texteModele(q, 'relance');
      return motos
        .filter((m) => m.enCours && m.enCours.etat.retard + m.enCours.etat.penalitesDues > 0)
        .map((m) => {
          const c = m.enCours!;
          return {
            moto: m.id, plaque: m.plaque, contrat: c.id, conducteur: c.conducteur,
            semainesEnRetard: c.etat.semainesEnRetard, retard: c.etat.retard, penalites: c.etat.penalitesDues,
            total: c.etat.retard + c.etat.penalitesDues,
            depuis: c.etat.echeances.find((e) => e.statut === 'impayee' || e.statut === 'partielle')?.date ?? null,
            derniereRelance: relances.get(m.id) ?? null,
            dernierSms: sms.get(m.id) ?? null,
            messageRelance: messageRelance(m.plaque, c, modele),
            moteurCoupe: c.statut === 'suspendu',
            ...(s.role === 'gestionnaire' && { investisseur: m.investisseur }),
          };
        })
        .sort((a, b) => b.total - a.total);
    });
  }

  @Get('encaissements')
  encaissements() {
    return this.bd.lire(async (q) => {
      const { rows } = await q.query('SELECT id FROM conducteur WHERE especes_autorisees');
      const autorises = new Set(rows.map((r) => r.id));
      return (await chargerMotos(q, {}, horloge.maintenant()))
        .filter((m) => m.enCours && autorises.has(m.enCours.conducteur.id))
        .map((m) => {
          const c = m.enCours!;
          return {
            contrat: c.id, plaque: m.plaque, conducteur: c.conducteur, montantDu: c.etat.montantDu, retard: c.etat.retard + c.etat.penalitesDues,
            montantHebdo: c.parametres.montantHebdo, maximum: maximum(c),
          };
        })
        .sort((a, b) => b.montantDu - a.montantDu);
    });
  }
}

// On part toujours de l'identifiant de la session, jamais d'un identifiant envoyé par le client
@Controller('investisseur')
@Roles('investisseur')
export class VuesInvestisseurController {
  constructor(private readonly bd: Bd) {}

  private charger<T>(
    s: Session,
    f: (motos: MotoCalculee[], compte: ReturnType<typeof compteInvestisseur>, revs: Awaited<ReturnType<typeof chargerReversements>>, q: Requeteur) => T | Promise<T>,
  ) {
    return this.bd.lire(async (q) => {
      const motos = await chargerMotos(q, { investisseur: s.id }, horloge.maintenant());
      const revs = await chargerReversements(q, s.id);
      return f(motos, compteInvestisseur(motos, revs), revs, q);
    });
  }

  // Les 12 dernières semaines de la moto, la plus ancienne d'abord, pour voir d'un coup d'œil qui paie
  private semaines(m: MotoCalculee, maintenant: Date) {
    const fin = debutSemaine(maintenant).getTime() + 7 * JOUR;
    const echeances = m.contrats.flatMap((c) => c.etat.echeances);
    return Array.from({ length: 12 }, (_, i) => {
      const haut = fin - (11 - i) * 7 * JOUR;
      const e = echeances.find((x) => x.cloture.getTime() > haut - 7 * JOUR && x.cloture.getTime() <= haut);
      if (!e) return 'vide' as const;
      if (e.statut === 'payee') return 'payee' as const;
      if (e.statut === 'a_venir' || e.statut === 'en_tolerance') return 'en_cours' as const;
      return e.statut;
    });
  }

  private fiche(m: MotoCalculee, compte: ReturnType<typeof compteInvestisseur>) {
    const resteARecevoir = somme(compte.detail.filter((d) => d.moto === m.id), (d) => d.montant);
    const r = resumeMoto(m);
    return { ...r, resteARecevoir, sommesReglees: r.partAcquise - resteARecevoir };
  }

  @Get('tableau')
  tableau(@Moi() s: Session) {
    return this.charger(s, async (motos, compte, revs, q) => ({
      frequence: (await q.query('SELECT frequence FROM investisseur WHERE id = $1', [s.id])).rows[0]?.frequence ?? 'semaine',
      // Ce qu'il a reçu chaque mois, sur un an au plus
      parMois: periodes(motos, revs, horloge.maintenant()).mois.slice(0, 12).reverse().map((mois) => ({
        mois, recu: somme(revs.filter((r) => r.statut !== 'annule' && r.date.toISOString().startsWith(mois)), (r) => r.montant),
      })),
      capitalInvesti: compte.capitalInvesti,
      sommesReglees: compte.reverse,
      resteARecevoir: compte.aReverser,
      revenusAVenir: somme(motos, (m) => synthese(m).revenusAVenir),
      capitalRecupere: compte.capitalRecupere,
      gainNet: compte.gainNet,
      retourInvestissement: dateRetourInvestissement(motos, horloge.maintenant()),
      statuts: parStatut(motos),
      dernierReversement: revs.find((r) => r.statut !== 'annule') ?? null,
      motos: motos.map((m) => ({ ...this.fiche(m, compte), semaines: this.semaines(m, horloge.maintenant()) })),
    }));
  }

  @Get('motos/:id')
  moto(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    return this.charger(s, async (motos, compte, _revs, q) => {
      const m = motos.find((x) => x.id === id);
      if (!m) throw new NotFoundException('Moto introuvable');
      return {
        ...this.fiche(m, compte),
        papiers: await derniersPapiers(q, m.id),
        entretiens: await entretiensMoto(q, m.id),
        prixAchat: m.prixAchat,
        conducteurs: m.contrats.map((c) => ({ nom: c.conducteur.nom, du: c.parametres.debut, au: c.parametres.arreteLe ?? null })).reverse(),
        echeances: m.contrats.at(-1)?.etat.echeances ?? [],
        paiements: m.contrats.toReversed().flatMap(detailPaiements),
      };
    });
  }

  @Get('reversements')
  reversements(@Moi() s: Session) {
    return this.charger(s, (motos, _compte, revs) => avecMotos(motos, revs));
  }

  @Get('releves')
  releves(@Moi() s: Session) {
    return this.charger(s, (motos, _compte, revs) => {
      const p = periodes(motos, revs, horloge.maintenant());
      const resumer = (periode: string) => {
        const { avant, gagne, recu, apres } = calculerReleve(periode, motos, revs);
        return { periode, avant, gagne, recu, apres };
      };
      return { mois: p.mois.map(resumer), annees: p.annees.map(resumer) };
    });
  }

  @Get('releves/:periode')
  releve(@Moi() s: Session, @Param('periode') periode: string) {
    const maintenant = horloge.maintenant();
    return this.charger(s, (motos, _compte, revs) => {
      const p = periodes(motos, revs, maintenant);
      if (![...p.mois, ...p.annees].includes(periode)) throw new NotFoundException('Relevé introuvable');
      return new StreamableFile(dessinerReleve(s.nom, calculerReleve(periode, motos, revs), maintenant), {
        type: 'application/pdf', disposition: `attachment; filename="releve-${periode}.pdf"`,
      });
    });
  }
}

@Controller('conducteur')
@Roles('conducteur')
export class VuesConducteurController {
  constructor(private readonly bd: Bd) {}

  @Get('accueil')
  accueil(@Moi() s: Session) {
    const maintenant = horloge.maintenant();
    return this.bd.lire(async (q) => {
      const { rows: [ligne] } = await q.query(
        `SELECT c.id, c.moto, c.signe, d.especes_autorisees, d.yas, d.flooz, u.telephone, (SELECT collecte FROM parametres) AS collecte
         FROM contrat c JOIN conducteur d ON d.id = c.conducteur JOIN utilisateur u ON u.id = d.id
         WHERE c.conducteur = $1 ORDER BY c.debut DESC LIMIT 1`, [s.id]);
      if (!ligne) return { contrat: null };
      const [m] = await chargerMotos(q, { moto: ligne.moto }, maintenant);
      const c = m!.contrats.find((x) => x.id === ligne.id)!;
      const e = c.etat;
      const { rows: attente } = await q.query(
        "SELECT id, montant, mode, lance_le AS date FROM paiement WHERE contrat = $1 AND statut = 'en_attente' ORDER BY lance_le DESC", [c.id]);
      const prochaine = e.echeances.find((x) => x.couvert < x.montant && x.cloture > maintenant);
      return {
        contrat: { id: c.id, statut: c.statut, debut: c.parametres.debut, signe: ligne.signe as string | null },
        moto: { plaque: m!.plaque, marque: m!.marque, modele: m!.modele, photos: m!.photos },
        montantDu: e.montantDu,
        montantHebdo: c.parametres.montantHebdo,
        maximum: maximum(c),
        numeros: { yas: ligne.yas ?? ligne.telephone, flooz: ligne.flooz ?? ligne.telephone },
        retard: e.retard,
        penalitesDues: e.penalitesDues,
        surplus: e.surplus,
        prochaineEcheance: prochaine
          ? { numero: prochaine.numero, date: prochaine.date, reste: Math.max(prochaine.montant - prochaine.couvert - e.surplus, 0), statut: prochaine.statut }
          : null,
        totalPaye: e.totalPaye,
        resteAPayer: e.resteAPayer,
        semainesPayees: e.semainesPayees,
        semainesRestantes: e.semainesRestantes,
        finPrevue: e.finPrevue,
        finInitiale: e.finInitiale,
        semainesEnRetard: e.semainesEnRetard,
        semainesDAvance: e.semainesDAvance,
        especesAutorisees: ligne.especes_autorisees,
        collecte: ligne.especes_autorisees ? ligne.collecte : '',
        enAttente: attente,
        echeances: e.echeances,
        penalites: e.penalites,
        paiements: detailPaiements(c),
        papiers: c.statut === 'actif' || c.statut === 'suspendu' ? await derniersPapiers(q, m!.id) : [],
      };
    });
  }

  @Get('paiements/:id')
  paiement(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    return this.bd.lire(async (q) => {
      const { rows: [p] } = await q.query(
        `SELECT p.id, p.contrat, p.montant, p.mode, p.statut, coalesce(p.date, p.lance_le) AS date, p.numero, p.reference_operateur AS reference,
                p.annule_le IS NOT NULL AS annule, p.motif_annulation AS "motifAnnulation", c.moto
         FROM paiement p JOIN contrat c ON c.id = p.contrat WHERE p.id = $1 AND c.conducteur = $2`, [id, s.id]);
      if (!p) throw new NotFoundException('Paiement introuvable');
      const { contrat, moto, ...paiement } = p;
      const [m] = await chargerMotos(q, { moto }, horloge.maintenant());
      const { etat } = m!.contrats.find((c) => c.id === contrat)!;
      return {
        ...paiement, plaque: m!.plaque, resteAPayer: etat.resteAPayer,
        recu: etat.recus.find((r) => r.paiement === id) ?? null,
        simulation: config.AGREGATEUR === 'simule',
      };
    });
  }
}

@Controller('notifications')
@Roles(...TOUS)
export class NotificationsController {
  constructor(private readonly bd: Bd) {}

  @Get()
  async liste(@Moi() s: Session) {
    const { rows } = await this.bd.pool.query(
      'SELECT id, titre, message, cree_le AS date, lu_le IS NOT NULL AS lu FROM notification WHERE utilisateur = $1 ORDER BY id DESC LIMIT 100', [s.id]);
    return rows;
  }

  @Post('lues') @HttpCode(204)
  async lues(@Moi() s: Session) {
    await this.bd.pool.query('UPDATE notification SET lu_le = now() WHERE utilisateur = $1 AND lu_le IS NULL', [s.id]);
  }
}
