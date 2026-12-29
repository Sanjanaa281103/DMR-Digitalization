import path from 'path';
import { env } from '../config/env';
import { LocalDevRepository } from './localDevRepository';
import { createProductionDataRepository } from './productionStoreFactory';
import { IDataRepository } from './types';

export { createProductionDataRepository };

/**
 * Development/test repository factory.
 * Production entrypoints import `createProductionDataRepository` directly without loading LocalDevRepository.
 */
export async function createDataRepository(): Promise<IDataRepository> {
  if (env.NODE_ENV === 'production' || env.DATA_STORE === 'prisma') {
    return createProductionDataRepository();
  }

  const devFile =
    env.NODE_ENV === 'test' ? null : path.resolve(process.cwd(), '.dev-data', 'dev-store.json');
  console.info(
    devFile
      ? `[DB] Using development local-json store at ${devFile}`
      : '[DB] Using in-memory test store'
  );
  return new LocalDevRepository({ persistPath: devFile });
}
