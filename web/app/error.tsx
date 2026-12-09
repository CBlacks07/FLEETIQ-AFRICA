'use client';

export default function Erreur() {
  return (
    <main className="page seule">
      <h1>La page n’a pas pu s’afficher</h1>
      <p>Le serveur ne répond pas ou a rencontré un problème. Vérifiez qu’il est démarré, puis réessayez.</p>
      <p><button className="bouton principal" onClick={() => window.location.reload()}>Réessayer</button></p>
    </main>
  );
}
