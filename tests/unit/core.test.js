import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { parseExtraArgs, validateContentType, validateItemId } from '../../src/addon/extra-parser.js';
import { TieredCache } from '../../src/core/cache.js';
import {
  decodeUserConfig,
  encodeUserConfig,
  getPublicConfigSummary,
  loadConfig,
} from '../../src/core/config.js';
import { ProviderHealthMonitor } from '../../src/core/health-monitor.js';
import { HttpClient } from '../../src/core/http-client.js';
import { createLogger } from '../../src/core/logger.js';
import { assertSafeUrl, isPrivateIp } from '../../src/utils/ssrf-guard.js';

test('config: AES-256-GCM token roundtrip and tamper rejection', () => {
  const secret = 'a'.repeat(40);
  const token = encodeUserConfig(
    {
      region: 'vn',
      language: 'vi-VN',
      freeOnly: true,
      includeExternalLinks: true,
      parentalRating: 'PG-13',
      preferredSubLangs: ['vie', 'eng'],
      tmdbApiKey: 'super-secret-tmdb-key',
    },
    secret,
  );

  assert.ok(!token.includes('super-secret-tmdb-key'), 'Token must not contain plaintext key');

  const decoded = decodeUserConfig(token, secret);
  assert.equal(decoded.region, 'VN');
  assert.equal(decoded.language, 'vi-VN');
  assert.equal(decoded.freeOnly, true);
  assert.equal(decoded.includeExternalLinks, true);
  assert.equal(decoded.parentalRating, 'PG-13');
  assert.deepEqual(decoded.preferredSubLangs, ['vie', 'eng']);
  assert.equal(decoded.tmdbApiKey, 'super-secret-tmdb-key');

  // Tampered token must fail authentication tag verification
  const tampered = `${token.slice(0, -4)}AAAA`;
  assert.throws(() => decodeUserConfig(tampered, secret));
  // Wrong secret must fail
  assert.throws(() => decodeUserConfig(token, 'b'.repeat(40)));
});

test('config: enforces CONFIG_SECRET in production and hides secrets in public summary', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /CONFIG_SECRET/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', CONFIG_SECRET: 'short' }), /at least 32/);

  const cfg = loadConfig({
    NODE_ENV: 'production',
    CONFIG_SECRET: 'x'.repeat(32),
    TMDB_API_KEY: 'my-tmdb-secret-123',
    YOUTUBE_API_KEY: 'my-yt-secret-456',
  });
  const summary = getPublicConfigSummary(cfg);
  const serialized = JSON.stringify(summary);
  assert.equal(summary.optionalIntegrations.tmdbConfigured, true);
  assert.equal(summary.optionalIntegrations.youtubeDataApiConfigured, true);
  assert.ok(!serialized.includes('my-tmdb-secret-123'));
  assert.ok(!serialized.includes('my-yt-secret-456'));
  assert.ok(!serialized.includes('xxxx'));
});

test('logger: automatically redacts secret fields, Bearer tokens, and query params', () => {
  const lines = [];
  const logger = createLogger({
    level: 'debug',
    sink: (line) => lines.push(line),
  });

  logger.info('Calling upstream https://api.example.com/v3?api_key=TOPSECRET123', {
    tmdbApiKey: 'RAW_KEY_999',
    headers: { Authorization: 'Bearer ABCDEF12345' },
    safeField: 'hello',
  });

  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.ok(!lines[0].includes('TOPSECRET123'));
  assert.ok(!lines[0].includes('RAW_KEY_999'));
  assert.ok(!lines[0].includes('ABCDEF12345'));
  assert.equal(parsed.tmdbApiKey, '[REDACTED]');
  assert.equal(parsed.headers.Authorization, '[REDACTED]');
  assert.equal(parsed.safeField, 'hello');
});

test('cache: LRU eviction, disk persistence, coalescing, and stale-if-error fallback', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nuvio-omni-cache-'));
  try {
    const cache = new TieredCache({ maxEntries: 2, enableDisk: true, diskDir: tmpDir });

    await cache.set('k1', { v: 1 }, 60000, { persist: true });
    await cache.set('k2', { v: 2 }, 60000);
    await cache.set('k3', { v: 3 }, 60000); // Evicts k1 from memory

    assert.equal(cache.getStats().evictions, 1);
    assert.equal(cache.memory.has('k1'), false);

    // k1 should still load from disk tier!
    const fromDisk = await cache.get('k1');
    assert.equal(fromDisk.found, true);
    assert.deepEqual(fromDisk.value, { v: 1 });
    assert.equal(cache.getStats().diskHits, 1);

    // Request coalescing
    let fetchCalls = 0;
    const [a, b] = await Promise.all([
      cache.getOrSet('coalesce', 60000, async () => {
        fetchCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return { ok: true };
      }),
      cache.getOrSet('coalesce', 60000, async () => {
        fetchCalls += 1;
        return { ok: false };
      }),
    ]);
    assert.equal(fetchCalls, 1);
    assert.deepEqual(a, { ok: true });
    assert.deepEqual(b, { ok: true });

    // Stale-if-error fallback
    await cache.set('stale-key', { cached: 'offline-safe' }, 1, { staleTtlMs: 60000 });
    await new Promise((r) => setTimeout(r, 10));
    const fallbackVal = await cache.getOrSet('stale-key', 1000, async () => {
      throw new Error('Upstream down');
    });
    assert.deepEqual(fallbackVal, { cached: 'offline-safe' });
    assert.equal(cache.getStats().staleFallbacks, 1);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('ssrf-guard: blocks private/loopback/metadata IPs, bad protocols, and DNS rebinding', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.1.2.3'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('192.168.0.10'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal(isPrivateIp('1.1.1.1'), false);

  await assert.rejects(() => assertSafeUrl('file:///etc/passwd'), /Disallowed URL protocol/);
  await assert.rejects(() => assertSafeUrl('http://127.0.0.1:7000/healthz'), /Blocked private/);
  await assert.rejects(() => assertSafeUrl('http://169.254.169.254/latest/meta-data/'), /Blocked private/);
  await assert.rejects(() => assertSafeUrl('http://localhost/admin'), /Blocked internal hostname/);
  await assert.rejects(() => assertSafeUrl('https://user:pass@example.com/'), /Embedded credentials/);

  // Simulated DNS rebinding to loopback
  await assert.rejects(
    () =>
      assertSafeUrl('https://evil.example.com/file', {
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    /blocked private IP/i,
  );

  // Valid public domain with public IP + allowlist
  const okUrl = await assertSafeUrl('https://api.tvmaze.com/shows/1', {
    allowedHosts: ['api.tvmaze.com'],
    dnsLookup: async () => [{ address: '104.22.1.10', family: 4 }],
  });
  assert.equal(okUrl.hostname, 'api.tvmaze.com');

  // Rejects non-allowlisted domain
  await assert.rejects(
    () =>
      assertSafeUrl('https://other.example.com/', {
        allowedHosts: ['api.tvmaze.com'],
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      }),
    /not in allowlist/,
  );
});

test('http-client: blocks SSRF redirect hops to private IP', async () => {
  const client = new HttpClient({
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => ({
      status: 302,
      ok: false,
      headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data/' }),
    }),
  });

  await assert.rejects(() => client.getText('https://example.com/redirect'), /Blocked private/);
});

test('health-monitor: circuit breaker opens, skips calls, half-opens, and recovers', async () => {
  const monitor = new ProviderHealthMonitor({ failureThreshold: 2, cooldownMs: 40 });
  monitor.register({ id: 'test-p', name: 'Test Provider', category: 'metadata' });
  monitor.register({ id: 'unconf-p', name: 'Unconfigured', category: 'metadata', requiresApiKey: true, configured: false });

  // Unconfigured provider is cleanly skipped
  const skipRes = await monitor.execute('unconf-p', async () => 'should-not-run');
  assert.equal(skipRes.ok, false);
  assert.equal(skipRes.skipped, true);

  // Two failures trip the circuit
  await monitor.execute('test-p', async () => { throw new Error('boom 1'); });
  assert.equal(monitor.getProviderSnapshot('test-p').status, 'degraded');

  await monitor.execute('test-p', async () => { throw new Error('boom 2'); });
  assert.equal(monitor.getProviderSnapshot('test-p').circuitState, 'OPEN');
  assert.equal(monitor.getProviderSnapshot('test-p').status, 'open');

  // Call during cooldown is skipped without invoking fn
  let invoked = false;
  const blocked = await monitor.execute('test-p', async () => { invoked = true; return 1; });
  assert.equal(blocked.skipped, true);
  assert.equal(invoked, false);

  // Wait for cooldown -> HALF_OPEN -> success -> CLOSED
  await new Promise((r) => setTimeout(r, 55));
  const recovered = await monitor.execute('test-p', async () => 'recovered');
  assert.equal(recovered.ok, true);
  assert.equal(recovered.value, 'recovered');
  assert.equal(monitor.getProviderSnapshot('test-p').circuitState, 'CLOSED');
  assert.equal(monitor.getProviderSnapshot('test-p').status, 'healthy');
});

test('extra-parser: validates types, IDs, and Stremio extra query parameters', () => {
  assert.equal(validateContentType('Movie'), 'movie');
  assert.throws(() => validateContentType('invalid_type'));

  assert.equal(validateItemId('tt1254207'), 'tt1254207');
  assert.equal(validateItemId('omni%3Aia%3Anight_of_the_living_dead'), 'omni:ia:night_of_the_living_dead');
  assert.throws(() => validateItemId('../../etc/passwd'));

  const extra = parseExtraArgs('search=Spirited%20Away&genre=Anime&skip=40&videoHash=0123456789abcdef');
  assert.deepEqual(extra, {
    search: 'Spirited Away',
    genre: 'Anime',
    skip: 40,
    videoHash: '0123456789abcdef',
  });
});
