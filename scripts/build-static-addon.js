/**
 * Static Nuvio Addon Generator for GitHub Pages (Zero-Deploy Mode).
 *
 * Fetches REAL live data from our keyless legal providers (Internet Archive MP4s,
 * 12 verified Official YouTube channels, AniList Anime, TVmaze, Cinemeta, OpenSubtitles v3)
 * and outputs a 100% Stremio/Nuvio-compliant static HTTPS addon tree under dist-pages/.
 *
 * Uses URL-safe hyphen/underscore IDs (omni_ia_..., omni_yt_..., omni_al_..., tt...)
 * so static hosts like GitHub Pages never suffer %3A colon-encoding mismatches.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { TieredCache } from '../src/core/cache.js';
import { loadConfig } from '../src/core/config.js';
import { buildOmniverseContainer } from '../src/core/container.js';
import { ProviderHealthMonitor } from '../src/core/health-monitor.js';
import { HttpClient } from '../src/core/http-client.js';
import { createLogger } from '../src/core/logger.js';

const OUT_DIR = path.resolve(process.env.STATIC_OUT_DIR || './dist-pages');
const PUBLIC_BASE_URL = (
  process.env.PAGES_BASE_URL || 'https://louislee720.github.io/nuvio-omniverse'
).replace(/\/+$/, '');

function toStaticId(id) {
  if (!id) return null;
  if (id.startsWith('tt')) return id;
  // Convert omni:ia:foo -> omni_ia_foo (sanitize unsafe filename chars)
  return id
    .replace(/^omni:/, 'omni_')
    .replace(/:/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '_');
}

async function writeJson(relPath, data) {
  const full = path.join(OUT_DIR, relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, JSON.stringify(data), 'utf8');
}

function cleanObj(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null));
}

function buildStaticManifest() {
  return {
    id: 'org.nuvio.omniverse',
    version: '1.0.0',
    name: 'Nuvio Omniverse (Free)',
    description:
      'Free-first, legal entertainment addon for Nuvio: verified Internet Archive MP4 movies, 12 Official Free YouTube channels (Ani-One VN, Muse VN, VTV, DW, NASA...), Anime & International discovery, and Vietnamese-first subtitles. Auto-updated every 6 hours.',
    logo: `${PUBLIC_BASE_URL}/logo.svg`,
    types: ['movie', 'series', 'channel'],
    idPrefixes: ['tt', 'omni_'],
    resources: [
      'catalog',
      { name: 'meta', types: ['movie', 'series', 'channel'], idPrefixes: ['omni_'] },
      { name: 'stream', types: ['movie', 'series', 'channel'], idPrefixes: ['tt', 'omni_'] },
      { name: 'subtitles', types: ['movie', 'series'], idPrefixes: ['tt', 'omni_'] },
    ],
    catalogs: [
      { type: 'movie', id: 'omni-free-movies', name: 'Omniverse • Free Legal Movies (MP4)' },
      { type: 'channel', id: 'omni-youtube', name: 'Omniverse • YouTube Official (Anime VN & Free)' },
      { type: 'series', id: 'omni-anime', name: 'Omniverse • Trending Anime & Seasonal' },
      { type: 'movie', id: 'omni-documentaries', name: 'Omniverse • Free Documentaries & Science' },
      { type: 'movie', id: 'omni-global-movies', name: 'Omniverse • Popular International Movies' },
      { type: 'series', id: 'omni-global-series', name: 'Omniverse • Popular Global Series' },
    ],
    behaviorHints: {
      adult: false,
      p2p: false,
      configurable: false,
      configurationRequired: false,
    },
  };
}

function buildLogoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="50%" stop-color="#06b6d4"/>
      <stop offset="100%" stop-color="#10b981"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="52" fill="#090d16"/>
  <circle cx="128" cy="128" r="84" fill="none" stroke="url(#g)" stroke-width="14"/>
  <polygon points="106,86 174,128 106,170" fill="url(#g)"/>
</svg>`;
}

function buildLandingHtml(stats) {
  const manifestUrl = `${PUBLIC_BASE_URL}/manifest.json`;
  const stremioUrl = manifestUrl.replace(/^https?:\/\//i, 'stremio://');
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Nuvio Omniverse — Cài 1 Chạm Cho Nuvio</title>
  <link rel="icon" type="image/svg+xml" href="./logo.svg" />
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif; background: radial-gradient(circle at top right, rgba(99,102,241,0.22), transparent 45%), #070b14; color: #f1f5f9; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .card { width: 100%; max-width: 680px; background: #0f172a; border: 1px solid rgba(148,163,184,0.2); border-radius: 22px; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.5); }
    .top { display: flex; align-items: center; gap: 14px; }
    .top img { width: 52px; height: 52px; border-radius: 12px; }
    .badge { display: inline-block; margin-top: 14px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.35); }
    h1 { margin: 0; font-size: 24px; }
    p { color: #94a3b8; line-height: 1.6; font-size: 14px; }
    code { display: block; background: #060a13; border: 1px solid rgba(56,189,248,0.35); border-radius: 12px; padding: 14px; color: #38bdf8; word-break: break-all; font-size: 13px; margin: 14px 0; }
    .btns { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
    button, a.btn { flex: 1; min-width: 180px; text-align: center; text-decoration: none; border: 0; border-radius: 12px; padding: 13px 16px; font-size: 15px; font-weight: 700; cursor: pointer; color: #fff; }
    .primary { background: linear-gradient(135deg, #6366f1, #06b6d4); }
    .secondary { background: #1e293b; border: 1px solid rgba(148,163,184,0.25); }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-top: 20px; }
    .stat { background: #111c33; border: 1px solid rgba(148,163,184,0.14); border-radius: 12px; padding: 12px; text-align: center; }
    .stat strong { display: block; font-size: 20px; color: #38bdf8; }
    .stat span { font-size: 11px; color: #94a3b8; }
    ol { color: #cbd5e1; padding-left: 20px; font-size: 14px; line-height: 1.7; }
    .toast { margin-top: 10px; color: #34d399; font-weight: 600; font-size: 13px; min-height: 18px; }
  </style>
</head>
<body>
  <main class="card">
    <div class="top">
      <img src="./logo.svg" alt="Nuvio Omniverse" />
      <div>
        <h1>Nuvio Omniverse</h1>
        <div style="color:#38bdf8;font-size:12px;font-weight:700">ONE ADDON • ONE WORLD • FREE-FIRST</div>
      </div>
    </div>
    <span class="badge">LIVE 24/7 • KHÔNG CẦN DEPLOY • CẬP NHẬT TỰ ĐỘNG</span>
    <p>Copy đường link bên dưới rồi dán vào app <strong>Nuvio</strong> trên iPad, iPhone, Android TV hoặc máy tính:</p>
    <code id="murl">${manifestUrl}</code>
    <div class="btns">
      <button class="primary" onclick="copyUrl()">📋 Copy Link Manifest</button>
      <a class="btn secondary" href="${stremioUrl}">⚡ Mở trực tiếp Nuvio</a>
    </div>
    <div id="toast" class="toast"></div>
    <ol>
      <li>Bấm <strong>Copy Link Manifest</strong> ở trên.</li>
      <li>Mở app <strong>Nuvio</strong> → <strong>Settings</strong> → <strong>Addons</strong> → <strong>Add Addon</strong>.</li>
      <li>Dán link vào ô <strong>Addon URL</strong> → bấm <strong>Install Addon</strong> là xem được ngay!</li>
    </ol>
    <div class="stats">
      <div class="stat"><strong>${stats.freeMovies}</strong><span>Phim MP4 Miễn Phí</span></div>
      <div class="stat"><strong>${stats.youtubeItems}</strong><span>YouTube Chính Thức</span></div>
      <div class="stat"><strong>${stats.animeItems}</strong><span>Anime &amp; Mùa Mới</span></div>
      <div class="stat"><strong>${stats.streamsBuilt}</strong><span>Nguồn Đã Xác Minh</span></div>
    </div>
    <p style="font-size:11px;margin-top:16px">Cập nhật lần cuối: ${stats.updatedAt} (UTC) • Nguồn hợp pháp: Internet Archive, YouTube Official (Ani-One VN, Muse VN, VTV, DW, NASA...), AniList, TVmaze, Cinemeta &amp; OpenSubtitles.</p>
  </main>
  <script>
    function copyUrl() {
      const text = document.getElementById('murl').textContent;
      navigator.clipboard.writeText(text).then(() => {
        document.getElementById('toast').textContent = '✅ Đã copy! Giờ mở Nuvio → Settings → Addons → Add Addon và dán vào.';
      }).catch(() => prompt('Copy link này:', text));
    }
  </script>
</body>
</html>`;
}

async function run() {
  const logger = createLogger({ level: 'info' });
  const appConfig = loadConfig({
    NODE_ENV: 'development',
    CONFIG_SECRET: 'static-build-secret-not-used-in-output-32chars',
    ENABLE_DISK_CACHE: 'false',
    BASE_URL: PUBLIC_BASE_URL,
  });

  const cache = new TieredCache({ maxEntries: 1000, enableDisk: false });
  const healthMonitor = new ProviderHealthMonitor({ logger, failureThreshold: 6, cooldownMs: 15000 });
  const http = new HttpClient({ timeoutMs: 10000, maxRetries: 2, logger });
  const { providers } = buildOmniverseContainer({ appConfig, http, cache, healthMonitor, logger });

  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');
  await fs.writeFile(path.join(OUT_DIR, 'logo.svg'), buildLogoSvg(), 'utf8');

  logger.info('Fetching live keyless catalogs for static Nuvio addon...');

  const [iaFreeRaw, iaDocsRaw, ytRaw, animeRaw, globalMoviesRaw, globalSeriesRaw] = await Promise.all([
    providers.internetArchive.getCatalog({ genre: 'All Free', page: 1, limit: 16 }),
    providers.internetArchive.getCatalog({ genre: 'Documentary', page: 1, limit: 10 }),
    providers.youtube.getCatalog({ region: 'VN', limit: 40, skip: 0 }),
    providers.anilist.getCatalog({ page: 1, perPage: 24, moviesOnly: false }),
    providers.cinemeta.getPopular({ type: 'movie', limit: 24 }),
    providers.tvmaze.getPopularShows({ page: 0, limit: 24 }),
  ]);

  let streamsBuilt = 0;

  // Helper to write preview, meta, and stream files safely
  const mapPreview = (item) =>
    cleanObj({
      id: toStaticId(item.id),
      type: item.type,
      name: item.name,
      poster: item.poster || undefined,
      posterShape: item.posterShape || (item.type === 'channel' ? 'landscape' : 'poster'),
      background: item.background || item.poster || undefined,
      description: item.freeBadge ? `[${item.freeBadge}] ${item.description || ''}`.trim() : item.description || undefined,
      genres: item.genres?.length ? item.genres : undefined,
      releaseInfo: item.releaseInfo || (item.year ? String(item.year) : undefined),
      imdbRating: item.imdbRating || undefined,
    });

  // 1. Internet Archive Free Movies + Verified MP4 Streams (top 18) & Docs (top 12)
  const iaAll = [...iaFreeRaw.slice(0, 18), ...iaDocsRaw.slice(0, 12)];
  const iaSeen = new Set();
  const verifiedIaFree = [];
  const verifiedIaDocs = [];

  for (const item of iaAll) {
    const identifier = item.externalIds?.internetArchive;
    if (!identifier || iaSeen.has(identifier)) continue;
    iaSeen.add(identifier);

    const staticId = toStaticId(item.id);
    const streams = await providers.internetArchive.getStreamsForIdentifier(identifier, { verifyHead: true });
    if (streams.length === 0) continue; // Only include verified playable MP4s!

    const publicStreams = streams.map(({ _meta, ...s }) => cleanObj(s));
    await writeJson(`meta/movie/${staticId}.json`, {
      meta: cleanObj({
        ...mapPreview(item),
        website: `https://archive.org/details/${encodeURIComponent(identifier)}`,
        country: item.country,
        runtime: item.runtime,
      }),
    });
    await writeJson(`stream/movie/${staticId}.json`, { streams: publicStreams });
    streamsBuilt += publicStreams.length;

    const subs = await providers.internetArchive.getSidecarSubtitles(identifier);
    if (subs.length > 0) {
      await writeJson(`subtitles/movie/${staticId}.json`, {
        subtitles: subs.map((s) => ({ id: s.id, url: s.url, lang: s.lang, label: s.label })),
      });
    }

    if (iaFreeRaw.some((x) => x.externalIds?.internetArchive === identifier)) {
      verifiedIaFree.push(mapPreview(item));
    }
    if (iaDocsRaw.some((x) => x.externalIds?.internetArchive === identifier)) {
      verifiedIaDocs.push(mapPreview(item));
    }
  }

  // 2. YouTube Official Free Channels -> native ytId streams
  const ytPreviews = [];
  for (const item of ytRaw) {
    if (!item.ytId) continue;
    const staticId = toStaticId(item.id);
    const preview = mapPreview(item);
    ytPreviews.push(preview);

    const ytStream = providers.youtube.buildStreamForVideoId(item.ytId, {
      title: item.name,
      channelName: item.channelName || 'YouTube Official',
    });
    if (ytStream) {
      const { _meta, ...pubStream } = ytStream;
      await writeJson(`meta/channel/${staticId}.json`, {
        meta: cleanObj({
          ...preview,
          website: `https://www.youtube.com/watch?v=${item.ytId}`,
          director: item.channelName ? [item.channelName] : undefined,
        }),
      });
      await writeJson(`stream/channel/${staticId}.json`, { streams: [cleanObj(pubStream)] });
      streamsBuilt += 1;
    }
  }

  // 3. AniList Anime -> meta + official trailer ytId stream if available
  const animePreviews = [];
  for (const item of animeRaw) {
    const staticId = toStaticId(item.id);
    const preview = mapPreview(item);
    animePreviews.push(preview);

    const trailers = item.trailerYtId ? [{ source: item.trailerYtId, type: 'Trailer' }] : undefined;
    await writeJson(`meta/series/${staticId}.json`, {
      meta: cleanObj({
        ...preview,
        country: item.country,
        runtime: item.runtime,
        trailers,
      }),
    });
    if (item.trailerYtId) {
      const trStream = providers.youtube.buildStreamForVideoId(item.trailerYtId, {
        title: `${item.name} — Official Trailer`,
        channelName: 'Official Trailer',
        qualityLabel: 'Trailer (YouTube)',
      });
      if (trStream) {
        const { _meta, ...pubStream } = trStream;
        await writeJson(`stream/series/${staticId}.json`, { streams: [cleanObj(pubStream)] });
        streamsBuilt += 1;
      }
    }
  }

  // 4. Global Movies (Cinemeta tt...) + Vietnamese-first OpenSubtitles v3 for top 10
  const globalMoviePreviews = globalMoviesRaw.map(mapPreview);
  for (const item of globalMoviesRaw.slice(0, 10)) {
    if (!item.id?.startsWith('tt')) continue;
    try {
      const subs = await providers.opensubtitlesV3.search({ type: 'movie', id: item.id });
      if (subs.length > 0) {
        const sorted = subs.sort((a, b) => (a.lang === 'vie' ? -1 : b.lang === 'vie' ? 1 : 0));
        await writeJson(`subtitles/movie/${item.id}.json`, {
          subtitles: sorted.slice(0, 15).map((s) => ({ id: s.id, url: s.url, lang: s.lang, label: s.label })),
        });
      }
    } catch {
      // Skip subtitle fetch errors cleanly
    }
  }

  // 5. Global Series (TVmaze)
  const globalSeriesPreviews = globalSeriesRaw.map(mapPreview);

  // Write all static catalogs
  await writeJson('manifest.json', buildStaticManifest());
  await writeJson('catalog/movie/omni-free-movies.json', { metas: verifiedIaFree });
  await writeJson('catalog/channel/omni-youtube.json', { metas: ytPreviews });
  await writeJson('catalog/series/omni-anime.json', { metas: animePreviews });
  await writeJson('catalog/movie/omni-documentaries.json', { metas: verifiedIaDocs });
  await writeJson('catalog/movie/omni-global-movies.json', { metas: globalMoviePreviews });
  await writeJson('catalog/series/omni-global-series.json', { metas: globalSeriesPreviews });

  const stats = {
    freeMovies: verifiedIaFree.length,
    youtubeItems: ytPreviews.length,
    animeItems: animePreviews.length,
    documentaries: verifiedIaDocs.length,
    globalMovies: globalMoviePreviews.length,
    globalSeries: globalSeriesPreviews.length,
    streamsBuilt,
    updatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
  };

  await fs.writeFile(path.join(OUT_DIR, 'index.html'), buildLandingHtml(stats), 'utf8');
  await writeJson('status.json', stats);

  logger.info('Static Nuvio addon generated successfully', stats);
}

run().catch((err) => {
  console.error('Static build failed:', err);
  process.exit(1);
});
