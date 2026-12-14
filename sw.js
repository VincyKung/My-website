const CACHE = 'my-time-shell-v5';
const FILES = ['./', './index.html', './styles.css?v=review-top-20261214', './old-records-template.xlsx', './src/app.js?v=review-top-20261214', './src/ai.js', './src/import.js', './src/import-file.js', './src/model.js', './src/review-charts.js', './src/storage.js', './src/sync.js', './src/config.js'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request, { cache: 'no-store' }).then((response) => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(event.request, copy)); }
    return response;
  }).catch(() => caches.match(event.request)));
});
