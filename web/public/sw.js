// Fleetiq Africa : affiche les notifications push, même quand l'application est fermée

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let avis = { titre: 'Fleetiq Africa', message: '', lien: '/' };
  try {
    avis = { ...avis, ...e.data.json() };
  } catch {
    avis.message = e.data ? e.data.text() : '';
  }
  e.waitUntil(self.registration.showNotification(avis.titre, {
    body: avis.message, icon: '/icon-192.png', lang: 'fr', data: { lien: avis.lien },
  }));
});

// Toucher la notification ouvre la page des avis, dans la fenêtre déjà ouverte s'il y en a une
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const lien = new URL(e.notification.data?.lien || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const ouverte = fenetres.find((f) => f.url.startsWith(self.location.origin));
    if (ouverte) {
      await ouverte.focus();
      return ouverte.navigate(lien).catch(() => self.clients.openWindow(lien));
    }
    return self.clients.openWindow(lien);
  })());
});
