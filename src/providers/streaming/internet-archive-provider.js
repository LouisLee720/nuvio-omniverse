/**
 * Internet Archive Free Legal Streaming Provider (Keyless, Global incl. Vietnam).
 * Discovers genuinely free public-domain & openly licensed feature films, documentaries,
 * classic animation, and short films via archive.org JSON APIs, inspects real video file
 * metadata for verified resolution/size/subtitles, and verifies direct stream URLs via HEAD.
 */

import { BaseProvider } from '../base-provider.js';
import { extractYear, normalizeTitle, titleSimilarity } from '../../utils/normalize-title.js';
import { classifyVerifiedResolution, detectStreamFormat, formatBytes } from '../../utils/quality.js';

const ARCHIVE_SEARCH_URL = 'https://archive.org/advancedsearch.php';
const ARCHIVE_METADATA_URL = 'https://archive.org/metadata';
const ARCHIVE_DOWNLOAD_URL = 'https://archive.org/download';
const ARCHIVE_IMG_URL = 'https://archive.org/services/img';

const MP4_GUARD = 'mediatype:movies AND format:MPEG4 AND NOT subject:erotica AND NOT subject:adult';

const GENRE_COLLECTION_QUERIES = {
  'All Free': `${MP4_GUARD} AND (collection:feature_films OR collection:SciFi_Horror OR collection:classic_cartoons OR collection:film_noir)`,
  'Classic Cinema': `${MP4_GUARD} AND (collection:feature_films OR collection:film_noir)`,
  'Sci-Fi & Horror': `${MP4_GUARD} AND collection:SciFi_Horror`,
  Documentary: `${MP4_GUARD} AND (subject:documentary OR collection:prelinger OR collection:nasa)`,
  'Short Films': `${MP4_GUARD} AND (collection:short_films OR subject:"short film")`,
  Animation: `${MP4_GUARD} AND (collection:classic_cartoons OR subject:animation)`,
  'Classic Cartoons': `${MP4_GUARD} AND collection:classic_cartoons`,
  'Free Public Domain': `${MP4_GUARD} AND collection:feature_films`,
};

function sanitizeLuceneTerm(text) {
  return String(text || '')
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapDocToItem(doc) {
  const id = doc.identifier;
  const year = extractYear(doc.year || doc.date);
  const subjects = Array.isArray(doc.subject)
    ? doc.subject.slice(0, 5)
    : typeof doc.subject === 'string'
      ? doc.subject.split(/[;,]/).map((s) => s.trim()).filter(Boolean).slice(0, 5)
      : ['Public Domain'];

  return {
    id: `omni:ia:${id}`,
    type: 'movie',
    name: Array.isArray(doc.title) ? doc.title[0] : doc.title || id,
    originalTitle: Array.isArray(doc.title) ? doc.title[0] : doc.title || id,
    alternativeTitles: [Array.isArray(doc.title) ? doc.title[0] : doc.title].filter(Boolean),
    poster: `${ARCHIVE_IMG_URL}/${encodeURIComponent(id)}`,
    background: `${ARCHIVE_IMG_URL}/${encodeURIComponent(id)}`,
    description: Array.isArray(doc.description)
      ? doc.description.join(' ').replace(/<[^>]+>/g, '').slice(0, 600)
      : String(doc.description || 'Public domain / openly licensed title from Internet Archive.').replace(/<[^>]+>/g, '').slice(0, 600),
    genres: subjects.length > 0 ? subjects : ['Public Domain'],
    releaseInfo: year ? String(year) : null,
    year,
    runtime: doc.runtime || null,
    country: 'INTL',
    language: Array.isArray(doc.language) ? doc.language[0] : doc.language || 'en',
    popularity: Number(doc.downloads) || 0,
    externalIds: { internetArchive: id },
    source: 'internet-archive',
    sources: ['internet-archive'],
    isFreeAvailable: true,
    freeBadge: 'FREE • Internet Archive',
  };
}

export class InternetArchiveProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'internet-archive',
        name: 'Internet Archive (Public Domain)',
        category: 'streaming',
        contentTypes: ['movie'],
        regions: ['GLOBAL', 'VN'],
        languages: ['en', 'multi'],
        maxVerifiedQuality: '1080p (per-file verified)',
        subtitleSupport: true,
        requiresApiKey: false,
        playbackVerification: 'head_and_metadata',
      },
      deps,
    );
  }

  async search(queryText, { limit = 15, page = 1, genre = null } = {}) {
    const clean = sanitizeLuceneTerm(queryText);
    if (!clean && !genre) return [];

    const baseQuery = genre && GENRE_COLLECTION_QUERIES[genre]
      ? GENRE_COLLECTION_QUERIES[genre]
      : 'mediatype:movies AND (collection:feature_films OR collection:SciFi_Horror OR collection:classic_cartoons OR collection:film_noir OR collection:opensource_movies)';

    const q = clean ? `(${baseQuery}) AND (title:(${clean}) OR subject:(${clean}))` : baseQuery;
    const cacheKey = `ia:search:${q}:${page}:${limit}`;

    return this.cache.getOrSet(
      cacheKey,
      900_000,
      async () => {
        const result = await this.runProtected(async () => {
          const url = new URL(ARCHIVE_SEARCH_URL);
          url.searchParams.set('q', q);
          ['identifier', 'title', 'description', 'year', 'date', 'downloads', 'subject', 'language', 'runtime'].forEach(
            (f) => url.searchParams.append('fl[]', f),
          );
          url.searchParams.set('sort[]', 'downloads desc');
          url.searchParams.set('rows', String(limit));
          url.searchParams.set('page', String(page));
          url.searchParams.set('output', 'json');

          const res = await this.http.getJson(url.toString(), {
            allowedHosts: ['archive.org'],
            timeoutMs: 10_000,
          });
          if (!res.ok || !Array.isArray(res.data?.response?.docs)) {
            throw new Error(`Internet Archive search HTTP ${res.status}`);
          }
          return res.data.response.docs.map(mapDocToItem);
        });
        return result.ok ? result.value : [];
      },
      { persist: true },
    );
  }

  async getCatalog({ genre = 'All Free', page = 1, limit = 20 } = {}) {
    return this.search('', { genre, page, limit });
  }

  async getMetadataRaw(identifier) {
    if (!identifier) return null;
    const cacheKey = `ia:metadata:${identifier}`;
    return this.cache.getOrSet(
      cacheKey,
      1_800_000,
      async () => {
        const result = await this.runProtected(async () => {
          const res = await this.http.getJson(`${ARCHIVE_METADATA_URL}/${encodeURIComponent(identifier)}`, {
            allowedHosts: ['archive.org'],
            timeoutMs: 10_000,
          });
          if (!res.ok || !res.data?.metadata) throw new Error(`Internet Archive metadata HTTP ${res.status}`);
          return res.data;
        });
        return result.ok ? result.value : null;
      },
      { persist: true },
    );
  }

  async getMetaById(identifier) {
    const raw = await this.getMetadataRaw(identifier);
    if (!raw?.metadata) return null;
    const m = raw.metadata;
    const item = mapDocToItem({ ...m, identifier });
    return {
      ...item,
      director: m.director ? (Array.isArray(m.director) ? m.director : [m.director]) : [],
      license: m.licenseurl || 'Public Domain / Open Archive',
      website: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    };
  }

  /**
   * Resolves verified direct MP4/HLS streams and sidecar subtitles for an Internet Archive identifier.
   */
  async getStreamsForIdentifier(identifier, { verifyHead = true } = {}) {
    const raw = await this.getMetadataRaw(identifier);
    if (!raw || !Array.isArray(raw.files)) return [];

    // Extract sidecar .srt / .vtt subtitles bundled in the Archive item
    const subtitles = raw.files
      .filter((f) => typeof f.name === 'string' && /\.(srt|vtt)$/i.test(f.name))
      .slice(0, 10)
      .map((f, idx) => {
        const langMatch = f.name.match(/[._-](vi|vie|en|eng|ja|jpn|ko|kor|zh|zho|fr|es)\.(srt|vtt)$/i);
        const langMap = { vi: 'vie', en: 'eng', ja: 'jpn', ko: 'kor', zh: 'zho', fr: 'fre', es: 'spa' };
        const rawCode = langMatch ? langMatch[1].toLowerCase() : 'eng';
        const lang = langMap[rawCode] || rawCode;
        return {
          id: `ia-sub-${identifier}-${idx}`,
          url: `${ARCHIVE_DOWNLOAD_URL}/${encodeURIComponent(identifier)}/${encodeURI(f.name)}`,
          lang,
          label: `Archive • ${f.name}`,
        };
      });

    // Pick playable video files (prefer H.264 / MPEG4 / HLS over OGV/WMV)
    const videoFiles = raw.files
      .filter((f) => {
        if (!f.name || typeof f.name !== 'string') return false;
        if (!/\.(mp4|m4v|m3u8|webm|mkv)$/i.test(f.name)) return false;
        if (/\.ia\.mp4$/i.test(f.name) && raw.files.some((other) => other.name === f.name.replace(/\.ia\.mp4$/i, '.mp4'))) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ha = Number.parseInt(a.height || '0', 10) || 0;
        const hb = Number.parseInt(b.height || '0', 10) || 0;
        if (hb !== ha) return hb - ha;
        return (Number(b.size) || 0) - (Number(a.size) || 0);
      })
      .slice(0, 4);

    const streams = [];
    for (const file of videoFiles) {
      const encodedName = file.name.split('/').map(encodeURIComponent).join('/');
      const streamUrl = `${ARCHIVE_DOWNLOAD_URL}/${encodeURIComponent(identifier)}/${encodedName}`;
      const format = detectStreamFormat(streamUrl);
      const resInfo = classifyVerifiedResolution({ height: file.height, width: file.width });
      const sizeBytes = Number.parseInt(String(file.size || '0'), 10) || null;

      let verified = false;
      if (verifyHead) {
        verified = await this._verifyStreamReachable(streamUrl);
        if (!verified) continue; // Never serve dead URLs
      }

      const sizeText = formatBytes(sizeBytes);
      const qualityTag = resInfo.verified ? resInfo.label : 'SD / Unverified';
      const titleName = Array.isArray(raw.metadata?.title) ? raw.metadata.title[0] : raw.metadata?.title || identifier;

      streams.push({
        name: `Internet Archive • ${qualityTag} ${format.container}`,
        description: [
          `✅ FREE & Legal Public Domain`,
          titleName,
          [qualityTag, format.container, sizeText, file.length ? `⏱ ${file.length}` : null].filter(Boolean).join(' • '),
          subtitles.length > 0 ? `💬 ${subtitles.length} sidecar subtitle(s)` : null,
        ].filter(Boolean).join('\n'),
        url: streamUrl,
        subtitles: subtitles.length > 0 ? subtitles : undefined,
        behaviorHints: {
          filename: file.name,
          videoSize: sizeBytes || undefined,
          notWebReady: format.container !== 'MP4',
          bingeGroup: `omni-ia-${qualityTag.replace(/\s+/g, '')}`,
        },
        _meta: {
          providerId: this.id,
          isFree: true,
          verified,
          qualityLabel: resInfo.label,
          height: resInfo.height,
          container: format.container,
          adaptive: format.adaptive,
          sizeBytes,
        },
      });
    }

    return streams;
  }

  async _verifyStreamReachable(url) {
    const cacheKey = `ia:head:${url}`;
    return this.cache.getOrSet(cacheKey, 1_800_000, async () => {
      try {
        const res = await this.http.head(url, {
          allowedHosts: ['archive.org', '*.archive.org'],
          timeoutMs: 6000,
          maxRetries: 1,
        });
        return res.status >= 200 && res.status < 400;
      } catch {
        return false;
      }
    });
  }

  /**
   * Attempts to match a movie title + year (e.g., from an IMDb tt... lookup) against
   * genuine public-domain feature films on Internet Archive.
   */
  async findMatchingStreamsByTitle(title, year = null, { verifyHead = true } = {}) {
    if (!title) return [];
    const candidates = await this.search(title, { limit: 6 });
    const normTarget = normalizeTitle(title);

    const best = candidates.find((c) => {
      const sim = titleSimilarity(normTarget, c.name);
      if (sim < 0.8) return false;
      if (year && c.year && Math.abs(year - c.year) > 2) return false;
      return true;
    });

    if (!best?.externalIds?.internetArchive) return [];
    return this.getStreamsForIdentifier(best.externalIds.internetArchive, { verifyHead });
  }

  async getSidecarSubtitles(identifier) {
    const raw = await this.getMetadataRaw(identifier);
    if (!raw || !Array.isArray(raw.files)) return [];
    return raw.files
      .filter((f) => typeof f.name === 'string' && /\.(srt|vtt)$/i.test(f.name))
      .map((f, idx) => ({
        id: `ia-sub-${identifier}-${idx}`,
        url: `${ARCHIVE_DOWNLOAD_URL}/${encodeURIComponent(identifier)}/${encodeURI(f.name)}`,
        lang: /\b(vi|vie)\b/i.test(f.name) ? 'vie' : 'eng',
        label: `Internet Archive • ${f.name}`,
        source: 'internet-archive',
      }));
  }
}
