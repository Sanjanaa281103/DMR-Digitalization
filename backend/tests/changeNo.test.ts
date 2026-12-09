import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { formatChangeNo, getPeriodMmYy } from '../src/services/changeNoService';
import { RequestService } from '../src/services/requestService';

describe('Change No. Generation (DMR1213.pdf Rule: GPS+MMYY+Serial)', () => {
  it('formats GPS+MMYY+Serial accurately for any date and serial', () => {
    const sept2006 = new Date(2006, 8, 15); // Month 8 = September (09)
    expect(getPeriodMmYy(sept2006)).toBe('0906');
    expect(formatChangeNo(sept2006, 1)).toBe('GPS09060001');
    expect(formatChangeNo(sept2006, 1213)).toBe('GPS09061213');

    const dec2026 = new Date(2026, 11, 4);
    expect(formatChangeNo(dec2026, 7)).toBe('GPS12260007');
  });

  it('does NOT generate an official Change Number for drafts, and generates sequential Change Numbers upon submission regardless of department', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const requestService = new RequestService(repo, integrations);

    const assyUser = (await repo.getUserById('user-req-assy'))!;
    const machUser = (await repo.getUserById('user-req-mach'))!;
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

    // 1. Saving drafts must NOT assign an official Change Number or advance counter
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
    expect(draft1.approvalStages).toHaveLength(0);
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);
    expect(await repo.listNotifications({ requestId: draft1.id })).toHaveLength(0);

    // 2. Submitting generates sequential official Change Numbers regardless of department
    const sub1 = await requestService.submitNewOrDraft(
      {
        ...basePayload,
        requesterDeptId: assyUser.departmentId,
        requesterPicEmail: assyUser.email
      },
      assyUser,
      draft1.id,
      'idem-key-1'
    );
    const sub2 = await requestService.submitNewOrDraft(
      {
        ...basePayload,
        requesterDeptId: machUser.departmentId,
        requesterPicEmail: machUser.email
      },
      machUser,
      draft2.id,
      'idem-key-2'
    );

    const expectedPrefix = `GPS${period}`;
    expect(sub1.changeNo).toBeTruthy();
    expect(sub2.changeNo).toBeTruthy();
    expect(sub1.changeNo!.startsWith(expectedPrefix)).toBe(true);
    expect(sub2.changeNo!.startsWith(expectedPrefix)).toBe(true);

    const serial1 = Number(sub1.changeNo!.slice(expectedPrefix.length));
    const serial2 = Number(sub2.changeNo!.slice(expectedPrefix.length));
    expect(serial1).toBe(serialBefore);
    expect(serial2).toBe(serial1 + 1);

    // 3. Replaying submission with the same idempotency key returns same Change No. without creating duplicates
    const replay = await requestService.submitNewOrDraft(
      {
        ...basePayload,
        requesterDeptId: assyUser.departmentId,
        requesterPicEmail: assyUser.email
      },
      assyUser,
      draft1.id,
      'idem-key-1'
    );
    expect(replay.changeNo).toBe(sub1.changeNo);
    expect(await repo.peekChangeNoSerial(period)).toBe(serial2 + 1);
  });

  it('never consumes serial numbers on draft create, edit, cancel, or failed submission, and prevents duplicate Change Nos.', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const requestService = new RequestService(repo, integrations);

    const assyUser = (await repo.getUserById('user-req-assy'))!;
    const machUser = (await repo.getUserById('user-req-mach'))!;
    const period = getPeriodMmYy(new Date());

    // Seed check: sample draft must start with null Change No. and counter at 1 so next submit gets 0002
    const seededRequests = await repo.listRequests();
    const seededDraft = seededRequests.find((r) => r.status === 'DRAFT');
    expect(seededDraft?.changeNo).toBeNull();
    expect(await repo.peekChangeNoSerial(period)).toBe(2);

    const serialBefore = await repo.peekChangeNoSerial(period);

    // 1. Create, edit, and cancel drafts repeatedly -> counter must NOT change
    const tempDraft = await requestService.createDraft(
      {
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Draft cycle test',
        changingPoint: 'Test draft edits',
        requesterDeptId: assyUser.departmentId,
        requesterPicEmail: assyUser.email,
        items: []
      },
      assyUser
    );
    expect(tempDraft.changeNo).toBeNull();

    const editedDraft = await requestService.updateDraft(
      tempDraft.id,
      {
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Block',
        operation: 'OP-20',
        purpose: 'Updated draft cycle',
        changingPoint: 'Updated draft changing point',
        requesterDeptId: assyUser.departmentId,
        requesterPicEmail: assyUser.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '',
            remarks: ''
          }
        ]
      },
      assyUser
    );
    expect(editedDraft.changeNo).toBeNull();

    const cancelledDraft = await requestService.cancelDraft(editedDraft.id, assyUser);
    expect(cancelledDraft.status).toBe('CANCELLED');
    expect(cancelledDraft.changeNo).toBeNull();
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);

    // 2. Failed submissions (missing mandatory fields or invalid GPS Part Number) must NOT consume a serial
    await expect(
      requestService.submitNewOrDraft(
        {
          requestType: 'Change',
          locationDivision: 'GD',
          line: 'Head',
          operation: '',
          purpose: 'Missing operation',
          changingPoint: 'Missing op',
          requesterDeptId: assyUser.departmentId,
          requesterPicEmail: assyUser.email,
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '5 Nos'
            }
          ]
        },
        assyUser
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);

    await expect(
      requestService.submitNewOrDraft(
        {
          requestType: 'Change',
          locationDivision: 'GD',
          line: 'Head',
          operation: 'OP-15',
          purpose: 'Invalid part check',
          changingPoint: 'Invalid part',
          requesterDeptId: assyUser.departmentId,
          requesterPicEmail: assyUser.email,
          items: [
            {
              gpsPartNumber: 'NON-EXISTENT-PART-404',
              itemDescriptionSpec: 'Unknown',
              presentValue: '5 Nos'
            }
          ]
        },
        assyUser
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore);

    const existingSampleBefore = await repo.getRequestById('req-sample-001');
    expect(existingSampleBefore).toBeTruthy();

    // 3. Successful submissions (including multi-item requests) produce unique sequential Change Nos.
    //    and consume strictly 1 serial per request regardless of row count.
    const validPayload = {
      requestType: 'Change',
      locationDivision: 'GD',
      line: 'Head',
      operation: 'OP-30',
      purpose: 'Unique serial check',
      changingPoint: 'Valid submission',
      items: [
        {
          gpsPartNumber: 'MOCK-GPS-001',
          itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
          presentValue: '5 Nos'
        }
      ]
    };

    const s1 = await requestService.submitNewOrDraft(
      { ...validPayload, requesterDeptId: assyUser.departmentId, requesterPicEmail: assyUser.email },
      assyUser
    );
    const s2 = await requestService.submitNewOrDraft(
      {
        ...validPayload,
        requesterDeptId: machUser.departmentId,
        requesterPicEmail: machUser.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '5 Nos'
          },
          {
            gpsPartNumber: 'MOCK-GPS-004',
            itemDescriptionSpec: 'SAMPLE LINEAR ROLLER GUIDE (SERIES-B) [MOCK]',
            presentValue: '20 Nos'
          }
        ]
      },
      machUser
    );
    const s3 = await requestService.submitNewOrDraft(
      { ...validPayload, requesterDeptId: assyUser.departmentId, requesterPicEmail: assyUser.email },
      assyUser
    );

    const assigned = [s1.changeNo, s2.changeNo, s3.changeNo];
    expect(new Set(assigned).size).toBe(3);
    expect(assigned).toEqual([
      formatChangeNo(new Date(), serialBefore),
      formatChangeNo(new Date(), serialBefore + 1),
      formatChangeNo(new Date(), serialBefore + 2)
    ]);
    expect(s2.items).toHaveLength(2);
    expect(await repo.peekChangeNoSerial(period)).toBe(serialBefore + 3);

    // 4. Existing requests and approval workflow data remain intact (never renumbered or altered)
    const existingSampleAfter = await repo.getRequestById('req-sample-001');
    expect(existingSampleAfter?.changeNo).toBe(existingSampleBefore?.changeNo);
    expect(existingSampleAfter?.status).toBe(existingSampleBefore?.status);
    expect(existingSampleAfter?.currentStage).toBe(existingSampleBefore?.currentStage);
    expect(existingSampleAfter?.approvalStages).toEqual(existingSampleBefore?.approvalStages);
  });

  it('reconciles serial counter beyond the highest valid stored Change No. across backend restarts and skips malformed/legacy gaps safely', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-changeno-restart-'));
    const tempStorePath = path.join(tempDir, 'dev-store.test.json');
    try {
      const period = getPeriodMmYy(new Date());
      const repo1 = new LocalDevRepository({ persistPath: tempStorePath });
      const int1 = createIntegrationRegistry(repo1);
      const svc1 = new RequestService(repo1, int1);
      const assyUser = (await repo1.getUserById('user-req-assy'))!;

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
            presentValue: '10 Nos'
          }
        ]
      };

      const sub2 = await svc1.submitNewOrDraft(validPayload, assyUser);
      const sub3 = await svc1.submitNewOrDraft(validPayload, assyUser);
      expect(sub2.changeNo).toBe(formatChangeNo(new Date(), 2));
      expect(sub3.changeNo).toBe(formatChangeNo(new Date(), 3));

      // Simulate a restarted backend whose counter lagged behind stored requests (1 < 3)
      // while also having an unsubmitted draft and a non-standard changeNo value.
      const raw = JSON.parse(fs.readFileSync(tempStorePath, 'utf-8'));
      raw.counters[period] = 1;
      raw.requests.push({
        id: 'req-malformed',
        changeNo: `GPS${period}BAD`,
        status: 'IN_APPROVAL',
        currentStage: 1,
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

      // Backend restart: load persisted store into a fresh repository + service instance
      const repo2 = new LocalDevRepository({ persistPath: tempStorePath });
      const int2 = createIntegrationRegistry(repo2);
      const svc2 = new RequestService(repo2, int2);
      const assyUser2 = (await repo2.getUserById('user-req-assy'))!;

      // Peek and next submission must both advance beyond highest valid serial (3 -> 4)
      expect(await repo2.peekChangeNoSerial(period)).toBe(4);
      const subAfterRestart = await svc2.submitNewOrDraft(validPayload, assyUser2);
      expect(subAfterRestart.changeNo).toBe(formatChangeNo(new Date(), 4));

      // Earlier records remained preserved and un-renumbered
      expect((await repo2.getRequestById(sub2.id))?.changeNo).toBe(formatChangeNo(new Date(), 2));
      expect((await repo2.getRequestById(sub3.id))?.changeNo).toBe(formatChangeNo(new Date(), 3));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
