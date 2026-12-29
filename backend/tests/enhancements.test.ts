import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { isRequestDetailsFrozen } from '../src/types/domain';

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
  return res.body.token as string;
}

describe('Date Filters, Stage 1-2 Approver Editing & Post-HOD Freeze', () => {
  it('filters Dashboard and My Requests consistently by From Date and To Date and rejects invalid ranges', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqAssyToken = await activateAndGetToken(app, repo, 'EMP1001', 'AssyReqDate1');
    const reqMachToken = await activateAndGetToken(app, repo, 'EMP2001', 'MachReqDate1');
    const mgrAssyToken = await activateAndGetToken(app, repo, 'EMP1002', 'AssyMgrDate1');

    // Create an older submitted request (2026-11-10) and a newer draft (2026-12-05) and submitted (2026-12-15)
    const oldSub = await repo.createRequest({
      changeNo: null,
      status: 'FINAL_APPROVED',
      currentStage: 5,
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Head',
      operation: 'OP-10',
      purpose: 'November request',
      purposeOtherDetail: null,
      changingPoint: 'Standard stock revision',
      requesterId: 'user-req-assy',
      requesterDeptId: 'dept-assy',
      requesterDepartmentName: 'Engine Assembly',
      requesterPicEmail: 'alex.carter@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: '2026-11-10T09:00:00.000Z',
      items: [
        {
          slNo: 1,
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
          presentValue: '5 Nos',
          proposedValue: '10 Nos',
          remarks: null
        }
      ],
      approvalStages: []
    });

    const decDraft = await repo.createRequest({
      changeNo: null,
      status: 'DRAFT',
      currentStage: 0,
      requestType: 'Disuse',
      locationDivision: 'TNGA',
      line: 'Block',
      operation: 'OP-20',
      purpose: 'December draft',
      purposeOtherDetail: null,
      changingPoint: 'Abolish the part',
      requesterId: 'user-req-assy',
      requesterDeptId: 'dept-assy',
      requesterDepartmentName: 'Engine Assembly',
      requesterPicEmail: 'alex.carter@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: null,
      items: [],
      approvalStages: []
    });
    // Backdate draft createdAt to 2026-12-05
    (repo as any).state.requests.find((r: any) => r.id === decDraft.id).createdAt =
      '2026-12-05T12:00:00.000Z';

    const decSub = await repo.createRequest({
      changeNo: null,
      status: 'IN_APPROVAL',
      currentStage: 1,
      requestType: 'Change',
      locationDivision: 'Common',
      line: 'Crank',
      operation: 'OP-30',
      purpose: 'Mid-December request',
      purposeOtherDetail: null,
      changingPoint: 'Min qty kept',
      requesterId: 'user-req-assy',
      requesterDeptId: 'dept-assy',
      requesterDepartmentName: 'Engine Assembly',
      requesterPicEmail: 'alex.carter@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: '2026-12-15T15:30:00.000Z',
      items: [],
      approvalStages: []
    });

    // Another user's request on 2026-12-15 (Machining dept)
    const machSub = await repo.createRequest({
      changeNo: null,
      status: 'IN_APPROVAL',
      currentStage: 1,
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Block',
      operation: 'OP-40',
      purpose: 'Machining December request',
      purposeOtherDetail: null,
      changingPoint: 'Min qty kept',
      requesterId: 'user-req-mach',
      requesterDeptId: 'dept-mach',
      requesterDepartmentName: 'Precision Machining',
      requesterPicEmail: 'elena.novak@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: '2026-12-15T11:00:00.000Z',
      items: [],
      approvalStages: []
    });

    // 1. Dashboard filter for Nov 1 - Nov 30 shows only oldSub
    const novDash = await request(app)
      .get('/api/dashboard?fromDate=2026-11-01&toDate=2026-11-30')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(novDash.status).toBe(200);
    expect(novDash.body.counts.total).toBe(1);
    expect(novDash.body.counts.finalApproved).toBe(1);
    expect(novDash.body.counts.myRequestsCount).toBe(1);
    expect(novDash.body.recentRequests.map((r: any) => r.id)).toEqual([oldSub.id]);

    // 2. Dashboard filter for Dec 1 - Dec 10 shows only decDraft (draft uses createdAt)
    const earlyDecDash = await request(app)
      .get('/api/dashboard?fromDate=2026-12-01&toDate=2026-12-10')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(earlyDecDash.status).toBe(200);
    expect(earlyDecDash.body.counts.draft).toBe(1);
    expect(earlyDecDash.body.counts.total).toBe(1);
    expect(earlyDecDash.body.recentRequests.map((r: any) => r.id)).toEqual([decDraft.id]);

    // 3. My Requests filter for Dec 15 - Dec 15 shows only Alex Carter's Dec 15 request (not Elena's)
    const myDec15 = await request(app)
      .get('/api/requests?scope=mine&fromDate=2026-12-15&toDate=2026-12-15')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(myDec15.status).toBe(200);
    expect(myDec15.body.requests.map((r: any) => r.id)).toEqual([decSub.id]);

    // Combined with status and search
    const myDec15Search = await request(app)
      .get('/api/requests?scope=mine&status=IN_APPROVAL&search=Mid-December&fromDate=2026-12-15&toDate=2026-12-15')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(myDec15Search.status).toBe(200);
    expect(myDec15Search.body.requests.map((r: any) => r.id)).toEqual([decSub.id]);

    // Machining user sees only Machining request for Dec 15
    const machDec15 = await request(app)
      .get('/api/requests?scope=mine&fromDate=2026-12-15&toDate=2026-12-15')
      .set('Authorization', `Bearer ${reqMachToken}`);
    expect(machDec15.status).toBe(200);
    expect(machDec15.body.requests.map((r: any) => r.id)).toEqual([machSub.id]);

    // Dept Manager dashboard filter for Nov 1 - Nov 30 sees only dept's Nov request
    const mgrNovDash = await request(app)
      .get('/api/dashboard?fromDate=2026-11-01&toDate=2026-11-30')
      .set('Authorization', `Bearer ${mgrAssyToken}`);
    expect(mgrNovDash.status).toBe(200);
    expect(mgrNovDash.body.counts.total).toBe(1);
    expect(mgrNovDash.body.counts.pendingMyApprovalCount).toBe(0);

    // 4. Invalid date range and invalid calendar date rejected safely with 400
    const invertedRange = await request(app)
      .get('/api/dashboard?fromDate=2026-12-20&toDate=2026-12-10')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(invertedRange.status).toBe(400);
    expect(invertedRange.body.code).toBe('INVALID_DATE_RANGE');

    const badCalendarDate = await request(app)
      .get('/api/requests?scope=mine&fromDate=2026-02-30')
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(badCalendarDate.status).toBe(400);
    expect(badCalendarDate.body.code).toBe('VALIDATION_ERROR');
  });

  it('allows Stage 1 Dept Manager and Stage 2 Dept HOD to edit permitted details, records audit logs, and freezes request atomically after Stage 2 approval', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqAssyToken = await activateAndGetToken(app, repo, 'EMP1001', 'AssyReqEdit1');
    const reqMachToken = await activateAndGetToken(app, repo, 'EMP2001', 'MachReqEdit1');
    const mgrAssyToken = await activateAndGetToken(app, repo, 'EMP1002', 'AssyMgrEdit1');
    const hodAssyToken = await activateAndGetToken(app, repo, 'EMP1003', 'AssyHodEdit1');
    const gpsTlGlToken = await activateAndGetToken(app, repo, 'EMP3001', 'GpsTlGlEdit1');
    const gpsGlToken = await activateAndGetToken(app, repo, 'EMP3004', 'GpsGlEdit1');
    const gpsDmToken = await activateAndGetToken(app, repo, 'EMP3002', 'GpsDmEdit1');
    const gpsHodToken = await activateAndGetToken(app, repo, 'EMP3003', 'GpsHodEdit1');
    const adminToken = await activateAndGetToken(app, repo, 'EMP9001', 'AdminEdit1');

    // Submit a new request from Engine Assembly
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10 Initial',
        purpose: 'Increase inventory',
        changingPoint: 'Standard stock need to revise',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '20 Nos',
            remarks: 'Initial remark'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.request.id as string;
    expect(isRequestDetailsFrozen(submitRes.body.request)).toBe(false);

    // At Stage 1: Requester, Stage 2 HOD, GPS users, Admin, and unrelated depts CANNOT edit
    for (const deniedTok of [reqAssyToken, hodAssyToken, gpsTlGlToken, adminToken, reqMachToken]) {
      const denyRes = await request(app)
        .put(`/api/requests/${reqId}`)
        .set('Authorization', `Bearer ${deniedTok}`)
        .send({
          requestType: 'Change',
          locationDivision: 'GD',
          line: 'Head',
          operation: 'Unauthorized edit',
          purpose: 'Increase inventory',
          changingPoint: 'Standard stock need to revise',
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '10 Nos',
              proposedValue: '99 Nos'
            }
          ]
        });
      expect(denyRes.status).toBe(403);
    }

    // At Stage 1: Validation rules apply (missing mandatory fields or invalid part number rejected)
    const invalidMgrEdit = await request(app)
      .put(`/api/requests/${reqId}`)
      .set('Authorization', `Bearer ${mgrAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: '',
        purpose: 'Increase inventory',
        changingPoint: 'Standard stock need to revise',
        items: [
          {
            gpsPartNumber: 'INVALID-PART',
            itemDescriptionSpec: 'Bad',
            presentValue: '10 Nos',
            proposedValue: '30 Nos'
          }
        ]
      });
    expect(invalidMgrEdit.status).toBe(400);
    expect(invalidMgrEdit.body.code).toBe('VALIDATION_ERROR');

    // At Stage 1: Attempting to tamper with immutable fields (e.g. requesterDeptId / changeNo) is rejected
    const tamperEdit = await request(app)
      .put(`/api/requests/${reqId}`)
      .set('Authorization', `Bearer ${mgrAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-15',
        purpose: 'Increase inventory',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: 'dept-mach',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '30 Nos'
          }
        ]
      });
    expect(tamperEdit.status).toBe(400);
    expect(tamperEdit.body.code).toBe('IMMUTABLE_FIELD_FORBIDDEN');

    // At Stage 1: Dept Manager (EMP1002) edits permitted fields and items -> succeeds & logs audit
    const mgrEditRes = await request(app)
      .put(`/api/requests/${reqId}`)
      .set('Authorization', `Bearer ${mgrAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'TNGA',
        line: 'Crank',
        operation: 'OP-15 Manager Updated',
        purpose: 'Reduce inventory',
        changingPoint: 'Min qty kept',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD — Manager Revised',
            presentValue: '10 Nos',
            proposedValue: '25 Nos',
            remarks: 'Revised by Dept Manager'
          }
        ]
      });
    expect(mgrEditRes.status).toBe(200);
    expect(mgrEditRes.body.request.operation).toBe('OP-15 Manager Updated');
    expect(mgrEditRes.body.request.locationDivision).toBe('TNGA');
    expect(mgrEditRes.body.request.items[0].gpsPartNumber).toBe('MOCK-GPS-002');
    expect(mgrEditRes.body.request.items[0].itemDescriptionSpec).toBe(
      'SAMPLE HINGE CONNECTOR HARD — Manager Revised'
    );
    expect(mgrEditRes.body.request.requesterDeptId).toBe('dept-assy');

    // Stage 1 Dept Manager approves -> moves to Stage 2 (Dept HOD)
    const s1Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${mgrAssyToken}`)
      .send({ expectedStage: 1, comments: 'Approved after manager edits' });
    expect(s1Approve.status).toBe(200);
    expect(s1Approve.body.request.currentStage).toBe(2);
    expect(isRequestDetailsFrozen(s1Approve.body.request)).toBe(false);

    // Earlier approver (Stage 1 Dept Manager) and Requester CANNOT edit at Stage 2
    for (const deniedAtS2 of [mgrAssyToken, reqAssyToken]) {
      const denyS2 = await request(app)
        .put(`/api/requests/${reqId}`)
        .set('Authorization', `Bearer ${deniedAtS2}`)
        .send({
          requestType: 'Change',
          locationDivision: 'TNGA',
          line: 'Crank',
          operation: 'Blocked edit',
          purpose: 'Reduce inventory',
          changingPoint: 'Min qty kept',
          items: mgrEditRes.body.request.items
        });
      expect(denyS2.status).toBe(403);
    }

    // At Stage 2: Dept HOD (EMP1003) sees Stage 1 edits and updates details further -> succeeds
    const hodEditRes = await request(app)
      .put(`/api/requests/${reqId}`)
      .set('Authorization', `Bearer ${hodAssyToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'TNGA',
        line: 'Crank',
        operation: 'OP-15 HOD Finalized',
        purpose: 'Reduce inventory',
        changingPoint: 'Min qty kept',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '18 Nos',
            remarks: 'Finalized by Dept HOD'
          },
          {
            gpsPartNumber: 'MOCK-GPS-003',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR STOPPER [MOCK]',
            presentValue: '4 Nos',
            proposedValue: '8 Nos',
            remarks: 'Added by Dept HOD'
          }
        ]
      });
    expect(hodEditRes.status).toBe(200);
    expect(hodEditRes.body.request.operation).toBe('OP-15 HOD Finalized');
    expect(hodEditRes.body.request.items).toHaveLength(2);

    // Stage 2 Dept HOD approves -> forwarded to Stage 3 (GPS TL/GL) and FROZEN!
    const s2Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${hodAssyToken}`)
      .send({ expectedStage: 2, comments: 'HOD approved & forwarding to GPS' });
    expect(s2Approve.status).toBe(200);
    expect(s2Approve.body.request.currentStage).toBe(3);
    expect(s2Approve.body.request.operation).toBe('OP-15 HOD Finalized');
    expect(isRequestDetailsFrozen(s2Approve.body.request)).toBe(true);

    // Once frozen (Stage 3+), ALL direct API edit attempts by ANY role are rejected!
    for (const token of [
      reqAssyToken,
      mgrAssyToken,
      hodAssyToken,
      gpsTlGlToken,
      gpsDmToken,
      gpsHodToken,
      adminToken
    ]) {
      const frozenEditRes = await request(app)
        .put(`/api/requests/${reqId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          requestType: 'Disuse',
          locationDivision: 'Common',
          line: 'Common',
          operation: 'Should be rejected',
          purpose: 'Tamper',
          changingPoint: 'Tamper',
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '1',
              proposedValue: '2'
            }
          ]
        });
      expect(frozenEditRes.status).toBe(409);
      expect(frozenEditRes.body.code).toBe('REQUEST_FROZEN');
    }

    // Requester draft endpoint also rejects frozen request
    const frozenDraftRes = await request(app)
      .put(`/api/requests/${reqId}/draft`)
      .set('Authorization', `Bearer ${reqAssyToken}`)
      .send({ operation: 'Should fail' });
    expect(frozenDraftRes.status).toBe(409);
    expect(frozenDraftRes.body.code).toBe('REQUEST_FROZEN');

    // GPS approvers (Stages 3 TL + GL -> 4 -> 5) can still perform their authorized workflow actions!
    const s3TlApprove = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${gpsTlGlToken}`)
      .send({ expectedStage: 3, comments: 'GPS TL approved' });
    expect(s3TlApprove.status).toBe(200);
    expect(s3TlApprove.body.request.currentStage).toBe(3);

    const s3Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${gpsGlToken}`)
      .send({ expectedStage: 3, comments: 'GPS GL approved' });
    expect(s3Approve.status).toBe(200);
    expect(s3Approve.body.request.currentStage).toBe(4);
    expect(s3Approve.body.request.changeNo).toMatch(/^GPS\d{10}$/);

    const s4Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${gpsDmToken}`)
      .send({ expectedStage: 4, comments: 'GPS DM approved' });
    expect(s4Approve.status).toBe(200);
    expect(s4Approve.body.request.currentStage).toBe(5);

    const s5Approve = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${gpsHodToken}`)
      .send({ expectedStage: 5, comments: 'GPS Final Approved' });
    expect(s5Approve.status).toBe(200);
    expect(s5Approve.body.request.status).toBe('FINAL_APPROVED');
    expect(s5Approve.body.request.operation).toBe('OP-15 HOD Finalized');
    expect(isRequestDetailsFrozen(s5Approve.body.request)).toBe(true);

    // Frozen check remains enforced after FINAL_APPROVED
    const postFinalEdit = await request(app)
      .put(`/api/requests/${reqId}`)
      .set('Authorization', `Bearer ${gpsHodToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'Post final tamper',
        purpose: 'Tamper',
        changingPoint: 'Tamper',
        items: s5Approve.body.request.items
      });
    expect(postFinalEdit.status).toBe(409);
    expect(postFinalEdit.body.code).toBe('REQUEST_FROZEN');

    // Audit history contains both approver edits with actor ID, role, timestamp, and changedFields
    const auditRes = await request(app)
      .get(`/api/audit-events?requestId=${reqId}`)
      .set('Authorization', `Bearer ${reqAssyToken}`);
    expect(auditRes.status).toBe(200);
    const editAudits = auditRes.body.events.filter(
      (e: any) => e.action === 'REQUEST_UPDATED_BY_APPROVER'
    );
    expect(editAudits).toHaveLength(2);
    expect(editAudits.some((e: any) => e.actorId === 'user-mgr-assy')).toBe(true);
    expect(editAudits.some((e: any) => e.actorId === 'user-hod-assy')).toBe(true);
    for (const ev of editAudits) {
      const meta = JSON.parse(ev.metadataJson);
      expect(meta.actorId).toBeTruthy();
      expect(meta.editedAt).toBeTruthy();
      expect(Array.isArray(meta.changedFields)).toBe(true);
      expect(meta.changedFields.length).toBeGreaterThan(0);
    }
  });
});
