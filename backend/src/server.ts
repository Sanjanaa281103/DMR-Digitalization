import { Server } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import {
  createProductionIntegrationRegistry,
  IntegrationRegistry
} from './integrations/productionRegistry';
import { createProductionDataRepository } from './repositories/productionStoreFactory';
import { IDataRepository } from './repositories/types';

export interface ServerBootstrapOptions {
  port?: number;
  host?: string;
  listen?: boolean;
  createProductionRepo?: () => Promise<IDataRepository>;
  createProductionIntegrations?: (repo: IDataRepository) => IntegrationRegistry;
}

export async function bootstrap(options: ServerBootstrapOptions = {}): Promise<{
  app: ReturnType<typeof createApp>;
  server?: Server;
}> {
  let repo: IDataRepository;
  let integrations: IntegrationRegistry;

  if (env.NODE_ENV === 'production') {
    repo = await (options.createProductionRepo ?? createProductionDataRepository)();
    integrations = options.createProductionIntegrations
      ? options.createProductionIntegrations(repo)
      : createProductionIntegrationRegistry(repo, env);
  } else {
    // Non-production dev server dynamically loads dev-only store and adapter factories
    const [{ createDataRepository }, { createIntegrationRegistry }] = await Promise.all([
      import('./repositories/storeFactory'),
      import('./integrations/registry')
    ]);
    repo = await createDataRepository();
    integrations = createIntegrationRegistry(repo, env);
  }

  const app = createApp(repo, integrations);
  let server: Server | undefined;

  if (options.listen !== false) {
    const listenPort = options.port ?? env.PORT;
    await new Promise<void>((resolve, reject) => {
      const onListening = () => {
        const address = server?.address();
        const activePort = typeof address === 'object' && address ? address.port : listenPort;
        console.info(
          `[GPS Part Change API] Listening on http://localhost:${activePort} (nodeEnv=${env.NODE_ENV}, dataStore=${repo.kind}, authMode=${env.AUTH_MODE})`
        );
        resolve();
      };
      server = options.host
        ? app.listen(listenPort, options.host, onListening)
        : app.listen(listenPort, onListening);
      server.on('error', reject);
    });
  }

  return { app, server };
}

if (!process.env.VITEST) {
  bootstrap().catch((err) => {
    console.error('[GPS Part Change API] Failed to start:', err);
    process.exit(1);
  });
}
