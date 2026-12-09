import { rmSync } from 'node:fs';
import { connect } from 'node:net';

// Sous Windows, next dev plante parfois en réécrivant ses vieux fichiers : on les enlève avant.
// Si le site tourne déjà, on ne touche à rien.
const essai = connect(3101, 'localhost');
essai.on('connect', () => {
  console.error('Le site tourne déjà sur http://localhost:3101');
  process.exit(1);
});
essai.on('error', () => rmSync('.next/dev', { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }));
