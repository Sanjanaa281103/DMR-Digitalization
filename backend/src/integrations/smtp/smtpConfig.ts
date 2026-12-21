import { z } from 'zod';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';

export type SmtpAuthMethod = 'oauth2' | 'login' | 'relay';

export interface SmtpOAuth2Config {
  user: string;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  accessToken?: string;
  accessUrl?: string;
}

export interface SmtpLoginConfig {
  user: string;
  pass: string;
}

export interface ValidatedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  fromAddress: string;
  fromName: string;
  authMethod: SmtpAuthMethod;
  oauth2?: SmtpOAuth2Config;
  login?: SmtpLoginConfig;
  testMode: boolean;
  testRecipient?: string;
}

export type SmtpEnvSource = Partial<Record<keyof typeof env, string | number | undefined>>;

const emailSchema = z.string().trim().email();

export function isFictionalDemoEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = normalized.slice(atIdx + 1);
  return domain === 'invalid' || domain.endsWith('.invalid');
}

function parseBooleanFlag(
  raw: string | undefined,
  defaultValue: boolean,
  varName: string
): boolean {
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  throw new AppError(
    500,
    `SMTP configuration error: ${varName} must be "true" or "false" (received "${raw}").`,
    'SMTP_CONFIG_ERROR'
  );
}

export function validateSmtpTestMode(source: SmtpEnvSource = env): {
  testMode: boolean;
  testRecipient?: string;
} {
  const rawTestMode =
    source.SMTP_TEST_MODE !== undefined ? String(source.SMTP_TEST_MODE) : undefined;
  const testMode = parseBooleanFlag(rawTestMode, false, 'SMTP_TEST_MODE');

  if (!testMode) {
    return { testMode: false };
  }

  if (source.NODE_ENV === 'production') {
    throw new AppError(
      500,
      'SECURITY/CONFIG ERROR: SMTP_TEST_MODE cannot be enabled when NODE_ENV="production".',
      'SMTP_TEST_MODE_FORBIDDEN_IN_PROD'
    );
  }

  const testRecipient = String(source.SMTP_TEST_RECIPIENT ?? '').trim();
  if (!testRecipient || !emailSchema.safeParse(testRecipient).success) {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_TEST_MODE is enabled, but SMTP_TEST_RECIPIENT is missing or not a valid email address.',
      'SMTP_CONFIG_ERROR'
    );
  }

  if (isFictionalDemoEmail(testRecipient)) {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_TEST_RECIPIENT cannot use a fictional .invalid domain.',
      'SMTP_CONFIG_ERROR'
    );
  }

  return { testMode: true, testRecipient };
}

export function buildSmtpConfig(source: SmtpEnvSource = env): ValidatedSmtpConfig {
  const { testMode, testRecipient } = validateSmtpTestMode(source);

  const host = String(source.SMTP_HOST ?? '').trim();
  if (!host) {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_HOST is required (e.g., smtp.office365.com for Microsoft 365).',
      'SMTP_CONFIG_ERROR'
    );
  }

  const rawPort = String(source.SMTP_PORT ?? '').trim();
  if (!rawPort) {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_PORT is required (e.g., 587 for STARTTLS).',
      'SMTP_CONFIG_ERROR'
    );
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new AppError(
      500,
      `SMTP configuration error: SMTP_PORT must be an integer between 1 and 65535 (received "${rawPort}").`,
      'SMTP_CONFIG_ERROR'
    );
  }

  const secure = parseBooleanFlag(
    source.SMTP_SECURE !== undefined ? String(source.SMTP_SECURE) : undefined,
    false,
    'SMTP_SECURE'
  );
  const requireTLS = parseBooleanFlag(
    source.SMTP_REQUIRE_TLS !== undefined ? String(source.SMTP_REQUIRE_TLS) : undefined,
    true,
    'SMTP_REQUIRE_TLS'
  );

  const fromAddress = String(source.SMTP_FROM_ADDRESS ?? '').trim();
  if (!fromAddress || !emailSchema.safeParse(fromAddress).success) {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_FROM_ADDRESS must be a valid sender email address.',
      'SMTP_CONFIG_ERROR'
    );
  }
  if (isFictionalDemoEmail(fromAddress)) {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_FROM_ADDRESS cannot use a fictional .invalid domain.',
      'SMTP_CONFIG_ERROR'
    );
  }

  const fromName =
    String(source.SMTP_FROM_NAME ?? '').trim() || 'DMR1213 GPS Change Management';

  const rawAuthMethod = String(source.SMTP_AUTH_METHOD ?? '')
    .trim()
    .toLowerCase();
  if (rawAuthMethod !== 'oauth2' && rawAuthMethod !== 'login' && rawAuthMethod !== 'relay') {
    throw new AppError(
      500,
      'SMTP configuration error: SMTP_AUTH_METHOD must be set to "oauth2", "login", or "relay" as approved by IT.',
      'SMTP_CONFIG_ERROR'
    );
  }
  const authMethod = rawAuthMethod as SmtpAuthMethod;

  if (authMethod !== 'relay' && !secure && !requireTLS) {
    throw new AppError(
      500,
      'SMTP configuration error: TLS is required (set SMTP_REQUIRE_TLS=true or SMTP_SECURE=true) when using authenticated SMTP.',
      'SMTP_CONFIG_ERROR'
    );
  }

  if (authMethod === 'oauth2') {
    const user = String(source.SMTP_USER ?? '').trim();
    const tenantId = String(source.SMTP_OAUTH_TENANT_ID ?? '').trim() || undefined;
    const clientId = String(source.SMTP_OAUTH_CLIENT_ID ?? '').trim() || undefined;
    const clientSecret = String(source.SMTP_OAUTH_CLIENT_SECRET ?? '').trim() || undefined;
    const refreshToken = String(source.SMTP_OAUTH_REFRESH_TOKEN ?? '').trim() || undefined;
    const accessToken = String(source.SMTP_OAUTH_ACCESS_TOKEN ?? '').trim() || undefined;
    const accessUrl =
      String(source.SMTP_OAUTH_ACCESS_URL ?? '').trim() ||
      (tenantId
        ? `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`
        : undefined);

    if (!user) {
      throw new AppError(
        500,
        'SMTP OAuth2 configuration error: SMTP_USER (sender mailbox UPN/email) is required.',
        'SMTP_CONFIG_ERROR'
      );
    }

    const hasTokenAuth = Boolean(accessToken);
    const hasRefreshAuth = Boolean(clientId && clientSecret && refreshToken);
    const hasClientCredAuth = Boolean(tenantId && clientId && clientSecret);

    if (!hasTokenAuth && !hasRefreshAuth && !hasClientCredAuth) {
      throw new AppError(
        500,
        'SMTP OAuth2 configuration error: Provide SMTP_OAUTH_CLIENT_ID, SMTP_OAUTH_CLIENT_SECRET, and either SMTP_OAUTH_TENANT_ID or SMTP_OAUTH_REFRESH_TOKEN (or SMTP_OAUTH_ACCESS_TOKEN).',
        'SMTP_CONFIG_ERROR'
      );
    }

    return {
      host,
      port,
      secure,
      requireTLS,
      fromAddress,
      fromName,
      authMethod,
      oauth2: {
        user,
        tenantId,
        clientId,
        clientSecret,
        refreshToken,
        accessToken,
        accessUrl
      },
      testMode,
      testRecipient
    };
  }

  if (authMethod === 'login') {
    const user = String(source.SMTP_USER ?? '').trim();
    const pass = String(source.SMTP_PASS ?? '');
    if (!user || !pass.trim()) {
      throw new AppError(
        500,
        'SMTP login configuration error: SMTP_USER and SMTP_PASS are required when SMTP_AUTH_METHOD="login". Note: Microsoft 365 often disables basic SMTP AUTH and requires SMTP_AUTH_METHOD="oauth2" or an IT-authorized relay.',
        'SMTP_CONFIG_ERROR'
      );
    }
    return {
      host,
      port,
      secure,
      requireTLS,
      fromAddress,
      fromName,
      authMethod,
      login: { user, pass },
      testMode,
      testRecipient
    };
  }

  return {
    host,
    port,
    secure,
    requireTLS,
    fromAddress,
    fromName,
    authMethod: 'relay',
    testMode,
    testRecipient
  };
}
