import assert from 'node:assert/strict';
import test from 'node:test';

import { createApp } from '../../src/core/app.js';
import { loadConfig } from '../../src/core/config.js';
import { createLogger } from '../../src/core/logger.js';

async function startLiveServer() {
  const appConfig = loadConfig({
    NODE_ENV: 'test',
    CONFIG_SECRET: 'live-test-secret-key-at-least-32-characters',
    ENABLE_DISK_CACHE: 'false',
    RATE_LIMIT_MAX: '200',
    BASE_URL: 'http://localhost:7000',
  });

  const { app, context } = createApp({
    appConfig,
    logger: createLogger({ level: 'silent' }),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    context,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

test('live E2E: Nuvio catalogs, verified Internet Archive MP4 playback, YouTube ytId, subtitles, search & SSRF guard', async () => {
  const srv = await startLiveServer();
  try {
    // 1. Free Legal Movies catalog (Internet Archive)
    const freeCatRes = await fetch(`${srv.baseUrl}/catalog/movie/omni-free-movies.json`);
    assert.equal(freeCatRes.status, 200);
    const freeCat = await freeCatRes.json();
    assert.ok(freeCat.metas.length > 0, 'Internet Archive free movies catalog must return real items');
    assert.ok(freeCat.metas[0].id.startsWith('omni:ia:'));

    // 2. Official Free YouTube catalog (Ani-One VN / Muse VN / VTV / etc.)
    const ytCatRes = await fetch(`${srv.baseUrl}/catalog/channel/omni-youtube.json`);
    assert.equal(ytCatRes.status, 200);
    const ytCat = await ytCatRes.json();
    assert.ok(ytCat.metas.length > 0, 'YouTube Official RSS catalog must return real videos');
    const firstYt = ytCat.metas[0];
    assert.ok(firstYt.id.startsWith('omni:yt:'));

    // Verify Nuvio ytId stream response for that real YouTube video
    const ytStreamRes = await fetch(`${srv.baseUrl}/stream/channel/${encodeURIComponent(firstYt.id)}.json`);
    assert.equal(ytStreamRes.status, 200);
    const ytStreams = await ytStreamRes.json();
    assert.equal(ytStreams.streams.length, 1);
    assert.match(ytStreams.streams[0].ytId, /^[A-Za-z0-9_-]{11}$/);

    // 3. Anime catalog (AniList GraphQL)
    const animeCatRes = await fetch(`${srv.baseUrl}/catalog/series/omni-anime.json`);
    assert.equal(animeCatRes.status, 200);
    const animeCat = await animeCatRes.json();
    assert.ok(animeCat.metas.length > 0, 'AniList anime catalog must return real anime');

    // 4. Verified direct MP4 stream from Internet Archive using the live catalog's top movie
    const topFreeId = freeCat.metas[0].id;
    const iaMetaRes = await fetch(`${srv.baseUrl}/meta/movie/${encodeURIComponent(topFreeId)}.json`);
    assert.equal(iaMetaRes.status, 200);
    const iaMeta = await iaMetaRes.json();
    assert.ok(iaMeta.meta && iaMeta.meta.id === topFreeId, 'Meta endpoint must return details for live IA item');

    const iaStreamRes = await fetch(`${srv.baseUrl}/stream/movie/${encodeURIComponent(topFreeId)}.json`);
    assert.equal(iaStreamRes.status, 200);
    const iaStreams = await iaStreamRes.json();
    assert.ok(iaStreams.streams.length > 0, `Must return at least one HEAD-verified playable MP4 stream for ${topFreeId}`);
    assert.match(iaStreams.streams[0].url, /^https:\/\/archive\.org\/download\//);
    assert.ok(iaStreams.streams[0].name.includes('Internet Archive'));

    // 5. Subtitles (OpenSubtitles v3 keyless for The Matrix tt0133093)
    const subRes = await fetch(`${srv.baseUrl}/subtitles/movie/tt0133093.json`);
    assert.equal(subRes.status, 200);
    const subData = await subRes.json();
    assert.ok(subData.subtitles.length > 0, 'OpenSubtitles v3 must return real subtitles');
    assert.ok(subData.subtitles[0].url.startsWith('http'));

    // 6. Global multi-provider search (Spirited Away)
    const searchRes = await fetch(`${srv.baseUrl}/api/search?q=${encodeURIComponent('Spirited Away')}`);
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(searchData.items.length > 0, 'Universal search must return real results');
    assert.ok(searchData.providersQueried.length >= 4);

    // 7. Anime Seasonal Calendar & New TV Episodes
    const calRes = await fetch(`${srv.baseUrl}/api/anime/calendar`);
    assert.equal(calRes.status, 200);
    const calData = await calRes.json();
    assert.ok(calData.items.length > 0);

    const tvRes = await fetch(`${srv.baseUrl}/api/tv/new-episodes`);
    assert.equal(tvRes.status, 200);
    const tvData = await tvRes.json();
    assert.ok(Array.isArray(tvData.episodes));

    // 8. Subtitle toolkit API (delay shift + SRT->VTT conversion)
    const procRes = await fetch(`${srv.baseUrl}/api/subtitles/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: '1\n00:00:01,000 --> 00:00:03,000\nXin chào Nuvio\n',
        offsetMs: 500,
        format: 'vtt',
      }),
    });
    assert.equal(procRes.status, 200);
    const procData = await procRes.json();
    assert.equal(procData.cueCount, 1);
    assert.match(procData.body, /^WEBVTT/);
    assert.match(procData.body, /00:00:01\.500 --> 00:00:03\.500/);

    // 9. Security: SSRF blocked on subtitle proxy
    const ssrfRes = await fetch(
      `${srv.baseUrl}/api/subtitles/serve?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data/')}`,
    );
    assert.equal(ssrfRes.status, 403);

    // 10. Provider Health Telemetry recorded live metrics
    const provRes = await fetch(`${srv.baseUrl}/api/providers`);
    assert.equal(provRes.status, 200);
    const provData = await provRes.json();
    assert.ok(provData.summary.healthy >= 4, `Expected >=4 healthy providers after live run, got ${provData.summary.healthy}`);

    // 11. Web Portal HTML & static assets served cleanly
    const webRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(webRes.status, 200);
    assert.match(await webRes.text(), /NUVIO OMNIVERSE/);
    const jsRes = await fetch(`${srv.baseUrl}/web/app.js`);
    assert.equal(jsRes.status, 200);
  } finally {
    await srv.close();
  }
});
