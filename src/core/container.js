/**
 * Dependency Container & Provider Registry for Nuvio Omniverse.
 * Instantiates all independent modular providers and domain services cleanly.
 */

import { WatchAvailabilityProvider } from '../providers/availability/watch-providers.js';
import { AniListProvider } from '../providers/metadata/anilist-provider.js';
import { CinemetaProvider } from '../providers/metadata/cinemeta-provider.js';
import { JikanProvider } from '../providers/metadata/jikan-provider.js';
import { TmdbProvider } from '../providers/metadata/tmdb-provider.js';
import { TVmazeProvider } from '../providers/metadata/tvmaze-provider.js';
import { InternetArchiveProvider } from '../providers/streaming/internet-archive-provider.js';
import { YouTubeProvider } from '../providers/streaming/youtube-provider.js';
import { OpenSubtitlesRestProvider } from '../providers/subtitles/opensubtitles-rest-provider.js';
import { OpenSubtitlesV3Provider } from '../providers/subtitles/opensubtitles-v3-provider.js';
import { CatalogService } from '../services/catalog-service.js';
import { MovieService } from '../services/movie-service.js';
import { RecommendationService } from '../services/recommendation-service.js';
import { SearchService } from '../services/search-service.js';
import { StreamService } from '../services/stream-service.js';
import { SubtitleService } from '../services/subtitle-service.js';

export function buildOmniverseContainer({ appConfig, http, cache, healthMonitor, logger }) {
  const deps = { appConfig, http, cache, healthMonitor, logger };

  const tmdb = new TmdbProvider(deps);
  const anilist = new AniListProvider(deps);
  const tvmaze = new TVmazeProvider(deps);
  const cinemeta = new CinemetaProvider(deps);
  const jikan = new JikanProvider(deps);
  const internetArchive = new InternetArchiveProvider(deps);
  const youtube = new YouTubeProvider(deps);
  const watchAvailability = new WatchAvailabilityProvider({ ...deps, tmdbProvider: tmdb });
  const opensubtitlesV3 = new OpenSubtitlesV3Provider(deps);
  const opensubtitlesRest = new OpenSubtitlesRestProvider(deps);

  const providers = {
    tmdb,
    anilist,
    tvmaze,
    cinemeta,
    jikan,
    internetArchive,
    youtube,
    watchAvailability,
    opensubtitlesV3,
    opensubtitlesRest,
  };

  const searchService = new SearchService(providers, { logger });
  const movieService = new MovieService(providers, { logger });
  const streamService = new StreamService(providers, movieService, { logger });
  const subtitleService = new SubtitleService(providers, { http, cache, appConfig, logger });
  const catalogService = new CatalogService(providers, searchService, { logger });
  const recommendationService = new RecommendationService(providers, searchService, catalogService, {
    http,
    appConfig,
    logger,
  });

  const addonHandlers = {
    catalog: ({ type, id, extra, config }) => catalogService.getCatalog({ type, id, extra, config }),
    meta: async ({ type, id, config }) => {
      const res = await movieService.getMeta(type, id, config);
      return { meta: res.meta };
    },
    stream: async ({ type, id, config }) => {
      const res = await streamService.getStreams(type, id, config, { verifyHead: true });
      return { streams: res.streams };
    },
    subtitles: ({ type, id, extra, config }) =>
      subtitleService.findSubtitles({ type, id, extra, effectiveConfig: config }),
  };

  return {
    providers,
    services: {
      searchService,
      movieService,
      streamService,
      subtitleService,
      catalogService,
      recommendationService,
    },
    addonHandlers,
  };
}
