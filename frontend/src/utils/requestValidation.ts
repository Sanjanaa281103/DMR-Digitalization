import { ChangePointRow, ChangeRequest, User } from '../types';

export interface RequestEditableFields {
  requestType: string;
  locationDivision: string;
  line: string;
  operation: string;
  purpose: string;
  purposeOtherDetail?: string;
  changingPoint: string;
}

export function validateRequestFields(
  fields: RequestEditableFields,
  rows: ChangePointRow[]
): Record<string, string> {
  const errs: Record<string, string> = {};
  if (!fields.requestType.trim()) {
    errs['requestType'] = 'Type is required.';
  }
  if (!fields.locationDivision.trim()) {
    errs['locationDivision'] = 'Division is required.';
  }
  if (!fields.line.trim()) {
    errs['line'] = 'Line is required.';
  }
  if (!fields.operation.trim()) {
    errs['operation'] = 'Operation is required.';
  }
  if (!fields.purpose.trim()) {
    errs['purpose'] = 'Purpose is required.';
  }
  if (!fields.changingPoint.trim()) {
    errs['changingPoint'] = 'Changing Point is required.';
  }
  if (rows.length === 0) {
    errs['items'] = 'At least one Change Point Information row is required before submission.';
  } else {
    rows.forEach((row, idx) => {
      if (!row.gpsPartNumber.trim()) {
        errs[`items.${idx}.gpsPartNumber`] = 'GPS Part Number is required.';
      }
      if (!row.itemDescriptionSpec.trim()) {
        errs[`items.${idx}.itemDescriptionSpec`] = 'Item Description & Specification is required.';
      }
      if (!row.presentValue.trim()) {
        errs[`items.${idx}.presentValue`] = 'Present value is required.';
      }
      if (!row.proposedValue.trim()) {
        errs[`items.${idx}.proposedValue`] = 'Proposed value is required.';
      }
    });
  }
  return errs;
}

export function validateDateRangeInputs(fromDate: string, toDate: string): string | null {
  if (fromDate && toDate && fromDate > toDate) {
    return 'From Date cannot be later than To Date.';
  }
  return null;
}

export function isRequestDetailsFrozen(request: ChangeRequest): boolean {
  if (request.status === 'DRAFT' || request.status === 'RETURNED_FOR_CORRECTION') {
    return false;
  }
  if (
    request.status === 'FINAL_APPROVED' ||
    request.status === 'REJECTED' ||
    request.status === 'CANCELLED'
  ) {
    return true;
  }
  if (request.currentStage >= 3) {
    return true;
  }
  const stage2 = request.approvalStages?.find((s) => s.stageNumber === 2);
  if (stage2 && (stage2.status === 'APPROVED' || stage2.status === 'COMPLETED')) {
    return true;
  }
  return false;
}

export function canApproverEditRequest(
  user: User | null | undefined,
  request: ChangeRequest | null | undefined
): boolean {
  if (!user?.id || !request) return false;
  if (request.status !== 'IN_APPROVAL') return false;
  if (request.currentStage !== 1 && request.currentStage !== 2) return false;
  if (isRequestDetailsFrozen(request)) return false;

  const activeStage = request.approvalStages.find(
    (s) => s.stageNumber === request.currentStage && s.status === 'PENDING'
  );
  if (!activeStage) return false;

  const eligibleIds =
    activeStage.assignedApproverIds && activeStage.assignedApproverIds.length > 0
      ? activeStage.assignedApproverIds
      : activeStage.assignedApproverId
      ? [activeStage.assignedApproverId]
      : [];

  return eligibleIds.includes(user.id);
}
