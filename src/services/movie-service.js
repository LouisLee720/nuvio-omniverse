/**
 * Movie & Series Metadata Aggregator Service.
 * Resolves rich details for tt..., omni:ia:..., omni:yt:..., omni:al:...,
 * omni:tvm:..., and omni:tmdb:... IDs, enriching with multi-language metadata
 * and Where-to-Watch regional availability.
 */

export class MovieService {
  constructor(providers, { logger } = {}) {
    this.providers = providers;
    this.logger = logger?.child({ service: 'movie' }) || null;
  }

  /**
   * Formats an internal meta record into a clean Stremio/Nuvio Meta Detail object.
   */
  toStremioMeta(item, availability = null) {
    if (!item) return null;

    let description = item.description || '';
    if (availability) {
      const freeNames = [...(availability.free || []), ...(availability.ads || [])].map((p) => p.name);
      const subNames = (availability.flatrate || []).map((p) => p.name);
      const lines = [];
      if (freeNames.length > 0) lines.push(`✅ Free (${availability.region}): ${freeNames.join(', ')}`);
      if (subNames.length > 0) lines.push(`📺 Official Platforms (${availability.region}): ${subNames.join(', ')}`);
      if (lines.length > 0) {
        description = `${description}\n\n${lines.join('\n')}`.trim();
      }
    }

    const meta = {
      id: item.id,
      type: item.type,
      name: item.name,
      poster: item.poster || undefined,
      posterShape: item.posterShape || 'poster',
      background: item.background || item.poster || undefined,
      logo: item.logo || undefined,
      description,
      genres: item.genres?.length ? item.genres : undefined,
      releaseInfo: item.releaseInfo || (item.year ? String(item.year) : undefined),
      released: item.released || undefined,
      imdbRating: item.imdbRating || undefined,
      runtime: item.runtime || undefined,
      country: item.country || undefined,
      language: item.language || undefined,
      cast: item.cast?.length ? item.cast : undefined,
      director: item.director?.length ? item.director : undefined,
      trailers: item.trailers?.length ? item.trailers : undefined,
      website: item.website || undefined,
      videos: item.videos?.length ? item.videos : undefined,
    };

    // Strip undefined keys for compact JSON
    return Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined));
  }

  /**
   * Resolves rich metadata + optional Where-to-Watch availability for any supported ID.
   */
  async getMeta(type, rawId, effectiveConfig = null) {
    const language = effectiveConfig?.language || 'vi-VN';
    const region = effectiveConfig?.region || 'VN';

    // Strip episode suffix if present (e.g. tt0944947:1:1 -> tt0944947)
    const baseId = rawId.startsWith('omni:')
      ? rawId.split(':').slice(0, rawId.startsWith('omni:tmdb:') ? 4 : 3).join(':')
      : rawId.split(':')[0];

    let item = null;

    if (baseId.startsWith('omni:ia:')) {
      item = await this.providers.internetArchive.getMetaById(baseId.slice('omni:ia:'.length));
    } else if (baseId.startsWith('omni:yt:')) {
      item = await this.providers.youtube.getMetaByVideoId(baseId.slice('omni:yt:'.length), { effectiveConfig });
    } else if (baseId.startsWith('omni:al:')) {
      item = await this.providers.anilist.getMetaById(baseId.slice('omni:al:'.length));
    } else if (baseId.startsWith('omni:tvm:')) {
      item = await this.providers.tvmaze.getMetaByTvmazeId(baseId.slice('omni:tvm:'.length));
    } else if (baseId.startsWith('omni:tmdb:')) {
      const parts = baseId.split(':'); // omni:tmdb:<type>:<id>
      item = await this.providers.tmdb.getMetaByTmdbId(parts[2] || type, parts[3], { language, effectiveConfig });
    } else if (baseId.startsWith('tt')) {
      // Query Cinemeta + TMDB (if key configured) + TVmaze (for series) in parallel
      const [cinemetaItem, tmdbFound, tvmazeItem] = await Promise.all([
        this.providers.cinemeta.getMeta(type, baseId),
        this.providers.tmdb.findByImdbId(baseId, { language, effectiveConfig }),
        type === 'series' ? this.providers.tvmaze.getMetaByImdbId(baseId) : Promise.resolve(null),
      ]);

      let tmdbItem = null;
      if (tmdbFound?.tmdbId) {
        tmdbItem = await this.providers.tmdb.getMetaByTmdbId(tmdbFound.type, tmdbFound.tmdbId, {
          language,
          effectiveConfig,
        });
      }

      if (tmdbItem || cinemetaItem || tvmazeItem) {
        item = {
          ...(tvmazeItem || {}),
          ...(cinemetaItem || {}),
          ...(tmdbItem || {}),
          id: baseId,
          type: tmdbItem?.type || cinemetaItem?.type || tvmazeItem?.type || type,
          videos: cinemetaItem?.videos?.length ? cinemetaItem.videos : tvmazeItem?.videos || undefined,
          externalIds: {
            imdb: baseId,
            tmdb: tmdbItem?.externalIds?.tmdb || null,
            tvmaze: tvmazeItem?.externalIds?.tvmaze || null,
          },
        };
      }
    }

    if (!item) return { meta: null, raw: null, availability: null };

    // Resolve Where-to-Watch availability if TMDB data is available
    let availability = null;
    if (item.watchProvidersRaw) {
      availability = this.providers.watchAvailability.formatRegionAvailability(item.watchProvidersRaw, region);
    } else if (item.externalIds?.tmdb || item.externalIds?.imdb) {
      availability = await this.providers.watchAvailability.getAvailability({
        type: item.type,
        tmdbId: item.externalIds?.tmdb,
        imdbId: item.externalIds?.imdb,
        region,
        effectiveConfig,
      });
    }

    return {
      meta: this.toStremioMeta(item, availability),
      raw: item,
      availability,
    };
  }
}
