/**
 * Cinemeta v3 Metadata Provider (Keyless, Free).
 * Provides fast IMDb (tt...) movie & series baseline metadata and search
 * even when no TMDB API key is configured.
 */

import { BaseProvider } from '../base-provider.js';
import { extractYear } from '../../utils/normalize-title.js';

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';

function mapCinemetaPreview(item, fallbackType) {
  return {
    id: item.id || item.imdb_id,
    type: item.type || fallbackType,
    name: item.name || 'Untitled',
    originalTitle: item.name || null,
    alternativeTitles: [item.name].filter(Boolean),
    poster: item.poster || null,
    background: item.background || null,
    logo: item.logo || null,
    description: item.description || '',
    genres: item.genres || [],
    releaseInfo: item.releaseInfo ? String(item.releaseInfo) : item.year ? String(item.year) : null,
    year: extractYear(item.releaseInfo || item.year),
    imdbRating: item.imdbRating ? String(item.imdbRating) : null,
    runtime: item.runtime || null,
    country: item.country || null,
    cast: item.cast || [],
    director: item.director || [],
    trailers: item.trailers || [],
    videos: item.videos || undefined,
    externalIds: { imdb: (item.id || '').startsWith('tt') ? item.id : null },
    source: 'cinemeta',
    sources: ['cinemeta'],
    isFreeAvailable: false,
  };
}

export class CinemetaProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'cinemeta',
        name: 'Cinemeta v3 (IMDb)',
        category: 'metadata',
        contentTypes: ['movie', 'series'],
        regions: ['GLOBAL'],
        languages: ['en'],
        requiresApiKey: false,
      },
      deps,
    );
  }

  async search(queryText, { type = 'movie', limit = 15 } = {}) {
    if (!queryText) return [];
    const safeType = type === 'series' ? 'series' : 'movie';
    const cacheKey = `cinemeta:search:${safeType}:${queryText.toLowerCase()}`;

    return this.cache.getOrSet(cacheKey, 600_000, async () => {
      const result = await this.runProtected(async () => {
        const url = `${CINEMETA_BASE}/catalog/${safeType}/top/search=${encodeURIComponent(queryText)}.json`;
        const res = await this.http.getJson(url, { allowedHosts: ['v3-cinemeta.strem.io', '*.strem.io'] });
        if (!res.ok || !Array.isArray(res.data?.metas)) {
          throw new Error(`Cinemeta HTTP ${res.status}`);
        }
        return res.data.metas.slice(0, limit).map((m) => mapCinemetaPreview(m, safeType));
      });
      return result.ok ? result.value : [];
    });
  }

  async getPopular({ type = 'movie', genre = null, skip = 0, limit = 25 } = {}) {
    const safeType = type === 'series' ? 'series' : 'movie';
    const cacheKey = `cinemeta:top:${safeType}:${genre || 'all'}:${skip}`;
    return this.cache.getOrSet(
      cacheKey,
      900_000,
      async () => {
        const result = await this.runProtected(async () => {
          const extraParts = [];
          if (genre && !['All Free', 'Vietnamese', 'Korean', 'Chinese', 'Japanese', 'Thai', 'Taiwanese & HK', 'Indian', 'European', 'Hollywood'].includes(genre)) {
            extraParts.push(`genre=${encodeURIComponent(genre)}`);
          }
          if (skip > 0) extraParts.push(`skip=${skip}`);
          const suffix = extraParts.length > 0 ? `/${extraParts.join('&')}.json` : '.json';
          const url = `${CINEMETA_BASE}/catalog/${safeType}/top${suffix}`;
          const res = await this.http.getJson(url, { allowedHosts: ['v3-cinemeta.strem.io', '*.strem.io'] });
          if (!res.ok || !Array.isArray(res.data?.metas)) {
            throw new Error(`Cinemeta HTTP ${res.status}`);
          }
          return res.data.metas.slice(0, limit).map((m) => mapCinemetaPreview(m, safeType));
        });
        return result.ok ? result.value : [];
      },
      { persist: true },
    );
  }

  async getMeta(type, imdbId) {
    if (!imdbId || !imdbId.startsWith('tt')) return null;
    const safeType = type === 'series' ? 'series' : 'movie';
    const cacheKey = `cinemeta:meta:${safeType}:${imdbId}`;
    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const url = `${CINEMETA_BASE}/meta/${safeType}/${encodeURIComponent(imdbId)}.json`;
          const res = await this.http.getJson(url, { allowedHosts: ['v3-cinemeta.strem.io'] });
          if (res.status === 404 || !res.data?.meta) return null;
          if (!res.ok) throw new Error(`Cinemeta HTTP ${res.status}`);
          return mapCinemetaPreview(res.data.meta, safeType);
        });
        return result.ok ? result.value : null;
      },
      { persist: true },
    );
  }
}
