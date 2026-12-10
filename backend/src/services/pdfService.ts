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
  navyDark: '#0F2744',
  navyMid: '#1E3A5F',
  navySoft: '#EFF6FF',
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
  1: 'User Manager Approval',
  2: 'User HOD Approval',
  3: 'GPS TL/GL Approval',
  4: 'GPS DM Approval',
  5: 'GPS Mgr/HOD Approval'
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

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  return date.toISOString().slice(0, 10);
}

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  return date.toISOString().replace('T', ' ').slice(0, 16) + 'Z';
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
    case 'IN_APPROVAL':
      return {
        label: `IN APPROVAL (STAGE ${request.currentStage}/5)`,
        bg: COLORS.blueBg,
        text: COLORS.blueText,
        border: COLORS.blueBorder
      };
    case 'REJECTED':
      return {
        label: 'REJECTED',
        bg: COLORS.redBg,
        text: COLORS.redText,
        border: COLORS.redBorder
      };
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

function getStageStatusDisplay(status: StageStatus): {
  shortLabel: string;
  fullLabel: string;
  bg: string;
  text: string;
  border: string;
  isCompleted: boolean;
} {
  switch (status) {
    case 'APPROVED':
    case 'COMPLETED':
      return {
        shortLabel: 'APPROVED',
        fullLabel: 'Completed (Approved)',
        bg: COLORS.emeraldBg,
        text: COLORS.emeraldText,
        border: COLORS.emeraldBorder,
        isCompleted: true
      };
    case 'PENDING':
      return {
        shortLabel: 'PENDING',
        fullLabel: 'Pending Approval',
        bg: COLORS.blueBg,
        text: COLORS.blueText,
        border: COLORS.blueBorder,
        isCompleted: false
      };
    case 'REJECTED':
      return {
        shortLabel: 'REJECTED',
        fullLabel: 'Rejected',
        bg: COLORS.redBg,
        text: COLORS.redText,
        border: COLORS.redBorder,
        isCompleted: true
      };
    case 'SKIPPED':
      return {
        shortLabel: 'HALTED',
        fullLabel: 'Halted / Skipped',
        bg: COLORS.slate100,
        text: COLORS.slate500,
        border: COLORS.slate300,
        isCompleted: false
      };
    case 'WAITING':
    default:
      return {
        shortLabel: 'WAITING',
        fullLabel: 'Waiting (Queued)',
        bg: COLORS.slate50,
        text: COLORS.slate600,
        border: COLORS.slate300,
        isCompleted: false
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

export function buildPdfFilename(request: ChangeRequestRecord): string {
  const rawToken =
    request.changeNo ||
    (request.status === 'DRAFT' ? `Draft_${request.id}` : request.id);
  const safeToken = rawToken.replace(/[^A-Za-z0-9_-]/g, '_');
  return `DMR1213_${safeToken}.pdf`;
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
        Title: `DMR1213 - ${
          request.changeNo ||
          (request.status === 'DRAFT' ? `Draft ${request.id}` : `Ref ${request.id}`)
        }`,
        Author: 'GPS Part Spec Change Management System',
        Subject: 'GPS Part Spec Change & Change Point Information Sheet (DMR1213)'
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
        (request.status === 'DRAFT'
          ? `Draft (${request.id})`
          : `Pending TL/GL (${request.id})`);
      const statusInfo = getRequestStatusDisplay(request);

      if (isContinuation) {
        drawRect(MARGIN_X, y, CONTENT_WIDTH, 28, COLORS.navyDark, COLORS.navyDark);
        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor(COLORS.white)
          .text(
            'GPS part spec change & change point information sheet (DMR1213) — Continuation',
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
        drawRect(MARGIN_X + 668, y + 5, 110, 18, statusInfo.bg, statusInfo.border, 0.75);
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

      // Page 1 Full DMR1213 Header Block
      const headerHeight = 58;
      const leftWidth = 486;
      const rightWidth = CONTENT_WIDTH - leftWidth;

      drawRect(MARGIN_X, y, CONTENT_WIDTH, headerHeight, COLORS.white, COLORS.navyDark, 1);
      // Left accent bar
      drawRect(MARGIN_X, y, 5, headerHeight, COLORS.navyDark);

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

      // Right 2x2 DMR1213 Metadata Grid
      const rx = MARGIN_X + leftWidth;
      const colW = rightWidth / 2;
      const rowH = headerHeight / 2;

      const metaCells = [
        { x: rx, cy: y, label: 'Form Ref / Year of Est.', value: 'DMR1213  |  2016' },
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
        drawRect(cell.x, cell.cy, colW, rowH, COLORS.slate50, COLORS.slate300, 0.75);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.6)
          .fillColor(COLORS.slate500)
          .text(cell.label.toUpperCase(), cell.x + 6, cell.cy + 4, {
            width: colW - 12,
            lineBreak: false
          });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.3)
          .fillColor(COLORS.navyDark)
          .text(sanitizePdfText(cell.value), cell.x + 6, cell.cy + 14.5, {
            width: colW - 12,
            lineBreak: false
          });
      }

      y += headerHeight + 4;

      // Status & Change No. Summary Bar
      const barH = 24;
      drawRect(MARGIN_X, y, CONTENT_WIDTH, barH, COLORS.slate100, COLORS.slate300, 0.75);

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLORS.slate700)
        .text('1. Change No.:', MARGIN_X + 8, y + 7.5, { lineBreak: false });

      doc
        .font(request.changeNo ? 'Courier-Bold' : 'Helvetica-Oblique')
        .fontSize(request.changeNo ? 10.2 : 8.1)
        .fillColor(request.changeNo ? COLORS.navyDark : COLORS.slate600)
        .text(
          sanitizePdfText(getChangeNoPdfDisplay(request)),
          MARGIN_X + 76,
          y + (request.changeNo ? 6.5 : 7.8),
          { width: 275, height: 12, ellipsis: true }
        );

      doc
        .font('Helvetica')
        .fontSize(7.2)
        .fillColor(COLORS.slate600)
        .text(
          'Rule: GPS+MMYY+Serial (assigned at GPS TL/GL approval)',
          MARGIN_X + 356,
          y + 8,
          { width: 222, lineBreak: false }
        );

      // Status Pill on Right
      const pillW = 190;
      const pillX = MARGIN_X + CONTENT_WIDTH - pillW - 6;
      drawRect(pillX, y + 3, pillW, 18, statusInfo.bg, statusInfo.border, 0.85);
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor(statusInfo.text)
        .text(statusInfo.label, pillX + 4, y + 8.2, {
          width: pillW - 8,
          align: 'center',
          lineBreak: false
        });

      y += barH + 5;
    };

    const drawSpecificationAndRequesterPanels = () => {
      const gap = 8;
      const leftW = 472;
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
      const opColW = locGridW - 240;
      const purposeH = Math.max(
        18,
        doc.font('Helvetica').fontSize(8.2).heightOfString(purposeText, { width: leftW - 102 }) + 6
      );
      const changingPointH = Math.max(
        18,
        doc.font('Helvetica-Bold').fontSize(8.2).heightOfString(changingPointText, {
          width: leftW - 116
        }) + 6
      );
      const locTextH = Math.max(
        28,
        doc.font('Helvetica').fontSize(8).heightOfString(operationText, { width: opColW - 10 }) + 18
      );

      const leftBodyH = 6 + 20 + 14 + locTextH + 6 + purposeH + changingPointH + 6;

      const requesterDisplay = sanitizePdfText(
        `${request.requesterName || '—'}${requesterEmployeeCode ? ` (${requesterEmployeeCode})` : ''}`
      );
      const deptDisplay = sanitizePdfText(request.requesterDepartmentName || '—');
      const emailDisplay = sanitizePdfText(request.requesterPicEmail || '—');
      const outcomeLabel =
        request.status === 'FINAL_APPROVED' && request.finalApprovedAt
          ? 'Final Approved'
          : (request.status === 'REJECTED' || request.status === 'RETURNED_FOR_CORRECTION') &&
            request.rejectedAt
          ? 'Rejected / Halted'
          : 'Last Updated';
      const outcomeValue =
        request.status === 'FINAL_APPROVED' && request.finalApprovedAt
          ? formatDateTime(request.finalApprovedAt)
          : (request.status === 'REJECTED' || request.status === 'RETURNED_FOR_CORRECTION') &&
            request.rejectedAt
          ? formatDateTime(request.rejectedAt)
          : formatDateTime(request.updatedAt);

      const rightRows: Array<{ label: string; value: string; mono?: boolean }> = [
        { label: 'Requester', value: requesterDisplay },
        { label: 'Department', value: deptDisplay },
        { label: 'PIC Email ID', value: emailDisplay, mono: true },
        { label: 'Request ID', value: sanitizePdfText(request.id), mono: true },
        {
          label: 'Submitted',
          value: request.submittedAt ? formatDateTime(request.submittedAt) : 'Not yet submitted'
        },
        { label: outcomeLabel, value: outcomeValue }
      ];

      const noteText =
        'Note: User has to raise the request for old part and stock should be zero from GPS.';
      const noteH = 22;
      const rightBodyH = rightRows.length * 16 + noteH + 10;

      const bodyH = Math.max(leftBodyH, rightBodyH);

      // Left Panel: Specification Change Information
      drawRect(leftX, y, leftW, panelHeaderH, COLORS.navyDark, COLORS.navyDark);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.white)
        .text('Specification Change Information', leftX + 8, y + 5, { lineBreak: false });

      drawRect(leftX, y + panelHeaderH, leftW, bodyH, COLORS.white, COLORS.slate300, 0.75);

      let ly = y + panelHeaderH + 6;
      // 2. Type
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('2. Type:', leftX + 8, ly + 1, { lineBreak: false });

      const reqTypeLower = (request.requestType ?? '').trim().toLowerCase();
      drawCheckbox(leftX + 78, ly, 'Change', reqTypeLower === 'change');
      drawCheckbox(leftX + 160, ly, 'Disuse', reqTypeLower === 'disuse');

      ly += 20;

      // 3. Content -> 1) Location
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('3. Content  —  1) Location:', leftX + 8, ly + 2, { lineBreak: false });
      ly += 14;

      const locGridX = leftX + 14;
      const locCols = [
        { title: 'Location / Division', val: sanitizePdfText(request.locationDivision || '—'), w: 120 },
        { title: 'Line', val: sanitizePdfText(request.line || '—'), w: 120 },
        { title: 'Operation / Machine', val: operationText, w: locGridW - 240 }
      ];
      let lx = locGridX;
      for (const lc of locCols) {
        drawRect(lx, ly, lc.w, locTextH, COLORS.slate50, COLORS.slate300, 0.6);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.8)
          .fillColor(COLORS.slate500)
          .text(lc.title.toUpperCase(), lx + 5, ly + 4, { width: lc.w - 10, lineBreak: false });
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(COLORS.slate900)
          .text(lc.val, lx + 5, ly + 14, { width: lc.w - 10 });
        lx += lc.w;
      }

      ly += locTextH + 6;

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
        .text(purposeText, leftX + 94, ly, { width: leftW - 102 });
      ly += purposeH;

      // 3) Changing point *
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text('3) Changing point *:', leftX + 14, ly, { lineBreak: false });
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(COLORS.navyDark)
        .text(changingPointText, leftX + 108, ly, { width: leftW - 116 });

      // Right Panel: Requester & Document Metadata
      drawRect(rightX, y, rightW, panelHeaderH, COLORS.navyMid, COLORS.navyMid);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.white)
        .text('Requester & Workflow Metadata', rightX + 8, y + 5, { lineBreak: false });

      drawRect(rightX, y + panelHeaderH, rightW, bodyH, COLORS.white, COLORS.slate300, 0.75);

      let ry = y + panelHeaderH + 6;
      for (const r of rightRows) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.6)
          .fillColor(COLORS.slate600)
          .text(`${r.label}:`, rightX + 8, ry, { width: 82, lineBreak: false });
        doc
          .font(r.mono ? 'Courier' : 'Helvetica')
          .fontSize(r.mono ? 7.5 : 8)
          .fillColor(COLORS.slate900)
          .text(r.value, rightX + 90, ry, {
            width: rightW - 98,
            height: 12,
            ellipsis: true
          });
        ry += 16;
      }

      // DMR1213 Note box at bottom of right panel
      const noteY = y + panelHeaderH + bodyH - noteH - 6;
      drawRect(rightX + 8, noteY, rightW - 16, noteH, COLORS.slate50, COLORS.slate300, 0.6);
      doc
        .font('Helvetica-Oblique')
        .fontSize(7)
        .fillColor(COLORS.slate700)
        .text(noteText, rightX + 13, noteY + 4, { width: rightW - 26 });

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
        { key: 'presentValue', label: 'Present', width: 145, align: 'left' as const, mono: false },
        {
          key: 'proposedValue',
          label: 'Proposed',
          width: 145,
          align: 'left' as const,
          mono: false
        },
        { key: 'remarks', label: 'Remarks', width: CONTENT_WIDTH - 651, align: 'left' as const, mono: false }
      ];

      const drawSectionAndTableHeader = (continued: boolean) => {
        const secH = 18;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, secH, COLORS.navyDark, COLORS.navyDark);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(COLORS.white)
          .text(
            continued ? 'Change Point Information (Continued)' : 'Change Point Information',
            MARGIN_X + 8,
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
          drawRect(cx, y, col.width, thH, COLORS.slate200, COLORS.slate300, 0.75);
          doc
            .font('Helvetica-Bold')
            .fontSize(7.6)
            .fillColor(COLORS.navyDark)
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

    const drawApprovalSections = () => {
      const stagesByNumber = new Map(
        request.approvalStages.map((s) => [s.stageNumber, s])
      );

      // Part 1: DMR1213 6-Box Authorization Strip
      const stripHeaderH = 17;
      const stripBoxH = 72;
      const totalStripH = stripHeaderH + stripBoxH + 7;

      if (y + totalStripH > CONTENT_BOTTOM_Y) {
        doc.addPage();
        drawDmrHeader(true);
      }

      drawRect(MARGIN_X, y, CONTENT_WIDTH, stripHeaderH, COLORS.navyDark, COLORS.navyDark);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.white)
        .text(
          'Authorization & Approval Sign-Off Summary (DMR1213 Workflow)',
          MARGIN_X + 8,
          y + 5,
          { lineBreak: false }
        );
      y += stripHeaderH;

      const boxW = CONTENT_WIDTH / 6;

      // Box 0: Requestor Submission
      {
        const bx = MARGIN_X;
        const submitted = Boolean(request.submittedAt);
        drawRect(bx, y, boxW, stripBoxH, COLORS.white, COLORS.slate300, 0.75);
        drawRect(bx, y, boxW, 22, COLORS.slate100, COLORS.slate300, 0.65);

        doc
          .font('Helvetica-Bold')
          .fontSize(7.2)
          .fillColor(COLORS.navyDark)
          .text('Requestor', bx + 4, y + 4, { width: boxW - 8, align: 'center', lineBreak: false });
        doc
          .font('Helvetica')
          .fontSize(6.5)
          .fillColor(COLORS.slate600)
          .text('Originator / User', bx + 4, y + 12.5, {
            width: boxW - 8,
            align: 'center',
            lineBreak: false
          });

        const badgeBg = submitted ? COLORS.emeraldBg : COLORS.slate100;
        const badgeBorder = submitted ? COLORS.emeraldBorder : COLORS.slate300;
        const badgeText = submitted ? COLORS.emeraldText : COLORS.slate600;
        drawRect(bx + 12, y + 26, boxW - 24, 13, badgeBg, badgeBorder, 0.6);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.6)
          .fillColor(badgeText)
          .text(submitted ? 'SUBMITTED' : 'DRAFT', bx + 14, y + 29.5, {
            width: boxW - 28,
            align: 'center',
            lineBreak: false
          });

        const reqName = sanitizePdfText(request.requesterName || '—');
        doc
          .font('Helvetica-Bold')
          .fontSize(7.4)
          .fillColor(COLORS.slate900)
          .text(reqName, bx + 5, y + 41, {
            width: boxW - 10,
            height: 10,
            ellipsis: true,
            align: 'center'
          });

        doc
          .font('Helvetica')
          .fontSize(6.4)
          .fillColor(COLORS.slate600)
          .text(
            requesterEmployeeCode
              ? `ID: ${sanitizePdfText(requesterEmployeeCode)}`
              : sanitizePdfText(request.requesterDepartmentName),
            bx + 5,
            y + 51,
            { width: boxW - 10, height: 10, ellipsis: true, align: 'center' }
          );

        doc
          .font('Helvetica')
          .fontSize(6.1)
          .fillColor(COLORS.slate500)
          .text(
            submitted ? formatShortDateTime(request.submittedAt) : 'Not submitted',
            bx + 4,
            y + 60,
            { width: boxW - 8, align: 'center', lineBreak: false }
          );
      }

      // Boxes 1..5: Approval Stages 1..5
      for (const stageDef of WORKFLOW_STAGES) {
        const bx = MARGIN_X + stageDef.stageNumber * boxW;
        const stage = stagesByNumber.get(stageDef.stageNumber);
        const boxTitle = DMR_STAGE_BOX_TITLES[stageDef.stageNumber] ?? stageDef.stageName;

        drawRect(bx, y, boxW, stripBoxH, COLORS.white, COLORS.slate300, 0.75);
        const isCurrentPending =
          request.status === 'IN_APPROVAL' &&
          stage?.stageNumber === request.currentStage &&
          stage?.status === 'PENDING';

        drawRect(
          bx,
          y,
          boxW,
          22,
          isCurrentPending ? COLORS.navySoft : COLORS.slate100,
          COLORS.slate300,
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
          .fontSize(6.2)
          .fillColor(COLORS.slate600)
          .text(sanitizePdfText(stageDef.expectedRoleLabel), bx + 3, y + 12.5, {
            width: boxW - 6,
            height: 9,
            ellipsis: true,
            align: 'center'
          });

        if (!stage) {
          drawRect(bx + 12, y + 26, boxW - 24, 13, COLORS.slate100, COLORS.slate300, 0.6);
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
            .fontSize(6.8)
            .fillColor(COLORS.slate500)
            .text('Awaiting submission', bx + 5, y + 46, {
              width: boxW - 10,
              align: 'center',
              lineBreak: false
            });
          continue;
        }

        const stInfo = getStageStatusDisplay(stage.status);
        drawRect(bx + 12, y + 26, boxW - 24, 13, stInfo.bg, stInfo.border, 0.6);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor(stInfo.text)
          .text(stInfo.shortLabel, bx + 14, y + 29.5, {
            width: boxW - 28,
            align: 'center',
            lineBreak: false
          });

        const personName = sanitizePdfText(
          stage.actedByName || stage.assignedApproverName || 'Unassigned'
        );
        doc
          .font('Helvetica-Bold')
          .fontSize(7.2)
          .fillColor(COLORS.slate900)
          .text(personName, bx + 4, y + 41, {
            width: boxW - 8,
            height: 10,
            ellipsis: true,
            align: 'center'
          });

        doc
          .font('Helvetica')
          .fontSize(6.2)
          .fillColor(COLORS.slate600)
          .text(
            stage.actedAt
              ? `Decided: ${stage.decision ?? stInfo.shortLabel}`
              : stage.status === 'PENDING'
              ? 'Action Required'
              : stage.status === 'SKIPPED'
              ? 'Workflow Stopped'
              : 'Queued',
            bx + 4,
            y + 51,
            { width: boxW - 8, align: 'center', lineBreak: false }
          );

        doc
          .font('Helvetica')
          .fontSize(6.0)
          .fillColor(COLORS.slate500)
          .text(
            stage.actedAt ? formatShortDateTime(stage.actedAt) : '—',
            bx + 4,
            y + 60,
            { width: boxW - 8, align: 'center', lineBreak: false }
          );
      }

      y += stripBoxH + 7;

      // Part 2: Detailed Approval History & Comments Table
      const hCols = [
        { key: 'stage', label: 'Stage', width: 42, align: 'center' as const },
        { key: 'role', label: 'Approver Role', width: 138, align: 'left' as const },
        { key: 'person', label: 'Assigned / Acted By', width: 168, align: 'left' as const },
        { key: 'status', label: 'Approval Status', width: 96, align: 'left' as const },
        { key: 'decision', label: 'Decision', width: 56, align: 'center' as const },
        { key: 'timestamp', label: 'Timestamp', width: 100, align: 'left' as const },
        {
          key: 'comments',
          label: 'Comments / Rejection Reason',
          width: CONTENT_WIDTH - 600,
          align: 'left' as const
        }
      ];

      const drawHistoryTableHeader = (continued: boolean) => {
        const secH = 18;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, secH, COLORS.navyMid, COLORS.navyMid);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.3)
          .fillColor(COLORS.white)
          .text(
            continued
              ? 'Approval History, Decisions & Comments (Continued)'
              : 'Approval History, Decisions & Comments',
            MARGIN_X + 8,
            y + 5,
            { lineBreak: false }
          );
        y += secH;

        const thH = 18;
        let cx = MARGIN_X;
        for (const col of hCols) {
          drawRect(cx, y, col.width, thH, COLORS.slate200, COLORS.slate300, 0.75);
          doc
            .font('Helvetica-Bold')
            .fontSize(7.4)
            .fillColor(COLORS.navyDark)
            .text(col.label, cx + 4, y + 5.5, {
              width: col.width - 8,
              align: col.align,
              lineBreak: false
            });
          cx += col.width;
        }
        y += thH;
      };

      // Avoid stranding a single row at the bottom of a page when the entire history table
      // is short and fits cleanly on the next page.
      if (y + 36 + Math.min(request.approvalStages.length, 5) * 20 > CONTENT_BOTTOM_Y && y > 350) {
        doc.addPage();
        drawDmrHeader(true);
      } else if (y + 60 > CONTENT_BOTTOM_Y) {
        doc.addPage();
        drawDmrHeader(true);
      }

      drawHistoryTableHeader(false);

      if (request.approvalStages.length === 0) {
        const msgH = 26;
        drawRect(MARGIN_X, y, CONTENT_WIDTH, msgH, COLORS.white, COLORS.slate300, 0.75);
        doc
          .font('Helvetica-Oblique')
          .fontSize(8)
          .fillColor(COLORS.slate600)
          .text(
            'This request is in Draft status. The 5-stage sequential approval history will be created upon submission.',
            MARGIN_X + 10,
            y + 8.5,
            { width: CONTENT_WIDTH - 20, align: 'center' }
          );
        y += msgH;
        return;
      }

      const sortedStages = [...request.approvalStages].sort(
        (a, b) => a.stageNumber - b.stageNumber
      );

      for (let i = 0; i < sortedStages.length; i += 1) {
        const st = sortedStages[i];
        const stInfo = getStageStatusDisplay(st.status);

        const personText = st.actedByName
          ? st.assignedApproverName && st.actedByName !== st.assignedApproverName
            ? `${st.actedByName} (for ${st.assignedApproverName})`
            : st.actedByName
          : st.assignedApproverName
          ? `${st.assignedApproverName}${st.assignedApproverEmail ? ` (${st.assignedApproverEmail})` : ''}`
          : 'Unassigned';

        const rowValues: Record<string, string> = {
          stage: `Stage ${st.stageNumber}`,
          role: sanitizePdfText(st.stageName || st.expectedRoleLabel),
          person: sanitizePdfText(personText),
          status: stInfo.fullLabel,
          decision: sanitizePdfText(
            st.decision ?? (st.status === 'PENDING' ? 'Pending' : '—')
          ),
          timestamp: st.actedAt ? formatDateTime(st.actedAt) : '—',
          comments: sanitizePdfText(st.comments?.trim() ? st.comments : '—')
        };

        let maxH = 10;
        for (const col of hCols) {
          doc.font(col.key === 'status' ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
          const h = doc.heightOfString(rowValues[col.key], {
            width: col.width - 10,
            lineGap: 1.2
          });
          if (h > maxH) maxH = h;
        }
        const rowH = Math.max(20, Math.ceil(maxH + 9));

        if (y + rowH > CONTENT_BOTTOM_Y) {
          doc.addPage();
          drawDmrHeader(true);
          drawHistoryTableHeader(true);
        }

        const rowBg =
          st.status === 'REJECTED'
            ? COLORS.redBg
            : st.status === 'PENDING'
            ? COLORS.navySoft
            : i % 2 === 1
            ? COLORS.slate50
            : COLORS.white;

        let cx = MARGIN_X;
        for (const col of hCols) {
          drawRect(cx, y, col.width, rowH, rowBg, COLORS.slate300, 0.65);
          const textColor =
            col.key === 'status' || (col.key === 'comments' && st.status === 'REJECTED')
              ? stInfo.text
              : COLORS.slate900;
          doc
            .font(col.key === 'status' || col.key === 'stage' ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(7.5)
            .fillColor(textColor)
            .text(rowValues[col.key], cx + 5, y + 4.5, {
              width: col.width - 10,
              align: col.align,
              lineGap: 1.2
            });
          cx += col.width;
        }
        y += rowH;
      }
    };

    const stampPageFooters = () => {
      const range = doc.bufferedPageRange();
      const totalPages = range.count;
      const reqLabel = sanitizePdfText(
        request.changeNo ||
          (request.status === 'DRAFT' ? `Draft (${request.id})` : `Ref: ${request.id} (Pending TL/GL)`)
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
            `GPS Part Spec Change Management (Ref: DMR1213)  |  Request: ${reqLabel}`,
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
      drawApprovalSections();
      stampPageFooters();
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
