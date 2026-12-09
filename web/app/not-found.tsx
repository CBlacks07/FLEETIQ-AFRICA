import Link from 'next/link';

export default function Introuvable() {
  return (
    <main className="page seule">
      <h1>Page introuvable</h1>
      <p>Cet élément n’existe pas. <Link href="/">Retourner à l’accueil</Link></p>
    </main>
  );
}
