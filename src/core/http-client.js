/**
 * Resilient outbound HTTP client with SSRF validation (including redirect hops),
 * per-request timeouts, bounded retries with exponential backoff, and latency telemetry.
 */

import { assertSafeUrl } from '../utils/ssrf-guard.js';

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class HttpClient {
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs || 8000;
    this.maxRetries = options.maxRetries ?? 2;
    this.maxRedirects = options.maxRedirects ?? 3;
    this.userAgent = options.userAgent || 'NuvioOmniverse/0.1.0';
    this.logger = options.logger || null;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.dnsLookup = options.dnsLookup;
  }

  async request(url, options = {}) {
    const {
      method = 'GET',
      headers = {},
      body,
      timeoutMs = this.timeoutMs,
      maxRetries = this.maxRetries,
      allowedHosts = null,
      responseType = 'json', // 'json' | 'text' | 'buffer' | 'none'
      skipDns = false,
    } = options;

    const startTime = Date.now();
    let lastError = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const res = await this._fetchWithSafeRedirects(url, {
          method,
          headers: {
            'User-Agent': this.userAgent,
            Accept: responseType === 'json' ? 'application/json' : '*/*',
            ...headers,
          },
          body,
          timeoutMs,
          allowedHosts,
          skipDns,
        });

        const elapsedMs = Date.now() - startTime;

        if (RETRYABLE_STATUSES.has(res.status) && attempt < maxRetries) {
          const retryAfter = Number.parseInt(res.headers.get('retry-after') || '', 10);
          const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 5000)
            : Math.min(300 * 2 ** attempt + Math.floor(Math.random() * 150), 3000);
          await sleep(delayMs);
          continue;
        }

        let data = null;
        let text = null;

        if (responseType === 'json') {
          text = await res.text();
          if (text) {
            try {
              data = JSON.parse(text);
            } catch {
              data = null;
            }
          }
        } else if (responseType === 'text') {
          text = await res.text();
          data = text;
        } else if (responseType === 'buffer') {
          const ab = await res.arrayBuffer();
          data = Buffer.from(ab);
        }

        return {
          ok: res.ok,
          status: res.status,
          headers: res.headers,
          data,
          text,
          elapsedMs,
          url: res.finalUrl || url,
        };
      } catch (err) {
        lastError = err;
        // Never retry SSRF blocks or validation errors
        if (err?.code === 'SSRF_BLOCKED' || err?.statusCode === 403 || err?.statusCode === 400) {
          throw err;
        }
        if (attempt < maxRetries) {
          const delayMs = Math.min(300 * 2 ** attempt + Math.floor(Math.random() * 150), 3000);
          await sleep(delayMs);
          continue;
        }
      }
    }

    throw lastError || new Error(`HTTP request failed for ${url}`);
  }

  async _fetchWithSafeRedirects(initialUrl, opts) {
    let currentUrl = initialUrl;

    for (let hop = 0; hop <= this.maxRedirects; hop += 1) {
      await assertSafeUrl(currentUrl, {
        allowedHosts: opts.allowedHosts,
        dnsLookup: this.dnsLookup,
        skipDns: opts.skipDns,
      });

      const response = await this.fetchImpl(currentUrl, {
        method: opts.method,
        headers: opts.headers,
        body: opts.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(opts.timeoutMs),
      });

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          response.finalUrl = currentUrl;
          return response;
        }
        if (hop === this.maxRedirects) {
          const err = new Error(`Too many redirects (>${this.maxRedirects})`);
          err.code = 'TOO_MANY_REDIRECTS';
          throw err;
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      response.finalUrl = currentUrl;
      return response;
    }

    throw new Error('Unexpected redirect loop termination');
  }

  getJson(url, options = {}) {
    return this.request(url, { ...options, method: 'GET', responseType: 'json' });
  }

  postJson(url, payload, options = {}) {
    return this.request(url, {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: JSON.stringify(payload),
      responseType: 'json',
    });
  }

  getText(url, options = {}) {
    return this.request(url, { ...options, method: 'GET', responseType: 'text' });
  }

  head(url, options = {}) {
    return this.request(url, { ...options, method: 'HEAD', responseType: 'none' });
  }
}
