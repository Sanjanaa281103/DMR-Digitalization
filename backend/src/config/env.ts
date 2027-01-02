import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '.env' });
dotenv.config({ path: '../.env' });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    FRONTEND_URL: z.string().default('http://localhost:5173'),
    APP_BASE_URL: z.string().optional(),
    TRUST_PROXY: z.string().optional(),
    DATA_STORE: z.enum(['prisma', 'local-json']).default('local-json'),
    DATABASE_URL: z.string().optional(),
    AUTH_MODE: z.enum(['password']).default('password'),
    SMTP_VERIFICATION_CODE_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    SESSION_TTL_MINUTES: z.coerce.number().int().positive().default(480),
    REJECTION_BEHAVIOR: z.enum(['stop', 'return-for-correction']).default('stop'),
    STAGE3_APPROVAL_POLICY: z.enum(['ANY_ONE', 'ALL_REQUIRED']).default('ALL_REQUIRED'),
    STAGE5_APPROVAL_POLICY: z.enum(['ANY_ONE', 'ALL_REQUIRED']).default('ANY_ONE'),
    PART_MASTER_ADAPTER: z.enum(['mock', 'api']).default('mock'),
    PART_MASTER_API_URL: z.string().optional(),
    PART_MASTER_API_KEY: z.string().optional(),
    PART_MASTER_API_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    PART_MASTER_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(300000),
    PART_MASTER_API_MAX_PAGES: z.coerce.number().int().min(1).max(10000).default(100),
    DIRECTORY_ADAPTER: z.enum(['mock', 'api']).default('mock'),
    DIRECTORY_API_URL: z.string().optional(),
    DIRECTORY_API_KEY: z.string().optional(),
    DIRECTORY_API_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
    DIRECTORY_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(300000),
    DIRECTORY_API_MAX_PAGES: z.coerce.number().int().min(1).max(10000).default(100),
    NOTIFICATION_ADAPTER: z.enum(['mock', 'smtp', 'api']).default('mock'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.string().optional(),
    SMTP_SECURE: z.string().optional(),
    SMTP_REQUIRE_TLS: z.string().optional(),
    SMTP_FROM_ADDRESS: z.string().optional(),
    SMTP_FROM_NAME: z.string().optional(),
    SMTP_AUTH_METHOD: z.string().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_OAUTH_TENANT_ID: z.string().optional(),
    SMTP_OAUTH_CLIENT_ID: z.string().optional(),
    SMTP_OAUTH_CLIENT_SECRET: z.string().optional(),
    SMTP_OAUTH_REFRESH_TOKEN: z.string().optional(),
    SMTP_OAUTH_ACCESS_TOKEN: z.string().optional(),
    SMTP_OAUTH_ACCESS_URL: z.string().optional(),
    // Non-production developer testing access (comma-separated employee IDs; NEVER active in production)
    DEVELOPER_EMPLOYEE_CODES: z.string().default(''),
    // Safe Single-Recipient SMTP Testing (MUST stay false in production; blocked when NODE_ENV=production)
    SMTP_TEST_MODE: z.string().optional(),
    SMTP_TEST_RECIPIENT: z.string().optional()
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(source);
}

export function loadEnv(): AppEnv {
  return parseEnv(process.env);
}

export const env = loadEnv();
