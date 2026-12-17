import { PrismaClient } from '@prisma/client';
import path from 'path';
import { env } from '../config/env';
import { LocalDevRepository } from './localDevRepository';
import { PrismaRepository } from './prismaRepository';
import { IDataRepository } from './types';

export async function createDataRepository(): Promise<IDataRepository> {
  if (env.NODE_ENV === 'production' && env.DATA_STORE !== 'prisma') {
    const msg =
      '[DB] SECURITY/CONFIG ERROR: NODE_ENV="production" cannot run with DATA_STORE="local-json". Set DATA_STORE="prisma" and configure DATABASE_URL.';
    console.error(msg);
    throw new Error(msg);
  }

  if (env.DATA_STORE === 'prisma') {
    if (!env.DATABASE_URL) {
      const msg =
        '[DB] DATA_STORE="prisma" is configured, but DATABASE_URL is missing. Set DATABASE_URL in backend/.env or use DATA_STORE="local-json" for local development.';
      console.error(msg);
      throw new Error(msg);
    }

    const prisma = new PrismaClient();
    try {
      await prisma.$connect();
      console.info('[DB] Connected via Prisma ORM (PostgreSQL/Configured Provider).');
      return new PrismaRepository(prisma);
    } catch (error) {
      await prisma.$disconnect().catch(() => undefined);
      const detail = error instanceof Error ? error.message : String(error);
      const msg = `[DB] Failed to connect to PostgreSQL via Prisma (${detail}). Refusing to fall back silently to local-json while DATA_STORE="prisma".`;
      console.error(msg);
      throw new Error(msg);
    }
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
