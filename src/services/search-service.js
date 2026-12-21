/**
 * Universal Multi-Provider Global Search Service.
 * Queries TMDB (if configured), AniList, TVmaze, Cinemeta, Internet Archive,
 * YouTube Official, and Jikan in parallel with full error isolation,
 * multi-language normalization, duplicate detection, and free-first ranking.
 */

import { deduplicateItems, rankSearchResults } from '../utils/deduplicate.js';
import { parseSearchQuery } from '../utils/normalize-title.js';

export class SearchService {
  constructor(providers, { logger } = {}) {
    this.providers = providers;
    this.logger = logger?.child({ service: 'search' }) || null;
  }

  async search(rawQuery, options = {}) {
    const {
      type = null, // 'movie' | 'series' | 'channel' | null (all)
      genre = null,
      country = null,
      year = null,
      language = null,
      freeOnly = false,
      skip = 0,
      limit = 25,
      effectiveConfig = null,
    } = options;

    const parsed = parseSearchQuery(rawQuery);
    if (!parsed.cleanQuery) {
      return { query: parsed, total: 0, items: [], providersQueried: [] };
    }

    const targetLanguage = language || effectiveConfig?.language || 'vi-VN';
    const targetRegion = effectiveConfig?.region || 'VN';
    const allowAdult = effectiveConfig?.parentalRating === 'all' || effectiveConfig?.parentalRating === 'NC-17';

    const tasks = [];
    const providersQueried = [];

    const pushTask = (name, fn) => {
      providersQueried.push(name);
      tasks.push(
        fn().catch((err) => {
          this.logger?.warn('Search provider failed cleanly', { provider: name, error: err });
          return [];
        }),
      );
    };

    // 1. Free-first playable providers
    if (!type || type === 'movie') {
      pushTask('internet-archive', () =>
        this.providers.internetArchive.search(parsed.cleanQuery, { limit: 12 }),
      );
    }
    if (!type || type === 'channel' || type === 'movie' || type === 'series') {
      pushTask('youtube', () =>
        this.providers.youtube.search(parsed.cleanQuery, {
          effectiveConfig,
          region: targetRegion,
          limit: 10,
        }),
      );
    }

    // 2. Metadata providers
    if (this.providers.tmdb) {
      pushTask('tmdb', () =>
        this.providers.tmdb.search(parsed.cleanQuery, {
          type: type === 'channel' ? null : type,
          language: targetLanguage,
          effectiveConfig,
        }),
      );
    }

    if (!type || type === 'movie') {
      pushTask('cinemeta-movie', () =>
        this.providers.cinemeta.search(parsed.cleanQuery, { type: 'movie', limit: 12 }),
      );
    }

    if (!type || type === 'series') {
      pushTask('cinemeta-series', () =>
        this.providers.cinemeta.search(parsed.cleanQuery, { type: 'series', limit: 10 }),
      );
      pushTask('tvmaze', () =>
        this.providers.tvmaze.search(parsed.cleanQuery, { limit: 12 }),
      );
    }

    if (!type || type === 'series' || type === 'movie') {
      pushTask('anilist', () =>
        this.providers.anilist.search(parsed.cleanQuery, {
          type: type === 'movie' ? 'movie' : null,
          perPage: 12,
          allowAdult,
        }),
      );
    }

    // Secondary anime fallback only when query hints at anime/CJK
    if (parsed.hints.likelyAnime && this.providers.jikan) {
      pushTask('jikan', () => this.providers.jikan.search(parsed.cleanQuery, { limit: 6 }));
    }

    const rawGroups = await Promise.all(tasks);
    let combined = deduplicateItems(rawGroups.flat());

    // Apply filters
    if (type) {
      combined = combined.filter((it) => it.type === type);
    }
    if (freeOnly) {
      combined = combined.filter((it) => it.isFreeAvailable);
    }
    if (genre) {
      const gLow = genre.toLowerCase();
      combined = combined.filter((it) => (it.genres || []).some((g) => g.toLowerCase().includes(gLow)));
    }
    if (country) {
      const cUp = country.toUpperCase();
      combined = combined.filter((it) => String(it.country || '').toUpperCase().includes(cUp));
    }
    const filterYear = year || parsed.year;
    if (filterYear) {
      combined = combined.filter((it) => !it.year || Math.abs(it.year - Number(filterYear)) <= 1);
    }
    if (!allowAdult) {
      combined = combined.filter((it) => !it.isAdult);
    }

    const ranked = rankSearchResults(combined, parsed, { freeFirst: true });
    const paged = ranked.slice(skip, skip + limit);

    return {
      query: parsed,
      total: ranked.length,
      items: paged,
      providersQueried,
    };
  }
}
