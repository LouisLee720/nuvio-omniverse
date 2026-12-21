/**
 * Lightweight sliding-window per-IP rate limiter middleware.
 * Protects backend endpoints and upstream API quotas without external Redis requirements.
 */

export function createRateLimiter(options = {}) {
  const windowMs = options.windowMs || 60000;
  const maxRequests = options.maxRequests || 120;
  const exemptPaths = new Set(options.exemptPaths || ['/healthz']);

  /** @type {Map<string, number[]>} */
  const buckets = new Map();
  let lastPruneAt = Date.now();

  function prune(now) {
    if (now - lastPruneAt < windowMs) return;
    lastPruneAt = now;
    const cutoff = now - windowMs;
    for (const [ip, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(ip);
      } else {
        buckets.set(ip, fresh);
      }
    }
  }

  return function rateLimiter(req, res, next) {
    if (exemptPaths.has(req.path)) {
      return next();
    }

    const now = Date.now();
    prune(now);

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const cutoff = now - windowMs;
    const existing = (buckets.get(ip) || []).filter((t) => t > cutoff);

    res.setHeader('X-RateLimit-Limit', String(maxRequests));

    if (existing.length >= maxRequests) {
      const oldest = existing[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please wait before retrying.',
          retryAfterSeconds: retryAfterSec,
        },
      });
    }

    existing.push(now);
    buckets.set(ip, existing);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - existing.length)));
    return next();
  };
}
