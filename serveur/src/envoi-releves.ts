import { ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, StreamableFile } from '@nestjs/common';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { Identifiant, journaliser } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, chargerReversements } from './etats.js';
import { annoncerReleve, calculerReleve, dessinerReleve, periodes } from './releves.js';
import { Taches } from './taches.js';

// Les relevés d'un investisseur vus par le gestionnaire : télécharger, renvoyer

@Controller('investisseurs/:id/releves')
@Roles('gestionnaire')
export class EnvoiRelevesController {
  constructor(private readonly bd: Bd, private readonly taches: Taches) {}

  private async charger(q: Requeteur, id: string, maintenant: Date) {
    const { rows: [inv] } = await q.query("SELECT id, nom FROM utilisateur WHERE id = $1 AND role = 'investisseur'", [id]);
    if (!inv) throw new NotFoundException('Investisseur introuvable');
    const motos = await chargerMotos(q, { investisseur: id }, maintenant);
    const revs = await chargerReversements(q, id);
    return { inv: inv as { id: string; nom: string }, motos, revs, p: periodes(motos, revs, maintenant) };
  }

  // Le dernier envoi de chaque mois, automatique ou à la main
  private async envois(q: Requeteur, id: string): Promise<Map<string, Date>> {
    const { rows } = await q.query(
      `SELECT split_part(cle, ':', 3) AS periode, max(cree_le) AS le FROM notification
       WHERE utilisateur = $1 AND cle LIKE 'releve:%' GROUP BY 1`, [id]);
    return new Map(rows.map((r) => [r.periode as string, r.le as Date]));
  }

  @Get()
  lister(@Param('id', Identifiant) id: string) {
    const maintenant = horloge.maintenant();
    return this.bd.lire(async (q) => {
      const { motos, revs, p } = await this.charger(q, id, maintenant);
      const envois = await this.envois(q, id);
      const resumer = (periode: string) => {
        const { avant, gagne, recu, apres } = calculerReleve(periode, motos, revs);
        return { periode, avant, gagne, recu, apres, envoyeLe: envois.get(periode) ?? null };
      };
      return { mois: p.mois.map(resumer), annees: p.annees.map(resumer) };
    });
  }

  @Get(':periode')
  pdf(@Param('id', Identifiant) id: string, @Param('periode') periode: string) {
    const maintenant = horloge.maintenant();
    return this.bd.lire(async (q) => {
      const { inv, motos, revs, p } = await this.charger(q, id, maintenant);
      if (![...p.mois, ...p.annees].includes(periode)) throw new NotFoundException('Relevé introuvable');
      return new StreamableFile(dessinerReleve(inv.nom, calculerReleve(periode, motos, revs), maintenant), {
        type: 'application/pdf', disposition: `attachment; filename="releve-${periode}.pdf"`,
      });
    });
  }

  @Post(':periode/envoyer') @HttpCode(200)
  async renvoyer(@Moi() s: Session, @Param('id', Identifiant) id: string, @Param('periode') periode: string) {
    const maintenant = horloge.maintenant();
    const message = await this.bd.tx(async (q) => {
      await q.query('SELECT 1 FROM utilisateur WHERE id = $1 FOR UPDATE', [id]);
      const { inv, motos, revs, p } = await this.charger(q, id, maintenant);
      if (!p.mois.includes(periode)) throw new NotFoundException('Relevé introuvable');
      // Dix minutes entre deux envois du même relevé, pour ne pas inonder l'investisseur de SMS
      const { rows: [recent] } = await q.query(
        "SELECT 1 FROM notification WHERE utilisateur = $1 AND (cle = $2 OR cle LIKE $2 || ':%') AND cree_le > now() - interval '10 minutes'",
        [id, `releve:${id}:${periode}`]);
      if (recent) {
        throw new ConflictException('Ce relevé vient d’être envoyé. Attendez quelques minutes avant de le renvoyer.');
      }
      const texte = await annoncerReleve(q, inv, periode, motos, revs, `releve:${id}:${periode}:${maintenant.getTime()}`);
      await journaliser(q, s.id, 'releve_envoye', { investisseur: id, details: { periode, message: texte } });
      return texte;
    });
    await this.taches.envoyerSms();
    return { message };
  }
}
