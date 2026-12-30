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

interface MockDirRow {
  EMP_NO: string;
  EMP_NAME: string;
  EMP_GRADE: string;
  DESIGNATION: string;
  DEPARTMENT: string;
  DEPARTMENTNAME: string;
  MAILID: string;
  REPORTING_MANAGEREMPNO: string;
  REPORTING_MANAGER: string;
  HOD_EMPNO: string;
  HOD: string;
}

function buildDirectoryDataset(): MockDirRow[] {
  return [
    // Unrelated Dept 099 (INFORMATION SYSTEMS)
    {
      EMP_NO: '11001',
      EMP_NAME: 'IS ENGINEER REQ',
      EMP_GRADE: 'Z21',
      DESIGNATION: 'SENIOR ENGINEER',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'is.req@company.invalid',
      REPORTING_MANAGEREMPNO: '11003',
      REPORTING_MANAGER: 'IS DEPT MANAGER',
      HOD_EMPNO: '11004',
      HOD: 'IS DEPT DGM'
    },
    {
      EMP_NO: '11002',
      EMP_NAME: 'IS ASST MGR',
      EMP_GRADE: 'Z23',
      DESIGNATION: 'ASSISTANT MANAGER',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'is.am@company.invalid',
      REPORTING_MANAGEREMPNO: '11003',
      REPORTING_MANAGER: 'IS DEPT MANAGER',
      HOD_EMPNO: '11004',
      HOD: 'IS DEPT DGM'
    },
    {
      EMP_NO: '11003',
      EMP_NAME: 'IS DEPT MANAGER',
      EMP_GRADE: 'Z32',
      DESIGNATION: 'MANAGER',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'is.mgr@company.invalid',
      REPORTING_MANAGEREMPNO: '11004',
      REPORTING_MANAGER: 'IS DEPT DGM',
      HOD_EMPNO: '11004',
      HOD: 'IS DEPT DGM'
    },
    {
      EMP_NO: '11004',
      EMP_NAME: 'IS DEPT DGM',
      EMP_GRADE: 'Z41',
      DESIGNATION: 'DEPUTY GENERAL MANAGER',
      DEPARTMENT: '099',
      DEPARTMENTNAME: 'INFORMATION SYSTEMS',
      MAILID: 'is.dgm@company.invalid',
      REPORTING_MANAGEREMPNO: '',
      REPORTING_MANAGER: '',
      HOD_EMPNO: '11004',
      HOD: 'IS DEPT DGM'
    },

    // Strict PC - GPS Department (137)
    {
      EMP_NO: '12001',
      EMP_NAME: 'GPS OFFICER TL',
      EMP_GRADE: 'Z12',
      DESIGNATION: 'OFFICER',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.tl@company.invalid',
      REPORTING_MANAGEREMPNO: '12004',
      REPORTING_MANAGER: 'GPS DEPUTY MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '12002',
      EMP_NAME: 'GPS SR ENG GL',
      EMP_GRADE: 'Z21',
      DESIGNATION: 'SENIOR ENGINEER',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.gl@company.invalid',
      REPORTING_MANAGEREMPNO: '12004',
      REPORTING_MANAGER: 'GPS DEPUTY MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '12003',
      EMP_NAME: 'GPS EXECUTIVE EXCLUDED',
      EMP_GRADE: 'Z12',
      DESIGNATION: 'EXECUTIVE',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.exec@company.invalid',
      REPORTING_MANAGEREMPNO: '12004',
      REPORTING_MANAGER: 'GPS DEPUTY MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '12004',
      EMP_NAME: 'GPS DEPUTY MGR',
      EMP_GRADE: 'Z31',
      DESIGNATION: '  deputy manager ',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.dm@company.invalid',
      REPORTING_MANAGEREMPNO: '13004',
      REPORTING_MANAGER: 'PC LOGISTICS DGM',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '12005',
      EMP_NAME: 'GPS ASST MGR EXCLUDED',
      EMP_GRADE: 'Z23',
      DESIGNATION: 'ASSISTANT MANAGER',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.am@company.invalid',
      REPORTING_MANAGEREMPNO: '12004',
      REPORTING_MANAGER: 'GPS DEPUTY MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '12006',
      EMP_NAME: 'GPS OPERATOR EXCLUDED',
      EMP_GRADE: 'OP5',
      DESIGNATION: 'SENIOR MULTI SKILLED OPERATOR',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.op@company.invalid',
      REPORTING_MANAGEREMPNO: '12004',
      REPORTING_MANAGER: 'GPS DEPUTY MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '12007',
      EMP_NAME: 'GPS TRAINEE EXCLUDED',
      EMP_GRADE: 'TD1',
      DESIGNATION: 'TRAINEE',
      DEPARTMENT: '137',
      DEPARTMENTNAME: 'PC - GPS',
      MAILID: 'gps.trainee@company.invalid',
      REPORTING_MANAGEREMPNO: '12004',
      REPORTING_MANAGER: 'GPS DEPUTY MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },

    // Parent PC AND LOGISTICS (130) & PC - PLANNING (135)
    {
      EMP_NO: '13001',
      EMP_NAME: 'PC NON-GPS SR ENG',
      EMP_GRADE: 'Z22',
      DESIGNATION: 'SENIOR ENGINEER',
      DEPARTMENT: '135',
      DEPARTMENTNAME: 'PC - PLANNING',
      MAILID: 'pcplan.sreng@company.invalid',
      REPORTING_MANAGEREMPNO: '13003',
      REPORTING_MANAGER: 'PC LOGISTICS SR MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '13002',
      EMP_NAME: 'PC LOGISTICS DM NON-GPS',
      EMP_GRADE: 'Z31',
      DESIGNATION: 'DEPUTY MANAGER',
      DEPARTMENT: '130',
      DEPARTMENTNAME: 'PC AND LOGISTICS',
      MAILID: 'pc.dm@company.invalid',
      REPORTING_MANAGEREMPNO: '13003',
      REPORTING_MANAGER: 'PC LOGISTICS SR MGR',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '13003',
      EMP_NAME: 'PC LOGISTICS SR MGR UNLINKED',
      EMP_GRADE: 'Z33',
      DESIGNATION: 'SENIOR MANAGER',
      DEPARTMENT: '130',
      DEPARTMENTNAME: 'PC AND LOGISTICS',
      MAILID: 'pc.srmgr@company.invalid',
      REPORTING_MANAGEREMPNO: '13004',
      REPORTING_MANAGER: 'PC LOGISTICS DGM',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '13005',
      EMP_NAME: 'PC LOGISTICS MGR UNLINKED',
      EMP_GRADE: 'Z32',
      DESIGNATION: 'MANAGER',
      DEPARTMENT: '130',
      DEPARTMENTNAME: 'PC AND LOGISTICS',
      MAILID: 'pc.mgr@company.invalid',
      REPORTING_MANAGEREMPNO: '13004',
      REPORTING_MANAGER: 'PC LOGISTICS DGM',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    },
    {
      EMP_NO: '13004',
      EMP_NAME: 'PC LOGISTICS DGM',
      EMP_GRADE: 'Z41',
      DESIGNATION: 'DEPUTY GENERAL MANAGER',
      DEPARTMENT: '130',
      DEPARTMENTNAME: 'PC AND LOGISTICS',
      MAILID: 'pc.dgm@company.invalid',
      REPORTING_MANAGEREMPNO: '',
      REPORTING_MANAGER: '',
      HOD_EMPNO: '13004',
      HOD: 'PC LOGISTICS DGM'
    }
  ];
}

function createDynamicTestApp(getRows: () => MockDirRow[]) {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  const fetchMock = vi.fn(async (url: string) => {
    const page = new URL(url).searchParams.get('page');
    return new Response(JSON.stringify({ data: page === '1' ? getRows() : [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  });

  const directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl: 'http://directory.company.invalid/api/employees?page=1',
    cacheTtlMs: 0,
    fetchFn: fetchMock as unknown as typeof fetch
  });
  const notifications = new MockNotificationService(repo);
  integrations.directory = directory;
  integrations.notifications = notifications;
  integrations.partMaster = new MockGpsPartMasterService(repo);
  integrations.auth = new EmployeePasswordAuthService(repo, directory, notifications);
  return { repo, app: createApp(repo, integrations) };
}

async function activateUser(
  app: ReturnType<typeof createApp>,
  repo: LocalDevRepository,
  empNo: string,
  pass = 'DynamicPass#1'
) {
  const reqRes = await request(app).post('/api/auth/activate/request').send({ employeeId: empNo });
  expect(reqRes.status).toBe(200);
  const logs = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
  const targetLog = logs.find((n) => n.messageBody.includes(`Employee ID: ${empNo}`)) ?? logs[0];
  const match = targetLog?.messageBody.match(/Activation Code:\s*([A-Z0-9]{8})/);
  expect(match).not.toBeNull();
  const res = await request(app).post('/api/auth/activate').send({
    employeeId: empNo,
    verificationCode: match![1],
    newPassword: pass,
    confirmPassword: pass
  });
  expect(res.status).toBe(200);
  return { token: res.body.token as string, user: res.body.user };
}

describe('Dynamic GPS Approver Filtering (Department, Designation & Hierarchy — No Hardcoding)', () => {
  it('filters Stage 3 (TL/GL), Stage 4 (DM), Stage 5 (HOD) and Stages 1-2 dynamically and rejects ineligible selections on backend', async () => {
    let dataset = buildDirectoryDataset();
    const { repo, app } = createDynamicTestApp(() => dataset);

    const reqUser = await activateUser(app, repo, '11001');
    const isMgr = await activateUser(app, repo, '11003');
    const isDgm = await activateUser(app, repo, '11004');
    const gpsTl = await activateUser(app, repo, '12001');
    const gpsGl = await activateUser(app, repo, '12002');
    const gpsDm = await activateUser(app, repo, '12004');
    const pcDgm = await activateUser(app, repo, '13004');

    const requesterDeptId = reqUser.user.departmentId as string;

    // 1. Stage 3 (GPS TL/GL): ONLY OFFICER (12001) and SENIOR ENGINEER (12002) in strict PC - GPS
    const s3Res = await request(app)
      .get('/api/employees?stage=3')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s3Res.status).toBe(200);
    expect(
      s3Res.body.employees.map((e: { employeeCode: string }) => e.employeeCode).sort()
    ).toEqual(['12001', '12002']);

    // 2. Stage 4 (GPS DM): ONLY DEPUTY MANAGER (12004) in strict PC - GPS — excludes AM (12005), non-GPS DM (13002), Manager/SrMgr
    const s4Res = await request(app)
      .get('/api/employees?stage=4')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s4Res.status).toBe(200);
    expect(s4Res.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '12004'
    ]);

    // 3. Stage 5 (GPS Manager/HOD): ONLY PC AND LOGISTICS DGM (13004) via DGM HOD rule & hierarchy — NOT unlinked SrMgr (13003), Mgr (13005), or IS DGM (11004)
    const s5Res = await request(app)
      .get('/api/employees?stage=5')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s5Res.status).toBe(200);
    expect(s5Res.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '13004'
    ]);

    // 4. Stage 1 & 2 for IS dept: Stage 1 returns ONLY IS Manager (11003) — AM (11002) & DGM (11004) excluded from Stage 1
    const s1Res = await request(app)
      .get(`/api/employees?stage=1&requesterDeptId=${encodeURIComponent(requesterDeptId)}`)
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s1Res.status).toBe(200);
    expect(s1Res.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '11003'
    ]);

    const s2Res = await request(app)
      .get(`/api/employees?stage=2&requesterDeptId=${encodeURIComponent(requesterDeptId)}`)
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s2Res.status).toBe(200);
    expect(s2Res.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '11004'
    ]);

    // 5. Dynamic updates + DGM-first HOD precedence rule without code changes:
    //    - Add a GENERAL MANAGER (13006) and VICE PRESIDENT (13007) in PC AND LOGISTICS alongside DGM (13004),
    //      and a VP (11005) in INFORMATION SYSTEMS alongside DGM (11004).
    //    - Promote/demote 12002 (SENIOR ENGINEER -> DEPUTY MANAGER) and 12001 (OFFICER -> EXECUTIVE).
    const baseWithHigherAuth: MockDirRow[] = [
      ...dataset,
      {
        EMP_NO: '11005',
        EMP_NAME: 'IS VP HIGHER',
        EMP_GRADE: 'Z52',
        DESIGNATION: 'VICE PRESIDENT',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.vp@company.invalid',
        REPORTING_MANAGEREMPNO: '',
        REPORTING_MANAGER: '',
        HOD_EMPNO: '11005',
        HOD: 'IS VP HIGHER'
      },
      {
        EMP_NO: '13006',
        EMP_NAME: 'PC LOGISTICS GM',
        EMP_GRADE: 'Z51',
        DESIGNATION: 'GENERAL MANAGER',
        DEPARTMENT: '130',
        DEPARTMENTNAME: 'PC AND LOGISTICS',
        MAILID: 'pc.gm@company.invalid',
        REPORTING_MANAGEREMPNO: '13007',
        REPORTING_MANAGER: 'PC LOGISTICS VP',
        HOD_EMPNO: '13006',
        HOD: 'PC LOGISTICS GM'
      },
      {
        EMP_NO: '13007',
        EMP_NAME: 'PC LOGISTICS VP',
        EMP_GRADE: 'Z52',
        DESIGNATION: 'VICE PRESIDENT',
        DEPARTMENT: '130',
        DEPARTMENTNAME: 'PC AND LOGISTICS',
        MAILID: 'pc.vp@company.invalid',
        REPORTING_MANAGEREMPNO: '',
        REPORTING_MANAGER: '',
        HOD_EMPNO: '13007',
        HOD: 'PC LOGISTICS VP'
      }
    ];

    dataset = baseWithHigherAuth.map((row) => {
      if (row.EMP_NO === '12002') return { ...row, DESIGNATION: 'DEPUTY MANAGER', EMP_GRADE: 'Z31' };
      if (row.EMP_NO === '12001') return { ...row, DESIGNATION: 'EXECUTIVE', EMP_GRADE: 'Z12' };
      if (row.EMP_NO === '12004') return { ...row, REPORTING_MANAGEREMPNO: '13003' };
      return row;
    });

    const s3After = await request(app)
      .get('/api/employees?stage=3')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s3After.body.employees).toEqual([]); // Both 12001 (EXECUTIVE) and 12002 (now DM) excluded

    const s4After = await request(app)
      .get('/api/employees?stage=4')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(
      s4After.body.employees.map((e: { employeeCode: string }) => e.employeeCode).sort()
    ).toEqual(['12002', '12004']);

    // When DGM IS present, ONLY DGM is HOD (higher authorities GM/VP and SrMgr are excluded)
    const s5WithDgm = await request(app)
      .get('/api/employees?stage=5')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s5WithDgm.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '13004'
    ]);

    const s2WithDgm = await request(app)
      .get(`/api/employees?stage=2&requesterDeptId=${encodeURIComponent(requesterDeptId)}`)
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s2WithDgm.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '11004'
    ]);

    // If DGM is NOT present, higher authority takes over (GM before VP)
    dataset = baseWithHigherAuth.filter((r) => r.EMP_NO !== '13004' && r.EMP_NO !== '11004');
    const s5WhenNoDgm = await request(app)
      .get('/api/employees?stage=5')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s5WhenNoDgm.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '13006'
    ]);

    const s2WhenNoDgm = await request(app)
      .get(`/api/employees?stage=2&requesterDeptId=${encodeURIComponent(requesterDeptId)}`)
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s2WhenNoDgm.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '11005'
    ]);

    // If neither DGM nor GM is present, VP takes over Stage 5
    dataset = baseWithHigherAuth.filter((r) => r.EMP_NO !== '13004' && r.EMP_NO !== '13006');
    const s5WhenOnlyVp = await request(app)
      .get('/api/employees?stage=5')
      .set('Authorization', `Bearer ${reqUser.token}`);
    expect(s5WhenOnlyVp.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
      '13007'
    ]);

    // Restore original dataset for backend submit + approval transition validation checks
    dataset = buildDirectoryDataset();

    // 6. Backend enforcement on POST /api/requests/submit
    const baseBody = {
      requestType: 'Change',
      locationDivision: 'Common',
      line: 'Common',
      operation: 'OP-DYN',
      purpose: 'New project requirement',
      changingPoint: 'Standard stock need to revise',
      requesterDeptId,
      requesterPicEmail: reqUser.user.email,
      items: [
        {
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE PART',
          presentValue: '10',
          proposedValue: '20'
        }
      ]
    };

    // Assistant Manager (11002) rejected for Stage 1 Manager
    const badAmS1 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqUser.token}`)
      .send({ ...baseBody, stageApprovers: { '1': '11002' } });
    expect(badAmS1.status).toBe(400);
    expect(badAmS1.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // EXECUTIVE (12003) rejected for Stage 3 GPS TL
    const badExecS3 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqUser.token}`)
      .send({ ...baseBody, stageApprovers: { '1': '11003', '3_TL': '12003', '3_GL': '12002' } });
    expect(badExecS3.status).toBe(400);
    expect(badExecS3.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // Assistant Manager (12005) & PC Logistics DM (13002) rejected for Stage 4 GPS DM
    const badAmS4 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqUser.token}`)
      .send({ ...baseBody, stageApprovers: { '1': '11003', '4': '12005' } });
    expect(badAmS4.status).toBe(400);
    expect(badAmS4.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    const badNonGpsDmS4 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqUser.token}`)
      .send({ ...baseBody, stageApprovers: { '1': '11003', '4': '13002' } });
    expect(badNonGpsDmS4.status).toBe(400);
    expect(badNonGpsDmS4.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // Unlinked PC & Logistics Senior Manager (13003) & IS DGM (11004) rejected for Stage 5
    const badUnlinkedMgrS5 = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqUser.token}`)
      .send({ ...baseBody, stageApprovers: { '1': '11003', '5': '13003' } });
    expect(badUnlinkedMgrS5.status).toBe(400);
    expect(badUnlinkedMgrS5.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    // 7. Submit valid request and verify Stage approval transitions enforce eligibility too
    const validSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqUser.token}`)
      .send({ ...baseBody, stageApprovers: { '1': '11003' } });
    expect(validSubmit.status).toBe(201);
    const reqId = validSubmit.body.request.id as string;

    // Stage 1 -> Stage 2: reject non-HOD 11002; accept IS DGM (11004)
    const badNextS2 = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${isMgr.token}`)
      .send({ expectedStage: 1, nextApproverEmployeeCode: '11002' });
    expect(badNextS2.status).toBe(400);
    expect(badNextS2.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${isMgr.token}`)
          .send({ expectedStage: 1, nextApproverEmployeeCode: '11004' })
      ).status
    ).toBe(200);

    // Stage 2 -> Stage 3: reject EXECUTIVE (12003) & non-GPS Senior Engineer (13001); accept GPS TL (12001) + GPS GL (12002)
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${isDgm.token}`)
          .send({ expectedStage: 2, nextGpsTlEmployeeCode: '12003', nextGpsGlEmployeeCode: '12002' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${isDgm.token}`)
          .send({ expectedStage: 2, nextGpsTlEmployeeCode: '12001', nextGpsGlEmployeeCode: '13001' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${isDgm.token}`)
          .send({ expectedStage: 2, nextGpsTlEmployeeCode: '12001', nextGpsGlEmployeeCode: '12002' })
      ).status
    ).toBe(200);

    // Stage 3 -> TL approves first (stays Stage 3), then GL approves -> reject AM (12005); accept GPS DM (12004)
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${gpsTl.token}`)
          .send({ expectedStage: 3 })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${gpsGl.token}`)
          .send({ expectedStage: 3, nextApproverEmployeeCode: '12005' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${gpsGl.token}`)
          .send({ expectedStage: 3, nextApproverEmployeeCode: '12004' })
      ).status
    ).toBe(200);

    // Stage 4 -> Stage 5: reject unlinked PC Manager (13005); accept PC AND LOGISTICS DGM (13004)
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${gpsDm.token}`)
          .send({ expectedStage: 4, nextApproverEmployeeCode: '13005' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${gpsDm.token}`)
          .send({ expectedStage: 4, nextApproverEmployeeCode: '13004' })
      ).status
    ).toBe(200);

    // Stage 5 Final Approval succeeds cleanly
    const finalRes = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${pcDgm.token}`)
      .send({ expectedStage: 5, comments: 'Approved by PC & Logistics DGM (HOD of GPS)' });
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.request.status).toBe('FINAL_APPROVED');
  });

  it('wires stage-filtered queries across frontend referenceCatalogCache, RequestFormPage, and RequestDetailPage', () => {
    const cacheSrc = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/services/referenceCatalogCache.ts'),
      'utf8'
    );
    const formSrc = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/pages/RequestFormPage.tsx'),
      'utf8'
    );
    const detailSrc = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/pages/RequestDetailPage.tsx'),
      'utf8'
    );

    expect(cacheSrc).toContain("params.set('stage', String(options.stage))");
    expect(cacheSrc).toContain("params.set('requesterDeptId', deptKey)");
    expect(formSrc).toContain("getCachedEmployees({ stage: 3, role: 'TL' })");
    expect(formSrc).toContain("getCachedEmployees({ stage: 3, role: 'GL' })");
    expect(formSrc).toContain('getCachedEmployees({ stage: 4 })');
    expect(formSrc).toContain('getCachedEmployees({ stage: 5 })');
    expect(formSrc).toContain('employees={optionsForStage}');
    expect(detailSrc).toContain('stage: nextApprovalStage.stageNumber');
  });

  it('wires 6 consistent approval routing cards and real-API test employee 23790 across all stages without dummy data', async () => {
    const formSrc = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/pages/RequestFormPage.tsx'),
      'utf8'
    );
    const helper = await import('../../frontend/src/utils/testStageApprover');

    // All 6 stage cards appear in exact order with Stage 3A & Stage 3B separated, no badges/helper clutter, "Enter name" placeholder
    const expectedHeadings = [
      "stageLabel: 'Stage 1'",
      "roleTitle: 'User Manager'",
      "placeholder: 'Enter name'",
      "stageLabel: 'Stage 2'",
      "roleTitle: 'User HOD'",
      "stageLabel: 'Stage 3A'",
      "roleTitle: 'GPS TL'",
      "stageLabel: 'Stage 3B'",
      "roleTitle: 'GPS GL'",
      "stageLabel: 'Stage 4'",
      "roleTitle: 'GPS Deputy Manager (DM)'",
      "stageLabel: 'Stage 5'",
      "roleTitle: 'GPS Manager/HOD'"
    ];
    let lastPos = -1;
    for (const marker of expectedHeadings) {
      const pos = formSrc.indexOf(marker, lastPos + 1);
      expect(pos, `Missing or out-of-order UI card marker: ${marker}`).toBeGreaterThan(lastPos);
      lastPos = pos;
    }
    expect(formSrc).not.toContain('Search by Employee Name or ID');
    expect(formSrc).not.toContain("badgeText: 'Required'");
    expect(formSrc).not.toContain("badgeText: 'Dual'");
    expect(formSrc).not.toContain("badgeText: 'Final'");

    // All 6 dropdown lists pass through withResolvedTestStageApprover
    expect(formSrc).toContain("'1': withResolvedTestStageApprover(stageEmployees['1'], resolvedTestApprover)");
    expect(formSrc).toContain("'2': withResolvedTestStageApprover(stageEmployees['2'], resolvedTestApprover)");
    expect(formSrc).toContain("'3_TL': withResolvedTestStageApprover(stageEmployees['3_TL'], resolvedTestApprover)");
    expect(formSrc).toContain("'3_GL': withResolvedTestStageApprover(stageEmployees['3_GL'], resolvedTestApprover)");
    expect(formSrc).toContain("'4': withResolvedTestStageApprover(stageEmployees['4'], resolvedTestApprover)");
    expect(formSrc).toContain("'5': withResolvedTestStageApprover(stageEmployees['5'], resolvedTestApprover)");

    // Helper uses only real API records (never dummy details) and deduplicates 23790 / E23790 / leading zeros
    const existing = [
      {
        employeeCode: '00101',
        displayName: 'Bob Dept Mgr',
        designation: 'MANAGER',
        departmentCode: '010',
        departmentName: 'ENGINE ASSEMBLY',
        email: 'bob@company.example'
      }
    ];
    const real23790 = {
      employeeCode: '23790',
      displayName: 'REAL API USER',
      designation: 'ENGINEER',
      departmentCode: '099',
      departmentName: 'INFORMATION SYSTEMS',
      email: 'real.23790@company.example'
    };
    expect(helper.findRealTestStageApprover(existing)).toBeNull();
    expect(helper.findRealTestStageApprover([...existing, { ...real23790, employeeCode: '023790' }])).toMatchObject({
      employeeCode: '023790',
      displayName: 'REAL API USER'
    });
    expect(helper.withResolvedTestStageApprover(existing, null)).toHaveLength(1);

    const enriched = helper.withResolvedTestStageApprover(existing, real23790);
    expect(enriched).toHaveLength(2);
    expect(enriched[0].employeeCode).toBe('00101');
    expect(enriched[1].employeeCode).toBe('23790');

    // No duplicate if directory already returned E23790 or 23790 or 023790
    expect(helper.withResolvedTestStageApprover(enriched, real23790)).toHaveLength(2);
    expect(
      helper.withResolvedTestStageApprover(
        [{ ...existing[0], employeeCode: 'E23790', displayName: 'API VARIANT' }],
        real23790
      )
    ).toHaveLength(1);
    expect(
      helper.withResolvedTestStageApprover(
        [{ ...existing[0], employeeCode: '023790', displayName: 'API LEADING ZERO' }],
        real23790
      )
    ).toHaveLength(1);
  });

  it('Stage 1 Manager dropdown for Information Systems shows only IS Managers, excludes Finance & Accounts Managers/SVP, AM, DM, and shared-prefix depts', async () => {
    let isDataset: MockDirRow[] = [
      {
        EMP_NO: '23790',
        EMP_NAME: 'IS TRAINEE REQ',
        EMP_GRADE: 'AP3',
        DESIGNATION: 'APPRENTICE',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.req@company.invalid',
        REPORTING_MANAGEREMPNO: '25568',
        REPORTING_MANAGER: 'IS MGR ONE',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      {
        EMP_NO: '25568',
        EMP_NAME: 'IS MGR ONE',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.mgr1@company.invalid',
        REPORTING_MANAGEREMPNO: '25524',
        REPORTING_MANAGER: 'FINANCE SVP',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      {
        EMP_NO: '00721',
        EMP_NAME: 'IS MGR TWO',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.mgr2@company.invalid',
        REPORTING_MANAGEREMPNO: '25832',
        REPORTING_MANAGER: 'FINANCE MGR',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      {
        EMP_NO: '00250',
        EMP_NAME: 'IS ASST MGR EXCLUDED',
        EMP_GRADE: 'Z23',
        DESIGNATION: 'ASSISTANT MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.am@company.invalid',
        REPORTING_MANAGEREMPNO: '00721',
        REPORTING_MANAGER: 'IS MGR TWO',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      {
        EMP_NO: '25901',
        EMP_NAME: 'IS DEPUTY MGR EXCLUDED',
        EMP_GRADE: 'Z31',
        DESIGNATION: 'DEPUTY MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'is.dm@company.invalid',
        REPORTING_MANAGEREMPNO: '00721',
        REPORTING_MANAGER: 'IS MGR TWO',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      // Finance & Accounts Manager and SVP (even referenced as REPORTING_MANAGEREMPNO by IS employees!)
      {
        EMP_NO: '25832',
        EMP_NAME: 'FINANCE MGR',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '004',
        DEPARTMENTNAME: 'FINANCE & ACCOUNTS',
        MAILID: 'fin.mgr@company.invalid',
        REPORTING_MANAGEREMPNO: '25524',
        REPORTING_MANAGER: 'FINANCE SVP',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      {
        EMP_NO: '25524',
        EMP_NAME: 'FINANCE SVP',
        EMP_GRADE: 'Z62',
        DESIGNATION: 'SENIOR VICE PRESIDENT',
        DEPARTMENT: '004',
        DEPARTMENTNAME: 'FINANCE & ACCOUNTS',
        MAILID: 'fin.svp@company.invalid',
        REPORTING_MANAGEREMPNO: '',
        REPORTING_MANAGER: '',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      },
      // Shared-prefix department must NEVER match INFORMATION SYSTEMS
      {
        EMP_NO: '25990',
        EMP_NAME: 'IS SECURITY MGR',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '098',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS SECURITY',
        MAILID: 'isec.mgr@company.invalid',
        REPORTING_MANAGEREMPNO: '',
        REPORTING_MANAGER: '',
        HOD_EMPNO: '25524',
        HOD: 'FINANCE SVP'
      }
    ];

    const { repo, app } = createDynamicTestApp(() => isDataset);
    const isReq = await activateUser(app, repo, '23790');
    const isMgrOne = await activateUser(app, repo, '25568');

    // Stage 1 query (even omitting ?requesterDeptId -> uses authenticated requester's department)
    const stage1List = await request(app)
      .get('/api/employees?stage=1')
      .set('Authorization', `Bearer ${isReq.token}`);
    expect(stage1List.status).toBe(200);
    expect(
      stage1List.body.employees.map((e: { employeeCode: string }) => e.employeeCode).sort()
    ).toEqual(['00721', '25568']);

    // Server-side submission validation rejects Finance Mgr, Finance SVP, IS AM, IS DM, and prefix-sharing 098 Mgr
    const reqBase = {
      requestType: 'Change',
      locationDivision: 'Common',
      line: 'Common',
      operation: 'OP-IS-1',
      purpose: 'New project requirement',
      changingPoint: 'Standard stock need to revise',
      requesterDeptId: isReq.user.departmentId,
      requesterPicEmail: isReq.user.email,
      items: [
        {
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE PART',
          presentValue: '1',
          proposedValue: '2'
        }
      ]
    };

    for (const blockedEmpNo of ['25832', '25524', '00250', '25901', '25990']) {
      const badRes = await request(app)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${isReq.token}`)
        .send({ ...reqBase, stageApprovers: { '1': blockedEmpNo } });
      expect(badRes.status).toBe(400);
      expect(badRes.body.code).toBe('INELIGIBLE_STAGE_APPROVER');
    }

    // Valid IS Manager succeeds
    const validRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${isReq.token}`)
      .send({ ...reqBase, stageApprovers: { '1': isMgrOne.user.employeeCode } });
    expect(validRes.status).toBe(201);

    // Dynamic update: promoting 00250 from ASSISTANT MANAGER -> MANAGER adds them without code changes
    isDataset = isDataset.map((row) =>
      row.EMP_NO === '00250' ? { ...row, DESIGNATION: 'MANAGER' } : row
    );
    const updatedStage1 = await request(app)
      .get('/api/employees?stage=1')
      .set('Authorization', `Bearer ${isReq.token}`);
    expect(
      updatedStage1.body.employees.map((e: { employeeCode: string }) => e.employeeCode).sort()
    ).toEqual(['00250', '00721', '25568']);
  });

  it('enforces purely dynamic department and designation eligibility with zero developer approver overrides', async () => {
    const dataset: MockDirRow[] = [
      ...buildDirectoryDataset(),
      {
        EMP_NO: '23790',
        EMP_NAME: 'DEV TESTER',
        EMP_GRADE: 'AP3',
        DESIGNATION: 'APPRENTICE',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'dev.tester@company.invalid',
        REPORTING_MANAGEREMPNO: '11003',
        REPORTING_MANAGER: 'IS DEPT MANAGER',
        HOD_EMPNO: '11004',
        HOD: 'IS DEPT DGM'
      }
    ];

    const { repo, app } = createDynamicTestApp(() => dataset);
    const reqUser = await activateUser(app, repo, '11001');
    const isMgr = await activateUser(app, repo, '11003');
    const devUser = await activateUser(app, repo, '23790');

    const prevFlag = process.env.DEV_STAGE12_TEST_APPROVER_ENABLED;
    const prevCode = process.env.DEV_STAGE12_TEST_APPROVER_CODE;

    try {
      // Even if legacy env flags are present, no employee receives hardcoded Stage 1/2 bypass eligibility
      process.env.DEV_STAGE12_TEST_APPROVER_ENABLED = 'true';
      process.env.DEV_STAGE12_TEST_APPROVER_CODE = '23790';

      const s1List = await request(app)
        .get('/api/employees?stage=1')
        .set('Authorization', `Bearer ${reqUser.token}`);
      expect(s1List.status).toBe(200);
      expect(s1List.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
        '11003'
      ]);

      const s2List = await request(app)
        .get('/api/employees?stage=2')
        .set('Authorization', `Bearer ${reqUser.token}`);
      expect(s2List.status).toBe(200);
      expect(s2List.body.employees.map((e: { employeeCode: string }) => e.employeeCode)).toEqual([
        '11004'
      ]);

      for (const stageNum of [1, 2, 3, 4, 5]) {
        const sRes = await request(app)
          .get(`/api/employees?stage=${stageNum}`)
          .set('Authorization', `Bearer ${reqUser.token}`);
        expect(sRes.status).toBe(200);
        expect(
          sRes.body.employees.some((e: { employeeCode: string }) => e.employeeCode === '23790')
        ).toBe(false);
      }

      const reqPayload = {
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-DEV-12',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: reqUser.user.departmentId,
        requesterPicEmail: reqUser.user.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '10',
            proposedValue: '20'
          }
        ]
      };

      // Attempting to submit with Apprentice (23790) at Stage 1 is strictly rejected
      const blockedSubmit = await request(app)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${reqUser.token}`)
        .send({ ...reqPayload, stageApprovers: { '1': '23790' } });
      expect(blockedSubmit.status).toBe(400);
      expect(blockedSubmit.body.code).toBe('INELIGIBLE_STAGE_APPROVER');

      // Dev/Apprentice cannot approve requests assigned to real managers
      const devMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${devUser.token}`);
      expect(devMe.status).toBe(200);
      expect(devMe.body.user.isApprover).toBe(false);

      const validSubmit = await request(app)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${reqUser.token}`)
        .send({ ...reqPayload, stageApprovers: { '1': isMgr.user.employeeCode } });
      expect(validSubmit.status).toBe(201);

      const unauthApprove = await request(app)
        .post(`/api/requests/${validSubmit.body.request.id}/approve`)
        .set('Authorization', `Bearer ${devUser.token}`)
        .send({ expectedStage: 1, nextApproverEmployeeCode: '11004' });
      expect(unauthApprove.status).toBe(403);
    } finally {
      if (prevFlag === undefined) delete process.env.DEV_STAGE12_TEST_APPROVER_ENABLED;
      else process.env.DEV_STAGE12_TEST_APPROVER_ENABLED = prevFlag;
      if (prevCode === undefined) delete process.env.DEV_STAGE12_TEST_APPROVER_CODE;
      else process.env.DEV_STAGE12_TEST_APPROVER_CODE = prevCode;
    }
  });
});
