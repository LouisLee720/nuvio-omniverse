/**
 * OpenSubtitles v3 Public Stremio Subtitle Provider (Keyless, Free).
 * Verified fast (~80ms) and compatible with Nuvio's native subtitle system.
 */

import { BaseProvider } from '../base-provider.js';

const OS_V3_BASE = 'https://opensubtitles-v3.strem.io';

export class OpenSubtitlesV3Provider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'opensubtitles-v3',
        name: 'OpenSubtitles v3 (Public)',
        category: 'subtitles',
        contentTypes: ['movie', 'series'],
        regions: ['GLOBAL'],
        languages: ['vie', 'eng', 'jpn', 'kor', 'zho', 'multi'],
        subtitleSupport: true,
        requiresApiKey: false,
      },
      deps,
    );
  }

  async search({ type, id, extra = {} }) {
    if (!id || !id.startsWith('tt')) return [];
    const safeType = type === 'series' ? 'series' : 'movie';
    const extraParts = [];
    if (extra.videoHash) extraParts.push(`videoHash=${encodeURIComponent(extra.videoHash)}`);
    if (extra.videoSize) extraParts.push(`videoSize=${encodeURIComponent(extra.videoSize)}`);
    if (extra.filename) extraParts.push(`filename=${encodeURIComponent(extra.filename)}`);

    const suffix = extraParts.length ? `/${extraParts.join('&')}.json` : '.json';
    const cacheKey = `osv3:${safeType}:${id}:${suffix}`;

    return this.cache.getOrSet(cacheKey, 600_000, async () => {
      const result = await this.runProtected(async () => {
        const url = `${OS_V3_BASE}/subtitles/${safeType}/${encodeURIComponent(id)}${suffix}`;
        const res = await this.http.getJson(url, {
          allowedHosts: ['opensubtitles-v3.strem.io'],
          timeoutMs: 7000,
        });
        if (!res.ok || !Array.isArray(res.data?.subtitles)) {
          throw new Error(`OpenSubtitles v3 HTTP ${res.status}`);
        }
        return res.data.subtitles.map((s, idx) => ({
          id: s.id || `osv3-${id}-${idx}`,
          url: s.url,
          lang: String(s.lang || 'und').toLowerCase(),
          label: s.label || `OpenSubtitles • ${String(s.lang || 'und').toUpperCase()}`,
          source: 'opensubtitles-v3',
          matchScore: extra.videoHash ? 80 : 60,
        }));
      });
      return result.ok ? result.value : [];
    });
  }
}
