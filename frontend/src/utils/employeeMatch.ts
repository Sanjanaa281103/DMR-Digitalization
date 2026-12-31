import { DirectoryEmployeeOption } from '../types';

/**
 * Normalizes employee IDs so numeric IDs, leading zeros, and optional "E" prefixes
 * match consistently without duplicating entries in dropdown lists.
 */
export function normalizeEmployeeCode(code: string | null | undefined): string {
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

export function findEmployeeByCode(
  employees: DirectoryEmployeeOption[],
  targetEmployeeCode: string | null | undefined
): DirectoryEmployeeOption | null {
  const rawTarget = (targetEmployeeCode ?? '').trim().toUpperCase();
  const normTarget = normalizeEmployeeCode(rawTarget);
  if (!normTarget) {
    return null;
  }
  const exact = employees.find((emp) => emp.employeeCode.trim().toUpperCase() === rawTarget);
  if (exact) return exact;
  return employees.find((emp) => normalizeEmployeeCode(emp.employeeCode) === normTarget) ?? null;
}

export function withExtraEmployeeOption(
  employees: DirectoryEmployeeOption[],
  extraEmployee: DirectoryEmployeeOption | null
): DirectoryEmployeeOption[] {
  if (!extraEmployee) {
    return employees;
  }
  const targetNorm = normalizeEmployeeCode(extraEmployee.employeeCode);
  if (employees.some((emp) => normalizeEmployeeCode(emp.employeeCode) === targetNorm)) {
    return employees;
  }
  return [...employees, extraEmployee];
}
