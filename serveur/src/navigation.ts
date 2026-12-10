import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from './auth.js';
import { Bd } from './bd.js';
import { Valider } from './commun.js';
import { horloge } from './config.js';
import { chargerMotos, chargerReversements, compteInvestisseur } from './etats.js';

// Aides à la navigation du gestionnaire : recherche rapide et compteurs du menu

const recherche = z.object({ q: z.string().trim().min(1).max(60) });

// Sans accents ni majuscules, pour que « dede » trouve « Dédé »
const simple = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const chiffres = (t: string) => t.replace(/\D/g, '');
// « +22890000003 » devient « 90 00 00 03 »
const lisible = (t: string) => t.replace(/^\+228(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1\u00a0$2\u00a0$3\u00a0$4');

export interface Resultat { type: 'moto' | 'investisseur' | 'conducteur' | 'candidat'; titre: string; detail: string; lien: string }

@Controller()
@Roles('gestionnaire')
export class NavigationController {
  constructor(private readonly bd: Bd) {}

  @Get('recherche')
  async chercher(@Query(new Valider(recherche)) { q }: z.infer<typeof recherche>): Promise<Resultat[]> {
    const mot = simple(q);
    const num = chiffres(q);
    // Un numéro se cherche sans l'indicatif ni les espaces
    const telephone = (t: string | null) => num.length >= 4 && t !== null && chiffres(t).includes(num);
    // Une seule lettre : les noms dont un mot commence par elle (« B » trouve Bamezon), sinon tout ce qui la contient sortirait
    const court = mot.length < 2;
    const trouve = (...textes: (string | null)[]) => textes.some((t) => t !== null && (court ? simple(t).split(/[^a-z0-9]+/).some((m) => m.startsWith(mot)) : simple(t).includes(mot)));

    const { rows: motos } = await this.bd.pool.query(
      `SELECT m.id, m.plaque, m.chassis, m.marque, m.modele, i.nom AS investisseur, d.nom AS conducteur
       FROM moto m JOIN utilisateur i ON i.id = m.investisseur
       LEFT JOIN contrat c ON c.moto = m.id AND c.statut IN ('actif', 'suspendu') LEFT JOIN utilisateur d ON d.id = c.conducteur`);
    const { rows: personnes } = await this.bd.pool.query(
      `SELECT u.id, u.nom, u.telephone, u.role, k.statut AS candidature, m.id AS moto, m.plaque
       FROM utilisateur u LEFT JOIN candidature k ON k.conducteur = u.id
       LEFT JOIN contrat c ON c.conducteur = u.id AND c.statut IN ('actif', 'suspendu') LEFT JOIN moto m ON m.id = c.moto
       WHERE u.role IN ('investisseur', 'conducteur')`);

    const resultats: Resultat[] = [
      ...motos.filter(() => !court).filter((m) => trouve(m.plaque, m.chassis) || simple(m.plaque).replace(/[^a-z0-9]/g, '').includes(mot.replace(/[^a-z0-9]/g, '')))
        .map((m): Resultat => ({
          type: 'moto', titre: m.plaque, lien: `/motos/${m.id}`,
          detail: [`${m.marque} ${m.modele}`.trim(), `à ${m.investisseur}`, m.conducteur ? `conduite par ${m.conducteur}` : 'sans conducteur'].join(', '),
        })),
      ...personnes.filter((p) => trouve(p.nom) || telephone(p.telephone)).map((p): Resultat => {
        if (p.role === 'investisseur') return { type: 'investisseur', titre: p.nom, detail: `Investisseur, ${lisible(p.telephone)}`, lien: `/investisseurs/${p.id}` };
        // Un candidat pas encore accepté se voit dans son dossier
        if (p.candidature && p.candidature !== 'active' && p.candidature !== 'acceptee') {
          return { type: 'candidat', titre: p.nom, detail: `Candidat, ${lisible(p.telephone)}`, lien: `/candidatures/${p.id}` };
        }
        return {
          type: 'conducteur', titre: p.nom, detail: p.plaque ? `Conducteur de ${p.plaque}, ${lisible(p.telephone)}` : `Conducteur sans moto, ${lisible(p.telephone)}`,
          lien: p.moto ? `/motos/${p.moto}` : `/conducteurs?q=${encodeURIComponent(p.nom)}`,
        };
      }),
    ];
    // Ce qui commence par la recherche d'abord
    const debut = (r: Resultat) => (simple(r.titre).startsWith(mot) ? 0 : 1);
    return resultats.sort((a, b) => debut(a) - debut(b) || a.titre.localeCompare(b.titre, 'fr')).slice(0, 12);
  }

  // Ce qui attend une action : affiché à côté des liens du menu
  @Get('compteurs')
  compteurs() {
    return this.bd.lire(async (q) => {
      const motos = await chargerMotos(q, {}, horloge.maintenant());
      const reversements = await chargerReversements(q);
      const retards = motos.filter((m) => m.enCours && m.enCours.etat.retard + m.enCours.etat.penalitesDues > 0).length;
      const investisseurs = new Set(motos.map((m) => m.investisseur.id));
      const aReverser = [...investisseurs].filter((id) =>
        compteInvestisseur(motos.filter((m) => m.investisseur.id === id), reversements.filter((r) => r.investisseur === id)).aReverser > 0).length;
      return { retards, aReverser };
    });
  }
}
