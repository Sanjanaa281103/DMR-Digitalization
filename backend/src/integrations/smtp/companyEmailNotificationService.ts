import nodemailer from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import { z } from 'zod';
import { IDataRepository } from '../../repositories/types';
import { NotificationLogRecord } from '../../types/domain';
import { AppError } from '../../utils/errors';
import { DispatchNotificationPayload, INotificationService } from '../interfaces';
import { renderSmtpEmail } from './emailTemplate';
import {
  buildSmtpConfig,
  isFictionalDemoEmail,
  SmtpOAuth2Config,
  ValidatedSmtpConfig
} from './smtpConfig';

export interface SmtpTransportLike {
  sendMail(mailOptions: Mail.Options): Promise<{ messageId?: string; response?: string }>;
}

export type OAuth2TokenFetcher = (oauth2: SmtpOAuth2Config) => Promise<{
  accessToken: string;
  expiresInSeconds?: number;
}>;

const emailSchema = z.string().trim().email();

function sanitizeDiagnosticMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // Redact any Bearer tokens, basic auth blobs, or query-string secrets if ever echoed by a transport library
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(password|client_secret|refresh_token|access_token)=([^\s&]+)/gi, '$1=[REDACTED]')
    .slice(0, 400);
}

async function defaultMicrosoftClientCredentialsTokenFetcher(
  oauth2: SmtpOAuth2Config
): Promise<{ accessToken: string; expiresInSeconds?: number }> {
  if (!oauth2.accessUrl) {
    throw new AppError(
      500,
      'SMTP OAuth2 token URL is missing. Configure SMTP_OAUTH_TENANT_ID or SMTP_OAUTH_ACCESS_URL.',
      'SMTP_CONFIG_ERROR'
    );
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: oauth2.clientId ?? '',
    client_secret: oauth2.clientSecret ?? '',
    scope: 'https://outlook.office365.com/.default'
  });

  const response = await fetch(oauth2.accessUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000)
  });

  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !json.access_token) {
    const desc = json.error_description || json.error || `HTTP ${response.status}`;
    throw new Error(`OAuth2 token request failed: ${desc}`);
  }

  return {
    accessToken: json.access_token,
    expiresInSeconds: json.expires_in
  };
}

export class CompanyEmailNotificationService implements INotificationService {
  readonly adapterName: string;
  private readonly config: ValidatedSmtpConfig;
  private readonly transporter: SmtpTransportLike;
  private readonly tokenFetcher: OAuth2TokenFetcher;
  private cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

  constructor(
    private readonly repo: IDataRepository,
    options?: {
      config?: ValidatedSmtpConfig;
      transporter?: SmtpTransportLike;
      tokenFetcher?: OAuth2TokenFetcher;
    }
  ) {
    this.config = options?.config ?? buildSmtpConfig();
    this.tokenFetcher = options?.tokenFetcher ?? defaultMicrosoftClientCredentialsTokenFetcher;
    this.transporter = options?.transporter ?? this.createNodemailerTransport(this.config);
    this.adapterName = this.config.testMode
      ? `CompanyEmailNotificationService (SMTP Test Mode -> ${this.config.testRecipient})`
      : `CompanyEmailNotificationService (SMTP: ${this.config.host}:${this.config.port})`;
  }

  private createNodemailerTransport(config: ValidatedSmtpConfig): SmtpTransportLike {
    const baseOptions = {
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: config.requireTLS,
      pool: true,
      maxConnections: 1,
      maxMessages: 50,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      tls: {
        minVersion: 'TLSv1.2' as const
      }
    };

    if (config.authMethod === 'login' && config.login) {
      return nodemailer.createTransport({
        ...baseOptions,
        auth: {
          user: config.login.user,
          pass: config.login.pass
        }
      });
    }

    if (config.authMethod === 'oauth2' && config.oauth2) {
      if (config.oauth2.refreshToken) {
        return nodemailer.createTransport({
          ...baseOptions,
          auth: {
            type: 'OAuth2',
            user: config.oauth2.user,
            clientId: config.oauth2.clientId,
            clientSecret: config.oauth2.clientSecret,
            refreshToken: config.oauth2.refreshToken,
            accessUrl: config.oauth2.accessUrl
          }
        });
      }
      if (config.oauth2.accessToken) {
        return nodemailer.createTransport({
          ...baseOptions,
          auth: {
            type: 'OAuth2',
            user: config.oauth2.user,
            accessToken: config.oauth2.accessToken
          }
        });
      }
      // App-only client credentials flow: per-message accessToken resolved dynamically before sendMail
      return nodemailer.createTransport({
        ...baseOptions,
        auth: {
          type: 'OAuth2',
          user: config.oauth2.user
        }
      });
    }

    // Authorized SMTP relay (IP / connector allowlisted)
    return nodemailer.createTransport(baseOptions);
  }

  private async resolvePerMessageOAuth2Auth(): Promise<Mail.Options['auth'] | undefined> {
    if (this.config.authMethod !== 'oauth2' || !this.config.oauth2) {
      return undefined;
    }
    const { oauth2 } = this.config;
    if (oauth2.refreshToken || oauth2.accessToken) {
      return undefined;
    }
    const now = Date.now();
    if (this.cachedAccessToken && this.cachedAccessToken.expiresAtMs > now + 60_000) {
      return {
        type: 'OAuth2',
        user: oauth2.user,
        accessToken: this.cachedAccessToken.token
      };
    }
    const fetched = await this.tokenFetcher(oauth2);
    const ttlMs = Math.max(60, (fetched.expiresInSeconds ?? 3600) - 60) * 1000;
    this.cachedAccessToken = {
      token: fetched.accessToken,
      expiresAtMs: now + ttlMs
    };
    return {
      type: 'OAuth2',
      user: oauth2.user,
      accessToken: fetched.accessToken
    };
  }

  async send(payload: DispatchNotificationPayload): Promise<NotificationLogRecord> {
    const intendedEmail = payload.recipientEmail.trim();
    const effectiveRecipientEmail = this.config.testMode
      ? this.config.testRecipient!
      : intendedEmail;

    const rendered = renderSmtpEmail({
      payload,
      effectiveRecipientEmail,
      testMode: this.config.testMode
    });

    const recipientLabel = this.config.testMode
      ? `${payload.recipientName} [SMTP Test -> ${effectiveRecipientEmail}]`
      : payload.recipientName;

    // Always validate the intended recipient email first (even in test mode) so missing/malformed
    // approver MAILIDs never silently succeed or masquerade as healthy delivery.
    if (!intendedEmail || !emailSchema.safeParse(intendedEmail).success) {
      const invalidIntendedReason = `Missing or invalid intended recipient email address "${intendedEmail}".`;
      console.error('[SMTP Notification Failed]', {
        requestId: payload.requestId,
        eventType: payload.eventType,
        stageNumber: payload.stageNumber,
        reason: invalidIntendedReason
      });
      return this.repo.createNotification({
        requestId: payload.requestId,
        changeNo: payload.changeNo,
        stageNumber: payload.stageNumber,
        eventType: payload.eventType,
        recipientEmail: intendedEmail || '(missing)',
        recipientName: recipientLabel,
        subject: rendered.subject,
        messageBody: `${rendered.loggedMessageBody}\n\n[SMTP DELIVERY FAILED] ${invalidIntendedReason}`,
        deliveryChannel: 'SMTP',
        status: 'FAILED'
      });
    }

    // Never send real SMTP emails to fictional .invalid addresses (requires test mode override)
    if (!this.config.testMode && isFictionalDemoEmail(effectiveRecipientEmail)) {
      const blockedReason = `Blocked SMTP delivery to fictional demo address "${effectiveRecipientEmail}". Enable SMTP_TEST_MODE with SMTP_TEST_RECIPIENT to test seeded accounts.`;
      console.error('[SMTP Notification Blocked]', {
        requestId: payload.requestId,
        eventType: payload.eventType,
        stageNumber: payload.stageNumber,
        reason: blockedReason
      });
      return this.repo.createNotification({
        requestId: payload.requestId,
        changeNo: payload.changeNo,
        stageNumber: payload.stageNumber,
        eventType: payload.eventType,
        recipientEmail: effectiveRecipientEmail,
        recipientName: recipientLabel,
        subject: rendered.subject,
        messageBody: `${rendered.loggedMessageBody}\n\n[SMTP DELIVERY FAILED] ${blockedReason}`,
        deliveryChannel: 'SMTP',
        status: 'FAILED'
      });
    }

    if (!effectiveRecipientEmail || !emailSchema.safeParse(effectiveRecipientEmail).success) {
      const invalidReason = `Invalid recipient email address "${effectiveRecipientEmail}".`;
      console.error('[SMTP Notification Failed]', {
        requestId: payload.requestId,
        eventType: payload.eventType,
        stageNumber: payload.stageNumber,
        reason: invalidReason
      });
      return this.repo.createNotification({
        requestId: payload.requestId,
        changeNo: payload.changeNo,
        stageNumber: payload.stageNumber,
        eventType: payload.eventType,
        recipientEmail: effectiveRecipientEmail || '(missing)',
        recipientName: recipientLabel,
        subject: rendered.subject,
        messageBody: `${rendered.loggedMessageBody}\n\n[SMTP DELIVERY FAILED] ${invalidReason}`,
        deliveryChannel: 'SMTP',
        status: 'FAILED'
      });
    }

    const isTransientSmtpError = (err: unknown): boolean => {
      if (!err || typeof err !== 'object') return false;
      const e = err as { code?: unknown; responseCode?: unknown };
      const code = typeof e.code === 'string' ? e.code.toUpperCase() : '';
      if (['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'ECONNECTION', 'EAI_AGAIN'].includes(code)) {
        return true;
      }
      const respCode = typeof e.responseCode === 'number' ? e.responseCode : Number(e.responseCode);
      return [421, 450, 451, 452].includes(respCode);
    };

    try {
      const perMessageAuth = await this.resolvePerMessageOAuth2Auth();
      const mailOptions = {
        from: {
          name: this.config.fromName,
          address: this.config.fromAddress
        },
        to: effectiveRecipientEmail,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        ...(perMessageAuth ? { auth: perMessageAuth } : {})
      };

      let info: { messageId?: string } | undefined;
      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          info = await this.transporter.sendMail(mailOptions);
          break;
        } catch (sendErr) {
          if (attempt < maxAttempts && isTransientSmtpError(sendErr)) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            continue;
          }
          throw sendErr;
        }
      }

      const diagnosticNote = info?.messageId
        ? `\n\n[SMTP DELIVERED] Message-ID: ${info.messageId}`
        : '';

      if (this.config.testMode) {
        console.info('[SMTP Test Mode Redirect]', {
          requestId: payload.requestId,
          eventType: payload.eventType,
          stageNumber: payload.stageNumber,
          intendedRecipient: intendedEmail,
          deliveredTo: effectiveRecipientEmail
        });
      }

      return this.repo.createNotification({
        requestId: payload.requestId,
        changeNo: payload.changeNo,
        stageNumber: payload.stageNumber,
        eventType: payload.eventType,
        recipientEmail: effectiveRecipientEmail,
        recipientName: recipientLabel,
        subject: rendered.subject,
        messageBody: `${rendered.loggedMessageBody}${diagnosticNote}`,
        deliveryChannel: 'SMTP',
        status: 'SENT'
      });
    } catch (err) {
      const safeError = sanitizeDiagnosticMessage(err);
      console.error('[SMTP Delivery Failed]', {
        host: this.config.host,
        port: this.config.port,
        authMethod: this.config.authMethod,
        testMode: this.config.testMode,
        requestId: payload.requestId,
        eventType: payload.eventType,
        stageNumber: payload.stageNumber,
        recipientEmail: effectiveRecipientEmail,
        error: safeError
      });

      return this.repo.createNotification({
        requestId: payload.requestId,
        changeNo: payload.changeNo,
        stageNumber: payload.stageNumber,
        eventType: payload.eventType,
        recipientEmail: effectiveRecipientEmail,
        recipientName: recipientLabel,
        subject: rendered.subject,
        messageBody: `${rendered.loggedMessageBody}\n\n[SMTP DELIVERY FAILED] ${safeError}`,
        deliveryChannel: 'SMTP',
        status: 'FAILED'
      });
    }
  }

  async listLogs(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
    limit?: number;
  }): Promise<NotificationLogRecord[]> {
    return this.repo.listNotifications(filter);
  }
}
