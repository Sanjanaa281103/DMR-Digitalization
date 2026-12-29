import { NextFunction, Request, Response } from 'express';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { UserWithDepartment } from '../types/domain';
import { AppError } from '../utils/errors';

export interface AuthenticatedRequest extends Request {
  currentUser?: UserWithDepartment;
  sessionToken?: string;
}

/**
 * Authenticates requests strictly from a verified backend session token
 * (`Authorization: Bearer <token>`). Never accepts client-supplied employee IDs
 * or role headers.
 */
export function createAuthMiddleware(integrations: IntegrationRegistry) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.header('authorization');
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      if (!token) {
        return next(
          new AppError(
            401,
            'Authentication required. Please sign in with your Employee ID and password.',
            'UNAUTHENTICATED'
          )
        );
      }

      const session = await integrations.auth.validateSession(token);
      if (!session) {
        return next(
          new AppError(401, 'Invalid or expired session. Please sign in again.', 'INVALID_SESSION')
        );
      }

      req.currentUser = session.user;
      req.sessionToken = token;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
