// Guest page offline support.
// - Photos: once seen (or saved for offline), never downloaded again. Photo URLs never change
//   (every upload gets a new file name), so cache-first is safe. Offline, a missing size of a photo
//   is replaced by another size of the same photo (name-320 / name-1280 / name-2560).
// - Guest page: network first (always the newest version), the saved copy when offline.
//   Scripts, styles and fonts have a hash in their name: cache first.
// Stay data is kept by the page itself (localStorage). Videos are skipped.
const CACHE = 'tc-photos-v1';
const SHELL = 'tc-shell-v1';
const MAX_ENTRIES = 600;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE && k !== SHELL) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

const pageKey = () => new URL('guest.html', self.registration.scope).href;

function isPhoto(req) {
  if (req.method !== 'GET' || req.headers.has('range')) return false;
  const url = new URL(req.url);
  const photoFile = /\.(webp|jpe?g|png|svg|avif)$/i.test(url.pathname);
  const fromStorage = url.pathname.includes('/storage/v1/object/public/');
  const fromSite = url.origin === self.location.origin && /\/(demo|icons)\//.test(url.pathname);
  return photoFile && (fromStorage || fromSite);
}
const isGuestPage = (req, url) => req.mode === 'navigate' && url.origin === self.location.origin && /\/guest\.html$/.test(url.pathname);
const isAsset = (req, url) => req.method === 'GET' && url.origin === self.location.origin && url.pathname.includes('/assets/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (isPhoto(req)) return event.respondWith(photo(req));
  if (isGuestPage(req, url)) return event.respondWith(page(req));
  if (isAsset(req, url)) return event.respondWith(asset(req));
});

async function photo(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok && res.type !== 'opaque') {
      await cache.put(req.url, res.clone());
      trim(cache);
    }
    return res;
  } catch (err) {
    // offline: another size of the same photo, the biggest one saved
    const m = req.url.match(/^(.*)-(\d+)\.(\w+)$/);
    if (m) {
      const same = (await cache.keys()).map((k) => k.url).filter((u) => u.startsWith(m[1] + '-') && u.endsWith('.' + m[3]));
      same.sort((a, b) => Number(b.match(/-(\d+)\.\w+$/)?.[1] ?? 0) - Number(a.match(/-(\d+)\.\w+$/)?.[1] ?? 0));
      if (same.length) return (await cache.match(same[0])) ?? Promise.reject(err);
    }
    throw err;
  }
}

async function page(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(pageKey(), res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(pageKey());
    if (hit) return hit;
    throw err;
  }
}

async function asset(req) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req.url, res.clone());
  return res;
}

// The page sends the files it was built from: keep them (the first visit loads them before
// this worker is running), and drop files of older versions.
self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'cache-shell' || !Array.isArray(d.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const want = new Set(d.urls);
      for (const u of d.urls) {
        if (await cache.match(u)) continue;
        try {
          const res = await fetch(u, { cache: 'no-cache' });
          if (res.ok) await cache.put(u.includes('/assets/') ? u : pageKey(), res);
        } catch {
          // offline: try next time
        }
      }
      for (const k of await cache.keys()) if (k.url.includes('/assets/') && !want.has(k.url)) await cache.delete(k);
    })(),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

// ---------- push notifications (the host answered, status changed) ----------
self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || 'Take Care', {
      body: d.body || '',
      tag: d.tag || 'take-care', // one notification per request: a newer one replaces it
      renotify: true,
      icon: new URL('icons/guest-192.png', self.registration.scope).href,
      badge: new URL('icons/guest-192.png', self.registration.scope).href,
      data: { code: d.code || '', request: d.request || '' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { code, request } = event.notification.data || {};
  const url = new URL('guest.html', self.registration.scope);
  if (code) url.searchParams.set('code', code);
  // a request → that request; room ready / a stay change answered → Home (the stay card)
  if (request) {
    url.searchParams.set('tab', 'requests');
    url.searchParams.set('request', request);
  }
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = wins.find((w) => new URL(w.url).pathname.endsWith('/guest.html'));
      if (open) {
        open.postMessage(request ? { type: 'open-request', request } : { type: 'open-home' });
        return open.focus();
      }
      return self.clients.openWindow(url.href);
    })(),
  );
});
