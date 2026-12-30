import { env } from '../config/env';
import { UserWithDepartment } from '../types/domain';

function normalizeCodeForDevMatch(code: string | null | undefined): string {
  const upper = (code ?? '').trim().toUpperCase();
  if (!upper) return '';
  if (/^\d+$/.test(upper)) {
    return upper.replace(/^0+/, '') || '0';
  }
  const eMatch = /^E(\d+)$/.exec(upper);
  if (eMatch) {
    return eMatch[1].replace(/^0+/, '') || '0';
  }
  return upper;
}

/**
 * Parses the non-production DEVELOPER_EMPLOYEE_CODES env variable into normalized IDs.
 * Zero employee IDs, names, or emails are hardcoded in source code.
 */
export function getConfiguredDeveloperCodes(raw = env.DEVELOPER_EMPLOYEE_CODES): Set<string> {
  const codes = new Set<string>();
  for (const part of (raw ?? '').split(',')) {
    const norm = normalizeCodeForDevMatch(part);
    if (norm) codes.add(norm);
  }
  return codes;
}

/**
 * Returns true if the authenticated user is explicitly listed in the server-configured
 * DEVELOPER_EMPLOYEE_CODES allowlist while NODE_ENV !== 'production'.
 * Zero employee IDs, names, or emails are hardcoded in source code.
 */
export function isConfiguredDeveloperEmployee(user: UserWithDepartment | null | undefined): boolean {
  if (!user || !user.isActive || env.NODE_ENV === 'production') {
    return false;
  }
  const devCodes = getConfiguredDeveloperCodes();
  if (devCodes.size === 0) {
    return false;
  }
  return devCodes.has(normalizeCodeForDevMatch(user.employeeCode));
}

/**
 * Returns true if the authenticated user holds developer testing access via either
 * the existing ADMIN system role or the server-configured DEVELOPER_EMPLOYEE_CODES allowlist.
 * Never evaluates to true when NODE_ENV === 'production'.
 */
export function isNonProductionDeveloper(user: UserWithDepartment | null | undefined): boolean {
  if (!user || !user.isActive) {
    return false;
  }
  if (env.NODE_ENV === 'production') {
    return false;
  }
  if (user.systemRole === 'ADMIN') {
    return true;
  }
  return isConfiguredDeveloperEmployee(user);
}

/**
 * Controls whether an authenticated user may override normal Stage 1–5 approver
 * eligibility checks for testing. Always FALSE in production and for ordinary users.
 */
export function canBypassApproverEligibility(user: UserWithDepartment | null | undefined): boolean {
  return isNonProductionDeveloper(user);
}

/**
 * Controls access to the non-production Developer Testing Tools page and endpoints.
 * Always FALSE in production and for ordinary users.
 */
export function canAccessDevTools(user: UserWithDepartment | null | undefined): boolean {
  return isNonProductionDeveloper(user);
}
