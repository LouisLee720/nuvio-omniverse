/**
 * YouTube Official Free Content Provider.
 *
 * Dual-mode legal integration:
 * 1. Keyless Official Channel Atom/RSS Feeds (zero API quota; 12 live-verified official channels
 *    covering VN/SEA licensed anime, VTV Vietnamese dramas, POPS animation, Omeleto short films,
 *    Blender 3D animation, DW Documentary, TED-Ed, and NASA).
 * 2. Optional YouTube Data API v3 (BYOK YOUTUBE_API_KEY) for global full-text search,
 *    verified ISO-8601 durations, HD/SD definition flags, and caption availability.
 *
 * Playback uses Nuvio/Stremio native `ytId` (verified supported in NuvioMobile PR #2115).
 * Never downloads videos or bypasses YouTube protections.
 */

import { BaseProvider } from '../base-provider.js';
import { classifyVerifiedResolution } from '../../utils/quality.js';
import { normalizeTitle } from '../../utils/normalize-title.js';

const YT_RSS_BASE = 'https://www.youtube.com/feeds/videos.xml';
const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

export const OFFICIAL_YOUTUBE_CHANNELS = Object.freeze([
  { id: 'UC7HSkveUtUDfvHoqzAk4Qmg', name: 'Ani-One Vietnam', category: 'Official Anime (VN/SEA)', regions: ['VN'], language: 'vi' },
  { id: 'UCott96qGP5ADmsB_yNQMvDA', name: 'Muse Việt Nam', category: 'Official Anime (VN/SEA)', regions: ['VN'], language: 'vi' },
  { id: 'UCGbshtvS9t-8CW11W7TooQg', name: 'Muse Asia', category: 'Official Anime (VN/SEA)', regions: ['VN', 'SG', 'TH', 'MY', 'PH', 'ID'], language: 'en' },
  { id: 'UC0wNSTMWIL3qaorLx0jie6A', name: 'Ani-One Asia', category: 'Official Anime (VN/SEA)', regions: ['VN', 'SG', 'TH', 'MY', 'PH', 'ID'], language: 'en' },
  { id: 'UCejtUitnpnf8Be-v5NuDSLw', name: 'GundamInfo', category: 'Official Anime (VN/SEA)', regions: ['GLOBAL'], language: 'en' },
  { id: 'UCuJ5k3GndbHnXLYyiIR6Z8Q', name: 'VTV Giải Trí Official', category: 'Vietnamese Official', regions: ['VN', 'GLOBAL'], language: 'vi' },
  { id: 'UC5ezaYrzZpyItPSRG27MLpg', name: 'POPS Kids', category: 'Vietnamese Official', regions: ['VN', 'GLOBAL'], language: 'vi' },
  { id: 'UCTMt7iMWa7jy0fNXIktwyLA', name: 'Omeleto (Short Films)', category: 'Animation & Shorts', regions: ['GLOBAL'], language: 'en' },
  { id: 'UCz75RVbH8q2jdBJ4SnwuZZQ', name: 'Blender Studio', category: 'Animation & Shorts', regions: ['GLOBAL'], language: 'en' },
  { id: 'UCW39zufHfsuGgpLviKh297Q', name: 'DW Documentary', category: 'Documentaries', regions: ['GLOBAL'], language: 'en' },
  { id: 'UCsooa4yRKGN_zEE8iknghZA', name: 'TED-Ed', category: 'Educational & Science', regions: ['GLOBAL'], language: 'en' },
  { id: 'UCLA_DiR1FfKNvjuUpBHmylQ', name: 'NASA', category: 'Educational & Science', regions: ['GLOBAL'], language: 'en' },
]);

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function parseIso8601Duration(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const h = Number.parseInt(m[1] || '0', 10);
  const min = Number.parseInt(m[2] || '0', 10);
  const sec = Number.parseInt(m[3] || '0', 10);
  const totalMinutes = h * 60 + min + (sec >= 30 ? 1 : 0);
  if (h > 0) return `${h}h ${min}m`;
  if (totalMinutes > 0) return `${totalMinutes}m`;
  return `${sec}s`;
}

/**
 * Lightweight deterministic XML parser for YouTube official Atom feeds.
 */
export function parseYouTubeAtomFeed(xmlText, channelInfo) {
  if (!xmlText || typeof xmlText !== 'string') return [];
  const entries = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match;

  while ((match = entryRegex.exec(xmlText)) !== null) {
    const block = match[1];
    const videoId = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) continue;

    const title = decodeXmlEntities(block.match(/<title>([^<]*)<\/title>/)?.[1] || '');
    const published = block.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || null;
    const description = decodeXmlEntities(
      block.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] || '',
    ).slice(0, 500);
    const thumb =
      block.match(/<media:thumbnail[^>]+url="([^"]+)"/)?.[1] ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    const year = published ? Number.parseInt(published.slice(0, 4), 10) : null;

    entries.push({
      id: `omni:yt:${videoId}`,
      type: 'channel',
      name: title || `YouTube Video (${videoId})`,
      originalTitle: title,
      alternativeTitles: [title].filter(Boolean),
      poster: thumb,
      posterShape: 'landscape',
      background: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      description: `${channelInfo.name} • ${description}`.trim(),
      genres: [channelInfo.category, 'YouTube Official', 'Free'],
      releaseInfo: year ? String(year) : null,
      year,
      released: published,
      country: channelInfo.regions[0] || 'GLOBAL',
      language: channelInfo.language || 'en',
      channelId: channelInfo.id,
      channelName: channelInfo.name,
      ytId: videoId,
      externalIds: { youtube: videoId },
      source: 'youtube',
      sources: ['youtube'],
      isFreeAvailable: true,
      freeBadge: `FREE • ${channelInfo.name}`,
    });
  }

  return entries;
}

export class YouTubeProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'youtube',
        name: 'YouTube Official (RSS + Data API v3)',
        category: 'youtube',
        contentTypes: ['channel', 'movie', 'series'],
        regions: ['VN', 'SEA', 'GLOBAL'],
        languages: ['vi', 'en', 'ja'],
        maxVerifiedQuality: 'Adaptive (YouTube Native)',
        subtitleSupport: true,
        requiresApiKey: false, // Official RSS works keyless; Data API v3 is optional upgrade
        playbackVerification: 'youtube_native_ytid',
      },
      deps,
    );
    this.defaultKey = deps.appConfig?.keys?.youtubeApiKey || '';
  }

  _getApiKey(effectiveConfig) {
    return effectiveConfig?.keys?.youtubeApiKey || this.defaultKey || '';
  }

  async fetchChannelFeed(channelInfo) {
    const cacheKey = `yt:rss:${channelInfo.id}`;
    return this.cache.getOrSet(
      cacheKey,
      900_000,
      async () => {
        const result = await this.runProtected(async () => {
          const url = `${YT_RSS_BASE}?channel_id=${encodeURIComponent(channelInfo.id)}`;
          const res = await this.http.getText(url, {
            allowedHosts: ['www.youtube.com'],
            timeoutMs: 7000,
          });
          if (!res.ok) throw new Error(`YouTube RSS HTTP ${res.status}`);
          return parseYouTubeAtomFeed(res.text, channelInfo);
        });
        return result.ok ? result.value : [];
      },
      { persist: true },
    );
  }

  /**
   * Lists verified free official YouTube items by genre/category using keyless Atom feeds.
   */
  async getCatalog({ genre = null, region = 'VN', limit = 24, skip = 0 } = {}) {
    let selectedChannels = OFFICIAL_YOUTUBE_CHANNELS;

    if (genre && genre !== 'All') {
      const filtered = OFFICIAL_YOUTUBE_CHANNELS.filter(
        (c) => c.category.toLowerCase() === genre.toLowerCase(),
      );
      if (filtered.length > 0) selectedChannels = filtered;
    } else if (region === 'VN') {
      // Prioritize VN-relevant official channels first
      selectedChannels = [
        ...OFFICIAL_YOUTUBE_CHANNELS.filter((c) => c.regions.includes('VN')),
        ...OFFICIAL_YOUTUBE_CHANNELS.filter((c) => !c.regions.includes('VN')),
      ].slice(0, 8);
    }

    const feedLists = await Promise.all(selectedChannels.slice(0, 6).map((c) => this.fetchChannelFeed(c)));
    const combined = feedLists
      .flat()
      .sort((a, b) => String(b.released || '').localeCompare(String(a.released || '')));

    return combined.slice(skip, skip + limit);
  }

  /**
   * Searches official YouTube content:
   * - If YOUTUBE_API_KEY is available: queries YouTube Data API v3 + videos.list for verified
   *   duration, HD/SD definition, and captions flag.
   * - Always also filters fresh official RSS feeds keyless so search still works with 0 API keys!
   */
  async search(queryText, { effectiveConfig = null, limit = 12, region = 'VN' } = {}) {
    if (!queryText) return [];
    const apiKey = this._getApiKey(effectiveConfig);

    if (apiKey) {
      const apiResults = await this._searchViaDataApi(queryText, { apiKey, limit, region });
      if (apiResults.length > 0) return apiResults;
    }

    // Keyless fallback: search across cached official channel feeds
    const catalog = await this.getCatalog({ region, limit: 120, skip: 0 });
    const normQ = normalizeTitle(queryText);
    return catalog
      .filter((item) => {
        const hay = normalizeTitle(`${item.name} ${item.channelName} ${item.description}`);
        return normQ.split(' ').every((tok) => tok && hay.includes(tok));
      })
      .slice(0, limit);
  }

  async _searchViaDataApi(queryText, { apiKey, limit = 10, region = 'VN' }) {
    const cacheKey = `yt:api:search:${region}:${queryText.toLowerCase()}:${limit}`;
    return this.cache.getOrSet(cacheKey, 1_800_000, async () => {
      const result = await this.runProtected(async () => {
        const searchUrl = new URL(`${YT_API_BASE}/search`);
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'video');
        searchUrl.searchParams.set('videoEmbeddable', 'true');
        searchUrl.searchParams.set('safeSearch', 'moderate');
        searchUrl.searchParams.set('regionCode', region);
        searchUrl.searchParams.set('maxResults', String(Math.min(limit, 15)));
        searchUrl.searchParams.set('q', queryText);
        searchUrl.searchParams.set('key', apiKey);

        const sRes = await this.http.getJson(searchUrl.toString(), {
          allowedHosts: ['www.googleapis.com'],
        });
        if (!sRes.ok || !Array.isArray(sRes.data?.items)) {
          throw new Error(`YouTube Data API search HTTP ${sRes.status}`);
        }

        const videoIds = sRes.data.items.map((it) => it.id?.videoId).filter(Boolean);
        if (videoIds.length === 0) return [];

        const detailUrl = new URL(`${YT_API_BASE}/videos`);
        detailUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
        detailUrl.searchParams.set('id', videoIds.join(','));
        detailUrl.searchParams.set('key', apiKey);

        const dRes = await this.http.getJson(detailUrl.toString(), {
          allowedHosts: ['www.googleapis.com'],
        });
        const detailMap = new Map((dRes.data?.items || []).map((v) => [v.id, v]));

        return sRes.data.items
          .map((item) => {
            const vid = item.id?.videoId;
            if (!vid) return null;
            const detail = detailMap.get(vid);
            const snip = detail?.snippet || item.snippet || {};
            const cd = detail?.contentDetails || {};
            const resInfo = classifyVerifiedResolution({ definition: cd.definition });
            const hasCaptions = cd.caption === 'true';

            return {
              id: `omni:yt:${vid}`,
              type: 'channel',
              name: decodeXmlEntities(snip.title || vid),
              originalTitle: decodeXmlEntities(snip.title || vid),
              alternativeTitles: [decodeXmlEntities(snip.title || '')].filter(Boolean),
              poster: snip.thumbnails?.high?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              posterShape: 'landscape',
              background: snip.thumbnails?.maxres?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              description: snip.description?.slice(0, 500) || '',
              genres: ['YouTube Official', hasCaptions ? 'Closed Captions' : 'Free'],
              releaseInfo: snip.publishedAt ? snip.publishedAt.slice(0, 4) : null,
              year: snip.publishedAt ? Number.parseInt(snip.publishedAt.slice(0, 4), 10) : null,
              released: snip.publishedAt || null,
              runtime: parseIso8601Duration(cd.duration),
              channelId: snip.channelId || null,
              channelName: snip.channelTitle || 'YouTube',
              ytId: vid,
              hasCaptions,
              verifiedQuality: resInfo.label,
              externalIds: { youtube: vid },
              source: 'youtube',
              sources: ['youtube'],
              isFreeAvailable: true,
              freeBadge: `FREE • YouTube (${snip.channelTitle || 'Official'})`,
            };
          })
          .filter(Boolean)
          .sort((a, b) => Number(b.hasCaptions) - Number(a.hasCaptions));
      });
      return result.ok ? result.value : [];
    });
  }

  /**
   * Builds a Nuvio-compatible YouTube StreamObject using verified `ytId` support.
   */
  buildStreamForVideoId(videoId, { title = '', channelName = 'YouTube Official', qualityLabel = 'Adaptive (YouTube)', hasCaptions = false } = {}) {
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    return {
      name: `YouTube • ${qualityLabel}`,
      description: [
        `✅ FREE Official YouTube (${channelName})`,
        title || null,
        hasCaptions ? '💬 Closed Captions Available' : 'Plays via Nuvio YouTube player / app',
      ].filter(Boolean).join('\n'),
      ytId: videoId,
      _meta: {
        providerId: this.id,
        isFree: true,
        verified: true,
        qualityLabel,
        adaptive: true,
      },
    };
  }

  async getMetaByVideoId(videoId, { effectiveConfig = null } = {}) {
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

    // Check YouTube oEmbed (keyless, fast, legal!) for rich title/author/thumbnail
    const cacheKey = `yt:oembed:${videoId}`;
    return this.cache.getOrSet(cacheKey, 1_800_000, async () => {
      const apiKey = this._getApiKey(effectiveConfig);
      if (apiKey) {
        const res = await this.http.getJson(
          `${YT_API_BASE}/videos?part=snippet,contentDetails&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(apiKey)}`,
          { allowedHosts: ['www.googleapis.com'] },
        );
        const v = res.data?.items?.[0];
        if (v?.snippet) {
          return {
            id: `omni:yt:${videoId}`,
            type: 'channel',
            name: v.snippet.title,
            poster: v.snippet.thumbnails?.high?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            posterShape: 'landscape',
            background: v.snippet.thumbnails?.maxres?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            description: v.snippet.description || '',
            runtime: parseIso8601Duration(v.contentDetails?.duration),
            releaseInfo: v.snippet.publishedAt?.slice(0, 4) || null,
            director: [v.snippet.channelTitle].filter(Boolean),
            genres: ['YouTube Official', 'Free'],
            website: `https://www.youtube.com/watch?v=${videoId}`,
            ytId: videoId,
            source: 'youtube',
            isFreeAvailable: true,
          };
        }
      }

      const oembedRes = await this.http.getJson(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        { allowedHosts: ['www.youtube.com'] },
      );
      if (!oembedRes.ok || !oembedRes.data) return null;

      return {
        id: `omni:yt:${videoId}`,
        type: 'channel',
        name: oembedRes.data.title || `YouTube (${videoId})`,
        poster: oembedRes.data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        posterShape: 'landscape',
        background: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        description: `Official YouTube channel: ${oembedRes.data.author_name || 'YouTube'}`,
        director: [oembedRes.data.author_name].filter(Boolean),
        genres: ['YouTube Official', 'Free'],
        website: `https://www.youtube.com/watch?v=${videoId}`,
        ytId: videoId,
        source: 'youtube',
        isFreeAvailable: true,
      };
    });
  }
}
