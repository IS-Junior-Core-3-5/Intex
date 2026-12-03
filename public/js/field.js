// SRCA field app: records entries with no signal and syncs them later.
// Storage and sending live in field-sync.js (shared with the service worker, so entries and
// photos also send in the background after the app is closed). This file is the screens.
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

  const { put, all, get, syncAll, isDone } = self.SRCASync;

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
  async function sync() {
    if (!navigator.onLine) { await refreshNet(); return; }
    const { signedOut: out } = await syncAll(render);
    if (out) signedOut = true;
    await refreshNet();
    render();
  }
  // Ask Android to send in the background too, even if the app is closed before signal returns.
  async function queueBackgroundSync() {
    try { const reg = await navigator.serviceWorker.ready; if (reg.sync) await reg.sync.register('srca-sync'); } catch (e) { /* not supported: page sync still runs */ }
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', ev => { if (ev.data === 'srca-synced') { render(); refreshNet(); } });
  let signedOut = false;
  // With no signal, only the field app shows: the website header, menus and footer are hidden
  // (the service worker also marks its offline copy of this page the same way).
  const root = document.documentElement;
  const noSignal = () => !navigator.onLine || root.classList.contains('is-offline');
  if (!navigator.onLine) root.classList.add('is-offline');
  window.addEventListener('offline', () => root.classList.add('is-offline'));
  window.addEventListener('online', () => root.classList.remove('is-offline'));
  async function refreshNet() {
    const waiting = (await all('entries')).filter(e => !isDone(e)).length;
    if (signedOut) return showNet('Sign in to send', false);
    if (noSignal()) return showNet(waiting ? 'No signal. Reports saved on this phone.' : 'No signal. You can still save.', false);
    showNet(waiting ? 'Have signal. Reports waiting to send.' : 'Have signal. All reports sent.', true);
  }
  window.addEventListener('online', sync);
  window.addEventListener('offline', refreshNet);
  setInterval(() => { if (navigator.onLine) sync(); }, 30000);

  // ---------- screens ----------
  let draft = null;
  let step = 0;
  const TYPES = [
    ['visit', 'Log a visit', 'Add a note or photo'],
    ['people served', 'Count people helped', 'Enter how many people you helped'],
    ['business metrics', 'Add business numbers', 'People, hours and money earned'],
    ['story', 'Share a story', 'Ask for permission first'],
  ];
  const typeNames = Object.fromEntries(TYPES.map(([value, title]) => [value, title]));

  async function render() {
    if (draft) return renderStep();
    const entries = (await all('entries')).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const waiting = entries.filter(e => !isDone(e));
    const sent = entries.filter(isDone).slice(0, 10);
    const label = { saved: 'Saved on this phone', sending: 'Sending to the office', received: 'Sent to the office', conflict: 'Office will check', error: 'Needs a fix' };
    const note = e => e.status === 'conflict' ? '. The office changed this entry too; they will keep the right version.' : e.error ? `. ${esc(e.error)}` : '';
    const row = e => `<li><b>${esc(e.project_name)}</b><small>${esc(typeNames[e.payload.entry_type] || e.payload.entry_type)}, ${esc(e.payload.entry_date)}${e.photo_count ? `, ${e.photo_count} photo${e.photo_count > 1 ? 's' : ''}` : ''}${note(e)}</small><span class="q-status q-${e.status}">${label[e.status]}</span>${CAN_RECORD && e.status !== 'sending' ? `<button type="button" class="linkish q-edit" data-edit="${esc(e.client_uuid)}">Edit</button>` : ''}</li>`;
    view.innerHTML = `
      ${CAN_RECORD ? `<h2 style="font-size:20px">Add a report</h2>
      <div class="tiles">${TYPES.map(([k, t, s]) => `<button class="tile" data-new="${k}">${t}<small>${s}</small></button>`).join('')}</div>` : '<p class="notice">This account cannot add reports. Ask an admin for help.</p>'}
      <h2 style="font-size:20px">Waiting to send (${waiting.length})</h2>
      ${waiting.length ? `<ul class="queue">${waiting.map(row).join('')}</ul>` : '<p class="muted">No reports waiting to send.</p>'}
      ${waiting.length ? '<p><button class="btn btn-small" data-sync>Send now</button></p>' : ''}
      ${signedOut ? '<p class="notice"><a href="/field">Sign in again</a> when you have signal. Your reports are safe on this phone.</p>' : ''}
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

  // Edit an entry already on the phone (waiting or sent). Sent entries carry the office's version
  // number, so if the office changed it meanwhile, both versions are kept for staff to choose.
  async function startEdit(uuid) {
    const e = await get('entries', uuid);
    if (!e || e.status === 'sending') return;
    const p = e.payload;
    draft = { client_uuid: e.client_uuid, editing: true, entry_type: p.entry_type, entry_date: p.entry_date, project_id: String(p.project_id),
      latitude: p.latitude, longitude: p.longitude, metrics: { ...(p.metrics || {}) }, note: p.note || '', photos: [],
      consent: { person_name: '', is_minor: false, guardian_name: '', ...(p.consent || {}) }, old_consent_name: p.consent ? p.consent.person_name : '' };
    step = 0;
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
      body = `<h2 class="f-q">How many people did you help?</h2>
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
        <fieldset><legend>Permission to share ${draft.entry_type === 'story' ? 'this story' : 'these photos'}</legend>
          <div class="field"><label for="cname">Name of the person who agreed</label><input type="text" id="cname" value="${esc(draft.consent.person_name)}"></div>
          <label class="check"><input type="checkbox" id="cminor" ${draft.consent.is_minor ? 'checked' : ''}>A child is shown, so a parent or guardian agreed</label>
          <div class="field" ${draft.consent.is_minor ? '' : 'hidden'} id="gwrap"><label for="gname">Parent or guardian's name</label><input type="text" id="gname" value="${esc(draft.consent.guardian_name)}"></div>
          <p class="muted small">If no one agrees, only the office can see the photos.</p>
        </fieldset>` : ''}`;
    } else {
      body = `<h2 class="f-q">${draft.entry_type === 'story' ? 'Write the story' : 'Anything else to note?'}</h2>
        <div class="field"><label for="note">${draft.entry_type === 'story' ? 'Story' : 'Short note (optional)'}</label><textarea id="note">${esc(draft.note)}</textarea></div>
        <p class="notice">Tap Save on this phone. You can close the app after you save. Your report will send when you have signal.</p>`;
    }
    view.innerHTML = `${bar}<div id="err" role="alert"></div>${body}
      <div class="f-foot"><button class="btn" data-back>${step === 0 ? 'Cancel' : 'Back'}</button><button class="btn btn-primary" data-next>${step === s.length - 1 ? 'Save on this phone' : 'Next'}</button></div>`;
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
    const old = draft.editing ? await get('entries', draft.client_uuid) : null;
    const payload = { client_uuid: draft.client_uuid, project_id: Number(draft.project_id), entry_type: draft.entry_type, entry_date: draft.entry_date,
      latitude: draft.latitude, longitude: draft.longitude, note: draft.note, metrics: draft.metrics,
      consent: draft.consent.person_name ? draft.consent : null };
    // Same person as before: reuse the consent record instead of creating a second one.
    if (old && old.consent_id && payload.consent && payload.consent.person_name === draft.old_consent_name) payload.consent_id = old.consent_id;
    // Already sent once: say which office version this edit started from.
    if (old && old.server && old.server.version) payload.base_version = old.server.version;
    await put('entries', { ...(old || {}), client_uuid: draft.client_uuid, payload, project_name: project ? project.name : 'Project', status: 'saved', error: null,
      created_at: old ? old.created_at : new Date().toISOString(), photo_count: (old ? old.photo_count || 0 : 0) + draft.photos.length });
    for (const p of draft.photos) await put('photos', { client_uuid: p.client_uuid, entry_uuid: draft.client_uuid, data: p.data, sent: false });
    draft = null;
    await render();
    await refreshNet();
    queueBackgroundSync();
    sync();
  }

  view.addEventListener('click', async ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.new) return startDraft(t.dataset.new);
    if (t.dataset.edit) return startEdit(t.dataset.edit);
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
