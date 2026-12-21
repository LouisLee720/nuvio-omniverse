/**
 * Two-tier cache (Bounded In-Memory LRU + Optional Disk JSON Persistence).
 * Supports TTL expiration, in-flight request coalescing, and stale-if-error
 * offline metadata fallback so intermittent upstream outages never break playback.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export class TieredCache {
  constructor(options = {}) {
    this.maxEntries = options.maxEntries || 2000;
    this.enableDisk = Boolean(options.enableDisk);
    this.diskDir = options.diskDir || path.resolve('./.cache');
    this.logger = options.logger || null;

    /** @type {Map<string, { value: any, expiresAt: number, staleUntil: number }>} */
    this.memory = new Map();
    /** @type {Map<string, Promise<any>>} */
    this.inFlight = new Map();

    this.stats = {
      hits: 0,
      diskHits: 0,
      misses: 0,
      sets: 0,
      evictions: 0,
      staleFallbacks: 0,
    };

    this._diskReady = false;
  }

  _diskPathFor(key) {
    const hash = crypto.createHash('sha256').update(String(key)).digest('hex');
    return path.join(this.diskDir, `${hash.slice(0, 2)}`, `${hash}.json`);
  }

  async _ensureDiskDir(filePath) {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    this._diskReady = true;
  }

  _touchMemory(key, entry) {
    // Re-insert to maintain LRU recency order in JS Map
    this.memory.delete(key);
    this.memory.set(key, entry);
    while (this.memory.size > this.maxEntries) {
      const oldestKey = this.memory.keys().next().value;
      this.memory.delete(oldestKey);
      this.stats.evictions += 1;
    }
  }

  async get(key, { allowStale = false } = {}) {
    const now = Date.now();
    const memEntry = this.memory.get(key);

    if (memEntry) {
      if (now < memEntry.expiresAt) {
        this._touchMemory(key, memEntry);
        this.stats.hits += 1;
        return { found: true, stale: false, value: memEntry.value };
      }
      if (allowStale && now < memEntry.staleUntil) {
        this.stats.staleFallbacks += 1;
        return { found: true, stale: true, value: memEntry.value };
      }
      if (now >= memEntry.staleUntil) {
        this.memory.delete(key);
      }
    }

    if (this.enableDisk) {
      const filePath = this._diskPathFor(key);
      try {
        const raw = await fs.readFile(filePath, 'utf8');
        const diskEntry = JSON.parse(raw);
        if (now < diskEntry.expiresAt) {
          this._touchMemory(key, diskEntry);
          this.stats.diskHits += 1;
          return { found: true, stale: false, value: diskEntry.value };
        }
        if (allowStale && now < diskEntry.staleUntil) {
          this._touchMemory(key, diskEntry);
          this.stats.staleFallbacks += 1;
          return { found: true, stale: true, value: diskEntry.value };
        }
      } catch {
        // Cache miss or unreadable file — ignore
      }
    }

    this.stats.misses += 1;
    return { found: false, stale: false, value: undefined };
  }

  async set(key, value, ttlMs = 300000, { persist = false, staleTtlMs } = {}) {
    const now = Date.now();
    const effectiveStaleMs = staleTtlMs ?? Math.max(ttlMs * 4, 3600000);
    const entry = {
      value,
      expiresAt: now + ttlMs,
      staleUntil: now + effectiveStaleMs,
    };

    this._touchMemory(key, entry);
    this.stats.sets += 1;

    if (this.enableDisk && persist) {
      const filePath = this._diskPathFor(key);
      try {
        await this._ensureDiskDir(filePath);
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(entry), 'utf8');
        await fs.rename(tmpPath, filePath);
      } catch (err) {
        this.logger?.warn('Failed to persist cache entry to disk', { key, error: err });
      }
    }
  }

  async delete(key) {
    this.memory.delete(key);
    if (this.enableDisk) {
      try {
        await fs.unlink(this._diskPathFor(key));
      } catch {
        // Ignore missing file
      }
    }
  }

  clearMemory() {
    this.memory.clear();
  }

  /**
   * Fetches from cache or executes fetcher with in-flight request coalescing.
   * Falls back to stale cached data if upstream throws and staleIfError is enabled.
   */
  async getOrSet(key, ttlMs, fetcher, options = {}) {
    const { persist = false, staleIfError = true, staleTtlMs } = options;

    const cached = await this.get(key, { allowStale: false });
    if (cached.found) return cached.value;

    if (this.inFlight.has(key)) {
      return this.inFlight.get(key);
    }

    const promise = (async () => {
      try {
        const freshValue = await fetcher();
        if (freshValue !== undefined) {
          await this.set(key, freshValue, ttlMs, { persist, staleTtlMs });
        }
        return freshValue;
      } catch (err) {
        if (staleIfError) {
          const stale = await this.get(key, { allowStale: true });
          if (stale.found) {
            this.logger?.warn('Serving stale cached data due to upstream error', { key, error: err });
            return stale.value;
          }
        }
        throw err;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  getStats() {
    return {
      ...this.stats,
      memorySize: this.memory.size,
      maxEntries: this.maxEntries,
      inFlightCount: this.inFlight.size,
      diskEnabled: this.enableDisk,
    };
  }
}
