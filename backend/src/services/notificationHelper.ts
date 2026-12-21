import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/registry';
import {
  ChangeRequestRecord,
  NotificationLogRecord,
  UserWithDepartment
} from '../types/domain';

export function buildRequestPreviewUrl(requestId: string): { url: string; label: string } {
  const base = (env.APP_BASE_URL || env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const url = `${base}/requests/${requestId}`;
  const isLocal = /localhost|127\.0\.0\.1/i.test(base);
  const label = isLocal
    ? `Open Request (Development-only localhost link): ${url}`
    : `Open Request: ${url}`;
  return { url, label };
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
  const { request, stageNumber, stageName, approver, previousApprovalStatus } = params;
  const linkInfo = buildRequestPreviewUrl(request.id);
  const detailsSummary = formatRequestDetailsSummary(request);

  const changeNo = request.changeNo ?? `Pending GPS TL/GL (${request.id})`;
  const messageBody = [
    `Request Number: ${changeNo}`,
    `Requester: ${request.requesterName ?? 'Requester'} (${request.requesterPicEmail})`,
    `Department: ${request.requesterDepartmentName}`,
    `Request Details: ${detailsSummary}`,
    `Current Stage: Stage ${stageNumber} — ${stageName}`,
    `Intended Approver: ${approver.displayName} (${approver.roleTitle})`,
    `Recipient Email: ${approver.email}`,
    `Previous Approval Status: ${previousApprovalStatus}`,
    linkInfo.label
  ].join('\n');

  return dispatchNotificationOnce(integrations, {
    requestId: request.id,
    changeNo,
    stageNumber,
    eventType: 'APPROVAL_REQUEST',
    recipientEmail: approver.email,
    recipientName: approver.displayName,
    subject: `[DEV PREVIEW] Approval Required (Stage ${stageNumber} — ${stageName}): ${changeNo}`,
    messageBody
  });
}
