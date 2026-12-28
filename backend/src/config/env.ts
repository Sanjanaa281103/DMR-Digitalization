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
    DATA_STORE: z.enum(['prisma', 'local-json']).default('local-json'),
    DATABASE_URL: z.string().optional(),
    AUTH_MODE: z.enum(['mock-dev', 'sso-oidc']).default('mock-dev'),
    DEV_AUTH_SECRET: z.string().optional(),
    // Development-only initial temporary password for unactivated local/mock employees.
    // Explicitly required in local .env when AUTH_MODE=mock-dev; never required in SSO mode.
    DEV_TEMP_PASSWORD: z.string().optional(),
    SESSION_TTL_MINUTES: z.coerce.number().int().positive().default(480),
    REJECTION_BEHAVIOR: z.enum(['stop', 'return-for-correction']).default('stop'),
    STAGE3_APPROVAL_POLICY: z.enum(['ANY_ONE', 'ALL_REQUIRED']).default('ANY_ONE'),
    STAGE5_APPROVAL_POLICY: z.enum(['ANY_ONE', 'ALL_REQUIRED']).default('ANY_ONE'),
    PART_MASTER_ADAPTER: z.enum(['mock', 'api']).default('mock'),
    PART_MASTER_API_URL: z.string().optional(),
    PART_MASTER_API_KEY: z.string().optional(),
    PART_MASTER_API_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    PART_MASTER_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(300000),
    DIRECTORY_ADAPTER: z.enum(['mock', 'api']).default('mock'),
    DIRECTORY_API_URL: z.string().optional(),
    DIRECTORY_API_KEY: z.string().optional(),
    DIRECTORY_API_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
    DIRECTORY_CACHE_TTL_MS: z.coerce.number().int().nonnegative().default(300000),
    APPROVAL_MAPPING_ADAPTER: z.enum(['mock', 'api']).default('mock'),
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
    // Temporary development-only feature flag allowing one explicitly configured developer
    // employee code to be selected/approved for Stages 1 & 2 during local testing.
    // Strictly disabled in NODE_ENV=production and AUTH_MODE=sso-oidc.
    DEV_STAGE12_TEST_APPROVER_ENABLED: z.string().optional(),
    DEV_STAGE12_TEST_APPROVER_CODE: z.string().optional(),
    SMTP_TEST_MODE: z.string().optional(),
    SMTP_TEST_RECIPIENT: z.string().optional()
  })
  .superRefine((data, ctx) => {
    if (data.AUTH_MODE === 'mock-dev') {
      if (!data.DEV_AUTH_SECRET?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEV_AUTH_SECRET'],
          message:
            'DEV_AUTH_SECRET must be explicitly configured in your local .env file when AUTH_MODE=mock-dev (see .env.example).'
        });
      }
      if (!data.DEV_TEMP_PASSWORD?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEV_TEMP_PASSWORD'],
          message:
            'DEV_TEMP_PASSWORD must be explicitly configured in your local .env file when AUTH_MODE=mock-dev (see .env.example).'
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(source);
}

export function loadEnv(): AppEnv {
  return parseEnv(process.env);
}

export const env = loadEnv();

export function getRequiredDevTempPassword(currentEnv: AppEnv = env): string {
  const value = currentEnv.DEV_TEMP_PASSWORD?.trim();
  if (!value) {
    throw new Error(
      'DEV_TEMP_PASSWORD must be explicitly configured in your local .env file when AUTH_MODE=mock-dev.'
    );
  }
  return value;
}

/**
 * Returns the temporary developer employee code allowed to test Stages 1 & 2 ONLY when:
 * - NODE_ENV !== 'production'
 * - AUTH_MODE === 'mock-dev'
 * - DEV_STAGE12_TEST_APPROVER_ENABLED === 'true'
 * - DEV_STAGE12_TEST_APPROVER_CODE is non-empty
 * Returns null in all other cases (including production), ignoring any client input.
 */
export function getDevStage12TestApproverCode(currentEnv: AppEnv = env): string | null {
  if (currentEnv.NODE_ENV === 'production' || currentEnv.AUTH_MODE !== 'mock-dev') {
    return null;
  }
  const flag = currentEnv.DEV_STAGE12_TEST_APPROVER_ENABLED?.trim().toLowerCase();
  if (flag !== 'true') {
    return null;
  }
  const code = currentEnv.DEV_STAGE12_TEST_APPROVER_CODE?.trim();
  return code ? code : null;
}
