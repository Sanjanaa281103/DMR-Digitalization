import { NextFunction, Request, Response } from 'express';
import { IDataRepository } from '../repositories/types';
import { AppError } from '../utils/errors';
import { sha256Hex } from '../utils/passwordHash';

export interface AuthEndpointRateLimitRule {
  ipMax: number;
  accountMax?: number;
  windowMs: number;
}

export interface AuthRateLimitConfig {
  enabled?: boolean;
  login?: AuthEndpointRateLimitRule;
  activateRequest?: AuthEndpointRateLimitRule;
  activateConfirm?: AuthEndpointRateLimitRule;
  forgotPassword?: AuthEndpointRateLimitRule;
  resetPassword?: AuthEndpointRateLimitRule;
}

export const DEFAULT_AUTH_RATE_LIMITS: Required<Omit<AuthRateLimitConfig, 'enabled'>> = {
  login: { ipMax: 60, accountMax: 10, windowMs: 15 * 60 * 1000 },
  activateRequest: { ipMax: 30, accountMax: 5, windowMs: 15 * 60 * 1000 },
  activateConfirm: { ipMax: 30, accountMax: 10, windowMs: 15 * 60 * 1000 },
  forgotPassword: { ipMax: 30, accountMax: 5, windowMs: 15 * 60 * 1000 },
  resetPassword: { ipMax: 30, accountMax: 10, windowMs: 15 * 60 * 1000 }
};

export type AuthRateLimitEndpoint = keyof typeof DEFAULT_AUTH_RATE_LIMITS;

function normalizeClientIp(req: Request): string {
  const raw = (req.ip || req.socket?.remoteAddress || 'unknown').trim().toLowerCase();
  return raw.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
}

export function createAuthRateLimitMiddleware(
  repo: IDataRepository,
  endpoint: AuthRateLimitEndpoint,
  config?: AuthRateLimitConfig
) {
  const rule = config?.[endpoint] ?? DEFAULT_AUTH_RATE_LIMITS[endpoint];
  const enabled = config?.enabled !== false;

  return async (req: Request, res: Response, next: NextFunction) => {
    if (!enabled) {
      return next();
    }
    try {
      const ip = normalizeClientIp(req);
      const ipResult = await repo.consumeAuthRateLimit({
        key: `${endpoint}:ip:${ip}`,
        maxAttempts: rule.ipMax,
        windowMs: rule.windowMs
      });

      if (!ipResult.allowed) {
        res.setHeader('Retry-After', String(ipResult.retryAfterSeconds));
        return next(
          new AppError(
            429,
            'Too many authentication requests from this address. Please try again later.',
            'RATE_LIMITED'
          )
        );
      }

      const rawEmployeeId =
        typeof req.body?.employeeId === 'string'
          ? req.body.employeeId.trim().toUpperCase()
          : '';
      if (rawEmployeeId && rule.accountMax) {
        const acctKey = `${endpoint}:acct:${sha256Hex(rawEmployeeId).slice(0, 24)}`;
        const acctResult = await repo.consumeAuthRateLimit({
          key: acctKey,
          maxAttempts: rule.accountMax,
          windowMs: rule.windowMs
        });
        if (!acctResult.allowed) {
          res.setHeader('Retry-After', String(acctResult.retryAfterSeconds));
          return next(
            new AppError(
              429,
              'Too many attempts for this Employee ID. Please wait before trying again.',
              'RATE_LIMITED'
            )
          );
        }
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
