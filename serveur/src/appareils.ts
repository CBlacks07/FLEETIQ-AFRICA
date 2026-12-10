import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { codeTropFacile, creationValide, site } from './appareil-outils.js';
import { Auth, chiffrerMotDePasse, Moi, Public, Roles, TOUS, type Session } from './auth.js';
import { Bd } from './bd.js';
import { Identifiant, journaliser, notifier, Valider } from './commun.js';
import { ParMinute } from './limite.js';

const cle = z.string().min(20).max(100);
const b64 = z.string().regex(/^[A-Za-z0-9_-]+$/).max(5000);
const infos = z.object({ appareil: cle });
const deverrouillage = z.object({
  appareil: cle,
  code: z.string().regex(/^\d{4,6}$/, 'Le code a 4 à 6 chiffres').optional(),
  motDePasse: z.string().max(200).optional(),
  empreinte: z.object({ clientDataJSON: b64, authenticatorData: b64, signature: b64 }).optional(),
});
const nouveauCode = z.object({ code: z.string().regex(/^\d{4,6}$/, 'Choisissez 4 à 6 chiffres') });
const nouvelleEmpreinte = z.object({ id: b64, cle: b64, alg: z.union([z.literal(-7), z.literal(-257)]), clientDataJSON: b64 });

@Controller()
export class AppareilsController {
  constructor(private readonly bd: Bd, private readonly auth: Auth) {}

  @Public() @ParMinute(30) @Post('auth/deverrouiller/infos') @HttpCode(200)
  infos(@Body(new Valider(infos)) b: z.infer<typeof infos>) {
    return this.auth.infosAppareil(b.appareil);
  }

  @Public() @ParMinute(30) @Post('auth/deverrouiller') @HttpCode(200)
  deverrouiller(@Body(new Valider(deverrouillage)) b: z.infer<typeof deverrouillage>) {
    return this.auth.deverrouiller(b);
  }

  private appareilDe(s: Session): string {
    if (!s.appareil) throw new BadRequestException('Reconnectez-vous avec un code SMS sur cet appareil, puis recommencez.');
    return s.appareil;
  }

  // Les appareils de la personne, celui-ci en premier
  @Roles(...TOUS) @Get('auth/appareils')
  async liste(@Moi() s: Session) {
    const { rows } = await this.bd.pool.query(
      `SELECT id, nom, cree_le AS "creeLe", utilise_le AS "utiliseLe", code_hash IS NOT NULL AS code, empreinte_cle IS NOT NULL AS empreinte,
              id = $2 AS actuel
       FROM appareil WHERE utilisateur = $1 AND retire_le IS NULL ORDER BY id = $2 DESC, utilise_le DESC`, [s.id, s.appareil]);
    return rows;
  }

  @Roles(...TOUS) @ParMinute(10) @Post('auth/appareil/code') @HttpCode(204)
  async code(@Moi() s: Session, @Body(new Valider(nouveauCode)) b: z.infer<typeof nouveauCode>) {
    const id = this.appareilDe(s);
    if (codeTropFacile(b.code)) throw new BadRequestException('Code trop facile à deviner. Évitez 1234, 0000 ou 1111.');
    const chiffre = await chiffrerMotDePasse(b.code);
    await this.bd.tx(async (q) => {
      await q.query('UPDATE appareil SET code_hash = $2, essais = 0 WHERE id = $1', [id, chiffre]);
      await journaliser(q, s.id, 'appareil_code_choisi');
    });
  }

  @Roles(...TOUS) @Post('auth/appareil/empreinte/defi') @HttpCode(200)
  async defi(@Moi() s: Session) {
    const id = this.appareilDe(s);
    const lieu = site();
    if (!lieu) throw new BadRequestException('L’empreinte n’est pas disponible sur ce site. Choisissez un code.');
    const defi = randomBytes(32).toString('base64url');
    await this.bd.pool.query("UPDATE appareil SET defi = $2, defi_expire = now() + interval '5 minutes' WHERE id = $1", [id, defi]);
    return { defi, rpId: lieu.rpId, utilisateur: Buffer.from(s.id).toString('base64url'), nom: s.nom };
  }

  @Roles(...TOUS) @ParMinute(10) @Post('auth/appareil/empreinte') @HttpCode(204)
  async empreinte(@Moi() s: Session, @Body(new Valider(nouvelleEmpreinte)) b: z.infer<typeof nouvelleEmpreinte>) {
    const id = this.appareilDe(s);
    await this.bd.tx(async (q) => {
      const { rows: [a] } = await q.query('SELECT defi, defi_expire > now() AS frais FROM appareil WHERE id = $1 FOR UPDATE', [id]);
      if (!a?.defi || !a.frais || !creationValide(b.clientDataJSON, a.defi)) throw new BadRequestException('L’empreinte n’a pas pu être enregistrée. Réessayez.');
      await q.query(
        'UPDATE appareil SET empreinte_id = $2, empreinte_cle = $3, empreinte_alg = $4, empreinte_compteur = 0, defi = NULL, essais = 0 WHERE id = $1',
        [id, b.id, b.cle, b.alg]);
      await journaliser(q, s.id, 'appareil_empreinte_choisie');
    });
  }

  // Retirer un de ses appareils (téléphone vendu, perdu…). Ses sessions sont fermées
  @Roles(...TOUS) @Post('auth/appareils/:id/retirer') @HttpCode(204)
  async retirer(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx(async (q) => {
      const r = await q.query('UPDATE appareil SET retire_le = now() WHERE id = $1 AND utilisateur = $2 AND retire_le IS NULL RETURNING nom', [id, s.id]);
      if (!r.rowCount) throw new NotFoundException('Appareil introuvable');
      await q.query('DELETE FROM session WHERE appareil = $1', [id]);
      await journaliser(q, s.id, 'appareil_retire', { details: { appareil: r.rows[0].nom } });
    });
  }

  // Téléphone perdu ou volé : le gestionnaire retire tous les appareils d'un compte
  @Roles('gestionnaire') @Post('utilisateurs/:id/appareils/retirer') @HttpCode(204)
  async retirerTout(@Moi() s: Session, @Param('id', Identifiant) id: string) {
    await this.bd.tx(async (q) => {
      const { rows: [u] } = await q.query("SELECT nom FROM utilisateur WHERE id = $1 AND role <> 'gestionnaire'", [id]);
      if (!u) throw new NotFoundException('Compte introuvable');
      await q.query('UPDATE appareil SET retire_le = now() WHERE utilisateur = $1 AND retire_le IS NULL', [id]);
      await q.query('DELETE FROM session WHERE utilisateur = $1', [id]);
      await journaliser(q, s.id, 'appareils_retires', { details: { utilisateur: id, nom: u.nom } });
      await notifier(q, id, 'Appareils retirés',
        'Le gestionnaire a retiré vos appareils. Reconnectez-vous avec un code SMS, puis choisissez votre empreinte ou votre code.');
    });
  }
}
