'use client';

import { useEffect, useRef, useState } from 'react';
import { alleger } from '@/lib/photo';
import { Icone } from './icone';

interface Choisie { fichier: File; apercu: string }

// Plusieurs photos, avec un aperçu. On peut en ajouter en plusieurs fois
export function ChoisirPhotos({ id, max, changer }: { id: string; max: number; changer: (f: File[]) => void }) {
  const [photos, setPhotos] = useState<Choisie[]>([]);
  const [info, setInfo] = useState('');
  const [prepare, setPrepare] = useState(false);
  const toutes = useRef<Choisie[]>([]);
  useEffect(() => () => toutes.current.forEach((p) => URL.revokeObjectURL(p.apercu)), []);

  function garder(liste: Choisie[]) {
    toutes.current = liste;
    setPhotos(liste);
    changer(liste.map((p) => p.fichier));
  }

  async function ajouter(fichiers: File[]) {
    const place = max - photos.length;
    const images = fichiers.filter((f) => f.type === 'image/jpeg' || f.type === 'image/png');
    setInfo(images.length < fichiers.length ? 'Seules les photos JPEG ou PNG sont acceptées.' : images.length > place ? `${max} photos au maximum.` : '');
    setPrepare(true);
    const prets: Choisie[] = [];
    for (const f of images.slice(0, place)) {
      const fichier = await alleger(f, 1280);
      prets.push({ fichier, apercu: URL.createObjectURL(fichier) });
    }
    setPrepare(false);
    garder([...photos, ...prets]);
  }

  return (
    <div className="photos-choisies">
      {photos.map((p, i) => (
        <div key={p.apercu}>
          <img src={p.apercu} alt={`Photo ${i + 1}`} />
          <button type="button" className="rond" aria-label={`Enlever la photo ${i + 1}`} onClick={() => { URL.revokeObjectURL(p.apercu); garder(photos.filter((x) => x !== p)); }}><Icone nom="fermer" /></button>
        </div>
      ))}
      {photos.length < max && (
        <label className="ajout-photo">
          <Icone nom="photo" />
          <span>{prepare ? 'Un instant…' : photos.length ? 'En ajouter' : 'Choisir des photos'}</span>
          <input id={id} type="file" multiple accept="image/jpeg,image/png" disabled={prepare}
            onChange={(e) => { const f = [...e.target.files!]; e.target.value = ''; ajouter(f); }} />
        </label>
      )}
      {info && <small role="status">{info}</small>}
    </div>
  );
}
