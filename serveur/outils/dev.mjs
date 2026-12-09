// Mode développement : recompile à chaque modification et relance le serveur tout seul
import { spawn } from 'node:child_process';

const lancer = (commande, args) => spawn(commande, args, { stdio: 'inherit', shell: process.platform === 'win32' });

// Le moteur et le serveur sont recompilés en continu
const moteur = lancer('npx', ['tsc', '-w', '--preserveWatchOutput', '-p', '../moteur']);
const serveur = lancer('npx', ['tsc', '-w', '--preserveWatchOutput']);
// Node relance le serveur dès qu'un fichier compilé change
const app = lancer('node', ['--env-file=.env', '--watch-path=dist', '--watch-path=../moteur/dist', 'dist/src/main.js']);

const arreter = () => { for (const p of [moteur, serveur, app]) p.kill(); process.exit(0); };
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);
