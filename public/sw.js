// Service worker: keeps the field app usable with no signal.
// The field page is network-first (fresh when online, cached copy when offline).
// CSS, JS and icons are cache-first. API calls are never cached.
// Background Sync: when Android gets signal back, it wakes this worker to send saved entries
// and photos, even if the field app is closed. Same code as the page (field-sync.js).
importScripts('/js/field-sync.js?v=1');
const CACHE = 'srca-field-v18';
const SHELL = ['/field', '/css/site.css?v=ui-merge-1', '/css/mobile.css?v=3', '/fonts/archivo-latin-400-normal.woff2', '/fonts/archivo-latin-600-normal.woff2', '/fonts/archivo-latin-800-normal.woff2', '/js/field-sync.js?v=1', '/js/field.js?v=4', '/js/site.js?v=ui-merge-1', '/img/srca-ocean-hibiscus.png', '/img/icon-192.png', '/img/icon-512.png', '/img/apple-touch-icon.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(path => new Request(path, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (url.origin === location.origin && url.pathname === '/field') {
    e.respondWith(fetch(e.request).then(res => {
      // Only cache a real page (not a redirect to the sign-in screen).
      if (res.ok && !res.redirected) caches.open(CACHE).then(c => c.put('/field', res.clone()));
      return res;
    }).catch(() => caches.match('/field')));
    return;
  }
  if (url.origin === location.origin && SHELL.includes(url.pathname + url.search)) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
    return;
  }
});
self.addEventListener('sync', e => {
  if (e.tag !== 'srca-sync') return;
  e.waitUntil(self.SRCASync.syncAll().then(async ({ signedOut }) => {
    // Tell any open field app to refresh its list.
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('srca-synced');
    // Still waiting (e.g. signed out or no signal yet): throw so Android retries later.
    const left = (await self.SRCASync.all('entries')).filter(x => !self.SRCASync.isDone(x)).length;
    if (left && !signedOut) throw new Error('retry');
  }));
});
