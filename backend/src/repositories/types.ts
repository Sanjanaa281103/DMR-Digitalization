import {
  ApprovalMappingRecord,
  ApprovalPolicy,
  ApprovalStageRecordDto,
  AuditEventRecord,
  AuthCredentialRecord,
  AuthRateLimitResult,
  AuthSessionRecord,
  ChangePointItemRecord,
  ChangeRequestRecord,
  DepartmentRecord,
  DropdownOptionRecord,
  ManagedDropdownFieldKey,
  NotificationLogRecord,
  PasswordResetTokenRecord,
  StageApprovalDecision,
  SystemRole,
  UserRecord,
  UserWithDepartment,
  VerificationCodePurpose
} from '../types/domain';

export interface CreateRequestInput {
  changeNo: string | null;
  status: ChangeRequestRecord['status'];
  currentStage: number;
  requestType: string | null;
  locationDivision: string | null;
  line: string | null;
  operation: string | null;
  purpose: string | null;
  purposeOtherDetail: string | null;
  changingPoint: string | null;
  requesterId: string;
  requesterDeptId: string;
  requesterDepartmentName: string;
  requesterPicEmail: string;
  rejectionBehavior: ChangeRequestRecord['rejectionBehavior'];
  submittedAt: string | null;
  items: Omit<ChangePointItemRecord, 'id' | 'requestId'>[];
  approvalStages: Omit<ApprovalStageRecordDto, 'id' | 'requestId' | 'assignedApproverName' | 'assignedApproverEmail' | 'actedByName'>[];
  idempotency?: {
    key: string;
    expiresAt: Date;
  };
}

export interface UpdateRequestInput {
  changeNo?: string | null;
  status?: ChangeRequestRecord['status'];
  currentStage?: number;
  requestType?: string | null;
  locationDivision?: string | null;
  line?: string | null;
  operation?: string | null;
  purpose?: string | null;
  purposeOtherDetail?: string | null;
  changingPoint?: string | null;
  requesterDeptId?: string;
  requesterDepartmentName?: string;
  requesterPicEmail?: string;
  rejectionBehavior?: ChangeRequestRecord['rejectionBehavior'];
  submittedAt?: string | null;
  finalApprovedAt?: string | null;
  rejectedAt?: string | null;
  items?: Omit<ChangePointItemRecord, 'id' | 'requestId'>[];
  approvalStages?: Omit<ApprovalStageRecordDto, 'id' | 'requestId' | 'assignedApproverName' | 'assignedApproverEmail' | 'actedByName'>[];
}

export interface RequestListFilter {
  requesterId?: string;
  requesterDeptId?: string;
  assignedApproverId?: string;
  status?: string;
  search?: string;
  fromDate?: Date;
  toDate?: Date;
  excludeDrafts?: boolean;
  limit?: number;
  offset?: number;
  visibleTo?: {
    userId: string;
    accessibleDeptIds: string[];
  };
}

export interface UpdateRequestOptions {
  expectedStatuses?: ChangeRequestRecord['status'][];
  idempotency?: {
    key: string;
    expiresAt: Date;
  };
}

export interface AuthRecordPruneResult {
  sessionsDeleted: number;
  tokensDeleted: number;
  rateLimitsDeleted: number;
  idempotencyKeysDeleted?: number;
}

export interface DashboardSummaryDataInput {
  actorId: string;
  isGpsUser: boolean;
  canCreateRequest: boolean;
  isApprover: boolean;
  fromDate?: Date;
  toDate?: Date;
  accessibleDeptIds: string[];
  recentLimit?: number;
}

export interface DashboardSummaryDataResult {
  counts: {
    total: number;
    draft: number;
    inApproval: number;
    finalApproved: number;
    rejected: number;
    myRequestsCount: number;
    pendingMyApprovalCount: number;
  };
  pendingApprovals: ChangeRequestRecord[];
  recentRequests: ChangeRequestRecord[];
}

export type ApprovalStagePatch = Partial<
  Pick<
    ApprovalStageRecordDto,
    | 'status'
    | 'actedById'
    | 'actedByEmployeeCode'
    | 'actedByRole'
    | 'decision'
    | 'comments'
    | 'actedAt'
    | 'assignedApproverId'
    | 'assignedApproverIds'
    | 'approvalPolicy'
    | 'stageApprovals'
  >
>;

export interface CommitStageTransitionInput {
  requestId: string;
  expectedStage: number;
  actedStagePatch: ApprovalStagePatch;
  nextStageNumber?: number;
  nextStagePatch?: ApprovalStagePatch;
  skipWaitingStagesAfter?: number;
  requestPatch: UpdateRequestInput;
  allocateChangeNo?: {
    yearKey: string;
    mmYyyy: string;
  };
}

export interface RecordPartialStageApprovalInput {
  requestId: string;
  expectedStage: number;
  decision: StageApprovalDecision;
  nextStageNumber?: number;
  nextStagePatch?: ApprovalStagePatch;
}

export type ApproverEditableRequestInput = Pick<
  UpdateRequestInput,
  | 'requestType'
  | 'locationDivision'
  | 'line'
  | 'operation'
  | 'purpose'
  | 'purposeOtherDetail'
  | 'changingPoint'
  | 'items'
>;

export interface IDataRepository {
  readonly kind: 'prisma' | 'local-json';

  // Lifecycle & health (optional for lightweight test doubles)
  ping?(): Promise<void>;
  close?(): Promise<void>;
  pruneExpiredAuthRecords?(now?: Date): Promise<AuthRecordPruneResult>;

  // Users & Departments (Directory — no password fields)
  listDepartments(): Promise<DepartmentRecord[]>;
  getDepartmentById(id: string): Promise<DepartmentRecord | null>;
  listUsers(): Promise<UserWithDepartment[]>;
  listUsersByIds?(ids: string[]): Promise<UserWithDepartment[]>;
  getUserById(id: string): Promise<UserWithDepartment | null>;
  getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null>;
  upsertDirectoryDepartment(input: {
    code: string;
    name: string;
    isGpsDepartment?: boolean;
  }): Promise<DepartmentRecord>;
  syncDirectoryUser(input: {
    employeeCode: string;
    displayName: string;
    email: string;
    roleTitle: string;
    departmentId: string;
    defaultSystemRole?: SystemRole;
  }): Promise<UserWithDepartment>;

  // Auth Credentials, Sessions & Password Reset Tokens (separated from Directory)
  getAuthCredentialByUserId(userId: string): Promise<AuthCredentialRecord | null>;
  getAuthCredentialByEmployeeCode(employeeCode: string): Promise<AuthCredentialRecord | null>;
  upsertAuthCredential(input: AuthCredentialRecord): Promise<AuthCredentialRecord>;
  createAuthSession(session: AuthSessionRecord): Promise<AuthSessionRecord>;
  getAuthSessionByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null>;
  getAuthSessionContextByTokenHash?(tokenHash: string): Promise<{
    session: AuthSessionRecord;
    user: UserWithDepartment;
    isActivated: boolean;
  } | null>;
  deleteAuthSessionByTokenHash(tokenHash: string): Promise<void>;
  deleteAuthSessionsForUser(userId: string, purpose?: 'SESSION'): Promise<void>;
  createPasswordResetToken(token: PasswordResetTokenRecord): Promise<PasswordResetTokenRecord>;
  invalidateActiveVerificationTokens(userId: string, purpose: VerificationCodePurpose): Promise<void>;
  findLatestActiveVerificationToken(
    userId: string,
    purpose: VerificationCodePurpose
  ): Promise<PasswordResetTokenRecord | null>;
  incrementVerificationFailedAttempts(
    id: string,
    maxAttempts: number
  ): Promise<{ failedAttempts: number; invalidated: boolean }>;
  consumeVerificationTokenIfValid(id: string): Promise<boolean>;
  findValidPasswordResetToken(
    userId: string,
    tokenHash: string
  ): Promise<PasswordResetTokenRecord | null>;
  markPasswordResetTokenUsed(id: string): Promise<void>;
  consumeAuthRateLimit(input: {
    key: string;
    maxAttempts: number;
    windowMs: number;
    now?: Date;
  }): Promise<AuthRateLimitResult>;

  // Approval Mappings
  listApprovalMappings(): Promise<ApprovalMappingRecord[]>;
  getApprovalMappingByDepartmentId(departmentId: string): Promise<ApprovalMappingRecord | null>;
  upsertApprovalMapping(
    departmentId: string,
    mapping: {
      deptManagerId: string;
      deptHodId: string;
      gpsTlGlId: string;
      gpsTlGlIds?: string[];
      gpsDmId: string;
      gpsHodId: string;
      gpsHodIds?: string[];
      stage3ApprovalPolicy?: ApprovalPolicy;
      stage5ApprovalPolicy?: ApprovalPolicy;
    }
  ): Promise<ApprovalMappingRecord>;

  // User-Managed Dropdown Options (Division & Line)
  listDropdownOptions(fieldKey?: ManagedDropdownFieldKey): Promise<DropdownOptionRecord[]>;
  getDropdownOptionById(id: string): Promise<DropdownOptionRecord | null>;
  createDropdownOption(input: {
    fieldKey: ManagedDropdownFieldKey;
    value: string;
    createdById?: string | null;
  }): Promise<DropdownOptionRecord>;
  deactivateDropdownOption(id: string): Promise<DropdownOptionRecord | null>;

  // Change No Counter (atomic per MMYY regardless of department)
  nextChangeNoSerial(periodMmYy: string): Promise<number>;
  peekChangeNoSerial(periodMmYy: string): Promise<number>;

  // Change Requests
  listRequests(filter?: RequestListFilter): Promise<ChangeRequestRecord[]>;
  getDashboardSummaryData?(input: DashboardSummaryDataInput): Promise<DashboardSummaryDataResult>;
  getIdempotencyRequestId?(key: string, now?: Date): Promise<string | null>;
  saveIdempotencyKey?(key: string, requestId: string, expiresAt: Date): Promise<void>;
  hasUserAssignedNonDraftStage?(userId: string): Promise<boolean>;
  getRequestById(id: string): Promise<ChangeRequestRecord | null>;
  getRequestByChangeNo(changeNo: string): Promise<ChangeRequestRecord | null>;
  createRequest(input: CreateRequestInput): Promise<ChangeRequestRecord>;
  updateRequest(
    id: string,
    input: UpdateRequestInput,
    options?: UpdateRequestOptions
  ): Promise<ChangeRequestRecord>;
  updateRequestDetailsAtStage(
    id: string,
    expectedStage: 1 | 2,
    input: ApproverEditableRequestInput
  ): Promise<ChangeRequestRecord>;
  commitStageTransition(input: CommitStageTransitionInput): Promise<ChangeRequestRecord>;
  recordPartialStageApproval(input: RecordPartialStageApprovalInput): Promise<ChangeRequestRecord>;

  // Approval Stage update (optimistic / sequential guard)
  updateApprovalStage(
    requestId: string,
    stageNumber: number,
    patch: ApprovalStagePatch
  ): Promise<ApprovalStageRecordDto>;

  // Notifications
  listNotifications(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
    limit?: number;
  }): Promise<NotificationLogRecord[]>;
  createNotification(input: Omit<NotificationLogRecord, 'id' | 'createdAt'>): Promise<NotificationLogRecord>;

  // Audit Events
  listAuditEvents(filter?: { requestId?: string; limit?: number }): Promise<AuditEventRecord[]>;
  createAuditEvent(input: Omit<AuditEventRecord, 'id' | 'createdAt'>): Promise<AuditEventRecord>;
}
