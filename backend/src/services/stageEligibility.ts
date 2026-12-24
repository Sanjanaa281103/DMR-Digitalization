import { ApprovalMappingRecord, DepartmentRecord, UserWithDepartment } from '../types/domain';

export interface StageCandidateLike {
  employeeCode: string;
  displayName: string;
  designation: string;
  departmentCode: string;
  departmentName: string;
  empGrade?: string;
  reportingManagerEmpNo?: string;
  hodEmpNo?: string;
}

const NON_APPROVER_DESIGNATION_KEYWORDS = [
  'APPRENTICE',
  'TRAINEE',
  'OPERATOR',
  'MULTI SKILLED',
  'ASSISTANT ENGINEER',
  'MEDICAL ASSISTANT',
  'MALE NURSE',
  'NURSE',
  'SECURITY WORK PERMIT',
  'TRANSLATOR',
  'COMPLIANCE ASSISTANT',
  'NETWORK SUPPORT',
  'L1 - SUPPORT',
  'L1- SUPPORT'
];

const NON_APPROVER_GRADE_PREFIXES = ['AP', 'DT', 'TD', 'TI', 'WT', 'OGT', 'OP', 'AE'];
const NON_APPROVER_EXACT_GRADES = new Set(['NAPI', 'INTD', 'INPT', 'GET', 'CON', 'OTS', 'DS2']);

function normalizeCode(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim().toUpperCase();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return trimmed.replace(/^0+/, '') || '0';
  }
  return trimmed;
}

function normalizeDeptToken(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

/**
 * Applies the company designation mapping (`TL = Engineer`, `GL = Senior Engineer`)
 * while preserving the underlying API/reference designation text.
 */
export function formatDesignationDisplay(designation: string): string {
  const clean = designation.trim();
  if (!clean) return clean;
  const upper = clean.toUpperCase();
  if (
    upper === 'SENIOR ENGINEER' ||
    upper === 'SR ENGINEER' ||
    upper === 'SR. ENGINEER' ||
    upper === 'SENIOR OFFICER'
  ) {
    return `${clean} (GL)`;
  }
  if (upper === 'ENGINEER') {
    return `${clean} (TL)`;
  }
  return clean;
}

export function isNonApproverRole(designation: string, empGrade?: string): boolean {
  const upperDesig = designation.trim().toUpperCase();
  if (NON_APPROVER_DESIGNATION_KEYWORDS.some((kw) => upperDesig.includes(kw))) {
    return true;
  }
  const upperGrade = (empGrade ?? '').trim().toUpperCase();
  if (!upperGrade) return false;
  if (NON_APPROVER_EXACT_GRADES.has(upperGrade)) return true;
  return NON_APPROVER_GRADE_PREFIXES.some((prefix) => upperGrade.startsWith(prefix));
}

function isGpsDepartmentLike(deptCode?: string, deptName?: string): boolean {
  const nameUpper = (deptName ?? '').trim().toUpperCase();
  const codeUpper = (deptCode ?? '').trim().toUpperCase();
  if (!nameUpper && !codeUpper) return false;
  if (
    nameUpper.includes('GPS') ||
    nameUpper.includes('GLOBAL PRODUCTION SYSTEM') ||
    codeUpper === 'GPS'
  ) {
    return true;
  }
  // Parent Production Control departments housing GPS leadership in EMPloy_dump.xlsx (PC - PLANNING, PC AND LOGISTICS)
  return nameUpper.startsWith('PC -') || nameUpper.startsWith('PC AND');
}

function matchesDepartment(
  emp: Pick<StageCandidateLike, 'departmentCode' | 'departmentName'>,
  dept: Pick<DepartmentRecord, 'code' | 'name'>
): boolean {
  const empCode = normalizeCode(emp.departmentCode);
  const deptCode = normalizeCode(dept.code);
  if (empCode && deptCode && empCode === deptCode) {
    return true;
  }
  const empName = normalizeDeptToken(emp.departmentName);
  const deptName = normalizeDeptToken(dept.name);
  if (empName && deptName && (empName === deptName || empName.includes(deptName) || deptName.includes(empName))) {
    return true;
  }
  return false;
}

function matchesStageDesignation(
  stageNumber: 1 | 2 | 3 | 4 | 5,
  designation: string,
  empGrade?: string,
  flags?: {
    isMappedForStage?: boolean;
    isReportingManagerOfDept?: boolean;
    isHodOfDept?: boolean;
  }
): boolean {
  if (flags?.isMappedForStage) {
    return true;
  }
  if (isNonApproverRole(designation, empGrade)) {
    return false;
  }

  const d = designation.trim().toUpperCase();
  const g = (empGrade ?? '').trim().toUpperCase();

  switch (stageNumber) {
    case 1:
      // Stage 1: Requester's Department Manager (plus AM/DM/Senior Manager acting as dept manager or reporting manager)
      if (flags?.isReportingManagerOfDept) return true;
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

    case 2:
      // Stage 2: Requester's Department HOD
      if (flags?.isHodOfDept) return true;
      if (d.includes('ASSISTANT MANAGER') || d.includes('DEPUTY MANAGER')) {
        return false;
      }
      return (
        d.includes('HOD') ||
        d.includes('HEAD') ||
        d.includes('SENIOR MANAGER') ||
        d.includes('GENERAL MANAGER') ||
        d === 'MANAGER' ||
        d.includes('DEPT MANAGER') ||
        d.includes('VICE PRESIDENT') ||
        d.includes('DIRECTOR') ||
        g === 'Z32' ||
        g === 'Z33' ||
        g === 'Z41' ||
        g === 'Z42' ||
        g === 'Z51' ||
        g === 'Z52' ||
        g === 'Z61' ||
        g === 'Z62' ||
        g === 'MD' ||
        g === 'DMD'
      );

    case 3:
      // Stage 3: GPS TL / GL (TL = Engineer [Z10-Z12], GL = Senior Engineer [Z21-Z22], plus Officer/Executive at Z10-Z22 & TL/GL)
      if (d.includes('MANAGER') || d.includes('HOD') || d.includes('HEAD') || d.includes('DIRECTOR')) {
        return false;
      }
      return (
        d === 'ENGINEER' ||
        d.includes('SENIOR ENGINEER') ||
        d.includes('SR ENGINEER') ||
        d.includes('SR. ENGINEER') ||
        d.includes('TEAM LEADER') ||
        d.includes('GROUP LEADER') ||
        /\bTL\b/.test(d) ||
        /\bGL\b/.test(d) ||
        d.includes('TL/GL') ||
        d === 'OFFICER' ||
        d === 'SENIOR OFFICER' ||
        d === 'EXECUTIVE' ||
        g === 'Z10' ||
        g === 'Z11' ||
        g === 'Z12' ||
        g === 'Z21' ||
        g === 'Z22'
      );

    case 4:
      // Stage 4: GPS Deputy Manager (Deputy Manager / DM, or Manager/AM in GPS)
      return (
        d.includes('DEPUTY MANAGER') ||
        d.includes('ASSISTANT MANAGER') ||
        d.includes('SENIOR MANAGER') ||
        d.includes('MANAGER') ||
        /\bDM\b/.test(d) ||
        g === 'Z23' ||
        g === 'Z31' ||
        g === 'Z32' ||
        g === 'Z33'
      );

    case 5:
      // Stage 5: GPS Manager / HOD
      if (d.includes('ASSISTANT MANAGER') || d.includes('DEPUTY MANAGER')) {
        return false;
      }
      return (
        d.includes('HOD') ||
        d.includes('HEAD') ||
        d.includes('SENIOR MANAGER') ||
        d.includes('GENERAL MANAGER') ||
        d.includes('MANAGER') ||
        d.includes('VICE PRESIDENT') ||
        d.includes('DIRECTOR') ||
        g === 'Z32' ||
        g === 'Z33' ||
        g === 'Z41' ||
        g === 'Z42' ||
        g === 'Z51' ||
        g === 'Z52' ||
        g === 'Z61' ||
        g === 'Z62' ||
        g === 'MD' ||
        g === 'DMD'
      );
  }
}

export interface StageEligibilityContext {
  stageNumber: 1 | 2 | 3 | 4 | 5;
  requesterDepartment?: DepartmentRecord | null;
  allEmployees: StageCandidateLike[];
  allUsers: UserWithDepartment[];
  gpsDepartments: DepartmentRecord[];
  requesterMapping?: ApprovalMappingRecord | null;
  gpsMapping?: ApprovalMappingRecord | null;
}

export function buildStageEligibilityFilter(
  ctx: StageEligibilityContext
): (candidate: StageCandidateLike) => boolean {
  const userIdToNormCode = new Map<string, string>(
    ctx.allUsers.map((u) => [u.id, normalizeCode(u.employeeCode)])
  );

  const mappedNormCodesForStage = new Set<string>();
  const addMappedUserId = (userId: string | null | undefined) => {
    if (!userId) return;
    const code = userIdToNormCode.get(userId);
    if (code) mappedNormCodesForStage.add(code);
  };

  if (ctx.stageNumber === 1) addMappedUserId(ctx.requesterMapping?.deptManagerId);
  if (ctx.stageNumber === 2) addMappedUserId(ctx.requesterMapping?.deptHodId);
  if (ctx.stageNumber === 3) {
    for (const id of ctx.gpsMapping?.gpsTlGlIds ?? []) addMappedUserId(id);
    addMappedUserId(ctx.gpsMapping?.gpsTlGlId);
  }
  if (ctx.stageNumber === 4) addMappedUserId(ctx.gpsMapping?.gpsDmId);
  if (ctx.stageNumber === 5) {
    for (const id of ctx.gpsMapping?.gpsHodIds ?? []) addMappedUserId(id);
    addMappedUserId(ctx.gpsMapping?.gpsHodId);
  }

  const deptReportingManagerCodes = new Set<string>();
  const deptHodCodes = new Set<string>();
  if (ctx.requesterDepartment) {
    for (const emp of ctx.allEmployees) {
      if (matchesDepartment(emp, ctx.requesterDepartment)) {
        const rm = normalizeCode(emp.reportingManagerEmpNo);
        const hod = normalizeCode(emp.hodEmpNo);
        if (rm) deptReportingManagerCodes.add(rm);
        if (hod) deptHodCodes.add(hod);
      }
    }
  }

  const gpsReportingManagerCodes = new Set<string>();
  const gpsHodCodes = new Set<string>();
  for (const emp of ctx.allEmployees) {
    const inGps =
      isGpsDepartmentLike(emp.departmentCode, emp.departmentName) ||
      ctx.gpsDepartments.some((d) => matchesDepartment(emp, d));
    if (inGps) {
      const rm = normalizeCode(emp.reportingManagerEmpNo);
      const hod = normalizeCode(emp.hodEmpNo);
      if (rm) gpsReportingManagerCodes.add(rm);
      if (hod) gpsHodCodes.add(hod);
    }
  }

  return (candidate: StageCandidateLike): boolean => {
    const candCode = normalizeCode(candidate.employeeCode);
    const isMappedForStage = Boolean(candCode && mappedNormCodesForStage.has(candCode));
    if (isMappedForStage) {
      return true;
    }

    if (ctx.stageNumber === 1 || ctx.stageNumber === 2) {
      const inRequesterDept = ctx.requesterDepartment
        ? matchesDepartment(candidate, ctx.requesterDepartment)
        : true;
      const isReportingManagerOfDept = Boolean(
        candCode && deptReportingManagerCodes.has(candCode)
      );
      const isHodOfDept = Boolean(candCode && deptHodCodes.has(candCode));

      const deptOk =
        inRequesterDept ||
        (ctx.stageNumber === 1 && isReportingManagerOfDept) ||
        (ctx.stageNumber === 2 && (isHodOfDept || isReportingManagerOfDept));

      if (!deptOk) return false;

      return matchesStageDesignation(ctx.stageNumber, candidate.designation, candidate.empGrade, {
        isMappedForStage,
        isReportingManagerOfDept,
        isHodOfDept
      });
    }

    // Stages 3, 4, 5: GPS department (GPS / PC - GPS / parent PC depts or referenced GPS HOD/RM)
    const inGpsDept =
      isGpsDepartmentLike(candidate.departmentCode, candidate.departmentName) ||
      ctx.gpsDepartments.some((d) => matchesDepartment(candidate, d)) ||
      Boolean(candCode && gpsHodCodes.has(candCode)) ||
      Boolean(candCode && gpsReportingManagerCodes.has(candCode));

    if (!inGpsDept) return false;

    return matchesStageDesignation(ctx.stageNumber, candidate.designation, candidate.empGrade, {
      isMappedForStage,
      isHodOfDept: Boolean(candCode && gpsHodCodes.has(candCode)),
      isReportingManagerOfDept: Boolean(candCode && gpsReportingManagerCodes.has(candCode))
    });
  };
}

export function isUserEligibleForStage(
  user: UserWithDepartment,
  ctx: StageEligibilityContext
): boolean {
  const predicate = buildStageEligibilityFilter(ctx);
  const matchingEmp = ctx.allEmployees.find(
    (e) => normalizeCode(e.employeeCode) === normalizeCode(user.employeeCode)
  );
  return predicate({
    employeeCode: user.employeeCode,
    displayName: user.displayName,
    designation: matchingEmp?.designation || user.roleTitle,
    departmentCode: matchingEmp?.departmentCode || user.department?.code || '',
    departmentName: matchingEmp?.departmentName || user.department?.name || '',
    empGrade: matchingEmp?.empGrade,
    reportingManagerEmpNo: matchingEmp?.reportingManagerEmpNo,
    hodEmpNo: matchingEmp?.hodEmpNo
  });
}
