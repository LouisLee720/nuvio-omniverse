/**
 * Verified Video Quality, Container, Codec & Network-Adaptive Selector.
 * STRICT RULE: Never fabricates 1080p or 4K labels without verified metadata or file height.
 */

export const QUALITY_RANK = Object.freeze({
  '4K UHD': 5,
  '1440p': 4,
  '1080p': 3,
  '720p': 2,
  '480p': 1,
  '360p': 0,
  'Adaptive': 2.5,
  'Unverified': -1,
});

/**
 * Classifies verified video resolution from real height/width metadata.
 * Never guesses 1080p/4K when dimensions are missing.
 */
export function classifyVerifiedResolution({ height, width, definition } = {}) {
  const h = Number.parseInt(String(height || ''), 10);
  const w = Number.parseInt(String(width || ''), 10);

  if (Number.isFinite(h) && h > 0) {
    if (h >= 2100 || (Number.isFinite(w) && w >= 3800)) return { label: '4K UHD', height: h, verified: true };
    if (h >= 1400) return { label: '1440p', height: h, verified: true };
    if (h >= 1000 || (Number.isFinite(w) && w >= 1900)) return { label: '1080p', height: h, verified: true };
    if (h >= 700 || (Number.isFinite(w) && w >= 1260)) return { label: '720p', height: h, verified: true };
    if (h >= 460) return { label: '480p', height: h, verified: true };
    return { label: '360p', height: h, verified: true };
  }

  // YouTube Data API v3 returns contentDetails.definition = "hd" (720p+) or "sd"
  if (definition === 'hd') return { label: '720p+ HD (Adaptive)', height: 720, verified: true };
  if (definition === 'sd') return { label: '480p SD', height: 480, verified: true };

  return { label: 'Unverified', height: null, verified: false };
}

/**
 * Detects stream container/format & Nuvio player compatibility from URL / Content-Type.
 */
export function detectStreamFormat(url = '', contentType = '') {
  const lowerUrl = String(url).toLowerCase().split('?')[0];
  const lowerCt = String(contentType).toLowerCase();

  if (lowerUrl.endsWith('.m3u8') || lowerCt.includes('mpegurl')) {
    return { container: 'HLS', mime: 'application/vnd.apple.mpegurl', adaptive: true, nuvioCompatible: true };
  }
  if (lowerUrl.endsWith('.mpd') || lowerCt.includes('dash+xml')) {
    return { container: 'DASH', mime: 'application/dash+xml', adaptive: true, nuvioCompatible: true };
  }
  if (lowerUrl.endsWith('.mp4') || lowerUrl.endsWith('.m4v') || lowerCt.includes('video/mp4')) {
    return { container: 'MP4', mime: 'video/mp4', adaptive: false, nuvioCompatible: true };
  }
  if (lowerUrl.endsWith('.webm') || lowerCt.includes('video/webm')) {
    return { container: 'WebM', mime: 'video/webm', adaptive: false, nuvioCompatible: true };
  }
  if (lowerUrl.endsWith('.mkv') || lowerCt.includes('matroska')) {
    return { container: 'MKV', mime: 'video/x-matroska', adaptive: false, nuvioCompatible: true };
  }
  if (lowerUrl.endsWith('.ogv') || lowerCt.includes('video/ogg')) {
    return { container: 'OGV', mime: 'video/ogg', adaptive: false, nuvioCompatible: false };
  }
  return { container: 'Unknown', mime: lowerCt || 'application/octet-stream', adaptive: false, nuvioCompatible: false };
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

/**
 * Ranks stream candidates prioritizing:
 * 1. Free & verified direct/native playable streams
 * 2. Quality preference (auto = highest verified; low-bandwidth = 480p/720p)
 * 3. MP4/HLS compatibility and subtitle availability
 */
export function scoreStreamCandidate(stream, { preferredQuality = 'auto', freeFirst = true } = {}) {
  let score = 0;
  const meta = stream._meta || {};

  if (freeFirst && meta.isFree) score += 100;
  if (meta.verified) score += 40;
  if (stream.url) score += 30;
  else if (stream.ytId) score += 25;
  else if (stream.externalUrl) score -= 50; // Redirect-only links rank after direct streams

  if (meta.adaptive) score += 10;
  if (Array.isArray(stream.subtitles) && stream.subtitles.length > 0) score += 12;

  const qRank = QUALITY_RANK[meta.qualityLabel] ?? (meta.height >= 1080 ? 3 : meta.height >= 720 ? 2 : 0);
  if (preferredQuality === 'low-bandwidth') {
    score += meta.height && meta.height <= 720 ? 20 : 5;
  } else {
    score += qRank * 10;
  }

  return score;
}
