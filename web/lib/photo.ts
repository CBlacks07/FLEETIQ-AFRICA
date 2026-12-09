// Réduit la photo avant l'envoi : plus rapide en 3G et jamais trop lourd
export async function alleger(photo: File, cote = 1600): Promise<File> {
  if (!photo.type.startsWith('image/')) return photo;
  try {
    const image = await createImageBitmap(photo);
    const echelle = Math.min(1, cote / Math.max(image.width, image.height));
    const toile = document.createElement('canvas');
    toile.width = Math.round(image.width * echelle);
    toile.height = Math.round(image.height * echelle);
    toile.getContext('2d')!.drawImage(image, 0, 0, toile.width, toile.height);
    const blob = await new Promise<Blob | null>((ok) => toile.toBlob(ok, 'image/jpeg', 0.8));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : photo;
  } catch {
    return photo;
  }
}
