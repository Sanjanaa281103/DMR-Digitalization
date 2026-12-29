import { DirectoryEmployeeOption } from '../types';

/**
 * TEMPORARY TESTING ONLY (do not keep enabled for production deployment):
 * Exposes employee ID "E23790" as a selectable test option across all 6 routing
 * dropdowns (Stage 1, Stage 2, Stage 3A, Stage 3B, Stage 4, Stage 5) without
 * modifying backend directory master data or production stage-eligibility rules.
 *
 * Easy removal before production deployment:
 * Set `ENABLE_TEST_STAGE_APPROVER_E23790 = false` or remove `withTestStageApprover(...)`
 * calls in `RequestFormPage.tsx`.
 */
export const ENABLE_TEST_STAGE_APPROVER_E23790 = true;

export const TEST_STAGE_APPROVER_E23790: DirectoryEmployeeOption = {
  employeeCode: 'E23790',
  displayName: 'Test Approver',
  designation: 'Testing Approver',
  designationDisplay: 'Testing Approver',
  departmentCode: 'TEST',
  departmentName: 'Testing Only (All Stages)',
  email: 'test.e23790@company.invalid'
};

function matchesTestEmployeeE23790(code: string): boolean {
  const normalized = code.trim().toUpperCase();
  return normalized === 'E23790' || normalized === '23790';
}

export function withTestStageApprover(
  employees: DirectoryEmployeeOption[]
): DirectoryEmployeeOption[] {
  if (!ENABLE_TEST_STAGE_APPROVER_E23790) {
    return employees;
  }
  if (employees.some((emp) => matchesTestEmployeeE23790(emp.employeeCode))) {
    return employees;
  }
  return [...employees, TEST_STAGE_APPROVER_E23790];
}
