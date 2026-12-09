// Entrée du serveur sur Vercel : on crée l'application une fois, puis chaque demande lui est passée
import { creerApp } from '../dist/src/app.js';

let pret;

export default async function serveur(req, res) {
  pret ??= creerApp().then(async (app) => {
    await app.init();
    return app.getHttpAdapter().getInstance();
  });
  (await pret)(req, res);
}
