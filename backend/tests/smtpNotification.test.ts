import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { ApiEmployeeDirectoryService } from '../src/integrations/api/apiEmployeeDirectory';
import { EmployeePasswordAuthService } from '../src/integrations/auth/employeePasswordAuthService';
import { createIntegrationRegistry } from '../src/integrations/registry';
import {
  CompanyEmailNotificationService,
  SmtpTransportLike
} from '../src/integrations/smtp/companyEmailNotificationService';
import { buildSmtpConfig, validateSmtpTestMode } from '../src/integrations/smtp/smtpConfig';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { dispatchNotificationOnce } from '../src/services/notificationHelper';
import { RequestService } from '../src/services/requestService';
import { WorkflowService } from '../src/services/workflowService';

const AUTHORIZED_TEST_RECIPIENT = 'test-recipient@company.example';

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

describe('SMTP Configuration Validation, Adapter Selection & Safe Delivery', () => {
  it('validates Microsoft 365 STARTTLS, OAuth2, login, relay, and test-mode rules strictly', () => {
    // Missing required host / port / sender / auth method throws actionable error
    expect(() => buildSmtpConfig({ NODE_ENV: 'development' })).toThrow(/SMTP_HOST is required/);
    expect(() =>
      buildSmtpConfig({ NODE_ENV: 'development', SMTP_HOST: 'smtp.office365.com' })
    ).toThrow(/SMTP_PORT is required/);
    expect(() =>
      buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_FROM_ADDRESS: 'dmr@gps-demo.invalid'
      })
    ).toThrow(/fictional \.invalid/);
    expect(() =>
      buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_FROM_ADDRESS: 'dmr-noreply@company.example'
      })
    ).toThrow(/SMTP_AUTH_METHOD/);

    // OAuth2 missing credentials rejected
    expect(() =>
      buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
        SMTP_AUTH_METHOD: 'oauth2'
      })
    ).toThrow(/SMTP_USER/);

    expect(() =>
      buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
        SMTP_AUTH_METHOD: 'oauth2',
        SMTP_USER: 'dmr-noreply@company.example'
      })
    ).toThrow(/SMTP_OAUTH_CLIENT_ID/);

    // Valid Microsoft 365 OAuth2 config (STARTTLS port 587)
    const m365Config = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'oauth2',
      SMTP_USER: 'dmr-noreply@company.example',
      SMTP_OAUTH_TENANT_ID: 'tenant-123',
      SMTP_OAUTH_CLIENT_ID: 'client-123',
      SMTP_OAUTH_CLIENT_SECRET: 'secret-placeholder',
      SMTP_TEST_MODE: 'true',
      SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
    });
    expect(m365Config.host).toBe('smtp.office365.com');
    expect(m365Config.port).toBe(587);
    expect(m365Config.secure).toBe(false);
    expect(m365Config.requireTLS).toBe(true);
    expect(m365Config.authMethod).toBe('oauth2');
    expect(m365Config.oauth2?.accessUrl).toContain('tenant-123');
    expect(m365Config.testMode).toBe(true);
    expect(m365Config.testRecipient).toBe(AUTHORIZED_TEST_RECIPIENT);

    // Login auth refuses insecure plaintext (secure=false & requireTLS=false)
    expect(() =>
      buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_REQUIRE_TLS: 'false',
        SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
        SMTP_AUTH_METHOD: 'login',
        SMTP_USER: 'dmr-noreply@company.example',
        SMTP_PASS: 'app-pass'
      })
    ).toThrow(/TLS is required/);

    // Authorized relay config succeeds without SMTP_USER/PASS
    const relayConfig = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp-relay.internal.example',
      SMTP_PORT: '25',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'false',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'relay'
    });
    expect(relayConfig.authMethod).toBe('relay');

    // Test mode requires valid non-.invalid recipient and is blocked in production
    expect(() =>
      validateSmtpTestMode({ NODE_ENV: 'development', SMTP_TEST_MODE: 'true' })
    ).toThrow(/SMTP_TEST_RECIPIENT is missing/);

    expect(() =>
      validateSmtpTestMode({
        NODE_ENV: 'development',
        SMTP_TEST_MODE: 'true',
        SMTP_TEST_RECIPIENT: 'tester@gps-demo.invalid'
      })
    ).toThrow(/fictional \.invalid/);

    expect(() =>
      validateSmtpTestMode({
        NODE_ENV: 'production',
        SMTP_TEST_MODE: 'true',
        SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
      })
    ).toThrow(/cannot be enabled when NODE_ENV="production"/);
  });

  it('selects mock, smtp, and rejects unsupported api adapter in createIntegrationRegistry()', () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const prevAdapter = env.NOTIFICATION_ADAPTER;
    const prevHost = env.SMTP_HOST;
    const prevPort = env.SMTP_PORT;
    const prevFrom = env.SMTP_FROM_ADDRESS;
    const prevAuth = env.SMTP_AUTH_METHOD;

    try {
      // Default mock
      (env as any).NOTIFICATION_ADAPTER = 'mock';
      const mockReg = createIntegrationRegistry(repo);
      expect(mockReg.notifications.adapterName).toContain('MockNotificationService');

      // Unsupported 'api' must NOT silently route to SMTP
      (env as any).NOTIFICATION_ADAPTER = 'api';
      expect(() => createIntegrationRegistry(repo)).toThrow(/not implemented/);

      // 'smtp' selects CompanyEmailNotificationService when configured
      (env as any).NOTIFICATION_ADAPTER = 'smtp';
      (env as any).SMTP_HOST = 'smtp.office365.com';
      (env as any).SMTP_PORT = '587';
      (env as any).SMTP_FROM_ADDRESS = 'dmr-noreply@company.example';
      (env as any).SMTP_AUTH_METHOD = 'relay';
      const smtpReg = createIntegrationRegistry(repo);
      expect(smtpReg.notifications).toBeInstanceOf(CompanyEmailNotificationService);
    } finally {
      (env as any).NOTIFICATION_ADAPTER = prevAdapter;
      (env as any).SMTP_HOST = prevHost;
      (env as any).SMTP_PORT = prevPort;
      (env as any).SMTP_FROM_ADDRESS = prevFrom;
      (env as any).SMTP_AUTH_METHOD = prevAuth;
    }
  });

  it('sends escaped HTML + plain-text via mocked Nodemailer, caches OAuth2 token, blocks .invalid when testMode=false, and handles retries after failure', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<msg-001@company.example>' }));
    const transporter: SmtpTransportLike = { sendMail };
    const tokenFetcher = vi.fn(async () => ({
      accessToken: 'mock-oauth-access-token',
      expiresInSeconds: 3600
    }));

    const config = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'oauth2',
      SMTP_USER: 'dmr-noreply@company.example',
      SMTP_OAUTH_TENANT_ID: 'tenant-123',
      SMTP_OAUTH_CLIENT_ID: 'client-123',
      SMTP_OAUTH_CLIENT_SECRET: 'secret-placeholder',
      SMTP_TEST_MODE: 'false'
    });

    const smtp = new CompanyEmailNotificationService(repo, {
      config,
      transporter,
      tokenFetcher
    });

    // 1. Fictional .invalid address is blocked when testMode=false and logs FAILED without calling sendMail
    const blockedLog = await smtp.send({
      requestId: 'req-001',
      changeNo: 'Pending GPS TL/GL (req-001)',
      stageNumber: 1,
      eventType: 'APPROVAL_REQUEST',
      recipientEmail: 'priya.nair@gps-demo.invalid',
      recipientName: 'Priya Nair',
      subject: '[DEV PREVIEW] Approval Required',
      messageBody: 'Details: <script>alert(1)</script>'
    });
    expect(sendMail).not.toHaveBeenCalled();
    expect(blockedLog.deliveryChannel).toBe('SMTP');
    expect(blockedLog.status).toBe('FAILED');
    expect(blockedLog.messageBody).toContain('Blocked SMTP delivery to fictional demo address');

    // 2. Real domain email sends cleanly with escaped HTML and cached OAuth2 token
    const sentLog = await smtp.send({
      requestId: 'req-002',
      changeNo: 'GPS12260010',
      stageNumber: 4,
      eventType: 'APPROVAL_REQUEST',
      recipientEmail: 'approver@company.example',
      recipientName: 'Ravi <Approver>',
      subject: '[DEV PREVIEW] Approval Required (Stage 4)',
      messageBody: 'Requester: Alex <script>alert("xss")</script>\nOpen Request: https://dmr.company.example/requests/req-002'
    });
    expect(sentLog.deliveryChannel).toBe('SMTP');
    expect(sentLog.status).toBe('SENT');
    expect(sentLog.subject).toBe('Approval Required (Stage 4)');
    expect(tokenFetcher).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mailArgs = sendMail.mock.calls[0][0];
    expect(mailArgs.to).toBe('approver@company.example');
    expect(mailArgs.subject).toBe('Approval Required (Stage 4)');
    expect(mailArgs.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(mailArgs.html).not.toContain('<script>');
    expect(mailArgs.auth).toEqual({
      type: 'OAuth2',
      user: 'dmr-noreply@company.example',
      accessToken: 'mock-oauth-access-token'
    });

    // 3. Failure logging + retry via dispatchNotificationOnce:
    // Simulate a transport failure (with a Bearer token in error to verify redaction)
    sendMail.mockRejectedValueOnce(new Error('535 5.7.3 Auth failed Bearer secretTokenValue123'));
    const reg = createIntegrationRegistry(repo);
    reg.notifications = smtp;

    const retryPayload = {
      requestId: 'req-retry-1',
      changeNo: 'GPS12260011',
      stageNumber: 2,
      eventType: 'APPROVAL_REQUEST' as const,
      recipientEmail: 'hod@company.example',
      recipientName: 'Kenji Takahashi',
      subject: '[DEV PREVIEW] Stage 2 Approval',
      messageBody: 'Open Request: https://dmr.company.example/requests/req-retry-1'
    };

    const firstAttempt = await dispatchNotificationOnce(reg, retryPayload);
    expect(firstAttempt?.status).toBe('FAILED');
    expect(firstAttempt?.messageBody).toContain('Bearer [REDACTED]');
    expect(firstAttempt?.messageBody).not.toContain('secretTokenValue123');

    // Earlier FAILED attempt must NOT suppress retry
    const secondAttempt = await dispatchNotificationOnce(reg, retryPayload);
    expect(secondAttempt?.status).toBe('SENT');
    expect(tokenFetcher).toHaveBeenCalledTimes(1); // Reused cached token

    // Duplicate after SENT IS suppressed
    const thirdAttempt = await dispatchNotificationOnce(reg, retryPayload);
    expect(thirdAttempt).toBeNull();
  });

  it('routes ALL workflow & rejection emails exclusively to test recipient in SMTP test mode without breaking workflow or authorization', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<test-msg@office365>' }));
    const config = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-sender@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'true',
      SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
    });

    const smtp = new CompanyEmailNotificationService(repo, {
      config,
      transporter: { sendMail }
    });
    const integrations = createIntegrationRegistry(repo);
    integrations.notifications = smtp;

    const app = createApp(repo, integrations);
    const requestService = new RequestService(repo, integrations);
    const workflowService = new WorkflowService(repo, integrations);

    const requester = (await repo.getUserById('user-req-assy'))!;
    const mgr = (await repo.getUserById('user-mgr-assy'))!;
    const hod = (await repo.getUserById('user-hod-assy'))!;
    const tl1 = (await repo.getUserById('user-gps-tlgl'))!;
    const tl2 = (await repo.getUserById('user-gps-tlgl-2'))!;
    const dm = (await repo.getUserById('user-gps-dm'))!;
    const gpsHod = (await repo.getUserById('user-gps-hod'))!;

    // Verify seeded PostgreSQL/repo users still retain their own unique emails
    expect(requester.email).toBe('alex.carter@gps-demo.invalid');
    expect(mgr.email).toBe('priya.nair@gps-demo.invalid');
    expect(hod.email).toBe('kenji.takahashi@gps-demo.invalid');

    // Submit -> Stage 1 -> Stage 2 -> Stage 3 -> Stage 4 -> Stage 5 (Final Approved)
    const submitted = await requestService.submitNewOrDraft(
      {
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'New project requirement',
        changingPoint: 'Standard stock need to revise',
        requesterDeptId: requester.departmentId,
        requesterPicEmail: requester.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
            presentValue: '10 Nos',
            proposedValue: '25 Nos'
          }
        ]
      },
      requester
    );

    // Approver identity checks still enforced even though emails redirect to test recipient
    await expect(
      workflowService.approveStage(submitted.id, { expectedStage: 1 }, hod)
    ).rejects.toMatchObject({ statusCode: 403, code: 'UNAUTHORIZED_APPROVER' });

    await workflowService.approveStage(submitted.id, { expectedStage: 1, comments: 'Mgr OK' }, mgr);
    await workflowService.approveStage(submitted.id, { expectedStage: 2, comments: 'HOD OK' }, hod);
    await workflowService.approveStage(
      submitted.id,
      { expectedStage: 3, comments: 'TL1 OK' },
      tl1
    );
    const afterS3 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 3, comments: 'GL OK' },
      tl2
    );
    await workflowService.approveStage(submitted.id, { expectedStage: 4, comments: 'DM OK' }, dm);
    const afterS5 = await workflowService.approveStage(
      submitted.id,
      { expectedStage: 5, comments: 'Final OK' },
      gpsHod
    );
    expect(afterS5.status).toBe('FINAL_APPROVED');

    // Rejection flow at Stage 2 -> notifies requester (redirected to test recipient) and never notifies Stage 3..5
    const callsBeforeRejectFlow = sendMail.mock.calls.length;
    const subForReject = await requestService.submitNewOrDraft(
      {
        requestType: 'Disuse',
        locationDivision: 'TNGA',
        line: 'Block',
        operation: 'OP-50',
        purpose: 'Abolish the part',
        changingPoint: 'Abolish the part',
        requesterDeptId: requester.departmentId,
        requesterPicEmail: requester.email,
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-002',
            itemDescriptionSpec: 'SAMPLE HINGE CONNECTOR HARD [MOCK]',
            presentValue: '5 Nos',
            proposedValue: '0 Nos'
          }
        ]
      },
      requester
    );
    await workflowService.approveStage(subForReject.id, { expectedStage: 1 }, mgr);
    const rejected = await workflowService.rejectStage(
      subForReject.id,
      { expectedStage: 2, comments: 'Insufficient justification' },
      hod
    );
    expect(rejected.status).toBe('REJECTED');

    // Verify EVERY single email sent went exclusively to the authorized test recipient:
    // - Approval request emails show 2. Change Point Information + original requestor's signature
    // - Requester status emails preserve IS DIGITALISATION signature without duplicate item dumps
    expect(sendMail.mock.calls.length).toBeGreaterThanOrEqual(15);
    for (const call of sendMail.mock.calls) {
      const mail = call[0];
      expect(mail.to).toBe(AUTHORIZED_TEST_RECIPIENT);
      expect(mail.subject).toMatch(/^\[SMTP TEST\] /);
      expect(mail.text).not.toContain('=== SMTP TEST MODE REDIRECTION ===');
      expect(mail.text).not.toContain('Test Recipient:');
      expect(mail.text).not.toContain('Intended Recipient:');
      expect(mail.text).not.toContain('Approval Stage:');
      expect(mail.text).not.toContain('Submission / General');
      expect(mail.html).not.toContain('[SMTP TEST MODE]');
      expect(mail.html).not.toContain('Approval Action Required');
      expect(mail.html).not.toContain('Request Submission Confirmation');
      expect(mail.html).not.toContain('DMR Digitalization — Automated Notification');
      expect(mail.html).not.toContain('background-color:#0f4c81');
      expect(mail.html).not.toContain('background-color:#fffbeb');
      expect(mail.text).not.toContain('Change Number:');
      expect(mail.text).not.toContain('Request Number:');
      expect(mail.text).not.toContain('Request Type:');
      expect(mail.text).not.toContain('Change Type:');
      expect(mail.text).not.toContain('Department:');
      expect(mail.html).not.toContain('>Request Number<');
      expect(mail.html).not.toContain('>Change Number<');
      expect(mail.html).not.toContain('>Request Type<');
      expect(mail.html).not.toContain('>Change Type<');
      expect(mail.html).not.toContain('>Department<');
      expect(mail.text).not.toContain(afterS3.changeNo!);
      expect(mail.html).not.toContain(afterS3.changeNo!);
      expect(mail.text).not.toContain('Request Reference:');
      expect(mail.text).not.toContain('[DEV PREVIEW]');
      expect(mail.text).toContain('/login?redirect=%2Frequests%2F');
      if (mail.subject.includes('DMR Approval Required')) {
        const expectedPart = mail.text.includes(encodeURIComponent(`/requests/${submitted.id}`))
          ? 'MOCK-GPS-001'
          : 'MOCK-GPS-002';
        expect(mail.text).toContain('Change Point Information');
        expect(mail.text).not.toContain('2. Change Point Information');
        expect(mail.html).toContain('Change Point Information');
        expect(mail.html).not.toContain('2. Change Point Information');
        expect(mail.text).toContain(`Thank you,\n${requester.displayName}`);
        expect(mail.text).not.toContain('IS DIGITALISATION');
        expect(mail.text).toContain(expectedPart);
        expect(mail.html).toContain(expectedPart);
      } else {
        expect(mail.text).toContain('IS DIGITALISATION');
        expect(mail.text).not.toContain('MOCK-GPS-001');
        expect(mail.text).not.toContain('MOCK-GPS-002');
      }
      expect(mail.text).not.toContain('DMR Digitalization Team');
      expect(mail.text).not.toContain('Current Stage:');
      expect(mail.text).not.toContain('Completed Stage:');
      expect(mail.text).not.toContain('Rejected At:');
      expect(mail.html).toContain('DMR Sheet</a>');
    }

    // Verify submission confirmation matches requested clean wording without Requestor/Current Stage/Type rows
    const submitCall = sendMail.mock.calls.find(
      (c) =>
        c[0].subject === '[SMTP TEST] DMR Request Submitted' &&
        c[0].text.includes(encodeURIComponent(`/requests/${submitted.id}`))
    );
    expect(submitCall).toBeDefined();
    expect(submitCall![0].text).toContain(`Hello ${requester.displayName},`);
    expect(submitCall![0].text).toContain(
      'Your DMR change request has been submitted and is pending review.'
    );
    expect(submitCall![0].text).not.toContain('Requestor:');
    expect(submitCall![0].text).not.toContain('Current Stage:');

    // Verify Stage 3 multi-approver notifications sent for both TL1 and TL2 with clean subject & wording
    const stage3Calls = sendMail.mock.calls.filter(
      (c) =>
        c[0].subject === '[SMTP TEST] DMR Approval Required' &&
        c[0].text.includes(encodeURIComponent(`/requests/${submitted.id}`)) &&
        (c[0].text.includes(`Hello ${tl1.displayName},`) ||
          c[0].text.includes(`Hello ${tl2.displayName},`))
    );
    expect(stage3Calls.some((c) => c[0].text.includes(`Hello ${tl1.displayName},`))).toBe(true);
    expect(stage3Calls.some((c) => c[0].text.includes(`Hello ${tl2.displayName},`))).toBe(true);
    expect(
      stage3Calls.every(
        (c) =>
          c[0].text.includes('A DMR change request is awaiting your review.') &&
          c[0].text.includes(
            'Please open the application using the link below to review the request and take the appropriate action.'
          ) &&
          !c[0].text.includes('Requestor:') &&
          !c[0].text.includes('Current Stage:')
      )
    ).toBe(true);

    // Verify Stage 3 Change No. was still generated in the domain record
    expect(afterS3.changeNo).toBeTruthy();

    // Verify Final Approval email uses clean body without Request Type or Stage details
    const finalCall = sendMail.mock.calls.find(
      (c) =>
        c[0].subject === '[SMTP TEST] DMR Final Approved' &&
        c[0].text.includes(encodeURIComponent(`/requests/${submitted.id}`))
    );
    expect(finalCall).toBeDefined();
    expect(finalCall![0].text).toContain(`Hello ${requester.displayName},`);

    // Verify rejection flow sent submission + S1 approval + S1 completed + S2 approval + REJECTED, and NO S3..S5 calls
    const rejectFlowCalls = sendMail.mock.calls.slice(callsBeforeRejectFlow);
    expect(
      rejectFlowCalls.some((c) => c[0].subject === '[SMTP TEST] DMR Request Rejected')
    ).toBe(true);
    expect(rejectFlowCalls.some((c) => c[0].text.includes('Insufficient justification'))).toBe(true);
    expect(rejectFlowCalls.some((c) => c[0].text.includes('Stage 3 —'))).toBe(false);

    // Verify listLogs() exposes SMTP logs via GET /api/notifications?requestId=...
    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'SmtpReqPass1');
    const apiNotifs = await request(app)
      .get(`/api/notifications?requestId=${submitted.id}`)
      .set('Authorization', `Bearer ${reqToken}`);
    expect(apiNotifs.status).toBe(200);
    expect(apiNotifs.body.adapter).toContain('SMTP Test Mode');
    expect(apiNotifs.body.notifications.length).toBeGreaterThan(0);
    expect(apiNotifs.body.notifications.every((n: any) => n.deliveryChannel === 'SMTP')).toBe(true);
    expect(apiNotifs.body.notifications.every((n: any) => n.status === 'SENT')).toBe(true);
  });

  it('keeps saving request submission and approvals even when SMTP transport fails at runtime', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const failingTransporter: SmtpTransportLike = {
      sendMail: vi.fn(async () => {
        throw new Error('ECONNREFUSED smtp.office365.com:587');
      })
    };
    const config = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-sender@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'true',
      SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
    });
    const smtp = new CompanyEmailNotificationService(repo, {
      config,
      transporter: failingTransporter
    });
    const integrations = createIntegrationRegistry(repo);
    integrations.notifications = smtp;
    const app = createApp(repo, integrations);

    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'FailSafeReq1');
    const mgrToken = await activateAndGetToken(app, repo, 'EMP1002', 'FailSafeMgr1');

    // Submit succeeds (201) despite SMTP failure, and logs FAILED notifications
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Resilience check',
        changingPoint: 'Stock revision',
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

    // Stage 1 approval ALSO succeeds (200) despite SMTP failure
    const approveRes = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ expectedStage: 1, comments: 'Approved despite SMTP outage' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.request.currentStage).toBe(2);

    const logs = await repo.listNotifications({ requestId: reqId });
    expect(logs.length).toBeGreaterThanOrEqual(4);
    expect(logs.every((l) => l.deliveryChannel === 'SMTP' && l.status === 'FAILED')).toBe(true);
  });

  it('enforces account switch and Stage 4 authorization when an already-authenticated GPS TL/GL opens Ravi Verma approval email', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<stage4-switch@office365>' }));
    const config = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-sender@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'true',
      SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
    });
    const smtp = new CompanyEmailNotificationService(repo, {
      config,
      transporter: { sendMail }
    });
    const integrations = createIntegrationRegistry(repo);
    integrations.notifications = smtp;
    const app = createApp(repo, integrations);

    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'SwitchReqPass1');
    const mgrToken = await activateAndGetToken(app, repo, 'EMP1002', 'SwitchMgrPass1');
    const hodToken = await activateAndGetToken(app, repo, 'EMP1003', 'SwitchHodPass1');
    const tlToken = await activateAndGetToken(app, repo, 'EMP3001', 'SwitchTlPass1');
    const glToken = await activateAndGetToken(app, repo, 'EMP3004', 'SwitchGlPass1');
    await activateAndGetToken(app, repo, 'EMP3002', 'SwitchRaviPass1');

    // Submit and advance to Stage 4 (GPS DM - Ravi Verma)
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-10',
        purpose: 'Account switch verification',
        changingPoint: 'Spec update',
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

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${mgrToken}`)
          .send({ expectedStage: 1 })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${hodToken}`)
          .send({ expectedStage: 2 })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${tlToken}`)
          .send({ expectedStage: 3 })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${glToken}`)
          .send({ expectedStage: 3 })
      ).status
    ).toBe(200);

    // Stage 4 email intended for Ravi Verma contains login-first redirect to the exact request
    const stage4Mail = sendMail.mock.calls.find(
      (c) =>
        c[0].subject === '[SMTP TEST] DMR Approval Required' &&
        c[0].text.includes('Hello Ravi Verma,')
    );
    expect(stage4Mail).toBeDefined();
    const expectedRedirectParam = encodeURIComponent(`/requests/${reqId}`);
    expect(stage4Mail![0].text).toContain(`/login?redirect=${expectedRedirectParam}`);

    // Already-authenticated GPS TL/GL (EMP3001) must NOT be able to approve Stage 4
    const unauthorizedStage4 = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ expectedStage: 4 });
    expect(unauthorizedStage4.status).toBe(403);
    expect(unauthorizedStage4.body.code).toBe('UNAUTHORIZED_APPROVER');

    // Secure account switch: sign out GPS TL/GL before Ravi Verma signs in
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(logoutRes.status).toBe(200);

    // GPS TL/GL's previous session token is now revoked and cannot be reused
    const oldSessionCheck = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(oldSessionCheck.status).toBe(401);

    // Invalid credentials for Ravi Verma are rejected (401)
    const badLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP3002',
      password: 'WrongPassword1'
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.code).toBe('INVALID_CREDENTIALS');

    // Ravi Verma (EMP3002) signs in with his own credentials
    const raviLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP3002',
      password: 'SwitchRaviPass1'
    });
    expect(raviLogin.status).toBe(200);
    expect(raviLogin.body.status).toBe('AUTHENTICATED');
    expect(raviLogin.body.user.employeeCode).toBe('EMP3002');
    expect(raviLogin.body.user.displayName).toBe('Ravi Verma');
    const raviToken = raviLogin.body.token as string;

    // Ravi accesses the redirected request and approves Stage 4
    const targetPath = decodeURIComponent(expectedRedirectParam);
    expect(targetPath).toBe(`/requests/${reqId}`);
    const raviReqRes = await request(app)
      .get(`/api${targetPath}`)
      .set('Authorization', `Bearer ${raviToken}`);
    expect(raviReqRes.status).toBe(200);
    expect(raviReqRes.body.request.id).toBe(reqId);
    expect(raviReqRes.body.request.currentStage).toBe(4);

    const raviApproveRes = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ expectedStage: 4, comments: 'Approved by Ravi Verma at Stage 4' });
    expect(raviApproveRes.status).toBe(200);
    expect(raviApproveRes.body.request.currentStage).toBe(5);

    const audits = await repo.listAuditEvents();
    expect(
      audits.some(
        (a) =>
          a.action === 'LOGOUT' &&
          a.actorId === 'user-gps-tlgl' &&
          a.summary.includes('EMP3001')
      )
    ).toBe(true);
  });

  it('does not block HTTP submit or approve responses on slow SMTP connections in non-test runtime', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const sendMail = vi.fn(
      async () =>
        new Promise<{ messageId: string }>((resolve) => {
          setTimeout(() => resolve({ messageId: '<delayed@office365>' }), 350);
        })
    );
    const config = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-sender@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'true',
      SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
    });
    const smtp = new CompanyEmailNotificationService(repo, {
      config,
      transporter: { sendMail }
    });
    const integrations = createIntegrationRegistry(repo);
    integrations.notifications = smtp;
    const app = createApp(repo, integrations);

    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'NonBlockReq1');
    const mgrToken = await activateAndGetToken(app, repo, 'EMP1002', 'NonBlockMgr1');

    const prevVitest = process.env.VITEST;
    const prevNodeEnv = process.env.NODE_ENV;
    delete process.env.VITEST;
    process.env.NODE_ENV = 'development';

    let reqId = '';
    try {
      const submitStart = Date.now();
      const submitRes = await request(app)
        .post('/api/requests/submit')
        .set('Authorization', `Bearer ${reqToken}`)
        .send({
          requestType: 'Change',
          locationDivision: 'GD',
          line: 'Head',
          operation: 'OP-10',
          purpose: 'Non-blocking SMTP verification',
          changingPoint: 'Stock revision',
          items: [
            {
              gpsPartNumber: 'MOCK-GPS-001',
              itemDescriptionSpec: 'SAMPLE CROSS CONNECTOR (SPEC-A) [MOCK]',
              presentValue: '10 Nos',
              proposedValue: '20 Nos'
            }
          ]
        });
      const submitElapsedMs = Date.now() - submitStart;
      expect(submitRes.status).toBe(201);
      expect(submitElapsedMs).toBeLessThan(250);
      reqId = submitRes.body.request.id as string;

      // Approve immediately without blocking on the two 350ms submission emails
      const approveStart = Date.now();
      const approveRes = await request(app)
        .post(`/api/requests/${reqId}/approve`)
        .set('Authorization', `Bearer ${mgrToken}`)
        .send({ expectedStage: 1, comments: 'Instant approve response' });
      const approveElapsedMs = Date.now() - approveStart;
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.request.currentStage).toBe(2);
      expect(approveElapsedMs).toBeLessThan(250);

      // Wait for queued background emails to finish and verify all 4 were delivered & logged
      await new Promise((r) => setTimeout(r, 950));
      const logs = await repo.listNotifications({ requestId: reqId });
      expect(logs.length).toBeGreaterThanOrEqual(4);
      expect(logs.every((l) => l.status === 'SENT')).toBe(true);
    } finally {
      if (prevVitest !== undefined) process.env.VITEST = prevVitest;
      if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('delivers to each selected approver actual MAILID from Employee Master API in live mode (SMTP_TEST_MODE=false), rejects missing emails safely even in test mode, and blocks emails on failed/unauthorized actions', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<live-msg@office365>' }));

    const apiEmployees = [
      {
        EMP_NO: '10101',
        EMP_NAME: 'ANITA RAO',
        EMP_GRADE: 'Z12',
        DESIGNATION: 'OFFICER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'anita.rao@company.example',
        REPORTING_MANAGERNO: '10201',
        REPORTING_MANAGER: 'MGR ONE',
        HOD_NO: '10301',
        HOD: 'HOD ONE'
      },
      // Multiple managers in same dept — ONLY the selected one (10201) should receive notification
      {
        EMP_NO: '10201',
        EMP_NAME: 'MGR ONE',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'mgr.one@company.example',
        REPORTING_MANAGERNO: '10301',
        REPORTING_MANAGER: 'HOD ONE',
        HOD_NO: '10301',
        HOD: 'HOD ONE'
      },
      {
        EMP_NO: '10202',
        EMP_NAME: 'MGR TWO',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'mgr.two@company.example',
        REPORTING_MANAGERNO: '10301',
        REPORTING_MANAGER: 'HOD ONE',
        HOD_NO: '10301',
        HOD: 'HOD ONE'
      },
      {
        EMP_NO: '10301',
        EMP_NAME: 'HOD ONE',
        EMP_GRADE: 'Z41',
        DESIGNATION: 'DEPUTY GENERAL MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: 'hod.one@company.example',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '10301',
        HOD: 'HOD ONE'
      },
      {
        EMP_NO: '10401',
        EMP_NAME: 'GPS TL SELECTED',
        EMP_GRADE: 'Z12',
        DESIGNATION: 'OFFICER',
        DEPARTMENT: '137',
        DEPARTMENTNAME: 'PC - GPS',
        MAILID: 'gps.tl@company.example',
        REPORTING_MANAGERNO: '10501',
        REPORTING_MANAGER: 'GPS DM SELECTED',
        HOD_NO: '10601',
        HOD: 'GPS HOD SELECTED'
      },
      {
        EMP_NO: '10402',
        EMP_NAME: 'GPS GL SELECTED',
        EMP_GRADE: 'Z21',
        DESIGNATION: 'SENIOR ENGINEER',
        DEPARTMENT: '137',
        DEPARTMENTNAME: 'PC - GPS',
        MAILID: 'gps.gl@company.example',
        REPORTING_MANAGERNO: '10501',
        REPORTING_MANAGER: 'GPS DM SELECTED',
        HOD_NO: '10601',
        HOD: 'GPS HOD SELECTED'
      },
      {
        EMP_NO: '10501',
        EMP_NAME: 'GPS DM SELECTED',
        EMP_GRADE: 'Z31',
        DESIGNATION: 'DEPUTY MANAGER',
        DEPARTMENT: '137',
        DEPARTMENTNAME: 'PC - GPS',
        MAILID: 'gps.dm@company.example',
        REPORTING_MANAGERNO: '10601',
        REPORTING_MANAGER: 'GPS HOD SELECTED',
        HOD_NO: '10601',
        HOD: 'GPS HOD SELECTED'
      },
      {
        EMP_NO: '10601',
        EMP_NAME: 'GPS HOD SELECTED',
        EMP_GRADE: 'Z41',
        DESIGNATION: 'DEPUTY GENERAL MANAGER',
        DEPARTMENT: '130',
        DEPARTMENTNAME: 'PC AND LOGISTICS',
        MAILID: 'gps.hod@company.example',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '10601',
        HOD: 'GPS HOD SELECTED'
      },
      {
        EMP_NO: '10999',
        EMP_NAME: 'NO EMAIL EMP',
        EMP_GRADE: 'Z32',
        DESIGNATION: 'MANAGER',
        DEPARTMENT: '099',
        DEPARTMENTNAME: 'INFORMATION SYSTEMS',
        MAILID: '',
        REPORTING_MANAGERNO: '',
        REPORTING_MANAGER: '',
        HOD_NO: '',
        HOD: ''
      }
    ];

    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      return new Response(
        JSON.stringify({ data: page === '1' ? apiEmployees : [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const directory = new ApiEmployeeDirectoryService(repo, {
      apiUrl: 'http://directory.example.invalid/api/employees?page=1',
      cacheTtlMs: 60_000,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    // Live mode SMTP (SMTP_TEST_MODE=false)
    const liveConfig = buildSmtpConfig({
      NODE_ENV: 'development',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_REQUIRE_TLS: 'true',
      SMTP_FROM_ADDRESS: 'dmr-sender@company.example',
      SMTP_AUTH_METHOD: 'login',
      SMTP_USER: 'dmr-sender@company.example',
      SMTP_PASS: 'smtp-app-pass-placeholder',
      SMTP_TEST_MODE: 'false',
      SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
    });
    const liveSmtp = new CompanyEmailNotificationService(repo, {
      config: liveConfig,
      transporter: { sendMail }
    });

    const integrations = createIntegrationRegistry(repo);
    integrations.directory = directory;
    integrations.notifications = liveSmtp;
    integrations.auth = new EmployeePasswordAuthService(repo, directory, liveSmtp);
    const app = createApp(repo, integrations);

    const reqToken = await activateAndGetToken(app, repo, '10101', 'LiveFlow#1');
    const mgr1Token = await activateAndGetToken(app, repo, '10201', 'LiveFlow#1');
    const mgr2Token = await activateAndGetToken(app, repo, '10202', 'LiveFlow#1');
    const hodToken = await activateAndGetToken(app, repo, '10301', 'LiveFlow#1');
    const tlToken = await activateAndGetToken(app, repo, '10401', 'LiveFlow#1');
    const glToken = await activateAndGetToken(app, repo, '10402', 'LiveFlow#1');
    const dmToken = await activateAndGetToken(app, repo, '10501', 'LiveFlow#1');
    const gpsHodToken = await activateAndGetToken(app, repo, '10601', 'LiveFlow#1');
    sendMail.mockClear();

    // 1. Failed submit (invalid missing Stage 1 approver / missing MAILID employee 10999) triggers ZERO emails
    const badSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-FAIL',
        purpose: 'Invalid approver test',
        changingPoint: 'Missing email',
        stageApprovers: { '1': '10999' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '1',
            proposedValue: '2'
          }
        ]
      });
    expect(badSubmit.status).toBe(502);
    expect(sendMail).not.toHaveBeenCalled();

    // 2. Valid submit selecting MGR ONE (10201) -> delivers ONLY to anita.rao (confirmation) and mgr.one (Stage 1)
    const submitRes = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'Common',
        line: 'Common',
        operation: 'OP-10',
        purpose: 'Live SMTP test',
        changingPoint: 'Spec change',
        stageApprovers: { '1': '10201' },
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SAMPLE PART',
            presentValue: '10 Nos',
            proposedValue: '20 Nos'
          }
        ]
      });
    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.request.id as string;

    const approvalRecipientsFor = (stageNameMarker?: string) =>
      sendMail.mock.calls
        .map((c) => c[0])
        .filter((m) =>
          stageNameMarker
            ? m.subject === 'DMR Approval Required' && m.text.includes(stageNameMarker)
            : m.subject === 'DMR Approval Required'
        );

    expect(approvalRecipientsFor('Hello MGR ONE,').map((m) => m.to)).toEqual([
      'mgr.one@company.example'
    ]);
    expect(sendMail.mock.calls.some((c) => c[0].to === 'mgr.two@company.example')).toBe(false);
    expect(sendMail.mock.calls.some((c) => c[0].to === AUTHORIZED_TEST_RECIPIENT)).toBe(false);
    expect(approvalRecipientsFor('Hello MGR ONE,')[0].text).toContain(
      `/login?redirect=${encodeURIComponent(`/requests/${reqId}`)}`
    );

    // 3. Unauthorized approver (MGR TWO 10202) -> 403 and sends zero emails; missing next approver -> 400 and sends zero emails
    const beforeDeniedCount = sendMail.mock.calls.length;
    const unauthApprove = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${mgr2Token}`)
      .send({ expectedStage: 1, nextApproverEmployeeCode: '10301' });
    expect(unauthApprove.status).toBe(403);
    expect(sendMail.mock.calls.length).toBe(beforeDeniedCount);

    const missingNext = await request(app)
      .post(`/api/requests/${reqId}/approve`)
      .set('Authorization', `Bearer ${mgr1Token}`)
      .send({ expectedStage: 1 });
    expect(missingNext.status).toBe(400);
    expect(sendMail.mock.calls.length).toBe(beforeDeniedCount);

    // 4. Advance Stages 1 -> 2 -> 3 -> 4 -> 5, notifying each assigned approver's actual MAILID
    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${mgr1Token}`)
          .send({ expectedStage: 1, nextApproverEmployeeCode: '10301' })
      ).status
    ).toBe(200);
    expect(approvalRecipientsFor('Hello HOD ONE,').map((m) => m.to)).toEqual([
      'hod.one@company.example'
    ]);

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${hodToken}`)
          .send({
            expectedStage: 2,
            nextGpsTlEmployeeCode: '10401',
            nextGpsGlEmployeeCode: '10402'
          })
      ).status
    ).toBe(200);
    expect(approvalRecipientsFor('Hello GPS TL SELECTED,').map((m) => m.to)).toEqual([
      'gps.tl@company.example'
    ]);
    expect(approvalRecipientsFor('Hello GPS GL SELECTED,').map((m) => m.to)).toEqual([
      'gps.gl@company.example'
    ]);

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${tlToken}`)
          .send({ expectedStage: 3 })
      ).status
    ).toBe(200);
    // GPS DM must NOT be notified after only TL approves
    expect(approvalRecipientsFor('Hello GPS DM SELECTED,')).toEqual([]);

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${glToken}`)
          .send({ expectedStage: 3, nextApproverEmployeeCode: '10501' })
      ).status
    ).toBe(200);
    expect(approvalRecipientsFor('Hello GPS DM SELECTED,').map((m) => m.to)).toEqual([
      'gps.dm@company.example'
    ]);

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${dmToken}`)
          .send({ expectedStage: 4, nextApproverEmployeeCode: '10601' })
      ).status
    ).toBe(200);
    expect(approvalRecipientsFor('Hello GPS HOD SELECTED,').map((m) => m.to)).toEqual([
      'gps.hod@company.example'
    ]);

    expect(
      (
        await request(app)
          .post(`/api/requests/${reqId}/approve`)
          .set('Authorization', `Bearer ${gpsHodToken}`)
          .send({ expectedStage: 5 })
      ).status
    ).toBe(200);
    const finalMail = sendMail.mock.calls.find((c) => c[0].subject === 'DMR Final Approved');
    expect(finalMail?.[0].to).toBe('anita.rao@company.example');
    expect(sendMail.mock.calls.some((c) => c[0].to === AUTHORIZED_TEST_RECIPIENT)).toBe(false);

    // 5. Missing/invalid intended recipient email fails safely even when SMTP_TEST_MODE=true
    const testSendMail = vi.fn(async (_opts: any) => ({ messageId: '<should-not-send>' }));
    const testSmtp = new CompanyEmailNotificationService(repo, {
      config: buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_REQUIRE_TLS: 'true',
        SMTP_FROM_ADDRESS: 'dmr-sender@company.example',
        SMTP_AUTH_METHOD: 'relay',
        SMTP_TEST_MODE: 'true',
        SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
      }),
      transporter: { sendMail: testSendMail }
    });
    const badTestLog = await testSmtp.send({
      requestId: 'req-bad-email',
      changeNo: 'Pending',
      stageNumber: 1,
      eventType: 'APPROVAL_REQUEST',
      recipientEmail: 'not-an-email',
      recipientName: 'Broken Approver',
      subject: 'DMR Approval Required',
      messageBody: 'Hello Broken Approver'
    });
    expect(badTestLog.status).toBe('FAILED');
    expect(badTestLog.messageBody).toContain('Missing or invalid intended recipient email address');
    expect(testSendMail).not.toHaveBeenCalled();
  });

  it('includes all Change Point Information rows (1 and 5 rows), dashes for blanks, escaped HTML, and original requestor signature across approval stages', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const sendMail = vi.fn(async (_opts: any) => ({ messageId: '<cp-table@office365>' }));
    const smtp = new CompanyEmailNotificationService(repo, {
      config: buildSmtpConfig({
        NODE_ENV: 'development',
        SMTP_HOST: 'smtp.office365.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_REQUIRE_TLS: 'true',
        SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
        SMTP_AUTH_METHOD: 'relay',
        SMTP_TEST_MODE: 'true',
        SMTP_TEST_RECIPIENT: AUTHORIZED_TEST_RECIPIENT
      }),
      transporter: { sendMail }
    });
    const integrations = createIntegrationRegistry(repo);
    integrations.notifications = smtp;
    const app = createApp(repo, integrations);

    const reqToken = await activateAndGetToken(app, repo, 'EMP1001', 'MultiRowPass1');
    const mgrToken = await activateAndGetToken(app, repo, 'EMP1002', 'MultiRowPass1');
    await activateAndGetToken(app, repo, 'EMP1003', 'MultiRowPass1');

    const requester = (await repo.getUserByEmployeeCode('EMP1001'))!;
    const stage1Approver = (await repo.getUserByEmployeeCode('EMP1002'))!;
    const stage2Approver = (await repo.getUserByEmployeeCode('EMP1003'))!;
    sendMail.mockClear();

    // 1. Submit request with 5 Change Point Information rows (including empty remarks and HTML payload)
    const fiveItems = [
      {
        gpsPartNumber: 'MOCK-GPS-001',
        itemDescriptionSpec: 'BRACKET ASSY & PIN <script>alert("xss")</script>',
        presentValue: '10 Nos',
        proposedValue: '20 Nos',
        remarks: 'Very long remarks verifying line wrapping and <img src=x onerror=alert(1)> safety'
      },
      {
        gpsPartNumber: 'MOCK-GPS-002',
        itemDescriptionSpec: 'WASHER SPRING',
        presentValue: '5 Nos',
        proposedValue: '15 Nos',
        remarks: ''
      },
      {
        gpsPartNumber: 'MOCK-GPS-003',
        itemDescriptionSpec: 'BOLT HEX M8X25',
        presentValue: '4 Nos',
        proposedValue: '8 Nos',
        remarks: 'Line stop prevention'
      },
      {
        gpsPartNumber: 'MOCK-GPS-004',
        itemDescriptionSpec: 'COLLAR GUIDE BUSH',
        presentValue: '2 Nos',
        proposedValue: '4 Nos'
      },
      {
        gpsPartNumber: 'MOCK-GPS-005',
        itemDescriptionSpec: 'GASKET SILICONE SEAL',
        presentValue: '1 No',
        proposedValue: '3 Nos',
        remarks: 'Row 5 final item'
      }
    ];

    const multiSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-20',
        purpose: 'Multi-row email verification',
        changingPoint: 'Standard stock revision',
        items: fiveItems
      });
    expect(multiSubmit.status).toBe(201);
    const multiId = multiSubmit.body.request.id as string;

    // Approve Stage 1 so Stage 2 notification is sent too
    const multiApproveS1 = await request(app)
      .post(`/api/requests/${multiId}/approve`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ expectedStage: 1, comments: 'Approved S1' });
    expect(multiApproveS1.status).toBe(200);

    const stage1Mail = sendMail.mock.calls
      .map((c) => c[0])
      .find(
        (m) =>
          m.subject === '[SMTP TEST] DMR Approval Required' &&
          m.text.includes(`Hello ${stage1Approver.displayName},`) &&
          m.text.includes(encodeURIComponent(`/requests/${multiId}`))
      )!;
    expect(stage1Mail).toBeDefined();

    // Signature shows requester full name, never generic IS DIGITALISATION or recipient name
    expect(stage1Mail.text).toContain(`Thank you,\n${requester.displayName}`);
    expect(stage1Mail.text).not.toContain('IS DIGITALISATION');
    expect(stage1Mail.html).toContain(`Thank you,<br />${requester.displayName}`);
    expect(stage1Mail.html).not.toContain(`Thank you,<br />${stage1Approver.displayName}`);

    // Section heading and exact 6 table headers (full width preserved, compact heading height)
    const headingCount = (stage1Mail.html.match(/Change Point Information/g) ?? []).length;
    expect(headingCount).toBe(1);
    expect(stage1Mail.html).not.toContain('2. Change Point Information');
    expect(stage1Mail.html).toContain('width="100%"');
    expect(stage1Mail.html).toContain('line-height:16px;mso-line-height-rule:exactly');
    expect(stage1Mail.html).toContain('height:26px;v-text-anchor:middle;width:104px;');
    expect(stage1Mail.html).toContain('DMR Sheet</a>');
    expect(stage1Mail.html).toContain('>Sl. No.<');
    expect(stage1Mail.html).toContain('>GPS Part Number<');
    expect(stage1Mail.html).toContain('>Item Description &amp; Specification<');
    expect(stage1Mail.html).toContain('>Present<');
    expect(stage1Mail.html).toContain('>Proposed<');
    expect(stage1Mail.html).toContain('>Remarks<');

    // All 5 rows rendered, empty remarks replaced with '-', and dangerous HTML escaped
    for (const partNo of [
      'MOCK-GPS-001',
      'MOCK-GPS-002',
      'MOCK-GPS-003',
      'MOCK-GPS-004',
      'MOCK-GPS-005'
    ]) {
      expect(stage1Mail.text).toContain(partNo);
      expect(stage1Mail.html).toContain(partNo);
    }
    expect(stage1Mail.html).toContain('Row 5 final item');
    expect(stage1Mail.html).toContain('>-<');
    expect(stage1Mail.html).toContain(
      'BRACKET ASSY &amp; PIN &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
    expect(stage1Mail.html).toContain(
      '&lt;img src=x onerror=alert(1)&gt;'
    );
    expect(stage1Mail.html).not.toContain('<script>');
    expect(stage1Mail.html).not.toContain('<img ');

    // Count tbody <tr> rows inside the Change Point table
    const tbodyMatch = /<tbody>([\s\S]*?)<\/tbody>/.exec(stage1Mail.html);
    expect(tbodyMatch).not.toBeNull();
    const renderedRows = tbodyMatch![1].match(/<tr\b/g) ?? [];
    expect(renderedRows).toHaveLength(5);

    // Stage 2 approval email STILL signs with original requestor's name (NOT Stage 1 approver & NOT Stage 2 recipient)
    const stage2Mail = sendMail.mock.calls
      .map((c) => c[0])
      .find(
        (m) =>
          m.subject === '[SMTP TEST] DMR Approval Required' &&
          m.text.includes(`Hello ${stage2Approver.displayName},`) &&
          m.text.includes(encodeURIComponent(`/requests/${multiId}`))
      )!;
    expect(stage2Mail).toBeDefined();
    expect(stage2Mail.text).toContain(`Thank you,\n${requester.displayName}`);
    expect(stage2Mail.text).not.toContain(`Thank you,\n${stage1Approver.displayName}`);
    expect(stage2Mail.text).not.toContain(`Thank you,\n${stage2Approver.displayName}`);
    expect(stage2Mail.html).toContain('MOCK-GPS-005');

    // 2. Single-row request renders exactly 1 row dynamically
    sendMail.mockClear();
    const singleSubmit = await request(app)
      .post('/api/requests/submit')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({
        requestType: 'Change',
        locationDivision: 'GD',
        line: 'Head',
        operation: 'OP-30',
        purpose: 'Single-row email verification',
        changingPoint: 'Spec revision',
        items: [
          {
            gpsPartNumber: 'MOCK-GPS-001',
            itemDescriptionSpec: 'SINGLE ITEM SPEC',
            presentValue: '1 No',
            proposedValue: '2 Nos',
            remarks: 'Single row note'
          }
        ]
      });
    expect(singleSubmit.status).toBe(201);
    const singleId = singleSubmit.body.request.id as string;
    const singleMail = sendMail.mock.calls
      .map((c) => c[0])
      .find(
        (m) =>
          m.subject === '[SMTP TEST] DMR Approval Required' &&
          m.text.includes(encodeURIComponent(`/requests/${singleId}`))
      )!;
    expect(singleMail).toBeDefined();
    const singleTbody = /<tbody>([\s\S]*?)<\/tbody>/.exec(singleMail.html);
    expect(singleTbody).not.toBeNull();
    expect(singleTbody![1].match(/<tr\b/g) ?? []).toHaveLength(1);
    expect(singleMail.html).toContain('SINGLE ITEM SPEC');
    expect(singleMail.text).toContain(`Thank you,\n${requester.displayName}`);
  });
});
