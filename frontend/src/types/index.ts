export const REQUEST_TYPES = ['Change', 'Disuse'] as const;
export const REQUEST_TYPE_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  Change: 'Change (Modification)',
  Disuse: 'Disuse (Obsolete)'
};

export function formatRequestTypeLabel(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '—';
  return REQUEST_TYPE_DISPLAY_LABELS[trimmed] ?? trimmed;
}

export function formatShortRequestTypeLabel(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '—';
  if (trimmed === 'Change (Modification)' || trimmed === 'Change') return 'Change';
  if (trimmed === 'Disuse (Obsolete)' || trimmed === 'Disuse') return 'Disuse';
  return trimmed;
}

export const LOCATION_DIVISIONS = ['GD', 'TNGA', 'Common'] as const;
export const LINE_OPTIONS = ['Head', 'Block', 'Crank', 'Common'] as const;

export type ManagedDropdownFieldKey = 'DIVISION' | 'LINE';

export function normalizeDropdownKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function isDefaultDropdownOption(
  fieldKey: ManagedDropdownFieldKey,
  value: string
): boolean {
  const norm = normalizeDropdownKey(value);
  const defaults = fieldKey === 'DIVISION' ? LOCATION_DIVISIONS : LINE_OPTIONS;
  return defaults.some((d) => normalizeDropdownKey(d) === norm);
}

export interface DropdownOption {
  id: string;
  fieldKey: ManagedDropdownFieldKey;
  value: string;
  normalizedValue: string;
  isActive: boolean;
  createdById?: string | null;
  createdAt: string;
  updatedAt: string;
}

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

export interface DirectoryEmployeeOption {
  employeeCode: string;
  displayName: string;
  designation: string;
  designationDisplay?: string;
  empGrade?: string;
  departmentCode: string;
  departmentName: string;
  email: string;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  isGpsDepartment: boolean;
  approvalChainPreview?: {
    deptManagerName: string;
    deptManagerCode?: string | null;
    deptHodName: string;
    deptHodCode?: string | null;
    gpsTlGlName: string;
    gpsTlGlNames?: string[];
    gpsTlGlCodes?: string[];
    gpsDmName: string;
    gpsDmCode?: string | null;
    gpsHodName: string;
    gpsHodNames?: string[];
    gpsHodCodes?: string[];
    stage3Policy?: ApprovalPolicy;
    stage5Policy?: ApprovalPolicy;
  } | null;
}

export interface User {
  id: string;
  employeeCode: string;
  displayName: string;
  email: string;
  roleTitle: string;
  roleTitleDisplay?: string;
  systemRole: SystemRole;
  departmentId: string;
  isActive: boolean;
  isMockUser: boolean;
  isApprover?: boolean;
  canCreateRequest?: boolean;
  isGpsUser?: boolean;
  department: Department;
}

export interface ApprovalMapping {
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

export interface PartCatalogItem {
  gpsPartNumber: string;
  descriptionSpec: string;
  description?: string;
  specification?: string;
  location?: string;
  category: string;
  defaultUnit: string;
  source: 'mock' | 'company-api';
}

export interface MockPart {
  id: string;
  gpsPartNumber: string;
  descriptionSpec: string;
  category: string;
  defaultUnit: string;
  isActive: boolean;
}

export interface ChangePointRow {
  id?: string;
  slNo: number;
  gpsPartNumber: string;
  itemDescriptionSpec: string;
  presentValue: string;
  proposedValue: string;
  remarks: string;
}

export interface ApprovalStage {
  id: string;
  requestId: string;
  stageNumber: number;
  stageName: string;
  expectedRoleLabel: string;
  assignedApproverId: string | null;
  assignedApproverIds?: string[];
  assignedApproverName: string | null;
  assignedApproverEmail: string | null;
  assignedApprovers?: AssignedApproverSummary[];
  approvalPolicy?: ApprovalPolicy;
  stageApprovals?: StageApprovalDecision[];
  status: StageStatus;
  actedById: string | null;
  actedByName: string | null;
  actedByEmployeeCode?: string | null;
  actedByRole?: string | null;
  decision: string | null;
  comments: string | null;
  actedAt: string | null;
}

export interface ChangeRequest {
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
  rejectionBehavior: 'stop' | 'return-for-correction';
  submittedAt: string | null;
  finalApprovedAt: string | null;
  rejectedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: {
    id: string;
    slNo: number;
    gpsPartNumber: string;
    itemDescriptionSpec: string;
    presentValue: string;
    proposedValue: string;
    remarks: string | null;
  }[];
  approvalStages: ApprovalStage[];
}

export interface NotificationLog {
  id: string;
  requestId: string | null;
  changeNo: string;
  stageNumber: number;
  eventType: string;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  messageBody: string;
  deliveryChannel: string;
  status: string;
  createdAt: string;
}

export interface AuditEvent {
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

export interface DashboardSummary {
  visibilityScope?: 'ALL_DEPARTMENTS' | 'DEPARTMENT_ONLY';
  departmentName?: string;
  isApprover?: boolean;
  canCreateRequest?: boolean;
  isGpsUser?: boolean;
  counts: {
    total: number;
    draft: number;
    inApproval: number;
    finalApproved: number;
    rejected: number;
    myRequestsCount: number;
    pendingMyApprovalCount: number;
  };
  pendingApprovals: ChangeRequest[];
  recentRequests: ChangeRequest[];
}
