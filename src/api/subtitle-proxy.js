/**
 * Subtitle Proxy & User Subtitle Processing API Routes.
 * Supports UTF-8 encoding repair, SRT <-> VTT conversion, timestamp delay adjustment,
 * and optional BYOK AI contextual translation.
 */

import express from 'express';
import { ValidationError } from '../core/error-handler.js';

export function createSubtitleProxyRoutes({ subtitleService, opensubtitlesRest }) {
  const router = express.Router();

  // Serve processed remote subtitle (SSRF allowlisted)
  router.get('/api/subtitles/serve', async (req, res, next) => {
    try {
      const url = String(req.query.url || '').trim();
      if (!url) throw new ValidationError('Missing required query parameter: url');

      const format = String(req.query.format || 'vtt').toLowerCase();
      const offsetMs = Number.parseInt(String(req.query.offsetMs || '0'), 10) || 0;
      const translateTo = req.query.translateTo ? String(req.query.translateTo).trim().slice(0, 16) : null;

      if (Math.abs(offsetMs) > 600_000) {
        throw new ValidationError('offsetMs must be between -600000 and 600000 ms.');
      }

      const processed = await subtitleService.processRemoteSubtitle({
        url,
        format,
        offsetMs,
        translateTo,
      });

      res.setHeader('Content-Type', processed.contentType);
      res.setHeader('X-Subtitle-Cue-Count', String(processed.cueCount));
      res.setHeader('X-Subtitle-AI-Translated', String(processed.aiTranslated));
      res.status(200).send(processed.body);
    } catch (err) {
      next(err);
    }
  });

  // Resolve and serve OpenSubtitles REST v1 file by ID
  router.get('/api/subtitles/opensubtitles/:fileId.vtt', async (req, res, next) => {
    try {
      const fileId = Number.parseInt(req.params.fileId, 10);
      if (!Number.isFinite(fileId) || fileId <= 0) {
        throw new ValidationError('Invalid OpenSubtitles fileId.');
      }
      const dlUrl = await opensubtitlesRest?.resolveDownloadLink(fileId);
      if (!dlUrl) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Subtitle download unavailable or API key missing.' } });
      }
      const processed = await subtitleService.processRemoteSubtitle({ url: dlUrl, format: 'vtt' });
      res.setHeader('Content-Type', processed.contentType);
      return res.status(200).send(processed.body);
    } catch (err) {
      return next(err);
    }
  });

  // Process user-supplied SRT/VTT content (delay shift, SRT<->VTT, UTF-8 normalize, optional AI translate)
  router.post('/api/subtitles/process', async (req, res, next) => {
    try {
      const { content, format = 'vtt', offsetMs = 0, translateTo = null } = req.body || {};
      if (typeof content !== 'string' || !content.trim()) {
        throw new ValidationError('Field "content" must be a non-empty SRT or VTT string.');
      }
      if (content.length > 500_000) {
        throw new ValidationError('Subtitle payload exceeds 500 KB limit.');
      }
      const processed = await subtitleService.processSubtitleBuffer(content, {
        format,
        offsetMs,
        translateTo,
      });
      res.status(200).json(processed);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
