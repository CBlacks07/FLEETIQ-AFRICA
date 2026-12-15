import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { fcfa, Identifiant, journaliser, notifier, notifierGestionnaire, Valider } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, somme } from './etats.js';
import { ecrire } from './messages.js';
import { Taches } from './taches.js';

// Fin de contrat (10.5) : la moto est payée, on propose à l'investisseur d'en financer une nouvelle.
// Le gestionnaire envoie la proposition, l'investisseur répond dans son application

interface Ligne { id: string; contrat: string; moto: string; investisseur: string; statut: string; propose_le: Date | null; reponse_le: Date | null; cree_le: Date }

// Ce que la moto a rapporté à l'investisseur sur ce contrat, et sa plaque
async function bilan(q: Requeteur, r: Ligne) {
  const [m] = await chargerMotos(q, { moto: r.moto }, horloge.maintenant());
  const c = m?.contrats.find((x) => x.id === r.contrat);
  return { plaque: m?.plaque ?? '', conducteur: c?.conducteur.nom ?? '', gain: c ? somme(c.etat.parts, (p) => p.investisseur) : 0 };
}

const OUVERTS = ['a_proposer', 'propose', 'interesse', 'pas_maintenant'];

@Controller('reinvestissements')
@Roles('gestionnaire')
export class ReinvestissementsController {
  constructor(private readonly bd: Bd, private readonly taches: Taches) {}

  @Get()
  lister() {
    return this.bd.lire(async (q) => {
      const { rows } = await q.query(
        `SELECT r.*, u.nom, u.telephone FROM reinvestissement r JOIN utilisateur u ON u.id = r.investisseur
         WHERE r.statut = ANY($1) ORDER BY r.statut = 'interesse' DESC, r.cree_le`, [OUVERTS]);
      return Promise.all(rows.map(async (r) => ({
        id: r.id, statut: r.statut, soldeLe: r.cree_le, proposeLe: r.propose_le, reponseLe: r.reponse_le,
        investisseur: { id: r.investisseur, nom: r.nom, telephone: r.telephone }, ...await bilan(q, r),
      })));
    });
  }

  private async ouvrir(q: Requeteur, id: string): Promise<Ligne> {
    const { rows: [r] } = await q.query('SELECT * FROM reinvestissement WHERE id = $1 FOR UPDATE', [id]);
    if (!r) throw new NotFoundException('Proposition introuvable');
    if (!OUVERTS.includes(r.statut)) throw new ConflictException('Cette proposition est déjà close.');
    return r;
  }

  @Post(':id/proposer') @HttpCode(200)
  async proposer(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    const message = await this.bd.tx(async (q) => {
      const r = await this.ouvrir(q, id);
      if (r.statut === 'propose') throw new ConflictException('La proposition est déjà partie : attendez sa réponse.');
      if (r.statut === 'interesse') throw new ConflictException('L’investisseur a déjà dit oui : appelez-le.');
      const { rows: [u] } = await q.query('SELECT nom FROM utilisateur WHERE id = $1', [r.investisseur]);
      const b = await bilan(q, r);
      const texte = await ecrire(q, 'reinvestir', { nom: u.nom, plaque: b.plaque, gain: fcfa(b.gain) });
      await notifier(q, r.investisseur, 'Une nouvelle moto ?', texte, { sms: true, cle: `reinvestir:${id}:${Date.now()}` });
      await q.query("UPDATE reinvestissement SET statut = 'propose', propose_le = now(), reponse_le = NULL WHERE id = $1", [id]);
      await journaliser(q, s.id, 'reinvestissement_propose', { moto: r.moto, investisseur: r.investisseur, details: { message: texte } });
      return texte;
    });
    await this.taches.envoyerSms();
    return { message };
  }

  @Post(':id/ecarter') @HttpCode(204)
  async ecarter(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx(async (q) => {
      const r = await this.ouvrir(q, id);
      await q.query("UPDATE reinvestissement SET statut = 'ecarte' WHERE id = $1", [id]);
      await journaliser(q, s.id, 'reinvestissement_ecarte', { moto: r.moto, investisseur: r.investisseur });
    });
  }
}

const reponse = z.object({ interesse: z.boolean() });

@Controller('investisseur/reinvestissement')
@Roles('investisseur')
export class ReinvestissementInvestisseurController {
  constructor(private readonly bd: Bd) {}

  // La proposition qui attend sa réponse, s'il y en a une
  @Get()
  enCours(@Moi() s: Session) {
    return this.bd.lire(async (q) => {
      const { rows: [r] } = await q.query(
        "SELECT * FROM reinvestissement WHERE investisseur = $1 AND statut = 'propose' ORDER BY propose_le DESC LIMIT 1", [s.id]);
      if (!r) return { proposition: null };
      const { plaque, gain } = await bilan(q, r);
      return { proposition: { id: r.id as string, plaque, gain } };
    });
  }

  @Post(':id') @HttpCode(204)
  async repondre(@Moi() s: Session, @Param('id', Identifiant) id: string, @Body(new Valider(reponse)) b: z.infer<typeof reponse>) {
    await this.bd.tx(async (q) => {
      const { rows: [r] } = await q.query('SELECT * FROM reinvestissement WHERE id = $1 AND investisseur = $2 FOR UPDATE', [id, s.id]);
      if (!r) throw new NotFoundException('Proposition introuvable');
      if (r.statut !== 'propose') throw new ConflictException('Vous avez déjà répondu.');
      await q.query('UPDATE reinvestissement SET statut = $2, reponse_le = now() WHERE id = $1', [id, b.interesse ? 'interesse' : 'pas_maintenant']);
      const { plaque } = await bilan(q, r);
      await journaliser(q, s.id, b.interesse ? 'reinvestissement_interesse' : 'reinvestissement_refuse', { moto: r.moto, investisseur: s.id });
      // Un oui mérite un SMS : c'est une vente à ne pas laisser refroidir
      await notifierGestionnaire(q, b.interesse ? 'Réinvestissement : oui' : 'Réinvestissement : pas maintenant',
        b.interesse ? `${s.nom} veut financer une nouvelle moto (la ${plaque} est soldée). Rappelez-le.` : `${s.nom} ne réinvestit pas pour l’instant (moto ${plaque}).`,
        { sms: b.interesse });
    });
  }
}

// Appelé quand un contrat passe en soldé ou en sort
export async function ouvrirReinvestissement(q: Requeteur, contrat: string, investisseur: string, moto: string) {
  await q.query('INSERT INTO reinvestissement (contrat, investisseur, moto) VALUES ($1, $2, $3) ON CONFLICT (contrat) DO NOTHING', [contrat, investisseur, moto]);
}
export async function annulerReinvestissement(q: Requeteur, contrat: string) {
  await q.query("DELETE FROM reinvestissement WHERE contrat = $1 AND statut = 'a_proposer'", [contrat]);
}

// La nouvelle moto ferme la proposition
export async function fermerReinvestissement(q: Requeteur, id: string, investisseur: string, moto: string) {
  await q.query(
    "UPDATE reinvestissement SET statut = 'nouvelle_moto', nouvelle_moto = $3 WHERE id = $1 AND investisseur = $2 AND statut = ANY($4)",
    [id, investisseur, moto, OUVERTS]);
}
