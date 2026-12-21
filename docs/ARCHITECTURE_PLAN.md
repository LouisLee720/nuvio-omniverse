# NUVIO OMNIVERSE — Phase 1: Technical Research & Execution Plan

> **Status:** Phase 1 Complete (Research & Architecture Plan) — Zero legacy code reused; brand-new workspace at `/home/antigravity/nuvio-omniverse`.  
> **Target Client:** Nuvio (iOS/iPadOS, Android, Android TV, Desktop, tvOS) + Stremio-compatible clients, plus an iPad-friendly Companion Web UI.  
> **Philosophy:** *ONE ADDON. ONE WORLD. ENDLESS ENTERTAINMENT.* — Free-first, legal, verified, modular, and honest about every capability and limitation.

---

## 1. Verified Nuvio Official Addon Architecture & API Contract

Research was verified directly against **`NuvioMedia/NuvioMobile`** (`StreamParser.kt`, vendored `Docs/Stremio addons refer/`, issues `#1466` and `#2114`), **`haaihond/Nuvio-Wiki`** (`docs/integrations/addons.md`), and **`Stremio/stremio-addon-sdk`** (`protocol.md`, `manifest.md`, `meta.md`, `stream.md`, `subtitles.md`).

### 1.1 Addons vs. Native Plugins (Critical Distinction)

| Dimension | Nuvio HTTP Addon (Stremio Protocol) — **SELECTED** | Nuvio Native JS Plugin |
|---|---|---|
| **Execution** | Remote HTTPS backend (Node.js) | Single bundled JS file executed inside Nuvio app sandbox |
| **Install Method** | Paste `https://<host>/manifest.json` in *Settings → Addons → Add Addon* | Plugin Repository URL |
| **Capabilities** | `catalog`, `meta`, `stream`, `subtitles`, `player`, `library`, `/configure` web UI | Stream scraping only (no rich multi-catalog/meta/subtitle/web dashboard) |
| **Secret Safety** | API keys stay on backend or encrypted in URL config token (`AES-256-GCM`) | Exposed in client JS bundle |
| **Cross-Device** | Works identically on iPad, iPhone, Android, Android TV, Desktop, Stremio | Varies by Nuvio build / Plugin Tester |

**Architectural Decision:** Build **Nuvio Omniverse** as a **Stremio-Protocol Compliant HTTPS Addon Server (Node.js 22)** paired with a **Cinematic Companion Web Portal** (`/`, `/configure`, `/discover`, `/dashboard`). This is the only architecture that natively supports all Nuvio resources (`catalog`, `meta`, `stream`, `subtitles`), protects API keys, runs 24/7 in the cloud without keeping an iPad tab open, and delivers the rich Netflix/Apple TV-style discovery & library experience.

### 1.2 Exact HTTP Contract Verified for Nuvio

All endpoints **must** return `Access-Control-Allow-Origin: *` and support `OPTIONS` preflight:

* `GET /manifest.json` and `GET /:config/manifest.json` — Addon manifest (`id`, `version`, `name`, `description`, `logo`, `background`, `types`, `resources`, `idPrefixes`, `catalogs`, `behaviorHints: { configurable: true, configurationRequired: false }`).
* `GET /configure` and `GET /:config/configure` — Interactive HTML configuration & discovery portal (generates an encrypted `/:config/manifest.json` URL if user supplies optional BYOK keys or region/language preferences).
* `GET (/:config)?/catalog/:type/:id.json` & `.../:extra.json` — Returns `{ metas: MetaPreview[] }`. Supports extra parameters: `search`, `genre`, `skip` (pagination).
* `GET (/:config)?/meta/:type/:id.json` — Returns `{ meta: MetaDetail }` including `poster`, `background`, `description`, `cast`, `director`, `genres`, `releaseInfo`, `imdbRating`, `country`, `runtime`, `trailers`, `links`, and `videos[]` (seasons/episodes for `series` and uploads/playlists for `channel`).
* `GET (/:config)?/stream/:type/:id.json` — Returns `{ streams: StreamObject[] }`.
* `GET (/:config)?/subtitles/:type/:id.json` & `.../:extra.json` — Returns `{ subtitles: SubtitleObject[] }` (`id`, `url`, `lang` in ISO 639-2 e.g. `vie`, `eng`, `jpn`, `kor`, `zho`, plus optional `label`).
* `GET /healthz`, `GET /readyz`, `GET /api/health`, `GET /api/providers` — Liveness, readiness, and live provider telemetry.

### 1.3 Verified `StreamParser.kt` Client Behavior & Known Nuvio Caveats

Inspecting `NuvioMedia/NuvioMobile` (`StreamParser.kt`) confirms Nuvio parses:

1. **`url`** — Direct HTTP/HTTPS media (`mp4`, HLS `.m3u8`, DASH `.mpd`) played in Nuvio's native player.
2. **`ytId`** — 11-character YouTube video ID. **Verified fixed in `NuvioMobile` Issue `#2114` / PR `#2115` (Oct 8, 2026)**: Nuvio resolves `ytId` via `InAppYouTubeExtractor` or opens YouTube externally.
3. **`externalUrl`** — Official web/app redirect URL (e.g., Netflix, VieON, FPT Play, JustWatch/TMDB watch page).
   > **Verified Compatibility Caveat (`NuvioMobile` Issue `#1466`, still OPEN as of Dec 2026):** Some NuvioMobile builds still attempt to pass `externalUrl`-only streams to the internal player instead of opening the system browser. **Mitigation:**
   > - Always clearly label official redirect entries (`🌐 Watch Officially [External]`) and make them **opt-in / toggleable** in `/configure` (enabled by default in the Companion Web UI's *"Where to Watch"* panel, configurable for Nuvio's stream list so users on affected builds never hit player hangs).
   > - Prioritize direct `url` (verified MP4/HLS) and `ytId` streams first in Nuvio's stream list.
4. **Stream `subtitles[]` & `behaviorHints`:** Nuvio natively parses `subtitles: [{ url, lang, label }]` attached directly to a `Stream` object, plus `behaviorHints` (`bingeGroup`, `notWebReady`, `videoHash`, `videoSize`, `filename`, `proxyHeaders: { request, response }`). Note: whenever `proxyHeaders` is set, `notWebReady: true` is required.
5. **Subtitle Auto-Selection Note:** In Nuvio (`Settings → Player → Addon Subtitle Startup`), users should choose *Preferred only* or *All subtitles* and set Preferred Language to **Vietnamese** (`vie`) for automatic Vietnamese subtitle loading.

### 1.4 Universal ID Namespace Strategy

* **`tt...` (IMDb IDs):** Primary interoperable ID for movies & series so Nuvio's built-in Cinemeta/TMDB enrichment and external addons work seamlessly together.
* **`omni:<source>:<id>`:** Namespaced IDs for items without an IMDb ID:
  * `omni:ia:<identifier>` — Internet Archive public-domain films/docs/cartoons
  * `omni:yt:<videoId>` — Official YouTube full movies, anime episodes, docs, shorts
  * `omni:al:<anilistId>` — AniList anime & donghua
  * `omni:tvm:<tvmazeId>` — TVmaze TV series
  * `omni:tmdb:<type>:<tmdbId>` — TMDB titles without IMDb ID
* Manifest declares `idPrefixes: ["tt", "omni:"]` on `meta`, `stream`, and `subtitles`.

---

## 2. System Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients (Multi-Device)"]
        Nuvio["Nuvio App (iPad / iOS / Android / TV / Desktop)"]
        WebUI["Companion Web Portal (iPad Browser / Configure / Discover / Dashboard)"]
    end

    subgraph Core["Nuvio Omniverse Backend (Node.js 22 + Express/Fastify)"]
        Router["Stremio Addon Router + REST API + CORS + Rate Limiter + SSRF Guard"]
        ConfigMgr["AES-256-GCM Stateless Config Token & Env Manager"]
        Cache["2-Tier Cache (In-Memory LRU + File/JSON Persistent Cache)"]
        Health["Provider Health Monitor & Circuit Breaker"]
    end

    subgraph Services["Domain Services"]
        SearchSvc["Universal Search & Deduplication Engine"]
        MetaSvc["Multi-Language Metadata Aggregator"]
        StreamSvc["Smart Source Selector & Playback Verifier"]
        AvailSvc["Where-to-Watch Availability Service"]
        SubSvc["Smart Subtitle Matcher, Encoding Normalizer & AI Translator"]
        RecSvc["AI & Rule-Based Recommendation Service"]
    end

    subgraph Providers["Independent Modular Providers"]
        MetaP["Metadata: TMDB* | AniList | TVmaze | Cinemeta | Jikan/Kitsu*"]
        StreamP["Free Legal Streams: Internet Archive | YouTube Official (RSS + API*)"]
        AvailP["Availability (Official Links): TMDB Watch Providers (JustWatch) VN/Global"]
        SubP["Subtitles: OpenSubtitles v3 | OpenSubtitles REST v1* | IA Sidecar"]
    end

    Nuvio --> Router
    WebUI --> Router
    Router --> ConfigMgr
    Router --> SearchSvc & MetaSvc & StreamSvc & SubSvc & RecSvc
    SearchSvc & MetaSvc & StreamSvc & AvailSvc & SubSvc --> Cache
    SearchSvc & MetaSvc & StreamSvc & AvailSvc & SubSvc --> Health
    SearchSvc & MetaSvc --> MetaP
    StreamSvc --> StreamP
    StreamSvc --> AvailSvc --> AvailP
    SubSvc --> SubP
```
*\* = Enhanced with optional free/BYOK API key; works cleanly without it via keyless providers.*

---

## 3. Live Provider Feasibility & Reality Matrix (Empirically Tested Dec 21, 2026)

Every provider below was audited for **legality**, **API access**, **Vietnam (`VN`) regional availability**, and **live reachability from this cloud dev VM**:

| Provider | Category | Auth / Key | Live VM Probe | Vietnam Availability | Role in Nuvio Omniverse |
|---|---|---|---|---|---|
| **Internet Archive** (`archive.org`) | Free Legal Movies / Docs / Classics / Animation | Keyless | **HTTP 200** (2.46s) | Global (incl. VN) | **Direct verified MP4/HLS streams** + sidecar `.srt`/`.vtt` subtitles (quality read from real file metadata & `HEAD` check) |
| **YouTube Official Atom Feeds** | Official Free Anime / Movies / Docs / VN Channels | Keyless | **HTTP 200** (0.40s) | VN & SEA (e.g. Muse Vietnam, Ani-One Vietnam, GundamInfo, NASA, DW, Blender, VTV) | **Direct `ytId` streams** + official channel catalogs (0 API quota burned!) |
| **YouTube Data API v3** | Global YouTube Search, Durations, Captions | Optional free `YOUTUBE_API_KEY` (10k units/day; 100 `search.list`/day) | Reachable | Global / VN | Full-text YouTube search, verified duration, HD definition flag, caption indicator |
| **AniList GraphQL** | Anime, Donghua, Seasonal Calendar | Keyless | **HTTP 200** (0.32s) | Global | Anime/Donghua metadata, multi-language titles (JP/EN/Romaji), Seasonal Calendar, next airing episode |
| **TVmaze REST API** | International TV Series, Episodes, Schedules | Keyless | **HTTP 200** | Global | TV series metadata, full season/episode guide, new episode tracker |
| **Cinemeta v3** | IMDb Movies & Series Fallback | Keyless | **HTTP 200** (0.07s) | Global | Fast IMDb `tt...` baseline metadata when TMDB key is not yet set |
| **TMDB API v3** | Global Movies/TV/People, Vietnamese Metadata, Watch Providers | Optional free `TMDB_API_KEY` (non-commercial + TMDB & JustWatch attribution) | **HTTP 401** (0.71s — reachable, awaits key) | Global + **`VN` region** | Multi-country catalogs (VN/KR/CN/JP/TH/TW/HK/IN/EU/US), Vietnamese titles/overviews, cast/crew, **Where-to-Watch (`VN` & global)** |
| **OpenSubtitles v3 (Stremio)** | Multi-language Subtitles (`vie`, `eng`, etc.) | Keyless | **HTTP 200** (0.08s) | Global | Out-of-the-box subtitle search by `tt...` + season/episode |
| **OpenSubtitles REST API v1** | High-accuracy Subtitle Search & Download | Optional free `OPENSUBTITLES_API_KEY` (daily download quota) | **HTTP 200** (0.08s) | Global | Release/filename matching, Vietnamese priority, downloadable SRT for proxy encoding/delay/AI translation |
| **Jikan v4 / Kitsu** | Secondary Anime Metadata | Keyless | Timed out in 8s from VM | Global | Optional secondary adapters guarded by circuit breaker |
| **Plex Free / Tubi / Pluto TV / Rakuten TV** | Ad-supported FAST Streaming | No open direct-stream API; **Geo-restricted** | — | **Pluto TV, Tubi, Rakuten TV geo-blocked in VN**; Plex Free partially geo-restricted | **Availability Discovery (`Where to Watch`)** via TMDB/JustWatch with explicit region badges — **NO** unauthorized scraping or VPN/DRM bypass |
| **Netflix, Max, Disney+, Prime, Apple TV+, VieON, FPT Play, TV360, Galaxy Play, Viki, Viu, iQIYI** | Subscription / Regional Platforms | Proprietary / DRM | — | VN & Global (region-checked via TMDB Watch Providers `VN`) | **Availability Discovery (`Where to Watch`)** showing Free / Ads / Subscription status + official links — **NO** DRM bypass |
| **AI Recommendations & AI Subtitle Translation** | Optional AI Layer | Optional BYOK (`GEMINI_API_KEY` or `OPENAI_API_KEY` / compatible base URL) | — | Global | Natural-language movie discovery, taste-based recommendations, chunked timestamp-preserving SRT/VTT translation. Graceful rule-based fallback when no AI key is set |

---

## 4. Proposed Project Structure (`/home/antigravity/nuvio-omniverse`)

```text
nuvio-omniverse/
├── package.json
├── .env.example
├── Dockerfile
├── render.yaml
├── docs/
│   ├── ARCHITECTURE_PLAN.md
│   ├── DEPLOYMENT.md
│   └── PROVIDERS.md
├── src/
│   ├── index.js                      # Server bootstrap & graceful shutdown
│   ├── core/
│   │   ├── app.js                    # Express app, CORS, helmet/security headers, routing
│   │   ├── config.js                 # Validated env config + AES-256-GCM stateless user config
│   │   ├── logger.js                 # Structured JSON logger (redacts secrets/tokens)
│   │   ├── cache.js                  # 2-tier cache (in-memory LRU + disk JSON persistence)
│   │   ├── http-client.js            # Timeout, retry w/ backoff, SSRF URL validator
│   │   ├── health-monitor.js         # Provider health tracker + circuit breaker
│   │   └── error-handler.js          # Isolated error middleware (never crashes addon)
│   ├── addon/
│   │   ├── manifest.js               # Dynamic Nuvio/Stremio manifest builder
│   │   ├── catalog-handler.js        # /catalog/:type/:id/:extra?.json
│   │   ├── meta-handler.js           # /meta/:type/:id.json
│   │   ├── stream-handler.js         # /stream/:type/:id.json
│   │   └── subtitle-handler.js       # /subtitles/:type/:id/:extra?.json
│   ├── providers/
│   │   ├── base-provider.js          # Uniform provider contract & telemetry wrapper
│   │   ├── metadata/
│   │   │   ├── tmdb-provider.js
│   │   │   ├── anilist-provider.js
│   │   │   ├── tvmaze-provider.js
│   │   │   ├── cinemeta-provider.js
│   │   │   └── jikan-provider.js
│   │   ├── streaming/
│   │   │   ├── internet-archive-provider.js
│   │   │   └── youtube-provider.js   # Curated official channels (RSS) + YouTube Data API v3
│   │   ├── availability/
│   │   │   └── watch-providers.js    # TMDB/JustWatch VN + global free/ads/subscription map
│   │   └── subtitles/
│   │       ├── opensubtitles-v3-provider.js
│   │       ├── opensubtitles-rest-provider.js
│   │       └── archive-subtitles-provider.js
│   ├── services/
│   │   ├── search-service.js         # Parallel multi-provider search, normalization, dedupe, ranking
│   │   ├── movie-service.js          # Multi-language meta merging, anime calendar, new episodes
│   │   ├── stream-service.js         # Smart source selector, HEAD/format verification, fallback
│   │   ├── subtitle-service.js       # Smart matcher, UTF-8 encoding fix, delay shift, AI translate
│   │   ├── recommendation-service.js # Rule-based + optional AI natural-language discovery
│   │   └── library-service.js        # Exportable/syncable personal watchlist & collections helper
│   ├── utils/
│   │   ├── normalize-title.js        # Vietnamese diacritic folding, CJK/Romaji normalization
│   │   ├── deduplicate.js            # IMDb/TMDB/AniList ID & fuzzy title+year deduplication
│   │   ├── quality.js                # Verified resolution/codec/container parser (never fabricated)
│   │   ├── subtitle-parser.js        # Strict SRT/VTT parser, delay shifter, timestamp integrity check
│   │   └── ssrf-guard.js             # Host allowlist + private IP / metadata IP blocking
│   ├── api/
│   │   ├── routes.js                 # REST APIs for Companion Web UI (/api/search, /api/meta, etc.)
│   │   ├── subtitle-proxy.js         # /api/subtitles/serve (UTF-8, VTT/SRT, offset, AI translate)
│   │   └── health-routes.js          # /healthz, /readyz, /api/health, /api/providers
│   └── web/                          # Cinematic dark-theme Companion Web Portal (iPad-responsive)
│       ├── index.html                # Home / Discover / Search / Details / Library / Configure / Dashboard
│       ├── styles.css
│       └── app.js
└── tests/
    ├── unit/                         # Title normalization, dedupe, quality, SRT/VTT, SSRF, crypto
    ├── providers/                    # Live & mocked provider contract tests
    └── integration/                  # Full Nuvio manifest/catalog/meta/stream/subtitles HTTP tests
```

---

## 5. Security & Privacy Architecture

1. **Zero Hardcoded Secrets:** All API keys load via `.env` (server-side) or optional encrypted user config tokens (`AES-256-GCM` with `CONFIG_SECRET`) in `/:config/manifest.json`. Keys are never returned to browsers or logged.
2. **SSRF Protection (`ssrf-guard.js`):** All server-side fetches (including subtitle proxy & stream `HEAD` verification) enforce HTTPS/HTTP allowlists and block private IPv4/IPv6 ranges (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`, `::1`, etc.).
3. **Input Validation & Rate Limiting:** Strict route parameter sanitization (`type`, `id`, `extra`, `offsetMs`) and per-IP sliding-window rate limiting to prevent abuse and protect upstream API quotas.
4. **Legal & Compliance Boundaries:** Zero DRM circumvention, zero piracy scraping, mandatory TMDB + JustWatch attribution, explicit geo-restriction labels, and never fabricating availability or resolution.

---

## 6. Cloud Deployment Evaluation (iPad-Friendly, Honest 2026 Limits)

No provider offers guaranteed permanent unlimited free hosting. Current verified options for Phase 9:

| Platform | Free Tier (Verified Dec 2026) | Credit Card? | Caveats / Sleep Behavior | Best Fit |
|---|---|---|---|---|
| **Google Cloud Run** | Always-Free monthly allowance (2M requests, 180k vCPU-sec, 360k GiB-sec) | Usually required on GCP billing (or no-cost Starter Tier via Antigravity plugin) | Scales to zero (fast ~1–2s cold start); ideal for stateless HTTPS addon + container | **Best overall performance & low cold-start latency** |
| **Render** | Free Web Service (750 hrs/mo) | No | Sleeps after 15 min idle (~30–50s wake-up; first Nuvio load may time out until warm) | Easiest GitHub auto-deploy from iPad |
| **Railway** | Free plan (`$1/mo` usage + `$5` 30-day trial) | No | Sleeps when idle; beyond `$1/mo` requires Hobby (`$5/mo`) | Very smooth Docker/Node deploys |
| **Fly.io** | `$5/mo` Free plan allowance (returned Nov 2026) | Yes | Metered per-second Machines; strong Singapore (`sin`) region close to Vietnam | Lowest latency to Vietnam |

**Architecture Choice for Portability:** Standard stateless **Node.js 22 HTTP server + `Dockerfile` + `render.yaml`** with optional persistent disk cache, so Phase 9 can deploy cleanly to **Google Cloud Run, Render, Railway, or Fly.io** with zero vendor lock-in and zero need to keep an iPad browser open.

---

## 7. Controlled 9-Phase Execution Roadmap

| Phase | Scope | Verification Gate |
|---|---|---|
| **Phase 1 (Current)** | Nuvio protocol research, live API reachability probes, architecture & execution plan | Plan approved by user |
| **Phase 2 — Foundation** | Scaffold `/home/antigravity/nuvio-omniverse`, Express app, CORS, manifest (`/manifest.json`), config/crypto, logger, 2-tier cache, SSRF guard, rate limiter, health monitor & circuit breaker | Unit tests + `GET /manifest.json`, `/healthz`, `/readyz` verified |
| **Phase 3 — Metadata & Universal Search** | AniList, TVmaze, Cinemeta, TMDB (BYOK), Jikan adapters; multi-language title normalization (VN/EN/JP/KR/CN/Romaji); deduplication; parallel search & ranking | Automated unit + live integration tests for VN/EN/JP/KR queries |
| **Phase 4 — Free Legal Streaming & YouTube** | Internet Archive direct MP4/HLS provider with real file/resolution probing (`HEAD` + metadata); YouTube Official Channels (RSS keyless + Data API v3 BYOK) returning `ytId`; TMDB Watch Providers (`VN` + global) Where-to-Watch; Smart Source Selector & Fallback | Stream URL verification tests + Nuvio `StreamParser` schema validation |
| **Phase 5 — Smart Subtitles & AI Translation** | OpenSubtitles v3 (keyless), OpenSubtitles REST v1 (BYOK), Archive sidecar subs; Vietnamese-first ranking; subtitle proxy with UTF-8 encoding repair, SRT↔VTT, delay offset; optional chunked AI translator preserving exact timestamps | SRT/VTT timestamp-preservation tests + live subtitle endpoint tests |
| **Phase 6 — Catalogs & Companion Web UX** | Full Nuvio catalog rows (Free Movies, VN, KR, CN, Anime, Seasonal Anime, Docs, YouTube, Trending, etc. with genre/country/year filters) + responsive dark cinematic Web Portal (Home, Search, Details, Library, Configure, Health Dashboard) | UI & API end-to-end verification in browser/tests |
| **Phase 7 — Advanced Features** | Anime Seasonal Calendar, New Episode Tracker, AI Natural-Language Discovery & Recommendations (with rule-based fallback), Watchlist/Continue Watching/Collections export, Parental Controls, Offline Metadata Cache | Feature tests + degraded/offline mode tests |
| **Phase 8 — QA & Hardening** | Full test suite (unit, provider contract, integration, playback format verification, fault injection/circuit breaker, security/SSRF/rate-limit tests, performance profiling) | 100% test pass + transparent status report |
| **Phase 9 — Cloud Deployment & Release** | Production `Dockerfile`, cloud deployment guide & live public HTTPS manifest URL setup, `README.md`, `CHANGELOG.md`, provider authoring guide, iPad/Nuvio install instructions | Live HTTPS `/manifest.json` verified externally |
