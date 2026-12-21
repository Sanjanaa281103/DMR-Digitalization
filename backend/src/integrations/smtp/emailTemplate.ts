import { WORKFLOW_STAGES } from '../../types/domain';
import { DispatchNotificationPayload } from '../interfaces';

const EVENT_TYPE_LABELS: Record<DispatchNotificationPayload['eventType'], string> = {
  SUBMISSION_CONFIRMATION: 'Request Submission Confirmation',
  APPROVAL_REQUEST: 'Approval Action Required',
  STAGE_COMPLETED: 'Approval Stage Completed',
  REJECTED: 'Request Rejected',
  RETURNED_FOR_CORRECTION: 'Request Returned for Correction',
  FINAL_APPROVED: 'Final Approval Confirmation',
  PASSWORD_RESET: 'Password Reset Verification'
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveStageLabel(stageNumber: number): string {
  if (stageNumber <= 0) return 'Submission / General';
  const found = WORKFLOW_STAGES.find((s) => s.stageNumber === stageNumber);
  return found ? `Stage ${found.stageNumber} — ${found.stageName}` : `Stage ${stageNumber}`;
}

export function normalizeSmtpSubject(rawSubject: string, testMode: boolean): string {
  const cleaned = rawSubject
    .replace(/^\[DEV PREVIEW\]\s*/i, '')
    .replace(/^\[SMTP TEST\]\s*/i, '')
    .trim();
  return testMode ? `[SMTP TEST] ${cleaned}` : cleaned;
}

export interface RenderedSmtpEmail {
  subject: string;
  text: string;
  html: string;
  loggedMessageBody: string;
}

function extractRequestUrl(messageBody: string): string | null {
  const match = /(https?:\/\/[^\s]+)/i.exec(messageBody);
  return match?.[1] ?? null;
}

export function renderSmtpEmail(params: {
  payload: DispatchNotificationPayload;
  effectiveRecipientEmail: string;
  testMode: boolean;
}): RenderedSmtpEmail {
  const { payload, effectiveRecipientEmail, testMode } = params;
  const subject = normalizeSmtpSubject(payload.subject, testMode);
  const eventLabel = EVENT_TYPE_LABELS[payload.eventType] ?? payload.eventType;
  const stageLabel = resolveStageLabel(payload.stageNumber);
  const requestUrl = extractRequestUrl(payload.messageBody);

  const testHeaderLines = testMode
    ? [
        '=== SMTP TEST MODE REDIRECTION ===',
        `Test Recipient: ${effectiveRecipientEmail}`,
        `Intended Recipient: ${payload.recipientName} (${payload.recipientEmail})`,
        `Intended Recipient Email: ${payload.recipientEmail}`,
        `Notification Type: ${eventLabel} (${payload.eventType})`,
        `Approval Stage: ${stageLabel}`,
        `Change Number: ${payload.changeNo}`,
        ...(payload.requestId ? [`Request Reference: ${payload.requestId}`] : []),
        '=================================='
      ]
    : [];

  const bodyLines = payload.messageBody
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);

  const textParts = [
    ...testHeaderLines,
    ...(testMode ? [''] : []),
    'DMR1213 — GPS Part Specification Change Management',
    `Notification Type: ${eventLabel} (${payload.eventType})`,
    `Approval Stage: ${stageLabel}`,
    `Change Number: ${payload.changeNo}`,
    ...(payload.requestId ? [`Request Reference: ${payload.requestId}`] : []),
    `Intended Recipient: ${payload.recipientName} <${payload.recipientEmail}>`,
    '',
    ...bodyLines,
    '',
    'This is an automated message from the DMR1213 GPS Part Specification Change Management System.'
  ];

  const text = textParts.join('\n');

  const htmlTestBanner = testMode
    ? `
      <div style="margin-bottom:16px;padding:12px 14px;border-radius:8px;background-color:#fffbeb;border:1px solid #f59e0b;color:#78350f;font-size:13px;line-height:1.5;">
        <div style="font-weight:700;margin-bottom:6px;">[SMTP TEST MODE] Redirected Email Notification</div>
        <div><strong>Delivered To (Test Recipient):</strong> ${escapeHtml(effectiveRecipientEmail)}</div>
        <div><strong>Intended Recipient:</strong> ${escapeHtml(payload.recipientName)} (${escapeHtml(payload.recipientEmail)})</div>
        <div><strong>Notification Type:</strong> ${escapeHtml(eventLabel)} (${escapeHtml(payload.eventType)})</div>
        <div><strong>Approval Stage:</strong> ${escapeHtml(stageLabel)}</div>
        <div><strong>Change Number:</strong> ${escapeHtml(payload.changeNo)}</div>
      </div>`
    : '';

  const htmlBodyRows = bodyLines
    .map((line) => {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0 && colonIdx < 40 && !/^https?:/i.test(line)) {
        const key = line.slice(0, colonIdx).trim();
        const val = line.slice(colonIdx + 1).trim();
        return `<tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f2b5c;width:190px;vertical-align:top;">${escapeHtml(key)}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;vertical-align:top;">${escapeHtml(val)}</td>
        </tr>`;
      }
      return `<tr>
        <td colspan="2" style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">${escapeHtml(line)}</td>
      </tr>`;
    })
    .join('\n');

  const htmlActionButton = requestUrl
    ? `<div style="margin-top:18px;">
        <a href="${escapeHtml(requestUrl)}" style="display:inline-block;padding:10px 18px;border-radius:6px;background-color:#185fa8;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;">Open Request in DMR Application</a>
      </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:20px;background-color:#f1f5fa;font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;">
  <div style="max-width:680px;margin:0 auto;background-color:#ffffff;border:1px solid #cbd8e8;border-radius:10px;overflow:hidden;">
    <div style="padding:14px 20px;background-color:#0f4c81;color:#ffffff;">
      <div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.85;">DMR1213 — GPS Part Spec Change Management</div>
      <div style="font-size:16px;font-weight:700;margin-top:3px;">${escapeHtml(eventLabel)}</div>
    </div>
    <div style="padding:20px;">
      ${htmlTestBanner}
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px;">
        <tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f2b5c;width:190px;">Change Number</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-weight:700;">${escapeHtml(payload.changeNo)}</td>
        </tr>
        ${
          payload.requestId
            ? `<tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f2b5c;">Request Reference</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">${escapeHtml(payload.requestId)}</td>
        </tr>`
            : ''
        }
        <tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f2b5c;">Approval Stage</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">${escapeHtml(stageLabel)}</td>
        </tr>
        <tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f2b5c;">Notification Type</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">${escapeHtml(eventLabel)}</td>
        </tr>
        <tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f2b5c;">Intended Recipient</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">${escapeHtml(payload.recipientName)} (${escapeHtml(payload.recipientEmail)})</td>
        </tr>
        ${htmlBodyRows}
      </table>
      ${htmlActionButton}
    </div>
    <div style="padding:12px 20px;background-color:#f8fafd;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
      DMR1213 | GPS Part Specification Change Management System — Automated Notification
    </div>
  </div>
</body>
</html>`;

  return {
    subject,
    text,
    html,
    loggedMessageBody: text
  };
}
