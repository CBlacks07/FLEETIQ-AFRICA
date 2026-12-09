// Affiche un petit message en bas de l'écran, par exemple « Moto ajoutée »
export const prevenir = (texte: string) => window.dispatchEvent(new CustomEvent('avis', { detail: texte }));
