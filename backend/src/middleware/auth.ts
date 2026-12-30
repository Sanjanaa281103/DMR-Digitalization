import { NextFunction, Request, Response } from 'express';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { UserWithDepartment } from '../types/domain';
import { AppError } from '../utils/errors';
import { getSessionTokenFromCookie, isAllowedCookieCsrfOrigin } from '../utils/sessionCookie';

export interface AuthenticatedRequest extends Request {
  currentUser?: UserWithDepartment;
  sessionToken?: string;
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Authenticates requests strictly from a verified backend session token,
 * supporting either `Authorization: Bearer <token>` (API clients/tests) or the
 * HttpOnly `gps_session` cookie (browser clients, with Origin/Referer CSRF check
 * on state-changing requests). Never accepts client-supplied employee IDs or role headers.
 */
export function createAuthMiddleware(integrations: IntegrationRegistry) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.header('authorization');
      const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const cookieToken = !bearerToken ? getSessionTokenFromCookie(req) : '';
      const token = bearerToken || cookieToken;

      if (!token) {
        return next(
          new AppError(
            401,
            'Authentication required. Please sign in with your Employee ID and password.',
            'UNAUTHENTICATED'
          )
        );
      }

      if (
        !bearerToken &&
        STATE_CHANGING_METHODS.has(req.method.toUpperCase()) &&
        !isAllowedCookieCsrfOrigin(req)
      ) {
        return next(
          new AppError(
            403,
            'Cross-origin cookie request rejected.',
            'CSRF_ORIGIN_REJECTED'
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
