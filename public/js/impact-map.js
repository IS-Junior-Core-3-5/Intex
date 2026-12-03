'use strict';

// Builds the interactive project map, synchronized list, and accessible photo carousel.
async function loadImpactMap() {
  const element = document.getElementById('impact-map');
  if (!element) return;
  const status = document.getElementById('impact-map-status');
  const filters = document.getElementById('impact-map-filters');
  const results = document.getElementById('impact-map-results');
  const projectList = document.getElementById('impact-project-list');
  const projectScroll = document.getElementById('impact-projects-scroll');
  const projectCount = document.getElementById('impact-project-count');
  const emptyList = document.getElementById('impact-project-empty');
  const detail = document.getElementById('impact-project-detail');
  const detailTitle = document.getElementById('impact-project-title');
  const detailFacts = document.getElementById('impact-project-facts');
  const closeDetail = document.getElementById('impact-project-close');
  const announce = message => {
    status.textContent = message;
    status.hidden = !message;
  };
  const leaflet = window.L;
  if (!leaflet) {
    announce('The interactive map could not load. Browse the project list for details.');
    return;
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  element.hidden = false;
  const map = leaflet.map(element, {
    scrollWheelZoom: false,
    zoomAnimation: !motion.matches,
    fadeAnimation: !motion.matches,
    inertia: !motion.matches,
  });
  const arrowDirections = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  element.addEventListener('keydown', event => {
    if (!motion.matches || event.target !== element || event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = arrowDirections[event.key];
    if (!Array.isArray(direction)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = map.options.keyboardPanDelta * (event.shiftKey ? 3 : 1);
    map.panBy(direction.map(axis => axis * step), { animate: false });
  });
  const solomonIslands = [[-12.7, 155.1], [-5.0, 168.5]];
  map.fitBounds(solomonIslands);

  const tiles = leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    referrerPolicy: 'strict-origin-when-cross-origin',
  }).addTo(map);

  let tileProblem = false;
  let projectMessage = 'Loading project locations…';
  const updateStatus = () => announce([
    projectMessage,
    tileProblem ? 'Some background map tiles could not load. The project list is still available.' : '',
  ].filter(Boolean).join(' '));
  tiles.on('tileerror', () => {
    tileProblem = true;
    updateStatus();
  });
  updateStatus();

  const pillarClasses = new Map([
    ['education', 'd-education'],
    ['basic-needs', 'd-basic-needs'],
    ['jobs', 'd-jobs'],
  ]);
  const icons = new Map();
  const dateFormat = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const numberFormat = new Intl.NumberFormat('en-US');
  let projectLayer;
  let projects = new Map();
  let selectedId = null;
  let selectionSource;
  let visibleSearch;
  let pending;

  function textElement(tag, text, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text;
    return node;
  }

  // Pins for nearby projects stacked on top of each other, so each was too small to tap
  // (WCAG 2.5.8 target size; Lighthouse "target-size"). At the current zoom, pins closer than
  // PIN_GAP pixels are pushed apart a little (a few rounds of simple repulsion), starting from
  // their real spots. Recomputed whenever the map zooms, moves or resizes.
  const PIN_GAP = 44; // 30px pin boxes need ~43px between centres so they never overlap, even diagonally
  function spreadPins() {
    if (!projectLayer) return;
    const pins = projectLayer.getLayers().filter(m => m.trueLatLng);
    const pts = pins.map(m => map.latLngToLayerPoint(m.trueLatLng));
    for (let round = 0; round < 60; round++) {
      let moved = false;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          let d = pts[j].subtract(pts[i]);
          let dist = Math.hypot(d.x, d.y);
          if (dist >= PIN_GAP) continue;
          if (dist < 0.01) { d = leaflet.point(1, 0); dist = 1; } // same spot: split sideways
          const push = d.multiplyBy((PIN_GAP - dist) / (2 * dist) + 0.01);
          pts[i] = pts[i].subtract(push);
          pts[j] = pts[j].add(push);
          moved = true;
        }
      }
      if (!moved) break;
    }
    pins.forEach((pin, i) => pin.setLatLng(map.layerPointToLatLng(pts[i])));
  }
  map.on('zoomend moveend resize', spreadPins);

  function projectIcon(pillar) {
    const key = pillarClasses.get(pillar) || 'd-education';
    if (!icons.has(key)) {
      icons.set(key, leaflet.divIcon({
        className: 'impact-pin',
        html: `<span class="dot ${key}" aria-hidden="true"></span>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      }));
    }
    return icons.get(key);
  }

  function projectMetric(project) {
    const value = project.pillar === 'jobs' ? project.employees : project.peopleServed;
    if (value == null) return null;
    const label = project.pillar === 'jobs' ? 'people employed' : project.pillar === 'education' ? 'students' : 'people served';
    return [numberFormat.format(value), label];
  }

  function projectRow(feature) {
    const p = feature.properties;
    const row = document.createElement('li');
    row.id = `project-${feature.id}`;
    row.className = 'impact-project-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'impact-project-button';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-controls', detail.id);
    button.addEventListener('click', () => selectProject(feature.id, 'list'));

    const info = document.createElement('span');
    const dot = textElement('span', '', `dot ${pillarClasses.get(p.pillar) || ''}`);
    dot.setAttribute('aria-hidden', 'true');
    const arrow = textElement('span', ' →', 'impact-project-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    info.append(dot, textElement('strong', p.name), arrow, textElement('span', p.province, 'impact-project-province small'));
    button.append(info);
    const metric = projectMetric(p);
    if (metric) {
      const amount = textElement('span', metric[0], 'num');
      amount.append(document.createElement('br'), textElement('span', metric[1], 'small'));
      button.append(amount);
    }
    row.append(button);
    return { row, button };
  }

  function renderDetail(p) {
    detailTitle.textContent = p.name;
    const overview = document.createElement('div');
    overview.className = 'impact-detail-overview';
    const metadata = document.createElement('div');
    metadata.className = 'impact-detail-metadata';
    const report = p.lastReport ? `Last approved report ${dateFormat.format(new Date(p.lastReport))}` : 'No approved report yet';
    metadata.append(textElement('p', `${p.province} · ${report}`, 'small'));
    const metric = projectMetric(p);
    if (metric) metadata.append(textElement('p', metric.join(' '), 'impact-detail-metric'));
    const image = p.photo || p.illustrativePhoto;
    if (/^\/(?:photos\/\d+|img\/photos\/(?:impact\/)?[a-z-]+\.jpg)$/.test(image?.url)) {
      const figure = document.createElement('figure');
      figure.className = 'pillar-photo impact-project-photo';
      const photo = document.createElement('img');
      photo.src = image.url;
      photo.alt = image.alt || image.caption || `Photo from ${p.name}`;
      photo.decoding = 'async';
      figure.append(photo);
      if (image.caption) {
        const caption = textElement('figcaption', image.caption);
        if (image.credit) {
          const author = textElement('a', image.credit.author);
          author.href = image.credit.source;
          const license = textElement('a', image.credit.license);
          license.href = image.credit.licenseUrl;
          caption.append(' · ', author, ' · ', license, ' (resized and cropped)');
        }
        figure.append(caption);
      }
      overview.append(figure);
    }
    overview.append(metadata);
    detailFacts.replaceChildren(overview);
    if (p.summary) detailFacts.append(textElement('p', p.summary));
    if (/^\/businesses#business-\d+$/.test(p.businessUrl)) {
      const profile = textElement('a', 'View business profile');
      profile.href = p.businessUrl;
      detailFacts.append(profile);
    }
    detail.hidden = false;
  }

  function setHighlight(project, selected) {
    project.button.setAttribute('aria-pressed', String(selected));
    project.marker.getElement()?.setAttribute('aria-pressed', String(selected));
    project.marker.setZIndexOffset(selected ? 1000 : 0);
  }

  function showPin(marker) {
    map.panInside(marker.getLatLng(), { padding: [32, 32], animate: !motion.matches, duration: 0.2 });
  }

  function revealSelection() {
    const mapBox = element.getBoundingClientRect();
    const top = Math.min(mapBox.top, detail.getBoundingClientRect().top);
    const bottom = Math.max(mapBox.bottom, detailFacts.firstElementChild.getBoundingClientRect().bottom);
    const viewportHeight = window.innerHeight;
    const bottomOffset = bottom - viewportHeight;
    const offset = bottom - top > viewportHeight ? bottomOffset : Math.min(top, Math.max(0, bottomOffset));
    if (offset) window.scrollBy(0, offset);
  }

  function selectProject(id, source) {
    const project = projects.get(id);
    if (selectedId !== id) {
      if (selectedId !== null) setHighlight(projects.get(selectedId), false);
      selectedId = id;
      setHighlight(project, true);
      renderDetail(project.properties);
    }
    selectionSource = source;
    if (source === 'list') showPin(project.marker);
    if (projectScroll.scrollHeight > projectScroll.clientHeight) {
      const row = project.row.getBoundingClientRect();
      const list = projectScroll.getBoundingClientRect();
      if (row.top < list.top) projectScroll.scrollTop += row.top - list.top;
      if (row.bottom > list.bottom) projectScroll.scrollTop += row.bottom - list.bottom;
    }
    detailTitle.focus({ preventScroll: true });
    revealSelection();
  }

  function dismissDetail(preventScroll = false) {
    if (selectedId === null) return;
    const project = projects.get(selectedId);
    setHighlight(project, false);
    selectedId = null;
    detail.hidden = true;
    const trigger = selectionSource === 'list' ? project.button : project.marker.getElement();
    trigger?.focus({ preventScroll });
  }
  closeDetail.addEventListener('click', event => dismissDetail(event.detail > 0));
  element.closest('.map-wrap').addEventListener('keydown', event => {
    if (event.key !== 'Escape' || selectedId === null) return;
    event.preventDefault();
    dismissDetail();
  });

  async function showProjects(url, pushHistory = false) {
    pending?.abort();
    pending = null;
    const pillar = url.searchParams.get('pillar');
    const search = pillarClasses.has(pillar) ? `?pillar=${pillar}` : '';
    if (search === visibleSearch) {
      projectMessage = '';
      results.removeAttribute('aria-busy');
      updateStatus();
      return;
    }

    const request = new AbortController();
    pending = request;
    projectMessage = 'Loading project locations…';
    results.setAttribute('aria-busy', 'true');
    updateStatus();
    try {
      const response = await fetch(element.dataset.source + search, { signal: request.signal });
      if (!response.ok) throw new Error(`Project API returned ${response.status}`);
      const data = await response.json();
      if (pending !== request) return;
      const nextProjects = new Map();
      const nextLayer = leaflet.geoJSON(data, {
        pointToLayer: (feature, location) => {
          const { name, pillar: slug } = feature.properties;
          const marker = leaflet.marker(location, { icon: projectIcon(slug), title: name, autoPanOnFocus: false });
          marker.trueLatLng = location; // spreadPins() may nudge the pin; this keeps the real spot
          const select = () => selectProject(feature.id, 'pin');
          marker.on('click', select);
          marker.on('add', () => {
            const pin = marker.getElement();
            pin.setAttribute('aria-label', name);
            pin.setAttribute('aria-pressed', 'false');
            pin.setAttribute('aria-controls', detail.id);
            pin.addEventListener('focus', () => showPin(marker));
            pin.addEventListener('keydown', event => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              if (!event.repeat) select();
            });
          });
          nextProjects.set(feature.id, { marker, properties: feature.properties, ...projectRow(feature) });
          return marker;
        },
      });
      const rows = Array.from(nextProjects.values(), project => project.row);
      const refresh = visibleSearch !== undefined;
      const focus = document.activeElement;
      const focusInFacts = detailFacts.contains(focus);
      const restoreFilterFocus = (detail.contains(focus) && !nextProjects.has(selectedId))
        || focus?.matches('.impact-pin') || projectList.contains(focus);
      projectLayer?.remove();
      projectLayer = nextLayer.addTo(map);
      projects = nextProjects;
      visibleSearch = search;
      projectList.replaceChildren(...rows);
      projectCount.textContent = `Projects (${rows.length})`;
      emptyList.hidden = rows.length > 0;

      if (search && projectLayer.getBounds().isValid()) {
        map.fitBounds(projectLayer.getBounds(), { padding: [32, 32], maxZoom: 11, animate: false });
      } else if (!search) {
        map.fitBounds(solomonIslands, { animate: false });
      }
      spreadPins();
      if (projects.has(selectedId)) {
        const project = projects.get(selectedId);
        setHighlight(project, true);
        renderDetail(project.properties);
        if (focusInFacts) detailTitle.focus({ preventScroll: true });
      } else {
        selectedId = null;
        detail.hidden = true;
      }
      for (const link of filters.querySelectorAll('a')) {
        if (link.search === search) {
          link.setAttribute('aria-current', 'page');
          if (restoreFilterFocus) link.focus();
        } else link.removeAttribute('aria-current');
      }
      if (pushHistory) history.pushState(null, '', url.pathname + search + url.hash);
      if (refresh && !motion.matches) {
        results.animate?.([{ opacity: 0.8, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
          { duration: 180, easing: 'ease-out' });
      }
      projectMessage = rows.length ? '' : 'No project locations are available for this filter.';
    } catch {
      if (pending === request) projectMessage = 'The project filter could not load. Try again or browse the project list.';
    } finally {
      if (pending === request) {
        pending = null;
        results.removeAttribute('aria-busy');
        updateStatus();
      }
    }
  }

  filters.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (visibleSearch === undefined || !link || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    showProjects(new URL(link.href), true);
  });
  window.addEventListener('popstate', () => showProjects(new URL(window.location.href)));
  await showProjects(new URL(window.location.href));
}

loadImpactMap();
