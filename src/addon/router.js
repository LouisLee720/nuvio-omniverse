/**
 * Stremio / Nuvio Addon Protocol HTTP Router.
 * Supports both default routes (/manifest.json, /catalog/...) and encrypted
 * per-user configuration routes (/:config/manifest.json, /:config/catalog/...).
 */

import express from 'express';
import { decodeUserConfig, resolveEffectiveConfig } from '../core/config.js';
import { ValidationError } from '../core/error-handler.js';
import { buildManifest } from './manifest.js';
import { parseExtraArgs, validateContentType, validateItemId } from './extra-parser.js';

export function createAddonRouter({ appConfig, handlers = {}, logger }) {
  const router = express.Router();

  // Default foundation handlers return spec-valid empty envelopes (never fabricated data).
  // Real metadata, streaming, and subtitle services plug in during Phases 3-6.
  const catalogHandler = handlers.catalog || (async () => ({ metas: [] }));
  const metaHandler = handlers.meta || (async () => ({ meta: null }));
  const streamHandler = handlers.stream || (async () => ({ streams: [] }));
  const subtitleHandler = handlers.subtitles || (async () => ({ subtitles: [] }));

  function resolveRequestConfig(rawToken) {
    if (!rawToken) {
      return resolveEffectiveConfig(appConfig, {});
    }
    try {
      const userConfig = decodeUserConfig(rawToken, appConfig.configSecret);
      return resolveEffectiveConfig(appConfig, userConfig);
    } catch {
      throw new ValidationError('Invalid or expired addon configuration token. Please reconfigure via /configure.');
    }
  }

  function applyAddonHeaders(res, cacheMaxAgeSec = 120) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Cache-Control', `public, max-age=${cacheMaxAgeSec}, stale-while-revalidate=${cacheMaxAgeSec * 2}`);
  }

  function mountProtocolRoutes(targetRouter, getConfigToken) {
    // 1. Manifest
    targetRouter.get('/manifest.json', (req, res, next) => {
      try {
        const effectiveConfig = resolveRequestConfig(getConfigToken(req));
        const manifest = buildManifest(appConfig, effectiveConfig);
        applyAddonHeaders(res, 300);
        res.json(manifest);
      } catch (err) {
        next(err);
      }
    });

    // 2. Catalog (with and without extra args)
    const handleCatalog = async (req, res, next) => {
      try {
        const effectiveConfig = resolveRequestConfig(getConfigToken(req));
        const type = validateContentType(req.params.type);
        const id = validateItemId(req.params.id);
        const extra = parseExtraArgs(req.params.extra || '');

        const result = await catalogHandler({ type, id, extra, config: effectiveConfig, appConfig });
        applyAddonHeaders(res, extra.search ? 60 : 300);
        res.json({ metas: Array.isArray(result?.metas) ? result.metas : [] });
      } catch (err) {
        next(err);
      }
    };
    targetRouter.get('/catalog/:type/:id.json', handleCatalog);
    targetRouter.get('/catalog/:type/:id/:extra.json', handleCatalog);

    // 3. Meta
    targetRouter.get('/meta/:type/:id.json', async (req, res, next) => {
      try {
        const effectiveConfig = resolveRequestConfig(getConfigToken(req));
        const type = validateContentType(req.params.type);
        const id = validateItemId(req.params.id);

        const result = await metaHandler({ type, id, config: effectiveConfig, appConfig });
        applyAddonHeaders(res, 600);
        res.json({ meta: result?.meta ?? null });
      } catch (err) {
        next(err);
      }
    });

    // 4. Stream
    targetRouter.get('/stream/:type/:id.json', async (req, res, next) => {
      try {
        const effectiveConfig = resolveRequestConfig(getConfigToken(req));
        const type = validateContentType(req.params.type);
        const id = validateItemId(req.params.id);

        const result = await streamHandler({ type, id, config: effectiveConfig, appConfig });
        applyAddonHeaders(res, 120);
        res.json({ streams: Array.isArray(result?.streams) ? result.streams : [] });
      } catch (err) {
        next(err);
      }
    });

    // 5. Subtitles (with and without extra args)
    const handleSubtitles = async (req, res, next) => {
      try {
        const effectiveConfig = resolveRequestConfig(getConfigToken(req));
        const type = validateContentType(req.params.type);
        const id = validateItemId(req.params.id);
        const extra = parseExtraArgs(req.params.extra || '');

        const result = await subtitleHandler({ type, id, extra, config: effectiveConfig, appConfig });
        applyAddonHeaders(res, 300);
        res.json({ subtitles: Array.isArray(result?.subtitles) ? result.subtitles : [] });
      } catch (err) {
        next(err);
      }
    };
    targetRouter.get('/subtitles/:type/:id.json', handleSubtitles);
    targetRouter.get('/subtitles/:type/:id/:extra.json', handleSubtitles);
  }

  // Unconfigured root endpoints
  mountProtocolRoutes(router, () => null);

  // Configured endpoints: /:config/manifest.json, /:config/catalog/..., etc.
  const configuredRouter = express.Router({ mergeParams: true });
  mountProtocolRoutes(configuredRouter, (req) => req.params.config);
  router.use('/:config', (req, res, next) => {
    // Avoid swallowing reserved app/API namespaces
    const reserved = new Set(['api', 'assets', 'web', 'configure', 'healthz', 'readyz', 'catalog', 'meta', 'stream', 'subtitles']);
    if (reserved.has(req.params.config)) {
      return next('route');
    }
    return configuredRouter(req, res, next);
  });

  logger?.debug('Nuvio/Stremio addon protocol routes mounted');
  return router;
}
