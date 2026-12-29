import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { getRequiredDevTempPassword, parseEnv } from '../src/config/env';
import { LocalDevRepository } from '../src/repositories/localDevRepository';

describe('Mock Employee Authentication, Activation, Password Reset & Session Security', () => {
  it('stores hashed passwords only and enforces first-time activation on initial login', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    // Verify stored credential is scrypt-hashed and not plain text
    const devTempPassword = getRequiredDevTempPassword();
    const credBefore = await repo.getAuthCredentialByEmployeeCode('EMP1001');
    expect(credBefore).toBeDefined();
    expect(credBefore?.passwordHash.startsWith('scrypt$')).toBe(true);
    expect(credBefore?.passwordHash).not.toContain(devTempPassword);
    expect(credBefore?.isActivated).toBe(false);

    // Invalid credentials fail with 401
    const badLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1001',
      password: 'WrongPassword123'
    });
    expect(badLogin.status).toBe(401);

    // First-time login with dev temporary password returns ACTIVATION_REQUIRED (no full session)
    const firstLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1001',
      password: devTempPassword
    });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.status).toBe('ACTIVATION_REQUIRED');
    expect(firstLogin.body.activationToken).toBeTruthy();
    expect(firstLogin.body.passwordHash).toBeUndefined();

    // Activation token cannot access protected APIs before completing activation
    const blockedAccess = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${firstLogin.body.activationToken}`);
    expect(blockedAccess.status).toBe(401);

    // Reusing temporary password as individual password is rejected
    const sameTempRes = await request(app).post('/api/auth/activate').send({
      activationToken: firstLogin.body.activationToken,
      newPassword: devTempPassword,
      confirmPassword: devTempPassword
    });
    expect(sameTempRes.status).toBe(400);

    // Complete first-time activation with individual password
    const activateRes = await request(app).post('/api/auth/activate').send({
      activationToken: firstLogin.body.activationToken,
      newPassword: 'MySecretPass2026',
      confirmPassword: 'MySecretPass2026'
    });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe('AUTHENTICATED');
    expect(activateRes.body.token).toBeTruthy();
    expect(activateRes.body.user.employeeCode).toBe('EMP1001');
    expect(activateRes.body.user.passwordHash).toBeUndefined();

    // Subsequent login with temporary password fails once activated
    const oldTempAfter = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1001',
      password: devTempPassword
    });
    expect(oldTempAfter.status).toBe(401);

    // Subsequent login with individual password succeeds
    const normalLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1001',
      password: 'MySecretPass2026'
    });
    expect(normalLogin.status).toBe(200);
    expect(normalLogin.body.status).toBe('AUTHENTICATED');
    const sessionToken = normalLogin.body.token;

    // Authenticated session works, then logout revokes it
    const meOk = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${sessionToken}`);
    expect(meOk.status).toBe(200);
    expect(meOk.body.user.employeeCode).toBe('EMP1001');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${sessionToken}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${sessionToken}`);
    expect(meAfterLogout.status).toBe(401);
  });

  it('supports Forgot Password and Reset Password via dev email preview and revokes old sessions', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    // Activate EMP1002 directly via temporary password
    const actRes = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP1002',
      temporaryPassword: getRequiredDevTempPassword(),
      newPassword: 'InitialMgrPass1',
      confirmPassword: 'InitialMgrPass1'
    });
    expect(actRes.status).toBe(200);
    const oldToken = actRes.body.token;

    // Request password reset — response must NOT expose any reset token
    const forgotRes = await request(app).post('/api/auth/forgot-password').send({
      employeeId: 'EMP1002'
    });
    expect(forgotRes.status).toBe(200);
    expect(JSON.stringify(forgotRes.body)).not.toMatch(/[0-9A-F]{8}/);

    // Read mock verification code from local notification preview log
    const resetLogs = await repo.listNotifications({ eventType: 'PASSWORD_RESET' });
    expect(resetLogs.length).toBeGreaterThanOrEqual(1);
    const match = resetLogs[0].messageBody.match(/verification code ([A-Z0-9]{8})/);
    expect(match).not.toBeNull();
    const verificationCode = match![1];

    // Reset password using verification code
    const resetRes = await request(app).post('/api/auth/reset-password').send({
      employeeId: 'EMP1002',
      verificationCode,
      newPassword: 'UpdatedMgrPass2',
      confirmPassword: 'UpdatedMgrPass2'
    });
    expect(resetRes.status).toBe(200);

    // Old session is revoked after password reset
    const oldSessionCheck = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${oldToken}`);
    expect(oldSessionCheck.status).toBe(401);

    // Old password fails, new password succeeds
    const oldPassLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1002',
      password: 'InitialMgrPass1'
    });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1002',
      password: 'UpdatedMgrPass2'
    });
    expect(newPassLogin.status).toBe(200);
    expect(newPassLogin.body.status).toBe('AUTHENTICATED');
  });

  it('ignores client-supplied employee IDs or role headers without a valid backend session', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    const spoofAttempt = await request(app)
      .get('/api/requests')
      .set('x-dev-user-id', 'user-admin-dev')
      .set('x-employee-id', 'EMP9001');
    expect(spoofAttempt.status).toBe(401);
  });

  it('requires explicit DEV_TEMP_PASSWORD in mock-dev mode, but not in sso-oidc mode', () => {
    expect(() =>
      parseEnv({
        AUTH_MODE: 'mock-dev'
      })
    ).toThrow(/DEV_TEMP_PASSWORD/);

    expect(() =>
      parseEnv({
        AUTH_MODE: 'mock-dev',
        DEV_TEMP_PASSWORD: '   '
      })
    ).toThrow(/DEV_TEMP_PASSWORD/);

    const mockParsed = parseEnv({
      AUTH_MODE: 'mock-dev',
      DEV_TEMP_PASSWORD: 'LocalTempPass#1'
    });
    expect(getRequiredDevTempPassword(mockParsed)).toBe('LocalTempPass#1');

    const ssoParsed = parseEnv({
      NODE_ENV: 'production',
      AUTH_MODE: 'sso-oidc'
    });
    expect(ssoParsed.AUTH_MODE).toBe('sso-oidc');
    expect(() => getRequiredDevTempPassword(ssoParsed)).toThrow(/DEV_TEMP_PASSWORD/);
  });

  it('removes /api/auth/dev-reset-previews and keeps global notification logs restricted to authenticated ADMIN', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo);

    await request(app).post('/api/auth/forgot-password').send({ employeeId: 'EMP9001' });

    const removedEndpointUnauth = await request(app).get('/api/auth/dev-reset-previews');
    expect(removedEndpointUnauth.status).toBe(404);

    const reqActivate = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP1001',
      temporaryPassword: getRequiredDevTempPassword(),
      newPassword: 'RequesterPass1',
      confirmPassword: 'RequesterPass1'
    });
    expect(reqActivate.status).toBe(200);

    const nonAdminNotif = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${reqActivate.body.token}`);
    expect(nonAdminNotif.status).toBe(403);
    expect(nonAdminNotif.body.code).toBe('ADMIN_REQUIRED');

    const adminActivate = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP9001',
      temporaryPassword: getRequiredDevTempPassword(),
      newPassword: 'AdminSecurePass1',
      confirmPassword: 'AdminSecurePass1'
    });
    expect(adminActivate.status).toBe(200);

    const removedEndpointAdmin = await request(app)
      .get('/api/auth/dev-reset-previews')
      .set('Authorization', `Bearer ${adminActivate.body.token}`);
    expect(removedEndpointAdmin.status).toBe(404);
  });
});
