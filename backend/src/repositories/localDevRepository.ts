import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { formatChangeNoFromPeriod } from '../services/changeNoService';
import { formatDesignationDisplay } from '../services/designationHierarchy';
import {
  ApprovalMappingRecord,
  ApprovalPolicy,
  ApprovalStageRecordDto,
  AssignedApproverSummary,
  AuditEventRecord,
  AuthCredentialRecord,
  AuthRateLimitResult,
  AuthSessionRecord,
  ChangePointItemRecord,
  ChangeRequestRecord,
  cleanDropdownOptionLabel,
  DEFAULT_DROPDOWN_OPTIONS,
  DepartmentRecord,
  DropdownOptionRecord,
  MANAGED_DROPDOWN_FIELDS,
  ManagedDropdownFieldKey,
  MockPartRecord,
  normalizeDropdownOptionValue,
  NotificationLogRecord,
  PasswordResetTokenRecord,
  resolveStageApproverIds,
  UserRecord,
  UserWithDepartment,
  VerificationCodePurpose,
  WORKFLOW_STAGES
} from '../types/domain';
import { AppError } from '../utils/errors';
import { UNACTIVATED_PASSWORD_HASH } from '../utils/passwordHash';
import {
  SEED_APPROVAL_MAPPINGS,
  SEED_DEPARTMENTS,
  SEED_MOCK_PARTS,
  SEED_USERS
} from './seedData';
import {
  ApprovalStagePatch,
  ApproverEditableRequestInput,
  AuthRecordPruneResult,
  CommitStageTransitionInput,
  CreateRequestInput,
  IDataRepository,
  RecordPartialStageApprovalInput,
  RequestListFilter,
  UpdateRequestInput,
  UpdateRequestOptions
} from './types';

interface LocalDbState {
  departments: DepartmentRecord[];
  users: UserRecord[];
  authCredentials: AuthCredentialRecord[];
  authSessions: AuthSessionRecord[];
  passwordResetTokens: PasswordResetTokenRecord[];
  approvalMappings: ApprovalMappingRecord[];
  mockParts: MockPartRecord[];
  dropdownOptions: DropdownOptionRecord[];
  counters: Record<string, number>;
  requests: ChangeRequestRecord[];
  notifications: NotificationLogRecord[];
  auditEvents: AuditEventRecord[];
  rateLimits?: Record<string, { count: number; windowStart: string; expiresAt: string }>;
  idempotencyKeys?: Record<string, { requestId: string; expiresAt: string }>;
}

function buildInitialState(): LocalDbState {
  const now = new Date();
  const sampleReq1Id = 'req-sample-001';
  const sampleReq2Id = 'req-sample-002';
  const sampleRefLabel = `Pending GPS TL/GL (${sampleReq1Id})`;
  const isoNow = now.toISOString();

  // Seed unactivated credentials without any shared password (requires individual SMTP verification)
  const authCredentials: AuthCredentialRecord[] = SEED_USERS.map((u) => ({
    userId: u.id,
    employeeCode: u.employeeCode,
    passwordHash: UNACTIVATED_PASSWORD_HASH,
    isActivated: false,
    activatedAt: null,
    updatedAt: isoNow
  }));

  const sampleRequest1: ChangeRequestRecord = {
    id: sampleReq1Id,
    changeNo: null,
    status: 'IN_APPROVAL',
    currentStage: 1,
    requestType: 'Change',
    locationDivision: 'Common',
    line: 'Common',
    operation: 'Sub-Assembly Station 01 (Mock)',
    purpose: 'New project requirement',
    purposeOtherDetail: null,
    changingPoint: 'Standard stock need to revise',
    requesterId: 'user-req-assy',
    requesterName: 'Alex Carter',
    requesterDeptId: 'dept-assy',
    requesterDepartmentName: 'Engine Assembly',
    requesterPicEmail: 'alex.carter@gps-demo.invalid',
    rejectionBehavior: 'stop',
    submittedAt: isoNow,
    finalApprovedAt: null,
    rejectedAt: null,
    createdAt: isoNow,
    updatedAt: isoNow,
    items: [
      {
        id: 'item-sample-1',
        requestId: sampleReq1Id,
        slNo: 1,
        gpsPartNumber: 'MOCK-GPS-001',
        itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
        presentValue: '10 Nos',
        proposedValue: '40 Nos',
        remarks: 'Sample minimum stock revision'
      },
      {
        id: 'item-sample-2',
        requestId: sampleReq1Id,
        slNo: 2,
        gpsPartNumber: 'MOCK-GPS-004',
        itemDescriptionSpec: 'SAMPLE LINEAR ROLLER GUIDE (SERIES-B) [MOCK]',
        presentValue: '20 Nos',
        proposedValue: '100 Nos',
        remarks: null
      }
    ],
    approvalStages: [
      {
        id: 'stage-s1-1',
        requestId: sampleReq1Id,
        stageNumber: 1,
        stageName: WORKFLOW_STAGES[0].stageName,
        expectedRoleLabel: WORKFLOW_STAGES[0].expectedRoleLabel,
        assignedApproverId: 'user-mgr-assy',
        assignedApproverName: 'Priya Nair',
        assignedApproverEmail: 'priya.nair@gps-demo.invalid',
        status: 'PENDING',
        actedById: null,
        actedByName: null,
        decision: null,
        comments: null,
        actedAt: null
      },
      {
        id: 'stage-s1-2',
        requestId: sampleReq1Id,
        stageNumber: 2,
        stageName: WORKFLOW_STAGES[1].stageName,
        expectedRoleLabel: WORKFLOW_STAGES[1].expectedRoleLabel,
        assignedApproverId: 'user-hod-assy',
        assignedApproverName: 'Kenji Takahashi',
        assignedApproverEmail: 'kenji.takahashi@gps-demo.invalid',
        status: 'WAITING',
        actedById: null,
        actedByName: null,
        decision: null,
        comments: null,
        actedAt: null
      },
      {
        id: 'stage-s1-3',
        requestId: sampleReq1Id,
        stageNumber: 3,
        stageName: WORKFLOW_STAGES[2].stageName,
        expectedRoleLabel: WORKFLOW_STAGES[2].expectedRoleLabel,
        assignedApproverId: 'user-gps-tlgl',
        assignedApproverName: 'Hana Sato',
        assignedApproverEmail: 'hana.sato@gps-demo.invalid',
        status: 'WAITING',
        actedById: null,
        actedByName: null,
        decision: null,
        comments: null,
        actedAt: null
      },
      {
        id: 'stage-s1-4',
        requestId: sampleReq1Id,
        stageNumber: 4,
        stageName: WORKFLOW_STAGES[3].stageName,
        expectedRoleLabel: WORKFLOW_STAGES[3].expectedRoleLabel,
        assignedApproverId: 'user-gps-dm',
        assignedApproverName: 'Ravi Verma',
        assignedApproverEmail: 'ravi.verma@gps-demo.invalid',
        status: 'WAITING',
        actedById: null,
        actedByName: null,
        decision: null,
        comments: null,
        actedAt: null
      },
      {
        id: 'stage-s1-5',
        requestId: sampleReq1Id,
        stageNumber: 5,
        stageName: WORKFLOW_STAGES[4].stageName,
        expectedRoleLabel: WORKFLOW_STAGES[4].expectedRoleLabel,
        assignedApproverId: 'user-gps-hod',
        assignedApproverName: 'Meera Kapoor',
        assignedApproverEmail: 'meera.kapoor@gps-demo.invalid',
        status: 'WAITING',
        actedById: null,
        actedByName: null,
        decision: null,
        comments: null,
        actedAt: null
      }
    ]
  };

  const sampleRequest2: ChangeRequestRecord = {
    id: sampleReq2Id,
    changeNo: null,
    status: 'DRAFT',
    currentStage: 0,
    requestType: 'Disuse',
    locationDivision: 'TNGA',
    line: 'Block',
    operation: 'OP-40 Honing (Mock)',
    purpose: 'Abolish the part',
    purposeOtherDetail: null,
    changingPoint: 'Abolish the part',
    requesterId: 'user-req-mach',
    requesterName: 'Elena Novak',
    requesterDeptId: 'dept-mach',
    requesterDepartmentName: 'Precision Machining',
    requesterPicEmail: 'elena.novak@gps-demo.invalid',
    rejectionBehavior: 'stop',
    submittedAt: null,
    finalApprovedAt: null,
    rejectedAt: null,
    createdAt: isoNow,
    updatedAt: isoNow,
    items: [
      {
        id: 'item-sample-3',
        requestId: sampleReq2Id,
        slNo: 1,
        gpsPartNumber: 'MOCK-GPS-006',
        itemDescriptionSpec: 'SAMPLE INNER CAP SEAL TYPE-S [MOCK]',
        presentValue: '15 Nos (Active)',
        proposedValue: '0 Nos (Obsolete)',
        remarks: 'Draft awaiting confirmation'
      }
    ],
    approvalStages: []
  };

  return {
    departments: structuredClone(SEED_DEPARTMENTS),
    users: structuredClone(SEED_USERS),
    authCredentials,
    authSessions: [],
    passwordResetTokens: [],
    approvalMappings: SEED_APPROVAL_MAPPINGS.map((m) => ({ ...m, updatedAt: isoNow })),
    mockParts: structuredClone(SEED_MOCK_PARTS),
    dropdownOptions: MANAGED_DROPDOWN_FIELDS.flatMap((fieldKey) =>
      DEFAULT_DROPDOWN_OPTIONS[fieldKey].map((value) => ({
        id: `dd-${fieldKey.toLowerCase()}-${normalizeDropdownOptionValue(value).toLowerCase()}`,
        fieldKey,
        value,
        normalizedValue: normalizeDropdownOptionValue(value),
        isActive: true,
        createdById: null,
        createdAt: isoNow,
        updatedAt: isoNow
      }))
    ),
    counters: {},
    requests: [sampleRequest1, sampleRequest2],
    notifications: [
      {
        id: 'notif-sample-1',
        requestId: sampleReq1Id,
        changeNo: sampleRefLabel,
        stageNumber: 0,
        eventType: 'SUBMISSION_CONFIRMATION',
        recipientEmail: 'alex.carter@gps-demo.invalid',
        recipientName: 'Alex Carter',
        subject: `[DEV PREVIEW] Request ${sampleReq1Id} Submitted`,
        messageBody: `Your GPS Part Specification Change Request (${sampleReq1Id}) has been submitted and routed to Stage 1: Requester's Department Manager. Final Change No. will be assigned upon Stage 3 (GPS TL/GL) approval.`,
        deliveryChannel: 'DEV_PREVIEW_LOG',
        status: 'LOGGED',
        createdAt: isoNow
      },
      {
        id: 'notif-sample-2',
        requestId: sampleReq1Id,
        changeNo: sampleRefLabel,
        stageNumber: 1,
        eventType: 'APPROVAL_REQUEST',
        recipientEmail: 'priya.nair@gps-demo.invalid',
        recipientName: 'Priya Nair',
        subject: `[DEV PREVIEW] Approval Required (Stage 1): ${sampleRefLabel}`,
        messageBody: [
          `Request Reference: ${sampleReq1Id}`,
          `Change No.: Pending Stage 3 (GPS TL/GL) approval`,
          `Requester: Alex Carter (alex.carter@gps-demo.invalid)`,
          `Department: Engine Assembly`,
          `Details: Type=Change | Location=Common | Line=Common | Changing Point=Standard stock need to revise | Items=2`,
          `Current Stage: Stage 1 — Requester's Department Manager`,
          `Intended Approver: Priya Nair (priya.nair@gps-demo.invalid)`,
          `Previous Approval Status: Request submitted by Alex Carter`,
          `Open Request (Development-only localhost link): http://localhost:5173/requests/${sampleReq1Id}`
        ].join('\n'),
        deliveryChannel: 'DEV_PREVIEW_LOG',
        status: 'LOGGED',
        createdAt: isoNow
      }
    ],
    auditEvents: [
      {
        id: 'audit-sample-1',
        requestId: sampleReq1Id,
        changeNo: null,
        actorId: 'user-req-assy',
        actorName: 'Alex Carter',
        actorRole: 'Production Engineer',
        action: 'REQUEST_SUBMITTED',
        summary: `Submitted request ${sampleReq1Id} into 5-stage sequential approval workflow (Stage 1 pending; Change No. pending Stage 3 GPS TL/GL approval).`,
        metadataJson: JSON.stringify({ currentStage: 1, sampleSeed: true }),
        createdAt: isoNow
      },
      {
        id: 'audit-sample-2',
        requestId: sampleReq2Id,
        changeNo: null,
        actorId: 'user-req-mach',
        actorName: 'Elena Novak',
        actorRole: 'Line Engineer (Machining)',
        action: 'DRAFT_CREATED',
        summary: `Saved draft request (internal ID: ${sampleReq2Id}).`,
        metadataJson: JSON.stringify({ sampleSeed: true }),
        createdAt: isoNow
      }
    ]
  };
}

export class LocalDevRepository implements IDataRepository {
  readonly kind = 'local-json' as const;
  private state: LocalDbState;
  private readonly persistPath: string | null;

  constructor(options?: { persistPath?: string | null }) {
    this.persistPath = options?.persistPath ?? null;
    if (this.persistPath && fs.existsSync(this.persistPath)) {
      const raw = fs.readFileSync(this.persistPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalDbState>;
      const fallback = buildInitialState();
      this.state = {
        ...fallback,
        ...parsed,
        authCredentials: parsed.authCredentials ?? fallback.authCredentials,
        authSessions: parsed.authSessions ?? [],
        passwordResetTokens: parsed.passwordResetTokens ?? [],
        dropdownOptions: parsed.dropdownOptions ?? fallback.dropdownOptions
      };
      if (this.reconcileLoadedState()) {
        this.flush();
      }
    } else {
      this.state = buildInitialState();
      this.flush();
    }
  }

  /**
   * Non-destructively reconciles existing local dev-store.json data when new
   * mock GPS accounts, mapping fields, or the corrected 5-stage workflow are introduced.
   * Preserves all existing requests, activated passwords, sessions, and audit logs.
   */
  private reconcileLoadedState(): boolean {
    let changed = false;
    const nowIso = new Date().toISOString();

    if (!Array.isArray(this.state.dropdownOptions)) {
      this.state.dropdownOptions = [];
      changed = true;
    }
    for (const fieldKey of MANAGED_DROPDOWN_FIELDS) {
      for (const value of DEFAULT_DROPDOWN_OPTIONS[fieldKey]) {
        const normalizedValue = normalizeDropdownOptionValue(value);
        if (
          !this.state.dropdownOptions.some(
            (o) => o.fieldKey === fieldKey && o.normalizedValue === normalizedValue
          )
        ) {
          this.state.dropdownOptions.push({
            id: `dd-${fieldKey.toLowerCase()}-${normalizedValue.toLowerCase()}`,
            fieldKey,
            value,
            normalizedValue,
            isActive: true,
            createdById: null,
            createdAt: nowIso,
            updatedAt: nowIso
          });
          changed = true;
        }
      }
    }

    for (const seedUser of SEED_USERS) {
      const existingUser = this.state.users.find((u) => u.id === seedUser.id);
      if (!existingUser) {
        this.state.users.push(structuredClone(seedUser));
        changed = true;
      } else if (
        (existingUser.id === 'user-gps-tlgl' || existingUser.id === 'user-gps-tlgl-2') &&
        existingUser.roleTitle === 'GPS Dept TL / GL'
      ) {
        existingUser.roleTitle = seedUser.roleTitle;
        changed = true;
      }
      if (!this.state.authCredentials.some((c) => c.userId === seedUser.id)) {
        this.state.authCredentials.push({
          userId: seedUser.id,
          employeeCode: seedUser.employeeCode,
          passwordHash: UNACTIVATED_PASSWORD_HASH,
          isActivated: false,
          activatedAt: null,
          updatedAt: nowIso
        });
        changed = true;
      }
    }

    for (const mapping of this.state.approvalMappings) {
      if (!mapping.gpsDmId) {
        mapping.gpsDmId = 'user-gps-dm';
        changed = true;
      }
      if (!mapping.gpsHodId) {
        mapping.gpsHodId = 'user-gps-hod';
        changed = true;
      }
      if (!mapping.gpsTlGlIds || mapping.gpsTlGlIds.length === 0) {
        mapping.gpsTlGlIds = Array.from(
          new Set(
            [mapping.gpsTlGlId || 'user-gps-tlgl', 'user-gps-tlgl-2'].filter((uid) =>
              this.state.users.some((u) => u.id === uid && u.isActive)
            )
          )
        );
        changed = true;
      }
      if (!mapping.gpsHodIds || mapping.gpsHodIds.length === 0) {
        mapping.gpsHodIds = Array.from(
          new Set(
            [mapping.gpsHodId || 'user-gps-hod', 'user-gps-mgr'].filter((uid) =>
              this.state.users.some((u) => u.id === uid && u.isActive)
            )
          )
        );
        changed = true;
      }
      if (!mapping.stage3ApprovalPolicy || mapping.stage3ApprovalPolicy === 'ANY_ONE') {
        mapping.stage3ApprovalPolicy = env.STAGE3_APPROVAL_POLICY;
        changed = true;
      }
      if (!mapping.stage5ApprovalPolicy) {
        mapping.stage5ApprovalPolicy = env.STAGE5_APPROVAL_POLICY;
        changed = true;
      }
      if (
        mapping.departmentId === 'dept-gps' &&
        mapping.deptManagerId === 'user-mgr-assy' &&
        mapping.deptHodId === 'user-hod-assy'
      ) {
        mapping.deptManagerId = 'user-gps-dm';
        mapping.deptHodId = 'user-gps-hod';
        changed = true;
      }
    }

    const gpsDept = this.state.departments.find((d) => d.isGpsDepartment);
    const gpsMap = gpsDept
      ? this.state.approvalMappings.find((m) => m.departmentId === gpsDept.id)
      : undefined;

    for (const req of this.state.requests) {
      // Unsubmitted drafts must not carry an official Change Number
      if (req.status === 'DRAFT' && !req.submittedAt && req.changeNo !== null) {
        req.changeNo = null;
        changed = true;
      }

      // Advance counter if behind the highest valid stored Change No. (never lower or overwrite existing records)
      if (req.changeNo) {
        const annualMatch = /^GPS(?:0[1-9]|1[0-2])((?:19|20|21)\d{2})(\d+)$/.exec(req.changeNo);
        if (annualMatch) {
          const yearKey = annualMatch[1];
          const serial = Number.parseInt(annualMatch[2], 10);
          if (Number.isInteger(serial) && serial > (this.state.counters[yearKey] ?? 0)) {
            this.state.counters[yearKey] = serial;
            changed = true;
          }
        } else {
          const legacyMatch = /^GPS(\d{4})(\d+)$/.exec(req.changeNo);
          if (legacyMatch) {
            const period = legacyMatch[1];
            const serial = Number.parseInt(legacyMatch[2], 10);
            if (Number.isInteger(serial) && serial > (this.state.counters[period] ?? 0)) {
              this.state.counters[period] = serial;
              changed = true;
            }
          }
        }
      }

      if (req.approvalStages.length === 0) continue;

      const stage6 = req.approvalStages.find((s) => s.stageNumber === 6);
      if (stage6 && stage6.stageName === 'Final Approved') {
        req.approvalStages = req.approvalStages.filter((s) => s.stageNumber !== 6);
        if (req.status === 'FINAL_APPROVED' && req.currentStage === 6) {
          req.currentStage = 5;
        }
        changed = true;
      }

      const stage2 = req.approvalStages.find((s) => s.stageNumber === 2);
      if (stage2 && stage2.stageName === 'Department HOD') {
        stage2.stageName = WORKFLOW_STAGES[1].stageName;
        stage2.expectedRoleLabel = WORKFLOW_STAGES[1].expectedRoleLabel;
        changed = true;
      }

      const stage4 = req.approvalStages.find((s) => s.stageNumber === 4);
      if (
        stage4 &&
        stage4.stageName.includes('Final Review') &&
        (stage4.status === 'WAITING' || stage4.status === 'PENDING')
      ) {
        stage4.stageName = WORKFLOW_STAGES[3].stageName;
        stage4.expectedRoleLabel = WORKFLOW_STAGES[3].expectedRoleLabel;
        stage4.assignedApproverId = gpsMap?.gpsDmId ?? 'user-gps-dm';
        changed = true;
      }

      const stage5 = req.approvalStages.find((s) => s.stageNumber === 5);
      if (
        stage5 &&
        stage5.stageName === 'Department HOD — Final Approval' &&
        (stage5.status === 'WAITING' || stage5.status === 'PENDING')
      ) {
        stage5.stageName = WORKFLOW_STAGES[4].stageName;
        stage5.expectedRoleLabel = WORKFLOW_STAGES[4].expectedRoleLabel;
        stage5.assignedApproverId = gpsMap?.gpsHodId ?? 'user-gps-hod';
        changed = true;
      }
    }

    return changed;
  }

  private flush(): void {
    if (!this.persistPath) return;
    const dir = path.dirname(this.persistPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.persistPath, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  private hydrateRequest(req: ChangeRequestRecord): ChangeRequestRecord {
    const requester = this.state.users.find((u) => u.id === req.requesterId);
    const enrichedStages = req.approvalStages
      .slice()
      .sort((a, b) => a.stageNumber - b.stageNumber)
      .map((stage) => {
        const eligibleIds = resolveStageApproverIds(stage);
        const assignedApprovers: AssignedApproverSummary[] = eligibleIds
          .map((uid) => this.state.users.find((u) => u.id === uid))
          .filter((u): u is UserRecord => Boolean(u))
          .map((u) => {
            const dept = this.state.departments.find((d) => d.id === u.departmentId);
            return {
              id: u.id,
              employeeCode: u.employeeCode,
              displayName: u.displayName,
              email: u.email,
              roleTitle: u.roleTitle,
              roleTitleDisplay: formatDesignationDisplay(u.roleTitle),
              departmentName: dept?.name || dept?.code || undefined
            };
          });
        const primaryAssigned = assignedApprovers[0];
        const acted = stage.actedById
          ? this.state.users.find((u) => u.id === stage.actedById)
          : undefined;
        return {
          ...stage,
          assignedApproverId: primaryAssigned?.id ?? stage.assignedApproverId ?? null,
          assignedApproverIds: eligibleIds,
          assignedApprovers,
          assignedApproverName:
            primaryAssigned?.displayName ?? stage.assignedApproverName ?? null,
          assignedApproverEmail: primaryAssigned?.email ?? stage.assignedApproverEmail ?? null,
          actedByName: acted?.displayName ?? stage.actedByName ?? null,
          actedByEmployeeCode: acted?.employeeCode ?? stage.actedByEmployeeCode ?? null,
          actedByRole: acted?.roleTitle ?? stage.actedByRole ?? null
        };
      });

    return {
      ...structuredClone(req),
      requesterName: requester?.displayName ?? req.requesterName,
      requesterEmployeeCode: requester?.employeeCode ?? req.requesterEmployeeCode,
      requesterRoleTitle: requester?.roleTitle ?? req.requesterRoleTitle,
      requesterRoleTitleDisplay: requester?.roleTitle
        ? formatDesignationDisplay(requester.roleTitle)
        : req.requesterRoleTitleDisplay,
      items: req.items.slice().sort((a, b) => a.slNo - b.slNo),
      approvalStages: enrichedStages
    };
  }

  async listDepartments(): Promise<DepartmentRecord[]> {
    return structuredClone(this.state.departments);
  }

  async getDepartmentById(id: string): Promise<DepartmentRecord | null> {
    return structuredClone(this.state.departments.find((d) => d.id === id) ?? null);
  }

  async listUsers(): Promise<UserWithDepartment[]> {
    return this.state.users.map((u) => {
      const department = this.state.departments.find((d) => d.id === u.departmentId)!;
      return { ...structuredClone(u), department: structuredClone(department) };
    });
  }

  async getUserById(id: string): Promise<UserWithDepartment | null> {
    const user = this.state.users.find((u) => u.id === id);
    if (!user) return null;
    const department = this.state.departments.find((d) => d.id === user.departmentId)!;
    return { ...structuredClone(user), department: structuredClone(department) };
  }

  async getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null> {
    const clean = employeeCode.trim();
    const normalized = clean.toUpperCase();
    let user = this.state.users.find(
      (u) => u.employeeCode.trim().toUpperCase() === normalized
    );
    if (!user && /^\d+$/.test(clean)) {
      const stripZeros = (v: string) => v.replace(/^0+/, '') || '0';
      const targetNumeric = stripZeros(clean);
      const numericMatches = this.state.users.filter(
        (u) => /^\d+$/.test(u.employeeCode.trim()) && stripZeros(u.employeeCode.trim()) === targetNumeric
      );
      if (numericMatches.length === 1) {
        user = numericMatches[0];
      }
    }
    if (!user) return null;
    const department = this.state.departments.find((d) => d.id === user.departmentId)!;
    return { ...structuredClone(user), department: structuredClone(department) };
  }

  async createMockUser(input: Omit<UserRecord, 'id'>): Promise<UserWithDepartment> {
    const user: UserRecord = { ...input, id: `user-${crypto.randomUUID().slice(0, 8)}` };
    this.state.users.push(user);
    // Create unactivated credential without any shared temporary password
    this.state.authCredentials.push({
      userId: user.id,
      employeeCode: user.employeeCode,
      passwordHash: UNACTIVATED_PASSWORD_HASH,
      isActivated: false,
      activatedAt: null,
      updatedAt: new Date().toISOString()
    });
    this.flush();
    const department = this.state.departments.find((d) => d.id === user.departmentId)!;
    return { ...structuredClone(user), department: structuredClone(department) };
  }

  async upsertDirectoryDepartment(input: {
    code: string;
    name: string;
    isGpsDepartment?: boolean;
  }): Promise<DepartmentRecord> {
    const cleanCode = input.code.trim();
    const cleanName = input.name.trim() || cleanCode;
    const existing = this.state.departments.find(
      (d) => d.code.trim().toUpperCase() === cleanCode.toUpperCase()
    );
    if (existing) {
      const nextIsGps = input.isGpsDepartment ? true : existing.isGpsDepartment;
      if ((cleanName && existing.name !== cleanName) || existing.isGpsDepartment !== nextIsGps) {
        existing.name = cleanName;
        existing.isGpsDepartment = nextIsGps;
        this.flush();
      }
      return structuredClone(existing);
    }

    const created: DepartmentRecord = {
      id: `dept-${crypto.randomUUID().slice(0, 8)}`,
      code: cleanCode,
      name: cleanName,
      isGpsDepartment: Boolean(input.isGpsDepartment)
    };
    this.state.departments.push(created);
    this.flush();
    return structuredClone(created);
  }

  async syncDirectoryUser(input: {
    employeeCode: string;
    displayName: string;
    email: string;
    roleTitle: string;
    departmentId: string;
    defaultSystemRole?: UserRecord['systemRole'];
  }): Promise<UserWithDepartment> {
    const cleanCode = input.employeeCode.trim();
    const cleanEmail = input.email.trim();
    const cleanName = input.displayName.trim();
    const cleanRoleTitle = input.roleTitle.trim() || 'Employee';

    const stripZeros = (v: string) => v.replace(/^0+/, '') || '0';
    let existingByCode = this.state.users.find(
      (u) => u.employeeCode.trim().toUpperCase() === cleanCode.toUpperCase()
    );
    const existingByEmail = this.state.users.find(
      (u) => u.email.trim().toLowerCase() === cleanEmail.toLowerCase()
    );
    if (existingByEmail && existingByEmail.id !== existingByCode?.id) {
      if (
        !existingByCode &&
        /^\d+$/.test(cleanCode) &&
        /^\d+$/.test(existingByEmail.employeeCode.trim()) &&
        stripZeros(existingByEmail.employeeCode.trim()) === stripZeros(cleanCode)
      ) {
        existingByCode = existingByEmail;
      } else {
        throw new AppError(
          409,
          `Employee email "${cleanEmail}" conflicts with an existing user account (${existingByEmail.employeeCode}).`,
          'DIRECTORY_EMAIL_CONFLICT'
        );
      }
    }

    const nowIso = new Date().toISOString();
    let user: UserRecord;
    if (existingByCode) {
      existingByCode.employeeCode = cleanCode;
      existingByCode.displayName = cleanName;
      existingByCode.email = cleanEmail;
      existingByCode.roleTitle = cleanRoleTitle;
      existingByCode.departmentId = input.departmentId;
      existingByCode.isMockUser = false;
      user = existingByCode;
    } else {
      user = {
        id: `user-${crypto.randomUUID().slice(0, 8)}`,
        employeeCode: cleanCode,
        displayName: cleanName,
        email: cleanEmail,
        roleTitle: cleanRoleTitle,
        systemRole: input.defaultSystemRole ?? 'REQUESTER',
        departmentId: input.departmentId,
        isActive: true,
        isMockUser: false
      };
      this.state.users.push(user);
    }

    const existingCred = this.state.authCredentials.find((c) => c.userId === user.id);
    if (!existingCred) {
      this.state.authCredentials.push({
        userId: user.id,
        employeeCode: user.employeeCode,
        passwordHash: UNACTIVATED_PASSWORD_HASH,
        isActivated: false,
        activatedAt: null,
        updatedAt: nowIso
      });
    } else if (existingCred.employeeCode !== user.employeeCode) {
      existingCred.employeeCode = user.employeeCode;
      existingCred.updatedAt = nowIso;
    }

    this.flush();
    const department = this.state.departments.find((d) => d.id === user.departmentId)!;
    return { ...structuredClone(user), department: structuredClone(department) };
  }

  async getAuthCredentialByUserId(userId: string): Promise<AuthCredentialRecord | null> {
    return structuredClone(
      this.state.authCredentials.find((c) => c.userId === userId) ?? null
    );
  }

  async getAuthCredentialByEmployeeCode(employeeCode: string): Promise<AuthCredentialRecord | null> {
    const normalized = employeeCode.trim().toUpperCase();
    return structuredClone(
      this.state.authCredentials.find(
        (c) => c.employeeCode.trim().toUpperCase() === normalized
      ) ?? null
    );
  }

  async upsertAuthCredential(input: AuthCredentialRecord): Promise<AuthCredentialRecord> {
    const idx = this.state.authCredentials.findIndex((c) => c.userId === input.userId);
    if (idx >= 0) {
      this.state.authCredentials[idx] = structuredClone(input);
    } else {
      this.state.authCredentials.push(structuredClone(input));
    }
    this.flush();
    return structuredClone(input);
  }

  async createAuthSession(session: AuthSessionRecord): Promise<AuthSessionRecord> {
    this.state.authSessions.push(structuredClone(session));
    this.flush();
    return structuredClone(session);
  }

  async getAuthSessionByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null> {
    const nowIso = new Date().toISOString();
    const found = this.state.authSessions.find(
      (s) => s.tokenHash === tokenHash && s.expiresAt > nowIso
    );
    return structuredClone(found ?? null);
  }

  async getAuthSessionContextByTokenHash(tokenHash: string): Promise<{
    session: AuthSessionRecord;
    user: UserWithDepartment;
    isActivated: boolean;
  } | null> {
    const nowIso = new Date().toISOString();
    const found = this.state.authSessions.find(
      (s) => s.tokenHash === tokenHash && s.purpose === 'SESSION' && s.expiresAt > nowIso
    );
    if (!found) return null;
    const rawUser = this.state.users.find((u) => u.id === found.userId);
    if (!rawUser) return null;
    const dept = this.state.departments.find((d) => d.id === rawUser.departmentId);
    const cred = this.state.authCredentials.find((c) => c.userId === rawUser.id);
    return {
      session: structuredClone(found),
      user: { ...structuredClone(rawUser), department: structuredClone(dept!) },
      isActivated: Boolean(cred?.isActivated)
    };
  }

  async deleteAuthSessionByTokenHash(tokenHash: string): Promise<void> {
    this.state.authSessions = this.state.authSessions.filter((s) => s.tokenHash !== tokenHash);
    this.flush();
  }

  async deleteAuthSessionsForUser(
    userId: string,
    purpose?: 'SESSION'
  ): Promise<void> {
    this.state.authSessions = this.state.authSessions.filter((s) => {
      if (s.userId !== userId) return true;
      if (purpose && s.purpose !== purpose) return true;
      return false;
    });
    this.flush();
  }

  async createPasswordResetToken(
    token: PasswordResetTokenRecord
  ): Promise<PasswordResetTokenRecord> {
    const normalized: PasswordResetTokenRecord = {
      ...token,
      purpose: token.purpose ?? 'RESET',
      failedAttempts: token.failedAttempts ?? 0
    };
    this.state.passwordResetTokens.push(structuredClone(normalized));
    this.flush();
    return structuredClone(normalized);
  }

  async invalidateActiveVerificationTokens(
    userId: string,
    purpose: VerificationCodePurpose
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    let changed = false;
    for (const token of this.state.passwordResetTokens) {
      if (token.userId === userId && (token.purpose ?? 'RESET') === purpose && token.usedAt === null) {
        token.usedAt = nowIso;
        changed = true;
      }
    }
    if (changed) {
      this.flush();
    }
  }

  async findLatestActiveVerificationToken(
    userId: string,
    purpose: VerificationCodePurpose
  ): Promise<PasswordResetTokenRecord | null> {
    const nowIso = new Date().toISOString();
    const candidates = this.state.passwordResetTokens
      .filter(
        (t) =>
          t.userId === userId &&
          (t.purpose ?? 'RESET') === purpose &&
          t.usedAt === null &&
          t.expiresAt > nowIso
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return structuredClone(candidates[0] ?? null);
  }

  async incrementVerificationFailedAttempts(
    id: string,
    maxAttempts: number
  ): Promise<{ failedAttempts: number; invalidated: boolean }> {
    const found = this.state.passwordResetTokens.find((t) => t.id === id);
    if (!found) {
      return { failedAttempts: maxAttempts, invalidated: true };
    }
    found.failedAttempts = (found.failedAttempts ?? 0) + 1;
    if (found.failedAttempts >= maxAttempts && found.usedAt === null) {
      found.usedAt = new Date().toISOString();
    }
    this.flush();
    return {
      failedAttempts: found.failedAttempts,
      invalidated: found.usedAt !== null
    };
  }

  async consumeVerificationTokenIfValid(id: string): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const found = this.state.passwordResetTokens.find(
      (t) => t.id === id && t.usedAt === null && t.expiresAt > nowIso
    );
    if (!found) {
      return false;
    }
    found.usedAt = nowIso;
    this.flush();
    return true;
  }

  async findValidPasswordResetToken(
    userId: string,
    tokenHash: string
  ): Promise<PasswordResetTokenRecord | null> {
    const nowIso = new Date().toISOString();
    const found = this.state.passwordResetTokens.find(
      (t) =>
        t.userId === userId &&
        t.tokenHash === tokenHash &&
        t.usedAt === null &&
        t.expiresAt > nowIso
    );
    return structuredClone(found ?? null);
  }

  async markPasswordResetTokenUsed(id: string): Promise<void> {
    const found = this.state.passwordResetTokens.find((t) => t.id === id);
    if (found) {
      found.usedAt = new Date().toISOString();
      this.flush();
    }
  }

  async consumeAuthRateLimit(input: {
    key: string;
    maxAttempts: number;
    windowMs: number;
    now?: Date;
  }): Promise<AuthRateLimitResult> {
    const now = input.now ?? new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const store = (this.state.rateLimits ??= {});
    const existing = store[input.key];

    if (!existing || new Date(existing.expiresAt).getTime() <= nowMs) {
      const expiresAt = new Date(nowMs + input.windowMs).toISOString();
      store[input.key] = {
        count: 1,
        windowStart: nowIso,
        expiresAt
      };
      this.flush();
      return {
        allowed: 1 <= input.maxAttempts,
        remaining: Math.max(0, input.maxAttempts - 1),
        retryAfterSeconds: Math.max(1, Math.ceil(input.windowMs / 1000)),
        resetAt: expiresAt
      };
    }

    existing.count += 1;
    this.flush();
    const remainingMs = Math.max(1000, new Date(existing.expiresAt).getTime() - nowMs);
    return {
      allowed: existing.count <= input.maxAttempts,
      remaining: Math.max(0, input.maxAttempts - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      resetAt: existing.expiresAt
    };
  }

  async listApprovalMappings(): Promise<ApprovalMappingRecord[]> {
    return structuredClone(this.state.approvalMappings);
  }

  async getApprovalMappingByDepartmentId(
    departmentId: string
  ): Promise<ApprovalMappingRecord | null> {
    return structuredClone(
      this.state.approvalMappings.find((m) => m.departmentId === departmentId) ?? null
    );
  }

  async upsertApprovalMapping(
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
  ): Promise<ApprovalMappingRecord> {
    const normalizedTlGlIds = Array.from(
      new Set(
        (mapping.gpsTlGlIds && mapping.gpsTlGlIds.length > 0
          ? mapping.gpsTlGlIds
          : [mapping.gpsTlGlId]
        )
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    const normalizedHodIds = Array.from(
      new Set(
        (mapping.gpsHodIds && mapping.gpsHodIds.length > 0
          ? mapping.gpsHodIds
          : [mapping.gpsHodId]
        )
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    const now = new Date().toISOString();
    const existing = this.state.approvalMappings.find((m) => m.departmentId === departmentId);
    if (existing) {
      existing.deptManagerId = mapping.deptManagerId;
      existing.deptHodId = mapping.deptHodId;
      existing.gpsTlGlId = normalizedTlGlIds[0] ?? mapping.gpsTlGlId;
      existing.gpsTlGlIds = normalizedTlGlIds;
      existing.gpsDmId = mapping.gpsDmId;
      existing.gpsHodId = normalizedHodIds[0] ?? mapping.gpsHodId;
      existing.gpsHodIds = normalizedHodIds;
      existing.stage3ApprovalPolicy =
        mapping.stage3ApprovalPolicy ?? existing.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY;
      existing.stage5ApprovalPolicy =
        mapping.stage5ApprovalPolicy ?? existing.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY;
      existing.updatedAt = now;
      this.flush();
      return structuredClone(existing);
    }
    const created: ApprovalMappingRecord = {
      id: `map-${crypto.randomUUID().slice(0, 8)}`,
      departmentId,
      deptManagerId: mapping.deptManagerId,
      deptHodId: mapping.deptHodId,
      gpsTlGlId: normalizedTlGlIds[0] ?? mapping.gpsTlGlId,
      gpsTlGlIds: normalizedTlGlIds,
      gpsDmId: mapping.gpsDmId,
      gpsHodId: normalizedHodIds[0] ?? mapping.gpsHodId,
      gpsHodIds: normalizedHodIds,
      stage3ApprovalPolicy: mapping.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY,
      stage5ApprovalPolicy: mapping.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY,
      updatedAt: now
    };
    this.state.approvalMappings.push(created);
    this.flush();
    return structuredClone(created);
  }

  async listMockParts(search?: string): Promise<MockPartRecord[]> {
    const q = search?.trim().toLowerCase();
    const parts = this.state.mockParts.filter((p) => p.isActive);
    if (!q) return structuredClone(parts);
    return structuredClone(
      parts.filter(
        (p) =>
          p.gpsPartNumber.toLowerCase().includes(q) ||
          p.descriptionSpec.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
    );
  }

  async getMockPartByNumber(gpsPartNumber: string): Promise<MockPartRecord | null> {
    const found = this.state.mockParts.find(
      (p) => p.gpsPartNumber.toLowerCase() === gpsPartNumber.trim().toLowerCase()
    );
    return structuredClone(found ?? null);
  }

  async upsertMockPart(part: Omit<MockPartRecord, 'id'>): Promise<MockPartRecord> {
    const existing = this.state.mockParts.find(
      (p) => p.gpsPartNumber.toLowerCase() === part.gpsPartNumber.trim().toLowerCase()
    );
    if (existing) {
      existing.descriptionSpec = part.descriptionSpec;
      existing.category = part.category;
      existing.defaultUnit = part.defaultUnit;
      existing.isActive = part.isActive;
      this.flush();
      return structuredClone(existing);
    }
    const created: MockPartRecord = {
      ...part,
      id: `part-${crypto.randomUUID().slice(0, 8)}`
    };
    this.state.mockParts.push(created);
    this.flush();
    return structuredClone(created);
  }

  async listDropdownOptions(fieldKey?: ManagedDropdownFieldKey): Promise<DropdownOptionRecord[]> {
    const list = this.state.dropdownOptions.filter(
      (o) => o.isActive && (!fieldKey || o.fieldKey === fieldKey)
    );
    return structuredClone(list);
  }

  async getDropdownOptionById(id: string): Promise<DropdownOptionRecord | null> {
    const found = this.state.dropdownOptions.find((o) => o.id === id);
    return structuredClone(found ?? null);
  }

  async createDropdownOption(input: {
    fieldKey: ManagedDropdownFieldKey;
    value: string;
    createdById?: string | null;
  }): Promise<DropdownOptionRecord> {
    const cleanValue = cleanDropdownOptionLabel(input.value);
    const normalizedValue = normalizeDropdownOptionValue(cleanValue);
    const existing = this.state.dropdownOptions.find(
      (o) => o.fieldKey === input.fieldKey && o.normalizedValue === normalizedValue
    );
    const nowIso = new Date().toISOString();
    if (existing) {
      if (existing.isActive) {
        throw new AppError(
          409,
          `Option "${existing.value}" already exists for ${input.fieldKey === 'DIVISION' ? 'Division' : 'Line'}.`,
          'DUPLICATE_DROPDOWN_OPTION',
          { value: `Option "${existing.value}" already exists.` }
        );
      }
      existing.value = cleanValue;
      existing.isActive = true;
      existing.createdById = input.createdById ?? null;
      existing.updatedAt = nowIso;
      this.flush();
      return structuredClone(existing);
    }
    const created: DropdownOptionRecord = {
      id: `dd-${crypto.randomUUID().slice(0, 8)}`,
      fieldKey: input.fieldKey,
      value: cleanValue,
      normalizedValue,
      isActive: true,
      createdById: input.createdById ?? null,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    this.state.dropdownOptions.push(created);
    this.flush();
    return structuredClone(created);
  }

  async deactivateDropdownOption(id: string): Promise<DropdownOptionRecord | null> {
    const existing = this.state.dropdownOptions.find((o) => o.id === id);
    if (!existing) return null;
    existing.isActive = false;
    existing.updatedAt = new Date().toISOString();
    this.flush();
    return structuredClone(existing);
  }

  private maxSerialForPeriod(periodKey: string): number {
    const isAnnualYearKey = /^(19|20|21)\d{2}$/.test(periodKey);
    const pattern = isAnnualYearKey
      ? new RegExp(`^GPS(?:0[1-9]|1[0-2])${periodKey}(\\d+)$`)
      : new RegExp(`^GPS${periodKey}(\\d{4})$`);
    let maxExisting = 0;
    for (const r of this.state.requests) {
      if (!r.changeNo) continue;
      const match = pattern.exec(r.changeNo);
      if (match) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isInteger(parsed) && parsed > maxExisting) {
          maxExisting = parsed;
        }
      }
    }
    return maxExisting;
  }

  private computeNextSerial(periodKey: string): number {
    const current = Math.max(
      this.state.counters[periodKey] ?? 0,
      this.maxSerialForPeriod(periodKey)
    );
    return current + 1;
  }

  async nextChangeNoSerial(periodKey: string): Promise<number> {
    const previousCounter = this.state.counters[periodKey];
    const next = this.computeNextSerial(periodKey);
    this.state.counters[periodKey] = next;
    try {
      this.flush();
    } catch (err) {
      if (previousCounter === undefined) {
        delete this.state.counters[periodKey];
      } else {
        this.state.counters[periodKey] = previousCounter;
      }
      throw err;
    }
    return next;
  }

  async peekChangeNoSerial(periodKey: string): Promise<number> {
    return this.computeNextSerial(periodKey);
  }

  async hasUserAssignedNonDraftStage(userId: string): Promise<boolean> {
    return this.state.requests.some(
      (r) =>
        r.status !== 'DRAFT' &&
        r.approvalStages.some((s) => resolveStageApproverIds(s).includes(userId))
    );
  }

  async listUsersByIds(ids: string[]): Promise<UserWithDepartment[]> {
    const idSet = new Set(ids.map((s) => s.trim()).filter(Boolean));
    if (idSet.size === 0) return [];
    return this.state.users
      .filter((u) => idSet.has(u.id))
      .map((u) => {
        const dept = this.state.departments.find((d) => d.id === u.departmentId)!;
        return { ...structuredClone(u), department: structuredClone(dept) };
      });
  }

  async ping(): Promise<void> {
    return;
  }

  async close(): Promise<void> {
    return;
  }

  async pruneExpiredAuthRecords(now: Date = new Date()): Promise<AuthRecordPruneResult> {
    const nowMs = now.getTime();
    const beforeSessions = this.state.authSessions.length;
    this.state.authSessions = this.state.authSessions.filter(
      (s) => new Date(s.expiresAt).getTime() > nowMs
    );
    const sessionsDeleted = beforeSessions - this.state.authSessions.length;

    const beforeTokens = this.state.passwordResetTokens.length;
    this.state.passwordResetTokens = this.state.passwordResetTokens.filter(
      (t) => new Date(t.expiresAt).getTime() > nowMs
    );
    const tokensDeleted = beforeTokens - this.state.passwordResetTokens.length;

    let rateLimitsDeleted = 0;
    if (this.state.rateLimits) {
      for (const [key, entry] of Object.entries(this.state.rateLimits)) {
        if (new Date(entry.expiresAt).getTime() <= nowMs) {
          delete this.state.rateLimits[key];
          rateLimitsDeleted += 1;
        }
      }
    }

    let idempotencyKeysDeleted = 0;
    if (this.state.idempotencyKeys) {
      for (const [key, entry] of Object.entries(this.state.idempotencyKeys)) {
        if (new Date(entry.expiresAt).getTime() <= nowMs) {
          delete this.state.idempotencyKeys[key];
          idempotencyKeysDeleted += 1;
        }
      }
    }

    if (
      sessionsDeleted > 0 ||
      tokensDeleted > 0 ||
      rateLimitsDeleted > 0 ||
      idempotencyKeysDeleted > 0
    ) {
      this.flush();
    }

    return { sessionsDeleted, tokensDeleted, rateLimitsDeleted, idempotencyKeysDeleted };
  }

  async getIdempotencyRequestId(key: string, now: Date = new Date()): Promise<string | null> {
    const store = this.state.idempotencyKeys;
    if (!store) return null;
    const entry = store[key];
    if (!entry) return null;
    if (new Date(entry.expiresAt).getTime() <= now.getTime()) {
      delete store[key];
      this.flush();
      return null;
    }
    return entry.requestId;
  }

  async saveIdempotencyKey(key: string, requestId: string, expiresAt: Date): Promise<void> {
    const store = (this.state.idempotencyKeys ??= {});
    store[key] = {
      requestId,
      expiresAt: expiresAt.toISOString()
    };
    this.flush();
  }

  async listRequests(filter?: RequestListFilter): Promise<ChangeRequestRecord[]> {
    let list = this.state.requests.slice();
    if (filter?.requesterId) {
      list = list.filter((r) => r.requesterId === filter.requesterId);
    }
    if (filter?.requesterDeptId) {
      list = list.filter((r) => r.requesterDeptId === filter.requesterDeptId);
    }
    if (filter?.excludeDrafts) {
      list = list.filter((r) => r.status !== 'DRAFT');
    }
    if (filter?.visibleTo) {
      const { userId, accessibleDeptIds } = filter.visibleTo;
      const deptSet = new Set(accessibleDeptIds);
      list = list.filter((r) => {
        if (r.requesterId === userId) return true;
        if (r.status === 'DRAFT') return false;
        if (r.requesterDeptId && deptSet.has(r.requesterDeptId)) return true;
        return r.approvalStages.some((s) => resolveStageApproverIds(s).includes(userId));
      });
    }
    if (filter?.assignedApproverId) {
      const targetApproverId = filter.assignedApproverId;
      list = list.filter(
        (r) =>
          r.status === 'IN_APPROVAL' &&
          r.approvalStages.some((s) => {
            if (s.stageNumber !== r.currentStage || s.status !== 'PENDING') return false;
            if (!resolveStageApproverIds(s).includes(targetApproverId)) return false;
            if (
              s.approvalPolicy === 'ALL_REQUIRED' &&
              s.stageApprovals?.some((a) => a.actorId === targetApproverId)
            ) {
              return false;
            }
            return true;
          })
      );
    }
    if (filter?.status) {
      list = list.filter((r) => r.status === filter.status);
    }
    if (filter?.search?.trim()) {
      const q = filter.search.trim().toLowerCase();
      list = list.filter(
        (r) =>
          (r.changeNo ?? '').toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q) ||
          (r.purpose ?? '').toLowerCase().includes(q) ||
          (r.changingPoint ?? '').toLowerCase().includes(q) ||
          r.requesterDepartmentName.toLowerCase().includes(q) ||
          r.items.some(
            (i) =>
              i.gpsPartNumber.toLowerCase().includes(q) ||
              i.itemDescriptionSpec.toLowerCase().includes(q)
          )
      );
    }
    if (filter?.fromDate || filter?.toDate) {
      const fromMs = filter.fromDate ? filter.fromDate.getTime() : null;
      const toMs = filter.toDate ? filter.toDate.getTime() : null;
      list = list.filter((r) => {
        const rawDate = r.submittedAt ?? r.createdAt;
        if (!rawDate) return false;
        const ms = Date.parse(rawDate);
        if (Number.isNaN(ms)) return false;
        if (fromMs !== null && ms < fromMs) return false;
        if (toMs !== null && ms > toMs) return false;
        return true;
      });
    }
    const sorted = list
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((r) => this.hydrateRequest(r));
    if (filter?.offset !== undefined || filter?.limit !== undefined) {
      const start = filter.offset ?? 0;
      const end = filter.limit !== undefined ? start + filter.limit : undefined;
      return sorted.slice(start, end);
    }
    return sorted;
  }

  async getRequestById(id: string): Promise<ChangeRequestRecord | null> {
    const found = this.state.requests.find((r) => r.id === id);
    return found ? this.hydrateRequest(found) : null;
  }

  async getRequestByChangeNo(changeNo: string): Promise<ChangeRequestRecord | null> {
    const found = this.state.requests.find((r) => r.changeNo === changeNo);
    return found ? this.hydrateRequest(found) : null;
  }

  async createRequest(input: CreateRequestInput): Promise<ChangeRequestRecord> {
    const now = new Date().toISOString();
    const requestId = `req-${crypto.randomUUID().slice(0, 12)}`;
    const items: ChangePointItemRecord[] = input.items.map((item) => ({
      ...item,
      id: `item-${crypto.randomUUID().slice(0, 10)}`,
      requestId
    }));
    const approvalStages: ApprovalStageRecordDto[] = input.approvalStages.map((s) => ({
      ...s,
      id: `stg-${crypto.randomUUID().slice(0, 10)}`,
      requestId
    }));

    const created: ChangeRequestRecord = {
      id: requestId,
      changeNo: input.changeNo,
      status: input.status,
      currentStage: input.currentStage,
      requestType: input.requestType,
      locationDivision: input.locationDivision,
      line: input.line,
      operation: input.operation,
      purpose: input.purpose,
      purposeOtherDetail: input.purposeOtherDetail,
      changingPoint: input.changingPoint,
      requesterId: input.requesterId,
      requesterDeptId: input.requesterDeptId,
      requesterDepartmentName: input.requesterDepartmentName,
      requesterPicEmail: input.requesterPicEmail,
      rejectionBehavior: input.rejectionBehavior,
      submittedAt: input.submittedAt,
      finalApprovedAt: null,
      rejectedAt: null,
      createdAt: now,
      updatedAt: now,
      items,
      approvalStages
    };

    this.state.requests.push(created);
    this.flush();
    return this.hydrateRequest(created);
  }

  async updateRequest(
    id: string,
    input: UpdateRequestInput,
    options?: UpdateRequestOptions
  ): Promise<ChangeRequestRecord> {
    const existing = this.state.requests.find((r) => r.id === id);
    if (!existing) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }
    if (
      options?.expectedStatuses &&
      options.expectedStatuses.length > 0 &&
      !options.expectedStatuses.includes(existing.status)
    ) {
      throw new AppError(
        409,
        `Duplicate submission prevented: request ${existing.changeNo ?? existing.id} is already in status "${existing.status}".`,
        'DUPLICATE_SUBMISSION'
      );
    }
    const now = new Date().toISOString();
    if (input.changeNo !== undefined) existing.changeNo = input.changeNo;
    if (input.status !== undefined) existing.status = input.status;
    if (input.currentStage !== undefined) existing.currentStage = input.currentStage;
    if (input.requestType !== undefined) existing.requestType = input.requestType;
    if (input.locationDivision !== undefined) existing.locationDivision = input.locationDivision;
    if (input.line !== undefined) existing.line = input.line;
    if (input.operation !== undefined) existing.operation = input.operation;
    if (input.purpose !== undefined) existing.purpose = input.purpose;
    if (input.purposeOtherDetail !== undefined) existing.purposeOtherDetail = input.purposeOtherDetail;
    if (input.changingPoint !== undefined) existing.changingPoint = input.changingPoint;
    if (input.requesterDeptId !== undefined) existing.requesterDeptId = input.requesterDeptId;
    if (input.requesterDepartmentName !== undefined) {
      existing.requesterDepartmentName = input.requesterDepartmentName;
    }
    if (input.requesterPicEmail !== undefined) existing.requesterPicEmail = input.requesterPicEmail;
    if (input.rejectionBehavior !== undefined) existing.rejectionBehavior = input.rejectionBehavior;
    if (input.submittedAt !== undefined) existing.submittedAt = input.submittedAt;
    if (input.finalApprovedAt !== undefined) existing.finalApprovedAt = input.finalApprovedAt;
    if (input.rejectedAt !== undefined) existing.rejectedAt = input.rejectedAt;

    if (input.items !== undefined) {
      existing.items = input.items.map((item) => ({
        ...item,
        id: `item-${crypto.randomUUID().slice(0, 10)}`,
        requestId: id
      }));
    }
    if (input.approvalStages !== undefined) {
      existing.approvalStages = input.approvalStages.map((s) => ({
        ...s,
        id: `stg-${crypto.randomUUID().slice(0, 10)}`,
        requestId: id
      }));
    }
    existing.updatedAt = now;
    this.flush();
    return this.hydrateRequest(existing);
  }

  private applyStagePatch(stage: ApprovalStageRecordDto, patch: ApprovalStagePatch): void {
    if (patch.status !== undefined) stage.status = patch.status;
    if (patch.actedById !== undefined) stage.actedById = patch.actedById;
    if (patch.actedByEmployeeCode !== undefined) {
      stage.actedByEmployeeCode = patch.actedByEmployeeCode;
    }
    if (patch.actedByRole !== undefined) stage.actedByRole = patch.actedByRole;
    if (patch.decision !== undefined) stage.decision = patch.decision;
    if (patch.comments !== undefined) stage.comments = patch.comments;
    if (patch.actedAt !== undefined) stage.actedAt = patch.actedAt;
    if (patch.assignedApproverId !== undefined) stage.assignedApproverId = patch.assignedApproverId;
    if (patch.assignedApproverIds !== undefined) {
      stage.assignedApproverIds = patch.assignedApproverIds;
    }
    if (patch.approvalPolicy !== undefined) {
      stage.approvalPolicy = patch.approvalPolicy;
    }
    if (patch.stageApprovals !== undefined) stage.stageApprovals = patch.stageApprovals;
  }

  async updateRequestDetailsAtStage(
    id: string,
    expectedStage: 1 | 2,
    input: ApproverEditableRequestInput
  ): Promise<ChangeRequestRecord> {
    const existing = this.state.requests.find((r) => r.id === id);
    if (!existing) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }
    const stage2 = existing.approvalStages.find((s) => s.stageNumber === 2);
    const activeStage = existing.approvalStages.find((s) => s.stageNumber === expectedStage);
    if (
      existing.status !== 'IN_APPROVAL' ||
      existing.currentStage !== expectedStage ||
      existing.currentStage >= 3 ||
      stage2?.status === 'APPROVED' ||
      activeStage?.status !== 'PENDING'
    ) {
      throw new AppError(
        409,
        'Request details are frozen or no longer pending at this stage.',
        'REQUEST_FROZEN'
      );
    }

    if (input.requestType !== undefined) existing.requestType = input.requestType;
    if (input.locationDivision !== undefined) existing.locationDivision = input.locationDivision;
    if (input.line !== undefined) existing.line = input.line;
    if (input.operation !== undefined) existing.operation = input.operation;
    if (input.purpose !== undefined) existing.purpose = input.purpose;
    if (input.purposeOtherDetail !== undefined) existing.purposeOtherDetail = input.purposeOtherDetail;
    if (input.changingPoint !== undefined) existing.changingPoint = input.changingPoint;
    if (input.items !== undefined) {
      existing.items = input.items.map((item) => ({
        ...item,
        id: `item-${crypto.randomUUID().slice(0, 10)}`,
        requestId: id
      }));
    }
    existing.updatedAt = new Date().toISOString();
    this.flush();
    return this.hydrateRequest(existing);
  }

  async commitStageTransition(input: CommitStageTransitionInput): Promise<ChangeRequestRecord> {
    const reqIndex = this.state.requests.findIndex((r) => r.id === input.requestId);
    if (reqIndex === -1) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }
    const existing = this.state.requests[reqIndex];
    if (existing.status !== 'IN_APPROVAL' || existing.currentStage !== input.expectedStage) {
      throw new AppError(
        409,
        'Workflow state changed concurrently. Please refresh and try again.',
        'OUT_OF_ORDER_APPROVAL'
      );
    }
    const actedStage = existing.approvalStages.find((s) => s.stageNumber === input.expectedStage);
    if (!actedStage || actedStage.status !== 'PENDING') {
      throw new AppError(
        409,
        `Stage ${input.expectedStage} is not pending approval.`,
        'DUPLICATE_OR_INVALID_STAGE'
      );
    }

    const nextStage =
      input.nextStageNumber !== undefined
        ? existing.approvalStages.find((s) => s.stageNumber === input.nextStageNumber)
        : undefined;
    if (input.nextStageNumber !== undefined && input.nextStagePatch && !nextStage) {
      throw new AppError(
        500,
        `Missing approver assignment for Stage ${input.nextStageNumber}.`,
        'WORKFLOW_INTEGRITY_ERROR'
      );
    }

    const snapshotRequest = structuredClone(existing);
    const allocationKey = input.allocateChangeNo?.yearKey;
    const hadCounter =
      allocationKey !== undefined
        ? Object.prototype.hasOwnProperty.call(this.state.counters, allocationKey)
        : false;
    const previousCounterValue =
      allocationKey !== undefined ? this.state.counters[allocationKey] : undefined;

    try {
      let generatedChangeNo: string | undefined;
      if (input.allocateChangeNo && !existing.changeNo) {
        const serial = this.computeNextSerial(input.allocateChangeNo.yearKey);
        this.state.counters[input.allocateChangeNo.yearKey] = serial;
        generatedChangeNo = formatChangeNoFromPeriod(input.allocateChangeNo.mmYyyy, serial);
      }

      this.applyStagePatch(actedStage, input.actedStagePatch);

      if (nextStage && input.nextStagePatch) {
        this.applyStagePatch(nextStage, input.nextStagePatch);
      }

      if (input.skipWaitingStagesAfter !== undefined) {
        for (const s of existing.approvalStages) {
          if (s.stageNumber > input.skipWaitingStagesAfter && s.status === 'WAITING') {
            s.status = 'SKIPPED';
          }
        }
      }

      if (generatedChangeNo !== undefined) {
        existing.changeNo = generatedChangeNo;
      } else if (input.requestPatch.changeNo !== undefined) {
        existing.changeNo = input.requestPatch.changeNo;
      }
      if (input.requestPatch.status !== undefined) existing.status = input.requestPatch.status;
      if (input.requestPatch.currentStage !== undefined) {
        existing.currentStage = input.requestPatch.currentStage;
      }
      if (input.requestPatch.finalApprovedAt !== undefined) {
        existing.finalApprovedAt = input.requestPatch.finalApprovedAt;
      }
      if (input.requestPatch.rejectedAt !== undefined) {
        existing.rejectedAt = input.requestPatch.rejectedAt;
      }

      existing.updatedAt = new Date().toISOString();
      this.flush();
      return this.hydrateRequest(existing);
    } catch (err) {
      this.state.requests[reqIndex] = snapshotRequest;
      if (allocationKey !== undefined) {
        if (!hadCounter) {
          delete this.state.counters[allocationKey];
        } else {
          this.state.counters[allocationKey] = previousCounterValue!;
        }
      }
      throw err;
    }
  }

  async recordPartialStageApproval(
    input: RecordPartialStageApprovalInput
  ): Promise<ChangeRequestRecord> {
    const existing = this.state.requests.find((r) => r.id === input.requestId);
    if (!existing) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }
    if (existing.status !== 'IN_APPROVAL' || existing.currentStage !== input.expectedStage) {
      throw new AppError(
        409,
        'Workflow state changed concurrently. Please refresh and try again.',
        'OUT_OF_ORDER_APPROVAL'
      );
    }
    const actedStage = existing.approvalStages.find((s) => s.stageNumber === input.expectedStage);
    if (!actedStage || actedStage.status !== 'PENDING') {
      throw new AppError(
        409,
        `Stage ${input.expectedStage} is not pending approval.`,
        'DUPLICATE_OR_INVALID_STAGE'
      );
    }
    const existingApprovals = actedStage.stageApprovals ?? [];
    if (existingApprovals.some((a) => a.actorId === input.decision.actorId)) {
      throw new AppError(
        409,
        `Duplicate approval prevented: ${input.decision.actorName} has already approved Stage ${input.expectedStage}.`,
        'DUPLICATE_APPROVAL'
      );
    }

    actedStage.status = 'PENDING';
    actedStage.stageApprovals = [...existingApprovals, input.decision];

    if (input.nextStageNumber !== undefined && input.nextStagePatch) {
      const nextStage = existing.approvalStages.find((s) => s.stageNumber === input.nextStageNumber);
      if (nextStage) {
        this.applyStagePatch(nextStage, input.nextStagePatch);
      }
    }

    existing.updatedAt = new Date().toISOString();
    this.flush();
    return this.hydrateRequest(existing);
  }

  async updateApprovalStage(
    requestId: string,
    stageNumber: number,
    patch: ApprovalStagePatch
  ): Promise<ApprovalStageRecordDto> {
    const req = this.state.requests.find((r) => r.id === requestId);
    if (!req) throw new Error(`Request not found: ${requestId}`);
    const stage = req.approvalStages.find((s) => s.stageNumber === stageNumber);
    if (!stage) throw new Error(`Stage ${stageNumber} not found for request ${requestId}`);

    this.applyStagePatch(stage, patch);

    req.updatedAt = new Date().toISOString();
    this.flush();
    return this.hydrateRequest(req).approvalStages.find((s) => s.stageNumber === stageNumber)!;
  }

  async listNotifications(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
    limit?: number;
  }): Promise<NotificationLogRecord[]> {
    let list = this.state.notifications.slice();
    if (filter?.requestId) {
      list = list.filter((n) => n.requestId === filter.requestId);
    }
    if (filter?.recipientEmail) {
      list = list.filter((n) => n.recipientEmail === filter.recipientEmail);
    }
    if (filter?.eventType) {
      list = list.filter((n) => n.eventType === filter.eventType);
    }
    const sorted = list.slice().reverse().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return structuredClone(filter?.limit !== undefined ? sorted.slice(0, filter.limit) : sorted);
  }

  async createNotification(
    input: Omit<NotificationLogRecord, 'id' | 'createdAt'>
  ): Promise<NotificationLogRecord> {
    const record: NotificationLogRecord = {
      ...input,
      id: `notif-${crypto.randomUUID().slice(0, 10)}`,
      createdAt: new Date().toISOString()
    };
    this.state.notifications.push(record);
    this.flush();
    return structuredClone(record);
  }

  async listAuditEvents(filter?: { requestId?: string; limit?: number }): Promise<AuditEventRecord[]> {
    let list = this.state.auditEvents.slice();
    if (filter?.requestId) {
      list = list.filter((a) => a.requestId === filter.requestId);
    }
    const sorted = list.slice().reverse().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return structuredClone(filter?.limit !== undefined ? sorted.slice(0, filter.limit) : sorted);
  }

  async createAuditEvent(
    input: Omit<AuditEventRecord, 'id' | 'createdAt'>
  ): Promise<AuditEventRecord> {
    const record: AuditEventRecord = {
      ...input,
      id: `audit-${crypto.randomUUID().slice(0, 10)}`,
      createdAt: new Date().toISOString()
    };
    this.state.auditEvents.push(record);
    this.flush();
    return structuredClone(record);
  }
}
