# Changelog

All notable changes to **Nuvio Omniverse** are documented in this file.

## [1.0.0] - 2026-12-21
### Added
* **Core & Security Foundation:** Node.js 22 ESM Express 5 backend, Nuvio/Stremio protocol router (`manifest.json`, `catalog`, `meta`, `stream`, `subtitles`), AES-256-GCM stateless encrypted `/:config/manifest.json`, structured secret-redacting logger, 2-tier LRU + persistent disk cache with stale-if-error, SSRF guard with DNS & redirect-hop IP validation, sliding-window rate limiter, and Provider Health Monitor with circuit breaker.
* **Metadata & Universal Search:** Independent adapters for AniList GraphQL, TVmaze REST, Cinemeta v3, TMDB v3 (BYOK), and Jikan v4; Vietnamese diacritic folding & CJK/Romaji normalization; cross-provider deduplication (year-aware remake preservation); free-first search ranking.
* **Free Legal Streaming & YouTube:** Internet Archive provider (`format:MPEG4` + verified file resolution + `HEAD` reachability checks + sidecar subtitles), YouTube Official provider (12 live-verified keyless official Atom RSS feeds + optional Data API v3 search returning native Nuvio `ytId` streams), TMDB/JustWatch Where-to-Watch provider with Vietnam geo-restriction flags, and Smart Source Selector.
* **Smart Subtitles & AI Translation:** OpenSubtitles v3 (keyless), OpenSubtitles REST API v1 (BYOK), Internet Archive sidecar subs, Vietnamese-first ranking, UTF-8/UTF-16/Windows-1258 encoding repair, SRT↔VTT converter, delay offset shifter, and optional chunked timestamp-preserving AI translation (Gemini / OpenAI).
* **Companion Web Portal & Advanced Features:** Responsive cinematic dark Web Portal (Home, Global Search & Filters, Anime Seasonal Calendar, New Episode Tracker, Personal Library with JSON export/import, Encrypted Nuvio Config Generator, Subtitle Toolkit, Live Provider Health Dashboard), Parental Controls, and rule-based + optional AI-grounded natural-language discovery.
* **Cloud Deployment:** `Dockerfile`, `render.yaml`, `railway.json`, `fly.toml`, and full deployment & provider documentation.
