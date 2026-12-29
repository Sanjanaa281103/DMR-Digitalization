import ExcelJS from 'exceljs';
import {
  ApprovalStageRecordDto,
  ChangeRequestRecord,
  formatRequestTypeLabel
} from '../types/domain';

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

function formatStageSummary(stage: ApprovalStageRecordDto | undefined): string {
  if (!stage) return 'Not Initiated';
  if (stage.stageApprovals && stage.stageApprovals.length > 0) {
    const entries = stage.stageApprovals.map((a) => {
      const tag = a.stageRoleTag ? `GPS ${a.stageRoleTag} ` : '';
      const code = a.actorEmployeeCode ? ` (${a.actorEmployeeCode})` : '';
      const dt = new Date(a.actedAt);
      const timeStr = Number.isNaN(dt.getTime()) ? a.actedAt : dt.toISOString().slice(0, 16).replace('T', ' ');
      return `${tag}${a.actorName}${code} [Approved ${timeStr}]`;
    });
    return `${stage.status}: ${entries.join('; ')}`;
  }
  if (stage.actedByName) {
    const code = stage.actedByEmployeeCode ? ` (${stage.actedByEmployeeCode})` : '';
    const dt = stage.actedAt ? new Date(stage.actedAt) : null;
    const timeStr =
      dt && !Number.isNaN(dt.getTime())
        ? ` ${dt.toISOString().slice(0, 16).replace('T', ' ')}`
        : '';
    const comment = stage.comments ? ` — "${stage.comments}"` : '';
    return `${stage.status}: ${stage.actedByName}${code} [${stage.decision ?? stage.status}${timeStr}]${comment}`;
  }
  if (stage.assignedApprovers && stage.assignedApprovers.length > 0) {
    const names = stage.assignedApprovers
      .map((a) => (a.employeeCode ? `${a.displayName} (${a.employeeCode})` : a.displayName))
      .join(', ');
    return `${stage.status}: Assigned to ${names}`;
  }
  if (stage.assignedApproverName) {
    return `${stage.status}: Assigned to ${stage.assignedApproverName}`;
  }
  return stage.status;
}

function toExcelDate(iso: string | null | undefined): Date | '' {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d;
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
  return `GPS_Change_Requests_${new Date().toISOString().slice(0, 10)}.xlsx`;
}

export async function generateRequestsExcelBuffer(
  requests: ChangeRequestRecord[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GPS Part Spec Change Management';
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet('Change Requests', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  summarySheet.columns = [
    { header: 'Change No.', key: 'changeNo', width: 24 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Current Stage', key: 'currentStage', width: 16 },
    { header: 'Request Type', key: 'requestType', width: 24 },
    { header: 'Division', key: 'division', width: 16 },
    { header: 'Line', key: 'line', width: 16 },
    { header: 'Operation', key: 'operation', width: 24 },
    { header: 'Purpose', key: 'purpose', width: 28 },
    { header: 'Changing Point', key: 'changingPoint', width: 28 },
    { header: 'Requester', key: 'requester', width: 24 },
    { header: 'Department', key: 'department', width: 24 },
    { header: 'Requester PIC Email', key: 'picEmail', width: 28 },
    { header: 'Items Count', key: 'itemsCount', width: 13 },
    { header: 'Part Numbers & Specs', key: 'partsSummary', width: 42 },
    { header: 'Stage 1 (Dept Manager)', key: 'stage1', width: 34 },
    { header: 'Stage 2 (Dept HOD)', key: 'stage2', width: 34 },
    { header: 'Stage 3 (GPS TL & GL)', key: 'stage3', width: 46 },
    { header: 'Stage 4 (GPS DM)', key: 'stage4', width: 34 },
    { header: 'Stage 5 (GPS Mgr/HOD)', key: 'stage5', width: 34 },
    { header: 'Submitted Date', key: 'submittedAt', width: 20 },
    { header: 'Final Approved Date', key: 'finalApprovedAt', width: 20 },
    { header: 'Rejected Date', key: 'rejectedAt', width: 20 },
    { header: 'Last Updated', key: 'updatedAt', width: 20 }
  ];

  const styleHeaderRow = (sheet: ExcelJS.Worksheet) => {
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
  };
  styleHeaderRow(summarySheet);

  for (const req of requests) {
    const stagesByNum = new Map(req.approvalStages.map((s) => [s.stageNumber, s]));
    const purposeText =
      req.purpose === 'Other' && req.purposeOtherDetail
        ? `${req.purpose} — ${req.purposeOtherDetail}`
        : req.purpose ?? '';
    const requesterLabel = req.requesterEmployeeCode
      ? `${req.requesterName ?? ''} (${req.requesterEmployeeCode})`.trim()
      : req.requesterName ?? '';
    const partsSummary = req.items
      .map((i) => `${i.gpsPartNumber}: ${i.itemDescriptionSpec} (${i.presentValue} -> ${i.proposedValue})`)
      .join(' | ');

    const row = summarySheet.addRow({
      changeNo: formatChangeNoCell(req),
      status: formatStatusCell(req.status),
      currentStage: req.status === 'DRAFT' ? 'Draft (0/5)' : `Stage ${req.currentStage}/5`,
      requestType: formatRequestTypeLabel(req.requestType),
      division: req.locationDivision ?? '',
      line: req.line ?? '',
      operation: req.operation ?? '',
      purpose: purposeText,
      changingPoint: req.changingPoint ?? '',
      requester: requesterLabel,
      department: req.requesterDepartmentName ?? '',
      picEmail: req.requesterPicEmail ?? '',
      itemsCount: req.items.length,
      partsSummary,
      stage1: formatStageSummary(stagesByNum.get(1)),
      stage2: formatStageSummary(stagesByNum.get(2)),
      stage3: formatStageSummary(stagesByNum.get(3)),
      stage4: formatStageSummary(stagesByNum.get(4)),
      stage5: formatStageSummary(stagesByNum.get(5)),
      submittedAt: toExcelDate(req.submittedAt),
      finalApprovedAt: toExcelDate(req.finalApprovedAt),
      rejectedAt: toExcelDate(req.rejectedAt),
      updatedAt: toExcelDate(req.updatedAt)
    });

    for (const colKey of ['submittedAt', 'finalApprovedAt', 'rejectedAt', 'updatedAt']) {
      const cell = row.getCell(colKey);
      if (cell.value instanceof Date) {
        cell.numFmt = 'dd/mm/yyyy hh:mm';
      }
    }
  }

  const itemsSheet = workbook.addWorksheet('Change Point Items', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });
  itemsSheet.columns = [
    { header: 'Change No.', key: 'changeNo', width: 24 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Request Type', key: 'requestType', width: 24 },
    { header: 'Division', key: 'division', width: 16 },
    { header: 'Line', key: 'line', width: 16 },
    { header: 'Department', key: 'department', width: 24 },
    { header: 'Sl. No.', key: 'slNo', width: 10 },
    { header: 'GPS Part Number', key: 'gpsPartNumber', width: 22 },
    { header: 'Item Description & Specification', key: 'itemDescriptionSpec', width: 38 },
    { header: 'Present', key: 'presentValue', width: 20 },
    { header: 'Proposed', key: 'proposedValue', width: 20 },
    { header: 'Remarks', key: 'remarks', width: 28 },
    { header: 'Submitted Date', key: 'submittedAt', width: 20 }
  ];
  styleHeaderRow(itemsSheet);

  for (const req of requests) {
    const changeNoLabel = formatChangeNoCell(req);
    const statusLabel = formatStatusCell(req.status);
    const typeLabel = formatRequestTypeLabel(req.requestType);
    const submittedDate = toExcelDate(req.submittedAt);

    for (const item of req.items) {
      const itemRow = itemsSheet.addRow({
        changeNo: changeNoLabel,
        status: statusLabel,
        requestType: typeLabel,
        division: req.locationDivision ?? '',
        line: req.line ?? '',
        department: req.requesterDepartmentName ?? '',
        slNo: item.slNo,
        gpsPartNumber: item.gpsPartNumber,
        itemDescriptionSpec: item.itemDescriptionSpec,
        presentValue: item.presentValue,
        proposedValue: item.proposedValue,
        remarks: item.remarks ?? '',
        submittedAt: submittedDate
      });
      const dateCell = itemRow.getCell('submittedAt');
      if (dateCell.value instanceof Date) {
        dateCell.numFmt = 'dd/mm/yyyy hh:mm';
      }
    }
  }

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.isBuffer(output) ? output : Buffer.from(output);
}
