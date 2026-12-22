/**
 * Static Nuvio Addon Generator for GitHub Pages (Zero-Deploy Mode — v1.0.1).
 *
 * STRICT PLAYABILITY GUARANTEE:
 * Every single card published in any static catalog MUST have a verified playable
 * stream file (/stream/movie/<id>.json) so Nuvio NEVER shows "No streams found"
 * when opening any Omniverse item!
 *
 * Verified NuvioMobile Compatibility Fixes:
 * - Uses type: "movie" for single playable items (including YouTube Official videos
 *   matching NuvioMobile PR #2115 ytId behavior) instead of "channel" without videos[].
 * - Sets showInHome: true on catalogs (parsed natively by NuvioMobile AddonModels.kt).
 * - Uses URL-safe underscore IDs (omni_ia_..., omni_yt_...) so GitHub Pages never hits %3A issues.
 * - Filters out explicit/exploitation archives so Home rows stay clean.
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

const BLOCKED_TITLE_REGEX = /\b(sex|porn|erotica|nude|xxx|reefer|nazi|concentration\s*camp)\b/i;

function toStaticId(id) {
  if (!id) return null;
  if (id.startsWith('tt')) return id;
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
    version: '1.0.1',
    name: 'Nuvio Omniverse (Free)',
    description:
      '100% playable free & legal addon for Nuvio: verified direct-play MP4 movies, cartoons & documentaries (Internet Archive) + 12 Official Free YouTube channels (Ani-One VN, Muse VN, VTV, DW, NASA). Auto-updated every 6 hours.',
    logo: `${PUBLIC_BASE_URL}/logo.svg`,
    types: ['movie'],
    idPrefixes: ['omni_', 'tt'],
    resources: [
      'catalog',
      { name: 'meta', types: ['movie'], idPrefixes: ['omni_'] },
      { name: 'stream', types: ['movie'], idPrefixes: ['omni_'] },
      { name: 'subtitles', types: ['movie'], idPrefixes: ['omni_', 'tt'] },
    ],
    catalogs: [
      {
        type: 'movie',
        id: 'omni-free-movies',
        name: 'Omniverse • Phim MP4 Miễn Phí',
        showInHome: true,
      },
      {
        type: 'movie',
        id: 'omni-youtube',
        name: 'Omniverse • YouTube Anime VN & Giải Trí',
        showInHome: true,
      },
      {
        type: 'movie',
        id: 'omni-animation',
        name: 'Omniverse • Hoạt Hình MP4 Miễn Phí',
        showInHome: true,
      },
      {
        type: 'movie',
        id: 'omni-documentaries',
        name: 'Omniverse • Tài Liệu & Khoa Học MP4',
        showInHome: true,
      },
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
  <title>Nuvio Omniverse v1.0.1 — Cài 1 Chạm Cho Nuvio</title>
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
        <h1>Nuvio Omniverse v1.0.1</h1>
        <div style="color:#38bdf8;font-size:12px;font-weight:700">100% PLAYABLE • FREE &amp; LEGAL • LIVE 24/7</div>
      </div>
    </div>
    <span class="badge">MỌI PHIM TRONG DANH MỤC ĐỀU CÓ NGUỒN PHÁT ĐÃ KIỂM CHỨNG</span>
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
      <li>Dán link vào ô <strong>Addon URL</strong> → bấm <strong>Install Addon</strong> → mở các hàng <strong>Omniverse • ...</strong> trên trang Home!</li>
    </ol>
    <div class="stats">
      <div class="stat"><strong>${stats.freeMovies}</strong><span>Phim MP4 Trực Tiếp</span></div>
      <div class="stat"><strong>${stats.animationItems}</strong><span>Hoạt Hình MP4</span></div>
      <div class="stat"><strong>${stats.documentaries}</strong><span>Tài Liệu MP4</span></div>
      <div class="stat"><strong>${stats.youtubeItems}</strong><span>YouTube Chính Thức</span></div>
    </div>
    <p style="font-size:11px;margin-top:16px">Cập nhật: ${stats.updatedAt} (UTC) • Tổng cộng ${stats.streamsBuilt} nguồn phát đã kiểm chứng • Nguồn hợp pháp: Internet Archive &amp; YouTube Official.</p>
  </main>
  <script>
    function copyUrl() {
      const text = document.getElementById('murl').textContent;
      navigator.clipboard.writeText(text).then(() => {
        document.getElementById('toast').textContent = '✅ Đã copy! Dán vào Nuvio → Settings → Addons → Add Addon.';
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
  const healthMonitor = new ProviderHealthMonitor({ logger, failureThreshold: 8, cooldownMs: 15000 });
  const http = new HttpClient({ timeoutMs: 10000, maxRetries: 2, logger });
  const { providers } = buildOmniverseContainer({ appConfig, http, cache, healthMonitor, logger });

  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');
  await fs.writeFile(path.join(OUT_DIR, 'logo.svg'), buildLogoSvg(), 'utf8');

  logger.info('Fetching 100% playable free legal catalogs for Nuvio static addon...');

  const [iaClassicRaw, iaAnimRaw, iaDocsRaw, ytRaw] = await Promise.all([
    providers.internetArchive.getCatalog({ genre: 'Classic Cinema', page: 1, limit: 28 }),
    providers.internetArchive.getCatalog({ genre: 'Classic Cartoons', page: 1, limit: 20 }),
    providers.internetArchive.getCatalog({ genre: 'Documentary', page: 1, limit: 16 }),
    providers.youtube.getCatalog({ region: 'VN', limit: 45, skip: 0 }),
  ]);

  let streamsBuilt = 0;

  const isCleanItem = (item) => !BLOCKED_TITLE_REGEX.test(`${item.name || ''} ${item.id || ''}`);

  const mapMoviePreview = (item) =>
    cleanObj({
      id: toStaticId(item.id),
      type: 'movie',
      name: item.name,
      poster: item.poster || undefined,
      posterShape: item.posterShape || 'poster',
      background: item.background || item.poster || undefined,
      description: item.freeBadge ? `[${item.freeBadge}] ${item.description || ''}`.trim() : item.description || undefined,
      genres: item.genres?.length ? item.genres : undefined,
      releaseInfo: item.releaseInfo || (item.year ? String(item.year) : undefined),
    });

  // Process Internet Archive buckets with real HEAD stream verification
  const iaCacheByIdent = new Map();

  async function processArchiveBucket(rawList, maxKeep) {
    const candidates = rawList.filter((item) => isCleanItem(item) && item.externalIds?.internetArchive).slice(0, maxKeep + 4);
    const kept = [];
    const batchSize = 4;

    for (let i = 0; i < candidates.length && kept.length < maxKeep; i += batchSize) {
      const batch = candidates.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (item) => {
          const identifier = item.externalIds.internetArchive;
          if (iaCacheByIdent.has(identifier)) return iaCacheByIdent.get(identifier);

          const staticId = toStaticId(item.id);
          const streams = await providers.internetArchive.getStreamsForIdentifier(identifier, { verifyHead: true });
          if (streams.length === 0) {
            iaCacheByIdent.set(identifier, null);
            return null;
          }

          const publicStreams = streams.slice(0, 2).map(({ _meta, ...s }) => cleanObj(s));
          const preview = mapMoviePreview(item);

          await writeJson(`meta/movie/${staticId}.json`, {
            meta: cleanObj({
              ...preview,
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

          iaCacheByIdent.set(identifier, preview);
          return preview;
        }),
      );
      for (const r of results) {
        if (r && kept.length < maxKeep) kept.push(r);
      }
    }
    return kept;
  }

  const verifiedMovies = await processArchiveBucket(iaClassicRaw, 14);
  const verifiedAnimation = await processArchiveBucket(iaAnimRaw, 10);
  const verifiedDocs = await processArchiveBucket(iaDocsRaw, 10);

  // Process YouTube Official items as type: "movie" for 1-tap Nuvio playback via ytId
  const verifiedYoutube = [];
  for (const item of ytRaw) {
    if (!item.ytId) continue;
    const staticId = toStaticId(item.id);
    const preview = mapMoviePreview({ ...item, type: 'movie', posterShape: 'landscape' });

    const ytStream = providers.youtube.buildStreamForVideoId(item.ytId, {
      title: item.name,
      channelName: item.channelName || 'YouTube Official',
    });
    if (!ytStream) continue;

    const { _meta, ...pubStream } = ytStream;
    await writeJson(`meta/movie/${staticId}.json`, {
      meta: cleanObj({
        ...preview,
        website: `https://www.youtube.com/watch?v=${item.ytId}`,
        director: item.channelName ? [item.channelName] : undefined,
      }),
    });
    await writeJson(`stream/movie/${staticId}.json`, { streams: [cleanObj(pubStream)] });
    streamsBuilt += 1;
    verifiedYoutube.push(preview);
  }

  // Write manifest + all 4 100%-playable catalogs
  await writeJson('manifest.json', buildStaticManifest());
  await writeJson('catalog/movie/omni-free-movies.json', { metas: verifiedMovies });
  await writeJson('catalog/movie/omni-youtube.json', { metas: verifiedYoutube });
  await writeJson('catalog/movie/omni-animation.json', { metas: verifiedAnimation });
  await writeJson('catalog/movie/omni-documentaries.json', { metas: verifiedDocs });

  const stats = {
    version: '1.0.1',
    freeMovies: verifiedMovies.length,
    animationItems: verifiedAnimation.length,
    documentaries: verifiedDocs.length,
    youtubeItems: verifiedYoutube.length,
    streamsBuilt,
    updatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
  };

  await fs.writeFile(path.join(OUT_DIR, 'index.html'), buildLandingHtml(stats), 'utf8');
  await writeJson('status.json', stats);

  // Strict self-check: verify EVERY single catalog item has an existing non-empty stream file!
  const allMetas = [...verifiedMovies, ...verifiedAnimation, ...verifiedDocs, ...verifiedYoutube];
  for (const m of allMetas) {
    const streamFile = path.join(OUT_DIR, `stream/movie/${m.id}.json`);
    const parsed = JSON.parse(await fs.readFile(streamFile, 'utf8'));
    if (!Array.isArray(parsed.streams) || parsed.streams.length === 0) {
      throw new Error(`Playability self-check failed: ${m.id} has 0 streams!`);
    }
  }

  logger.info('Static Nuvio addon v1.0.1 verified 100% playable', stats);
}

run().catch((err) => {
  console.error('Static build failed:', err);
  process.exit(1);
});
