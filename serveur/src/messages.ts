import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { Moi, Roles, type Session } from './auth.js';
import { Bd, type Requeteur } from './bd.js';
import { journaliser, Valider } from './commun.js';

// Les SMS envoyés aux conducteurs et aux investisseurs, que le gestionnaire peut réécrire.
// Le texte de départ reste ici ; la base ne garde que les textes modifiés.
// Les messages de sécurité (codes, comptes changés, nouvel appareil) ne sont pas modifiables.

interface Modele {
  nom: string;
  pour: 'conducteur' | 'investisseur' | 'tous';
  quand: string;
  texte: string;
  // Ce qui peut être mis entre accolades, avec un exemple pour l'aperçu
  variables: Record<string, { sens: string; exemple: string }>;
  // Sans elles le message ne veut plus rien dire
  obligatoires: string[];
}

const NOM = { sens: 'Nom du conducteur', exemple: 'Kodjo Mensah' };
const PLAQUE = { sens: 'Plaque de la moto', exemple: 'TG-1234-AB' };

export const MODELES = {
  rappel: {
    nom: 'Rappel avant l’échéance', pour: 'conducteur', quand: 'Le vendredi à 9h et le samedi à 8h et 15h, s’il reste à payer',
    texte: 'Il vous reste {montant} à payer, samedi avant 17h.',
    variables: { montant: { sens: 'Montant à payer', exemple: '25 000 F' }, nom: NOM, plaque: PLAQUE },
    obligatoires: ['montant'],
  },
  rappel_dimanche: {
    nom: 'Dernier rappel du dimanche', pour: 'conducteur', quand: 'Le dimanche à 10h, s’il reste à payer',
    texte: "Il vous reste {montant} à payer, aujourd'hui avant 12h pour éviter une pénalité.",
    variables: { montant: { sens: 'Montant à payer', exemple: '25 000 F' }, nom: NOM, plaque: PLAQUE },
    obligatoires: ['montant'],
  },
  penalite: {
    nom: 'Pénalité de retard', pour: 'conducteur', quand: 'Le dimanche après 12h, si la semaine n’est pas payée',
    texte: "La semaine {semaine} n'a pas été payée à temps : pénalité de {penalite}. Total à payer : {total}.",
    variables: {
      semaine: { sens: 'Date de la semaine en retard', exemple: '2026-12-12' }, penalite: { sens: 'Montant de la pénalité', exemple: '1 000 F' },
      total: { sens: 'Total à payer avec les pénalités', exemple: '26 000 F' }, nom: NOM, plaque: PLAQUE,
    },
    obligatoires: ['penalite', 'total'],
  },
  relance: {
    nom: 'SMS de relance', pour: 'conducteur', quand: 'Quand vous ou un agent appuyez sur « Envoyer un SMS » dans les retards',
    texte: 'Fleetiq Africa : bonjour {nom}, le paiement de la moto {plaque} est en retard. Montant à régler : {montant} ({detail}). '
      + "Payez par YAS ou Flooz depuis l'application, ou appelez-nous en cas de difficulté. Merci.",
    variables: {
      nom: NOM, plaque: PLAQUE, montant: { sens: 'Montant à régler, pénalités comprises', exemple: '51 000 F' },
      detail: { sens: 'Semaines impayées et pénalités', exemple: '2 semaines impayées et 1 000 F de pénalités' },
    },
    obligatoires: ['montant'],
  },
  recu: {
    nom: 'Reçu de paiement', pour: 'conducteur', quand: 'À chaque paiement enregistré',
    texte: 'Reçu {montant} ({mode}) le {date} : {detail}. Reste à payer : {reste}.',
    variables: {
      montant: { sens: 'Montant payé', exemple: '25 000 F' }, mode: { sens: 'YAS, Flooz ou espèces', exemple: 'YAS' },
      date: { sens: 'Date du paiement', exemple: '12/12/2026' }, detail: { sens: 'Ce que le paiement a couvert', exemple: 'échéance 25 000 F' },
      reste: { sens: 'Reste à payer sur le contrat', exemple: '1 175 000 F' }, nom: NOM, plaque: PLAQUE,
    },
    obligatoires: ['montant'],
  },
  contrat_actif: {
    nom: 'Contrat actif', pour: 'conducteur', quand: 'Quand un contrat commence',
    texte: 'Votre contrat est actif : {hebdo} chaque samedi avant 17h, à partir du {debut}.',
    variables: { hebdo: { sens: 'Montant par semaine', exemple: '25 000 F' }, debut: { sens: 'Date de la première échéance', exemple: '19/12/2026' } },
    obligatoires: ['hebdo'],
  },
  contrat_solde: {
    nom: 'Contrat soldé', pour: 'conducteur', quand: 'Quand le conducteur a tout payé',
    texte: 'Félicitations ! Vous avez tout payé : la moto {plaque} est à vous.',
    variables: { plaque: PLAQUE, nom: NOM },
    obligatoires: [],
  },
  reversement: {
    nom: 'Reversement effectué', pour: 'investisseur', quand: 'Quand vous confirmez un reversement',
    texte: "{montant} vous ont été envoyés (référence {reference}). La preuve est dans l'application.",
    variables: { montant: { sens: 'Montant reversé', exemple: '120 000 F' }, reference: { sens: 'Référence du transfert', exemple: 'YAS-48213' }, nom: { sens: 'Nom de l’investisseur', exemple: 'Afi Dogbe' } },
    obligatoires: ['montant', 'reference'],
  },
  releve: {
    nom: 'Relevé du mois', pour: 'investisseur', quand: 'Le 1er de chaque mois à 8h, pour le mois passé',
    texte: "Fleetiq Africa : relevé de {mois}. Votre part : {gagne}. Reversé : {recu}. Reste à recevoir : {reste}. Le PDF est dans l'application.",
    variables: {
      mois: { sens: 'Mois du relevé', exemple: 'novembre 2026' }, gagne: { sens: 'Part gagnée sur le mois', exemple: '180 000 F' },
      recu: { sens: 'Reversé pendant le mois', exemple: '150 000 F' }, reste: { sens: 'Reste à recevoir à la fin du mois', exemple: '30 000 F' },
      nom: { sens: 'Nom de l’investisseur', exemple: 'Afi Dogbe' },
    },
    obligatoires: ['mois'],
  },
  reinvestir: {
    nom: "Proposition de réinvestir", pour: "investisseur", quand: "Quand vous proposez une nouvelle moto à un investisseur dont le contrat est soldé",
    texte: "Fleetiq Africa : la moto {plaque} est entièrement payée, elle vous a rapporté {gain}. Financer une nouvelle moto ? Répondez dans l'application.",
    variables: {
      plaque: { sens: "Plaque de la moto soldée", exemple: "TG-1234-AB" }, gain: { sens: "Ce que la moto lui a rapporté", exemple: "2 125 000 F" },
      nom: { sens: "Nom de l’investisseur", exemple: "Afi Dogbe" },
    },
    obligatoires: [],
  },
  bienvenue: {
    nom: 'Bienvenue', pour: 'tous', quand: 'Quand vous créez un compte',
    texte: 'Votre compte est créé. Connectez-vous avec votre numéro de téléphone et un code SMS.',
    variables: { nom: { sens: 'Nom de la personne', exemple: 'Afi Dogbe' } },
    obligatoires: [],
  },
} satisfies Record<string, Modele>;

export type CleModele = keyof typeof MODELES;
type Valeurs = Record<string, string | number | null | undefined>;

// Remplace {variable} par sa valeur. Une valeur vide efface aussi les parenthèses autour
export function remplir(texte: string, valeurs: Valeurs): string {
  return texte
    .replace(/\{(\w+)\}/g, (tout, nom: string) => (nom in valeurs ? String(valeurs[nom] ?? '') : tout))
    .replace(/ ?\(\s*\)/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

export async function texteModele(q: Requeteur, cle: CleModele): Promise<string> {
  const { rows: [m] } = await q.query('SELECT texte FROM modele_message WHERE cle = $1', [cle]);
  return (m?.texte as string | undefined) ?? MODELES[cle].texte;
}

export async function ecrire(q: Requeteur, cle: CleModele, valeurs: Valeurs): Promise<string> {
  return remplir(await texteModele(q, cle), valeurs);
}

// Les apostrophes courbes et espaces spéciales coûtent cher en SMS : on les remplace
function nettoyer(texte: string): string {
  return texte.replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"').replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const corps = z.object({ texte: z.string().max(600) });

@Controller('modeles-messages')
@Roles('gestionnaire')
export class MessagesController {
  constructor(private readonly bd: Bd) {}

  @Get()
  async lister() {
    const { rows } = await this.bd.pool.query(
      `SELECT m.cle, m.texte, m.modifie_le AS "modifieLe", u.nom AS "modifiePar"
       FROM modele_message m JOIN utilisateur u ON u.id = m.modifie_par`);
    const modifies = new Map(rows.map((r) => [r.cle as string, r]));
    return Object.entries(MODELES).map(([cle, m]) => {
      const r = modifies.get(cle);
      return {
        cle, nom: m.nom, pour: m.pour, quand: m.quand, defaut: m.texte, texte: r?.texte ?? m.texte,
        variables: Object.entries(m.variables).map(([nom, v]) => ({ nom, ...v, obligatoire: (m.obligatoires as string[]).includes(nom) })),
        modifie: r ? { le: r.modifieLe, par: r.modifiePar } : null,
      };
    });
  }

  @Put(':cle') @HttpCode(204)
  async modifier(@Moi() s: Session, @Param('cle') cle: string, @Body(new Valider(corps)) b: z.infer<typeof corps>) {
    const m = this.modele(cle);
    const texte = nettoyer(b.texte);
    if (texte.length < 10) throw new BadRequestException('Le message est trop court.');
    if (texte.length > 480) throw new BadRequestException('Le message est trop long : 480 caractères au plus, soit 3 SMS.');
    const inconnues = [...texte.matchAll(/\{([^}]*)\}/g)].map((x) => x[1]!).filter((n) => !(n in m.variables));
    if (inconnues.length) throw new BadRequestException(`Mot inconnu entre accolades : {${inconnues[0]}}. Utilisez seulement ceux proposés sous le message.`);
    if (/[{}]/.test(texte.replace(/\{\w+\}/g, ''))) throw new BadRequestException('Une accolade est seule : chaque { doit avoir son }.');
    const manquante = (m.obligatoires as string[]).find((n) => !texte.includes(`{${n}}`));
    if (manquante) throw new BadRequestException(`Le message doit garder {${manquante}} : ${(m.variables[manquante]?.sens ?? manquante).toLowerCase()}.`);
    await this.bd.tx(async (q) => {
      const avant = await texteModele(q, cle as CleModele);
      if (texte === m.texte) await q.query('DELETE FROM modele_message WHERE cle = $1', [cle]);
      else {
        await q.query(
          `INSERT INTO modele_message (cle, texte, modifie_par) VALUES ($1, $2, $3)
           ON CONFLICT (cle) DO UPDATE SET texte = EXCLUDED.texte, modifie_par = EXCLUDED.modifie_par, modifie_le = now()`,
          [cle, texte, s.id]);
      }
      await journaliser(q, s.id, 'modele_message_modifie', { details: { modele: m.nom, avant, apres: texte } });
    });
  }

  @Delete(':cle') @HttpCode(204)
  async retablir(@Moi() s: Session, @Param('cle') cle: string) {
    const m = this.modele(cle);
    await this.bd.tx(async (q) => {
      const { rows: [r] } = await q.query('DELETE FROM modele_message WHERE cle = $1 RETURNING texte', [cle]);
      if (r) await journaliser(q, s.id, 'modele_message_modifie', { details: { modele: m.nom, avant: r.texte, apres: m.texte } });
    });
  }

  private modele(cle: string): Modele {
    if (!(cle in MODELES)) throw new NotFoundException('Message inconnu');
    return MODELES[cle as CleModele];
  }
}
