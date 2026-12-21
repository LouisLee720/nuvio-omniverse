/**
 * Smart Source Selector & Fallback Streaming Service.
 *
 * Strictly adheres to Free-First & Legal-Only principles:
 * 1. Collects verified free direct streams (Internet Archive MP4/HLS) & official YouTube `ytId`.
 * 2. Verifies reachability and real file resolution — never invents 1080p/4K or dead URLs.
 * 3. Scores & ranks streams (free -> verified -> quality -> subtitles) with automatic fallback order.
 * 4. Optionally appends legal Where-to-Watch `externalUrl` links ONLY when enabled by config
 *    (safer default for NuvioMobile issue #1466).
 */

import { scoreStreamCandidate } from '../utils/quality.js';

function stripInternalMeta(stream) {
  const { _meta, ...publicStream } = stream;
  return Object.fromEntries(Object.entries(publicStream).filter(([, v]) => v !== undefined));
}

export class StreamService {
  constructor(providers, movieService, { logger } = {}) {
    this.providers = providers;
    this.movieService = movieService;
    this.logger = logger?.child({ service: 'stream' }) || null;
  }

  async getStreams(type, rawId, effectiveConfig = null, { verifyHead = true, preferredQuality = 'auto' } = {}) {
    const freeOnly = effectiveConfig?.freeOnly ?? true;
    const includeExternalLinks = effectiveConfig?.includeExternalLinks ?? false;
    const region = effectiveConfig?.region || 'VN';

    const candidates = [];

    // 1. Direct Internet Archive item
    if (rawId.startsWith('omni:ia:')) {
      const identifier = rawId.slice('omni:ia:'.length);
      const iaStreams = await this.providers.internetArchive.getStreamsForIdentifier(identifier, { verifyHead });
      candidates.push(...iaStreams);
    }

    // 2. Direct YouTube Official item
    else if (rawId.startsWith('omni:yt:')) {
      const videoId = rawId.slice('omni:yt:'.length);
      const ytMeta = await this.providers.youtube.getMetaByVideoId(videoId, { effectiveConfig });
      const stream = this.providers.youtube.buildStreamForVideoId(videoId, {
        title: ytMeta?.name || '',
        channelName: ytMeta?.director?.[0] || 'YouTube Official',
      });
      if (stream) candidates.push(stream);
    }

    // 3. IMDb / TMDB / AniList / TVmaze item -> cross-match against legal free sources + trailers + Where-to-Watch
    else {
      const resolved = await this.movieService.getMeta(type, rawId, effectiveConfig);
      const item = resolved.raw;

      if (item) {
        const lookupTasks = [];

        // A. Check Internet Archive for public-domain movie matches
        if (item.type === 'movie') {
          lookupTasks.push(
            this.providers.internetArchive
              .findMatchingStreamsByTitle(item.name, item.year, { verifyHead })
              .catch(() => []),
          );
        }

        // B. Check YouTube official channels (e.g. Muse VN / Ani-One VN for anime, or official trailers)
        lookupTasks.push(
          this.providers.youtube
            .search(item.name, { effectiveConfig, region, limit: 3 })
            .then((ytMatches) =>
              ytMatches
                .map((m) =>
                  this.providers.youtube.buildStreamForVideoId(m.ytId, {
                    title: m.name,
                    channelName: m.channelName || 'YouTube Official',
                    qualityLabel: m.verifiedQuality || 'Adaptive (YouTube)',
                    hasCaptions: Boolean(m.hasCaptions),
                  }),
                )
                .filter(Boolean),
            )
            .catch(() => []),
        );

        const foundGroups = await Promise.all(lookupTasks);
        candidates.push(...foundGroups.flat());

        // C. Attach official YouTube trailer if present in metadata (always clearly labeled as Trailer!)
        const trailerId = item.trailerYtId || item.trailers?.[0]?.source;
        if (trailerId && /^[A-Za-z0-9_-]{11}$/.test(trailerId)) {
          const alreadyHas = candidates.some((c) => c.ytId === trailerId);
          if (!alreadyHas) {
            const trailerStream = this.providers.youtube.buildStreamForVideoId(trailerId, {
              title: `${item.name} — Official Trailer`,
              channelName: 'Official Trailer',
              qualityLabel: 'Trailer (YouTube)',
            });
            if (trailerStream) {
              trailerStream._meta.qualityLabel = '480p'; // Rank full movies above trailers
              candidates.push(trailerStream);
            }
          }
        }

        // D. Optional Where-to-Watch legal platform redirects (opt-in for NuvioMobile #1466 safety)
        if (includeExternalLinks && resolved.availability) {
          const extStreams = this.providers.watchAvailability.toExternalStreams(resolved.availability);
          const filteredExt = freeOnly ? extStreams.filter((s) => s._meta?.isFree) : extStreams;
          candidates.push(...filteredExt);
        }
      }
    }

    // Score & rank for Smart Source Selection + automatic fallback ordering
    const ranked = candidates
      .sort(
        (a, b) =>
          scoreStreamCandidate(b, { preferredQuality, freeFirst: true }) -
          scoreStreamCandidate(a, { preferredQuality, freeFirst: true }),
      );

    return {
      streams: ranked.map(stripInternalMeta),
      detailed: ranked,
    };
  }
}
