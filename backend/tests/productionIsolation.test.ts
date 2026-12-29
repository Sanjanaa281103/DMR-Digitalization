import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../src/config/env';
import { createIntegrationRegistry, createProductionIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { PrismaRepository } from '../src/repositories/prismaRepository';
import {
  ProductionPrismaClientLike,
  REQUIRED_PRODUCTION_SCHEMA_COLUMNS
} from '../src/repositories/productionStoreFactory';
import { createDataRepository, createProductionDataRepository } from '../src/repositories/storeFactory';
import { bootstrap } from '../src/server';

describe('Phase 3 Production Isolation & Fail-Closed Configuration', () => {
  it('excludes static dev-repository and mock-adapter imports from production runtime entrypoints', () => {
    const srcRoot = path.resolve(__dirname, '../src');
    const prodRuntimeFiles = [
      'server.ts',
      'app.ts',
      'repositories/productionStoreFactory.ts',
      'repositories/prismaRepository.ts',
      'repositories/types.ts',
      'integrations/productionRegistry.ts',
      'integrations/interfaces.ts',
      'config/env.ts',
      'services/stageEligibility.ts',
      'controllers/supportController.ts',
      'controllers/authController.ts',
      'routes/index.ts'
    ];

    const forbiddenPatterns = [
      /from\s+['"][^'"]*localDevRepository['"]/,
      /from\s+['"][^'"]*seedData['"]/,
      /from\s+['"][^'"]*mockEmployeeDirectory['"]/,
      /from\s+['"][^'"]*mockNotificationService['"]/,
      /from\s+['"][^'"]*mockPartMaster['"]/,
      /from\s+['"][^'"]*integrations\/registry['"]/,
      /from\s+['"][^'"]*repositories\/storeFactory['"]/,
      /DEV_STAGE12_TEST_APPROVER/
    ];

    for (const rel of prodRuntimeFiles) {
      const content = fs.readFileSync(path.join(srcRoot, rel), 'utf8');
      for (const pattern of forbiddenPatterns) {
        expect(content).not.toMatch(pattern);
      }
    }
  });

  it('keeps compiled dist/ production server and factories free of dev/mock module requires when built', () => {
    const distRoot = path.resolve(__dirname, '../dist');
    if (!fs.existsSync(distRoot)) {
      return;
    }
    const pureProdFiles = [
      'app.js',
      'repositories/productionStoreFactory.js',
      'repositories/prismaRepository.js',
      'integrations/productionRegistry.js'
    ];
    for (const rel of pureProdFiles) {
      const js = fs.readFileSync(path.join(distRoot, rel), 'utf8');
      expect(js).not.toMatch(
        /localDevRepository|seedData|mockEmployeeDirectory|mockPartMaster|mockNotificationService/
      );
    }

    const serverJs = fs.readFileSync(path.join(distRoot, 'server.js'), 'utf8');
    expect(serverJs).not.toMatch(
      /localDevRepository|seedData|mockEmployeeDirectory|mockPartMaster|mockNotificationService/
    );
    // In server.js, non-production dynamic import appears ONLY inside the NODE_ENV !== 'production' branch
    expect(serverJs.indexOf('productionStoreFactory')).toBeGreaterThan(-1);
    expect(serverJs.indexOf('productionRegistry')).toBeGreaterThan(-1);
    expect(serverJs.indexOf("NODE_ENV === 'production'")).toBeGreaterThan(-1);
  });

  it('removes legacy mock CRUD methods from PrismaRepository and IDataRepository while keeping LocalDevRepository test support', () => {
    const prismaRepo = new PrismaRepository({} as any) as unknown as Record<string, unknown>;
    expect(prismaRepo.createMockUser).toBeUndefined();
    expect(prismaRepo.listMockParts).toBeUndefined();
    expect(prismaRepo.getMockPartByNumber).toBeUndefined();
    expect(prismaRepo.upsertMockPart).toBeUndefined();

    const devRepo = new LocalDevRepository({ persistPath: null });
    expect(typeof devRepo.createMockUser).toBe('function');
    expect(typeof devRepo.listMockParts).toBe('function');
  });

  it('blocks mock adapters when paired with PrismaRepository or NODE_ENV=production', async () => {
    const fakePrismaRepo = new PrismaRepository({} as any);
    const localRepo = new LocalDevRepository({ persistPath: null });

    const nonProdWithMockPartAndPrisma = parseEnv({
      NODE_ENV: 'development',
      DATA_STORE: 'prisma',
      AUTH_MODE: 'password',
      DIRECTORY_ADAPTER: 'mock',
      PART_MASTER_ADAPTER: 'mock',
      NOTIFICATION_ADAPTER: 'mock'
    });
    expect(() => createIntegrationRegistry(fakePrismaRepo, nonProdWithMockPartAndPrisma)).toThrow(
      /PART_MASTER_ADAPTER="mock" requires LocalDevRepository/
    );

    const validProdEnv = parseEnv({
      NODE_ENV: 'production',
      DATA_STORE: 'prisma',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db?schema=public',
      AUTH_MODE: 'password',
      DIRECTORY_ADAPTER: 'api',
      DIRECTORY_API_URL: 'https://dir.company.example/employees',
      PART_MASTER_ADAPTER: 'api',
      PART_MASTER_API_URL: 'https://parts.company.example/parts',
      PART_MASTER_API_KEY: 'prod-key-placeholder',
      NOTIFICATION_ADAPTER: 'smtp',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'false'
    });

    expect(() => createProductionIntegrationRegistry(localRepo, validProdEnv)).toThrow(
      /Mock local-json data store cannot be used in production/
    );
    expect(() => createProductionIntegrationRegistry(fakePrismaRepo, { ...validProdEnv, DIRECTORY_ADAPTER: 'mock' })).toThrow(
      /DIRECTORY_ADAPTER="mock" cannot be used in production/
    );
    expect(() => createProductionIntegrationRegistry(fakePrismaRepo, { ...validProdEnv, PART_MASTER_ADAPTER: 'mock' })).toThrow(
      /PART_MASTER_ADAPTER="mock" cannot be used in production/
    );
    expect(() => createProductionIntegrationRegistry(fakePrismaRepo, { ...validProdEnv, NOTIFICATION_ADAPTER: 'mock' })).toThrow(
      /NOTIFICATION_ADAPTER="mock" cannot be used in production/
    );
    expect(() =>
      createProductionIntegrationRegistry(fakePrismaRepo, {
        ...validProdEnv,
        SMTP_TEST_MODE: 'true',
        SMTP_TEST_RECIPIENT: 'tester@company.example'
      })
    ).toThrow(/SMTP_TEST_MODE cannot be enabled when NODE_ENV="production"/);

    // Production factory constructs cleanly using ONLY real services
    const prodRegistry = createProductionIntegrationRegistry(fakePrismaRepo, validProdEnv);
    expect(prodRegistry.directory.adapterName).toContain('ApiEmployeeDirectoryService');
    expect(prodRegistry.partMaster.adapterName).toContain('ApiGpsPartMasterService');
    expect(prodRegistry.notifications.adapterName).toContain('CompanyEmailNotificationService');
    expect(prodRegistry.auth.adapterName).toContain('EmployeePasswordAuthService');

    // createProductionDataRepository refuses local-json and missing DATABASE_URL
    const { env } = await import('../src/config/env');
    const prevStore = env.DATA_STORE;
    const prevUrl = env.DATABASE_URL;
    try {
      (env as any).DATA_STORE = 'local-json';
      await expect(createProductionDataRepository()).rejects.toThrow(/DATA_STORE="local-json"/);
      (env as any).DATA_STORE = 'prisma';
      (env as any).DATABASE_URL = '';
      await expect(createDataRepository()).rejects.toThrow(/DATABASE_URL is missing/);
    } finally {
      (env as any).DATA_STORE = prevStore;
      (env as any).DATABASE_URL = prevUrl;
    }
  });

  it('guards prisma seed/import CLI scripts from running in NODE_ENV=production', () => {
    const prismaDir = path.resolve(__dirname, '../prisma');
    expect(fs.readFileSync(path.join(prismaDir, 'seed.ts'), 'utf8')).toMatch(
      /NODE_ENV === 'production'/
    );
    expect(fs.readFileSync(path.join(prismaDir, 'importDevStore.ts'), 'utf8')).toMatch(
      /NODE_ENV === 'production'/
    );
    expect(fs.readFileSync(path.join(prismaDir, 'updateUnactivatedTempPassword.ts'), 'utf8')).toMatch(
      /NODE_ENV === 'production'/
    );
  });

  it('validates required production schema tables and columns without requiring AuthSession.purpose', async () => {
    expect(REQUIRED_PRODUCTION_SCHEMA_COLUMNS.AuthSession).toContain('authMode');
    expect(REQUIRED_PRODUCTION_SCHEMA_COLUMNS.AuthSession).not.toContain('purpose');
    expect(REQUIRED_PRODUCTION_SCHEMA_COLUMNS.PasswordResetToken).toEqual(
      expect.arrayContaining(['purpose', 'failedAttempts'])
    );
    expect(REQUIRED_PRODUCTION_SCHEMA_COLUMNS.AuthRateLimit).toEqual(
      expect.arrayContaining(['key', 'count', 'windowStart', 'expiresAt', 'updatedAt'])
    );
    expect(REQUIRED_PRODUCTION_SCHEMA_COLUMNS.DropdownOption).toEqual(
      expect.arrayContaining([
        'id',
        'fieldKey',
        'value',
        'normalizedValue',
        'isActive',
        'createdById',
        'createdAt',
        'updatedAt'
      ])
    );

    const buildRows = (overrides?: Partial<Record<string, readonly string[]>>) => {
      const schemaMap: Record<string, readonly string[]> = {
        ...REQUIRED_PRODUCTION_SCHEMA_COLUMNS,
        ...overrides
      };
      const rows: Array<{ table_name: string; column_name: string }> = [];
      for (const [tableName, cols] of Object.entries(schemaMap)) {
        for (const col of cols) {
          rows.push({ table_name: tableName, column_name: col });
        }
      }
      return rows;
    };

    const makeMockPrisma = (
      rowsOrError: Array<{ table_name: string; column_name: string }> | Error
    ): ProductionPrismaClientLike & {
      $connect: ReturnType<typeof vi.fn>;
      $disconnect: ReturnType<typeof vi.fn>;
      $queryRaw: ReturnType<typeof vi.fn>;
    } => ({
      $connect: vi.fn().mockResolvedValue(undefined),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      $queryRaw: vi.fn().mockImplementation(async () => {
        if (rowsOrError instanceof Error) {
          throw rowsOrError;
        }
        return rowsOrError;
      })
    });

    const { env } = await import('../src/config/env');
    const prevStore = env.DATA_STORE;
    const prevUrl = env.DATABASE_URL;
    try {
      (env as any).DATA_STORE = 'prisma';
      (env as any).DATABASE_URL = 'postgresql://user:pass@localhost:5432/db?schema=public';

      // Valid schema WITHOUT AuthSession.purpose succeeds and stays connected
      const validPrisma = makeMockPrisma(buildRows());
      const repo = await createProductionDataRepository({ prismaClient: validPrisma });
      expect(repo.kind).toBe('prisma');
      expect(validPrisma.$connect).toHaveBeenCalledTimes(1);
      expect(validPrisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(validPrisma.$disconnect).not.toHaveBeenCalled();

      // Missing columns or tables fail closed and disconnect Prisma cleanly
      const failureCases: Array<{
        name: string;
        rows: Array<{ table_name: string; column_name: string }>;
        expectedPattern: RegExp;
      }> = [
        {
          name: 'missing AuthSession.authMode',
          rows: buildRows({ AuthSession: [] }).filter((r) => r.table_name !== 'AuthSession').concat({
            table_name: 'AuthSession',
            column_name: 'id'
          }),
          expectedPattern: /column "AuthSession\.authMode"/
        },
        {
          name: 'missing PasswordResetToken.purpose',
          rows: buildRows({ PasswordResetToken: ['failedAttempts'] }),
          expectedPattern: /column "PasswordResetToken\.purpose"/
        },
        {
          name: 'missing PasswordResetToken.failedAttempts',
          rows: buildRows({ PasswordResetToken: ['purpose'] }),
          expectedPattern: /column "PasswordResetToken\.failedAttempts"/
        },
        {
          name: 'missing AuthRateLimit table',
          rows: buildRows({ AuthRateLimit: [] }),
          expectedPattern: /table "AuthRateLimit"/
        },
        {
          name: 'missing AuthRateLimit.expiresAt column',
          rows: buildRows({ AuthRateLimit: ['key', 'count', 'windowStart', 'updatedAt'] }),
          expectedPattern: /column "AuthRateLimit\.expiresAt"/
        },
        {
          name: 'missing DropdownOption table',
          rows: buildRows({ DropdownOption: [] }),
          expectedPattern: /table "DropdownOption"/
        },
        {
          name: 'missing DropdownOption.normalizedValue column',
          rows: buildRows({
            DropdownOption: ['id', 'fieldKey', 'value', 'isActive', 'createdById', 'createdAt', 'updatedAt']
          }),
          expectedPattern: /column "DropdownOption\.normalizedValue"/
        }
      ];

      for (const failureCase of failureCases) {
        const mockPrisma = makeMockPrisma(failureCase.rows);
        await expect(
          createProductionDataRepository({ prismaClient: mockPrisma }),
          failureCase.name
        ).rejects.toThrow(failureCase.expectedPattern);
        expect(mockPrisma.$disconnect, `${failureCase.name} should disconnect`).toHaveBeenCalledTimes(1);
      }

      const queryErrorPrisma = makeMockPrisma(new Error('permission denied for schema public'));
      await expect(
        createProductionDataRepository({ prismaClient: queryErrorPrisma })
      ).rejects.toThrow(/permission denied for schema public/);
      expect(queryErrorPrisma.$disconnect).toHaveBeenCalledTimes(1);
    } finally {
      (env as any).DATA_STORE = prevStore;
      (env as any).DATABASE_URL = prevUrl;
    }
  });

  it('prevents server startup and /api/health from reporting healthy when required production schema is missing', async () => {
    const { env } = await import('../src/config/env');
    const validProdEnv = parseEnv({
      NODE_ENV: 'production',
      DATA_STORE: 'prisma',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db?schema=public',
      AUTH_MODE: 'password',
      DIRECTORY_ADAPTER: 'api',
      DIRECTORY_API_URL: 'https://dir.company.example/employees',
      PART_MASTER_ADAPTER: 'api',
      PART_MASTER_API_URL: 'https://parts.company.example/parts',
      PART_MASTER_API_KEY: 'prod-key-placeholder',
      NOTIFICATION_ADAPTER: 'smtp',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'false'
    });

    const prevNodeEnv = env.NODE_ENV;
    const prevStore = env.DATA_STORE;
    const prevUrl = env.DATABASE_URL;
    try {
      (env as any).NODE_ENV = 'production';
      (env as any).DATA_STORE = 'prisma';
      (env as any).DATABASE_URL = validProdEnv.DATABASE_URL;

      // 1. Missing table/column aborts bootstrap BEFORE integrations or HTTP /api/health listener starts
      const incompletePrisma: ProductionPrismaClientLike = {
        $connect: vi.fn().mockResolvedValue(undefined),
        $disconnect: vi.fn().mockResolvedValue(undefined),
        $queryRaw: vi.fn().mockResolvedValue([
          { table_name: 'AuthSession', column_name: 'id' },
          { table_name: 'PasswordResetToken', column_name: 'tokenHash' }
        ])
      };
      const integrationSpy = vi.fn((repo) => createProductionIntegrationRegistry(repo, validProdEnv));

      await expect(
        bootstrap({
          port: 0,
          host: '127.0.0.1',
          createProductionRepo: () => createProductionDataRepository({ prismaClient: incompletePrisma }),
          createProductionIntegrations: integrationSpy
        })
      ).rejects.toThrow(/Missing required PostgreSQL schema objects/);

      expect(incompletePrisma.$disconnect).toHaveBeenCalledTimes(1);
      expect(integrationSpy).not.toHaveBeenCalled();

      // 2. When all required schema objects exist (without AuthSession.purpose), /api/health serves 200 ok
      const completeRows = Object.entries(REQUIRED_PRODUCTION_SCHEMA_COLUMNS).flatMap(([table, cols]) =>
        cols.map((col) => ({ table_name: table, column_name: col }))
      );
      const completePrisma: ProductionPrismaClientLike = {
        $connect: vi.fn().mockResolvedValue(undefined),
        $disconnect: vi.fn().mockResolvedValue(undefined),
        $queryRaw: vi.fn().mockResolvedValue(completeRows)
      };

      const started = await bootstrap({
        port: 0,
        host: '127.0.0.1',
        createProductionRepo: () => createProductionDataRepository({ prismaClient: completePrisma }),
        createProductionIntegrations: (repo) => createProductionIntegrationRegistry(repo, validProdEnv)
      });

      try {
        const address = started.server?.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        expect(port).toBeGreaterThan(0);

        const healthRes = await new Promise<{ statusCode: number; body: any }>((resolve, reject) => {
          const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
              data += chunk;
            });
            res.on('end', () => {
              resolve({ statusCode: res.statusCode ?? 0, body: JSON.parse(data) });
            });
          });
          req.on('error', reject);
        });

        expect(healthRes.statusCode).toBe(200);
        expect(healthRes.body).toEqual({
          status: 'ok',
          database: 'ok',
          dataStore: 'prisma',
          authMode: 'password'
        });
      } finally {
        await new Promise<void>((resolve) => {
          if (started.server) {
            started.server.close(() => resolve());
          } else {
            resolve();
          }
        });
      }
    } finally {
      (env as any).NODE_ENV = prevNodeEnv;
      (env as any).DATA_STORE = prevStore;
      (env as any).DATABASE_URL = prevUrl;
    }
  });
});
