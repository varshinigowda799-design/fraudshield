const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');

const authRoutes = require('./routes/authRoutes');
const transactionRoutes = require('./routes/transactionRoutes');
const alertRoutes = require('./routes/alertRoutes');
const investigationRoutes = require('./routes/investigationRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const { generalApiLimiter } = require('./middleware/rateLimitMiddleware');

const app = express();

// Trust reverse-proxy headers when deployed (Render, Railway, Nginx, etc.)
app.set('trust proxy', 1);

// Security headers
app.use(helmet());

// Normalize origin URLs (strip trailing slashes so CLIENT_URL=https://app.vercel.app/ still matches)
const normalizeOrigin = (url = '') => url.trim().replace(/\/+$/, '');
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
        return callback(null, true);
      }
      const corsError = new Error('Not allowed by CORS');
      corsError.statusCode = 403;
      return callback(corsError);
    },
    credentials: true,
  })
);

// Request parsing with safe payload limit
app.use(express.json({ limit: '1mb' }));

// Minimal HTTP logging (never logs request bodies or financial attributes)
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('tiny'));
}

app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    service: 'FraudShield API',
    status: 'running',
    healthEndpoint: '/api/health',
  });
});

app.get('/api/health', (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    service: 'FraudShield API',
    status: dbReady ? 'healthy' : 'degraded',
    database: dbReady ? 'connected' : 'disconnected',
    detectionEngine: 'explainable-rule-based',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', generalApiLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/investigations', investigationRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/settings', settingsRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
