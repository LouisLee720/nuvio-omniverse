/**
 * Companion Web Portal REST API Routes.
 * Powers Home shelves, Global Search with filters, Title Details + Where-to-Watch + Streams,
 * Anime Seasonal Calendar, New Episode Tracker, and Recommendations.
 */

import express from 'express';
import { validateContentType, validateItemId } from '../addon/extra-parser.js';
import { resolveEffectiveConfig } from '../core/config.js';
import { ValidationError } from '../core/error-handler.js';

export function createApiRoutes({
  appConfig,
  providers,
  searchService,
  movieService,
  streamService,
  subtitleService,
  catalogService,
  recommendationService,
}) {
  const router = express.Router();

  function configFromQuery(req) {
    return resolveEffectiveConfig(appConfig, {
      region: typeof req.query.region === 'string' ? req.query.region : undefined,
      language: typeof req.query.language === 'string' ? req.query.language : undefined,
      freeOnly: req.query.freeOnly === 'true' ? true : req.query.freeOnly === 'false' ? false : undefined,
      includeExternalLinks: true, // Safe & useful inside Web UI's Where-to-Watch details view
      parentalRating: typeof req.query.parental === 'string' ? req.query.parental : undefined,
    });
  }

  // Home page shelves (parallel, error-isolated)
  router.get('/api/home', async (req, res, next) => {
    try {
      const cfg = configFromQuery(req);
      const shelfDefs = [
        { id: 'omni-free-movies', type: 'movie', title: 'Free Legal Movies (Public Domain)', badge: 'FREE' },
        { id: 'omni-youtube', type: 'channel', title: 'YouTube Official (Anime, VN, Docs & Shorts)', badge: 'FREE • YT' },
        { id: 'omni-anime', type: 'series', title: 'Trending Anime & Donghua', badge: 'ANIME' },
        { id: 'omni-global-movies', type: 'movie', title: 'Trending International Movies', badge: 'GLOBAL' },
        { id: 'omni-global-series', type: 'series', title: 'Global & Asian TV Series', badge: 'SERIES' },
        { id: 'omni-documentaries', type: 'movie', title: 'Documentaries & Science', badge: 'DOCS' },
      ];

      const results = await Promise.all(
        shelfDefs.map(async (def) => {
          try {
            const cat = await catalogService.getCatalog({ type: def.type, id: def.id, config: cfg });
            return { ...def, items: (cat.rawItems || cat.metas || []).slice(0, 14) };
          } catch {
            return { ...def, items: [] };
          }
        }),
      );

      res.json({
        region: cfg.region,
        language: cfg.language,
        shelves: results,
        attribution: 'Metadata & Watch Providers powered by TMDB / JustWatch, AniList, TVmaze, Cinemeta, Internet Archive & YouTube.',
      });
    } catch (err) {
      next(err);
    }
  });

  // Universal Global Search with filters
  router.get('/api/search', async (req, res, next) => {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) throw new ValidationError('Missing search query parameter "q".');
      const cfg = configFromQuery(req);
      const result = await searchService.search(q, {
        type: req.query.type ? validateContentType(req.query.type) : null,
        genre: req.query.genre ? String(req.query.genre).slice(0, 60) : null,
        country: req.query.country ? String(req.query.country).slice(0, 10) : null,
        year: req.query.year ? Number.parseInt(String(req.query.year), 10) : null,
        freeOnly: req.query.freeOnly === 'true',
        skip: Number.parseInt(String(req.query.skip || '0'), 10) || 0,
        limit: Math.min(Number.parseInt(String(req.query.limit || '24'), 10) || 24, 50),
        effectiveConfig: cfg,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Full details + verified streams + subtitles + Where-to-Watch
  router.get('/api/details/:type/:id', async (req, res, next) => {
    try {
      const type = validateContentType(req.params.type);
      const id = validateItemId(req.params.id);
      const cfg = configFromQuery(req);
      const quality = typeof req.query.quality === 'string' ? req.query.quality : 'auto';

      const [metaResult, streamResult, subResult] = await Promise.all([
        movieService.getMeta(type, id, cfg),
        streamService.getStreams(type, id, cfg, { verifyHead: true, preferredQuality: quality }),
        subtitleService.findSubtitles({ type, id, effectiveConfig: cfg }),
      ]);

      if (!metaResult.meta) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Title not found.' } });
      }

      return res.json({
        meta: metaResult.meta,
        raw: metaResult.raw,
        availability: metaResult.availability,
        streams: streamResult.streams,
        subtitles: subResult.subtitles,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Anime Seasonal Calendar (AniList)
  router.get('/api/anime/calendar', async (req, res, next) => {
    try {
      const season = req.query.season ? String(req.query.season).toUpperCase() : undefined;
      const year = req.query.year ? Number.parseInt(String(req.query.year), 10) : undefined;
      const data = await providers.anilist.getSeasonalCalendar({ season, year, perPage: 30 });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // New Episode Tracker (TVmaze)
  router.get('/api/tv/new-episodes', async (req, res, next) => {
    try {
      const date = req.query.date ? String(req.query.date).slice(0, 10) : null;
      const episodes = await providers.tvmaze.getNewEpisodesSchedule({ date, limit: 30 });
      res.json({ date: date || new Date().toISOString().slice(0, 10), episodes });
    } catch (err) {
      next(err);
    }
  });

  // Personalized & Natural-Language Recommendations
  router.post('/api/recommendations', async (req, res, next) => {
    try {
      const { prompt = '', history = [], freeOnly = false, region, language } = req.body || {};
      const cfg = resolveEffectiveConfig(appConfig, { region, language, freeOnly: Boolean(freeOnly) });
      const data = await recommendationService.recommend({
        prompt: String(prompt || '').slice(0, 300),
        history: Array.isArray(history) ? history.slice(0, 40) : [],
        freeOnly: Boolean(freeOnly),
        effectiveConfig: cfg,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
