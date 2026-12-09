import { creerApp } from './app.js';
import { config } from './config.js';

const app = await creerApp();
await app.listen(config.PORT, config.HOTE);
console.log(`Serveur prêt sur http://${config.HOTE}:${config.PORT}`);
