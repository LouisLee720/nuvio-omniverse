/**
 * Express Application Factory for Nuvio Omniverse.
 * Wires security headers, CORS, rate limiting, logging, health probes,
 * Nuvio/Stremio addon protocol endpoints, and foundation landing/configure page.
 */

import express from 'express';
import { createAddonRouter } from '../addon/router.js';
import { createHealthRoutes } from '../api/health-routes.js';
import { TieredCache } from './cache.js';
import { loadConfig } from './config.js';
import { createErrorHandler, notFoundHandler } from './error-handler.js';
import { ProviderHealthMonitor } from './health-monitor.js';
import { HttpClient } from './http-client.js';
import { createLogger } from './logger.js';
import { createRateLimiter } from './rate-limiter.js';

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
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

function renderFoundationPortalHtml(appConfig) {
  const manifestUrl = `${appConfig.baseUrl}/manifest.json`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${appConfig.appName} — Addon Portal</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #090d16; color: #f1f5f9; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 680px; width: 100%; background: #111827; border: 1px solid #1f2937; border-radius: 18px; padding: 32px; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: rgba(16,185,129,0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.35); }
    h1 { margin: 14px 0 8px; font-size: 28px; letter-spacing: -0.02em; }
    p { color: #94a3b8; line-height: 1.6; }
    code { display: block; background: #0b1120; border: 1px solid #1e293b; padding: 12px 14px; border-radius: 10px; color: #38bdf8; word-break: break-all; margin: 14px 0; font-size: 13px; }
    .links { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
    a { text-decoration: none; padding: 10px 16px; border-radius: 10px; font-weight: 600; font-size: 14px; }
    .primary { background: linear-gradient(135deg, #6366f1, #06b6d4); color: #fff; }
    .secondary { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">v${appConfig.appVersion} • Phase 2 Foundation Active</span>
    <h1>Nuvio Omniverse</h1>
    <p>ONE ADDON. ONE WORLD. ENDLESS ENTERTAINMENT. Free-first, legal, multi-source discovery &amp; verified streaming addon for Nuvio and Stremio.</p>
    <code>${manifestUrl}</code>
    <div class="links">
      <a class="primary" href="/manifest.json">Inspect manifest.json</a>
      <a class="secondary" href="/api/health">System Health</a>
      <a class="secondary" href="/api/providers">Provider Status</a>
    </div>
  </main>
</body>
</html>`;
}

export function createApp(options = {}) {
  const appConfig = options.appConfig || loadConfig();
  const logger = options.logger || createLogger({ level: appConfig.logLevel });
  const cache =
    options.cache ||
    new TieredCache({
      maxEntries: appConfig.cache.maxEntries,
      enableDisk: appConfig.cache.enableDisk,
      diskDir: appConfig.cache.dir,
      logger,
    });
  const healthMonitor = options.healthMonitor || new ProviderHealthMonitor({ logger });
  const http =
    options.http ||
    new HttpClient({
      timeoutMs: appConfig.http.timeoutMs,
      maxRetries: appConfig.http.maxRetries,
      userAgent: appConfig.http.userAgent,
      logger,
    });

  if (appConfig.ephemeralSecret) {
    logger.warn('CONFIG_SECRET not set; using ephemeral secret (dev mode only). Set CONFIG_SECRET in .env for persistent encrypted config URLs.');
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Basic security headers + mandatory CORS for Nuvio / Stremio HTTP transport
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  app.use(express.json({ limit: '64kb' }));

  // Request telemetry logging
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path === '/healthz') return;
      logger.info('http_request', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        elapsedMs: Date.now() - start,
      });
    });
    next();
  });

  // Rate limiting
  app.use(
    createRateLimiter({
      windowMs: appConfig.rateLimit.windowMs,
      maxRequests: appConfig.rateLimit.maxRequests,
      exemptPaths: ['/healthz'],
    }),
  );

  // Static SVG logo asset
  app.get('/assets/logo.svg', (req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(LOGO_SVG);
  });

  // Foundation portal & configure endpoints (full cinematic UI in Phase 6)
  const sendPortal = (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderFoundationPortalHtml(appConfig));
  };
  app.get('/', sendPortal);
  app.get('/configure', sendPortal);

  // Health, readiness, provider telemetry & config encoder
  app.use(createHealthRoutes({ appConfig, cache, healthMonitor }));

  // Nuvio / Stremio Addon Protocol routes
  app.use(createAddonRouter({ appConfig, handlers: options.addonHandlers, logger }));

  // 404 & centralized error isolation
  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, isProd: appConfig.isProd }));

  return {
    app,
    context: {
      appConfig,
      logger,
      cache,
      healthMonitor,
      http,
    },
  };
}
