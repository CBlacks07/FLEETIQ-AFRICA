import { Marque } from './marque';

// Le carnet de 100 semaines, avec la semaine en cours en ambre
export function CoteConnexion() {
  return (
    <div className="connexion-cote">
      <Marque clair />
      <div className="connexion-carnet" aria-hidden>
        {Array.from({ length: 100 }, (_, n) => <i key={n} className={n < 67 ? 'payee' : n === 67 ? 'courante' : undefined} style={{ '--n': n } as React.CSSProperties} />)}
      </div>
      <p>Chaque semaine payée rapproche le conducteur de sa moto.</p>
    </div>
  );
}
