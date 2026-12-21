/**
 * Express Application Factory for Nuvio Omniverse.
 * Wires security headers, CORS, rate limiting, structured logging, health probes,
 * all modular providers/services, Companion Web Portal, Subtitle Proxy, and Nuvio/Stremio routes.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAddonRouter } from '../addon/router.js';
import { createHealthRoutes } from '../api/health-routes.js';
import { createApiRoutes } from '../api/routes.js';
import { createSubtitleProxyRoutes } from '../api/subtitle-proxy.js';
import { TieredCache } from './cache.js';
import { loadConfig } from './config.js';
import { buildOmniverseContainer } from './container.js';
import { createErrorHandler, notFoundHandler } from './error-handler.js';
import { ProviderHealthMonitor } from './health-monitor.js';
import { HttpClient } from './http-client.js';
import { createLogger } from './logger.js';
import { createRateLimiter } from './rate-limiter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../web');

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

  const container =
    options.container ||
    buildOmniverseContainer({
      appConfig,
      http,
      cache,
      healthMonitor,
      logger,
    });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers + mandatory CORS for Nuvio / Stremio HTTP transport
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

  app.use(express.json({ limit: '512kb' }));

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

  // Static SVG logo & Companion Web Portal assets
  app.get('/assets/logo.svg', (req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(LOGO_SVG);
  });

  app.use('/web', express.static(WEB_DIR, { maxAge: '1h' }));

  const sendWebPortal = (req, res) => {
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  };
  app.get('/', sendWebPortal);
  app.get('/configure', sendWebPortal);
  app.get('/:config/configure', sendWebPortal);

  // Health, readiness, provider telemetry & config encoder
  app.use(createHealthRoutes({ appConfig, cache, healthMonitor }));

  // Companion Web Portal REST APIs & Subtitle Proxy
  app.use(
    createApiRoutes({
      appConfig,
      providers: container.providers,
      ...container.services,
    }),
  );
  app.use(
    createSubtitleProxyRoutes({
      subtitleService: container.services.subtitleService,
      opensubtitlesRest: container.providers.opensubtitlesRest,
    }),
  );

  // Nuvio / Stremio Addon Protocol routes
  app.use(
    createAddonRouter({
      appConfig,
      handlers: options.addonHandlers || container.addonHandlers,
      logger,
    }),
  );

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
      providers: container.providers,
      services: container.services,
    },
  };
}
