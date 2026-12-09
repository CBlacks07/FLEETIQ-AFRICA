// npm run oubli-gestionnaire
// Efface le mot de passe du gestionnaire : il se reconnecte par SMS et en choisit un autre
import pg from 'pg';
import { journaliser } from './commun.js';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL_ADMIN });
await client.connect();
try {
  await client.query('BEGIN');
  const { rows: [g] } = await client.query(
    "UPDATE utilisateur SET mot_de_passe = NULL, essais_rates = 0, verrouille_jusqu = NULL WHERE role = 'gestionnaire' RETURNING id, nom");
  if (!g) throw new Error('Aucun gestionnaire');
  await client.query('DELETE FROM session WHERE utilisateur = $1', [g.id]);
  await journaliser(client, null, 'mot_de_passe_efface', { details: { nom: g.nom } });
  await client.query('COMMIT');
  console.log(`Mot de passe effacé pour ${g.nom}`);
} finally {
  await client.end();
}
