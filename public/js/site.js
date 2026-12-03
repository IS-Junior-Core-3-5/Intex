// Small progressive enhancements. Every page still works without JavaScript.
// Older versions registered the offline worker for the whole site, which could serve stale
// menu code. Remove that one; the field app registers its own, limited to /field.
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(regs => regs
  .filter(reg => new URL(reg.scope).pathname === '/').forEach(reg => reg.unregister())).catch(() => {});

document.addEventListener('DOMContentLoaded', () => {
  const homeStats = document.querySelector('.home-results .impact-stats');
  if (homeStats && 'IntersectionObserver' in window && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      homeStats.classList.add('impact-stats-enter');
      observer.disconnect();
    });
    observer.observe(homeStats);
  }

  document.querySelectorAll('form[action="/admin/logout"]').forEach(form => form.addEventListener('submit', () => {
    sessionStorage.removeItem('srca-edit-mode');
    sessionStorage.removeItem('srca-edit-session');
  }));
  const editToggle = document.getElementById('edit-mode-toggle');
  const pageRoot = document.querySelector('main');
  // Fixed labels still occupy their original slots so published edits keep their keys.
  const genericTargets = pageRoot ? [...pageRoot.querySelectorAll('.page-head,h1,h2,h3,h4,p,li,button,a,figcaption,span,img')]
    .filter(el => !el.closest('.site-head') && !el.hasAttribute('data-page-edit-skip') &&
      (el.classList.contains('page-head') || el.tagName === 'IMG' || (el.children.length === 0 && el.textContent.trim())))
    .filter((el, index) => {
      if (el.hasAttribute('data-page-edit-fixed')) return false;
      el.dataset.pageEditKey = `element-${index}`;
      return true;
    }) : [];
  // Public visitors do not get the staff toolbar, but they still need the
  // published inline page values (especially image source and crop settings).
  // The editor path below adds session drafts on top of these published values.
  if (!editToggle && !/^\/(admin|field)(\/|$)/.test(location.pathname)) {
    if (genericTargets.length) fetch(`/admin/inline-edit/page-values?path=${encodeURIComponent(location.pathname)}&preview=0`, { cache: 'no-store' })
      .then(response => response.ok ? response.json() : {}).then(values => genericTargets.forEach(el => {
        const value = values[el.dataset.pageEditKey];
        if (typeof value === 'string' && !el.dataset.inlineEdit && el.tagName !== 'IMG' && el.children.length === 0) el.textContent = value;
        const image = el.tagName === 'IMG' ? el : el.querySelector('.page-head-photo');
        if (!image || !value?.src) return;
        image.removeAttribute('srcset');
        image.src = value.src;
        const zoom = Number(value.zoom) || 1;
        const x = Number.isFinite(Number(value.x)) ? Number(value.x) : 50;
        const y = Number.isFinite(Number(value.y)) ? Number(value.y) : 50;
        image.style.setProperty('--image-zoom', zoom);
        image.style.setProperty('--crop-shift-x', `${(50 - x) * (zoom - 1)}%`);
        image.style.setProperty('--crop-shift-y', `${(50 - y) * (zoom - 1)}%`);
        image.style.setProperty('object-position', `${x}% ${y}%`, 'important');
        image.style.transform = 'translate(var(--crop-shift-x,0%),var(--crop-shift-y,0%)) scale(var(--image-zoom,1))';
      })).catch(() => {});
  }
  if (editToggle) {
    const status = document.getElementById('edit-mode-status');
    const publicPath = !/^\/(admin|field)(\/|$)/.test(location.pathname);
    if (!publicPath) { sessionStorage.removeItem('srca-edit-mode'); sessionStorage.removeItem('srca-edit-session'); }
    let enabled = publicPath && sessionStorage.getItem('srca-edit-mode') === 'on';
    const newEditSessionId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    let editSessionId = enabled ? sessionStorage.getItem('srca-edit-session') : '';
    if (enabled && !/^[a-f0-9]{32}$/.test(editSessionId || '')) {
      editSessionId = newEditSessionId();
      sessionStorage.setItem('srca-edit-session', editSessionId);
    }
    const setMode = () => {
      document.body.classList.toggle('inline-edit-mode', enabled);
      editToggle.setAttribute('aria-pressed', String(enabled));
      editToggle.textContent = enabled ? 'Exit edit mode' : 'Edit mode';
      status.textContent = '';
    };
    const pendingDraftSaves = new Set();
    const cropSaveFlushers = [];
    let draftSaveFailed = false;
    const saveDraftRequest = (url, options) => {
      const request = fetch(url, options);
      pendingDraftSaves.add(request);
      request.then(response => {
        if (!response.ok) draftSaveFailed = true;
        pendingDraftSaves.delete(request);
      }, () => {
        draftSaveFailed = true;
        pendingDraftSaves.delete(request);
      });
      return request;
    };
    setMode();
    const savePageChanges = document.getElementById('save-page-changes');
    if (savePageChanges) {
      savePageChanges.hidden = !enabled;
      savePageChanges.addEventListener('click', async () => {
        savePageChanges.disabled = true;
        try {
          draftSaveFailed = false;
          for (const flush of cropSaveFlushers) flush();
          await Promise.resolve();
          while (pendingDraftSaves.size) await Promise.all([...pendingDraftSaves]);
          if (draftSaveFailed) { status.textContent = 'A change could not be saved as a draft. Fix the save error before publishing.'; return; }
          const response = await fetch('/admin/inline-edit/publish-page', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, body: JSON.stringify({ path: location.pathname, sessionId: editSessionId }) });
          if (!response.ok) { status.textContent = 'There are no page edits ready to publish.'; return; }
          status.textContent = 'Changes saved and published.';
          sessionStorage.setItem('srca-edit-session', newEditSessionId());
          location.reload();
        } catch { status.textContent = 'Could not save changes.'; }
        finally { savePageChanges.disabled = false; }
      });
    }
    const pagePath = location.pathname;
    const applyImageCrop = (img, zoom, x, y) => {
      img.style.setProperty('--image-zoom', zoom);
      img.style.setProperty('--crop-shift-x', `${(50 - x) * (zoom - 1)}%`);
      img.style.setProperty('--crop-shift-y', `${(50 - y) * (zoom - 1)}%`);
      img.style.setProperty('object-position', `${x}% ${y}%`, 'important');
      img.style.transform = 'translate(var(--crop-shift-x,0%),var(--crop-shift-y,0%)) scale(var(--image-zoom,1))';
      img.dataset.cropX = x; img.dataset.cropY = y;
    };
    const setImageSource = (img, src) => {
      img.removeAttribute('srcset');
      img.src = src;
    };
    const containImage = img => {
      if (img.parentElement?.classList.contains('image-crop-frame')) {
        if (img.dataset.pageEditKey) img.parentElement.classList.add('page-image-edit-frame');
        return img.parentElement;
      }
      const style = getComputedStyle(img);
      // Banner photos already fill a positioned, clipped page section. Wrapping
      // them in another absolutely positioned frame changes their containing
      // block and can stretch the image. Keep those images in their original
      // frame and apply zoom/crop to the image itself.
      if (style.position === 'absolute' || style.position === 'fixed') return img.parentElement;
      const rect = img.getBoundingClientRect();
      const frame = document.createElement('span');
      frame.className = 'image-crop-frame';
      if (img.dataset.pageEditKey) frame.classList.add('page-image-edit-frame');
      frame.style.cssText = `display:${style.display === 'inline' ? 'inline-block' : 'block'};position:relative;overflow:hidden;vertical-align:${style.verticalAlign};width:${rect.width}px;height:${rect.height}px;max-width:100%;`;
      img.parentNode.insertBefore(frame, img);
      frame.appendChild(img);
      img.style.cssText += `;position:absolute!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;margin:0!important;opacity:${style.opacity}!important;object-fit:${style.objectFit}!important;object-position:${style.objectPosition}!important;transform:translate(var(--crop-shift-x,0%),var(--crop-shift-y,0%)) scale(var(--image-zoom,1));transform-origin:center;`;
      return frame;
    };
    genericTargets.forEach(el => {
      el.dataset.pageEditOriginal = el.textContent;
      // Image edits are loaded from the published page values below. Keep the
      // template image hidden until that request completes so visitors never
      // see an outdated photo while the replacement is being applied.
      if (el.tagName === 'IMG' && !el.dataset.publishedImage) el.classList.add('page-image-pending');
    });
    if (genericTargets.length) fetch(`/admin/inline-edit/page-values?path=${encodeURIComponent(pagePath)}&preview=${enabled ? '1' : '0'}&sessionId=${encodeURIComponent(editSessionId || '')}`)
      .then(response => response.ok ? response.json() : {}).then(values => genericTargets.forEach(el => {
        const value = values[el.dataset.pageEditKey];
        if (typeof value === 'string' && !el.dataset.inlineEdit && el.tagName !== 'IMG' && el.children.length === 0) {
          el.textContent = value;
          el.dataset.pageEditOriginal = value;
        }
        const image = el.tagName === 'IMG' ? el : el.querySelector('.page-head-photo');
        if (image && value?.src) {
          containImage(image);
          setImageSource(image, value.src);
          applyImageCrop(image, value.zoom, value.x, value.y);
        }
      })).catch(() => {}).finally(() => {
        genericTargets.filter(el => el.tagName === 'IMG').forEach(el => el.classList.remove('page-image-pending'));
      });
    if (enabled) {
      const sectionSlugs = [...new Set([...document.querySelectorAll('[data-inline-edit]')].map(el => el.dataset.inlineEdit.split('.')[0]))];
      sectionSlugs.forEach(slug => fetch(`/admin/inline-edit/section-values?section=${encodeURIComponent(slug)}&sessionId=${encodeURIComponent(editSessionId)}`).then(response => response.ok ? response.json() : {}).then(values => {
        const elements = [...document.querySelectorAll(`[data-inline-edit^="${slug}."]`)];
        const fields = [...new Set(elements.map(el => el.dataset.inlineEdit.slice(slug.length + 1)))];
        fields.forEach(field => {
          if (typeof values[field] !== 'string') return;
          const group = elements.filter(el => el.dataset.inlineEdit === `${slug}.${field}`);
          const parts = values[field].split(/\r?\n/).filter(Boolean);
          group.forEach((el, i) => { el.textContent = group.length > 1 ? (parts[i] ?? parts[parts.length - 1] ?? '') : values[field]; });
        });
      }).catch(() => {}));
    }
    const photoTools = document.querySelector('.hero-photo-tools');
    if (photoTools) photoTools.hidden = true;
    const photoButton = document.getElementById('choose-hero-photo');
    const photoPicker = document.getElementById('hero-photo-picker');
    if (photoButton && photoPicker) {
      photoButton.addEventListener('click', async () => {
        photoButton.disabled = true;
        photoButton.textContent = 'Loading photos…';
        try {
          const response = await fetch('/admin/inline-edit/photos');
          if (!response.ok) throw new Error('Photo list unavailable');
          const photos = await response.json();
          photoPicker.replaceChildren(new Option('Choose a photo', ''));
          photos.forEach(photo => photoPicker.add(new Option(`#${photo.photo_id} · ${photo.project}${photo.caption ? ` — ${photo.caption}` : ''}`, photo.photo_id)));
          photoPicker.hidden = false;
          status.textContent = photos.length ? 'Choose an approved photo with active consent for the homepage banner.' : 'No approved photos with active consent are available.';
        } catch { status.textContent = 'Could not load consented photos.'; }
        finally { photoButton.disabled = false; photoButton.textContent = 'Choose a consented photo'; }
      });
      photoPicker.addEventListener('change', async () => {
        if (!photoPicker.value) return;
        photoPicker.disabled = true;
        try {
          const response = await fetch('/admin/inline-edit', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content },
            body: JSON.stringify({ section: 'home-details', field: 'heroPhotoId', value: photoPicker.value, sessionId: editSessionId }),
          });
          if (!response.ok) throw new Error('Photo save failed');
          status.textContent = `Banner photo saved as draft (version ${(await response.json()).version}).`;
        } catch { status.textContent = 'Could not save the banner photo.'; }
        finally { photoPicker.disabled = false; }
      });
    }
    const imageUpload = document.getElementById('hero-photo-upload');
    if (imageUpload) imageUpload.addEventListener('change', async () => {
      const file = imageUpload.files?.[0];
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
        status.textContent = 'Choose a JPEG, PNG, or WebP image up to 2 MB.';
        imageUpload.value = '';
        return;
      }
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      status.textContent = 'Saving uploaded banner as a draft…';
      try {
        const response = await saveDraftRequest('/admin/inline-edit', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content },
          body: JSON.stringify({ section: 'home-details', field: 'heroImageData', value: data, sessionId: editSessionId }),
        });
        if (!response.ok) throw new Error('Upload failed');
        status.textContent = `Banner image saved as draft (version ${(await response.json()).version}). Publish the draft to put it live.`;
      } catch { status.textContent = 'Upload could not be saved. Try an image under 2 MB.'; }
      imageUpload.value = '';
    });
    const cover = document.querySelector('.home-hero');
    const cropControls = [
      ['hero-zoom', 'heroZoom', '--hero-zoom', value => value],
      ['hero-x', 'heroPositionX', '--hero-x', value => `${value}%`],
      ['hero-y', 'heroPositionY', '--hero-y', value => `${value}%`],
    ];
    cropControls.forEach(([id, field, cssVar, format]) => {
      const input = document.getElementById(id);
      if (!input || !cover) return;
      let saveTimer;
      const saveCrop = async () => {
        saveTimer = null;
        status.textContent = 'Saving banner crop draft…';
        try {
          const response = await saveDraftRequest('/admin/inline-edit', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content },
            body: JSON.stringify({ section: 'home-details', field, value: input.value, sessionId: editSessionId }),
          });
          if (!response.ok) throw new Error('Save failed');
          status.textContent = `Banner crop saved as draft (version ${(await response.json()).version}).`;
        } catch { status.textContent = 'Could not save banner crop.'; }
      };
      cropSaveFlushers.push(() => {
        if (!saveTimer) return;
        clearTimeout(saveTimer);
        void saveCrop();
      });
      input.addEventListener('input', () => {
        cover.style.setProperty(cssVar, format(input.value));
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveCrop, 500);
      });
    });
    editToggle.addEventListener('click', () => {
      if (enabled) {
        sessionStorage.removeItem('srca-edit-mode');
        sessionStorage.removeItem('srca-edit-session');
        location.reload();
      } else {
        sessionStorage.setItem('srca-edit-session', newEditSessionId());
        sessionStorage.setItem('srca-edit-mode', 'on');
        if (publicPath) location.reload();
        else location.assign('/');
      }
    });
    document.addEventListener('click', event => {
      if (!enabled || !publicPath || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest('a[href]');
      if (!link || link.target || link.hasAttribute('download')) return;
      if (pageRoot?.contains(link)) { event.preventDefault(); return; }
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || /^\/(admin|field)(\/|$)/.test(url.pathname)) return;
      event.preventDefault();
      location.assign(url.href);
    });
    document.addEventListener('click', event => {
      if (!document.body.classList.contains('inline-edit-mode') || !pageRoot) return;
      const banner = event.target.closest('[data-banner-edit]');
      let target = banner || event.target.closest('[data-page-edit-key]');
      if (!target || (!banner && target.dataset.inlineEdit)) return;
      event.preventDefault();
      if (banner) {
        const image = banner.querySelector('.home-hero-photo, .page-head-photo');
        if (!image) return;
        target = image;
      }
      if (target.classList.contains('page-head')) {
        const image = target.querySelector('.page-head-photo');
        if (!image) return;
        target = image;
      }
      if (target.tagName === 'IMG') {
        containImage(target);
        let panel = document.getElementById('page-image-editor');
        if (!panel) {
          panel = document.createElement('div'); panel.id = 'page-image-editor'; panel.className = 'hero-photo-tools';
          panel.innerHTML = '<h2>Photo settings</h2><p>The bright outlined area will appear on the site. The dimmed area will be cropped out.</p><div class="photo-crop-map"><img data-crop-map alt="Full photo with the visible crop area outlined"><div data-crop-window></div></div><label>Upload image<input type="file" accept="image/jpeg,image/png,image/webp"></label><label>Zoom<input type="range" min="1" max="2" step="0.05" value="1" data-img-zoom></label><label>Horizontal crop<input type="range" min="0" max="100" value="50" data-img-x></label><label>Vertical crop<input type="range" min="0" max="100" value="50" data-img-y></label><p data-photo-status role="status"></p><div class="photo-editor-actions"><button type="button" data-img-save>Save to draft</button><button type="button" data-img-cancel>Cancel</button></div>';
          panel.addEventListener('click', async actionEvent => {
            const image = panel._activeTarget;
            if (actionEvent.target.closest('[data-img-cancel]')) {
              actionEvent.preventDefault();
              setImageSource(image, panel._original.src);
              if (panel._original.srcset) image.setAttribute('srcset', panel._original.srcset);
              applyImageCrop(image, panel._original.zoom, panel._original.x, panel._original.y);
              panel.hidden = true; return;
            }
            if (!actionEvent.target.closest('[data-img-save]')) return;
            actionEvent.preventDefault();
            const save = actionEvent.target.closest('[data-img-save]'); save.disabled = true;
            try {
              const payload = { path: panel.dataset.path, key: panel.dataset.key, value: { src: panel._imageData, zoom: Number(panel.querySelector('[data-img-zoom]').value), x: Number(panel.querySelector('[data-img-x]').value), y: Number(panel.querySelector('[data-img-y]').value) }, sessionId: editSessionId };
              const response = await saveDraftRequest('/admin/inline-edit/page-draft', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, body: JSON.stringify(payload) });
              panel.querySelector('[data-photo-status]').textContent = response.ok ? 'Photo draft saved.' : `Save failed (HTTP ${response.status}).`;
              if (response.ok) panel.hidden = true;
            } catch { panel.querySelector('[data-photo-status]').textContent = 'Photo save request failed.'; }
            finally { save.disabled = false; }
          });
          panel.addEventListener('input', inputEvent => {
            const image = panel._activeTarget;
            if (!inputEvent.target.matches('[data-img-zoom],[data-img-x],[data-img-y]')) return;
            const zoom = Number(panel.querySelector('[data-img-zoom]').value), x = Number(panel.querySelector('[data-img-x]').value), y = Number(panel.querySelector('[data-img-y]').value);
            applyImageCrop(image, zoom, x, y);
            const map = panel.querySelector('.photo-crop-map'), crop = panel.querySelector('[data-crop-window]');
            const imageRatio = panel._naturalRatio || panel._targetRatio, targetRatio = panel._targetRatio;
            const width = Math.min(1, (imageRatio > targetRatio ? targetRatio / imageRatio : 1) / zoom);
            const height = Math.min(1, (imageRatio < targetRatio ? imageRatio / targetRatio : 1) / zoom);
            map.style.aspectRatio = `${imageRatio}`;
            Object.assign(crop.style, { width: `${width * 100}%`, height: `${height * 100}%`, left: `${(1 - width) * x}%`, top: `${(1 - height) * y}%` });
            panel.querySelector('[data-photo-status]').textContent = 'Previewing changes. Save or Cancel.';
          });
          panel.querySelector('input[type="file"]').addEventListener('change', () => {
            const file = panel.querySelector('input[type="file"]').files[0];
            if (!file) return;
            if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { panel.querySelector('[data-photo-status]').textContent = 'Choose JPEG, PNG, or WebP up to 2 MB.'; return; }
            const reader = new FileReader();
            reader.onload = () => { panel._imageData = reader.result; setImageSource(panel._activeTarget, reader.result); const mapImage = panel.querySelector('[data-crop-map]'); mapImage.src = reader.result; mapImage.onload = () => { panel._naturalRatio = mapImage.naturalWidth / Math.max(mapImage.naturalHeight, 1); panel.querySelector('[data-img-zoom]').dispatchEvent(new Event('input', { bubbles: true })); }; panel.querySelector('[data-photo-status]').textContent = 'Previewing upload. Save or Cancel.'; };
            reader.readAsDataURL(file);
          });
          document.body.append(panel);
        }
        panel.hidden = false; panel.dataset.key = target.dataset.pageEditKey; panel.dataset.path = pagePath;
        const file = panel.querySelector('input[type=file]'), zoom = panel.querySelector('[data-img-zoom]'), x = panel.querySelector('[data-img-x]'), y = panel.querySelector('[data-img-y]');
        const photoStatus = panel.querySelector('[data-photo-status]');
        containImage(target);
        panel._activeTarget = target;
        const currentSrc = target.getAttribute('src');
        panel._imageData = currentSrc.startsWith('data:') ? currentSrc : new URL(currentSrc, location.href).pathname;
        const rect = target.getBoundingClientRect(); panel._targetRatio = rect.width / Math.max(rect.height, 1);
        const mapImage = panel.querySelector('[data-crop-map]');
        mapImage.src = target.src;
        panel._naturalRatio = target.naturalWidth / Math.max(target.naturalHeight, 1);
        mapImage.onload = () => { panel._naturalRatio = mapImage.naturalWidth / Math.max(mapImage.naturalHeight, 1); zoom.dispatchEvent(new Event('input', { bubbles: true })); };
        const imagePosition = getComputedStyle(target).objectPosition.split(/\s+/).map(value => parseFloat(value) || 50);
        panel._original = { src: target.src, zoom: Number(target.style.getPropertyValue('--image-zoom') || 1), x: Number(target.dataset.cropX || imagePosition[0] || 50), y: Number(target.dataset.cropY || imagePosition[1] || 50), srcset: target.getAttribute('srcset') };
        zoom.value = panel._original.zoom;
        x.value = panel._original.x; y.value = panel._original.y;
        zoom.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      target.contentEditable = 'true';
      target.classList.add('inline-edit-active');
      target.focus();
      const done = async () => {
        target.contentEditable = 'false';
        target.classList.remove('inline-edit-active');
        if (target.textContent === target.dataset.pageEditOriginal) return;
        const response = await saveDraftRequest('/admin/inline-edit/page-draft', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, body: JSON.stringify({ path: pagePath, key: target.dataset.pageEditKey, value: target.textContent.trim(), sessionId: editSessionId }) });
        if (response.ok) { const result = await response.json(); status.textContent = `Draft saved (version ${result.version}).`; target.dataset.pageEditOriginal = target.textContent; }
        else status.textContent = `Could not save this page edit (HTTP ${response.status}).`;
      };
      target.addEventListener('blur', done, { once: true });
    }, true);
    document.addEventListener('click', async event => {
      if (!document.body.classList.contains('inline-edit-mode')) return;
      if (!publicPath) return;
      const target = event.target.closest('[data-inline-edit]');
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (target.dataset.editing === 'true' || target.dataset.saving === 'true') return;
      target.dataset.editing = 'true';
      const original = target.textContent.trim();
      target.dataset.original = original;
      target.contentEditable = 'true';
      target.classList.add('inline-edit-active');
      target.focus();
      const save = async () => {
        target.contentEditable = 'false'; target.classList.remove('inline-edit-active');
        delete target.dataset.editing;
        const value = target.textContent.trim();
        if (value === original) return;
        const [section, field] = target.dataset.inlineEdit.split('.');
        const response = await saveDraftRequest('/admin/inline-edit', { method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':document.querySelector('meta[name="csrf-token"]').content}, body:JSON.stringify({section,field,value,sessionId:editSessionId}) });
        status.textContent = response.ok ? 'Draft saved.' : `Could not save text draft (HTTP ${response.status}).`;
      };
      target.addEventListener('blur', save, { once: true });
      return;
    }, true);
  }
  const password = document.getElementById('password');
  const showPassword = document.getElementById('show-password');
  if (password && showPassword) showPassword.addEventListener('change', () => {
    password.type = showPassword.checked ? 'text' : 'password';
  });

  // Phones: data tables become stacked cards; each cell gets its column name as a label.
  document.querySelectorAll('table.data').forEach(table => {
    const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { if (heads[i]) td.dataset.label = heads[i]; }));
  });

  const btn = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  const dropdown = nav?.querySelector('.nav-dropdown');
  const toggle = dropdown?.querySelector('.nav-dropdown-button');
  const submenu = dropdown?.querySelector('.nav-dropdown-menu');
  let openedByButton = false;

  function setDropdown(open) {
    dropdown.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (!open) openedByButton = false;
  }

  function setMenu(open) {
    nav.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (!open && toggle) setDropdown(false);
  }

  if (btn && nav) {
    btn.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
    nav.parentElement.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !nav.classList.contains('open')) return;
      setMenu(false);
      btn.focus();
    });
  }

  // Our work submenu: support touch, keyboard, and pointer users.
  if (toggle) {
    dropdown.classList.add('disclosure-ready');
    toggle.addEventListener('click', () => {
      openedByButton = !dropdown.classList.contains('open');
      setDropdown(openedByButton);
    });
    dropdown.querySelector('.nav-dropdown-label a').addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse' && matchMedia('(min-width: 1024px)').matches) setDropdown(true);
    });
    dropdown.addEventListener('pointerleave', () => {
      if (!openedByButton && !submenu.contains(document.activeElement)) setDropdown(false);
    });
    dropdown.addEventListener('focusout', event => {
      if (!dropdown.contains(event.relatedTarget)) setDropdown(false);
    });
    dropdown.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !dropdown.classList.contains('open')) return;
      event.stopPropagation();
      setDropdown(false);
      toggle.focus();
    });
    document.addEventListener('click', event => {
      if (!dropdown.contains(event.target)) setDropdown(false);
    });
  }

  // Inquiry form: only show fields that apply to the chosen inquiry type.
  const form = document.querySelector('[data-inquiry-form]');
  if (form) {
    const type = form.querySelector('#inquiry_type');
    const sync = () => form.querySelectorAll('[data-show-for]').forEach(el => {
      const show = !type.value || el.dataset.showFor.split(' ').includes(type.value);
      el.hidden = !show && !el.classList.contains('has-error');
    });
    type.addEventListener('change', sync);
    sync();
    // Validate on blur, clear the message as soon as the person fixes it.
    form.querySelectorAll('input[required], select[required], textarea[required]').forEach(el => {
      el.addEventListener('blur', () => { if (el.type !== 'checkbox' && !el.value.trim()) el.closest('.field')?.classList.add('has-error'); });
      el.addEventListener('input', () => {
        const f = el.closest('.field');
        if (f) { f.classList.remove('has-error'); f.querySelector('.error-text')?.remove(); el.removeAttribute('aria-invalid'); }
      });
    });
    document.getElementById('error-summary')?.focus();
  }

  // Destructive actions name what they affect and ask first.
  document.querySelectorAll('form[data-confirm]').forEach(f => f.addEventListener('submit', e => {
    if (!window.confirm(f.dataset.confirm)) e.preventDefault();
  }));
});
