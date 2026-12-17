import { PrismaClient } from '@prisma/client';
import {
  ApprovalMappingRecord,
  ApprovalPolicy,
  ApprovalStageRecordDto,
  AuditEventRecord,
  AuthCredentialRecord,
  AuthSessionRecord,
  ChangeRequestRecord,
  DepartmentRecord,
  MockPartRecord,
  NotificationLogRecord,
  PasswordResetTokenRecord,
  RejectionBehavior,
  RequestStatus,
  StageStatus,
  SystemRole,
  UserRecord,
  UserWithDepartment
} from '../types/domain';
import {
  CreateRequestInput,
  IDataRepository,
  RequestListFilter,
  UpdateRequestInput
} from './types';

function mapRequest(raw: any): ChangeRequestRecord {
  return {
    id: raw.id,
    changeNo: raw.changeNo,
    status: raw.status as RequestStatus,
    currentStage: raw.currentStage,
    requestType: raw.requestType,
    locationDivision: raw.locationDivision,
    line: raw.line,
    operation: raw.operation,
    purpose: raw.purpose,
    purposeOtherDetail: raw.purposeOtherDetail,
    changingPoint: raw.changingPoint,
    requesterId: raw.requesterId,
    requesterName: raw.requester?.displayName,
    requesterDeptId: raw.requesterDeptId,
    requesterDepartmentName: raw.requesterDepartmentName,
    requesterPicEmail: raw.requesterPicEmail,
    rejectionBehavior: (raw.rejectionBehavior ?? 'stop') as RejectionBehavior,
    submittedAt: raw.submittedAt ? raw.submittedAt.toISOString() : null,
    finalApprovedAt: raw.finalApprovedAt ? raw.finalApprovedAt.toISOString() : null,
    rejectedAt: raw.rejectedAt ? raw.rejectedAt.toISOString() : null,
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
    items: (raw.items ?? [])
      .slice()
      .sort((a: any, b: any) => a.slNo - b.slNo)
      .map((i: any) => ({
        id: i.id,
        requestId: i.requestId,
        slNo: i.slNo,
        gpsPartNumber: i.gpsPartNumber,
        itemDescriptionSpec: i.itemDescriptionSpec,
        presentValue: i.presentValue,
        proposedValue: i.proposedValue,
        remarks: i.remarks
      })),
    approvalStages: (raw.approvalStages ?? [])
      .slice()
      .sort((a: any, b: any) => a.stageNumber - b.stageNumber)
      .map((s: any) => ({
        id: s.id,
        requestId: s.requestId,
        stageNumber: s.stageNumber,
        stageName: s.stageName,
        expectedRoleLabel: s.expectedRoleLabel,
        assignedApproverId: s.assignedApproverId,
        assignedApproverName: s.assignedApprover?.displayName ?? null,
        assignedApproverEmail: s.assignedApprover?.email ?? null,
        status: s.status as StageStatus,
        actedById: s.actedById,
        actedByName: s.actedBy?.displayName ?? null,
        decision: s.decision,
        comments: s.comments,
        actedAt: s.actedAt ? s.actedAt.toISOString() : null
      }))
  };
}

const REQUEST_INCLUDE = {
  requester: true,
  items: true,
  approvalStages: {
    include: {
      assignedApprover: true,
      actedBy: true
    }
  }
};

export class PrismaRepository implements IDataRepository {
  readonly kind = 'prisma' as const;

  constructor(private readonly prisma: PrismaClient) {}

  async listDepartments(): Promise<DepartmentRecord[]> {
    return this.prisma.department.findMany({ orderBy: { code: 'asc' } });
  }

  async getDepartmentById(id: string): Promise<DepartmentRecord | null> {
    return this.prisma.department.findUnique({ where: { id } });
  }

  async listUsers(): Promise<UserWithDepartment[]> {
    const users = await this.prisma.user.findMany({
      include: { department: true },
      orderBy: { employeeCode: 'asc' }
    });
    return users.map((u) => ({
      ...u,
      systemRole: u.systemRole as SystemRole
    }));
  }

  async getUserById(id: string): Promise<UserWithDepartment | null> {
    const u = await this.prisma.user.findUnique({
      where: { id },
      include: { department: true }
    });
    if (!u) return null;
    return { ...u, systemRole: u.systemRole as SystemRole };
  }

  async getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null> {
    const u = await this.prisma.user.findFirst({
      where: { employeeCode: { equals: employeeCode.trim(), mode: 'insensitive' } },
      include: { department: true }
    });
    if (!u) return null;
    return { ...u, systemRole: u.systemRole as SystemRole };
  }

  // Note: Production Prisma deployments use IT-approved SSO/IdP rather than local mock credentials.
  private readonly devCredentialStore = new Map<string, AuthCredentialRecord>();
  private readonly devSessionStore = new Map<string, AuthSessionRecord>();
  private readonly devResetStore = new Map<string, PasswordResetTokenRecord>();

  async getAuthCredentialByUserId(userId: string): Promise<AuthCredentialRecord | null> {
    return this.devCredentialStore.get(userId) ?? null;
  }

  async getAuthCredentialByEmployeeCode(employeeCode: string): Promise<AuthCredentialRecord | null> {
    const upper = employeeCode.trim().toUpperCase();
    for (const cred of this.devCredentialStore.values()) {
      if (cred.employeeCode.toUpperCase() === upper) return cred;
    }
    return null;
  }

  async upsertAuthCredential(input: AuthCredentialRecord): Promise<AuthCredentialRecord> {
    this.devCredentialStore.set(input.userId, input);
    return input;
  }

  async createAuthSession(session: AuthSessionRecord): Promise<AuthSessionRecord> {
    this.devSessionStore.set(session.tokenHash, session);
    return session;
  }

  async getAuthSessionByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null> {
    const s = this.devSessionStore.get(tokenHash);
    if (!s || s.expiresAt <= new Date().toISOString()) return null;
    return s;
  }

  async deleteAuthSessionByTokenHash(tokenHash: string): Promise<void> {
    this.devSessionStore.delete(tokenHash);
  }

  async deleteAuthSessionsForUser(userId: string, purpose?: 'SESSION' | 'ACTIVATION'): Promise<void> {
    for (const [key, val] of this.devSessionStore.entries()) {
      if (val.userId === userId && (!purpose || val.purpose === purpose)) {
        this.devSessionStore.delete(key);
      }
    }
  }

  async createPasswordResetToken(token: PasswordResetTokenRecord): Promise<PasswordResetTokenRecord> {
    this.devResetStore.set(token.id, token);
    return token;
  }

  async findValidPasswordResetToken(
    userId: string,
    tokenHash: string
  ): Promise<PasswordResetTokenRecord | null> {
    const nowIso = new Date().toISOString();
    for (const t of this.devResetStore.values()) {
      if (t.userId === userId && t.tokenHash === tokenHash && !t.usedAt && t.expiresAt > nowIso) {
        return t;
      }
    }
    return null;
  }

  async markPasswordResetTokenUsed(id: string): Promise<void> {
    const t = this.devResetStore.get(id);
    if (t) t.usedAt = new Date().toISOString();
  }

  async createMockUser(input: Omit<UserRecord, 'id'>): Promise<UserWithDepartment> {
    const u = await this.prisma.user.create({
      data: input,
      include: { department: true }
    });
    return { ...u, systemRole: u.systemRole as SystemRole };
  }

  async listApprovalMappings(): Promise<ApprovalMappingRecord[]> {
    const rows = await this.prisma.approvalMapping.findMany();
    return rows.map((m) => ({ ...m, updatedAt: m.updatedAt.toISOString() }));
  }

  async getApprovalMappingByDepartmentId(departmentId: string): Promise<ApprovalMappingRecord | null> {
    const m = await this.prisma.approvalMapping.findUnique({ where: { departmentId } });
    return m ? { ...m, updatedAt: m.updatedAt.toISOString() } : null;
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
    const data = {
      deptManagerId: mapping.deptManagerId,
      deptHodId: mapping.deptHodId,
      gpsTlGlId: mapping.gpsTlGlIds?.[0] ?? mapping.gpsTlGlId,
      gpsDmId: mapping.gpsDmId,
      gpsHodId: mapping.gpsHodIds?.[0] ?? mapping.gpsHodId
    };
    const m = await this.prisma.approvalMapping.upsert({
      where: { departmentId },
      update: data,
      create: { departmentId, ...data }
    });
    return { ...m, updatedAt: m.updatedAt.toISOString() };
  }

  async listMockParts(search?: string): Promise<MockPartRecord[]> {
    const q = search?.trim();
    return this.prisma.mockPart.findMany({
      where: {
        isActive: true,
        ...(q
          ? {
              OR: [
                { gpsPartNumber: { contains: q, mode: 'insensitive' } },
                { descriptionSpec: { contains: q, mode: 'insensitive' } },
                { category: { contains: q, mode: 'insensitive' } }
              ]
            }
          : {})
      },
      orderBy: { gpsPartNumber: 'asc' }
    });
  }

  async getMockPartByNumber(gpsPartNumber: string): Promise<MockPartRecord | null> {
    return this.prisma.mockPart.findFirst({
      where: { gpsPartNumber: { equals: gpsPartNumber.trim(), mode: 'insensitive' } }
    });
  }

  async upsertMockPart(part: Omit<MockPartRecord, 'id'>): Promise<MockPartRecord> {
    return this.prisma.mockPart.upsert({
      where: { gpsPartNumber: part.gpsPartNumber },
      update: {
        descriptionSpec: part.descriptionSpec,
        category: part.category,
        defaultUnit: part.defaultUnit,
        isActive: part.isActive
      },
      create: part
    });
  }

  private extractMaxSerial(periodMmYy: string, changeNos: (string | null)[]): number {
    const pattern = new RegExp(`^GPS${periodMmYy}(\\d+)$`);
    let maxExisting = 0;
    for (const cn of changeNos) {
      if (!cn) continue;
      const match = pattern.exec(cn);
      if (match) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isInteger(parsed) && parsed > maxExisting) {
          maxExisting = parsed;
        }
      }
    }
    return maxExisting;
  }

  async nextChangeNoSerial(periodMmYy: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const [counterRow, existingRequests] = await Promise.all([
        tx.changeNoCounter.findUnique({ where: { periodMmYy } }),
        tx.changeRequest.findMany({
          where: { changeNo: { startsWith: `GPS${periodMmYy}` } },
          select: { changeNo: true }
        })
      ]);
      const maxExisting = this.extractMaxSerial(
        periodMmYy,
        existingRequests.map((r) => r.changeNo)
      );
      const next = Math.max(counterRow?.lastSerial ?? 0, maxExisting) + 1;
      await tx.changeNoCounter.upsert({
        where: { periodMmYy },
        update: { lastSerial: next },
        create: { periodMmYy, lastSerial: next }
      });
      return next;
    });
  }

  async peekChangeNoSerial(periodMmYy: string): Promise<number> {
    const [row, existingRequests] = await Promise.all([
      this.prisma.changeNoCounter.findUnique({ where: { periodMmYy } }),
      this.prisma.changeRequest.findMany({
        where: { changeNo: { startsWith: `GPS${periodMmYy}` } },
        select: { changeNo: true }
      })
    ]);
    const maxExisting = this.extractMaxSerial(
      periodMmYy,
      existingRequests.map((r) => r.changeNo)
    );
    return Math.max(row?.lastSerial ?? 0, maxExisting) + 1;
  }

  async listRequests(filter?: RequestListFilter): Promise<ChangeRequestRecord[]> {
    const where: any = {};
    if (filter?.requesterId) where.requesterId = filter.requesterId;
    if (filter?.requesterDeptId) where.requesterDeptId = filter.requesterDeptId;
    if (filter?.status) where.status = filter.status;
    if (filter?.assignedApproverId) {
      where.status = 'IN_APPROVAL';
      where.approvalStages = {
        some: {
          status: 'PENDING',
          assignedApproverId: filter.assignedApproverId
        }
      };
    }
    if (filter?.search?.trim()) {
      const q = filter.search.trim();
      where.OR = [
        { changeNo: { contains: q, mode: 'insensitive' } },
        { purpose: { contains: q, mode: 'insensitive' } },
        { changingPoint: { contains: q, mode: 'insensitive' } },
        { requesterDepartmentName: { contains: q, mode: 'insensitive' } },
        {
          items: {
            some: {
              OR: [
                { gpsPartNumber: { contains: q, mode: 'insensitive' } },
                { itemDescriptionSpec: { contains: q, mode: 'insensitive' } }
              ]
            }
          }
        }
      ];
    }

    const rows = await this.prisma.changeRequest.findMany({
      where,
      include: REQUEST_INCLUDE,
      orderBy: { updatedAt: 'desc' }
    });

    const mapped = rows.map(mapRequest);
    if (filter?.assignedApproverId) {
      return mapped.filter((r) =>
        r.approvalStages.some(
          (s) =>
            s.stageNumber === r.currentStage &&
            s.status === 'PENDING' &&
            s.assignedApproverId === filter.assignedApproverId
        )
      );
    }
    return mapped;
  }

  async getRequestById(id: string): Promise<ChangeRequestRecord | null> {
    const row = await this.prisma.changeRequest.findUnique({
      where: { id },
      include: REQUEST_INCLUDE
    });
    return row ? mapRequest(row) : null;
  }

  async getRequestByChangeNo(changeNo: string): Promise<ChangeRequestRecord | null> {
    const row = await this.prisma.changeRequest.findUnique({
      where: { changeNo },
      include: REQUEST_INCLUDE
    });
    return row ? mapRequest(row) : null;
  }

  async createRequest(input: CreateRequestInput): Promise<ChangeRequestRecord> {
    const row = await this.prisma.changeRequest.create({
      data: {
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
        submittedAt: input.submittedAt ? new Date(input.submittedAt) : null,
        items: {
          create: input.items
        },
        approvalStages: {
          create: input.approvalStages.map((s) => ({
            ...s,
            actedAt: s.actedAt ? new Date(s.actedAt) : null
          }))
        }
      },
      include: REQUEST_INCLUDE
    });
    return mapRequest(row);
  }

  async updateRequest(id: string, input: UpdateRequestInput): Promise<ChangeRequestRecord> {
    return this.prisma.$transaction(async (tx) => {
      if (input.items) {
        await tx.changePointItem.deleteMany({ where: { requestId: id } });
      }
      if (input.approvalStages) {
        await tx.approvalStageRecord.deleteMany({ where: { requestId: id } });
      }
      const row = await tx.changeRequest.update({
        where: { id },
        data: {
          ...(input.changeNo !== undefined ? { changeNo: input.changeNo } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.currentStage !== undefined ? { currentStage: input.currentStage } : {}),
          ...(input.requestType !== undefined ? { requestType: input.requestType } : {}),
          ...(input.locationDivision !== undefined ? { locationDivision: input.locationDivision } : {}),
          ...(input.line !== undefined ? { line: input.line } : {}),
          ...(input.operation !== undefined ? { operation: input.operation } : {}),
          ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
          ...(input.purposeOtherDetail !== undefined
            ? { purposeOtherDetail: input.purposeOtherDetail }
            : {}),
          ...(input.changingPoint !== undefined ? { changingPoint: input.changingPoint } : {}),
          ...(input.requesterDeptId !== undefined ? { requesterDeptId: input.requesterDeptId } : {}),
          ...(input.requesterDepartmentName !== undefined
            ? { requesterDepartmentName: input.requesterDepartmentName }
            : {}),
          ...(input.requesterPicEmail !== undefined
            ? { requesterPicEmail: input.requesterPicEmail }
            : {}),
          ...(input.rejectionBehavior !== undefined
            ? { rejectionBehavior: input.rejectionBehavior }
            : {}),
          ...(input.submittedAt !== undefined
            ? { submittedAt: input.submittedAt ? new Date(input.submittedAt) : null }
            : {}),
          ...(input.finalApprovedAt !== undefined
            ? { finalApprovedAt: input.finalApprovedAt ? new Date(input.finalApprovedAt) : null }
            : {}),
          ...(input.rejectedAt !== undefined
            ? { rejectedAt: input.rejectedAt ? new Date(input.rejectedAt) : null }
            : {}),
          ...(input.items ? { items: { create: input.items } } : {}),
          ...(input.approvalStages
            ? {
                approvalStages: {
                  create: input.approvalStages.map((s) => ({
                    ...s,
                    actedAt: s.actedAt ? new Date(s.actedAt) : null
                  }))
                }
              }
            : {})
        },
        include: REQUEST_INCLUDE
      });
      return mapRequest(row);
    });
  }

  async updateApprovalStage(
    requestId: string,
    stageNumber: number,
    patch: Partial<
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
        | 'stageApprovals'
      >
    >
  ): Promise<ApprovalStageRecordDto> {
    const s = await this.prisma.approvalStageRecord.update({
      where: {
        requestId_stageNumber: { requestId, stageNumber }
      },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.actedById !== undefined ? { actedById: patch.actedById } : {}),
        ...(patch.decision !== undefined ? { decision: patch.decision } : {}),
        ...(patch.comments !== undefined ? { comments: patch.comments } : {}),
        ...(patch.assignedApproverId !== undefined
          ? { assignedApproverId: patch.assignedApproverId }
          : {}),
        ...(patch.actedAt !== undefined
          ? { actedAt: patch.actedAt ? new Date(patch.actedAt) : null }
          : {})
      },
      include: { assignedApprover: true, actedBy: true }
    });
    return {
      id: s.id,
      requestId: s.requestId,
      stageNumber: s.stageNumber,
      stageName: s.stageName,
      expectedRoleLabel: s.expectedRoleLabel,
      assignedApproverId: s.assignedApproverId,
      assignedApproverName: s.assignedApprover?.displayName ?? null,
      assignedApproverEmail: s.assignedApprover?.email ?? null,
      status: s.status as StageStatus,
      actedById: s.actedById,
      actedByName: s.actedBy?.displayName ?? null,
      decision: s.decision,
      comments: s.comments,
      actedAt: s.actedAt ? s.actedAt.toISOString() : null
    };
  }

  async listNotifications(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
  }): Promise<NotificationLogRecord[]> {
    const rows = await this.prisma.notificationLog.findMany({
      where: {
        ...(filter?.requestId ? { requestId: filter.requestId } : {}),
        ...(filter?.recipientEmail ? { recipientEmail: filter.recipientEmail } : {}),
        ...(filter?.eventType ? { eventType: filter.eventType } : {})
      },
      orderBy: { createdAt: 'desc' }
    });
    return rows.map((n) => ({
      ...n,
      eventType: n.eventType as NotificationLogRecord['eventType'],
      createdAt: n.createdAt.toISOString()
    }));
  }

  async createNotification(
    input: Omit<NotificationLogRecord, 'id' | 'createdAt'>
  ): Promise<NotificationLogRecord> {
    const n = await this.prisma.notificationLog.create({ data: input });
    return {
      ...n,
      eventType: n.eventType as NotificationLogRecord['eventType'],
      createdAt: n.createdAt.toISOString()
    };
  }

  async listAuditEvents(filter?: { requestId?: string }): Promise<AuditEventRecord[]> {
    const rows = await this.prisma.auditEvent.findMany({
      where: filter?.requestId ? { requestId: filter.requestId } : undefined,
      orderBy: { createdAt: 'desc' }
    });
    return rows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() }));
  }

  async createAuditEvent(
    input: Omit<AuditEventRecord, 'id' | 'createdAt'>
  ): Promise<AuditEventRecord> {
    const a = await this.prisma.auditEvent.create({ data: input });
    return { ...a, createdAt: a.createdAt.toISOString() };
  }
}
