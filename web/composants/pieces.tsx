'use client';

import { useState } from 'react';
import { PIECES } from '@/lib/candidature';
import type { Piece, TypePiece } from '@/lib/types';
import { Fenetre } from './fenetre';
import { Icone } from './icone';

const NOMS: Partial<Record<TypePiece, string>> = { visage: 'Visage' };
const nom = (t: TypePiece) => NOMS[t] ?? PIECES[t][0];

// Les pièces d'un candidat, en grand quand on clique
export function Pieces({ pieces, candidat }: { pieces: Piece[]; candidat: string }) {
  const [choisie, setChoisie] = useState<Piece | null>(null);
  const triees = (Object.keys(PIECES) as TypePiece[]).flatMap((t) => pieces.filter((p) => p.type === t));
  const n = choisie ? triees.filter((p) => !p.pdf).indexOf(choisie) : -1;
  const photos = triees.filter((p) => !p.pdf);
  const aller = (pas: number) => setChoisie(photos[(n + pas + photos.length) % photos.length]!);
  return (
    <>
      <ul className="galerie pieces">
        {triees.map((p) => (
          <li key={p.type}>
            {p.pdf
              ? <a className="piece-pdf" href={`/api/fichiers/${p.fichier}`} target="_blank" rel="noreferrer"><Icone nom="fichier" />Ouvrir le PDF</a>
              : <button type="button" onClick={() => setChoisie(p)}><img src={`/api/fichiers/${p.fichier}`} alt={`Agrandir : ${nom(p.type)}`} /></button>}
            <span className="petit">{nom(p.type)}</span>
          </li>
        ))}
      </ul>
      <Fenetre ouverte={choisie !== null} fermer={() => setChoisie(null)} titre={choisie ? `${candidat}, ${nom(choisie.type).toLowerCase()}` : ''} classe="visionneuse">
        <div className="formulaire" onKeyDown={(e) => { if (e.key === 'ArrowRight') aller(1); if (e.key === 'ArrowLeft') aller(-1); }}>
          {choisie && <img src={`/api/fichiers/${choisie.fichier}`} alt={nom(choisie.type)} />}
          {photos.length > 1 && (
            <div className="actions fin">
              <button type="button" className="bouton" onClick={() => aller(-1)}><Icone nom="retour" />Précédente</button>
              <button type="button" className="bouton" onClick={() => aller(1)}>Suivante<Icone nom="suite" /></button>
            </div>
          )}
        </div>
      </Fenetre>
    </>
  );
}
