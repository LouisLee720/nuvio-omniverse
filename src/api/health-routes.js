/**
 * Health, readiness, provider telemetry, and configuration encryption API routes.
 */

import express from 'express';
import { encodeUserConfig, getPublicConfigSummary, sanitizeUserConfig } from '../core/config.js';
import { ValidationError } from '../core/error-handler.js';

export function createHealthRoutes({ appConfig, cache, healthMonitor, startedAt = Date.now() }) {
  const router = express.Router();

  // Kubernetes / Cloud Run / Render liveness probe
  router.get('/healthz', (req, res) => {
    res.status(200).json({
      status: 'ok',
      service: appConfig.appName,
      version: appConfig.appVersion,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
    });
  });

  // Readiness probe
  router.get('/readyz', (req, res) => {
    const providerSummary = healthMonitor.getSummary();
    res.status(200).json({
      status: 'ready',
      version: appConfig.appVersion,
      providers: providerSummary,
      cache: cache.getStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // Detailed system & telemetry overview (strictly secret-free)
  router.get('/api/health', (req, res) => {
    const mem = process.memoryUsage();
    res.status(200).json({
      status: 'ok',
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
      config: getPublicConfigSummary(appConfig),
      cache: cache.getStats(),
      providersSummary: healthMonitor.getSummary(),
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
      },
    });
  });

  // Per-provider status & circuit breaker dashboard data
  router.get('/api/providers', (req, res) => {
    res.status(200).json({
      timestamp: new Date().toISOString(),
      summary: healthMonitor.getSummary(),
      providers: healthMonitor.listSnapshots(),
    });
  });

  // Encrypt user settings + optional BYOK keys into a stateless /:config/manifest.json URL
  router.post('/api/config/encode', (req, res, next) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new ValidationError('Request body must be a JSON object.');
      }
      const sanitized = sanitizeUserConfig(req.body);
      const token = encodeUserConfig(sanitized, appConfig.configSecret);
      const base = appConfig.baseUrl;
      const manifestUrl = `${base}/${token}/manifest.json`;
      const stremioUrl = manifestUrl.replace(/^https?:\/\//i, 'stremio://');

      res.status(200).json({
        token,
        manifestUrl,
        stremioUrl,
        appliedSettings: {
          region: sanitized.region || appConfig.defaults.region,
          language: sanitized.language || appConfig.defaults.language,
          freeOnly: sanitized.freeOnly ?? appConfig.defaults.freeOnly,
          includeExternalLinks: sanitized.includeExternalLinks ?? appConfig.defaults.includeExternalLinks,
          parentalRating: sanitized.parentalRating || appConfig.defaults.parentalRating,
          preferredSubLangs: sanitized.preferredSubLangs || appConfig.defaults.preferredSubLangs,
          hasCustomTmdbKey: Boolean(sanitized.tmdbApiKey || sanitized.tmdbReadAccessToken),
          hasCustomYoutubeKey: Boolean(sanitized.youtubeApiKey),
          hasCustomOpensubtitlesKey: Boolean(sanitized.opensubtitlesApiKey),
          hasCustomAiKey: Boolean(sanitized.aiApiKey && sanitized.aiProvider),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
