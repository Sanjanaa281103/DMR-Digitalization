import { WORKFLOW_STAGES } from '../../types/domain';
import { DispatchNotificationPayload } from '../interfaces';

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
  const { payload, testMode } = params;
  const subject = normalizeSmtpSubject(payload.subject, testMode);
  const requestUrl = extractRequestUrl(payload.messageBody);

  const bodyLines = payload.messageBody
    .split(/\r?\n/)
    .map((l) => l.trimEnd());

  const text = bodyLines.join('\n');

  // Preserve intended recipient in internal DB/log records for test-mode deduplication
  // without displaying any test-mode banner or extra recipient/stage metadata in emails.
  const loggedMessageBody = testMode
    ? `${text}\n\n[SMTP TEST LOG] Intended Recipient: ${payload.recipientName} <${payload.recipientEmail}>`
    : text;

  const htmlBlocks: string[] = [];
  let paragraphLines: string[] = [];
  let detailLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    htmlBlocks.push(
      `<p style="margin:0 0 14px 0;">${paragraphLines.map(escapeHtml).join('<br />')}</p>`
    );
    paragraphLines = [];
  };

  const flushDetails = () => {
    if (detailLines.length === 0) return;
    htmlBlocks.push(`<div style="margin:0 0 14px 0;">${detailLines.join('')}</div>`);
    detailLines = [];
  };

  for (const line of bodyLines) {
    if (!line.trim()) {
      flushParagraph();
      flushDetails();
      continue;
    }

    if (requestUrl && line.includes(requestUrl)) {
      flushParagraph();
      flushDetails();
      htmlBlocks.push(
        `<p style="margin:16px 0;"><a href="${escapeHtml(requestUrl)}" style="display:inline-block;padding:9px 18px;border-radius:4px;background-color:#185fa8;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">Open DMR Digitalization</a></p>`
      );
      continue;
    }

    const colonIdx = line.indexOf(':');
    if (colonIdx > 0 && colonIdx < 32 && !/^https?:/i.test(line)) {
      flushParagraph();
      const key = line.slice(0, colonIdx).trim();
      const val = line.slice(colonIdx + 1).trim();
      detailLines.push(
        `<div style="margin:0 0 4px 0;"><strong>${escapeHtml(key)}:</strong> ${escapeHtml(val)}</div>`
      );
    } else {
      flushDetails();
      paragraphLines.push(line);
    }
  }

  flushParagraph();
  flushDetails();

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:16px;background-color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.6;color:#1e293b;">
  <div style="max-width:600px;">
    ${htmlBlocks.join('\n    ')}
  </div>
</body>
</html>`;

  return {
    subject,
    text,
    html,
    loggedMessageBody
  };
}
