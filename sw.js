// Carnivel Dex offline cache. Bump VERSION whenever the app or data changes.
const VERSION = 'carnivel-dex-v21';
const FILES = ['./', 'index.html', 'app.js', 'core.js', 'data.json', 'ratings.bin', 'profiles.json', 'sprites.json', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
// Everything, sprites included, so the dex works offline.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(async c => {
    await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))); // not the browser's own older copies
    const map = await (await c.match('sprites.json')).json();
    const files = [...new Set(Object.values(map).flat())].map(h => 'sprites/' + h + '.png');
    for (let i = 0; i < files.length; i += 100) await c.addAll(files.slice(i, i + 100));
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first (so updates arrive), the cache when offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // Only good responses are stored, and a failed one falls back to the stored copy.
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (!r.ok) return caches.match(e.request, { ignoreSearch: true }).then(c => c || r);
    const copy = r.clone();
    caches.open(VERSION).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
