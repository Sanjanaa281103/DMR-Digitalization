import PDFDocument from 'pdfkit';
import { ChangeRequestRecord, StageStatus, WORKFLOW_STAGES } from '../types/domain';

export interface PdfGenerationContext {
  request: ChangeRequestRecord;
  requesterEmployeeCode?: string | null;
  generatedAt?: Date;
}

const PAGE_WIDTH = 841.89; // A4 Landscape width in points
const PAGE_HEIGHT = 595.28; // A4 Landscape height in points
const MARGIN_X = 28;
const MARGIN_TOP = 20;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 785.89pt
const CONTENT_BOTTOM_Y = 556;
const FOOTER_LINE_Y = 562;
const FOOTER_TEXT_Y = 568;

const COLORS = {
  navyDark: '#0F4C81',
  navyMid: '#1565A8',
  tealAccent: '#0D9488',
  navySoft: '#DBEAFE',
  tableHeaderBg: '#EEF5FB',
  tableHeaderText: '#0F3554',
  tableHeaderBorder: '#CBDCEB',
  cardTint: '#F8FBFE',
  cardBorder: '#BFDBFE',
  slate900: '#0F172A',
  slate700: '#334155',
  slate600: '#475569',
  slate500: '#64748B',
  slate300: '#CBD5E1',
  slate200: '#E2E8F0',
  slate100: '#F1F5F9',
  slate50: '#F8FAFC',
  white: '#FFFFFF',
  emeraldText: '#065F46',
  emeraldBg: '#ECFDF5',
  emeraldBorder: '#A7F3D0',
  blueText: '#1E40AF',
  blueBg: '#DBEAFE',
  blueBorder: '#93C5FD',
  redText: '#991B1B',
  redBg: '#FEF2F2',
  redBorder: '#FECACA',
  amberText: '#92400E',
  amberBg: '#FFFBEB',
  amberBorder: '#FDE68A'
} as const;

const DMR_STAGE_BOX_TITLES: Record<number, string> = {
  1: 'Dept Manager',
  2: 'Dept HOD',
  3: 'GPS TL/GL',
  4: 'GPS Deputy Mgr',
  5: 'GPS Mgr/HOD'
};

/**
 * Normalizes strings for PDFKit built-in Helvetica / Courier WinAnsi encoding
 * so special Unicode characters never render as broken glyphs.
 */
function sanitizePdfText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2192/g, '->')
    .replace(/\u21D2/g, '=>')
    .replace(/\u2713|\u2714/g, 'OK')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '?');
}

const istFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

function getIstParts(date: Date) {
  const parts = istFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour24 = Number(map.hour === '24' ? '00' : map.hour ?? '0');
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const hour12Num = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    day: map.day ?? '01',
    month: map.month ?? '01',
    year: map.year ?? '1970',
    hour12: String(hour12Num).padStart(2, '0'),
    minute: map.minute ?? '00',
    second: map.second ?? '00',
    ampm
  };
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  const p = getIstParts(date);
  return `${p.day}/${p.month}/${p.year}, ${p.hour12}:${p.minute}:${p.second} ${p.ampm} IST`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  const p = getIstParts(date);
  return `${p.day}/${p.month}/${p.year}`;
}

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  const p = getIstParts(date);
  return `${p.day}/${p.month}/${p.year}, ${p.hour12}:${p.minute} ${p.ampm} IST`;
}

function resolveActiveStageNumber(request: ChangeRequestRecord): number {
  const sorted = [...(request.approvalStages ?? [])].sort(
    (a, b) => a.stageNumber - b.stageNumber
  );
  const pendingStage = sorted.find((s) => s.status === 'PENDING');
  if (pendingStage) return pendingStage.stageNumber;
  if (sorted.length > 0) {
    const approvedCount = sorted.filter(
      (s) => s.status === 'APPROVED' || s.status === 'COMPLETED'
    ).length;
    if (approvedCount < 5) return approvedCount + 1;
    return 5;
  }
  return request.currentStage >= 1 && request.currentStage <= 5 ? request.currentStage : 1;
}

function getStageStatusDisplay(status: StageStatus): {
  shortLabel: string;
  bg: string;
  text: string;
  border: string;
} {
  switch (status) {
    case 'APPROVED':
    case 'COMPLETED':
      return {
        shortLabel: 'APPROVED',
        bg: COLORS.emeraldBg,
        text: COLORS.emeraldText,
        border: COLORS.emeraldBorder
      };
    case 'PENDING':
      return {
        shortLabel: 'PENDING',
        bg: COLORS.blueBg,
        text: COLORS.blueText,
        border: COLORS.blueBorder
      };
    case 'REJECTED':
      return {
        shortLabel: 'REJECTED',
        bg: COLORS.redBg,
        text: COLORS.redText,
        border: COLORS.redBorder
      };
    case 'SKIPPED':
      return {
        shortLabel: 'HALTED',
        bg: COLORS.slate100,
        text: COLORS.slate500,
        border: COLORS.slate300
      };
    case 'WAITING':
    default:
      return {
        shortLabel: 'WAITING',
        bg: COLORS.slate50,
        text: COLORS.slate600,
        border: COLORS.slate300
      };
  }
}

function getRequestStatusDisplay(request: ChangeRequestRecord): {
  label: string;
  bg: string;
  text: string;
  border: string;
} {
  switch (request.status) {
    case 'FINAL_APPROVED':
      return {
        label: 'FINAL APPROVED',
        bg: COLORS.emeraldBg,
        text: COLORS.emeraldText,
        border: COLORS.emeraldBorder
      };
    case 'IN_APPROVAL': {
      const stageNum = resolveActiveStageNumber(request);
      return {
        label: `IN APPROVAL (STAGE ${stageNum}/5)`,
        bg: COLORS.blueBg,
        text: COLORS.blueText,
        border: COLORS.blueBorder
      };
    }
    case 'REJECTED': {
      const rejectedStage = (request.approvalStages ?? []).find(
        (s) => s.status === 'REJECTED'
      );
      return {
        label: rejectedStage ? `REJECTED (STAGE ${rejectedStage.stageNumber})` : 'REJECTED',
        bg: COLORS.redBg,
        text: COLORS.redText,
        border: COLORS.redBorder
      };
    }
    case 'RETURNED_FOR_CORRECTION':
      return {
        label: 'RETURNED FOR CORRECTION',
        bg: COLORS.amberBg,
        text: COLORS.amberText,
        border: COLORS.amberBorder
      };
    case 'CANCELLED':
      return {
        label: 'CANCELLED',
        bg: COLORS.slate100,
        text: COLORS.slate600,
        border: COLORS.slate300
      };
    case 'DRAFT':
    default:
      return {
        label: 'DRAFT (NOT SUBMITTED)',
        bg: COLORS.slate100,
        text: COLORS.slate700,
        border: COLORS.slate300
      };
  }
}

export function getChangeNoPdfDisplay(request: ChangeRequestRecord): string {
  if (request.changeNo) return request.changeNo;
  switch (request.status) {
    case 'DRAFT':
      return 'Not Assigned (Draft — Pending Submission & GPS TL/GL Approval)';
    case 'REJECTED':
    case 'RETURNED_FOR_CORRECTION':
      return 'Not Assigned (Rejected before GPS TL/GL Approval)';
    case 'CANCELLED':
      return 'Not Assigned (Cancelled)';
    default:
      return 'Pending GPS TL/GL Approval (Stage 3)';
  }
}

export function formatPdfDownloadFilename(
  changeNo: string | null | undefined,
  fallbackRequestId?: string | null
): string {
  const trimmed = changeNo?.trim();
  if (trimmed) {
    const safeChangeNo = trimmed.replace(/[^A-Za-z0-9_-]/g, '');
    if (safeChangeNo) {
      return `DMR_${safeChangeNo}.pdf`;
    }
  }
  const trimmedId = fallbackRequestId?.trim();
  if (trimmedId) {
    const safeId = trimmedId.replace(/[^A-Za-z0-9_-]/g, '');
    if (safeId) {
      return `DMR_${safeId}.pdf`;
    }
  }
  return 'DMR.pdf';
}

export function buildPdfFilename(request: ChangeRequestRecord): string {
  return formatPdfDownloadFilename(request.changeNo, request.id);
}

export async function generateRequestPdfBuffer(ctx: PdfGenerationContext): Promise<Buffer> {
  const { request, requesterEmployeeCode } = ctx;
  const generatedAtIso = (ctx.generatedAt ?? new Date()).toISOString();

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 0,
      bufferPages: true,
      info: {
        Title: `GPS Part Spec Change - ${
          request.changeNo || (request.status === 'DRAFT' ? 'Draft' : 'Pending Change Request')
        }`,
        Author: 'GPS Part Spec Change Management System',
        Subject: 'GPS Part Spec Change & Change Point Information Sheet'
      }
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let y = MARGIN_TOP;

    const drawRect = (
      x: number,
      ry: number,
      w: number,
      h: number,
      fill?: string,
      stroke?: string,
      lineWidth = 0.75
    ) => {
      doc.save();
      if (fill && stroke) {
        doc.lineWidth(lineWidth).rect(x, ry, w, h).fillAndStroke(fill, stroke);
      } else if (fill) {
        doc.rect(x, ry, w, h).fill(fill);
      } else if (stroke) {
        doc.lineWidth(lineWidth).rect(x, ry, w, h).stroke(stroke);
      }
      doc.restore();
    };

    const drawRoundedRect = (
      x: number,
      ry: number,
      w: number,
      h: number,
      radius: number,
      fill?: string,
      stroke?: string,
      lineWidth = 0.75
    ) => {
      doc.save();
      if (fill && stroke) {
        doc.lineWidth(lineWidth).roundedRect(x, ry, w, h, radius).fillAndStroke(fill, stroke);
      } else if (fill) {
        doc.roundedRect(x, ry, w, h, radius).fill(fill);
      } else if (stroke) {
        doc.lineWidth(lineWidth).roundedRect(x, ry, w, h, radius).stroke(stroke);
      }
      doc.restore();
    };

    const drawCheckmark = (cx: number, cy: number, size: number, color: string) => {
      doc.save();
      doc
        .lineWidth(1.4)
        .strokeColor(color)
        .moveTo(cx + size * 0.18, cy + size * 0.54)
        .lineTo(cx + size * 0.42, cy + size * 0.78)
        .lineTo(cx + size * 0.84, cy + size * 0.22)
        .stroke();
      doc.restore();
    };

    const drawCheckbox = (
      x: number,
      cy: number,
      label: string,
      checked: boolean
    ) => {
      const boxSize = 9;
      drawRect(
        x,
        cy,
        boxSize,
        boxSize,
        checked ? COLORS.navyDark : COLORS.white,
        checked ? COLORS.navyDark : COLORS.slate600,
        0.9
      );
      if (checked) {
        drawCheckmark(x, cy, boxSize, COLORS.white);
      }
      doc
        .font(checked ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8.5)
        .fillColor(COLORS.slate900)
        .text(label, x + boxSize + 5, cy + 0.5, { lineBreak: false });
    };

    const drawDmrHeader = (isContinuation: boolean) => {
      y = MARGIN_TOP;
      const requestRefLabel =
        request.changeNo ||
        (request.status === 'DRAFT' ? 'Draft (Not Submitted)' : 'Pending GPS TL/GL Approval');
      const statusInfo = getRequestStatusDisplay(request);

      if (isContinuation) {
        drawRect(MARGIN_X, y, CONTENT_WIDTH, 28, COLORS.navyDark, COLORS.navyDark);
        drawRect(MARGIN_X, y, 4, 28, COLORS.tealAccent);
        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor(COLORS.white)
          .text(
            'GPS part spec change & change point information sheet — Continuation',
            MARGIN_X + 10,
            y + 8,
            { width: 470, lineBreak: false }
          );
        doc
          .font('Courier-Bold')
          .fontSize(9)
          .fillColor('#BFDBFE')
          .text(sanitizePdfText(requestRefLabel), MARGIN_X + 490, y + 8.5, {
            width: 170,
            align: 'right',
            lineBreak: false
          });
        drawRoundedRect(MARGIN_X + 668, y + 5, 110, 18, 4, statusInfo.bg, statusInfo.border, 0.75);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.8)
          .fillColor(statusInfo.text)
          .text(statusInfo.label, MARGIN_X + 670, y + 10.5, {
            width: 106,
            align: 'center',
            lineBreak: false
          });
        y += 36;
        return;
      }

      // Page 1 Full Sheet Header Block
      const headerHeight = 58;
      const leftWidth = 486;
      const rightWidth = CONTENT_WIDTH - leftWidth;

      drawRect(MARGIN_X, y, CONTENT_WIDTH, headerHeight, COLORS.white, COLORS.navyDark, 1);
      // Left dual-tone corporate accent bar
      drawRect(MARGIN_X, y, 5, headerHeight, COLORS.navyDark);
      drawRect(MARGIN_X, y + headerHeight - 16, 5, 16, COLORS.tealAccent);

      doc
        .font('Helvetica-Bold')
        .fontSize(12.2)
        .fillColor(COLORS.navyDark)
        .text(
          'GPS part spec change & change point information sheet',
          MARGIN_X + 13,
          y + 7,
          { width: leftWidth - 20 }
        );

      doc
        .font('Helvetica')
        .fontSize(7.3)
        .fillColor(COLORS.slate700)
        .text(
          'The objective of this form is to standardize the process of part master data change requests both temporary and permanent, from users as a result of day to day operation. This document needs authorization of HODs and acts as a means of information sharing / evidence.',
          MARGIN_X + 13,
          y + 23,
          { width: leftWidth - 22, lineGap: 1.4 }
        );

      // Right 2x2 Sheet Metadata Grid
      const rx = MARGIN_X + leftWidth;
      const colW = rightWidth / 2;
      const rowH = headerHeight / 2;

      const metaCells = [
        { x: rx, cy: y, label: 'Year of Est.', value: '2016' },
        { x: rx + colW, cy: y, label: 'Date of Rev / No. of Rev', value: '—  |  Rev. 0' },
        { x: rx, cy: y + rowH, label: 'Retention Period', value: '5 years' },
        {
          x: rx + colW,
          cy: y + rowH,
          label: 'Form Date',
          value: formatShortDate(request.submittedAt ?? request.createdAt)
        }
      ];

      for (const cell of metaCells) {
        drawRect(cell.x, cell.cy, colW, rowH, COLORS.cardTint, COLORS.tableHeaderBorder, 0.75);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor(COLORS.slate500)
          .text(cell.label.toUpperCase(), cell.x + 7, cell.cy + 4.5, {
            width: colW - 14,
            lineBreak: false
          });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.4)
          .fillColor(COLORS.navyDark)
          .text(sanitizePdfText(cell.value), cell.x + 7, cell.cy + 14.5, {
            width: colW - 14,
            lineBreak: false
          });
      }

      y += headerHeight + 5;

      // Status & Change No. Summary Bar
      const barH = 26;
      drawRect(MARGIN_X, y, CONTENT_WIDTH, barH, COLORS.tableHeaderBg, COLORS.tableHeaderBorder, 0.75);

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLORS.tableHeaderText)
        .text('1. Change No.:', MARGIN_X + 9, y + 8.5, { lineBreak: false });

      doc
        .font(request.changeNo ? 'Courier-Bold' : 'Helvetica-Oblique')
        .fontSize(request.changeNo ? 10.4 : 8.1)
        .fillColor(request.changeNo ? COLORS.navyDark : COLORS.slate600)
        .text(
          sanitizePdfText(getChangeNoPdfDisplay(request)),
          MARGIN_X + 78,
          y + (request.changeNo ? 7.5 : 8.8),
          { width: 275, height: 12, ellipsis: true }
        );

      doc
        .font('Helvetica')
        .fontSize(7.1)
        .fillColor(COLORS.slate500)
        .text(
          'Rule: GPS+MM+YYYY+Serial (assigned at GPS TL/GL approval)',
          MARGIN_X + 358,
          y + 9,
          { width: 220, lineBreak: false }
        );

      // Status Pill on Right
      const pillW = 190;
      const pillX = MARGIN_X + CONTENT_WIDTH - pillW - 6;
      drawRoundedRect(pillX, y + 4, pillW, 18, 4, statusInfo.bg, statusInfo.border, 0.85);
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor(statusInfo.text)
        .text(statusInfo.label, pillX + 4, y + 9.2, {
          width: pillW - 8,
          align: 'center',
          lineBreak: false
        });

      y += barH + 6;
    };

    const drawSpecificationAndRequesterPanels = () => {
      const gap = 8;
      const leftW = 532;
      const rightW = CONTENT_WIDTH - leftW - gap;
      const leftX = MARGIN_X;
      const rightX = MARGIN_X + leftW + gap;
      const panelHeaderH = 18;

      const purposeText = sanitizePdfText(
        request.purpose
          ? request.purpose === 'Other' && request.purposeOtherDetail
            ? `${request.purpose} — ${request.purposeOtherDetail}`
            : request.purpose
          : '—'
      );
      const changingPointText = sanitizePdfText(request.changingPoint || '—');
      const operationText = sanitizePdfText(request.operation || '—');

      const locGridW = leftW - 22;
      const locCol1W = 132;
      const locCol2W = 132;
      const opColW = locGridW - locCol1W - locCol2W;
      const purposeH = Math.max(
        18,
        doc.font('Helvetica').fontSize(8.2).heightOfString(purposeText, { width: leftW - 112 }) + 6
      );
      const changingPointH = Math.max(
        18,
        doc.font('Helvetica-Bold').fontSize(8.2).heightOfString(changingPointText, {
          width: leftW - 112
        }) + 6
      );
      const locTextH = Math.max(
        28,
        doc.font('Helvetica').fontSize(8).heightOfString(operationText, { width: opColW - 10 }) + 18
      );

      const leftBodyH = 6 + 20 + 13 + 13 + locTextH + 8 + purposeH + changingPointH + 6;

      const requesterDisplay = sanitizePdfText(
        `${request.requesterName || '—'}${requesterEmployeeCode ? ` (${requesterEmployeeCode})` : ''}`
      );
      const deptDisplay = sanitizePdfText(request.requesterDepartmentName || '—');

      const cardInnerW = rightW - 30;
      const reqTextH = doc.font('Helvetica-Bold').fontSize(8.8).heightOfString(requesterDisplay, {
        width: cardInnerW
      });
      const deptTextH = doc.font('Helvetica-Bold').fontSize(8.8).heightOfString(deptDisplay, {
        width: cardInnerW
      });
      const rightMinBodyH = 6 + Math.max(34, reqTextH + 20) + 6 + Math.max(34, deptTextH + 20) + 6;

      const bodyH = Math.max(leftBodyH, rightMinBodyH);

      // Left Panel: Specification Change Information
      drawRect(leftX, y, leftW, panelHeaderH, COLORS.navyDark, COLORS.navyDark);
      drawRect(leftX, y, 4, panelHeaderH, COLORS.tealAccent);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.white)
        .text('Specification Change Information', leftX + 10, y + 5, { lineBreak: false });

      drawRect(leftX, y + panelHeaderH, leftW, bodyH, COLORS.white, COLORS.tableHeaderBorder, 0.75);

      let ly = y + panelHeaderH + 6;
      // 2. Type
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('2. Type:', leftX + 9, ly + 1, { lineBreak: false });

      const reqTypeLower = (request.requestType ?? '').trim().toLowerCase();
      drawCheckbox(
        leftX + 102,
        ly,
        'Change (Modification)',
        reqTypeLower === 'change' || reqTypeLower === 'change (modification)'
      );
      drawCheckbox(
        leftX + 240,
        ly,
        'Disuse (Obsolete)',
        reqTypeLower === 'disuse' || reqTypeLower === 'disuse (obsolete)'
      );

      ly += 20;

      // 3. Content followed by 1) Location on a new line
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('3. Content:', leftX + 9, ly, { lineBreak: false });
      ly += 13;

      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('1) Location:', leftX + 14, ly, { lineBreak: false });
      ly += 13;

      const locGridX = leftX + 14;
      const locCols = [
        { title: 'Location / Division', val: sanitizePdfText(request.locationDivision || '—'), w: locCol1W },
        { title: 'Line', val: sanitizePdfText(request.line || '—'), w: locCol2W },
        { title: 'Operation / Machine', val: operationText, w: opColW }
      ];
      let lx = locGridX;
      for (const lc of locCols) {
        drawRect(lx, ly, lc.w, locTextH, COLORS.cardTint, COLORS.tableHeaderBorder, 0.65);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.6)
          .fillColor(COLORS.slate500)
          .text(lc.title.toUpperCase(), lx + 6, ly + 4, { width: lc.w - 12, lineBreak: false });
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(COLORS.slate900)
          .text(lc.val, lx + 6, ly + 14, { width: lc.w - 12 });
        lx += lc.w;
      }

      ly += locTextH + 8;

      // 2) Purpose
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('2) Purpose:', leftX + 14, ly, { lineBreak: false });
      doc
        .font('Helvetica')
        .fontSize(8.2)
        .fillColor(COLORS.slate900)
        .text(purposeText, leftX + 102, ly, { width: leftW - 112 });
      ly += purposeH;

      // 3) Changing point
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('3) Changing point:', leftX + 14, ly, { lineBreak: false });
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text(changingPointText, leftX + 102, ly, { width: leftW - 112 });

      // Right Panel: Requester & Department
      drawRect(rightX, y, rightW, panelHeaderH, COLORS.navyMid, COLORS.navyMid);
      drawRect(rightX, y, 4, panelHeaderH, COLORS.tealAccent);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.white)
        .text('Requester Information', rightX + 10, y + 5, { lineBreak: false });

      drawRect(rightX, y + panelHeaderH, rightW, bodyH, COLORS.white, COLORS.tableHeaderBorder, 0.75);

      const cardGap = 6;
      const cardPad = 6;
      const cardH = (bodyH - cardPad * 2 - cardGap) / 2;
      const rightFields = [
        { label: 'Requester', value: requesterDisplay },
        { label: 'Department', value: deptDisplay }
      ];

      rightFields.forEach((field, idx) => {
        const cy = y + panelHeaderH + cardPad + idx * (cardH + cardGap);
        drawRect(rightX + 8, cy, rightW - 16, cardH, COLORS.cardTint, COLORS.cardBorder, 0.65);
        drawRect(rightX + 8, cy, 3, cardH, COLORS.navyMid);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.6)
          .fillColor(COLORS.slate500)
          .text(field.label.toUpperCase(), rightX + 17, cy + 8, {
            width: cardInnerW - 2,
            lineBreak: false
          });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.8)
          .fillColor(COLORS.navyDark)
          .text(field.value, rightX + 17, cy + 20, {
            width: cardInnerW - 2
          });
      });

      y += panelHeaderH + bodyH + 8;
    };

    const drawChangePointTable = () => {
      const items = [...request.items].sort((a, b) => a.slNo - b.slNo);

      const cols = [
        { key: 'slNo', label: 'Sl. No.', width: 38, align: 'center' as const, mono: false },
        {
          key: 'gpsPartNumber',
          label: 'GPS Part Number',
          width: 108,
          align: 'left' as const,
          mono: true
        },
        {
          key: 'itemDescriptionSpec',
          label: 'Item Description & Specification',
          width: 215,
          align: 'left' as const,
          mono: false
        },
        { key: 'presentValue', label: 'Present', width: 145, align: 'center' as const, mono: false },
        {
          key: 'proposedValue',
          label: 'Proposed',
          width: 145,
          align: 'center' as const,
          mono: false
        },
        { key: 'remarks', label: 'Remarks', width: CONTENT_WIDTH - 651, align: 'left' as const, mono: false }
      ];

      const drawSectionAndTableHeader = (continued: boolean) => {
        const secH = 18;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, secH, COLORS.navyDark, COLORS.navyDark);
        drawRect(MARGIN_X, y, 4, secH, COLORS.tealAccent);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(COLORS.white)
          .text(
            continued ? 'Change Point Information (Continued)' : 'Change Point Information',
            MARGIN_X + 10,
            y + 5,
            { lineBreak: false }
          );
        doc
          .font('Helvetica')
          .fontSize(7.6)
          .fillColor('#BFDBFE')
          .text(`Total Items: ${items.length}`, MARGIN_X + CONTENT_WIDTH - 120, y + 5.5, {
            width: 112,
            align: 'right',
            lineBreak: false
          });
        y += secH;

        const thH = 20;
        let cx = MARGIN_X;
        for (const col of cols) {
          drawRect(cx, y, col.width, thH, COLORS.tableHeaderBg, COLORS.tableHeaderBorder, 0.75);
          doc
            .font('Helvetica-Bold')
            .fontSize(7.6)
            .fillColor(COLORS.tableHeaderText)
            .text(col.label, cx + 4, y + 6, {
              width: col.width - 8,
              align: col.align,
              lineBreak: false
            });
          cx += col.width;
        }
        y += thH;
      };

      // Ensure at least header + 1 row fits on current page, otherwise page break cleanly
      if (y + 62 > CONTENT_BOTTOM_Y) {
        doc.addPage();
        drawDmrHeader(true);
      }

      drawSectionAndTableHeader(false);

      if (items.length === 0) {
        const emptyH = 24;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, emptyH, COLORS.white, COLORS.slate300, 0.75);
        doc
          .font('Helvetica-Oblique')
          .fontSize(8)
          .fillColor(COLORS.slate500)
          .text('No change point items recorded on this request.', MARGIN_X + 10, y + 8, {
            width: CONTENT_WIDTH - 20,
            align: 'center'
          });
        y += emptyH + 8;
        return;
      }

      items.forEach((item, idx) => {
        const cellValues: Record<string, string> = {
          slNo: String(item.slNo),
          gpsPartNumber: sanitizePdfText(item.gpsPartNumber || '—'),
          itemDescriptionSpec: sanitizePdfText(item.itemDescriptionSpec || '—'),
          presentValue: sanitizePdfText(item.presentValue || '—'),
          proposedValue: sanitizePdfText(item.proposedValue?.trim() ? item.proposedValue : '—'),
          remarks: sanitizePdfText(item.remarks?.trim() ? item.remarks : '—')
        };

        let maxTextH = 10;
        for (const col of cols) {
          doc.font(col.mono ? 'Courier-Bold' : 'Helvetica').fontSize(7.8);
          const h = doc.heightOfString(cellValues[col.key], {
            width: col.width - 10,
            lineGap: 1.2
          });
          if (h > maxTextH) maxTextH = h;
        }
        const rowH = Math.max(20, Math.ceil(maxTextH + 10));

        if (y + rowH > CONTENT_BOTTOM_Y) {
          doc.addPage();
          drawDmrHeader(true);
          drawSectionAndTableHeader(true);
        }

        const bg = idx % 2 === 1 ? COLORS.slate50 : COLORS.white;
        let cx = MARGIN_X;
        for (const col of cols) {
          drawRect(cx, y, col.width, rowH, bg, COLORS.slate300, 0.65);
          doc
            .font(col.mono ? 'Courier-Bold' : 'Helvetica')
            .fontSize(7.8)
            .fillColor(col.key === 'gpsPartNumber' ? COLORS.navyDark : COLORS.slate900)
            .text(cellValues[col.key], cx + 5, y + 5, {
              width: col.width - 10,
              align: col.align,
              lineGap: 1.2
            });
          cx += col.width;
        }
        y += rowH;
      });

      y += 9;
    };

    const drawApprovalSummaryStrip = () => {
      const stagesByNumber = new Map(
        (request.approvalStages ?? []).map((s) => [s.stageNumber, s])
      );
      const activeStageNumber =
        request.status === 'IN_APPROVAL' ? resolveActiveStageNumber(request) : 0;

      const stripHeaderH = 18;
      const stripBoxH = 74;
      const rejectedStageWithComment = (request.approvalStages ?? []).find(
        (s) => s.status === 'REJECTED' && s.comments?.trim()
      );
      const multiStageApprovals = (request.approvalStages ?? []).filter(
        (s) => (s.stageApprovals?.length ?? 0) > 0 && (s.stageApprovals!.length > 1 || s.status === 'PENDING')
      );
      const dualApprovalNoteText =
        multiStageApprovals.length > 0
          ? sanitizePdfText(
              multiStageApprovals
                .map((s) => {
                  const list = s.stageApprovals!
                    .map(
                      (a) =>
                        `${a.stageRoleTag ? `GPS ${a.stageRoleTag}: ` : ''}${a.actorName}${
                          a.actorEmployeeCode ? ` (${a.actorEmployeeCode})` : ''
                        } — ${formatShortDateTime(a.actedAt)}`
                    )
                    .join(' | ');
                  return `Stage ${s.stageNumber} Individual Approvals (${s.stageApprovals!.length}/${
                    s.assignedApproverIds?.length ?? s.stageApprovals!.length
                  }): ${list}`;
                })
                .join('\n')
            )
          : '';
      const dualApprovalNoteH = dualApprovalNoteText
        ? Math.max(
            18,
            Math.ceil(
              doc.font('Helvetica').fontSize(7.2).heightOfString(dualApprovalNoteText, {
                width: CONTENT_WIDTH - 18
              }) + 8
            )
          )
        : 0;
      const rejectionNoteText = rejectedStageWithComment
        ? sanitizePdfText(
            `Rejection Reason (Stage ${rejectedStageWithComment.stageNumber} — ${rejectedStageWithComment.stageName}): ${rejectedStageWithComment.comments!.trim()}`
          )
        : '';
      const rejectionNoteH = rejectionNoteText
        ? Math.max(
            20,
            Math.ceil(
              doc.font('Helvetica').fontSize(7.4).heightOfString(rejectionNoteText, {
                width: CONTENT_WIDTH - 18
              }) + 10
            )
          )
        : 0;
      const totalStripH =
        stripHeaderH +
        stripBoxH +
        (dualApprovalNoteH > 0 ? dualApprovalNoteH + 4 : 0) +
        (rejectionNoteH > 0 ? rejectionNoteH + 4 : 0) +
        6;

      if (y + totalStripH > CONTENT_BOTTOM_Y) {
        doc.addPage();
        drawDmrHeader(true);
      }

      drawRect(MARGIN_X, y, CONTENT_WIDTH, stripHeaderH, COLORS.navyDark, COLORS.navyDark);
      drawRect(MARGIN_X, y, 4, stripHeaderH, COLORS.tealAccent);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.white)
        .text(
          'Authorization & Approval Sign-Off Summary',
          MARGIN_X + 10,
          y + 5,
          { lineBreak: false }
        );
      y += stripHeaderH;

      const boxW = CONTENT_WIDTH / 6;

      // Box 0: Requester
      {
        const bx = MARGIN_X;
        const submitted = Boolean(request.submittedAt);
        drawRect(bx, y, boxW, stripBoxH, COLORS.white, COLORS.tableHeaderBorder, 0.75);
        drawRect(bx, y, boxW, 22, COLORS.tableHeaderBg, COLORS.tableHeaderBorder, 0.65);

        doc
          .font('Helvetica-Bold')
          .fontSize(7.2)
          .fillColor(COLORS.navyDark)
          .text('Requester', bx + 4, y + 4, {
            width: boxW - 8,
            align: 'center',
            lineBreak: false
          });
        doc
          .font('Helvetica')
          .fontSize(6.4)
          .fillColor(COLORS.slate600)
          .text('Originator / User', bx + 4, y + 12.5, {
            width: boxW - 8,
            align: 'center',
            lineBreak: false
          });

        drawRoundedRect(
          bx + 12,
          y + 26,
          boxW - 24,
          13,
          3.5,
          submitted ? COLORS.emeraldBg : COLORS.slate100,
          submitted ? COLORS.emeraldBorder : COLORS.slate300,
          0.6
        );
        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor(submitted ? COLORS.emeraldText : COLORS.slate600)
          .text(submitted ? 'SUBMITTED' : 'DRAFT', bx + 14, y + 29.5, {
            width: boxW - 28,
            align: 'center',
            lineBreak: false
          });

        doc
          .font('Helvetica-Bold')
          .fontSize(7.3)
          .fillColor(COLORS.slate900)
          .text(sanitizePdfText(request.requesterName || '—'), bx + 5, y + 42, {
            width: boxW - 10,
            height: 10,
            ellipsis: true,
            align: 'center'
          });

        doc
          .font('Helvetica')
          .fontSize(6.3)
          .fillColor(COLORS.slate600)
          .text(
            sanitizePdfText(request.requesterDepartmentName || '—'),
            bx + 5,
            y + 52,
            { width: boxW - 10, height: 10, ellipsis: true, align: 'center' }
          );

        doc
          .font('Helvetica')
          .fontSize(6.0)
          .fillColor(COLORS.slate500)
          .text(
            submitted ? formatShortDateTime(request.submittedAt) : 'Not submitted',
            bx + 4,
            y + 62,
            { width: boxW - 8, align: 'center', lineBreak: false }
          );
      }

      // Boxes 1..5: Sequential Approval Stages 1..5
      for (const stageDef of WORKFLOW_STAGES) {
        const bx = MARGIN_X + stageDef.stageNumber * boxW;
        const stage = stagesByNumber.get(stageDef.stageNumber);
        const boxTitle = DMR_STAGE_BOX_TITLES[stageDef.stageNumber] ?? stageDef.stageName;
        const isCurrentPending =
          request.status === 'IN_APPROVAL' &&
          (stage?.status === 'PENDING' || stageDef.stageNumber === activeStageNumber);

        drawRect(bx, y, boxW, stripBoxH, COLORS.white, COLORS.tableHeaderBorder, 0.75);
        drawRect(
          bx,
          y,
          boxW,
          22,
          isCurrentPending ? COLORS.navySoft : COLORS.tableHeaderBg,
          COLORS.tableHeaderBorder,
          0.65
        );

        doc
          .font('Helvetica-Bold')
          .fontSize(7.1)
          .fillColor(COLORS.navyDark)
          .text(`Stage ${stageDef.stageNumber}: ${boxTitle}`, bx + 3, y + 4, {
            width: boxW - 6,
            height: 9,
            ellipsis: true,
            align: 'center'
          });
        doc
          .font('Helvetica')
          .fontSize(6.1)
          .fillColor(COLORS.slate600)
          .text(sanitizePdfText(stageDef.expectedRoleLabel), bx + 3, y + 12.5, {
            width: boxW - 6,
            height: 9,
            ellipsis: true,
            align: 'center'
          });

        if (!stage) {
          drawRoundedRect(bx + 12, y + 26, boxW - 24, 13, 3.5, COLORS.slate100, COLORS.slate300, 0.6);
          doc
            .font('Helvetica-Bold')
            .fontSize(6.3)
            .fillColor(COLORS.slate600)
            .text('NOT INITIATED', bx + 14, y + 29.5, {
              width: boxW - 28,
              align: 'center',
              lineBreak: false
            });
          doc
            .font('Helvetica')
            .fontSize(6.6)
            .fillColor(COLORS.slate500)
            .text('Awaiting submission', bx + 5, y + 47, {
              width: boxW - 10,
              align: 'center',
              lineBreak: false
            });
          continue;
        }

        const stInfo = getStageStatusDisplay(stage.status);
        drawRoundedRect(bx + 12, y + 26, boxW - 24, 13, 3.5, stInfo.bg, stInfo.border, 0.6);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor(stInfo.text)
          .text(stInfo.shortLabel, bx + 14, y + 29.5, {
            width: boxW - 28,
            align: 'center',
            lineBreak: false
          });

        const multiEligibleLabel =
          stage.assignedApprovers && stage.assignedApprovers.length > 1
            ? stage.approvalPolicy === 'ALL_REQUIRED' && stage.stageApprovals && stage.stageApprovals.length > 0
              ? `${stage.stageApprovals.length}/${stage.assignedApprovers.length} Approved`
              : stage.assignedApprovers.map((a) => a.displayName).join(' & ')
            : stage.assignedApproverName;
        const personName = sanitizePdfText(
          (stage.stageApprovals && stage.stageApprovals.length > 1
            ? stage.stageApprovals.map((a) => a.actorName).join(' & ')
            : stage.actedByName) ||
            multiEligibleLabel ||
            'Unassigned'
        );
        doc
          .font('Helvetica-Bold')
          .fontSize(7.2)
          .fillColor(COLORS.slate900)
          .text(personName, bx + 4, y + 42, {
            width: boxW - 8,
            height: 10,
            ellipsis: true,
            align: 'center'
          });

        const subLine = stage.actedAt
          ? `Decided: ${stage.decision ?? stInfo.shortLabel}`
          : stage.status === 'PENDING'
          ? 'Action Required'
          : stage.status === 'SKIPPED'
          ? 'Workflow Halted'
          : 'Waiting';
        doc
          .font('Helvetica')
          .fontSize(6.2)
          .fillColor(COLORS.slate600)
          .text(subLine, bx + 4, y + 52, {
            width: boxW - 8,
            align: 'center',
            lineBreak: false
          });

        doc
          .font('Helvetica')
          .fontSize(6.0)
          .fillColor(COLORS.slate500)
          .text(
            stage.actedAt ? formatShortDateTime(stage.actedAt) : '—',
            bx + 4,
            y + 62,
            { width: boxW - 8, align: 'center', lineBreak: false }
          );
      }

      y += stripBoxH;

      if (dualApprovalNoteText) {
        y += 4;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, dualApprovalNoteH, COLORS.cardTint, COLORS.cardBorder, 0.7);
        doc
          .font('Helvetica')
          .fontSize(7.2)
          .fillColor(COLORS.navyDark)
          .text(dualApprovalNoteText, MARGIN_X + 9, y + 4.5, {
            width: CONTENT_WIDTH - 18
          });
        y += dualApprovalNoteH;
      }

      if (rejectionNoteText) {
        y += 4;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, rejectionNoteH, COLORS.redBg, COLORS.redBorder, 0.7);
        doc
          .font('Helvetica')
          .fontSize(7.4)
          .fillColor(COLORS.redText)
          .text(rejectionNoteText, MARGIN_X + 9, y + 5, {
            width: CONTENT_WIDTH - 18
          });
        y += rejectionNoteH;
      }

      y += 6;
    };

    const stampPageFooters = () => {
      const range = doc.bufferedPageRange();
      const totalPages = range.count;
      const reqLabel = sanitizePdfText(
        request.changeNo ||
          (request.status === 'DRAFT' ? 'Draft (Not Submitted)' : 'Pending GPS TL/GL Approval')
      );

      for (let i = 0; i < totalPages; i += 1) {
        doc.switchToPage(range.start + i);
        doc.save();
        doc
          .lineWidth(0.6)
          .strokeColor(COLORS.slate300)
          .moveTo(MARGIN_X, FOOTER_LINE_Y)
          .lineTo(MARGIN_X + CONTENT_WIDTH, FOOTER_LINE_Y)
          .stroke();

        doc
          .font('Helvetica')
          .fontSize(7.2)
          .fillColor(COLORS.slate500)
          .text(
            `GPS Part Spec Change Management  |  Request: ${reqLabel}`,
            MARGIN_X,
            FOOTER_TEXT_Y,
            { width: 420, lineBreak: false }
          );

        doc
          .font('Helvetica')
          .fontSize(7.2)
          .fillColor(COLORS.slate500)
          .text(
            `Generated: ${formatDateTime(generatedAtIso)}   |   Page ${i + 1} of ${totalPages}`,
            MARGIN_X + 420,
            FOOTER_TEXT_Y,
            { width: CONTENT_WIDTH - 420, align: 'right', lineBreak: false }
          );
        doc.restore();
      }
    };

    try {
      drawDmrHeader(false);
      drawSpecificationAndRequesterPanels();
      drawChangePointTable();
      drawApprovalSummaryStrip();
      stampPageFooters();
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
