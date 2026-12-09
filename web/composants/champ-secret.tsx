'use client';

import { useState, type ComponentProps } from 'react';
import { Icone } from './icone';

// Un mot de passe ou un code secret, avec un œil pour voir ce qu'on tape
export function ChampSecret(props: Omit<ComponentProps<'input'>, 'type'>) {
  const [voir, setVoir] = useState(false);
  const titre = voir ? 'Masquer' : 'Afficher';
  return (
    <div className="secret">
      <input {...props} type={voir ? 'text' : 'password'} />
      <button type="button" className="voir-secret" aria-controls={props.id} aria-label={titre} title={titre}
        // Le curseur reste dans le champ
        onMouseDown={(e) => e.preventDefault()} onClick={() => setVoir(!voir)}>
        <Icone nom={voir ? 'masquer' : 'afficher'} />
      </button>
    </div>
  );
}
