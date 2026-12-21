/**
 * Where-to-Watch Availability Provider (TMDB Watch Providers powered by JustWatch).
 * Surfaces FREE, Free-with-Ads, Subscription (Netflix, Max, Disney+, Prime, Apple TV+,
 * VieON, FPT Play, TV360, Galaxy Play, Viki, Viu, iQIYI), Rent, and Buy availability
 * per country (default: VN) with honest geo-restriction flags.
 *
 * STRICT RULE: Never bypasses DRM or fabricates direct video streams for paid platforms.
 * Attribution: Streaming availability data provided by JustWatch via TMDB.
 */

import { BaseProvider } from '../base-provider.js';

const TMDB_LOGO_BASE = 'https://image.tmdb.org/t/p/w92';

// Verified regional availability facts (Dec 2026) so users in VN get honest notices
const GEO_RESTRICTED_IN_VN = new Set(['Tubi TV', 'Tubi', 'Pluto TV', 'Rakuten TV', 'The Roku Channel', 'Freevee', 'Peacock']);

function mapProviderEntry(entry, accessType, region) {
  const name = entry.provider_name || 'Official Platform';
  const geoWarning =
    region === 'VN' && GEO_RESTRICTED_IN_VN.has(name)
      ? 'May be geo-restricted in Vietnam'
      : null;

  return {
    providerId: entry.provider_id,
    name,
    logo: entry.logo_path ? `${TMDB_LOGO_BASE}${entry.logo_path}` : null,
    accessType, // 'free' | 'ads' | 'flatrate' | 'rent' | 'buy'
    isFree: accessType === 'free' || accessType === 'ads',
    region,
    geoWarning,
  };
}

export class WatchAvailabilityProvider extends BaseProvider {
  constructor(deps = {}) {
    super(
      {
        id: 'watch-availability',
        name: 'Where to Watch (TMDB / JustWatch)',
        category: 'availability',
        contentTypes: ['movie', 'series'],
        regions: ['VN', 'US', 'GB', 'JP', 'KR', 'SG', 'TH', 'GLOBAL'],
        languages: ['vi', 'en'],
        requiresApiKey: true,
        configured: Boolean(deps.appConfig?.keys?.tmdbApiKey || deps.appConfig?.keys?.tmdbReadAccessToken),
        playbackVerification: 'external_official_link',
      },
      deps,
    );
    this.tmdbProvider = deps.tmdbProvider;
  }

  /**
   * Formats raw TMDB watch/providers data for a region (with US fallback note if VN has none).
   */
  formatRegionAvailability(rawResults = {}, region = 'VN') {
    const upperRegion = String(region || 'VN').toUpperCase();
    const regionData = rawResults?.[upperRegion] || null;
    const usFallback = upperRegion !== 'VN' ? null : rawResults?.US || null;

    if (!regionData) {
      return {
        region: upperRegion,
        hasLocalData: false,
        justWatchLink: usFallback?.link || null,
        free: [],
        ads: [],
        flatrate: [],
        rent: [],
        buy: [],
        usReference: usFallback
          ? {
              free: (usFallback.free || []).map((p) => mapProviderEntry(p, 'free', 'US')),
              ads: (usFallback.ads || []).map((p) => mapProviderEntry(p, 'ads', 'US')),
              flatrate: (usFallback.flatrate || []).map((p) => mapProviderEntry(p, 'flatrate', 'US')),
              note: `Not listed in ${upperRegion}; US availability shown for reference only (geo-restrictions apply).`,
            }
          : null,
        attribution: 'Watch availability powered by JustWatch via TMDB',
      };
    }

    return {
      region: upperRegion,
      hasLocalData: true,
      justWatchLink: regionData.link || null,
      free: (regionData.free || []).map((p) => mapProviderEntry(p, 'free', upperRegion)),
      ads: (regionData.ads || []).map((p) => mapProviderEntry(p, 'ads', upperRegion)),
      flatrate: (regionData.flatrate || []).map((p) => mapProviderEntry(p, 'flatrate', upperRegion)),
      rent: (regionData.rent || []).map((p) => mapProviderEntry(p, 'rent', upperRegion)),
      buy: (regionData.buy || []).map((p) => mapProviderEntry(p, 'buy', upperRegion)),
      usReference: null,
      attribution: 'Watch availability powered by JustWatch via TMDB',
    };
  }

  async getAvailability({ type, tmdbId, imdbId, region = 'VN', effectiveConfig = null }) {
    if (!this.tmdbProvider) return null;
    let resolvedTmdbId = tmdbId;
    let resolvedType = type;

    if (!resolvedTmdbId && imdbId?.startsWith('tt')) {
      const found = await this.tmdbProvider.findByImdbId(imdbId, { effectiveConfig });
      if (found) {
        resolvedTmdbId = found.tmdbId;
        resolvedType = found.type;
      }
    }
    if (!resolvedTmdbId) return null;

    const raw = await this.tmdbProvider.getWatchProviders(resolvedType, resolvedTmdbId, effectiveConfig);
    if (!raw) return null;
    return this.formatRegionAvailability(raw, region);
  }

  /**
   * Converts legal Where-to-Watch data into optional Stremio/Nuvio externalUrl entries.
   * Only included in Nuvio stream responses when user explicitly opts in (includeExternalLinks: true)
   * to avoid NuvioMobile Issue #1466 on builds that pass externalUrl to the internal player.
   */
  toExternalStreams(availability) {
    if (!availability?.justWatchLink) return [];
    const streams = [];

    const freeAll = [...(availability.free || []), ...(availability.ads || [])];
    if (freeAll.length > 0) {
      streams.push({
        name: `🌐 Free Official (${availability.region})`,
        description: `Watch legally for FREE / Ad-supported on: ${freeAll.map((p) => p.name).join(', ')}\nOpens official JustWatch / TMDB watch page in browser.\n(${availability.attribution})`,
        externalUrl: availability.justWatchLink,
        _meta: { providerId: this.id, isFree: true, verified: true, qualityLabel: 'Official App' },
      });
    }

    if ((availability.flatrate || []).length > 0) {
      streams.push({
        name: `🌐 Subscription (${availability.region})`,
        description: `Available with subscription on: ${availability.flatrate.map((p) => p.name).join(', ')}\nOpens official JustWatch / TMDB watch page (no DRM bypass).\n(${availability.attribution})`,
        externalUrl: availability.justWatchLink,
        _meta: { providerId: this.id, isFree: false, verified: true, qualityLabel: 'Official App' },
      });
    }

    return streams;
  }
}
