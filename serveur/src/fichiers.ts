import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { Requeteur } from './bd.js';
import { config } from './config.js';

// En ligne il n'y a pas de disque qui dure : les fichiers vont dans la base
export const DANS_LA_BASE = config.STOCKAGE === 'base';
export const DOSSIER = resolve(DANS_LA_BASE ? './stockage' : config.STOCKAGE);
export const TAILLE_MAX = 5 * 1024 * 1024;
export const UN_FICHIER = { limits: { fileSize: TAILLE_MAX, files: 1 } };
export const PHOTOS_MAX = 6;
export const PHOTOS = { limits: { fileSize: TAILLE_MAX, files: PHOTOS_MAX } };

// On regarde le contenu du fichier, l'extension peut mentir
function typeFichier(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

// Range les fichiers, puis fait le travail. S'il échoue ou n'a pas besoin des fichiers, on ne les garde pas
export async function avecFichiers<T>(
  fichiers: Express.Multer.File[], faire: (enregistrer: (q: Requeteur) => Promise<string[]>) => Promise<T>, photosSeulement = false,
): Promise<T> {
  const prets = fichiers.map((f) => ({ f, id: randomUUID() as string, type: typeFichier(f.buffer) }));
  if (prets.some((p) => !p.type || (photosSeulement && p.type === 'application/pdf'))) {
    throw new BadRequestException(photosSeulement ? 'Seules les photos JPEG ou PNG sont acceptées' : 'Le fichier doit être une photo (JPEG, PNG) ou un PDF');
  }
  const effacer = () => DANS_LA_BASE ? Promise.resolve() : Promise.all(prets.map((p) => unlink(join(DOSSIER, p.id)).catch(() => {})));
  let gardes = false;
  try {
    if (prets.length && !DANS_LA_BASE) await mkdir(DOSSIER, { recursive: true });
    if (!DANS_LA_BASE) for (const p of prets) await writeFile(join(DOSSIER, p.id), p.f.buffer, { flag: 'wx' });
    const resultat = await faire(async (q) => {
      for (const p of prets) {
        await q.query('INSERT INTO fichier (id, nom, type, taille) VALUES ($1, $2, $3, $4)', [p.id, p.f.originalname.slice(0, 200), p.type, p.f.size]);
        // Dans la même transaction : le fichier et sa fiche arrivent ensemble ou pas du tout
        if (DANS_LA_BASE) await q.query('INSERT INTO fichier_contenu (fichier, contenu) VALUES ($1, $2)', [p.id, p.f.buffer]);
      }
      gardes = true;
      return prets.map((p) => p.id);
    });
    if (!gardes) await effacer();
    return resultat;
  } catch (e) {
    await effacer();
    throw e;
  }
}

export function avecFichier<T>(f: Express.Multer.File | undefined, faire: (enregistrer: (q: Requeteur) => Promise<string | null>) => Promise<T>): Promise<T> {
  return avecFichiers(f ? [f] : [], (enregistrer) => faire(async (q) => (await enregistrer(q))[0] ?? null));
}

// Le contenu d'un fichier déjà autorisé, ou null s'il a disparu
export async function lireFichier(q: Requeteur, id: string): Promise<Readable | null> {
  if (DANS_LA_BASE) {
    const { rows: [f] } = await q.query('SELECT contenu FROM fichier_contenu WHERE fichier = $1', [id]);
    return f ? Readable.from([f.contenu as Buffer]) : null;
  }
  const chemin = join(DOSSIER, id);
  return (await access(chemin).then(() => true, () => false)) ? createReadStream(chemin) : null;
}
