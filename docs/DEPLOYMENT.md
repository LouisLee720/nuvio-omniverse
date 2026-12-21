# Cloud Deployment Guide (iPad-Friendly — No PC Required)

Nuvio Addons require a public **HTTPS** endpoint (`https://<your-host>/manifest.json`) so Nuvio on your iPad, iPhone, Android TV, or Desktop can reach the addon 24/7 without keeping a browser tab open.

> **Honest Hosting Notice:** No cloud provider guarantees permanent unlimited free hosting. Review each platform's current free-tier limits below before choosing.

---

## Option A: Render (Easiest from iPad Browser — No Credit Card)
* **Free Tier Limits (Dec 2026):** 750 free instance hours/month; sleeps after **15 minutes** of inactivity (~30–50s cold wake-up on first Nuvio load).
* **Steps:**
  1. Upload/push this repository to your GitHub account.
  2. Open [dashboard.render.com](https://dashboard.render.com) in Safari on your iPad → **New → Blueprint** → select your repo (auto-detects `render.yaml`).
  3. After first deploy completes, copy your live `https://<service>.onrender.com` URL and set it as the `BASE_URL` environment variable in Render → **Environment**.
  4. Paste `https://<service>.onrender.com/manifest.json` into **Nuvio → Settings → Addons → Add Addon**.

## Option B: Railway (Docker Auto-Deploy — No Credit Card)
* **Free Tier Limits (Dec 2026):** `$1/month` free usage allowance (+ `$5` 30-day trial); services sleep when idle. Paid Hobby plan is `$5/month`.
* **Steps:**
  1. Open [railway.app](https://railway.app) → **New Project → Deploy from GitHub Repo**.
  2. Railway automatically reads `railway.json` & `Dockerfile`.
  3. Set environment variables: `NODE_ENV=production`, `CONFIG_SECRET=<32+ random chars>`, `BASE_URL=https://<your-railway-domain>`.
  4. Generate a public domain in **Settings → Networking**.

## Option C: Google Cloud Run (Fastest Wake-Up ~1–2s)
* **Free Tier Limits:** Generous monthly Always-Free quota (2M requests, 180k vCPU-sec, 360k GiB-sec); requires GCP billing or Antigravity Starter Tier.
* **Deploy Command:**
  ```bash
  gcloud run deploy nuvio-omniverse \
    --source . \
    --region asia-southeast1 \
    --allow-unauthenticated \
    --set-env-vars "NODE_ENV=production,DEFAULT_REGION=VN,DEFAULT_LANGUAGE=vi-VN,CONFIG_SECRET=<32-char-secret>"
  ```
  Then update `BASE_URL` to the assigned `https://...run.app` URL.

## Option D: Fly.io (Singapore Edge Closest to Vietnam)
* **Free Tier Limits (Dec 2026):** `$5/month` Free plan allowance (requires card on file).
* Uses included `fly.toml` (`primary_region = "sin"`):
  ```bash
  fly launch --no-deploy
  fly secrets set CONFIG_SECRET="$(openssl rand -hex 32)" BASE_URL="https://nuvio-omniverse.fly.dev"
  fly deploy
  ```

---

## Required & Optional Environment Variables
See [.env.example](../.env.example). At minimum in production:
* `NODE_ENV=production`
* `CONFIG_SECRET` — **required**, minimum 32 random characters (never change once users generate encrypted manifest URLs).
* `BASE_URL` — your public HTTPS origin with no trailing slash (e.g. `https://nuvio-omniverse.onrender.com`).

### Health & Monitoring Endpoints
* `GET /healthz` — Liveness probe (`200 OK`)
* `GET /readyz` — Readiness probe + cache/provider summary
* `GET /api/health` — Detailed telemetry (secret-free)
* `GET /api/providers` — Live provider circuit breaker dashboard JSON
