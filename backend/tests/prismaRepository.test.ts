import { describe, expect, it, vi } from 'vitest';
import { PrismaRepository } from '../src/repositories/prismaRepository';

function createMockPrisma() {
  const state = {
    users: [
      {
        id: 'user-gps-tlgl',
        employeeCode: 'EMP3001',
        displayName: 'Hana Sato',
        email: 'hana.sato@gps-demo.invalid',
        roleTitle: 'GPS Dept TL / GL'
      },
      {
        id: 'user-gps-tlgl-2',
        employeeCode: 'EMP3004',
        displayName: 'Vikram Rao',
        email: 'vikram.rao@gps-demo.invalid',
        roleTitle: 'GPS Dept TL / GL'
      }
    ],
    credentials: new Map<string, any>(),
    sessions: new Map<string, any>(),
    resetTokens: new Map<string, any>(),
    mappings: new Map<string, any>(),
    counters: new Map<string, number>(),
    dropdownOptions: [] as any[],
    requests: [] as any[],
    rateLimits: new Map<string, { count: number; windowStart: Date; expiresAt: Date }>()
  };

  const prisma: any = {
    user: {
      findMany: vi.fn(async ({ where }: any) => {
        const ids: string[] = where?.id?.in ?? [];
        return state.users.filter((u) => ids.includes(u.id));
      })
    },
    authCredential: {
      findUnique: vi.fn(async ({ where }: any) => state.credentials.get(where.userId) ?? null),
      findFirst: vi.fn(async ({ where }: any) => {
        const target = where?.employeeCode?.equals?.trim().toUpperCase();
        for (const cred of state.credentials.values()) {
          if (cred.employeeCode.toUpperCase() === target) return cred;
        }
        return null;
      }),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const now = new Date();
        const existing = state.credentials.get(where.userId);
        const saved = existing
          ? { ...existing, ...update, updatedAt: now }
          : { id: `cred-${create.userId}`, ...create, updatedAt: now };
        state.credentials.set(where.userId, saved);
        return saved;
      })
    },
    authSession: {
      create: vi.fn(async ({ data }: any) => {
        const saved = { id: `sess-${state.sessions.size + 1}`, ...data };
        state.sessions.set(saved.tokenHash, saved);
        return saved;
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        const found = state.sessions.get(where.tokenHash);
        if (!found) return null;
        if (where.expiresAt?.gt && !(found.expiresAt > where.expiresAt.gt)) return null;
        return found;
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        if (where.tokenHash) {
          state.sessions.delete(where.tokenHash);
          return { count: 1 };
        }
        let count = 0;
        for (const [k, v] of state.sessions.entries()) {
          if (v.userId === where.userId && (!where.purpose || v.purpose === where.purpose)) {
            state.sessions.delete(k);
            count += 1;
          }
        }
        return { count };
      })
    },
    passwordResetToken: {
      create: vi.fn(async ({ data }: any) => {
        const created = {
          purpose: 'RESET',
          failedAttempts: 0,
          ...data
        };
        state.resetTokens.set(created.id, created);
        return created;
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        const matches: any[] = [];
        for (const t of state.resetTokens.values()) {
          if (
            t.userId === where.userId &&
            (where.purpose === undefined || t.purpose === where.purpose) &&
            (where.tokenHash === undefined || t.tokenHash === where.tokenHash) &&
            (where.usedAt === undefined || t.usedAt === where.usedAt) &&
            (!where.expiresAt?.gt || t.expiresAt > where.expiresAt.gt)
          ) {
            matches.push(t);
          }
        }
        matches.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matches[0] ?? null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const t = state.resetTokens.get(where.id);
        if (!t) throw new Error('Token not found');
        if (typeof data.failedAttempts?.increment === 'number') {
          t.failedAttempts = (t.failedAttempts ?? 0) + data.failedAttempts.increment;
        }
        return t;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const t of state.resetTokens.values()) {
          const matchesId = where.id === undefined || t.id === where.id;
          const matchesUser = where.userId === undefined || t.userId === where.userId;
          const matchesPurpose = where.purpose === undefined || t.purpose === where.purpose;
          const matchesUsedAt = where.usedAt === undefined || t.usedAt === where.usedAt;
          const matchesExpires =
            where.expiresAt?.gt === undefined || t.expiresAt > where.expiresAt.gt;
          if (matchesId && matchesUser && matchesPurpose && matchesUsedAt && matchesExpires) {
            if (data.usedAt !== undefined) t.usedAt = data.usedAt;
            count += 1;
          }
        }
        return { count };
      })
    },
    approvalMapping: {
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const now = new Date();
        const existing = state.mappings.get(where.departmentId);
        const saved = existing
          ? { ...existing, ...update, updatedAt: now }
          : { id: `map-${create.departmentId}`, ...create, updatedAt: now };
        state.mappings.set(where.departmentId, saved);
        return saved;
      }),
      findUnique: vi.fn(async ({ where }: any) => state.mappings.get(where.departmentId) ?? null),
      findMany: vi.fn(async () => Array.from(state.mappings.values()))
    },
    changeNoCounter: {
      findUnique: vi.fn(async ({ where }: any) =>
        state.counters.has(where.periodMmYy)
          ? { periodMmYy: where.periodMmYy, lastSerial: state.counters.get(where.periodMmYy) }
          : null
      ),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const serial = state.counters.has(where.periodMmYy) ? update.lastSerial : create.lastSerial;
        state.counters.set(where.periodMmYy, serial);
        return { periodMmYy: where.periodMmYy, lastSerial: serial };
      })
    },
    changeRequest: {
      findMany: vi.fn(async ({ where, select }: any) => {
        let rows = state.requests.slice();
        if (where?.changeNo?.startsWith) {
          rows = rows.filter((r) => (r.changeNo ?? '').startsWith(where.changeNo.startsWith));
        }
        if (where?.status) {
          rows = rows.filter((r) => r.status === where.status);
        }
        if (select?.changeNo) {
          return rows.map((r) => ({ changeNo: r.changeNo }));
        }
        return rows;
      }),
      findUnique: vi.fn(async ({ where }: any) => state.requests.find((r) => r.id === where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const found = state.requests.find((r) => r.id === where.id);
        if (!found) throw new Error('Not found');
        return found;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const r of state.requests) {
          if (
            r.id === where.id &&
            (where.status === undefined || r.status === where.status) &&
            (where.currentStage === undefined || r.currentStage === where.currentStage)
          ) {
            Object.assign(r, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      }),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const id = `req-${state.requests.length + 1}`;
        const created = {
          id,
          ...data,
          requester: { displayName: 'Alex Carter' },
          items: (data.items?.create ?? []).map((item: any, idx: number) => ({
            id: `item-${idx + 1}`,
            requestId: id,
            ...item
          })),
          approvalStages: (data.approvalStages?.create ?? []).map((s: any, idx: number) => ({
            id: `stage-${idx + 1}`,
            requestId: id,
            ...s,
            assignedApprover: state.users.find((u) => u.id === s.assignedApproverId) ?? null,
            actedBy: null
          })),
          finalApprovedAt: null,
          rejectedAt: null,
          createdAt: now,
          updatedAt: now
        };
        state.requests.push(created);
        return created;
      })
    },
    changePointItem: {
      deleteMany: vi.fn(async ({ where }: any) => {
        const req = state.requests.find((r) => r.id === where.requestId);
        if (req) req.items = [];
        return { count: 1 };
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const item of data) {
          const req = state.requests.find((r) => r.id === item.requestId);
          if (req) {
            req.items.push({ id: `item-${req.items.length + 1}`, ...item });
          }
        }
        return { count: data.length };
      })
    },
    approvalStageRecord: {
      findFirst: vi.fn(async ({ where }: any) => {
        for (const req of state.requests) {
          if (where?.request?.status?.not && req.status === where.request.status.not) continue;
          for (const s of req.approvalStages ?? []) {
            const orConds = where?.OR ?? [];
            const matched = orConds.some(
              (c: any) =>
                (c.assignedApproverId && s.assignedApproverId === c.assignedApproverId) ||
                (c.assignedApproverIds?.has &&
                  Array.isArray(s.assignedApproverIds) &&
                  s.assignedApproverIds.includes(c.assignedApproverIds.has))
            );
            if (matched) return { id: s.id };
          }
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const req = state.requests.find((r) => r.id === where.requestId_stageNumber.requestId);
        const stage = req.approvalStages.find(
          (s: any) => s.stageNumber === where.requestId_stageNumber.stageNumber
        );
        Object.assign(stage, data);
        return stage;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const req = state.requests.find((r) => r.id === where.requestId);
        let count = 0;
        for (const s of req?.approvalStages ?? []) {
          if (
            (where.stageNumber?.gt === undefined || s.stageNumber > where.stageNumber.gt) &&
            (where.status === undefined || s.status === where.status)
          ) {
            Object.assign(s, data);
            count += 1;
          }
        }
        return { count };
      })
    },
    dropdownOption: {
      createMany: vi.fn(async ({ data }: any) => {
        for (const row of data) {
          const exists = state.dropdownOptions.some(
            (o) => o.fieldKey === row.fieldKey && o.normalizedValue === row.normalizedValue
          );
          if (!exists) {
            const now = new Date();
            state.dropdownOptions.push({
              id: `dd-${state.dropdownOptions.length + 1}`,
              ...row,
              createdAt: now,
              updatedAt: now
            });
          }
        }
        return { count: data.length };
      }),
      findMany: vi.fn(async ({ where }: any) =>
        state.dropdownOptions.filter(
          (o) =>
            (where?.isActive === undefined || o.isActive === where.isActive) &&
            (!where?.fieldKey || o.fieldKey === where.fieldKey)
        )
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const key = where?.fieldKey_normalizedValue;
        if (!key) return null;
        return (
          state.dropdownOptions.find(
            (o) => o.fieldKey === key.fieldKey && o.normalizedValue === key.normalizedValue
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const created = {
          id: `dd-${state.dropdownOptions.length + 1}`,
          ...data,
          createdAt: now,
          updatedAt: now
        };
        state.dropdownOptions.push(created);
        return created;
      })
    },
    $transaction: vi.fn(async (fn: any) => fn(prisma)),
    $queryRaw: vi.fn(async (sqlQuery: any) => {
      const vals: any[] = sqlQuery?.values ?? [];
      const key = String(vals[0]);
      const now = vals[1] instanceof Date ? vals[1] : new Date(vals[1]);
      const newExpiresAt = vals[2] instanceof Date ? vals[2] : new Date(vals[2]);
      const existing = state.rateLimits.get(key);
      if (!existing || existing.expiresAt <= now) {
        const fresh = { count: 1, windowStart: now, expiresAt: newExpiresAt };
        state.rateLimits.set(key, fresh);
        return [fresh];
      }
      existing.count += 1;
      return [existing];
    })
  };

  return { prisma, state };
}

describe('PrismaRepository PostgreSQL readiness behavior', () => {
  it('persists auth credentials, sessions, and password reset tokens via Prisma models', async () => {
    const { prisma } = createMockPrisma();
    const repo = new PrismaRepository(prisma);
    const futureIso = new Date(Date.now() + 60_000).toISOString();

    const savedCred = await repo.upsertAuthCredential({
      userId: 'user-gps-tlgl',
      employeeCode: 'EMP3001',
      passwordHash: 'hash-1',
      isActivated: true,
      activatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    expect(savedCred.isActivated).toBe(true);

    const byCode = await repo.getAuthCredentialByEmployeeCode('emp3001');
    expect(byCode?.userId).toBe('user-gps-tlgl');

    await repo.createAuthSession({
      tokenHash: 'tok-abc',
      userId: 'user-gps-tlgl',
      authMode: 'password',
      purpose: 'SESSION',
      createdAt: new Date().toISOString(),
      expiresAt: futureIso
    });
    expect((await repo.getAuthSessionByTokenHash('tok-abc'))?.userId).toBe('user-gps-tlgl');

    await repo.deleteAuthSessionsForUser('user-gps-tlgl', 'SESSION');
    expect(await repo.getAuthSessionByTokenHash('tok-abc')).toBeNull();

    await repo.createPasswordResetToken({
      id: 'rst-1',
      userId: 'user-gps-tlgl',
      employeeCode: 'EMP3001',
      purpose: 'RESET',
      tokenHash: 'rst-hash',
      failedAttempts: 0,
      expiresAt: futureIso,
      usedAt: null,
      createdAt: new Date().toISOString()
    });
    expect((await repo.findLatestActiveVerificationToken('user-gps-tlgl', 'RESET'))?.id).toBe('rst-1');

    // Lockout after 5 failed attempts
    for (let i = 1; i <= 4; i++) {
      const attempt = await repo.incrementVerificationFailedAttempts('rst-1', 5);
      expect(attempt).toEqual({ failedAttempts: i, invalidated: false });
    }
    const fifth = await repo.incrementVerificationFailedAttempts('rst-1', 5);
    expect(fifth).toEqual({ failedAttempts: 5, invalidated: true });
    expect(await repo.findLatestActiveVerificationToken('user-gps-tlgl', 'RESET')).toBeNull();

    // Atomic single-use consume
    await repo.createPasswordResetToken({
      id: 'act-1',
      userId: 'user-gps-tlgl',
      employeeCode: 'EMP3001',
      purpose: 'ACTIVATION',
      tokenHash: 'act-hash',
      failedAttempts: 0,
      expiresAt: futureIso,
      usedAt: null,
      createdAt: new Date().toISOString()
    });
    expect(await repo.consumeVerificationTokenIfValid('act-1')).toBe(true);
    expect(await repo.consumeVerificationTokenIfValid('act-1')).toBe(false);

    // Rate limiting persistence
    const baseNow = new Date('2026-06-01T10:00:00.000Z');
    const r1 = await repo.consumeAuthRateLimit({
      key: 'login:ip:10.0.0.1',
      maxAttempts: 2,
      windowMs: 60_000,
      now: baseNow
    });
    const r2 = await repo.consumeAuthRateLimit({
      key: 'login:ip:10.0.0.1',
      maxAttempts: 2,
      windowMs: 60_000,
      now: baseNow
    });
    const r3 = await repo.consumeAuthRateLimit({
      key: 'login:ip:10.0.0.1',
      maxAttempts: 2,
      windowMs: 60_000,
      now: baseNow
    });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    const rAfterWindow = await repo.consumeAuthRateLimit({
      key: 'login:ip:10.0.0.1',
      maxAttempts: 2,
      windowMs: 60_000,
      now: new Date(baseNow.getTime() + 61_000)
    });
    expect(rAfterWindow.allowed).toBe(true);
    expect(rAfterWindow.remaining).toBe(1);
  });

  it('persists multi-approver mappings, hydrated stage approvers, and inbox matching', async () => {
    const { prisma } = createMockPrisma();
    const repo = new PrismaRepository(prisma);

    const mapping = await repo.upsertApprovalMapping('dept-assy', {
      deptManagerId: 'user-mgr-assy',
      deptHodId: 'user-hod-assy',
      gpsTlGlId: 'user-gps-tlgl',
      gpsTlGlIds: ['user-gps-tlgl', 'user-gps-tlgl-2', 'user-gps-tlgl'],
      gpsDmId: 'user-gps-dm',
      gpsHodId: 'user-gps-hod',
      gpsHodIds: ['user-gps-hod', 'user-gps-mgr'],
      stage3ApprovalPolicy: 'ALL_REQUIRED',
      stage5ApprovalPolicy: 'ANY_ONE'
    });
    expect(mapping.gpsTlGlIds).toEqual(['user-gps-tlgl', 'user-gps-tlgl-2']);
    expect(mapping.stage3ApprovalPolicy).toBe('ALL_REQUIRED');

    const created = await repo.createRequest({
      changeNo: null,
      status: 'IN_APPROVAL',
      currentStage: 3,
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Block',
      operation: 'OP-10',
      purpose: 'Spec update',
      purposeOtherDetail: null,
      changingPoint: 'Stock min qty',
      requesterId: 'user-req-assy',
      requesterDeptId: 'dept-assy',
      requesterDepartmentName: 'Engine Assembly',
      requesterPicEmail: 'alex.carter@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: new Date().toISOString(),
      items: [],
      approvalStages: [
        {
          stageNumber: 3,
          stageName: 'GPS Department TL/GL',
          expectedRoleLabel: 'GPS Department TL/GL',
          assignedApproverId: 'user-gps-tlgl',
          assignedApproverIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
          approvalPolicy: 'ALL_REQUIRED',
          stageApprovals: [],
          status: 'PENDING',
          actedById: null,
          decision: null,
          comments: null,
          actedAt: null
        }
      ]
    });
    expect(created.approvalStages[0].assignedApprovers).toHaveLength(2);

    // Both Stage 3 approvers see it before acting
    expect(await repo.listRequests({ assignedApproverId: 'user-gps-tlgl-2' })).toHaveLength(1);

    // After approver 1 records an ALL_REQUIRED partial approval via recordPartialStageApproval, approver 1 leaves inbox while approver 2 stays
    await repo.recordPartialStageApproval({
      requestId: created.id,
      expectedStage: 3,
      decision: {
        actorId: 'user-gps-tlgl',
        actorName: 'Hana Sato',
        actorEmployeeCode: 'EMP3001',
        actorRole: 'GPS Dept TL',
        stageRoleTag: 'TL',
        decision: 'APPROVE',
        comments: 'Checked',
        actedAt: new Date().toISOString()
      }
    });
    expect(await repo.listRequests({ assignedApproverId: 'user-gps-tlgl' })).toHaveLength(0);
    expect(await repo.listRequests({ assignedApproverId: 'user-gps-tlgl-2' })).toHaveLength(1);

    // Duplicate partial approval by same actor is rejected atomically
    await expect(
      repo.recordPartialStageApproval({
        requestId: created.id,
        expectedStage: 3,
        decision: {
          actorId: 'user-gps-tlgl',
          actorName: 'Hana Sato',
          actorEmployeeCode: 'EMP3001',
          actorRole: 'GPS Dept TL',
          stageRoleTag: 'TL',
          decision: 'APPROVE',
          comments: 'Duplicate',
          actedAt: new Date().toISOString()
        }
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_APPROVAL' });
  });

  it('computes transactional Change No. serials from both counter and existing ChangeRequest rows across months and resets on new year', async () => {
    const { prisma, state } = createMockPrisma();
    const repo = new PrismaRepository(prisma);
    state.requests.push({ changeNo: 'GPS0120260113', status: 'IN_APPROVAL', approvalStages: [], items: [] });

    // Continues across months within 2026
    const serial1 = await repo.nextChangeNoSerial('2026');
    const serial2 = await repo.nextChangeNoSerial('2026');
    expect(serial1).toBe(114);
    expect(serial2).toBe(115);

    // Resets to 1 when 2027 begins (ignoring legacy MMYY or 2026 numbers)
    const serial2027 = await repo.nextChangeNoSerial('2027');
    expect(serial2027).toBe(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });

  it('persists and deduplicates user-managed dropdown options via Prisma DropdownOption model', async () => {
    const { prisma } = createMockPrisma();
    const repo = new PrismaRepository(prisma);

    const defaults = await repo.listDropdownOptions('DIVISION');
    expect(defaults.map((o) => o.value)).toEqual(['GD', 'TNGA', 'Common']);

    const created = await repo.createDropdownOption({
      fieldKey: 'DIVISION',
      value: 'EV   Battery',
      createdById: 'user-req-assy'
    });
    expect(created.value).toBe('EV Battery');
    expect(created.normalizedValue).toBe('EV BATTERY');

    await expect(
      repo.createDropdownOption({
        fieldKey: 'DIVISION',
        value: 'ev battery',
        createdById: 'user-req-assy'
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_DROPDOWN_OPTION' });
  });

  it('refuses silent fallback when DATA_STORE is prisma and DATABASE_URL is missing', async () => {
    const { env } = await import('../src/config/env');
    const { createDataRepository } = await import('../src/repositories/storeFactory');
    const prevStore = env.DATA_STORE;
    const prevUrl = env.DATABASE_URL;
    try {
      (env as any).DATA_STORE = 'prisma';
      (env as any).DATABASE_URL = '';
      await expect(createDataRepository()).rejects.toThrow(/DATABASE_URL is missing/);
    } finally {
      (env as any).DATA_STORE = prevStore;
      (env as any).DATABASE_URL = prevUrl;
    }
  });

  it('blocks local-json storage when NODE_ENV is production', async () => {
    const { env } = await import('../src/config/env');
    const { createDataRepository } = await import('../src/repositories/storeFactory');
    const prevNodeEnv = env.NODE_ENV;
    const prevStore = env.DATA_STORE;
    try {
      (env as any).NODE_ENV = 'production';
      (env as any).DATA_STORE = 'local-json';
      await expect(createDataRepository()).rejects.toThrow(/NODE_ENV="production"/);
    } finally {
      (env as any).NODE_ENV = prevNodeEnv;
      (env as any).DATA_STORE = prevStore;
    }
  });

  it('constructs PostgreSQL date-range filters cleanly and enforces transactional Stage 1-2 editing and Stage 2->3 freeze', async () => {
    const { prisma } = createMockPrisma();
    const repo = new PrismaRepository(prisma);

    const fromDate = new Date('2026-12-01T00:00:00.000Z');
    const toDate = new Date('2026-12-18T23:59:59.999Z');
    await repo.listRequests({ search: 'MOCK', fromDate, toDate });
    const lastCall = prisma.changeRequest.findMany.mock.calls.at(-1)?.[0];
    expect(lastCall.where.OR).toBeDefined();
    expect(lastCall.where.AND).toEqual([
      {
        OR: [
          { submittedAt: { not: null, gte: fromDate, lte: toDate } },
          { submittedAt: null, createdAt: { gte: fromDate, lte: toDate } }
        ]
      }
    ]);

    const created = await repo.createRequest({
      changeNo: null,
      status: 'IN_APPROVAL',
      currentStage: 2,
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Head',
      operation: 'OP-10',
      purpose: 'Initial',
      purposeOtherDetail: null,
      changingPoint: 'Point',
      requesterId: 'user-req-assy',
      requesterDeptId: 'dept-assy',
      requesterDepartmentName: 'Engine Assembly',
      requesterPicEmail: 'alex.carter@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: new Date().toISOString(),
      items: [],
      approvalStages: [
        {
          stageNumber: 1,
          stageName: "Requester's Department Manager",
          expectedRoleLabel: "Requester's Department Manager",
          assignedApproverId: 'user-mgr-assy',
          assignedApproverIds: ['user-mgr-assy'],
          status: 'APPROVED',
          actedById: 'user-mgr-assy',
          decision: 'APPROVE',
          comments: null,
          actedAt: new Date().toISOString()
        },
        {
          stageNumber: 2,
          stageName: "Requester's Department HOD",
          expectedRoleLabel: "Requester's Department HOD",
          assignedApproverId: 'user-hod-assy',
          assignedApproverIds: ['user-hod-assy'],
          status: 'PENDING',
          actedById: null,
          decision: null,
          comments: null,
          actedAt: null
        },
        {
          stageNumber: 3,
          stageName: 'GPS Department TL/GL',
          expectedRoleLabel: 'GPS Department TL/GL',
          assignedApproverId: 'user-gps-tlgl',
          assignedApproverIds: ['user-gps-tlgl'],
          status: 'WAITING',
          actedById: null,
          decision: null,
          comments: null,
          actedAt: null
        }
      ]
    });

    // Stage 2 edit succeeds transactionally
    const edited = await repo.updateRequestDetailsAtStage(created.id, 2, {
      requestType: 'Change',
      locationDivision: 'TNGA',
      line: 'Block',
      operation: 'OP-20 Edited',
      purpose: 'Updated purpose',
      purposeOtherDetail: null,
      changingPoint: 'Updated point',
      items: [
        {
          slNo: 1,
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
          presentValue: '10 Nos',
          proposedValue: '20 Nos',
          remarks: null
        }
      ]
    });
    expect(edited.operation).toBe('OP-20 Edited');
    expect(edited.items).toHaveLength(1);

    // Stage 2 approval transition moves atomically to Stage 3
    const transitioned = await repo.commitStageTransition({
      requestId: created.id,
      expectedStage: 2,
      actedStagePatch: {
        status: 'APPROVED',
        actedById: 'user-hod-assy',
        decision: 'APPROVE',
        actedAt: new Date().toISOString()
      },
      nextStageNumber: 3,
      nextStagePatch: { status: 'PENDING' },
      requestPatch: { currentStage: 3 }
    });
    expect(transitioned.currentStage).toBe(3);

    // Subsequent Stage 2 edit fails transactionally with REQUEST_FROZEN
    await expect(
      repo.updateRequestDetailsAtStage(created.id, 2, {
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'Blocked',
        purpose: 'Blocked',
        purposeOtherDetail: null,
        changingPoint: 'Blocked',
        items: []
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'REQUEST_FROZEN' });
  });

  it('pushes visibleTo/excludeDrafts filters, checks hasUserAssignedNonDraftStage with findFirst, and loads listUsersByIds cleanly', async () => {
    const { prisma, state } = createMockPrisma();
    state.users[0] = { ...state.users[0], systemRole: 'GPS_TL_GL', department: { id: 'dept-gps', code: '137', name: 'PC - GPS', isGpsDepartment: true } };
    const repo = new PrismaRepository(prisma);

    // listUsersByIds queries only requested IDs
    const loadedUsers = await repo.listUsersByIds(['user-gps-tlgl']);
    expect(loadedUsers).toHaveLength(1);
    expect(loadedUsers[0].employeeCode).toBe('EMP3001');

    // visibleTo + excludeDrafts populate Prisma where.AND without overwriting search where.OR
    const fromDate = new Date('2026-12-01T00:00:00.000Z');
    await repo.listRequests({
      search: 'XSFT35',
      fromDate,
      excludeDrafts: true,
      visibleTo: { userId: 'user-req-1', accessibleDeptIds: ['dept-is'] }
    });
    const whereArg = prisma.changeRequest.findMany.mock.calls.at(-1)?.[0].where;
    expect(whereArg.OR).toBeDefined();
    expect(whereArg.AND.some((c: any) => c.status?.not === 'DRAFT')).toBe(true);
    expect(whereArg.AND.some((c: any) => Array.isArray(c.OR) && c.OR[0]?.requesterId === 'user-req-1')).toBe(true);

    // hasUserAssignedNonDraftStage uses fast findFirst instead of full listRequests
    expect(await repo.hasUserAssignedNonDraftStage('user-gps-tlgl')).toBe(false);
    await repo.createRequest({
      changeNo: null,
      status: 'IN_APPROVAL',
      currentStage: 1,
      requestType: 'Change',
      locationDivision: 'Common',
      line: 'Common',
      operation: 'OP-1',
      purpose: 'Test',
      purposeOtherDetail: null,
      changingPoint: 'Test',
      requesterId: 'user-req-1',
      requesterDeptId: 'dept-is',
      requesterDepartmentName: 'INFORMATION SYSTEMS',
      requesterPicEmail: 'req@company.example',
      rejectionBehavior: 'stop',
      submittedAt: new Date().toISOString(),
      items: [],
      approvalStages: [
        {
          stageNumber: 1,
          stageName: 'Dept Mgr',
          expectedRoleLabel: 'Dept Mgr',
          assignedApproverId: 'user-gps-tlgl',
          assignedApproverIds: ['user-gps-tlgl'],
          approvalPolicy: 'ANY_ONE',
          stageApprovals: [],
          status: 'PENDING',
          actedById: null,
          actedByEmployeeCode: null,
          actedByRole: null,
          decision: null,
          comments: null,
          actedAt: null
        }
      ]
    });
    expect(await repo.hasUserAssignedNonDraftStage('user-gps-tlgl')).toBe(true);
  });

  it('allocates Change No. atomically inside commitStageTransition, rolls back counter on mid-transaction error, and retries P2034 safely', async () => {
    const { prisma, state } = createMockPrisma();
    // Wrap $transaction with real rollback semantics for state + optional failure/conflict injection
    let failOnStageUpdate = false;
    let injectP2034Attempts = 0;
    prisma.$transaction = vi.fn(async (fn: any) => {
      if (injectP2034Attempts > 0) {
        injectP2034Attempts -= 1;
        const conflictErr: any = new Error('Serialization failure');
        conflictErr.code = 'P2034';
        throw conflictErr;
      }
      const snapshot = structuredClone({
        counters: Array.from(state.counters.entries()),
        requests: state.requests
      });
      try {
        return await fn(prisma);
      } catch (err) {
        state.counters = new Map(snapshot.counters);
        state.requests = snapshot.requests;
        throw err;
      }
    });
    const origStageUpdate = prisma.approvalStageRecord.update;
    prisma.approvalStageRecord.update = vi.fn(async (args: any) => {
      if (failOnStageUpdate) {
        throw new Error('Simulated PostgreSQL failure after counter upsert');
      }
      return origStageUpdate(args);
    });

    const repo = new PrismaRepository(prisma);
    state.requests.push({ changeNo: 'GPS0120260113', status: 'FINAL_APPROVED', approvalStages: [], items: [] });

    const createStage3PendingReq = async (suffix: string) =>
      repo.createRequest({
        changeNo: null,
        status: 'IN_APPROVAL',
        currentStage: 3,
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: `OP-${suffix}`,
        purpose: 'Atomic Prisma test',
        purposeOtherDetail: null,
        changingPoint: 'Point',
        requesterId: 'user-req-assy',
        requesterDeptId: 'dept-assy',
        requesterDepartmentName: 'Engine Assembly',
        requesterPicEmail: 'alex@gps-demo.invalid',
        rejectionBehavior: 'stop',
        submittedAt: new Date().toISOString(),
        items: [],
        approvalStages: [
          {
            stageNumber: 3,
            stageName: 'GPS Department TL/GL',
            expectedRoleLabel: 'GPS Department TL/GL',
            assignedApproverId: 'user-gps-tlgl',
            assignedApproverIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
            approvalPolicy: 'ALL_REQUIRED',
            stageApprovals: [],
            status: 'PENDING',
            actedById: null,
            decision: null,
            comments: null,
            actedAt: null
          },
          {
            stageNumber: 4,
            stageName: 'GPS Department Deputy Manager (DM)',
            expectedRoleLabel: 'GPS Department Deputy Manager (DM)',
            assignedApproverId: 'user-gps-dm',
            assignedApproverIds: ['user-gps-dm'],
            approvalPolicy: 'ANY_ONE',
            stageApprovals: [],
            status: 'WAITING',
            actedById: null,
            decision: null,
            comments: null,
            actedAt: null
          }
        ]
      });

    // 1. Mid-transaction failure rolls back BOTH ChangeNoCounter and ChangeRequest (zero gap!)
    const req1 = await createStage3PendingReq('1');
    failOnStageUpdate = true;
    await expect(
      repo.commitStageTransition({
        requestId: req1.id,
        expectedStage: 3,
        actedStagePatch: { status: 'APPROVED', decision: 'APPROVE', actedAt: new Date().toISOString() },
        nextStageNumber: 4,
        nextStagePatch: { status: 'PENDING' },
        requestPatch: { currentStage: 4 },
        allocateChangeNo: { yearKey: '2026', mmYyyy: '012026' }
      })
    ).rejects.toThrow(/Simulated PostgreSQL failure/);

    expect(state.counters.get('2026')).toBeUndefined();
    expect((await repo.getRequestById(req1.id))?.changeNo).toBeNull();
    expect(await repo.peekChangeNoSerial('2026')).toBe(114);

    // 2. Retry succeeds cleanly in one atomic transaction with serial 0114
    failOnStageUpdate = false;
    const txCallsBefore = prisma.$transaction.mock.calls.length;
    const committed1 = await repo.commitStageTransition({
      requestId: req1.id,
      expectedStage: 3,
      actedStagePatch: { status: 'APPROVED', decision: 'APPROVE', actedAt: new Date().toISOString() },
      nextStageNumber: 4,
      nextStagePatch: { status: 'PENDING' },
      requestPatch: { currentStage: 4 },
      allocateChangeNo: { yearKey: '2026', mmYyyy: '012026' }
    });
    expect(prisma.$transaction.mock.calls.length - txCallsBefore).toBe(1);
    expect(committed1.changeNo).toBe('GPS0120260114');
    expect(committed1.currentStage).toBe(4);
    expect(state.counters.get('2026')).toBe(114);

    // 3. P2034 serialization conflict retries automatically and allocates 0115 cleanly in February
    const req2 = await createStage3PendingReq('2');
    injectP2034Attempts = 2;
    const committed2 = await repo.commitStageTransition({
      requestId: req2.id,
      expectedStage: 3,
      actedStagePatch: { status: 'APPROVED', decision: 'APPROVE', actedAt: new Date().toISOString() },
      nextStageNumber: 4,
      nextStagePatch: { status: 'PENDING' },
      requestPatch: { currentStage: 4 },
      allocateChangeNo: { yearKey: '2026', mmYyyy: '022026' }
    });
    expect(committed2.changeNo).toBe('GPS0220260115');
    expect(injectP2034Attempts).toBe(0);

    // 4. Calendar year reset inside atomic commitStageTransition
    const req3 = await createStage3PendingReq('3');
    const committed3 = await repo.commitStageTransition({
      requestId: req3.id,
      expectedStage: 3,
      actedStagePatch: { status: 'APPROVED', decision: 'APPROVE', actedAt: new Date().toISOString() },
      nextStageNumber: 4,
      nextStagePatch: { status: 'PENDING' },
      requestPatch: { currentStage: 4 },
      allocateChangeNo: { yearKey: '2027', mmYyyy: '012027' }
    });
    expect(committed3.changeNo).toBe('GPS0120270001');
  });
});
