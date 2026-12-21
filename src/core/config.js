/**
 * Centralized environment configuration & AES-256-GCM stateless user config tokens.
 * User-supplied BYOK keys travel encrypted in /:config/manifest.json URLs and are
 * never persisted unencrypted or exposed in client-side code.
 */

import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const VALID_REGIONS = /^[A-Z]{2}$/;
const VALID_LANGUAGES = /^[a-z]{2}(?:-[A-Z]{2})?$/;
const VALID_PARENTAL_RATINGS = new Set(['all', 'G', 'PG', 'PG-13', 'R', 'NC-17']);
const VALID_AI_PROVIDERS = new Set(['', 'gemini', 'openai']);

function parsePositiveInt(raw, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const num = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num) || num < min || num > max) return fallback;
  return num;
}

function parseBool(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const norm = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(norm)) return true;
  if (['0', 'false', 'no', 'off'].includes(norm)) return false;
  return fallback;
}

function cleanString(raw, maxLen = 256) {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

export function loadConfig(env = process.env) {
  const nodeEnv = cleanString(env.NODE_ENV, 32) || 'development';
  const isProd = nodeEnv === 'production';

  let configSecret = cleanString(env.CONFIG_SECRET, 256);
  let ephemeralSecret = false;

  if (!configSecret) {
    if (isProd) {
      throw new Error('CONFIG_SECRET environment variable is required in production (min 32 characters).');
    }
    configSecret = crypto.randomBytes(32).toString('hex');
    ephemeralSecret = true;
  } else if (isProd && configSecret.length < 32) {
    throw new Error('CONFIG_SECRET must be at least 32 characters in production.');
  }

  const port = parsePositiveInt(env.PORT, 7000, 1, 65535);
  const host = cleanString(env.HOST, 128) || '0.0.0.0';
  const inferredCloudUrl =
    cleanString(env.RENDER_EXTERNAL_URL, 512) ||
    (cleanString(env.RAILWAY_PUBLIC_DOMAIN, 256) ? `https://${cleanString(env.RAILWAY_PUBLIC_DOMAIN, 256)}` : '') ||
    (cleanString(env.FLY_APP_NAME, 128) ? `https://${cleanString(env.FLY_APP_NAME, 128)}.fly.dev` : '');
  const baseUrlRaw = cleanString(env.BASE_URL, 512) || inferredCloudUrl || `http://localhost:${port}`;
  const baseUrl = baseUrlRaw.replace(/\/+$/, '');

  const defaultRegion = VALID_REGIONS.test(cleanString(env.DEFAULT_REGION, 4).toUpperCase())
    ? cleanString(env.DEFAULT_REGION, 4).toUpperCase()
    : 'VN';
  const defaultLanguage = VALID_LANGUAGES.test(cleanString(env.DEFAULT_LANGUAGE, 10))
    ? cleanString(env.DEFAULT_LANGUAGE, 10)
    : 'vi-VN';

  const aiProviderRaw = cleanString(env.AI_PROVIDER, 32).toLowerCase();
  const aiProvider = VALID_AI_PROVIDERS.has(aiProviderRaw) ? aiProviderRaw : '';

  return Object.freeze({
    appName: 'Nuvio Omniverse',
    appVersion: '1.0.0',
    addonId: 'org.nuvio.omniverse',
    nodeEnv,
    isProd,
    host,
    port,
    baseUrl,
    logLevel: cleanString(env.LOG_LEVEL, 16).toLowerCase() || (isProd ? 'info' : 'debug'),
    configSecret,
    ephemeralSecret,
    defaults: Object.freeze({
      region: defaultRegion,
      language: defaultLanguage,
      freeOnly: true,
      includeExternalLinks: false, // Safer default for NuvioMobile issue #1466
      parentalRating: 'all',
      preferredSubLangs: Object.freeze(['vie', 'eng']),
    }),
    cache: Object.freeze({
      enableDisk: parseBool(env.ENABLE_DISK_CACHE, true),
      dir: path.resolve(cleanString(env.CACHE_DIR, 512) || './.cache'),
      maxEntries: parsePositiveInt(env.CACHE_MAX_ENTRIES, 2000, 50, 50000),
    }),
    http: Object.freeze({
      timeoutMs: parsePositiveInt(env.UPSTREAM_TIMEOUT_MS, 8000, 1000, 30000),
      maxRetries: parsePositiveInt(env.UPSTREAM_MAX_RETRIES, 2, 0, 5),
      userAgent: 'NuvioOmniverse/1.0.0 (+https://github.com/nuvio-omniverse)',
    }),
    rateLimit: Object.freeze({
      windowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60000, 1000, 3600000),
      maxRequests: parsePositiveInt(env.RATE_LIMIT_MAX, 120, 5, 10000),
    }),
    keys: Object.freeze({
      tmdbApiKey: cleanString(env.TMDB_API_KEY, 256),
      tmdbReadAccessToken: cleanString(env.TMDB_READ_ACCESS_TOKEN, 512),
      youtubeApiKey: cleanString(env.YOUTUBE_API_KEY, 256),
      opensubtitlesApiKey: cleanString(env.OPENSUBTITLES_API_KEY, 256),
      aiProvider,
      aiApiKey: cleanString(env.AI_API_KEY, 256),
      aiBaseUrl: cleanString(env.AI_BASE_URL, 512),
      aiModel: cleanString(env.AI_MODEL, 128),
    }),
  });
}

function deriveAesKey(secret) {
  return crypto.createHash('sha256').update(String(secret), 'utf8').digest();
}

/**
 * Validates and normalizes user-configurable addon settings.
 */
export function sanitizeUserConfig(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }

  const clean = {};

  if (typeof input.region === 'string') {
    const r = input.region.trim().toUpperCase();
    if (VALID_REGIONS.test(r)) clean.region = r;
  }

  if (typeof input.language === 'string') {
    const l = input.language.trim();
    if (VALID_LANGUAGES.test(l)) clean.language = l;
  }

  if (typeof input.freeOnly === 'boolean') {
    clean.freeOnly = input.freeOnly;
  }

  if (typeof input.includeExternalLinks === 'boolean') {
    clean.includeExternalLinks = input.includeExternalLinks;
  }

  if (typeof input.parentalRating === 'string' && VALID_PARENTAL_RATINGS.has(input.parentalRating)) {
    clean.parentalRating = input.parentalRating;
  }

  if (Array.isArray(input.preferredSubLangs)) {
    const langs = input.preferredSubLangs
      .filter((s) => typeof s === 'string' && /^[a-z]{2,3}$/i.test(s.trim()))
      .map((s) => s.trim().toLowerCase())
      .slice(0, 6);
    if (langs.length > 0) clean.preferredSubLangs = [...new Set(langs)];
  }

  // Optional BYOK keys (never echoed back in plaintext)
  const optionalKeys = [
    ['tmdbApiKey', 256],
    ['tmdbReadAccessToken', 512],
    ['youtubeApiKey', 256],
    ['opensubtitlesApiKey', 256],
    ['aiApiKey', 256],
    ['aiModel', 128],
  ];
  for (const [field, maxLen] of optionalKeys) {
    const val = cleanString(input[field], maxLen);
    if (val) clean[field] = val;
  }

  if (typeof input.aiProvider === 'string') {
    const p = input.aiProvider.trim().toLowerCase();
    if (VALID_AI_PROVIDERS.has(p) && p) clean.aiProvider = p;
  }

  return clean;
}

/**
 * Encrypts user configuration into a compact, tamper-evident URL token (AES-256-GCM).
 */
export function encodeUserConfig(userConfig, secret) {
  const sanitized = sanitizeUserConfig(userConfig);
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const plaintext = Buffer.from(JSON.stringify(sanitized), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Format: [version=1 (1B)] [iv (12B)] [authTag (16B)] [ciphertext]
  const payload = Buffer.concat([Buffer.from([1]), iv, authTag, encrypted]);
  return payload.toString('base64url');
}

/**
 * Decrypts and validates a user configuration token. Throws on tampering or corruption.
 */
export function decodeUserConfig(token, secret) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 4096) {
    throw new Error('Invalid configuration token format.');
  }

  const raw = Buffer.from(token, 'base64url');
  if (raw.length < 30 || raw[0] !== 1) {
    throw new Error('Unsupported configuration token version.');
  }

  const iv = raw.subarray(1, 13);
  const authTag = raw.subarray(13, 29);
  const ciphertext = raw.subarray(29);

  const key = deriveAesKey(secret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const parsed = JSON.parse(decrypted.toString('utf8'));
  return sanitizeUserConfig(parsed);
}

/**
 * Merges server defaults with an optional decrypted user config.
 */
export function resolveEffectiveConfig(appConfig, userConfig = {}) {
  return {
    region: userConfig.region || appConfig.defaults.region,
    language: userConfig.language || appConfig.defaults.language,
    freeOnly: userConfig.freeOnly ?? appConfig.defaults.freeOnly,
    includeExternalLinks: userConfig.includeExternalLinks ?? appConfig.defaults.includeExternalLinks,
    parentalRating: userConfig.parentalRating || appConfig.defaults.parentalRating,
    preferredSubLangs: userConfig.preferredSubLangs || appConfig.defaults.preferredSubLangs,
    keys: {
      tmdbApiKey: userConfig.tmdbApiKey || appConfig.keys.tmdbApiKey,
      tmdbReadAccessToken: userConfig.tmdbReadAccessToken || appConfig.keys.tmdbReadAccessToken,
      youtubeApiKey: userConfig.youtubeApiKey || appConfig.keys.youtubeApiKey,
      opensubtitlesApiKey: userConfig.opensubtitlesApiKey || appConfig.keys.opensubtitlesApiKey,
      aiProvider: userConfig.aiProvider || appConfig.keys.aiProvider,
      aiApiKey: userConfig.aiApiKey || appConfig.keys.aiApiKey,
      aiBaseUrl: appConfig.keys.aiBaseUrl,
      aiModel: userConfig.aiModel || appConfig.keys.aiModel,
    },
  };
}

/**
 * Safe public summary for /api/health — NEVER includes secret values.
 */
export function getPublicConfigSummary(appConfig) {
  return {
    appName: appConfig.appName,
    appVersion: appConfig.appVersion,
    nodeEnv: appConfig.nodeEnv,
    defaults: appConfig.defaults,
    optionalIntegrations: {
      tmdbConfigured: Boolean(appConfig.keys.tmdbApiKey || appConfig.keys.tmdbReadAccessToken),
      youtubeDataApiConfigured: Boolean(appConfig.keys.youtubeApiKey),
      opensubtitlesRestConfigured: Boolean(appConfig.keys.opensubtitlesApiKey),
      aiConfigured: Boolean(appConfig.keys.aiApiKey && appConfig.keys.aiProvider),
    },
    diskCacheEnabled: appConfig.cache.enableDisk,
  };
}
