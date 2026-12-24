import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/registry';
import { AuthenticatedRequest } from '../middleware/auth';
import { IDataRepository } from '../repositories/types';
import { formatDesignationDisplay } from '../services/designationHierarchy';
import {
  canUserCreateRequests,
  isGpsPrivilegedUser,
  isUserAuthorizedApprover
} from '../services/requestService';
import { AppError } from '../utils/errors';
import { zodErrorsToFieldMap } from '../validators/requestSchemas';

const loginSchema = z.object({
  employeeId: z.string().trim().min(1, 'Employee ID is required.'),
  password: z.string().min(1, 'Password is required.')
});

const activateSchema = z.object({
  activationToken: z.string().trim().optional(),
  employeeId: z.string().trim().optional(),
  temporaryPassword: z.string().optional(),
  newPassword: z.string().min(1, 'New password is required.'),
  confirmPassword: z.string().min(1, 'Please confirm your new password.')
});

const forgotPasswordSchema = z.object({
  employeeId: z.string().trim().min(1, 'Employee ID is required.')
});

const resetPasswordSchema = z.object({
  employeeId: z.string().trim().min(1, 'Employee ID is required.'),
  verificationCode: z.string().trim().min(1, 'Verification code is required.'),
  newPassword: z.string().min(1, 'New password is required.'),
  confirmPassword: z.string().min(1, 'Please confirm your new password.')
});

export class AuthController {
  constructor(
    private readonly integrations: IntegrationRegistry,
    private readonly repo?: IDataRepository
  ) {}

  authStatus = async (_req: Request, res: Response) => {
    res.json({
      authMode: this.integrations.auth.mode,
      productionAuthConnected:
        this.integrations.ssoConfigured && this.integrations.auth.mode === 'sso-oidc',
      ssoProvider: 'Company SSO / Microsoft Entra ID (Not Connected)',
      mockEmployeeAuthEnabled:
        this.integrations.auth.mode === 'mock-dev' && env.NODE_ENV !== 'production'
    });
  };

  login = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Employee ID and password are required.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const result = await this.integrations.auth.loginWithCredentials(
        parsed.data.employeeId,
        parsed.data.password
      );
      if (result.status === 'AUTHENTICATED') {
        const isApprover = await isUserAuthorizedApprover(
          result.user,
          this.integrations,
          this.repo
        );
        res.json({
          ...result,
          user: {
            ...result.user,
            roleTitleDisplay: formatDesignationDisplay(result.user.roleTitle),
            isApprover,
            canCreateRequest: canUserCreateRequests(result.user),
            isGpsUser: isGpsPrivilegedUser(result.user)
          }
        });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  activate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = activateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Please complete all required activation fields.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const result = await this.integrations.auth.activateAccount(parsed.data);
      const isApprover = await isUserAuthorizedApprover(
        result.user,
        this.integrations,
        this.repo
      );
      res.json({
        ...result,
        user: {
          ...result.user,
          roleTitleDisplay: formatDesignationDisplay(result.user.roleTitle),
          isApprover,
          canCreateRequest: canUserCreateRequests(result.user),
          isGpsUser: isGpsPrivilegedUser(result.user)
        }
      });
    } catch (err) {
      next(err);
    }
  };

  forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = forgotPasswordSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Employee ID is required.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const result = await this.integrations.auth.requestPasswordReset(parsed.data.employeeId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  resetPassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = resetPasswordSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Please complete all required password reset fields.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const result = await this.integrations.auth.resetPassword(parsed.data);
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  /**
   * Development-only email preview inbox for Forgot Password testing.
   * Disabled outside mock-dev development mode.
   */
  listDevResetEmailPreviews = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (this.integrations.auth.mode !== 'mock-dev' || env.NODE_ENV === 'production') {
        throw new AppError(
          403,
          'Development email preview mailbox is disabled in production.',
          'DEV_PREVIEW_DISABLED'
        );
      }
      const logs = await this.integrations.notifications.listLogs({
        eventType: 'PASSWORD_RESET'
      });
      res.json({
        isDevelopmentPreviewOnly: true,
        previews: logs.slice(0, 5)
      });
    } catch (err) {
      next(err);
    }
  };

  logout = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (req.sessionToken) {
        await this.integrations.auth.logout(req.sessionToken);
      }
      res.json({ message: 'Signed out successfully.' });
    } catch (err) {
      next(err);
    }
  };

  me = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.currentUser!;
      const isApprover = await isUserAuthorizedApprover(user, this.integrations, this.repo);
      res.json({
        authMode: this.integrations.auth.mode,
        isDevelopmentOnly: this.integrations.auth.mode === 'mock-dev',
        user: {
          ...user,
          roleTitleDisplay: formatDesignationDisplay(user.roleTitle),
          isApprover,
          canCreateRequest: canUserCreateRequests(user),
          isGpsUser: isGpsPrivilegedUser(user)
        }
      });
    } catch (err) {
      next(err);
    }
  };
}
