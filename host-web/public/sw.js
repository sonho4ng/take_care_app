// Keeps photos on the phone: once seen, a photo is never downloaded again.
// Photo URLs never change (every upload gets a new file name), so cache-first is safe.
// Pages, scripts and stay data are NOT cached here (always fresh); videos are skipped.
const CACHE = 'tc-photos-v1';
const MAX_ENTRIES = 600;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

function isPhoto(req) {
  if (req.method !== 'GET' || req.headers.has('range')) return false;
  const url = new URL(req.url);
  const photoFile = /\.(webp|jpe?g|png|svg|avif)$/i.test(url.pathname);
  const fromStorage = url.pathname.includes('/storage/v1/object/public/');
  const fromSite = url.origin === self.location.origin && /\/(demo|icons)\//.test(url.pathname);
  return photoFile && (fromStorage || fromSite);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!isPhoto(req)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type !== 'opaque') {
        await cache.put(req.url, res.clone());
        trim(cache);
      }
      return res;
    })(),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}
