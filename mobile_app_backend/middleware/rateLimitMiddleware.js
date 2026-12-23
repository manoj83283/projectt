const attempts = new Map();

export const createRateLimit = ({
  windowMs = 15 * 60 * 1000,
  max = 100,
  keyPrefix = "rate",
} = {}) => {
  return (req, res, next) => {
    const key =
      `${keyPrefix}:${req.ip}:${req.originalUrl}`;
    const now = Date.now();
    const entry = attempts.get(key);

    if (!entry || entry.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= max) {
      return res.status(429).json({
        success: false,
        message: "Too many requests. Please try again later.",
        retryAfter:
          Math.ceil((entry.resetAt - now) / 1000),
      });
    }

    entry.count += 1;
    return next();
  };
};
