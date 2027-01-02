import ExcelJS from 'exceljs';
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

function binaryParser(
  res: NodeJS.ReadableStream,
  callback: (err: Error | null, body: Buffer) => void
) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}

describe('Change 6: Export to Excel (.xlsx) from Recent Requests', () => {
  it('enforces auth, department scoping, date boundaries, filters, empty results, and exports ALL matching rows (not capped at 8)', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    const assyReqToken = await activateAndGetToken(app, repo, 'EMP1001', 'ExcelAssy1');
    const machReqToken = await activateAndGetToken(app, repo, 'EMP2001', 'ExcelMach1');
    const gpsTlToken = await activateAndGetToken(app, repo, 'EMP3001', 'ExcelGps1');

    // Unauthenticated blocked
    const unauthRes = await request(app).get('/api/requests/export');
    expect(unauthRes.status).toBe(401);

    // Invalid date range rejected with 400
    const badRangeRes = await request(app)
      .get('/api/requests/export?fromDate=2026-12-20&toDate=2026-12-01')
      .set('Authorization', `Bearer ${assyReqToken}`);
    expect(badRangeRes.status).toBe(400);
    expect(badRangeRes.body.code).toBe('INVALID_DATE_RANGE');

    // Seed 10 ASSY requests in Jan 2026 (more than the 8-row Dashboard recentRequests cap)
    // and 1 MACH request + 1 ASSY draft in Feb 2026
    for (let i = 1; i <= 10; i += 1) {
      await repo.createRequest({
        changeNo: i === 1 ? 'GPS0120260001' : null,
        status: i === 1 ? 'FINAL_APPROVED' : 'IN_APPROVAL',
        currentStage: i === 1 ? 5 : 1,
        requestType: i % 2 === 0 ? 'Disuse' : 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: `OP-EXPORT-${i}`,
        purpose: 'Excel bulk export verification',
        purposeOtherDetail: null,
        changingPoint: 'Standard stock revision',
        requesterId: 'user-req-assy',
        requesterDeptId: 'dept-assy',
        requesterDepartmentName: 'Engine Assembly',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        rejectionBehavior: 'stop',
        submittedAt: `2026-01-${String(i + 5).padStart(2, '0')}T10:00:00.000Z`,
        items: [
          {
            slNo: 1,
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '25 Nos',
            remarks: `Export item ${i}`
          },
          ...(i === 1
            ? [
                {
                  slNo: 2,
                  gpsPartNumber: 'MOCK-GPS-002',
                  itemDescriptionSpec: 'HEX BOLT M8 (SPEC-B) [MOCK]',
                  presentValue: '20 Nos',
                  proposedValue: '50 Nos',
                  remarks: 'Second item remark'
                }
              ]
            : [])
        ],
        approvalStages: []
      });
    }

    const machSubmitted = await repo.createRequest({
      changeNo: null,
      status: 'IN_APPROVAL',
      currentStage: 1,
      requestType: 'Change',
      locationDivision: 'TNGA',
      line: 'Block',
      operation: 'OP-MACH-ONLY',
      purpose: 'Machining dept only',
      purposeOtherDetail: null,
      changingPoint: 'Min qty kept',
      requesterId: 'user-req-mach',
      requesterDeptId: 'dept-mach',
      requesterDepartmentName: 'Precision Machining',
      requesterPicEmail: 'elena.novak@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: '2026-01-10T10:00:00.000Z',
      items: [],
      approvalStages: []
    });

    const machDraft = await repo.createRequest({
      changeNo: null,
      status: 'DRAFT',
      currentStage: 0,
      requestType: 'Disuse',
      locationDivision: 'Common',
      line: 'Common',
      operation: 'OP-MACH-DRAFT',
      purpose: 'Secret draft',
      purposeOtherDetail: null,
      changingPoint: 'Draft check',
      requesterId: 'user-req-mach',
      requesterDeptId: 'dept-mach',
      requesterDepartmentName: 'Precision Machining',
      requesterPicEmail: 'elena.novak@gps-demo.invalid',
      rejectionBehavior: 'stop',
      submittedAt: null,
      items: [],
      approvalStages: []
    });
    (repo as any).state.requests.find((r: any) => r.id === machDraft.id).createdAt =
      '2026-01-12T10:00:00.000Z';

    // Dashboard Recent Requests caps at 8 rows, while Excel Export exports ALL 10 matching ASSY rows in Jan 2026
    const dashRes = await request(app)
      .get('/api/dashboard?fromDate=2026-01-01&toDate=2026-01-31&tzOffset=0')
      .set('Authorization', `Bearer ${assyReqToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.recentRequests).toHaveLength(8);
    expect(dashRes.body.counts.total).toBe(10);

    const exportAssyJan = await request(app)
      .get('/api/requests/export?fromDate=2026-01-01&toDate=2026-01-31&tzOffset=0')
      .set('Authorization', `Bearer ${assyReqToken}`)
      .buffer(true)
      .parse(binaryParser);

    expect(exportAssyJan.status).toBe(200);
    expect(exportAssyJan.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(exportAssyJan.headers['content-disposition']).toBe(
      'attachment; filename="GPS_Change_Requests_2026-01-01_to_2026-01-31.xlsx"'
    );
    expect(exportAssyJan.headers['x-export-row-count']).toBe('10');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((exportAssyJan.body as Buffer) as any);
    expect(wb.worksheets).toHaveLength(1);
    const summarySheet = wb.getWorksheet('Change Requests');
    expect(summarySheet).toBeDefined();
    expect(wb.getWorksheet('Change Point Items')).toBeUndefined();

    const expectedHeaders = [
      'Requester',
      'Department',
      'Request Type',
      'Division',
      'Line',
      'Operation',
      'Purpose',
      'Changing Point',
      'Items',
      'Part Number & Specs',
      'Present',
      'Proposed',
      'Remarks',
      'Submitted Date',
      'Change Number',
      'Status'
    ];
    const actualHeaders = expectedHeaders.map((_, idx) =>
      String(summarySheet!.getRow(1).getCell(idx + 1).value ?? '')
    );
    expect(actualHeaders).toEqual(expectedHeaders);

    // Header + 10 data rows; MUST NOT include Machining request or Machining draft
    expect(summarySheet!.rowCount).toBe(11);
    const exportedOperations: string[] = [];
    summarySheet!.eachRow((row, rowNumber) => {
      if (rowNumber > 1) {
        exportedOperations.push(String(row.getCell(6).value ?? ''));
      }
    });
    expect(exportedOperations).not.toContain('OP-MACH-ONLY');
    expect(exportedOperations).not.toContain('OP-MACH-DRAFT');
    expect(exportedOperations).toContain('OP-EXPORT-10');

    // Type display labels, multi-item joining, and Indian Standard Time (IST) date cells are formatted properly
    const row2 = summarySheet!.getRow(2);
    expect(row2.getCell(1).value).toBe('Alex Carter');
    expect(row2.getCell(2).value).toBe('Engine Assembly');
    expect(['Change (Modification)', 'Disuse (Obsolete)']).toContain(row2.getCell(3).value);
    const submittedCellDate = row2.getCell(14).value as Date;
    expect(submittedCellDate).toBeInstanceOf(Date);
    // Test fixtures are at 10:00:00.000Z which is 15:30:00 IST (Asia/Kolkata, UTC+05:30)
    expect(submittedCellDate.getUTCHours()).toBe(15);
    expect(submittedCellDate.getUTCMinutes()).toBe(30);
    expect(row2.getCell(14).numFmt).toBe('dd/mm/yyyy hh:mm AM/PM');
    expect(row2.getCell(15).value).toBeTruthy();
    expect(row2.getCell(16).value).toBeTruthy();

    let multiItemRow: ExcelJS.Row | undefined;
    summarySheet!.eachRow((row, rowNumber) => {
      if (rowNumber > 1 && String(row.getCell(6).value ?? '') === 'OP-EXPORT-1') {
        multiItemRow = row;
      }
    });
    expect(multiItemRow).toBeDefined();
    expect(multiItemRow!.getCell(9).value).toBe(2);
    expect(multiItemRow!.getCell(10).value).toBe(
      'MOCK-GPS-001: SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]\nMOCK-GPS-002: HEX BOLT M8 (SPEC-B) [MOCK]'
    );
    expect(multiItemRow!.getCell(11).value).toBe('10 Nos\n20 Nos');
    expect(multiItemRow!.getCell(12).value).toBe('25 Nos\n50 Nos');
    expect(multiItemRow!.getCell(13).value).toBe('Export item 1\nSecond item remark');
    expect(multiItemRow!.getCell(15).value).toBe('GPS0120260001');
    expect(multiItemRow!.getCell(16).value).toBe('Final Approved');

    // GPS user sees cross-department non-drafts (10 ASSY + 1 MACH = 11), never MACH draft
    const exportGpsJan = await request(app)
      .get('/api/requests/export?fromDate=2026-01-01&toDate=2026-01-31&tzOffset=0')
      .set('Authorization', `Bearer ${gpsTlToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(exportGpsJan.status).toBe(200);
    expect(exportGpsJan.headers['x-export-row-count']).toBe('11');

    const gpsWb = new ExcelJS.Workbook();
    await gpsWb.xlsx.load((exportGpsJan.body as Buffer) as any);
    const gpsOps: string[] = [];
    gpsWb.getWorksheet('Change Requests')!.eachRow((row, rowNumber) => {
      if (rowNumber > 1) gpsOps.push(String(row.getCell(6).value ?? ''));
    });
    expect(gpsOps).toContain('OP-MACH-ONLY');
    expect(gpsOps).not.toContain('OP-MACH-DRAFT');
    void machSubmitted;

    // Status filter works
    const filteredApproved = await request(app)
      .get(
        '/api/requests/export?fromDate=2026-01-01&toDate=2026-01-31&tzOffset=0&status=FINAL_APPROVED'
      )
      .set('Authorization', `Bearer ${assyReqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(filteredApproved.status).toBe(200);
    expect(filteredApproved.headers['x-export-row-count']).toBe('1');

    // Empty date range returns valid .xlsx workbook with headers & 0 rows
    const emptyExport = await request(app)
      .get('/api/requests/export?fromDate=2024-01-01&toDate=2024-01-31&tzOffset=0')
      .set('Authorization', `Bearer ${machReqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(emptyExport.status).toBe(200);
    expect(emptyExport.headers['x-export-row-count']).toBe('0');
    const emptyWb = new ExcelJS.Workbook();
    await emptyWb.xlsx.load((emptyExport.body as Buffer) as any);
    expect(emptyWb.getWorksheet('Change Requests')!.rowCount).toBe(1);
  });
});
