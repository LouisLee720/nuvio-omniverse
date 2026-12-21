/**
 * OpenSubtitles REST API v1 Provider (Optional Free BYOK OPENSUBTITLES_API_KEY).
 * Supports IMDb/TMDB ID, season/episode, Vietnamese/English/CJK prioritization,
 * release/filename matching, and direct download link resolution for proxy processing.
 */

import { BaseProvider } from '../base-provider.js';

const OS_API_BASE = 'https://api.opensubtitles.com/api/v1';

const ISO2_TO_ISO3 = {
  vi: 'vie',
  en: 'eng',
  ja: 'jpn',
  ko: 'kor',
  zh: 'zho',
  'zh-cn': 'zho',
  'zh-tw': 'zho',
  fr: 'fre',
  es: 'spa',
  de: 'ger',
  th: 'tha',
};

const ISO3_TO_ISO2 = {
  vie: 'vi',
  eng: 'en',
  jpn: 'ja',
  kor: 'ko',
  zho: 'zh-cn',
};

export class OpenSubtitlesRestProvider extends BaseProvider {
  constructor(deps = {}) {
    const hasKey = Boolean(deps.appConfig?.keys?.opensubtitlesApiKey);
    super(
      {
        id: 'opensubtitles-rest',
        name: 'OpenSubtitles REST API v1',
        category: 'subtitles',
        contentTypes: ['movie', 'series'],
        regions: ['GLOBAL'],
        languages: ['vie', 'eng', 'jpn', 'kor', 'zho', 'multi'],
        subtitleSupport: true,
        requiresApiKey: true,
        configured: hasKey,
      },
      deps,
    );
    this.defaultKey = deps.appConfig?.keys?.opensubtitlesApiKey || '';
  }

  _getKey(effectiveConfig) {
    return effectiveConfig?.keys?.opensubtitlesApiKey || this.defaultKey || '';
  }

  async search({ id, extra = {}, preferredLangs = ['vie', 'eng'], effectiveConfig = null, baseUrl = '' }) {
    const apiKey = this._getKey(effectiveConfig);
    if (!apiKey || !id?.startsWith('tt')) return [];

    this.healthMonitor?.setConfigured(this.id, true);

    const parts = id.split(':');
    const imdbNumeric = parts[0].replace(/^tt/, '');
    const season = parts[1] ? Number.parseInt(parts[1], 10) : null;
    const episode = parts[2] ? Number.parseInt(parts[2], 10) : null;
    const langCodes = [...new Set([...preferredLangs.map((l) => ISO3_TO_ISO2[l] || l), 'vi', 'en'])].join(',');

    const cacheKey = `osrest:search:${imdbNumeric}:${season || ''}:${episode || ''}:${langCodes}`;
    return this.cache.getOrSet(cacheKey, 900_000, async () => {
      const result = await this.runProtected(async () => {
        const url = new URL(`${OS_API_BASE}/subtitles`);
        url.searchParams.set('imdb_id', imdbNumeric);
        url.searchParams.set('languages', langCodes);
        if (season) url.searchParams.set('season_number', String(season));
        if (episode) url.searchParams.set('episode_number', String(episode));
        if (extra.videoHash) url.searchParams.set('moviehash', extra.videoHash);
        url.searchParams.set('order_by', 'download_count');

        const res = await this.http.getJson(url.toString(), {
          allowedHosts: ['api.opensubtitles.com'],
          headers: { 'Api-Key': apiKey },
        });
        if (!res.ok || !Array.isArray(res.data?.data)) {
          throw new Error(`OpenSubtitles REST HTTP ${res.status}`);
        }

        const targetFn = String(extra.filename || '').toLowerCase();
        return res.data.data
          .map((entry) => {
            const attr = entry.attributes || {};
            const fileId = attr.files?.[0]?.file_id;
            if (!fileId) return null;
            const rawLang = String(attr.language || 'en').toLowerCase();
            const lang3 = ISO2_TO_ISO3[rawLang] || rawLang;
            const release = attr.release || attr.files?.[0]?.file_name || 'OpenSubtitles';
            const hashMatch = Boolean(attr.moviehash_match);
            const fnMatch = targetFn && release.toLowerCase().includes(targetFn.slice(0, 18));

            return {
              id: `osrest-${fileId}`,
              fileId,
              url: `${baseUrl}/api/subtitles/opensubtitles/${fileId}.vtt`,
              lang: lang3,
              label: `${lang3.toUpperCase()} • ${release}${hashMatch ? ' [Exact Hash]' : ''}`,
              release,
              source: 'opensubtitles-rest',
              matchScore: (hashMatch ? 100 : 70) + (fnMatch ? 20 : 0) + (attr.from_trusted ? 10 : 0),
            };
          })
          .filter(Boolean)
          .slice(0, 15);
      });
      return result.ok ? result.value : [];
    });
  }

  async resolveDownloadLink(fileId, effectiveConfig = null) {
    const apiKey = this._getKey(effectiveConfig);
    if (!apiKey || !fileId) return null;
    const cacheKey = `osrest:dl:${fileId}`;
    return this.cache.getOrSet(cacheKey, 3_600_000, async () => {
      const res = await this.http.postJson(
        `${OS_API_BASE}/download`,
        { file_id: Number(fileId) },
        {
          allowedHosts: ['api.opensubtitles.com'],
          headers: { 'Api-Key': apiKey },
        },
      );
      if (!res.ok || !res.data?.link) return null;
      return res.data.link;
    });
  }
}
