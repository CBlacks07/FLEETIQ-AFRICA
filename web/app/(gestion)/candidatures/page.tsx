import Link from 'next/link';
import { Entete, Vide } from '@/composants/affichage';
import { api } from '@/lib/api';
import { date, initiales } from '@/lib/format';
import type { LigneCandidature, StatutCandidature } from '@/lib/types';

export const metadata = { title: 'Candidatures' };

const COLONNES: [StatutCandidature, string][] = [
  ['envoyee', 'Nouvelles'], ['en_examen', 'En examen'], ['complement', 'Complément demandé'],
  ['acceptee', 'Acceptées sans moto'], ['a_signer', 'Contrat à signer'], ['refusee', 'Refusées'],
];

export default async function Candidatures() {
  const toutes = await api<LigneCandidature[]>('candidatures');
  return (
    <>
      <Entete titre="Candidatures" texte="Les personnes qui veulent devenir conducteur. Elles s’inscrivent depuis la page de connexion." />
      {!toutes.length && <section className="bloc"><Vide icone="candidature">Aucune candidature pour l’instant.</Vide></section>}
      {toutes.length > 0 && (
        <div className="tri">
          {COLONNES.map(([statut, titre]) => {
            const liste = toutes.filter((c) => c.statut === statut);
            return (
              <section key={statut} className={liste.length ? undefined : 'rien'}>
                <h2>{titre}<span>{liste.length}</span></h2>
                <ul>
                  {liste.map((c) => (
                    <li key={c.id}>
                      <Link href={`/candidatures/${c.id}`} prefetch={false}>
                        {c.photo ? <img className="initiales" src={`/api/fichiers/${c.photo}`} alt="" loading="lazy" /> : <span className="initiales" aria-hidden>{initiales(c.nom)}</span>}
                        <span>
                          <strong>{c.nom}</strong>
                          <span className="doux petit">{c.adresse}</span>
                          {c.plaque ? <span className="petit insecable">{c.plaque}</span> : c.envoyeeLe && <span className="doux petit">Reçue le {date(c.envoyeeLe)}</span>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
