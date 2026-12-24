import { ApprovalMappingRecord, DepartmentRecord } from '../types/domain';

export function normalizeWhitespaceAndUpper(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeDeptToken(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const KNOWN_CANONICAL_MAP: Readonly<Record<string, string>> = {
  OFFICER: 'ENGINEER (TL)',
  'SENIOR ENGINEER': 'SENIOR ENGINEER (GL)',
  'SR ENGINEER': 'SENIOR ENGINEER (GL)',
  'SR. ENGINEER': 'SENIOR ENGINEER (GL)',
  'DEPUTY MANAGER': 'DEPUTY MANAGER',
  'DY MANAGER': 'DEPUTY MANAGER',
  'DY. MANAGER': 'DEPUTY MANAGER',
  EXECUTIVE: 'EXECUTIVE',
  'ASSISTANT MANAGER': 'ASSISTANT MANAGER',
  'ASST MANAGER': 'ASSISTANT MANAGER',
  'ASST. MANAGER': 'ASSISTANT MANAGER',
  MANAGER: 'MANAGER',
  'SENIOR MANAGER': 'SENIOR MANAGER',
  'SR MANAGER': 'SENIOR MANAGER',
  'SR. MANAGER': 'SENIOR MANAGER',
  'DEPUTY GENERAL MANAGER': 'DEPUTY GENERAL MANAGER',
  DGM: 'DEPUTY GENERAL MANAGER',
  'GENERAL MANAGER': 'GENERAL MANAGER',
  GM: 'GENERAL MANAGER',
  'SENIOR GENERAL MANAGER': 'SENIOR GENERAL MANAGER',
  SGM: 'SENIOR GENERAL MANAGER',
  'VICE PRESIDENT': 'VICE PRESIDENT',
  VP: 'VICE PRESIDENT',
  'SENIOR VICE PRESIDENT': 'SENIOR VICE PRESIDENT',
  SVP: 'SENIOR VICE PRESIDENT',
  'SR VICE PRESIDENT': 'SENIOR VICE PRESIDENT',
  'SR. VICE PRESIDENT': 'SENIOR VICE PRESIDENT'
};

/**
 * Normalizes a designation string (case-insensitive, collapsed whitespace)
 * without altering the stored raw API value.
 */
export function normalizeDesignation(designation: string | null | undefined): string {
  return normalizeWhitespaceAndUpper(designation);
}

/**
 * Converts a raw Employee Master API designation into the UI display label.
 * - OFFICER -> ENGINEER (TL)
 * - SENIOR ENGINEER / SR ENGINEER -> SENIOR ENGINEER (GL)
 * - Recognized abbreviations (DGM, GM, VP, SVP, etc.) -> normalized full label
 * - Other designations are preserved verbatim without unintended remapping.
 */
export function formatDesignationDisplay(designation: string | null | undefined): string {
  const clean = (designation ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) return clean;
  const upper = clean.toUpperCase();
  return KNOWN_CANONICAL_MAP[upper] ?? clean;
}

/**
 * Checks whether a designation/grade qualifies as a candidate for HOD-level approval.
 * NOTE: Designation alone NEVER grants approval authorization; it must always be paired
 * with approved department/PC organizational mapping or an explicit stage assignment.
 */
export function isEligibleHodCandidate(
  designation: string | null | undefined,
  empGrade?: string | null,
  options?: { isApprovedOrgMappedHod?: boolean }
): boolean {
  const d = normalizeDesignation(designation);
  const g = normalizeWhitespaceAndUpper(empGrade);

  if (
    d.includes('APPRENTICE') ||
    d.includes('TRAINEE') ||
    d.includes('OPERATOR') ||
    d.includes('MULTI SKILLED') ||
    d === 'ASSISTANT MANAGER' ||
    d === 'ASST MANAGER' ||
    d === 'DEPUTY MANAGER'
  ) {
    return false;
  }

  if (
    d === 'HOD' ||
    d.includes('HEAD OF DEPARTMENT') ||
    d === 'DEPARTMENT HOD' ||
    d === 'GPS MANAGER/HOD'
  ) {
    return true;
  }

  // Executive / Senior leadership HOD-eligible designations
  if (
    d === 'DEPUTY GENERAL MANAGER' ||
    d === 'DGM' ||
    d === 'GENERAL MANAGER' ||
    d === 'GM' ||
    d === 'SENIOR GENERAL MANAGER' ||
    d === 'SGM' ||
    d === 'VICE PRESIDENT' ||
    d === 'VP' ||
    d === 'SENIOR VICE PRESIDENT' ||
    d === 'SVP' ||
    d === 'MANAGING DIRECTOR' ||
    d === 'DEPUTY MANAGING DIRECTOR' ||
    g === 'Z41' ||
    g === 'Z42' ||
    g === 'Z51' ||
    g === 'Z52' ||
    g === 'Z61' ||
    g === 'Z62' ||
    g === 'MD' ||
    g === 'DMD'
  ) {
    return true;
  }

  // Manager and Senior Manager qualify as HOD ONLY when authorized by approved org mapping
  if (
    options?.isApprovedOrgMappedHod &&
    (d === 'MANAGER' ||
      d === 'SENIOR MANAGER' ||
      d === 'SR MANAGER' ||
      d === 'SR. MANAGER' ||
      g === 'Z32' ||
      g === 'Z33')
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether a designation/grade is managerial for Department Manager roles.
 * Designation text alone does NOT grant workflow permission.
 */
export function isEligibleManagerCandidate(
  designation: string | null | undefined,
  empGrade?: string | null
): boolean {
  const d = normalizeDesignation(designation);
  const g = normalizeWhitespaceAndUpper(empGrade);
  if (d.includes('APPRENTICE') || d.includes('TRAINEE') || d.includes('OPERATOR')) {
    return false;
  }
  return (
    d.includes('MANAGER') ||
    d.includes('HOD') ||
    d.includes('HEAD') ||
    g === 'Z23' ||
    g === 'Z31' ||
    g === 'Z32' ||
    g === 'Z33' ||
    g === 'Z41' ||
    g === 'Z42'
  );
}

/**
 * Returns true if the department is an operational GPS department
 * (seeded GPS or live API PC - GPS / PC AND LOGISTICS GPS / GLOBAL PRODUCTION SYSTEM).
 */
export function isGpsDepartmentNameOrCode(
  code: string | null | undefined,
  name: string | null | undefined
): boolean {
  const c = normalizeDeptToken(code);
  const n = normalizeDeptToken(name);
  if (!c && !n) return false;
  if (c === 'GPS' || c === 'PC GPS') return true;
  return (
    n === 'GPS' ||
    n === 'PC GPS' ||
    n.includes('GLOBAL PRODUCTION SYSTEM') ||
    n.includes('PC AND LOGISTICS GPS') ||
    n.includes('PC LOGISTICS GPS')
  );
}

/**
 * Returns true if the department is the parent PC approval organization
 * ("PC AND LOGISTICS", "PC - PLANNING", etc.) covering PC - GPS requests.
 */
export function isPcParentOrgDepartmentNameOrCode(
  _code: string | null | undefined,
  name: string | null | undefined
): boolean {
  const n = normalizeDeptToken(name);
  if (!n) return false;
  return (
    n === 'PC AND LOGISTICS' ||
    n === 'PC LOGISTICS' ||
    n === 'PC PLANNING' ||
    n.startsWith('PC AND ') ||
    n.startsWith('PC ')
  );
}

/**
 * Determines whether requests from `requestDept` fall inside the PC & Logistics GPS
 * organizational scope accessible to a Department Manager/HOD in `userDept`.
 */
export function isSameOrPcApprovalOrg(
  userDept: Pick<DepartmentRecord, 'id' | 'code' | 'name' | 'isGpsDepartment'>,
  requestDept: Pick<DepartmentRecord, 'id' | 'code' | 'name' | 'isGpsDepartment'>
): boolean {
  if (userDept.id === requestDept.id) return true;
  const userInPcOrg =
    isPcParentOrgDepartmentNameOrCode(userDept.code, userDept.name) ||
    isGpsDepartmentNameOrCode(userDept.code, userDept.name);
  const reqIsPcOrPcGps =
    isPcParentOrgDepartmentNameOrCode(requestDept.code, requestDept.name) ||
    isGpsDepartmentNameOrCode(requestDept.code, requestDept.name);
  return userInPcOrg && reqIsPcOrPcGps;
}

/**
 * Resolves all department IDs an authenticated Department Manager/HOD user is scoped
 * to view under approved mappings and PC and Logistics GPS organization rules.
 */
export function resolveAccessibleDepartmentIdsForApprover(params: {
  userId: string;
  userDepartment: DepartmentRecord;
  allDepartments: DepartmentRecord[];
  mappings: ApprovalMappingRecord[];
}): Set<string> {
  const ids = new Set<string>();
  if (params.userDepartment.id) {
    ids.add(params.userDepartment.id);
  }
  for (const m of params.mappings) {
    if (m.deptManagerId === params.userId || m.deptHodId === params.userId) {
      ids.add(m.departmentId);
    }
  }
  // Parent PC and Logistics Manager/HODs can also view PC - GPS requests
  if (isPcParentOrgDepartmentNameOrCode(params.userDepartment.code, params.userDepartment.name)) {
    for (const dept of params.allDepartments) {
      if (isSameOrPcApprovalOrg(params.userDepartment, dept)) {
        ids.add(dept.id);
      }
    }
  }
  return ids;
}
