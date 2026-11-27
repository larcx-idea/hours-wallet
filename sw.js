// Offline support: cache the app shell and rules, serve from cache, refresh in
// the background. Only same-origin GET requests are handled; nothing else is
// ever fetched. Bump VERSION when files change.
const VERSION = 'hours-wallet-v0.1.2';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/backup.js',
  'js/config.js',
  'js/dates.js',
  'js/demo.js',
  'js/i18n.js',
  'js/images.js',
  'js/ledger.js',
  'js/packet.js',
  'js/pdf.js',
  'js/qr.js',
  'js/rules-engine.js',
  'js/store.js',
  'js/templates.js',
  'rules/index.json',
  'rules/federal.json',
  'rules/states/AR.json',
  'rules/states/GA.json',
  'rules/states/IA.json',
  'rules/states/ID.json',
  'rules/states/IN.json',
  'rules/states/MT.json',
  'rules/states/NE.json',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok && !new URL(req.url).search) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
