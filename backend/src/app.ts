import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import {
  createProductionIntegrationRegistry,
  IntegrationRegistry
} from './integrations/productionRegistry';
import { AuthRateLimitConfig } from './middleware/authRateLimit';
import { errorHandler } from './middleware/errorHandler';
import { IDataRepository } from './repositories/types';
import { createApiRouter } from './routes';

function parseTrustProxy(raw?: string): boolean | number | string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  return trimmed;
}

export function createApp(
  repo: IDataRepository,
  integrations?: IntegrationRegistry,
  options?: { authRateLimit?: AuthRateLimitConfig }
): express.Express {
  const app = express();
  const registry = integrations ?? createProductionIntegrationRegistry(repo, env);

  const trustProxy = parseTrustProxy(env.TRUST_PROXY);
  if (trustProxy !== undefined) {
    app.set('trust proxy', trustProxy);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
      exposedHeaders: ['Content-Disposition', 'X-Export-Row-Count']
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Prevent browsers/proxies from caching authenticated API responses across sign-out or Back navigation
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use('/api', createApiRouter(repo, registry, options));

  app.use(errorHandler);
  return app;
}
