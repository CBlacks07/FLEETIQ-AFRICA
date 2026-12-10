import { Entete } from '@/composants/affichage';
import { ModeleSms } from '@/composants/modeles-messages';
import { api } from '@/lib/api';
import type { ModeleMessage } from '@/lib/types';

export const metadata = { title: 'Messages SMS' };

const GROUPES = [
  ['conducteur', 'Aux conducteurs'],
  ['investisseur', 'Aux investisseurs'],
  ['tous', 'À tout nouveau compte'],
] as const;

export default async function PageMessages() {
  const modeles = await api<ModeleMessage[]>('modeles-messages');
  return (
    <>
      <Entete titre="Messages SMS" retour={['/parametres', 'Paramètres']}
        texte="Les SMS que l’application envoie toute seule. Un message modifié sert dès le prochain envoi ; ceux déjà partis ne changent pas." />
      {GROUPES.map(([pour, titre]) => (
        <section className="bloc modeles" key={pour}>
          <h2>{titre}</h2>
          {modeles.filter((m) => m.pour === pour).map((m) => <ModeleSms key={`${m.cle}:${m.texte}`} m={m} />)}
        </section>
      ))}
      <p className="doux">Les messages de sécurité (codes de connexion, comptes de reversement changés, nouvel appareil) ne se modifient pas : leur texte doit rester celui que chacun connaît.</p>
    </>
  );
}
