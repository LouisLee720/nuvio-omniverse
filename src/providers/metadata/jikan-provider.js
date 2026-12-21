/**
 * Jikan v4 (MyAnimeList) Secondary Metadata Provider (Keyless).
 * Isolated behind the Provider Health Monitor circuit breaker so rate limits or
 * network latency never degrade primary AniList / TVmaze search performance.
 */

import { BaseProvider } from '../base-provider.js';

const JIKAN_BASE = 'https://api.jikan.moe/v4';

function mapJikanAnime(item) {
  const isMovie = item.type === 'Movie';
  return {
    id: `omni:mal:${item.mal_id}`,
    type: isMovie ? 'movie' : 'series',
    name: item.title_english || item.title || 'Untitled Anime',
    originalTitle: item.title_japanese || item.title || null,
    alternativeTitles: [item.title, item.title_english, item.title_japanese, ...(item.title_synonyms || [])].filter(Boolean),
    poster: item.images?.jpg?.large_image_url || item.images?.jpg?.image_url || null,
    background: item.trailer?.images?.maximum_image_url || item.images?.jpg?.large_image_url || null,
    description: item.synopsis || '',
    genres: (item.genres || []).map((g) => g.name),
    releaseInfo: item.year ? String(item.year) : null,
    year: item.year || null,
    imdbRating: item.score ? Number(item.score).toFixed(1) : null,
    country: 'JP',
    language: 'ja',
    popularity: item.members || 0,
    externalIds: { mal: item.mal_id },
    source: 'jikan',
    sources: ['jikan'],
    isFreeAvailable: false,
  };
}

export class JikanProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'jikan',
        name: 'Jikan v4 (MyAnimeList)',
        category: 'metadata',
        contentTypes: ['series', 'movie'],
        regions: ['GLOBAL'],
        languages: ['en', 'ja'],
        requiresApiKey: false,
      },
      deps,
    );
  }

  async search(queryText, { limit = 10 } = {}) {
    if (!queryText) return [];
    const cacheKey = `jikan:search:${queryText.toLowerCase()}`;
    return this.cache.getOrSet(cacheKey, 900_000, async () => {
      const result = await this.runProtected(async () => {
        const url = `${JIKAN_BASE}/anime?q=${encodeURIComponent(queryText)}&limit=${limit}&sfw=true`;
        const res = await this.http.getJson(url, { allowedHosts: ['api.jikan.moe'], timeoutMs: 4500, maxRetries: 0 });
        if (!res.ok || !Array.isArray(res.data?.data)) throw new Error(`Jikan HTTP ${res.status}`);
        return res.data.data.map(mapJikanAnime);
      });
      return result.ok ? result.value : [];
    });
  }
}
