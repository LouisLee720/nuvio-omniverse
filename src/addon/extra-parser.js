/**
 * Parses and validates Stremio/Nuvio route parameters and /:extra.json path segments.
 * Example extra segment: "search=Spirited%20Away&genre=Anime&skip=20"
 */

import { ValidationError } from '../core/error-handler.js';

const ALLOWED_TYPES = new Set(['movie', 'series', 'channel', 'tv', 'other']);
const SAFE_ID_REGEX = /^[A-Za-z0-9:._-]{1,160}$/;

export function validateContentType(rawType) {
  const type = String(rawType || '').trim().toLowerCase();
  if (!ALLOWED_TYPES.has(type)) {
    throw new ValidationError(`Unsupported content type: "${rawType}"`);
  }
  return type;
}

export function validateItemId(rawId) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(rawId || '')).trim();
  } catch {
    throw new ValidationError('Malformed URL-encoded item ID.');
  }
  if (!SAFE_ID_REGEX.test(decoded)) {
    throw new ValidationError('Invalid content ID format.');
  }
  return decoded;
}

export function parseExtraArgs(rawExtra = '') {
  if (!rawExtra || typeof rawExtra !== 'string') {
    return {};
  }

  const trimmed = rawExtra.trim();
  if (trimmed.length > 1024) {
    throw new ValidationError('Extra arguments exceed maximum length.');
  }

  const params = new URLSearchParams(trimmed);
  const result = {};

  if (params.has('search')) {
    const search = params.get('search').trim().slice(0, 200);
    if (search) result.search = search;
  }

  if (params.has('genre')) {
    const genre = params.get('genre').trim().slice(0, 80);
    if (genre) result.genre = genre;
  }

  if (params.has('skip')) {
    const skip = Number.parseInt(params.get('skip'), 10);
    if (Number.isFinite(skip) && skip >= 0 && skip <= 10000) {
      result.skip = skip;
    } else {
      result.skip = 0;
    }
  }

  if (params.has('videoHash')) {
    const vh = params.get('videoHash').trim();
    if (/^[a-fA-F0-9]{16}$/.test(vh)) result.videoHash = vh.toLowerCase();
  }

  if (params.has('videoSize')) {
    const vs = Number.parseInt(params.get('videoSize'), 10);
    if (Number.isFinite(vs) && vs > 0) result.videoSize = vs;
  }

  if (params.has('filename')) {
    const fn = params.get('filename').trim().slice(0, 260);
    if (fn) result.filename = fn;
  }

  if (params.has('videoId')) {
    const vid = params.get('videoId').trim().slice(0, 160);
    if (SAFE_ID_REGEX.test(vid)) result.videoId = vid;
  }

  return result;
}
