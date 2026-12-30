import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import {
  ChangePointItemRecord,
  ChangeRequestRecord,
  NotificationLogRecord,
  UserWithDepartment
} from '../types/domain';

export const CHANGE_POINT_SECTION_HEADING = '2. Change Point Information';

export function formatEmailCellValue(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : '-';
}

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
    changePointItems?: ChangePointItemRecord[];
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
    requesterName?: string;
  }
): Promise<NotificationLogRecord | null> {
  const { request, stageNumber, approver } = params;
  const linkInfo = buildRequestPreviewUrl(request.id);

  // Dynamically resolve the full name of the employee who originally raised the request
  let requesterFullName =
    params.requesterName?.trim() || request.requesterName?.trim() || '';
  if (!requesterFullName && request.requesterId) {
    const originalRequester = await integrations.directory
      .getUserById(request.requesterId)
      .catch(() => null);
    requesterFullName = originalRequester?.displayName?.trim() ?? '';
  }
  if (!requesterFullName) {
    requesterFullName = request.requesterEmployeeCode?.trim() || 'Requester';
  }

  const sortedItems = (request.items ?? [])
    .slice()
    .sort((a, b) => a.slNo - b.slNo);

  const changePointLines = [
    CHANGE_POINT_SECTION_HEADING,
    ...(sortedItems.length > 0
      ? sortedItems.map((item, idx) => {
          const slNo = item.slNo > 0 ? item.slNo : idx + 1;
          return [
            `Sl. No.: ${slNo}`,
            `GPS Part Number: ${formatEmailCellValue(item.gpsPartNumber)}`,
            `Item Description & Specification: ${formatEmailCellValue(item.itemDescriptionSpec)}`,
            `Present: ${formatEmailCellValue(item.presentValue)}`,
            `Proposed: ${formatEmailCellValue(item.proposedValue)}`,
            `Remarks: ${formatEmailCellValue(item.remarks)}`
          ].join(' | ');
        })
      : ['No Change Point Information rows provided.'])
  ];

  const messageBody = [
    `Hello ${approver.displayName},`,
    '',
    'A DMR change request is awaiting your review.',
    '',
    'Please open the application using the link below to review the request and take the appropriate action.',
    '',
    ...changePointLines,
    '',
    `Open DMR Digitalization: ${linkInfo.url}`,
    '',
    'Thank you,',
    requesterFullName
  ].join('\n');

  return dispatchNotificationOnce(integrations, {
    requestId: request.id,
    changeNo: request.changeNo ?? `Pending-${request.id}`,
    stageNumber,
    eventType: 'APPROVAL_REQUEST',
    recipientEmail: approver.email,
    recipientName: approver.displayName,
    subject: 'DMR Approval Required',
    messageBody,
    changePointItems: sortedItems
  });
}

const inFlightNotificationBatches = new Set<Promise<void>>();

/**
 * Waits for currently queued background notification batches to settle (up to timeoutMs).
 * Used during graceful server shutdown so in-flight SMTP sends are not abruptly aborted.
 */
export async function flushPendingNotifications(timeoutMs = 5000): Promise<void> {
  if (inFlightNotificationBatches.size === 0) return;
  const pending = Array.from(inFlightNotificationBatches);
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      Promise.allSettled(pending),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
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
    const batch = executeSequentially();
    inFlightNotificationBatches.add(batch);
    void batch.finally(() => {
      inFlightNotificationBatches.delete(batch);
    });
  }
}
