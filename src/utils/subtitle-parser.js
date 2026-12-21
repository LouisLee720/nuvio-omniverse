/**
 * Strict SRT & WebVTT Subtitle Parser, Encoding Repair (UTF-8 / UTF-16 / Windows-1258),
 * Delay Offset Shifter, Format Converter, and Timestamp Integrity Verifier.
 */

import iconv from 'iconv-lite';

/**
 * Decodes raw subtitle bytes cleanly into UTF-8 text.
 * Handles UTF-8 BOM, UTF-16 LE/BE, valid UTF-8, and legacy Windows-1258 (Vietnamese) / Windows-1252.
 */
export function decodeSubtitleBuffer(buf, preferredFallbackEncoding = 'win1258') {
  if (typeof buf === 'string') return buf.replace(/^\uFEFF/, '');
  if (!Buffer.isBuffer(buf) || buf.length === 0) return '';

  // UTF-8 BOM
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  // UTF-16 LE BOM
  if (buf[0] === 0xff && buf[1] === 0xfe) {
    return iconv.decode(buf, 'utf16-le').replace(/^\uFEFF/, '');
  }
  // UTF-16 BE BOM
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    return iconv.decode(buf, 'utf16-be').replace(/^\uFEFF/, '');
  }

  // Test strict UTF-8 validity (fatal: true throws on invalid byte sequences)
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return decoder.decode(buf);
  } catch {
    const enc = iconv.encodingExists(preferredFallbackEncoding) ? preferredFallbackEncoding : 'win1252';
    return iconv.decode(buf, enc);
  }
}

export function parseTimestampToMs(raw) {
  const clean = String(raw || '').trim().replace(',', '.');
  const m = clean.match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{1,3})$/);
  if (!m) return null;
  const h = Number.parseInt(m[1] || '0', 10);
  const min = Number.parseInt(m[2], 10);
  const sec = Number.parseInt(m[3], 10);
  const ms = Number.parseInt(m[4].padEnd(3, '0').slice(0, 3), 10);
  return ((h * 60 + min) * 60 + sec) * 1000 + ms;
}

export function formatMsToTimestamp(totalMs, sep = ',') {
  const clamped = Math.max(0, Math.round(totalMs));
  const h = Math.floor(clamped / 3600000);
  const min = Math.floor((clamped % 3600000) / 60000);
  const sec = Math.floor((clamped % 60000) / 1000);
  const ms = clamped % 1000;
  return (
    `${String(h).padStart(2, '0')}:` +
    `${String(min).padStart(2, '0')}:` +
    `${String(sec).padStart(2, '0')}${sep}` +
    `${String(ms).padStart(3, '0')}`
  );
}

/**
 * Parses SRT or WebVTT text into structured cue objects.
 */
export function parseSubtitles(rawText) {
  const normalized = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '');

  const blocks = normalized.split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;

    let timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const timeParts = lines[timeLineIdx].split('-->');
    if (timeParts.length < 2) continue;

    const startMs = parseTimestampToMs(timeParts[0].trim());
    const endRaw = timeParts[1].trim().split(/\s+/)[0]; // Strip VTT cue settings
    const endMs = parseTimestampToMs(endRaw);
    if (startMs === null || endMs === null) continue;

    const text = lines.slice(timeLineIdx + 1).join('\n').trim();
    if (!text) continue;

    cues.push({
      index: cues.length + 1,
      startMs,
      endMs: Math.max(endMs, startMs),
      text,
    });
  }

  return cues;
}

/**
 * Shifts all cue timestamps by offsetMs (positive = delay, negative = advance), clamped >= 0.
 */
export function shiftSubtitles(cues, offsetMs = 0) {
  const delta = Number.parseInt(String(offsetMs || 0), 10);
  if (!Number.isFinite(delta) || delta === 0) return cues;

  return cues.map((cue) => {
    const startMs = Math.max(0, cue.startMs + delta);
    const duration = Math.max(0, cue.endMs - cue.startMs);
    return {
      ...cue,
      startMs,
      endMs: Math.max(startMs, cue.endMs + delta, startMs + (cue.startMs + delta < 0 ? duration : 0)),
    };
  });
}

export function toSrt(cues) {
  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatMsToTimestamp(cue.startMs, ',')} --> ${formatMsToTimestamp(cue.endMs, ',')}\n${cue.text}`,
    )
    .join('\n\n')
    .concat(cues.length ? '\n' : '');
}

export function toVtt(cues) {
  const body = cues
    .map(
      (cue) =>
        `${formatMsToTimestamp(cue.startMs, '.')} --> ${formatMsToTimestamp(cue.endMs, '.')}\n${cue.text}`,
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}${cues.length ? '\n' : ''}`;
}

/**
 * Verifies that translated cues preserve the exact count and timestamps of the source cues.
 */
export function verifyTimestampsPreserved(sourceCues, translatedCues) {
  if (!Array.isArray(sourceCues) || !Array.isArray(translatedCues)) return false;
  if (sourceCues.length !== translatedCues.length) return false;
  for (let i = 0; i < sourceCues.length; i += 1) {
    if (
      sourceCues[i].startMs !== translatedCues[i].startMs ||
      sourceCues[i].endMs !== translatedCues[i].endMs
    ) {
      return false;
    }
  }
  return true;
}
