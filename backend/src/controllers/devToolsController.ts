import { NextFunction, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { AuthenticatedRequest } from '../middleware/auth';
import { IDataRepository } from '../repositories/types';
import { AuditService } from '../services/auditService';
import { buildRequestPreviewUrl } from '../services/notificationHelper';
import { NotificationLogRecord } from '../types/domain';
import { AppError } from '../utils/errors';
import { zodErrorsToFieldMap } from '../validators/requestSchemas';

const testEmailSchema = z.object({
  eventType: z.enum([
    'SUBMISSION_CONFIRMATION',
    'APPROVAL_REQUEST',
    'STAGE_COMPLETED',
    'REJECTED',
    'FINAL_APPROVED'
  ]),
  requestId: z.string().trim().optional()
});

function isSmtpSafeTestMode(): boolean {
  const raw = (env.SMTP_TEST_MODE ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export class DevToolsController {
  constructor(
    private readonly repo: IDataRepository,
    private readonly integrations: IntegrationRegistry,
    private readonly auditService: AuditService
  ) {}

  private assertSafeNotificationTesting(): void {
    if (env.NODE_ENV === 'production') {
      throw new AppError(
        403,
        'Developer email testing tools are disabled in production.',
        'DEV_TOOLS_DISABLED_IN_PRODUCTION'
      );
    }
    if (env.NOTIFICATION_ADAPTER === 'smtp' && !isSmtpSafeTestMode()) {
      throw new AppError(
        403,
        'Refusing to trigger test email while SMTP_TEST_MODE is disabled. Enable SMTP_TEST_MODE with SMTP_TEST_RECIPIENT to prevent emailing real approvers.',
        'SAFE_TEST_MODE_REQUIRED'
      );
    }
  }

  getOverview = async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [requests, notifications, auditEvents] = await Promise.all([
        this.repo.listRequests({ limit: 50, offset: 0 }),
        this.integrations.notifications.listLogs({ limit: 100 }),
        this.auditService.list({ limit: 100 })
      ]);

      const requestSummaries = requests.map((r) => {
        const activeStage =
          r.status === 'IN_APPROVAL'
            ? r.approvalStages.find(
                (s) => s.stageNumber === r.currentStage && s.status === 'PENDING'
              )
            : undefined;
        const reqNotifications = notifications.filter((n) => n.requestId === r.id);
        const failedCount = reqNotifications.filter((n) => n.status === 'FAILED').length;
        const completedApprovals = activeStage?.stageApprovals?.length ?? 0;
        const requiredApprovals =
          activeStage?.approvalPolicy === 'ALL_REQUIRED'
            ? Math.max(activeStage.assignedApprovers?.length ?? 0, activeStage.assignedApproverIds?.length ?? 1)
            : activeStage
            ? 1
            : 0;

        return {
          id: r.id,
          changeNo: r.changeNo,
          status: r.status,
          currentStage: r.currentStage,
          requestType: r.requestType,
          requesterDepartmentName: r.requesterDepartmentName,
          updatedAt: r.updatedAt,
          failedNotifications: failedCount,
          totalNotifications: reqNotifications.length,
          nextStage: activeStage
            ? {
                stageNumber: activeStage.stageNumber,
                stageName: activeStage.stageName,
                approvalPolicy: activeStage.approvalPolicy ?? 'ANY_ONE',
                completedApprovals,
                requiredApprovals,
                expectedApprovers: activeStage.assignedApprovers ?? []
              }
            : null
        };
      });

      res.json({
        environment: {
          nodeEnv: env.NODE_ENV,
          dataStore: this.repo.kind,
          notificationAdapter: env.NOTIFICATION_ADAPTER,
          directoryAdapter: env.DIRECTORY_ADAPTER,
          partMasterAdapter: env.PART_MASTER_ADAPTER,
          smtpTestMode: isSmtpSafeTestMode(),
          smtpTestRecipientConfigured: Boolean((env.SMTP_TEST_RECIPIENT ?? '').trim()),
          safeTestEmailAllowed:
            env.NODE_ENV !== 'production' &&
            (env.NOTIFICATION_ADAPTER === 'mock' || isSmtpSafeTestMode())
        },
        requests: requestSummaries,
        notifications: notifications.slice(0, 100),
        auditEvents: auditEvents.slice(0, 100)
      });
    } catch (err) {
      next(err);
    }
  };

  retryNotification = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      this.assertSafeNotificationTesting();
      const notificationId = String(req.params.id ?? '').trim();
      if (!notificationId) {
        throw new AppError(400, 'Notification ID is required.', 'VALIDATION_ERROR');
      }
      const allLogs = await this.integrations.notifications.listLogs();
      const existing = allLogs.find((n) => n.id === notificationId);
      if (!existing) {
        throw new AppError(404, 'Notification log not found.', 'NOT_FOUND');
      }
      if (existing.status !== 'FAILED') {
        throw new AppError(
          409,
          `Only FAILED notifications can be retried (current status: ${existing.status}).`,
          'INVALID_NOTIFICATION_STATE'
        );
      }

      const retried: NotificationLogRecord = await this.integrations.notifications.send({
        requestId: existing.requestId ?? `dev-retry-${existing.id}`,
        changeNo: existing.changeNo,
        stageNumber: existing.stageNumber,
        eventType: existing.eventType,
        recipientEmail: existing.recipientEmail,
        recipientName: existing.recipientName,
        subject: existing.subject.replace(/^\[SMTP TEST\]\s*/i, ''),
        messageBody: existing.messageBody
      });

      await this.auditService.record({
        requestId: existing.requestId,
        changeNo: existing.changeNo,
        actor: req.currentUser!,
        action: 'NOTIFICATION_RETRY_TRIGGERED',
        summary: `Developer retried failed notification ${existing.id} (${existing.eventType}) -> status ${retried.status}.`,
        metadata: {
          originalNotificationId: existing.id,
          retriedNotificationId: retried.id,
          eventType: existing.eventType,
          stageNumber: existing.stageNumber,
          resultStatus: retried.status
        }
      });

      res.json({ notification: retried });
    } catch (err) {
      next(err);
    }
  };

  sendTestEmail = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      this.assertSafeNotificationTesting();
      const parsed = testEmailSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Invalid test email payload.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const actor = req.currentUser!;
      const targetRequest = parsed.data.requestId
        ? await this.repo.getRequestById(parsed.data.requestId)
        : null;
      const requestId = targetRequest?.id ?? `dev-test-${Date.now()}`;
      const changeNo = targetRequest?.changeNo ?? `TEST-${requestId}`;
      const linkInfo = buildRequestPreviewUrl(requestId);
      const testRecipient =
        env.NOTIFICATION_ADAPTER === 'smtp'
          ? (env.SMTP_TEST_RECIPIENT ?? '').trim()
          : actor.email || 'developer@company.invalid';

      if (!testRecipient) {
        throw new AppError(
          400,
          'SMTP_TEST_RECIPIENT must be configured before sending a test SMTP email.',
          'SAFE_TEST_RECIPIENT_MISSING'
        );
      }

      const sent = await this.integrations.notifications.send({
        requestId: targetRequest?.id ?? '',
        changeNo,
        stageNumber: targetRequest?.currentStage ?? 0,
        eventType: parsed.data.eventType,
        recipientEmail: testRecipient,
        recipientName: `${actor.displayName} [DEV TEST]`,
        subject: `[DEV TEST] DMR ${parsed.data.eventType}`,
        messageBody: [
          `[DEVELOPER TEST TRIGGER — NOT A REAL APPROVAL ACTION]`,
          '',
          `Event Type: ${parsed.data.eventType}`,
          `Triggered By: ${actor.displayName} (${actor.employeeCode})`,
          `Reference: ${changeNo}`,
          '',
          `DMR Sheet: ${linkInfo.url}`
        ].join('\n')
      });

      await this.auditService.record({
        requestId: targetRequest?.id ?? null,
        changeNo: targetRequest?.changeNo ?? null,
        actor,
        action: 'DEV_TEST_EMAIL_TRIGGERED',
        summary: `Developer triggered test ${parsed.data.eventType} email preview -> status ${sent.status}.`,
        metadata: {
          notificationId: sent.id,
          eventType: parsed.data.eventType,
          resultStatus: sent.status
        }
      });

      res.json({ notification: sent });
    } catch (err) {
      next(err);
    }
  };
}
