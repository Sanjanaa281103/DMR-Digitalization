import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { MockNotificationService } from '../src/integrations/mock/mockNotificationService';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import {
  canAccessDevTools,
  canBypassApproverEligibility,
  isNonProductionDeveloper
} from '../src/services/developerAccess';
import { hashPassword } from '../src/utils/passwordHash';

const ORIGINAL_ENV = {
  NODE_ENV: env.NODE_ENV,
  DEVELOPER_EMPLOYEE_CODES: env.DEVELOPER_EMPLOYEE_CODES,
  NOTIFICATION_ADAPTER: env.NOTIFICATION_ADAPTER,
  SMTP_TEST_MODE: env.SMTP_TEST_MODE,
  SMTP_TEST_RECIPIENT: env.SMTP_TEST_RECIPIENT
};

afterEach(() => {
  (env as any).NODE_ENV = ORIGINAL_ENV.NODE_ENV;
  (env as any).DEVELOPER_EMPLOYEE_CODES = ORIGINAL_ENV.DEVELOPER_EMPLOYEE_CODES;
  (env as any).NOTIFICATION_ADAPTER = ORIGINAL_ENV.NOTIFICATION_ADAPTER;
  (env as any).SMTP_TEST_MODE = ORIGINAL_ENV.SMTP_TEST_MODE;
  (env as any).SMTP_TEST_RECIPIENT = ORIGINAL_ENV.SMTP_TEST_RECIPIENT;
});

async function setupApiWithDirectory() {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  integrations.notifications = new MockNotificationService(repo);

  const directoryRows = [
    {
      EMP_NO: '23790',
      EMP_NAME: 'DEV TESTER',
      EMP_GRADE: 'AP3',
      DESIGNATION: 'APPRENTICE',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'dev.23790@company.invalid',
      REPORTING_MANAGEREMPNO: '25568',
      HOD_EMPNO: '25524'
    },
    {
      EMP_NO: '25568',
      EMP_NAME: 'DEPT MANAGER',
      EMP_GRADE: 'Z32',
      DESIGNATION: 'MANAGER',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'mgr@company.invalid',
      HOD_EMPNO: '25524'
    },
    {
      EMP_NO: '25524',
      EMP_NAME: 'DEPT HOD',
      EMP_GRADE: 'D1',
      DESIGNATION: 'DGM',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'hod@company.invalid'
    },
    {
      EMP_NO: '30001',
      EMP_NAME: 'GPS TL USER',
      EMP_GRADE: 'E1',
      DESIGNATION: 'OFFICER',
      DEPARTMENT: 'GPS',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'tl@company.invalid'
    },
    {
      EMP_NO: '30002',
      EMP_NAME: 'GPS GL USER',
      EMP_GRADE: 'E2',
      DESIGNATION: 'SENIOR ENGINEER',
      DEPARTMENT: 'GPS',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gl@company.invalid'
    },
    {
      EMP_NO: '30003',
      EMP_NAME: 'GPS DM USER',
      EMP_GRADE: 'M1',
      DESIGNATION: 'DEPUTY MANAGER',
      DEPARTMENT: 'GPS',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'dm@company.invalid'
    },
    {
      EMP_NO: '30004',
      EMP_NAME: 'GPS HOD USER',
      EMP_GRADE: 'D1',
      DESIGNATION: 'DGM',
      DEPARTMENT: 'GPS',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.hod@company.invalid'
    },
    {
      EMP_NO: '40001',
      EMP_NAME: 'ORDINARY REQ',
      EMP_GRADE: 'AP1',
      DESIGNATION: 'APPRENTICE',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'ordinary@company.invalid'
    }
  ];

  integrations.directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl: 'https://directory.company.invalid/employees',
    apiKey: 'test-key',
    cacheTtlMs: 60_000,
    fetchFn: (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ data: directoryRows })
      }) as Response) as typeof fetch
  });

  const devUser = (await integrations.directory.getUserByEmployeeCode('23790'))!;
  const ordinaryUser = (await integrations.directory.getUserByEmployeeCode('40001'))!;
  const passwordHash = await hashPassword('SafePass!123');
  for (const u of [devUser, ordinaryUser]) {
    await repo.upsertAuthCredential({
      userId: u.id,
      employeeCode: u.employeeCode,
      passwordHash,
      isActivated: true,
      activatedAt: new Date().toISOString(),
      passwordUpdatedAt: new Date().toISOString()
    });
  }

  const app = createApp(repo, integrations);
  const login = async (employeeId: string) => {
    const res = await request(app).post('/api/auth/login').send({
      employeeId,
      password: 'SafePass!123'
    });
    expect(res.status).toBe(200);
    return { token: res.body.token as string, user: res.body.user };
  };

  return { repo, integrations, app, devUser, ordinaryUser, login };
}

describe('Non-Production Developer Access, Audited Eligibility Override & Dev Tools', () => {
  it('blocks ordinary users from bypassing Stage 1 eligibility, includeAll search, and /api/dev-tools', async () => {
    (env as any).NODE_ENV = 'test';
    (env as any).DEVELOPER_EMPLOYEE_CODES = '23790';
    const { app, ordinaryUser, login } = await setupApiWithDirectory();
    const { token, user } = await login(ordinaryUser.employeeCode);

    expect(user.isDeveloper).toBe(false);
    expect(user.canBypassEligibility).toBe(false);

    // includeAll=true is ignored for ordinary users
    const stage1Res = await request(app)
      .get(`/api/employees?stage=1&requesterDeptId=${ordinaryUser.departmentId}&includeAll=true`)
      .set('Authorization', `Bearer ${token}`);
    expect(stage1Res.status).toBe(200);
    expect(stage1Res.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '25568'
    ]);

    // Selecting APPRENTICE (23790) for Stage 1 is strictly blocked
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-1',
        purpose: 'Testing',
        changingPoint: 'Spec',
        requesterDeptId: ordinaryUser.departmentId,
        requesterPicEmail: ordinaryUser.email,
        stageApprovers: {
          '1': '23790',
          '2': '25524',
          '3_TL': '30001',
          '3_GL': '30002',
          '4': '30003',
          '5': '30004'
        },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(submitRes.status).toBe(400);
    expect(submitRes.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    const devToolsRes = await request(app)
      .get('/api/dev-tools/overview')
      .set('Authorization', `Bearer ${token}`);
    expect(devToolsRes.status).toBe(403);
    expect(devToolsRes.body.code).toBe('DEVELOPER_ACCESS_REQUIRED');
  });

  it('allows configured non-production developer to submit with audited Stage 1 override while preserving all stages and real designation', async () => {
    (env as any).NODE_ENV = 'test';
    (env as any).DEVELOPER_EMPLOYEE_CODES = 'E23790';
    (env as any).NOTIFICATION_ADAPTER = 'mock';
    const { repo, app, devUser, ordinaryUser, login } = await setupApiWithDirectory();
    const { token, user } = await login(devUser.employeeCode);

    expect(user.isDeveloper).toBe(true);
    expect(user.canBypassEligibility).toBe(true);
    expect(user.roleTitle).toBe('APPRENTICE'); // Real designation preserved!

    // includeAll=true returns all real directory records for authorized developer
    const allRes = await request(app)
      .get(`/api/employees?stage=1&requesterDeptId=${devUser.departmentId}&includeAll=true`)
      .set('Authorization', `Bearer ${token}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.employees.some((e: { employeeCode: string }) => e.employeeCode === '23790')).toBe(
      true
    );

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-1',
        purpose: 'Dev workflow test',
        changingPoint: 'Spec',
        requesterDeptId: devUser.departmentId,
        requesterPicEmail: devUser.email,
        stageApprovers: {
          '1': '23790',
          '2': '25524',
          '3_TL': '30001',
          '3_GL': '30002',
          '4': '30003',
          '5': '30004'
        },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const created = submitRes.body.request;
    expect(created.status).toBe('IN_APPROVAL');
    expect(created.currentStage).toBe(1);
    expect(created.changeNo).toBeNull();
    expect(created.approvalStages).toHaveLength(5);
    const stage3 = created.approvalStages.find((s: { stageNumber: number }) => s.stageNumber === 3);
    expect(stage3.approvalPolicy).toBe('ALL_REQUIRED');
    expect(stage3.assignedApproverIds).toHaveLength(2);

    // Real designation remains APPRENTICE in DB
    expect((await repo.getUserByEmployeeCode('23790'))?.roleTitle).toBe('APPRENTICE');

    // Override is audited explicitly and real directory email is notified for Stage 1
    const audits = await repo.listAuditEvents({ requestId: created.id });
    expect(audits.some((a) => a.action === 'ELIGIBILITY_OVERRIDE_FOR_TESTING')).toBe(true);
    const submitNotifs = await repo.listNotifications({ requestId: created.id });
    expect(
      submitNotifs.some(
        (n) =>
          n.eventType === 'APPROVAL_REQUEST' &&
          n.stageNumber === 1 &&
          n.recipientEmail === 'dev.23790@company.invalid'
      )
    ).toBe(true);

    // Developer assigned as Stage 1 can approve Stage 1 and forward to Stage 2 using real workflow
    const approveStage1 = await request(app)
      .post(`/api/requests/${created.id}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        expectedStage: 1,
        nextApproverEmployeeCode: '23790',
        comments: 'Stage 1 developer test approval'
      });
    expect(approveStage1.status).toBe(200);
    expect(approveStage1.body.request.currentStage).toBe(2);
    expect(approveStage1.body.request.status).toBe('IN_APPROVAL');
    expect(approveStage1.body.request.changeNo).toBeNull();

    // Non-production developer can assign themselves to ALL 6 stages (including Stage 3 TL & GL) and complete S1 -> S5 end-to-end
    const selfAllSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-SELF',
        purpose: 'Developer solo workflow end-to-end test',
        changingPoint: 'Spec update',
        requesterDeptId: devUser.departmentId,
        requesterPicEmail: devUser.email,
        stageApprovers: {
          '1': '23790',
          '2': '23790',
          '3_TL': '23790',
          '3_GL': '23790',
          '4': '23790',
          '5': '23790'
        },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(selfAllSubmit.status).toBe(201);
    const soloReqId = selfAllSubmit.body.request.id as string;

    const soloS1 = await request(app)
      .post(`/api/requests/${soloReqId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ expectedStage: 1, nextApproverEmployeeCode: '23790' });
    expect(soloS1.status).toBe(200);

    const soloS2 = await request(app)
      .post(`/api/requests/${soloReqId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        expectedStage: 2,
        nextGpsTlEmployeeCode: '23790',
        nextGpsGlEmployeeCode: '23790'
      });
    expect(soloS2.status).toBe(200);
    expect(soloS2.body.request.currentStage).toBe(3);

    const soloS3 = await request(app)
      .post(`/api/requests/${soloReqId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ expectedStage: 3, nextApproverEmployeeCode: '23790' });
    expect(soloS3.status).toBe(200);
    expect(soloS3.body.request.currentStage).toBe(4);
    expect(soloS3.body.request.changeNo).toMatch(/^GPS\d{10}$/);

    const soloS4 = await request(app)
      .post(`/api/requests/${soloReqId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ expectedStage: 4, nextApproverEmployeeCode: '23790' });
    expect(soloS4.status).toBe(200);

    const soloS5 = await request(app)
      .post(`/api/requests/${soloReqId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ expectedStage: 5 });
    expect(soloS5.status).toBe(200);
    expect(soloS5.body.request.status).toBe('FINAL_APPROVED');

    // Ordinary user is STILL blocked from selecting the same employee for both Stage 3 TL and GL
    const ordinaryLogin = await login(ordinaryUser.employeeCode);
    const ordinarySameS3 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${ordinaryLogin.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-ORD',
        purpose: 'Enforce dual check for non-developer',
        changingPoint: 'Spec',
        requesterDeptId: ordinaryUser.departmentId,
        requesterPicEmail: ordinaryUser.email,
        stageApprovers: {
          '1': '25568',
          '3_TL': '30001',
          '3_GL': '30001'
        },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(ordinarySameS3.status).toBe(400);
    expect(ordinarySameS3.body.error).toContain('two different employees');

    // Developer tools overview exposes workflow & audit info without secrets
    const overviewRes = await request(app)
      .get('/api/dev-tools/overview')
      .set('Authorization', `Bearer ${token}`);
    expect(overviewRes.status).toBe(200);
    const createdOverview = overviewRes.body.requests.find(
      (r: { id: string }) => r.id === created.id
    );
    expect(createdOverview?.nextStage?.stageNumber).toBe(2);
    expect(JSON.stringify(overviewRes.body)).not.toContain('test-key');
    expect(JSON.stringify(overviewRes.body)).not.toContain('passwordHash');

    // Safe test email trigger works in mock mode
    const triggerRes = await request(app)
      .post('/api/dev-tools/test-email')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventType: 'APPROVAL_REQUEST', requestId: created.id });
    expect(triggerRes.status).toBe(200);
    expect(triggerRes.body.notification.subject).toContain('[DEV TEST]');

    // Retrying FAILED notification works safely
    const failedLog = await repo.createNotification({
      requestId: created.id,
      changeNo: 'Pending',
      stageNumber: 1,
      eventType: 'APPROVAL_REQUEST',
      recipientEmail: 'dev.23790@company.invalid',
      recipientName: 'DEV TESTER',
      subject: 'DMR Approval Required',
      messageBody: 'Retry test',
      deliveryChannel: 'SMTP',
      status: 'FAILED'
    });
    const retryRes = await request(app)
      .post(`/api/dev-tools/notifications/${failedLog.id}/retry`)
      .set('Authorization', `Bearer ${token}`);
    expect(retryRes.status).toBe(200);

    // Blocks test email & retry when SMTP_TEST_MODE is disabled
    (env as any).NOTIFICATION_ADAPTER = 'smtp';
    (env as any).SMTP_TEST_MODE = 'false';
    const unsafeTrigger = await request(app)
      .post('/api/dev-tools/test-email')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventType: 'APPROVAL_REQUEST' });
    expect(unsafeTrigger.status).toBe(403);
    expect(unsafeTrigger.body.code).toBe('SAFE_TEST_MODE_REQUIRED');
  });

  it('disables ALL developer overrides and /api/dev-tools unconditionally when NODE_ENV=production', async () => {
    (env as any).NODE_ENV = 'test';
    (env as any).DEVELOPER_EMPLOYEE_CODES = '23790';
    const { app, devUser, login } = await setupApiWithDirectory();

    (env as any).NODE_ENV = 'production';
    expect(isNonProductionDeveloper(devUser)).toBe(false);
    expect(canBypassApproverEligibility(devUser)).toBe(false);
    expect(canAccessDevTools(devUser)).toBe(false);

    const { token, user } = await login(devUser.employeeCode);
    expect(user.isDeveloper).toBe(false);
    expect(user.canBypassEligibility).toBe(false);

    const devToolsRes = await request(app)
      .get('/api/dev-tools/overview')
      .set('Authorization', `Bearer ${token}`);
    expect(devToolsRes.status).toBe(403);

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-1',
        purpose: 'Prod guard check',
        changingPoint: 'Spec',
        requesterDeptId: devUser.departmentId,
        requesterPicEmail: devUser.email,
        stageApprovers: {
          '1': '23790',
          '2': '25524',
          '3_TL': '30001',
          '3_GL': '30002',
          '4': '30003',
          '5': '30004'
        },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(submitRes.status).toBe(400);
    expect(submitRes.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // Same-employee Stage 3 TL/GL override is ALSO blocked in production
    const sameS3Prod = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Block',
        operation: 'OP-1',
        purpose: 'Prod same Stage 3 check',
        changingPoint: 'Spec',
        requesterDeptId: devUser.departmentId,
        requesterPicEmail: devUser.email,
        stageApprovers: {
          '1': '25568',
          '2': '25524',
          '3_TL': '30001',
          '3_GL': '30001',
          '4': '30003',
          '5': '30004'
        },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(sameS3Prod.status).toBe(400);
    expect(sameS3Prod.body.error).toContain('two different employees');
  });
});
