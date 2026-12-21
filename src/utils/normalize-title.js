/**
 * Multi-language title normalization & similarity utilities.
 * Supports Vietnamese diacritic folding (đ/Đ + NFD marks), English, CJK (JP/KR/ZH),
 * Romanized titles, and season/episode extraction from natural search queries.
 */

const STOP_DECORATIONS =
  /\b(full\s*movie|full\s*hd|vietsub|thuyet\s*minh|long\s*tieng|engsub|official|trailer|4k|2160p|1080p|720p|480p|bluray|webrip|web-dl|hdrip)\b/gi;

/**
 * Removes Vietnamese diacritics and normalizes đ/Đ -> d.
 */
export function foldVietnamese(text) {
  if (!text) return '';
  return String(text)
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Detects dominant script/language hints in a query string.
 */
export function detectQueryHints(rawQuery) {
  const q = String(rawQuery || '').trim();
  const hasJapanese = /[\u3040-\u30ff]/.test(q);
  const hasKorean = /[\uac00-\ud7af\u1100-\u11ff]/.test(q);
  const hasHan = /[\u4e00-\u9fff]/.test(q);
  const hasVietnameseDiacritics = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(q);

  return {
    hasJapanese,
    hasKorean,
    hasChinese: hasHan && !hasJapanese,
    hasCjk: hasJapanese || hasKorean || hasHan,
    hasVietnameseDiacritics,
    likelyAnime: hasJapanese || /\b(anime|donghua|ova|ona|ep\s*\d+|tap\s*\d+)\b/i.test(q),
  };
}

/**
 * Extracts optional year, season, and episode tokens from a search query.
 * Example: "Attack on Titan S2 E5" -> { cleanQuery: "Attack on Titan", season: 2, episode: 5 }
 */
export function parseSearchQuery(rawQuery) {
  const original = String(rawQuery || '').trim();
  let working = original;
  let season = null;
  let episode = null;
  let year = null;

  // S01E02 or S1 E2
  const seMatch = working.match(/\b[sS](\d{1,2})\s*[eE](\d{1,3})\b/);
  if (seMatch) {
    season = Number.parseInt(seMatch[1], 10);
    episode = Number.parseInt(seMatch[2], 10);
    working = working.replace(seMatch[0], ' ');
  } else {
    // Vietnamese "tập 12" / "mùa 2" or "season 2" / "episode 12"
    const sMatch = working.match(/\b(?:season|mua|mùa|phan|phần)\s*(\d{1,2})\b/i);
    if (sMatch) {
      season = Number.parseInt(sMatch[1], 10);
      working = working.replace(sMatch[0], ' ');
    }
    const eMatch = working.match(/\b(?:episode|ep|tap|tập)\s*(\d{1,4})\b/i);
    if (eMatch) {
      episode = Number.parseInt(eMatch[1], 10);
      working = working.replace(eMatch[0], ' ');
    }
  }

  // Trailing or parenthesized 4-digit year (1900..2035)
  const yearMatch = working.match(/(?:\(|\b)(19\d{2}|20[0-3]\d)(?:\)|\b)/);
  if (yearMatch) {
    const candidate = working.replace(yearMatch[0], ' ').trim();
    // Keep year if title isn't purely a year like "1917" or "2012"
    if (candidate.length >= 2) {
      year = Number.parseInt(yearMatch[1], 10);
      working = candidate;
    }
  }

  const cleanQuery = working.replace(/\s+/g, ' ').trim() || original;
  return {
    original,
    cleanQuery,
    normalized: normalizeTitle(cleanQuery),
    year,
    season,
    episode,
    hints: detectQueryHints(original),
  };
}

/**
 * Produces a canonical comparison key for deduplication and fuzzy matching.
 * Preserves CJK characters while folding Latin/Vietnamese diacritics.
 */
export function normalizeTitle(title) {
  if (!title) return '';
  return foldVietnamese(String(title))
    .replace(STOP_DECORATIONS, ' ')
    .toLowerCase()
    .replace(/['’`":.,!?()[\]{}\-_/\\|&+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes token-based Jaccard + prefix/containment similarity in [0, 1].
 */
export function titleSimilarity(a, b) {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
    return Number((0.72 + 0.25 * ratio).toFixed(3));
  }

  const tokensA = new Set(na.split(' ').filter(Boolean));
  const tokensB = new Set(nb.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return Number((intersection / union).toFixed(3));
}

export function extractYear(value) {
  if (!value) return null;
  const match = String(value).match(/(18\d{2}|19\d{2}|20[0-3]\d)/);
  return match ? Number.parseInt(match[1], 10) : null;
}
