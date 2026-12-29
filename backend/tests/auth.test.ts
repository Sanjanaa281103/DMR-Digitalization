import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { parseEnv } from '../src/config/env';
import { createIntegrationRegistry } from '../src/integrations/registry';
import { LocalDevRepository } from '../src/repositories/localDevRepository';
import { PrismaRepository } from '../src/repositories/prismaRepository';
import { sha256Hex, UNACTIVATED_PASSWORD_HASH } from '../src/utils/passwordHash';

async function getLatestCodeFromNotifications(
  repo: LocalDevRepository,
  eventType: 'ACCOUNT_ACTIVATION' | 'PASSWORD_RESET',
  employeeId: string
): Promise<string> {
  const logs = await repo.listNotifications({ eventType });
  const target =
    logs.find((n) => n.messageBody.includes(`Employee ID: ${employeeId}`)) ?? logs[0];
  expect(target).toBeDefined();
  expect(target.subject).not.toContain('[DEV PREVIEW]');
  expect(target.messageBody).not.toContain('DEV PREVIEW');
  const pattern =
    eventType === 'ACCOUNT_ACTIVATION'
      ? /Activation Code:\s*([A-Z0-9]{8})/
      : /Verification Code:\s*([A-Z0-9]{8})/;
  const match = target.messageBody.match(pattern);
  expect(match).not.toBeNull();
  return match![1];
}

describe('Production Employee ID + Password Auth, Self-Service SMTP Activation, Lockout & Rate Limiting', () => {
  it('initializes unactivated credentials without any shared temp password and enforces self-service email activation', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    // 1. Seeded account starts unactivated with unusable credential hash (no shared temp password)
    const credBefore = await repo.getAuthCredentialByEmployeeCode('EMP1001');
    expect(credBefore).toBeDefined();
    expect(credBefore?.isActivated).toBe(false);
    expect(credBefore?.passwordHash).toBe(UNACTIVATED_PASSWORD_HASH);

    // 2. Unactivated or unknown login fails uniformly with 401 INVALID_CREDENTIALS (enumeration-safe)
    const unactivatedLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1001',
      password: 'AnyPassword123'
    });
    const unknownLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'NONEXISTENT_999',
      password: 'AnyPassword123'
    });
    expect(unactivatedLogin.status).toBe(401);
    expect(unknownLogin.status).toBe(401);
    expect(unactivatedLogin.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknownLogin.body.code).toBe('INVALID_CREDENTIALS');
    expect(unactivatedLogin.body.message).toBe(unknownLogin.body.message);

    // 3. Activation request returns identical enumeration-safe response for real and unknown IDs
    const actReqKnown = await request(app).post('/api/auth/activate/request').send({
      employeeId: 'EMP1001'
    });
    const actReqUnknown = await request(app).post('/api/auth/activate/request').send({
      employeeId: 'NONEXISTENT_999'
    });
    expect(actReqKnown.status).toBe(200);
    expect(actReqUnknown.status).toBe(200);
    expect(actReqKnown.body.message).toBe(actReqUnknown.body.message);
    expect(JSON.stringify(actReqKnown.body)).not.toMatch(/[0-9A-F]{8}/);

    // 4. Token stored is SHA-256 hash only with 15-minute expiry and 0 failed attempts
    const code = await getLatestCodeFromNotifications(repo, 'ACCOUNT_ACTIVATION', 'EMP1001');
    const storedToken = await repo.findLatestActiveVerificationToken('user-req-assy', 'ACTIVATION');
    expect(storedToken).not.toBeNull();
    expect(storedToken?.tokenHash).toBe(sha256Hex(code));
    expect(storedToken?.tokenHash).not.toBe(code);
    expect(storedToken?.failedAttempts).toBe(0);
    const ttlMs =
      new Date(storedToken!.expiresAt).getTime() - new Date(storedToken!.createdAt).getTime();
    expect(ttlMs).toBe(15 * 60 * 1000);

    // 5. Complete activation -> sets scrypt hash, creates full session
    const activateRes = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP1001',
      verificationCode: code,
      newPassword: 'MySecretPass2026',
      confirmPassword: 'MySecretPass2026'
    });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe('AUTHENTICATED');
    expect(activateRes.body.authMode).toBe('password');
    expect(activateRes.body.token).toBeTruthy();
    expect(activateRes.body.user.employeeCode).toBe('EMP1001');
    expect(activateRes.body.user.passwordHash).toBeUndefined();

    const credAfter = await repo.getAuthCredentialByEmployeeCode('EMP1001');
    expect(credAfter?.isActivated).toBe(true);
    expect(credAfter?.passwordHash.startsWith('scrypt$')).toBe(true);

    // 6. Re-requesting activation on already-activated account stays enumeration-safe and sends no code
    const beforeCount = (await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' })).length;
    const reReq = await request(app).post('/api/auth/activate/request').send({
      employeeId: 'EMP1001'
    });
    expect(reReq.status).toBe(200);
    expect(reReq.body.message).toBe(actReqUnknown.body.message);
    expect((await repo.listNotifications({ eventType: 'ACCOUNT_ACTIVATION' })).length).toBe(
      beforeCount
    );

    // 7. Login & logout revoke session cleanly
    const loginOk = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1001',
      password: 'MySecretPass2026'
    });
    expect(loginOk.status).toBe(200);
    expect(loginOk.body.status).toBe('AUTHENTICATED');

    const meOk = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginOk.body.token}`);
    expect(meOk.status).toBe(200);
    expect(meOk.body.user.employeeCode).toBe('EMP1001');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${loginOk.body.token}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginOk.body.token}`);
    expect(meAfterLogout.status).toBe(401);
  });

  it('invalidates verification codes after 5 consecutive incorrect attempts across reloads (activation & password reset)', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-lockout-'));
    const storePath = path.join(tempDir, 'store.json');

    try {
      const repo1 = new LocalDevRepository({ persistPath: storePath });
      const app1 = createApp(repo1, createIntegrationRegistry(repo1));

      // A) Activation 5-attempt lockout
      await request(app1).post('/api/auth/activate/request').send({ employeeId: 'EMP1001' });
      const validActCode = await getLatestCodeFromNotifications(
        repo1,
        'ACCOUNT_ACTIVATION',
        'EMP1001'
      );

      for (let attempt = 1; attempt <= 4; attempt++) {
        const wrong = await request(app1).post('/api/auth/activate').send({
          employeeId: 'EMP1001',
          verificationCode: '00000000',
          newPassword: 'ValidPass2026',
          confirmPassword: 'ValidPass2026'
        });
        expect(wrong.status).toBe(400);
      }

      // Reload repository (simulating backend restart) — attempt count must persist!
      const repo2 = new LocalDevRepository({ persistPath: storePath });
      const app2 = createApp(repo2, createIntegrationRegistry(repo2));
      const tokenMid = await repo2.findLatestActiveVerificationToken('user-req-assy', 'ACTIVATION');
      expect(tokenMid?.failedAttempts).toBe(4);

      // 5th consecutive incorrect attempt invalidates the activation code permanently
      const fifthWrong = await request(app2).post('/api/auth/activate').send({
        employeeId: 'EMP1001',
        verificationCode: 'FFFFFFFF',
        newPassword: 'ValidPass2026',
        confirmPassword: 'ValidPass2026'
      });
      expect(fifthWrong.status).toBe(400);
      expect(fifthWrong.body.error).toMatch(/invalidated after too many failed attempts/i);
      expect(await repo2.findLatestActiveVerificationToken('user-req-assy', 'ACTIVATION')).toBeNull();

      // Even the previously valid code is now permanently rejected
      const tryRealAfterLock = await request(app2).post('/api/auth/activate').send({
        employeeId: 'EMP1001',
        verificationCode: validActCode,
        newPassword: 'ValidPass2026',
        confirmPassword: 'ValidPass2026'
      });
      expect(tryRealAfterLock.status).toBe(400);

      // User can request a fresh activation code and complete activation
      await request(app2).post('/api/auth/activate/request').send({ employeeId: 'EMP1001' });
      const freshActCode = await getLatestCodeFromNotifications(
        repo2,
        'ACCOUNT_ACTIVATION',
        'EMP1001'
      );
      expect(freshActCode).not.toBe(validActCode);
      const activateOk = await request(app2).post('/api/auth/activate').send({
        employeeId: 'EMP1001',
        verificationCode: freshActCode,
        newPassword: 'ValidPass2026',
        confirmPassword: 'ValidPass2026'
      });
      expect(activateOk.status).toBe(200);

      // B) Password Reset 5-attempt lockout & session revocation
      await request(app2).post('/api/auth/forgot-password').send({ employeeId: 'EMP1001' });
      const validResetCode = await getLatestCodeFromNotifications(
        repo2,
        'PASSWORD_RESET',
        'EMP1001'
      );
      for (let attempt = 1; attempt <= 5; attempt++) {
        const res = await request(app2).post('/api/auth/reset-password').send({
          employeeId: 'EMP1001',
          verificationCode: 'BADCODE1',
          newPassword: 'NextPass2026',
          confirmPassword: 'NextPass2026'
        });
        expect(res.status).toBe(400);
      }

      // Previously valid reset code is rejected after lockout
      const lockedReset = await request(app2).post('/api/auth/reset-password').send({
        employeeId: 'EMP1001',
        verificationCode: validResetCode,
        newPassword: 'NextPass2026',
        confirmPassword: 'NextPass2026'
      });
      expect(lockedReset.status).toBe(400);

      // Fresh reset code succeeds and revokes old session
      await request(app2).post('/api/auth/forgot-password').send({ employeeId: 'EMP1001' });
      const freshResetCode = await getLatestCodeFromNotifications(
        repo2,
        'PASSWORD_RESET',
        'EMP1001'
      );
      const resetOk = await request(app2).post('/api/auth/reset-password').send({
        employeeId: 'EMP1001',
        verificationCode: freshResetCode,
        newPassword: 'NextPass2026',
        confirmPassword: 'NextPass2026'
      });
      expect(resetOk.status).toBe(200);

      const oldSessionMe = await request(app2)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${activateOk.body.token}`);
      expect(oldSessionMe.status).toBe(401);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects expired and single-use replayed verification codes (including concurrent submissions)', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    // 1. Expired activation token rejected
    const expiredActCode = 'DEAD1234';
    await repo.createPasswordResetToken({
      id: 'expired-act',
      userId: 'user-req-assy',
      employeeCode: 'EMP1001',
      purpose: 'ACTIVATION',
      tokenHash: sha256Hex(expiredActCode),
      failedAttempts: 0,
      expiresAt: new Date(Date.now() - 5_000).toISOString(),
      usedAt: null,
      createdAt: new Date(Date.now() - 20 * 60_000).toISOString()
    });
    const expActRes = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP1001',
      verificationCode: expiredActCode,
      newPassword: 'ValidPass2026',
      confirmPassword: 'ValidPass2026'
    });
    expect(expActRes.status).toBe(400);

    // 2. Concurrent activation with same single-use code succeeds ONLY once
    await request(app).post('/api/auth/activate/request').send({ employeeId: 'EMP1001' });
    const actCode = await getLatestCodeFromNotifications(repo, 'ACCOUNT_ACTIVATION', 'EMP1001');
    const [actA, actB] = await Promise.all([
      request(app).post('/api/auth/activate').send({
        employeeId: 'EMP1001',
        verificationCode: actCode,
        newPassword: 'ConcurrentPass1',
        confirmPassword: 'ConcurrentPass1'
      }),
      request(app).post('/api/auth/activate').send({
        employeeId: 'EMP1001',
        verificationCode: actCode,
        newPassword: 'ConcurrentPass2',
        confirmPassword: 'ConcurrentPass2'
      })
    ]);
    const actStatuses = [actA.status, actB.status].sort();
    expect(actStatuses).toEqual([200, 400]);

    // 3. Replaying used activation code fails
    const replayAct = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP1001',
      verificationCode: actCode,
      newPassword: 'ReplayPass123',
      confirmPassword: 'ReplayPass123'
    });
    expect(replayAct.status).toBe(400);

    // 4. Expired reset token rejected & concurrent reset succeeds ONLY once
    const expiredResetCode = 'BEEF5678';
    await repo.createPasswordResetToken({
      id: 'expired-rst',
      userId: 'user-req-assy',
      employeeCode: 'EMP1001',
      purpose: 'RESET',
      tokenHash: sha256Hex(expiredResetCode),
      failedAttempts: 0,
      expiresAt: new Date(Date.now() - 5_000).toISOString(),
      usedAt: null,
      createdAt: new Date(Date.now() - 20 * 60_000).toISOString()
    });
    const expRstRes = await request(app).post('/api/auth/reset-password').send({
      employeeId: 'EMP1001',
      verificationCode: expiredResetCode,
      newPassword: 'ResetPass2026',
      confirmPassword: 'ResetPass2026'
    });
    expect(expRstRes.status).toBe(400);

    await request(app).post('/api/auth/forgot-password').send({ employeeId: 'EMP1001' });
    const resetCode = await getLatestCodeFromNotifications(repo, 'PASSWORD_RESET', 'EMP1001');
    const [rstA, rstB] = await Promise.all([
      request(app).post('/api/auth/reset-password').send({
        employeeId: 'EMP1001',
        verificationCode: resetCode,
        newPassword: 'NewConcurrent1',
        confirmPassword: 'NewConcurrent1'
      }),
      request(app).post('/api/auth/reset-password').send({
        employeeId: 'EMP1001',
        verificationCode: resetCode,
        newPassword: 'NewConcurrent2',
        confirmPassword: 'NewConcurrent2'
      })
    ]);
    expect([rstA.status, rstB.status].sort()).toEqual([200, 400]);

    const replayReset = await request(app).post('/api/auth/reset-password').send({
      employeeId: 'EMP1001',
      verificationCode: resetCode,
      newPassword: 'ReplayReset1',
      confirmPassword: 'ReplayReset1'
    });
    expect(replayReset.status).toBe(400);
  });

  it('enforces password complexity and 128-character maximum length across activation, reset, and login', async () => {
    const repo = new LocalDevRepository({ persistPath: null });
    const app = createApp(repo, createIntegrationRegistry(repo));

    await request(app).post('/api/auth/activate/request').send({ employeeId: 'EMP1002' });
    const code = await getLatestCodeFromNotifications(repo, 'ACCOUNT_ACTIVATION', 'EMP1002');

    // Too long (129 chars), too short, missing number, mismatch -> rejected with 400
    const tooLong = `A1${'x'.repeat(127)}`; // 129 chars
    expect(tooLong.length).toBe(129);
    for (const [newPassword, confirmPassword] of [
      ['Short1', 'Short1'],
      ['LettersOnlyPass', 'LettersOnlyPass'],
      ['123456789', '123456789'],
      [tooLong, tooLong],
      ['ValidPass1', 'DifferentPass1']
    ]) {
      const res = await request(app).post('/api/auth/activate').send({
        employeeId: 'EMP1002',
        verificationCode: code,
        newPassword,
        confirmPassword
      });
      expect(res.status).toBe(400);
    }

    // Password length 128 chars is accepted cleanly on activation
    const exactMax = `A1${'x'.repeat(126)}`;
    expect(exactMax.length).toBe(128);
    const maxOk = await request(app).post('/api/auth/activate').send({
      employeeId: 'EMP1002',
      verificationCode: code,
      newPassword: exactMax,
      confirmPassword: exactMax
    });
    expect(maxOk.status).toBe(200);

    // Over-128 char password at login fails cleanly with 401 without expensive hashing
    const overMaxLogin = await request(app).post('/api/auth/login').send({
      employeeId: 'EMP1002',
      password: tooLong
    });
    expect(overMaxLogin.status).toBe(401);

    // Over-128 char password rejected on reset-password as well
    await request(app).post('/api/auth/forgot-password').send({ employeeId: 'EMP1002' });
    const resetCode = await getLatestCodeFromNotifications(repo, 'PASSWORD_RESET', 'EMP1002');
    const resetTooLong = await request(app).post('/api/auth/reset-password').send({
      employeeId: 'EMP1002',
      verificationCode: resetCode,
      newPassword: tooLong,
      confirmPassword: tooLong
    });
    expect(resetTooLong.status).toBe(400);
    expect(resetTooLong.body.error).toMatch(/128/);
  });

  it('enforces DB-persisted rate limiting across restarts/instances on all public auth endpoints', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dmr-ratelimit-'));
    const storePath = path.join(tempDir, 'store.json');

    try {
      const rateLimitConfig = {
        login: { ipMax: 20, accountMax: 2, windowMs: 60_000 },
        activateRequest: { ipMax: 20, accountMax: 2, windowMs: 60_000 },
        activateConfirm: { ipMax: 20, accountMax: 2, windowMs: 60_000 },
        forgotPassword: { ipMax: 20, accountMax: 2, windowMs: 60_000 },
        resetPassword: { ipMax: 20, accountMax: 2, windowMs: 60_000 }
      };

      const repo1 = new LocalDevRepository({ persistPath: storePath });
      const app1 = createApp(repo1, createIntegrationRegistry(repo1), { authRateLimit: rateLimitConfig });

      // 1. /api/auth/login rate limit -> 3rd attempt after reload returns 429 + Retry-After
      expect(
        (await request(app1).post('/api/auth/login').send({ employeeId: 'EMP1001', password: 'Wrong1' }))
          .status
      ).toBe(401);
      expect(
        (await request(app1).post('/api/auth/login').send({ employeeId: 'EMP1001', password: 'Wrong2' }))
          .status
      ).toBe(401);

      // Simulate restart / separate backend instance reading persisted rate-limit counters
      const repo2 = new LocalDevRepository({ persistPath: storePath });
      const app2 = createApp(repo2, createIntegrationRegistry(repo2), { authRateLimit: rateLimitConfig });

      const login429 = await request(app2)
        .post('/api/auth/login')
        .send({ employeeId: 'EMP1001', password: 'Wrong3' });
      expect(login429.status).toBe(429);
      expect(login429.body.code).toBe('RATE_LIMITED');
      expect(Number(login429.headers['retry-after'])).toBeGreaterThanOrEqual(1);

      // Different Employee ID is not blocked by EMP1001's per-account limit
      const otherLogin = await request(app2)
        .post('/api/auth/login')
        .send({ employeeId: 'EMP2001', password: 'Wrong1' });
      expect(otherLogin.status).toBe(401);

      // 2. /api/auth/activate/request, /api/auth/activate, /api/auth/forgot-password, /api/auth/reset-password
      for (const [endpoint, body] of [
        ['/api/auth/activate/request', { employeeId: 'EMP1001' }],
        [
          '/api/auth/activate',
          {
            employeeId: 'EMP1001',
            verificationCode: 'AAAAAAAA',
            newPassword: 'ValidPass1',
            confirmPassword: 'ValidPass1'
          }
        ],
        ['/api/auth/forgot-password', { employeeId: 'EMP1001' }],
        [
          '/api/auth/reset-password',
          {
            employeeId: 'EMP1001',
            verificationCode: 'BBBBBBBB',
            newPassword: 'ValidPass1',
            confirmPassword: 'ValidPass1'
          }
        ]
      ] as const) {
        const r1 = await request(app2).post(endpoint).send(body);
        const r2 = await request(app2).post(endpoint).send(body);
        expect(r1.status).not.toBe(429);
        expect(r2.status).not.toBe(429);
        const reloadedRepo = new LocalDevRepository({ persistPath: storePath });
        const reloadedApp = createApp(reloadedRepo, createIntegrationRegistry(reloadedRepo), {
          authRateLimit: rateLimitConfig
        });
        const r3 = await request(reloadedApp).post(endpoint).send(body);
        expect(r3.status).toBe(429);
        expect(r3.body.code).toBe('RATE_LIMITED');
        expect(Number(r3.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('enforces production configuration guards, blocks mock adapters in production, and prevents header spoofing', async () => {
    // 1. parseEnv defaults to AUTH_MODE=password cleanly without DEV_TEMP_PASSWORD
    const prodParsed = parseEnv({
      NODE_ENV: 'production',
      DATA_STORE: 'prisma',
      AUTH_MODE: 'password',
      DIRECTORY_ADAPTER: 'api',
      DIRECTORY_API_URL: 'https://dir.company.example/employees',
      PART_MASTER_ADAPTER: 'api',
      PART_MASTER_API_URL: 'https://parts.company.example/parts',
      PART_MASTER_API_KEY: 'test-part-api-key-placeholder',
      NOTIFICATION_ADAPTER: 'smtp',
      SMTP_HOST: 'smtp.office365.com',
      SMTP_PORT: '587',
      SMTP_FROM_ADDRESS: 'dmr-noreply@company.example',
      SMTP_AUTH_METHOD: 'relay',
      SMTP_TEST_MODE: 'false'
    });
    expect(prodParsed.AUTH_MODE).toBe('password');
    expect(prodParsed.SMTP_VERIFICATION_CODE_TTL_MINUTES).toBe(15);

    const localRepo = new LocalDevRepository({ persistPath: null });
    const fakePrismaRepo = new PrismaRepository({} as any);

    // 2. Production blocks local-json repository and every mock adapter
    expect(() => createIntegrationRegistry(localRepo, prodParsed)).toThrow(
      /Mock local-json data store cannot be used in production/
    );
    expect(() =>
      createIntegrationRegistry(fakePrismaRepo, { ...prodParsed, DIRECTORY_ADAPTER: 'mock' })
    ).toThrow(/DIRECTORY_ADAPTER="mock" cannot be used in production/);
    expect(() =>
      createIntegrationRegistry(fakePrismaRepo, { ...prodParsed, PART_MASTER_ADAPTER: 'mock' })
    ).toThrow(/PART_MASTER_ADAPTER="mock" cannot be used in production/);
    expect(() =>
      createIntegrationRegistry(fakePrismaRepo, { ...prodParsed, NOTIFICATION_ADAPTER: 'mock' })
    ).toThrow(/NOTIFICATION_ADAPTER="mock" cannot be used in production/);
    expect(() =>
      createIntegrationRegistry(fakePrismaRepo, {
        ...prodParsed,
        SMTP_TEST_MODE: 'true',
        SMTP_TEST_RECIPIENT: 'tester@company.example'
      })
    ).toThrow(/SMTP_TEST_MODE cannot be enabled when NODE_ENV="production"/);

    // Valid production config with Prisma + APIs + SMTP succeeds
    const prodRegistry = createIntegrationRegistry(fakePrismaRepo, prodParsed);
    expect(prodRegistry.auth.mode).toBe('password');
    expect(prodRegistry.auth.adapterName).toContain('EmployeePasswordAuthService');

    // 3. Rejects header spoofing and keeps removed dev endpoints 404
    const app = createApp(localRepo, createIntegrationRegistry(localRepo));
    const spoofAttempt = await request(app)
      .get('/api/requests')
      .set('x-dev-user-id', 'user-admin-dev')
      .set('x-employee-id', 'EMP9001');
    expect(spoofAttempt.status).toBe(401);

    const removedEndpointUnauth = await request(app).get('/api/auth/dev-reset-previews');
    expect(removedEndpointUnauth.status).toBe(404);
  });
});
