import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { MockDevAuthService } from '../src/integrations/mock/mockAuthService';
import { MockEmployeeDirectoryService } from '../src/integrations/mock/mockEmployeeDirectory';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { CompanyEmailNotificationService } from '../src/integrations/smtp/companyEmailNotificationService';
import { buildSmtpConfig } from '../src/integrations/smtp/smtpConfig';
import { LocalDevRepository } from '../src/repositories/localDevRepository';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

const SAMPLE_SATISH_RECORD = {
  EMP_NO: '00751',
  EMP_NAME: 'SATISH R',
  EMP_GRADE: 'Z23',
  DESIGNATION: 'ASSISTANT MANAGER',
  DEPARTMENT: '014',
  DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
  MAILID: 'satishr@tiei.toyota-industries.com',
  REPORTING_MANAGEREMPNO: '25007',
  REPORTING_MANAGER: 'BYRE GOWDA T',
  HOD_EMPNO: '25062',
  HOD: 'DINESH HARALALLIMATH'
};

function createApiAppWithFetch(
  fetchMock: ReturnType<typeof vi.fn>,
  options?: { apiKey?: string; cacheTtlMs?: number }
) {
  const repo = new LocalDevRepository({ persistPath: null });
  const integrations = createIntegrationRegistry(repo);
  const directory = new ApiEmployeeDirectoryService(repo, {
    apiUrl:
      'http://10.82.126.182:5081/API_EMP_DETAILS_DMR?api_type=from_query&type=json&page=1&db_conn_id=1',
    apiKey: options?.apiKey,
    cacheTtlMs: options?.cacheTtlMs ?? 60_000,
    fetchFn: fetchMock as unknown as typeof fetch
  });
  integrations.directory = directory;
  integrations.auth = new MockDevAuthService(repo, directory, integrations.notifications);
  return { repo, integrations, app: createApp(repo, integrations) };
}

describe('ApiEmployeeDirectoryService & Login Flow Integration', () => {
  it('validates DIRECTORY_API_URL configuration', () => {
    const repo = new LocalDevRepository({ persistPath: null });
    expect(() => new ApiEmployeeDirectoryService(repo, { apiUrl: '' })).toThrow(
      /DIRECTORY_API_URL is required/
    );
    expect(
      () => new ApiEmployeeDirectoryService(repo, { apiUrl: 'ftp://10.82.126.182/emp' })
    ).toThrow(/valid HTTP\/HTTPS URL/);
  });

  it('retrieves valid API employee with leading zeros (00751 and 751), enforces activation + password verification, and stays consistent across backend/DB', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({ data: [SAMPLE_SATISH_RECORD] });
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

    // 1) Wrong password is rejected even for a valid API employee (Employee ID alone never authenticates)
    const wrongPassRes = await request(app).post('/api/auth/login').send({
      employeeId: '00751',
      password: 'NotTheTempPassword1'
    });
    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.body.code).toBe('INVALID_CREDENTIALS');

    // 2) Entering Employee ID without leading zeros ("751") resolves canonical "00751" and requires first-time activation
    const firstLogin = await request(app).post('/api/auth/login').send({
      employeeId: '751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.status).toBe('ACTIVATION_REQUIRED');
    expect(firstLogin.body.employeeCode).toBe('00751');
    expect(firstLogin.body.displayName).toBe('SATISH R');
    expect(firstLogin.body.activationToken).toBeTruthy();

    // Activation token cannot access protected endpoints directly
    const blockedMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${firstLogin.body.activationToken}`);
    expect(blockedMe.status).toBe(401);

    // Reusing temp password on activation is rejected
    const reuseTemp = await request(app).post('/api/auth/activate').send({
      activationToken: firstLogin.body.activationToken,
      newPassword: env.DEV_TEMP_PASSWORD,
      confirmPassword: env.DEV_TEMP_PASSWORD
    });
    expect(reuseTemp.status).toBe(400);

    // 3) Complete activation with personal password -> receives authenticated session & synced API profile
    const activateRes = await request(app).post('/api/auth/activate').send({
      activationToken: firstLogin.body.activationToken,
      newPassword: 'SatishSecure2026',
      confirmPassword: 'SatishSecure2026'
    });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe('AUTHENTICATED');
    expect(activateRes.body.token).toBeTruthy();
    expect(activateRes.body.user).toMatchObject({
      employeeCode: '00751',
      displayName: 'SATISH R',
      roleTitle: 'ASSISTANT MANAGER',
      email: 'satishr@tiei.toyota-industries.com',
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
    expect(meRes.body.user.displayName).toBe('SATISH R');
    expect(meRes.body.user.roleTitle).toBe('ASSISTANT MANAGER');
    expect(meRes.body.user.email).toBe('satishr@tiei.toyota-industries.com');
    expect(meRes.body.user.department).toMatchObject({
      code: '014',
      name: 'SAFETY & ENVIRONMENT'
    });

    const dbUser = await repo.getUserByEmployeeCode('00751');
    expect(dbUser).toMatchObject({
      employeeCode: '00751',
      displayName: 'SATISH R',
      roleTitle: 'ASSISTANT MANAGER',
      email: 'satishr@tiei.toyota-industries.com',
      department: { code: '014', name: 'SAFETY & ENVIRONMENT' }
    });

    // 5) Old temp password no longer works after activation; personal password works with "00751" or "751"
    const oldTempAfter = await request(app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(oldTempAfter.status).toBe(401);

    const loginWithLeadingZeros = await request(app).post('/api/auth/login').send({
      employeeId: '00751',
      password: 'SatishSecure2026'
    });
    expect(loginWithLeadingZeros.status).toBe(200);
    expect(loginWithLeadingZeros.body.status).toBe('AUTHENTICATED');
    expect(loginWithLeadingZeros.body.user.employeeCode).toBe('00751');

    // Verify GET request, Bearer header, and cache reuse across repeated logins (page 1 + page 2 stop = 2 calls total)
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toContain('/API_EMP_DETAILS_DMR');
    expect(calledInit.method).toBe('GET');
    expect((calledInit.headers as Record<string, string>).Authorization).toBe(
      'Bearer dir-secret-token'
    );
  });

  it('rejects unknown Employee IDs cleanly without creating DB users', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [SAMPLE_SATISH_RECORD]
      })
    );
    const { repo, app } = createApiAppWithFetch(fetchMock);

    const res = await request(app).post('/api/auth/login').send({
      employeeId: '99999',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
    expect(await repo.getUserByEmployeeCode('99999')).toBeNull();
  });

  it('handles multi-page API responses and stops cleanly when server repeats identical page', async () => {
    const pagedFetch = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({ data: [SAMPLE_SATISH_RECORD] });
      }
      if (page === '2') {
        return jsonResponse({
          data: [
            {
              EMP_NO: '25007',
              EMP_NAME: 'BYRE GOWDA T',
              EMP_GRADE: 'Z25',
              DESIGNATION: 'MANAGER',
              DEPARTMENT: '014',
              DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
              MAILID: 'byregowda@tiei.toyota-industries.com'
            }
          ]
        });
      }
      return jsonResponse({ data: [] });
    });

    const { app } = createApiAppWithFetch(pagedFetch, { cacheTtlMs: 0 });
    const res = await request(app).post('/api/auth/login').send({
      employeeId: '25007',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ACTIVATION_REQUIRED');
    expect(res.body.displayName).toBe('BYRE GOWDA T');
    expect(pagedFetch).toHaveBeenCalledTimes(3);

    // Server ignoring `?page=N` and repeating the same payload does NOT trigger false duplicate errors
    const repeatFetch = vi.fn(async () =>
      jsonResponse({
        data: [SAMPLE_SATISH_RECORD]
      })
    );
    const repeatSetup = createApiAppWithFetch(repeatFetch, { cacheTtlMs: 0 });
    const repeatRes = await request(repeatSetup.app).post('/api/auth/login').send({
      employeeId: '751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.employeeCode).toBe('00751');
    expect(repeatFetch).toHaveBeenCalledTimes(2);
  });

  it('rejects duplicate employee records (exact duplicates and leading-zero collisions)', async () => {
    // 1. Exact duplicate EMP_NO on same page
    const dupExactFetch = vi.fn(async () =>
      jsonResponse({
        data: [SAMPLE_SATISH_RECORD, { ...SAMPLE_SATISH_RECORD, EMP_NAME: 'SATISH R DUPLICATE' }]
      })
    );
    const dupExact = createApiAppWithFetch(dupExactFetch);
    const exactRes = await request(dupExact.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(exactRes.status).toBe(409);
    expect(exactRes.body.code).toBe('DUPLICATE_EMPLOYEE_RECORD');
    expect(await dupExact.repo.getUserByEmployeeCode('00751')).toBeNull();

    // 2. Leading-zero ambiguity ("00751" vs "0751") when entering "751"
    const dupLeadingZeroFetch = vi.fn(async () =>
      jsonResponse({
        data: [
          SAMPLE_SATISH_RECORD,
          {
            ...SAMPLE_SATISH_RECORD,
            EMP_NO: '0751',
            MAILID: 'other751@tiei.toyota-industries.com'
          }
        ]
      })
    );
    const dupZero = createApiAppWithFetch(dupLeadingZeroFetch);
    const zeroRes = await request(dupZero.app).post('/api/auth/login').send({
      employeeId: '751',
      password: env.DEV_TEMP_PASSWORD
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
    const r500 = await request(err500.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(r500.status).toBe(502);
    expect(r500.body.code).toBe('DIRECTORY_UNAVAILABLE');
    expect(JSON.stringify(r500.body)).not.toContain(secret);

    // HTTP 401
    const err401 = createApiAppWithFetch(
      vi.fn(async () => jsonResponse({ error: 'Unauthorized' }, 401)),
      { apiKey: secret }
    );
    const r401 = await request(err401.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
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
    const rTimeout = await request(errTimeout.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(rTimeout.status).toBe(504);
    expect(rTimeout.body.code).toBe('DIRECTORY_TIMEOUT');

    // Network error
    const errNet = createApiAppWithFetch(
      vi.fn(async () => {
        throw new Error('connect ECONNREFUSED 10.82.126.182:5081');
      })
    );
    const rNet = await request(errNet.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(rNet.status).toBe(502);
    expect(rNet.body.code).toBe('DIRECTORY_UNAVAILABLE');

    // Invalid response shape
    const errShape = createApiAppWithFetch(vi.fn(async () => jsonResponse({ ok: true })));
    const rShape = await request(errShape.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(rShape.status).toBe(502);
    expect(rShape.body.code).toBe('DIRECTORY_INVALID_RESPONSE');

    // Incomplete employee record (missing valid MAILID)
    const errRecord = createApiAppWithFetch(
      vi.fn(async () =>
        jsonResponse({
          data: [{ ...SAMPLE_SATISH_RECORD, MAILID: 'not-an-email' }]
        })
      )
    );
    const rRecord = await request(errRecord.app).post('/api/auth/login').send({
      employeeId: '00751',
      password: env.DEV_TEMP_PASSWORD
    });
    expect(rRecord.status).toBe(502);
    expect(rRecord.body.code).toBe('DIRECTORY_INVALID_RECORD');
  });

  it('identifies real reporting manager & HOD from API and redirects ALL workflow + password-reset emails exclusively to SMTP_TEST_RECIPIENT', async () => {
    const managerRecord = {
      EMP_NO: '25007',
      EMP_NAME: 'BYRE GOWDA T',
      EMP_GRADE: 'Z25',
      DESIGNATION: 'MANAGER',
      DEPARTMENT: '014',
      DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
      MAILID: 'byregowda@tiei.toyota-industries.com',
      REPORTING_MANAGEREMPNO: '25062',
      REPORTING_MANAGER: 'DINESH HARALALLIMATH',
      HOD_EMPNO: '25062',
      HOD: 'DINESH HARALALLIMATH'
    };
    const hodRecord = {
      EMP_NO: '25062',
      EMP_NAME: 'DINESH HARALALLIMATH',
      EMP_GRADE: 'Z28',
      DESIGNATION: 'HEAD OF DEPARTMENT',
      DEPARTMENT: '014',
      DEPARTMENTNAME: 'SAFETY & ENVIRONMENT',
      MAILID: 'dinesh@tiei.toyota-industries.com',
      REPORTING_MANAGEREMPNO: '',
      REPORTING_MANAGER: '',
      HOD_EMPNO: '',
      HOD: ''
    };

    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (page === '1') {
        return jsonResponse({ data: [SAMPLE_SATISH_RECORD, managerRecord, hodRecord] });
      }
      return jsonResponse({ data: [] });
    });

    const authorizedTestRecipient = 'sanjanaa.gowda@tiei.toyota-industries.com';
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<test-api-smtp@office365>' }));
    const repo = new LocalDevRepository({ persistPath: null });
    const integrations = createIntegrationRegistry(repo);
    const smtpConfig = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'GWC_DEV_PA5@TIEI.CO.IN',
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
        'http://10.82.126.182:5081/API_EMP_DETAILS_DMR?api_type=from_query&type=json&page=1&db_conn_id=1',
      cacheTtlMs: 60_000,
      fetchFn: fetchMock as unknown as typeof fetch
    });
    integrations.notifications = smtp;
    integrations.directory = directory;
    integrations.auth = new MockDevAuthService(repo, directory, smtp);

    const app = createApp(repo, integrations);

    const activateApiUser = async (empId: string, pass: string) => {
      const act = await request(app).post('/api/auth/activate').send({
        employeeId: empId,
        temporaryPassword: env.DEV_TEMP_PASSWORD,
        newPassword: pass,
        confirmPassword: pass
      });
      expect(act.status).toBe(200);
      return act.body.token as string;
    };

    // 1. Satish (00751) activates & logs in via API -> auto-identifies Manager (25007) & HOD (25062)
    const satishToken = await activateApiUser('00751', 'SatishPass2026');
    const mgrToken = await activateApiUser('25007', 'ManagerPass2026');
    const hodToken = await activateApiUser('25062', 'HodPass2026');

    const dept014 = (await repo.listDepartments()).find((d) => d.code === '014')!;
    const mapping014 = await repo.getApprovalMappingByDepartmentId(dept014.id);
    expect(mapping014).toBeTruthy();

    // 2. Satish submits a change request -> Stage 1 routes to BYRE GOWDA T, Stage 2 routes to DINESH HARALALLIMATH
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${satishToken}`)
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
    expect(submitRes.body.request.approvalStages[0].assignedApproverName).toBe('BYRE GOWDA T');
    expect(submitRes.body.request.approvalStages[0].assignedApproverEmail).toBe(
      'byregowda@tiei.toyota-industries.com'
    );
    expect(submitRes.body.request.approvalStages[1].assignedApproverName).toBe(
      'DINESH HARALALLIMATH'
    );
    expect(submitRes.body.request.approvalStages[1].assignedApproverEmail).toBe(
      'dinesh@tiei.toyota-industries.com'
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
        l.messageBody.includes('Intended Recipient: BYRE GOWDA T <byregowda@tiei.toyota-industries.com>')
      )
    ).toBe(true);
    expect(
      logs.some((l) =>
        l.messageBody.includes('Intended Recipient: DINESH HARALALLIMATH <dinesh@tiei.toyota-industries.com>')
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
              EMP_NAME: 'SANJANAA GOWDA A',
              EMP_GRADE: 'AP3',
              DESIGNATION: 'APPRENTICE',
              DEPARTMENT: '099',
              DEPARTMENTNAME: 'INFORMATION SYSTEMS',
              MAILID: 'sanjanaa.gowda@tiei.toyota-industries.com',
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
              MAILID: 'nodeptname@tiei.toyota-industries.com',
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

    const { app } = createApiAppWithFetch(fetchMock);

    const act1 = await request(app).post('/api/auth/activate').send({
      employeeId: '23790',
      temporaryPassword: env.DEV_TEMP_PASSWORD,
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

    const act2 = await request(app).post('/api/auth/activate').send({
      employeeId: '99001',
      temporaryPassword: env.DEV_TEMP_PASSWORD,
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
