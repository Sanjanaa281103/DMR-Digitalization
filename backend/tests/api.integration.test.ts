import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { hashPassword } from '../src/utils/passwordHash';
import { LocalDevRepository } from '../src/repositories/localDevRepository';

async function activateAndGetToken(
  app: ReturnType<typeof createApp>,
  repo: LocalDevRepository,
  employeeId: string,
  newPassword: string
): Promise<string> {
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
    newPassword,
    confirmPassword: newPassword
  });
  expect(res.status).toBe(200);
  expect(res.body.status).toBe('AUTHENTICATED');
  return res.body.token as string;
}

describe('HTTP API Integration, Auth Status & 5-Stage Authorization Tests', () => {
  it('reports accurate auth status without exposing dev mock flags', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const statusRes = await request(app).get('/api/auth/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body).toEqual({
      authMode: 'password',
      passwordAuthEnabled: true
    });
    expect(statusRes.body.mockEmployeeAuthEnabled).toBeUndefined();
    expect(statusRes.body.ssoProvider).toBeUndefined();
  });

  it('enforces backend-session authentication, authorization, and full 5-stage GPS workflow via HTTP', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqAssyToken = await activateAndGetToken(app, repo, 'EMP1001', 'AssyReqPass1');
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.isDevelopmentOnly).toBeUndefined();
    const reqMachToken = await activateAndGetToken(app, repo, 'EMP2001', 'MachReqPass1');
    const mgrAssyToken = await activateAndGetToken(app, repo, 'EMP1002', 'AssyMgrPass1');
    const hodAssyToken = await activateAndGetToken(app, repo, 'EMP1003', 'AssyHodPass1');
    const gpsTlGlToken = await activateAndGetToken(app, repo, 'EMP3001', 'GpsTlGlPass1');
    const gpsGlToken = await activateAndGetToken(app, repo, 'EMP3004', 'GpsGlPass1');
    const gpsDmToken = await activateAndGetToken(app, repo, 'EMP3002', 'GpsDmPass1');
    const gpsHodToken = await activateAndGetToken(app, repo, 'EMP3003', 'GpsHodPass1');
    const adminToken = await activateAndGetToken(app, repo, 'EMP9001', 'AdminDevPass1');

    // 1. Unauthenticated access rejected
    const unauth = await request(app).get('/api/requests');
    expect(unauth.status).toBe(401);

    // 2. Dev/Admin Setup & global notification logs are strictly restricted to ADMIN role
    for (const nonAdminToken of [
      reqAssyToken,
      mgrAssyToken,
      hodAssyToken,
      gpsTlGlToken,
      gpsDmToken,
      gpsHodToken
    ]) {
      const setupDeny = await request(app)
        .get('/api/admin/setup')
        .set('Authorization', `Bearer ${nonAdminToken}`);
      expect(setupDeny.status).toBe(403);

      const globalNotifDeny = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${nonAdminToken}`);
      expect(globalNotifDeny.status).toBe(403);
    }

    const adminSetupOk = await request(app)
      .get('/api/admin/setup')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSetupOk.status).toBe(200);

    const adminNotifOk = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminNotifOk.status).toBe(200);

    // Non-admin cannot mutate admin mappings
    const nonAdminPut = await request(app)
      .put('/api/admin/mappings/dept-assy')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        deptManagerId: 'user-mgr-assy',
        deptHodId: 'user-hod-assy',
        gpsTlGlId: 'user-gps-tlgl',
        gpsDmId: 'user-gps-dm',
        gpsHodId: 'user-gps-hod'
      });
    expect(nonAdminPut.status).toBe(403);

    // 3. Requester creates incomplete draft -> NO official Change No., NO notifications, NO stages
    const createDraftRes = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Head',
        purpose: 'Abolish the part',
        changingPoint: '',
        requesterDeptId: '',
        requesterPicEmail: '',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-007',
            itemDescriptionSpec: 'SAMPLE PROXIMITY SENSOR M12 PNP [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '0 Nos',
            remarks: 'Obsolete line'
          }
        ]
      });
    expect(createDraftRes.status).toBe(201);
    expect(createDraftRes.body.request.changeNo).toBeNull();
    expect(createDraftRes.body.request.status).toBe('DRAFT');
    expect(createDraftRes.body.request.approvalStages).toHaveLength(0);
    const draftId = createDraftRes.body.request.id;

    // Reopen & edit draft -> still no official Change No.
    const updateDraftRes = await request(app)
      .put(`/api/requests/${draftId}/draft`)
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Head',
        operation: 'Station 2',
        purpose: 'Abolish the part',
        changingPoint: 'Abolish the part',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-007',
            itemDescriptionSpec: 'SAMPLE PROXIMITY SENSOR M12 PNP [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '0 Nos',
            remarks: 'Updated draft before submit'
          }
        ]
      });
    expect(updateDraftRes.status).toBe(200);
    expect(updateDraftRes.body.request.changeNo).toBeNull();

    // Submit draft -> Stage 1 PENDING (EMP1002); Change No. stays null until Stage 3 GPS TL/GL approval
    const submitRes = await request(app)
      .post(`/api/requests/${draftId}/submit`)
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .set('x-idempotency-key', 'http-submit-key-1')
      .send({
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Head',
        operation: 'Station 2',
        purpose: 'Abolish the part',
        changingPoint: 'Abolish the part',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-007',
            itemDescriptionSpec: 'SAMPLE PROXIMITY SENSOR M12 PNP [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '0 Nos',
            remarks: 'Updated draft before submit'
          }
        ]
      });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.request.status).toBe('IN_APPROVAL');
    expect(submitRes.body.request.currentStage).toBe(1);
    expect(submitRes.body.request.changeNo).toBeNull();

    // Duplicate click / second submit without idempotency fails with 409
    const duplicateSubmit = await request(app)
      .post(`/api/requests/${draftId}/submit`)
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Head',
        operation: 'Station 2',
        purpose: 'Abolish the part',
        changingPoint: 'Abolish the part',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-007',
            itemDescriptionSpec: 'SAMPLE PROXIMITY SENSOR M12 PNP [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '0 Nos'
          }
        ]
      });
    expect(duplicateSubmit.status).toBe(409);

    // Department & GPS visibility checks:
    // Non-GPS Machining user (EMP2001) cannot view Assembly (dept-assy) requests, notifications, or audit events
    const crossDeptGet = await request(app)
      .get(`/api/requests/${draftId}`)
      .set('Authorization', `Bearer ${reqMachToken}`);
    expect(crossDeptGet.status).toBe(403);

    const crossDeptList = await request(app)
      .get('/api/requests')
      .set('Authorization', `Bearer ${reqMachToken}`);
    expect(crossDeptList.status).toBe(200);
    expect(crossDeptList.body.requests.some((r: any) => r.id === draftId)).toBe(false);

    const crossDeptDashboard = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${reqMachToken}`);
    expect(crossDeptDashboard.status).toBe(200);
    expect(crossDeptDashboard.body.visibilityScope).toBe('DEPARTMENT_ONLY');
    expect(crossDeptDashboard.body.recentRequests.some((r: any) => r.id === draftId)).toBe(false);

    const nonParticipantNotif = await request(app)
      .get(`/api/notifications?requestId=${draftId}`)
      .set('Authorization', `Bearer ${reqMachToken}`);
    expect(nonParticipantNotif.status).toBe(403);

    const crossDeptAudit = await request(app)
      .get(`/api/audit-events?requestId=${draftId}`)
      .set('Authorization', `Bearer ${reqMachToken}`);
    expect(crossDeptAudit.status).toBe(403);

    // Authorized GPS user (EMP3001) can view across departments
    const gpsDashboard = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${gpsTlGlToken}`);
    expect(gpsDashboard.status).toBe(200);
    expect(gpsDashboard.body.visibilityScope).toBe('ALL_DEPARTMENTS');
    expect(gpsDashboard.body.recentRequests.some((r: any) => r.id === draftId)).toBe(true);

    const gpsDetail = await request(app)
      .get(`/api/requests/${draftId}`)
      .set('Authorization', `Bearer ${gpsTlGlToken}`);
    expect(gpsDetail.status).toBe(200);

    // Stage 1 inbox shows ONLY for EMP1002, not EMP1003 or GPS roles
    const mgrInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrInbox.body.requests.some((r: any) => r.id === draftId)).toBe(true);

    const hodInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${hodAssyToken}`);
    expect(hodInbox.body.requests.some((r: any) => r.id === draftId)).toBe(false);

    // Unauthorized user blocked
    const unauthApprove = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${reqMachToken}`)
      .send({ expectedStage: 1 });
    expect(unauthApprove.status).toBe(403);

    // Progress through Stages 1 -> 2 -> 3 -> 4 -> 5 via HTTP
    const s1 = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${mgrAssyToken}`)
      .send({ expectedStage: 1, comments: 'Stage 1 OK' });
    expect(s1.status).toBe(200);
    expect(s1.body.request.currentStage).toBe(2);
    expect(s1.body.request.changeNo).toBeNull();

    const s2 = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${hodAssyToken}`)
      .send({ expectedStage: 2, comments: 'Stage 2 OK' });
    expect(s2.status).toBe(200);
    expect(s2.body.request.currentStage).toBe(3);
    expect(s2.body.request.changeNo).toBeNull();

    const s3Tl = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${gpsTlGlToken}`)
      .send({ expectedStage: 3, comments: 'Stage 3 GPS TL OK' });
    expect(s3Tl.status).toBe(200);
    expect(s3Tl.body.request.currentStage).toBe(3);
    expect(s3Tl.body.request.changeNo).toBeNull();

    const s3 = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${gpsGlToken}`)
      .send({ expectedStage: 3, comments: 'Stage 3 GPS GL OK' });
    expect(s3.status).toBe(200);
    expect(s3.body.request.currentStage).toBe(4);
    expect(s3.body.request.changeNo).toMatch(/^GPS\d{10}$/);

    // Verify GPS DM (EMP3002) has it in inbox, while EMP1002 does NOT
    const dmInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${gpsDmToken}`);
    expect(dmInbox.body.requests.some((r: any) => r.id === draftId)).toBe(true);
    const mgrInboxAfter3 = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrInboxAfter3.body.requests.some((r: any) => r.id === draftId)).toBe(false);

    const s4 = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${gpsDmToken}`)
      .send({ expectedStage: 4, comments: 'Stage 4 GPS DM OK' });
    expect(s4.status).toBe(200);
    expect(s4.body.request.currentStage).toBe(5);

    const s5 = await request(app)
      .post(`/api/requests/${draftId}/approve`)
      .set('Authorization', `Bearer ${gpsHodToken}`)
      .send({ expectedStage: 5, comments: 'Stage 5 GPS Manager/HOD Final Approval' });
    expect(s5.status).toBe(200);
    expect(s5.body.request.status).toBe('FINAL_APPROVED');
    expect(s5.body.request.finalApprovedAt).toBeTruthy();

    // Final notification & audit trail verified
    const notifRes = await request(app)
      .get(`/api/notifications?requestId=${draftId}`)
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications.some((n: any) => n.eventType === 'FINAL_APPROVED')).toBe(
      true
    );

    const auditRes = await request(app)
      .get(`/api/audit-events?requestId=${draftId}`)
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.events.some((e: any) => e.action === 'FINAL_APPROVED')).toBe(true);
  }, 15000);

  it('restricts Approval Inbox to authorized approvers, exposes rejected requests accurately, and sets no-store cache headers', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqAssyToken = await activateAndGetToken(app, repo, 'EMP1001', 'AssyReqPass2');
    const mgrAssyToken = await activateAndGetToken(app, repo, 'EMP1002', 'AssyMgrPass2');
    const adminToken = await activateAndGetToken(app, repo, 'EMP9001', 'AdminDevPass2');

    // Non-approvers get isApprover=false and 403 on scope=inbox
    const reqMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(reqMe.status).toBe(200);
    expect(reqMe.body.user.isApprover).toBe(false);
    expect(reqMe.headers['cache-control']).toContain('no-store');

    const reqInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(reqInbox.status).toBe(403);
    expect(reqInbox.body.code).toBe('APPROVER_REQUIRED');

    const adminInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminInbox.status).toBe(403);

    const reqDashboard = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(reqDashboard.status).toBe(200);
    expect(reqDashboard.body.isApprover).toBe(false);
    expect(reqDashboard.body.pendingApprovals).toEqual([]);

    // Approver gets isApprover=true and 200 on scope=inbox
    const mgrMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrMe.status).toBe(200);
    expect(mgrMe.body.user.isApprover).toBe(true);

    const mgrInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrInbox.status).toBe(200);

    // Submit and reject a request -> verify rejected KPI & status=REJECTED list match
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Test rejection filter',
        changingPoint: 'Test rejection point',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '20 Nos'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.request.id;

    const rejectRes = await request(app)
      .post(`/api/requests/${reqId}/reject`)
      .set('Authorization', `Bearer ${mgrAssyToken}`)
      .send({ expectedStage: 1, comments: 'Rejecting for test verification' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.request.status).toBe('REJECTED');

    const dashAfterReject = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(dashAfterReject.status).toBe(200);
    expect(dashAfterReject.body.counts.rejected).toBe(1);

    const rejectedList = await request(app)
      .get('/api/requests?scope=all&status=REJECTED')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(rejectedList.status).toBe(200);
    expect(rejectedList.body.requests).toHaveLength(1);
    expect(rejectedList.body.requests[0].id).toBe(reqId);
  });

  it('blocks drafts for GPS users and restricts Create Request / My Requests for GPS, Manager, HOD, and Admin roles', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqAssyToken = await activateAndGetToken(app, repo, 'EMP1001', 'AssyReqPass3');
    const mgrAssyToken = await activateAndGetToken(app, repo, 'EMP1002', 'AssyMgrPass3');
    const hodAssyToken = await activateAndGetToken(app, repo, 'EMP1003', 'AssyHodPass3');
    const gpsTlToken = await activateAndGetToken(app, repo, 'EMP3001', 'GpsTlPass3');
    const gpsDmToken = await activateAndGetToken(app, repo, 'EMP3002', 'GpsDmPass3');
    const gpsHodToken = await activateAndGetToken(app, repo, 'EMP3003', 'GpsHodPass3');
    const adminToken = await activateAndGetToken(app, repo, 'EMP9001', 'AdminDevPass3');

    // Create a draft as requester EMP1001
    const draftRes = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-15',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '5 Nos'
          }
        ]
      });
    expect(draftRes.status).toBe(201);
    const draftId = draftRes.body.request.id as string;

    // 1. GPS users must NOT see any drafts in dashboard, lists, details, PDF, notifications, or audit events
    for (const gpsTok of [gpsTlToken, gpsDmToken, gpsHodToken, adminToken]) {
      const dash = await request(app)
        .get('/api/dashboard')
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(dash.status).toBe(200);
      expect(dash.body.isGpsUser).toBe(true);
      expect(dash.body.canCreateRequest).toBe(false);
      expect(dash.body.counts.draft).toBe(0);
      expect(dash.body.recentRequests.some((r: any) => r.status === 'DRAFT')).toBe(false);

      const listAll = await request(app)
        .get('/api/requests?scope=all')
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(listAll.status).toBe(200);
      expect(listAll.body.requests.some((r: any) => r.status === 'DRAFT')).toBe(false);

      const listDrafts = await request(app)
        .get('/api/requests?scope=all&status=DRAFT')
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(listDrafts.status).toBe(200);
      expect(listDrafts.body.requests).toHaveLength(0);

      const getDraft = await request(app)
        .get(`/api/requests/${draftId}`)
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(getDraft.status).toBe(403);
      expect(getDraft.body.code).toBe('DRAFT_ACCESS_FORBIDDEN');

      const getDraftPdf = await request(app)
        .get(`/api/requests/${draftId}/pdf`)
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(getDraftPdf.status).toBe(403);

      const getDraftNotifs = await request(app)
        .get(`/api/notifications?requestId=${draftId}`)
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(getDraftNotifs.status).toBe(403);

      const getDraftAudit = await request(app)
        .get(`/api/audit-events?requestId=${draftId}`)
        .set('Authorization', `Bearer ${gpsTok}`);
      expect(getDraftAudit.status).toBe(403);
    }

    // 2. GPS users, Manager, HOD, and Admin cannot access Create Request or My Requests APIs
    for (const restrictedTok of [
      mgrAssyToken,
      hodAssyToken,
      gpsTlToken,
      gpsDmToken,
      gpsHodToken,
      adminToken
    ]) {
      const me = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${restrictedTok}`);
      expect(me.status).toBe(200);
      expect(me.body.user.canCreateRequest).toBe(false);

      const myReqRes = await request(app)
        .get('/api/requests?scope=mine')
        .set('Authorization', `Bearer ${restrictedTok}`);
      expect(myReqRes.status).toBe(403);
      expect(myReqRes.body.code).toBe('MY_REQUESTS_RESTRICTED');

      const createDraftDeny = await request(app)
        .post('/api/requests/drafts')
        .set('Authorization', `Bearer ${restrictedTok}`)
        .send({ items: [] });
      expect(createDraftDeny.status).toBe(403);

      const submitDeny = await request(app)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${restrictedTok}`)
        .send({});
      expect(submitDeny.status).toBe(403);
    }

    // 3. Manager & HOD still retain Approval Inbox & scope=all access
    const mgrInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrInbox.status).toBe(200);
    const mgrAll = await request(app)
      .get('/api/requests?scope=all')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrAll.status).toBe(200);
    const hodAll = await request(app)
      .get('/api/requests?scope=all')
      .set('Authorization', `Bearer ${hodAssyToken}`);
    expect(hodAll.status).toBe(200);
  }, 15000);

  it('automatically derives Requester Department and PIC Email ID from authenticated employee profile and rejects missing profile or mapping data', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqAssyToken = await activateAndGetToken(app, repo, 'EMP1001', 'AssyProfilePass1');

    // 1. Even if client body supplies different/spoofed department or email, server binds to authenticated employee profile
    const draftRes = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        requesterDeptId: 'dept-mach',
        requesterPicEmail: 'spoofed.other@example.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '20 Nos'
          }
        ]
      });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.request.requesterDeptId).toBe('dept-assy');
    expect(draftRes.body.request.requesterDepartmentName).toBe('Engine Assembly');
    expect(draftRes.body.request.requesterPicEmail).toBe('alex.carter@gps-demo.invalid');

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        requesterDeptId: 'dept-mach',
        requesterPicEmail: 'spoofed.other@example.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '20 Nos'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.request.requesterDeptId).toBe('dept-assy');
    expect(submitRes.body.request.requesterPicEmail).toBe('alex.carter@gps-demo.invalid');
    expect(submitRes.body.request.approvalStages[0].assignedApproverId).toBe('user-mgr-assy');
    expect(submitRes.body.request.approvalStages[1].assignedApproverId).toBe('user-hod-assy');

    // 2. Employee profile missing PIC email -> rejected cleanly with validation error (no fallback demo email)
    const noEmailUser = await repo.createMockUser({
      employeeCode: 'EMP8801',
      displayName: 'No Email Tester',
      email: '',
      roleTitle: 'Production Engineer',
      systemRole: 'REQUESTER',
      departmentId: 'dept-assy',
      isActive: true,
      isMockUser: true
    });
    // Employee without registered email cannot self-activate via SMTP; simulate direct credential to test submit validation
    const nowIso = new Date().toISOString();
    await repo.upsertAuthCredential({
      userId: noEmailUser.id,
      employeeCode: noEmailUser.employeeCode,
      passwordHash: await hashPassword('NoEmailPass1'),
      isActivated: true,
      activatedAt: nowIso,
      updatedAt: nowIso
    });
    const noEmailLoginRes = await request(app).post('/api/auth/login').send({
      employeeId: noEmailUser.employeeCode,
      password: 'NoEmailPass1'
    });
    expect(noEmailLoginRes.status).toBe(200);
    const noEmailToken = noEmailLoginRes.body.token as string;
    const noEmailSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${noEmailToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Test',
        changingPoint: 'Test',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '10 Nos'
          }
        ]
      });
    expect(noEmailSubmit.status).toBe(400);
    expect(noEmailSubmit.body.code).toBe('VALIDATION_ERROR');
    expect(noEmailSubmit.body.fieldErrors?.requesterPicEmail).toBeTruthy();

    // 3. Employee profile referencing unconfigured department -> rejected cleanly (no silent fallback)
    const badDeptUser = await repo.createMockUser({
      employeeCode: 'EMP8802',
      displayName: 'Missing Dept Tester',
      email: 'missing.dept@gps-demo.invalid',
      roleTitle: 'Production Engineer',
      systemRole: 'REQUESTER',
      departmentId: 'dept-does-not-exist',
      isActive: true,
      isMockUser: true
    });
    const badDeptToken = await activateAndGetToken(app, repo, badDeptUser.employeeCode, 'BadDeptPass1');
    const badDeptSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${badDeptToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Test',
        changingPoint: 'Test',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '10 Nos'
          }
        ]
      });
    expect(badDeptSubmit.status).toBe(400);
    expect(badDeptSubmit.body.fieldErrors?.requesterDeptId).toBeTruthy();
  });
});
