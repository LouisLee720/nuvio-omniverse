/**
 * Nuvio Omniverse — Companion Web Portal Client Application.
 * Zero external frontend build step required; runs natively in Safari (iPad), Chrome, Firefox, TV browsers.
 */

const STORAGE_KEY = 'nuvio_omniverse_library_v1';
const defaultManifestUrl = `${window.location.origin}/manifest.json`;

const state = {
  region: 'VN',
  currentManifestUrl: defaultManifestUrl,
  library: loadLibrary(),
  calendarTab: 'anime',
  libraryTab: 'watchlist',
};

function loadLibrary() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      watchlist: Array.isArray(raw.watchlist) ? raw.watchlist : [],
      favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
      history: Array.isArray(raw.history) ? raw.history : [],
    };
  } catch {
    return { watchlist: [], favorites: [], history: [] };
  }
}

function saveLibrary() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.library));
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied Manifest URL to clipboard!');
  } catch {
    prompt('Copy Manifest URL:', text);
  }
}

function setActiveView(viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewName}`));
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));

  if (viewName === 'calendar') loadCalendar();
  if (viewName === 'library') renderLibrary();
  if (viewName === 'health') loadProviderHealth();
}

function renderCard(item) {
  const isLandscape = item.posterShape === 'landscape' || item.type === 'channel';
  const poster = item.poster || '/assets/logo.svg';
  const freeTag = item.isFreeAvailable ? `<span class="card-badge">FREE</span>` : '';
  const ratingTag = item.imdbRating ? `<span class="card-rating">★ ${esc(item.imdbRating)}</span>` : '';
  const metaLine = [item.releaseInfo || item.year, item.country, item.type].filter(Boolean).join(' • ');

  return `
    <article class="card" tabindex="0" data-type="${esc(item.type)}" data-id="${esc(item.id)}">
      <div class="card-poster-wrap ${isLandscape ? 'landscape' : ''}">
        <img class="card-poster" src="${esc(poster)}" alt="${esc(item.name)}" loading="lazy" onerror="this.src='/assets/logo.svg'" />
        ${freeTag}
        ${ratingTag}
      </div>
      <div class="card-body">
        <div class="card-title">${esc(item.name)}</div>
        <div class="card-meta">${esc(metaLine)}</div>
      </div>
    </article>
  `;
}

function bindCardClicks(container) {
  container.querySelectorAll('.card').forEach((card) => {
    const open = () => openDetails(card.dataset.type, card.dataset.id);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

async function loadHome() {
  const wrap = document.getElementById('homeShelves');
  wrap.innerHTML = '<div class="loading-state">Loading live free &amp; international catalogs…</div>';
  try {
    const res = await fetch(`/api/home?region=${encodeURIComponent(state.region)}`);
    const data = await res.json();
    const html = (data.shelves || [])
      .filter((s) => s.items && s.items.length > 0)
      .map(
        (shelf) => `
        <div class="shelf-section">
          <div class="shelf-header">
            <h3>${esc(shelf.title)} <span class="shelf-tag">${esc(shelf.badge)}</span></h3>
          </div>
          <div class="shelf-row">
            ${shelf.items.map(renderCard).join('')}
          </div>
        </div>
      `,
      )
      .join('');
    wrap.innerHTML = html || '<div class="empty-state">No catalogs loaded yet. Check Provider Health tab.</div>';
    bindCardClicks(wrap);
  } catch (err) {
    wrap.innerHTML = `<div class="empty-state">Failed to load home shelves: ${esc(err.message)}</div>`;
  }
}

async function runGlobalSearch(e) {
  if (e) e.preventDefault();
  const q = document.getElementById('searchInput').value.trim();
  if (!q) return;

  const params = new URLSearchParams({ q, region: state.region });
  const type = document.getElementById('filterType').value;
  const country = document.getElementById('filterCountry').value;
  const year = document.getElementById('filterYear').value;
  const freeOnly = document.getElementById('filterFreeOnly').checked;
  if (type) params.set('type', type);
  if (country) params.set('country', country);
  if (year) params.set('year', year);
  if (freeOnly) params.set('freeOnly', 'true');

  const statusEl = document.getElementById('searchStatus');
  const grid = document.getElementById('searchGrid');
  statusEl.textContent = `Searching across global providers for "${q}"…`;
  statusEl.classList.remove('hidden');
  grid.innerHTML = '';

  try {
    const res = await fetch(`/api/search?${params.toString()}`);
    const data = await res.json();
    statusEl.textContent = `Found ${data.total} deduplicated results from ${(data.providersQueried || []).join(', ')}.`;
    grid.innerHTML = (data.items || []).length
      ? data.items.map(renderCard).join('')
      : '<div class="empty-state">No matching titles found. Try removing filters or searching in English/original title.</div>';
    bindCardClicks(grid);
  } catch (err) {
    statusEl.textContent = `Search failed: ${err.message}`;
  }
}

async function runMoodDiscovery() {
  const promptText = document.getElementById('searchInput').value.trim();
  if (!promptText) {
    showToast('Type a mood or movie description first!');
    return;
  }
  const statusEl = document.getElementById('searchStatus');
  const grid = document.getElementById('searchGrid');
  statusEl.textContent = `Running Smart Mood Discovery for "${promptText}"…`;
  statusEl.classList.remove('hidden');
  grid.innerHTML = '';

  try {
    const res = await fetch('/api/recommendations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: promptText,
        freeOnly: document.getElementById('filterFreeOnly').checked,
        region: state.region,
      }),
    });
    const data = await res.json();
    statusEl.textContent = `${data.aiUsed ? '✨ AI-Grounded' : '🔎 Smart Discovery'}: ${data.explanation}`;
    grid.innerHTML = (data.items || []).length
      ? data.items.map(renderCard).join('')
      : '<div class="empty-state">No recommendations matched.</div>';
    bindCardClicks(grid);
  } catch (err) {
    statusEl.textContent = `Discovery error: ${err.message}`;
  }
}

async function loadCalendar() {
  const container = document.getElementById('calendarContent');
  container.innerHTML = '<div class="loading-state">Loading live schedule…</div>';
  try {
    if (state.calendarTab === 'anime') {
      const res = await fetch('/api/anime/calendar');
      const data = await res.json();
      container.innerHTML = (data.items || []).map(renderCard).join('') || '<div class="empty-state">No seasonal anime found.</div>';
      bindCardClicks(container);
    } else {
      const res = await fetch('/api/tv/new-episodes');
      const data = await res.json();
      container.innerHTML = (data.episodes || [])
        .map(
          (ep) => `
          <article class="card" tabindex="0" data-type="series" data-id="${esc(ep.showId)}">
            <div class="card-poster-wrap">
              <img class="card-poster" src="${esc(ep.poster || '/assets/logo.svg')}" alt="${esc(ep.showName)}" loading="lazy" />
              <span class="card-badge">S${ep.season || 1}E${ep.episode || 1}</span>
            </div>
            <div class="card-body">
              <div class="card-title">${esc(ep.showName)}</div>
              <div class="card-meta">${esc(ep.episodeTitle || 'New Episode')}</div>
            </div>
          </article>
        `,
        )
        .join('') || '<div class="empty-state">No new episodes listed today.</div>';
      bindCardClicks(container);
    }
  } catch (err) {
    container.innerHTML = `<div class="empty-state">Failed to load schedule: ${esc(err.message)}</div>`;
  }
}

function toggleLibraryItem(bucket, item) {
  const list = state.library[bucket];
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    list.splice(idx, 1);
    showToast(`Removed from ${bucket}`);
  } else {
    list.unshift({
      id: item.id,
      type: item.type,
      name: item.name,
      poster: item.poster,
      releaseInfo: item.releaseInfo,
      imdbRating: item.imdbRating,
      genres: item.genres || [],
      isFreeAvailable: Boolean(item.isFreeAvailable),
      savedAt: new Date().toISOString(),
    });
    showToast(`Saved to ${bucket}`);
  }
  saveLibrary();
}

function recordHistory(item) {
  state.library.history = [
    {
      id: item.id,
      type: item.type,
      name: item.name,
      poster: item.poster,
      releaseInfo: item.releaseInfo,
      genres: item.genres || [],
      viewedAt: new Date().toISOString(),
    },
    ...state.library.history.filter((x) => x.id !== item.id),
  ].slice(0, 60);
  saveLibrary();
}

function renderLibrary() {
  const grid = document.getElementById('libraryGrid');
  const items = state.library[state.libraryTab] || [];
  grid.innerHTML = items.length
    ? items.map(renderCard).join('')
    : `<div class="empty-state">Your ${esc(state.libraryTab)} is empty. Open any movie, series, or anime to add it here.</div>`;
  bindCardClicks(grid);
}

async function openDetails(type, id) {
  const modal = document.getElementById('detailModal');
  const body = document.getElementById('detailBody');
  modal.classList.remove('hidden');
  body.innerHTML = '<div class="loading-state">Fetching verified metadata, streams, subtitles &amp; Where-to-Watch…</div>';

  try {
    const res = await fetch(`/api/details/${encodeURIComponent(type)}/${encodeURIComponent(id)}?region=${encodeURIComponent(state.region)}`);
    const data = await res.json();
    if (!res.ok || !data.meta) throw new Error(data.error?.message || 'Title not found');

    const { meta, availability, streams = [], subtitles = [] } = data;
    recordHistory(meta);

    const inWatchlist = state.library.watchlist.some((x) => x.id === meta.id);
    const inFav = state.library.favorites.some((x) => x.id === meta.id);

    const availHtml = availability
      ? `
        <div class="mt-16">
          <h4>Where to Watch (${esc(availability.region)})</h4>
          <p class="muted small">${esc(availability.attribution)}</p>
          <div class="btn-group">
            ${[...(availability.free || []), ...(availability.ads || [])]
              .map((p) => `<span class="pill pill-healthy">FREE • ${esc(p.name)}</span>`)
              .join('')}
            ${(availability.flatrate || [])
              .map((p) => `<span class="pill pill-unknown">${esc(p.name)} (Sub)</span>`)
              .join('')}
          </div>
          ${availability.justWatchLink ? `<div class="mt-8"><a class="btn btn-glass btn-sm" href="${esc(availability.justWatchLink)}" target="_blank" rel="noopener">Open Official Watch Page ↗</a></div>` : ''}
        </div>
      `
      : '';

    const streamsHtml = streams.length
      ? streams
          .map((s, i) => {
            const actionBtn = s.url
              ? `<button class="btn btn-primary btn-sm play-direct-btn" data-url="${esc(s.url)}">Play Verified Stream</button>`
              : s.ytId
                ? `<button class="btn btn-primary btn-sm play-yt-btn" data-yt="${esc(s.ytId)}">Watch Official YouTube</button>`
                : s.externalUrl
                  ? `<a class="btn btn-glass btn-sm" href="${esc(s.externalUrl)}" target="_blank" rel="noopener">Open Official Site ↗</a>`
                  : '';
            return `
              <div class="stream-item" data-idx="${i}">
                <div>
                  <strong>${esc(s.name || 'Stream')}</strong>
                  <div class="muted small" style="white-space:pre-line">${esc(s.description || '')}</div>
                </div>
                ${actionBtn}
              </div>
            `;
          })
          .join('')
      : '<div class="muted small">No free verified direct stream found for this title. Check official platforms above or install this addon in Nuvio.</div>';

    const subsHtml = subtitles.length
      ? subtitles
          .slice(0, 10)
          .map(
            (sub) => `
            <div class="stream-item">
              <span><strong>${esc(sub.lang?.toUpperCase())}</strong> • ${esc(sub.label || sub.id)}</span>
              <a class="btn btn-glass btn-sm" href="/api/subtitles/serve?url=${encodeURIComponent(sub.url)}&format=vtt" target="_blank" rel="noopener">VTT (UTF-8)</a>
            </div>
          `,
          )
          .join('')
      : '<div class="muted small">No subtitles indexed for this ID yet.</div>';

    body.innerHTML = `
      <div class="detail-header">
        <img class="detail-poster" src="${esc(meta.poster || '/assets/logo.svg')}" alt="${esc(meta.name)}" onerror="this.src='/assets/logo.svg'" />
        <div>
          <h2 id="detailTitle" style="margin:0 0 8px">${esc(meta.name)}</h2>
          <div class="muted small">${esc([meta.releaseInfo, meta.runtime, meta.country, meta.imdbRating ? `★ ${meta.imdbRating}` : null].filter(Boolean).join(' • '))}</div>
          <div class="btn-group mt-12">
            <button id="btnWatchlist" class="btn btn-glass btn-sm">${inWatchlist ? '✓ In Watchlist' : '+ Watchlist'}</button>
            <button id="btnFavorite" class="btn btn-glass btn-sm">${inFav ? '♥ Favorited' : '♡ Favorite'}</button>
          </div>
          <p class="mt-12" style="line-height:1.6;color:#cbd5e1;white-space:pre-line">${esc(meta.description || 'No synopsis available.')}</p>
          ${meta.genres?.length ? `<div class="muted small"><strong>Genres:</strong> ${esc(meta.genres.join(', '))}</div>` : ''}
          ${meta.cast?.length ? `<div class="muted small mt-8"><strong>Cast:</strong> ${esc(meta.cast.slice(0, 8).join(', '))}</div>` : ''}
        </div>
      </div>

      <div id="inlinePlayerSlot"></div>

      <h3 class="mt-16">Verified Free &amp; Official Sources (${streams.length})</h3>
      <div class="stream-list">${streamsHtml}</div>

      ${availHtml}

      <h3 class="mt-20">Available Subtitles (${subtitles.length})</h3>
      <div class="sub-list">${subsHtml}</div>
    `;

    document.getElementById('btnWatchlist').addEventListener('click', (e) => {
      toggleLibraryItem('watchlist', meta);
      e.target.textContent = state.library.watchlist.some((x) => x.id === meta.id) ? '✓ In Watchlist' : '+ Watchlist';
    });
    document.getElementById('btnFavorite').addEventListener('click', (e) => {
      toggleLibraryItem('favorites', meta);
      e.target.textContent = state.library.favorites.some((x) => x.id === meta.id) ? '♥ Favorited' : '♡ Favorite';
    });

    body.querySelectorAll('.play-direct-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = document.getElementById('inlinePlayerSlot');
        slot.innerHTML = `<video class="preview-player" controls autoplay playsinline src="${esc(btn.dataset.url)}"></video>`;
      });
    });

    body.querySelectorAll('.play-yt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ytId = btn.dataset.yt;
        const slot = document.getElementById('inlinePlayerSlot');
        slot.innerHTML = `<iframe class="preview-player" style="aspect-ratio:16/9;border:0" src="https://www.youtube.com/embed/${encodeURIComponent(ytId)}" allowfullscreen allow="autoplay; encrypted-media"></iframe>`;
      });
    });
  } catch (err) {
    body.innerHTML = `<div class="empty-state">Unable to load details: ${esc(err.message)}</div>`;
  }
}

async function loadProviderHealth() {
  const cards = document.getElementById('healthSummaryCards');
  const tbody = document.getElementById('healthTableBody');
  tbody.innerHTML = '<tr><td colspan="8" class="muted">Loading live provider telemetry…</td></tr>';

  try {
    const [pRes, hRes] = await Promise.all([fetch('/api/providers'), fetch('/api/health')]);
    const pData = await pRes.json();
    const hData = await hRes.json();
    const s = pData.summary || {};

    cards.innerHTML = `
      <div class="stat-card"><div class="stat-num">${s.total || 0}</div><div class="stat-label">Total Providers</div></div>
      <div class="stat-card"><div class="stat-num" style="color:#34d399">${s.healthy || 0}</div><div class="stat-label">Healthy</div></div>
      <div class="stat-card"><div class="stat-num" style="color:#fbbf24">${s.degraded || 0}</div><div class="stat-label">Degraded</div></div>
      <div class="stat-card"><div class="stat-num" style="color:#f87171">${s.open || 0}</div><div class="stat-label">Circuit Open</div></div>
      <div class="stat-card"><div class="stat-num">${hData.cache?.hits || 0}</div><div class="stat-label">Cache Hits</div></div>
      <div class="stat-card"><div class="stat-num">${hData.memoryMb?.heapUsed || 0} MB</div><div class="stat-label">Heap Memory</div></div>
    `;

    tbody.innerHTML = (pData.providers || [])
      .map(
        (p) => `
        <tr>
          <td><strong>${esc(p.name)}</strong><div class="muted small">${esc(p.id)}</div></td>
          <td>${esc(p.category)}</td>
          <td><span class="pill pill-${esc(p.status)}">${esc(p.status)} (${esc(p.circuitState)})</span></td>
          <td>${esc((p.regions || []).join(', '))}</td>
          <td>${esc(p.maxVerifiedQuality || 'Metadata / N/A')}</td>
          <td>${p.metrics?.successRate !== null ? `${p.metrics.successRate}%` : '—'}</td>
          <td>${p.metrics?.avgResponseTimeMs !== null ? `${p.metrics.avgResponseTimeMs} ms` : '—'}</td>
          <td>${p.requiresApiKey ? (p.configured ? 'Configured' : 'Optional BYOK') : 'Keyless'}</td>
        </tr>
      `,
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8">Failed to load provider health: ${esc(err.message)}</td></tr>`;
  }
}

async function handleConfigSubmit(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = {
    region: fd.get('region'),
    language: fd.get('language'),
    parentalRating: fd.get('parentalRating'),
    freeOnly: fd.get('freeOnly') === 'on',
    includeExternalLinks: fd.get('includeExternalLinks') === 'on',
    preferredSubLangs: String(fd.get('preferredSubLangs') || 'vie,eng')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    tmdbApiKey: fd.get('tmdbApiKey') || undefined,
    youtubeApiKey: fd.get('youtubeApiKey') || undefined,
    opensubtitlesApiKey: fd.get('opensubtitlesApiKey') || undefined,
    aiProvider: fd.get('aiProvider') || undefined,
    aiApiKey: fd.get('aiApiKey') || undefined,
  };

  try {
    const res = await fetch('/api/config/encode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Encoding failed');

    const localManifest = `${window.location.origin}/${data.token}/manifest.json`;
    state.currentManifestUrl = localManifest;
    document.getElementById('generatedManifestUrl').textContent = localManifest;
    document.getElementById('openInNuvioBtn').href = localManifest.replace(/^https?:\/\//i, 'stremio://');
    document.getElementById('configResultMeta').textContent =
      `Encrypted token generated for region ${data.appliedSettings.region} (${data.appliedSettings.language}). Keys are never stored on the server.`;
    showToast('Generated encrypted Nuvio Manifest URL!');
  } catch (err) {
    showToast(`Config error: ${err.message}`);
  }
}

async function runSubTool() {
  const content = document.getElementById('subToolInput').value;
  const offsetMs = Number(document.getElementById('subToolOffset').value || 0);
  const format = document.getElementById('subToolFormat').value;
  const out = document.getElementById('subToolOutput');

  try {
    const res = await fetch('/api/subtitles/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, offsetMs, format }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Processing failed');
    out.textContent = data.body;
    out.classList.remove('hidden');
    showToast(`Processed ${data.cueCount} cues (${data.format.toUpperCase()})`);
  } catch (err) {
    showToast(`Subtitle tool error: ${err.message}`);
  }
}

// Event bindings
document.getElementById('heroManifestUrl').textContent = defaultManifestUrl;
document.getElementById('generatedManifestUrl').textContent = defaultManifestUrl;
document.getElementById('openInNuvioBtn').href = defaultManifestUrl.replace(/^https?:\/\//i, 'stremio://');

document.querySelectorAll('.nav-btn').forEach((btn) =>
  btn.addEventListener('click', () => setActiveView(btn.dataset.view)),
);
document.querySelectorAll('[data-jump]').forEach((btn) =>
  btn.addEventListener('click', () => setActiveView(btn.dataset.jump)),
);
document.getElementById('brandHome').addEventListener('click', () => setActiveView('home'));
document.getElementById('quickCopyManifest').addEventListener('click', () => copyText(state.currentManifestUrl));
document.getElementById('copyGeneratedBtn').addEventListener('click', () =>
  copyText(document.getElementById('generatedManifestUrl').textContent),
);
document.getElementById('globalRegion').addEventListener('change', (e) => {
  state.region = e.target.value;
  loadHome();
});

document.getElementById('searchForm').addEventListener('submit', runGlobalSearch);
document.getElementById('aiMoodBtn').addEventListener('click', runMoodDiscovery);
document.getElementById('configForm').addEventListener('submit', handleConfigSubmit);
document.getElementById('refreshHealthBtn').addEventListener('click', loadProviderHealth);
document.getElementById('runSubToolBtn').addEventListener('click', runSubTool);

document.querySelectorAll('[data-cal]').forEach((btn) =>
  btn.addEventListener('click', () => {
    state.calendarTab = btn.dataset.cal;
    document.querySelectorAll('[data-cal]').forEach((b) => b.classList.toggle('active', b === btn));
    loadCalendar();
  }),
);
document.querySelectorAll('[data-lib]').forEach((btn) =>
  btn.addEventListener('click', () => {
    state.libraryTab = btn.dataset.lib;
    document.querySelectorAll('[data-lib]').forEach((b) => b.classList.toggle('active', b === btn));
    renderLibrary();
  }),
);

document.getElementById('exportLibraryBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.library, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'nuvio-omniverse-library.json';
  a.click();
});

document.getElementById('importLibraryInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    state.library = {
      watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
    saveLibrary();
    renderLibrary();
    showToast('Library imported successfully!');
  } catch {
    showToast('Invalid library JSON file.');
  }
});

const closeModal = () => {
  document.getElementById('detailModal').classList.add('hidden');
  document.getElementById('detailBody').innerHTML = '';
};
document.getElementById('modalClose').addEventListener('click', closeModal);
document.getElementById('modalBackdrop').addEventListener('click', closeModal);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// Auto-open Configure tab when visiting /configure
if (window.location.pathname.endsWith('/configure')) {
  setActiveView('configure');
}

loadHome();
