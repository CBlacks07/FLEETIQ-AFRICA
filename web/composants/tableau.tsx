import type { ReactNode } from 'react';

export interface Colonne<T> {
  titre: string;
  nombre?: boolean;
  // Le titre de la colonne ne s'affiche pas
  muet?: boolean;
  cellule: (x: T) => ReactNode;
}

interface Props<T> { colonnes: Colonne<T>[]; lignes: T[]; cle: (x: T, n: number) => string | number; classe?: (x: T) => string | undefined }

// Un tableau sur ordinateur, une liste de fiches sur téléphone
export function Tableau<T>({ colonnes, lignes, cle, classe }: Props<T>) {
  return (
    <div className="defile">
      <table className="fiches">
        <thead>
          <tr>{colonnes.map((c) => <th key={c.titre} className={c.nombre ? 'nombre' : undefined}>{c.muet ? <span className="cache">{c.titre}</span> : c.titre}</th>)}</tr>
        </thead>
        <tbody>
          {lignes.map((x, n) => (
            <tr key={cle(x, n)} className={classe?.(x)}>
              {colonnes.map((c, i) => <td key={c.titre} className={c.nombre ? 'nombre' : undefined} data-titre={i && !c.muet ? c.titre : undefined}>{c.cellule(x)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
