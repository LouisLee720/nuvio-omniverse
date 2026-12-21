/**
 * Cross-provider metadata deduplication and relevance ranking engine.
 * Merges duplicate movies/series/anime across TMDB, AniList, TVmaze, Cinemeta, and Internet Archive
 * while distinguishing same-name titles from different release years or types.
 */

import { extractYear, normalizeTitle, titleSimilarity } from './normalize-title.js';

const SOURCE_PRIORITY = {
  tmdb: 5,
  anilist: 4,
  tvmaze: 3,
  cinemeta: 3,
  jikan: 2,
  'internet-archive': 2,
  youtube: 1,
};

function canonicalIdPriority(id) {
  if (!id) return 0;
  if (id.startsWith('tt')) return 10; // IMDb ID gives best cross-addon compatibility in Nuvio
  if (id.startsWith('omni:tmdb:')) return 8;
  if (id.startsWith('omni:al:')) return 7;
  if (id.startsWith('omni:tvm:')) return 6;
  if (id.startsWith('omni:ia:')) return 5;
  if (id.startsWith('omni:yt:')) return 4;
  return 1;
}

function mergeTwoItems(primary, secondary) {
  const bestId =
    canonicalIdPriority(primary.id) >= canonicalIdPriority(secondary.id) ? primary.id : secondary.id;

  const altTitles = new Set([
    ...(primary.alternativeTitles || []),
    ...(secondary.alternativeTitles || []),
    primary.name,
    secondary.name,
    primary.originalTitle,
    secondary.originalTitle,
  ].filter(Boolean));

  const genres = [...new Set([...(primary.genres || []), ...(secondary.genres || [])])];
  const sources = [...new Set([...(primary.sources || [primary.source]), ...(secondary.sources || [secondary.source])].filter(Boolean))];
  const externalIds = {
    ...(secondary.externalIds || {}),
    ...(primary.externalIds || {}),
  };

  return {
    ...secondary,
    ...primary,
    id: bestId,
    name: primary.name || secondary.name,
    originalTitle: primary.originalTitle || secondary.originalTitle || null,
    alternativeTitles: [...altTitles],
    poster: primary.poster || secondary.poster || null,
    background: primary.background || secondary.background || null,
    description:
      (primary.description && primary.description.length >= (secondary.description?.length || 0))
        ? primary.description
        : secondary.description || primary.description || '',
    releaseInfo: primary.releaseInfo || secondary.releaseInfo || null,
    year: primary.year || secondary.year || extractYear(primary.releaseInfo || secondary.releaseInfo),
    imdbRating: primary.imdbRating || secondary.imdbRating || null,
    country: primary.country || secondary.country || null,
    language: primary.language || secondary.language || null,
    genres,
    sources,
    externalIds,
    isFreeAvailable: Boolean(primary.isFreeAvailable || secondary.isFreeAvailable),
    freeBadge: primary.freeBadge || secondary.freeBadge || null,
    popularity: Math.max(primary.popularity || 0, secondary.popularity || 0),
  };
}

/**
 * Deduplicates normalized media items across multiple providers.
 */
export function deduplicateItems(items = []) {
  const merged = [];

  for (const raw of items) {
    if (!raw || !raw.id || !raw.name) continue;
    const item = {
      ...raw,
      year: raw.year || extractYear(raw.releaseInfo),
      sources: raw.sources || (raw.source ? [raw.source] : []),
    };

    const itemImdb = item.externalIds?.imdb || (item.id.startsWith('tt') ? item.id : null);
    const itemTmdb = item.externalIds?.tmdb || null;
    const itemNormTitle = normalizeTitle(item.name);

    let matchIndex = -1;
    for (let i = 0; i < merged.length; i += 1) {
      const existing = merged[i];
      if (existing.type !== item.type) continue;

      // 1. Exact ID / IMDb / TMDB match
      const existingImdb = existing.externalIds?.imdb || (existing.id.startsWith('tt') ? existing.id : null);
      if (existing.id === item.id || (itemImdb && existingImdb && itemImdb === existingImdb)) {
        matchIndex = i;
        break;
      }
      if (itemTmdb && existing.externalIds?.tmdb && String(itemTmdb) === String(existing.externalIds.tmdb)) {
        matchIndex = i;
        break;
      }

      // 2. Same normalized title (or alt title) + compatible year (within 1 year)
      // Explicitly avoids merging remakes from different years (e.g., Dune 1984 vs Dune 2021)
      const sameYear =
        item.year && existing.year
          ? Math.abs(item.year - existing.year) <= 1
          : !item.year && !existing.year;

      if (sameYear && itemNormTitle) {
        const existingTitles = [
          existing.name,
          existing.originalTitle,
          ...(existing.alternativeTitles || []),
        ].filter(Boolean);
        const isTitleMatch = existingTitles.some((t) => normalizeTitle(t) === itemNormTitle);
        if (isTitleMatch) {
          matchIndex = i;
          break;
        }
      }
    }

    if (matchIndex === -1) {
      merged.push(item);
    } else {
      const existing = merged[matchIndex];
      const existingPrio = SOURCE_PRIORITY[existing.source] || 0;
      const itemPrio = SOURCE_PRIORITY[item.source] || 0;
      merged[matchIndex] = itemPrio > existingPrio
        ? mergeTwoItems(item, existing)
        : mergeTwoItems(existing, item);
    }
  }

  return merged;
}

/**
 * Ranks deduplicated search results by query relevance, free availability boost,
 * year match, poster completeness, and popularity.
 */
export function rankSearchResults(items, parsedQuery, { freeFirst = true } = {}) {
  const queryNorm = parsedQuery?.normalized || '';
  const targetYear = parsedQuery?.year || null;

  return items
    .map((item) => {
      const candidateTitles = [
        item.name,
        item.originalTitle,
        ...(item.alternativeTitles || []),
      ].filter(Boolean);

      let bestSim = 0;
      for (const t of candidateTitles) {
        const sim = titleSimilarity(queryNorm, t);
        if (sim > bestSim) bestSim = sim;
      }

      let score = bestSim * 100;

      if (targetYear && item.year) {
        if (item.year === targetYear) score += 20;
        else if (Math.abs(item.year - targetYear) === 1) score += 8;
        else score -= 10;
      }

      if (freeFirst && item.isFreeAvailable) score += 14;
      if (item.poster) score += 5;
      if (item.id.startsWith('tt')) score += 4;
      if (item.imdbRating) score += Math.min(Number(item.imdbRating) || 0, 10) * 0.6;
      if (item.popularity) score += Math.min(Math.log10(item.popularity + 1) * 3, 12);

      return { ...item, _relevanceScore: Number(score.toFixed(2)) };
    })
    .sort((a, b) => b._relevanceScore - a._relevanceScore);
}
