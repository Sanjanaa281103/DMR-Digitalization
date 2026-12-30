import { describe, expect, it } from 'vitest';
import { MockNotificationService } from '../src/integrations/mock/mockNotificationService';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { RequestService } from '../src/services/requestService';
import { WorkflowService } from '../src/services/workflowService';

function createWorkflowTestContext() {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  // Ensure workflow preview tests use MockNotificationService regardless of local .env SMTP settings
  integrations.notifications = new MockNotificationService(repo);
  return {
    repo,
    requestService: new RequestService(repo, integrations),
    workflowService: new WorkflowService(repo, integrations)
  };
}

describe('Drafts, Department & GPS Routing, 5-Stage Sequential Workflow & Email Previews', () => {
  it('routes Stages 1-2 by requester department and Stages 3-5 by separate GPS roles with full email previews and audit trail', async () => {
    const { repo, requestService, workflowService } = createWorkflowTestContext();

    const requester = (await repo.getUserById('user-req-assy'))!;
    const machMgr = (await repo.getUserById('user-mgr-mach'))!;
    const machHod = (await repo.getUserById('user-hod-mach'))!;
    const gpsTl = (await repo.getUserById('user-gps-tlgl'))!;
    const gpsGl = (await repo.getUserById('user-gps-tlgl-2'))!;
    const gpsDm = (await repo.getUserById('user-gps-dm'))!;
    const gpsHod = (await repo.getUserById('user-gps-hod'))!;
    const assyMgr = (await repo.getUserById('user-mgr-assy'))!;

    // 1. Save draft and update rows
    const draft = await requestService.createDraft(
      {
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'Station 5',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: 'dept-mach',
        requesterPicEmail: 'custom.pic@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '40 Nos',
            remarks: 'Initial row 1'
          },
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
            presentValue: '6 Nos',
            proposedValue: '40 Nos',
            remarks: 'Will be removed'
          }
        ]
      },
      requester
    );
    expect(draft.status).toBe('DRAFT');

    const updatedDraft = await requestService.updateDraft(
      draft.id,
      {
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'Station 5',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: 'dept-mach',
        requesterPicEmail: 'custom.pic@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '50 Nos',
            remarks: 'Edited value'
          },
          {
            gpsPartNumber: 'MOCK-GPS-003',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR STOPPER [MOCK]',
            presentValue: '6 Nos',
            proposedValue: '30 Nos',
            remarks: ''
          }
        ]
      },
      requester
    );
    expect(updatedDraft.items.map((i) => i.slNo)).toEqual([1, 2]);

    // 2. Submit -> Stage 1 (Machining Manager) PENDING; Stages 2-5 WAITING
    const submitted = await requestService.submitNewOrDraft(
      {
        requestType: updatedDraft.requestType,
        locationDivision: updatedDraft.locationDivision,
        line: updatedDraft.line,
        operation: updatedDraft.operation,
        purpose: updatedDraft.purpose,
        changingPoint: updatedDraft.changingPoint,
        requesterDeptId: 'dept-mach',
        requesterPicEmail: 'custom.pic@gps-demo.invalid',
        items: updatedDraft.items
      },
      requester,
      updatedDraft.id
    );
    expect(submitted.status).toBe('IN_APPROVAL');
    expect(submitted.currentStage).toBe(1);
    expect(submitted.approvalStages).toHaveLength(5);
    expect(submitted.approvalStages.map((s) => s.assignedApproverId)).toEqual([
      machMgr.id,
      machHod.id,
      gpsTl.id,
      gpsDm.id,
      gpsHod.id
    ]);

    // Verify submission notifications: requester confirmation + Stage 1 approval request ONLY
    let notifs = await repo.listNotifications({ requestId: submitted.id });
    expect(notifs).toHaveLength(2);
    const stage1ReqNotif = notifs.find((n) => n.eventType === 'APPROVAL_REQUEST')!;
    expect(stage1ReqNotif.recipientEmail).toBe(machMgr.email);
    expect(submitted.changeNo).toBeNull();
    expect(stage1ReqNotif.messageBody).toContain(submitted.id);
    expect(stage1ReqNotif.messageBody).not.toContain('Department:');
    expect(stage1ReqNotif.messageBody).not.toContain('Change Type:');
    expect(stage1ReqNotif.messageBody).not.toContain('Requestor:');
    expect(stage1ReqNotif.messageBody).not.toContain('Current Stage:');
    expect(stage1ReqNotif.messageBody).toContain('A DMR change request is awaiting your review.');
    expect(stage1ReqNotif.messageBody).toContain('Change Point Information');
    expect(stage1ReqNotif.messageBody).not.toContain('2. Change Point Information');
    expect(stage1ReqNotif.messageBody).toContain('MOCK-GPS-001');
    expect(stage1ReqNotif.messageBody).toContain('MOCK-GPS-003');
    expect(stage1ReqNotif.messageBody).toContain(`Thank you,\n${requester.displayName}`);
    expect(stage1ReqNotif.messageBody).not.toContain('IS DIGITALISATION');
    expect(stage1ReqNotif.messageBody).toContain(machMgr.displayName);
    expect(stage1ReqNotif.messageBody).toContain(`/login?redirect=${encodeURIComponent(`/requests/${submitted.id}`)}`);

    // Unauthorized & out-of-order checks
    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 1 }, assyMgr)
    ).rejects.toMatchObject({ statusCode: 403, code: 'UNAUTHORIZED_APPROVER' });

    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 2 }, machHod)
    ).rejects.toMatchObject({ statusCode: 409, code: 'OUT_OF_ORDER_APPROVAL' });

    // Stage 1: Requester's Dept Manager approves -> notifies requester + Stage 2 (Dept HOD)
    const afterStage1 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 1, comments: 'Dept Mgr OK' },
      machMgr
    );
    expect(afterStage1.currentStage).toBe(2);
    // Duplicate Stage 1 approval rejected
    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 1 }, machMgr)
    ).rejects.toMatchObject({ statusCode: 409, code: 'OUT_OF_ORDER_APPROVAL' });

    notifs = await repo.listNotifications({ requestId: submitted.id });
    expect(notifs.some((n) => n.eventType === 'APPROVAL_REQUEST' && n.stageNumber === 2 && n.recipientEmail === machHod.email)).toBe(true);
    expect(notifs.some((n) => n.stageNumber === 3)).toBe(false);

    // Stage 2: Requester's Dept HOD approves -> notifies requester + Stage 3 (GPS TL & GPS GL)
    const afterStage2 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 2, comments: 'Dept HOD OK' },
      machHod
    );
    expect(afterStage2.currentStage).toBe(3);
    notifs = await repo.listNotifications({ requestId: submitted.id });
    expect(notifs.some((n) => n.eventType === 'APPROVAL_REQUEST' && n.stageNumber === 3 && n.recipientEmail === gpsTl.email)).toBe(true);
    expect(notifs.some((n) => n.eventType === 'APPROVAL_REQUEST' && n.stageNumber === 3 && n.recipientEmail === gpsGl.email)).toBe(true);

    // Stage 3: Both GPS TL and GPS GL must approve before advancing to Stage 4 (GPS DM)
    const afterStage3Tl = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 3, comments: 'GPS TL verified' },
      gpsTl
    );
    expect(afterStage3Tl.currentStage).toBe(3);
    expect(afterStage3Tl.changeNo).toBeNull();
    const afterStage3 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 3, comments: 'GPS GL verified' },
      gpsGl
    );
    expect(afterStage3.currentStage).toBe(4);
    expect(afterStage3.status).toBe('IN_APPROVAL');
    expect(afterStage3.changeNo).toMatch(/^GPS\d{10}$/);

    // Requester's Dept Manager CANNOT approve Stage 4 (must be GPS Deputy Manager)
    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 4 }, machMgr)
    ).rejects.toMatchObject({ statusCode: 403, code: 'UNAUTHORIZED_APPROVER' });

    // Stage 5 GPS Manager/HOD cannot approve Stage 4 out of order or impersonate DM
    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 4 }, gpsHod)
    ).rejects.toMatchObject({ statusCode: 403, code: 'UNAUTHORIZED_APPROVER' });

    notifs = await repo.listNotifications({ requestId: submitted.id });
    const stage4Notif = notifs.find(
      (n) => n.eventType === 'APPROVAL_REQUEST' && n.stageNumber === 4
    );
    expect(stage4Notif?.recipientEmail).toBe(gpsDm.email);
    expect(stage4Notif?.messageBody).toContain(gpsDm.displayName);
    expect(stage4Notif?.messageBody).toContain('A DMR change request is awaiting your review.');

    // Stage 4: GPS Deputy Manager (DM) approves -> routes to Stage 5 (GPS Manager/HOD)
    const afterStage4 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 4, comments: 'GPS DM reviewed' },
      gpsDm
    );
    expect(afterStage4.currentStage).toBe(5);
    expect(afterStage4.status).toBe('IN_APPROVAL');

    // Requester's Dept HOD CANNOT approve Stage 5 (must be GPS Manager/HOD)
    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 5 }, machHod)
    ).rejects.toMatchObject({ statusCode: 403, code: 'UNAUTHORIZED_APPROVER' });

    notifs = await repo.listNotifications({ requestId: submitted.id });
    const stage5Notif = notifs.find(
      (n) =>
        n.eventType === 'APPROVAL_REQUEST' &&
        n.stageNumber === 5 &&
        n.recipientEmail === gpsHod.email
    );
    expect(stage5Notif?.recipientEmail).toBe(gpsHod.email);

    // Stage 5: GPS Manager/HOD gives final approval -> FINAL_APPROVED + requester notified
    const afterStage5 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 5, comments: 'GPS Manager/HOD final approval' },
      gpsHod
    );
    expect(afterStage5.status).toBe('FINAL_APPROVED');
    expect(afterStage5.currentStage).toBe(5);
    expect(afterStage5.finalApprovedAt).toBeTruthy();

    notifs = await repo.listNotifications({ requestId: submitted.id });
    const finalNotif = notifs.find((n) => n.eventType === 'FINAL_APPROVED');
    expect(finalNotif).toBeDefined();
    expect(finalNotif?.recipientEmail).toBe('custom.pic@gps-demo.invalid');

    // Ensure no duplicate APPROVAL_REQUEST notifications exist per (stage, recipient) across all 5 stages
    const approvalReqNotifs = notifs.filter((n) => n.eventType === 'APPROVAL_REQUEST');
    const approvalReqKeys = approvalReqNotifs.map((n) => `${n.stageNumber}:${n.recipientEmail}`);
    expect(new Set(approvalReqKeys).size).toBe(approvalReqKeys.length);
    expect(new Set(approvalReqNotifs.map((n) => n.stageNumber)).size).toBe(5);
    expect(new Set(approvalReqKeys).size).toBe(7);

    // Audit trail captures submission + all 5 approvals with role, decision, comments, timestamp
    const audits = await repo.listAuditEvents({ requestId: submitted.id });
    expect(audits.some((a) => a.action === 'FINAL_APPROVED')).toBe(true);
    expect(audits.filter((a) => a.action === 'STAGE_APPROVED')).toHaveLength(4);
  });

  it('supports rejection at every stage (1..5), requires comments, halts workflow, and notifies only requester', async () => {
    const { repo, requestService, workflowService } = createWorkflowTestContext();

    const requester = (await repo.getUserById('user-req-assy'))!;
    const mgr = (await repo.getUserById('user-mgr-assy'))!;
    const hod = (await repo.getUserById('user-hod-assy'))!;
    const gpsTl = (await repo.getUserById('user-gps-tlgl'))!;
    const gpsGl = (await repo.getUserById('user-gps-tlgl-2'))!;
    const gpsDm = (await repo.getUserById('user-gps-dm'))!;
    const gpsHod = (await repo.getUserById('user-gps-hod'))!;

    const approvers = [mgr, hod, gpsTl, gpsDm, gpsHod];

    for (let rejectAtStage = 1; rejectAtStage <= 5; rejectAtStage++) {
      const submitted = await requestService.submitNewOrDraft(
        {
          requestType: 'Change',
          locationDivision: 'Common',
          line: 'Common',
          operation: 'OP-20',
          purpose: 'Standard stock need to revise',
          changingPoint: 'Standard stock need to revise',
          requesterDeptId: 'dept-assy',
          requesterPicEmail: requester.email,
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-005',
              itemDescriptionSpec: 'SAMPLE CASTER DIA100 URETHANE W/ BRAKE [MOCK]',
              presentValue: '2 Nos',
              proposedValue: '10 Nos'
            }
          ]
        },
        requester
      );

      for (let s = 1; s < rejectAtStage; s++) {
        await workflowService.approveStage(submitted.id, { expectedStage: s }, approvers[s - 1]);
        if (s === 3) {
          await workflowService.approveStage(submitted.id, { expectedStage: 3 }, gpsGl);
        }
      }

      // Blank comment rejected
      await expect(
        workflowService.rejectStage(
          submitted.id,
          { expectedStage: rejectAtStage, comments: '   ' },
          approvers[rejectAtStage - 1]
        )
      ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

      // Valid rejection stops workflow immediately
      const rejected = await workflowService.rejectStage(
        submitted.id,
        { expectedStage: rejectAtStage, comments: `Rejected at stage ${rejectAtStage}` },
        approvers[rejectAtStage - 1]
      );
      expect(rejected.status).toBe('REJECTED');
      expect(rejected.currentStage).toBe(rejectAtStage);
      if (rejectAtStage <= 3) {
        expect(rejected.changeNo).toBeNull();
      } else {
        expect(rejected.changeNo).toMatch(/^GPS\d{10}$/);
      }

      // Next stage (if any) cannot be approved after rejection and received no notification
      if (rejectAtStage < 5) {
        await expect(
          workflowService.approveStage(
            submitted.id,
            { expectedStage: rejectAtStage + 1 },
            approvers[rejectAtStage]
          )
        ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_WORKFLOW_STATE' });
      }

      const notifs = await repo.listNotifications({ requestId: submitted.id });
      const rejNotif = notifs.find((n) => n.eventType === 'REJECTED');
      expect(rejNotif?.recipientEmail).toBe(requester.email);
      expect(rejNotif?.messageBody).toContain(`Rejected at stage ${rejectAtStage}`);
      expect(
        notifs.some(
          (n) => n.eventType === 'APPROVAL_REQUEST' && n.stageNumber > rejectAtStage
        )
      ).toBe(false);
    }
  });
});
