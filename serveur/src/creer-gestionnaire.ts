// npm run creer-gestionnaire -- "Nom" 90000000
// Il se connecte ensuite avec un code SMS
import pg from 'pg';
import { telephone, texte } from './commun.js';

const nom = texte.parse(process.argv[2]);
const tel = telephone.parse(process.argv[3]);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL_ADMIN });
await client.connect();
try {
  await client.query("INSERT INTO utilisateur (nom, telephone, role) VALUES ($1, $2, 'gestionnaire')", [nom, tel]);
  console.log(`Gestionnaire créé : ${nom} (${tel})`);
} catch (e) {
  console.error((e as { code?: string }).code === '23505' ? 'Un gestionnaire ou ce numéro existe déjà' : e);
  process.exitCode = 1;
} finally {
  await client.end();
}
