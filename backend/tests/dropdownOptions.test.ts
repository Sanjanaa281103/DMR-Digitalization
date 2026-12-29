import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { formatRequestTypeLabel } from '../src/types/domain';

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

describe('Change 2 (Type Labels) & Change 3 (User-Managed Division & Line Dropdowns)', () => {
  it('formats Change and Disuse display labels cleanly while preserving stored values', () => {
    expect(formatRequestTypeLabel('Change')).toBe('Change (Modification)');
    expect(formatRequestTypeLabel('Disuse')).toBe('Disuse (Obsolete)');
    expect(formatRequestTypeLabel(null)).toBe('—');
  });

  it('persists new Division and Line options across restarts, prevents duplicates, and makes them visible to all users', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-dropdowns-'));
    const tempStorePath = path.join(tempDir, 'dev-store.json');

    try {
      const repo1 = new LocalDevRepository({ persistPath: tempStorePath });
      const app1 = createApp(repo1, createIntegrationRegistry(repo1));

      const assyReqToken = await activateAndGetToken(app1, repo1, 'EMP1001', 'AssyReqDd1');
      const machReqToken = await activateAndGetToken(app1, repo1, 'EMP2001', 'MachReqDd1');
      const mgrToken = await activateAndGetToken(app1, repo1, 'EMP1002', 'AssyMgrDd1');
      const gpsTlToken = await activateAndGetToken(app1, repo1, 'EMP3001', 'GpsTlDd1');

      // 1. Default options are present immediately
      const initRes = await request(app1)
        .get('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`);
      expect(initRes.status).toBe(200);
      expect(initRes.body.options.DIVISION.map((o: any) => o.value)).toEqual([
        'GD',
        'TNGA',
        'Common'
      ]);
      expect(initRes.body.options.LINE.map((o: any) => o.value)).toEqual([
        'Head',
        'Block',
        'Crank',
        'Common'
      ]);

      // 2. Unauthenticated & unauthorized roles cannot add dropdown options
      const unauthAdd = await request(app1)
        .post('/api/dropdown-options')
        .send({ fieldKey: 'DIVISION', value: 'Hybrid' });
      expect(unauthAdd.status).toBe(401);

      const gpsDenied = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${gpsTlToken}`)
        .send({ fieldKey: 'DIVISION', value: 'Hybrid' });
      expect(gpsDenied.status).toBe(403);

      // 3. Duplicate & invalid inputs are rejected
      const dupDefault = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`)
        .send({ fieldKey: 'DIVISION', value: '  gd  ' });
      expect(dupDefault.status).toBe(409);
      expect(dupDefault.body.code).toBe('DUPLICATE_DROPDOWN_OPTION');

      const emptyDivVal = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`)
        .send({ fieldKey: 'DIVISION', value: '   ' });
      expect(emptyDivVal.status).toBe(400);

      const emptyVal = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`)
        .send({ fieldKey: 'LINE', value: '   ' });
      expect(emptyVal.status).toBe(400);

      const dupDefaultLine = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`)
        .send({ fieldKey: 'LINE', value: '  head  ' });
      expect(dupDefaultLine.status).toBe(409);
      expect(dupDefaultLine.body.code).toBe('DUPLICATE_DROPDOWN_OPTION');

      // 4. Requester adds a new Division and a Dept Manager adds a new Line
      const addDivRes = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`)
        .send({ fieldKey: 'DIVISION', value: '  EV   Powertrain  ' });
      expect(addDivRes.status).toBe(201);
      expect(addDivRes.body.option.value).toBe('EV Powertrain');

      const addLineRes = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${mgrToken}`)
        .send({ fieldKey: 'LINE', value: 'Axle Line 2' });
      expect(addLineRes.status).toBe(201);
      expect(addLineRes.body.option.value).toBe('Axle Line 2');

      // Duplicate check catches case/whitespace variant of newly added options
      const dupAdded = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`)
        .send({ fieldKey: 'DIVISION', value: '  ev   powertrain  ' });
      expect(dupAdded.status).toBe(409);

      const dupAddedLine = await request(app1)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`)
        .send({ fieldKey: 'LINE', value: '  AXLE   LINE 2 ' });
      expect(dupAddedLine.status).toBe(409);

      // 5. Simulate backend restart -> options persist and are visible to ANOTHER user (EMP2001)
      const repo2 = new LocalDevRepository({ persistPath: tempStorePath });
      const app2 = createApp(repo2, createIntegrationRegistry(repo2));

      const listAfterRestart = await request(app2)
        .get('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`);
      expect(listAfterRestart.status).toBe(200);
      expect(listAfterRestart.body.options.DIVISION.map((o: any) => o.value)).toContain(
        'EV Powertrain'
      );
      expect(listAfterRestart.body.options.LINE.map((o: any) => o.value)).toContain(
        'Axle Line 2'
      );

      // 6. Another user can submit a request using the newly added Division & Line (and normalized Change Type label)
      const submitCustomRes = await request(app2)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${machReqToken}`)
        .send({
          requestType: 'Disuse (Obsolete)',
          locationDivision: 'ev powertrain',
          line: 'axle line 2',
          operation: 'OP-88 End of Line',
          purpose: 'Obsolete assembly line',
          changingPoint: 'Abolish the part',
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '10 Nos',
              proposedValue: '0 Nos'
            }
          ]
        });
      expect(submitCustomRes.status).toBe(201);
      expect(submitCustomRes.body.request.requestType).toBe('Disuse');
      expect(submitCustomRes.body.request.locationDivision).toBe('EV Powertrain');
      expect(submitCustomRes.body.request.line).toBe('Axle Line 2');

      // 7. Unknown Division/Line not in dropdown master data is rejected on submit
      const invalidDivSubmit = await request(app2)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${machReqToken}`)
        .send({
          requestType: 'Change',
          locationDivision: 'UnregisteredDivision',
          line: 'Head',
          operation: 'OP-10',
          purpose: 'Validation test',
          changingPoint: 'Part revision',
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '10 Nos',
              proposedValue: '20 Nos'
            }
          ]
        });
      expect(invalidDivSubmit.status).toBe(400);
      expect(invalidDivSubmit.body.fieldErrors).toHaveProperty('locationDivision');

      // 8. Built-in default options cannot be deleted
      const listNow = await request(app2)
        .get('/api/dropdown-options')
        .set('Authorization', `Bearer ${assyReqToken}`);
      const defaultGd = listNow.body.options.DIVISION.find((o: any) => o.value === 'GD');
      const customDiv = listNow.body.options.DIVISION.find((o: any) => o.value === 'EV Powertrain');
      const customLine = listNow.body.options.LINE.find((o: any) => o.value === 'Axle Line 2');

      const delDefaultRes = await request(app2)
        .delete(`/api/dropdown-options/${defaultGd.id}`)
        .set('Authorization', `Bearer ${assyReqToken}`);
      expect(delDefaultRes.status).toBe(403);
      expect(delDefaultRes.body.code).toBe('DEFAULT_DROPDOWN_PROTECTED');

      // 9. Another non-admin user cannot delete someone else's custom option
      const delOtherUserRes = await request(app2)
        .delete(`/api/dropdown-options/${customDiv.id}`)
        .set('Authorization', `Bearer ${machReqToken}`);
      expect(delOtherUserRes.status).toBe(403);
      expect(delOtherUserRes.body.code).toBe('DROPDOWN_DELETE_FORBIDDEN');

      // 10. Original creator can delete their custom option, and existing submitted requests still preserve it
      const delCreatorRes = await request(app2)
        .delete(`/api/dropdown-options/${customDiv.id}`)
        .set('Authorization', `Bearer ${assyReqToken}`);
      expect(delCreatorRes.status).toBe(200);
      expect(delCreatorRes.body.option.isActive).toBe(false);

      // Admin can delete any custom option added by another user
      const adminToken = await activateAndGetToken(app2, repo2, 'EMP9001', 'AdminDd1');
      const delAdminRes = await request(app2)
        .delete(`/api/dropdown-options/${customLine.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(delAdminRes.status).toBe(200);

      // Deletion persists across restart and old submitted request still keeps its value
      const repo3 = new LocalDevRepository({ persistPath: tempStorePath });
      const app3 = createApp(repo3, createIntegrationRegistry(repo3));
      const listAfterDelete = await request(app3)
        .get('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`);
      expect(listAfterDelete.body.options.DIVISION.map((o: any) => o.value)).not.toContain(
        'EV Powertrain'
      );
      expect(listAfterDelete.body.options.LINE.map((o: any) => o.value)).not.toContain(
        'Axle Line 2'
      );

      const savedReqRes = await request(app3)
        .get(`/api/requests/${submitCustomRes.body.request.id}`)
        .set('Authorization', `Bearer ${machReqToken}`);
      expect(savedReqRes.status).toBe(200);
      expect(savedReqRes.body.request.locationDivision).toBe('EV Powertrain');

      // Re-adding previously deleted Division and Line options reactivates them cleanly while preserving defaults
      const readdRes = await request(app3)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`)
        .send({ fieldKey: 'DIVISION', value: 'EV Powertrain' });
      expect(readdRes.status).toBe(201);
      expect(readdRes.body.option.value).toBe('EV Powertrain');
      expect(readdRes.body.option.isActive).toBe(true);

      const readdLineRes = await request(app3)
        .post('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`)
        .send({ fieldKey: 'LINE', value: 'Axle Line 2' });
      expect(readdLineRes.status).toBe(201);
      expect(readdLineRes.body.option.value).toBe('Axle Line 2');
      expect(readdLineRes.body.option.isActive).toBe(true);

      const finalList = await request(app3)
        .get('/api/dropdown-options')
        .set('Authorization', `Bearer ${machReqToken}`);
      expect(finalList.status).toBe(200);
      expect(finalList.body.options.DIVISION.map((o: any) => o.value)).toEqual([
        'GD',
        'TNGA',
        'Common',
        'EV Powertrain'
      ]);
      expect(finalList.body.options.LINE.map((o: any) => o.value)).toEqual([
        'Head',
        'Block',
        'Crank',
        'Common',
        'Axle Line 2'
      ]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
