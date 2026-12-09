import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { createIntegrationRegistry, IntegrationRegistry } from './integrations/registry';
import { errorHandler } from './middleware/errorHandler';
import { IDataRepository } from './repositories/types';
import { createApiRouter } from './routes';

export function createApp(
  repo: IDataRepository,
  integrations?: IntegrationRegistry
): express.Express {
  const app = express();
  const registry = integrations ?? createIntegrationRegistry(repo);

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter(repo, registry));

  app.use(errorHandler);
  return app;
}
