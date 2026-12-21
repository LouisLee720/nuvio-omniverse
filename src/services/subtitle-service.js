/**
 * Smart Subtitle Service.
 * - Aggregates OpenSubtitles v3 (keyless), OpenSubtitles REST v1 (BYOK), and Internet Archive sidecars.
 * - Prioritizes Vietnamese (vie) and user preferred languages + hash/release matching.
 * - Provides encoding normalization (UTF-8 / Windows-1258 / UTF-16), SRT <-> VTT conversion,
 *   delay adjustment (?offsetMs=), and optional chunked timestamp-preserving AI translation.
 */

import {
  decodeSubtitleBuffer,
  parseSubtitles,
  shiftSubtitles,
  toSrt,
  toVtt,
  verifyTimestampsPreserved,
} from '../utils/subtitle-parser.js';

export const ALLOWED_SUBTITLE_HOSTS = Object.freeze([
  'subs5.strem.io',
  'opensubtitles-v3.strem.io',
  'dl.opensubtitles.org',
  'api.opensubtitles.com',
  '*.opensubtitles.com',
  'archive.org',
  '*.archive.org',
]);

const LANG_NAMES = {
  vi: 'Vietnamese',
  vie: 'Vietnamese',
  en: 'English',
  eng: 'English',
  ja: 'Japanese',
  jpn: 'Japanese',
  ko: 'Korean',
  kor: 'Korean',
  zh: 'Chinese',
  zho: 'Chinese',
};

export class SubtitleService {
  constructor(providers, { http, cache, appConfig, logger } = {}) {
    this.providers = providers;
    this.http = http;
    this.cache = cache;
    this.appConfig = appConfig;
    this.logger = logger?.child({ service: 'subtitles' }) || null;
  }

  /**
   * Finds and ranks matching subtitles for Nuvio / Stremio /subtitles/:type/:id.json.
   */
  async findSubtitles({ type, id, extra = {}, effectiveConfig = null }) {
    const preferredLangs = effectiveConfig?.preferredSubLangs || ['vie', 'eng'];
    const baseUrl = this.appConfig?.baseUrl || '';

    const tasks = [];

    if (id.startsWith('omni:ia:')) {
      const identifier = id.slice('omni:ia:'.length);
      tasks.push(this.providers.internetArchive.getSidecarSubtitles(identifier).catch(() => []));
    } else if (id.startsWith('tt')) {
      tasks.push(this.providers.opensubtitlesV3.search({ type, id, extra }).catch(() => []));
      if (this.providers.opensubtitlesRest) {
        tasks.push(
          this.providers.opensubtitlesRest
            .search({ id, extra, preferredLangs, effectiveConfig, baseUrl })
            .catch(() => []),
        );
      }
    }

    const all = (await Promise.all(tasks)).flat().filter((s) => s?.url);

    // Deduplicate by URL and rank Vietnamese / preferred languages first
    const seen = new Set();
    const unique = [];
    for (const sub of all) {
      if (seen.has(sub.url)) continue;
      seen.add(sub.url);
      unique.push(sub);
    }

    const ranked = unique.sort((a, b) => {
      const aPref = preferredLangs.indexOf(a.lang);
      const bPref = preferredLangs.indexOf(b.lang);
      const aLangScore = aPref >= 0 ? 100 - aPref * 15 : a.lang === 'vie' ? 95 : a.lang === 'eng' ? 80 : 10;
      const bLangScore = bPref >= 0 ? 100 - bPref * 15 : b.lang === 'vie' ? 95 : b.lang === 'eng' ? 80 : 10;
      return bLangScore + (b.matchScore || 0) - (aLangScore + (a.matchScore || 0));
    });

    return {
      subtitles: ranked.slice(0, 30).map((s) => ({
        id: s.id,
        url: s.url,
        lang: s.lang,
        label: s.label,
      })),
    };
  }

  /**
   * Fetches a remote subtitle safely (SSRF allowlisted), repairs encoding, applies optional
   * delay offset, optionally translates via AI, and serializes to VTT or SRT.
   */
  async processRemoteSubtitle({ url, format = 'vtt', offsetMs = 0, translateTo = null, effectiveConfig = null }) {
    const res = await this.http.request(url, {
      method: 'GET',
      responseType: 'buffer',
      allowedHosts: ALLOWED_SUBTITLE_HOSTS,
      timeoutMs: 10_000,
    });
    if (!res.ok || !res.data) {
      throw new Error(`Failed to fetch subtitle (HTTP ${res.status})`);
    }
    return this.processSubtitleBuffer(res.data, { format, offsetMs, translateTo, effectiveConfig });
  }

  async processSubtitleBuffer(bufferOrText, { format = 'vtt', offsetMs = 0, translateTo = null, effectiveConfig = null } = {}) {
    const utf8Text = decodeSubtitleBuffer(bufferOrText);
    let cues = parseSubtitles(utf8Text);
    if (cues.length === 0) {
      throw new Error('No valid SRT or VTT cues found in subtitle input.');
    }

    cues = shiftSubtitles(cues, offsetMs);

    let aiTranslated = false;
    let translationWarning = null;

    if (translateTo) {
      const translated = await this.translateCuesWithAI(cues, translateTo, effectiveConfig);
      if (translated.ok) {
        cues = translated.cues;
        aiTranslated = true;
      } else {
        translationWarning = translated.reason;
      }
    }

    const outFormat = String(format).toLowerCase() === 'srt' ? 'srt' : 'vtt';
    const output = outFormat === 'srt' ? toSrt(cues) : toVtt(cues);

    return {
      format: outFormat,
      contentType: outFormat === 'srt' ? 'application/x-subrip; charset=utf-8' : 'text/vtt; charset=utf-8',
      cueCount: cues.length,
      aiTranslated,
      translationWarning,
      body: output,
    };
  }

  /**
   * Chunked context-aware AI subtitle translation.
   * Strictly preserves cue indices and timestamps (verified via verifyTimestampsPreserved).
   * Requires BYOK AI_PROVIDER + AI_API_KEY; never fabricates translations without a configured model.
   */
  async translateCuesWithAI(cues, targetLangCode, effectiveConfig = null) {
    const keys = effectiveConfig?.keys || this.appConfig?.keys || {};
    if (!keys.aiApiKey || !keys.aiProvider) {
      return {
        ok: false,
        reason: 'AI translation requires configuring AI_PROVIDER (gemini or openai) and AI_API_KEY.',
      };
    }

    const targetLangName = LANG_NAMES[String(targetLangCode).toLowerCase()] || targetLangCode;
    const chunkSize = 35;
    const translatedAll = [];

    for (let i = 0; i < cues.length; i += chunkSize) {
      const chunk = cues.slice(i, i + chunkSize);
      const payload = chunk.map((c) => ({ id: c.index, text: c.text }));

      const systemPrompt =
        `You are a professional film subtitle translator translating into natural ${targetLangName}. ` +
        `Rules: preserve proper names and cultural terms, keep line breaks natural, NEVER invent extra lines or omit lines, ` +
        `and return ONLY a valid JSON array of objects [{"id": number, "text": string}] matching the exact input IDs.`;

      const translatedMap = await this._callAiJson(keys, systemPrompt, JSON.stringify(payload));
      if (!translatedMap) {
        return { ok: false, reason: 'AI translation provider returned an invalid or unavailable response.' };
      }

      for (const orig of chunk) {
        translatedAll.push({
          ...orig,
          text: translatedMap.get(orig.index) || orig.text,
        });
      }
    }

    if (!verifyTimestampsPreserved(cues, translatedAll)) {
      return { ok: false, reason: 'Timestamp integrity verification failed; reverted to original subtitles.' };
    }

    return { ok: true, cues: translatedAll };
  }

  async _callAiJson(keys, systemPrompt, userContent) {
    try {
      let rawText = '';
      if (keys.aiProvider === 'gemini') {
        const model = keys.aiModel || 'gemini-2.5-flash';
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(keys.aiApiKey)}`;
        const res = await this.http.postJson(
          endpoint,
          {
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userContent }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
          },
          { allowedHosts: ['generativelanguage.googleapis.com'], timeoutMs: 20_000 },
        );
        rawText = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      } else if (keys.aiProvider === 'openai') {
        const baseUrl = (keys.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
        const model = keys.aiModel || 'gpt-4o-mini';
        const res = await this.http.postJson(
          `${baseUrl}/chat/completions`,
          {
            model,
            temperature: 0.2,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent },
            ],
          },
          {
            headers: { Authorization: `Bearer ${keys.aiApiKey}` },
            timeoutMs: 20_000,
          },
        );
        rawText = res.data?.choices?.[0]?.message?.content || '';
      }

      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (!Array.isArray(parsed)) return null;
      const map = new Map();
      for (const row of parsed) {
        if (typeof row?.id === 'number' && typeof row?.text === 'string' && row.text.trim()) {
          map.set(row.id, row.text.trim());
        }
      }
      return map;
    } catch (err) {
      this.logger?.warn('AI subtitle translation call failed', { error: err });
      return null;
    }
  }
}
