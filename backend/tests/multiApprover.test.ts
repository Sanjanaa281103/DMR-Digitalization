import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createIntegrationRegistry } from '../src/integrations/registry';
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
  return res.body.token as string;
}

describe('Change 4: Mandatory Stage 3 Dual Approval (GPS TL & GPS GL) & Multi-Approver Routing', () => {
  it('supports TL-first then GL approval, tracks both separately, notifies DM only after both approve, and preserves Stage 5 ANY_ONE', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'ReqPass123');
    const mgrToken = await activateAndGetToken(app, repo, 'EMP1002', 'MgrPass123');
    const hodToken = await activateAndGetToken(app, repo, 'EMP1003', 'HodPass123');
    const tlToken = await activateAndGetToken(app, repo, 'EMP3001', 'TlPass123');
    const glToken = await activateAndGetToken(app, repo, 'EMP3004', 'GlPass123');
    const dmToken = await activateAndGetToken(app, repo, 'EMP3002', 'DmPass123');
    const gpsHodToken = await activateAndGetToken(app, repo, 'EMP3003', 'GpsHodPass123');
    const gpsMgrToken = await activateAndGetToken(app, repo, 'EMP3005', 'GpsMgrPass123');

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-30 Dual Approval Line',
        purpose: 'Dual Stage 3 TL+GL workflow verification',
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

    // Stage 3: Both GPS TL (EMP3001) & GPS GL (EMP3004) receive notifications and see it in inbox
    const tlInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${tlToken}`);
    const glInbox = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${glToken}`);
    expect(tlInbox.body.requests.some((r: any) => r.id === requestId)).toBe(true);
    expect(glInbox.body.requests.some((r: any) => r.id === requestId)).toBe(true);

    const notifsBeforeS3 = await repo.listNotifications({ requestId });
    expect(
      notifsBeforeS3.some(
        (n) =>
          n.eventType === 'APPROVAL_REQUEST' &&
          n.stageNumber === 3 &&
          n.recipientEmail === 'hana.sato@gps-demo.invalid'
      )
    ).toBe(true);
    expect(
      notifsBeforeS3.some(
        (n) =>
          n.eventType === 'APPROVAL_REQUEST' &&
          n.stageNumber === 3 &&
          n.recipientEmail === 'vikram.rao@gps-demo.invalid'
      )
    ).toBe(true);
    expect(notifsBeforeS3.some((n) => n.stageNumber === 4)).toBe(false);

    // Unauthorized user (Stage 4 DM) cannot approve Stage 3 early
    const unauthStage3 = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${dmToken}`)
      .send({ expectedStage: 3 });
    expect(unauthStage3.status).toBe(403);

    // TL approves first -> request MUST stay at Stage 3, no Change No., no Stage 4 DM notification
    const tlFirstApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ expectedStage: 3, comments: 'TL approved first' });
    expect(tlFirstApprove.status).toBe(200);
    expect(tlFirstApprove.body.request.currentStage).toBe(3);
    expect(tlFirstApprove.body.request.status).toBe('IN_APPROVAL');
    expect(tlFirstApprove.body.request.changeNo).toBeNull();

    const notifsAfterTlOnly = await repo.listNotifications({ requestId });
    expect(notifsAfterTlOnly.some((n) => n.stageNumber === 4)).toBe(false);

    // Duplicate approval by TL is blocked with 409 DUPLICATE_APPROVAL
    const tlDup = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ expectedStage: 3 });
    expect(tlDup.status).toBe(409);
    expect(tlDup.body.code).toBe('DUPLICATE_APPROVAL');

    // TL no longer sees it in pending inbox; GL still sees it; DM still does not see it
    const tlInboxAfter = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${tlToken}`);
    const glInboxAfter = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${glToken}`);
    const dmInboxBeforeGl = await request(app)
      .get('/api/requests?scope=inbox')
      .set('Authorization', `Bearer ${dmToken}`);
    expect(tlInboxAfter.body.requests.some((r: any) => r.id === requestId)).toBe(false);
    expect(glInboxAfter.body.requests.some((r: any) => r.id === requestId)).toBe(true);
    expect(dmInboxBeforeGl.body.requests.some((r: any) => r.id === requestId)).toBe(false);

    // GL approves second -> Stage 3 completes, Change No. generated, moves to Stage 4, DM notified
    const glSecondApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${glToken}`)
      .send({ expectedStage: 3, comments: 'GL approved second' });
    expect(glSecondApprove.status).toBe(200);
    expect(glSecondApprove.body.request.currentStage).toBe(4);
    expect(glSecondApprove.body.request.changeNo).toMatch(/^GPS\d{10}$/);
    const generatedChangeNo = glSecondApprove.body.request.changeNo as string;

    const stage3Data = glSecondApprove.body.request.approvalStages.find(
      (s: any) => s.stageNumber === 3
    );
    expect(stage3Data.status).toBe('APPROVED');
    expect(stage3Data.stageApprovals).toHaveLength(2);
    expect(stage3Data.stageApprovals.map((a: any) => a.actorEmployeeCode)).toEqual([
      'EMP3001',
      'EMP3004'
    ]);
    expect(stage3Data.stageApprovals.map((a: any) => a.stageRoleTag)).toEqual(['TL', 'GL']);

    // DM is now notified and sees it in inbox
    const notifsAfterBoth = await repo.listNotifications({ requestId });
    expect(
      notifsAfterBoth.some(
        (n) =>
          n.eventType === 'APPROVAL_REQUEST' &&
          n.stageNumber === 4 &&
          n.recipientEmail === 'ravi.verma@gps-demo.invalid'
      )
    ).toBe(true);

    // Stage 4 DM approves -> Stage 5
    const dmApprove = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${dmToken}`)
      .send({ expectedStage: 4 });
    expect(dmApprove.status).toBe(200);
    expect(dmApprove.body.request.currentStage).toBe(5);

    // Stage 5 ANY_ONE: GPS Manager (EMP3005) approves -> FINAL_APPROVED immediately
    const mgr5Approve = await request(app)
      .post(`/api/requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${gpsMgrToken}`)
      .send({ expectedStage: 5, comments: 'Final approval by GPS Manager' });
    expect(mgr5Approve.status).toBe(200);
    expect(mgr5Approve.body.request.status).toBe('FINAL_APPROVED');
    expect(mgr5Approve.body.request.changeNo).toBe(generatedChangeNo);

    // Verify audit history recorded both partial TL and completing GL approvals separately
    const auditRes = await request(app)
      .get(`/api/audit-events?requestId=${requestId}`)
      .set('Authorization', `Bearer ${gpsHodToken}`);
    expect(auditRes.status).toBe(200);
    const partialAudit = auditRes.body.events.find(
      (e: any) => e.action === 'STAGE_PARTIAL_APPROVAL'
    );
    expect(partialAudit.actorName).toBe('Hana Sato');
    expect(JSON.parse(partialAudit.metadataJson).stageRoleTag).toBe('TL');

    const completeS3Audit = auditRes.body.events.find(
      (e: any) => e.action === 'STAGE_APPROVED' && e.summary.includes('Stage 3')
    );
    expect(completeS3Audit.actorName).toBe('Vikram Rao');
    expect(JSON.parse(completeS3Audit.metadataJson).actorEmployeeCode).toBe('EMP3004');
  });

  it('supports GL-first then TL approval, simultaneous Stage 3 approvals, and rejection by either TL or GL', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'ReqPass456');
    const mgrToken = await activateAndGetToken(app, repo, 'EMP1002', 'MgrPass456');
    const hodToken = await activateAndGetToken(app, repo, 'EMP1003', 'HodPass456');
    const tlToken = await activateAndGetToken(app, repo, 'EMP3001', 'TlPass456');
    const glToken = await activateAndGetToken(app, repo, 'EMP3004', 'GlPass456');
    const dmToken = await activateAndGetToken(app, repo, 'EMP3002', 'DmPass456');

    const makeStage3Request = async () => {
      const sub = await request(app)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${reqToken}`)
        .send({
          requestType: 'Change',
          locationDivision: 'TNGA',
          line: 'Block',
          operation: 'OP-45 Dual Test',
          purpose: 'Verify GL-first, concurrency, and rejection',
          changingPoint: 'Part specification revision',
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-002',
              itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
              presentValue: '15 Nos',
              proposedValue: '30 Nos'
            }
          ]
        });
      const id = sub.body.request.id as string;
      await request(app)
        .post(`/api/requests/${id}/approve`)
        .set('Authorization', `Bearer ${mgrToken}`)
        .send({ expectedStage: 1 });
      await request(app)
        .post(`/api/requests/${id}/approve`)
        .set('Authorization', `Bearer ${hodToken}`)
        .send({ expectedStage: 2 });
      return id;
    };

    // 1. GL-first then TL approval
    const glFirstId = await makeStage3Request();
    const glFirstRes = await request(app)
      .post(`/api/requests/${glFirstId}/approve`)
      .set('Authorization', `Bearer ${glToken}`)
      .send({ expectedStage: 3, comments: 'GL first' });
    expect(glFirstRes.status).toBe(200);
    expect(glFirstRes.body.request.currentStage).toBe(3);
    expect(glFirstRes.body.request.changeNo).toBeNull();

    const tlSecondRes = await request(app)
      .post(`/api/requests/${glFirstId}/approve`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ expectedStage: 3, comments: 'TL second' });
    expect(tlSecondRes.status).toBe(200);
    expect(tlSecondRes.body.request.currentStage).toBe(4);
    expect(tlSecondRes.body.request.changeNo).toMatch(/^GPS\d{10}$/);
    const s3GlFirst = tlSecondRes.body.request.approvalStages.find(
      (s: any) => s.stageNumber === 3
    );
    expect(s3GlFirst.stageApprovals.map((a: any) => a.stageRoleTag)).toEqual(['GL', 'TL']);

    // 2. Simultaneous TL + GL approval submissions safely serialize and complete Stage 3
    const simId = await makeStage3Request();
    const [simA, simB] = await Promise.all([
      request(app)
        .post(`/api/requests/${simId}/approve`)
        .set('Authorization', `Bearer ${tlToken}`)
        .send({ expectedStage: 3, comments: 'Sim TL' }),
      request(app)
        .post(`/api/requests/${simId}/approve`)
        .set('Authorization', `Bearer ${glToken}`)
        .send({ expectedStage: 3, comments: 'Sim GL' })
    ]);
    expect(simA.status).toBe(200);
    expect(simB.status).toBe(200);
    const simReloaded = await request(app)
      .get(`/api/requests/${simId}`)
      .set('Authorization', `Bearer ${dmToken}`);
    expect(simReloaded.status).toBe(200);
    expect(simReloaded.body.request.currentStage).toBe(4);
    expect(simReloaded.body.request.changeNo).toMatch(/^GPS\d{10}$/);
    const simStage3 = simReloaded.body.request.approvalStages.find(
      (s: any) => s.stageNumber === 3
    );
    expect(simStage3.stageApprovals).toHaveLength(2);

    // 3. Simultaneous duplicate by same TL -> 1 succeeds (partial), 1 rejected with 409 DUPLICATE_APPROVAL
    const simDupId = await makeStage3Request();
    const [dupA, dupB] = await Promise.all([
      request(app)
        .post(`/api/requests/${simDupId}/approve`)
        .set('Authorization', `Bearer ${tlToken}`)
        .send({ expectedStage: 3 }),
      request(app)
        .post(`/api/requests/${simDupId}/approve`)
        .set('Authorization', `Bearer ${tlToken}`)
        .send({ expectedStage: 3 })
    ]);
    expect([dupA.status, dupB.status].sort()).toEqual([200, 409]);

    // 4. Rejection by GL after TL already approved halts workflow, never moves to Stage 4, notifies only requester
    const rejAfterTlId = await makeStage3Request();
    await request(app)
      .post(`/api/requests/${rejAfterTlId}/approve`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ expectedStage: 3, comments: 'TL OK' });

    const glRejectRes = await request(app)
      .post(`/api/requests/${rejAfterTlId}/reject`)
      .set('Authorization', `Bearer ${glToken}`)
      .send({ expectedStage: 3, comments: 'GL rejected due to spec mismatch' });
    expect(glRejectRes.status).toBe(200);
    expect(glRejectRes.body.request.status).toBe('REJECTED');
    expect(glRejectRes.body.request.currentStage).toBe(3);
    expect(glRejectRes.body.request.changeNo).toBeNull();

    const rejNotifs = await repo.listNotifications({ requestId: rejAfterTlId });
    expect(rejNotifs.some((n) => n.stageNumber === 4)).toBe(false);
    expect(
      rejNotifs.some(
        (n) => n.eventType === 'REJECTED' && n.recipientEmail === 'alex.carter@gps-demo.invalid'
      )
    ).toBe(true);
  });
});
