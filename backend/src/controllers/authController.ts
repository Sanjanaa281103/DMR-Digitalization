import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { AuthenticatedRequest } from '../middleware/auth';
import { IDataRepository } from '../repositories/types';
import { formatDesignationDisplay } from '../services/designationHierarchy';
import {
  canAccessDevTools,
  canBypassApproverEligibility
} from '../services/developerAccess';
import {
  canUserCreateRequests,
  isGpsPrivilegedUser,
  isUserAuthorizedApprover
} from '../services/requestService';
import { AppError } from '../utils/errors';
import { clearSessionCookie, setSessionCookie } from '../utils/sessionCookie';
import { zodErrorsToFieldMap } from '../validators/requestSchemas';

const loginSchema = z.object({
  employeeId: z.string().trim().min(1, 'Employee ID is required.'),
  password: z.string().min(1, 'Password is required.')
});

const activateRequestSchema = z.object({
  employeeId: z.string().trim().min(1, 'Employee ID is required.')
});

const activateSchema = z.object({
  employeeId: z.string().trim().min(1, 'Employee ID is required.'),
  verificationCode: z.string().trim().min(1, 'Verification code is required.'),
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
      passwordAuthEnabled: true
    });
  };

  requestActivation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = activateRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Employee ID is required.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const result = await this.integrations.auth.requestAccountActivation(
        parsed.data.employeeId
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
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
      const isApprover = await isUserAuthorizedApprover(
        result.user,
        this.integrations,
        this.repo
      );
      setSessionCookie(req, res, result.token);
      const cookieOnly = req.header('x-auth-transport')?.trim().toLowerCase() === 'cookie';
      const { token: _omittedToken, ...cookieSafeResult } = result;
      res.json({
        ...(cookieOnly ? cookieSafeResult : result),
        user: {
          ...result.user,
          roleTitleDisplay: formatDesignationDisplay(result.user.roleTitle),
          isApprover,
          canCreateRequest: canUserCreateRequests(result.user),
          isGpsUser: isGpsPrivilegedUser(result.user),
          isDeveloper: canAccessDevTools(result.user),
          canBypassEligibility: canBypassApproverEligibility(result.user)
        }
      });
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
      setSessionCookie(req, res, result.token);
      const cookieOnly = req.header('x-auth-transport')?.trim().toLowerCase() === 'cookie';
      const { token: _omittedToken, ...cookieSafeResult } = result;
      res.json({
        ...(cookieOnly ? cookieSafeResult : result),
        user: {
          ...result.user,
          roleTitleDisplay: formatDesignationDisplay(result.user.roleTitle),
          isApprover,
          canCreateRequest: canUserCreateRequests(result.user),
          isGpsUser: isGpsPrivilegedUser(result.user),
          isDeveloper: canAccessDevTools(result.user),
          canBypassEligibility: canBypassApproverEligibility(result.user)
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

  logout = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (req.sessionToken) {
        await this.integrations.auth.logout(req.sessionToken);
      }
      clearSessionCookie(req, res);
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
        user: {
          ...user,
          roleTitleDisplay: formatDesignationDisplay(user.roleTitle),
          isApprover,
          canCreateRequest: canUserCreateRequests(user),
          isGpsUser: isGpsPrivilegedUser(user),
          isDeveloper: canAccessDevTools(user),
          canBypassEligibility: canBypassApproverEligibility(user)
        }
      });
    } catch (err) {
      next(err);
    }
  };
}
