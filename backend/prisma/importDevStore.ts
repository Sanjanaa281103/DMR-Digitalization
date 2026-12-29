import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  ApprovalMappingRecord,
  ApprovalPolicy,
  AuditEventRecord,
  AuthCredentialRecord,
  AuthSessionRecord,
  ChangeRequestRecord,
  DepartmentRecord,
  MockPartRecord,
  NotificationLogRecord,
  PasswordResetTokenRecord,
  resolveStageApproverIds,
  UserRecord
} from '../src/types/domain';
import { env } from '../src/config/env';

export interface DevStoreSnapshot {
  departments?: DepartmentRecord[];
  users?: UserRecord[];
  authCredentials?: AuthCredentialRecord[];
  authSessions?: AuthSessionRecord[];
  passwordResetTokens?: PasswordResetTokenRecord[];
  approvalMappings?: ApprovalMappingRecord[];
  mockParts?: MockPartRecord[];
  counters?: Record<string, number>;
  requests?: ChangeRequestRecord[];
  notifications?: NotificationLogRecord[];
  auditEvents?: AuditEventRecord[];
}

export interface ImportSummary {
  dryRun: boolean;
  departments: { created: number; skipped: number; remapped: number };
  users: { created: number; skipped: number; remapped: number };
  authCredentials: { created: number; skipped: number };
  approvalMappings: { created: number; skipped: number };
  mockParts: { created: number; skipped: number };
  requests: { created: number; skipped: number; conflicts: number };
  counters: { created: number; advanced: number; unchanged: number };
  notifications: { created: number; skipped: number };
  auditEvents: { created: number; skipped: number };
  skippedEphemeral: {
    authSessions: number;
    passwordResetTokens: number;
  };
  warnings: string[];
}

export interface ImportOptions {
  dryRun?: boolean;
}

function extractMaxSerialFromChangeNos(periodMmYy: string, changeNos: (string | null | undefined)[]): number {
  const pattern = new RegExp(`^GPS${periodMmYy}(\\d+)$`);
  let maxSerial = 0;
  for (const cn of changeNos) {
    if (!cn) continue;
    const match = pattern.exec(cn);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isInteger(parsed) && parsed > maxSerial) {
        maxSerial = parsed;
      }
    }
  }
  return maxSerial;
}

function parseDateOrNull(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseDateOrNow(value: unknown): Date {
  return parseDateOrNull(value) ?? new Date();
}

function asArray<T>(value: unknown, fieldName: string, warnings: string[]): T[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    warnings.push(`Malformed JSON field "${fieldName}": expected array, skipping.`);
    return [];
  }
  return value as T[];
}

export async function importDevStoreData(
  prisma: PrismaClient,
  snapshot: DevStoreSnapshot,
  options: ImportOptions = {}
): Promise<ImportSummary> {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('Invalid dev-store snapshot: expected a JSON object at top level.');
  }

  const dryRun = Boolean(options.dryRun);
  const warnings: string[] = [];

  const departments = asArray<DepartmentRecord>(snapshot.departments, 'departments', warnings);
  const users = asArray<UserRecord>(snapshot.users, 'users', warnings);
  const authCredentials = asArray<AuthCredentialRecord>(snapshot.authCredentials, 'authCredentials', warnings);
  const authSessions = asArray<AuthSessionRecord>(snapshot.authSessions, 'authSessions', warnings);
  const passwordResetTokens = asArray<PasswordResetTokenRecord>(
    snapshot.passwordResetTokens,
    'passwordResetTokens',
    warnings
  );
  const approvalMappings = asArray<ApprovalMappingRecord>(snapshot.approvalMappings, 'approvalMappings', warnings);
  const mockParts = asArray<MockPartRecord>(snapshot.mockParts, 'mockParts', warnings);
  const requests = asArray<ChangeRequestRecord>(snapshot.requests, 'requests', warnings);
  const notifications = asArray<NotificationLogRecord>(snapshot.notifications, 'notifications', warnings);
  const auditEvents = asArray<AuditEventRecord>(snapshot.auditEvents, 'auditEvents', warnings);

  const summary: ImportSummary = {
    dryRun,
    departments: { created: 0, skipped: 0, remapped: 0 },
    users: { created: 0, skipped: 0, remapped: 0 },
    authCredentials: { created: 0, skipped: 0 },
    approvalMappings: { created: 0, skipped: 0 },
    mockParts: { created: 0, skipped: 0 },
    requests: { created: 0, skipped: 0, conflicts: 0 },
    counters: { created: 0, advanced: 0, unchanged: 0 },
    notifications: { created: 0, skipped: 0 },
    auditEvents: { created: 0, skipped: 0 },
    skippedEphemeral: {
      authSessions: authSessions.length,
      passwordResetTokens: passwordResetTokens.length
    },
    warnings
  };

  if (summary.skippedEphemeral.authSessions > 0 || summary.skippedEphemeral.passwordResetTokens > 0) {
    warnings.push(
      `Skipped ${summary.skippedEphemeral.authSessions} ephemeral authSession(s) and ${summary.skippedEphemeral.passwordResetTokens} passwordResetToken(s); users should sign in fresh on PostgreSQL.`
    );
  }

  const deptIdMap = new Map<string, string>();
  const userIdMap = new Map<string, string>();
  const validRequestIds = new Set<string>();

  // 1. Departments
  for (const dept of departments) {
    const byId = await prisma.department.findUnique({ where: { id: dept.id } });
    if (byId) {
      deptIdMap.set(dept.id, byId.id);
      summary.departments.skipped += 1;
      continue;
    }
    const byCode = await prisma.department.findUnique({ where: { code: dept.code } });
    if (byCode) {
      deptIdMap.set(dept.id, byCode.id);
      summary.departments.skipped += 1;
      summary.departments.remapped += 1;
      warnings.push(
        `Department code "${dept.code}" already exists with id "${byCode.id}" (remapped from "${dept.id}").`
      );
      continue;
    }
    if (!dryRun) {
      await prisma.department.create({
        data: {
          id: dept.id,
          code: dept.code,
          name: dept.name,
          isGpsDepartment: dept.isGpsDepartment
        }
      });
    }
    deptIdMap.set(dept.id, dept.id);
    summary.departments.created += 1;
  }

  // 2. Users
  for (const user of users) {
    const byId = await prisma.user.findUnique({ where: { id: user.id } });
    if (byId) {
      userIdMap.set(user.id, byId.id);
      summary.users.skipped += 1;
      continue;
    }
    const byCodeOrEmail = await prisma.user.findFirst({
      where: {
        OR: [
          { employeeCode: { equals: user.employeeCode.trim(), mode: 'insensitive' } },
          { email: { equals: user.email.trim(), mode: 'insensitive' } }
        ]
      }
    });
    if (byCodeOrEmail) {
      userIdMap.set(user.id, byCodeOrEmail.id);
      summary.users.skipped += 1;
      summary.users.remapped += 1;
      warnings.push(
        `User "${user.employeeCode}" (${user.email}) already exists with id "${byCodeOrEmail.id}" (remapped from "${user.id}").`
      );
      continue;
    }
    const targetDeptId = deptIdMap.get(user.departmentId) ?? user.departmentId;
    if (!dryRun) {
      await prisma.user.create({
        data: {
          id: user.id,
          employeeCode: user.employeeCode,
          displayName: user.displayName,
          email: user.email,
          roleTitle: user.roleTitle,
          systemRole: user.systemRole,
          departmentId: targetDeptId,
          isActive: user.isActive,
          isMockUser: user.isMockUser
        }
      });
    }
    userIdMap.set(user.id, user.id);
    summary.users.created += 1;
  }

  // 3. Auth Credentials (preserve existing passwords; never overwrite activated PostgreSQL credentials)
  for (const cred of authCredentials) {
    const targetUserId = userIdMap.get(cred.userId) ?? cred.userId;
    const existing = await prisma.authCredential.findFirst({
      where: {
        OR: [
          { userId: targetUserId },
          { employeeCode: { equals: cred.employeeCode.trim(), mode: 'insensitive' } }
        ]
      }
    });
    if (existing) {
      summary.authCredentials.skipped += 1;
      continue;
    }
    if (!dryRun) {
      await prisma.authCredential.create({
        data: {
          userId: targetUserId,
          employeeCode: cred.employeeCode,
          passwordHash: cred.passwordHash,
          isActivated: cred.isActivated,
          activatedAt: cred.activatedAt ? new Date(cred.activatedAt) : null
        }
      });
    }
    summary.authCredentials.created += 1;
  }

  // 4. Approval Mappings
  for (const mapping of approvalMappings) {
    const targetDeptId = deptIdMap.get(mapping.departmentId) ?? mapping.departmentId;
    const existing = await prisma.approvalMapping.findUnique({
      where: { departmentId: targetDeptId }
    });
    if (existing) {
      summary.approvalMappings.skipped += 1;
      continue;
    }
    const mapUser = (id: string) => userIdMap.get(id) ?? id;
    const gpsTlGlIds = Array.from(
      new Set((mapping.gpsTlGlIds?.length ? mapping.gpsTlGlIds : [mapping.gpsTlGlId]).map(mapUser))
    );
    const gpsHodIds = Array.from(
      new Set((mapping.gpsHodIds?.length ? mapping.gpsHodIds : [mapping.gpsHodId]).map(mapUser))
    );
    if (!dryRun) {
      await prisma.approvalMapping.create({
        data: {
          id: mapping.id,
          departmentId: targetDeptId,
          deptManagerId: mapUser(mapping.deptManagerId),
          deptHodId: mapUser(mapping.deptHodId),
          gpsTlGlId: gpsTlGlIds[0] ?? mapUser(mapping.gpsTlGlId),
          gpsTlGlIds,
          gpsDmId: mapUser(mapping.gpsDmId),
          gpsHodId: gpsHodIds[0] ?? mapUser(mapping.gpsHodId),
          gpsHodIds,
          stage3ApprovalPolicy: (mapping.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY) as ApprovalPolicy,
          stage5ApprovalPolicy: (mapping.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY) as ApprovalPolicy
        }
      });
    }
    summary.approvalMappings.created += 1;
  }

  // 5. Mock Parts Catalog
  for (const part of mockParts) {
    const existing = await prisma.mockPart.findFirst({
      where: {
        OR: [{ id: part.id }, { gpsPartNumber: part.gpsPartNumber }]
      }
    });
    if (existing) {
      summary.mockParts.skipped += 1;
      continue;
    }
    if (!dryRun) {
      await prisma.mockPart.create({
        data: {
          id: part.id,
          gpsPartNumber: part.gpsPartNumber,
          descriptionSpec: part.descriptionSpec,
          category: part.category,
          defaultUnit: part.defaultUnit,
          isActive: part.isActive
        }
      });
    }
    summary.mockParts.created += 1;
  }

  // 6. Change Requests (+ ChangePointItems + ApprovalStageRecords)
  const mapUserOpt = (id: string | null | undefined) => (id ? userIdMap.get(id) ?? id : null);
  for (const req of requests) {
    const existingById = await prisma.changeRequest.findUnique({ where: { id: req.id } });
    if (existingById) {
      validRequestIds.add(req.id);
      summary.requests.skipped += 1;
      continue;
    }
    if (req.changeNo) {
      const existingByChangeNo = await prisma.changeRequest.findUnique({
        where: { changeNo: req.changeNo }
      });
      if (existingByChangeNo) {
        summary.requests.conflicts += 1;
        warnings.push(
          `Skipped request "${req.id}" because Change Number "${req.changeNo}" already exists on PostgreSQL request "${existingByChangeNo.id}".`
        );
        continue;
      }
    }

    if (!dryRun) {
      await prisma.changeRequest.create({
        data: {
          id: req.id,
          changeNo: req.changeNo,
          status: req.status,
          currentStage: req.currentStage,
          requestType: req.requestType,
          locationDivision: req.locationDivision,
          line: req.line,
          operation: req.operation,
          purpose: req.purpose,
          purposeOtherDetail: req.purposeOtherDetail,
          changingPoint: req.changingPoint,
          requesterId: userIdMap.get(req.requesterId) ?? req.requesterId,
          requesterDeptId: deptIdMap.get(req.requesterDeptId) ?? req.requesterDeptId,
          requesterDepartmentName: req.requesterDepartmentName,
          requesterPicEmail: req.requesterPicEmail,
          rejectionBehavior: req.rejectionBehavior ?? 'stop',
          submittedAt: parseDateOrNull(req.submittedAt),
          finalApprovedAt: parseDateOrNull(req.finalApprovedAt),
          rejectedAt: parseDateOrNull(req.rejectedAt),
          createdAt: parseDateOrNow(req.createdAt),
          updatedAt: parseDateOrNow(req.updatedAt),
          items: {
            create: (req.items ?? []).map((item) => ({
              id: item.id,
              slNo: item.slNo,
              gpsPartNumber: item.gpsPartNumber,
              itemDescriptionSpec: item.itemDescriptionSpec,
              presentValue: item.presentValue,
              proposedValue: item.proposedValue,
              remarks: item.remarks ?? null
            }))
          },
          approvalStages: {
            create: (req.approvalStages ?? []).map((s) => {
              const mappedIds = resolveStageApproverIds(s).map((id) => userIdMap.get(id) ?? id);
              return {
                id: s.id,
                stageNumber: s.stageNumber,
                stageName: s.stageName,
                expectedRoleLabel: s.expectedRoleLabel,
                assignedApproverId: mapUserOpt(s.assignedApproverId),
                assignedApproverIds: mappedIds,
                approvalPolicy: s.approvalPolicy ?? null,
                ...(s.stageApprovals !== undefined
                  ? { stageApprovals: s.stageApprovals as unknown as Prisma.InputJsonValue }
                  : {}),
                status: s.status,
                actedById: mapUserOpt(s.actedById),
                actedByEmployeeCode: s.actedByEmployeeCode ?? null,
                actedByRole: s.actedByRole ?? null,
                decision: s.decision ?? null,
                comments: s.comments ?? null,
                actedAt: s.actedAt ? new Date(s.actedAt) : null
              };
            })
          }
        }
      });
    }
    validRequestIds.add(req.id);
    summary.requests.created += 1;
  }

  // 7. Change Number Counters (never decrement; reconcile against highest existing Change No.)
  const rawCounters =
    snapshot.counters && typeof snapshot.counters === 'object' && !Array.isArray(snapshot.counters)
      ? Object.entries(snapshot.counters)
      : [];
  const counterEntries = new Map<string, number>(
    rawCounters.filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isInteger(entry[1]))
  );
  for (const req of requests) {
    if (!req.changeNo) continue;
    const m = /^GPS(\d{4})(\d+)$/.exec(req.changeNo);
    if (m) {
      const period = m[1];
      const serial = Number.parseInt(m[2], 10);
      if (Number.isInteger(serial)) {
        counterEntries.set(period, Math.max(counterEntries.get(period) ?? 0, serial));
      }
    }
  }

  for (const [periodMmYy, jsonSerial] of counterEntries.entries()) {
    const [existingCounter, dbRequests] = await Promise.all([
      prisma.changeNoCounter.findUnique({ where: { periodMmYy } }),
      prisma.changeRequest.findMany({
        where: { changeNo: { startsWith: `GPS${periodMmYy}` } },
        select: { changeNo: true }
      })
    ]);
    const maxDbSerial = extractMaxSerialFromChangeNos(
      periodMmYy,
      dbRequests.map((r) => r.changeNo)
    );
    const targetSerial = Math.max(existingCounter?.lastSerial ?? 0, jsonSerial, maxDbSerial);

    if (!existingCounter) {
      if (!dryRun) {
        await prisma.changeNoCounter.create({
          data: { periodMmYy, lastSerial: targetSerial }
        });
      }
      summary.counters.created += 1;
    } else if (existingCounter.lastSerial < targetSerial) {
      if (!dryRun) {
        await prisma.changeNoCounter.update({
          where: { periodMmYy },
          data: { lastSerial: targetSerial }
        });
      }
      summary.counters.advanced += 1;
    } else {
      summary.counters.unchanged += 1;
    }
  }

  // 8. Notification Logs
  for (const notif of notifications) {
    const existing = await prisma.notificationLog.findUnique({ where: { id: notif.id } });
    if (existing) {
      summary.notifications.skipped += 1;
      continue;
    }
    const targetRequestId =
      notif.requestId && validRequestIds.has(notif.requestId) ? notif.requestId : null;
    if (notif.requestId && !targetRequestId) {
      warnings.push(
        `Notification "${notif.id}" referenced skipped/conflicting request "${notif.requestId}"; imported with requestId=null.`
      );
    }
    if (!dryRun) {
      await prisma.notificationLog.create({
        data: {
          id: notif.id,
          requestId: targetRequestId,
          changeNo: notif.changeNo,
          stageNumber: notif.stageNumber,
          eventType: notif.eventType,
          recipientEmail: notif.recipientEmail,
          recipientName: notif.recipientName,
          subject: notif.subject,
          messageBody: notif.messageBody,
          deliveryChannel: notif.deliveryChannel,
          status: notif.status,
          createdAt: parseDateOrNow(notif.createdAt)
        }
      });
    }
    summary.notifications.created += 1;
  }

  // 9. Audit Events
  for (const audit of auditEvents) {
    const existing = await prisma.auditEvent.findUnique({ where: { id: audit.id } });
    if (existing) {
      summary.auditEvents.skipped += 1;
      continue;
    }
    const targetRequestId =
      audit.requestId && validRequestIds.has(audit.requestId) ? audit.requestId : null;
    if (audit.requestId && !targetRequestId) {
      warnings.push(
        `AuditEvent "${audit.id}" referenced skipped/conflicting request "${audit.requestId}"; imported with requestId=null.`
      );
    }
    if (!dryRun) {
      await prisma.auditEvent.create({
        data: {
          id: audit.id,
          requestId: targetRequestId,
          changeNo: audit.changeNo ?? null,
          actorId: mapUserOpt(audit.actorId),
          actorName: audit.actorName,
          actorRole: audit.actorRole,
          action: audit.action,
          summary: audit.summary,
          metadataJson: audit.metadataJson ?? null,
          createdAt: parseDateOrNow(audit.createdAt)
        }
      });
    }
    summary.auditEvents.created += 1;
  }

  return summary;
}

async function main() {
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.DIRECTORY_ADAPTER === 'api' ||
    process.env.PART_MASTER_ADAPTER === 'api'
  ) {
    throw new Error(
      '[IMPORT] Refusing to import development dev-store.json data when NODE_ENV=production or live API adapters are enabled.'
    );
  }
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fileArgIdx = args.indexOf('--file');
  const cwdDefault = path.resolve(process.cwd(), '.dev-data', 'dev-store.json');
  const scriptRelativeDefault = path.resolve(__dirname, '..', '.dev-data', 'dev-store.json');
  const defaultPath = fs.existsSync(cwdDefault) ? cwdDefault : scriptRelativeDefault;
  const filePath =
    fileArgIdx >= 0 && args[fileArgIdx + 1]
      ? path.resolve(process.cwd(), args[fileArgIdx + 1])
      : process.env.DEV_STORE_PATH
      ? path.resolve(process.cwd(), process.env.DEV_STORE_PATH)
      : defaultPath;

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is missing. Set DATABASE_URL in backend/.env before running import.');
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`Dev store JSON not found at ${filePath}`);
  }

  console.info(`[IMPORT] Reading snapshot from ${filePath}${dryRun ? ' (DRY RUN)' : ''}...`);
  const snapshot = JSON.parse(fs.readFileSync(filePath, 'utf8')) as DevStoreSnapshot;

  const prisma = new PrismaClient();
  try {
    await prisma.$connect();
    const summary = await importDevStoreData(prisma, snapshot, { dryRun });
    console.info('[IMPORT] Summary:', JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[IMPORT] Failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
