import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { formatChangeNoFromPeriod } from '../services/changeNoService';
import { formatDesignationDisplay } from '../services/designationHierarchy';
import { UNACTIVATED_PASSWORD_HASH } from '../utils/passwordHash';
import {
  ApprovalMappingRecord,
  ApprovalPolicy,
  ApprovalStageRecordDto,
  AssignedApproverSummary,
  AuditEventRecord,
  AuthCredentialRecord,
  AuthRateLimitResult,
  AuthSessionRecord,
  ChangeRequestRecord,
  cleanDropdownOptionLabel,
  DEFAULT_DROPDOWN_OPTIONS,
  DepartmentRecord,
  DropdownOptionRecord,
  MANAGED_DROPDOWN_FIELDS,
  ManagedDropdownFieldKey,
  normalizeDropdownOptionValue,
  NotificationLogRecord,
  PasswordResetTokenRecord,
  RejectionBehavior,
  RequestStatus,
  resolveStageApproverIds,
  StageApprovalDecision,
  StageStatus,
  SystemRole,
  UserRecord,
  UserWithDepartment,
  VerificationCodePurpose
} from '../types/domain';
import { AppError } from '../utils/errors';
import {
  ApprovalStagePatch,
  ApproverEditableRequestInput,
  AuthRecordPruneResult,
  CommitStageTransitionInput,
  CreateRequestInput,
  DashboardSummaryDataInput,
  DashboardSummaryDataResult,
  IDataRepository,
  RecordPartialStageApprovalInput,
  RequestListFilter,
  UpdateRequestInput,
  UpdateRequestOptions
} from './types';

function mapApprovalMapping(m: any): ApprovalMappingRecord {
  const gpsTlGlIds = Array.from(
    new Set(
      ((Array.isArray(m.gpsTlGlIds) && m.gpsTlGlIds.length > 0 ? m.gpsTlGlIds : [m.gpsTlGlId]) as string[])
        .map((id) => id.trim())
        .filter(Boolean)
    )
  );
  const gpsHodIds = Array.from(
    new Set(
      ((Array.isArray(m.gpsHodIds) && m.gpsHodIds.length > 0 ? m.gpsHodIds : [m.gpsHodId]) as string[])
        .map((id) => id.trim())
        .filter(Boolean)
    )
  );
  return {
    id: m.id,
    departmentId: m.departmentId,
    deptManagerId: m.deptManagerId,
    deptHodId: m.deptHodId,
    gpsTlGlId: gpsTlGlIds[0] ?? m.gpsTlGlId,
    gpsTlGlIds,
    gpsDmId: m.gpsDmId,
    gpsHodId: gpsHodIds[0] ?? m.gpsHodId,
    gpsHodIds,
    stage3ApprovalPolicy: (m.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY) as ApprovalPolicy,
    stage5ApprovalPolicy: (m.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY) as ApprovalPolicy,
    updatedAt: m.updatedAt.toISOString()
  };
}

function mapStage(
  s: any,
  approverDirectory: Map<string, AssignedApproverSummary>
): ApprovalStageRecordDto {
  const eligibleIds = resolveStageApproverIds({
    assignedApproverId: s.assignedApproverId,
    assignedApproverIds: Array.isArray(s.assignedApproverIds) ? s.assignedApproverIds : undefined
  });
  const assignedApprovers: AssignedApproverSummary[] = eligibleIds
    .map((id) => approverDirectory.get(id))
    .filter((u): u is AssignedApproverSummary => Boolean(u));
  const primary = assignedApprovers[0];

  return {
    id: s.id,
    requestId: s.requestId,
    stageNumber: s.stageNumber,
    stageName: s.stageName,
    expectedRoleLabel: s.expectedRoleLabel,
    assignedApproverId: primary?.id ?? s.assignedApproverId ?? null,
    assignedApproverIds: eligibleIds,
    assignedApprovers,
    assignedApproverName: primary?.displayName ?? s.assignedApprover?.displayName ?? null,
    assignedApproverEmail: primary?.email ?? s.assignedApprover?.email ?? null,
    approvalPolicy: (s.approvalPolicy ?? undefined) as ApprovalPolicy | undefined,
    stageApprovals: Array.isArray(s.stageApprovals)
      ? (s.stageApprovals as StageApprovalDecision[])
      : undefined,
    status: s.status as StageStatus,
    actedById: s.actedById,
    actedByName: s.actedBy?.displayName ?? null,
    actedByEmployeeCode: s.actedByEmployeeCode ?? s.actedBy?.employeeCode ?? null,
    actedByRole: s.actedByRole ?? s.actedBy?.roleTitle ?? null,
    decision: s.decision,
    comments: s.comments,
    actedAt: s.actedAt ? s.actedAt.toISOString() : null
  };
}

function mapRequest(
  raw: any,
  approverDirectory: Map<string, AssignedApproverSummary> = new Map()
): ChangeRequestRecord {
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
    requesterEmployeeCode: raw.requester?.employeeCode,
    requesterRoleTitle: raw.requester?.roleTitle,
    requesterRoleTitleDisplay: raw.requester?.roleTitle
      ? formatDesignationDisplay(raw.requester.roleTitle)
      : undefined,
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
      .map((s: any) => mapStage(s, approverDirectory))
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

  async listUsersByIds(ids: string[]): Promise<UserWithDepartment[]> {
    const uniqueIds = Array.from(new Set(ids.map((s) => s.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return [];
    const users = await this.prisma.user.findMany({
      where: { id: { in: uniqueIds } },
      include: { department: true }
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
    const clean = employeeCode.trim();
    let u = await this.prisma.user.findFirst({
      where: { employeeCode: { equals: clean, mode: 'insensitive' } },
      include: { department: true }
    });
    if (!u && /^\d+$/.test(clean) && typeof this.prisma.user.findMany === 'function') {
      const stripZeros = (v: string) => v.replace(/^0+/, '') || '0';
      const targetNumeric = stripZeros(clean);
      const candidates = await this.prisma.user.findMany({
        where: { employeeCode: { endsWith: targetNumeric } },
        include: { department: true }
      });
      const matches = candidates.filter(
        (cand) => /^\d+$/.test(cand.employeeCode.trim()) && stripZeros(cand.employeeCode.trim()) === targetNumeric
      );
      if (matches.length === 1) {
        u = matches[0];
      }
    }
    if (!u) return null;
    return { ...u, systemRole: u.systemRole as SystemRole };
  }

  private async loadApproverDirectory(rawRequests: any[]): Promise<Map<string, AssignedApproverSummary>> {
    const ids = new Set<string>();
    for (const req of rawRequests) {
      for (const s of req?.approvalStages ?? []) {
        if (s.assignedApproverId) ids.add(s.assignedApproverId);
        if (Array.isArray(s.assignedApproverIds)) {
          for (const id of s.assignedApproverIds) {
            if (id) ids.add(id);
          }
        }
      }
    }
    const directory = new Map<string, AssignedApproverSummary>();
    if (ids.size === 0) return directory;
    const users = await this.prisma.user.findMany({
      where: { id: { in: Array.from(ids) } },
      select: {
        id: true,
        employeeCode: true,
        displayName: true,
        email: true,
        roleTitle: true,
        department: {
          select: {
            name: true,
            code: true
          }
        }
      }
    });
    for (const u of users) {
      directory.set(u.id, {
        id: u.id,
        employeeCode: u.employeeCode,
        displayName: u.displayName,
        email: u.email,
        roleTitle: u.roleTitle,
        roleTitleDisplay: formatDesignationDisplay(u.roleTitle),
        departmentName: u.department?.name || u.department?.code || undefined
      });
    }
    return directory;
  }

  async getAuthCredentialByUserId(userId: string): Promise<AuthCredentialRecord | null> {
    const c = await this.prisma.authCredential.findUnique({ where: { userId } });
    if (!c) return null;
    return {
      userId: c.userId,
      employeeCode: c.employeeCode,
      passwordHash: c.passwordHash,
      isActivated: c.isActivated,
      activatedAt: c.activatedAt ? c.activatedAt.toISOString() : null,
      updatedAt: c.updatedAt.toISOString()
    };
  }

  async getAuthCredentialByEmployeeCode(employeeCode: string): Promise<AuthCredentialRecord | null> {
    const c = await this.prisma.authCredential.findFirst({
      where: { employeeCode: { equals: employeeCode.trim(), mode: 'insensitive' } }
    });
    if (!c) return null;
    return {
      userId: c.userId,
      employeeCode: c.employeeCode,
      passwordHash: c.passwordHash,
      isActivated: c.isActivated,
      activatedAt: c.activatedAt ? c.activatedAt.toISOString() : null,
      updatedAt: c.updatedAt.toISOString()
    };
  }

  async upsertAuthCredential(input: AuthCredentialRecord): Promise<AuthCredentialRecord> {
    const c = await this.prisma.authCredential.upsert({
      where: { userId: input.userId },
      update: {
        employeeCode: input.employeeCode,
        passwordHash: input.passwordHash,
        isActivated: input.isActivated,
        activatedAt: input.activatedAt ? new Date(input.activatedAt) : null
      },
      create: {
        userId: input.userId,
        employeeCode: input.employeeCode,
        passwordHash: input.passwordHash,
        isActivated: input.isActivated,
        activatedAt: input.activatedAt ? new Date(input.activatedAt) : null
      }
    });
    return {
      userId: c.userId,
      employeeCode: c.employeeCode,
      passwordHash: c.passwordHash,
      isActivated: c.isActivated,
      activatedAt: c.activatedAt ? c.activatedAt.toISOString() : null,
      updatedAt: c.updatedAt.toISOString()
    };
  }

  async createAuthSession(session: AuthSessionRecord): Promise<AuthSessionRecord> {
    const s = await this.prisma.authSession.create({
      data: {
        tokenHash: session.tokenHash,
        userId: session.userId,
        authMode: session.authMode,
        purpose: session.purpose,
        expiresAt: new Date(session.expiresAt),
        createdAt: session.createdAt ? new Date(session.createdAt) : new Date()
      }
    });
    return {
      tokenHash: s.tokenHash,
      userId: s.userId,
      authMode: s.authMode as AuthSessionRecord['authMode'],
      purpose: s.purpose as AuthSessionRecord['purpose'],
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString()
    };
  }

  async getAuthSessionByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null> {
    const s = await this.prisma.authSession.findFirst({
      where: {
        tokenHash,
        expiresAt: { gt: new Date() }
      }
    });
    if (!s) return null;
    return {
      tokenHash: s.tokenHash,
      userId: s.userId,
      authMode: s.authMode as AuthSessionRecord['authMode'],
      purpose: s.purpose as AuthSessionRecord['purpose'],
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString()
    };
  }

  async getAuthSessionContextByTokenHash(tokenHash: string): Promise<{
    session: AuthSessionRecord;
    user: UserWithDepartment;
    isActivated: boolean;
  } | null> {
    const s = await this.prisma.authSession.findFirst({
      where: {
        tokenHash,
        purpose: 'SESSION',
        expiresAt: { gt: new Date() }
      },
      include: {
        user: {
          include: {
            department: true,
            authCredential: {
              select: { isActivated: true }
            }
          }
        }
      }
    });
    if (!s || !s.user) return null;
    const { authCredential, ...userFields } = s.user;
    return {
      session: {
        tokenHash: s.tokenHash,
        userId: s.userId,
        authMode: s.authMode as AuthSessionRecord['authMode'],
        purpose: s.purpose as AuthSessionRecord['purpose'],
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString()
      },
      user: {
        ...userFields,
        systemRole: userFields.systemRole as SystemRole
      },
      isActivated: Boolean(authCredential?.isActivated)
    };
  }

  async deleteAuthSessionByTokenHash(tokenHash: string): Promise<void> {
    await this.prisma.authSession.deleteMany({ where: { tokenHash } });
  }

  async deleteAuthSessionsForUser(userId: string, purpose?: 'SESSION'): Promise<void> {
    await this.prisma.authSession.deleteMany({
      where: {
        userId,
        ...(purpose ? { purpose } : {})
      }
    });
  }

  async createPasswordResetToken(token: PasswordResetTokenRecord): Promise<PasswordResetTokenRecord> {
    const t = await this.prisma.passwordResetToken.create({
      data: {
        id: token.id,
        userId: token.userId,
        employeeCode: token.employeeCode,
        purpose: token.purpose,
        tokenHash: token.tokenHash,
        failedAttempts: token.failedAttempts ?? 0,
        expiresAt: new Date(token.expiresAt),
        usedAt: token.usedAt ? new Date(token.usedAt) : null,
        createdAt: token.createdAt ? new Date(token.createdAt) : new Date()
      }
    });
    return {
      id: t.id,
      userId: t.userId,
      employeeCode: t.employeeCode,
      purpose: t.purpose as VerificationCodePurpose,
      tokenHash: t.tokenHash,
      failedAttempts: t.failedAttempts,
      expiresAt: t.expiresAt.toISOString(),
      usedAt: t.usedAt ? t.usedAt.toISOString() : null,
      createdAt: t.createdAt.toISOString()
    };
  }

  async invalidateActiveVerificationTokens(
    userId: string,
    purpose: VerificationCodePurpose
  ): Promise<void> {
    await this.prisma.passwordResetToken.updateMany({
      where: {
        userId,
        purpose,
        usedAt: null
      },
      data: { usedAt: new Date() }
    });
  }

  async findLatestActiveVerificationToken(
    userId: string,
    purpose: VerificationCodePurpose
  ): Promise<PasswordResetTokenRecord | null> {
    const t = await this.prisma.passwordResetToken.findFirst({
      where: {
        userId,
        purpose,
        usedAt: null,
        expiresAt: { gt: new Date() }
      },
      orderBy: { createdAt: 'desc' }
    });
    if (!t) return null;
    return {
      id: t.id,
      userId: t.userId,
      employeeCode: t.employeeCode,
      purpose: t.purpose as VerificationCodePurpose,
      tokenHash: t.tokenHash,
      failedAttempts: t.failedAttempts,
      expiresAt: t.expiresAt.toISOString(),
      usedAt: t.usedAt ? t.usedAt.toISOString() : null,
      createdAt: t.createdAt.toISOString()
    };
  }

  async incrementVerificationFailedAttempts(
    id: string,
    maxAttempts: number
  ): Promise<{ failedAttempts: number; invalidated: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.passwordResetToken.update({
        where: { id },
        data: { failedAttempts: { increment: 1 } }
      });
      if (updated.failedAttempts >= maxAttempts && !updated.usedAt) {
        await tx.passwordResetToken.updateMany({
          where: { id, usedAt: null },
          data: { usedAt: new Date() }
        });
        return { failedAttempts: updated.failedAttempts, invalidated: true };
      }
      return {
        failedAttempts: updated.failedAttempts,
        invalidated: Boolean(updated.usedAt)
      };
    });
  }

  async consumeVerificationTokenIfValid(id: string): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.passwordResetToken.updateMany({
      where: {
        id,
        usedAt: null,
        expiresAt: { gt: now }
      },
      data: { usedAt: now }
    });
    return result.count === 1;
  }

  async findValidPasswordResetToken(
    userId: string,
    tokenHash: string
  ): Promise<PasswordResetTokenRecord | null> {
    const t = await this.prisma.passwordResetToken.findFirst({
      where: {
        userId,
        tokenHash,
        usedAt: null,
        expiresAt: { gt: new Date() }
      },
      orderBy: { createdAt: 'desc' }
    });
    if (!t) return null;
    return {
      id: t.id,
      userId: t.userId,
      employeeCode: t.employeeCode,
      purpose: t.purpose as VerificationCodePurpose,
      tokenHash: t.tokenHash,
      failedAttempts: t.failedAttempts,
      expiresAt: t.expiresAt.toISOString(),
      usedAt: t.usedAt ? t.usedAt.toISOString() : null,
      createdAt: t.createdAt.toISOString()
    };
  }

  async markPasswordResetTokenUsed(id: string): Promise<void> {
    await this.prisma.passwordResetToken.updateMany({
      where: { id },
      data: { usedAt: new Date() }
    });
  }

  async consumeAuthRateLimit(input: {
    key: string;
    maxAttempts: number;
    windowMs: number;
    now?: Date;
  }): Promise<AuthRateLimitResult> {
    const now = input.now ?? new Date();
    const newExpiresAt = new Date(now.getTime() + input.windowMs);
    const rows = await this.prisma.$queryRaw<
      Array<{ count: number; windowStart: Date; expiresAt: Date }>
    >(Prisma.sql`
      INSERT INTO "AuthRateLimit" ("key", "count", "windowStart", "expiresAt", "updatedAt")
      VALUES (${input.key}, 1, ${now}, ${newExpiresAt}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN 1
          ELSE "AuthRateLimit"."count" + 1
        END,
        "windowStart" = CASE
          WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN ${now}
          ELSE "AuthRateLimit"."windowStart"
        END,
        "expiresAt" = CASE
          WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN ${newExpiresAt}
          ELSE "AuthRateLimit"."expiresAt"
        END,
        "updatedAt" = ${now}
      RETURNING "count", "windowStart", "expiresAt"
    `);

    const row = rows[0];
    const count = Number(row?.count ?? 1);
    const expiresAt = row?.expiresAt ? new Date(row.expiresAt) : newExpiresAt;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)
    );
    return {
      allowed: count <= input.maxAttempts,
      remaining: Math.max(0, input.maxAttempts - count),
      retryAfterSeconds,
      resetAt: expiresAt.toISOString()
    };
  }

  async upsertDirectoryDepartment(input: {
    code: string;
    name: string;
    isGpsDepartment?: boolean;
  }): Promise<DepartmentRecord> {
    const cleanCode = input.code.trim();
    const cleanName = input.name.trim() || cleanCode;
    const existing = await this.prisma.department.findFirst({
      where: { code: { equals: cleanCode, mode: 'insensitive' } }
    });
    if (existing) {
      const nextIsGps = input.isGpsDepartment ? true : existing.isGpsDepartment;
      if ((cleanName && existing.name !== cleanName) || existing.isGpsDepartment !== nextIsGps) {
        return this.prisma.department.update({
          where: { id: existing.id },
          data: {
            name: cleanName,
            isGpsDepartment: nextIsGps
          }
        });
      }
      return existing;
    }
    try {
      return await this.prisma.department.create({
        data: {
          code: cleanCode,
          name: cleanName,
          isGpsDepartment: Boolean(input.isGpsDepartment)
        }
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const concurrent = await this.prisma.department.findFirst({
          where: { code: { equals: cleanCode, mode: 'insensitive' } }
        });
        if (concurrent) {
          return concurrent;
        }
      }
      throw err;
    }
  }

  async syncDirectoryUser(input: {
    employeeCode: string;
    displayName: string;
    email: string;
    roleTitle: string;
    departmentId: string;
    defaultSystemRole?: SystemRole;
  }): Promise<UserWithDepartment> {
    const cleanCode = input.employeeCode.trim();
    const cleanEmail = input.email.trim();
    const cleanName = input.displayName.trim();
    const cleanRoleTitle = input.roleTitle.trim() || 'Employee';

    const stripZeros = (v: string) => v.replace(/^0+/, '') || '0';
    const runSyncTx = () =>
      this.prisma.$transaction(async (tx) => {
        let existingByCode = await tx.user.findFirst({
          where: { employeeCode: { equals: cleanCode, mode: 'insensitive' } }
        });

        const existingByEmail = await tx.user.findFirst({
          where: {
            email: { equals: cleanEmail, mode: 'insensitive' }
          }
        });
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

        const savedUser = existingByCode
          ? await tx.user.update({
              where: { id: existingByCode.id },
              data: {
                employeeCode: cleanCode,
                displayName: cleanName,
                email: cleanEmail,
                roleTitle: cleanRoleTitle,
                departmentId: input.departmentId,
                isMockUser: false
              },
              include: { department: true }
            })
          : await tx.user.create({
              data: {
                employeeCode: cleanCode,
                displayName: cleanName,
                email: cleanEmail,
                roleTitle: cleanRoleTitle,
                systemRole: input.defaultSystemRole ?? 'REQUESTER',
                departmentId: input.departmentId,
                isActive: true,
                isMockUser: false
              },
              include: { department: true }
            });

        const existingCred = await tx.authCredential.findUnique({
          where: { userId: savedUser.id }
        });
        if (!existingCred) {
          await tx.authCredential.create({
            data: {
              userId: savedUser.id,
              employeeCode: savedUser.employeeCode,
              passwordHash: UNACTIVATED_PASSWORD_HASH,
              isActivated: false,
              activatedAt: null
            }
          });
        } else if (existingCred.employeeCode !== savedUser.employeeCode) {
          await tx.authCredential.update({
            where: { userId: savedUser.id },
            data: { employeeCode: savedUser.employeeCode }
          });
        }

        return savedUser;
      });

    let user: any;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        user = await runSyncTx();
        break;
      } catch (err: any) {
        if (err?.code === 'P2002' && attempt === 1) {
          continue;
        }
        throw err;
      }
    }

    return { ...user, systemRole: user.systemRole as SystemRole };
  }

  async listApprovalMappings(): Promise<ApprovalMappingRecord[]> {
    const rows = await this.prisma.approvalMapping.findMany();
    return rows.map(mapApprovalMapping);
  }

  async getApprovalMappingByDepartmentId(departmentId: string): Promise<ApprovalMappingRecord | null> {
    const m = await this.prisma.approvalMapping.findUnique({ where: { departmentId } });
    return m ? mapApprovalMapping(m) : null;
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
    const data = {
      deptManagerId: mapping.deptManagerId,
      deptHodId: mapping.deptHodId,
      gpsTlGlId: normalizedTlGlIds[0] ?? mapping.gpsTlGlId,
      gpsTlGlIds: normalizedTlGlIds,
      gpsDmId: mapping.gpsDmId,
      gpsHodId: normalizedHodIds[0] ?? mapping.gpsHodId,
      gpsHodIds: normalizedHodIds,
      stage3ApprovalPolicy: mapping.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY,
      stage5ApprovalPolicy: mapping.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY
    };
    const m = await this.prisma.approvalMapping.upsert({
      where: { departmentId },
      update: data,
      create: { departmentId, ...data }
    });
    return mapApprovalMapping(m);
  }

  private mapDropdownOption(row: any): DropdownOptionRecord {
    return {
      id: row.id,
      fieldKey: row.fieldKey as ManagedDropdownFieldKey,
      value: row.value,
      normalizedValue: row.normalizedValue,
      isActive: row.isActive,
      createdById: row.createdById ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString()
    };
  }

  async listDropdownOptions(fieldKey?: ManagedDropdownFieldKey): Promise<DropdownOptionRecord[]> {
    const targetFields = fieldKey ? [fieldKey] : [...MANAGED_DROPDOWN_FIELDS];
    const seedRows = targetFields.flatMap((fk) =>
      DEFAULT_DROPDOWN_OPTIONS[fk].map((value) => ({
        fieldKey: fk,
        value,
        normalizedValue: normalizeDropdownOptionValue(value),
        isActive: true
      }))
    );
    await this.prisma.dropdownOption.createMany({
      data: seedRows,
      skipDuplicates: true
    });
    const rows = await this.prisma.dropdownOption.findMany({
      where: {
        isActive: true,
        ...(fieldKey ? { fieldKey } : {})
      },
      orderBy: [{ createdAt: 'asc' }, { value: 'asc' }]
    });
    return rows.map((r) => this.mapDropdownOption(r));
  }

  async getDropdownOptionById(id: string): Promise<DropdownOptionRecord | null> {
    const row = await this.prisma.dropdownOption.findUnique({ where: { id } });
    return row ? this.mapDropdownOption(row) : null;
  }

  async createDropdownOption(input: {
    fieldKey: ManagedDropdownFieldKey;
    value: string;
    createdById?: string | null;
  }): Promise<DropdownOptionRecord> {
    const cleanValue = cleanDropdownOptionLabel(input.value);
    const normalizedValue = normalizeDropdownOptionValue(cleanValue);

    const existing = await this.prisma.dropdownOption.findUnique({
      where: {
        fieldKey_normalizedValue: {
          fieldKey: input.fieldKey,
          normalizedValue
        }
      }
    });
    if (existing) {
      if (existing.isActive) {
        throw new AppError(
          409,
          `Option "${existing.value}" already exists for ${input.fieldKey === 'DIVISION' ? 'Division' : 'Line'}.`,
          'DUPLICATE_DROPDOWN_OPTION',
          { value: `Option "${existing.value}" already exists.` }
        );
      }
      const reactivated = await this.prisma.dropdownOption.update({
        where: { id: existing.id },
        data: {
          value: cleanValue,
          isActive: true,
          createdById: input.createdById ?? null
        }
      });
      return this.mapDropdownOption(reactivated);
    }

    try {
      const created = await this.prisma.dropdownOption.create({
        data: {
          fieldKey: input.fieldKey,
          value: cleanValue,
          normalizedValue,
          isActive: true,
          createdById: input.createdById ?? null
        }
      });
      return this.mapDropdownOption(created);
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new AppError(
          409,
          `Option "${cleanValue}" already exists for ${input.fieldKey === 'DIVISION' ? 'Division' : 'Line'}.`,
          'DUPLICATE_DROPDOWN_OPTION',
          { value: `Option "${cleanValue}" already exists.` }
        );
      }
      throw err;
    }
  }

  async deactivateDropdownOption(id: string): Promise<DropdownOptionRecord | null> {
    const existing = await this.prisma.dropdownOption.findUnique({ where: { id } });
    if (!existing) return null;
    const updated = await this.prisma.dropdownOption.update({
      where: { id },
      data: { isActive: false }
    });
    return this.mapDropdownOption(updated);
  }

  private isAnnualYearKey(periodKey: string): boolean {
    return /^(19|20|21)\d{2}$/.test(periodKey);
  }

  private extractMaxSerial(periodKey: string, changeNos: (string | null)[]): number {
    const pattern = this.isAnnualYearKey(periodKey)
      ? new RegExp(`^GPS(?:0[1-9]|1[0-2])${periodKey}(\\d+)$`)
      : new RegExp(`^GPS${periodKey}(\\d{4})$`);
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

  private async allocateNextSerialInTx(
    tx: Prisma.TransactionClient,
    periodKey: string
  ): Promise<number> {
    const isAnnual = this.isAnnualYearKey(periodKey);
    const changeNoPrefix = isAnnual ? 'GPS' : `GPS${periodKey}`;
    const [counterRow, existingRequests] = await Promise.all([
      tx.changeNoCounter.findUnique({ where: { periodMmYy: periodKey } }),
      tx.changeRequest.findMany({
        where: { changeNo: { startsWith: changeNoPrefix } },
        select: { changeNo: true }
      })
    ]);
    const maxExisting = this.extractMaxSerial(
      periodKey,
      existingRequests.map((r) => r.changeNo)
    );
    const next = Math.max(counterRow?.lastSerial ?? 0, maxExisting) + 1;
    await tx.changeNoCounter.upsert({
      where: { periodMmYy: periodKey },
      update: { lastSerial: next },
      create: { periodMmYy: periodKey, lastSerial: next }
    });
    return next;
  }

  async nextChangeNoSerial(periodKey: string): Promise<number> {
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          (tx) => this.allocateNextSerialInTx(tx, periodKey),
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
        );
      } catch (err: any) {
        const isSerializationConflict = err?.code === 'P2034';
        if (isSerializationConflict && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }
    throw new AppError(409, 'Failed to allocate unique Change No. due to concurrent contention.', 'CHANGE_NO_CONTENTION');
  }

  async peekChangeNoSerial(periodKey: string): Promise<number> {
    const isAnnual = this.isAnnualYearKey(periodKey);
    const changeNoPrefix = isAnnual ? 'GPS' : `GPS${periodKey}`;
    const [row, existingRequests] = await Promise.all([
      this.prisma.changeNoCounter.findUnique({ where: { periodMmYy: periodKey } }),
      this.prisma.changeRequest.findMany({
        where: { changeNo: { startsWith: changeNoPrefix } },
        select: { changeNo: true }
      })
    ]);
    const maxExisting = this.extractMaxSerial(
      periodKey,
      existingRequests.map((r) => r.changeNo)
    );
    return Math.max(row?.lastSerial ?? 0, maxExisting) + 1;
  }

  async hasUserAssignedNonDraftStage(userId: string): Promise<boolean> {
    const found = await this.prisma.approvalStageRecord.findFirst({
      where: {
        request: { status: { not: 'DRAFT' } },
        OR: [{ assignedApproverId: userId }, { assignedApproverIds: { has: userId } }]
      },
      select: { id: true }
    });
    return Boolean(found);
  }

  async ping(): Promise<void> {
    await this.prisma.$queryRaw(Prisma.sql`SELECT 1`);
  }

  async close(): Promise<void> {
    await this.prisma.$disconnect();
  }

  async pruneExpiredAuthRecords(now: Date = new Date()): Promise<AuthRecordPruneResult> {
    const [sessions, tokens, rateLimits, idempotencyKeys] = await Promise.all([
      this.prisma.authSession.deleteMany({
        where: { expiresAt: { lte: now } }
      }),
      this.prisma.passwordResetToken.deleteMany({
        where: { expiresAt: { lte: now } }
      }),
      this.prisma.authRateLimit.deleteMany({
        where: { expiresAt: { lte: now } }
      }),
      this.prisma.idempotencyKey.deleteMany({
        where: { expiresAt: { lte: now } }
      })
    ]);
    return {
      sessionsDeleted: sessions.count,
      tokensDeleted: tokens.count,
      rateLimitsDeleted: rateLimits.count,
      idempotencyKeysDeleted: idempotencyKeys.count
    };
  }

  async getIdempotencyRequestId(key: string, now: Date = new Date()): Promise<string | null> {
    const row = await this.prisma.idempotencyKey.findUnique({
      where: { key }
    });
    if (!row) return null;
    if (row.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.idempotencyKey.deleteMany({
        where: { key, expiresAt: { lte: now } }
      });
      return null;
    }
    return row.requestId;
  }

  async saveIdempotencyKey(key: string, requestId: string, expiresAt: Date): Promise<void> {
    await this.prisma.idempotencyKey.upsert({
      where: { key },
      update: { requestId, expiresAt },
      create: { key, requestId, expiresAt }
    });
  }

  private buildRequestListWhere(filter?: RequestListFilter): Record<string, any> {
    const andClauses: any[] = [];
    const where: any = {};
    if (filter?.requesterId) where.requesterId = filter.requesterId;
    if (filter?.requesterDeptId) where.requesterDeptId = filter.requesterDeptId;
    if (filter?.status) where.status = filter.status;
    if (filter?.excludeDrafts) {
      andClauses.push({ status: { not: 'DRAFT' } });
    }
    if (filter?.visibleTo) {
      const { userId, accessibleDeptIds } = filter.visibleTo;
      andClauses.push({
        OR: [
          { requesterId: userId },
          {
            AND: [
              { status: { not: 'DRAFT' } },
              {
                OR: [
                  ...(accessibleDeptIds.length > 0
                    ? [{ requesterDeptId: { in: accessibleDeptIds } }]
                    : []),
                  {
                    approvalStages: {
                      some: {
                        OR: [
                          { assignedApproverId: userId },
                          { assignedApproverIds: { has: userId } }
                        ]
                      }
                    }
                  }
                ]
              }
            ]
          }
        ]
      });
    }
    if (filter?.assignedApproverId) {
      where.status = 'IN_APPROVAL';
      where.approvalStages = {
        some: {
          status: 'PENDING',
          OR: [
            { assignedApproverId: filter.assignedApproverId },
            { assignedApproverIds: { has: filter.assignedApproverId } }
          ]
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
    if (filter?.fromDate || filter?.toDate) {
      const range: { gte?: Date; lte?: Date } = {};
      if (filter.fromDate) range.gte = filter.fromDate;
      if (filter.toDate) range.lte = filter.toDate;
      andClauses.push({
        OR: [
          { submittedAt: { not: null, ...range } },
          { submittedAt: null, createdAt: range }
        ]
      });
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }
    return where;
  }

  async getDashboardSummaryData(
    input: DashboardSummaryDataInput
  ): Promise<DashboardSummaryDataResult> {
    const scopeFilter: RequestListFilter = input.isGpsUser
      ? {
          excludeDrafts: true,
          fromDate: input.fromDate,
          toDate: input.toDate
        }
      : {
          fromDate: input.fromDate,
          toDate: input.toDate,
          visibleTo: {
            userId: input.actorId,
            accessibleDeptIds: input.accessibleDeptIds
          }
        };

    const baseWhere = this.buildRequestListWhere(scopeFilter);
    const recentLimit = input.recentLimit ?? 8;

    const pendingWhere = {
      AND: [
        baseWhere,
        { status: 'IN_APPROVAL' },
        {
          approvalStages: {
            some: {
              status: 'PENDING',
              OR: [
                { assignedApproverId: input.actorId },
                { assignedApproverIds: { has: input.actorId } }
              ]
            }
          }
        }
      ]
    };

    const [groupedCounts, myRequestsCount, recentRows, pendingRows] = await Promise.all([
      this.prisma.changeRequest.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { _all: true }
      }),
      input.canCreateRequest
        ? this.prisma.changeRequest.count({
            where: {
              AND: [baseWhere, { requesterId: input.actorId }]
            }
          })
        : Promise.resolve(0),
      this.prisma.changeRequest.findMany({
        where: baseWhere,
        include: REQUEST_INCLUDE,
        orderBy: { updatedAt: 'desc' },
        take: recentLimit
      }),
      input.isApprover
        ? this.prisma.changeRequest.findMany({
            where: pendingWhere,
            include: REQUEST_INCLUDE,
            orderBy: { updatedAt: 'desc' }
          })
        : Promise.resolve([])
    ]);

    const directory = await this.loadApproverDirectory([...recentRows, ...pendingRows]);
    const recentRequests = recentRows.map((r) => mapRequest(r, directory));
    const pendingApprovals = pendingRows
      .map((r) => mapRequest(r, directory))
      .filter(
        (r) =>
          r.status === 'IN_APPROVAL' &&
          r.approvalStages.some((s) => {
            if (s.stageNumber !== r.currentStage || s.status !== 'PENDING') return false;
            if (!resolveStageApproverIds(s).includes(input.actorId)) return false;
            if (
              s.approvalPolicy === 'ALL_REQUIRED' &&
              s.stageApprovals?.some((a) => a.actorId === input.actorId)
            ) {
              return false;
            }
            return true;
          })
      );

    let total = 0;
    let draft = 0;
    let inApproval = 0;
    let finalApproved = 0;
    let rejected = 0;
    for (const row of groupedCounts) {
      const n = Number(row._count._all ?? 0);
      total += n;
      if (row.status === 'DRAFT' && !input.isGpsUser) draft += n;
      else if (row.status === 'IN_APPROVAL') inApproval += n;
      else if (row.status === 'FINAL_APPROVED') finalApproved += n;
      else if (row.status === 'REJECTED' || row.status === 'RETURNED_FOR_CORRECTION') {
        rejected += n;
      }
    }

    return {
      counts: {
        total,
        draft,
        inApproval,
        finalApproved,
        rejected,
        myRequestsCount,
        pendingMyApprovalCount: pendingApprovals.length
      },
      pendingApprovals,
      recentRequests
    };
  }

  async listRequests(filter?: RequestListFilter): Promise<ChangeRequestRecord[]> {
    const where = this.buildRequestListWhere(filter);

    const useDbPagination =
      !filter?.assignedApproverId &&
      (filter?.limit !== undefined || filter?.offset !== undefined);

    const rows = await this.prisma.changeRequest.findMany({
      where,
      include: REQUEST_INCLUDE,
      orderBy: { updatedAt: 'desc' },
      ...(useDbPagination && filter?.offset !== undefined ? { skip: filter.offset } : {}),
      ...(useDbPagination && filter?.limit !== undefined ? { take: filter.limit } : {})
    });

    const directory = await this.loadApproverDirectory(rows);
    const mapped = rows.map((r) => mapRequest(r, directory));
    if (filter?.assignedApproverId) {
      const targetApproverId = filter.assignedApproverId;
      const inbox = mapped.filter(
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
      if (filter.offset !== undefined || filter.limit !== undefined) {
        const start = filter.offset ?? 0;
        const end = filter.limit !== undefined ? start + filter.limit : undefined;
        return inbox.slice(start, end);
      }
      return inbox;
    }
    return mapped;
  }

  async getRequestById(id: string): Promise<ChangeRequestRecord | null> {
    const row = await this.prisma.changeRequest.findUnique({
      where: { id },
      include: REQUEST_INCLUDE
    });
    if (!row) return null;
    const directory = await this.loadApproverDirectory([row]);
    return mapRequest(row, directory);
  }

  async getRequestByChangeNo(changeNo: string): Promise<ChangeRequestRecord | null> {
    const row = await this.prisma.changeRequest.findUnique({
      where: { changeNo },
      include: REQUEST_INCLUDE
    });
    if (!row) return null;
    const directory = await this.loadApproverDirectory([row]);
    return mapRequest(row, directory);
  }

  async createRequest(input: CreateRequestInput): Promise<ChangeRequestRecord> {
    const buildCreateData = () => ({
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
          stageNumber: s.stageNumber,
          stageName: s.stageName,
          expectedRoleLabel: s.expectedRoleLabel,
          assignedApproverId: s.assignedApproverId,
          assignedApproverIds: resolveStageApproverIds(s),
          approvalPolicy: s.approvalPolicy ?? null,
          ...(s.stageApprovals !== undefined
            ? { stageApprovals: s.stageApprovals as unknown as Prisma.InputJsonValue }
            : {}),
          status: s.status,
          actedById: s.actedById,
          actedByEmployeeCode: s.actedByEmployeeCode ?? null,
          actedByRole: s.actedByRole ?? null,
          decision: s.decision,
          comments: s.comments,
          actedAt: s.actedAt ? new Date(s.actedAt) : null
        }))
      }
    });

    if (!input.idempotency) {
      const row = await this.prisma.changeRequest.create({
        data: buildCreateData(),
        include: REQUEST_INCLUDE
      });
      const directory = await this.loadApproverDirectory([row]);
      return mapRequest(row, directory);
    }

    const idem = input.idempotency;
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        await tx.idempotencyKey.deleteMany({
          where: { key: idem.key, expiresAt: { lte: now } }
        });
        const existingKey = await tx.idempotencyKey.findUnique({
          where: { key: idem.key }
        });
        if (existingKey) {
          const existingReq = await tx.changeRequest.findUnique({
            where: { id: existingKey.requestId },
            include: REQUEST_INCLUDE
          });
          if (existingReq) {
            return existingReq;
          }
          await tx.idempotencyKey.delete({ where: { key: idem.key } });
        }

        const created = await tx.changeRequest.create({
          data: buildCreateData(),
          include: REQUEST_INCLUDE
        });
        await tx.idempotencyKey.create({
          data: {
            key: idem.key,
            requestId: created.id,
            expiresAt: idem.expiresAt
          }
        });
        return created;
      });
      const directory = await this.loadApproverDirectory([row]);
      return mapRequest(row, directory);
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const winner = await this.prisma.idempotencyKey.findUnique({
          where: { key: idem.key }
        });
        if (winner) {
          const existingReq = await this.getRequestById(winner.requestId);
          if (existingReq) {
            return existingReq;
          }
        }
      }
      throw err;
    }
  }

  async updateRequest(
    id: string,
    input: UpdateRequestInput,
    options?: UpdateRequestOptions
  ): Promise<ChangeRequestRecord> {
    const scalarData = {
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
        : {})
    };

    const row = await this.prisma.$transaction(async (tx) => {
      if (options?.expectedStatuses && options.expectedStatuses.length > 0) {
        const guard = await tx.changeRequest.updateMany({
          where: {
            id,
            status: { in: options.expectedStatuses }
          },
          data: scalarData
        });
        if (guard.count !== 1) {
          const existing = await tx.changeRequest.findUnique({
            where: { id },
            select: { id: true, changeNo: true, status: true }
          });
          if (!existing) {
            throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
          }
          throw new AppError(
            409,
            `Duplicate submission prevented: request ${existing.changeNo ?? existing.id} is already in status "${existing.status}".`,
            'DUPLICATE_SUBMISSION'
          );
        }
        if (input.items) {
          await tx.changePointItem.deleteMany({ where: { requestId: id } });
          if (input.items.length > 0) {
            await tx.changePointItem.createMany({
              data: input.items.map((item) => ({
                ...item,
                requestId: id
              }))
            });
          }
        }
        if (input.approvalStages) {
          await tx.approvalStageRecord.deleteMany({ where: { requestId: id } });
          if (input.approvalStages.length > 0) {
            await tx.approvalStageRecord.createMany({
              data: input.approvalStages.map((s) => ({
                requestId: id,
                stageNumber: s.stageNumber,
                stageName: s.stageName,
                expectedRoleLabel: s.expectedRoleLabel,
                assignedApproverId: s.assignedApproverId,
                assignedApproverIds: resolveStageApproverIds(s),
                approvalPolicy: s.approvalPolicy ?? null,
                ...(s.stageApprovals !== undefined
                  ? { stageApprovals: s.stageApprovals as unknown as Prisma.InputJsonValue }
                  : {}),
                status: s.status,
                actedById: s.actedById,
                actedByEmployeeCode: s.actedByEmployeeCode ?? null,
                actedByRole: s.actedByRole ?? null,
                decision: s.decision,
                comments: s.comments,
                actedAt: s.actedAt ? new Date(s.actedAt) : null
              }))
            });
          }
        }
        if (options.idempotency) {
          await tx.idempotencyKey.upsert({
            where: { key: options.idempotency.key },
            update: {
              requestId: id,
              expiresAt: options.idempotency.expiresAt
            },
            create: {
              key: options.idempotency.key,
              requestId: id,
              expiresAt: options.idempotency.expiresAt
            }
          });
        }
        return tx.changeRequest.findUniqueOrThrow({
          where: { id },
          include: REQUEST_INCLUDE
        });
      }

      if (input.items) {
        await tx.changePointItem.deleteMany({ where: { requestId: id } });
      }
      if (input.approvalStages) {
        await tx.approvalStageRecord.deleteMany({ where: { requestId: id } });
      }
      return tx.changeRequest.update({
        where: { id },
        data: {
          ...scalarData,
          ...(input.items ? { items: { create: input.items } } : {}),
          ...(input.approvalStages
            ? {
                approvalStages: {
                  create: input.approvalStages.map((s) => ({
                    stageNumber: s.stageNumber,
                    stageName: s.stageName,
                    expectedRoleLabel: s.expectedRoleLabel,
                    assignedApproverId: s.assignedApproverId,
                    assignedApproverIds: resolveStageApproverIds(s),
                    approvalPolicy: s.approvalPolicy ?? null,
                    ...(s.stageApprovals !== undefined
                      ? { stageApprovals: s.stageApprovals as unknown as Prisma.InputJsonValue }
                      : {}),
                    status: s.status,
                    actedById: s.actedById,
                    actedByEmployeeCode: s.actedByEmployeeCode ?? null,
                    actedByRole: s.actedByRole ?? null,
                    decision: s.decision,
                    comments: s.comments,
                    actedAt: s.actedAt ? new Date(s.actedAt) : null
                  }))
                }
              }
            : {})
        },
        include: REQUEST_INCLUDE
      });
    });
    const directory = await this.loadApproverDirectory([row]);
    return mapRequest(row, directory);
  }

  private buildStagePatchData(patch: ApprovalStagePatch) {
    return {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.actedById !== undefined ? { actedById: patch.actedById } : {}),
      ...(patch.actedByEmployeeCode !== undefined
        ? { actedByEmployeeCode: patch.actedByEmployeeCode }
        : {}),
      ...(patch.actedByRole !== undefined ? { actedByRole: patch.actedByRole } : {}),
      ...(patch.decision !== undefined ? { decision: patch.decision } : {}),
      ...(patch.comments !== undefined ? { comments: patch.comments } : {}),
      ...(patch.assignedApproverId !== undefined
        ? { assignedApproverId: patch.assignedApproverId }
        : {}),
      ...(patch.assignedApproverIds !== undefined
        ? { assignedApproverIds: patch.assignedApproverIds }
        : {}),
      ...(patch.approvalPolicy !== undefined
        ? { approvalPolicy: patch.approvalPolicy }
        : {}),
      ...(patch.stageApprovals !== undefined
        ? { stageApprovals: patch.stageApprovals as unknown as Prisma.InputJsonValue }
        : {}),
      ...(patch.actedAt !== undefined
        ? { actedAt: patch.actedAt ? new Date(patch.actedAt) : null }
        : {})
    };
  }

  async updateRequestDetailsAtStage(
    id: string,
    expectedStage: 1 | 2,
    input: ApproverEditableRequestInput
  ): Promise<ChangeRequestRecord> {
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.changeRequest.findUnique({
        where: { id },
        include: { approvalStages: true }
      });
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

      const guard = await tx.changeRequest.updateMany({
        where: {
          id,
          status: 'IN_APPROVAL',
          currentStage: expectedStage
        },
        data: {
          ...(input.requestType !== undefined ? { requestType: input.requestType } : {}),
          ...(input.locationDivision !== undefined ? { locationDivision: input.locationDivision } : {}),
          ...(input.line !== undefined ? { line: input.line } : {}),
          ...(input.operation !== undefined ? { operation: input.operation } : {}),
          ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
          ...(input.purposeOtherDetail !== undefined
            ? { purposeOtherDetail: input.purposeOtherDetail }
            : {}),
          ...(input.changingPoint !== undefined ? { changingPoint: input.changingPoint } : {})
        }
      });
      if (guard.count !== 1) {
        throw new AppError(
          409,
          'Request details are frozen because the approval stage transitioned.',
          'REQUEST_FROZEN'
        );
      }

      if (input.items) {
        await tx.changePointItem.deleteMany({ where: { requestId: id } });
        if (input.items.length > 0) {
          await tx.changePointItem.createMany({
            data: input.items.map((item) => ({
              requestId: id,
              ...item
            }))
          });
        }
      }

      return tx.changeRequest.findUniqueOrThrow({
        where: { id },
        include: REQUEST_INCLUDE
      });
    });

    const directory = await this.loadApproverDirectory([row]);
    return mapRequest(row, directory);
  }

  async commitStageTransition(input: CommitStageTransitionInput): Promise<ChangeRequestRecord> {
    const runTx = async (tx: Prisma.TransactionClient) => {
      const precheck = await tx.changeRequest.findUnique({
        where: { id: input.requestId },
        include: { approvalStages: true }
      });
      if (!precheck) {
        throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
      }
      if (precheck.status !== 'IN_APPROVAL' || precheck.currentStage !== input.expectedStage) {
        throw new AppError(
          409,
          'Workflow state changed concurrently. Please refresh and try again.',
          'OUT_OF_ORDER_APPROVAL'
        );
      }
      const actedStage = precheck.approvalStages.find(
        (s) => s.stageNumber === input.expectedStage
      );
      if (!actedStage || actedStage.status !== 'PENDING') {
        throw new AppError(
          409,
          `Stage ${input.expectedStage} is not pending approval.`,
          'DUPLICATE_OR_INVALID_STAGE'
        );
      }
      if (input.nextStageNumber !== undefined && input.nextStagePatch) {
        const nextStage = precheck.approvalStages.find(
          (s) => s.stageNumber === input.nextStageNumber
        );
        if (!nextStage) {
          throw new AppError(
            500,
            `Missing approver assignment for Stage ${input.nextStageNumber}.`,
            'WORKFLOW_INTEGRITY_ERROR'
          );
        }
      }

      let allocatedChangeNo: string | undefined;
      const shouldAllocateChangeNo = Boolean(input.allocateChangeNo && !precheck.changeNo);
      if (shouldAllocateChangeNo && input.allocateChangeNo) {
        const nextSerial = await this.allocateNextSerialInTx(tx, input.allocateChangeNo.yearKey);
        allocatedChangeNo = formatChangeNoFromPeriod(input.allocateChangeNo.mmYyyy, nextSerial);
      }

      const requestUpdateData = {
        ...(allocatedChangeNo !== undefined
          ? { changeNo: allocatedChangeNo }
          : input.requestPatch.changeNo !== undefined
          ? { changeNo: input.requestPatch.changeNo }
          : {}),
        ...(input.requestPatch.status !== undefined ? { status: input.requestPatch.status } : {}),
        ...(input.requestPatch.currentStage !== undefined
          ? { currentStage: input.requestPatch.currentStage }
          : {}),
        ...(input.requestPatch.finalApprovedAt !== undefined
          ? {
              finalApprovedAt: input.requestPatch.finalApprovedAt
                ? new Date(input.requestPatch.finalApprovedAt)
                : null
            }
          : {}),
        ...(input.requestPatch.rejectedAt !== undefined
          ? {
              rejectedAt: input.requestPatch.rejectedAt
                ? new Date(input.requestPatch.rejectedAt)
                : null
            }
          : {})
      };

      const guard = await tx.changeRequest.updateMany({
        where: {
          id: input.requestId,
          status: 'IN_APPROVAL',
          currentStage: input.expectedStage,
          ...(shouldAllocateChangeNo ? { changeNo: null } : {})
        },
        data: requestUpdateData
      });
      if (guard.count !== 1) {
        throw new AppError(
          409,
          'Workflow state changed concurrently. Please refresh and try again.',
          'OUT_OF_ORDER_APPROVAL'
        );
      }

      await tx.approvalStageRecord.update({
        where: {
          requestId_stageNumber: {
            requestId: input.requestId,
            stageNumber: input.expectedStage
          }
        },
        data: this.buildStagePatchData(input.actedStagePatch)
      });

      if (input.nextStageNumber !== undefined && input.nextStagePatch) {
        await tx.approvalStageRecord.update({
          where: {
            requestId_stageNumber: {
              requestId: input.requestId,
              stageNumber: input.nextStageNumber
            }
          },
          data: this.buildStagePatchData(input.nextStagePatch)
        });
      }

      if (input.skipWaitingStagesAfter !== undefined) {
        await tx.approvalStageRecord.updateMany({
          where: {
            requestId: input.requestId,
            stageNumber: { gt: input.skipWaitingStagesAfter },
            status: 'WAITING'
          },
          data: { status: 'SKIPPED' }
        });
      }

      return tx.changeRequest.findUniqueOrThrow({
        where: { id: input.requestId },
        include: REQUEST_INCLUDE
      });
    };

    const maxAttempts = input.allocateChangeNo ? 5 : 1;
    let row: any;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        row = input.allocateChangeNo
          ? await this.prisma.$transaction(runTx, {
              isolationLevel: Prisma.TransactionIsolationLevel.Serializable
            })
          : await this.prisma.$transaction(runTx);
        break;
      } catch (err: any) {
        const isSerializationConflict = err?.code === 'P2034';
        if (input.allocateChangeNo && isSerializationConflict && attempt < maxAttempts) {
          continue;
        }
        if (input.allocateChangeNo && isSerializationConflict) {
          throw new AppError(
            409,
            'Failed to allocate unique Change No. due to concurrent contention.',
            'CHANGE_NO_CONTENTION'
          );
        }
        throw err;
      }
    }

    const directory = await this.loadApproverDirectory([row]);
    return mapRequest(row, directory);
  }

  async recordPartialStageApproval(
    input: RecordPartialStageApprovalInput
  ): Promise<ChangeRequestRecord> {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const row = await this.prisma.$transaction(
          async (tx) => {
            const reqRow = await tx.changeRequest.findUnique({
              where: { id: input.requestId },
              include: { approvalStages: true }
            });
            if (!reqRow) {
              throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
            }
            if (reqRow.status !== 'IN_APPROVAL' || reqRow.currentStage !== input.expectedStage) {
              throw new AppError(
                409,
                'Workflow state changed concurrently. Please refresh and try again.',
                'OUT_OF_ORDER_APPROVAL'
              );
            }
            const actedStage = reqRow.approvalStages.find(
              (s) => s.stageNumber === input.expectedStage
            );
            if (!actedStage || actedStage.status !== 'PENDING') {
              throw new AppError(
                409,
                `Stage ${input.expectedStage} is not pending approval.`,
                'DUPLICATE_OR_INVALID_STAGE'
              );
            }
            const existingApprovals = Array.isArray(actedStage.stageApprovals)
              ? (actedStage.stageApprovals as unknown as StageApprovalDecision[])
              : [];
            if (existingApprovals.some((a) => a.actorId === input.decision.actorId)) {
              throw new AppError(
                409,
                `Duplicate approval prevented: ${input.decision.actorName} has already approved Stage ${input.expectedStage}.`,
                'DUPLICATE_APPROVAL'
              );
            }

            const nextApprovals = [...existingApprovals, input.decision];
            await tx.approvalStageRecord.update({
              where: {
                requestId_stageNumber: {
                  requestId: input.requestId,
                  stageNumber: input.expectedStage
                }
              },
              data: {
                status: 'PENDING',
                stageApprovals: nextApprovals as unknown as Prisma.InputJsonValue
              }
            });

            if (input.nextStageNumber !== undefined && input.nextStagePatch) {
              await tx.approvalStageRecord.update({
                where: {
                  requestId_stageNumber: {
                    requestId: input.requestId,
                    stageNumber: input.nextStageNumber
                  }
                },
                data: this.buildStagePatchData(input.nextStagePatch)
              });
            }

            return tx.changeRequest.findUniqueOrThrow({
              where: { id: input.requestId },
              include: REQUEST_INCLUDE
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
        );

        const directory = await this.loadApproverDirectory([row]);
        return mapRequest(row, directory);
      } catch (err: any) {
        if (err?.code === 'P2034' && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }
    throw new AppError(
      409,
      'Workflow state changed concurrently. Please refresh and try again.',
      'OUT_OF_ORDER_APPROVAL'
    );
  }

  async updateApprovalStage(
    requestId: string,
    stageNumber: number,
    patch: ApprovalStagePatch
  ): Promise<ApprovalStageRecordDto> {
    const s = await this.prisma.approvalStageRecord.update({
      where: {
        requestId_stageNumber: { requestId, stageNumber }
      },
      data: this.buildStagePatchData(patch),
      include: { assignedApprover: true, actedBy: true }
    });
    const directory = await this.loadApproverDirectory([{ approvalStages: [s] }]);
    return mapStage(s, directory);
  }

  async listNotifications(filter?: {
    requestId?: string;
    recipientEmail?: string;
    eventType?: string;
    limit?: number;
  }): Promise<NotificationLogRecord[]> {
    const rows = await this.prisma.notificationLog.findMany({
      where: {
        ...(filter?.requestId ? { requestId: filter.requestId } : {}),
        ...(filter?.recipientEmail ? { recipientEmail: filter.recipientEmail } : {}),
        ...(filter?.eventType ? { eventType: filter.eventType } : {})
      },
      orderBy: { createdAt: 'desc' },
      ...(filter?.limit !== undefined ? { take: filter.limit } : {})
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

  async listAuditEvents(filter?: { requestId?: string; limit?: number }): Promise<AuditEventRecord[]> {
    const rows = await this.prisma.auditEvent.findMany({
      where: filter?.requestId ? { requestId: filter.requestId } : undefined,
      orderBy: { createdAt: 'desc' },
      ...(filter?.limit !== undefined ? { take: filter.limit } : {})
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
