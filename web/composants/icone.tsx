const DESSINS = {
  accueil: 'M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5.5h4V20',
  alerte: 'M12 4.5 3 20h18zM12 10.5v4M12 17.2v.1',
  reverser: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
  caisse: 'M3.5 7h17v12h-17zM7 7V4.5h10V7M12 10.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  billet: 'M3 6.5h18v11H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 10v4M18 10v4',
  moto: 'M3.5 17.5H2V6h11v11.5H8.5M13 17.5h3M13 9.5h3.5l3.5 5M15 6h2.2l1.3 3.5M6 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M18.5 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  conducteur: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4.5 20c.6-3.7 3.6-5.5 7.5-5.5s6.9 1.8 7.5 5.5',
  candidature: 'M5 4h14v16H5zM12 7.5a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5M8 17c.4-2 1.9-3 4-3s3.6 1 4 3',
  investisseurs: 'M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M2.5 19.5c.5-3.3 3-5 6.5-5s6 1.7 6.5 5M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.9c2 .7 3.2 2.3 3.5 4.6',
  journal: 'M6 4h13v16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M8.5 8.5h7M8.5 12h7M8.5 15.5h4',
  message: 'M4 5h16v11.5H9.5L4 20.5z',
  reglages: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4M9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  recu: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12.5h6',
  sortir: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  menu: 'M4 7h16M4 12h16M4 17h16',
  fermer: 'M6 6l12 12M18 6 6 18',
  retour: 'M14.5 5.5 8 12l6.5 6.5',
  suite: 'M9.5 5.5 16 12l-6.5 6.5',
  bas: 'M5.5 9.5 12 16l6.5-6.5',
  cloche: 'M6 16.5v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  ajouter: 'M12 5v14M5 12h14',
  chercher: 'M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12M15 15l5 5',
  appeler: 'M5 4h4l1.5 5-2.2 1.6a12 12 0 0 0 5.1 5.1L15 13.5l5 1.5v4c0 .6-.4 1-1 1A15 15 0 0 1 4 5c0-.6.4-1 1-1',
  photo: 'M4 7.5h4L9.5 5h5L16 7.5h4V19H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  valide: 'M5 12.5l4.5 4.5L19 7.5',
  fichier: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4M10 13h5M10 16.5h5',
  cadenas: 'M5.5 11h13v9h-13zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  horloge: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 7.5V12l3 2',
  afficher: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
  masquer: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M4 4l16 16',
} as const;

export type NomIcone = keyof typeof DESSINS;

export function Icone({ nom }: { nom: NomIcone }) {
  return <svg className="icone" viewBox="0 0 24 24" aria-hidden><path d={DESSINS[nom]} /></svg>;
}
