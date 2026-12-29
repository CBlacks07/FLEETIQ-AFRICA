import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';

// Toujours la base de test, et un dossier temporaire pour les fichiers
const url = process.env.DATABASE_URL_TEST!;
const urlAdmin = process.env.DATABASE_URL_TEST_ADMIN!;
for (const u of [url, urlAdmin]) assert.match(u, /\/tricycles_test$/);
process.env.DATABASE_URL = url;
process.env.NODE_ENV = 'test';
const stockage = mkdtempSync(join(tmpdir(), 'tricycles-'));
process.env.STOCKAGE = stockage;

const { migrer } = await import('../src/migrer.js');
const { creerApp } = await import('../src/app.js');
const { horloge } = await import('../src/config.js');
const { Sms } = await import('../src/sms.js');
const { Taches } = await import('../src/taches.js');
const { signer } = await import('../src/paiements.js');
const { Push } = await import('../src/push.js');

const MOT_DE_PASSE = 'un bon mot de passe';
let app: INestApplication;
let base = '';
let bd: pg.Client;
const sms: { tel: string; message: string }[] = [];
const pushs: { endpoint: string; titre: string; message: string; lien: string }[] = [];
const jetons: Record<string, string> = {};
const ids: Record<string, string> = {};

const aller = (date: string) => { horloge.maintenant = () => new Date(`${date}Z`); };

async function appeler(qui: string | null, methode: string, chemin: string, corps?: unknown) {
  const form = corps instanceof FormData;
  const r = await fetch(base + chemin, {
    method: methode,
    headers: {
      ...(qui && { authorization: `Bearer ${jetons[qui]}` }),
      ...(corps !== undefined && !form && { 'content-type': 'application/json' }),
    },
    ...(corps !== undefined && { body: form ? corps : JSON.stringify(corps) }),
  });
  const brut = await r.text();
  return { statut: r.status, corps: brut && r.headers.get('content-type')?.includes('json') ? JSON.parse(brut) : brut };
}

async function ok(qui: string | null, methode: string, chemin: string, corps?: unknown) {
  const r = await appeler(qui, methode, chemin, corps);
  assert.ok(r.statut < 300, `${methode} ${chemin} : ${r.statut} ${JSON.stringify(r.corps)}`);
  return r.corps;
}

async function connecter(qui: string, tel: string) {
  await ok(null, 'POST', '/auth/code', { telephone: tel });
  const code = /\d{6}/.exec(sms.findLast((s) => s.tel === `+228${tel}` && s.message.includes('code de connexion'))!.message)![0];
  const r = await ok(null, 'POST', '/auth/connexion', { telephone: tel, code });
  jetons[qui] = r.jeton;
  return r;
}

async function payerMobile(qui: string, montant: number, mode = 'yas') {
  const id = randomUUID();
  await ok(qui, 'POST', '/paiements/mobile', { id, montant, mode });
  await ok(qui, 'POST', `/simulateur/paiements/${id}`, { statut: 'reussi' });
  return id;
}

async function webhook(corps: object, signature?: string) {
  const brut = JSON.stringify(corps);
  return (await fetch(`${base}/webhooks/agregateur`, {
    method: 'POST', body: brut, headers: { 'content-type': 'application/json', 'x-signature': signature ?? signer(brut) },
  })).status;
}

function reversement(montant: number, reference: string, preuve: Uint8Array<ArrayBuffer> | null = new TextEncoder().encode('%PDF-1.4 preuve')) {
  const f = new FormData();
  f.set('investisseur', ids.inv1!);
  f.set('montant', String(montant));
  f.set('mode', 'yas');
  f.set('reference', reference);
  if (preuve) f.set('preuve', new Blob([preuve]), 'preuve.pdf');
  return f;
}

// Un investisseur complet : identité, pièce jointe, comptes
function investisseur(champs: Record<string, string>, piece: string | null = '%PDF-1.4 cni') {
  const f = new FormData();
  const base = { dateNaissance: '1980-05-12', adresse: 'Bè, Lomé', pieceType: 'cni', pieceIdentite: 'CNI-001', pieceExpire: '2035-01-01', modeReversement: 'yas' };
  for (const [k, v] of Object.entries({ ...base, ...champs })) f.set(k, v);
  if (piece) f.set('identite', new Blob([new TextEncoder().encode(piece)]), 'cni.pdf');
  return f;
}

before(async () => {
  bd = new pg.Client({ connectionString: urlAdmin });
  await bd.connect();
  await bd.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrer(urlAdmin);
  await bd.query("INSERT INTO utilisateur (nom, telephone, role) VALUES ('Patron', '+22890000000', 'gestionnaire')");
  aller('2026-11-28T08:00');
  app = await creerApp({ silencieux: true });
  app.get(Sms).envoyer = async (tel: string, message: string) => { sms.push({ tel, message }); };
  // Un appareil « perime » n'existe plus chez le navigateur
  app.get(Push).envoyer = async (a, avis) => { pushs.push({ endpoint: a.endpoint, ...avis }); return !a.endpoint.includes('perime'); };
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  await connecter('patron', '90000000');
  assert.equal((await appeler('patron', 'GET', '/tableau')).corps.motDePasseRequis, true);
  assert.equal((await appeler('patron', 'POST', '/auth/mot-de-passe', { motDePasse: 'court' })).statut, 400);
  await ok('patron', 'POST', '/auth/mot-de-passe', { motDePasse: MOT_DE_PASSE });
  for (const [cle, tel] of [['inv1', '90000001'], ['inv2', '90000002']] as const) {
    ids[cle] = (await ok('patron', 'POST', '/investisseurs', investisseur({ nom: cle, telephone: tel, compteYas: tel }))).id;
    await connecter(cle, tel);
  }
  for (const [cle, tel] of [['cond1', '91000001'], ['cond2', '91000002'], ['cond3', '91000003']] as const) {
    ids[cle] = (await ok('patron', 'POST', '/conducteurs', { nom: cle, telephone: tel })).id;
    await connecter(cle, tel);
  }
  ids.agent = (await ok('patron', 'POST', '/agents', { nom: 'Agent', telephone: '92000001' })).id;
  await connecter('agent', '92000001');
  for (const [cle, inv] of [['moto1', 'inv1'], ['moto2', 'inv2']] as const) {
    ids[cle] = (await ok('patron', 'POST', '/motos', {
      plaque: `TG-${cle}`, chassis: `CH-${cle}`, marque: 'Haojue', modele: 'Cargo', dateAchat: '2026-11-20', investisseur: ids[inv],
    })).id;
  }
  ids.contrat1 = (await ok('patron', 'POST', '/contrats', { moto: ids.moto1, conducteur: ids.cond1, premiereEcheance: '2026-12-05' })).id;
  ids.contrat2 = (await ok('patron', 'POST', '/contrats', { moto: ids.moto2, conducteur: ids.cond2, premiereEcheance: '2026-12-05' })).id;
});

after(async () => {
  await app?.close();
  await bd?.end();
  rmSync(stockage, { recursive: true, force: true });
});

test('chaque rôle reste dans son espace', async () => {
  assert.equal((await appeler(null, 'GET', '/tableau')).statut, 401);
  for (const qui of ['agent', 'inv1', 'cond1']) {
    for (const chemin of ['/tableau', '/investisseurs', '/motos', `/motos/${ids.moto1}`, '/a-reverser', '/journal', '/parametres']) {
      assert.equal((await appeler(qui, 'GET', chemin)).statut, 403, `${qui} ${chemin}`);
    }
  }
  assert.equal((await appeler('agent', 'POST', `/contrats/${ids.contrat1}/remplacer`, { conducteur: ids.cond3, motif: 'faute' })).statut, 403);
  assert.equal((await appeler('inv1', 'GET', `/investisseur/motos/${ids.moto1}`)).statut, 200);
  assert.equal((await appeler('inv1', 'GET', `/investisseur/motos/${ids.moto2}`)).statut, 404);
});

test('une moto et un conducteur n’ont qu’un contrat en cours', async () => {
  assert.equal((await appeler('patron', 'POST', '/contrats', { moto: ids.moto1, conducteur: ids.cond3 })).statut, 409);
});

test('photos d’une moto : facultatives, 6 au plus, visibles par les personnes concernées', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const envoi = (n: number, contenu: Uint8Array<ArrayBuffer> = new Uint8Array(png), champs: Record<string, string> = {}) => {
    const f = new FormData();
    for (const [cle, v] of Object.entries(champs)) f.set(cle, v);
    for (let i = 0; i < n; i++) f.append('photos', new Blob([contenu]), `p${i}.png`);
    return f;
  };
  const chemin = `/motos/${ids.moto1}/photos`;
  assert.equal((await appeler('patron', 'POST', chemin, envoi(1, new TextEncoder().encode('%PDF-1.4')))).statut, 400);
  assert.equal((await appeler('agent', 'POST', chemin, envoi(1))).statut, 403);
  await ok('patron', 'POST', chemin, envoi(3));
  assert.equal((await appeler('patron', 'POST', chemin, envoi(4))).statut, 400);
  const { photos } = await ok('inv1', 'GET', `/investisseur/motos/${ids.moto1}`);
  assert.equal(photos.length, 3);
  for (const [qui, statut] of [['patron', 200], ['inv1', 200], ['cond1', 200], ['inv2', 404], ['cond2', 404], ['agent', 404]] as const) {
    assert.equal((await appeler(qui, 'GET', `/fichiers/${photos[0]}`)).statut, statut, qui);
  }
  for (const p of photos) await ok('patron', 'POST', `${chemin}/${p}/retirer`);
  assert.equal((await ok('patron', 'GET', `/motos/${ids.moto1}`)).photos.length, 0);
  assert.equal((await appeler('inv1', 'GET', `/fichiers/${photos[0]}`)).statut, 404);

  const champs = { plaque: 'TG-PHOTO', chassis: 'PHOTO1', marque: 'Haojue', modele: 'Cargo', dateAchat: '2026-01-01', prixAchat: '1300000', investisseur: ids.inv2! };
  const { id } = await ok('patron', 'POST', '/motos', envoi(3, undefined, champs));
  assert.equal((await ok('patron', 'GET', `/motos/${id}`)).photos.length, 3);
  for (const f of readdirSync(stockage)) rmSync(join(stockage, f));
  // Cette moto gênerait les calculs des tests suivants
  await bd.query('DELETE FROM moto_photo WHERE moto = $1', [id]);
  await bd.query('ALTER TABLE journal DISABLE TRIGGER USER');
  await bd.query('DELETE FROM journal WHERE moto = $1', [id]);
  await bd.query('ALTER TABLE journal ENABLE TRIGGER USER');
  await bd.query('DELETE FROM moto WHERE id = $1', [id]);
});

test('paiement mobile : crédité une seule fois, et seulement si la signature est bonne', async () => {
  aller('2026-12-05T10:00');
  const id = randomUUID();
  const demande = { id, montant: 25_000, mode: 'yas' };
  await ok('cond1', 'POST', '/paiements/mobile', demande);
  assert.equal((await ok('cond1', 'POST', '/paiements/mobile', demande)).id, id, 'renvoyer la demande ne crée rien de plus');
  assert.equal((await ok('cond1', 'GET', '/conducteur/accueil')).totalPaye, 0);

  const conf = { reference: id, statut: 'reussi', montant: 25_000, frais: 375, referenceOperateur: 'YAS-1', date: '2026-12-05T10:00:00Z' };
  assert.equal(await webhook(conf, 'a'.repeat(64)), 401);
  assert.equal((await ok('cond1', 'GET', '/conducteur/accueil')).totalPaye, 0);
  assert.deepEqual(await Promise.all([webhook(conf), webhook(conf), webhook(conf)]), [204, 204, 204]);

  const a = await ok('cond1', 'GET', '/conducteur/accueil');
  assert.deepEqual([a.totalPaye, a.montantDu, a.semainesPayees, a.maximum], [25_000, 0, 1, 2_475_000]);
  const recu = await ok('cond1', 'GET', `/conducteur/paiements/${id}`);
  assert.deepEqual([recu.statut, recu.reference, recu.recu.echeance], ['reussi', 'YAS-1', 25_000]);
  assert.equal((await appeler('cond2', 'GET', `/conducteur/paiements/${id}`)).statut, 404, 'le reçu d’un autre reste caché');
  const t = await ok('inv1', 'GET', '/investisseur/tableau');
  assert.deepEqual([t.resteARecevoir, t.revenusAVenir], [22_500, 2_227_500]);
  const { commission } = await ok('patron', 'GET', '/tableau');
  assert.deepEqual(commission.total, { brute: 2_500, frais: 375, nette: 2_125 });
  assert.equal((await bd.query("SELECT 1 FROM notification WHERE cle = $1 AND sms", [`recu:${id}`])).rowCount, 1);
});

test('paiement échoué ou de mauvais montant : rien n’est crédité', async () => {
  const id = randomUUID();
  await ok('cond2', 'POST', '/paiements/mobile', { id, montant: 25_000, mode: 'flooz' });
  assert.equal(await webhook({ reference: id, statut: 'reussi', montant: 2_500, referenceOperateur: 'FL-1', date: '2026-12-05T10:00:00Z' }), 204);
  assert.equal((await ok('cond2', 'GET', `/conducteur/paiements/${id}`)).statut, 'en_attente');
  await ok('cond2', 'POST', `/simulateur/paiements/${id}`, { statut: 'echoue' });
  assert.equal((await ok('cond2', 'GET', `/conducteur/paiements/${id}`)).statut, 'echoue');
  assert.equal((await ok('cond2', 'GET', '/conducteur/accueil')).totalPaye, 0);
  assert.equal((await appeler('cond2', 'POST', '/paiements/mobile', { id: randomUUID(), montant: 2_600_000, mode: 'flooz' })).statut, 400);
});

test('espèces : sur autorisation, puis caisse de l’agent jusqu’à la remise', async () => {
  const demande = { id: randomUUID(), contrat: ids.contrat2, montant: 10_000 };
  assert.equal((await appeler('agent', 'POST', '/paiements/especes', demande)).statut, 403);
  await ok('patron', 'PATCH', `/conducteurs/${ids.cond2}/especes`, { autorisees: true, motif: 'Pas de smartphone' });
  await ok('patron', 'PUT', '/parametres/collecte', { collecte: 'Station de Bè, samedi 15h' });
  assert.equal((await ok('cond2', 'GET', '/conducteur/accueil')).collecte, 'Station de Bè, samedi 15h');
  assert.equal((await ok('cond1', 'GET', '/conducteur/accueil')).collecte, '');
  const r = await ok('agent', 'POST', '/paiements/especes', demande);
  assert.deepEqual([r.recu.echeance, r.montantDu], [10_000, 15_000]);
  await ok('agent', 'POST', '/paiements/especes', demande);
  assert.equal((await ok('agent', 'GET', '/caisse')).total, 10_000);
  assert.equal((await ok('inv2', 'GET', '/investisseur/tableau')).resteARecevoir, 9_000);
  assert.equal((await appeler('agent', 'POST', '/caisse/remises', { paiements: [demande.id] })).statut, 403);
  await ok('patron', 'POST', '/caisse/remises', { paiements: [demande.id] });
  assert.equal((await ok('agent', 'GET', '/caisse')).total, 0);
  assert.deepEqual((await ok('agent', 'GET', '/caisse/remises')).map((x: { total: number }) => x.total), [10_000]);
  assert.match((await ok('agent', 'GET', '/notifications'))[0].message, /reçu 10 000 F/);
});

test('espèces : la photo du reçu papier est facultative et protégée', async () => {
  const id = randomUUID();
  const envoi = (contenu: string) => {
    const f = new FormData();
    for (const [cle, v] of Object.entries({ id, contrat: ids.contrat2!, montant: '1000' })) f.set(cle, v);
    f.set('photo', new Blob([contenu]), 'recu.pdf');
    return f;
  };
  assert.equal((await appeler('agent', 'POST', '/paiements/especes', envoi('<script>'))).statut, 400);
  await ok('agent', 'POST', '/paiements/especes', envoi('%PDF-recu'));
  await ok('agent', 'POST', '/paiements/especes', envoi('%PDF-recu'));
  assert.equal(readdirSync(stockage).length, 1, 'envoyer deux fois ne garde qu’une photo');
  const moto = await ok('patron', 'GET', `/motos/${ids.moto2}`);
  const photo = moto.contrats[0].paiements.find((p: { id: string }) => p.id === id).recuPapier;
  assert.equal((await appeler('agent', 'GET', `/fichiers/${photo}`)).corps, '%PDF-recu');
  assert.equal((await appeler('inv1', 'GET', `/fichiers/${photo}`)).statut, 404);
  // On annule pour ne pas changer les comptes des tests suivants
  await ok('patron', 'POST', `/paiements/${id}/annuler`, { motif: 'Essai' });
  assert.equal((await ok('agent', 'GET', '/notifications'))[0].titre, 'Paiement annulé');
  rmSync(join(stockage, photo));
});

test('rappels : seulement pour ceux qui doivent encore payer', async () => {
  aller('2026-12-05T15:00');
  const taches = app.get(Taches);
  await taches.rappeler();
  await taches.rappeler();
  const { rows } = await bd.query("SELECT utilisateur FROM notification WHERE cle LIKE 'rappel:%'");
  assert.deepEqual(rows.map((r) => r.utilisateur), [ids.cond2]);
});

test('clôture du dimanche : pénalité notifiée une fois et visible dans les retards', async () => {
  aller('2026-12-06T12:00');
  const taches = app.get(Taches);
  await taches.cloturer();
  await taches.cloturer();
  assert.equal((await bd.query("SELECT 1 FROM notification WHERE cle LIKE 'penalite:%'")).rowCount, 1);
  const [r, ...autres] = await ok('agent', 'GET', '/retards');
  assert.equal(autres.length, 0);
  assert.deepEqual([r.retard, r.penalites, r.total, r.investisseur], [15_000, 1_000, 16_000, undefined]);
  aller('2026-12-06T12:30');
  await taches.alerterGestionnaire();
  assert.match((await ok('patron', 'GET', '/notifications'))[0].message, /1 moto\(s\) en retard pour 15 000 F, 1 nouvelle/);
});

test('paiement validé à 11h59 mais confirmé après 12h : à l’heure', async () => {
  aller('2026-12-13T11:58');
  const id = randomUUID();
  await ok('cond1', 'POST', '/paiements/mobile', { id, montant: 25_000, mode: 'yas' });
  aller('2026-12-13T12:03');
  assert.equal(await webhook({ reference: id, statut: 'reussi', montant: 25_000, referenceOperateur: 'YAS-2', date: '2026-12-13T11:59:30Z' }), 204);
  assert.equal((await ok('cond1', 'GET', '/conducteur/accueil')).penalites.length, 0);
});

test('reversement : preuve obligatoire, plafond, puis accusé de réception', async () => {
  assert.equal((await appeler('patron', 'POST', '/reversements', reversement(22_500, 'R1', null))).statut, 400);
  assert.equal((await appeler('patron', 'POST', '/reversements', reversement(22_500, 'R1', new TextEncoder().encode('<script>')))).statut, 400);
  assert.equal((await appeler('patron', 'POST', '/reversements', reversement(45_001, 'R1'))).statut, 400);
  assert.equal(readdirSync(stockage).length, 0, 'un reversement refusé ne laisse pas de fichier');

  // Deux confirmations en même temps ne dépassent pas le solde
  const deux = await Promise.all([
    appeler('patron', 'POST', '/reversements', reversement(30_000, 'R1')),
    appeler('patron', 'POST', '/reversements', reversement(30_000, 'R2')),
  ]);
  assert.deepEqual(deux.map((r) => r.statut).sort(), [201, 400]);

  const [r] = await ok('inv1', 'GET', '/investisseur/reversements');
  assert.equal((await ok('inv1', 'GET', '/investisseur/tableau')).resteARecevoir, 15_000);
  assert.equal((await appeler('inv1', 'GET', `/fichiers/${r.preuve}`)).corps, '%PDF-1.4 preuve');
  assert.equal((await appeler('inv2', 'GET', `/fichiers/${r.preuve}`)).statut, 404);
  assert.equal((await appeler('inv2', 'POST', `/reversements/${r.id}/recu`)).statut, 404);
  assert.deepEqual(r.motos.map((m: { montant: number }) => m.montant), [30_000]);
  await ok('inv1', 'POST', `/reversements/${r.id}/signaler`, { message: 'Pas reçu' });
  await ok('patron', 'POST', `/reversements/${r.id}/repondre`, { reponse: 'Renvoyé' });
  await ok('inv1', 'POST', `/reversements/${r.id}/recu`);
});

test('relevés : les comptes tombent juste et chacun a les siens', async () => {
  const { mois, annees } = await ok('inv1', 'GET', '/investisseur/releves');
  assert.deepEqual(mois, [{ periode: '2026-12', avant: 0, gagne: 45_000, recu: 30_000, apres: 15_000 }]);
  assert.equal(annees[0].apres, 15_000);
  assert.deepEqual((await ok('inv1', 'GET', '/investisseur/tableau')).parMois, [{ mois: '2026-12', recu: 30_000 }]);
  assert.match(await ok('inv1', 'GET', '/investisseur/releves/2026-12'), /^%PDF/);
  assert.match(await ok('inv1', 'GET', '/investisseur/releves/2026'), /^%PDF/);
  for (const p of ['2026-13', '2020-01', 'x']) assert.equal((await appeler('inv1', 'GET', `/investisseur/releves/${p}`)).statut, 404);
  assert.equal((await appeler('cond1', 'GET', '/investisseur/releves/2026-12')).statut, 403);
  assert.equal((await ok('inv2', 'GET', '/investisseur/releves')).mois[0].recu, 0);
});

test('coupure moteur, relance et annulation d’une pénalité', async () => {
  assert.equal((await appeler('agent', 'POST', `/motos/${ids.moto2}/evenements`, { type: 'coupure' })).statut, 403);
  await ok('agent', 'POST', `/motos/${ids.moto2}/evenements`, { type: 'relance', note: 'Appelé' });
  await ok('patron', 'POST', `/motos/${ids.moto2}/evenements`, { type: 'coupure' });
  assert.equal((await ok('patron', 'GET', `/motos/${ids.moto2}`)).statut, 'suspendue');
  await ok('patron', 'POST', `/contrats/${ids.contrat2}/penalites/1/annuler`, { motif: 'Geste' });
  assert.equal((await appeler('patron', 'POST', `/contrats/${ids.contrat2}/penalites/1/annuler`, { motif: 'Geste' })).statut, 409);
  assert.equal((await ok('cond2', 'GET', '/conducteur/accueil')).penalitesDues, 1_000, 'celle du 12/12 reste due');
  await ok('patron', 'POST', `/motos/${ids.moto2}/evenements`, { type: 'remise_en_marche' });
});

test('remplacement : le successeur reprend le reste, le retard du sortant est déduit', async () => {
  const r = await ok('patron', 'POST', `/contrats/${ids.contrat2}/remplacer`, { conducteur: ids.cond3, motif: 'abandon' });
  assert.deepEqual(r.laisse, { retard: 40_000, penalites: 1_000, surplus: 0 });
  assert.equal((await appeler('cond2', 'GET', '/conducteur/accueil')).statut, 401, 'compte du sortant désactivé');
  assert.equal((await ok('cond3', 'GET', '/conducteur/accueil')).resteAPayer, 2_490_000);

  aller('2026-12-14T09:00');
  await ok('patron', 'POST', '/paiements/especes', { id: randomUUID(), contrat: ids.contrat2, montant: 41_000 });
  assert.equal((await ok('cond3', 'GET', '/conducteur/accueil')).resteAPayer, 2_450_000);
  const m = await ok('inv2', 'GET', `/investisseur/motos/${ids.moto2}`);
  assert.deepEqual([m.totalPaye, m.partAcquise, m.conducteurs.length], [50_000, 45_000, 2]);
});

test('paiement annulé : trace gardée et totaux corrigés', async () => {
  const id = await payerMobile('cond1', 40_000);
  const avant = await ok('cond1', 'GET', '/conducteur/accueil');
  assert.deepEqual([avant.surplus, avant.prochaineEcheance.reste], [15_000, 10_000]);
  assert.equal((await appeler('patron', 'POST', `/paiements/${id}/annuler`, {})).statut, 400);
  await ok('patron', 'POST', `/paiements/${id}/annuler`, { motif: 'Erreur' });
  const apres = await ok('cond1', 'GET', '/conducteur/accueil');
  assert.deepEqual([apres.surplus, apres.totalPaye], [0, 50_000]);
  assert.ok(apres.paiements.find((p: { id: string; annule: boolean }) => p.id === id).annule);
  assert.equal((await ok('patron', 'GET', '/journal?action=paiement_annule')).length, 2);
});

test('contrat payé en entier : soldé, moto cédée', async () => {
  const { resteAPayer } = await ok('cond1', 'GET', '/conducteur/accueil');
  await payerMobile('cond1', resteAPayer);
  assert.equal((await ok('patron', 'GET', `/motos/${ids.moto1}`)).statut, 'cedee');
  const t = await ok('inv1', 'GET', '/investisseur/tableau');
  assert.equal(t.sommesReglees + t.resteARecevoir, 2_250_000);
  assert.equal(t.revenusAVenir, 0);
});

const codeInscription = (tel: string) => /\d{6}/.exec(sms.findLast((x) => x.tel === `+228${tel}` && x.message.includes("code d'inscription"))!.message)![0];

async function inscrire(qui: string, tel: string) {
  await ok(null, 'POST', '/auth/inscription/code', { telephone: tel });
  const r = await ok(null, 'POST', '/auth/inscription', { telephone: tel, code: codeInscription(tel), nom: `${qui} Candidat`, consentement: true });
  jetons[qui] = r.jeton;
  ids[qui] = r.utilisateur.id;
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
function unFichier(champ: string, contenu: Uint8Array<ArrayBuffer> = JPEG, autres: Record<string, string> = {}) {
  const f = new FormData();
  for (const [cle, v] of Object.entries(autres)) f.set(cle, v);
  f.set(champ, new Blob([contenu]), 'photo.jpg');
  return f;
}

const DOSSIER = {
  nom: 'Koffi Candidat', dateNaissance: '1995-03-12', lieuNaissance: 'Kpalimé', adresse: 'Bè, rue 12', experience: 'plus_3',
  pieceType: 'cni', pieceIdentite: 'CNI-123', pieceExpire: '2034-06-30', garantNom: 'Ama Garante', garantTelephone: '93009999',
  garantLien: 'Tante', garantAdresse: 'Adidogomé, Lomé',
};
const DECLARE = { exact: true, garantInforme: true };
async function envoyerDossier(qui: string) {
  await ok(qui, 'PUT', '/conducteur/candidature', DOSSIER);
  for (const t of ['visage', 'identite_recto', 'identite_verso', 'permis', 'garant']) await ok(qui, 'POST', `/conducteur/candidature/pieces/${t}`, unFichier('fichier'));
  await ok(qui, 'POST', '/conducteur/candidature/envoyer', DECLARE);
}

test('inscription : numéro vérifié par SMS, sans dire qui a déjà un compte', async () => {
  await ok(null, 'POST', '/auth/inscription/code', { telephone: '90000001' });
  assert.match(sms.at(-1)!.message, /déjà un compte/);
  assert.equal((await appeler(null, 'POST', '/auth/inscription/code', { telephone: '+33612345678' })).statut, 400);
  await ok(null, 'POST', '/auth/inscription/code', { telephone: '93000001' });
  const n = sms.length;
  await ok(null, 'POST', '/auth/inscription/code', { telephone: '93000001' });
  assert.equal(sms.length, n, 'un seul code par minute');
  const code = codeInscription('93000001');
  const faux = code === '000000' ? '111111' : '000000';
  const essai = { telephone: '93000001', nom: 'cand Candidat', consentement: true };
  assert.equal((await appeler(null, 'POST', '/auth/inscription', { ...essai, code: faux })).statut, 401);
  assert.equal((await appeler(null, 'POST', '/auth/inscription', { ...essai, code, consentement: false })).statut, 400);
  const r = await ok(null, 'POST', '/auth/inscription', { ...essai, code });
  jetons.cand = r.jeton;
  ids.cand = r.utilisateur.id;
  assert.equal((await appeler(null, 'POST', '/auth/inscription', { ...essai, code })).statut, 401, 'un code ne sert qu’une fois');
});

test('candidature : du dossier au contrat signé', async () => {
  assert.equal((await ok('cand', 'GET', '/conducteur/accueil')).contrat, null);
  assert.ok((await appeler('cand', 'POST', '/paiements/mobile', { id: randomUUID(), montant: 25_000, mode: 'yas' })).statut >= 400);
  assert.equal((await appeler('cand', 'GET', '/candidatures')).statut, 403);
  assert.equal((await appeler('patron', 'GET', `/candidatures/${ids.cand}`)).statut, 404, 'un brouillon reste privé');

  // Brouillon à moitié rempli
  await ok('cand', 'PUT', '/conducteur/candidature', { nom: 'cand', adresse: 'Bè', garantTelephone: '' });
  assert.match((await appeler('cand', 'POST', '/conducteur/candidature/envoyer', DECLARE)).corps.message, /Il manque : la date de naissance.*le permis/);
  assert.equal((await appeler('cand', 'POST', '/conducteur/candidature/pieces/visage', unFichier('fichier', new TextEncoder().encode('%PDF-1.4')))).statut, 400);
  assert.equal((await appeler('cand', 'POST', '/conducteur/candidature/pieces/autre', unFichier('fichier'))).statut, 404);
  await ok('cand', 'PUT', '/conducteur/candidature', { ...DOSSIER, dateNaissance: '2015-01-01' });
  for (const t of ['visage', 'identite_recto', 'identite_verso', 'permis', 'garant']) await ok('cand', 'POST', `/conducteur/candidature/pieces/${t}`, unFichier('fichier'));
  assert.match((await appeler('cand', 'POST', '/conducteur/candidature/envoyer', DECLARE)).corps.message, /18 ans/);
  await ok('cand', 'PUT', '/conducteur/candidature', { ...DOSSIER, pieceExpire: '2020-01-01' });
  assert.match((await appeler('cand', 'POST', '/conducteur/candidature/envoyer', DECLARE)).corps.message, /expirée/);
  await ok('cand', 'PUT', '/conducteur/candidature', DOSSIER);
  assert.equal((await appeler('cand', 'POST', '/conducteur/candidature/envoyer', { exact: true })).statut, 400, 'accord du garant obligatoire');
  await ok('cand', 'POST', '/conducteur/candidature/envoyer', DECLARE);
  assert.ok((await ok('cand', 'GET', '/conducteur/candidature')).candidature.declarationLe, 'la déclaration est datée');
  assert.equal((await appeler('cand', 'PUT', '/conducteur/candidature', DOSSIER)).statut, 409, 'dossier envoyé, donc fermé');

  // Les pièces : le candidat et le gestionnaire, personne d'autre
  const ancienne = (await ok('cand', 'GET', '/conducteur/candidature')).candidature.pieces.find((p: { type: string }) => p.type === 'permis').fichier;
  for (const [qui, statut] of [['patron', 200], ['cand', 200], ['agent', 404], ['inv1', 404], ['cond3', 404]] as const) {
    assert.equal((await appeler(qui, 'GET', `/fichiers/${ancienne}`)).statut, statut, qui);
  }

  // Complément, puis retour en examen
  assert.equal((await appeler('patron', 'POST', `/candidatures/${ids.cand}/complement`, {})).statut, 400, 'message obligatoire');
  await ok('patron', 'POST', `/candidatures/${ids.cand}/complement`, { message: 'Permis illisible.' });
  await ok('cand', 'POST', '/conducteur/candidature/pieces/permis', unFichier('fichier'));
  assert.equal((await appeler('cand', 'GET', `/fichiers/${ancienne}`)).statut, 404, 'pièce remplacée');
  await ok('cand', 'POST', '/conducteur/candidature/envoyer', DECLARE);
  assert.equal((await ok('patron', 'GET', `/candidatures/${ids.cand}`)).statut, 'en_examen');
  assert.ok(!(await ok('patron', 'GET', '/conducteurs')).some((c: { id: string }) => c.id === ids.cand));

  ids.moto3 = (await ok('patron', 'POST', '/motos', {
    plaque: 'TG-MOTO3', chassis: 'CH-MOTO3', marque: 'Haojue', modele: 'Cargo', dateAchat: '2026-11-20', investisseur: ids.inv1,
  })).id;
  assert.equal((await appeler('patron', 'POST', '/contrats', { moto: ids.moto3, conducteur: ids.cand })).statut, 409);
  assert.equal((await appeler('patron', 'POST', `/candidatures/${ids.cand}/moto`, { moto: ids.moto3 })).statut, 409, 'pas encore accepté');
  await ok('patron', 'POST', `/candidatures/${ids.cand}/accepter`);
  assert.equal((await appeler('patron', 'POST', '/contrats', { moto: ids.moto3, conducteur: ids.cand })).statut, 400, 'contrat signé obligatoire');
  await ok('patron', 'POST', `/candidatures/${ids.cand}/moto`, { moto: ids.moto3, message: 'Venez lundi à 9h.' });
  assert.ok(!JSON.stringify(await ok('cand', 'GET', '/conducteur/candidature')).includes('TG-MOTO3'), 'le candidat ne voit pas la moto');
  assert.equal((await ok('cand', 'GET', '/conducteur/accueil')).contrat, null);

  // La moto est réservée : personne d'autre ne peut la prendre
  const autre = (await ok('patron', 'POST', '/conducteurs', { nom: 'Autre', telephone: '93000050' })).id;
  assert.equal((await appeler('patron', 'POST', '/contrats', { moto: ids.moto3, conducteur: autre })).statut, 409);
  await inscrire('cand2', '93000002');
  await envoyerDossier('cand2');
  await ok('patron', 'POST', `/candidatures/${ids.cand2}/accepter`);
  assert.equal((await appeler('patron', 'POST', `/candidatures/${ids.cand2}/moto`, { moto: ids.moto3 })).statut, 409);

  await ok('patron', 'POST', `/candidatures/${ids.cand}/liberer`, { message: 'Panne.' });
  await ok('patron', 'POST', `/candidatures/${ids.cand}/moto`, { moto: ids.moto3 });

  // Le contrat sort en PDF, numéroté et rempli avec le dossier
  assert.equal((await appeler('cand', 'POST', `/candidatures/${ids.cand}/contrat`, {})).statut, 403);
  const g = await ok('patron', 'POST', `/candidatures/${ids.cand}/contrat`, { premiereEcheance: '2027-12-04' });
  assert.match(g.numero, /^FA-\d{4}-\d{4}$/);
  const document = await fetch(`${base}/contrats-generes/${g.id}`, { headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.equal(document.headers.get('content-type'), 'application/pdf');
  assert.ok((await document.arrayBuffer()).byteLength > 5000);
  const { rows: [v] } = await bd.query('SELECT valeurs FROM contrat_genere WHERE id = $1', [g.id]);
  assert.deepEqual(
    [v.valeurs.conducteur, v.valeurs.garant, v.valeurs.plaque, v.valeurs.montant_total_lettres, v.valeurs.semaines, v.valeurs.premiere_echeance],
    ['Koffi Candidat', 'Ama Garante', 'TG-MOTO3', 'deux millions cinq cent mille', '100', '04/12/2027']);

  assert.equal((await appeler('patron', 'POST', `/candidatures/${ids.cand}/signer`, {})).statut, 400);
  // A12 : le candidat lit et signe sur son téléphone, avec un code SMS
  const e = await ok('cand', 'GET', '/signature');
  assert.deepEqual([e.contrat.id, e.contrat.numero, e.contrat.signeLe], [g.id, g.numero, null]);
  const lire = await fetch(`${base}/signature/${g.id}/pdf`, { headers: { authorization: `Bearer ${jetons.cand}` } });
  assert.equal(lire.headers.get('content-type'), 'application/pdf');
  assert.equal((await appeler('cand2', 'GET', `/signature/${g.id}/pdf`)).statut, 404, 'pas le contrat d\'un autre');
  await ok('cand', 'POST', `/signature/${g.id}/code`);
  assert.equal((await appeler('cand', 'POST', `/signature/${g.id}/code`)).statut, 429, 'un code par minute');
  const code = /(\d{6})/.exec(sms.findLast((x) => x.message.includes('code pour signer'))!.message)![1]!;
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const faux = code === '000000' ? '111111' : '000000';
  const rate = await appeler('cand', 'POST', `/signature/${g.id}`, { code: faux, lu: true, image: PNG });
  assert.deepEqual([rate.statut, rate.corps.message], [400, 'Code incorrect. Encore 4 essais.']);
  assert.equal((await appeler('cand', 'POST', `/signature/${g.id}`, { code, lu: false, image: PNG })).statut, 400, 'il faut avoir lu');
  assert.equal((await appeler('cand', 'POST', `/signature/${g.id}`, { code, lu: true, image: 'data:image/png;base64,AAAA' })).statut, 400);
  await ok('cand', 'POST', `/signature/${g.id}`, { code, lu: true, image: PNG });
  assert.ok((await ok('cand', 'GET', '/signature')).contrat.signeLe);
  const { rows: [sig] } = await bd.query('SELECT empreinte, telephone FROM signature_contrat WHERE genere = $1', [g.id]);
  assert.match(sig.empreinte, /^[0-9a-f]{64}$/);
  await assert.rejects(bd.query("UPDATE signature_contrat SET empreinte = 'x' WHERE genere = $1", [g.id]), /protégée/);
  assert.ok((await ok('patron', 'GET', `/contrats-generes?conducteur=${ids.cand}`))[0].signeTelephone.le);
  const signe = await fetch(`${base}/signature/${g.id}/pdf`, { headers: { authorization: `Bearer ${jetons.cand}` } });
  assert.ok((await signe.arrayBuffer()).byteLength > 5000);
  // Le gestionnaire active le contrat sans photo du papier
  await ok('patron', 'POST', `/candidatures/${ids.cand}/signer`, { premiereEcheance: '2027-12-04' });
  assert.equal((await ok('patron', 'GET', `/contrats-generes?conducteur=${ids.cand}`))[0].signe, true, 'le contrat garde le PDF signé');
  const a = await ok('cand', 'GET', '/conducteur/accueil');
  assert.deepEqual([a.contrat.statut, a.moto.plaque, a.echeances.length], ['actif', 'TG-MOTO3', 100]);
  assert.equal((await appeler('cand', 'GET', `/fichiers/${a.contrat.signe}`)).statut, 200);
  assert.equal((await appeler('cand2', 'GET', `/fichiers/${a.contrat.signe}`)).statut, 404);
  assert.equal((await appeler('patron', 'POST', `/candidatures/${ids.cand}/refuser`, { message: 'x' })).statut, 409, 'trop tard');

  const etapes = (await ok('patron', 'GET', `/candidatures/${ids.cand}`)).etapes.map((e: { statut: string }) => e.statut).reverse();
  assert.deepEqual(etapes, ['envoyee', 'complement', 'en_examen', 'acceptee', 'a_signer', 'acceptee', 'a_signer', 'active']);
  // Chaque changement d'état est annoncé au candidat, dans l'application et par SMS déjà parti
  const { rows: [n] } = await bd.query('SELECT count(*)::int AS total, count(sms_envoye_le)::int AS partis FROM notification WHERE utilisateur = $1 AND sms', [ids.cand]);
  assert.ok(n.total >= etapes.length, `${n.total} avis pour ${etapes.length} états`);
  assert.equal(n.partis, n.total);
});

test('candidature : refus avec motif, reprise, et remplacement par un candidat accepté', async () => {
  await ok('patron', 'POST', `/candidatures/${ids.cand2}/refuser`, { message: 'Garant injoignable.' });
  const { candidature } = await ok('cand2', 'GET', '/conducteur/candidature');
  assert.deepEqual([candidature.statut, candidature.etapes[0].message], ['refusee', 'Garant injoignable.']);
  await ok('patron', 'POST', `/candidatures/${ids.cand2}/examiner`);
  await ok('patron', 'POST', `/candidatures/${ids.cand2}/accepter`);
  const contrat = (await ok('cand', 'GET', '/conducteur/accueil')).contrat.id;
  aller('2027-12-08T10:00');
  const corps = { conducteur: ids.cand2!, motif: 'accord' };
  assert.equal((await appeler('patron', 'POST', `/contrats/${contrat}/remplacer`, corps)).statut, 400);
  // Le contrat du remplaçant reprend le reste à payer
  const g = await ok('patron', 'POST', `/contrats/${contrat}/remplacement/contrat`, { conducteur: ids.cand2, type: 'reprise' });
  const { rows: [v] } = await bd.query('SELECT valeurs FROM contrat_genere WHERE id = $1', [g.id]);
  assert.equal(v.valeurs.conducteur, 'Koffi Candidat');
  assert.deepEqual([v.valeurs.montant_total, v.valeurs.date_debut], ['2 500 000 F', '08/12/2027'], 'rien payé : il reprend tout');
  await ok('patron', 'POST', `/contrats/${contrat}/remplacer`, unFichier('signe', JPEG, corps));
  assert.equal((await ok('patron', 'GET', `/contrats-generes?conducteur=${ids.cand2}`))[0].signe, true);
  assert.equal((await ok('cand2', 'GET', '/conducteur/accueil')).moto.plaque, 'TG-MOTO3');
});

test('modèle de contrat : champs vérifiés, chaque version gardée', async () => {
  const avant = await ok('patron', 'GET', '/modele-contrat');
  assert.equal((await appeler('cand2', 'GET', '/modele-contrat')).statut, 403);
  const texte = `${avant.texte}

Article ajouté pour {conducteur}.`;
  assert.match((await appeler('patron', 'PUT', '/modele-contrat', { texte: `${texte} {inconnu}` })).corps.message, /\{inconnu\}/);
  const { version } = await ok('patron', 'PUT', '/modele-contrat', { texte });
  assert.equal(version, avant.versions[0].version + 1);
  assert.equal((await ok('patron', 'PUT', '/modele-contrat', { texte })).version, version, 'même texte, pas de nouvelle version');
  assert.equal((await appeler('patron', 'GET', `/modele-contrat/${avant.versions[0].version}/apercu`)).statut, 200, 'l’ancienne reste lisible');
  await assert.rejects(bd.query('UPDATE modele_contrat SET texte = $1', ['x']), /Écriture protégée/);
  assert.equal((await appeler('patron', 'POST', '/modele-contrat/apercu', { texte, conducteur: ids.cand2 })).statut, 201, 'aperçu avec un vrai conducteur');
});

test('modèle de contrat : on efface une version qui n’a servi à rien', async () => {
  const { versions } = await ok('patron', 'GET', '/modele-contrat');
  const servie = versions.find((v: { contrats: number }) => v.contrats > 0);
  assert.ok(servie, 'un contrat est déjà sorti d’une version');
  assert.equal((await appeler('patron', 'DELETE', `/modele-contrat/${servie.version}`)).statut, 409, 'gardée comme preuve');
  const { version } = await ok('patron', 'PUT', '/modele-contrat', { texte: `${(await ok('patron', 'GET', '/modele-contrat')).texte}\n\nUne erreur.` });
  assert.equal((await appeler('cand2', 'DELETE', `/modele-contrat/${version}`)).statut, 403);
  assert.equal((await ok('patron', 'DELETE', `/modele-contrat/${version}`)).version, versions[0].version, 'la précédente revient en vigueur');
  assert.equal((await appeler('patron', 'DELETE', `/modele-contrat/${version}`)).statut, 404);
  await assert.rejects(bd.query('DELETE FROM modele_contrat'), /garder au moins une version|contrat_genere/);
});

test('la base refuse de modifier ou supprimer une écriture', async () => {
  for (const sql of [
    'DELETE FROM journal', "UPDATE journal SET action = 'x'", 'TRUNCATE journal', 'DELETE FROM paiement',
    'UPDATE paiement SET montant = 1', 'UPDATE reversement SET montant = 1', 'UPDATE contrat SET montant_total = 1',
    'DELETE FROM candidature_etape',
  ]) await assert.rejects(bd.query(sql), /Écriture protégée/, sql);
});

test('mot de passe : verrouillage après 5 essais ratés', async () => {
  await ok('inv2', 'POST', '/auth/mot-de-passe', { motDePasse: 'bon mot de passe' });
  const essayer = async (motDePasse: string) => (await appeler(null, 'POST', '/auth/connexion', { telephone: '90000002', motDePasse })).statut;
  assert.equal(await essayer('bon mot de passe'), 200);
  for (let i = 0; i < 5; i++) assert.equal(await essayer('mauvais'), 401);
  assert.equal(await essayer('mauvais'), 401, 'bloqué, sans le dire à qui ne connaît pas le mot de passe');
  // Le bon mot de passe prouve qui il est : on lui dit jusqu'à quand attendre
  const r = await appeler(null, 'POST', '/auth/connexion', { telephone: '90000002', motDePasse: 'bon mot de passe' });
  assert.equal(r.statut, 423);
  assert.match(r.corps.message, /^Compte bloqué après 5 essais ratés\. Réessayez après \d\dh\d\d\.$/);
});

test('mot de passe trop facile refusé', async () => {
  const refus = async (motDePasse: string) => (await appeler('patron', 'POST', '/auth/mot-de-passe', { motDePasse, ancien: MOT_DE_PASSE })).corps.message;
  assert.match(await refus('fleetiq-2026'), /nom du site/);
  assert.match(await refus('moto90000000'), /numéro/);
  assert.match(await refus('Patron2026!'), /votre nom/);
  assert.match(await refus('azertyuiop'), /trop facile/);
  assert.match(await refus('12345678'), /trop facile/);
});

test('gestionnaire : il faut le mot de passe et le code', async () => {
  const telephone = '90000000';
  const codes = () => sms.filter((s) => s.tel === '+22890000000' && s.message.includes('code de connexion'));
  const avant = codes().length;
  await ok(null, 'POST', '/auth/code', { telephone });
  assert.equal(codes().length, avant, 'pas de code sans mot de passe');
  assert.equal((await appeler(null, 'POST', '/auth/connexion', { telephone, motDePasse: 'mauvais' })).statut, 401);
  assert.equal(codes().length, avant);

  assert.deepEqual(await ok(null, 'POST', '/auth/connexion', { telephone, motDePasse: MOT_DE_PASSE }), { codeEnvoye: true });
  const code = /\d{6}/.exec(codes().at(-1)!.message)![0];
  assert.equal(codes().length, avant + 1);
  assert.equal((await appeler(null, 'POST', '/auth/connexion', { telephone, code })).statut, 401, 'code seul');
  assert.equal((await appeler(null, 'POST', '/auth/connexion', { telephone, motDePasse: 'mauvais', code })).statut, 401);
  const r = await ok(null, 'POST', '/auth/connexion', { telephone, motDePasse: MOT_DE_PASSE, code });
  assert.ok(r.jeton);
  assert.equal((await appeler(null, 'POST', '/auth/connexion', { telephone, motDePasse: MOT_DE_PASSE, code })).statut, 401, 'code déjà utilisé');
});

test('conducteurs et investisseurs : 2 sessions au plus, la plus ancienne est fermée', async () => {
  await connecter('inv1b', '90000001');
  await connecter('inv1c', '90000001');
  assert.equal((await appeler('inv1', 'GET', '/auth/moi')).statut, 401, 'la 3e ferme celle qui a servi il y a le plus longtemps');
  assert.equal((await appeler('inv1b', 'GET', '/auth/moi')).statut, 200);
  assert.equal((await appeler('inv1c', 'GET', '/auth/moi')).statut, 200);
  jetons.inv1 = jetons.inv1c!;
});

test('changer de mot de passe demande l’ancien', async () => {
  const nouveau = 'un autre mot de passe';
  assert.equal((await appeler('patron', 'POST', '/auth/mot-de-passe', { motDePasse: nouveau })).statut, 400);
  await ok('patron', 'POST', '/auth/mot-de-passe', { motDePasse: nouveau, ancien: MOT_DE_PASSE });
});

test('trop de demandes : bloqué par adresse, sans gêner les autres', async () => {
  const essayer = async (ip: string) => (await fetch(`${base}/auth/connexion`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ telephone: '99999999', motDePasse: 'x' }),
  })).status;
  const statuts = [];
  for (let i = 0; i < 32; i++) statuts.push(await essayer('203.0.113.5'));
  assert.deepEqual([statuts[29], statuts[30], statuts[31]], [401, 429, 429]);
  assert.equal(await essayer('203.0.113.6'), 401);
  // Une fausse adresse ajoutée devant la vraie ne change rien
  assert.equal(await essayer('1.2.3.4, 203.0.113.5'), 429);
});

test('le compte de l’application ne peut pas retirer les protections', async () => {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  for (const sql of [
    'ALTER TABLE paiement DISABLE TRIGGER ALL', 'DROP TABLE journal', 'DELETE FROM journal', 'TRUNCATE journal', 'DELETE FROM paiement',
    'UPDATE paiement SET montant = 1', "UPDATE utilisateur SET role = 'gestionnaire'", 'CREATE TABLE x (a int)', 'DROP FUNCTION interdire() CASCADE',
  ]) await assert.rejects(c.query(sql), { code: '42501' }, sql);
  await c.end();
});

test('profil : demande de modification, acceptée ou refusée par le gestionnaire', async () => {
  const p = await ok('inv1', 'GET', '/profil');
  assert.equal(p.telephone, '+22890000001');
  assert.equal((await appeler('patron', 'GET', '/profil')).statut, 403);
  assert.equal((await appeler('inv1', 'POST', '/profil/demandes', { champ: 'telephone', valeur: '90000002' })).statut, 409, 'numéro déjà pris');
  assert.equal((await appeler('inv1', 'POST', '/profil/demandes', { champ: 'email', valeur: 'x' })).statut, 400);

  const { id } = await ok('inv1', 'POST', '/profil/demandes', { champ: 'adresse', valeur: 'Tokoin, Lomé', motif: 'Déménagement' });
  assert.equal((await appeler('inv1', 'POST', '/profil/demandes', { champ: 'adresse', valeur: 'Adidogomé, Lomé' })).statut, 409, 'une seule en attente');
  assert.equal((await appeler('inv1', 'POST', '/demandes-profil/' + id + '/accepter')).statut, 403);
  const attente = await ok('patron', 'GET', '/demandes-profil');
  assert.ok(attente.some((d: { id: string }) => d.id === id));
  await ok('patron', 'POST', `/demandes-profil/${id}/accepter`);
  assert.equal((await ok('inv1', 'GET', '/profil')).adresse, 'Tokoin, Lomé');
  assert.equal((await ok('patron', 'GET', `/investisseurs/${ids.inv1}`)).adresse, 'Tokoin, Lomé');
  assert.equal((await appeler('patron', 'POST', `/demandes-profil/${id}/accepter`)).statut, 409, 'pas deux fois');

  const tel = await ok('cond3', 'POST', '/profil/demandes', { champ: 'telephone', valeur: '91 00 00 33' });
  await ok('patron', 'POST', `/demandes-profil/${tel.id}/accepter`);
  assert.equal((await ok('cond3', 'GET', '/profil')).telephone, '+22891000033');

  const nom = await ok('cond3', 'POST', '/profil/demandes', { champ: 'nom', valeur: 'Nom Faux' });
  assert.equal((await appeler('patron', 'POST', `/demandes-profil/${nom.id}/refuser`, {})).statut, 400, 'il faut dire pourquoi');
  await ok('patron', 'POST', `/demandes-profil/${nom.id}/refuser`, { reponse: 'Envoyez une pièce d’identité.' });
  const apres = await ok('cond3', 'GET', '/profil');
  assert.equal(apres.nom, 'cond3');
  assert.equal(apres.demandes[0].statut, 'refusee');

  const annulee = await ok('cond3', 'POST', '/profil/demandes', { champ: 'adresse', valeur: 'Agoè' });
  await ok('cond3', 'POST', `/profil/demandes/${annulee.id}/annuler`);
  assert.equal((await appeler('patron', 'POST', `/demandes-profil/${annulee.id}/accepter`)).statut, 409);
  await assert.rejects(bd.query("UPDATE demande_profil SET valeur = 'x' WHERE id = $1", [id]), /Écriture protégée/);
});

test('investisseur : identité vérifiée, plusieurs comptes, changement de compte tracé et signalé', async () => {
  const refus = async (champs: Record<string, string>, piece?: string | null) =>
    (await appeler('patron', 'POST', '/investisseurs', investisseur({ nom: 'Test', telephone: '90000077', compteYas: '90000077', ...champs }, piece))).statut;
  assert.equal(await refus({}, null), 400, 'pièce d’identité obligatoire');
  assert.equal(await refus({ pieceExpire: '2020-01-01' }), 400, 'pièce expirée');
  assert.equal(await refus({ dateNaissance: '2015-01-01' }), 400, 'mineur');
  assert.equal(await refus({ modeReversement: 'flooz' }), 400, 'mode habituel sans compte');
  assert.equal(await refus({ compteBanque: 'TG005 01234' }), 400, 'RIB sans banque');
  assert.equal(await refus({ procheTelephone: '90000077', procheNom: 'X', procheLien: 'frère' }), 400, 'proche avec le même numéro');

  const { id } = await ok('patron', 'POST', '/investisseurs', investisseur({
    nom: 'Kafui Multi', telephone: '90000078', compteYas: '90 00 00 78', compteFlooz: '99000078', banque: 'Orabank', compteBanque: 'TG005 01234',
    modeReversement: 'banque', procheNom: 'Ama', procheTelephone: '90000079', procheLien: 'Épouse',
  }));
  const fiche = await ok('patron', 'GET', `/investisseurs/${id}`);
  assert.deepEqual(fiche.comptes, { yas: '+22890000078', flooz: '+22899000078', banque: 'TG005 01234' });
  assert.equal(fiche.modeReversement, 'banque');
  assert.equal(fiche.comptesModifiesLe, null);
  assert.equal((await appeler('inv1', 'GET', `/fichiers/${fiche.pieces.identite}`)).statut, 404, 'la pièce d’un autre est cachée');

  const change = { modeReversement: 'flooz', compteFlooz: '99000080' };
  assert.equal((await appeler('patron', 'PATCH', `/investisseurs/${id}/comptes`, change)).statut, 400, 'motif obligatoire');
  sms.length = 0;
  await ok('patron', 'PATCH', `/investisseurs/${id}/comptes`, { ...change, motif: 'Nouveau numéro Flooz, appel du 09/12' });
  const apres = await ok('patron', 'GET', `/investisseurs/${id}`);
  assert.deepEqual(apres.comptes, { yas: null, flooz: '+22899000080', banque: null });
  assert.ok(apres.comptesModifiesLe);
  const { rows: [j] } = await bd.query("SELECT details FROM journal WHERE action = 'comptes_modifies' AND investisseur = $1", [id]);
  assert.equal(j.details.avant.compteBanque, 'TG005 01234');
  assert.equal(j.details.apres.compteFlooz, '+22899000080');
  const { rows: [n] } = await bd.query("SELECT sms FROM notification WHERE utilisateur = $1 AND titre LIKE 'Vos comptes%'", [id]);
  assert.equal(n.sms, true, 'l’investisseur est prévenu par SMS');
  assert.equal((await appeler('patron', 'PATCH', `/investisseurs/${id}/comptes`, { ...change, motif: 'Encore' })).statut, 400, 'rien n’a changé');
});

test('appareil de confiance : code ou empreinte sans SMS, puis SMS après 60 jours, 5 essais ou « oublier cet appareil »', async () => {
  const ANDROID = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';
  // Une connexion par code SMS, comme sur un nouveau téléphone
  async function parSms(qui: string, tel: string, appareil?: string) {
    await bd.query("DELETE FROM code_sms WHERE utilisateur = (SELECT id FROM utilisateur WHERE telephone = $1)", [`+228${tel}`]);
    await ok(null, 'POST', '/auth/code', { telephone: tel });
    const code = /\d{6}/.exec(sms.findLast((x) => x.tel === `+228${tel}` && x.message.includes('code de connexion'))!.message)![0];
    const r = await ok(null, 'POST', '/auth/connexion', { telephone: tel, code, nomAppareil: ANDROID, ...(appareil && { appareil }) });
    jetons[qui] = r.jeton;
    return r;
  }
  const infos = (appareil: string) => appeler(null, 'POST', '/auth/deverrouiller/infos', { appareil });
  const ouvrir = (corps: object) => appeler(null, 'POST', '/auth/deverrouiller', corps);

  // inv2 a été bloqué par le test du mot de passe
  await bd.query("UPDATE utilisateur SET verrouille_jusqu = NULL, essais_rates = 0 WHERE telephone = '+22890000002'");
  const r = await parSms('tel', '90000002');
  assert.ok(r.appareil);
  assert.equal(r.appareilPret, false, 'il faut encore choisir empreinte ou code');
  assert.equal((await infos(r.appareil)).statut, 404, 'sans empreinte ni code, la page demande le SMS');
  assert.equal((await appeler('tel', 'POST', '/auth/appareil/code', { code: '1234' })).statut, 400, 'code trop facile');
  assert.equal((await appeler('tel', 'POST', '/auth/appareil/code', { code: '258' })).statut, 400, '4 chiffres au moins');
  await ok('tel', 'POST', '/auth/appareil/code', { code: '25801' });
  const i = (await infos(r.appareil)).corps;
  assert.equal(i.code, true);
  assert.equal(i.empreinte, false);
  assert.equal(i.nom, 'inv2');
  const d = await ok(null, 'POST', '/auth/deverrouiller', { appareil: r.appareil, code: '25801' });
  jetons.tel2 = d.jeton;
  assert.equal((await ok('tel2', 'GET', '/auth/moi')).nom, 'inv2', 'session rouverte sans SMS');
  const appareils = await ok('tel2', 'GET', '/auth/appareils');
  assert.equal(appareils[0].nom, 'Android, Chrome');
  assert.equal(appareils[0].actuel, true);

  // Code SMS à nouveau sur le même téléphone : même appareil, le code est gardé
  const encore = await parSms('tel3', '90000002', r.appareil);
  assert.equal(encore.appareil, r.appareil);
  assert.equal(encore.appareilPret, true);

  // 5 mauvais codes : l'appareil est oublié, il faut un SMS
  for (let n = 0; n < 4; n++) assert.match((await ouvrir({ appareil: r.appareil, code: '99999' })).corps.message, /Code incorrect/);
  assert.equal((await ouvrir({ appareil: r.appareil, code: '99999' })).corps.smsRequis, true);
  assert.equal((await ouvrir({ appareil: r.appareil, code: '25801' })).corps.smsRequis, true, 'même le bon code ne suffit plus');

  // Empreinte : une vraie paire de clés, comme celle du téléphone
  const e = await parSms('emp', '92000001');
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const client = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: 'http://localhost:3101' })).toString('base64url');
  const { defi, rpId } = await ok('emp', 'POST', '/auth/appareil/empreinte/defi');
  assert.equal((await appeler('emp', 'POST', '/auth/appareil/empreinte', {
    id: 'cle-test', cle: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), alg: -7, clientDataJSON: client('webauthn.create', 'autre-defi'),
  })).statut, 400, 'mauvais défi refusé');
  const defi2 = (await ok('emp', 'POST', '/auth/appareil/empreinte/defi')).defi;
  assert.notEqual(defi2, defi);
  await ok('emp', 'POST', '/auth/appareil/empreinte', {
    id: 'cle-test', cle: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), alg: -7, clientDataJSON: client('webauthn.create', defi2),
  });
  const preuve = (defiEnCours: string, cle = privateKey) => {
    const donnees = Buffer.concat([createHash('sha256').update(rpId).digest(), Buffer.from([0x05, 0, 0, 0, 1])]);
    const cd = client('webauthn.get', defiEnCours);
    const signature = sign('sha256', Buffer.concat([donnees, createHash('sha256').update(Buffer.from(cd, 'base64url')).digest()]), cle);
    return { clientDataJSON: cd, authenticatorData: donnees.toString('base64url'), signature: signature.toString('base64url') };
  };
  const ie = (await infos(e.appareil)).corps;
  assert.equal(ie.empreinte, true);
  const faux = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  assert.match((await ouvrir({ appareil: e.appareil, empreinte: preuve(ie.defi, faux) })).corps.message, /Empreinte non reconnue/, 'autre clé refusée');
  const bonne = preuve((await infos(e.appareil)).corps.defi);
  assert.ok((await ok(null, 'POST', '/auth/deverrouiller', { appareil: e.appareil, empreinte: bonne })).jeton);
  assert.equal((await ouvrir({ appareil: e.appareil, empreinte: bonne })).statut, 401, 'une preuve ne sert qu’une fois');

  // Plus de 60 jours sans venir : SMS obligatoire
  await bd.query("UPDATE appareil SET utilise_le = now() - interval '61 days' WHERE utilisateur = $1", [ids.agent]);
  assert.equal((await infos(e.appareil)).statut, 404);
  assert.equal((await ouvrir({ appareil: e.appareil, empreinte: bonne })).corps.smsRequis, true);

  // Le gestionnaire : mot de passe en plus du code (changé plus haut par un autre test)
  const MDP = 'un autre mot de passe';
  await bd.query("DELETE FROM code_sms WHERE utilisateur = (SELECT id FROM utilisateur WHERE role = 'gestionnaire')");
  await ok(null, 'POST', '/auth/connexion', { telephone: '90000000', motDePasse: MDP });
  const codeG = /\d{6}/.exec(sms.findLast((x) => x.tel === '+22890000000' && x.message.includes('code de connexion'))!.message)![0];
  const g = await ok(null, 'POST', '/auth/connexion', { telephone: '90000000', motDePasse: MDP, code: codeG, nomAppareil: ANDROID });
  jetons.g2 = g.jeton;
  await ok('g2', 'POST', '/auth/appareil/code', { code: '470915' });
  assert.equal((await infos(g.appareil)).corps.motDePasse, true);
  const sansMdp = await ouvrir({ appareil: g.appareil, code: '470915' });
  assert.equal(sansMdp.statut, 401, 'il manque le mot de passe');
  assert.equal(sansMdp.corps.message, 'Mot de passe incorrect. Encore 4 essais avant le blocage.');
  const rouvert = await ok(null, 'POST', '/auth/deverrouiller', { appareil: g.appareil, code: '470915', motDePasse: MDP });
  assert.ok(rouvert.jeton);
  // Une seule session par appareil : l'ancienne est fermée
  assert.equal((await appeler('g2', 'GET', '/auth/moi')).statut, 401);
  jetons.g2 = rouvert.jeton;

  // Se déconnecter garde le téléphone : la fois suivante, le code suffit (avec le mot de passe)
  await ok('g2', 'POST', '/auth/deconnexion');
  assert.equal((await infos(g.appareil)).corps.code, true);
  jetons.g2 = (await ok(null, 'POST', '/auth/deverrouiller', { appareil: g.appareil, code: '470915', motDePasse: MDP })).jeton;
  // « Oublier ce téléphone » : il faudra un code SMS
  await ok('g2', 'POST', '/auth/deconnexion', { oublier: true });
  assert.equal((await infos(g.appareil)).statut, 404);

  // Téléphone perdu : le gestionnaire retire tous les appareils de l'investisseur
  const t = await parSms('tel4', '90000002');
  await ok('tel4', 'POST', '/auth/appareil/code', { code: '80462' });
  await ok('patron', 'POST', `/utilisateurs/${ids.inv2}/appareils/retirer`);
  assert.equal((await infos(t.appareil)).statut, 404);
  assert.equal((await appeler('tel4', 'GET', '/auth/moi')).statut, 401, 'ses sessions sont fermées');
});

test('import Excel : on vérifie sans rien garder, puis tout passe d’un coup, sans pénalité sur le passé', async () => {
  const { default: ecrire } = await import('write-excel-file/node');
  const { default: lire } = await import('read-excel-file/node');
  aller('2028-03-04T10:00');

  // Le modèle se télécharge et contient ses feuilles
  const r = await fetch(`${base}/import/modele`, { headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.equal(r.status, 200);
  const feuilles = (await lire(Buffer.from(await r.arrayBuffer()))).map((f) => f.sheet);
  assert.deepEqual(feuilles, ['À lire', 'Investisseurs', 'Motos', 'Conducteurs', 'Contrats']);

  // L'exemple rempli passe la vérification tel quel, sans rien garder
  const ex = await fetch(`${base}/import/modele?exemple=oui`, { headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.equal(ex.status, 200);
  const fex = new FormData();
  fex.set('fichier', new Blob([new Uint8Array(await ex.arrayBuffer())]), 'exemple.xlsx');
  const vex = await ok('patron', 'POST', '/import/verifier', fex);
  assert.deepEqual(vex.erreurs, []);
  assert.deepEqual([vex.resume.investisseurs, vex.resume.motos, vex.resume.conducteurs, vex.resume.contrats.length], [2, 3, 3, 3]);
  assert.equal((await bd.query("SELECT count(*)::int n FROM moto WHERE plaque LIKE '%-EX'")).rows[0].n, 0);

  const classeur = (contratsPlaque: string, mode = 'YAS', paye: number | string = 250_000) => ecrire([
    { sheet: 'Investisseurs', data: [
      ['Nom et prénoms', 'Téléphone', 'Date de naissance', 'Adresse', 'Type de pièce', 'Numéro de pièce', 'Pièce valable jusqu’au', 'Reçoit son argent par', 'Numéro YAS', 'Déjà reversé (FCFA)'],
      ['Afi Reprise', 96000001, { value: new Date(Date.UTC(1975, 5, 1)), type: Date, format: 'dd/mm/yyyy' }, 'Tokoin, Lomé', 'CNI', 'CNI-REP', '31/12/2035', mode, '96 00 00 01', 200_000],
    ] },
    { sheet: 'Motos', data: [
      ['Plaque', 'Numéro de châssis', 'Marque', 'Modèle', 'Date d’achat', 'Téléphone de l’investisseur'],
      ['tg-rep1', 'CH-REP1', 'Haojue', 'Cargo', '20/11/2027', 96000001],
    ] },
    { sheet: 'Conducteurs', data: [
      ['Nom et prénoms', 'Téléphone'],
      ['Kodjo Reprise', 96000002],
    ] },
    { sheet: 'Contrats', data: [
      ['Plaque', 'Téléphone du conducteur', 'Début du contrat', 'Première échéance', 'Déjà payé par le conducteur (FCFA)'],
      [contratsPlaque, 96000002, '01/12/2027', '04/12/2027', paye],
    ] },
  ] as never, { dateFormat: 'dd/mm/yyyy' } as never).toBuffer();
  const envoi = async (chemin: string, contenu: Buffer) => {
    const f = new FormData();
    f.set('fichier', new Blob([new Uint8Array(contenu)]), 'reprise.xlsx');
    return ok('patron', 'POST', chemin, f);
  };
  const compter = async () => (await bd.query("SELECT count(*)::int n FROM utilisateur WHERE telephone IN ('+22896000001', '+22896000002')")).rows[0].n;

  // Des erreurs : chaque ligne fautive est nommée, rien n'est enregistré
  const mauvais = await envoi('/import/verifier', await classeur('TG-INCONNUE', 'Western', 'beaucoup'));
  assert.equal(mauvais.resume, null);
  assert.deepEqual(mauvais.erreurs.map((e: { feuille: string; ligne: number; colonne: string }) => [e.feuille, e.ligne, e.colonne]),
    [['Investisseurs', 2, 'Reçoit son argent par'], ['Contrats', 2, 'Déjà payé par le conducteur (FCFA)']]);
  assert.match(mauvais.erreurs[1].message, /^Tapez un montant en chiffres/);
  assert.equal(await compter(), 0);

  // Vérification : le résultat est calculé, puis tout est annulé
  const essai = await envoi('/import/verifier', await classeur('TG-REP1'));
  assert.deepEqual(essai.erreurs, []);
  const [c] = essai.resume.contrats;
  // 13 semaines closes, 10 payées : 3 en retard, aucune pénalité sur le passé
  assert.deepEqual([c.plaque, c.semainesPayees, c.retard, c.resteAPayer], ['TG-REP1', 10, 75_000, 2_250_000]);
  assert.deepEqual(essai.resume.comptes, [{ nom: 'Afi Reprise', motos: 1, acquis: 225_000, reverse: 200_000, aReverser: 25_000 }]);
  assert.equal(await compter(), 0, 'la vérification ne garde rien');

  // Import réel
  const fait = await envoi('/import/confirmer', await classeur('TG-REP1'));
  assert.equal(fait.fait, true);
  assert.equal(await compter(), 2);
  const { rows: [m] } = await bd.query("SELECT id FROM moto WHERE plaque = 'TG-REP1'");
  const fiche = await ok('patron', 'GET', `/motos/${m.id}`);
  assert.equal(fiche.contrats[0].penalitesDues, 0);
  assert.equal(fiche.contrats[0].paiements[0].mode, 'reprise');
  const { rows: [rev] } = await bd.query("SELECT mode, preuve, statut FROM reversement WHERE mode = 'reprise'");
  assert.deepEqual(rev, { mode: 'reprise', preuve: null, statut: 'recu' });
  assert.equal((await bd.query("SELECT count(*)::int n FROM journal WHERE action = 'import_excel'")).rows[0].n, 1);

  // Le même fichier une deuxième fois : refusé, les numéros existent déjà
  const deux = await envoi('/import/verifier', await classeur('TG-REP1'));
  assert.ok(deux.erreurs.some((e: { message: string }) => e.message.includes('déjà un compte')));
});

test('boîtier GPS : IMEI et puce se posent, se changent et se retirent, un boîtier par moto', async () => {
  const { rows: [m1] } = await bd.query("SELECT id FROM moto WHERE plaque = 'TG-REP1'");
  const { rows: [m2] } = await bd.query("SELECT id FROM moto WHERE plaque <> 'TG-REP1' ORDER BY plaque LIMIT 1");
  await ok('patron', 'PATCH', `/motos/${m1.id}/boitier`, { gpsImei: '8612 3456 7890 123', gpsPuce: '97 11 22 33' });
  let fiche = await ok('patron', 'GET', `/motos/${m1.id}`);
  assert.deepEqual([fiche.gpsImei, fiche.gpsPuce], ['861234567890123', '+22897112233']);

  // Un IMEI avec des lettres, ou trop court : refusé
  const mauvais = await appeler('patron', 'PATCH', `/motos/${m1.id}/boitier`, { gpsImei: '86123ABC' });
  assert.equal(mauvais.statut, 400);
  assert.match(JSON.stringify(mauvais.corps), /15 chiffres/);

  // Le même boîtier ou la même puce sur une autre moto : refusé
  const imeiPris = await appeler('patron', 'PATCH', `/motos/${m2.id}/boitier`, { gpsImei: '861234567890123' });
  assert.equal(imeiPris.statut, 409);
  assert.match(JSON.stringify(imeiPris.corps), /déjà sur une autre moto/);
  assert.equal((await appeler('patron', 'PATCH', `/motos/${m2.id}/boitier`, { gpsPuce: '+22897112233' })).statut, 409);

  // Seul le gestionnaire le change, et c'est noté au journal avec l'ancien et le nouveau
  assert.equal((await appeler('agent', 'PATCH', `/motos/${m1.id}/boitier`, { gpsImei: '861234567890124' })).statut, 403);
  const { rows: [j] } = await bd.query("SELECT details FROM journal WHERE action = 'boitier_gps_change' AND moto = $1", [m1.id]);
  assert.deepEqual(j.details.apres, { imei: '861234567890123', puce: '+22897112233' });

  // Rien d'envoyé : la moto n'a plus de boîtier, et ses numéros redeviennent libres
  await ok('patron', 'PATCH', `/motos/${m1.id}/boitier`, {});
  fiche = await ok('patron', 'GET', `/motos/${m1.id}`);
  assert.deepEqual([fiche.gpsImei, fiche.gpsPuce], [null, null]);
  await ok('patron', 'PATCH', `/motos/${m2.id}/boitier`, { gpsImei: '861234567890123' });
  await ok('patron', 'PATCH', `/motos/${m2.id}/boitier`, {});
});

test('exports Excel : chaque liste se télécharge, avec la période choisie', async () => {
  const { default: lire } = await import('read-excel-file/node');
  const telecharger = async (chemin: string, qui = 'patron') => {
    const r = await fetch(`${base}${chemin}`, { headers: { authorization: `Bearer ${jetons[qui as 'patron']}` } });
    return { r, feuilles: r.status === 200 ? await lire(Buffer.from(await r.arrayBuffer())) : [] };
  };
  for (const sujet of ['paiements', 'reversements', 'commissions', 'retards', 'investisseurs', 'motos']) {
    const { r, feuilles } = await telecharger(`/exports/${sujet}`);
    assert.equal(r.status, 200, sujet);
    assert.match(r.headers.get('content-disposition') ?? '', /filename\*=UTF-8''Fleetiq%20Africa/);
    // Titre, info, ligne vide, puis les titres de colonnes
    assert.ok(feuilles[0]!.data.length >= 5, sujet);
  }

  // Le paiement repris de l'import est dans sa période, et plus après
  const dedans = (await telecharger('/exports/paiements?du=2027-12-01&au=2027-12-01')).feuilles[0]!.data;
  const ligne = dedans.find((l) => l[1] === 'TG-REP1')!;
  assert.deepEqual([ligne[5], ligne[7]], ['Avant l’application', 250_000]);
  assert.equal(dedans.at(-1)![0], 'Total');
  const dehors = (await telecharger('/exports/paiements?du=2027-12-02&au=2027-12-02')).feuilles[0]!.data;
  assert.equal(dehors.find((l) => l[1] === 'TG-REP1'), undefined);

  // Les commissions par moto donnent la part de l'investisseur repris : 225 000 F
  const parMoto = (await telecharger('/exports/commissions')).feuilles.find((f) => f.sheet === 'Par moto')!.data;
  assert.equal(parMoto.find((l) => l[0] === 'TG-REP1')![3], 225_000);

  assert.equal((await telecharger('/exports/inconnu')).r.status, 404);
  assert.equal((await telecharger('/exports/paiements?du=hier')).r.status, 400);

  // Le journal se filtre par moto : les listes de choix la proposent
  const choix = await ok('patron', 'GET', '/journal/choix');
  const moto = choix.motos.find((m: { nom: string }) => m.nom === 'TG-REP1');
  assert.ok(moto && choix.auteurs.length > 0);
  const lignes = await ok('patron', 'GET', `/journal?moto=${moto.id}`);
  assert.ok(lignes.length > 0 && lignes.every((l: { plaque: string }) => l.plaque === 'TG-REP1'));
});

test('relance par SMS : le message donne la somme due, et un seul SMS par jour', async () => {
  const { rows: [m] } = await bd.query("SELECT id FROM moto WHERE plaque = 'TG-REP1'");
  const avant = (await ok('patron', 'GET', '/retards')).find((r: { plaque: string }) => r.plaque === 'TG-REP1');
  assert.equal(avant.dernierSms, null);
  assert.match(avant.messageRelance, /TG-REP1 est en retard\. Montant à régler : 75 000 F \(3 semaines impayées\)/);

  const { message } = await ok('patron', 'POST', `/motos/${m.id}/relance-sms`);
  assert.equal(message, avant.messageRelance);
  const { rows: [n] } = await bd.query("SELECT sms, sms_envoye_le FROM notification WHERE cle LIKE 'relance:%'");
  assert.equal(n.sms, true);
  assert.ok(n.sms_envoye_le, 'le SMS part tout de suite');

  // Deuxième clic le même jour : refusé
  const r = await fetch(`${base}/motos/${m.id}/relance-sms`, { method: 'POST', headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.equal(r.status, 409);
  const apres = (await ok('patron', 'GET', '/retards')).find((x: { plaque: string }) => x.plaque === 'TG-REP1');
  assert.ok(apres.dernierSms && apres.derniereRelance);
  assert.equal((await bd.query("SELECT count(*)::int n FROM journal WHERE action = 'relance_sms'")).rows[0].n, 1);

  // Le détail à reverser nomme le conducteur qui a payé
  const compte = (await ok('patron', 'GET', '/a-reverser')).find((i: { nom: string }) => i.nom === 'Afi Reprise');
  assert.ok(compte.detail.length > 0 && compte.detail.every((d: { conducteur: { nom: string } }) => d.conducteur.nom === 'Kodjo Reprise'));
});

test('recherche rapide et compteurs du menu', async () => {
  const { rows: [m] } = await bd.query("SELECT id FROM moto WHERE plaque = 'TG-REP1'");
  const chercher = (q: string) => ok('patron', 'GET', `/recherche?q=${encodeURIComponent(q)}`);
  // Plaque sans tiret ni majuscules
  assert.deepEqual((await chercher('tgrep1')).map((r: { titre: string; lien: string }) => [r.titre, r.lien]), [['TG-REP1', `/motos/${m.id}`]]);
  // Nom sans accent, et le conducteur mène à sa fiche
  const kodjo = (await chercher('kodjo rep')).find((r: { type: string }) => r.type === 'conducteur');
  const { rows: [kodjoId] } = await bd.query("SELECT id FROM utilisateur WHERE telephone = '+22896000002'");
  assert.equal(kodjo.lien, `/conducteurs/${kodjoId.id}`);
  // Sa fiche montre sa moto et ses paiements
  const fiche = await ok('patron', 'GET', `/conducteurs/${kodjoId.id}`);
  assert.deepEqual([fiche.nom, fiche.contrats[0].plaque, fiche.contrats[0].statut], ['Kodjo Reprise', 'TG-REP1', 'actif']);
  assert.equal(fiche.paiements[0].mode, 'reprise');
  // Quelques chiffres du téléphone, avec un espace
  assert.ok((await chercher('96 000 001')).some((r: { titre: string; type: string }) => r.titre === 'Afi Reprise' && r.type === 'investisseur'));
  // Une seule lettre : les noms dont un mot commence par elle, sans les motos
  const une = await chercher('r');
  assert.ok(une.some((r: { titre: string }) => r.titre === 'Afi Reprise'), '« r » trouve Reprise');
  assert.ok(une.every((r: { type: string; titre: string }) => r.type !== 'moto' && /(^|[^a-z])r/i.test(r.titre)));
  const r = await fetch(`${base}/recherche?q=`, { headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.equal(r.status, 400, 'vide refusé');
  const c = await ok('patron', 'GET', '/compteurs');
  assert.ok(c.retards >= 1 && c.aReverser >= 1);
});

test('modèles de messages : le gestionnaire réécrit un SMS, les erreurs sont refusées', async () => {
  const liste = await ok('patron', 'GET', '/modeles-messages');
  const relance = liste.find((m: { cle: string }) => m.cle === 'relance');
  assert.equal(relance.texte, relance.defaut);
  assert.equal(relance.modifie, null);
  assert.equal((await appeler('agent', 'GET', '/modeles-messages')).statut, 403);

  // Mot inconnu, variable obligatoire retirée, accolade seule : refusés
  for (const texte of ['Bonjour {prenom}, payez {montant}.', 'Bonjour {nom}, merci de payer vite.', 'Bonjour {nom}, payez {montant} {.']) {
    assert.equal((await appeler('patron', 'PUT', '/modeles-messages/relance', { texte })).statut, 400, texte);
  }
  assert.equal((await appeler('patron', 'PUT', '/modeles-messages/inconnu', { texte: 'Bonjour {nom}.' })).statut, 404);

  // L'apostrophe courbe devient droite, le texte sert tout de suite à l'aperçu des retards
  await ok('patron', 'PUT', '/modeles-messages/relance', { texte: 'Bonjour {nom}, la moto {plaque} doit {montant} ({detail}). Merci d’appeler.' });
  const r = (await ok('patron', 'GET', '/retards')).find((x: { plaque: string }) => x.plaque === 'TG-REP1');
  assert.equal(r.messageRelance, "Bonjour Kodjo Reprise, la moto TG-REP1 doit 75 000 F (3 semaines impayées). Merci d'appeler.");
  const apres = (await ok('patron', 'GET', '/modeles-messages')).find((m: { cle: string }) => m.cle === 'relance');
  assert.ok(apres.modifie?.par);
  assert.equal((await bd.query("SELECT count(*)::int n FROM journal WHERE action = 'modele_message_modifie'")).rows[0].n, 1);

  // Retour au texte de départ
  await ok('patron', 'DELETE', '/modeles-messages/relance');
  const retabli = (await ok('patron', 'GET', '/retards')).find((x: { plaque: string }) => x.plaque === 'TG-REP1');
  assert.match(retabli.messageRelance, /^Fleetiq Africa : bonjour Kodjo Reprise/);
  assert.equal((await bd.query("SELECT count(*)::int n FROM journal WHERE action = 'modele_message_modifie'")).rows[0].n, 2);
});

test('relevés du mois : annoncés le 1er, une seule fois, renvoyables par le gestionnaire', async () => {
  const taches = app.get(Taches);
  const compter = async () => (await bd.query("SELECT count(*)::int n FROM notification WHERE cle LIKE $1", [`releve:${ids.inv1}:2028-03%`])).rows[0].n;

  // Après la première semaine du mois, on ne rattrape plus
  aller('2028-04-09T08:00');
  await taches.envoyerReleves();
  assert.equal(await compter(), 0);

  aller('2028-04-01T08:00');
  await taches.envoyerReleves();
  await taches.envoyerReleves();
  assert.equal(await compter(), 1, 'un seul relevé, même si la tâche passe deux fois');
  const { rows: [n] } = await bd.query('SELECT titre, message, sms FROM notification WHERE cle = $1', [`releve:${ids.inv1}:2028-03`]);
  assert.equal(n.titre, 'Relevé de mars 2028');
  assert.equal(n.sms, true);
  assert.match(n.message, /^Fleetiq Africa : relevé de mars 2028\. Votre part : .+ F\. Reversé : .+ F\. Reste à recevoir : .+ F\./);

  // Le gestionnaire voit la date d'envoi, télécharge le PDF et peut renvoyer
  const liste = await ok('patron', 'GET', `/investisseurs/${ids.inv1}/releves`);
  assert.ok(liste.mois.find((m: { periode: string }) => m.periode === '2028-03').envoyeLe);
  const pdf = await fetch(`${base}/investisseurs/${ids.inv1}/releves/2028-03`, { headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal((await appeler('agent', 'GET', `/investisseurs/${ids.inv1}/releves`)).statut, 403);

  assert.equal((await appeler('patron', 'POST', `/investisseurs/${ids.inv1}/releves/2028-03/envoyer`)).statut, 409, 'trop tôt après l’envoi');
  await bd.query("UPDATE notification SET cree_le = cree_le - interval '11 minutes' WHERE cle LIKE 'releve:%'");
  const { message } = await ok('patron', 'POST', `/investisseurs/${ids.inv1}/releves/2028-03/envoyer`);
  assert.match(message, /relevé de mars 2028/);
  assert.equal(await compter(), 2);
  assert.equal((await appeler('patron', 'POST', `/investisseurs/${ids.inv1}/releves/2030-01/envoyer`)).statut, 404);
  assert.equal((await bd.query("SELECT count(*)::int n FROM journal WHERE action = 'releve_envoye' AND investisseur = $1", [ids.inv1])).rows[0].n, 2);
});

test('papiers, accidents et entretien : historique, alertes, amendes, rentabilité et exports', async () => {
  aller('2028-05-10T08:00');
  ids.suivi = (await ok('patron', 'POST', '/conducteurs', { nom: 'Kodjo Suivi', telephone: '91000077' })).id;
  await connecter('suivi', '91000077');
  const moto = (await ok('patron', 'POST', '/motos', {
    plaque: 'TG-SUIVI', chassis: 'CH-SUIVI', marque: 'Haojue', modele: 'Cargo', dateAchat: '2028-05-01', investisseur: ids.inv1,
  })).id;
  ids.motoSuivi = moto;
  await ok('patron', 'POST', '/contrats', { moto, conducteur: ids.suivi, premiereEcheance: '2028-05-13' });

  // Papiers : une assurance qui expire bientôt, une carte grise avec son PDF
  await ok('patron', 'POST', `/motos/${moto}/papiers`, { type: 'assurance', numero: 'POL-1', organisme: 'NSIA', debut: '2027-06-01', fin: '2028-05-25', montant: 60_000 });
  await ok('patron', 'POST', `/motos/${moto}/papiers`, unFichier('fichier', new TextEncoder().encode('%PDF-1.4 carte grise'), { type: 'carte_grise', numero: 'CG-1' }));
  assert.equal((await appeler('patron', 'POST', `/motos/${moto}/papiers`, { type: 'autre' })).statut, 400, 'une autre pièce a besoin d’un nom');
  assert.equal((await appeler('patron', 'POST', `/motos/${moto}/papiers`, { type: 'vignette', debut: '2028-05-01', fin: '2028-04-01' })).statut, 400);
  assert.equal((await appeler('inv1', 'POST', `/motos/${moto}/papiers`, { type: 'vignette' })).statut, 403);

  // Incidents : le conducteur du jour est retrouvé ; une amende reste à sa charge
  await ok('patron', 'POST', `/motos/${moto}/incidents`, { type: 'accident', date: '2028-05-10', description: 'Choc au carrefour', montant: 15_000 });
  await ok('patron', 'POST', `/motos/${moto}/incidents`, { type: 'infraction', date: '2028-05-10', description: 'Feu rouge', montant: 25_000, charge: 'conducteur' });
  assert.equal((await appeler('patron', 'POST', `/motos/${moto}/incidents`, { type: 'panne', date: '2028-06-01', description: 'Demain' })).statut, 400);
  assert.equal((await appeler('patron', 'POST', `/motos/${moto}/incidents`, { type: 'infraction', date: '2028-05-10', description: 'Sans montant', charge: 'conducteur' })).statut, 400);
  assert.equal((await appeler('patron', 'POST', `/motos/${moto}/incidents`, { type: 'infraction', date: '2028-04-01', description: 'Avant le contrat', montant: 1000, charge: 'conducteur' })).statut, 400, 'personne n’avait la moto');

  // Entretien, prochain passage dans 4 jours
  await ok('patron', 'POST', `/motos/${moto}/entretiens`, { type: 'vidange', date: '2028-05-09', kilometrage: '12000', prestataire: 'Garage Bè', montant: 8_000, prochain: '2028-05-14' });
  assert.equal((await appeler('patron', 'POST', `/motos/${moto}/entretiens`, { type: 'vidange', date: '2028-05-09', prochain: '2028-05-01' })).statut, 400);

  const fiche = await ok('patron', 'GET', `/motos/${moto}`);
  assert.equal(fiche.papiers.length, 2);
  assert.deepEqual(fiche.incidents.map((i: { conducteur: string }) => i.conducteur), ['Kodjo Suivi', 'Kodjo Suivi']);
  assert.equal(fiche.entretiens[0].kilometrage, 12_000);
  assert.deepEqual(
    [fiche.rentabilite.papiers, fiche.rentabilite.entretien, fiche.rentabilite.incidents, fiche.rentabilite.aRecuperer],
    [60_000, 8_000, 15_000, 25_000]);
  assert.equal(fiche.rentabilite.resultat, fiche.rentabilite.commission - fiche.rentabilite.fraisOperateur - 83_000);

  // Accueil : l'assurance et l'entretien à prévoir ; une seule notification par étape, même si la tâche repasse
  const t = await ok('patron', 'GET', '/tableau');
  const miennes = t.echeances.filter((e: { plaque: string }) => e.plaque === 'TG-SUIVI').map((e: { quoi: string; passe: boolean }) => [e.quoi, e.passe]);
  assert.deepEqual(miennes, [['Entretien', false], ['Assurance', false]]);
  assert.equal(t.prevision.semaines.length, 12);
  assert.ok(t.prevision.quatre.attendu > 0);
  const taches = app.get(Taches);
  const alertes = async () => (await bd.query(
    "SELECT titre, message FROM notification WHERE cle LIKE 'echeance:%' AND message LIKE '%TG-SUIVI%' ORDER BY titre")).rows;
  await taches.alerterEcheances();
  await taches.alerterEcheances();
  assert.deepEqual((await alertes()).map((n) => n.titre), ['Assurance à renouveler', 'Entretien à prévoir']);
  aller('2028-05-26T08:00');
  await taches.alerterEcheances();
  const apres = await alertes();
  assert.equal(apres.length, 4, 'puis une fois quand c’est dépassé');
  assert.ok(apres.some((n) => /TG-SUIVI : Assurance n’est plus valable depuis le 25\/05\/2028/.test(n.message)));

  // Fiche conducteur : ses incidents, l'amende à rembourser, et le repère de fiabilité
  let c = await ok('patron', 'GET', `/conducteurs/${ids.suivi}`);
  assert.equal(c.incidents.length, 2);
  // Il n’a payé aucune de ses deux semaines : à risque, avec toutes les raisons
  assert.equal(c.fiabilite.niveau, 'risque');
  assert.deepEqual(c.fiabilite.raisons, ['2 semaines de retard', '2 pénalités en 12 semaines', '2 accidents ou infractions en 6 mois', 'Une amende à rembourser']);
  const amende = c.incidents.find((i: { aRembourser: boolean }) => i.aRembourser);
  await ok('patron', 'POST', `/incidents/${amende.id}/rembourse`);
  assert.equal((await appeler('patron', 'POST', `/incidents/${amende.id}/rembourse`)).statut, 404, 'une seule fois');
  c = await ok('patron', 'GET', `/conducteurs/${ids.suivi}`);
  assert.ok(c.incidents.find((i: { id: string }) => i.id === amende.id).rembourseLe);
  assert.ok(!c.fiabilite.raisons.includes('Une amende à rembourser'));
  const liste = await ok('patron', 'GET', '/conducteurs');
  assert.equal(liste.find((x: { id: string }) => x.id === ids.suivi).fiabilite.niveau, 'risque');
  assert.equal(liste.find((x: { id: string }) => x.id === ids.agent), undefined);

  // Le conducteur a les papiers de sa moto sur son téléphone ; un autre conducteur ne peut pas les ouvrir
  const accueil = await ok('suivi', 'GET', '/conducteur/accueil');
  assert.deepEqual(accueil.papiers.map((p: { type: string }) => p.type), ['assurance', 'carte_grise']);
  const carte = accueil.papiers.find((p: { type: string }) => p.type === 'carte_grise');
  assert.equal(carte.pdf, true);
  assert.equal((await appeler('suivi', 'GET', `/fichiers/${carte.fichier}`)).statut, 200);
  assert.equal((await appeler('cond1', 'GET', `/fichiers/${carte.fichier}`)).statut, 404);

  // L'investisseur voit les papiers et l'entretien de ses motos, pas ceux des autres
  const vue = await ok('inv1', 'GET', `/investisseur/motos/${moto}`);
  assert.equal(vue.papiers.length, 2);
  assert.equal(vue.entretiens.length, 1);
  assert.equal((await appeler('inv1', 'GET', `/fichiers/${carte.fichier}`)).statut, 200);
  assert.equal((await appeler('inv1', 'GET', `/investisseur/motos/${ids.moto2}`)).statut, 404, 'pas la moto d’un autre');

  // Exports Excel
  const { default: lire } = await import('read-excel-file/node');
  for (const sujet of ['papiers', 'incidents', 'entretiens', 'rentabilite']) {
    const r = await fetch(`${base}/exports/${sujet}`, { headers: { authorization: `Bearer ${jetons.patron}` } });
    assert.equal(r.status, 200, sujet);
    const [feuille] = await lire(Buffer.from(await r.arrayBuffer()));
    assert.ok(feuille!.data.some((l) => l.includes('TG-SUIVI')), sujet);
  }
  const r = await fetch(`${base}/exports/incidents?du=2028-05-11`, { headers: { authorization: `Bearer ${jetons.patron}` } });
  assert.ok(!(await lire(Buffer.from(await r.arrayBuffer())))[0]!.data.some((l) => l.includes('TG-SUIVI')), 'hors de la période');
});

test('signalement : le conducteur envoie un problème, le gestionnaire le valide ou le rejette', async () => {
  aller('2028-05-27T09:00');
  const avant = (await ok('patron', 'GET', `/motos/${ids.motoSuivi}`)).incidents.length;
  await ok('suivi', 'POST', '/conducteur/signalements', unFichier('fichier', JPEG, { type: 'panne', description: 'Le moteur cale en montée', lieu: 'Agoè' }));
  // Touché deux fois : un seul signalement
  await ok('suivi', 'POST', '/conducteur/signalements', unFichier('fichier', JPEG, { type: 'panne', description: 'Le moteur cale en montée', lieu: 'Agoè' }));
  await ok('suivi', 'POST', '/conducteur/signalements', { type: 'accident', description: 'Rétroviseur cassé' });
  assert.equal((await appeler('suivi', 'POST', '/conducteur/signalements', { type: 'panne', description: 'x', date: '2028-06-01' })).statut, 400);
  assert.equal((await appeler('patron', 'POST', '/conducteur/signalements', { type: 'panne', description: 'x' })).statut, 403);
  // Un conducteur qui n’a plus de moto (la sienne lui est cédée) ne peut rien signaler
  assert.equal((await appeler('cond1', 'POST', '/conducteur/signalements', { type: 'panne', description: 'x' })).statut, 409);

  const miens = await ok('suivi', 'GET', '/conducteur/signalements');
  assert.equal(miens.length, 2);
  const panne = miens.find((x: { type: string }) => x.type === 'panne');
  assert.equal((await appeler('suivi', 'GET', `/fichiers/${panne.fichier}`)).statut, 200);
  assert.equal((await bd.query("SELECT count(*)::int n FROM notification WHERE cle = $1", [`signalement:${panne.id}`])).rows[0].n, 1);

  const t = await ok('patron', 'GET', '/tableau');
  assert.equal(t.signalements.filter((x: { plaque: string }) => x.plaque === 'TG-SUIVI').length, 2);
  assert.equal((await ok('patron', 'GET', `/motos/${ids.motoSuivi}`)).signalements.length, 2);

  // Validé : il devient un incident, avec sa photo ; le conducteur est prévenu
  await ok('patron', 'POST', `/signalements/${panne.id}/valider`, { montant: 5_000, charge: 'conducteur' });
  assert.equal((await appeler('patron', 'POST', `/signalements/${panne.id}/valider`, {})).statut, 409);
  const fiche = await ok('patron', 'GET', `/motos/${ids.motoSuivi}`);
  assert.equal(fiche.incidents.length, avant + 1);
  const nouveau = fiche.incidents[0];
  assert.deepEqual([nouveau.type, nouveau.montant, nouveau.aRembourser, nouveau.fichier], ['panne', 5_000, true, panne.fichier]);
  assert.equal(fiche.signalements.length, 1);

  // Rejeté avec un motif
  const autre = miens.find((x: { type: string }) => x.type === 'accident');
  assert.equal((await appeler('patron', 'POST', `/signalements/${autre.id}/rejeter`, {})).statut, 400);
  await ok('patron', 'POST', `/signalements/${autre.id}/rejeter`, { motif: 'Déjà réparé par le garage' });
  const apres = await ok('suivi', 'GET', '/conducteur/signalements');
  assert.deepEqual(apres.map((x: { statut: string }) => x.statut).sort(), ['rejete', 'valide']);
  assert.equal(apres.find((x: { id: string }) => x.id === autre.id).motif, 'Déjà réparé par le garage');
  const notes = (await bd.query('SELECT titre FROM notification WHERE utilisateur = $1 ORDER BY id', [ids.suivi])).rows.map((n) => n.titre);
  assert.ok(notes.includes('Signalement pris en compte') && notes.includes('Signalement non retenu'));
  assert.equal((await ok('patron', 'GET', '/tableau')).signalements.filter((x: { plaque: string }) => x.plaque === 'TG-SUIVI').length, 0);
});

test('fin de contrat : proposition de réinvestir, réponse de l’investisseur, nouvelle moto', async () => {
  aller('2028-04-03T10:00');
  ids.cond9 = (await ok('patron', 'POST', '/conducteurs', { nom: 'Conducteur Solde', telephone: '91000009' })).id;
  const moto = (await ok('patron', 'POST', '/motos', {
    plaque: 'TG-SOLDE', chassis: 'CH-SOLDE', marque: 'Haojue', modele: 'Cargo', dateAchat: '2028-03-01', investisseur: ids.inv1,
  })).id;
  const contrat = (await ok('patron', 'POST', '/contrats', { moto, conducteur: ids.cond9, premiereEcheance: '2028-04-08', montantTotal: 20_000, montantHebdo: 10_000 })).id;
  await ok('patron', 'PATCH', `/conducteurs/${ids.cond9}/especes`, { autorisees: true, motif: 'Test' });
  const liste = async () => (await ok('patron', 'GET', '/reinvestissements')).filter((x: { plaque: string }) => x.plaque === 'TG-SOLDE');
  assert.deepEqual(await liste(), []);

  // Tout payé : la proposition attend le gestionnaire
  await ok('agent', 'POST', '/paiements/especes', { id: randomUUID(), contrat, montant: 20_000 });
  const [r] = await liste();
  assert.equal(r.statut, 'a_proposer');
  assert.equal(r.plaque, 'TG-SOLDE');
  assert.ok(r.gain > 0 && r.gain <= 20_000);
  assert.equal((await ok('inv1', 'GET', '/investisseur/reinvestissement')).proposition, null, 'rien tant que le gestionnaire n’a pas proposé');

  const { message } = await ok('patron', 'POST', `/reinvestissements/${r.id}/proposer`);
  assert.match(message, /TG-SOLDE est entièrement payée/);
  assert.ok(sms.some((x) => x.tel === '+22890000001' && x.message === message));
  assert.equal((await appeler('patron', 'POST', `/reinvestissements/${r.id}/proposer`)).statut, 409, 'pas deux fois');

  // L'investisseur dit oui : le gestionnaire est prévenu
  const p = (await ok('inv1', 'GET', '/investisseur/reinvestissement')).proposition;
  assert.equal(p.id, r.id);
  assert.equal((await appeler('inv1', 'POST', `/investisseur/reinvestissement/${randomUUID()}`, { interesse: true })).statut, 404);
  await ok('inv1', 'POST', `/investisseur/reinvestissement/${r.id}`, { interesse: true });
  assert.equal((await appeler('inv1', 'POST', `/investisseur/reinvestissement/${r.id}`, { interesse: false })).statut, 409);
  assert.equal((await liste())[0].statut, 'interesse');
  const { rows: [n] } = await bd.query("SELECT sms FROM notification WHERE titre = 'Réinvestissement : oui'");
  assert.equal(n.sms, true);

  // La nouvelle moto ferme la proposition
  await ok('patron', 'POST', '/motos', {
    plaque: 'TG-NOUV', chassis: 'CH-NOUV', marque: 'Haojue', modele: 'Cargo', dateAchat: '2028-04-03', investisseur: ids.inv1, reinvestissement: r.id,
  });
  assert.deepEqual(await liste(), []);
  const { rows: [fin] } = await bd.query('SELECT statut, nouvelle_moto FROM reinvestissement WHERE id = $1', [r.id]);
  assert.equal(fin.statut, 'nouvelle_moto');
  assert.ok(fin.nouvelle_moto);
});

test('R8 : une somme qui attend trop est signalée au gestionnaire, le délai se règle', async () => {
  assert.equal((await ok('patron', 'GET', '/parametres')).delaiReversement, 7);
  assert.equal((await appeler('patron', 'PUT', '/parametres/delai-reversement', { delaiReversement: 0 })).statut, 400);
  await ok('patron', 'PUT', '/parametres/delai-reversement', { delaiReversement: 10 });
  assert.equal((await ok('patron', 'GET', '/parametres')).delaiReversement, 10);
  const liste = await ok('patron', 'GET', '/a-reverser');
  const attend = liste.find((i: { frequence: string; seuil: number }) => i.frequence === 'semaine');
  assert.equal(attend.seuil, 10);

  // Un lundi : l'alerte part aussi par SMS, une seule fois dans la journée
  const taches = app.get(Taches);
  aller('2028-04-10T09:00');
  await taches.alerterAttente();
  await taches.alerterAttente();
  const { rows } = await bd.query("SELECT message, sms FROM notification WHERE cle = 'attente:2028-04-10'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sms, true);
  assert.match(rows[0].message, /attendent depuis trop longtemps : .+ jours\)/);
  // Un mardi : dans l'application seulement
  aller('2028-04-11T09:00');
  await taches.alerterAttente();
  assert.equal((await bd.query("SELECT sms FROM notification WHERE cle = 'attente:2028-04-11'")).rows[0].sms, false);
});

test('effacement des données : bloqué tant qu’il y a un contrat ou de l’argent en jeu, puis anonyme, l’argent reste', async () => {
  const { rows: [actif] } = await bd.query("SELECT c.conducteur, m.investisseur FROM contrat c JOIN moto m ON m.id = c.moto WHERE c.statut IN ('actif', 'suspendu') LIMIT 1");
  assert.match((await ok('patron', 'GET', `/utilisateurs/${actif.conducteur}/effacement`)).blocage, /contrat est en cours/);
  assert.match((await ok('patron', 'GET', `/utilisateurs/${actif.investisseur}/effacement`)).blocage, /motos sont encore exploitées/);
  assert.equal((await appeler('patron', 'POST', `/utilisateurs/${ids.agent}/effacer`, { confirmation: 'EFFACER' })).statut, 409);

  // La personne demande, le gestionnaire peut refuser en expliquant
  await ok('cond3', 'POST', '/effacement', { motif: 'Je quitte Lomé' });
  assert.equal((await appeler('cond3', 'POST', '/effacement', {})).statut, 409);
  const [d] = (await ok('patron', 'GET', '/effacements')).filter((x: { personne: { id: string } }) => x.personne.id === ids.cond3);
  assert.equal(d.motif, 'Je quitte Lomé');
  await ok('patron', 'POST', `/effacements/${d.id}/refuser`, { reponse: 'Une somme reste à régler.' });
  assert.equal((await ok('cond3', 'GET', '/effacement')).demande.statut, 'refusee');

  // Le conducteur du contrat soldé peut être effacé
  await bd.query("INSERT INTO demande_profil (utilisateur, champ, valeur, ancienne, statut, reponse, traite_le) VALUES ($1, 'adresse', 'Rue 12, Bè', 'Avédji', 'refusee', 'Non', now())", [ids.cond9]);
  assert.equal((await ok('patron', 'GET', `/utilisateurs/${ids.cond9}/effacement`)).blocage, null);
  assert.equal((await appeler('patron', 'POST', `/utilisateurs/${ids.cond9}/effacer`, { confirmation: 'effacer' })).statut, 400);
  const paiementsAvant = (await bd.query('SELECT count(*)::int n FROM paiement p JOIN contrat c ON c.id = p.contrat WHERE c.conducteur = $1', [ids.cond9])).rows[0].n;
  await ok('patron', 'POST', `/utilisateurs/${ids.cond9}/effacer`, { confirmation: 'EFFACER' });

  const { rows: [u] } = await bd.query('SELECT nom, telephone, actif, mot_de_passe FROM utilisateur WHERE id = $1', [ids.cond9]);
  assert.match(u.nom, /^Personne effacée n° \d+$/);
  assert.match(u.telephone, /^\+9990\d{10}$/);
  assert.equal(u.actif, false);
  assert.ok(sms.some((x) => x.tel === '+22891000009' && x.message.includes('ont été effacées')), 'dernier SMS sur l’ancien numéro');
  assert.equal((await bd.query('SELECT count(*)::int n FROM paiement p JOIN contrat c ON c.id = p.contrat WHERE c.conducteur = $1', [ids.cond9])).rows[0].n, paiementsAvant);
  assert.equal((await bd.query('SELECT count(*)::int n FROM notification WHERE utilisateur = $1', [ids.cond9])).rows[0].n, 0);
  const { rows: [dp] } = await bd.query('SELECT valeur, ancienne, reponse FROM demande_profil WHERE utilisateur = $1', [ids.cond9]);
  assert.deepEqual([dp.valeur, dp.ancienne, dp.reponse], ['[effacé]', '[effacé]', 'Non']);
  // La protection des demandes traitées tient toujours
  await assert.rejects(bd.query("UPDATE demande_profil SET valeur = 'autre' WHERE utilisateur = $1", [ids.cond9]), /protégée/);
  assert.equal((await bd.query("SELECT count(*)::int n FROM journal WHERE action = 'donnees_effacees' AND conducteur = $1", [ids.cond9])).rows[0].n, 1);
});

test('recette 15.1 : paiement Flooz confirmé, reçu SMS parti aussitôt, mêmes montants partout', async () => {
  const id = await payerMobile('cond3', 25_000, 'flooz');
  assert.equal((await ok('cond3', 'GET', `/conducteur/paiements/${id}`)).statut, 'reussi');
  // Le reçu part avec la confirmation, sans attendre le passage des tâches
  const { rows: [n] } = await bd.query('SELECT sms_envoye_le FROM notification WHERE cle = $1', [`recu:${id}`]);
  assert.ok(n?.sms_envoye_le, 'reçu SMS envoyé');
  const { rows: [u] } = await bd.query('SELECT telephone FROM utilisateur WHERE id = $1', [ids.cond3]);
  assert.match(sms.at(-1)!.message, /^Reçu 25\s000\sF \(Flooz\)/u);
  assert.equal(sms.at(-1)!.tel, u.telephone);

  // Le conducteur, l'investisseur et le gestionnaire voient le même total payé
  // Les jetons des investisseurs ont expiré avec l'horloge avancée : on ouvre une session neuve
  for (const inv of ['inv1', 'inv2']) {
    jetons[inv] = randomUUID();
    await bd.query('INSERT INTO session (jeton_hash, utilisateur, vu_le) VALUES ($1, $2, $3)', [createHash('sha256').update(jetons[inv]!).digest('hex'), ids[inv], horloge.maintenant()]);
  }
  const a = await ok('cond3', 'GET', '/conducteur/accueil');
  const m = await ok('inv2', 'GET', `/investisseur/motos/${ids.moto2}`);
  const fiche = await ok('patron', 'GET', `/conducteurs/${ids.cond3}`);
  assert.equal(m.totalPaye, (await ok('patron', 'GET', `/conducteurs/${ids.cond2}`)).contrats[0].totalPaye + a.totalPaye);
  assert.equal(fiche.contrats[0].totalPaye, a.totalPaye);
  assert.ok(fiche.paiements.some((p: { id: string; mode: string }) => p.id === id && p.mode === 'flooz'), 'le mode Flooz est gardé');

  // Les reversements affichés tombent juste avec les écritures, chez l'investisseur comme chez le gestionnaire
  const liste = await ok('patron', 'GET', '/investisseurs');
  for (const inv of ['inv1', 'inv2']) {
    const t = await ok(inv, 'GET', '/investisseur/tableau');
    const ligne = liste.find((i: { id: string }) => i.id === ids[inv]);
    const { rows: [r] } = await bd.query("SELECT coalesce(sum(montant), 0)::int AS total FROM reversement WHERE investisseur = $1 AND statut <> 'annule'", [ids[inv]]);
    assert.deepEqual([t.sommesReglees, ligne.reverse], [r.total, r.total], inv);
    assert.equal(t.resteARecevoir, ligne.aReverser, inv);
  }
});

test("notifications push : l'appareil s'abonne, reçoit les avis, et plus rien après la déconnexion", async () => {
  const { cle } = await ok('inv1', 'GET', '/push/cle');
  assert.ok(cle, 'clé publique donnée au navigateur');
  const appareil = (nom: string) => ({ endpoint: `https://push.exemple/${nom}`, keys: { p256dh: 'cle-' + nom, auth: 'auth-' + nom } });
  assert.equal((await appeler('inv1', 'POST', '/push/abonnement', { ...appareil('a'), endpoint: 'http://push.exemple/a' })).statut, 400);
  await ok('inv1', 'POST', '/push/abonnement', appareil('telephone'));
  await ok('inv1', 'POST', '/push/abonnement', appareil('perime'));
  await ok('inv1', 'POST', '/push/essai', { endpoint: appareil('telephone').endpoint });
  assert.deepEqual(pushs.at(-1), { endpoint: 'https://push.exemple/telephone', titre: 'Fleetiq Africa', message: 'Les notifications sont activées sur cet appareil.', lien: '/investisseur/notifications' });
  assert.equal((await appeler('inv2', 'POST', '/push/essai', { endpoint: appareil('telephone').endpoint })).statut, 404, "pas l'appareil d'un autre");

  // Un avis pour l'investisseur part vers ses appareils dès l'action suivante ; l'appareil disparu est oublié
  const avant = pushs.length;
  await bd.query("INSERT INTO notification (utilisateur, titre, message) VALUES ($1, 'Reversement confirmé', 'Vous avez reçu 22 500 F.')", [ids.inv1]);
  await ok('inv1', 'POST', '/push/essai', { endpoint: appareil('telephone').endpoint });
  const partis = pushs.slice(avant).filter((p) => p.titre === 'Reversement confirmé').map((p) => p.endpoint).sort();
  assert.deepEqual(partis, ['https://push.exemple/perime', 'https://push.exemple/telephone']);
  const restants = async () => (await bd.query('SELECT endpoint FROM abonnement_push WHERE utilisateur = $1', [ids.inv1])).rows.map((x) => x.endpoint);
  assert.deepEqual(await restants(), ['https://push.exemple/telephone']);
  // Un avis ne part qu'une fois
  await ok('inv1', 'POST', '/push/essai', { endpoint: appareil('telephone').endpoint });
  assert.equal(pushs.filter((p) => p.titre === 'Reversement confirmé').length, 2);

  // À la déconnexion, l'appareil ne reçoit plus rien
  await ok('inv1', 'POST', '/auth/deconnexion', {});
  assert.deepEqual(await restants(), []);
});
