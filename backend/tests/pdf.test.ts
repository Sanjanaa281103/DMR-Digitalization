import zlib from 'zlib';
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

function binaryParser(
  res: NodeJS.ReadableStream,
  callback: (err: Error | null, body: Buffer) => void
) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}

function decodeWinAnsi(buf: Buffer): string {
  let out = '';
  for (const byte of buf) {
    if (byte === 0x95) out += '\u2022';
    else if (byte === 0x96) out += '\u2013';
    else if (byte === 0x97) out += '\u2014';
    else out += String.fromCharCode(byte);
  }
  return out;
}

/**
 * Extracts readable text from PDFKit FlateDecode content streams
 * so tests can verify actual rendered content in generated PDFs.
 */
function extractPdfText(pdfBuffer: Buffer): string {
  const raw = pdfBuffer.toString('latin1');
  const texts: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1');
    let decoded = '';
    try {
      decoded = zlib.inflateSync(streamBytes).toString('latin1');
    } catch {
      decoded = streamBytes.toString('latin1');
    }

    const tjOrArrayRegex = /<([0-9A-Fa-f]+)>\s*Tj|\(([^()]*(?:\\.[^()]*)*)\)\s*Tj|\[(.*?)\]\s*TJ/g;
    let opMatch: RegExpExecArray | null;
    while ((opMatch = tjOrArrayRegex.exec(decoded)) !== null) {
      if (opMatch[1] !== undefined) {
        texts.push(decodeWinAnsi(Buffer.from(opMatch[1], 'hex')));
      } else if (opMatch[2] !== undefined) {
        texts.push(
          opMatch[2].replace(/\\([()\\])/g, '$1').replace(/\\n/g, '\n')
        );
      } else if (opMatch[3] !== undefined) {
        const inner = opMatch[3];
        const tokenRegex = /<([0-9A-Fa-f]+)>|\(([^()]*(?:\\.[^()]*)*)\)|(-?\d+(?:\.\d+)?)/g;
        let tok: RegExpExecArray | null;
        let line = '';
        while ((tok = tokenRegex.exec(inner)) !== null) {
          if (tok[1] !== undefined) {
            line += decodeWinAnsi(Buffer.from(tok[1], 'hex'));
          } else if (tok[2] !== undefined) {
            line += tok[2].replace(/\\([()\\])/g, '$1');
          } else if (tok[3] !== undefined && Number(tok[3]) <= -180) {
            line += ' ';
          }
        }
        if (line) texts.push(line);
      }
    }
  }

  return texts.join(' ').replace(/\s+/g, ' ');
}

function countPdfPages(pdfBuffer: Buffer): number {
  const raw = pdfBuffer.toString('latin1');
  const matches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

describe('DMR1213 Request PDF Download & Authorization', () => {
  it('enforces authentication and department authorization on PDF downloads', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const assyReqToken = await activateAndGetToken(app, 'EMP1001', 'AssyReqPass1');
    const machReqToken = await activateAndGetToken(app, 'EMP2001', 'MachReqPass1');
    const gpsTlGlToken = await activateAndGetToken(app, 'EMP3001', 'GpsTlGlPass1');

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${assyReqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10 Torque Check',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '25 Nos',
            remarks: 'Auth test row'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const requestId = submitRes.body.request.id as string;
    expect(submitRes.body.request.changeNo).toBeNull();

    // 1. Unauthenticated request blocked
    const unauth = await request(app).get(`/api/requests/${requestId}/pdf`);
    expect(unauth.status).toBe(401);

    // 2. Non-GPS user from another department (MACH) is blocked with 403
    const crossDept = await request(app)
      .get(`/api/requests/${requestId}/pdf`)
      .set('Authorization', `Bearer ${machReqToken}`);
    expect(crossDept.status).toBe(403);

    // 3. Unknown request returns 404
    const missing = await request(app)
      .get('/api/requests/non-existent-id/pdf')
      .set('Authorization', `Bearer ${assyReqToken}`);
    expect(missing.status).toBe(404);

    // 4. Requester and GPS privileged user can download PDF without mutating request
    const beforeRequest = await repo.getRequestById(requestId);
    const beforeAudit = await repo.listAuditEvents({ requestId });

    const requesterPdf = await request(app)
      .get(`/api/requests/${requestId}/pdf`)
      .set('Authorization', `Bearer ${assyReqToken}`)
      .buffer(true)
      .parse(binaryParser);

    expect(requesterPdf.status).toBe(200);
    expect(requesterPdf.headers['content-type']).toContain('application/pdf');
    expect(requesterPdf.headers['content-disposition']).toContain(`DMR1213_${requestId}.pdf`);

    const pdfBuf = requesterPdf.body as Buffer;
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuf.toString('latin1')).toContain('%%EOF');

    const gpsPdf = await request(app)
      .get(`/api/requests/${requestId}/pdf`)
      .set('Authorization', `Bearer ${gpsTlGlToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(gpsPdf.status).toBe(200);

    const afterRequest = await repo.getRequestById(requestId);
    const afterAudit = await repo.listAuditEvents({ requestId });
    expect(afterRequest).toEqual(beforeRequest);
    expect(afterAudit).toEqual(beforeAudit);
  });

  it('generates accurate DMR1213 PDFs for pending (partial approval), approved, rejected, and draft requests', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const reqToken = await activateAndGetToken(app, 'EMP1001', 'AssyReqPass1');
    const mgrToken = await activateAndGetToken(app, 'EMP1002', 'AssyMgrPass1');
    const hodToken = await activateAndGetToken(app, 'EMP1003', 'AssyHodPass1');
    const gpsTlToken = await activateAndGetToken(app, 'EMP3001', 'GpsTlGlPass1');
    const gpsDmToken = await activateAndGetToken(app, 'EMP3002', 'GpsDmPass1');
    const gpsHodToken = await activateAndGetToken(app, 'EMP3003', 'GpsHodPass1');

    // A) Draft request PDF
    const draftRes = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Block',
        operation: 'Draft Station 09',
        purpose: 'Abolish the part',
        changingPoint: 'Abolish the part',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-006',
            itemDescriptionSpec: 'SAMPLE INNER CAP SEAL TYPE-S [MOCK]',
            presentValue: '15 Nos',
            proposedValue: '0 Nos',
            remarks: 'Draft remark'
          }
        ]
      });
    expect(draftRes.status).toBe(201);
    const draftId = draftRes.body.request.id as string;

    const draftPdfRes = await request(app)
      .get(`/api/requests/${draftId}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(draftPdfRes.status).toBe(200);
    expect(draftPdfRes.headers['content-disposition']).toContain(`DMR1213_Draft_${draftId}.pdf`);
    const draftText = extractPdfText(draftPdfRes.body as Buffer);
    expect(draftText).toContain('DRAFT (NOT SUBMITTED)');
    expect(draftText).toContain('MOCK-GPS-006');
    expect(draftText).toContain('Draft Station 09');

    // GPS user cannot download a draft PDF
    const gpsDraftPdfDeny = await request(app)
      .get(`/api/requests/${draftId}/pdf`)
      .set('Authorization', `Bearer ${gpsTlToken}`);
    expect(gpsDraftPdfDeny.status).toBe(403);

    // B) Submit request -> Stage 1 approved, Stage 2 pending (Pending/Partial Approval)
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Crank',
        operation: 'OP-55 Crank Finish',
        purpose: 'Other',
        purposeOtherDetail: 'Line rebalance safety stock',
        changingPoint: 'Standard stock revision',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
            presentValue: '12 Nos',
            proposedValue: '30 Nos',
            remarks: 'Safety buffer'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const req1Id = submitRes.body.request.id as string;
    expect(submitRes.body.request.changeNo).toBeNull();

    const approve1 = await request(app)
      .post(`/api/requests/${req1Id}/approve`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ expectedStage: 1, comments: 'Approved by Assembly Manager' });
    expect(approve1.status).toBe(200);
    expect(approve1.body.request.changeNo).toBeNull();

    const pendingPdfRes = await request(app)
      .get(`/api/requests/${req1Id}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pendingPdfRes.status).toBe(200);
    expect(pendingPdfRes.headers['content-disposition']).toContain(`DMR1213_${req1Id}.pdf`);
    const pendingText = extractPdfText(pendingPdfRes.body as Buffer);
    expect(pendingText).toContain('Pending GPS TL/GL Approval (Stage 3)');
    expect(pendingText).toContain('IN APPROVAL (STAGE 2/5)');
    expect(pendingText).toContain('Other — Line rebalance safety stock');
    expect(pendingText).toContain('OP-55 Crank Finish');
    expect(pendingText).toContain('MOCK-GPS-002');
    expect(pendingText).toContain('Completed (Approved)');
    expect(pendingText).toContain('Pending Approval');
    expect(pendingText).toContain('Waiting (Queued)');
    expect(pendingText).toContain('Approved by Assembly Manager');
    expect(pendingText).not.toContain('TempPass');

    // C) Approve Stage 2 -> Stage 3 (GPS TL/GL) assigns Change No. -> verify PDF before Stage 4 & after Stage 5
    await request(app)
      .post(`/api/requests/${req1Id}/approve`)
      .set('Authorization', `Bearer ${hodToken}`)
      .send({ expectedStage: 2, comments: 'HOD concurred' });
    const approve3 = await request(app)
      .post(`/api/requests/${req1Id}/approve`)
      .set('Authorization', `Bearer ${gpsTlToken}`)
      .send({ expectedStage: 3, comments: 'GPS TL/GL generated Change No.' });
    expect(approve3.status).toBe(200);
    const assignedChangeNo = approve3.body.request.changeNo as string;
    expect(assignedChangeNo).toMatch(/^GPS\d{8}$/);

    const postTlPdfRes = await request(app)
      .get(`/api/requests/${req1Id}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(postTlPdfRes.status).toBe(200);
    expect(postTlPdfRes.headers['content-disposition']).toContain(`DMR1213_${assignedChangeNo}.pdf`);
    const postTlText = extractPdfText(postTlPdfRes.body as Buffer);
    expect(postTlText).toContain(assignedChangeNo);

    await request(app)
      .post(`/api/requests/${req1Id}/approve`)
      .set('Authorization', `Bearer ${gpsDmToken}`)
      .send({ expectedStage: 4 });
    const approve5 = await request(app)
      .post(`/api/requests/${req1Id}/approve`)
      .set('Authorization', `Bearer ${gpsHodToken}`)
      .send({ expectedStage: 5, comments: 'Final GPS sign-off complete' });
    expect(approve5.status).toBe(200);
    expect(approve5.body.request.status).toBe('FINAL_APPROVED');

    const approvedPdfRes = await request(app)
      .get(`/api/requests/${req1Id}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(approvedPdfRes.status).toBe(200);
    expect(approvedPdfRes.headers['content-disposition']).toContain(`DMR1213_${assignedChangeNo}.pdf`);
    const approvedText = extractPdfText(approvedPdfRes.body as Buffer);
    expect(approvedText).toContain(assignedChangeNo);
    expect(approvedText).toContain('FINAL APPROVED');
    expect(approvedText).toContain('Final GPS sign-off complete');
    expect(approvedText).toContain('Meera Kapoor');

    // D) Rejected request PDF with rejection comment
    const submitRejRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Disuse',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-90 Test Rig',
        purpose: 'Duplicate Part',
        changingPoint: 'Duplicate Part',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-003',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR STOPPER [MOCK]',
            presentValue: '8 Nos',
            proposedValue: '0 Nos',
            remarks: 'Duplicate cleanup'
          }
        ]
      });
    expect(submitRejRes.status).toBe(201);
    const rejReqId = submitRejRes.body.request.id as string;

    const rejAction = await request(app)
      .post(`/api/requests/${rejReqId}/reject`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        expectedStage: 1,
        comments: 'Cannot disuse while active spare consumption remains.'
      });
    expect(rejAction.status).toBe(200);

    const rejectedPdfRes = await request(app)
      .get(`/api/requests/${rejReqId}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(rejectedPdfRes.status).toBe(200);
    const rejectedText = extractPdfText(rejectedPdfRes.body as Buffer);
    expect(rejectedText).toContain('REJECTED');
    expect(rejectedText).toContain('Not Assigned (Rejected before GPS TL/GL Approval)');
    expect(rejectedText).toContain('Cannot disuse while active spare consumption remains.');
    expect(rejectedText).toContain('Halted / Skipped');
  }, 15000);

  it('renders long multi-page tables with continuation headers and page numbers', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const reqToken = await activateAndGetToken(app, 'EMP1001', 'AssyReqPass1');

    const manyItems = Array.from({ length: 18 }, (_, idx) => ({
      gpsPartNumber: `MOCK-GPS-00${(idx % 8) + 1}`,
      itemDescriptionSpec: `SAMPLE PART DESCRIPTION FOR MULTI-PAGE VERIFICATION ROW ${idx + 1}`,
      presentValue: `${10 + idx} Nos — Current floor stock baseline for line operation`,
      proposedValue: `${20 + idx} Nos — Revised stock allocation per updated cycle time`,
      remarks: `Row ${idx + 1} detailed engineering justification and verification note for DMR1213 multi-page rendering.`
    }));

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'TNGA',
        line: 'Common',
        operation: 'Multi-Station Line Audit',
        purpose: 'Increase inventory',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: manyItems
      });
    expect(submitRes.status).toBe(201);
    const requestId = submitRes.body.request.id as string;

    const pdfRes = await request(app)
      .get(`/api/requests/${requestId}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(pdfRes.status).toBe(200);

    const pdfBuf = pdfRes.body as Buffer;
    const pageCount = countPdfPages(pdfBuf);
    expect(pageCount).toBeGreaterThanOrEqual(2);

    const text = extractPdfText(pdfBuf);
    expect(text).toContain('Change Point Information (Continued)');
    expect(text).toContain(`Page 1 of ${pageCount}`);
    expect(text).toContain(`Page ${pageCount} of ${pageCount}`);
    expect(text).toContain('Row 18 detailed engineering justification');
    expect(text).toContain('Total Items: 18');
  });

  it('handles empty optional fields, empty draft items, and very long text cleanly', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const reqToken = await activateAndGetToken(app, 'EMP1001', 'AssyReqPass1');
    const mgrToken = await activateAndGetToken(app, 'EMP1002', 'AssyMgrPass1');

    // 1. Minimal draft with empty optional/nullable fields and zero rows
    const emptyDraftRes = await request(app)
      .post('/api/requests/drafts')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: null,
        locationDivision: null,
        line: null,
        operation: null,
        purpose: null,
        changingPoint: null,
        requesterDeptId: '',
        requesterPicEmail: '',
        items: []
      });
    expect(emptyDraftRes.status).toBe(201);
    const emptyDraftId = emptyDraftRes.body.request.id as string;

    const emptyDraftPdf = await request(app)
      .get(`/api/requests/${emptyDraftId}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(emptyDraftPdf.status).toBe(200);
    const emptyDraftText = extractPdfText(emptyDraftPdf.body as Buffer);
    expect(emptyDraftText).toContain('DRAFT (NOT SUBMITTED)');
    expect(emptyDraftText).toContain('No change point items recorded on this request.');

    // 2. Submitted request with empty optional fields (proposedValue='', remarks=null, comments=null)
    //    paired with maximum-length fields on a second row + long rejection comments
    const longOperation = 'OP-99 Automated Torque Calibration & Leak Verification Line Cell Alpha-Beta-Gamma '.repeat(2).slice(0, 190);
    const longPurposeOther = 'Extended engineering justification for line balancing and buffer replenishment across shifts '.repeat(3).slice(0, 280);
    const longChangingPoint = 'Standard stock revision with multi-line audit note for inventory threshold adjustment '.repeat(3).slice(0, 280);
    const longPresent = '12 Nos baseline stock held at main assembly crib for two consecutive shifts '.repeat(3).slice(0, 240);
    const longProposed = '36 Nos proposed safety stock after cycle-time increase and vendor lead-time extension '.repeat(3).slice(0, 240);
    const longRemarks = 'Detailed engineering remarks covering supplier lead-time, Kanban bin sizing, and line-side containment '.repeat(4).slice(0, 460);
    const longRejectionComment = 'Detailed Stage 1 rejection explanation: current safety stock audit shows overlapping allocation in Zone B; please reconcile inventory counts and attach revised consumption data before resubmitting. '.repeat(4).slice(0, 850);

    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: longOperation,
        purpose: 'Other',
        purposeOtherDetail: longPurposeOther,
        changingPoint: longChangingPoint,
        requesterDeptId: 'dept-assy',
        requesterPicEmail: 'alex.carter@gps-demo.invalid',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '',
            remarks: null
          },
          {
            gpsPartNumber: 'MOCK-GPS-005',
            itemDescriptionSpec: 'SAMPLE CASTER DIA100 URETHANE W/ BRAKE [MOCK]',
            presentValue: longPresent,
            proposedValue: longProposed,
            remarks: longRemarks
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const longReqId = submitRes.body.request.id as string;

    const rejectRes = await request(app)
      .post(`/api/requests/${longReqId}/reject`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        expectedStage: 1,
        comments: longRejectionComment
      });
    expect(rejectRes.status).toBe(200);

    const longPdfRes = await request(app)
      .get(`/api/requests/${longReqId}/pdf`)
      .set('Authorization', `Bearer ${reqToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(longPdfRes.status).toBe(200);

    const longBuf = longPdfRes.body as Buffer;
    expect(longBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(longBuf.toString('latin1')).toContain('%%EOF');

    const longText = extractPdfText(longBuf);
    expect(longText).toContain('OP-99 Automated Torque Calibration');
    expect(longText).toContain('Extended engineering justification for line balancing');
    expect(longText).toContain('Detailed engineering remarks covering supplier lead-time');
    expect(longText).toContain('Detailed Stage 1 rejection explanation');
    expect(longText).toContain('reconcile inventory counts and attach revised consumption data');
  });
});
