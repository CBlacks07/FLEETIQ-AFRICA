'use client';

import { useState } from 'react';
import { Action } from './action';
import { Fenetre } from './fenetre';
import { Icone } from './icone';

const lien = (photo: string) => `/api/fichiers/${photo}?photo`;

// Les photos d'une moto. Un clic les agrandit. Le gestionnaire peut en retirer
export function Galerie({ photos, plaque, moto }: { photos: string[]; plaque: string; moto?: string }) {
  const [choisie, setChoisie] = useState<string | null>(null);
  const n = choisie ? photos.indexOf(choisie) : -1;
  if (!photos.length) return null;
  const aller = (pas: number) => setChoisie(photos[(n + pas + photos.length) % photos.length]!);
  return (
    <>
      <ul className="galerie">
        {photos.map((p, i) => (
          <li key={p}><button type="button" onClick={() => setChoisie(p)}><img src={lien(p)} alt={`${plaque}, photo ${i + 1}`} loading="lazy" /></button></li>
        ))}
      </ul>
      <Fenetre ouverte={n >= 0} fermer={() => setChoisie(null)} titre={`${plaque}, photo ${n + 1} sur ${photos.length}`} classe="visionneuse">
        <div className="formulaire" onKeyDown={(e) => { if (e.key === 'ArrowRight') aller(1); if (e.key === 'ArrowLeft') aller(-1); }}>
          {n >= 0 && <img src={lien(photos[n]!)} alt={`${plaque}, photo ${n + 1}`} />}
          <div className="actions fin">
            {moto && n >= 0 && (
              <Action bouton="Retirer" titre="Retirer cette photo ?" valider="Retirer la photo" style="danger" chemin={`motos/${moto}/photos/${photos[n]}/retirer`}
                texte="Elle ne sera plus visible, ni pour vous, ni pour l’investisseur, ni pour le conducteur." fait="Photo retirée" />
            )}
            {photos.length > 1 && (
              <>
                <button type="button" className="bouton" onClick={() => aller(-1)}><Icone nom="retour" />Précédente</button>
                <button type="button" className="bouton" onClick={() => aller(1)}>Suivante<Icone nom="suite" /></button>
              </>
            )}
          </div>
        </div>
      </Fenetre>
    </>
  );
}

// La petite image dans les listes, ou un dessin s'il n'y a pas de photo
export function Vignette({ photo }: { photo?: string }) {
  return <span className="vignette">{photo ? <img src={lien(photo)} alt="" loading="lazy" /> : <Icone nom="moto" />}</span>;
}
