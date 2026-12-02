// Service worker: keeps the field app usable with no signal.
// The field page is network-first (fresh when online, cached copy when offline).
// CSS, JS and icons are cache-first. API calls are never cached.
const CACHE = 'srca-field-v8';
const SHELL = ['/field', '/css/site.css?v=mobile-2', '/css/mobile.css?v=1', '/js/field.js?v=3', '/js/site.js?v=4', '/img/icon-192.png', '/img/icon-512.png', '/img/apple-touch-icon.png', '/manifest.webmanifest'];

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
  // Google Fonts: use the cached copy if we have one, so text looks right offline.
  if (url.hostname.endsWith('gstatic.com') || url.hostname.endsWith('googleapis.com')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => { caches.open(CACHE).then(c => c.put(e.request, res.clone())); return res; })));
  }
});
