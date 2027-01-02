import { Request, Response } from 'express';
import { env } from '../config/env';

export const SESSION_COOKIE_NAME = 'gps_session';

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headerValue) return result;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawValue = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }
  return result;
}

export function getSessionTokenFromCookie(req: Request): string {
  const cookies = parseCookieHeader(req.header('cookie'));
  return cookies[SESSION_COOKIE_NAME]?.trim() ?? '';
}

function shouldUseSecureCookie(req: Request): boolean {
  const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (req.secure || forwardedProto === 'https') {
    return true;
  }
  const configuredBase = (env.APP_BASE_URL || env.FRONTEND_URL || '').trim().toLowerCase();
  return env.NODE_ENV === 'production' && configuredBase.startsWith('https://');
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSeconds = Math.max(60, env.SESSION_TTL_MINUTES * 60);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(req),
    path: '/',
    maxAge: maxAgeSeconds * 1000
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(req),
    path: '/'
  });
}

export function isAllowedCookieCsrfOrigin(req: Request): boolean {
  const secFetchSite = req.header('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const originHeader = req.header('origin');
  const refererHeader = req.header('referer');
  const candidate = originHeader || refererHeader;
  if (!candidate) {
    // Non-browser clients without Origin/Referer
    return true;
  }

  let candidateOrigin: string;
  try {
    candidateOrigin = new URL(candidate).origin.toLowerCase();
  } catch {
    return false;
  }

  const allowedOrigins = new Set<string>();
  for (const raw of [env.FRONTEND_URL, env.APP_BASE_URL]) {
    if (!raw) continue;
    try {
      allowedOrigins.add(new URL(raw).origin.toLowerCase());
    } catch {
      // Ignore malformed env origin
    }
  }

  const hostHeader = req.header('host');
  if (hostHeader) {
    const proto = req.header('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'http';
    allowedOrigins.add(`${proto}://${hostHeader}`.toLowerCase());
  }

  return allowedOrigins.has(candidateOrigin);
}
