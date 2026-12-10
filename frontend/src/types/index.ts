export const REQUEST_TYPES = ['Change', 'Disuse'] as const;
export const LOCATION_DIVISIONS = ['GD', 'TNGA', 'Common'] as const;
export const LINE_OPTIONS = ['Head', 'Block', 'Crank', 'Common'] as const;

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

export interface Department {
  id: string;
  code: string;
  name: string;
  isGpsDepartment: boolean;
  approvalChainPreview?: {
    deptManagerName: string;
    deptHodName: string;
    gpsTlGlName: string;
    gpsDmName: string;
    gpsHodName: string;
  } | null;
}

export interface User {
  id: string;
  employeeCode: string;
  displayName: string;
  email: string;
  roleTitle: string;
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
  gpsDmId: string;
  gpsHodId: string;
  updatedAt: string;
}

export interface PartCatalogItem {
  gpsPartNumber: string;
  descriptionSpec: string;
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
  assignedApproverName: string | null;
  assignedApproverEmail: string | null;
  status: StageStatus;
  actedById: string | null;
  actedByName: string | null;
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
