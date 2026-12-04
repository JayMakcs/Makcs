// Service worker voor de app-versie van Makcs (installeren op Windows, Mac, telefoon).
// Bewust zo klein mogelijk: er wordt NIETS van de gegevens of de inlog opgeslagen.
// Alleen als er geen internet is, krijg je een nette melding in plaats van een foutpagina.
const CACHE = 'makcs-offline-v1';
const OFFLINE = ['/offline.html', '/style.css', '/img/app/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Alleen het openen van pagina's: eerst gewoon via internet; lukt dat niet, dan de offline-pagina.
// Al het andere (API, scripts, plaatjes) gaat ongewijzigd langs de browser.
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(async () => (await caches.match('/offline.html')) || Response.error()));
});
