import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { EmployeePasswordAuthService } from '../src/integrations/auth/employeePasswordAuthService';
import { MockEmployeeDirectoryService } from '../src/integrations/mock/mockEmployeeDirectory';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { CompanyEmailNotificationService } from '../src/integrations/smtp/companyEmailNotificationService';
import { buildSmtpConfig } from '../src/integrations/smtp/smtpConfig';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { UNACTIVATED_PASSWORD_HASH } from '../src/utils/passwordHash';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

const SAMPLE_ARJUN_RECORD = {
  EMP_NO: '00751',
  EMP_NAME: 'ARJUN R',
  EMP_GRADE: 'Z23',
  DESIGNATION: 'ASSISTANT MANAGER',
  DEPARTMENT: '014',
  DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
  MAILID: 'arjun.r@company.example',
  REPORTING_MANAGEREMPNO: '25007',
  REPORTING_MANAGER: 'BHARAT GOWDA',
  HOD_EMPNO: '25062',
  HOD: 'CHETAN H'
};

function createApiAppWithFetch(
  fetchMock: ReturnType<typeof vi.fn>,
  options?: { apiKey?: string; cacheTtlMs?: number }
) {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  const directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl:
      'http://directory-api.company.invalid:5081/API_EMP_DETAILS_DMR?api_type=from_query&type=json&page=1&db_conn_id=1',
    apiKey: options?.apiKey,
    cacheTtlMs: options?.cacheTtlMs ?? 60_000,
    fetchFn: fetchMock as unknown as typeof fetch
  });
  integrations.directory = directory;
  integrations.auth = new EmployeePasswordAuthService(repo, directory, integrations.notifications);
  return { repo, integrations, app: createApp(repo, integrations) };
}

describe('ApiEmployeeDirectoryService & Login Flow Integration', () => {
  it('validates DIRECTORY_API_URL configuration', () => {
    const repo = new LocalDevRepository({ persistPath: null });
    expect(() => new ApiEmployeeDirectoryService(repo, { apiUrl: '' })).toThrow(
      /DIRECTORY_API_URL is required/
    );
    expect(
      () => new ApiEmployeeDirectoryService(repo, { apiUrl: 'ftp://directory-api.company.invalid/emp' })
    ).toThrow(/valid HTTP\/HTTPS URL/);
  });

  it('retrieves valid API employee with leading zeros (00751 and 751), enforces activation + password verification, and stays consistent across backend/DB', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({ data: [SAMPLE_ARJUN_RECORD] });
      }
      return jsonResponse({ data: [] });
    });

    const { repo, integrations, app } = createApiAppWithFetch(fetchMock, {
      apiKey: 'dir-secret-token'
    });

    // Default test env keeps mock directory intact unless switched
    const defaultRegistry = createIntegrationRegistry(new LocalDevRepository({ persistPath: null }));
    expect(defaultRegistry.directory).toBeInstanceOf(MockEmployeeDirectoryService);
    expect(integrations.directory).toBeInstanceOf(ApiEmployeeDirectoryService);

    // 1) Wrong or unactivated login is rejected uniformly (directory API never authenticates)
    const wrongPassRes = await request(app).post('/api/auth/login').send({
      employeeId: '00751',
      password: 'NotThePassword1'
    });
    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.body.code).toBe('INVALID_CREDENTIALS');

    // 2) Requesting activation with leading zeros stripped ("751") resolves canonical "00751" with unactivated credential
    const reqActRes = await request(app).post('/api/auth/activate/request').send({
      employeeId: '751'
    });
    expect(reqActRes.status).toBe(200);
    expect(JSON.stringify(reqActRes.body)).not.toMatch(/[0-9A-F]{8}/);

    const credSynced = await repo.getAuthCredentialByEmployeeCode('00751');
    expect(credSynced).toBeTruthy();
    expect(credSynced?.isActivated).toBe(false);
    expect(credSynced?.passwordHash).toBe(UNACTIVATED_PASSWORD_HASH);

    const activationLogs = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
    const arjunMail = activationLogs.find((n) => n.messageBody.includes('00751'));
    expect(arjunMail).toBeTruthy();
    const codeMatch = arjunMail!.messageBody.match(/Activation Code:\s*([A-Z0-9]{8})/);
    expect(codeMatch).not.toBeNull();

    // 3) Complete activation with emailed verification code & individual password
    const activateRes = await request(app).post('/api/auth/activate').send({
      employeeId: '751',
      verificationCode: codeMatch![1],
      newPassword: 'ArjunSecure2026',
      confirmPassword: 'ArjunSecure2026'
    });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe('AUTHENTICATED');
    expect(activateRes.body.token).toBeTruthy();
    expect(activateRes.body.user).toMatchObject({
      employeeCode: '00751',
      displayName: 'ARJUN R',
      roleTitle: 'ASSISTANT MANAGER',
      email: 'arjun.r@company.example',
      systemRole: 'REQUESTER',
      isMockUser: false,
      department: {
        code: '014',
        name: 'SAFETY & ENVIRONMENT'
      }
    });

    // 4) /api/auth/me and DB match the exact synced identity
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${activateRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.employeeCode).toBe('00751');
    expect(meRes.body.user.displayName).toBe('ARJUN R');
    expect(meRes.body.user.roleTitle).toBe('ASSISTANT MANAGER');
    expect(meRes.body.user.email).toBe('arjun.r@company.example');
    expect(meRes.body.user.department).toMatchObject({
      code: '014',
      name: 'SAFETY & ENVIRONMENT'
    });

    const dbUser = await repo.getUserByEmployeeCode('00751');
    expect(dbUser).toMatchObject({
      employeeCode: '00751',
      displayName: 'ARJUN R',
      roleTitle: 'ASSISTANT MANAGER',
      email: 'arjun.r@company.example',
      department: { code: '014', name: 'SAFETY & ENVIRONMENT' }
    });

    // 5) Wrong password fails, while personal password succeeds with "00751" or "751"
    const wrongAfter = await request(app).post('/api/auth/login').send({
      employeeId: '00751',
      password: 'WrongPassword123'
    });
    expect(wrongAfter.status).toBe(401);

    const loginWithLeadingZeros = await request(app).post('/api/auth/login').send({
      employeeId: '00751',
      password: 'ArjunSecure2026'
    });
    expect(loginWithLeadingZeros.status).toBe(200);
    expect(loginWithLeadingZeros.body.status).toBe('AUTHENTICATED');
    expect(loginWithLeadingZeros.body.user.employeeCode).toBe('00751');

    const loginWithoutLeadingZeros = await request(app).post('/api/auth/login').send({
      employeeId: '751',
      password: 'ArjunSecure2026'
    });
    expect(loginWithoutLeadingZeros.status).toBe(200);
    expect(loginWithoutLeadingZeros.body.user.employeeCode).toBe('00751');

    // Verify GET request, Bearer header, and cache reuse across activation & logins (page 1 + page 2 stop = 2 calls total)
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toContain('/API_EMP_DETAILS_DMR');
    expect(calledInit.method).toBe('GET');
    expect((calledInit.headers as Record<string, string>).Authorization).toBe(
      'Bearer dir-secret-token'
    );
  });

  it('rejects unknown Employee IDs cleanly without creating DB users and avoids enumeration', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [SAMPLE_ARJUN_RECORD]
      })
    );
    const { repo, app } = createApiAppWithFetch(fetchMock);

    const actReqRes = await request(app).post('/api/auth/activate/request').send({
      employeeId: '99999'
    });
    expect(actReqRes.status).toBe(200);
    expect(await repo.getUserByEmployeeCode('99999')).toBeNull();

    const loginRes = await request(app).post('/api/auth/login').send({
      employeeId: '99999',
      password: 'AnyPassword1'
    });
    expect(loginRes.status).toBe(401);
    expect(loginRes.body.code).toBe('INVALID_CREDENTIALS');
    expect(await repo.getUserByEmployeeCode('99999')).toBeNull();
  });

  it('handles multi-page API responses and stops cleanly when server repeats identical page', async () => {
    const pagedFetch = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({ data: [SAMPLE_ARJUN_RECORD] });
      }
      if (page === '2') {
        return jsonResponse({
          data: [
            {
              EMP_NO: '25007',
              EMP_NAME: 'BHARAT GOWDA',
              EMP_GRADE: 'Z25',
              DESIGNATION: 'MANAGER',
              DEPARTMENT: '014',
              DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
              MAILID: 'bharat.gowda@company.example'
            }
          ]
        });
      }
      return jsonResponse({ data: [] });
    });

    const { repo, app } = createApiAppWithFetch(pagedFetch, { cacheTtlMs: 0 });
    const res = await request(app).post('/api/auth/activate/request').send({
      employeeId: '25007'
    });
    expect(res.status).toBe(200);
    expect((await repo.getUserByEmployeeCode('25007'))?.displayName).toBe('BHARAT GOWDA');
    expect(pagedFetch).toHaveBeenCalledTimes(3);

    // Server ignoring `?page=N` and repeating the same payload does NOT trigger false duplicate errors
    const repeatFetch = vi.fn(async () =>
      jsonResponse({
        data: [SAMPLE_ARJUN_RECORD]
      })
    );
    const repeatSetup = createApiAppWithFetch(repeatFetch, { cacheTtlMs: 0 });
    const repeatRes = await request(repeatSetup.app).post('/api/auth/activate/request').send({
      employeeId: '751'
    });
    expect(repeatRes.status).toBe(200);
    expect((await repeatSetup.repo.getUserByEmployeeCode('00751'))?.employeeCode).toBe('00751');
    expect(repeatFetch).toHaveBeenCalledTimes(2);
  });

  it('rejects duplicate employee records (exact duplicates and leading-zero collisions)', async () => {
    // 1. Exact duplicate EMP_NO on same page
    const dupExactFetch = vi.fn(async () =>
      jsonResponse({
        data: [SAMPLE_ARJUN_RECORD, { ...SAMPLE_ARJUN_RECORD, EMP_NAME: 'ARJUN R DUPLICATE' }]
      })
    );
    const dupExact = createApiAppWithFetch(dupExactFetch);
    const exactRes = await request(dupExact.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(exactRes.status).toBe(409);
    expect(exactRes.body.code).toBe('DUPLICATE_EMPLOYEE_RECORD');
    expect(await dupExact.repo.getUserByEmployeeCode('00751')).toBeNull();

    // 2. Leading-zero ambiguity ("00751" vs "0751") when entering "751"
    const dupLeadingZeroFetch = vi.fn(async () =>
      jsonResponse({
        data: [
          SAMPLE_ARJUN_RECORD,
          {
            ...SAMPLE_ARJUN_RECORD,
            EMP_NO: '0751',
            MAILID: 'other751@company.example'
          }
        ]
      })
    );
    const dupZero = createApiAppWithFetch(dupLeadingZeroFetch);
    const zeroRes = await request(dupZero.app).post('/api/auth/activate/request').send({
      employeeId: '751'
    });
    expect(zeroRes.status).toBe(409);
    expect(zeroRes.body.code).toBe('DUPLICATE_EMPLOYEE_RECORD');
  });

  it('handles API failures (HTTP 500, 401 auth error, timeout, network error, invalid JSON, incomplete record) without leaking secrets', async () => {
    const secret = 'SUPER_SECRET_DIR_KEY_123';

    // HTTP 500
    const err500 = createApiAppWithFetch(
      vi.fn(async () => jsonResponse({ message: 'Server error' }, 500)),
      { apiKey: secret }
    );
    const r500 = await request(err500.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(r500.status).toBe(502);
    expect(r500.body.code).toBe('DIRECTORY_UNAVAILABLE');
    expect(JSON.stringify(r500.body)).not.toContain(secret);

    // HTTP 401
    const err401 = createApiAppWithFetch(
      vi.fn(async () => jsonResponse({ error: 'Unauthorized' }, 401)),
      { apiKey: secret }
    );
    const r401 = await request(err401.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(r401.status).toBe(502);
    expect(r401.body.code).toBe('DIRECTORY_AUTH_ERROR');
    expect(JSON.stringify(r401.body)).not.toContain(secret);

    // Timeout
    const timeoutErr = new Error('Timed out');
    timeoutErr.name = 'TimeoutError';
    const errTimeout = createApiAppWithFetch(
      vi.fn(async () => {
        throw timeoutErr;
      })
    );
    const rTimeout = await request(errTimeout.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(rTimeout.status).toBe(504);
    expect(rTimeout.body.code).toBe('DIRECTORY_TIMEOUT');

    // Network error
    const errNet = createApiAppWithFetch(
      vi.fn(async () => {
        throw new Error('connect ECONNREFUSED directory-api.company.invalid:5081');
      })
    );
    const rNet = await request(errNet.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(rNet.status).toBe(502);
    expect(rNet.body.code).toBe('DIRECTORY_UNAVAILABLE');

    // Invalid response shape
    const errShape = createApiAppWithFetch(vi.fn(async () => jsonResponse({ ok: true })));
    const rShape = await request(errShape.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(rShape.status).toBe(502);
    expect(rShape.body.code).toBe('DIRECTORY_INVALID_RESPONSE');

    // Incomplete employee record (missing valid MAILID)
    const errRecord = createApiAppWithFetch(
      vi.fn(async () =>
        jsonResponse({
          data: [{ ...SAMPLE_ARJUN_RECORD, MAILID: 'not-an-email' }]
        })
      )
    );
    const rRecord = await request(errRecord.app).post('/api/auth/activate/request').send({
      employeeId: '00751'
    });
    expect(rRecord.status).toBe(502);
    expect(rRecord.body.code).toBe('DIRECTORY_INVALID_RECORD');
  });

  it('identifies real reporting manager & HOD from API and redirects ALL workflow + password-reset emails exclusively to SMTP_TEST_RECIPIENT', async () => {
    const managerRecord = {
      EMP_NO: '25007',
      EMP_NAME: 'BHARAT GOWDA',
      EMP_GRADE: 'Z25',
      DESIGNATION: 'MANAGER',
      DEPARTMENT: '014',
      DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
      MAILID: 'bharat.gowda@company.example',
      REPORTING_MANAGEREMPNO: '25062',
      REPORTING_MANAGER: 'CHETAN H',
      HOD_EMPNO: '25062',
      HOD: 'CHETAN H'
    };
    const hodRecord = {
      EMP_NO: '25062',
      EMP_NAME: 'CHETAN H',
      EMP_GRADE: 'Z28',
      DESIGNATION: 'HEAD OF DEPARTMENT',
      DEPARTMENT: '014',
      DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
      MAILID: 'chetan.h@company.example',
      REPORTING_MANAGEREMPNO: '',
      REPORTING_MANAGER: '',
      HOD_EMPNO: '',
      HOD: ''
    };

    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({ data: [SAMPLE_ARJUN_RECORD, managerRecord, hodRecord] });
      }
      return jsonResponse({ data: [] });
    });

    const authorizedTestRecipient = 'test-recipient@company.example';
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<test-api-smtp@office365>' }));
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const smtpConfig = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'true',
      SMTP_TEST_RECIPIENT: authorizedTestRecipient
    });
    const smtp = new CompanyEmailNotificationService(repo, {
      config: smtpConfig,
      transporter: { sendMail }
    });
    const directory = new ApiEmployeeDirectoryService(repo, {
      apiUrl:
        'http://directory-api.company.invalid:5081/API_EMP_DETAILS_DMR?api_type=from_query&type=json&page=1&db_conn_id=1',
      cacheTtlMs: 60_000,
      fetchFn: fetchMock as unknown as typeof fetch
    });
    integrations.notifications = smtp;
    integrations.directory = directory;
    integrations.auth = new EmployeePasswordAuthService(repo, directory, smtp);

    const app = createApp(repo, integrations);

    const activateApiUser = async (empId: string, pass: string) => {
      const reqRes = await request(app).post('/api/auth/activate/request').send({
        employeeId: empId
      });
      expect(reqRes.status).toBe(200);
      const actLogs = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
      const targetLog =
        actLogs.find((n) => n.messageBody.includes(`Employee ID: ${empId}`)) ?? actLogs[0];
      const match = targetLog?.messageBody.match(/Activation Code:\s*([A-Z0-9]{8})/);
      expect(match).not.toBeNull();
      const act = await request(app).post('/api/auth/activate').send({
        employeeId: empId,
        verificationCode: match![1],
        newPassword: pass,
        confirmPassword: pass
      });
      expect(act.status).toBe(200);
      return act.body.token as string;
    };

    // 1. Arjun (00751) activates & logs in via API -> auto-identifies Manager (25007) & HOD (25062)
    const arjunToken = await activateApiUser('00751', 'ArjunPass2026');
    const mgrToken = await activateApiUser('25007', 'ManagerPass2026');
    const hodToken = await activateApiUser('25062', 'HodPass2026');

    const dept014 = (await repo.listDepartments()).find((d) => d.code === '014')!;
    const mapping014 = await repo.getApprovalMappingByDepartmentId(dept014.id);
    expect(mapping014).toBeTruthy();

    // 2. Arjun submits a change request -> Stage 1 routes to BHARAT GOWDA, Stage 2 routes to CHETAN H
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${arjunToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'New project requirement',
        changingPoint: 'Part specification revision',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '20 Nos'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.request.id as string;
    expect(submitRes.body.request.approvalStages[0].assignedApproverName).toBe('BHARAT GOWDA');
    expect(submitRes.body.request.approvalStages[0].assignedApproverEmail).toBe(
      'bharat.gowda@company.example'
    );
    expect(submitRes.body.request.approvalStages[1].assignedApproverName).toBe(
      'CHETAN H'
    );
    expect(submitRes.body.request.approvalStages[1].assignedApproverEmail).toBe(
      'chetan.h@company.example'
    );

    // 3. Stage 1 & Stage 2 approvals + Forgot Password trigger emails
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${mgrToken}`)
          .send({ expectedStage: 1, comments: 'Manager approved' })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${hodToken}`)
          .send({ expectedStage: 2, comments: 'HOD approved' })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/auth/forgot-password')
          .send({ employeeId: '00751' })
      ).status
    ).toBe(200);

    // 4. Every single SMTP email went ONLY to authorizedTestRecipient — never to real employee/manager/HOD emails
    expect(sendMail.mock.calls.length).toBeGreaterThanOrEqual(7);
    for (const call of sendMail.mock.calls) {
      const mail = call[0];
      expect(mail.to).toBe(authorizedTestRecipient);
      expect(mail.cc).toBeUndefined();
      expect(mail.bcc).toBeUndefined();
      expect(mail.subject).toMatch(/^\[SMTP TEST\] /);
    }

    // 5. Internal NotificationLog preserves intended recipients for troubleshooting
    const logs = await repo.listNotifications({ requestId: reqId });
    expect(
      logs.some((l) =>
        l.messageBody.includes('Intended Recipient: BHARAT GOWDA <bharat.gowda@company.example>')
      )
    ).toBe(true);
    expect(
      logs.some((l) =>
        l.messageBody.includes('Intended Recipient: CHETAN H <chetan.h@company.example>')
      )
    ).toBe(true);
  });

  it('preserves DEPARTMENT as code while mapping DEPARTMENTNAME as human-readable name (falling back to code when empty)', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({
          data: [
            {
              EMP_NO: '23790',
              EMP_NAME: 'DEV TESTER A',
              EMP_GRADE: 'AP3',
              DESIGNATION: 'APPRENTICE',
              DEPARTMENT: '099',
              DEPARTMENTNAME: 'INFORMATION SYSTEMS',
              MAILID: 'test-recipient@company.example',
              REPORTING_MANAGEREMPNO: '',
              REPORTING_MANAGER: '',
              HOD_EMPNO: '',
              HOD: ''
            },
            {
              EMP_NO: '99001',
              EMP_NAME: 'NO DEPT NAME EMP',
              EMP_GRADE: 'Z21',
              DESIGNATION: 'SENIOR ENGINEER',
              DEPARTMENT: '088',
              DEPARTMENTNAME: '',
              MAILID: 'nodeptname@company.example',
              REPORTING_MANAGEREMPNO: '',
              REPORTING_MANAGER: '',
              HOD_EMPNO: '',
              HOD: ''
            }
          ]
        });
      }
      return jsonResponse({ data: [] });
    });

    const { repo, app } = createApiAppWithFetch(fetchMock);

    await request(app).post('/api/auth/activate/request').send({ employeeId: '23790' });
    const logs1 = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
    const code1 = logs1.find((n) => n.messageBody.includes('23790'))!.messageBody.match(
      /Activation Code:\s*([A-Z0-9]{8})/
    )![1];
    const act1 = await request(app).post('/api/auth/activate').send({
      employeeId: '23790',
      verificationCode: code1,
      newPassword: 'Password1',
      confirmPassword: 'Password1'
    });
    expect(act1.status).toBe(200);
    const me1 = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${act1.body.token}`);
    expect(me1.status).toBe(200);
    expect(me1.body.user.roleTitle).toBe('APPRENTICE');
    expect(me1.body.user.department).toMatchObject({
      code: '099',
      name: 'INFORMATION SYSTEMS'
    });

    await request(app).post('/api/auth/activate/request').send({ employeeId: '99001' });
    const logs2 = await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' });
    const code2 = logs2.find((n) => n.messageBody.includes('99001'))!.messageBody.match(
      /Activation Code:\s*([A-Z0-9]{8})/
    )![1];
    const act2 = await request(app).post('/api/auth/activate').send({
      employeeId: '99001',
      verificationCode: code2,
      newPassword: 'Password1',
      confirmPassword: 'Password1'
    });
    expect(act2.status).toBe(200);
    const me2 = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${act2.body.token}`);
    expect(me2.status).toBe(200);
    expect(me2.body.user.department).toMatchObject({
      code: '088',
      name: '088'
    });
  });
});
