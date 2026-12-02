// Small progressive enhancements. Every page still works without JavaScript.
// Older versions registered the offline worker for the whole site, which could serve stale
// menu code. Remove that one; the field app registers its own, limited to /field.
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(regs => regs
  .filter(reg => new URL(reg.scope).pathname === '/').forEach(reg => reg.unregister())).catch(() => {});

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('form[action="/admin/logout"]').forEach(form => form.addEventListener('submit', () => {
    sessionStorage.removeItem('srca-edit-mode');
    sessionStorage.removeItem('srca-edit-session');
  }));
  const editToggle = document.getElementById('edit-mode-toggle');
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
    setMode();
    const savePageChanges = document.getElementById('save-page-changes');
    if (savePageChanges) {
      savePageChanges.hidden = !enabled;
      savePageChanges.addEventListener('click', async () => {
        savePageChanges.disabled = true;
        try {
          const response = await fetch('/admin/inline-edit/publish-page', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, body: JSON.stringify({ path: location.pathname, sessionId: editSessionId }) });
          status.textContent = response.ok ? 'Changes saved and published.' : 'There are no page edits ready to publish.';
        } catch { status.textContent = 'Could not save changes.'; }
        finally { savePageChanges.disabled = false; }
      });
    }
    const pagePath = location.pathname;
    const pageRoot = document.querySelector('main');
    const genericTargets = pageRoot ? [...pageRoot.querySelectorAll('.page-head,h1,h2,h3,h4,p,li,button,a,figcaption,span,img')]
      .filter(el => !el.closest('.site-head') && (el.classList.contains('page-head') || el.tagName === 'IMG' || (el.children.length === 0 && el.textContent.trim()))) : [];
    const applyImageCrop = (img, zoom, x, y) => {
      img.style.setProperty('--image-zoom', zoom);
      img.style.setProperty('--crop-shift-x', `${(50 - x) * (zoom - 1)}%`);
      img.style.setProperty('--crop-shift-y', `${(50 - y) * (zoom - 1)}%`);
      img.style.objectPosition = `${x}% ${y}%`;
      img.style.transform = 'translate(var(--crop-shift-x,0%),var(--crop-shift-y,0%)) scale(var(--image-zoom,1))';
      img.dataset.cropX = x; img.dataset.cropY = y;
    };
    const containImage = img => {
      if (img.parentElement?.classList.contains('image-crop-frame')) return img.parentElement;
      const style = getComputedStyle(img);
      // Banner photos already fill a positioned, clipped page section. Wrapping
      // them in another absolutely positioned frame changes their containing
      // block and can stretch the image. Keep those images in their original
      // frame and apply zoom/crop to the image itself.
      if (style.position === 'absolute' || style.position === 'fixed') return img.parentElement;
      const rect = img.getBoundingClientRect();
      const frame = document.createElement('span');
      frame.className = 'image-crop-frame';
      frame.style.cssText = `display:${style.display === 'inline' ? 'inline-block' : 'block'};position:relative;overflow:hidden;vertical-align:${style.verticalAlign};width:${rect.width}px;height:${rect.height}px;max-width:100%;`;
      img.parentNode.insertBefore(frame, img);
      frame.appendChild(img);
      img.style.cssText += `;position:absolute!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;margin:0!important;opacity:${style.opacity}!important;object-fit:${style.objectFit}!important;object-position:${style.objectPosition}!important;transform:translate(var(--crop-shift-x,0%),var(--crop-shift-y,0%)) scale(var(--image-zoom,1));transform-origin:center;`;
      return frame;
    };
    genericTargets.forEach((el, index) => {
      el.dataset.pageEditKey = `element-${index}`;
      el.dataset.pageEditOriginal = el.textContent;
    });
    if (genericTargets.length) fetch(`/admin/inline-edit/page-values?path=${encodeURIComponent(pagePath)}&preview=${enabled ? '1' : '0'}&sessionId=${encodeURIComponent(editSessionId || '')}`)
      .then(response => response.ok ? response.json() : {}).then(values => genericTargets.forEach(el => {
        const value = values[el.dataset.pageEditKey];
        if (typeof value === 'string') { el.textContent = value; el.dataset.pageEditOriginal = value; }
        if (el.tagName === 'IMG' && value?.src) { containImage(el); el.src = value.src; applyImageCrop(el, value.zoom, value.x, value.y); }
        if (el.classList.contains('page-head') && !el.classList.contains('about-page-head') && value?.src) {
          let overlay = el.querySelector(':scope > .page-head-photo-edit');
          if (!overlay) { overlay = document.createElement('img'); overlay.className = 'page-head-photo-edit'; el.prepend(overlay); }
          overlay._bannerParent = el; overlay._originalBannerBackground = el.style.backgroundImage; overlay._newBannerOverlay = false;
          el.style.backgroundImage = 'none';
          el.classList.add('has-page-head-photo-edit');
          containImage(overlay); overlay.src = value.src; applyImageCrop(overlay, value.zoom, value.x, value.y);
        }
      })).catch(() => {});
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
        const response = await fetch('/admin/inline-edit', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content },
          body: JSON.stringify({ section: 'home-details', field: 'heroImageData', value: data, sessionId: editSessionId }),
        });
        if (!response.ok) throw new Error('Upload failed');
        status.textContent = `Banner image saved as draft (version ${(await response.json()).version}). Publish the draft to put it live.`;
      } catch { status.textContent = 'Upload could not be saved. Try an image under 2 MB.'; }
      imageUpload.value = '';
    });
    const cover = document.querySelector('.cover');
    const cropControls = [
      ['hero-zoom', 'heroZoom', '--hero-zoom', value => value],
      ['hero-x', 'heroPositionX', '--hero-x', value => `${value}%`],
      ['hero-y', 'heroPositionY', '--hero-y', value => `${value}%`],
    ];
    cropControls.forEach(([id, field, cssVar, format]) => {
      const input = document.getElementById(id);
      if (!input || !cover) return;
      let saveTimer;
      input.addEventListener('input', () => {
        cover.style.setProperty(cssVar, format(input.value));
        clearTimeout(saveTimer);
        saveTimer = setTimeout(async () => {
          status.textContent = 'Saving banner crop draft…';
          try {
            const response = await fetch('/admin/inline-edit', {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content },
              body: JSON.stringify({ section: 'home-details', field, value: input.value, sessionId: editSessionId }),
            });
            if (!response.ok) throw new Error('Save failed');
            status.textContent = `Banner crop saved as draft (version ${(await response.json()).version}).`;
          } catch { status.textContent = 'Could not save banner crop.'; }
        }, 500);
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
        location.assign('/');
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
      let target = event.target.closest('[data-page-edit-key]');
      if (!target || target.dataset.inlineEdit) return;
      event.preventDefault();
      if (target.classList.contains('page-head')) {
        let overlay = target.querySelector(':scope > .page-head-photo-edit');
        if (!overlay) {
          const bg = getComputedStyle(target).backgroundImage;
          const photoVar = getComputedStyle(document.body).getPropertyValue('--ph');
          const cssUrls = `${photoVar} ${bg}`.match(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g) || [];
          const urls = cssUrls.map(value => value.replace(/^url\(\s*["']?/, '').replace(/["']?\s*\)$/, ''));
          const defaults = {
            '/about': '/img/photos/team.jpg', '/university-projects': '/img/photos/team.jpg',
            '/our-work': '/img/photos/work.jpg', '/our-work/education': '/img/photos/kids.jpg',
            '/our-work/basic-needs': '/img/photos/water.jpg', '/our-work/jobs': '/img/photos/build.jpg',
            '/businesses': '/img/photos/cafe.jpg', '/contact': '/img/photos/cafe.jpg', '/impact': '/img/photos/water.jpg',
          };
          const fallback = location.pathname.startsWith('/get-involved') ? '/img/photos/kids.jpg' : (defaults[location.pathname] || '/img/photos/work.jpg');
          const bgPosition = getComputedStyle(target).backgroundPosition.split(',').at(-1).trim().split(/\s+/).map(value => {
            if (value === 'center') return 50;
            if (value === 'left' || value === 'top') return 0;
            if (value === 'right' || value === 'bottom') return 100;
            return Math.max(0, Math.min(100, parseFloat(value) || 50));
          });
          overlay = document.createElement('img'); overlay.className = 'page-head-photo-edit'; overlay._newBannerOverlay = true; overlay._bannerParent = target; overlay._originalBannerBackground = target.style.backgroundImage;
          overlay.dataset.cropX = bgPosition[0] ?? 50; overlay.dataset.cropY = bgPosition[1] ?? 50;
          overlay.src = urls.length ? new URL(urls[0], location.href).pathname : fallback;
          overlay.style.visibility = 'hidden';
          target.prepend(overlay);
        }
        overlay.dataset.pageEditKey = target.dataset.pageEditKey;
        target.dataset.photoFrame = 'true';
        containImage(overlay);
        target = overlay;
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
              actionEvent.preventDefault(); image.src = panel._original.src; applyImageCrop(image, panel._original.zoom, panel._original.x, panel._original.y);
              if (image._bannerParent) { image._bannerParent.style.backgroundImage = panel._original.bannerBackground; image._bannerParent.classList.toggle('has-page-head-photo-edit', panel._original.bannerClass); if (image._newBannerOverlay) image.remove(); }
              panel.hidden = true; return;
            }
            if (!actionEvent.target.closest('[data-img-save]')) return;
            actionEvent.preventDefault();
            const save = actionEvent.target.closest('[data-img-save]'); save.disabled = true;
            try {
              const payload = { path: panel.dataset.path, key: panel.dataset.key, value: { src: panel._imageData, zoom: Number(panel.querySelector('[data-img-zoom]').value), x: Number(panel.querySelector('[data-img-x]').value), y: Number(panel.querySelector('[data-img-y]').value) }, sessionId: editSessionId };
              const response = await fetch('/admin/inline-edit/page-draft', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, body: JSON.stringify(payload) });
              panel.querySelector('[data-photo-status]').textContent = response.ok ? 'Photo draft saved.' : `Save failed (HTTP ${response.status}).`;
              if (response.ok) panel.hidden = true;
            } catch { panel.querySelector('[data-photo-status]').textContent = 'Photo save request failed.'; }
            finally { save.disabled = false; }
          });
          panel.addEventListener('input', inputEvent => {
            const image = panel._activeTarget;
            if (!inputEvent.target.matches('[data-img-zoom],[data-img-x],[data-img-y]')) return;
            if (image._bannerParent) {
              image._bannerParent.style.backgroundImage = 'none'; image._bannerParent.classList.add('has-page-head-photo-edit');
              image.style.visibility = 'visible';
            }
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
            reader.onload = () => { panel._imageData = reader.result; panel._activeTarget.src = reader.result; if (panel._activeTarget._bannerParent) { panel._activeTarget._bannerParent.style.backgroundImage = 'none'; panel._activeTarget._bannerParent.classList.add('has-page-head-photo-edit'); panel._activeTarget.style.visibility = 'visible'; } const mapImage = panel.querySelector('[data-crop-map]'); mapImage.src = reader.result; mapImage.onload = () => { panel._naturalRatio = mapImage.naturalWidth / Math.max(mapImage.naturalHeight, 1); panel.querySelector('[data-img-zoom]').dispatchEvent(new Event('input', { bubbles: true })); }; panel.querySelector('[data-photo-status]').textContent = 'Previewing upload. Save or Cancel.'; };
            reader.readAsDataURL(file);
          });
          document.body.append(panel);
        }
        panel.hidden = false; panel.dataset.key = target.dataset.pageEditKey; panel.dataset.path = pagePath;
        const file = panel.querySelector('input[type=file]'), zoom = panel.querySelector('[data-img-zoom]'), x = panel.querySelector('[data-img-x]'), y = panel.querySelector('[data-img-y]');
        const photoStatus = panel.querySelector('[data-photo-status]');
        panel._activeTarget = target;
        const currentSrc = target.getAttribute('src');
        panel._imageData = currentSrc.startsWith('data:') ? currentSrc : new URL(currentSrc, location.href).pathname;
        const rect = target.getBoundingClientRect(); panel._targetRatio = rect.width / Math.max(rect.height, 1);
        const mapImage = panel.querySelector('[data-crop-map]');
        mapImage.src = target.src;
        panel._naturalRatio = target.naturalWidth / Math.max(target.naturalHeight, 1);
        mapImage.onload = () => { panel._naturalRatio = mapImage.naturalWidth / Math.max(mapImage.naturalHeight, 1); zoom.dispatchEvent(new Event('input', { bubbles: true })); };
        const imagePosition = getComputedStyle(target).objectPosition.split(/\s+/).map(value => parseFloat(value) || 50);
        panel._original = { src: target.src, zoom: Number(target.style.getPropertyValue('--image-zoom') || 1), x: Number(target.dataset.cropX || imagePosition[0] || 50), y: Number(target.dataset.cropY || imagePosition[1] || 50), bannerBackground: target._bannerParent?.style.backgroundImage, bannerClass: target._bannerParent?.classList.contains('has-page-head-photo-edit') };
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
        const response = await fetch('/admin/inline-edit/page-draft', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }, body: JSON.stringify({ path: pagePath, key: target.dataset.pageEditKey, value: target.textContent.trim(), sessionId: editSessionId }) });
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
        const response = await fetch('/admin/inline-edit', { method:'POST', headers:{'Content-Type':'application/json','X-CSRF-Token':document.querySelector('meta[name="csrf-token"]').content}, body:JSON.stringify({section,field,value,sessionId:editSessionId}) });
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

  // Mobile menu toggle.
  const btn = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  if (btn && nav) btn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  });

  // Our work submenu: support touch, keyboard, and pointer users.
  document.querySelectorAll('.nav-dropdown').forEach(dropdown => {
    const toggle = dropdown.querySelector('.nav-dropdown-button');
    if (!toggle) return;
    toggle.addEventListener('click', () => {
      const open = dropdown.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    dropdown.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        dropdown.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  });
  document.addEventListener('click', event => {
    document.querySelectorAll('.nav-dropdown.open').forEach(dropdown => {
      if (!dropdown.contains(event.target)) {
        dropdown.classList.remove('open');
        dropdown.querySelector('.nav-dropdown-button')?.setAttribute('aria-expanded', 'false');
      }
    });
  });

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
