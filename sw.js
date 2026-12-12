// finance manager · service worker
// Keeps the app's own files so it opens fast and without signal. Never touches Google
// (sign-in or Sheets): your data is always read live.
const PREFIJO = 'finance-manager-';
const CACHE = PREFIJO + 'v23';
const ARCHIVOS = ['./', './index.html', './entry.js', './vendor/d3-7.9.0.min.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

// cache: 'reload' skips the browser's HTTP cache, so a new version never precaches old files
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, {cache: 'reload'})))));
  self.skipWaiting();
});

// Every app on gaspartr.github.io shares this storage: delete only this app's old caches
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIJO) && k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Network first (so a new version shows up right away), cache only when offline.
// Error pages (404, 503) are never stored. A page falls back to the app; a script does not get HTML.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, {ignoreSearch: true}).then((r) => r || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())))
  );
});
