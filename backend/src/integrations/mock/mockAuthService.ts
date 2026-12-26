import crypto from 'crypto';
import { env } from '../../config/env';
import { IDataRepository } from '../../repositories/types';
import { AuditService } from '../../services/auditService';
import { AppError } from '../../utils/errors';
import {
  generateOpaqueToken,
  generateVerificationCode,
  hashPassword,
  sha256Hex,
  verifyPassword
} from '../../utils/passwordHash';
import {
  AuthSessionContext,
  IAuthService,
  IEmployeeDirectoryService,
  INotificationService,
  LoginResult
} from '../interfaces';

function validatePasswordPolicy(password: string, fieldName: string): void {
  if (password.length < 8) {
    throw new AppError(
      400,
      'Password must be at least 8 characters long.',
      'VALIDATION_ERROR',
      { [fieldName]: 'Password must be at least 8 characters long.' }
    );
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new AppError(
      400,
      'Password must include at least one letter and one number.',
      'VALIDATION_ERROR',
      { [fieldName]: 'Password must include at least one letter and one number.' }
    );
  }
}

/**
 * Development-only Mock Employee Authentication Service.
 * - Uses scrypt password hashing + random per-user salts (never plain text).
 * - Separates credential verification from directory lookups.
 * - Enforces first-time account activation before granting full application access.
 * - Issues opaque server-side session tokens stored as SHA-256 hashes.
 * - Strictly blocked in production (AUTH_MODE="mock-dev" throws in NODE_ENV=production).
 */
export class MockDevAuthService implements IAuthService {
  readonly adapterName = 'MockDevAuthService (DEV ONLY)';
  readonly mode = 'mock-dev' as const;
  private readonly auditService: AuditService;

  constructor(
    private readonly repo: IDataRepository,
    private readonly directory: IEmployeeDirectoryService,
    private readonly notifications: INotificationService
  ) {
    this.auditService = new AuditService(repo);
  }

  private async createFullSession(userId: string): Promise<string> {
    const rawToken = generateOpaqueToken(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + env.SESSION_TTL_MINUTES * 60 * 1000);
    await this.repo.createAuthSession({
      tokenHash: sha256Hex(rawToken),
      userId,
      authMode: 'mock-dev',
      purpose: 'SESSION',
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString()
    });
    return rawToken;
  }

  private async createActivationChallenge(userId: string): Promise<string> {
    const rawToken = generateOpaqueToken(24);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000); // 10 minutes
    await this.repo.createAuthSession({
      tokenHash: sha256Hex(rawToken),
      userId,
      authMode: 'mock-dev',
      purpose: 'ACTIVATION',
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString()
    });
    return rawToken;
  }

  async validateSession(sessionToken: string): Promise<AuthSessionContext | null> {
    if (!sessionToken?.trim()) return null;
    const tokenHash = sha256Hex(sessionToken.trim());

    if (this.repo.getAuthSessionContextByTokenHash) {
      const ctx = await this.repo.getAuthSessionContextByTokenHash(tokenHash);
      if (!ctx || !ctx.user.isActive || !ctx.isActivated) {
        return null;
      }
      return {
        user: ctx.user,
        authMode: ctx.session.authMode
      };
    }

    const session = await this.repo.getAuthSessionByTokenHash(tokenHash);
    if (!session || session.purpose !== 'SESSION') {
      return null;
    }
    const user = await this.directory.getUserById(session.userId);
    if (!user || !user.isActive) {
      return null;
    }
    const cred = await this.repo.getAuthCredentialByUserId(user.id);
    if (!cred || !cred.isActivated) {
      return null;
    }
    return {
      user,
      authMode: session.authMode
    };
  }

  async loginWithCredentials(employeeId: string, password: string): Promise<LoginResult> {
    const cleanId = employeeId.trim();
    if (!cleanId || !password) {
      throw new AppError(
        400,
        'Employee ID and password are required.',
        'VALIDATION_ERROR'
      );
    }

    const user = await this.directory.getUserByEmployeeCode(cleanId);
    if (!user || !user.isActive) {
      await this.auditService.record({
        requestId: null,
        changeNo: null,
        actor: null,
        action: 'LOGIN_FAILED',
        summary: `Failed sign-in attempt for Employee ID "${cleanId}".`
      });
      throw new AppError(401, 'Invalid Employee ID or password.', 'INVALID_CREDENTIALS');
    }

    const cred = await this.repo.getAuthCredentialByUserId(user.id);
    if (!cred) {
      throw new AppError(401, 'Invalid Employee ID or password.', 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(password, cred.passwordHash);
    if (!valid) {
      await this.auditService.record({
        requestId: null,
        changeNo: null,
        actor: user,
        action: 'LOGIN_FAILED',
        summary: `Invalid password attempt for ${user.employeeCode}.`
      });
      throw new AppError(401, 'Invalid Employee ID or password.', 'INVALID_CREDENTIALS');
    }

    if (!cred.isActivated) {
      const activationToken = await this.createActivationChallenge(user.id);
      return {
        status: 'ACTIVATION_REQUIRED',
        activationToken,
        employeeCode: user.employeeCode,
        displayName: user.displayName,
        message:
          'First-time sign-in requires setting and confirming your individual password before accessing the application.'
      };
    }

    const token = await this.createFullSession(user.id);
    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor: user,
      action: 'LOGIN_SUCCESS',
      summary: `Employee ${user.employeeCode} (${user.displayName}) signed in.`
    });

    return {
      status: 'AUTHENTICATED',
      token,
      authMode: 'mock-dev',
      user
    };
  }

  async activateAccount(input: {
    activationToken?: string;
    employeeId?: string;
    temporaryPassword?: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<Extract<LoginResult, { status: 'AUTHENTICATED' }>> {
    if (input.newPassword !== input.confirmPassword) {
      throw new AppError(400, 'New password and confirmation do not match.', 'VALIDATION_ERROR', {
        confirmPassword: 'Passwords do not match.'
      });
    }
    validatePasswordPolicy(input.newPassword, 'newPassword');

    let userId: string | null = null;
    if (input.activationToken?.trim()) {
      const challenge = await this.repo.getAuthSessionByTokenHash(
        sha256Hex(input.activationToken.trim())
      );
      if (!challenge || challenge.purpose !== 'ACTIVATION') {
        throw new AppError(
          401,
          'Activation session expired or invalid. Please sign in again with your temporary password.',
          'INVALID_ACTIVATION_TOKEN'
        );
      }
      userId = challenge.userId;
    } else if (input.employeeId?.trim() && input.temporaryPassword) {
      const user = await this.directory.getUserByEmployeeCode(input.employeeId.trim());
      if (!user || !user.isActive) {
        throw new AppError(401, 'Invalid Employee ID or temporary password.', 'INVALID_CREDENTIALS');
      }
      const cred = await this.repo.getAuthCredentialByUserId(user.id);
      if (!cred) {
        throw new AppError(401, 'Invalid Employee ID or temporary password.', 'INVALID_CREDENTIALS');
      }
      if (cred.isActivated) {
        throw new AppError(
          409,
          'This account is already activated. Please sign in with your password or use Forgot Password.',
          'ALREADY_ACTIVATED'
        );
      }
      const matchesTemp = await verifyPassword(input.temporaryPassword, cred.passwordHash);
      if (!matchesTemp) {
        throw new AppError(401, 'Invalid Employee ID or temporary password.', 'INVALID_CREDENTIALS');
      }
      userId = user.id;
    } else {
      throw new AppError(
        400,
        'Provide either an activation challenge or Employee ID with temporary password.',
        'VALIDATION_ERROR'
      );
    }

    const user = await this.directory.getUserById(userId);
    const cred = await this.repo.getAuthCredentialByUserId(userId);
    if (!user || !user.isActive || !cred) {
      throw new AppError(401, 'Employee account not found or inactive.', 'INVALID_CREDENTIALS');
    }
    if (cred.isActivated) {
      throw new AppError(
        409,
        'This account is already activated. Please sign in with your password.',
        'ALREADY_ACTIVATED'
      );
    }

    // Reject reusing the temporary password as the individual password
    const sameAsTemp = await verifyPassword(input.newPassword, cred.passwordHash);
    if (sameAsTemp) {
      throw new AppError(
        400,
        'Your individual password must differ from the temporary password.',
        'VALIDATION_ERROR',
        { newPassword: 'Choose a new password different from the temporary password.' }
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

    await this.repo.deleteAuthSessionsForUser(user.id, 'ACTIVATION');
    const sessionToken = await this.createFullSession(user.id);

    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor: user,
      action: 'ACCOUNT_ACTIVATED',
      summary: `Employee ${user.employeeCode} completed first-time account activation.`
    });

    return {
      status: 'AUTHENTICATED',
      token: sessionToken,
      authMode: 'mock-dev',
      user
    };
  }

  async requestPasswordReset(employeeId: string): Promise<{ message: string }> {
    const cleanId = employeeId.trim();
    if (!cleanId) {
      throw new AppError(400, 'Employee ID is required.', 'VALIDATION_ERROR', {
        employeeId: 'Employee ID is required.'
      });
    }

    const genericMessage =
      'If the Employee ID is registered and active, a password reset verification email preview has been generated.';

    const user = await this.directory.getUserByEmployeeCode(cleanId);
    if (!user || !user.isActive) {
      return { message: genericMessage };
    }

    const code = generateVerificationCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000); // 15 minutes

    await this.repo.createPasswordResetToken({
      id: `rst-${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      employeeCode: user.employeeCode,
      tokenHash: sha256Hex(code),
      expiresAt: expiresAt.toISOString(),
      usedAt: null,
      createdAt: now.toISOString()
    });

    await this.notifications.send({
      requestId: null,
      changeNo: `AUTH-RESET-${user.employeeCode}`,
      stageNumber: 0,
      eventType: 'PASSWORD_RESET',
      recipientEmail: user.email,
      recipientName: user.displayName,
      subject: `[DEV PREVIEW] Password Reset Verification for ${user.employeeCode}`,
      messageBody: `Hello ${user.displayName}, use verification code ${code} to reset your GPS Part Change Management password. This development preview code expires in 15 minutes.`
    });

    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor: user,
      action: 'PASSWORD_RESET_REQUESTED',
      summary: `Generated password reset verification preview for ${user.employeeCode}.`
    });

    return { message: genericMessage };
  }

  async resetPassword(input: {
    employeeId: string;
    verificationCode: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ message: string }> {
    const cleanId = input.employeeId.trim();
    const cleanCode = input.verificationCode.trim().toUpperCase();
    if (!cleanId || !cleanCode) {
      throw new AppError(
        400,
        'Employee ID and verification code are required.',
        'VALIDATION_ERROR'
      );
    }
    if (input.newPassword !== input.confirmPassword) {
      throw new AppError(400, 'New password and confirmation do not match.', 'VALIDATION_ERROR', {
        confirmPassword: 'Passwords do not match.'
      });
    }
    validatePasswordPolicy(input.newPassword, 'newPassword');

    const user = await this.directory.getUserByEmployeeCode(cleanId);
    if (!user || !user.isActive) {
      throw new AppError(400, 'Invalid or expired verification code.', 'INVALID_RESET_TOKEN');
    }

    const tokenRecord = await this.repo.findValidPasswordResetToken(
      user.id,
      sha256Hex(cleanCode)
    );
    if (!tokenRecord) {
      throw new AppError(400, 'Invalid or expired verification code.', 'INVALID_RESET_TOKEN');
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
    await this.repo.markPasswordResetTokenUsed(tokenRecord.id);
    // Revoke existing sessions on password reset
    await this.repo.deleteAuthSessionsForUser(user.id);

    await this.auditService.record({
      requestId: null,
      changeNo: null,
      actor: user,
      action: 'PASSWORD_RESET_COMPLETED',
      summary: `Employee ${user.employeeCode} completed password reset.`
    });

    return { message: 'Your password has been reset. You can now sign in with your new password.' };
  }

  async logout(sessionToken: string): Promise<void> {
    if (!sessionToken?.trim()) return;
    const hash = sha256Hex(sessionToken.trim());
    const session = await this.repo.getAuthSessionByTokenHash(hash);
    await this.repo.deleteAuthSessionByTokenHash(hash);
    if (session) {
      const user = await this.directory.getUserById(session.userId);
      await this.auditService.record({
        requestId: null,
        changeNo: null,
        actor: user,
        action: 'LOGOUT',
        summary: `Employee ${user?.employeeCode ?? session.userId} signed out.`
      });
    }
  }
}
