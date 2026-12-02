// SRCA field app: records entries with no signal and syncs them later.
// Storage: IndexedDB on the phone (survives closing the app and restarting the phone).
// Sync: one entry at a time, then its photos. The server ignores anything it already has
// (same UUID), so a sync that is cut off half way can simply run again. Nothing is lost
// or duplicated, which is the airplane-mode acceptance test.
(() => {
  // Opened from the home-screen shortcut: hide the website and admin menus so staff only see the field app.
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) document.documentElement.classList.add('installed-app');
  const main = document.getElementById('main');
  const view = document.getElementById('view');
  const net = document.getElementById('net');
  const PROJECTS = JSON.parse(main.dataset.projects || '[]');
  const CAN_RECORD = main.dataset.canRecord === 'yes';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uuid = () => crypto.randomUUID();
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------- IndexedDB (tiny promise wrapper) ----------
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

  // ---------- photos: resize on the phone so uploads are small (max 1280px JPEG) ----------
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  // ---------- connection status ----------
  function showNet(text, online) {
    net.textContent = text;
    net.classList.toggle('online', online);
  }

  // ---------- sync ----------
  let syncing = false;
  async function sync() {
    if (syncing) return;
    if (!navigator.onLine) { await refreshNet(); return; }
    syncing = true;
    try {
      const entries = (await all('entries')).filter(e => e.status !== 'received');
      for (const e of entries) {
        e.status = 'sending'; await put('entries', e); render();
        const res = await fetch('/api/field/entries', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(e.payload) });
        if (res.status === 401) { e.status = 'saved'; await put('entries', e); showNet('Sign in to send', false); signedOut = true; break; }
        if (!res.ok) { e.status = 'error'; e.error = (await res.json().catch(() => ({}))).error || `Server ${res.status}`; await put('entries', e); continue; }
        const body = await res.json();
        e.server = body; e.consent_id = body.consent_id ?? e.consent_id;
        // Upload this entry's photos; each one is cleared only after the server confirms it.
        const photos = (await all('photos')).filter(p => p.entry_uuid === e.client_uuid && !p.sent);
        let photosOk = true;
        for (const p of photos) {
          const pr = await fetch('/api/field/photos', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
            body: JSON.stringify({ client_uuid: p.client_uuid, entry_uuid: p.entry_uuid, data: p.data, consent_id: e.consent_id }) });
          if (pr.ok) { p.sent = true; p.data = null; await put('photos', p); } else { photosOk = false; break; }
        }
        e.status = photosOk ? 'received' : 'saved';
        e.received_at = photosOk ? new Date().toISOString() : null;
        await put('entries', e);
        render();
      }
    } catch (err) {
      // Lost the connection part way through. Everything not confirmed stays on the phone.
      for (const e of await all('entries')) if (e.status === 'sending') { e.status = 'saved'; await put('entries', e); }
    } finally {
      syncing = false;
      await refreshNet();
      render();
    }
  }
  let signedOut = false;
  async function refreshNet() {
    const waiting = (await all('entries')).filter(e => e.status !== 'received').length;
    if (signedOut) return showNet('Sign in to send', false);
    if (!navigator.onLine) return showNet(waiting ? `Offline, ${waiting} saved on phone` : 'Offline', false);
    showNet(waiting ? `Online, sending ${waiting}` : 'Online, all sent', true);
  }
  window.addEventListener('online', sync);
  window.addEventListener('offline', refreshNet);
  setInterval(() => { if (navigator.onLine) sync(); }, 30000);

  // ---------- screens ----------
  let draft = null;
  let step = 0;
  const TYPES = [
    ['visit', 'Project visit', 'Notes, GPS, photos'],
    ['people served', 'People served', 'Count of people'],
    ['business metrics', 'Business numbers', 'Staff, hours, revenue'],
    ['story', 'Story', 'Needs consent'],
  ];

  async function render() {
    if (draft) return renderStep();
    const entries = (await all('entries')).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const waiting = entries.filter(e => e.status !== 'received');
    const sent = entries.filter(e => e.status === 'received').slice(0, 10);
    const label = { saved: 'Saved on phone', sending: 'Sending', received: 'Received by office', error: 'Needs a fix' };
    const row = e => `<li><b>${esc(e.project_name)}</b><small>${esc(e.payload.entry_type)}, ${esc(e.payload.entry_date)}${e.photo_count ? `, ${e.photo_count} photo${e.photo_count > 1 ? 's' : ''}` : ''}${e.error ? `. ${esc(e.error)}` : ''}</small><span class="q-status q-${e.status}">${label[e.status]}</span></li>`;
    view.innerHTML = `
      ${CAN_RECORD ? `<h2 style="font-size:20px">Record something</h2>
      <div class="tiles">${TYPES.map(([k, t, s]) => `<button class="tile" data-new="${k}">${t}<small>${s}</small></button>`).join('')}</div>` : '<p class="notice">Viewers can see entries but not record them.</p>'}
      <h2 style="font-size:20px">Waiting to send (${waiting.length})</h2>
      ${waiting.length ? `<ul class="queue">${waiting.map(row).join('')}</ul>` : '<p class="muted">Nothing waiting. Entries you save appear here until the office receives them.</p>'}
      ${waiting.length ? '<p><button class="btn btn-small" data-sync>Send now</button></p>' : ''}
      ${signedOut ? '<p class="notice">Your sign-in expired. <a href="/field">Sign in again</a> while you have signal; your saved entries stay on this phone.</p>' : ''}
      <h2 style="font-size:20px">Sent recently</h2>
      ${sent.length ? `<ul class="queue">${sent.map(row).join('')}</ul>` : '<p class="muted">Nothing sent yet.</p>'}`;
  }

  function startDraft(type) {
    draft = { client_uuid: uuid(), entry_type: type, entry_date: today(), project_id: '', metrics: {}, note: '', photos: [], consent: { person_name: '', is_minor: false, guardian_name: '' } };
    step = 0;
    // Location is captured in the background (GPS works without signal).
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(p => { if (draft) { draft.latitude = +p.coords.latitude.toFixed(5); draft.longitude = +p.coords.longitude.toFixed(5); } }, () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    }
    render();
  }

  const steps = () => ['where', ...(draft.entry_type === 'people served' || draft.entry_type === 'business metrics' ? ['numbers'] : []), 'photos', 'note'];

  function renderStep() {
    const s = steps();
    const name = s[step];
    const bar = `<div class="f-steps" aria-hidden="true">${s.map((_, i) => `<span class="${i <= step ? 'on' : ''}"></span>`).join('')}</div><p class="muted small">Step ${step + 1} of ${s.length}</p>`;
    let body = '';
    if (name === 'where') {
      body = `<h2 class="f-q">Which project is this for?</h2>
        <div class="field"><label for="project">Project or business</label><select id="project"><option value="">Choose a project</option>${PROJECTS.map(p => `<option value="${p.id}" ${String(draft.project_id) === String(p.id) ? 'selected' : ''}>${esc(p.name)} (${esc(p.province)})</option>`).join('')}</select></div>
        <div class="field"><label for="date">Date</label><input type="date" id="date" value="${esc(draft.entry_date)}" max="${today()}"></div>
        <p class="muted small">${draft.latitude ? `Location saved: ${draft.latitude}, ${draft.longitude}` : 'Getting your location. You can carry on.'}</p>`;
    } else if (name === 'numbers' && draft.entry_type === 'people served') {
      body = `<h2 class="f-q">How many people were served?</h2>
        <div class="stepper"><button type="button" data-inc="-1" aria-label="Subtract one">−</button><label class="sr" for="n">People served</label><input type="number" id="n" inputmode="numeric" min="0" value="${draft.metrics.people_served ?? 0}"><button type="button" data-inc="1" aria-label="Add one">+</button></div>
        <p class="muted">Count everyone who was helped, including children.</p>`;
    } else if (name === 'numbers') {
      const f = (k, l, h) => `<div class="field"><label for="${k}">${l}<span class="hint">${h}</span></label><input type="number" id="${k}" inputmode="decimal" min="0" value="${draft.metrics[k] ?? ''}"></div>`;
      body = `<h2 class="f-q">Business numbers</h2>${f('employees', 'People employed', 'Right now')}${f('hours_worked', 'Hours worked', 'This month, all staff')}${f('monthly_revenue', 'Revenue this month', 'In Solomon dollars (SBD)')}`;
    } else if (name === 'photos') {
      body = `<h2 class="f-q">Add photos</h2>
        <p class="muted">Optional. Photos are made smaller on your phone so they use less data.</p>
        <div class="field"><label for="photo" class="btn">Take or choose a photo</label><input type="file" id="photo" accept="image/*" capture="environment" class="sr"></div>
        <div class="thumbs">${draft.photos.map((p, i) => `<img src="${p.data}" alt="Photo ${i + 1}">`).join('')}</div>
        ${draft.photos.length || draft.entry_type === 'story' ? `
        <fieldset><legend>Consent ${draft.entry_type === 'story' ? 'for this story' : 'for these photos'}</legend>
          <div class="field"><label for="cname">Name of the person who agreed</label><input type="text" id="cname" value="${esc(draft.consent.person_name)}"></div>
          <label class="check"><input type="checkbox" id="cminor" ${draft.consent.is_minor ? 'checked' : ''}>A child is shown, so a parent or guardian agreed</label>
          <div class="field" ${draft.consent.is_minor ? '' : 'hidden'} id="gwrap"><label for="gname">Parent or guardian's name</label><input type="text" id="gname" value="${esc(draft.consent.guardian_name)}"></div>
          <p class="muted small">Without a name here, photos are kept for the office but never shown publicly.</p>
        </fieldset>` : ''}`;
    } else {
      body = `<h2 class="f-q">${draft.entry_type === 'story' ? 'Write the story' : 'Anything else to note?'}</h2>
        <div class="field"><label for="note">${draft.entry_type === 'story' ? 'Story' : 'Short note (optional)'}</label><textarea id="note">${esc(draft.note)}</textarea></div>
        <p class="notice">Your entry is saved on this phone and sends to the office the next time you have signal. You can close the app safely.</p>`;
    }
    view.innerHTML = `${bar}<div id="err" role="alert"></div>${body}
      <div class="f-foot"><button class="btn" data-back>${step === 0 ? 'Cancel' : 'Back'}</button><button class="btn btn-primary" data-next>${step === s.length - 1 ? 'Save entry on phone' : 'Next'}</button></div>`;
  }

  // Copy what's on screen into the draft, and say what's missing.
  function collect() {
    const v = id => document.getElementById(id)?.value;
    const s = steps()[step];
    if (s === 'where') {
      draft.project_id = v('project'); draft.entry_date = v('date') || today();
      if (!draft.project_id) return 'Choose a project.';
    }
    if (s === 'numbers') {
      if (draft.entry_type === 'people served') draft.metrics.people_served = Math.max(0, Number(v('n') || 0));
      else ['employees', 'hours_worked', 'monthly_revenue'].forEach(k => { const x = v(k); draft.metrics[k] = x === '' ? null : Math.max(0, Number(x)); });
    }
    if (s === 'photos' && document.getElementById('cname')) {
      draft.consent.person_name = v('cname').trim();
      draft.consent.is_minor = document.getElementById('cminor').checked;
      draft.consent.guardian_name = (v('gname') || '').trim();
      if (draft.entry_type === 'story' && !draft.consent.person_name) return 'A story needs the name of the person who agreed to share it.';
      if (draft.consent.is_minor && !draft.consent.guardian_name) return "Enter the parent or guardian's name.";
    }
    if (s === 'note') {
      draft.note = v('note');
      if (draft.entry_type === 'story' && String(draft.note).trim().length < 20) return 'Write at least a couple of sentences for the story.';
    }
    return null;
  }

  async function saveDraft() {
    const project = PROJECTS.find(p => String(p.id) === String(draft.project_id));
    const payload = { client_uuid: draft.client_uuid, project_id: Number(draft.project_id), entry_type: draft.entry_type, entry_date: draft.entry_date,
      latitude: draft.latitude, longitude: draft.longitude, note: draft.note, metrics: draft.metrics,
      consent: draft.consent.person_name ? draft.consent : null };
    await put('entries', { client_uuid: draft.client_uuid, payload, project_name: project ? project.name : 'Project', status: 'saved', created_at: new Date().toISOString(), photo_count: draft.photos.length });
    for (const p of draft.photos) await put('photos', { client_uuid: p.client_uuid, entry_uuid: draft.client_uuid, data: p.data, sent: false });
    draft = null;
    await render();
    await refreshNet();
    sync();
  }

  view.addEventListener('click', async ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.new) return startDraft(t.dataset.new);
    if ('sync' in t.dataset) { signedOut = false; return sync(); }
    if (t.dataset.inc) { const n = document.getElementById('n'); n.value = Math.max(0, Number(n.value || 0) + Number(t.dataset.inc)); return; }
    if ('back' in t.dataset) { collect(); if (step === 0) { draft = null; return render(); } step--; return renderStep(); }
    if ('next' in t.dataset) {
      const problem = collect();
      if (problem) { document.getElementById('err').innerHTML = `<p class="error-summary">${esc(problem)}</p>`; return; }
      if (step < steps().length - 1) { step++; return renderStep(); }
      return saveDraft();
    }
  });
  view.addEventListener('change', async ev => {
    if (ev.target.id === 'photo' && ev.target.files[0]) {
      collect();
      draft.photos.push({ client_uuid: uuid(), data: await shrink(ev.target.files[0]) });
      renderStep();
    }
    if (ev.target.id === 'cminor') document.getElementById('gwrap').hidden = !ev.target.checked;
  });

  // "Install app" button. Chrome on Android hands us an install prompt (beforeinstallprompt);
  // we keep it and show it when the button is pressed. iPhones have no prompt, so the button
  // explains Share → Add to Home Screen instead. Hidden once the app is installed.
  const installBtn = document.getElementById('install-app');
  const installHelp = document.getElementById('install-help');
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let installPrompt = null;
  if (installBtn && !installed) {
    installBtn.hidden = false;
    addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
    installBtn.addEventListener('click', async () => {
      if (installPrompt) {
        installPrompt.prompt();
        const { outcome } = await installPrompt.userChoice;
        installPrompt = null;
        if (outcome === 'accepted') installBtn.hidden = true;
        return;
      }
      // Fixed text only (no user data), so innerHTML is safe here.
      installHelp.innerHTML = /iphone|ipad|ipod/i.test(navigator.userAgent)
        ? '<strong class="f-install-title">To install the field app on iPhone:</strong><ol><li>Open this page in <b>Safari</b>.</li><li>Tap <b>Share</b> (square with an arrow).</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>'
        : '<strong class="f-install-title">To install the field app:</strong><ol><li>Tap <b>⋮</b> at the top right of Chrome.</li><li>Tap <b>Install app</b> (or <b>Add to Home screen</b>).</li></ol>';
      installHelp.hidden = false;
    });
    addEventListener('appinstalled', () => { installBtn.hidden = true; installHelp.hidden = true; });
  }

  // Offline support: the service worker keeps this page and its files on the phone.
  // Scope is /field only, so the cache never serves old files to the public website.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/field' });
  render().then(refreshNet).then(sync);
})();
