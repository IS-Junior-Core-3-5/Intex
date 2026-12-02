// Shared sync code for the field app. Loaded by the page (field.js) AND by the service worker
// (sw.js, via importScripts), so entries and photos can send in the background even after the
// app is closed (Android Chrome "Background Sync"). Both use the same IndexedDB on the phone.
//
// Rules that keep the airplane-mode test safe:
//  - Every entry and photo has a UUID made on the phone; the server ignores UUIDs it already has.
//  - A phone copy is only marked "received" after the server confirms it.
//  - Photos go one at a time, so a dropped connection only re-sends the photo that was cut off.
//  - An edit carries the server version it started from (base_version). If the office changed
//    the entry meanwhile, the server keeps both versions for staff to choose.
self.SRCASync = (() => {
  let dbp;
  function idb() {
    dbp ||= new Promise((resolve, reject) => {
      const req = indexedDB.open('srca-field', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('entries', { keyPath: 'client_uuid' });
        req.result.createObjectStore('photos', { keyPath: 'client_uuid' }).createIndex('entry', 'entry_uuid');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const result = fn(t.objectStore(store));
      t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
      t.onerror = () => reject(t.error);
    });
  }
  const put = (store, value) => tx(store, 'readwrite', s => s.put(value));
  const all = store => tx(store, 'readonly', s => s.getAll());
  const get = (store, key) => tx(store, 'readonly', s => s.get(key));

  // Statuses: saved (on phone), sending, received (office has it), conflict (office has both versions), error.
  const isDone = e => e.status === 'received' || e.status === 'conflict';
  let running = null;

  // Sends everything waiting. Returns { signedOut } so the page can ask the user to sign in.
  function syncAll(onChange = () => {}) {
    running ||= (async () => {
      let signedOut = false;
      try {
        for (const e of (await all('entries')).filter(x => !isDone(x))) {
          e.status = 'sending'; await put('entries', e); onChange();
          const res = await fetch('/api/field/entries', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(e.payload) });
          if (res.status === 401) { e.status = 'saved'; await put('entries', e); signedOut = true; break; }
          if (!res.ok) { e.status = 'error'; e.error = (await res.json().catch(() => ({}))).error || `Server ${res.status}`; await put('entries', e); continue; }
          const body = await res.json();
          e.server = body; e.error = null;
          if (body.consent_id) e.consent_id = body.consent_id;
          let photosOk = true;
          for (const p of (await all('photos')).filter(x => x.entry_uuid === e.client_uuid && !x.sent)) {
            const pr = await fetch('/api/field/photos', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
              body: JSON.stringify({ client_uuid: p.client_uuid, entry_uuid: p.entry_uuid, data: p.data, consent_id: e.consent_id }) });
            if (pr.ok) { p.sent = true; p.data = null; await put('photos', p); } else { photosOk = false; break; }
          }
          e.status = !photosOk ? 'saved' : body.status === 'conflict' ? 'conflict' : 'received';
          e.received_at = photosOk ? new Date().toISOString() : null;
          await put('entries', e);
          onChange();
        }
      } catch (err) {
        // Connection dropped part way. Anything not confirmed stays on the phone for next time.
        for (const e of await all('entries')) if (e.status === 'sending') { e.status = 'saved'; await put('entries', e); }
      } finally {
        running = null;
      }
      return { signedOut };
    })();
    return running;
  }

  return { put, all, get, syncAll, isDone };
})();
