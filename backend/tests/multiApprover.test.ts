import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { LocalDevRepository } from '../src/repositories/localDevRepository';

async function activateAndGetToken(
  app: ReturnType<typeof createApp>,
  employeeId: string,
  newPassword: string
): Promise<string> {
  const res = await request(app).post('/api/auth/activate').send({
    employeeId,
    temporaryPassword: env.DEV_TEMP_PASSWORD,
    newPassword,
    confirmPassword: newPassword
  });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('Multi-Approver Stage 3 (GPS TL/GL) & Stage 5 (GPS Manager/HOD) Routing', () => {
  it('supports ANY_ONE policy for multiple GPS TL/GLs (Stage 3) and GPS Manager/HOD (Stage 5) with audit & inbox checks', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const reqToken = await activateAndGetToken(app, 'EMP1001', 'ReqPass123');
    const mgrToken = await activateAndGetToken(app, 'EMP1002', 'MgrPass123');
    const hodToken = await activateAndGetToken(app, 'EMP1003', 'HodPass123');
    const tl1Token = await activateAndGetToken(app, 'EMP3001', 'Tl1Pass123');
    const tl2Token = await activateAndGetToken(app, 'EMP3004', 'Tl2Pass123');
    const dmToken = await activateAndGetToken(app, 'EMP3002', 'DmPass123');
    const gpsHodToken = await activateAndGetToken(app, 'EMP3003', 'GpsHodPass123');
    const gpsMgrToken = await activateAndGetToken(app, 'EMP3005', 'GpsMgrPass123');

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-30 Multi Approver Line',
        purpose: 'Multi approver workflow verification',
        changingPoint: 'Part revision',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '25 Nos'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const requestId = submitRes.body.request.id as string;

    // Advance Stage 1 & Stage 2
    expect(
      (
        await request(app)
          .post(`/api/requests/${requestId}/approve`)
          .set('Authorization', `Bearer ${mgrToken}`)
          .send({ expectedStage: 1 })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .post(`/api/requests/${requestId}/approve`)
          .set('Authorization', `Bearer ${hodToken}`)
          .send({ expectedStage: 2 })
      ).status
    ).toBe(200);

    // Stage 3: Both eligible GPS TL/GLs (EMP3001 & EMP3004) see request in Approval Inbox
    const tl1Inbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${tl1Token}`);
    const tl2Inbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${tl2Token}`);
    expect(tl1Inbox.body.requests.some((r: any) => r.id === requestId)).toBe(true);
    expect(tl2Inbox.body.requests.some((r: any) => r.id === requestId)).toBe(true);

    // Unauthorized user (Stage 4 DM) cannot approve Stage 3 early
    const unauthStage3 = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${dmToken}`)
      .send({ expectedStage: 3 });
    expect(unauthStage3.status).toBe(403);

    // Second eligible TL/GL (EMP3004) approves first -> generates Change No. and moves to Stage 4
    const tl2Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tl2Token}`)
      .send({ expectedStage: 3, comments: 'Approved by TL2 Vikram' });
    expect(tl2Approve.status).toBe(200);
    expect(tl2Approve.body.request.currentStage).toBe(4);
    expect(tl2Approve.body.request.changeNo).toMatch(/^GPS\d{8}$/);
    const generatedChangeNo = tl2Approve.body.request.changeNo as string;
    const stage3Data = tl2Approve.body.request.approvalStages.find((s: any) => s.stageNumber === 3);
    expect(stage3Data.actedByEmployeeCode).toBe('EMP3004');
    expect(stage3Data.actedByName).toBe('Vikram Rao');
    expect(stage3Data.decision).toBe('APPROVE');
    expect(stage3Data.comments).toBe('Approved by TL2 Vikram');

    // Duplicate/conflicting action by first TL/GL (EMP3001) on Stage 3 is blocked cleanly
    const tl1LateApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tl1Token}`)
      .send({ expectedStage: 3 });
    expect(tl1LateApprove.status).toBe(409);
    const tl1LateReject = await request(app)
      .post(`/api/requests/${requestId}/reject`)
      .set('Authorization', `Bearer ${tl1Token}`)
      .send({ expectedStage: 3, comments: 'Late reject attempt' });
    expect(tl1LateReject.status).toBe(409);

    // Stage 4 DM approves -> routes to Stage 5 (both GPS HOD & GPS Manager eligible)
    const dmApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${dmToken}`)
      .send({ expectedStage: 4 });
    expect(dmApprove.status).toBe(200);
    expect(dmApprove.body.request.currentStage).toBe(5);

    const hodInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${gpsHodToken}`);
    const mgr5Inbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${gpsMgrToken}`);
    expect(hodInbox.body.requests.some((r: any) => r.id === requestId)).toBe(true);
    expect(mgr5Inbox.body.requests.some((r: any) => r.id === requestId)).toBe(true);

    // GPS Manager (EMP3005) approves Stage 5 -> FINAL_APPROVED immediately
    const mgr5Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsMgrToken}`)
      .send({ expectedStage: 5, comments: 'Final approval by GPS Manager' });
    expect(mgr5Approve.status).toBe(200);
    expect(mgr5Approve.body.request.status).toBe('FINAL_APPROVED');
    expect(mgr5Approve.body.request.changeNo).toBe(generatedChangeNo);
    const stage5Data = mgr5Approve.body.request.approvalStages.find((s: any) => s.stageNumber === 5);
    expect(stage5Data.actedByEmployeeCode).toBe('EMP3005');
    expect(stage5Data.actedByName).toBe('Ananya Iyer');

    // Second Stage 5 approver cannot act after FINAL_APPROVED
    const hodLateApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsHodToken}`)
      .send({ expectedStage: 5 });
    expect(hodLateApprove.status).toBe(409);

    // Verify Audit Trail recorded actual employee identifiers, roles, decisions, timestamps, and comments
    const auditRes = await request(app)
      .get(`/api/audit-events?requestId=${requestId}`)
      .set('Authorization', `Bearer ${gpsHodToken}`);
    expect(auditRes.status).toBe(200);
    const stage3Audit = auditRes.body.events.find(
      (e: any) => e.action === 'STAGE_APPROVED' && e.summary.includes('Stage 3')
    );
    expect(stage3Audit.actorName).toBe('Vikram Rao');
    expect(JSON.parse(stage3Audit.metadataJson).actorEmployeeCode).toBe('EMP3004');
    expect(JSON.parse(stage3Audit.metadataJson).comments).toBe('Approved by TL2 Vikram');

    const finalAudit = auditRes.body.events.find((e: any) => e.action === 'FINAL_APPROVED');
    expect(finalAudit.actorName).toBe('Ananya Iyer');
    expect(JSON.parse(finalAudit.metadataJson).actorEmployeeCode).toBe('EMP3005');
  });

  it('supports configurable ALL_REQUIRED policy and immediate rejection by any eligible approver', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const adminToken = await activateAndGetToken(app, 'EMP9001', 'AdminPass123');
    const reqToken = await activateAndGetToken(app, 'EMP1001', 'ReqPass456');
    const mgrToken = await activateAndGetToken(app, 'EMP1002', 'MgrPass456');
    const hodToken = await activateAndGetToken(app, 'EMP1003', 'HodPass456');
    const tl1Token = await activateAndGetToken(app, 'EMP3001', 'Tl1Pass456');
    const tl2Token = await activateAndGetToken(app, 'EMP3004', 'Tl2Pass456');
    const dmToken = await activateAndGetToken(app, 'EMP3002', 'DmPass456');
    const gpsHodToken = await activateAndGetToken(app, 'EMP3003', 'GpsHodPass456');

    // Configure ALL_REQUIRED policy for Stage 3 and Stage 5 in GPS department mapping
    const mapRes = await request(app)
      .put('/api/admin/mappings/dept-gps')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        deptManagerId: 'user-gps-dm',
        deptHodId: 'user-gps-hod',
        gpsTlGlIds: ['user-gps-tlgl', 'user-gps-tlgl-2'],
        gpsDmId: 'user-gps-dm',
        gpsHodIds: ['user-gps-hod', 'user-gps-mgr'],
        stage3ApprovalPolicy: 'ALL_REQUIRED',
        stage5ApprovalPolicy: 'ALL_REQUIRED'
      });
    expect(mapRes.status).toBe(200);
    expect(mapRes.body.mapping.stage3ApprovalPolicy).toBe('ALL_REQUIRED');
    expect(mapRes.body.mapping.stage5ApprovalPolicy).toBe('ALL_REQUIRED');

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Block',
        operation: 'OP-40',
        purpose: 'Policy check',
        changingPoint: 'Obsolete part',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '0 Nos'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const requestId = submitRes.body.request.id as string;

    await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ expectedStage: 1 });
    await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${hodToken}`)
      .send({ expectedStage: 2 });

    // First TL/GL approves -> partial approval recorded, stays at Stage 3, no Change No. yet
    const partialRes = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tl1Token}`)
      .send({ expectedStage: 3, comments: 'TL1 approved' });
    expect(partialRes.status).toBe(200);
    expect(partialRes.body.request.currentStage).toBe(3);
    expect(partialRes.body.request.changeNo).toBeNull();
    expect(partialRes.body.request.approvalStages[2].status).toBe('PENDING');
    expect(partialRes.body.request.approvalStages[2].stageApprovals).toHaveLength(1);

    // Same TL/GL cannot approve twice
    const dupRes = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tl1Token}`)
      .send({ expectedStage: 3 });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_APPROVAL');

    // Second TL/GL approves -> Stage 3 completes, Change No. generated, advances to Stage 4
    const completeS3Res = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tl2Token}`)
      .send({ expectedStage: 3, comments: 'TL2 approved' });
    expect(completeS3Res.status).toBe(200);
    expect(completeS3Res.body.request.currentStage).toBe(4);
    expect(completeS3Res.body.request.changeNo).toMatch(/^GPS\d{8}$/);

    // Advance Stage 4 -> Stage 5
    await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${dmToken}`)
      .send({ expectedStage: 4 });

    // Any one eligible Stage 5 approver rejecting immediately halts workflow
    const rejectRes = await request(app)
      .post(`/api/requests/${requestId}/reject`)
      .set('Authorization', `Bearer ${gpsHodToken}`)
      .send({ expectedStage: 5, comments: 'Rejected by GPS HOD during final review' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.request.status).toBe('REJECTED');
  });
});
