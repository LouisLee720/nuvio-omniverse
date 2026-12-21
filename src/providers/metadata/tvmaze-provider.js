/**
 * TVmaze REST Metadata Provider (Keyless, Free).
 * Powers international TV series, full season/episode guides, IMDb ID mapping,
 * and daily New Episode Tracker schedules.
 */

import { BaseProvider } from '../base-provider.js';

const TVMAZE_BASE = 'https://api.tvmaze.com';

function stripHtml(html) {
  if (!html) return '';
  return String(html).replace(/<[^>]+>/g, '').trim();
}

function mapShowToItem(show) {
  const imdbId = show.externals?.imdb || null;
  const year = show.premiered ? Number.parseInt(show.premiered.slice(0, 4), 10) : null;
  const endYear = show.ended ? show.ended.slice(0, 4) : '';
  const releaseInfo = year ? `${year}-${endYear}` : null;
  const country = show.network?.country?.code || show.webChannel?.country?.code || null;

  return {
    id: imdbId || `omni:tvm:${show.id}`,
    type: 'series',
    name: show.name || 'Untitled Series',
    originalTitle: show.name || null,
    alternativeTitles: [show.name].filter(Boolean),
    poster: show.image?.original || show.image?.medium || null,
    background: show.image?.original || null,
    description: stripHtml(show.summary),
    genres: show.genres || [],
    releaseInfo,
    year,
    imdbRating: show.rating?.average ? String(show.rating.average) : null,
    runtime: show.averageRuntime ? `${show.averageRuntime}m` : null,
    country,
    language: show.language || null,
    status: show.status || null,
    popularity: show.weight || 0,
    externalIds: {
      imdb: imdbId,
      tvmaze: show.id,
      thetvdb: show.externals?.thetvdb || null,
    },
    source: 'tvmaze',
    sources: ['tvmaze'],
    isFreeAvailable: false,
  };
}

export class TVmazeProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'tvmaze',
        name: 'TVmaze REST API',
        category: 'metadata',
        contentTypes: ['series'],
        regions: ['GLOBAL'],
        languages: ['en', 'multi'],
        requiresApiKey: false,
      },
      deps,
    );
  }

  async search(queryText, { limit = 15 } = {}) {
    if (!queryText) return [];
    const cacheKey = `tvm:search:${queryText.toLowerCase()}`;
    return this.cache.getOrSet(cacheKey, 600_000, async () => {
      const result = await this.runProtected(async () => {
        const url = `${TVMAZE_BASE}/search/shows?q=${encodeURIComponent(queryText)}`;
        const res = await this.http.getJson(url, { allowedHosts: ['api.tvmaze.com'] });
        if (!res.ok || !Array.isArray(res.data)) throw new Error(`TVmaze HTTP ${res.status}`);
        return res.data.slice(0, limit).map((entry) => mapShowToItem(entry.show));
      });
      return result.ok ? result.value : [];
    });
  }

  async getPopularShows({ page = 0, limit = 25, genre = null } = {}) {
    const cacheKey = `tvm:shows:${page}:${genre || 'all'}`;
    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const url = `${TVMAZE_BASE}/shows?page=${page}`;
          const res = await this.http.getJson(url, { allowedHosts: ['api.tvmaze.com'] });
          if (!res.ok || !Array.isArray(res.data)) throw new Error(`TVmaze HTTP ${res.status}`);
          let items = res.data.map(mapShowToItem);
          if (genre) {
            const gLower = genre.toLowerCase();
            items = items.filter((item) => {
              if (gLower.includes('k-drama')) return item.country === 'KR' || item.language === 'Korean';
              if (gLower.includes('c-drama')) return item.country === 'CN' || item.language === 'Chinese';
              if (gLower.includes('j-drama')) return item.country === 'JP' || item.language === 'Japanese';
              if (gLower.includes('thai')) return item.country === 'TH' || item.language === 'Thai';
              if (gLower.includes('v-drama')) return item.country === 'VN' || item.language === 'Vietnamese';
              if (gLower.includes('sitcom')) return item.genres.some((g) => /comedy/i.test(g));
              if (gLower.includes('sci-fi')) return item.genres.some((g) => /sci|fantasy/i.test(g));
              return item.genres.some((g) => g.toLowerCase().includes(gLower));
            });
          }
          return items
            .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
            .slice(0, limit);
        });
        return result.ok ? result.value : [];
      },
      { persist: true },
    );
  }

  async getMetaByTvmazeId(tvmazeId) {
    const idNum = Number.parseInt(String(tvmazeId), 10);
    if (!Number.isFinite(idNum)) return null;
    const cacheKey = `tvm:meta:${idNum}`;
    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const url = `${TVMAZE_BASE}/shows/${idNum}?embed[]=episodes&embed[]=cast`;
          const res = await this.http.getJson(url, { allowedHosts: ['api.tvmaze.com'] });
          if (res.status === 404) return null;
          if (!res.ok || !res.data) throw new Error(`TVmaze HTTP ${res.status}`);
          return this._hydrateShow(res.data);
        });
        return result.ok ? result.value : null;
      },
      { persist: true },
    );
  }

  async getMetaByImdbId(imdbId) {
    if (!imdbId || !imdbId.startsWith('tt')) return null;
    const cacheKey = `tvm:imdb:${imdbId}`;
    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const lookup = await this.http.getJson(
            `${TVMAZE_BASE}/lookup/shows?imdb=${encodeURIComponent(imdbId)}`,
            { allowedHosts: ['api.tvmaze.com'] },
          );
          if (lookup.status === 404 || !lookup.data?.id) return null;
          if (!lookup.ok) throw new Error(`TVmaze lookup HTTP ${lookup.status}`);
          return this.getMetaByTvmazeId(lookup.data.id);
        });
        return result.ok ? result.value : null;
      },
      { persist: true },
    );
  }

  _hydrateShow(show) {
    const base = mapShowToItem(show);
    const episodes = show._embedded?.episodes || [];
    const cast = (show._embedded?.cast || [])
      .map((c) => c.person?.name)
      .filter(Boolean)
      .slice(0, 12);

    const videos = episodes.map((ep) => ({
      id: `${base.id}:${ep.season}:${ep.number}`,
      title: ep.name || `Episode ${ep.number}`,
      season: ep.season,
      episode: ep.number,
      released: ep.airstamp || (ep.airdate ? `${ep.airdate}T00:00:00.000Z` : undefined),
      thumbnail: ep.image?.medium || ep.image?.original || base.poster || undefined,
      overview: stripHtml(ep.summary) || undefined,
    }));

    return { ...base, cast, videos };
  }

  /**
   * Returns newly aired / airing today episodes for the New Episode Tracker.
   */
  async getNewEpisodesSchedule({ country = 'US', date = null, limit = 30 } = {}) {
    const targetDate = date || new Date().toISOString().slice(0, 10);
    const cacheKey = `tvm:schedule:${country}:${targetDate}`;
    return this.cache.getOrSet(cacheKey, 1_800_000, async () => {
      const result = await this.runProtected(async () => {
        const url = `${TVMAZE_BASE}/schedule/web?date=${encodeURIComponent(targetDate)}`;
        const res = await this.http.getJson(url, { allowedHosts: ['api.tvmaze.com'] });
        if (!res.ok || !Array.isArray(res.data)) throw new Error(`TVmaze schedule HTTP ${res.status}`);
        return res.data
          .filter((ep) => ep._embedded?.show)
          .slice(0, limit)
          .map((ep) => {
            const show = mapShowToItem(ep._embedded.show);
            return {
              showId: show.id,
              showName: show.name,
              poster: show.poster,
              country: show.country,
              language: show.language,
              season: ep.season,
              episode: ep.number,
              episodeTitle: ep.name,
              airstamp: ep.airstamp || ep.airdate,
              runtime: ep.runtime ? `${ep.runtime}m` : show.runtime,
            };
          });
      });
      return result.ok ? result.value : [];
    });
  }
}
