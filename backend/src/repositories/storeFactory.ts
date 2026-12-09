import { PrismaClient } from '@prisma/client';
import path from 'path';
import { env } from '../config/env';
import { LocalDevRepository } from './localDevRepository';
import { PrismaRepository } from './prismaRepository';
import { IDataRepository } from './types';

export async function createDataRepository(): Promise<IDataRepository> {
  if (env.DATA_STORE === 'prisma' && env.DATABASE_URL) {
    const prisma = new PrismaClient();
    try {
      await prisma.$connect();
      console.info('[DB] Connected via Prisma ORM (PostgreSQL/Configured Provider).');
      return new PrismaRepository(prisma);
    } catch (error) {
      await prisma.$disconnect().catch(() => undefined);
      console.warn(
        '[DB] PostgreSQL via Prisma unavailable in this local environment; falling back to seeded local-json store for development.',
        error instanceof Error ? error.message : error
      );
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
