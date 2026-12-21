import assert from 'node:assert/strict';
import test from 'node:test';

import { createApp } from '../../src/core/app.js';
import { loadConfig } from '../../src/core/config.js';
import { createLogger } from '../../src/core/logger.js';

async function startTestServer(overrides = {}) {
  const appConfig = loadConfig({
    NODE_ENV: 'test',
    CONFIG_SECRET: 'test-secret-key-minimum-32-characters-long',
    ENABLE_DISK_CACHE: 'false',
    RATE_LIMIT_MAX: String(overrides.rateLimitMax ?? 50),
    RATE_LIMIT_WINDOW_MS: '60000',
    BASE_URL: 'http://localhost:7000',
  });

  const { app, context } = createApp({
    appConfig,
    logger: createLogger({ level: 'silent' }),
    addonHandlers: {
      catalog: async () => ({ metas: [] }),
      meta: async () => ({ meta: null }),
      stream: async () => ({ streams: [] }),
      subtitles: async () => ({ subtitles: [] }),
    },
    ...overrides,
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    context,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

test('integration: Nuvio /manifest.json conforms to protocol and sets CORS headers', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/manifest.json`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    const manifest = await res.json();
    assert.equal(manifest.id, 'org.nuvio.omniverse');
    assert.equal(manifest.version, '1.0.0');
    assert.ok(Array.isArray(manifest.types) && manifest.types.includes('movie'));
    assert.ok(Array.isArray(manifest.resources) && manifest.resources.length === 4);
    assert.ok(Array.isArray(manifest.catalogs) && manifest.catalogs.length >= 8);
    assert.deepEqual(manifest.idPrefixes, ['tt', 'omni:']);
    assert.equal(manifest.behaviorHints.configurable, true);
    assert.equal(manifest.behaviorHints.configurationRequired, false);
  } finally {
    await srv.close();
  }
});

test('integration: encrypted /:config/manifest.json customizes manifest and rejects tampered tokens', async () => {
  const srv = await startTestServer();
  try {
    const encRes = await fetch(`${srv.baseUrl}/api/config/encode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        region: 'US',
        language: 'en-US',
        freeOnly: false,
        tmdbApiKey: 'secret-user-key',
      }),
    });
    assert.equal(encRes.status, 200);
    const encData = await encRes.json();
    assert.ok(encData.token);
    assert.equal(encData.appliedSettings.region, 'US');
    assert.equal(encData.appliedSettings.hasCustomTmdbKey, true);
    assert.ok(!JSON.stringify(encData).includes('secret-user-key'));

    const customManifestRes = await fetch(`${srv.baseUrl}/${encData.token}/manifest.json`);
    assert.equal(customManifestRes.status, 200);
    const customManifest = await customManifestRes.json();
    assert.equal(customManifest.name, 'Nuvio Omniverse (US)');

    const badRes = await fetch(`${srv.baseUrl}/invalid-token-123/manifest.json`);
    assert.equal(badRes.status, 400);
  } finally {
    await srv.close();
  }
});

test('integration: addon protocol routes validate inputs and return spec-valid JSON envelopes', async () => {
  const srv = await startTestServer();
  try {
    const catRes = await fetch(`${srv.baseUrl}/catalog/movie/omni-free-movies.json`);
    assert.equal(catRes.status, 200);
    assert.deepEqual(await catRes.json(), { metas: [] });

    const catExtraRes = await fetch(
      `${srv.baseUrl}/catalog/movie/omni-search-movies/search=Inception&skip=20.json`,
    );
    assert.equal(catExtraRes.status, 200);
    assert.deepEqual(await catExtraRes.json(), { metas: [] });

    const metaRes = await fetch(`${srv.baseUrl}/meta/movie/tt1254207.json`);
    assert.equal(metaRes.status, 200);
    assert.deepEqual(await metaRes.json(), { meta: null });

    const streamRes = await fetch(`${srv.baseUrl}/stream/movie/tt1254207.json`);
    assert.equal(streamRes.status, 200);
    assert.deepEqual(await streamRes.json(), { streams: [] });

    const subRes = await fetch(`${srv.baseUrl}/subtitles/movie/tt1254207.json`);
    assert.equal(subRes.status, 200);
    assert.deepEqual(await subRes.json(), { subtitles: [] });

    // Invalid content type rejected cleanly
    const badTypeRes = await fetch(`${srv.baseUrl}/stream/unknown/tt1254207.json`);
    assert.equal(badTypeRes.status, 400);
  } finally {
    await srv.close();
  }
});

test('integration: health probes, provider telemetry, portal HTML, and rate limiting', async () => {
  const srv = await startTestServer({ rateLimitMax: 5 });
  try {
    const hz = await fetch(`${srv.baseUrl}/healthz`);
    assert.equal(hz.status, 200);
    assert.equal((await hz.json()).status, 'ok');

    const rz = await fetch(`${srv.baseUrl}/readyz`);
    assert.equal(rz.status, 200);
    assert.equal((await rz.json()).status, 'ready');

    const ah = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(ah.status, 200);
    const healthJson = await ah.json();
    assert.equal(healthJson.status, 'ok');
    assert.ok(!JSON.stringify(healthJson).includes('test-secret-key'));

    const prov = await fetch(`${srv.baseUrl}/api/providers`);
    assert.equal(prov.status, 200);
    assert.ok(Array.isArray((await prov.json()).providers));

    const portal = await fetch(`${srv.baseUrl}/configure`);
    assert.equal(portal.status, 200);
    assert.match(portal.headers.get('content-type') || '', /text\/html/);
    assert.equal(portal.headers.get('x-frame-options'), 'DENY');

    // Trigger rate limit (limit=5; we already made 4 non-exempt requests above)
    await fetch(`${srv.baseUrl}/manifest.json`); // 5th
    const limited = await fetch(`${srv.baseUrl}/manifest.json`); // 6th -> 429
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get('retry-after'));

    // /healthz remains exempt even while rate-limited
    const hzAfter = await fetch(`${srv.baseUrl}/healthz`);
    assert.equal(hzAfter.status, 200);
  } finally {
    await srv.close();
  }
});
