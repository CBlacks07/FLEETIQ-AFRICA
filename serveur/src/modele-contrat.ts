import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { genererEcheances, type Contrat } from 'moteur-tricycles';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { dateFr, fcfa, Identifiant, instant, jour, journaliser, Valider } from './commun.js';
import { horloge } from './config.js';
import { CHAMPS, champsInconnus, dessinerContrat, enLettres, EXEMPLE, numeroContrat, type Valeurs } from './contrat-pdf.js';
import { chargerMotos, estEnCours } from './etats.js';

const modele = z.object({ texte: z.string().trim().min(50, 'Le modèle est trop court').max(30_000, 'Le modèle est trop long') });
const pourApercu = modele.extend({ conducteur: z.uuid().optional() });
const apercuDe = z.object({ conducteur: z.uuid().optional() });
const dates = z.object({ debut: instant.optional(), premiereEcheance: jour.optional() });
const pourRemplacant = dates.omit({ debut: true }).extend({
  conducteur: z.uuid(),
  type: z.enum(['reprise', 'nouveau']).default('reprise'),
  dateEffet: instant.optional(),
});
const filtre = z.object({ conducteur: z.uuid().optional(), moto: z.uuid().optional() });

// +22893000003 s'écrit +228 93 00 00 03
const tel = (t: string | null) => t?.replace(/^\+228(\d{2})(\d{2})(\d{2})(\d{2})$/, '+228 $1 $2 $3 $4') ?? '';

const pdf = (doc: PDFKit.PDFDocument, nom: string) => new StreamableFile(doc, { type: 'application/pdf', disposition: `inline; filename="${nom}.pdf"` });

// Le nom du gestionnaire, et ce qu'on sait du conducteur et de son garant
async function personnes(q: Requeteur, conducteur?: string): Promise<Valeurs> {
  const { rows: [g] } = await q.query("SELECT nom FROM utilisateur WHERE role = 'gestionnaire' ORDER BY cree_le LIMIT 1");
  if (!conducteur) return { gestionnaire: g?.nom };
  const { rows: [p] } = await q.query(
    `SELECT u.nom, u.telephone, d.adresse, d.piece_identite, d.permis, d.garant_nom, d.garant_telephone, d.lieu_naissance,
            to_char(d.date_naissance, 'DD/MM/YYYY') AS naissance
     FROM conducteur d JOIN utilisateur u ON u.id = d.id WHERE d.id = $1 AND u.actif`, [conducteur]);
  if (!p) throw new BadRequestException('Conducteur introuvable ou désactivé');
  return {
    gestionnaire: g?.nom,
    conducteur: p.nom,
    conducteur_telephone: tel(p.telephone),
    conducteur_naissance: p.naissance ?? '',
    conducteur_lieu_naissance: p.lieu_naissance ?? '',
    conducteur_adresse: p.adresse ?? '',
    conducteur_piece: p.piece_identite ?? '',
    conducteur_permis: p.permis ?? '',
    garant: p.garant_nom ?? '',
    garant_telephone: tel(p.garant_telephone),
  };
}

// L'aperçu : les vrais noms, et l'exemple pour ce qu'on ne connaît pas encore
const exemple = (vrai: Valeurs): Valeurs => ({ ...EXEMPLE, ...Object.fromEntries(Object.entries(vrai).filter(([, v]) => v)) });

async function enVigueur(q: Requeteur) {
  const { rows: [m] } = await q.query('SELECT version, texte FROM modele_contrat ORDER BY version DESC LIMIT 1');
  return m as { version: number; texte: string };
}

@Controller()
@Roles('gestionnaire')
export class ModeleContratController {
  constructor(private readonly bd: Bd) {}

  @Get('modele-contrat')
  async lire() {
    const { rows: versions } = await this.bd.pool.query(
      `SELECT m.version, m.cree_le AS date, u.nom AS auteur,
              (SELECT count(*)::int FROM contrat_genere g WHERE g.modele = m.version) AS contrats
       FROM modele_contrat m LEFT JOIN utilisateur u ON u.id = m.auteur ORDER BY m.version DESC`);
    const { texte } = await enVigueur(this.bd.pool);
    const { rows: conducteurs } = await this.bd.pool.query(
      'SELECT d.id, u.nom FROM conducteur d JOIN utilisateur u ON u.id = d.id WHERE u.actif ORDER BY u.nom');
    return { texte, versions, conducteurs, champs: Object.entries(CHAMPS).map(([cle, [label]]) => ({ cle, label })) };
  }

  // Une nouvelle version : les contrats déjà sortis gardent la leur
  @Put('modele-contrat')
  async modifier(@Moi() s: Session, @Body(new Valider(modele)) b: z.infer<typeof modele>) {
    const inconnus = champsInconnus(b.texte);
    if (inconnus.length) throw new BadRequestException(`Champ inconnu : ${inconnus.map((c) => `{${c}}`).join(', ')}. Utilisez la liste des champs.`);
    return this.bd.tx(async (q) => {
      // Deux enregistrements en même temps ne font pas deux versions
      await q.query('SELECT pg_advisory_xact_lock(721003)');
      const actuel = await enVigueur(q);
      if (actuel.texte === b.texte) return { version: actuel.version };
      const { rows: [m] } = await q.query('INSERT INTO modele_contrat (texte, auteur) VALUES ($1, $2) RETURNING version', [b.texte, s.id]);
      await journaliser(q, s.id, 'modele_contrat_modifie', { details: { version: m.version } });
      return { version: m.version as number };
    });
  }

  // L'aperçu d'un texte pas encore enregistré, avec les vrais noms
  @Post('modele-contrat/apercu')
  async apercu(@Body(new Valider(pourApercu)) b: z.infer<typeof pourApercu>) {
    const inconnus = champsInconnus(b.texte);
    if (inconnus.length) throw new BadRequestException(`Champ inconnu : ${inconnus.map((c) => `{${c}}`).join(', ')}`);
    const valeurs = exemple(await personnes(this.bd.pool, b.conducteur));
    return pdf(dessinerContrat({ numero: EXEMPLE.numero!, texte: b.texte, valeurs, specimen: true }), 'apercu-contrat');
  }

  @Get('modele-contrat/:version/apercu')
  async apercuVersion(@Param('version') version: string, @Query(new Valider(apercuDe)) f: z.infer<typeof apercuDe>) {
    const { rows: [m] } = await this.bd.pool.query('SELECT texte FROM modele_contrat WHERE version = $1', [Number(version) || 0]);
    if (!m) throw new NotFoundException('Version introuvable');
    const valeurs = exemple(await personnes(this.bd.pool, f.conducteur));
    return pdf(dessinerContrat({ numero: EXEMPLE.numero!, texte: m.texte, valeurs, specimen: true }), `modele-contrat-v${version}`);
  }

  // Effacer une version ratée : seulement si aucun contrat n'en est sorti, et s'il en reste une autre
  @Delete('modele-contrat/:version')
  async effacer(@Moi() s: Session, @Param('version') v: string) {
    const version = Number(v) || 0;
    return this.bd.tx(async (q) => {
      await q.query('SELECT pg_advisory_xact_lock(721003)');
      const { rows: [m] } = await q.query(
        'SELECT (SELECT count(*)::int FROM contrat_genere WHERE modele = $1) AS contrats, (SELECT count(*)::int FROM modele_contrat) AS total FROM modele_contrat WHERE version = $1', [version]);
      if (!m) throw new NotFoundException('Version introuvable');
      if (m.contrats > 0) throw new ConflictException(`${m.contrats} contrat${m.contrats > 1 ? 's sont sortis' : ' est sorti'} de cette version : elle est gardée comme preuve.`);
      if (m.total <= 1) throw new ConflictException('C’est la seule version : modifiez-la plutôt que de l’effacer.');
      await q.query('DELETE FROM modele_contrat WHERE version = $1', [version]);
      await journaliser(q, s.id, 'modele_contrat_efface', { details: { version } });
      return { version: (await enVigueur(q)).version };
    });
  }

  @Get('contrats-generes')
  async liste(@Query(new Valider(filtre)) f: z.infer<typeof filtre>) {
    const { rows } = await this.bd.pool.query(
      `SELECT g.id, g.numero, g.cree_le AS date, g.modele AS version, u.nom AS conducteur, m.plaque, g.moto, g.debut,
              to_char(g.premiere_echeance, 'YYYY-MM-DD') AS "premiereEcheance",
              EXISTS (SELECT 1 FROM contrat c WHERE c.genere = g.id) AS signe,
              (SELECT json_build_object('le', s.signe_le, 'document', s.document) FROM signature_contrat s WHERE s.genere = g.id) AS "signeTelephone"
       FROM contrat_genere g JOIN utilisateur u ON u.id = g.conducteur JOIN moto m ON m.id = g.moto
       WHERE ($1::uuid IS NULL OR g.conducteur = $1) AND ($2::uuid IS NULL OR g.moto = $2)
       ORDER BY g.numero DESC LIMIT 20`, [f.conducteur ?? null, f.moto ?? null]);
    return rows.map((r) => ({ ...r, numero: numeroContrat(r.numero, r.date) }));
  }

  @Get('contrats-generes/:id')
  async ouvrir(@Param('id', Identifiant) id: string) {
    const { rows: [g] } = await this.bd.pool.query(
      'SELECT g.numero, g.cree_le, g.valeurs, m.texte FROM contrat_genere g JOIN modele_contrat m ON m.version = g.modele WHERE g.id = $1', [id]);
    if (!g) throw new NotFoundException('Contrat introuvable');
    const numero = numeroContrat(g.numero, g.cree_le);
    return pdf(dessinerContrat({ numero, texte: g.texte, valeurs: { ...g.valeurs, numero } }), `contrat-${numero}`);
  }

  // Le candidat qui a une moto réservée
  @Post('candidatures/:id/contrat')
  async pourCandidat(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(dates)) b: z.infer<typeof dates>) {
    return this.bd.tx(async (q) => {
      const { rows: [k] } = await q.query("SELECT moto FROM candidature WHERE conducteur = $1 AND statut = 'a_signer'", [id]);
      if (!k) throw new ConflictException("Réservez d'abord une moto à ce candidat");
      const { rows: [p] } = await q.query('SELECT montant_total, montant_hebdo, taux_commission, penalite FROM parametres');
      return this.generer(q, s, {
        conducteur: id, moto: k.moto,
        contrat: {
          debut: b.debut ?? horloge.maintenant(),
          ...(b.premiereEcheance && { premiereEcheance: new Date(`${b.premiereEcheance}T00:00:00Z`) }),
          montantTotal: p.montant_total, montantHebdo: p.montant_hebdo, tauxCommission: p.taux_commission, penalite: p.penalite,
        },
      });
    });
  }

  // Le remplaçant reprend le reste à payer, ou repart sur un contrat complet
  @Post('contrats/:id/remplacement/contrat')
  async pourRemplacant(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(pourRemplacant)) b: z.infer<typeof pourRemplacant>) {
    const effet = b.dateEffet ?? horloge.maintenant();
    return this.bd.tx(async (q) => {
      const { rows: [c] } = await q.query('SELECT moto FROM contrat WHERE id = $1', [id]);
      if (!c) throw new NotFoundException('Contrat introuvable');
      const contrat = (await chargerMotos(q, { moto: c.moto }, effet))[0]?.contrats.find((x) => x.id === id);
      if (!contrat || !estEnCours(contrat.statut)) throw new ConflictException("Ce contrat n'est pas en cours");
      if (b.conducteur === contrat.conducteur.id) throw new BadRequestException('Choisissez un autre conducteur');
      const { rows: [p] } = await q.query('SELECT montant_total, montant_hebdo, taux_commission, penalite FROM parametres');
      const a = contrat.parametres;
      const reprise = b.type === 'reprise';
      if (reprise && contrat.etat.resteAPayer === 0) throw new ConflictException('Le contrat est déjà payé');
      return this.generer(q, s, {
        conducteur: b.conducteur, moto: c.moto,
        contrat: {
          debut: effet,
          ...(b.premiereEcheance && { premiereEcheance: new Date(`${b.premiereEcheance}T00:00:00Z`) }),
          montantTotal: reprise ? contrat.etat.resteAPayer : p.montant_total,
          montantHebdo: reprise ? a.montantHebdo : p.montant_hebdo,
          tauxCommission: reprise ? a.tauxCommission : p.taux_commission,
          penalite: reprise ? a.penalite : p.penalite,
        },
      });
    });
  }

  private async generer(q: Requeteur, s: Session, d: { conducteur: string; moto: string; contrat: Contrat }) {
    let echeances;
    try {
      echeances = genererEcheances(d.contrat);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (echeances[0]!.date < d.contrat.debut) throw new BadRequestException('La première échéance précède le début du contrat');
    const gens = await personnes(q, d.conducteur);
    const { rows: [m] } = await q.query('SELECT plaque, chassis, marque, modele FROM moto WHERE id = $1', [d.moto]);
    const maintenant = horloge.maintenant();
    const c = d.contrat;
    const valeurs: Valeurs = {
      date_contrat: dateFr(maintenant),
      ...gens,
      moto: `${m.marque} ${m.modele}`,
      plaque: m.plaque,
      chassis: m.chassis,
      montant_total: fcfa(c.montantTotal),
      montant_total_lettres: enLettres(c.montantTotal),
      montant_hebdo: fcfa(c.montantHebdo),
      montant_hebdo_lettres: enLettres(c.montantHebdo),
      semaines: String(echeances.length),
      penalite: fcfa(c.penalite),
      tolerance: 'dimanche suivant à 12h',
      date_debut: dateFr(c.debut),
      premiere_echeance: dateFr(echeances[0]!.date),
      derniere_echeance: dateFr(echeances.at(-1)!.date),
    };
    const { version } = await enVigueur(q);
    const { rows: [n] } = await q.query(
      `INSERT INTO contrat_genere (conducteur, moto, modele, debut, premiere_echeance, valeurs, auteur)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, numero, cree_le`,
      [d.conducteur, d.moto, version, c.debut, echeances[0]!.date.toISOString().slice(0, 10), valeurs, s.id]);
    const numero = numeroContrat(n.numero, n.cree_le);
    await journaliser(q, s.id, 'contrat_genere', { moto: d.moto, conducteur: d.conducteur, details: { numero, version } });
    return { id: n.id as string, numero };
  }
}
