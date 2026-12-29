import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { EmployeePasswordAuthService } from '../src/integrations/auth/employeePasswordAuthService';
import { MockNotificationService } from '../src/integrations/mock/mockNotificationService';
import { MockGpsPartMasterService } from '../src/integrations/mock/mockPartMaster';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import {
  formatDesignationDisplay,
  isEligibleHodCandidate,
  isEligibleManagerCandidate,
  isGpsDepartmentNameOrCode,
  isPcParentOrgDepartmentNameOrCode
} from '../src/services/designationHierarchy';

const ORG_API_RECORDS = [
  // Requester in another department (014 SAFETY & ENVIRONMENT)
  {
    EMP_NO: '00751',
    EMP_NAME: 'ARJUN R',
    EMP_GRADE: 'Z23',
    DESIGNATION: 'ASSISTANT MANAGER',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'arjun.r@company.invalid',
    REPORTING_MANAGERNO: '25007',
    REPORTING_MANAGER: 'BHARAT GOWDA',
    HOD_NO: '25062',
    HOD: 'CHETAN H'
  },
  // Colleague requester in same department (014) to verify private requester dashboard isolation
  {
    EMP_NO: '00752',
    EMP_NAME: 'SAFETY COLLEAGUE',
    EMP_GRADE: 'Z21',
    DESIGNATION: 'SENIOR ENGINEER',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'safety.colleague@company.invalid',
    REPORTING_MANAGERNO: '25007',
    REPORTING_MANAGER: 'BHARAT GOWDA',
    HOD_NO: '25062',
    HOD: 'CHETAN H'
  },
  {
    EMP_NO: '25007',
    EMP_NAME: 'BHARAT GOWDA',
    EMP_GRADE: 'Z32',
    DESIGNATION: 'MANAGER',
    DEPARTMENT: '014',
    DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
    MAILID: 'bharat.gowda@company.invalid',
    REPORTING_MANAGERNO: '25062',
    REPORTING_MANAGER: 'CHETAN H',
    HOD_NO: '25062',
    HOD: 'CHETAN H'
  },
  {
    EMP_NO: '25062',
    EMP_NAME: 'CHETAN H',
    EMP_GRADE: 'Z42',
    DESIGNATION: 'DEPUTY GENERAL MANAGER',
    DEPARTMENT: '015',
    DEPARTMENTNAME: 'PLANT ADMIN',
    MAILID: 'chetan.h@company.invalid',
    REPORTING_MANAGERNO: '',
    REPORTING_MANAGER: '',
    HOD_NO: '25062',
    HOD: 'CHETAN H'
  },
  // PC AND LOGISTICS + PC - GPS organizational mapping
  {
    EMP_NO: '00991',
    EMP_NAME: 'MANOJ S',
    EMP_GRADE: 'Z33',
    DESIGNATION: 'SENIOR MANAGER',
    DEPARTMENT: '130',
    DEPARTMENTNAME: 'PC AND LOGISTICS',
    MAILID: 'manoj.s@company.invalid',
    REPORTING_MANAGERNO: '25564',
    REPORTING_MANAGER: 'KARTHIK K',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  },
  {
    EMP_NO: '25564',
    EMP_NAME: 'KARTHIK K',
    EMP_GRADE: 'Z41',
    DESIGNATION: 'DEPUTY GENERAL MANAGER',
    DEPARTMENT: '130',
    DEPARTMENTNAME: 'PC AND LOGISTICS',
    MAILID: 'karthik.k@company.invalid',
    REPORTING_MANAGERNO: '',
    REPORTING_MANAGER: '',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  },
  {
    EMP_NO: '25189',
    EMP_NAME: 'ROHAN M',
    EMP_GRADE: 'Z22',
    DESIGNATION: 'SENIOR ENGINEER',
    DEPARTMENT: '130',
    DEPARTMENTNAME: 'PC AND LOGISTICS',
    MAILID: 'rohan.m@company.invalid',
    REPORTING_MANAGERNO: '00991',
    REPORTING_MANAGER: 'MANOJ S',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  },
  {
    EMP_NO: '25259',
    EMP_NAME: 'RAKESH P',
    EMP_GRADE: 'Z12',
    DESIGNATION: 'OFFICER',
    DEPARTMENT: '137',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'rakesh.p@company.invalid',
    REPORTING_MANAGERNO: '25054',
    REPORTING_MANAGER: 'VIKRAM M',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  },
  {
    EMP_NO: '00828',
    EMP_NAME: 'SANJAY K',
    EMP_GRADE: 'Z21',
    DESIGNATION: 'SENIOR ENGINEER',
    DEPARTMENT: '137',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'sanjay.k@company.invalid',
    REPORTING_MANAGERNO: '25054',
    REPORTING_MANAGER: 'VIKRAM M',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  },
  {
    EMP_NO: '25054',
    EMP_NAME: 'VIKRAM M',
    EMP_GRADE: 'Z31',
    DESIGNATION: 'DEPUTY MANAGER',
    DEPARTMENT: '137',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'vikram.m@company.invalid',
    REPORTING_MANAGERNO: '00991',
    REPORTING_MANAGER: 'MANOJ S',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  },
  // Another Executive in PC - GPS
  {
    EMP_NO: '00778',
    EMP_NAME: 'SUMIT J',
    EMP_GRADE: 'Z12',
    DESIGNATION: 'EXECUTIVE',
    DEPARTMENT: '137',
    DEPARTMENTNAME: 'PC - GPS',
    MAILID: 'sumit.j@company.invalid',
    REPORTING_MANAGERNO: '25054',
    REPORTING_MANAGER: 'VIKRAM M',
    HOD_NO: '25564',
    HOD: 'KARTHIK K'
  }
];

function createOrgHarness(records = ORG_API_RECORDS) {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  const fetchMock = vi.fn(async (url: string) => {
    const page = new URL(url).searchParams.get('page');
    return new Response(
      JSON.stringify({ data: page === '1' ? records : [] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });
  const directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl: 'http://directory.example.invalid/api/employees?page=1',
    cacheTtlMs: 60_000,
    fetchFn: fetchMock as unknown as typeof fetch
  });
  const notifications = new MockNotificationService(repo);
  integrations.directory = directory;
  integrations.notifications = notifications;
  integrations.partMaster = new MockGpsPartMasterService(repo);
  integrations.auth = new EmployeePasswordAuthService(repo, directory, notifications);
  return { repo, integrations, app: createApp(repo, integrations) };
}

async function activateAndLogin(
  app: ReturnType<typeof createApp>,
  repo: LocalDevRepository,
  employeeId: string,
  password: string
) {
  const reqRes = await request(app).post('/api/auth/activate/request').send({ employeeId });
  expect(reqRes.status).toBe(200);
  const logs = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
  const targetLog =
    logs.find((n) => n.messageBody.includes(`Employee ID: ${employeeId}`)) ?? logs[0];
  const match = targetLog?.messageBody.match(/Activation Code:\s*([A-Z0-9]{8})/);
  expect(match).not.toBeNull();
  const res = await request(app).post('/api/auth/activate').send({
    employeeId,
    verificationCode: match![1],
    newPassword: password,
    confirmPassword: password
  });
  expect(res.status).toBe(200);
  return {
    token: res.body.token as string,
    user: res.body.user
  };
}

describe('Section 12 Verification — Designation Hierarchy, PC/GPS Mapping, Identity & Role Dashboards', () => {
  it('normalizes all 12 designations for display and distinguishes HOD candidates without granting auto-permissions from designation text', () => {
    expect(formatDesignationDisplay('OFFICER')).toBe('ENGINEER (TL)');
    expect(formatDesignationDisplay('  officer ')).toBe('ENGINEER (TL)');
    expect(formatDesignationDisplay('SENIOR ENGINEER')).toBe('SENIOR ENGINEER (GL)');
    expect(formatDesignationDisplay('Sr. Engineer')).toBe('SENIOR ENGINEER (GL)');
    expect(formatDesignationDisplay('EXECUTIVE')).toBe('EXECUTIVE');
    expect(formatDesignationDisplay('ASSISTANT MANAGER')).toBe('ASSISTANT MANAGER');
    expect(formatDesignationDisplay('DEPUTY MANAGER')).toBe('DEPUTY MANAGER');
    expect(formatDesignationDisplay('MANAGER')).toBe('MANAGER');
    expect(formatDesignationDisplay('SENIOR MANAGER')).toBe('SENIOR MANAGER');
    expect(formatDesignationDisplay('DGM')).toBe('DEPUTY GENERAL MANAGER');
    expect(formatDesignationDisplay('DEPUTY GENERAL MANAGER')).toBe('DEPUTY GENERAL MANAGER');
    expect(formatDesignationDisplay('GM')).toBe('GENERAL MANAGER');
    expect(formatDesignationDisplay('GENERAL MANAGER')).toBe('GENERAL MANAGER');
    expect(formatDesignationDisplay('VP')).toBe('VICE PRESIDENT');
    expect(formatDesignationDisplay('VICE PRESIDENT')).toBe('VICE PRESIDENT');
    expect(formatDesignationDisplay('SVP')).toBe('SENIOR VICE PRESIDENT');
    expect(formatDesignationDisplay('SENIOR VICE PRESIDENT')).toBe('SENIOR VICE PRESIDENT');
    expect(formatDesignationDisplay('APPRENTICE')).toBe('APPRENTICE');

    // HOD eligibility
    expect(isEligibleHodCandidate('DEPUTY GENERAL MANAGER', 'Z41')).toBe(true);
    expect(isEligibleHodCandidate('GENERAL MANAGER', 'Z51')).toBe(true);
    expect(isEligibleHodCandidate('VP', 'Z52')).toBe(true);
    expect(isEligibleHodCandidate('SVP', 'Z62')).toBe(true);
    expect(isEligibleHodCandidate('HOD')).toBe(true);
    // Manager/Senior Manager qualify ONLY when approved org mapping authorizes them
    expect(isEligibleHodCandidate('MANAGER', 'Z32')).toBe(false);
    expect(isEligibleHodCandidate('SENIOR MANAGER', 'Z33')).toBe(false);
    expect(isEligibleHodCandidate('MANAGER', 'Z32', { isApprovedOrgMappedHod: true })).toBe(true);
    expect(isEligibleHodCandidate('SENIOR MANAGER', 'Z33', { isApprovedOrgMappedHod: true })).toBe(true);
    expect(isEligibleHodCandidate('OFFICER', 'Z12')).toBe(false);
    expect(isEligibleHodCandidate('SENIOR ENGINEER', 'Z21')).toBe(false);
    expect(isEligibleHodCandidate('DEPUTY MANAGER', 'Z31')).toBe(false);
    expect(isEligibleHodCandidate('ASSISTANT MANAGER', 'Z23')).toBe(false);
    expect(isEligibleHodCandidate('APPRENTICE', 'AP3')).toBe(false);

    expect(isEligibleManagerCandidate('MANAGER', 'Z32')).toBe(true);
    expect(isEligibleManagerCandidate('DEPUTY MANAGER', 'Z31')).toBe(true);
    expect(isEligibleManagerCandidate('APPRENTICE', 'AP3')).toBe(false);

    // PC & Logistics GPS organizational helpers
    expect(isGpsDepartmentNameOrCode('137', 'PC - GPS')).toBe(true);
    expect(isGpsDepartmentNameOrCode('014', 'SAFETY & ENVIRONMENT')).toBe(false);
    expect(isPcParentOrgDepartmentNameOrCode('130', 'PC AND LOGISTICS')).toBe(true);
  });

  it('verifies GPS employee login (ENGINEER (TL) • PC - GPS), keeps raw DB designation, prevents cross-user profile leakage, and rejects ambiguous leading zeros', async () => {
    const { repo, app } = createOrgHarness();
    const rakesh = await activateAndLogin(app, repo, '25259', 'RakeshPass#1');
    const sanjay = await activateAndLogin(app, repo, '00828', 'SanjayPass#1');
    const arjun = await activateAndLogin(app, repo, '751', 'ArjunPass#1'); // matches 00751

    // Rakesh H P: OFFICER -> ENGINEER (TL), DEPARTMENT 137 -> PC - GPS
    expect(rakesh.user.employeeCode).toBe('25259');
    expect(rakesh.user.roleTitle).toBe('OFFICER');
    expect(rakesh.user.roleTitleDisplay).toBe('ENGINEER (TL)');
    expect(rakesh.user.department).toMatchObject({
      code: '137',
      name: 'PC - GPS',
      isGpsDepartment: true
    });
    // Designation OFFICER -> ENGINEER (TL) alone does NOT grant approval permission
    expect(rakesh.user.isApprover).toBe(false);
    expect(rakesh.user.isGpsUser).toBe(true);

    // Stored DB designation remains untouched
    const rawDbRakesh = await repo.getUserByEmployeeCode('25259');
    expect(rawDbRakesh?.roleTitle).toBe('OFFICER');

    // SANJAY K: SENIOR ENGINEER -> SENIOR ENGINEER (GL)
    expect(sanjay.user.employeeCode).toBe('00828');
    expect(sanjay.user.roleTitle).toBe('SENIOR ENGINEER');
    expect(sanjay.user.roleTitleDisplay).toBe('SENIOR ENGINEER (GL)');
    expect(sanjay.user.department.name).toBe('PC - GPS');

    // ARJUN R matched cleanly via 751 -> preserves API leading-zero 00751 and own profile
    expect(arjun.user.employeeCode).toBe('00751');
    expect(arjun.user.displayName).toBe('ARJUN R');
    expect(arjun.user.department).toMatchObject({
      code: '014',
      name: 'SAFETY & ENVIRONMENT',
      isGpsDepartment: false
    });

    // Different sessions never leak another employee's identity on /api/auth/me
    const rakeshMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${rakesh.token}`);
    const arjunMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${arjun.token}`);
    expect(rakeshMe.body.user.employeeCode).toBe('25259');
    expect(arjunMe.body.user.employeeCode).toBe('00751');

    // Ambiguous duplicate leading-zero records must throw 409 instead of picking arbitrarily
    const dupHarness = createOrgHarness([
      ...ORG_API_RECORDS,
      {
        ...ORG_API_RECORDS[0],
        EMP_NO: '751',
        EMP_NAME: 'DUPLICATE EMP',
        MAILID: 'dup@company.invalid'
      }
    ]);
    const dupRes = await request(dupHarness.app).post('/api/auth/activate/request').send({
      employeeId: '000751'
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_EMPLOYEE_RECORD');
  });

  it('enforces PC & Logistics GPS organizational mapping, requester/manager/HOD/GPS dashboard visibility vs approval isolation, and exact counts parity', async () => {
    const { repo, app } = createOrgHarness();
    const arjun = await activateAndLogin(app, repo, '00751', 'PassWord#1');
    const colleague = await activateAndLogin(app, repo, '00752', 'PassWord#1');
    const safetyMgr = await activateAndLogin(app, repo, '25007', 'PassWord#1');
    const chetanHod = await activateAndLogin(app, repo, '25062', 'PassWord#1');
    const rakeshGps = await activateAndLogin(app, repo, '25259', 'PassWord#1');
    const sanjayGps = await activateAndLogin(app, repo, '00828', 'PassWord#1');
    const pcReq = await activateAndLogin(app, repo, '25189', 'PassWord#1'); // ROHAN M in PC AND LOGISTICS
    const pcMgr = await activateAndLogin(app, repo, '00991', 'PassWord#1'); // MANOJ S in PC AND LOGISTICS (HOD_NO = 25564)
    const pcDgm = await activateAndLogin(app, repo, '25564', 'PassWord#1'); // KARTHIK K DGM PC AND LOGISTICS
    expect(pcDgm.user.systemRole).toBe('HOD');
    void pcMgr;

    // Safety Colleague saves a private draft -> must NOT appear on Arjun's requester dashboard counts or GPS dashboard
    const colDraft = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${colleague.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-COL',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: colleague.user.departmentId,
        requesterPicEmail: colleague.user.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(colDraft.status).toBe(201);

    // Arjun submits a request with Stage 1 Manager = BHARAT GOWDA (25007)
    const arjunSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${arjun.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-20',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: arjun.user.departmentId,
        requesterPicEmail: arjun.user.email,
        stageApprovers: { '1': '25007' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '10 Nos',
            proposedValue: '25 Nos'
          }
        ]
      });
    expect(arjunSubmit.status).toBe(201);
    const reqId = arjunSubmit.body.request.id as string;
    expect(arjunSubmit.body.request.requesterEmployeeCode).toBe('00751');
    expect(arjunSubmit.body.request.requesterRoleTitleDisplay).toBe('ASSISTANT MANAGER');

    // Requester dashboard counts use authenticated requester's OWN requests only (excludes colleague's draft!)
    const arjunDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${arjun.token}`);
    const arjunMine = await request(app)
      .get('/api/requests?scope=mine')
      .set('Authorization', `Bearer ${arjun.token}`);
    expect(arjunDash.body.counts.total).toBe(1);
    expect(arjunDash.body.counts.draft).toBe(0);
    expect(arjunDash.body.counts.inApproval).toBe(1);
    expect(arjunDash.body.counts.total).toBe(arjunMine.body.requests.length);

    // Safety Manager (25007) sees pending Stage 1 approval and approves -> assigns cross-dept DGM HOD (25062 CHETAN H)
    const mgrDashBefore = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${safetyMgr.token}`);
    expect(mgrDashBefore.body.isApprover).toBe(true);
    expect(mgrDashBefore.body.counts.pendingMyApprovalCount).toBe(1);

    const s1Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${safetyMgr.token}`)
      .send({ expectedStage: 1, nextApproverEmployeeCode: '25062' });
    expect(s1Approve.status).toBe(200);

    // Cross-dept DGM HOD (25062 in PLANT ADMIN) sees this request in BOTH inbox AND dashboard counts/list
    const hodDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${chetanHod.token}`);
    expect(hodDash.body.isApprover).toBe(true);
    expect(hodDash.body.counts.pendingMyApprovalCount).toBe(1);
    expect(hodDash.body.counts.inApproval).toBe(1);
    expect(hodDash.body.recentRequests.some((r: { id: string }) => r.id === reqId)).toBe(true);

    // Stage 2 HOD (25062) approves -> assigns Rakesh (25259, TL) & Sanjay (00828, GL) for Stage 3
    const s2Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${chetanHod.token}`)
      .send({
        expectedStage: 2,
        nextGpsTlEmployeeCode: '25259',
        nextGpsGlEmployeeCode: '00828'
      });
    expect(s2Approve.status).toBe(200);

    // Both PC - GPS users (Rakesh 25259 & Sanjay 00828) see cross-dept requests (excluding drafts!),
    // matching GET /api/requests count cleanly
    const rakeshDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${rakeshGps.token}`);
    const rakeshAll = await request(app)
      .get('/api/requests')
      .set('Authorization', `Bearer ${rakeshGps.token}`);
    expect(rakeshDash.body.visibilityScope).toBe('ALL_DEPARTMENTS');
    expect(rakeshDash.body.counts.draft).toBe(0);
    expect(rakeshDash.body.counts.total).toBe(rakeshAll.body.requests.length);
    expect(rakeshDash.body.counts.pendingMyApprovalCount).toBe(1);

    const sanjayDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${sanjayGps.token}`);
    expect(sanjayDash.body.visibilityScope).toBe('ALL_DEPARTMENTS');
    expect(sanjayDash.body.counts.total).toBe(rakeshAll.body.requests.length);
    expect(sanjayDash.body.counts.pendingMyApprovalCount).toBe(1);

    // Unassigned Stage 4 DM (Vikram M 25054) CANNOT approve Stage 3 -> 403
    const vikramGps = await activateAndLogin(app, repo, '25054', 'PassWord#1');
    const unauthS3 = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${vikramGps.token}`)
      .send({ expectedStage: 3, nextApproverEmployeeCode: '25054' });
    expect(unauthS3.status).toBe(403);

    // Assigned Rakesh (25259 TL) approves first -> stays at Stage 3; then Sanjay (00828 GL) approves -> assigns Stage 4 Vikram M (25054)
    const s3TlApprove = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${rakeshGps.token}`)
      .send({ expectedStage: 3 });
    expect(s3TlApprove.status).toBe(200);
    expect(s3TlApprove.body.request.currentStage).toBe(3);

    const s3Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${sanjayGps.token}`)
      .send({ expectedStage: 3, nextApproverEmployeeCode: '25054' });
    expect(s3Approve.status).toBe(200);
    expect(s3Approve.body.request.changeNo).toMatch(/^GPS\d{10}$/);

    // Verify assigned approver metadata (displayName, employeeCode, roleTitleDisplay, departmentName) persisted accurately
    const s3Data = s3Approve.body.request.approvalStages.find(
      (s: { stageNumber: number }) => s.stageNumber === 3
    );
    expect(s3Data.assignedApprovers[0]).toMatchObject({
      employeeCode: '25259',
      displayName: 'RAKESH P',
      roleTitle: 'OFFICER',
      roleTitleDisplay: 'ENGINEER (TL)',
      departmentName: 'PC - GPS',
      email: 'rakesh.p@company.invalid'
    });

    // Verify PC AND LOGISTICS DGM (Karthik K 25564) sees PC AND LOGISTICS + PC - GPS organizational mapping
    const pcUserSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${pcReq.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-PC',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: pcReq.user.departmentId,
        requesterPicEmail: pcReq.user.email,
        stageApprovers: { '1': '00991' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(pcUserSubmit.status).toBe(201);
    const pcMapping = await repo.getApprovalMappingByDepartmentId(pcReq.user.departmentId);
    expect(pcMapping?.deptHodId).toBe(pcDgm.user.id); // HOD_NO 25564 confirmed as PC AND LOGISTICS HOD!

    // PC DGM (25564) dashboard sees PC AND LOGISTICS request cleanly
    const pcDgmDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${pcDgm.token}`);
    expect(pcDgmDash.status).toBe(200);
    expect(pcDgmDash.body.isApprover).toBe(true);
    expect(
      pcDgmDash.body.recentRequests.some((r: { id: string }) => r.id === pcUserSubmit.body.request.id)
    ).toBe(true);

    // Safety Mgr (unrelated dept 014) CANNOT view PC AND LOGISTICS request -> 403
    const unrelatedView = await request(app)
      .get(`/api/requests/${pcUserSubmit.body.request.id}`)
      .set('Authorization', `Bearer ${safetyMgr.token}`);
    expect(unrelatedView.status).toBe(403);
  });

  it('falls back to PC AND LOGISTICS parent mapping for PC - GPS (137) when HOD_NO and REPORTING_MANAGERNO are blank, while keeping unrelated departments isolated', async () => {
    const pcGpsBlankHierarchyRecords = [
      ...ORG_API_RECORDS.filter((r) => r.DEPARTMENT !== '137'),
      {
        EMP_NO: '25999',
        EMP_NAME: 'PC GPS OFFICER',
        EMP_GRADE: 'Z12',
        DESIGNATION: 'OFFICER',
        DEPARTMENT: '137',
        DEPARTMENTNAME: 'PC - GPS',
        MAILID: 'pcgps.officer@company.invalid',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '',
        HOD: ''
      },
      {
        EMP_NO: '23790',
        EMP_NAME: 'IS ENGINEER',
        EMP_GRADE: 'Z21',
        DESIGNATION: 'SENIOR ENGINEER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.engineer@company.invalid',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '',
        HOD: ''
      },
      {
        EMP_NO: '23799',
        EMP_NAME: 'IS MANAGER',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.manager@company.invalid',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '',
        HOD: ''
      }
    ];

    const { repo, app } = createOrgHarness(pcGpsBlankHierarchyRecords);

    // 1. Sync PC AND LOGISTICS (130) first so the approved PC parent mapping (00991 -> Mgr, 25564 -> DGM HOD) exists
    const pcReq = await activateAndLogin(app, repo, '25189', 'PcParent#1');
    const pcDgm = await activateAndLogin(app, repo, '25564', 'PcParent#1');
    const pcMgr = await repo.getUserByEmployeeCode('00991');
    expect(pcMgr).not.toBeNull();
    const pcParentMapping = await repo.getApprovalMappingByDepartmentId(pcReq.user.departmentId);
    expect(pcParentMapping).toMatchObject({
      deptManagerId: pcMgr!.id,
      deptHodId: pcDgm.user.id
    });

    // 2. Login PC - GPS (137) employee whose API record has blank REPORTING_MANAGERNO and HOD_NO
    const pcGpsLogin = await activateAndLogin(app, repo, '25999', 'PcGpsPass#1');
    expect(pcGpsLogin.user.department).toMatchObject({
      code: '137',
      name: 'PC - GPS',
      isGpsDepartment: true
    });
    expect(pcGpsLogin.user.roleTitleDisplay).toBe('ENGINEER (TL)');

    // PC - GPS (137) inherits Stage 1 Manager (00991) & Stage 2 HOD (25564) from PC AND LOGISTICS parent org
    const pcGpsMapping = await repo.getApprovalMappingByDepartmentId(pcGpsLogin.user.departmentId);
    expect(pcGpsMapping).not.toBeNull();
    expect(pcGpsMapping?.deptManagerId).toBe(pcMgr!.id);
    expect(pcGpsMapping?.deptHodId).toBe(pcDgm.user.id);
    expect(pcGpsMapping?.gpsTlGlId).toBe(pcParentMapping?.gpsTlGlId);

    // 3. Login unrelated department (099 INFORMATION SYSTEMS) with equally blank REPORTING_MANAGERNO and HOD_NO
    const unrelatedLogin = await activateAndLogin(app, repo, '23790', 'Unrelated#1');
    expect(unrelatedLogin.user.department).toMatchObject({
      code: '099',
      name: 'INFORMATION SYSTEMS',
      isGpsDepartment: false
    });

    // Unrelated department must NOT inherit PC AND LOGISTICS parent manager/HOD fallback
    const unrelatedMapping = await repo.getApprovalMappingByDepartmentId(
      unrelatedLogin.user.departmentId
    );
    expect(unrelatedMapping).toBeNull();

    // Unrelated dept cannot pick another unrelated dept manager (25007) -> 400; submits to own IS manager (23799) -> PC DGM (25564) cannot view it (403)
    await activateAndLogin(app, repo, '23799', 'IsMgrPass#1');
    const crossDeptBlocked = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${unrelatedLogin.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-IS',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: unrelatedLogin.user.departmentId,
        requesterPicEmail: unrelatedLogin.user.email,
        stageApprovers: { '1': '25007' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(crossDeptBlocked.status).toBe(400);

    const unrelatedSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${unrelatedLogin.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-IS',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: unrelatedLogin.user.departmentId,
        requesterPicEmail: unrelatedLogin.user.email,
        stageApprovers: { '1': '23799' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(unrelatedSubmit.status).toBe(201);

    const pcDgmViewUnrelated = await request(app)
      .get(`/api/requests/${unrelatedSubmit.body.request.id}`)
      .set('Authorization', `Bearer ${pcDgm.token}`);
    expect(pcDgmViewUnrelated.status).toBe(403);
  });

  it('allows same-department employees to view colleagues submitted requests while keeping drafts private, unrelated departments isolated, and approval restricted', async () => {
    const isTeamRecords = [
      ...ORG_API_RECORDS,
      {
        EMP_NO: '23791',
        EMP_NAME: 'IS TL',
        EMP_GRADE: 'Z12',
        DESIGNATION: 'OFFICER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.tl@company.invalid',
        REPORTING_MANAGERNO: '25007',
        REPORTING_MANAGER: 'BHARAT GOWDA',
        HOD_NO: '25062',
        HOD: 'CHETAN H'
      },
      {
        EMP_NO: '23792',
        EMP_NAME: 'IS TRAINEE A',
        EMP_GRADE: 'AP3',
        DESIGNATION: 'APPRENTICE',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.trainee.a@company.invalid',
        REPORTING_MANAGERNO: '25007',
        REPORTING_MANAGER: 'BHARAT GOWDA',
        HOD_NO: '25062',
        HOD: 'CHETAN H'
      },
      {
        EMP_NO: '23793',
        EMP_NAME: 'IS TRAINEE B',
        EMP_GRADE: 'AP3',
        DESIGNATION: 'APPRENTICE',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.trainee.b@company.invalid',
        REPORTING_MANAGERNO: '23799',
        REPORTING_MANAGER: 'IS MANAGER',
        HOD_NO: '25062',
        HOD: 'CHETAN H'
      },
      {
        EMP_NO: '23799',
        EMP_NAME: 'IS MANAGER',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.manager@company.invalid',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '25062',
        HOD: 'CHETAN H'
      }
    ];

    const { repo, app } = createOrgHarness(isTeamRecords);
    const isTl = await activateAndLogin(app, repo, '23791', 'IsTeam#1');
    const isTraineeA = await activateAndLogin(app, repo, '23792', 'IsTeam#1');
    const isTraineeB = await activateAndLogin(app, repo, '23793', 'IsTeam#1');
    const otherDeptUser = await activateAndLogin(app, repo, '00751', 'OtherDept#1'); // 014 SAFETY & ENVIRONMENT
    const gpsUser = await activateAndLogin(app, repo, '25259', 'GpsPass#1'); // 137 PC - GPS
    await activateAndLogin(app, repo, '23799', 'IsMgrPass#1');

    // 1. Trainee A creates a draft -> must remain private ONLY to Trainee A
    const traineeADraft = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${isTraineeA.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-DRAFT',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: isTraineeA.user.departmentId,
        requesterPicEmail: isTraineeA.user.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '5',
            proposedValue: '10'
          }
        ]
      });
    expect(traineeADraft.status).toBe(201);
    const draftId = traineeADraft.body.request.id as string;

    // 2. IS TL submits a request in INFORMATION SYSTEMS (099)
    const tlSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${isTl.token}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-IS-10',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: isTl.user.departmentId,
        requesterPicEmail: isTl.user.email,
        stageApprovers: { '1': '23799' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'IS LINE PART SPEC',
            presentValue: '12 Nos',
            proposedValue: '24 Nos'
          }
        ]
      });
    expect(tlSubmit.status).toBe(201);
    const submittedId = tlSubmit.body.request.id as string;

    // 3. Same-department colleague (Trainee B) sees TL's submitted request on dashboard & list,
    //    cannot see Trainee A's draft, and myRequestsCount stays 0
    const traineeBDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${isTraineeB.token}`);
    const traineeBList = await request(app)
      .get('/api/requests')
      .set('Authorization', `Bearer ${isTraineeB.token}`);
    expect(traineeBDash.status).toBe(200);
    expect(traineeBDash.body.counts.total).toBe(1);
    expect(traineeBDash.body.counts.inApproval).toBe(1);
    expect(traineeBDash.body.counts.draft).toBe(0);
    expect(traineeBDash.body.counts.myRequestsCount).toBe(0);
    expect(traineeBDash.body.counts.total).toBe(traineeBList.body.requests.length);
    expect(traineeBDash.body.recentRequests[0].id).toBe(submittedId);
    expect(traineeBDash.body.recentRequests[0].requesterName).toBe('IS TL');
    expect(traineeBDash.body.recentRequests[0].requesterEmployeeCode).toBe('23791');

    // Trainee A sees BOTH own draft (draft: 1) and TL's submitted request (inApproval: 1, total: 2)
    const traineeADash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${isTraineeA.token}`);
    expect(traineeADash.body.counts.total).toBe(2);
    expect(traineeADash.body.counts.draft).toBe(1);
    expect(traineeADash.body.counts.inApproval).toBe(1);
    expect(traineeADash.body.counts.myRequestsCount).toBe(1);

    // Trainee B opens TL's submitted request & Change Point items, preserving original requester
    const traineeBView = await request(app)
      .get(`/api/requests/${submittedId}`)
      .set('Authorization', `Bearer ${isTraineeB.token}`);
    expect(traineeBView.status).toBe(200);
    expect(traineeBView.body.request.requesterName).toBe('IS TL');
    expect(traineeBView.body.request.requesterEmployeeCode).toBe('23791');
    expect(traineeBView.body.request.requesterDepartmentName).toBe('INFORMATION SYSTEMS');
    expect(traineeBView.body.request.items[0].itemDescriptionSpec).toBe('IS LINE PART SPEC');

    // Trainee B gets 403 trying to view Trainee A's draft
    const traineeBViewDraft = await request(app)
      .get(`/api/requests/${draftId}`)
      .set('Authorization', `Bearer ${isTraineeB.token}`);
    expect(traineeBViewDraft.status).toBe(403);

    // Trainee B can view TL's request, NOT approve or reject it -> 403
    const unauthApprove = await request(app)
      .post(`/api/requests/${submittedId}/approve`)
      .set('Authorization', `Bearer ${isTraineeB.token}`)
      .send({ expectedStage: 1, nextApproverEmployeeCode: '25062' });
    expect(unauthApprove.status).toBe(403);
    const unauthReject = await request(app)
      .post(`/api/requests/${submittedId}/reject`)
      .set('Authorization', `Bearer ${isTraineeB.token}`)
      .send({ expectedStage: 1, comments: 'Not authorized' });
    expect(unauthReject.status).toBe(403);

    // 4. Unrelated department employee (014) CANNOT see IS requests on dashboard or GET /api/requests/:id
    const otherDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${otherDeptUser.token}`);
    expect(otherDash.body.counts.total).toBe(0);
    const otherView = await request(app)
      .get(`/api/requests/${submittedId}`)
      .set('Authorization', `Bearer ${otherDeptUser.token}`);
    expect(otherView.status).toBe(403);

    // 5. GPS user (PC - GPS 137) sees non-draft cross-department request, excludes draft
    const gpsDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${gpsUser.token}`);
    expect(gpsDash.body.visibilityScope).toBe('ALL_DEPARTMENTS');
    expect(gpsDash.body.counts.draft).toBe(0);
    expect(gpsDash.body.recentRequests.some((r: { id: string }) => r.id === submittedId)).toBe(true);
    expect(gpsDash.body.recentRequests.some((r: { id: string }) => r.id === draftId)).toBe(false);

    // 6. Verify DashboardPage heading displays "Recent Requests" (and not "My Recent Requests")
    const dashboardSource = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/pages/DashboardPage.tsx'),
      'utf8'
    );
    expect(dashboardSource).not.toContain("'My Recent Requests'");
    expect(dashboardSource).toContain("'Recent Requests'");
  });
});
