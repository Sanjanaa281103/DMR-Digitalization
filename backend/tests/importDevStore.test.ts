import { describe, expect, it, vi } from 'vitest';
import { DevStoreSnapshot, importDevStoreData } from '../prisma/importDevStore';

function createMockImportPrisma() {
  const db = {
    departments: [] as any[],
    users: [] as any[],
    authCredentials: [] as any[],
    approvalMappings: [] as any[],
    mockParts: [] as any[],
    requests: [] as any[],
    counters: [] as any[],
    notifications: [] as any[],
    auditEvents: [] as any[]
  };

  const prisma: any = {
    department: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.departments.find((d) => (where.id ? d.id === where.id : d.code === where.code)) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        db.departments.push({ ...data });
        return data;
      })
    },
    user: {
      findUnique: vi.fn(async ({ where }: any) => db.users.find((u) => u.id === where.id) ?? null),
      findFirst: vi.fn(async ({ where }: any) => {
        const ors = where?.OR ?? [];
        return (
          db.users.find((u) =>
            ors.some(
              (cond: any) =>
                (cond.employeeCode?.equals &&
                  u.employeeCode.toLowerCase() === cond.employeeCode.equals.toLowerCase()) ||
                (cond.email?.equals && u.email.toLowerCase() === cond.email.equals.toLowerCase())
            )
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: any) => {
        db.users.push({ ...data });
        return data;
      })
    },
    authCredential: {
      findFirst: vi.fn(async ({ where }: any) => {
        const ors = where?.OR ?? [];
        return (
          db.authCredentials.find((c) =>
            ors.some(
              (cond: any) =>
                (cond.userId && c.userId === cond.userId) ||
                (cond.employeeCode?.equals &&
                  c.employeeCode.toLowerCase() === cond.employeeCode.equals.toLowerCase())
            )
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: any) => {
        db.authCredentials.push({ ...data });
        return data;
      })
    },
    approvalMapping: {
      findUnique: vi.fn(
        async ({ where }: any) =>
          db.approvalMappings.find((m) => m.departmentId === where.departmentId) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        db.approvalMappings.push({ ...data });
        return data;
      })
    },
    mockPart: {
      findFirst: vi.fn(async ({ where }: any) => {
        const ors = where?.OR ?? [];
        return (
          db.mockParts.find((p) =>
            ors.some(
              (cond: any) =>
                (cond.id && p.id === cond.id) ||
                (cond.gpsPartNumber && p.gpsPartNumber === cond.gpsPartNumber)
            )
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: any) => {
        db.mockParts.push({ ...data });
        return data;
      })
    },
    changeRequest: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.requests.find((r) => (where.id ? r.id === where.id : r.changeNo === where.changeNo)) ?? null
      ),
      findMany: vi.fn(async ({ where }: any) =>
        db.requests
          .filter((r) =>
            where?.changeNo?.startsWith ? (r.changeNo ?? '').startsWith(where.changeNo.startsWith) : true
          )
          .map((r) => ({ changeNo: r.changeNo }))
      ),
      create: vi.fn(async ({ data }: any) => {
        db.requests.push({ ...data });
        return data;
      })
    },
    changeNoCounter: {
      findUnique: vi.fn(
        async ({ where }: any) =>
          db.counters.find((c) => c.periodMmYy === where.periodMmYy) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        db.counters.push({ ...data });
        return data;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.counters.find((c) => c.periodMmYy === where.periodMmYy);
        if (row) row.lastSerial = data.lastSerial;
        return row;
      })
    },
    notificationLog: {
      findUnique: vi.fn(
        async ({ where }: any) => db.notifications.find((n) => n.id === where.id) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        db.notifications.push({ ...data });
        return data;
      })
    },
    auditEvent: {
      findUnique: vi.fn(
        async ({ where }: any) => db.auditEvents.find((a) => a.id === where.id) ?? null
      ),
      create: vi.fn(async ({ data }: any) => {
        db.auditEvents.push({ ...data });
        return data;
      })
    }
  };

  return { prisma, db };
}

function buildSampleSnapshot(): DevStoreSnapshot {
  const now = '2026-12-17T06:00:00.000Z';
  return {
    departments: [{ id: 'dept-assy', code: 'ASSY', name: 'Engine Assembly', isGpsDepartment: false }],
    users: [
      {
        id: 'user-req-assy',
        employeeCode: 'EMP1001',
        displayName: 'Alex Carter',
        email: 'alex.carter@gps-demo.invalid',
        roleTitle: 'Production Engineer',
        systemRole: 'REQUESTER',
        departmentId: 'dept-assy',
        isActive: true,
        isMockUser: true
      }
    ],
    authCredentials: [
      {
        userId: 'user-req-assy',
        employeeCode: 'EMP1001',
        passwordHash: 'scrypt$salt$hash',
        isActivated: true,
        activatedAt: now,
        updatedAt: now
      }
    ],
    authSessions: [
      {
        tokenHash: 'ephemeral-tok',
        userId: 'user-req-assy',
        authMode: 'password',
        purpose: 'SESSION',
        createdAt: now,
        expiresAt: now
      }
    ],
    passwordResetTokens: [
      {
        id: 'rst-1',
        userId: 'user-req-assy',
        employeeCode: 'EMP1001',
        purpose: 'RESET',
        tokenHash: 'rst-hash',
        failedAttempts: 0,
        expiresAt: now,
        usedAt: null,
        createdAt: now
      }
    ],
    approvalMappings: [
      {
        id: 'map-assy',
        departmentId: 'dept-assy',
        deptManagerId: 'user-req-assy',
        deptHodId: 'user-req-assy',
        gpsTlGlId: 'user-req-assy',
        gpsTlGlIds: ['user-req-assy'],
        gpsDmId: 'user-req-assy',
        gpsHodId: 'user-req-assy',
        gpsHodIds: ['user-req-assy'],
        stage3ApprovalPolicy: 'ANY_ONE',
        stage5ApprovalPolicy: 'ANY_ONE',
        updatedAt: now
      }
    ],
    mockParts: [
      {
        id: 'part-1',
        gpsPartNumber: 'MOCK-GPS-001',
        descriptionSpec: 'Sample Part',
        category: 'Fasteners',
        defaultUnit: 'Nos',
        isActive: true
      }
    ],
    counters: { '1226': 5 },
    requests: [
      {
        id: 'req-sample-001',
        changeNo: 'GPS12260001',
        status: 'IN_APPROVAL',
        currentStage: 3,
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-10',
        purpose: 'Spec update',
        purposeOtherDetail: null,
        changingPoint: 'Min stock',
        requesterId: 'user-req-assy',
        requesterDeptId: 'dept-assy',
        requesterDepartmentName: 'Engine Assembly',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        rejectionBehavior: 'stop',
        submittedAt: now,
        finalApprovedAt: null,
        rejectedAt: null,
        createdAt: now,
        updatedAt: now,
        items: [
          {
            id: 'item-1',
            requestId: 'req-sample-001',
            slNo: 1,
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'Sample Part',
            presentValue: '10',
            proposedValue: '20',
            remarks: null
          }
        ],
        approvalStages: [
          {
            id: 'stage-3',
            requestId: 'req-sample-001',
            stageNumber: 3,
            stageName: 'GPS Department TL/GL',
            expectedRoleLabel: 'GPS Department TL/GL',
            assignedApproverId: 'user-req-assy',
            assignedApproverIds: ['user-req-assy'],
            approvalPolicy: 'ANY_ONE',
            status: 'PENDING',
            actedById: null,
            decision: null,
            comments: null,
            actedAt: null
          }
        ]
      }
    ],
    notifications: [
      {
        id: 'notif-1',
        requestId: 'req-sample-001',
        changeNo: 'GPS12260001',
        stageNumber: 1,
        eventType: 'SUBMISSION_CONFIRMATION',
        recipientEmail: 'alex.carter@gps-demo.invalid',
        recipientName: 'Alex Carter',
        subject: 'Submitted',
        messageBody: 'Submitted',
        deliveryChannel: 'DEV_PREVIEW_LOG',
        status: 'LOGGED',
        createdAt: now
      }
    ],
    auditEvents: [
      {
        id: 'audit-1',
        requestId: 'req-sample-001',
        changeNo: 'GPS12260001',
        actorId: 'user-req-assy',
        actorName: 'Alex Carter',
        actorRole: 'Production Engineer',
        action: 'REQUEST_SUBMITTED',
        summary: 'Submitted',
        metadataJson: null,
        createdAt: now
      }
    ]
  };
}

describe('importDevStoreData idempotent PostgreSQL importer', () => {
  it('imports all supported records and is idempotent on repeated runs', async () => {
    const { prisma, db } = createMockImportPrisma();
    const snapshot = buildSampleSnapshot();

    const first = await importDevStoreData(prisma, snapshot);
    expect(first.departments.created).toBe(1);
    expect(first.users.created).toBe(1);
    expect(first.authCredentials.created).toBe(1);
    expect(first.approvalMappings.created).toBe(1);
    expect(first.mockParts.created).toBe(1);
    expect(first.requests.created).toBe(1);
    expect(first.counters.created).toBe(1);
    expect(first.notifications.created).toBe(1);
    expect(first.auditEvents.created).toBe(1);
    expect(first.skippedEphemeral).toEqual({ authSessions: 1, passwordResetTokens: 1 });
    expect(db.counters[0].lastSerial).toBe(5);

    const second = await importDevStoreData(prisma, snapshot);
    expect(second.departments.skipped).toBe(1);
    expect(second.users.skipped).toBe(1);
    expect(second.authCredentials.skipped).toBe(1);
    expect(second.approvalMappings.skipped).toBe(1);
    expect(second.mockParts.skipped).toBe(1);
    expect(second.requests.skipped).toBe(1);
    expect(second.counters.unchanged).toBe(1);
    expect(second.notifications.skipped).toBe(1);
    expect(second.auditEvents.skipped).toBe(1);
    expect(db.requests).toHaveLength(1);
  });

  it('never decrements existing counters and skips conflicting Change Numbers', async () => {
    const { prisma, db } = createMockImportPrisma();
    db.counters.push({ periodMmYy: '1226', lastSerial: 12 });
    db.requests.push({ id: 'existing-other-req', changeNo: 'GPS12260001' });

    const summary = await importDevStoreData(prisma, buildSampleSnapshot());
    expect(summary.requests.conflicts).toBe(1);
    expect(summary.requests.created).toBe(0);
    expect(summary.counters.unchanged).toBe(1);
    expect(db.counters[0].lastSerial).toBe(12);
    expect(summary.warnings.some((w) => w.includes('GPS12260001'))).toBe(true);
  });

  it('supports dryRun without mutating any tables', async () => {
    const { prisma, db } = createMockImportPrisma();
    const summary = await importDevStoreData(prisma, buildSampleSnapshot(), { dryRun: true });
    expect(summary.dryRun).toBe(true);
    expect(summary.requests.created).toBe(1);
    expect(db.departments).toHaveLength(0);
    expect(db.requests).toHaveLength(0);
    expect(db.counters).toHaveLength(0);
  });

  it('handles malformed non-array fields safely with warnings', async () => {
    const { prisma } = createMockImportPrisma();
    const summary = await importDevStoreData(prisma, {
      departments: 'invalid' as any,
      requests: []
    });
    expect(summary.departments.created).toBe(0);
    expect(summary.warnings.some((w) => w.includes('Malformed JSON field "departments"'))).toBe(true);
  });
});
