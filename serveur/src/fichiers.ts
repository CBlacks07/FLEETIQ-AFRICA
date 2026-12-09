import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Requeteur } from './bd.js';
import { config } from './config.js';

export const DOSSIER = resolve(config.STOCKAGE);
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
  const effacer = () => Promise.all(prets.map((p) => unlink(join(DOSSIER, p.id)).catch(() => {})));
  let gardes = false;
  try {
    if (prets.length) await mkdir(DOSSIER, { recursive: true });
    for (const p of prets) await writeFile(join(DOSSIER, p.id), p.f.buffer, { flag: 'wx' });
    const resultat = await faire(async (q) => {
      for (const p of prets) {
        await q.query('INSERT INTO fichier (id, nom, type, taille) VALUES ($1, $2, $3, $4)', [p.id, p.f.originalname.slice(0, 200), p.type, p.f.size]);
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
