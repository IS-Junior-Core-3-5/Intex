// Service worker: keeps the field app usable with no signal.
// The field page is network-first (fresh when online, cached copy when offline).
// CSS, JS and icons are cache-first. API calls are never cached.
// Background Sync: when Android gets signal back, it wakes this worker to send saved entries
// and photos, even if the field app is closed. Same code as the page (field-sync.js).
importScripts('/js/field-sync.js');
const CACHE = 'srca-field-v20';
// Files the field page needs with no signal. Pages add ?v=... to bust browser caches; the worker
// ignores that part when matching, so a new version label can never leave the app unstyled offline.
const SHELL = ['/field', '/css/site.css', '/css/mobile.css', '/css/field-offline.css', '/fonts/archivo-latin-400-normal.woff2',
  '/fonts/archivo-latin-600-normal.woff2', '/fonts/archivo-latin-800-normal.woff2', '/js/field-sync.js', '/js/field.js',
  '/js/site.js', '/img/srca-logo-lockup.svg', '/img/scra-logo.svg', '/img/favicon-32.png', '/img/icon-192.png',
  '/img/icon-512.png', '/img/apple-touch-icon.png', '/manifest.webmanifest'];
const STATIC = /^\/(css|js|fonts|img|vendor)\/|^\/manifest\.webmanifest$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(path => c.add(new Request(path, { cache: 'reload' })).catch(() => {}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Offline copy of the field page: mark it so the CSS hides the website header, menus and footer,
// leaving only the field app (those links can't open without signal anyway).
async function offlineFieldPage() {
  const hit = await caches.match('/field');
  if (!hit) return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Field app</title><p style="font:18px sans-serif;padding:24px">No signal. Open the field app once while connected, then it works offline.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const html = (await hit.text()).replace('<html lang="en">', '<html lang="en" class="is-offline">');
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/field') {
    e.respondWith(fetch(e.request).then(res => {
      // Only cache a real page (not a redirect to the sign-in screen).
      if (res.ok && !res.redirected) caches.open(CACHE).then(c => c.put('/field', res.clone()));
      return res;
    }).catch(offlineFieldPage));
    return;
  }
  if (STATIC.test(url.pathname)) {
    // Cached copy first (fast on slow data), refreshed in the background when there is signal.
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(e.request, { ignoreSearch: true });
      const fresh = fetch(e.request).then(res => {
        if (res.ok) c.put(url.pathname, res.clone());
        return res;
      }).catch(() => hit || Response.error());
      return hit || fresh;
    }));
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
