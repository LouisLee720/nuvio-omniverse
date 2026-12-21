/**
 * Content Recommendation & Natural-Language Discovery Service.
 *
 * Dual-mode:
 * 1. Rule-Based Taste Engine (Keyless): analyzes favorite/watched genres & types to surface
 *    relevant real items from live providers.
 * 2. Optional AI Natural-Language Discovery (BYOK AI_PROVIDER + AI_API_KEY):
 *    converts natural Vietnamese/English descriptions into structured search intents,
 *    then resolves REAL titles via SearchService — AI NEVER invents fake movies or fake free URLs.
 */

import { deduplicateItems } from '../utils/deduplicate.js';

const KEYWORD_GENRE_HINTS = [
  { regex: /(anime|hoạt hình nhật|hoat hinh|manga|donghua|tiên hiệp)/i, target: 'anime' },
  { regex: /(hàn quốc|han quoc|k-drama|kdrama|korean)/i, genre: 'K-Drama', type: 'series' },
  { regex: /(trung quốc|trung quoc|c-drama|cdrama|cổ trang|co trang)/i, genre: 'C-Drama', type: 'series' },
  { regex: /(việt nam|viet nam|phim việt|phim viet)/i, genre: 'Vietnamese', type: 'movie' },
  { regex: /(tài liệu|tai lieu|documentary|khoa học|khoa hoc|science|nasa)/i, genre: 'Documentary', type: 'movie' },
  { regex: /(kinh dị|kinh di|horror|ma|zombie)/i, genre: 'Sci-Fi & Horror', type: 'movie' },
  { regex: /(viễn tưởng|vien tuong|sci-fi|scifi|không gian|space)/i, genre: 'Sci-Fi', type: 'movie' },
  { regex: /(hài|hai|comedy|sitcom|vui)/i, genre: 'Comedy', type: 'movie' },
  { regex: /(hành động|hanh dong|action)/i, genre: 'Action', type: 'movie' },
  { regex: /(cổ điển|co dien|classic|miễn phí|mien phi|free)/i, genre: 'Classic Cinema', type: 'movie' },
];

export class RecommendationService {
  constructor(providers, searchService, catalogService, { http, appConfig, logger } = {}) {
    this.providers = providers;
    this.searchService = searchService;
    this.catalogService = catalogService;
    this.http = http;
    this.appConfig = appConfig;
    this.logger = logger?.child({ service: 'recommendations' }) || null;
  }

  /**
   * Generates personalized recommendations from user history/watchlist or a natural-language prompt.
   */
  async recommend({ prompt = '', history = [], freeOnly = false, effectiveConfig = null } = {}) {
    const keys = effectiveConfig?.keys || this.appConfig?.keys || {};
    const aiAvailable = Boolean(keys.aiApiKey && keys.aiProvider);

    // 1. Natural-language discovery prompt
    if (prompt && prompt.trim()) {
      if (aiAvailable) {
        const aiResult = await this._discoverWithAI(prompt.trim(), { keys, freeOnly, effectiveConfig });
        if (aiResult.items.length > 0) return aiResult;
      }
      return this._discoverRuleBased(prompt.trim(), { freeOnly, effectiveConfig });
    }

    // 2. Taste-based recommendation from user's library/history
    const genreFreq = new Map();
    const seenIds = new Set();
    let wantsAnime = 0;

    for (const entry of Array.isArray(history) ? history : []) {
      if (entry?.id) seenIds.add(entry.id);
      if (entry?.id?.startsWith('omni:al:')) wantsAnime += 1;
      for (const g of entry?.genres || []) {
        genreFreq.set(g, (genreFreq.get(g) || 0) + 1);
      }
    }

    const topGenre = [...genreFreq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const catalogsToFetch = [];

    if (freeOnly) {
      catalogsToFetch.push(
        this.catalogService.getCatalog({ type: 'movie', id: 'omni-free-movies', config: effectiveConfig }),
        this.catalogService.getCatalog({ type: 'channel', id: 'omni-youtube', config: effectiveConfig }),
      );
    } else if (wantsAnime > 0) {
      catalogsToFetch.push(
        this.catalogService.getCatalog({ type: 'series', id: 'omni-anime', extra: { genre: topGenre }, config: effectiveConfig }),
        this.catalogService.getCatalog({ type: 'movie', id: 'omni-free-movies', config: effectiveConfig }),
      );
    } else {
      catalogsToFetch.push(
        this.catalogService.getCatalog({ type: 'movie', id: 'omni-global-movies', extra: { genre: topGenre }, config: effectiveConfig }),
        this.catalogService.getCatalog({ type: 'series', id: 'omni-anime', config: effectiveConfig }),
      );
    }

    const groups = await Promise.all(catalogsToFetch);
    const items = deduplicateItems(groups.flatMap((g) => g.rawItems || []))
      .filter((it) => !seenIds.has(it.id))
      .slice(0, 18);

    return {
      mode: 'taste_profile',
      aiUsed: false,
      explanation: topGenre
        ? `Based on your interest in ${topGenre}, prioritizing verified free & international hits.`
        : 'Curated free-first & trending international picks.',
      items,
    };
  }

  async _discoverRuleBased(prompt, { freeOnly, effectiveConfig }) {
    const matchedHint = KEYWORD_GENRE_HINTS.find((h) => h.regex.test(prompt));

    // Try direct search first AND genre catalog match
    const tasks = [
      this.searchService.search(prompt, { freeOnly, limit: 12, effectiveConfig }).then((r) => r.items),
    ];

    if (matchedHint?.target === 'anime') {
      tasks.push(
        this.catalogService
          .getCatalog({ type: 'series', id: 'omni-anime', config: effectiveConfig })
          .then((r) => r.rawItems || []),
      );
    } else if (matchedHint?.genre) {
      const catId = matchedHint.type === 'series' ? 'omni-global-series' : freeOnly ? 'omni-free-movies' : 'omni-global-movies';
      tasks.push(
        this.catalogService
          .getCatalog({ type: matchedHint.type || 'movie', id: catId, extra: { genre: matchedHint.genre }, config: effectiveConfig })
          .then((r) => r.rawItems || []),
      );
    }

    const groups = await Promise.all(tasks);
    const items = deduplicateItems(groups.flat()).slice(0, 16);

    return {
      mode: 'rule_based_discovery',
      aiUsed: false,
      explanation: `Keyword & metadata discovery for "${prompt}". Configure AI_PROVIDER + AI_API_KEY for full AI semantic recommendations.`,
      items,
    };
  }

  async _discoverWithAI(prompt, { keys, freeOnly, effectiveConfig }) {
    try {
      const sysPrompt =
        'You are a cinema & anime discovery assistant. Given a user mood or description, return ONLY a JSON object: ' +
        '{"explanation": "1 short sentence in the user language", "titles": ["Real Movie or Series Title 1", ... up to 6 titles]}. ' +
        'Only suggest real, well-known released titles. Never invent streaming URLs or claim free availability.';

      let rawText = '';
      if (keys.aiProvider === 'gemini') {
        const model = keys.aiModel || 'gemini-2.5-flash';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(keys.aiApiKey)}`;
        const res = await this.http.postJson(
          url,
          {
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
          },
          { allowedHosts: ['generativelanguage.googleapis.com'], timeoutMs: 12_000 },
        );
        rawText = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      } else if (keys.aiProvider === 'openai') {
        const baseUrl = (keys.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
        const model = keys.aiModel || 'gpt-4o-mini';
        const res = await this.http.postJson(
          `${baseUrl}/chat/completions`,
          {
            model,
            temperature: 0.4,
            messages: [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: prompt },
            ],
          },
          { headers: { Authorization: `Bearer ${keys.aiApiKey}` }, timeoutMs: 12_000 },
        );
        rawText = res.data?.choices?.[0]?.message?.content || '';
      }

      const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
      const titles = Array.isArray(parsed?.titles) ? parsed.titles.slice(0, 6) : [];
      if (titles.length === 0) return { mode: 'ai', aiUsed: true, explanation: '', items: [] };

      // Ground EVERY AI suggestion in REAL metadata/streaming providers!
      const resolvedGroups = await Promise.all(
        titles.map((t) =>
          this.searchService.search(String(t), { freeOnly, limit: 2, effectiveConfig }).then((r) => r.items),
        ),
      );
      const items = deduplicateItems(resolvedGroups.flat());

      return {
        mode: 'ai_grounded',
        aiUsed: true,
        explanation: parsed.explanation || `AI-curated suggestions verified against live catalogs for "${prompt}".`,
        items,
      };
    } catch (err) {
      this.logger?.warn('AI discovery fallback to rule-based', { error: err });
      return { mode: 'ai_failed', aiUsed: false, explanation: '', items: [] };
    }
  }
}
