const rateLimit = require('express-rate-limit');

const toPositiveInt = (val, fallback) => {
  const parsed = parseInt(val, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const createLimiter = ({ windowMs, max, message, skip }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        message,
      });
    },
  });

const generalApiLimiter = createLimiter({
  windowMs: toPositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: toPositiveInt(process.env.RATE_LIMIT_MAX_REQUESTS, 300),
  message: 'Too many requests from this IP. Please try again later.',
  skip: (req) => req.path === '/health',
});

const loginLimiter = createLimiter({
  windowMs: toPositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: toPositiveInt(process.env.LOGIN_RATE_LIMIT_MAX, 10),
  message: 'Too many login attempts. Please try again after some time.',
});

const registerLimiter = createLimiter({
  windowMs: toPositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: toPositiveInt(process.env.REGISTER_RATE_LIMIT_MAX, 5),
  message: 'Too many registration attempts. Please try again after some time.',
});

const passwordResetLimiter = createLimiter({
  windowMs: toPositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: toPositiveInt(process.env.PASSWORD_RESET_RATE_LIMIT_MAX, 5),
  message: 'Too many password reset requests. Please try again later.',
});

module.exports = {
  generalApiLimiter,
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
};
