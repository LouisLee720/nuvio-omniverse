/**
 * Dynamic Nuvio / Stremio Addon Protocol Manifest Builder.
 * Strictly conforms to the Stremio Addon Protocol verified in NuvioMedia/NuvioMobile.
 */

export const MOVIE_GENRES = Object.freeze([
  'Free Public Domain',
  'Vietnamese',
  'Korean',
  'Chinese',
  'Japanese',
  'Thai',
  'Taiwanese & HK',
  'Hollywood',
  'European',
  'Indian',
  'Action',
  'Comedy',
  'Drama',
  'Sci-Fi',
  'Thriller',
  'Horror',
  'Romance',
  'Documentary',
  'Classic',
  'Indie',
]);

export const SERIES_GENRES = Object.freeze([
  'K-Drama',
  'C-Drama',
  'J-Drama',
  'Thai-Drama',
  'V-Drama',
  'US & European',
  'Sitcom',
  'Miniseries',
  'Crime',
  'Sci-Fi & Fantasy',
  'Documentary',
  'Reality & Variety',
]);

export const ANIME_GENRES = Object.freeze([
  'Seasonal Now',
  'Donghua',
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Animation',
]);

export const YOUTUBE_GENRES = Object.freeze([
  'Official Anime (VN/SEA)',
  'Free Official Movies',
  'Documentaries',
  'Animation & Shorts',
  'Educational & Science',
  'Vietnamese Official',
  'Trailers',
]);

export function buildManifest(appConfig, effectiveConfig) {
  const region = effectiveConfig?.region || appConfig.defaults.region;
  const freeOnly = effectiveConfig?.freeOnly ?? appConfig.defaults.freeOnly;

  const baseUrl = appConfig.baseUrl;

  return {
    id: appConfig.addonId,
    version: appConfig.appVersion,
    name: region ? `${appConfig.appName} (${region})` : appConfig.appName,
    description:
      'Free-first, legal, multi-source international entertainment discovery, verified streams, official YouTube & smart Vietnamese/multi-language subtitles for Nuvio. ONE ADDON. ONE WORLD. ENDLESS ENTERTAINMENT.',
    logo: `${baseUrl}/assets/logo.svg`,
    types: ['movie', 'series', 'channel', 'other'],
    idPrefixes: ['tt', 'omni:'],
    resources: [
      'catalog',
      {
        name: 'meta',
        types: ['movie', 'series', 'channel', 'other'],
        idPrefixes: ['tt', 'omni:'],
      },
      {
        name: 'stream',
        types: ['movie', 'series', 'channel', 'other'],
        idPrefixes: ['tt', 'omni:'],
      },
      {
        name: 'subtitles',
        types: ['movie', 'series', 'other'],
        idPrefixes: ['tt', 'omni:'],
      },
    ],
    catalogs: [
      {
        type: 'movie',
        id: 'omni-free-movies',
        name: 'Omniverse • Free Legal Movies',
        extra: [
          { name: 'genre', options: ['All Free', 'Classic Cinema', 'Sci-Fi & Horror', 'Documentary', 'Short Films', 'Animation'] },
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'movie',
        id: 'omni-global-movies',
        name: freeOnly ? 'Omniverse • Global Movies (Free-First)' : 'Omniverse • Global Movies',
        extra: [
          { name: 'genre', options: [...MOVIE_GENRES] },
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'series',
        id: 'omni-global-series',
        name: 'Omniverse • Global & Asian Series',
        extra: [
          { name: 'genre', options: [...SERIES_GENRES] },
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'series',
        id: 'omni-anime',
        name: 'Omniverse • Anime & Donghua',
        extra: [
          { name: 'genre', options: [...ANIME_GENRES] },
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'movie',
        id: 'omni-anime-movies',
        name: 'Omniverse • Anime & Animated Films',
        extra: [
          { name: 'genre', options: ['Anime Movie', '3D Animation', 'International Animation', 'Classic Cartoons'] },
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'channel',
        id: 'omni-youtube',
        name: 'Omniverse • YouTube Official',
        extra: [
          { name: 'genre', options: [...YOUTUBE_GENRES] },
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'movie',
        id: 'omni-documentaries',
        name: 'Omniverse • Documentaries & Science',
        extra: [
          { name: 'skip' },
          { name: 'search' },
        ],
      },
      {
        type: 'movie',
        id: 'omni-search-movies',
        name: 'Omniverse • Universal Movie Search',
        extra: [
          { name: 'search', isRequired: true },
          { name: 'skip' },
        ],
      },
      {
        type: 'series',
        id: 'omni-search-series',
        name: 'Omniverse • Universal Series & Anime Search',
        extra: [
          { name: 'search', isRequired: true },
          { name: 'skip' },
        ],
      },
    ],
    behaviorHints: {
      adult: false,
      p2p: false,
      configurable: true,
      configurationRequired: false,
    },
  };
}
