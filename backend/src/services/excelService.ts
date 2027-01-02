import ExcelJS from 'exceljs';
import { ChangeRequestRecord, formatRequestTypeLabel } from '../types/domain';
import { AppError } from '../utils/errors';

const MAX_CONCURRENT_EXCEL_EXPORTS = 4;
const MAX_QUEUED_EXCEL_EXPORTS = 40;
let activeExcelExports = 0;
const excelExportWaiters: Array<() => void> = [];

async function withExcelExportConcurrencyLimit<T>(task: () => Promise<T>): Promise<T> {
  if (activeExcelExports >= MAX_CONCURRENT_EXCEL_EXPORTS) {
    if (excelExportWaiters.length >= MAX_QUEUED_EXCEL_EXPORTS) {
      throw new AppError(
        503,
        'Excel export service is temporarily busy. Please try again in a few seconds.',
        'EXPORT_BUSY'
      );
    }
    await new Promise<void>((resolve) => {
      excelExportWaiters.push(resolve);
    });
  }

  activeExcelExports += 1;
  try {
    return await task();
  } finally {
    activeExcelExports -= 1;
    const next = excelExportWaiters.shift();
    if (next) {
      next();
    }
  }
}

function formatChangeNoCell(req: ChangeRequestRecord): string {
  if (req.changeNo) return req.changeNo;
  switch (req.status) {
    case 'DRAFT':
      return 'Not Assigned (Draft)';
    case 'IN_APPROVAL':
      return 'Pending GPS TL/GL Approval';
    case 'REJECTED':
    case 'RETURNED_FOR_CORRECTION':
      return 'Not Assigned (Rejected)';
    case 'CANCELLED':
      return 'Not Assigned (Cancelled)';
    default:
      return 'Pending GPS TL/GL Approval';
  }
}

function formatStatusCell(status: ChangeRequestRecord['status']): string {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'IN_APPROVAL':
      return 'In Approval';
    case 'FINAL_APPROVED':
      return 'Final Approved';
    case 'REJECTED':
      return 'Rejected';
    case 'RETURNED_FOR_CORRECTION':
      return 'Returned for Correction';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status;
  }
}

const istExcelDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

function getIstDateTimeParts(date: Date) {
  const parts = istExcelDateFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour24 = Number(map.hour === '24' ? '00' : map.hour ?? '0');
  return {
    year: Number(map.year ?? '1970'),
    month: Number(map.month ?? '01'),
    day: Number(map.day ?? '01'),
    hour: hour24,
    minute: Number(map.minute ?? '00'),
    second: Number(map.second ?? '00')
  };
}

/**
 * Converts an ISO timestamp into a Date whose UTC fields hold Asia/Kolkata (IST)
 * wall-clock date/time, because ExcelJS writes .xlsx date serials without a timezone.
 */
function toExcelDate(iso: string | null | undefined): Date | '' {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const ist = getIstDateTimeParts(d);
  return new Date(Date.UTC(ist.year, ist.month - 1, ist.day, ist.hour, ist.minute, ist.second));
}

function formatMultiItemValues(
  items: ChangeRequestRecord['items']
): {
  partNumberSpecs: string;
  presentValue: string;
  proposedValue: string;
  remarks: string;
} {
  const sorted = items.slice().sort((a, b) => a.slNo - b.slNo);
  if (sorted.length === 0) {
    return {
      partNumberSpecs: '',
      presentValue: '',
      proposedValue: '',
      remarks: ''
    };
  }

  const partNumberSpecs = sorted
    .map((i) =>
      i.itemDescriptionSpec
        ? `${i.gpsPartNumber}: ${i.itemDescriptionSpec}`
        : i.gpsPartNumber
    )
    .join('\n');
  const presentValue = sorted.map((i) => i.presentValue ?? '').join('\n');
  const proposedValue = sorted.map((i) => i.proposedValue ?? '').join('\n');
  const hasAnyRemarks = sorted.some((i) => Boolean(i.remarks?.trim()));
  const remarks = hasAnyRemarks
    ? sorted.length === 1
      ? sorted[0].remarks?.trim() ?? ''
      : sorted.map((i) => i.remarks?.trim() || '-').join('\n')
    : '';

  return { partNumberSpecs, presentValue, proposedValue, remarks };
}

export function buildExcelExportFilename(fromDate?: string, toDate?: string): string {
  const safeFrom = fromDate?.trim().replace(/[^0-9-]/g, '');
  const safeTo = toDate?.trim().replace(/[^0-9-]/g, '');
  if (safeFrom && safeTo) {
    return `GPS_Change_Requests_${safeFrom}_to_${safeTo}.xlsx`;
  }
  if (safeFrom) {
    return `GPS_Change_Requests_from_${safeFrom}.xlsx`;
  }
  if (safeTo) {
    return `GPS_Change_Requests_until_${safeTo}.xlsx`;
  }
  const istToday = getIstDateTimeParts(new Date());
  const todayStr = `${istToday.year}-${String(istToday.month).padStart(2, '0')}-${String(istToday.day).padStart(2, '0')}`;
  return `GPS_Change_Requests_${todayStr}.xlsx`;
}

export async function generateRequestsExcelBuffer(
  requests: ChangeRequestRecord[]
): Promise<Buffer> {
  return withExcelExportConcurrencyLimit(async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GPS Part Spec Change Management';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Change Requests', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });

    sheet.columns = [
      { header: 'Requester', key: 'requester', width: 24 },
      { header: 'Department', key: 'department', width: 24 },
      { header: 'Request Type', key: 'requestType', width: 24 },
      { header: 'Division', key: 'division', width: 16 },
      { header: 'Line', key: 'line', width: 16 },
      { header: 'Operation', key: 'operation', width: 24 },
      { header: 'Purpose', key: 'purpose', width: 28 },
      { header: 'Changing Point', key: 'changingPoint', width: 28 },
      { header: 'Items', key: 'itemsCount', width: 10 },
      { header: 'Part Number & Specs', key: 'partNumberSpecs', width: 42 },
      { header: 'Present', key: 'presentValue', width: 20 },
      { header: 'Proposed', key: 'proposedValue', width: 20 },
      { header: 'Remarks', key: 'remarks', width: 28 },
      { header: 'Submitted Date', key: 'submittedAt', width: 24 },
      { header: 'Change Number', key: 'changeNo', width: 24 },
      { header: 'Status', key: 'status', width: 18 }
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F4C81' }
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };
    });

    for (const req of requests) {
      const purposeText =
        req.purpose === 'Other' && req.purposeOtherDetail
          ? `${req.purpose} — ${req.purposeOtherDetail}`
          : req.purpose ?? '';
      const requesterLabel = req.requesterName ?? '';
      const itemFields = formatMultiItemValues(req.items);

      const row = sheet.addRow({
        requester: requesterLabel,
        department: req.requesterDepartmentName ?? '',
        requestType: formatRequestTypeLabel(req.requestType),
        division: req.locationDivision ?? '',
        line: req.line ?? '',
        operation: req.operation ?? '',
        purpose: purposeText,
        changingPoint: req.changingPoint ?? '',
        itemsCount: req.items.length,
        partNumberSpecs: itemFields.partNumberSpecs,
        presentValue: itemFields.presentValue,
        proposedValue: itemFields.proposedValue,
        remarks: itemFields.remarks,
        submittedAt: toExcelDate(req.submittedAt),
        changeNo: formatChangeNoCell(req),
        status: formatStatusCell(req.status)
      });

      row.alignment = { vertical: 'top', wrapText: true };
      const dateCell = row.getCell('submittedAt');
      if (dateCell.value instanceof Date) {
        dateCell.numFmt = 'dd/mm/yyyy hh:mm AM/PM';
      }
    }

    const output = await workbook.xlsx.writeBuffer();
    return Buffer.isBuffer(output) ? output : Buffer.from(output);
  });
}
