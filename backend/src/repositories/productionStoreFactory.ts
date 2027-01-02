import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { PrismaRepository } from './prismaRepository';
import { IDataRepository } from './types';

export const REQUIRED_PRODUCTION_SCHEMA_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  AuthSession: ['authMode'],
  PasswordResetToken: ['purpose', 'failedAttempts'],
  AuthRateLimit: ['key', 'count', 'windowStart', 'expiresAt', 'updatedAt'],
  DropdownOption: [
    'id',
    'fieldKey',
    'value',
    'normalizedValue',
    'isActive',
    'createdById',
    'createdAt',
    'updatedAt'
  ],
  IdempotencyKey: ['key', 'requestId', 'expiresAt', 'createdAt']
};

export interface ProductionPrismaClientLike {
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
}

interface InformationSchemaColumnRow {
  table_name: string;
  column_name: string;
}

/**
 * Read-only startup guard verifying that required tables and columns from
 * migrations 0001-0004 are present before the production API can report healthy.
 */
export async function validateProductionDatabaseSchema(
  prisma: Pick<ProductionPrismaClientLike, '$queryRaw'>
): Promise<void> {
  const requiredTables = Object.keys(REQUIRED_PRODUCTION_SCHEMA_COLUMNS);
  const rows = await prisma.$queryRaw<InformationSchemaColumnRow[]>(Prisma.sql`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name IN (${Prisma.join(requiredTables)})
  `);

  const columnsByTable = new Map<string, Set<string>>();
  for (const row of rows ?? []) {
    let columns = columnsByTable.get(row.table_name);
    if (!columns) {
      columns = new Set<string>();
      columnsByTable.set(row.table_name, columns);
    }
    columns.add(row.column_name);
  }

  const missing: string[] = [];
  for (const [tableName, requiredColumns] of Object.entries(REQUIRED_PRODUCTION_SCHEMA_COLUMNS)) {
    const presentColumns = columnsByTable.get(tableName);
    if (!presentColumns) {
      missing.push(`table "${tableName}"`);
      continue;
    }
    for (const columnName of requiredColumns) {
      if (!presentColumns.has(columnName)) {
        missing.push(`column "${tableName}.${columnName}"`);
      }
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `[DB] SCHEMA/MIGRATION ERROR: Missing required PostgreSQL schema objects (${missing.join(', ')}). Inspect schema and migration history before applying pending Prisma migrations.`
    );
  }
}

/**
 * Production-only data repository factory with zero local-json or seed-data dependencies.
 * Fails closed unless DATA_STORE="prisma", DATABASE_URL is configured, PostgreSQL connects cleanly,
 * and required schema tables/columns are present.
 */
export async function createProductionDataRepository(options?: {
  prismaClient?: ProductionPrismaClientLike;
}): Promise<IDataRepository> {
  if (env.DATA_STORE !== 'prisma') {
    const msg =
      '[DB] SECURITY/CONFIG ERROR: NODE_ENV="production" cannot run with DATA_STORE="local-json". Set DATA_STORE="prisma" and configure DATABASE_URL.';
    console.error(msg);
    throw new Error(msg);
  }

  if (!env.DATABASE_URL) {
    const msg =
      '[DB] DATA_STORE="prisma" is configured, but DATABASE_URL is missing. Set DATABASE_URL in backend/.env or use DATA_STORE="local-json" for local development.';
    console.error(msg);
    throw new Error(msg);
  }

  const prisma: ProductionPrismaClientLike = options?.prismaClient ?? new PrismaClient();
  try {
    await prisma.$connect();
    await validateProductionDatabaseSchema(prisma);
    console.info(
      '[DB] Connected via Prisma ORM (PostgreSQL/Configured Provider) and verified required production schema.'
    );
    return new PrismaRepository(prisma as PrismaClient);
  } catch (error) {
    await prisma.$disconnect().catch(() => undefined);
    const detail = error instanceof Error ? error.message : String(error);
    const msg = `[DB] Failed to connect to PostgreSQL via Prisma (${detail}). Refusing to fall back silently to local-json while DATA_STORE="prisma".`;
    console.error(msg);
    throw new Error(msg);
  }
}
