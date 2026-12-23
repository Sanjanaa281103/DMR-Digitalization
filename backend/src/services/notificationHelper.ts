import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/registry';
import {
  ChangeRequestRecord,
  NotificationLogRecord,
  UserWithDepartment
} from '../types/domain';

export function buildRequestPreviewUrl(requestId: string): { url: string; label: string } {
  const base = (env.APP_BASE_URL || env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const redirectTarget = `/requests/${encodeURIComponent(requestId)}`;
  const url = `${base}/login?redirect=${encodeURIComponent(redirectTarget)}`;
  return { url, label: url };
}

export function formatRequestDetailsSummary(request: ChangeRequestRecord): string {
  const partsSummary =
    request.items.length > 0
      ? request.items.map((i) => i.gpsPartNumber).filter(Boolean).join(', ')
      : 'None';
  return [
    `Type=${request.requestType ?? 'N/A'}`,
    `Location=${request.locationDivision ?? 'N/A'}`,
    `Line=${request.line ?? 'N/A'}`,
    `Purpose=${request.purpose ?? 'N/A'}`,
    `Changing Point=${request.changingPoint ?? 'N/A'}`,
    `Items=${request.items.length} (${partsSummary})`
  ].join(' | ');
}

export async function dispatchNotificationOnce(
  integrations: IntegrationRegistry,
  payload: {
    requestId: string;
    changeNo: string;
    stageNumber: number;
    eventType: NotificationLogRecord['eventType'];
    recipientEmail: string;
    recipientName: string;
    subject: string;
    messageBody: string;
  }
): Promise<NotificationLogRecord | null> {
  const existing = await integrations.notifications.listLogs({
    requestId: payload.requestId,
    eventType: payload.eventType
  });
  const targetEmailLower = payload.recipientEmail.trim().toLowerCase();
  const duplicate = existing.some((n) => {
    if (n.status === 'FAILED') return false;
    if (n.stageNumber !== payload.stageNumber) return false;
    if (n.recipientEmail.trim().toLowerCase() === targetEmailLower) return true;
    // In SMTP test mode, logs store the redirected test recipient in recipientEmail
    // and include "Intended Recipient Email: <email>" or "Intended Recipient: Name (<email>)" in messageBody
    const bodyLower = n.messageBody.toLowerCase();
    return (
      bodyLower.includes(`intended recipient email: ${targetEmailLower}`) ||
      bodyLower.includes(`<${targetEmailLower}>`)
    );
  });
  if (duplicate) {
    return null;
  }
  return integrations.notifications.send(payload);
}

export async function sendApprovalRequestPreview(
  integrations: IntegrationRegistry,
  params: {
    request: ChangeRequestRecord;
    stageNumber: number;
    stageName: string;
    approver: UserWithDepartment;
    previousApprovalStatus: string;
  }
): Promise<NotificationLogRecord | null> {
  const { request, stageNumber, stageName, approver } = params;
  const linkInfo = buildRequestPreviewUrl(request.id);
  const changeType = request.requestType ?? 'Change';
  const stageLabel = `Stage ${stageNumber} — ${stageName}`;
  const requestorName = request.requesterName ?? 'Requester';
  const introLine =
    stageNumber === 1
      ? 'A new DMR change request has been submitted and is now awaiting your review.'
      : 'A DMR change request has been approved by the previous approval stage and is now awaiting your review.';

  const messageBody = [
    `Hello ${approver.displayName},`,
    '',
    introLine,
    '',
    `Requestor: ${requestorName}`,
    `Department: ${request.requesterDepartmentName}`,
    `Change Type: ${changeType}`,
    `Current Stage: ${stageLabel}`,
    '',
    'Please sign in to the DMR Digitalization application using the link below to review the request and take the appropriate approval action.',
    '',
    `Open DMR Digitalization: ${linkInfo.url}`,
    '',
    'Thank you,',
    'DMR Digitalization Team'
  ].join('\n');

  return dispatchNotificationOnce(integrations, {
    requestId: request.id,
    changeNo: request.changeNo ?? `Pending-${request.id}`,
    stageNumber,
    eventType: 'APPROVAL_REQUEST',
    recipientEmail: approver.email,
    recipientName: approver.displayName,
    subject: `Action Required: DMR Approval – ${changeType}`,
    messageBody
  });
}

/**
 * Runs workflow notification tasks synchronously during automated tests so test assertions
 * observe all logs deterministically, and dispatches them asynchronously in live server
 * environments so submit/approve/reject HTTP requests return immediately instead of blocking
 * on external SMTP handshakes or timeouts.
 */
export async function runNotificationTasks(tasks: Array<() => Promise<unknown>>): Promise<void> {
  if (tasks.length === 0) return;

  const isAutomatedTest = process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
  const executeSequentially = async () => {
    for (const task of tasks) {
      try {
        await task();
      } catch (err) {
        console.error('[Workflow Notification Error]', {
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  };

  if (isAutomatedTest) {
    await executeSequentially();
  } else {
    void executeSequentially();
  }
}
