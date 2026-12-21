/**
 * AniList GraphQL Metadata Provider (Keyless, Free).
 * Powers Japanese Anime, Anime Movies, Chinese Donghua, Seasonal Anime Calendar,
 * multi-language titles (English, Romaji, Native JP/ZH), and next-episode tracking.
 */

import { BaseProvider } from '../base-provider.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .trim();
}

export function getCurrentAnimeSeason(date = new Date()) {
  const month = date.getUTCMonth() + 1;
  const year = date.getUTCFullYear();
  if (month <= 3) return { season: 'WINTER', year };
  if (month <= 6) return { season: 'SPRING', year };
  if (month <= 9) return { season: 'SUMMER', year };
  return { season: 'FALL', year };
}

function mapMediaToItem(media) {
  const isMovie = media.format === 'MOVIE';
  const title = media.title?.english || media.title?.romaji || media.title?.native || 'Untitled Anime';
  const altTitles = [
    media.title?.english,
    media.title?.romaji,
    media.title?.native,
    ...(media.synonyms || []),
  ].filter(Boolean);

  const rating = media.averageScore ? (media.averageScore / 10).toFixed(1) : null;
  const year = media.seasonYear || media.startDate?.year || null;

  return {
    id: `omni:al:${media.id}`,
    type: isMovie ? 'movie' : 'series',
    name: title,
    originalTitle: media.title?.native || media.title?.romaji || null,
    alternativeTitles: [...new Set(altTitles)],
    poster: media.coverImage?.extraLarge || media.coverImage?.large || null,
    background: media.bannerImage || media.coverImage?.extraLarge || null,
    description: stripHtml(media.description),
    genres: media.genres || [],
    releaseInfo: year ? String(year) : null,
    year,
    imdbRating: rating,
    runtime: media.duration ? `${media.duration}m` : null,
    country: media.countryOfOrigin || 'JP',
    language: media.countryOfOrigin === 'CN' ? 'zh' : 'ja',
    popularity: media.popularity || 0,
    isAdult: Boolean(media.isAdult),
    status: media.status || null,
    episodesCount: media.episodes || null,
    nextAiringEpisode: media.nextAiringEpisode || null,
    trailerYtId: media.trailer?.site === 'youtube' ? media.trailer.id : null,
    externalIds: { anilist: media.id, mal: media.idMal || null },
    source: 'anilist',
    sources: ['anilist'],
    isFreeAvailable: false,
  };
}

export class AniListProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'anilist',
        name: 'AniList GraphQL',
        category: 'metadata',
        contentTypes: ['series', 'movie'],
        regions: ['GLOBAL'],
        languages: ['en', 'ja', 'zh', 'romaji'],
        requiresApiKey: false,
      },
      deps,
    );
  }

  async _query(query, variables = {}) {
    const res = await this.http.postJson(
      ANILIST_ENDPOINT,
      { query, variables },
      { allowedHosts: ['graphql.anilist.co'], timeoutMs: 8000 },
    );
    if (!res.ok || !res.data?.data) {
      throw new Error(`AniList HTTP ${res.status}`);
    }
    return res.data.data;
  }

  async search(queryText, { type = null, page = 1, perPage = 15, allowAdult = false } = {}) {
    if (!queryText) return [];
    const cacheKey = `al:search:${queryText.toLowerCase()}:${type || 'all'}:${page}:${allowAdult}`;

    return this.cache.getOrSet(cacheKey, 600_000, async () => {
      const result = await this.runProtected(async () => {
        const formatIn = type === 'movie' ? ['MOVIE'] : undefined;
        const gql = `
          query ($search: String, $page: Int, $perPage: Int, $formatIn: [MediaFormat], $isAdult: Boolean) {
            Page(page: $page, perPage: $perPage) {
              media(search: $search, type: ANIME, format_in: $formatIn, isAdult: $isAdult, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
                id idMal format countryOfOrigin isAdult status episodes duration popularity averageScore
                seasonYear startDate { year }
                title { romaji english native }
                synonyms genres description(asHtml: false)
                coverImage { large extraLarge }
                bannerImage
                trailer { id site }
                nextAiringEpisode { airingAt episode timeUntilAiring }
              }
            }
          }
        `;
        const data = await this._query(gql, {
          search: queryText,
          page,
          perPage,
          formatIn,
          isAdult: allowAdult ? undefined : false,
        });
        return (data.Page?.media || []).map(mapMediaToItem);
      });
      return result.ok ? result.value : [];
    });
  }

  async getCatalog({ genre = null, page = 1, perPage = 20, moviesOnly = false } = {}) {
    const cacheKey = `al:cat:${genre || 'trending'}:${page}:${moviesOnly}`;
    return this.cache.getOrSet(
      cacheKey,
      900_000,
      async () => {
        const result = await this.runProtected(async () => {
          const isDonghua = genre === 'Donghua';
          const isSeasonal = genre === 'Seasonal Now';
          const current = getCurrentAnimeSeason();

          const vars = {
            page,
            perPage,
            sort: isSeasonal ? ['TRENDING_DESC', 'POPULARITY_DESC'] : ['TRENDING_DESC', 'SCORE_DESC'],
            countryOfOrigin: isDonghua ? 'CN' : undefined,
            season: isSeasonal ? current.season : undefined,
            seasonYear: isSeasonal ? current.year : undefined,
            genre: genre && !['Seasonal Now', 'Donghua', 'Animation', 'Anime Movie'].includes(genre) ? genre : undefined,
            formatIn: moviesOnly ? ['MOVIE'] : ['TV', 'TV_SHORT', 'ONA', 'OVA'],
          };

          const gql = `
            query ($page: Int, $perPage: Int, $sort: [MediaSort], $countryOfOrigin: CountryCode, $season: MediaSeason, $seasonYear: Int, $genre: String, $formatIn: [MediaFormat]) {
              Page(page: $page, perPage: $perPage) {
                media(type: ANIME, isAdult: false, sort: $sort, countryOfOrigin: $countryOfOrigin, season: $season, seasonYear: $seasonYear, genre: $genre, format_in: $formatIn) {
                  id idMal format countryOfOrigin isAdult status episodes duration popularity averageScore
                  seasonYear startDate { year }
                  title { romaji english native }
                  synonyms genres description(asHtml: false)
                  coverImage { large extraLarge }
                  bannerImage
                  trailer { id site }
                  nextAiringEpisode { airingAt episode timeUntilAiring }
                }
              }
            }
          `;
          const data = await this._query(gql, vars);
          return (data.Page?.media || []).map(mapMediaToItem);
        });
        return result.ok ? result.value : [];
      },
      { persist: true },
    );
  }

  async getSeasonalCalendar({ season, year, perPage = 30 } = {}) {
    const cur = getCurrentAnimeSeason();
    const targetSeason = season || cur.season;
    const targetYear = year || cur.year;
    const cacheKey = `al:calendar:${targetSeason}:${targetYear}`;

    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const gql = `
            query ($season: MediaSeason, $seasonYear: Int, $perPage: Int) {
              Page(page: 1, perPage: $perPage) {
                media(type: ANIME, isAdult: false, season: $season, seasonYear: $seasonYear, sort: [POPULARITY_DESC]) {
                  id idMal format countryOfOrigin status episodes duration popularity averageScore
                  seasonYear startDate { year month day }
                  title { romaji english native }
                  genres description(asHtml: false)
                  coverImage { large extraLarge }
                  bannerImage
                  nextAiringEpisode { airingAt episode timeUntilAiring }
                }
              }
            }
          `;
          const data = await this._query(gql, { season: targetSeason, seasonYear: targetYear, perPage });
          const items = (data.Page?.media || []).map(mapMediaToItem);
          return { season: targetSeason, year: targetYear, items };
        });
        return result.ok ? result.value : { season: targetSeason, year: targetYear, items: [] };
      },
      { persist: true },
    );
  }

  async getMetaById(anilistId) {
    const numericId = Number.parseInt(String(anilistId), 10);
    if (!Number.isFinite(numericId)) return null;

    const cacheKey = `al:meta:${numericId}`;
    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const gql = `
            query ($id: Int) {
              Media(id: $id, type: ANIME) {
                id idMal format countryOfOrigin isAdult status episodes duration popularity averageScore
                seasonYear startDate { year month day }
                title { romaji english native }
                synonyms genres description(asHtml: false)
                coverImage { large extraLarge }
                bannerImage
                trailer { id site }
                studios(isMain: true) { nodes { name } }
                staff(perPage: 5) { edges { role node { name { full } } } }
                characters(perPage: 8, sort: [ROLE, RELEVANCE]) { nodes { name { full } } }
                nextAiringEpisode { airingAt episode timeUntilAiring }
                streamingEpisodes { title thumbnail url site }
              }
            }
          `;
          const data = await this._query(gql, { id: numericId });
          const m = data.Media;
          if (!m) return null;

          const base = mapMediaToItem(m);
          const director = (m.staff?.edges || [])
            .filter((e) => /director/i.test(e.role || ''))
            .map((e) => e.node?.name?.full)
            .filter(Boolean);
          const cast = (m.characters?.nodes || []).map((c) => c.name?.full).filter(Boolean);
          const trailers = base.trailerYtId
            ? [{ source: base.trailerYtId, type: 'Trailer' }]
            : [];

          let videos = [];
          if (base.type === 'series') {
            const totalEps = Math.min(m.episodes || m.nextAiringEpisode?.episode || 12, 100);
            const streamEps = m.streamingEpisodes || [];
            for (let ep = 1; ep <= totalEps; ep += 1) {
              const matched = streamEps[ep - 1];
              videos.push({
                id: `${base.id}:1:${ep}`,
                title: matched?.title || `Episode ${ep}`,
                season: 1,
                episode: ep,
                thumbnail: matched?.thumbnail || base.background || base.poster || undefined,
              });
            }
          }

          return {
            ...base,
            director,
            cast,
            trailers,
            studios: (m.studios?.nodes || []).map((s) => s.name),
            videos,
          };
        });
        return result.ok ? result.value : null;
      },
      { persist: true },
    );
  }
}
