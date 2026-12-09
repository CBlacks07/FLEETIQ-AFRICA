import type { Frequence, Mode } from './types';

export const MODES: Record<Mode, string> = { yas: 'YAS', flooz: 'Flooz', especes: 'Espèces', banque: 'Banque', reprise: 'Avant l’application' };
export const FREQUENCES: Record<Frequence, string> = { semaine: 'Chaque semaine', mois: 'Chaque mois', demande: 'À la demande' };

const nombre = new Intl.NumberFormat('fr-FR');
const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
const jourHeure = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const fcfa = (n: number) => `${nombre.format(n)} F`.replace(/\s/g, '\u00a0');
export const date = (d: string) => jour.format(new Date(d));
// Où en est le conducteur par rapport au contrat signé
export const rythme = (retard: number, avance: number) =>
  retard > 0 ? `${retard} semaine${retard > 1 ? 's' : ''} de retard`
  : avance > 0 ? `${avance} semaine${avance > 1 ? 's' : ''} d’avance`
  : 'dans les temps';
export const dateHeure = (d: string) => jourHeure.format(new Date(d)).replace(' ', ' à ');

// 2026-12 devient décembre 2026
const moisAnnee = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' });
export const mois = (m: string) => moisAnnee.format(new Date(`${m}-01T00:00:00Z`));

const moisCourt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'short', year: 'numeric' });
export const moisAbrege = (m: string) => moisCourt.format(new Date(`${m}-01T00:00:00Z`));

// Pour chercher sans se soucier des accents ni des majuscules
const simplifier = (t: string) => t.normalize('NFD').replace(/[\p{M}\s-]/gu, '').toLowerCase();
export const contient = (recherche: string, ...textes: (string | null | undefined)[]) =>
  textes.some((t) => t && simplifier(t).includes(simplifier(recherche)));

// Les deux premières lettres d'un nom : Yao Agbeko devient YA
export const initiales = (nom: string) => nom.split(/\s+/).slice(0, 2).map((m) => m[0]?.toUpperCase()).join('');

// Le prénom pour dire bonjour : le nom de famille s'écrit souvent en majuscules devant
export const prenom = (nom: string) => nom.split(/\s+/).find((m) => m !== m.toUpperCase()) ?? nom.split(/\s+/)[0]!;

// Numéro lisible : 91000002 devient 91 00 00 02
export const telephone = (n: string) => {
  const chiffres = n.replace(/\D/g, '').replace(/^228(?=\d{8}$)/, '');
  return chiffres.length === 8 ? chiffres.replace(/(\d{2})(?=\d)/g, '$1 ') : n;
};

export const PIECES_IDENTITE = { cni: 'Carte nationale d’identité', passeport: 'Passeport', electeur: 'Carte d’électeur', sejour: 'Carte de séjour' } as const;
