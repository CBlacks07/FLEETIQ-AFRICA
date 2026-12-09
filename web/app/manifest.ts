import type { MetadataRoute } from 'next';

// Pour installer l'application sur l'écran d'accueil du téléphone
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Fleetiq Africa', short_name: 'FleetIQ', lang: 'fr', start_url: '/', display: 'standalone', theme_color: '#0B3B2F', background_color: '#FFFFFF',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
