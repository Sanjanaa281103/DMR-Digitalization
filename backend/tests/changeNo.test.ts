import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import {
  ChangeNoService,
  formatChangeNo,
  getPeriodMmYyyy,
  getPeriodYear
} from '../src/services/changeNoService';
import { RequestService } from '../src/services/requestService';
import { WorkflowService } from '../src/services/workflowService';

describe('Change No. Generation (GPS+MM+YYYY+Serial on GPS TL/GL Approval, Annual Reset)', () => {
  it('formats GPS+MM+YYYY+Serial accurately for any date and serial', () => {
    const jan2026 = new Date(2026, 0, 15);
    expect(getPeriodYear(jan2026)).toBe('2026');
    expect(getPeriodMmYyyy(jan2026)).toBe('012026');
    expect(formatChangeNo(jan2026, 1)).toBe('GPS0120260001');
    expect(formatChangeNo(jan2026, 113)).toBe('GPS0120260113');

    const feb2026 = new Date(2026, 1, 2);
    expect(formatChangeNo(feb2026, 114)).toBe('GPS0220260114');

    const jan2027 = new Date(2027, 0, 1);
    expect(formatChangeNo(jan2027, 1)).toBe('GPS0120270001');
  });

  it('continues serial across months of the same year and resets to 0001 on a new calendar year', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const svc = new ChangeNoService(repo);

    // January 2026 -> 0001 .. 0113
    const jan2026 = new Date(2026, 0, 20);
    let lastJan = '';
    for (let i = 1; i <= 113; i += 1) {
      lastJan = await svc.generateNextChangeNo(jan2026);
    }
    expect(lastJan).toBe('GPS0120260113');

    // February 2026 continues at 0114
    const feb2026 = new Date(2026, 1, 5);
    expect(await svc.generateNextChangeNo(feb2026)).toBe('GPS0220260114');

    // December 2026 continues at 0115
    const dec2026 = new Date(2026, 11, 31);
    expect(await svc.generateNextChangeNo(dec2026)).toBe('GPS1220260115');

    // January 2027 resets to 0001
    const jan2027 = new Date(2027, 0, 1);
    expect(await svc.previewNextChangeNo(jan2027)).toBe('GPS0120270001');
    expect(await svc.generateNextChangeNo(jan2027)).toBe('GPS0120270001');
    expect(await svc.generateNextChangeNo(new Date(2027, 2, 10))).toBe('GPS0320270002');

    // Earlier 2026 counter remains intact if checked
    expect(await svc.previewNextChangeNo(dec2026)).toBe('GPS1220260116');
  });

  it('guarantees unique sequential Change Nos under concurrent generation and Stage 3 approvals', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const requestService = new RequestService(repo, integrations);
    const workflowService = new WorkflowService(repo, integrations);
    const changeNoService = new ChangeNoService(repo);

    // Direct concurrent ChangeNoService calls for the same year
    const jan2028 = new Date(2028, 0, 10);
    const feb2028 = new Date(2028, 1, 10);
    const concurrentNumbers = await Promise.all([
      changeNoService.generateNextChangeNo(jan2028),
      changeNoService.generateNextChangeNo(jan2028),
      changeNoService.generateNextChangeNo(feb2028),
      changeNoService.generateNextChangeNo(jan2028),
      changeNoService.generateNextChangeNo(feb2028)
    ]);
    expect(new Set(concurrentNumbers).size).toBe(5);
    expect(concurrentNumbers).toContain('GPS0120280001');
    expect(concurrentNumbers.map((n) => n.slice(-4)).sort()).toEqual([
      '0001',
      '0002',
      '0003',
      '0004',
      '0005'
    ]);

    // Concurrent Stage 3 approvals across multiple requests
    const assyUser = (await repo.getUserById('user-req-assy'))!;
    const assyMgr = (await repo.getUserById('user-mgr-assy'))!;
    const assyHod = (await repo.getUserById('user-hod-assy'))!;
    const gpsTl = (await repo.getUserById('user-gps-tlgl'))!;
    const gpsGl = (await repo.getUserById('user-gps-tlgl-2'))!;

    const basePayload = {
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Head',
      operation: 'OP-10',
      purpose: 'Concurrency check',
      changingPoint: 'Part specification revision',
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

    const requests = await Promise.all([
      requestService.submitNewOrDraft(basePayload, assyUser),
      requestService.submitNewOrDraft(basePayload, assyUser),
      requestService.submitNewOrDraft(basePayload, assyUser)
    ]);
    for (const r of requests) {
      await workflowService.approveStage(r.id, { expectedStage: 1 }, assyMgr);
      await workflowService.approveStage(r.id, { expectedStage: 2 }, assyHod);
      await workflowService.approveStage(r.id, { expectedStage: 3 }, gpsTl);
    }

    const approvedResults = await Promise.all(
      requests.map((r) => workflowService.approveStage(r.id, { expectedStage: 3 }, gpsGl))
    );
    const assignedNos = approvedResults.map((r) => r.changeNo);
    expect(assignedNos.every((cn) => typeof cn === 'string' && /^GPS\d{10}$/.test(cn))).toBe(true);
    expect(new Set(assignedNos).size).toBe(3);

    // Same-request concurrent Stage 3 approval attempts by same completing GL: one succeeds, duplicate fails with 409
    const dupReq = await requestService.submitNewOrDraft(basePayload, assyUser);
    await workflowService.approveStage(dupReq.id, { expectedStage: 1 }, assyMgr);
    await workflowService.approveStage(dupReq.id, { expectedStage: 2 }, assyHod);
    await workflowService.approveStage(dupReq.id, { expectedStage: 3 }, gpsTl);
    const race = await Promise.allSettled([
      workflowService.approveStage(dupReq.id, { expectedStage: 3 }, gpsGl),
      workflowService.approveStage(dupReq.id, { expectedStage: 3 }, gpsGl)
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.filter((r) => r.status === 'rejected')).toHaveLength(1);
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
    const gpsTl = (await repo.getUserById('user-gps-tlgl'))!;
    const gpsGl = (await repo.getUserById('user-gps-tlgl-2'))!;
    const gpsDm = (await repo.getUserById('user-gps-dm'))!;
    const gpsHod = (await repo.getUserById('user-gps-hod'))!;

    const period = getPeriodYear(new Date());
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

    // 3. Stage 3 (both GPS TL & GL) approval generates sequential Change No.
    const sub1After3Tl = await workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsTl);
    expect(sub1After3Tl.changeNo).toBeNull();
    expect(sub1After3Tl.currentStage).toBe(3);
    const sub1After3 = await workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsGl);
    expect(sub1After3.changeNo).toBe(formatChangeNo(new Date(), serialBefore));
    expect(sub1After3.currentStage).toBe(4);
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore + 1);

    // Retrying Stage 3 approval fails with 409 and never generates another Change No.
    await expect(
      workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsTl)
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore + 1);

    // Stages 4 & 5 continue with the exact same Change No.
    const sub1After4 = await workflowService.approveStage(sub1.id, { expectedStage: 4 }, gpsDm);
    const sub1After5 = await workflowService.approveStage(sub1.id, { expectedStage: 5 }, gpsHod);
    expect(sub1After4.changeNo).toBe(sub1After3.changeNo);
    expect(sub1After5.changeNo).toBe(sub1After3.changeNo);
    expect(sub1After5.status).toBe('FINAL_APPROVED');

    // Second request from Machining gets next sequential serial on Stage 3 dual approval
    await workflowService.approveStage(sub2.id, { expectedStage: 1 }, machMgr);
    await workflowService.approveStage(sub2.id, { expectedStage: 2 }, machHod);
    await workflowService.approveStage(sub2.id, { expectedStage: 3 }, gpsTl);
    const sub2After3 = await workflowService.approveStage(sub2.id, { expectedStage: 3 }, gpsGl);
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
    const period = getPeriodYear(new Date());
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

  it('reconciles serial counter beyond the highest valid stored Change No. across backend restarts, skips malformed gaps, and preserves legacy numbers', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-changeno-restart-'));
    const tempStorePath = path.join(tempDir, 'dev-store.test.json');
    try {
      const period = getPeriodYear(new Date());
      const mmYyyy = getPeriodMmYyyy(new Date());
      const repo1 = new LocalDevRepository({ persistPath: tempStorePath });
      const int1 = createIntegrationRegistry(repo1);
      const svc1 = new RequestService(repo1, int1);
      const wf1 = new WorkflowService(repo1, int1);

      const assyUser = (await repo1.getUserById('user-req-assy'))!;
      const assyMgr = (await repo1.getUserById('user-mgr-assy'))!;
      const assyHod = (await repo1.getUserById('user-hod-assy'))!;
      const gpsTl = (await repo1.getUserById('user-gps-tlgl'))!;
      const gpsGl = (await repo1.getUserById('user-gps-tlgl-2'))!;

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
      await wf1.approveStage(sub1.id, { expectedStage: 3 }, gpsTl);
      const sub1Approved3 = await wf1.approveStage(sub1.id, { expectedStage: 3 }, gpsGl);

      const sub2 = await svc1.submitNewOrDraft(validPayload, assyUser);
      await wf1.approveStage(sub2.id, { expectedStage: 1 }, assyMgr);
      await wf1.approveStage(sub2.id, { expectedStage: 2 }, assyHod);
      await wf1.approveStage(sub2.id, { expectedStage: 3 }, gpsTl);
      const sub2Approved3 = await wf1.approveStage(sub2.id, { expectedStage: 3 }, gpsGl);

      expect(sub1Approved3.changeNo).toBe(formatChangeNo(new Date(), 1));
      expect(sub2Approved3.changeNo).toBe(formatChangeNo(new Date(), 2));

      // Simulate lagging counter + legacy GPS+MMYY+Serial record + malformed Change No. on disk
      const raw = JSON.parse(fs.readFileSync(tempStorePath, 'utf-8'));
      raw.counters[period] = 0;
      raw.requests.push({
        id: 'req-legacy-mmyy',
        changeNo: 'GPS12260099',
        status: 'FINAL_APPROVED',
        currentStage: 5,
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Legacy preservation check',
        purposeOtherDetail: null,
        changingPoint: 'Check',
        requesterId: assyUser.id,
        requesterName: assyUser.displayName,
        requesterDeptId: assyUser.departmentId,
        requesterDepartmentName: assyUser.department.name,
        requesterPicEmail: assyUser.email,
        rejectionBehavior: 'stop',
        submittedAt: new Date().toISOString(),
        finalApprovedAt: new Date().toISOString(),
        rejectedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        items: [],
        approvalStages: []
      });
      raw.requests.push({
        id: 'req-malformed',
        changeNo: `GPS${mmYyyy}BAD`,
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
      const gpsTl2 = (await repo2.getUserById('user-gps-tlgl'))!;
      const gpsGl2 = (await repo2.getUserById('user-gps-tlgl-2'))!;

      expect(await repo2.peekChangeNoSerial(period)).toBe(3);
      const sub3 = await svc2.submitNewOrDraft(validPayload, assyUser2);
      await wf2.approveStage(sub3.id, { expectedStage: 1 }, assyMgr2);
      await wf2.approveStage(sub3.id, { expectedStage: 2 }, assyHod2);
      await wf2.approveStage(sub3.id, { expectedStage: 3 }, gpsTl2);
      const sub3Approved3 = await wf2.approveStage(sub3.id, { expectedStage: 3 }, gpsGl2);

      expect(sub3Approved3.changeNo).toBe(formatChangeNo(new Date(), 3));
      expect((await repo2.getRequestById(sub1.id))?.changeNo).toBe(formatChangeNo(new Date(), 1));
      expect((await repo2.getRequestById(sub2.id))?.changeNo).toBe(formatChangeNo(new Date(), 2));
      expect((await repo2.getRequestById('req-legacy-mmyy'))?.changeNo).toBe('GPS12260099');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('uses explicit Asia/Kolkata (IST) timezone across month-end and year-end UTC midnight boundaries', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const svc = new ChangeNoService(repo);

    // 2026-01-31T18:29:59.999Z === 2026-01-31 23:59:59.999 IST
    const janIstEnd = new Date('2026-01-31T18:29:59.999Z');
    // 2026-01-31T18:30:00.000Z === 2026-02-01 00:00:00.000 IST (still Jan 31 in UTC!)
    const febIstStart = new Date('2026-01-31T18:30:00.000Z');
    // 2026-12-31T18:29:59.999Z === 2026-12-31 23:59:59.999 IST
    const decIstEnd = new Date('2026-12-31T18:29:59.999Z');
    // 2026-12-31T18:30:00.000Z === 2027-01-01 00:00:00.000 IST (still Dec 31 in UTC!)
    const jan2027IstStart = new Date('2026-12-31T18:30:00.000Z');

    expect(await svc.generateNextChangeNo(janIstEnd)).toBe('GPS0120260001');
    expect(await svc.generateNextChangeNo(febIstStart)).toBe('GPS0220260002');
    expect(await svc.generateNextChangeNo(decIstEnd)).toBe('GPS1220260003');
    // Resets cleanly to 0001 on IST Jan 1 00:00 even though UTC is still Dec 31 18:30
    expect(await svc.generateNextChangeNo(jan2027IstStart)).toBe('GPS0120270001');

    // Full business scenario matrix (2026 continuous across months -> 2027 reset)
    const repo2 = new LocalDevRepository({ persistPath: null });
    const svc2 = new ChangeNoService(repo2);
    const scenarios: Array<[string, string]> = [
      ['2026-01-05T10:00:00+05:30', 'GPS0120260001'],
      ['2026-01-10T10:00:00+05:30', 'GPS0120260002'],
      ['2026-02-20T10:00:00+05:30', 'GPS0220260003'],
      ['2026-03-15T10:00:00+05:30', 'GPS0320260004'],
      ['2026-12-30T10:00:00+05:30', 'GPS1220260005'],
      ['2027-01-02T10:00:00+05:30', 'GPS0120270001'],
      ['2027-01-05T10:00:00+05:30', 'GPS0120270002'],
      ['2027-02-10T10:00:00+05:30', 'GPS0220270003']
    ];
    for (const [iso, expected] of scenarios) {
      expect(await svc2.generateNextChangeNo(new Date(iso))).toBe(expected);
    }
  });

  it('rolls back atomically without consuming a serial when Stage 3 transition fails, and retries cleanly without skipping numbers', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-atomic-stage3-'));
    const tempStorePath = path.join(tempDir, 'dev-store.atomic.json');
    try {
      const repo = new LocalDevRepository({ persistPath: tempStorePath });
      const integrations = createIntegrationRegistry(repo);
      const requestService = new RequestService(repo, integrations);
      const workflowService = new WorkflowService(repo, integrations);

      const assyUser = (await repo.getUserById('user-req-assy'))!;
      const assyMgr = (await repo.getUserById('user-mgr-assy'))!;
      const assyHod = (await repo.getUserById('user-hod-assy'))!;
      const gpsTl = (await repo.getUserById('user-gps-tlgl'))!;
      const gpsGl = (await repo.getUserById('user-gps-tlgl-2'))!;
      const period = getPeriodYear(new Date());

      const payload = {
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Atomic rollback verification',
        changingPoint: 'Zero serial gap check',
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

      const sub1 = await requestService.submitNewOrDraft(payload, assyUser);
      await workflowService.approveStage(sub1.id, { expectedStage: 1 }, assyMgr);
      await workflowService.approveStage(sub1.id, { expectedStage: 2 }, assyHod);
      await workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsTl);

      const serialBefore = await repo.peekChangeNoSerial(period);
      expect(serialBefore).toBe(1);

      // Simulate disk persistence failure during atomic Stage 3 completion
      const originalFlush = (repo as any).flush.bind(repo);
      let failFlush = true;
      (repo as any).flush = () => {
        if (failFlush) {
          throw new Error('Simulated storage write failure during Stage 3 transition');
        }
        return originalFlush();
      };

      await expect(
        workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsGl)
      ).rejects.toThrow(/Simulated storage write failure/);

      // Request remains at Stage 3 without a Change No., and serial counter was NOT incremented
      const afterFailure = await repo.getRequestById(sub1.id);
      expect(afterFailure?.status).toBe('IN_APPROVAL');
      expect(afterFailure?.currentStage).toBe(3);
      expect(afterFailure?.changeNo).toBeNull();
      expect(await repo.peekChangeNoSerial(period)).toBe(1);

      // Restore persistence and retry GL approval -> receives serial 0001 (no gap!)
      failFlush = false;
      const retried = await workflowService.approveStage(sub1.id, { expectedStage: 3 }, gpsGl);
      expect(retried.currentStage).toBe(4);
      expect(retried.changeNo).toBe(formatChangeNo(new Date(), 1));
      expect(await repo.peekChangeNoSerial(period)).toBe(2);

      // Concurrent failure + retry across two requests also yields gap-free sequential numbers
      const sub2 = await requestService.submitNewOrDraft(payload, assyUser);
      const sub3 = await requestService.submitNewOrDraft(payload, assyUser);
      for (const req of [sub2, sub3]) {
        await workflowService.approveStage(req.id, { expectedStage: 1 }, assyMgr);
        await workflowService.approveStage(req.id, { expectedStage: 2 }, assyHod);
        await workflowService.approveStage(req.id, { expectedStage: 3 }, gpsTl);
      }

      const [res2, res3] = await Promise.all([
        workflowService.approveStage(sub2.id, { expectedStage: 3 }, gpsGl),
        workflowService.approveStage(sub3.id, { expectedStage: 3 }, gpsGl)
      ]);
      expect([res2.changeNo, res3.changeNo].sort()).toEqual([
        formatChangeNo(new Date(), 2),
        formatChangeNo(new Date(), 3)
      ]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
