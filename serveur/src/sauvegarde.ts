// npm run sauvegarder          copie chiffrée de la base et des fichiers
// npm run essai-restauration   vérifie que la dernière copie est utilisable
// npm run restaurer -- dossier remet une copie dans une base vide
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, open, readdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';

const JOURS_GARDES = 30;
const ENTETE = Buffer.from('TRI1');
const NOM = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$/;

function obligatoire(nom: string): string {
  const v = process.env[nom];
  if (!v) throw new Error(`${nom} manque dans .env.admin`);
  return v;
}

const cle = Buffer.from(obligatoire('CLE_SAUVEGARDE'), 'hex');
if (cle.length !== 32) throw new Error('CLE_SAUVEGARDE doit faire 64 caractères hexadécimaux');
const DOSSIER = resolve(process.env.SAUVEGARDES ?? './sauvegardes');
const STOCKAGE = resolve(process.env.STOCKAGE ?? './stockage');
const outil = (nom: string) => (process.env.PG_BIN ? join(process.env.PG_BIN, nom) : nom);

// Le mot de passe passe par l'environnement, pour ne pas apparaître dans la liste des programmes
function connexion(url: string) {
  const u = new URL(url);
  return {
    ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGDATABASE: u.pathname.slice(1),
    PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password),
  };
}

function lancer(commande: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; sortie?: boolean }) {
  const p = spawn(commande, args, { cwd: options.cwd, env: options.env, stdio: ['ignore', options.sortie ? 'pipe' : 'inherit', 'inherit'] });
  const fini = new Promise<void>((ok, non) => {
    p.on('error', non);
    p.on('close', (code) => (code === 0 ? ok() : non(new Error(`${commande} a échoué (code ${code})`))));
  });
  return { sortie: p.stdout as Readable, fini };
}

// AES-256-GCM : illisible sans la clé, et toute modification est détectée
async function chiffrer(entree: Readable, fichier: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle, iv);
  const sortie = createWriteStream(fichier, { flags: 'wx', mode: 0o600 });
  sortie.write(Buffer.concat([ENTETE, iv]));
  await pipeline(entree, c, sortie);
  await appendFile(fichier, c.getAuthTag());
}

async function dechiffrer(fichier: string, sortie: string) {
  const f = await open(fichier);
  const debut = Buffer.alloc(16);
  const sceau = Buffer.alloc(16);
  const { size } = await f.stat();
  await f.read(debut, 0, 16, 0);
  await f.read(sceau, 0, 16, size - 16);
  await f.close();
  if (size <= 32 || !debut.subarray(0, 4).equals(ENTETE)) throw new Error(`${fichier} n'est pas une sauvegarde`);
  const d = createDecipheriv('aes-256-gcm', cle, debut.subarray(4));
  d.setAuthTag(sceau);
  try {
    await pipeline(createReadStream(fichier, { start: 16, end: size - 17 }), d, createWriteStream(sortie, { mode: 0o600 }));
  } catch (e) {
    throw new Error(`${fichier} est abîmé, ou CLE_SAUVEGARDE n'est pas la bonne (${(e as Error).message})`);
  }
}

async function sauvegarder() {
  const nom = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
  const enCours = join(DOSSIER, `${nom}.encours`);
  await mkdir(enCours, { recursive: true });
  await mkdir(STOCKAGE, { recursive: true });
  try {
    const base = lancer(outil('pg_dump'), ['--format=custom', '--no-owner'], { env: connexion(obligatoire('DATABASE_URL_ADMIN')), sortie: true });
    await Promise.all([chiffrer(base.sortie, join(enCours, 'base.chiffre')), base.fini]);
    // Les fichiers après la base : une preuve citée dans la base est forcément dans la copie
    const fichiers = lancer('tar', ['-cf', '-', '.'], { cwd: STOCKAGE, sortie: true });
    await Promise.all([chiffrer(fichiers.sortie, join(enCours, 'fichiers.chiffre')), fichiers.fini]);
    await rename(enCours, join(DOSSIER, nom));
  } catch (e) {
    await rm(enCours, { recursive: true, force: true });
    throw e;
  }
  const limite = new Date(Date.now() - JOURS_GARDES * 86_400_000).toISOString().slice(0, 19).replaceAll(':', '-');
  for (const ancien of (await readdir(DOSSIER)).filter((n) => NOM.test(n) && n < limite)) {
    await rm(join(DOSSIER, ancien), { recursive: true });
  }
  console.log(`Sauvegarde faite : ${join(DOSSIER, nom)}`);
}

async function restaurer(dossier: string, url: string, stockage: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const { rows: [t] } = await client.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
  await client.end();
  if (t.n > 0) throw new Error("La base n'est pas vide, on n'écrase rien");
  if (existsSync(stockage) && (await readdir(stockage)).length) throw new Error(`${stockage} n'est pas vide, on n'écrase rien`);

  const temp = await mkdtemp(join(tmpdir(), 'restauration-'));
  try {
    // On vérifie les deux copies avant de toucher à quoi que ce soit
    await dechiffrer(join(dossier, 'base.chiffre'), join(temp, 'base'));
    await dechiffrer(join(dossier, 'fichiers.chiffre'), join(temp, 'fichiers'));
    const env = connexion(url);
    await lancer(outil('pg_restore'), ['--no-owner', '--exit-on-error', '--single-transaction', `--dbname=${env.PGDATABASE}`, join(temp, 'base')], { env }).fini;
    await mkdir(stockage, { recursive: true });
    const tar = spawn('tar', ['-xf', '-'], { cwd: stockage, stdio: ['pipe', 'inherit', 'inherit'] });
    const fini = new Promise<void>((ok, non) => {
      tar.on('error', non);
      tar.on('close', (code) => (code === 0 ? ok() : non(new Error(`tar a échoué (code ${code})`))));
    });
    await Promise.all([pipeline(createReadStream(join(temp, 'fichiers')), tar.stdin), fini]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function essayer() {
  const url = obligatoire('DATABASE_URL_RESTAURATION');
  // Cette base est vidée à chaque essai, on ne se trompe pas de base
  if (new URL(url).pathname !== '/tricycles_restauration') throw new Error('La base d’essai doit s’appeler tricycles_restauration');
  const derniere = existsSync(DOSSIER) ? (await readdir(DOSSIER)).filter((n) => NOM.test(n)).sort().at(-1) : undefined;
  if (!derniere) throw new Error('Aucune sauvegarde trouvée');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const stockage = await mkdtemp(join(tmpdir(), 'fichiers-'));
  try {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await restaurer(join(DOSSIER, derniere), url, stockage);
    const { rows } = await client.query(
      `SELECT (SELECT count(*)::int FROM utilisateur) AS comptes, (SELECT count(*)::int FROM contrat) AS contrats,
              (SELECT count(*)::int FROM paiement) AS paiements, (SELECT count(*)::int FROM reversement) AS reversements`);
    const { rows: preuves } = await client.query('SELECT id FROM fichier');
    const presents = new Set(await readdir(stockage));
    const manquants = preuves.filter((p) => !presents.has(p.id)).length;
    if (manquants) throw new Error(`${manquants} fichier(s) manquent dans la sauvegarde`);
    console.log(`Sauvegarde du ${derniere} utilisable :`, rows[0], `${preuves.length} fichier(s)`);
    // On ne laisse pas traîner une copie lisible des données
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  } finally {
    await client.end();
    await rm(stockage, { recursive: true, force: true });
  }
}

try {
  const [action, dossier] = process.argv.slice(2);
  if (action === 'sauvegarder') await sauvegarder();
  else if (action === 'essayer') await essayer();
  else if (action === 'restaurer' && dossier) {
    await restaurer(resolve(dossier), obligatoire('DATABASE_URL_ADMIN'), STOCKAGE);
    console.log('Restauration terminée');
  } else throw new Error('Action attendue : sauvegarder, essayer ou restaurer <dossier>');
} catch (e) {
  console.error(`Échec : ${(e as Error).message}`);
  process.exitCode = 1;
}
