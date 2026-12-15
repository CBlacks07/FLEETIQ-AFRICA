import type { NextConfig } from 'next';

const config: NextConfig = {
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  // Le cache sur disque fait planter next dev sous Windows
  experimental: { turbopackFileSystemCacheForDev: false },
  async headers() {
    return [{
      // Le service worker doit toujours être relu, pour que les mises à jour arrivent
      source: '/sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    }, {
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};

export default config;
