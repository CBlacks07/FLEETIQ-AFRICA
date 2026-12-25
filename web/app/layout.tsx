import '@fontsource-variable/inter';
import '@fontsource-variable/bricolage-grotesque/standard.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { PreparerApplication } from '@/composants/application';
import { Avis } from '@/composants/avis';

export const metadata: Metadata = {
  // L'adresse du site, pour l'image affichée quand on partage le lien
  metadataBase: new URL(process.env.ADRESSE_WEB ?? 'http://localhost:3101'),
  title: { default: 'Fleetiq Africa', template: '%s | Fleetiq Africa' },
  robots: 'noindex',
};
export const viewport: Viewport = { themeColor: '#0B3B2F' };

export default function Racine({ children }: { children: ReactNode }) {
  // Sur le site d'essai en ligne, chacun doit savoir que rien n'est réel
  const essai = process.env.MODE_ESSAI === 'oui';
  return (
    <html lang="fr" data-scroll-behavior="smooth">
      <body>
        {essai && <p className="bandeau-essai" role="note">Site d’essai : SMS simulés, aucun vrai paiement. N’y mettez aucune vraie donnée.</p>}
        {children}
        <Avis />
        <PreparerApplication />
      </body>
    </html>
  );
}
