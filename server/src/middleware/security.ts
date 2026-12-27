import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import type { Express } from 'express';
import { config } from '../config.js';

export function applySecurityMiddleware(app: Express): void {
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false, // Allows local mock portal inline styles for Playwright testing
    })
  );

  const allowedOrigins = config.clientUrl.split(',').map((o) => o.trim());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || (config.nodeEnv !== 'production' && origin === 'null')) return callback(null, true);
        const isLocalDevelopmentOrigin =
          config.nodeEnv !== 'production' &&
          (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'));
        if (allowedOrigins.includes(origin) || isLocalDevelopmentOrigin) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  const limiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down and try again shortly.' },
  });

  app.use('/api/', limiter);
}
