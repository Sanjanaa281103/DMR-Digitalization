import { DirectoryEmployeeOption } from '../types';

/**
 * TEMPORARY TESTING ONLY (do not keep enabled for production deployment):
 * Looks up the real employee record for employee ID "23790" from the configured
 * Employee Directory API and exposes it across all 6 routing dropdowns
 * (Stage 1, Stage 2, Stage 3A, Stage 3B, Stage 4, Stage 5) without hardcoding
 * dummy employee details, modifying backend directory master data, or changing
 * production stage-eligibility rules.
 *
 * Easy removal before production deployment:
 * Set `ENABLE_TEST_STAGE_APPROVER_23790 = false` or remove the
 * `testStageApprover` lookup/merge in `RequestFormPage.tsx`.
 */
export const ENABLE_TEST_STAGE_APPROVER_23790 = true;

export const TEST_STAGE_APPROVER_EMPLOYEE_ID = '23790';

/**
 * Normalizes employee IDs so "23790", "E23790", "e023790", and leading-zero
 * numeric IDs match consistently without creating duplicate entries.
 */
export function normalizeEmployeeIdForMatch(code: string | null | undefined): string {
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

export function matchesTestStageApproverCode(code: string | null | undefined): boolean {
  const target = normalizeEmployeeIdForMatch(TEST_STAGE_APPROVER_EMPLOYEE_ID);
  return Boolean(target) && normalizeEmployeeIdForMatch(code) === target;
}

/**
 * Returns the real Employee Directory API record matching employee ID "23790"
 * (including "E23790" and leading-zero variants), or null if the API did not
 * return it. Never fabricates fallback employee details.
 */
export function findRealTestStageApprover(
  employees: DirectoryEmployeeOption[],
  targetEmployeeCode?: string
): DirectoryEmployeeOption | null {
  if (!ENABLE_TEST_STAGE_APPROVER_23790) {
    return null;
  }
  const rawTarget = (targetEmployeeCode ?? TEST_STAGE_APPROVER_EMPLOYEE_ID).trim().toUpperCase();
  const normTarget = normalizeEmployeeIdForMatch(rawTarget);
  if (!normTarget) {
    return null;
  }
  const exact = employees.find((emp) => emp.employeeCode.trim().toUpperCase() === rawTarget);
  if (exact) return exact;
  return (
    employees.find((emp) => normalizeEmployeeIdForMatch(emp.employeeCode) === normTarget) ?? null
  );
}

/**
 * Appends the real API-resolved test approver record to a stage dropdown list
 * if it is not already present (deduplicated by normalized employee ID).
 */
export function withResolvedTestStageApprover(
  employees: DirectoryEmployeeOption[],
  resolvedTestApprover: DirectoryEmployeeOption | null
): DirectoryEmployeeOption[] {
  if (!ENABLE_TEST_STAGE_APPROVER_23790 || !resolvedTestApprover) {
    return employees;
  }
  const targetNorm = normalizeEmployeeIdForMatch(resolvedTestApprover.employeeCode);
  if (
    employees.some(
      (emp) => normalizeEmployeeIdForMatch(emp.employeeCode) === targetNorm
    )
  ) {
    return employees;
  }
  return [...employees, resolvedTestApprover];
}
