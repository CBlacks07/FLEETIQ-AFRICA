import { redirect } from 'next/navigation';

// Ancienne adresse : c'est maintenant un onglet des Réglages
export default function Ancienne() {
  redirect('/parametres?onglet=messages');
}
