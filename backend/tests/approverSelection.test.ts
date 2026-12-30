import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { EmployeePasswordAuthService } from '../src/integrations/auth/employeePasswordAuthService';
import { MockGpsPartMasterService } from '../src/integrations/mock/mockPartMaster';
import { createIntegrationRegistry } from '../src/integrations/registry';
import {
  CompanyEmailNotificationService,
  SmtpTransportLike
} from '../src/integrations/smtp/companyEmailNotificationService';
import { buildSmtpConfig } from '../src/integrations/smtp/smtpConfig';
import { LocalDevRepository } from '../src/repositories/localDevRepository';

const AUTHORIZED_TEST_RECIPIENT = 'test-recipient@company.example';

const MULTI_MANAGER_API_RECORDS = [
  {
    EMP_NO: '00050',
    EMP_NAME: 'RAVI REQUESTER',
    EMP_GRADE: 'Z21',
    DESIGNATION: 'ENGINEER',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'ravi.requester@company.example',
    REPORTING_MANAGEREMPNO: '00101',
    REPORTING_MANAGER: 'ALICE MANAGER',
    HOD_EMPNO: '00201',
    HOD: 'CAROL HOD'
  },
  {
    EMP_NO: '00101',
    EMP_NAME: 'ALICE MANAGER',
    EMP_GRADE: 'Z24',
    DESIGNATION: 'MANAGER',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'alice.mgr@company.example',
    REPORTING_MANAGEREMPNO: '00201',
    REPORTING_MANAGER: 'CAROL HOD',
    HOD_EMPNO: '00201',
    HOD: 'CAROL HOD'
  },
  {
    EMP_NO: '00102',
    EMP_NAME: 'BOB MANAGER',
    EMP_GRADE: 'Z32',
    DESIGNATION: 'MANAGER',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'bob.mgr@company.example',
    REPORTING_MANAGEREMPNO: '00201',
    REPORTING_MANAGER: 'CAROL HOD',
    HOD_EMPNO: '00201',
    HOD: 'CAROL HOD'
  },
  {
    EMP_NO: '00201',
    EMP_NAME: 'CAROL HOD',
    EMP_GRADE: 'Z26',
    DESIGNATION: 'HOD',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'carol.hod@company.example',
    REPORTING_MANAGEREMPNO: '',
    REPORTING_MANAGER: '',
    HOD_EMPNO: '00201',
    HOD: 'CAROL HOD'
  },
  {
    EMP_NO: '00301',
    EMP_NAME: 'DAVE GPS TL',
    EMP_GRADE: 'Z12',
    DESIGNATION: 'OFFICER',
    DEPARTMENT: '020',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'dave.gpstl@company.example',
    REPORTING_MANAGEREMPNO: '00401',
    REPORTING_MANAGER: 'EVA GPS DM',
    HOD_EMPNO: '00501',
    HOD: 'FRANK GPS HOD'
  },
  {
    EMP_NO: '00302',
    EMP_NAME: 'GRACE GPS GL',
    EMP_GRADE: 'Z21',
    DESIGNATION: 'SENIOR ENGINEER',
    DEPARTMENT: '020',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'grace.gpsgl@company.example',
    REPORTING_MANAGEREMPNO: '00401',
    REPORTING_MANAGER: 'EVA GPS DM',
    HOD_EMPNO: '00501',
    HOD: 'FRANK GPS HOD'
  },
  {
    EMP_NO: '00401',
    EMP_NAME: 'EVA GPS DM',
    EMP_GRADE: 'Z31',
    DESIGNATION: 'DEPUTY MANAGER',
    DEPARTMENT: '020',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'eva.gpsdm@company.example',
    REPORTING_MANAGEREMPNO: '00501',
    REPORTING_MANAGER: 'FRANK GPS HOD',
    HOD_EMPNO: '00501',
    HOD: 'FRANK GPS HOD'
  },
  {
    EMP_NO: '00501',
    EMP_NAME: 'FRANK GPS HOD',
    EMP_GRADE: 'Z33',
    DESIGNATION: 'SENIOR MANAGER',
    DEPARTMENT: '020',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'frank.gpshod@company.example',
    REPORTING_MANAGEREMPNO: '',
    REPORTING_MANAGER: '',
    HOD_EMPNO: '00501',
    HOD: 'FRANK GPS HOD'
  },
  {
    EMP_NO: '23790',
    EMP_NAME: 'DEV TESTER A',
    EMP_GRADE: 'AP3',
    DESIGNATION: 'APPRENTICE',
    DEPARTMENT: '030',
    DEPARTMENTNAME: 'INFORMATION SYSTEMS',
    MAILID: 'test-recipient@company.example',
    REPORTING_MANAGEREMPNO: '',
    REPORTING_MANAGER: '',
    HOD_EMPNO: ''
  },
  {
    EMP_NO: '09280',
    EMP_NAME: 'PATRICIA N',
    EMP_GRADE: 'OP5',
    DESIGNATION: 'SENIOR MULTI SKILLED OPERATOR',
    DEPARTMENT: '020',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'patricia.n@company.example',
    REPORTING_MANAGEREMPNO: '00401',
    REPORTING_MANAGER: 'EVA GPS DM',
    HOD_EMPNO: '00501',
    HOD: 'FRANK GPS HOD'
  }
];

function createTestHarness() {
  const sentMessages: Array<{
    to: string | string[];
    subject: string;
    text: string;
  }> = [];

  const mockTransport: SmtpTransportLike = {
    verify: vi.fn(async () => true),
    sendMail: vi.fn(async (mail) => {
      sentMessages.push({
        to: mail.to,
        subject: mail.subject,
        text: mail.text
      });
      return { messageId: `<msg-${sentMessages.length}@test.invalid>` };
    })
  };

  const smtpConfig = buildSmtpConfig({
    NODE_ENV: 'development',
    SMTP_HOST: 'smtp.office365.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_STARTTLS: 'true',
    SMTP_AUTH_METHOD: 'login',
    SMTP_USER: 'dmr-noreply@company.example',
    SMTP_PASS: 'test-app-password',
    SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
    SMTP_TEST_MODE: 'true',
    SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT,
    FRONTEND_BASE_URL: 'http://localhost:5173'
  });

  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  const fetchMock = vi.fn(async (url: string) => {
    const page = new URL(url).searchParams.get('page');
    return new Response(
      JSON.stringify({ data: page === '1' ? MULTI_MANAGER_API_RECORDS : [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  const directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl: 'http://directory.example.invalid/api/employees?page=1',
    cacheTtlMs: 60_000,
    fetchFn: fetchMock as unknown as typeof fetch
  });
  const notifications = new CompanyEmailNotificationService(repo, {
    config: smtpConfig,
    transporter: mockTransport
  });

  integrations.directory = directory;
  integrations.notifications = notifications;
  integrations.partMaster = new MockGpsPartMasterService(repo);
  integrations.auth = new EmployeePasswordAuthService(repo, directory, notifications);

  const app = createApp(repo, integrations);
  return { repo, app, sentMessages };
}

async function activateAndLogin(
  app: ReturnType<typeof createApp>,
  repo: LocalDevRepository,
  employeeId: string,
  password: string
): Promise<{ token: string; userId: string }> {
  const reqRes = await request(app).post('/api/auth/activate/request').send({ employeeId });
  expect(reqRes.status).toBe(200);
  const logs = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
  const targetLog =
    logs.find((n) => n.messageBody.includes(`Employee ID: ${employeeId}`)) ?? logs[0];
  const match = targetLog?.messageBody.match(/Activation Code:\s*([A-Z0-9]{8})/);
  expect(match).not.toBeNull();
  const act = await request(app).post('/api/auth/activate').send({
    employeeId,
    verificationCode: match![1],
    newPassword: password,
    confirmPassword: password
  });
  expect(act.status).toBe(200);
  return { token: act.body.token as string, userId: act.body.user.id as string };
}

function buildValidRequestBody(departmentId: string, picEmail: string, stageApprovers?: Record<string, string>) {
  return {
    requestType: 'Change',
    locationDivision: 'Common',
    line: 'Common',
    operation: 'OP-10',
    purpose: 'New project requirement',
    changingPoint: 'Standard stock need to revise',
    requesterDeptId: departmentId,
    requesterPicEmail: picEmail,
    stageApprovers,
    items: [
      {
        gpsPartNumber: 'MOCK-GPS-001',
        itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
        presentValue: '10 Nos',
        proposedValue: '20 Nos',
        remarks: 'Test change'
      }
    ]
  };
}

describe('Searchable Per-Stage Approver Selection & SMTP Test-Mode Isolation', () => {
  it('searches employees by name and ID (including leading zeros) and exposes designation/department/MAILID', async () => {
    const { repo, app } = createTestHarness();
    const requesterAuth = await activateAndLogin(app, repo, '00050', 'ValidPass#1');

    const byName = await request(app)
      .get('/api/employees?q=BOB')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    expect(byName.status).toBe(200);
    expect(byName.body.employees).toHaveLength(1);
    expect(byName.body.employees[0]).toMatchObject({
      employeeCode: '00102',
      displayName: 'BOB MANAGER',
      designation: 'MANAGER',
      departmentName: 'SAFETY & ENVIRONMENT',
      email: 'bob.mgr@company.example'
    });

    // Leading zeros ignored when searching by numeric digits
    const byNumericId = await request(app)
      .get('/api/employees?q=101')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    expect(byNumericId.status).toBe(200);
    expect(byNumericId.body.employees.some((e: { employeeCode: string }) => e.employeeCode === '00101')).toBe(
      true
    );

    // Developer/testing account E23790 resolves cleanly whether entered as "23790" or "E23790"
    const devByEPresix = await request(app)
      .get('/api/employees?q=E23790')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    expect(devByEPresix.status).toBe(200);
    expect(devByEPresix.body.employees.some((e: { employeeCode: string }) => e.employeeCode === '23790')).toBe(
      true
    );

    const devAuth = await activateAndLogin(app, repo, 'E23790', 'ValidPass#1');
    const devMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${devAuth.token}`);
    expect(devMe.status).toBe(200);
    expect(devMe.body.user.employeeCode).toBe('23790');
    expect(devMe.body.user.displayName).toBe('DEV TESTER A');

    // Employee search is unrestricted by stage/department/designation so typing any name (e.g. "Ravi" or "Eva") works independently in every stage
    const stage2Search = await request(app)
      .get('/api/employees?q=Eva')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    expect(stage2Search.status).toBe(200);
    expect(stage2Search.body.employees.some((e: { employeeCode: string }) => e.employeeCode === '00401')).toBe(
      true
    );

    const daveRecord = stage2Search.body.employees;
    expect(Array.isArray(daveRecord)).toBe(true);

    const allEmpsRes = await request(app)
      .get('/api/employees')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    const daveStage3 = allEmpsRes.body.employees.find(
      (e: { employeeCode: string }) => e.employeeCode === '00301'
    );
    const graceStage3 = allEmpsRes.body.employees.find(
      (e: { employeeCode: string }) => e.employeeCode === '00302'
    );
    expect(daveStage3.designationDisplay).toBe('ENGINEER (TL)');
    expect(graceStage3.designationDisplay).toBe('SENIOR ENGINEER (GL)');

    // Stage 1 approver is mandatory when stageApprovers is submitted from the UI
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    const requesterDeptId = meRes.body.user.departmentId as string;

    const missingStage1 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {}));
    expect(missingStage1.status).toBe(400);

    // Selecting an ineligible cross-department DM (00401 EVA GPS DM) in Stage 2 Dept HOD is rejected by backend
    const ineligibleStage2 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00102',
          '2': '00401'
        })
      );
    expect(ineligibleStage2.status).toBe(400);
    expect(ineligibleStage2.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // Selecting HOD (00201) or cross-dept DM (00401) as Stage 1 Dept Manager is rejected by backend
    const ineligibleHodS1 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00201'
        })
      );
    expect(ineligibleHodS1.status).toBe(400);
    expect(ineligibleHodS1.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // Selecting eligible Stage 1 Manager (00102) and Stage 2 HOD (00201) succeeds cleanly
    const multiStageValid = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00102',
          '2': '00201'
        })
      );
    expect(multiStageValid.status).toBe(201);
    const s1Assigned = multiStageValid.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 1
    );
    const s2Assigned = multiStageValid.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 2
    );
    expect(s1Assigned.assignedApproverIds).toHaveLength(1);
    expect(s2Assigned.assignedApproverIds).toHaveLength(1);
  });

  it('assigns and notifies ONLY the selected manager in a multi-manager department and completes all 5 stages sequentially with test-mode redirection', async () => {
    const { repo, app, sentMessages } = createTestHarness();
    const requesterAuth = await activateAndLogin(app, repo, '00050', 'ValidPass#1');
    const unselectedMgrAuth = await activateAndLogin(app, repo, '00101', 'ValidPass#1');
    const selectedMgrAuth = await activateAndLogin(app, repo, '00102', 'ValidPass#1');
    const hodAuth = await activateAndLogin(app, repo, '00201', 'ValidPass#1');
    const gpsTlAuth = await activateAndLogin(app, repo, '00301', 'ValidPass#1');
    const gpsGlAuth = await activateAndLogin(app, repo, '00302', 'ValidPass#1');
    const gpsDmAuth = await activateAndLogin(app, repo, '00401', 'ValidPass#1');
    const gpsHodAuth = await activateAndLogin(app, repo, '00501', 'ValidPass#1');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    const requesterDeptId = meRes.body.user.departmentId as string;

    sentMessages.length = 0;

    // Submit with ONLY Stage 1 pre-selected (BOB MANAGER 00102); Stages 2-5 will be chosen at each approval step
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00102'
        })
      );
    expect(submitRes.status).toBe(201);
    const requestId = submitRes.body.request.id as string;

    // Only Bob (00102) is assigned to Stage 1, NOT Alice (00101), and Stages 2-5 remain empty until selected
    const stage1 = submitRes.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 1
    );
    const stage2BeforeS1 = submitRes.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 2
    );
    expect(stage1.assignedApproverIds).toEqual([selectedMgrAuth.userId]);
    expect(stage2BeforeS1.assignedApproverIds).toEqual([]);

    // Approving Stage 1 WITHOUT selecting Stage 2 approver MUST be blocked and send NO Stage 2 notification
    const s1Blocked = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${selectedMgrAuth.token}`)
      .send({ expectedStage: 1, comments: 'Missing next approver' });
    expect(s1Blocked.status).toBe(400);
    expect(s1Blocked.body.code).toBe('NEXT_APPROVER_REQUIRED');
    expect(s1Blocked.body.error).toBe('Please select the next-stage approver before approving.');
    // Submission confirmation (requester) + Stage 1 approval request (Bob), both redirected to test recipient
    expect(sentMessages).toHaveLength(2);
    for (const msg of sentMessages) {
      expect(msg.to).toBe(AUTHORIZED_TEST_RECIPIENT);
    }

    // Check email log recorded intended recipient as Bob's MAILID, never Alice's
    const logsAfterSubmit = await repo.listNotifications({ requestId });
    const s1ApprovalLogs = logsAfterSubmit.filter((l) => l.eventType === 'APPROVAL_REQUEST');
    expect(s1ApprovalLogs).toHaveLength(1);
    expect(s1ApprovalLogs[0].recipientEmail).toBe(AUTHORIZED_TEST_RECIPIENT);
    expect(s1ApprovalLogs[0].messageBody).toContain('bob.mgr@company.example');
    expect(s1ApprovalLogs[0].messageBody).not.toContain('alice.mgr@company.example');

    // Unselected manager Alice cannot approve Stage 1
    const unauthApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${unselectedMgrAuth.token}`)
      .send({ expectedStage: 1, nextApproverEmployeeCode: '00201' });
    expect(unauthApprove.status).toBe(403);

    // Stage 1 -> explicitly selects Stage 2 (00201 Carol HOD)
    const s1Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${selectedMgrAuth.token}`)
      .send({ expectedStage: 1, comments: 'Approved S1', nextApproverEmployeeCode: '00201' });
    expect(s1Approve.status).toBe(200);
    expect(s1Approve.body.request.currentStage).toBe(2);
    const stage2AfterS1 = s1Approve.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 2
    );
    expect(stage2AfterS1.assignedApproverIds).toEqual([hodAuth.userId]);

    // If Stage 3 has no single pre-assigned approver, omitting nextApproverEmployeeCode returns 400 NEXT_APPROVER_REQUIRED
    const missingNext = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${hodAuth.token}`)
      .send({ expectedStage: 2 });
    expect(missingNext.status).toBe(400);
    expect(missingNext.body.code).toBe('NEXT_APPROVER_REQUIRED');

    // Stage 2 -> selects BOTH Stage 3 GPS TL (00301) and GPS GL (00302)
    const s2Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${hodAuth.token}`)
      .send({
        expectedStage: 2,
        comments: 'Approved S2',
        nextGpsTlEmployeeCode: '00301',
        nextGpsGlEmployeeCode: '00302'
      });
    expect(s2Approve.status).toBe(200);
    expect(s2Approve.body.request.currentStage).toBe(3);

    // Stage 3 -> TL approves first (stays at Stage 3), then GL approves & selects Stage 4 (00401)
    const s3TlApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsTlAuth.token}`)
      .send({ expectedStage: 3, comments: 'Approved S3 TL' });
    expect(s3TlApprove.status).toBe(200);
    expect(s3TlApprove.body.request.currentStage).toBe(3);

    const s3Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsGlAuth.token}`)
      .send({ expectedStage: 3, comments: 'Approved S3 GL', nextApproverEmployeeCode: '00401' });
    expect(s3Approve.status).toBe(200);
    expect(s3Approve.body.request.currentStage).toBe(4);

    // Stage 4 -> selects Stage 5 (00501)
    const s4Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsDmAuth.token}`)
      .send({ expectedStage: 4, comments: 'Approved S4', nextApproverEmployeeCode: '00501' });
    expect(s4Approve.status).toBe(200);
    expect(s4Approve.body.request.currentStage).toBe(5);

    // Stage 5 Final Approval -> does NOT require nextApproverEmployeeCode
    const s5Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsHodAuth.token}`)
      .send({ expectedStage: 5, comments: 'Final Approved' });
    expect(s5Approve.status).toBe(200);
    expect(s5Approve.body.request.status).toBe('FINAL_APPROVED');

    // Every outgoing SMTP email went ONLY to AUTHORIZED_TEST_RECIPIENT:
    // Approval emails include Change Point Information and requestor signature (RAVI REQUESTER);
    // Requester status emails retain IS DIGITALISATION signature.
    expect(sentMessages.length).toBeGreaterThanOrEqual(6);
    for (const msg of sentMessages) {
      expect(msg.to).toBe(AUTHORIZED_TEST_RECIPIENT);
      if (msg.subject.includes('DMR Approval Required')) {
        expect(msg.text).toContain('Change Point Information');
        expect(msg.text).not.toContain('2. Change Point Information');
        expect(msg.text).toContain('Thank you,\nRAVI REQUESTER');
      } else {
        expect(msg.text).toContain('IS DIGITALISATION');
      }
      expect(msg.text).not.toContain('Current Stage:');
      expect(msg.text).not.toContain('Completed Stage:');
      expect(msg.subject).not.toContain('Change');
    }

    const allEmailLogs = await repo.listNotifications({ requestId });
    const intendedBodies = allEmailLogs.map((l) => l.messageBody).join('\n');
    expect(intendedBodies).toContain('bob.mgr@company.example');
    expect(intendedBodies).toContain('carol.hod@company.example');
    expect(intendedBodies).toContain('dave.gpstl@company.example');
    expect(intendedBodies).toContain('eva.gpsdm@company.example');
    expect(intendedBodies).toContain('frank.gpshod@company.example');
    expect(intendedBodies).not.toContain('alice.mgr@company.example');
  });

  it('supports rejection and return-for-correction without next-approver selection and redirects emails to test recipient', async () => {
    const { repo, app, sentMessages } = createTestHarness();
    const requesterAuth = await activateAndLogin(app, repo, '00050', 'ValidPass#1');
    const aliceAuth = await activateAndLogin(app, repo, '00101', 'ValidPass#1');
    const bobAuth = await activateAndLogin(app, repo, '00102', 'ValidPass#1');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${requesterAuth.token}`);
    const requesterDeptId = meRes.body.user.departmentId as string;

    sentMessages.length = 0;

    // 1. Rejection flow
    const reqForReject = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00101'
        })
      );
    expect(reqForReject.status).toBe(201);
    const rejectId = reqForReject.body.request.id as string;

    const rejectRes = await request(app)
      .post(`/api/requests/${rejectId}/reject`)
      .set('Authorization', `Bearer ${aliceAuth.token}`)
      .send({ expectedStage: 1, comments: 'Incorrect baseline spec' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.request.status).toBe('REJECTED');

    // 2. Return-for-correction flow and re-submission with different Stage 1 approver (Bob 00102)
    const reqForReturn = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00101'
        })
      );
    expect(reqForReturn.status).toBe(201);
    const returnId = reqForReturn.body.request.id as string;

    await repo.updateRequest(returnId, { rejectionBehavior: 'return-for-correction' });
    const returnRes = await request(app)
      .post(`/api/requests/${returnId}/reject`)
      .set('Authorization', `Bearer ${aliceAuth.token}`)
      .send({ expectedStage: 1, comments: 'Please clarify GPS part number' });
    expect(returnRes.status).toBe(200);
    expect(returnRes.body.request.status).toBe('RETURNED_FOR_CORRECTION');

    const resubmitRes = await request(app)
      .post(`/api/requests/${returnId}/submit`)
      .set('Authorization', `Bearer ${requesterAuth.token}`)
      .send(
        buildValidRequestBody(requesterDeptId, 'ravi.requester@company.example', {
          '1': '00102'
        })
      );
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.request.status).toBe('IN_APPROVAL');
    const stage1AfterResubmit = resubmitRes.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 1
    );
    expect(stage1AfterResubmit.assignedApproverIds).toEqual([bobAuth.userId]);

    for (const msg of sentMessages) {
      expect(msg.to).toBe(AUTHORIZED_TEST_RECIPIENT);
    }
  });
});
