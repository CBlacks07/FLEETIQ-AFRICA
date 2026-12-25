import { ViewTransition } from 'react';

// Ce qu'on voit tout de suite après un clic, le temps que la page arrive du serveur.
// Les formes reprennent celles de la page : un titre, le grand bloc, puis les cartes
export function Squelette({ espace }: { espace: 'gestion' | 'mobile' }) {
  return (
    <ViewTransition exit="squelette-sortie" default="none">
      <div className="squelette" role="status" aria-label="Chargement de la page">
        <div className="sq-titre"><i className="sq sq-ligne court" /><i className="sq sq-ligne titre" /></div>
        {espace === 'gestion' ? (
          <>
            <div className="sq-cartes">{[0, 1, 2, 3].map((i) => <i key={i} className="sq sq-carte" style={{ '--i': i } as React.CSSProperties} />)}</div>
            <div className="sq-rangee"><i className="sq sq-bloc grand" /><i className="sq sq-bloc grand" /></div>
            <i className="sq sq-bloc" />
          </>
        ) : (
          <>
            <i className="sq sq-heros" />
            <i className="sq sq-bloc" />
            <i className="sq sq-bloc" />
          </>
        )}
      </div>
    </ViewTransition>
  );
}
