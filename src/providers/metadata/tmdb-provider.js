/**
 * TMDB API v3 Metadata Provider (Optional Free BYOK Key).
 * Unlocks localized Vietnamese (vi-VN) & multi-language metadata, international country
 * discovery (VN, KR, CN, JP, TH, TW, HK, IN, EU, US), person (actor/director) search,
 * IMDb ID cross-mapping, and JustWatch Watch Providers.
 *
 * Attribution: This product uses the TMDB API but is not endorsed or certified by TMDB.
 */

import { BaseProvider } from '../base-provider.js';
import { extractYear } from '../../utils/normalize-title.js';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

const COUNTRY_GENRE_MAP = {
  Vietnamese: { originCountry: 'VN', originalLanguage: 'vi' },
  'V-Drama': { originCountry: 'VN', originalLanguage: 'vi' },
  Korean: { originCountry: 'KR', originalLanguage: 'ko' },
  'K-Drama': { originCountry: 'KR', originalLanguage: 'ko' },
  Chinese: { originCountry: 'CN', originalLanguage: 'zh' },
  'C-Drama': { originCountry: 'CN', originalLanguage: 'zh' },
  Japanese: { originCountry: 'JP', originalLanguage: 'ja' },
  'J-Drama': { originCountry: 'JP', originalLanguage: 'ja' },
  Thai: { originCountry: 'TH', originalLanguage: 'th' },
  'Thai-Drama': { originCountry: 'TH', originalLanguage: 'th' },
  'Taiwanese & HK': { originCountry: 'TW|HK' },
  Indian: { originCountry: 'IN' },
  Hollywood: { originCountry: 'US' },
  European: { originCountry: 'GB|FR|DE|ES|IT' },
  'US & European': { originCountry: 'US|GB|FR|DE' },
};

const TMDB_MOVIE_GENRE_IDS = {
  Action: 28,
  Adventure: 12,
  Animation: 16,
  Comedy: 35,
  Crime: 80,
  Documentary: 99,
  Drama: 18,
  Family: 10751,
  Fantasy: 14,
  History: 36,
  Horror: 27,
  Music: 10402,
  Mystery: 9648,
  Romance: 10749,
  'Sci-Fi': 878,
  Thriller: 53,
  War: 10752,
};

function mapTmdbItem(raw, forcedType = null) {
  const mediaType = forcedType || (raw.media_type === 'tv' ? 'series' : 'movie');
  const title = raw.title || raw.name || raw.original_title || raw.original_name || 'Untitled';
  const originalTitle = raw.original_title || raw.original_name || null;
  const dateStr = raw.release_date || raw.first_air_date || '';
  const year = extractYear(dateStr);
  const imdbId = raw.external_ids?.imdb_id || raw.imdb_id || null;

  return {
    id: imdbId || `omni:tmdb:${mediaType}:${raw.id}`,
    type: mediaType,
    name: title,
    originalTitle,
    alternativeTitles: [...new Set([title, originalTitle].filter(Boolean))],
    poster: raw.poster_path ? `${TMDB_IMG}/w500${raw.poster_path}` : null,
    background: raw.backdrop_path ? `${TMDB_IMG}/w1280${raw.backdrop_path}` : null,
    description: raw.overview || '',
    genres: Array.isArray(raw.genres) ? raw.genres.map((g) => g.name) : [],
    releaseInfo: year ? String(year) : null,
    year,
    imdbRating: raw.vote_average ? Number(raw.vote_average).toFixed(1) : null,
    runtime: raw.runtime ? `${raw.runtime}m` : null,
    country: Array.isArray(raw.origin_country) ? raw.origin_country[0] : raw.production_countries?.[0]?.iso_3166_1 || null,
    language: raw.original_language || null,
    popularity: raw.popularity || 0,
    isAdult: Boolean(raw.adult),
    externalIds: {
      imdb: imdbId,
      tmdb: raw.id,
    },
    source: 'tmdb',
    sources: ['tmdb'],
    isFreeAvailable: false,
    attribution: 'Data provided by TMDB',
  };
}

export class TmdbProvider extends BaseProvider {
  constructor(deps = {}) {
    const keys = deps.appConfig?.keys || {};
    const hasServerKey = Boolean(keys.tmdbApiKey || keys.tmdbReadAccessToken);
    super(
      {
        id: 'tmdb',
        name: 'TMDB API v3',
        category: 'metadata',
        contentTypes: ['movie', 'series'],
        regions: ['GLOBAL', 'VN', 'KR', 'CN', 'JP', 'TH', 'US', 'EU', 'IN'],
        languages: ['vi-VN', 'en-US', 'ja-JP', 'ko-KR', 'zh-CN'],
        requiresApiKey: true,
        configured: hasServerKey,
      },
      deps,
    );
    this.defaultKeys = keys;
  }

  _resolveAuth(effectiveConfig) {
    const keys = effectiveConfig?.keys || this.defaultKeys || {};
    return {
      apiKey: keys.tmdbApiKey || '',
      token: keys.tmdbReadAccessToken || '',
      configured: Boolean(keys.tmdbApiKey || keys.tmdbReadAccessToken),
    };
  }

  async _get(pathname, params = {}, effectiveConfig = null) {
    const auth = this._resolveAuth(effectiveConfig);
    if (!auth.configured) return null;

    const url = new URL(`${TMDB_BASE}${pathname}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
    const headers = {};
    if (auth.token) {
      headers.Authorization = `Bearer ${auth.token}`;
    } else {
      url.searchParams.set('api_key', auth.apiKey);
    }

    const res = await this.http.getJson(url.toString(), {
      headers,
      allowedHosts: ['api.themoviedb.org'],
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`TMDB HTTP ${res.status}`);
    return res.data;
  }

  async search(queryText, { type = null, language = 'vi-VN', page = 1, effectiveConfig = null } = {}) {
    const auth = this._resolveAuth(effectiveConfig);
    if (!auth.configured || !queryText) return [];

    // Ensure health monitor reflects runtime BYOK availability
    this.healthMonitor?.setConfigured(this.id, true);
    const cacheKey = `tmdb:search:${type || 'multi'}:${language}:${page}:${queryText.toLowerCase()}`;

    return this.cache.getOrSet(cacheKey, 600_000, async () => {
      const result = await this.runProtected(async () => {
        const endpoint = type === 'movie' ? '/search/movie' : type === 'series' ? '/search/tv' : '/search/multi';
        const data = await this._get(
          endpoint,
          { query: queryText, language, page, include_adult: false },
          effectiveConfig,
        );
        const rawList = data?.results || [];
        const items = [];
        for (const r of rawList) {
          if (r.media_type === 'person' && Array.isArray(r.known_for)) {
            // Actor / director search support!
            for (const kf of r.known_for) {
              if (kf.media_type === 'movie' || kf.media_type === 'tv') {
                items.push(mapTmdbItem(kf));
              }
            }
          } else if (type || r.media_type === 'movie' || r.media_type === 'tv') {
            items.push(mapTmdbItem(r, type));
          }
        }
        return items;
      });
      return result.ok ? result.value : [];
    });
  }

  async discover({ type = 'movie', genre = null, language = 'vi-VN', page = 1, effectiveConfig = null } = {}) {
    const auth = this._resolveAuth(effectiveConfig);
    if (!auth.configured) return [];

    this.healthMonitor?.setConfigured(this.id, true);
    const tmdbType = type === 'series' ? 'tv' : 'movie';
    const cacheKey = `tmdb:discover:${tmdbType}:${genre || 'trending'}:${language}:${page}`;

    return this.cache.getOrSet(
      cacheKey,
      900_000,
      async () => {
        const result = await this.runProtected(async () => {
          const countryRule = genre ? COUNTRY_GENRE_MAP[genre] : null;
          const genreId = genre ? TMDB_MOVIE_GENRE_IDS[genre] : null;

          let data;
          if (!countryRule && !genreId && page === 1) {
            data = await this._get(`/trending/${tmdbType}/week`, { language }, effectiveConfig);
          } else {
            data = await this._get(
              `/discover/${tmdbType}`,
              {
                language,
                page,
                sort_by: 'popularity.desc',
                include_adult: false,
                with_origin_country: countryRule?.originCountry,
                with_original_language: countryRule?.originalLanguage,
                with_genres: genreId,
              },
              effectiveConfig,
            );
          }
          return (data?.results || []).map((r) => mapTmdbItem(r, type));
        });
        return result.ok ? result.value : [];
      },
      { persist: true },
    );
  }

  async findByImdbId(imdbId, { language = 'vi-VN', effectiveConfig = null } = {}) {
    const auth = this._resolveAuth(effectiveConfig);
    if (!auth.configured || !imdbId?.startsWith('tt')) return null;

    this.healthMonitor?.setConfigured(this.id, true);
    const cacheKey = `tmdb:find:${imdbId}:${language}`;
    return this.cache.getOrSet(cacheKey, 1_800_000, async () => {
      const result = await this.runProtected(async () => {
        const data = await this._get(
          `/find/${encodeURIComponent(imdbId)}`,
          { external_source: 'imdb_id', language },
          effectiveConfig,
        );
        const movie = data?.movie_results?.[0];
        if (movie) return { tmdbId: movie.id, type: 'movie' };
        const tv = data?.tv_results?.[0];
        if (tv) return { tmdbId: tv.id, type: 'series' };
        return null;
      });
      return result.ok ? result.value : null;
    });
  }

  async getMetaByTmdbId(type, tmdbId, { language = 'vi-VN', effectiveConfig = null } = {}) {
    const auth = this._resolveAuth(effectiveConfig);
    if (!auth.configured) return null;

    this.healthMonitor?.setConfigured(this.id, true);
    const tmdbType = type === 'series' ? 'tv' : 'movie';
    const cacheKey = `tmdb:meta:${tmdbType}:${tmdbId}:${language}`;

    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const data = await this._get(
            `/${tmdbType}/${encodeURIComponent(tmdbId)}`,
            { language, append_to_response: 'credits,external_ids,videos,watch/providers' },
            effectiveConfig,
          );
          if (!data) return null;

          // Fallback to English overview if Vietnamese overview is blank
          if (!data.overview && language !== 'en-US') {
            const enData = await this._get(`/${tmdbType}/${encodeURIComponent(tmdbId)}`, { language: 'en-US' }, effectiveConfig);
            if (enData?.overview) data.overview = enData.overview;
          }

          const base = mapTmdbItem(data, type);
          const cast = (data.credits?.cast || []).slice(0, 12).map((c) => c.name);
          const director = (data.credits?.crew || [])
            .filter((c) => c.job === 'Director')
            .map((c) => c.name);
          const trailers = (data.videos?.results || [])
            .filter((v) => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(v.type))
            .slice(0, 3)
            .map((v) => ({ source: v.key, type: 'Trailer' }));

          return {
            ...base,
            cast,
            director,
            trailers,
            watchProvidersRaw: data['watch/providers']?.results || {},
          };
        });
        return result.ok ? result.value : null;
      },
      { persist: true },
    );
  }

  async getWatchProviders(type, tmdbId, effectiveConfig = null) {
    const auth = this._resolveAuth(effectiveConfig);
    if (!auth.configured || !tmdbId) return null;
    const tmdbType = type === 'series' ? 'tv' : 'movie';
    const cacheKey = `tmdb:wp:${tmdbType}:${tmdbId}`;

    return this.cache.getOrSet(cacheKey, 3_600_000, async () => {
      const result = await this.runProtected(async () => {
        const data = await this._get(`/${tmdbType}/${encodeURIComponent(tmdbId)}/watch/providers`, {}, effectiveConfig);
        return data?.results || {};
      });
      return result.ok ? result.value : null;
    });
  }
}
