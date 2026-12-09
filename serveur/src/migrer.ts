import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const DOSSIER = new URL('../../migrations/', import.meta.url);

export async function migrer(url: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const faites: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(721001)');
    await client.query('CREATE TABLE IF NOT EXISTS migration (nom text PRIMARY KEY, faite_le timestamptz NOT NULL DEFAULT now())');
    const deja = new Set((await client.query('SELECT nom FROM migration')).rows.map((r) => r.nom));
    for (const nom of (await readdir(DOSSIER)).filter((n) => n.endsWith('.sql')).sort()) {
      if (deja.has(nom)) continue;
      await client.query('BEGIN');
      await client.query(await readFile(new URL(nom, DOSSIER), 'utf8'));
      await client.query('INSERT INTO migration (nom) VALUES ($1)', [nom]);
      await client.query('COMMIT');
      faites.push(nom);
    }
  } finally {
    await client.end();
  }
  return faites;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const faites = await migrer(process.env.DATABASE_URL_ADMIN!);
  console.log(faites.length ? `Migrations appliquées : ${faites.join(', ')}` : 'Base déjà à jour');
}
