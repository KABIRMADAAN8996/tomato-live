function createRateLimiter(options = {}) {
  const windowMs = Number(options.windowMs || process.env.RATE_LIMIT_WINDOW_MS || 60000);
  const max = Number(options.max || process.env.RATE_LIMIT_MAX || 120);
  const hits = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, windowMs);
  cleanup.unref();

  return (req, res, next) => {
    if (req.path === "/health" || req.path.startsWith("/api/payments/webhook")) {
      return next();
    }

    const key = (req.user && req.user.sub) || req.ip || "unknown";
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - recent.length)));

    if (recent.length >= max) {
      const retryAfterSec = Math.ceil((windowMs - (now - recent[0])) / 1000);
      res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
      return res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: `Too many requests. Retry in ${Math.max(1, retryAfterSec)}s.`,
        },
      });
    }

    recent.push(now);
    hits.set(key, recent);
    return next();
  };
}

module.exports = { createRateLimiter };
