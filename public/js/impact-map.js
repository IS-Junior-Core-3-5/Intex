'use strict';

async function loadImpactMap() {
  const element = document.getElementById('impact-map');
  if (!element) return;
  const status = document.getElementById('impact-map-status');
  const filters = document.getElementById('impact-map-filters');
  const results = document.getElementById('impact-map-results');
  const projectList = document.getElementById('impact-project-list');
  const projectCount = document.getElementById('impact-project-count');
  const emptyList = document.getElementById('impact-project-empty');
  const announce = message => {
    status.textContent = message;
    status.hidden = !message;
  };
  const leaflet = window.L;
  if (!leaflet) {
    announce('The interactive map could not load. Browse the project list for details.');
    return;
  }

  element.hidden = false;
  const map = leaflet.map(element, { scrollWheelZoom: false });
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
        popupAnchor: [0, -10],
      }));
    }
    return icons.get(key);
  }

  function popupContent(feature) {
    const project = feature.properties;
    const content = document.createElement('div');
    content.className = 'impact-map-popup';
    content.append(textElement('strong', project.name), textElement('div', project.province));
    if (/^\/photos\/\d+$/.test(project.photo?.url)) {
      const photo = document.createElement('img');
      photo.src = project.photo.url;
      photo.alt = project.photo.caption || `Photo from ${project.name}`;
      content.append(photo);
    }
    const details = document.createElement('a');
    details.href = `#project-${feature.id}`;
    details.textContent = 'See project details';
    content.append(details);
    return content;
  }

  function projectRow(feature, marker) {
    const p = feature.properties;
    const row = document.createElement('li');
    row.id = `project-${feature.id}`;
    const info = document.createElement('div');
    const dot = textElement('i', '', `dot ${pillarClasses.get(p.pillar) || ''}`);
    dot.setAttribute('aria-hidden', 'true');
    const report = p.lastReport ? `Last approved report ${dateFormat.format(new Date(p.lastReport))}` : 'No approved report yet';
    info.append(dot, textElement('b', p.name), document.createElement('br'), textElement('span', `${p.province}. ${report}`, 'muted small'));
    if (p.summary) info.append(textElement('p', p.summary, 'small'));
    if (/^\/photos\/\d+$/.test(p.photo?.url)) {
      const figure = document.createElement('figure');
      figure.className = 'pillar-photo impact-project-photo';
      const photo = document.createElement('img');
      photo.src = p.photo.url;
      photo.alt = p.photo.caption || `Photo from ${p.name}`;
      photo.loading = 'lazy';
      figure.append(photo);
      if (p.photo.caption) figure.append(textElement('figcaption', p.photo.caption));
      info.append(figure);
    }
    if (/^\/businesses#business-\d+$/.test(p.businessUrl)) {
      const profile = textElement('a', 'View business profile');
      profile.href = p.businessUrl;
      info.append(profile);
    }
    const action = document.createElement('p');
    const showOnMap = textElement('button', 'Show on map', 'btn btn-small');
    showOnMap.type = 'button';
    showOnMap.setAttribute('aria-label', `Show ${p.name} on the map`);
    showOnMap.addEventListener('click', () => {
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), 10), { animate: false });
      marker.openPopup();
      element.scrollIntoView({ block: 'nearest' });
      marker.getElement()?.focus({ preventScroll: true });
    });
    action.append(showOnMap);
    info.append(action);
    row.append(info);

    const value = p.pillar === 'jobs' ? p.employees : p.peopleServed;
    if (value != null) {
      const label = p.pillar === 'jobs' ? 'people employed' : p.pillar === 'education' ? 'students' : 'people served';
      const metric = textElement('span', numberFormat.format(value), 'num');
      metric.append(document.createElement('br'), textElement('span', label, 'muted small'));
      row.append(metric);
    }
    return row;
  }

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
      const markers = new Map();
      const nextLayer = leaflet.geoJSON(data, {
        pointToLayer: (feature, location) => {
          const { name, pillar: slug } = feature.properties;
          const marker = leaflet.marker(location, { icon: projectIcon(slug), title: name });
          marker.trueLatLng = location; // spreadPins() may nudge the pin; this keeps the real spot
          markers.set(feature.id, marker);
          marker.on('add', () => marker.getElement()?.setAttribute('aria-label', name));
          return marker.bindPopup(popupContent(feature));
        },
      });
      const rows = data.features.map(feature => projectRow(feature, markers.get(feature.id)));
      projectLayer?.remove();
      projectLayer = nextLayer.addTo(map);
      visibleSearch = search;
      projectList.replaceChildren(...rows);
      projectCount.textContent = `Projects (${rows.length})`;
      emptyList.hidden = rows.length > 0;

      if (search && projectLayer.getBounds().isValid()) {
        map.fitBounds(projectLayer.getBounds(), { padding: [30, 30], maxZoom: 11 });
      } else if (!search) {
        map.fitBounds(solomonIslands);
      }
      spreadPins();
      for (const link of filters.querySelectorAll('a')) {
        if (link.search === search) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      if (pushHistory) history.pushState(null, '', url.pathname + search);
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
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    showProjects(new URL(link.href), true);
  });
  window.addEventListener('popstate', () => showProjects(new URL(window.location.href)));
  await showProjects(new URL(window.location.href));
}

loadImpactMap();
