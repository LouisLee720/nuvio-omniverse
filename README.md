# NUVIO OMNIVERSE

**ONE ADDON. ONE WORLD. ENDLESS ENTERTAINMENT.**

### ⚡ Cài Nhanh Không Cần Deploy (Live 24/7 trên GitHub Pages)
Dán thẳng link này vào **Nuvio → Settings → Addons → Add Addon**:
```text
https://louislee720.github.io/nuvio-omniverse/manifest.json
```
*(Tự động làm mới dữ liệu mỗi 6 giờ qua GitHub Actions. Nếu muốn bản đầy đủ tìm kiếm toàn cầu theo thời gian thực + TMDB + dịch phụ đề AI, bấm nút bên dưới để deploy server Node.js).*

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/LouisLee720/nuvio-omniverse)

A production-ready, free-first, legal, multi-source entertainment discovery & streaming addon for **Nuvio** (iPad, iPhone, Android, Android TV, Desktop, tvOS) and **Stremio**, paired with a cinematic dark-theme **Companion Web Portal**.

---

## Verified Capabilities & Transparent Status

| Feature | Status | Details |
|---|---|---|
| **Nuvio / Stremio Protocol** (`/manifest.json`, `/catalog`, `/meta`, `/stream`, `/subtitles`) | **Implemented & Live-Verified** | Full CORS, `tt` + `omni:` ID namespaces, AES-256-GCM encrypted `/:config/manifest.json` |
| **Internet Archive Free Legal Movies** | **Implemented & Live-Verified** | Keyless; `format:MPEG4` filter + real file resolution/size metadata + `HEAD` verification + sidecar `.srt`/`.vtt` |
| **YouTube Official Free Content** | **Implemented & Live-Verified** | Keyless Atom RSS feeds for 12 verified official channels (Ani-One Vietnam, Muse Việt Nam, Muse Asia, Ani-One Asia, GundamInfo, VTV Giải Trí, POPS Kids, Omeleto, Blender Studio, DW Documentary, TED-Ed, NASA) returning native Nuvio `ytId` streams + optional `YOUTUBE_API_KEY` Data API v3 search |
| **AniList GraphQL (Anime, Donghua & Seasonal Calendar)** | **Implemented & Live-Verified** | Keyless; multi-language JP/EN/Romaji/ZH titles + Seasonal Anime Calendar |
| **TVmaze REST (TV Series & New Episode Tracker)** | **Implemented & Live-Verified** | Keyless; full season/episode guides + daily new episodes schedule |
| **Cinemeta v3 (IMDb Movies & Series)** | **Implemented & Live-Verified** | Keyless; fast IMDb baseline metadata & search |
| **OpenSubtitles v3 (Subtitles)** | **Implemented & Live-Verified** | Keyless; Vietnamese (`vie`) prioritized first |
| **Subtitle Toolkit & Proxy** | **Implemented & Verified** | UTF-8 / UTF-16 / Windows-1258 repair, SRT ↔ VTT conversion, delay shift (`offsetMs`), SSRF-allowlisted proxy |
| **TMDB v3 + JustWatch Where-to-Watch (`VN` & Global)** | **Implemented (Optional Free API Key)** | Set `TMDB_API_KEY` or enter in `/configure` for Vietnamese metadata, VN/KR/CN/JP/TH/EU/IN catalogs, actor search & official platform availability |
| **OpenSubtitles REST API v1** | **Implemented (Optional Free API Key)** | Set `OPENSUBTITLES_API_KEY` for release/hash-matched downloads |
| **AI Recommendations & AI Subtitle Translation** | **Implemented (Optional BYOK Key)** | Set `AI_PROVIDER=gemini\|openai` + `AI_API_KEY`; falls back cleanly to rule-based discovery when unconfigured. Timestamps verified intact. |
| **Tubi / Pluto TV / Rakuten TV / Paid Platforms** | **Availability Discovery Only** | Geo-restricted FAST services & DRM platforms (Netflix, Max, Disney+, Prime, Apple TV+, VieON, FPT Play, TV360, Galaxy Play) are surfaced honestly via *Where to Watch* — **no DRM bypass or piracy scraping**. |

> **Known Nuvio Client Note (`NuvioMobile` Issue #1466):** Some NuvioMobile versions attempt to open `externalUrl`-only streams inside the internal player. Official external links are therefore **off by default** in Nuvio's stream list (opt-in via `/configure`) and always available safely inside the Companion Web Portal's **Where to Watch** panel.

---

## Quick Start

### 1. Run Locally (Node.js 22+)
```bash
cp .env.example .env
npm install
npm test
npm start
```
Open `http://localhost:7000` for the Companion Web Portal or `http://localhost:7000/manifest.json` for the addon manifest.

### 2. Install in Nuvio (iPad / iPhone / Android / Android TV / Desktop)
Because Nuvio Addons run as remote HTTPS services, deploy to the cloud first (see [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for 1-click iPad browser deploy to Render, Railway, Fly.io, or Google Cloud Run), then:

1. Open your deployed portal `https://<your-domain>/configure` in Safari/Chrome.
2. Choose your region (`VN`), language (`vi-VN`), subtitle preferences, and optional free API keys.
3. Tap **Generate Encrypted Nuvio Manifest URL** → **Copy Manifest URL**.
4. In **Nuvio**, go to **Settings → Content & Discovery → Addons → Add Addon**, paste the URL ending in `/manifest.json`, and tap **Install Addon**.
5. Recommended Nuvio subtitle setting: **Settings → Playback → Subtitles → Preferred Language → Vietnamese**, and **Addon Subtitle Startup → Preferred only** (or **All subtitles**).

---

## Documentation
* [Architecture & Research Plan](./docs/ARCHITECTURE_PLAN.md)
* [Cloud Deployment Guide (iPad-Friendly)](./docs/DEPLOYMENT.md)
* [Adding New Providers](./docs/PROVIDERS.md)
* [Changelog](./CHANGELOG.md)

## Attribution & Legal Notice
* **TMDB:** This product uses the TMDB API but is not endorsed or certified by TMDB.
* **JustWatch:** Streaming availability data is provided by JustWatch via TMDB.
* **Nuvio Omniverse** hosts no copyrighted media files, bypasses no DRM or paywalls, and only integrates legal APIs, public-domain archives, and official distributor channels.
