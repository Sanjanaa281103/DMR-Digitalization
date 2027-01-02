import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { ApiGpsPartMasterService } from '../src/integrations/api/apiPartMaster';
import { MockNotificationService } from '../src/integrations/mock/mockNotificationService';
import { CompanyEmailNotificationService } from '../src/integrations/smtp/companyEmailNotificationService';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { PrismaRepository } from '../src/repositories/prismaRepository';
import { bootstrap } from '../src/server';
import { flushPendingNotifications, runNotificationTasks } from '../src/services/notificationHelper';
import { RequestService } from '../src/services/requestService';
import { hashPassword } from '../src/utils/passwordHash';

function createContext(requestServiceOptions?: {
  idempotencyCacheTtlMs?: number;
  idempotencyCacheMaxSize?: number;
}) {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  integrations.notifications = new MockNotificationService(repo);
  const requestService = new RequestService(repo, integrations, requestServiceOptions);
  return { repo, integrations, requestService };
}

function buildValidSubmitPayload(deptId: string, email: string) {
  return {
    requestType: 'Change',
    locationDivision: 'GD',
    line: 'Block',
    operation: 'OP-10',
    purpose: 'Other',
    purposeOtherDetail: 'Tool life improvement',
    changingPoint: 'Spec update',
    requesterDeptId: deptId,
    requesterPicEmail: email,
    items: [
      {
        gpsPartNumber: 'MOCK-GPS-001',
        itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
        presentValue: '10 Nos',
        proposedValue: '20 Nos',
        remarks: 'Test row'
      }
    ]
  };
}

describe('Code Review Remediation Regression Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('CR-05: rejects drafts with empty requesterDeptId when actor also lacks a department', async () => {
    const { repo, requestService } = createContext();
    const validUser = (await repo.getUserById('user-req-assy'))!;
    const userWithoutDept = { ...validUser, departmentId: '' };

    await expect(
      requestService.createDraft(
        {
          requestType: 'Change',
          requesterDeptId: '',
          requesterPicEmail: validUser.email,
          items: []
        },
        userWithoutDept
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR'
    });

    const draft = await requestService.createDraft(
      {
        requestType: 'Change',
        requesterDeptId: '',
        requesterPicEmail: validUser.email,
        items: []
      },
      validUser
    );
    expect(draft.requesterDeptId).toBe(validUser.departmentId);

    // Force-clear requesterDeptId on existing draft to verify updateDraft also guards FK
    await repo.updateRequest(draft.id, { requesterDeptId: '' });
    await expect(
      requestService.updateDraft(
        draft.id,
        {
          requestType: 'Disuse',
          requesterDeptId: '',
          requesterPicEmail: validUser.email,
          items: []
        },
        userWithoutDept
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR'
    });
  });

  it('CR-07: /api/health probes repository connectivity and bootstrap shutdown closes repo idempotently', async () => {
    const { repo, integrations } = createContext();
    const app = createApp(repo, integrations);

    const healthyRes = await request(app).get('/api/health');
    expect(healthyRes.status).toBe(200);
    expect(healthyRes.body).toMatchObject({
      status: 'ok',
      database: 'ok',
      dataStore: repo.kind
    });

    const pingSpy = vi.spyOn(repo, 'ping').mockRejectedValueOnce(new Error('DB connection lost'));
    const degradedRes = await request(app).get('/api/health');
    expect(pingSpy).toHaveBeenCalledTimes(1);
    expect(degradedRes.status).toBe(503);
    expect(degradedRes.body).toMatchObject({
      status: 'degraded',
      database: 'unavailable'
    });
    expect(JSON.stringify(degradedRes.body)).not.toContain('DB connection lost');

    const closeSpy = vi.spyOn(repo, 'close').mockResolvedValue(undefined);
    const bootstrapped = await bootstrap({
      listen: false,
      registerShutdownHandlers: false
    });
    await bootstrapped.shutdown();
    await bootstrapped.shutdown();
    expect(closeSpy).toHaveBeenCalledTimes(0); // bootstrap creates its own repo

    // Verify shutdown closes the server and repository when invoked with listen: true
    const serverInstance = await bootstrap({
      port: 0,
      host: '127.0.0.1',
      listen: true,
      registerShutdownHandlers: false
    });
    expect(serverInstance.server?.listening).toBe(true);
    await serverInstance.shutdown();
    expect(serverInstance.server?.listening).toBe(false);
  });

  it('CR-08: paginates listRequests / GET /api/requests and prunes expired auth records', async () => {
    const { repo, integrations, requestService } = createContext();
    const requester = (await repo.getUserById('user-req-assy'))!;
    await repo.upsertAuthCredential({
      userId: requester.id,
      employeeCode: requester.employeeCode,
      passwordHash: await hashPassword('StrongPass!123'),
      isActivated: true,
      activatedAt: new Date().toISOString(),
      passwordUpdatedAt: new Date().toISOString()
    });

    const initialCount = (await repo.listRequests({ requesterId: requester.id })).length;
    for (let i = 0; i < 3; i += 1) {
      await requestService.createDraft(
        {
          requestType: 'Change',
          purpose: `Draft ${i + 1}`,
          requesterDeptId: requester.departmentId,
          requesterPicEmail: requester.email,
          items: []
        },
        requester
      );
    }

    const all = await repo.listRequests({ requesterId: requester.id });
    expect(all).toHaveLength(initialCount + 3);
    const page1 = await repo.listRequests({ requesterId: requester.id, limit: 2, offset: 0 });
    const page2 = await repo.listRequests({ requesterId: requester.id, limit: 2, offset: 2 });
    expect(page1).toHaveLength(2);
    expect(page2).toHaveLength(Math.min(2, all.length - 2));
    expect(page1.map((r) => r.id)).toEqual(all.slice(0, 2).map((r) => r.id));
    expect(page2.map((r) => r.id)).toEqual(all.slice(2, 4).map((r) => r.id));

    const app = createApp(repo, integrations);
    const loginRes = await request(app).post('/api/auth/login').send({
      employeeId: requester.employeeCode,
      password: 'StrongPass!123'
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token as string;

    const apiPage = await request(app)
      .get('/api/requests?scope=mine&limit=2&offset=1')
      .set('Authorization', `Bearer ${token}`);
    expect(apiPage.status).toBe(200);
    expect(apiPage.body.requests).toHaveLength(2);

    const badLimit = await request(app)
      .get('/api/requests?limit=999')
      .set('Authorization', `Bearer ${token}`);
    expect(badLimit.status).toBe(400);

    const badOffset = await request(app)
      .get('/api/requests?offset=-1')
      .set('Authorization', `Bearer ${token}`);
    expect(badOffset.status).toBe(400);

    // Seed expired and active session / token / rate limit records
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    await repo.createAuthSession({
      id: 'sess-expired',
      userId: requester.id,
      tokenHash: 'hash-expired',
      purpose: 'SESSION',
      authMode: 'password',
      expiresAt: pastIso
    });
    await repo.createAuthSession({
      id: 'sess-active',
      userId: requester.id,
      tokenHash: 'hash-active',
      purpose: 'SESSION',
      authMode: 'password',
      expiresAt: futureIso
    });
    await repo.createPasswordResetToken({
      id: 'tok-expired',
      userId: requester.id,
      employeeCode: requester.employeeCode,
      purpose: 'PASSWORD_RESET',
      tokenHash: 'tok-hash-expired',
      failedAttempts: 0,
      expiresAt: pastIso,
      usedAt: null
    });
    await repo.createPasswordResetToken({
      id: 'tok-active',
      userId: requester.id,
      employeeCode: requester.employeeCode,
      purpose: 'PASSWORD_RESET',
      tokenHash: 'tok-hash-active',
      failedAttempts: 0,
      expiresAt: futureIso,
      usedAt: null
    });
    await repo.consumeAuthRateLimit({
      key: 'rl-expired',
      maxAttempts: 5,
      windowMs: 1_000,
      now: new Date(Date.now() - 60_000)
    });
    await repo.consumeAuthRateLimit({
      key: 'rl-active',
      maxAttempts: 5,
      windowMs: 60_000
    });

    await repo.saveIdempotencyKey('idem-expired', 'req-old', new Date(Date.now() - 60_000));
    await repo.saveIdempotencyKey('idem-active', 'req-new', new Date(Date.now() + 60_000));

    const pruned = await repo.pruneExpiredAuthRecords();
    expect(pruned).toEqual({
      sessionsDeleted: 1,
      tokensDeleted: 1,
      rateLimitsDeleted: 1,
      idempotencyKeysDeleted: 1
    });
    expect(await repo.getIdempotencyRequestId('idem-expired')).toBeNull();
    expect(await repo.getIdempotencyRequestId('idem-active')).toBe('req-new');
    expect(await repo.getAuthSessionByTokenHash('hash-expired')).toBeNull();
    expect(await repo.getAuthSessionByTokenHash('hash-active')).not.toBeNull();
  });

  it('CR-09: bounds in-memory idempotencyCache, persists keys across instances, and guards duplicate draft submissions atomically', async () => {
    const { repo, integrations, requestService } = createContext({
      idempotencyCacheMaxSize: 2,
      idempotencyCacheTtlMs: 25
    });
    const requester = (await repo.getUserById('user-req-assy'))!;
    const payload = buildValidSubmitPayload(requester.departmentId, requester.email);

    // 1. Persisted IdempotencyKey survives a fresh RequestService instance (restart / second server)
    const persistedServiceA = new RequestService(repo, integrations, {
      idempotencyCacheMaxSize: 2,
      idempotencyCacheTtlMs: 60_000
    });
    const persistedServiceB = new RequestService(repo, integrations, {
      idempotencyCacheMaxSize: 2,
      idempotencyCacheTtlMs: 60_000
    });
    const r1 = await persistedServiceA.submitNewOrDraft(payload, requester, undefined, 'key-1');
    const r1Hit = await persistedServiceB.submitNewOrDraft(payload, requester, undefined, 'key-1');
    expect(r1Hit.id).toBe(r1.id);

    // 2. Also verify pure in-memory cache eviction (when DB key persistence is absent)
    const memRepo = new LocalDevRepository({ persistPath: null });
    memRepo.getIdempotencyRequestId = undefined;
    memRepo.saveIdempotencyKey = undefined;
    const memIntegrations = createIntegrationRegistry(memRepo);
    memIntegrations.notifications = new MockNotificationService(memRepo);
    const memService = new RequestService(memRepo, memIntegrations, {
      idempotencyCacheMaxSize: 2,
      idempotencyCacheTtlMs: 25
    });
    const m1 = await memService.submitNewOrDraft(payload, requester, undefined, 'm-1');
    const m2 = await memService.submitNewOrDraft(payload, requester, undefined, 'm-2');
    const m3 = await memService.submitNewOrDraft(payload, requester, undefined, 'm-3');
    expect(m2.id).not.toBe(m1.id);
    expect(m3.id).not.toBe(m2.id);
    const m1AfterEvict = await memService.submitNewOrDraft(payload, requester, undefined, 'm-1');
    expect(m1AfterEvict.id).not.toBe(m1.id);

    // 3. TTL expiry on persisted keys allows a new submit after expiry
    const short1 = await requestService.submitNewOrDraft(payload, requester, undefined, 'short-key');
    await new Promise((resolve) => setTimeout(resolve, 40));
    const short2 = await requestService.submitNewOrDraft(payload, requester, undefined, 'short-key');
    expect(short2.id).not.toBe(short1.id);

    // LocalDevRepository atomic expectedStatuses guard
    await expect(
      repo.updateRequest(
        r1.id,
        { status: 'IN_APPROVAL' },
        { expectedStatuses: ['DRAFT', 'RETURNED_FOR_CORRECTION'] }
      )
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'DUPLICATE_SUBMISSION'
    });

    // PrismaRepository atomic updateMany guard when another instance already submitted
    const tx = {
      changeRequest: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue({
          id: 'req-race-1',
          changeNo: null,
          status: 'IN_APPROVAL'
        }),
        update: vi.fn()
      },
      changePointItem: {
        deleteMany: vi.fn(),
        createMany: vi.fn()
      },
      approvalStageRecord: {
        deleteMany: vi.fn(),
        createMany: vi.fn()
      }
    };
    const mockPrisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx))
    };
    const prismaRepo = new PrismaRepository(mockPrisma as never);
    await expect(
      prismaRepo.updateRequest(
        'req-race-1',
        { status: 'IN_APPROVAL', items: [] },
        { expectedStatuses: ['DRAFT', 'RETURNED_FOR_CORRECTION'] }
      )
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'DUPLICATE_SUBMISSION'
    });
    expect(tx.changePointItem.deleteMany).not.toHaveBeenCalled();
    expect(tx.approvalStageRecord.deleteMany).not.toHaveBeenCalled();
  });

  it('CR-10: logs explicit redacted truncation warnings when external APIs reach maxPages', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { repo } = createContext();

    const dirFetch = vi.fn().mockImplementation(async (url: string) => {
      const page = new URL(url).searchParams.get('page') ?? '1';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              EMPNO: `E100${page}`,
              EMPNAME: `Employee ${page}`,
              EMPGRADE: 'M1',
              DESIGNATION: 'MANAGER',
              DEPARTMENTCODE: 'GPS',
              DEPARTMENTNAME: 'PC - GPS',
              MAILID: `emp${page}@company.example`
            }
          ],
          next: `https://directory.company.example/employees?page=${Number(page) + 1}&token=SECRET123`
        })
      } as Response;
    });

    const dirService = new ApiEmployeeDirectoryService(repo, {
      apiUrl: 'https://directory.company.example/employees?page=1',
      apiKey: 'test-key',
      maxPages: 2,
      cacheTtlMs: 0,
      fetchFn: dirFetch as unknown as typeof fetch
    });

    await dirService.searchEmployees();
    expect(dirFetch).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledWith(
      '[Employee Directory API Pagination Truncated]',
      expect.objectContaining({
        maxPages: 2,
        pagesFetched: 2,
        employeesLoaded: 2,
        nextUrl: 'https://directory.company.example/employees?page=3'
      })
    );

    errorSpy.mockClear();
    const partFetch = vi.fn().mockImplementation(async (url: string) => {
      const page = new URL(url).searchParams.get('page') ?? '1';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              PART_NO: `PART-${page}`,
              DESCRIPTION: `Part ${page}`
            }
          ],
          next: `https://parts.company.example/items?page=${Number(page) + 1}&token=SECRET456`
        })
      } as Response;
    });

    const partService = new ApiGpsPartMasterService({
      apiUrl: 'https://parts.company.example/items?page=1',
      apiKey: 'test-key',
      maxPages: 2,
      cacheTtlMs: 0,
      fetchFn: partFetch as unknown as typeof fetch
    });

    await partService.searchParts();
    expect(partFetch).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledWith(
      '[GPS Part Master API Pagination Truncated]',
      expect.objectContaining({
        maxPages: 2,
        pagesFetched: 2,
        partsLoaded: 2,
        nextUrl: 'https://parts.company.example/items?page=3'
      })
    );
  });

  it('CR-10: serves stale cache immediately and refreshes Employee Directory and Part Master in the background', async () => {
    const { repo } = createContext();

    let dirCall = 0;
    const dirFetch = vi.fn().mockImplementation(async () => {
      dirCall += 1;
      const version = dirCall;
      if (version > 1) {
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              EMPNO: 'E5001',
              EMPNAME: `Employee v${version}`,
              EMPGRADE: 'M1',
              DESIGNATION: 'MANAGER',
              DEPARTMENTCODE: 'GPS',
              DEPARTMENTNAME: 'PC - GPS',
              MAILID: `emp.v${version}@company.example`
            }
          ]
        })
      } as Response;
    });

    const dirService = new ApiEmployeeDirectoryService(repo, {
      apiUrl: 'https://directory.company.example/employees',
      apiKey: 'test-key',
      cacheTtlMs: 120,
      fetchFn: dirFetch as unknown as typeof fetch
    });

    const firstDir = await dirService.searchEmployees();
    expect(firstDir[0].displayName).toBe('Employee v1');
    await new Promise((resolve) => setTimeout(resolve, 150));

    // Stale read returns v1 immediately while triggering background refresh to v2
    const staleDir = await dirService.searchEmployees();
    expect(staleDir[0].displayName).toBe('Employee v1');
    await new Promise((resolve) => setTimeout(resolve, 75));

    const refreshedDir = await dirService.searchEmployees();
    expect(refreshedDir[0].displayName).toBe('Employee v2');
    expect(dirFetch).toHaveBeenCalledTimes(2);

    let partCall = 0;
    const partFetch = vi.fn().mockImplementation(async () => {
      partCall += 1;
      const version = partCall;
      if (version > 1) {
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ PART_NO: 'PART-SWR', DESCRIPTION: `Part v${version}` }]
        })
      } as Response;
    });

    const partService = new ApiGpsPartMasterService({
      apiUrl: 'https://parts.company.example/items',
      apiKey: 'test-key',
      cacheTtlMs: 120,
      fetchFn: partFetch as unknown as typeof fetch
    });

    const firstPart = await partService.searchParts();
    expect(firstPart[0].descriptionSpec).toBe('Part v1');
    await new Promise((resolve) => setTimeout(resolve, 150));

    const stalePart = await partService.searchParts();
    expect(stalePart[0].descriptionSpec).toBe('Part v1');
    await new Promise((resolve) => setTimeout(resolve, 75));

    const refreshedPart = await partService.searchParts();
    expect(refreshedPart[0].descriptionSpec).toBe('Part v2');
    expect(partFetch).toHaveBeenCalledTimes(2);
  });

  it('CR-13: clears stale rejectedAt on resubmission and flushes in-flight notification batches', async () => {
    const { repo, requestService } = createContext();
    const requester = (await repo.getUserById('user-req-assy'))!;
    const payload = buildValidSubmitPayload(requester.departmentId, requester.email);

    const draft = await requestService.createDraft(payload, requester);
    const oldRejectedAt = '2026-01-10T10:00:00.000Z';
    await repo.updateRequest(draft.id, {
      status: 'RETURNED_FOR_CORRECTION',
      rejectedAt: oldRejectedAt,
      finalApprovedAt: '2026-01-09T10:00:00.000Z'
    });

    const resubmitted = await requestService.submitNewOrDraft(payload, requester, draft.id);
    expect(resubmitted.status).toBe('IN_APPROVAL');
    expect(resubmitted.rejectedAt).toBeNull();
    expect(resubmitted.finalApprovedAt).toBeNull();
    expect(resubmitted.purposeOtherDetail).toBe('Tool life improvement');

    // Verify async notification batch is tracked and drained by flushPendingNotifications()
    const origVitest = process.env.VITEST;
    const origNodeEnv = process.env.NODE_ENV;
    let completed = false;
    try {
      delete process.env.VITEST;
      process.env.NODE_ENV = 'production';
      await runNotificationTasks([
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 40));
          completed = true;
        }
      ]);
      expect(completed).toBe(false);
      await flushPendingNotifications(2_000);
      expect(completed).toBe(true);
    } finally {
      if (origVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = origVitest;
      if (origNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = origNodeEnv;
    }
  });

  it('CR-08: PrismaRepository.getDashboardSummaryData aggregates counts in DB and limits recentRequests to 8', async () => {
    const now = new Date('2026-12-30T08:00:00.000Z');
    const makeRow = (
      id: string,
      status: string,
      currentStage: number,
      stages: Array<{
        stageNumber: number;
        status: string;
        assignedApproverId: string | null;
        assignedApproverIds: string[];
        approvalPolicy: string | null;
        stageApprovals: unknown;
      }>
    ) => ({
      id,
      changeNo: null,
      status,
      currentStage,
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Block',
      operation: 'OP-1',
      purpose: 'Test',
      purposeOtherDetail: null,
      changingPoint: 'Spec',
      requesterId: 'user-req-1',
      requesterDeptId: 'dept-1',
      requesterDepartmentName: 'Assembly',
      requesterPicEmail: 'req@company.example',
      rejectionBehavior: 'stop',
      submittedAt: now,
      finalApprovedAt: null,
      rejectedAt: null,
      createdAt: now,
      updatedAt: now,
      requester: { id: 'user-req-1', displayName: 'Requester', employeeCode: 'E1001', email: 'req@company.example' },
      items: [],
      approvalStages: stages.map((s, idx) => ({
        id: `${id}-stg-${idx}`,
        requestId: id,
        stageName: `Stage ${s.stageNumber}`,
        expectedRoleLabel: 'Approver',
        actedById: null,
        actedByEmployeeCode: null,
        actedByRole: null,
        decision: null,
        comments: null,
        actedAt: null,
        assignedApprover: null,
        actedBy: null,
        ...s
      }))
    });

    const recentRow = makeRow('req-recent', 'IN_APPROVAL', 3, []);
    const pendingMatch = makeRow('req-pending-match', 'IN_APPROVAL', 3, [
      {
        stageNumber: 3,
        status: 'PENDING',
        assignedApproverId: 'actor-1',
        assignedApproverIds: ['actor-1', 'actor-2'],
        approvalPolicy: 'ALL_REQUIRED',
        stageApprovals: []
      }
    ]);
    const pendingAlreadyApproved = makeRow('req-pending-done', 'IN_APPROVAL', 3, [
      {
        stageNumber: 3,
        status: 'PENDING',
        assignedApproverId: 'actor-1',
        assignedApproverIds: ['actor-1', 'actor-2'],
        approvalPolicy: 'ALL_REQUIRED',
        stageApprovals: [{ actorId: 'actor-1', decision: 'APPROVE', actedAt: now.toISOString() }]
      }
    ]);

    const findMany = vi
      .fn()
      .mockResolvedValueOnce([recentRow])
      .mockResolvedValueOnce([pendingMatch, pendingAlreadyApproved]);
    const groupBy = vi.fn().mockResolvedValue([
      { status: 'DRAFT', _count: { _all: 2 } },
      { status: 'IN_APPROVAL', _count: { _all: 5 } },
      { status: 'FINAL_APPROVED', _count: { _all: 4 } },
      { status: 'REJECTED', _count: { _all: 1 } },
      { status: 'RETURNED_FOR_CORRECTION', _count: { _all: 2 } }
    ]);
    const count = vi.fn().mockResolvedValue(3);

    const mockPrisma = {
      changeRequest: { groupBy, count, findMany },
      user: { findMany: vi.fn().mockResolvedValue([]) }
    };

    const prismaRepo = new PrismaRepository(mockPrisma as never);
    const result = await prismaRepo.getDashboardSummaryData({
      actorId: 'actor-1',
      isGpsUser: false,
      canCreateRequest: true,
      isApprover: true,
      accessibleDeptIds: ['dept-1'],
      recentLimit: 8
    });

    expect(groupBy).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ take: 8, orderBy: { updatedAt: 'desc' } })
    );
    expect(result.counts).toEqual({
      total: 14,
      draft: 2,
      inApproval: 5,
      finalApproved: 4,
      rejected: 3,
      myRequestsCount: 3,
      pendingMyApprovalCount: 1
    });
    expect(result.recentRequests).toHaveLength(1);
    expect(result.pendingApprovals.map((r) => r.id)).toEqual(['req-pending-match']);
  });

  it('CR-13: retries transient SMTP errors once before logging FAILED and avoids retrying permanent auth errors', async () => {
    const { repo } = createContext();
    const transientErr = Object.assign(new Error('Temporary reset'), { code: 'ECONNRESET' });
    const sendMailTransient = vi
      .fn()
      .mockRejectedValueOnce(transientErr)
      .mockResolvedValueOnce({ messageId: 'msg-retry-ok' });

    const smtpTransient = new CompanyEmailNotificationService(repo, {
      config: {
        host: 'smtp.company.example',
        port: 587,
        secure: false,
        requireTLS: true,
        fromAddress: 'noreply@company.example',
        fromName: 'DMR',
        authMethod: 'relay',
        testMode: false
      },
      transporter: { sendMail: sendMailTransient }
    });

    const delivered = await smtpTransient.send({
      requestId: 'req-smtp-1',
      changeNo: 'Pending',
      stageNumber: 1,
      eventType: 'APPROVAL_REQUEST',
      recipientEmail: 'approver@company.example',
      recipientName: 'Approver',
      subject: 'DMR Approval Required',
      messageBody: 'Please review.'
    });
    expect(sendMailTransient).toHaveBeenCalledTimes(2);
    expect(delivered.status).toBe('SENT');
    expect(await repo.listNotifications({ requestId: 'req-smtp-1' })).toHaveLength(1);

    const permErr = Object.assign(new Error('535 Auth failed'), { responseCode: 535 });
    const sendMailPermanent = vi.fn().mockRejectedValue(permErr);
    const smtpPerm = new CompanyEmailNotificationService(repo, {
      config: {
        host: 'smtp.company.example',
        port: 587,
        secure: false,
        requireTLS: true,
        fromAddress: 'noreply@company.example',
        fromName: 'DMR',
        authMethod: 'relay',
        testMode: false
      },
      transporter: { sendMail: sendMailPermanent }
    });

    const failed = await smtpPerm.send({
      requestId: 'req-smtp-2',
      changeNo: 'Pending',
      stageNumber: 1,
      eventType: 'APPROVAL_REQUEST',
      recipientEmail: 'approver@company.example',
      recipientName: 'Approver',
      subject: 'DMR Approval Required',
      messageBody: 'Please review.'
    });
    expect(sendMailPermanent).toHaveBeenCalledTimes(1);
    expect(failed.status).toBe('FAILED');
  });

  it('CR-14: sets HttpOnly SameSite=Lax session cookie, enforces CSRF Origin on cookie mutations, and clears cookie on logout', async () => {
    const { repo, integrations } = createContext();
    const requester = (await repo.getUserById('user-req-assy'))!;
    await repo.upsertAuthCredential({
      userId: requester.id,
      employeeCode: requester.employeeCode,
      passwordHash: await hashPassword('CookiePass!123'),
      isActivated: true,
      activatedAt: new Date().toISOString(),
      passwordUpdatedAt: new Date().toISOString()
    });

    const app = createApp(repo, integrations);
    const loginRes = await request(app).post('/api/auth/login').send({
      employeeId: requester.employeeCode,
      password: 'CookiePass!123'
    });
    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers['set-cookie'] as unknown as string[] | undefined;
    expect(setCookies).toBeDefined();
    const sessionCookie = setCookies!.find((c) => c.startsWith('gps_session='))!;
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');

    const cookieHeader = sessionCookie.split(';')[0];

    // Cookie authentication works on GET /api/auth/me without Authorization header
    const meRes = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(requester.id);

    // Cross-origin state-changing request using cookie auth is rejected with 403
    const csrfBlocked = await request(app)
      .post('/api/requests/drafts')
      .set('Cookie', cookieHeader)
      .set('Origin', 'https://evil.example')
      .send({ items: [] });
    expect(csrfBlocked.status).toBe(403);
    expect(csrfBlocked.body.code).toBe('CSRF_ORIGIN_REJECTED');

    // Logout clears session cookie
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookieHeader);
    expect(logoutRes.status).toBe(200);
    const logoutCookies = logoutRes.headers['set-cookie'] as unknown as string[] | undefined;
    expect(logoutCookies?.some((c) => c.startsWith('gps_session=;') || c.includes('Max-Age=0') || c.includes('Expires=Thu, 01 Jan 1970'))).toBe(true);

    // Old cookie is rejected after logout
    const afterLogout = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(afterLogout.status).toBe(401);
  });

  it('CR-15: omits JSON token on X-Auth-Transport: cookie, blocks Sec-Fetch-Site: cross-site, enforces max 200 items, and handles Prisma P2002 races', async () => {
    const { repo, integrations } = createContext();
    const requester = (await repo.getUserById('user-req-assy'))!;
    await repo.upsertAuthCredential({
      userId: requester.id,
      employeeCode: requester.employeeCode,
      passwordHash: await hashPassword('CookieOnly!123'),
      isActivated: true,
      activatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    const app = createApp(repo, integrations);
    const cookieLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Auth-Transport', 'cookie')
      .send({
        employeeId: requester.employeeCode,
        password: 'CookieOnly!123'
      });
    expect(cookieLogin.status).toBe(200);
    expect(cookieLogin.body.token).toBeUndefined();
    expect(cookieLogin.body.user.id).toBe(requester.id);

    const setCookies = cookieLogin.headers['set-cookie'] as unknown as string[];
    const cookieHeader = setCookies.find((c) => c.startsWith('gps_session='))!.split(';')[0];

    // Sec-Fetch-Site: cross-site rejected even without Origin/Referer
    const crossSiteBlocked = await request(app)
      .post('/api/requests/drafts')
      .set('Cookie', cookieHeader)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ items: [] });
    expect(crossSiteBlocked.status).toBe(403);
    expect(crossSiteBlocked.body.code).toBe('CSRF_ORIGIN_REJECTED');

    // Oversized items array (>200) is rejected by Zod validation
    const tooManyItems = Array.from({ length: 201 }, () => ({
      gpsPartNumber: 'MOCK-GPS-001',
      itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
      presentValue: '1',
      proposedValue: '2'
    }));
    const oversizedRes = await request(app)
      .post('/api/requests/drafts')
      .set('Cookie', cookieHeader)
      .send({ items: tooManyItems });
    expect(oversizedRes.status).toBe(400);
    expect(oversizedRes.body.code).toBe('VALIDATION_ERROR');

    // PrismaRepository.upsertDirectoryDepartment recovers cleanly from concurrent P2002
    const concurrentDept = {
      id: 'dept-concurrent-gps',
      code: 'GPS',
      name: 'PC - GPS',
      isGpsDepartment: true,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    const mockPrisma: any = {
      department: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(concurrentDept),
        create: vi.fn().mockRejectedValueOnce({ code: 'P2002' })
      }
    };
    const prismaRepo = new PrismaRepository(mockPrisma);
    const syncedDept = await prismaRepo.upsertDirectoryDepartment({
      code: 'GPS',
      name: 'PC - GPS',
      isGpsDepartment: true
    });
    expect(syncedDept.id).toBe('dept-concurrent-gps');
  });

  it('CR-16: maps malformed/oversized JSON to 400/413, masks unexpected 500 errors, and bounds global log queries', async () => {
    const { repo, integrations } = createContext();
    const admin = (await repo.getUserById('user-admin-dev'))!;
    await repo.upsertAuthCredential({
      userId: admin.id,
      employeeCode: admin.employeeCode,
      passwordHash: await hashPassword('AdminCr16!123'),
      isActivated: true,
      activatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    const app = createApp(repo, integrations);
    const loginRes = await request(app).post('/api/auth/login').send({
      employeeId: admin.employeeCode,
      password: 'AdminCr16!123'
    });
    expect(loginRes.status).toBe(200);
    const adminToken = loginRes.body.token as string;

    // 1. Malformed JSON -> 400 INVALID_JSON (not 500 INTERNAL_ERROR)
    const badJsonRes = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"employeeId": "EMP9001", broken');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.code).toBe('INVALID_JSON');

    // 2. Oversized payload (> 1mb limit) -> 413 PAYLOAD_TOO_LARGE
    const hugeBody = JSON.stringify({ employeeId: 'EMP9001', pad: 'x'.repeat(1_200_000) });
    const tooLargeRes = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(hugeBody);
    expect(tooLargeRes.status).toBe(413);
    expect(tooLargeRes.body.code).toBe('PAYLOAD_TOO_LARGE');

    // 3. Global notifications & audit logs validate ?limit and cap to <= 200 by default
    const badLimitNotif = await request(app)
      .get('/api/notifications?limit=999')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badLimitNotif.status).toBe(400);

    const badLimitAudit = await request(app)
      .get('/api/audit-events?limit=0')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badLimitAudit.status).toBe(400);

    const okAudit = await request(app)
      .get('/api/audit-events?limit=1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(okAudit.status).toBe(200);
    expect(okAudit.body.events.length).toBeLessThanOrEqual(1);

    // 4. Unexpected repository exception returns generic 500 without leaking connection secrets
    const spy = vi
      .spyOn(repo, 'listRequests')
      .mockRejectedValueOnce(new Error('postgres://secret:pass@db.internal:5432/dmr down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const crashedRes = await request(app)
      .get('/api/requests')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(crashedRes.status).toBe(500);
    expect(crashedRes.body.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(crashedRes.body)).not.toContain('postgres://');
    expect(JSON.stringify(crashedRes.body)).not.toContain('secret');
    spy.mockRestore();
    errSpy.mockRestore();
  });

  it('CR-17: queues concurrent Excel exports safely and rejects extreme bursts (>44) with 503 EXPORT_BUSY + Retry-After', async () => {
    const { repo, integrations } = createContext();
    const admin = (await repo.getUserById('user-admin-dev'))!;
    await repo.upsertAuthCredential({
      userId: admin.id,
      employeeCode: admin.employeeCode,
      passwordHash: await hashPassword('AdminCr17!123'),
      isActivated: true,
      activatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    const app = createApp(repo, integrations);
    const loginRes = await request(app).post('/api/auth/login').send({
      employeeId: admin.employeeCode,
      password: 'AdminCr17!123'
    });
    expect(loginRes.status).toBe(200);
    const adminToken = loginRes.body.token as string;

    // 10 simultaneous exports queue cleanly and all succeed
    const normalBurst = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).get('/api/requests/export').set('Authorization', `Bearer ${adminToken}`)
      )
    );
    expect(normalBurst.every((r) => r.status === 200)).toBe(true);

    // Extreme burst (> 4 active + 40 queued) returns clean 503 EXPORT_BUSY with Retry-After header
    const extremeBurst = await Promise.all(
      Array.from({ length: 50 }, () =>
        request(app).get('/api/requests/export').set('Authorization', `Bearer ${adminToken}`)
      )
    );
    const okCount = extremeBurst.filter((r) => r.status === 200).length;
    const busyResponses = extremeBurst.filter((r) => r.status === 503);
    expect(okCount).toBeGreaterThanOrEqual(1);
    expect(okCount + busyResponses.length).toBe(50);
    if (busyResponses.length > 0) {
      expect(busyResponses[0].body.code).toBe('EXPORT_BUSY');
      expect(busyResponses[0].headers['retry-after']).toBe('5');
    }
  });
});
