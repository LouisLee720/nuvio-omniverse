/**
 * Catalog Service powering all Nuvio / Stremio catalog rows and Companion Web Portal shelves.
 * Supports pagination (skip), genre/country filters, free-first ranking, and parental controls.
 */

import { deduplicateItems } from '../utils/deduplicate.js';

function toStremioPreview(item) {
  const preview = {
    id: item.id,
    type: item.type,
    name: item.name,
    poster: item.poster || undefined,
    posterShape: item.posterShape || 'poster',
    background: item.background || undefined,
    description: item.freeBadge
      ? `[${item.freeBadge}] ${item.description || ''}`.trim()
      : item.description || undefined,
    genres: item.genres?.length ? item.genres : undefined,
    releaseInfo: item.releaseInfo || (item.year ? String(item.year) : undefined),
    imdbRating: item.imdbRating || undefined,
  };
  return Object.fromEntries(Object.entries(preview).filter(([, v]) => v !== undefined));
}

export class CatalogService {
  constructor(providers, searchService, { logger } = {}) {
    this.providers = providers;
    this.searchService = searchService;
    this.logger = logger?.child({ service: 'catalog' }) || null;
  }

  _applyParentalFilter(items, effectiveConfig) {
    const rating = effectiveConfig?.parentalRating || 'all';
    if (rating === 'all' || rating === 'NC-17') return items;
    const blockedGenres = new Set(
      rating === 'G'
        ? ['Horror', 'Thriller', 'Crime', 'Ecchi', 'Hentai', 'Adult']
        : rating === 'PG'
          ? ['Horror', 'Ecchi', 'Hentai', 'Adult']
          : ['Hentai', 'Adult'],
    );
    return items.filter(
      (it) => !it.isAdult && !(it.genres || []).some((g) => blockedGenres.has(g)),
    );
  }

  async getCatalog({ type, id, extra = {}, config = null }) {
    const skip = extra.skip || 0;
    const page = Math.floor(skip / 20) + 1;
    const genre = extra.genre || null;
    const region = config?.region || 'VN';
    const language = config?.language || 'vi-VN';

    // Handle search extra on any catalog
    if (extra.search) {
      const searchType =
        id === 'omni-search-movies' ? 'movie'
          : id === 'omni-search-series' ? 'series'
            : id === 'omni-youtube' ? 'channel'
              : type;
      const result = await this.searchService.search(extra.search, {
        type: searchType,
        genre,
        skip,
        limit: 24,
        freeOnly: id === 'omni-free-movies',
        effectiveConfig: config,
      });
      return {
        metas: this._applyParentalFilter(result.items, config).map(toStremioPreview),
        rawItems: result.items,
      };
    }

    let items = [];

    switch (id) {
      case 'omni-free-movies': {
        items = await this.providers.internetArchive.getCatalog({
          genre: genre || 'All Free',
          page,
          limit: 24,
        });
        break;
      }

      case 'omni-global-movies': {
        if (genre === 'Free Public Domain') {
          items = await this.providers.internetArchive.getCatalog({ genre: 'All Free', page, limit: 24 });
        } else {
          const [tmdbItems, cinemetaItems, iaItems] = await Promise.all([
            this.providers.tmdb.discover({ type: 'movie', genre, language, page, effectiveConfig: config }),
            this.providers.cinemeta.getPopular({ type: 'movie', genre, skip, limit: 20 }),
            page === 1 && !genre
              ? this.providers.internetArchive.getCatalog({ genre: 'All Free', page: 1, limit: 8 })
              : Promise.resolve([]),
          ]);
          const merged = deduplicateItems([...iaItems, ...tmdbItems, ...cinemetaItems]);
          items = config?.freeOnly ? merged.sort((a, b) => Number(b.isFreeAvailable) - Number(a.isFreeAvailable)) : merged;
        }
        break;
      }

      case 'omni-global-series': {
        const [tmdbItems, tvmItems, cinemetaItems] = await Promise.all([
          this.providers.tmdb.discover({ type: 'series', genre, language, page, effectiveConfig: config }),
          this.providers.tvmaze.getPopularShows({ page: Math.max(0, page - 1), genre, limit: 20 }),
          this.providers.cinemeta.getPopular({ type: 'series', genre, skip, limit: 15 }),
        ]);
        items = deduplicateItems([...tmdbItems, ...tvmItems, ...cinemetaItems]);
        break;
      }

      case 'omni-anime': {
        items = await this.providers.anilist.getCatalog({
          genre,
          page,
          perPage: 24,
          moviesOnly: false,
        });
        break;
      }

      case 'omni-anime-movies': {
        if (genre === 'Classic Cartoons') {
          items = await this.providers.internetArchive.getCatalog({ genre: 'Classic Cartoons', page, limit: 24 });
        } else {
          const [alMovies, iaAnim] = await Promise.all([
            this.providers.anilist.getCatalog({ genre, page, perPage: 20, moviesOnly: true }),
            page === 1
              ? this.providers.internetArchive.getCatalog({ genre: 'Animation', page: 1, limit: 6 })
              : Promise.resolve([]),
          ]);
          items = deduplicateItems([...iaAnim, ...alMovies]);
        }
        break;
      }

      case 'omni-youtube': {
        items = await this.providers.youtube.getCatalog({ genre, region, limit: 24, skip });
        break;
      }

      case 'omni-documentaries': {
        const [iaDocs, ytDocs, tmdbDocs] = await Promise.all([
          this.providers.internetArchive.getCatalog({ genre: 'Documentary', page, limit: 14 }),
          page === 1
            ? this.providers.youtube.getCatalog({ genre: 'Documentaries', region, limit: 10 })
            : Promise.resolve([]),
          this.providers.tmdb.discover({ type: 'movie', genre: 'Documentary', language, page, effectiveConfig: config }),
        ]);
        items = deduplicateItems([...iaDocs, ...ytDocs, ...tmdbDocs]);
        break;
      }

      default:
        items = [];
    }

    const filtered = this._applyParentalFilter(items, config).slice(0, 24);
    return {
      metas: filtered.map(toStremioPreview),
      rawItems: filtered,
    };
  }
}
