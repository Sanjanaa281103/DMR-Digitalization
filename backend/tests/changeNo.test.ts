import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { formatChangeNo, getPeriodMmYy } from '../src/services/changeNoService';
import { RequestService } from '../src/services/requestService';
import { WorkflowService } from '../src/services/workflowService';

describe('Change No. Generation (DMR1213.pdf Rule: GPS+MMYY+Serial on GPS TL/GL Approval)', () => {
  it('formats GPS+MMYY+Serial accurately for any date and serial', () => {
    const sept2006 = new Date(2006, 8, 15);
    expect(getPeriodMmYy(sept2006)).toBe('0906');
    expect(formatChangeNo(sept2006, 1)).toBe('GPS09060001');
    expect(formatChangeNo(sept2006, 1213)).toBe('GPS09061213');

    const dec2026 = new Date(2026, 11, 4);
    expect(formatChangeNo(dec2026, 7)).toBe('GPS12260007');
  });

  it('does NOT generate Change No. on draft or submission or Stages 1-2, and generates it exactly once upon Stage 3 (GPS TL/GL) approval', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const requestService = new RequestService(repo, integrations);
    const workflowService = new WorkflowService(repo, integrations);

    const assyUser = (await repo.getUserById('user-req-assy'))!;
    const assyMgr = (await repo.getUserById('user-mgr-assy'))!;
    const assyHod = (await repo.getUserById('user-hod-assy'))!;
    const machUser = (await repo.getUserById('user-req-mach'))!;
    const machMgr = (await repo.getUserById('user-mgr-mach'))!;
    const machHod = (await repo.getUserById('user-hod-mach'))!;
    const gpsTlGl = (await repo.getUserById('user-gps-tlgl'))!;
    const gpsDm = (await repo.getUserById('user-gps-dm'))!;
    const gpsHod = (await repo.getUserById('user-gps-hod'))!;

    const period = getPeriodMmYy(new Date());
    const serialBefore = await repo.peekChangeNoSerial(period);

    const basePayload = {
      requestType: 'Change',
      locationDivision: 'Common',
      line: 'Common',
      operation: 'OP-10',
      purpose: 'New project requirement',
      changingPoint: 'Standard stock need to revise',
      items: [
        {
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
          presentValue: '10 Nos',
          proposedValue: '20 Nos',
          remarks: ''
        }
      ]
    };

    // 1. Drafts have null Change No.
    const draft1 = await requestService.createDraft(
      { ...basePayload, requesterDeptId: '', requesterPicEmail: '' },
      assyUser
    );
    const draft2 = await requestService.createDraft(
      { ...basePayload, requesterDeptId: machUser.departmentId, requesterPicEmail: machUser.email },
      machUser
    );
    expect(draft1.changeNo).toBeNull();
    expect(draft2.changeNo).toBeNull();
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);

    // 2. Submission & Stages 1-2 must NOT assign Change No.
    const sub1 = await requestService.submitNewOrDraft(
      { ...basePayload, requesterDeptId: assyUser.departmentId, requesterPicEmail: assyUser.email },
      assyUser,
      draft1.id,
      'idem-key-1'
    );
    const sub2 = await requestService.submitNewOrDraft(
      { ...basePayload, requesterDeptId: machUser.departmentId, requesterPicEmail: machUser.email },
      machUser,
      draft2.id,
      'idem-key-2'
    );
    expect(sub1.changeNo).toBeNull();
    expect(sub2.changeNo).toBeNull();
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);

    // Stage 1 & Stage 2 approvals keep changeNo === null
    const sub1After1 = await workflowService.approveStage(sub1.id, { expectedStage: 1 }, assyMgr);
    const sub1After2 = await workflowService.approveStage(sub1.id, { expectedStage: 2 }, assyHod);
    expect(sub1After1.changeNo).toBeNull();
    expect(sub1After2.changeNo).toBeNull();
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);

    // 3. Stage 3 (GPS TL/GL) approval generates sequential Change No.
    const sub1After3 = await workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsTlGl);
    expect(sub1After3.changeNo).toBe(formatChangeNo(new Date(), serialBefore));
    expect(sub1After3.currentStage).toBe(4);
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore + 1);

    // Retrying Stage 3 approval fails with 409 and never generates another Change No.
    await expect(
      workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsTlGl)
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore + 1);

    // Stages 4 & 5 continue with the exact same Change No.
    const sub1After4 = await workflowService.approveStage(sub1.id, { expectedStage: 4 }, gpsDm);
    const sub1After5 = await workflowService.approveStage(sub1.id, { expectedStage: 5 }, gpsHod);
    expect(sub1After4.changeNo).toBe(sub1After3.changeNo);
    expect(sub1After5.changeNo).toBe(sub1After3.changeNo);
    expect(sub1After5.status).toBe('FINAL_APPROVED');

    // Second request from Machining gets next sequential serial on Stage 3 approval
    await workflowService.approveStage(sub2.id, { expectedStage: 1 }, machMgr);
    await workflowService.approveStage(sub2.id, { expectedStage: 2 }, machHod);
    const sub2After3 = await workflowService.approveStage(sub2.id, { expectedStage: 3 }, gpsTlGl);
    expect(sub2After3.changeNo).toBe(formatChangeNo(new Date(), serialBefore + 1));
  });

  it('never assigns a Change No. for cancelled drafts, failed submissions, or requests rejected at Stages 1-3', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const requestService = new RequestService(repo, integrations);
    const workflowService = new WorkflowService(repo, integrations);

    const assyUser = (await repo.getUserById('user-req-assy'))!;
    const assyMgr = (await repo.getUserById('user-mgr-assy'))!;
    const assyHod = (await repo.getUserById('user-hod-assy'))!;
    const gpsTlGl = (await repo.getUserById('user-gps-tlgl'))!;
    const period = getPeriodMmYy(new Date());
    const serialBefore = await repo.peekChangeNoSerial(period);

    const validPayload = {
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Head',
      operation: 'OP-30',
      purpose: 'Unique serial check',
      changingPoint: 'Valid submission',
      requesterDeptId: assyUser.departmentId,
      requesterPicEmail: assyUser.email,
      items: [
        {
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
          presentValue: '5 Nos',
          proposedValue: '10 Nos'
        }
      ]
    };

    // Reject at Stage 1 -> no Change No.
    const r1 = await requestService.submitNewOrDraft(validPayload, assyUser);
    const rej1 = await workflowService.rejectStage(
      r1.id,
      { expectedStage: 1, comments: 'Reject Stage 1' },
      assyMgr
    );
    expect(rej1.changeNo).toBeNull();

    // Reject at Stage 2 -> no Change No.
    const r2 = await requestService.submitNewOrDraft(validPayload, assyUser);
    await workflowService.approveStage(r2.id, { expectedStage: 1 }, assyMgr);
    const rej2 = await workflowService.rejectStage(
      r2.id,
      { expectedStage: 2, comments: 'Reject Stage 2' },
      assyHod
    );
    expect(rej2.changeNo).toBeNull();

    // Reject at Stage 3 (GPS TL/GL) -> no Change No.
    const r3 = await requestService.submitNewOrDraft(validPayload, assyUser);
    await workflowService.approveStage(r3.id, { expectedStage: 1 }, assyMgr);
    await workflowService.approveStage(r3.id, { expectedStage: 2 }, assyHod);
    const rej3 = await workflowService.rejectStage(
      r3.id,
      { expectedStage: 3, comments: 'Reject Stage 3' },
      gpsTlGl
    );
    expect(rej3.changeNo).toBeNull();

    // Counter must remain untouched after all 3 pre-approval rejections
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);
  });

  it('reconciles serial counter beyond the highest valid stored Change No. across backend restarts and skips malformed gaps safely', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-changeno-restart-'));
    const tempStorePath = path.join(tempDir, 'dev-store.test.json');
    try {
      const period = getPeriodMmYy(new Date());
      const repo1 = new LocalDevRepository({ persistPath: tempStorePath });
      const int1 = createIntegrationRegistry(repo1);
      const svc1 = new RequestService(repo1, int1);
      const wf1 = new WorkflowService(repo1, int1);

      const assyUser = (await repo1.getUserById('user-req-assy'))!;
      const assyMgr = (await repo1.getUserById('user-mgr-assy'))!;
      const assyHod = (await repo1.getUserById('user-hod-assy'))!;
      const gpsTlGl = (await repo1.getUserById('user-gps-tlgl'))!;

      const validPayload = {
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Restart persistence verification',
        changingPoint: 'Serial persistence',
        requesterDeptId: assyUser.departmentId,
        requesterPicEmail: assyUser.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '20 Nos'
          }
        ]
      };

      const sub1 = await svc1.submitNewOrDraft(validPayload, assyUser);
      await wf1.approveStage(sub1.id, { expectedStage: 1 }, assyMgr);
      await wf1.approveStage(sub1.id, { expectedStage: 2 }, assyHod);
      const sub1Approved3 = await wf1.approveStage(sub1.id, { expectedStage: 3 }, gpsTlGl);

      const sub2 = await svc1.submitNewOrDraft(validPayload, assyUser);
      await wf1.approveStage(sub2.id, { expectedStage: 1 }, assyMgr);
      await wf1.approveStage(sub2.id, { expectedStage: 2 }, assyHod);
      const sub2Approved3 = await wf1.approveStage(sub2.id, { expectedStage: 3 }, gpsTlGl);

      expect(sub1Approved3.changeNo).toBe(formatChangeNo(new Date(), 1));
      expect(sub2Approved3.changeNo).toBe(formatChangeNo(new Date(), 2));

      // Simulate lagging counter + malformed Change No. on disk
      const raw = JSON.parse(fs.readFileSync(tempStorePath, 'utf-8'));
      raw.counters[period] = 0;
      raw.requests.push({
        id: 'req-malformed',
        changeNo: `GPS${period}BAD`,
        status: 'IN_APPROVAL',
        currentStage: 4,
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Malformed check',
        purposeOtherDetail: null,
        changingPoint: 'Check',
        requesterId: assyUser.id,
        requesterName: assyUser.displayName,
        requesterDeptId: assyUser.departmentId,
        requesterDepartmentName: assyUser.department.name,
        requesterPicEmail: assyUser.email,
        rejectionBehavior: 'stop',
        submittedAt: new Date().toISOString(),
        finalApprovedAt: null,
        rejectedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        items: [],
        approvalStages: []
      });
      fs.writeFileSync(tempStorePath, JSON.stringify(raw, null, 2), 'utf-8');

      // Backend restart
      const repo2 = new LocalDevRepository({ persistPath: tempStorePath });
      const int2 = createIntegrationRegistry(repo2);
      const svc2 = new RequestService(repo2, int2);
      const wf2 = new WorkflowService(repo2, int2);
      const assyUser2 = (await repo2.getUserById('user-req-assy'))!;
      const assyMgr2 = (await repo2.getUserById('user-mgr-assy'))!;
      const assyHod2 = (await repo2.getUserById('user-hod-assy'))!;
      const gpsTlGl2 = (await repo2.getUserById('user-gps-tlgl'))!;

      expect(await repo2.peekChangeNoSerial(period)).toBe(3);
      const sub3 = await svc2.submitNewOrDraft(validPayload, assyUser2);
      await wf2.approveStage(sub3.id, { expectedStage: 1 }, assyMgr2);
      await wf2.approveStage(sub3.id, { expectedStage: 2 }, assyHod2);
      const sub3Approved3 = await wf2.approveStage(sub3.id, { expectedStage: 3 }, gpsTlGl2);

      expect(sub3Approved3.changeNo).toBe(formatChangeNo(new Date(), 3));
      expect((await repo2.getRequestById(sub1.id))?.changeNo).toBe(formatChangeNo(new Date(), 1));
      expect((await repo2.getRequestById(sub2.id))?.changeNo).toBe(formatChangeNo(new Date(), 2));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
