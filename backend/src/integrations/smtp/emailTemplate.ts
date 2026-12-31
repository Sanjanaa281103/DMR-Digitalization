import { CHANGE_POINT_SECTION_HEADING, formatEmailCellValue } from '../../services/notificationHelper';
import { ChangePointItemRecord, WORKFLOW_STAGES } from '../../types/domain';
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

function parseChangePointTextFallback(lines: string[]): ChangePointItemRecord[] {
  const parsed: ChangePointItemRecord[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('Sl. No.:')) continue;
    const parts = line.split(' | ');
    const extractField = (prefix: string): string => {
      const found = parts.find((p) => p.startsWith(prefix));
      return found ? found.slice(prefix.length).trim() : '-';
    };
    const slNoNum = Number.parseInt(extractField('Sl. No.:'), 10);
    parsed.push({
      id: `fallback-${i}`,
      requestId: '',
      slNo: Number.isFinite(slNoNum) && slNoNum > 0 ? slNoNum : parsed.length + 1,
      gpsPartNumber: extractField('GPS Part Number:'),
      itemDescriptionSpec: extractField('Item Description & Specification:'),
      presentValue: extractField('Present:'),
      proposedValue: extractField('Proposed:'),
      remarks: extractField('Remarks:')
    });
  }
  return parsed;
}

function renderChangePointInformationHtml(items: ChangePointItemRecord[]): string {
  const sorted = items.slice().sort((a, b) => a.slNo - b.slNo);
  const cellStyle =
    'padding:4px 6px;border:1px solid #cbd5e1;vertical-align:top;word-wrap:break-word;overflow-wrap:break-word;color:#1e293b;line-height:1.3;';
  const headerCellStyle =
    'padding:5px 6px;border:1px solid #cbd5e1;background-color:#f1f5f9;font-weight:700;color:#0f3554;vertical-align:middle;line-height:1.25;';

  const bodyRowsHtml =
    sorted.length > 0
      ? sorted
          .map((item, idx) => {
            const slNo = item.slNo > 0 ? String(item.slNo) : String(idx + 1);
            const rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
            return `<tr style="background-color:${rowBg};"><td align="center" style="${cellStyle}text-align:center;">${escapeHtml(slNo)}</td><td align="left" style="${cellStyle}font-family:Consolas,'Courier New',monospace;">${escapeHtml(formatEmailCellValue(item.gpsPartNumber))}</td><td align="left" style="${cellStyle}">${escapeHtml(formatEmailCellValue(item.itemDescriptionSpec))}</td><td align="left" style="${cellStyle}">${escapeHtml(formatEmailCellValue(item.presentValue))}</td><td align="left" style="${cellStyle}">${escapeHtml(formatEmailCellValue(item.proposedValue))}</td><td align="left" style="${cellStyle}">${escapeHtml(formatEmailCellValue(item.remarks))}</td></tr>`;
          })
          .join('\n')
      : `<tr><td colspan="6" align="center" style="${cellStyle}text-align:center;color:#64748b;">-</td></tr>`;

  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;margin:8px 0;border:1px solid #cbd5e1;background-color:#ffffff;">
      <tr style="height:24px;"><td bgcolor="#e8eff8" style="margin:0;padding:4px 10px;mso-padding-alt:4px 10px;background-color:#e8eff8;border-bottom:1px solid #cbd5e1;font-family:'Segoe UI',Arial,sans-serif;font-size:12.5px;font-weight:700;line-height:16px;mso-line-height-rule:exactly;color:#0f2b5c;">${escapeHtml(CHANGE_POINT_SECTION_HEADING)}</td></tr>
      <tr>
        <td style="padding:6px;mso-padding-alt:6px;">
          <table cellpadding="4" cellspacing="0" border="1" width="100%" style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;font-family:'Segoe UI',Arial,sans-serif;font-size:12px;line-height:1.35;color:#1e293b;">
            <thead>
              <tr>
                <th align="center" width="7%" style="${headerCellStyle}width:7%;text-align:center;">Sl. No.</th>
                <th align="left" width="17%" style="${headerCellStyle}width:17%;text-align:left;">GPS Part Number</th>
                <th align="left" width="26%" style="${headerCellStyle}width:26%;text-align:left;">Item Description &amp; Specification</th>
                <th align="left" width="17%" style="${headerCellStyle}width:17%;text-align:left;">Present</th>
                <th align="left" width="17%" style="${headerCellStyle}width:17%;text-align:left;">Proposed</th>
                <th align="left" width="16%" style="${headerCellStyle}width:16%;text-align:left;">Remarks</th>
              </tr>
            </thead>
            <tbody>
              ${bodyRowsHtml}
            </tbody>
          </table>
        </td>
      </tr>
    </table>`;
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
  let emittedChangePointTable = false;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    htmlBlocks.push(
      `<p style="margin:0 0 10px 0;">${paragraphLines.map(escapeHtml).join('<br />')}</p>`
    );
    paragraphLines = [];
  };

  const flushDetails = () => {
    if (detailLines.length === 0) return;
    htmlBlocks.push(`<div style="margin:0 0 10px 0;">${detailLines.join('')}</div>`);
    detailLines = [];
  };

  for (let i = 0; i < bodyLines.length; i += 1) {
    const line = bodyLines[i];
    if (!line.trim()) {
      flushParagraph();
      flushDetails();
      continue;
    }

    if (line.trim() === CHANGE_POINT_SECTION_HEADING) {
      flushParagraph();
      flushDetails();
      const sectionLines: string[] = [];
      while (i + 1 < bodyLines.length && bodyLines[i + 1].trim() !== '') {
        i += 1;
        sectionLines.push(bodyLines[i]);
      }
      const itemsToRender =
        payload.changePointItems !== undefined
          ? payload.changePointItems
          : parseChangePointTextFallback(sectionLines);
      htmlBlocks.push(renderChangePointInformationHtml(itemsToRender));
      emittedChangePointTable = true;
      continue;
    }

    if (requestUrl && line.includes(requestUrl)) {
      flushParagraph();
      flushDetails();
      const safeUrl = escapeHtml(requestUrl);
      htmlBlocks.push(
        `<div style="margin:10px 0;"><!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeUrl}" style="height:26px;v-text-anchor:middle;width:104px;" arcsize="15%" stroke="f" fillcolor="#185fa8"><w:anchorlock/><center style="color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:12.5px;font-weight:bold;text-decoration:none;">DMR Sheet</center></v:roundrect><![endif]--><!--[if !mso]><!--><a href="${safeUrl}" class="dmr-btn" style="display:inline-block;padding:5px 14px;border-radius:4px;background-color:#185fa8;color:#ffffff;text-decoration:none;font-family:'Segoe UI',Arial,sans-serif;font-weight:600;font-size:12.5px;line-height:16px;">DMR Sheet</a><!--<![endif]--></div>`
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

  if (!emittedChangePointTable && payload.changePointItems !== undefined) {
    htmlBlocks.push(renderChangePointInformationHtml(payload.changePointItems));
    emittedChangePointTable = true;
  }

  const containerMaxWidth = emittedChangePointTable ? '760px' : '600px';
  const html = `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <style>a.dmr-btn,a.dmr-btn:link,a.dmr-btn:visited{color:#ffffff !important;text-decoration:none !important;}</style>
</head>
<body style="margin:0;padding:12px 16px;background-color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:13.5px;line-height:1.45;color:#1e293b;">
  <div style="max-width:${containerMaxWidth};width:100%;">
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
