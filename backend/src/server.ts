import { createApp } from './app';
import { env } from './config/env';
import { createDataRepository } from './repositories/storeFactory';

async function bootstrap() {
  const repo = await createDataRepository();
  const app = createApp(repo);

  app.listen(env.PORT, () => {
    console.info(
      `[GPS Part Change API] Listening on http://localhost:${env.PORT} (dataStore=${repo.kind}, authMode=${env.AUTH_MODE})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[GPS Part Change API] Failed to start:', err);
  process.exit(1);
});
