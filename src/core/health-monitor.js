/**
 * Provider Health Monitor & Circuit Breaker.
 * Tracks per-provider latency, success rate, status, and isolates failing upstreams
 * so one broken provider can never stall or crash Nuvio Omniverse.
 */

export class ProviderHealthMonitor {
  constructor(options = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 60000;
    this.logger = options.logger || null;

    /** @type {Map<string, object>} */
    this.providers = new Map();
  }

  register(descriptor) {
    if (!descriptor?.id) {
      throw new Error('Provider descriptor must include a unique id.');
    }

    const record = {
      id: descriptor.id,
      name: descriptor.name || descriptor.id,
      category: descriptor.category || 'unknown', // metadata | streaming | youtube | availability | subtitles
      contentTypes: descriptor.contentTypes || [],
      regions: descriptor.regions || ['GLOBAL'],
      languages: descriptor.languages || [],
      maxVerifiedQuality: descriptor.maxVerifiedQuality || null,
      subtitleSupport: Boolean(descriptor.subtitleSupport),
      requiresApiKey: Boolean(descriptor.requiresApiKey),
      configured: descriptor.configured ?? !descriptor.requiresApiKey,
      playbackVerification: descriptor.playbackVerification || 'not_applicable',

      // Live telemetry
      circuitState: 'CLOSED', // CLOSED | OPEN | HALF_OPEN
      status: descriptor.configured === false ? 'unconfigured' : 'unknown',
      totalRequests: 0,
      successCount: 0,
      failureCount: 0,
      consecutiveFailures: 0,
      totalResponseTimeMs: 0,
      lastResponseTimeMs: null,
      lastCheckedAt: null,
      lastSuccessAt: null,
      lastError: null,
      circuitOpenedAt: null,
      nextRetryAt: null,
    };

    this.providers.set(record.id, record);
    return record;
  }

  setConfigured(providerId, configured) {
    const rec = this.providers.get(providerId);
    if (!rec) return;
    rec.configured = Boolean(configured);
    if (!rec.configured) {
      rec.status = 'unconfigured';
    } else if (rec.status === 'unconfigured') {
      rec.status = 'unknown';
    }
  }

  canExecute(providerId) {
    const rec = this.providers.get(providerId);
    if (!rec) return true;
    if (!rec.configured) return false;

    if (rec.circuitState === 'OPEN') {
      if (Date.now() >= (rec.nextRetryAt || 0)) {
        rec.circuitState = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    return true;
  }

  recordSuccess(providerId, elapsedMs = 0) {
    const rec = this.providers.get(providerId);
    if (!rec) return;

    const now = new Date().toISOString();
    rec.totalRequests += 1;
    rec.successCount += 1;
    rec.consecutiveFailures = 0;
    rec.totalResponseTimeMs += Math.max(0, elapsedMs);
    rec.lastResponseTimeMs = Math.max(0, Math.round(elapsedMs));
    rec.lastCheckedAt = now;
    rec.lastSuccessAt = now;
    rec.lastError = null;
    rec.circuitState = 'CLOSED';
    rec.circuitOpenedAt = null;
    rec.nextRetryAt = null;
    rec.status = 'healthy';
  }

  recordFailure(providerId, error, elapsedMs = 0) {
    const rec = this.providers.get(providerId);
    if (!rec) return;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    rec.totalRequests += 1;
    rec.failureCount += 1;
    rec.consecutiveFailures += 1;
    rec.totalResponseTimeMs += Math.max(0, elapsedMs);
    rec.lastResponseTimeMs = Math.max(0, Math.round(elapsedMs));
    rec.lastCheckedAt = nowIso;
    rec.lastError = error?.message || String(error || 'Unknown provider error');

    if (rec.consecutiveFailures >= this.failureThreshold || rec.circuitState === 'HALF_OPEN') {
      rec.circuitState = 'OPEN';
      rec.circuitOpenedAt = nowIso;
      rec.nextRetryAt = nowMs + this.cooldownMs;
      rec.status = 'open';
      this.logger?.warn('Provider circuit opened after consecutive failures', {
        providerId,
        consecutiveFailures: rec.consecutiveFailures,
        cooldownMs: this.cooldownMs,
        lastError: rec.lastError,
      });
    } else {
      rec.status = 'degraded';
    }
  }

  /**
   * Executes an async provider call guarded by the circuit breaker.
   * Returns { ok, value, skipped, error, elapsedMs } without throwing unless throwOnError is true.
   */
  async execute(providerId, fn, { throwOnError = false } = {}) {
    if (!this.canExecute(providerId)) {
      const rec = this.providers.get(providerId);
      const reason = rec?.configured === false
        ? `Provider "${providerId}" is not configured (missing optional API key).`
        : `Provider "${providerId}" circuit is OPEN; temporarily skipped.`;
      if (throwOnError) {
        const err = new Error(reason);
        err.code = rec?.configured === false ? 'PROVIDER_UNCONFIGURED' : 'CIRCUIT_OPEN';
        throw err;
      }
      return { ok: false, value: null, skipped: true, error: new Error(reason), elapsedMs: 0 };
    }

    const started = Date.now();
    try {
      const value = await fn();
      const elapsedMs = Date.now() - started;
      this.recordSuccess(providerId, elapsedMs);
      return { ok: true, value, skipped: false, error: null, elapsedMs };
    } catch (err) {
      const elapsedMs = Date.now() - started;
      this.recordFailure(providerId, err, elapsedMs);
      if (throwOnError) throw err;
      return { ok: false, value: null, skipped: false, error: err, elapsedMs };
    }
  }

  getProviderSnapshot(providerId) {
    const rec = this.providers.get(providerId);
    if (!rec) return null;

    const avgResponseTimeMs =
      rec.totalRequests > 0 ? Math.round(rec.totalResponseTimeMs / rec.totalRequests) : null;
    const successRate =
      rec.totalRequests > 0 ? Number(((rec.successCount / rec.totalRequests) * 100).toFixed(1)) : null;

    return {
      id: rec.id,
      name: rec.name,
      category: rec.category,
      status: rec.status,
      circuitState: rec.circuitState,
      configured: rec.configured,
      requiresApiKey: rec.requiresApiKey,
      contentTypes: rec.contentTypes,
      regions: rec.regions,
      languages: rec.languages,
      maxVerifiedQuality: rec.maxVerifiedQuality,
      subtitleSupport: rec.subtitleSupport,
      playbackVerification: rec.playbackVerification,
      metrics: {
        totalRequests: rec.totalRequests,
        successCount: rec.successCount,
        failureCount: rec.failureCount,
        successRate,
        avgResponseTimeMs,
        lastResponseTimeMs: rec.lastResponseTimeMs,
        lastCheckedAt: rec.lastCheckedAt,
        lastSuccessAt: rec.lastSuccessAt,
        lastError: rec.lastError,
        nextRetryAt: rec.nextRetryAt ? new Date(rec.nextRetryAt).toISOString() : null,
      },
    };
  }

  listSnapshots() {
    return Array.from(this.providers.keys()).map((id) => this.getProviderSnapshot(id));
  }

  getSummary() {
    const list = this.listSnapshots();
    const counts = {
      total: list.length,
      healthy: 0,
      degraded: 0,
      open: 0,
      unconfigured: 0,
      unknown: 0,
    };
    for (const p of list) {
      if (p.status in counts) counts[p.status] += 1;
    }
    return counts;
  }
}
