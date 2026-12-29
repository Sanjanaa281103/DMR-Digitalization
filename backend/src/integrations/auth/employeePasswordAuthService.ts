import crypto from 'crypto';
import { env } from '../../config/env';
import { IDataRepository } from '../../repositories/types';
import { PasswordResetTokenRecord, UserWithDepartment } from '../../types/domain';
import { AppError } from '../../utils/errors';
import {
  generateOpaqueToken,
  generateVerificationCode,
  hashPassword,
  sha256Hex,
  UNACTIVATED_PASSWORD_HASH,
  verifyPassword
} from '../../utils/passwordHash';
import {
  AuthSessionContext,
  IAuthService,
  IEmployeeDirectoryService,
  INotificationService,
  LoginResult
} from '../interfaces';

const MAX_PASSWORD_LENGTH = 128;
const MAX_VERIFICATION_ATTEMPTS = 5;

const GENERIC_ACTIVATION_MESSAGE =
  'If your Employee ID is registered with a company email and eligible for activation, a single-use verification code has been sent.';

const GENERIC_RESET_MESSAGE =
  'If your active account is registered, a password reset verification code has been sent to your registered email.';

function timingSafeHexEquals(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(aHex, 'utf8'), Buffer.from(bHex, 'utf8'));
}

export class EmployeePasswordAuthService implements IAuthService {
  readonly adapterName = 'EmployeePasswordAuthService (Employee ID + Password)';
  readonly mode = 'password' as const;

  constructor(
    private readonly repo: IDataRepository,
    private readonly directory: IEmployeeDirectoryService,
    private readonly notifications: INotificationService,
    private readonly options?: {
      verificationCodeTtlMinutes?: number;
      appBaseUrl?: string;
    }
  ) {}

  private get verificationCodeTtlMs(): number {
    const minutes =
      this.options?.verificationCodeTtlMinutes ?? env.SMTP_VERIFICATION_CODE_TTL_MINUTES;
    return minutes * 60 * 1000;
  }

  private get appBaseUrl(): string {
    return this.options?.appBaseUrl ?? env.APP_BASE_URL ?? env.FRONTEND_URL;
  }

  private validatePasswordPolicy(password: string, confirmPassword: string): void {
    if (password.length < 8) {
      throw new AppError(
        400,
        'Password must be at least 8 characters long.',
        'PASSWORD_POLICY_FAILED'
      );
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      throw new AppError(
        400,
        `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`,
        'PASSWORD_POLICY_FAILED'
      );
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      throw new AppError(
        400,
        'Password must include both letters and numbers.',
        'PASSWORD_POLICY_FAILED'
      );
    }
    if (password !== confirmPassword) {
      throw new AppError(
        400,
        'Password confirmation does not match.',
        'PASSWORD_CONFIRM_MISMATCH'
      );
    }
  }

  private async createFullSession(user: UserWithDepartment): Promise<{
    token: string;
    expiresAt: string;
  }> {
    const token = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_MINUTES * 60 * 1000).toISOString();

    await this.repo.createAuthSession({
      tokenHash: sha256Hex(token),
      userId: user.id,
      authMode: this.mode,
      purpose: 'SESSION',
      createdAt: new Date().toISOString(),
      expiresAt
    });

    return { token, expiresAt };
  }

  private async recordAuthAudit(
    user: UserWithDepartment,
    action: string,
    summary: string
  ): Promise<void> {
    await this.repo.createAuditEvent({
      requestId: null,
      changeNo: null,
      actorId: user.id,
      actorName: user.displayName,
      actorRole: user.systemRole,
      action,
      summary,
      metadataJson: null
    });
  }

  async validateSession(sessionToken: string): Promise<AuthSessionContext | null> {
    if (!sessionToken || sessionToken.trim().length < 20) return null;
    const tokenHash = sha256Hex(sessionToken.trim());

    if (this.repo.getAuthSessionContextByTokenHash) {
      const ctx = await this.repo.getAuthSessionContextByTokenHash(tokenHash);
      if (!ctx || !ctx.user.isActive || !ctx.isActivated) {
        return null;
      }
      return { user: ctx.user, authMode: this.mode };
    }

    const session = await this.repo.getAuthSessionByTokenHash(tokenHash);
    if (!session || session.purpose !== 'SESSION') {
      return null;
    }

    const [user, cred] = await Promise.all([
      this.repo.getUserById(session.userId),
      this.repo.getAuthCredentialByUserId(session.userId)
    ]);
    if (!user || !user.isActive || !cred?.isActivated) {
      return null;
    }

    return { user, authMode: this.mode };
  }

  private async findLocalUserByEmployeeId(employeeId: string): Promise<UserWithDepartment | null> {
    const cleanId = employeeId.trim();
    if (!cleanId) return null;
    const direct = await this.repo.getUserByEmployeeCode(cleanId);
    if (direct) return direct;
    if (/^E\d+$/i.test(cleanId)) {
      return this.repo.getUserByEmployeeCode(cleanId.slice(1));
    }
    return null;
  }

  async loginWithCredentials(employeeId: string, password: string): Promise<LoginResult> {
    const cleanId = employeeId.trim();
    if (!cleanId || !password) {
      throw new AppError(400, 'Employee ID and password are required.', 'VALIDATION_ERROR');
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      throw new AppError(401, 'Invalid Employee ID or password.', 'INVALID_CREDENTIALS');
    }

    let credential = await this.repo.getAuthCredentialByEmployeeCode(cleanId);
    let user = credential ? await this.repo.getUserById(credential.userId) : null;

    if (!user) {
      user = await this.findLocalUserByEmployeeId(cleanId);
      credential = user ? await this.repo.getAuthCredentialByUserId(user.id) : null;
    }

    if (
      !user ||
      !user.isActive ||
      !credential ||
      !credential.isActivated ||
      credential.passwordHash === UNACTIVATED_PASSWORD_HASH
    ) {
      throw new AppError(401, 'Invalid Employee ID or password.', 'INVALID_CREDENTIALS');
    }

    const matches = await verifyPassword(password, credential.passwordHash);
    if (!matches) {
      await this.recordAuthAudit(
        user,
        'LOGIN_FAILED',
        `Invalid password attempt for ${user.employeeCode}`
      );
      throw new AppError(401, 'Invalid Employee ID or password.', 'INVALID_CREDENTIALS');
    }

    const session = await this.createFullSession(user);
    await this.recordAuthAudit(
      user,
      'LOGIN_SUCCESS',
      `Authenticated via Employee ID + Password (${user.employeeCode})`
    );

    return {
      status: 'AUTHENTICATED',
      token: session.token,
      authMode: this.mode,
      user
    };
  }

  async requestAccountActivation(employeeId: string): Promise<{ message: string }> {
    const cleanId = employeeId.trim();
    if (!cleanId) {
      throw new AppError(400, 'Employee ID is required.', 'VALIDATION_ERROR');
    }

    // Look up active employee in directory (syncs new employees with isActivated=false only; never activates).
    const user = await this.directory.getUserByEmployeeCode(cleanId);
    if (!user || !user.isActive || !user.email?.trim()) {
      return { message: GENERIC_ACTIVATION_MESSAGE };
    }

    const credential = await this.repo.getAuthCredentialByUserId(user.id);
    if (credential?.isActivated) {
      // Do not allow re-activating an already active account or disclosing activation status.
      return { message: GENERIC_ACTIVATION_MESSAGE };
    }

    // Ensure an unactivated credential row exists without any shared password
    if (!credential) {
      await this.repo.upsertAuthCredential({
        userId: user.id,
        employeeCode: user.employeeCode,
        passwordHash: UNACTIVATED_PASSWORD_HASH,
        isActivated: false,
        activatedAt: null,
        updatedAt: new Date().toISOString()
      });
    }

    await this.repo.invalidateActiveVerificationTokens(user.id, 'ACTIVATION');

    const code = generateVerificationCode();
    const now = Date.now();
    const tokenRecord: PasswordResetTokenRecord = {
      id: `act-${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      employeeCode: user.employeeCode,
      purpose: 'ACTIVATION',
      tokenHash: sha256Hex(code),
      failedAttempts: 0,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.verificationCodeTtlMs).toISOString(),
      usedAt: null
    };
    await this.repo.createPasswordResetToken(tokenRecord);

    const ttlMinutes = Math.round(this.verificationCodeTtlMs / 60_000);
    await this.notifications.send({
      requestId: null,
      changeNo: 'ACCOUNT_ACTIVATION',
      stageNumber: 0,
      eventType: 'ACCOUNT_ACTIVATION',
      recipientEmail: user.email,
      recipientName: user.displayName,
      subject: 'DMR Digitalization — Account Activation Verification Code',
      messageBody: [
        `Hello ${user.displayName},`,
        '',
        'You requested activation for your GPS Part Spec Change Management (DMR) account.',
        `Employee ID: ${user.employeeCode}`,
        `Activation Code: ${code}`,
        `Valid For: ${ttlMinutes} minutes (single use, locked after ${MAX_VERIFICATION_ATTEMPTS} invalid attempts)`,
        `Application Link: ${this.appBaseUrl}`,
        '',
        'If you did not request account activation, you may safely ignore this email.'
      ].join('\n')
    });

    await this.recordAuthAudit(
      user,
      'ACTIVATION_CODE_REQUESTED',
      `Single-use account activation code issued to registered email for ${user.employeeCode}`
    );

    return { message: GENERIC_ACTIVATION_MESSAGE };
  }

  async activateAccount(input: {
    employeeId: string;
    verificationCode: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<Extract<LoginResult, { status: 'AUTHENTICATED' }>> {
    const cleanId = input.employeeId.trim();
    const normalizedCode = input.verificationCode.trim().toUpperCase();
    if (!cleanId || !normalizedCode) {
      throw new AppError(
        400,
        'Employee ID and verification code are required.',
        'VALIDATION_ERROR'
      );
    }

    this.validatePasswordPolicy(input.newPassword, input.confirmPassword);

    const user = await this.findLocalUserByEmployeeId(cleanId);
    const credential = user ? await this.repo.getAuthCredentialByUserId(user.id) : null;
    if (!user || !user.isActive || credential?.isActivated) {
      throw new AppError(
        400,
        'Invalid or expired activation verification code.',
        'INVALID_ACTIVATION_CODE'
      );
    }

    const tokenRecord = await this.repo.findLatestActiveVerificationToken(user.id, 'ACTIVATION');
    if (!tokenRecord) {
      throw new AppError(
        400,
        'Invalid or expired activation verification code.',
        'INVALID_ACTIVATION_CODE'
      );
    }

    const submittedHash = sha256Hex(normalizedCode);
    if (!timingSafeHexEquals(submittedHash, tokenRecord.tokenHash)) {
      const attemptResult = await this.repo.incrementVerificationFailedAttempts(
        tokenRecord.id,
        MAX_VERIFICATION_ATTEMPTS
      );
      await this.recordAuthAudit(
        user,
        attemptResult.invalidated ? 'ACTIVATION_CODE_LOCKED' : 'ACTIVATION_CODE_FAILED',
        attemptResult.invalidated
          ? `Activation code invalidated after ${attemptResult.failedAttempts} consecutive failed attempts`
          : `Failed activation code attempt (${attemptResult.failedAttempts}/${MAX_VERIFICATION_ATTEMPTS})`
      );
      throw new AppError(
        400,
        attemptResult.invalidated
          ? 'Activation verification code has been invalidated after too many failed attempts. Please request a new code.'
          : 'Invalid or expired activation verification code.',
        'INVALID_ACTIVATION_CODE'
      );
    }

    // Atomically mark single-use token as consumed before setting credentials
    const consumed = await this.repo.consumeVerificationTokenIfValid(tokenRecord.id);
    if (!consumed) {
      throw new AppError(
        400,
        'Invalid or expired activation verification code.',
        'INVALID_ACTIVATION_CODE'
      );
    }

    const latestCred = await this.repo.getAuthCredentialByUserId(user.id);
    if (latestCred?.isActivated) {
      throw new AppError(
        400,
        'Invalid or expired activation verification code.',
        'INVALID_ACTIVATION_CODE'
      );
    }

    const nowIso = new Date().toISOString();
    const newHash = await hashPassword(input.newPassword);
    await this.repo.upsertAuthCredential({
      userId: user.id,
      employeeCode: user.employeeCode,
      passwordHash: newHash,
      isActivated: true,
      activatedAt: nowIso,
      updatedAt: nowIso
    });

    await this.repo.invalidateActiveVerificationTokens(user.id, 'ACTIVATION');
    await this.repo.deleteAuthSessionsForUser(user.id, 'SESSION');

    const session = await this.createFullSession(user);
    await this.recordAuthAudit(
      user,
      'ACCOUNT_ACTIVATED',
      `Account activated via verified company email code for ${user.employeeCode}`
    );

    return {
      status: 'AUTHENTICATED',
      token: session.token,
      authMode: this.mode,
      user
    };
  }

  async requestPasswordReset(employeeId: string): Promise<{ message: string }> {
    const cleanId = employeeId.trim();
    if (!cleanId) {
      throw new AppError(400, 'Employee ID is required.', 'VALIDATION_ERROR');
    }

    const user = await this.findLocalUserByEmployeeId(cleanId);
    const credential = user ? await this.repo.getAuthCredentialByUserId(user.id) : null;
    if (!user || !user.isActive || !user.email?.trim() || !credential?.isActivated) {
      return { message: GENERIC_RESET_MESSAGE };
    }

    await this.repo.invalidateActiveVerificationTokens(user.id, 'RESET');

    const code = generateVerificationCode();
    const now = Date.now();
    const record: PasswordResetTokenRecord = {
      id: `rst-${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      employeeCode: user.employeeCode,
      purpose: 'RESET',
      tokenHash: sha256Hex(code),
      failedAttempts: 0,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.verificationCodeTtlMs).toISOString(),
      usedAt: null
    };
    await this.repo.createPasswordResetToken(record);

    const ttlMinutes = Math.round(this.verificationCodeTtlMs / 60_000);
    await this.notifications.send({
      requestId: null,
      changeNo: 'PASSWORD_RESET',
      stageNumber: 0,
      eventType: 'PASSWORD_RESET',
      recipientEmail: user.email,
      recipientName: user.displayName,
      subject: 'DMR Digitalization — Password Reset Verification Code',
      messageBody: [
        `Hello ${user.displayName},`,
        '',
        'A password reset was requested for your GPS Part Spec Change Management (DMR) account.',
        `Employee ID: ${user.employeeCode}`,
        `Verification Code: ${code}`,
        `Valid For: ${ttlMinutes} minutes (single use, locked after ${MAX_VERIFICATION_ATTEMPTS} invalid attempts)`,
        `Application Link: ${this.appBaseUrl}`,
        '',
        'If you did not request a password reset, please ignore this email.'
      ].join('\n')
    });

    await this.recordAuthAudit(
      user,
      'PASSWORD_RESET_REQUESTED',
      `Single-use password reset code issued for ${user.employeeCode}`
    );

    return { message: GENERIC_RESET_MESSAGE };
  }

  async resetPassword(input: {
    employeeId: string;
    verificationCode: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ message: string }> {
    const cleanId = input.employeeId.trim();
    const normalizedCode = input.verificationCode.trim().toUpperCase();
    if (!cleanId || !normalizedCode) {
      throw new AppError(
        400,
        'Employee ID and verification code are required.',
        'VALIDATION_ERROR'
      );
    }

    this.validatePasswordPolicy(input.newPassword, input.confirmPassword);

    const user = await this.findLocalUserByEmployeeId(cleanId);
    const credential = user ? await this.repo.getAuthCredentialByUserId(user.id) : null;
    if (!user || !user.isActive || !credential?.isActivated) {
      throw new AppError(
        400,
        'Invalid or expired password reset verification code.',
        'INVALID_RESET_CODE'
      );
    }

    const tokenRecord = await this.repo.findLatestActiveVerificationToken(user.id, 'RESET');
    if (!tokenRecord) {
      throw new AppError(
        400,
        'Invalid or expired password reset verification code.',
        'INVALID_RESET_CODE'
      );
    }

    const submittedHash = sha256Hex(normalizedCode);
    if (!timingSafeHexEquals(submittedHash, tokenRecord.tokenHash)) {
      const attemptResult = await this.repo.incrementVerificationFailedAttempts(
        tokenRecord.id,
        MAX_VERIFICATION_ATTEMPTS
      );
      await this.recordAuthAudit(
        user,
        attemptResult.invalidated
          ? 'PASSWORD_RESET_CODE_LOCKED'
          : 'PASSWORD_RESET_CODE_FAILED',
        attemptResult.invalidated
          ? `Password reset code invalidated after ${attemptResult.failedAttempts} consecutive failed attempts`
          : `Failed password reset code attempt (${attemptResult.failedAttempts}/${MAX_VERIFICATION_ATTEMPTS})`
      );
      throw new AppError(
        400,
        attemptResult.invalidated
          ? 'Password reset verification code has been invalidated after too many failed attempts. Please request a new code.'
          : 'Invalid or expired password reset verification code.',
        'INVALID_RESET_CODE'
      );
    }

    const consumed = await this.repo.consumeVerificationTokenIfValid(tokenRecord.id);
    if (!consumed) {
      throw new AppError(
        400,
        'Invalid or expired password reset verification code.',
        'INVALID_RESET_CODE'
      );
    }

    const nowIso = new Date().toISOString();
    const newHash = await hashPassword(input.newPassword);
    await this.repo.upsertAuthCredential({
      userId: user.id,
      employeeCode: user.employeeCode,
      passwordHash: newHash,
      isActivated: true,
      activatedAt: credential.activatedAt ?? nowIso,
      updatedAt: nowIso
    });

    await this.repo.invalidateActiveVerificationTokens(user.id, 'RESET');
    await this.repo.deleteAuthSessionsForUser(user.id, 'SESSION');
    await this.recordAuthAudit(
      user,
      'PASSWORD_RESET_COMPLETED',
      `Password reset completed and active sessions revoked for ${user.employeeCode}`
    );

    return {
      message: 'Password has been reset successfully. Please sign in with your new password.'
    };
  }

  async logout(sessionToken: string): Promise<void> {
    if (!sessionToken) return;
    const tokenHash = sha256Hex(sessionToken.trim());
    const session = await this.repo.getAuthSessionByTokenHash(tokenHash);
    await this.repo.deleteAuthSessionByTokenHash(tokenHash);
    if (session) {
      const user = await this.repo.getUserById(session.userId);
      if (user) {
        await this.recordAuthAudit(user, 'LOGOUT', `Signed out (${user.employeeCode})`);
      }
    }
  }
}
