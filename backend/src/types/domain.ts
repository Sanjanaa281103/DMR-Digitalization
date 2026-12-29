export const REQUEST_TYPES = ['Change', 'Disuse'] as const;
export type RequestTypeOption = (typeof REQUEST_TYPES)[number];

export const REQUEST_TYPE_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  Change: 'Change (Modification)',
  Disuse: 'Disuse (Obsolete)'
};

export function formatRequestTypeLabel(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '—';
  return REQUEST_TYPE_DISPLAY_LABELS[trimmed] ?? trimmed;
}

export const LOCATION_DIVISIONS = ['GD', 'TNGA', 'Common'] as const;
export type LocationDivisionOption = string;

export const LINE_OPTIONS = ['Head', 'Block', 'Crank', 'Common'] as const;
export type LineOption = string;

export const MANAGED_DROPDOWN_FIELDS = ['DIVISION', 'LINE'] as const;
export type ManagedDropdownFieldKey = (typeof MANAGED_DROPDOWN_FIELDS)[number];

export const DEFAULT_DROPDOWN_OPTIONS: Readonly<
  Record<ManagedDropdownFieldKey, readonly string[]>
> = {
  DIVISION: LOCATION_DIVISIONS,
  LINE: LINE_OPTIONS
};

export function normalizeDropdownOptionValue(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function cleanDropdownOptionLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function isDefaultDropdownOption(
  fieldKey: ManagedDropdownFieldKey,
  normalizedValue: string
): boolean {
  const norm = normalizeDropdownOptionValue(normalizedValue);
  return DEFAULT_DROPDOWN_OPTIONS[fieldKey].some(
    (v) => normalizeDropdownOptionValue(v) === norm
  );
}

export interface DropdownOptionRecord {
  id: string;
  fieldKey: ManagedDropdownFieldKey;
  value: string;
  normalizedValue: string;
  isActive: boolean;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Options preserved from DMR1213.pdf ("2) Purpose" and "System Change Point :-")
 * including "New project requirement" and "Other" (with conditional text input).
 */
export const PURPOSE_OPTIONS = [
  'New project requirement',
  'Increase inventory',
  'Reduce inventory',
  'Monthly Cons.',
  'Min qty kept',
  'Duplicate Part',
  'Abolish the part',
  'Other'
] as const;

/**
 * Options preserved from DMR1213.pdf ("3) Changing point" and Present/System Change Point notes).
 * Marked with (*) in DMR1213.pdf — strictly mandatory.
 */
export const CHANGING_POINT_OPTIONS = [
  'Standard stock need to revise',
  'Part specification revision',
  'Standard stock revision',
  'Min qty kept',
  'Monthly Cons.',
  'Duplicate Part',
  'Abolish the part'
] as const;

export type RequestStatus =
  | 'DRAFT'
  | 'IN_APPROVAL'
  | 'FINAL_APPROVED'
  | 'REJECTED'
  | 'RETURNED_FOR_CORRECTION'
  | 'CANCELLED';

export type StageStatus =
  | 'COMPLETED'
  | 'PENDING'
  | 'WAITING'
  | 'APPROVED'
  | 'REJECTED'
  | 'SKIPPED';

export type SystemRole =
  | 'REQUESTER'
  | 'MANAGER'
  | 'HOD'
  | 'GPS_TL_GL'
  | 'GPS_DM'
  | 'GPS_HOD'
  | 'ADMIN';

export type RejectionBehavior = 'stop' | 'return-for-correction';

export type ApprovalPolicy = 'ANY_ONE' | 'ALL_REQUIRED';

export interface AssignedApproverSummary {
  id: string;
  employeeCode: string;
  displayName: string;
  email: string;
  roleTitle: string;
  roleTitleDisplay?: string;
  departmentName?: string;
}

export interface StageApprovalDecision {
  actorId: string;
  actorEmployeeCode: string;
  actorName: string;
  actorRole: string;
  stageRoleTag?: 'TL' | 'GL';
  decision: 'APPROVE';
  comments: string | null;
  actedAt: string;
}

export interface WorkflowStageDefinition {
  stageNumber: number;
  stageName: string;
  expectedRoleLabel: string;
}

/**
 * Exact 5-stage sequential approval workflow (after requester submission):
 * Submission: Requester submits the request (not an approval stage).
 * Stage 1: Requester's Department Manager (from requester's selected department)
 * Stage 2: Requester's Department HOD (from requester's selected department)
 * Stage 3: GPS Department TL/GL (from GPS department mapping)
 * Stage 4: GPS Department Deputy Manager (DM) (from GPS department mapping)
 * Stage 5: GPS Manager/HOD — Final Approval (from GPS department mapping)
 * After Stage 5 approval: Request becomes Final Approved and requester is notified.
 */
export const WORKFLOW_STAGES: readonly WorkflowStageDefinition[] = [
  {
    stageNumber: 1,
    stageName: "Requester's Department Manager",
    expectedRoleLabel: "Requester's Department Manager"
  },
  {
    stageNumber: 2,
    stageName: "Requester's Department HOD",
    expectedRoleLabel: "Requester's Department HOD"
  },
  {
    stageNumber: 3,
    stageName: 'GPS Department TL/GL',
    expectedRoleLabel: 'GPS Department TL/GL'
  },
  {
    stageNumber: 4,
    stageName: 'GPS Department Deputy Manager (DM)',
    expectedRoleLabel: 'GPS Department Deputy Manager (DM)'
  },
  {
    stageNumber: 5,
    stageName: 'GPS Manager/HOD — Final Approval',
    expectedRoleLabel: 'GPS Manager/HOD (Final Approval)'
  }
] as const;

export interface DepartmentRecord {
  id: string;
  code: string;
  name: string;
  isGpsDepartment: boolean;
}

export interface UserRecord {
  id: string;
  employeeCode: string;
  displayName: string;
  email: string;
  roleTitle: string;
  systemRole: SystemRole;
  departmentId: string;
  isActive: boolean;
  isMockUser: boolean;
}

export interface UserWithDepartment extends UserRecord {
  department: DepartmentRecord;
}

export interface ApprovalMappingRecord {
  id: string;
  departmentId: string;
  deptManagerId: string;
  deptHodId: string;
  gpsTlGlId: string;
  gpsTlGlIds?: string[];
  gpsDmId: string;
  gpsHodId: string;
  gpsHodIds?: string[];
  stage3ApprovalPolicy?: ApprovalPolicy;
  stage5ApprovalPolicy?: ApprovalPolicy;
  updatedAt: string;
}

export interface MockPartRecord {
  id: string;
  gpsPartNumber: string;
  descriptionSpec: string;
  category: string;
  defaultUnit: string;
  isActive: boolean;
}

export interface ChangePointItemRecord {
  id: string;
  requestId: string;
  slNo: number;
  gpsPartNumber: string;
  itemDescriptionSpec: string;
  presentValue: string;
  proposedValue: string;
  remarks: string | null;
}

export interface ApprovalStageRecordDto {
  id: string;
  requestId: string;
  stageNumber: number;
  stageName: string;
  expectedRoleLabel: string;
  assignedApproverId: string | null;
  assignedApproverIds?: string[];
  assignedApproverName?: string | null;
  assignedApproverEmail?: string | null;
  assignedApprovers?: AssignedApproverSummary[];
  approvalPolicy?: ApprovalPolicy;
  stageApprovals?: StageApprovalDecision[];
  status: StageStatus;
  actedById: string | null;
  actedByName?: string | null;
  actedByEmployeeCode?: string | null;
  actedByRole?: string | null;
  decision: string | null;
  comments: string | null;
  actedAt: string | null;
}

export function resolveStageApproverIds(
  stage: Pick<ApprovalStageRecordDto, 'assignedApproverId' | 'assignedApproverIds'>
): string[] {
  const list =
    stage.assignedApproverIds && stage.assignedApproverIds.length > 0
      ? stage.assignedApproverIds
      : stage.assignedApproverId
      ? [stage.assignedApproverId]
      : [];
  return Array.from(new Set(list.map((id) => id.trim()).filter(Boolean)));
}

export function resolveMappingStageApproverIds(
  mapping: Pick<ApprovalMappingRecord, 'gpsTlGlId' | 'gpsTlGlIds' | 'gpsHodId' | 'gpsHodIds'>,
  stageNumber: 3 | 5
): string[] {
  const raw =
    stageNumber === 3
      ? mapping.gpsTlGlIds && mapping.gpsTlGlIds.length > 0
        ? mapping.gpsTlGlIds
        : [mapping.gpsTlGlId]
      : mapping.gpsHodIds && mapping.gpsHodIds.length > 0
      ? mapping.gpsHodIds
      : [mapping.gpsHodId];
  return Array.from(new Set(raw.map((id) => id.trim()).filter(Boolean)));
}

export interface ChangeRequestRecord {
  id: string;
  changeNo: string | null;
  status: RequestStatus;
  currentStage: number;
  requestType: string | null;
  locationDivision: string | null;
  line: string | null;
  operation: string | null;
  purpose: string | null;
  purposeOtherDetail: string | null;
  changingPoint: string | null;
  requesterId: string;
  requesterName?: string;
  requesterEmployeeCode?: string;
  requesterRoleTitle?: string;
  requesterRoleTitleDisplay?: string;
  requesterDeptId: string;
  requesterDepartmentName: string;
  requesterPicEmail: string;
  rejectionBehavior: RejectionBehavior;
  submittedAt: string | null;
  finalApprovedAt: string | null;
  rejectedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: ChangePointItemRecord[];
  approvalStages: ApprovalStageRecordDto[];
}

/**
 * Business fields become frozen/read-only once Stage 2 (Department HOD) approves
 * and the request is forwarded to GPS (Stage 3+), or when in a terminal state.
 */
export function isRequestDetailsFrozen(
  req: Pick<ChangeRequestRecord, 'status' | 'currentStage' | 'approvalStages'>
): boolean {
  if (req.status === 'DRAFT' || req.status === 'RETURNED_FOR_CORRECTION') {
    return false;
  }
  if (
    req.status === 'FINAL_APPROVED' ||
    req.status === 'REJECTED' ||
    req.status === 'CANCELLED'
  ) {
    return true;
  }
  if (req.currentStage >= 3) {
    return true;
  }
  const stage2 = req.approvalStages?.find((s) => s.stageNumber === 2);
  if (stage2 && (stage2.status === 'APPROVED' || stage2.status === 'COMPLETED')) {
    return true;
  }
  return false;
}

export interface AuthCredentialRecord {
  userId: string;
  employeeCode: string;
  passwordHash: string;
  isActivated: boolean;
  activatedAt: string | null;
  updatedAt: string;
}

export type AuthMode = 'password';
export type VerificationCodePurpose = 'ACTIVATION' | 'RESET';

export interface AuthSessionRecord {
  tokenHash: string;
  userId: string;
  authMode: AuthMode;
  purpose: 'SESSION';
  createdAt: string;
  expiresAt: string;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  employeeCode: string;
  purpose: VerificationCodePurpose;
  tokenHash: string;
  failedAttempts: number;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface AuthRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: string;
}

export interface NotificationLogRecord {
  id: string;
  requestId: string | null;
  changeNo: string;
  stageNumber: number;
  eventType:
    | 'SUBMISSION_CONFIRMATION'
    | 'APPROVAL_REQUEST'
    | 'STAGE_COMPLETED'
    | 'REJECTED'
    | 'RETURNED_FOR_CORRECTION'
    | 'FINAL_APPROVED'
    | 'ACCOUNT_ACTIVATION'
    | 'PASSWORD_RESET';
  recipientEmail: string;
  recipientName: string;
  subject: string;
  messageBody: string;
  deliveryChannel: string;
  status: string;
  createdAt: string;
}

export interface AuditEventRecord {
  id: string;
  requestId: string | null;
  changeNo: string | null;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  summary: string;
  metadataJson: string | null;
  createdAt: string;
}
