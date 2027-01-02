import { Server } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import {
  createProductionIntegrationRegistry,
  IntegrationRegistry
} from './integrations/productionRegistry';
import { createProductionDataRepository } from './repositories/productionStoreFactory';
import { IDataRepository } from './repositories/types';
import { flushPendingNotifications } from './services/notificationHelper';

const DEFAULT_AUTH_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const SHUTDOWN_HTTP_TIMEOUT_MS = 10_000;

export interface ServerBootstrapOptions {
  port?: number;
  host?: string;
  listen?: boolean;
  registerShutdownHandlers?: boolean;
  authCleanupIntervalMs?: number;
  createProductionRepo?: () => Promise<IDataRepository>;
  createProductionIntegrations?: (repo: IDataRepository) => IntegrationRegistry;
}

export async function bootstrap(options: ServerBootstrapOptions = {}): Promise<{
  app: ReturnType<typeof createApp>;
  server?: Server;
  shutdown: () => Promise<void>;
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
  let cleanupTimer: NodeJS.Timeout | undefined;
  let shutdownPromise: Promise<void> | null = null;

  const shouldRunCleanup =
    Boolean(repo.pruneExpiredAuthRecords) &&
    (options.authCleanupIntervalMs !== undefined
      ? options.authCleanupIntervalMs > 0
      : options.listen !== false && !process.env.VITEST);

  if (shouldRunCleanup && repo.pruneExpiredAuthRecords) {
    const intervalMs = options.authCleanupIntervalMs ?? DEFAULT_AUTH_CLEANUP_INTERVAL_MS;
    const runPrune = () => {
      void repo.pruneExpiredAuthRecords?.().catch((err) => {
        console.error('[Auth Cleanup Error]', {
          error: err instanceof Error ? err.message : String(err)
        });
      });
    };
    cleanupTimer = setInterval(runPrune, intervalMs);
    cleanupTimer.unref?.();
  }

  const onSigInt = () => {
    void shutdownAndExit('SIGINT');
  };
  const onSigTerm = () => {
    void shutdownAndExit('SIGTERM');
  };

  const shutdown = (): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);

      if (cleanupTimer) {
        clearInterval(cleanupTimer);
        cleanupTimer = undefined;
      }

      if (server && server.listening) {
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, SHUTDOWN_HTTP_TIMEOUT_MS);
          timeout.unref?.();
          server?.close(() => {
            clearTimeout(timeout);
            resolve();
          });
        });
      }

      await flushPendingNotifications(5_000);
      if (repo.close) {
        await repo.close();
      }
    })();
    return shutdownPromise;
  };

  const shutdownAndExit = async (signal: 'SIGINT' | 'SIGTERM') => {
    console.info(`[GPS Part Change API] Received ${signal}. Starting graceful shutdown...`);
    try {
      await shutdown();
      console.info('[GPS Part Change API] Graceful shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('[GPS Part Change API] Graceful shutdown failed:', err);
      process.exit(1);
    }
  };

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
        ? app.listen(listenPort, options.host, 1024, onListening)
        : app.listen(listenPort, '0.0.0.0', 1024, onListening);
      server.keepAliveTimeout = 65_000;
      server.headersTimeout = 66_000;
      server.requestTimeout = 60_000;
      server.on('error', reject);
    });
  }

  const shouldRegisterSignals =
    options.registerShutdownHandlers ?? (!process.env.VITEST && options.listen !== false);
  if (shouldRegisterSignals) {
    process.once('SIGINT', onSigInt);
    process.once('SIGTERM', onSigTerm);
  }

  return { app, server, shutdown };
}

if (!process.env.VITEST) {
  bootstrap().catch((err) => {
    console.error('[GPS Part Change API] Failed to start:', err);
    process.exit(1);
  });
}
