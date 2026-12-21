# Provider Authoring Guide

Nuvio Omniverse uses an isolated **Multi-Source Provider Architecture**. Every provider lives in its own file under `src/providers/<category>/` and extends `BaseProvider`.

## Contract Requirements
1. Extend `BaseProvider` from `src/providers/base-provider.js` and supply full metadata in `super({ id, name, category, contentTypes, regions, languages, maxVerifiedQuality, subtitleSupport, requiresApiKey, playbackVerification }, deps)`.
2. Wrap all upstream network calls in `this.runProtected(async () => ...)` so the `ProviderHealthMonitor` tracks response times, success rates, and trips the circuit breaker on repeated failures without crashing the addon.
3. Always use `this.http` (`HttpClient`) with an explicit `allowedHosts` array to enforce SSRF protection and bounded retries.
4. Always cache responses through `this.cache.getOrSet(key, ttlMs, fn, { persist: true })` to minimize redundant upstream traffic and support offline stale fallback.
5. **Strict Integrity Rules:**
   * Only integrate legal APIs, public-domain archives, or official distributor feeds.
   * Never bypass DRM, paywalls, or anti-bot checks.
   * Never label resolution as `1080p` or `4K` unless verified from actual media metadata via `classifyVerifiedResolution()`.
   * Register the provider in `src/core/container.js` and add contract tests in `tests/`.
