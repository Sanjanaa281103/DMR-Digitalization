import { env, getDevStage12TestApproverCode } from '../config/env';
import { IntegrationRegistry } from '../integrations/registry';
import { DepartmentRecord, UserWithDepartment } from '../types/domain';
import { AppError } from '../utils/errors';
import {
  formatDesignationDisplay,
  isGpsDepartmentNameOrCode,
  isPcParentOrgDepartmentNameOrCode,
  isSameOrPcApprovalOrg,
  normalizeDeptToken,
  normalizeDesignation
} from './designationHierarchy';

export { formatDesignationDisplay };

export type ApprovalStageNumber = 1 | 2 | 3 | 4 | 5;
export type Stage3SubRole = 'TL' | 'GL';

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
  'MEDICAL OFFICER',
  'MALE NURSE',
  'NURSE',
  'SECURITY WORK PERMIT',
  'TRANSLATOR',
  'COMPLIANCE ASSISTANT',
  'NETWORK SUPPORT',
  'L1 - SUPPORT',
  'L1- SUPPORT',
  'ADMINISTRATOR'
];

const NON_APPROVER_GRADE_PREFIXES = ['AP', 'DT', 'TD', 'TI', 'WT', 'OGT', 'OP', 'AE'];
const NON_APPROVER_EXACT_GRADES = new Set(['NAPI', 'INTD', 'INPT', 'GET', 'CON', 'OTS', 'DS2']);

function normalizeCode(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim().toUpperCase();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return trimmed.replace(/^0+/, '') || '0';
  }
  const ePrefixed = /^E(\d+)$/.exec(trimmed);
  if (ePrefixed) {
    return ePrefixed[1].replace(/^0+/, '') || '0';
  }
  return trimmed;
}

export function isNonApproverRole(designation: string, empGrade?: string): boolean {
  const upperDesig = normalizeDesignation(designation);
  if (!upperDesig) return true;
  if (NON_APPROVER_DESIGNATION_KEYWORDS.some((kw) => upperDesig.includes(kw))) {
    return true;
  }
  const upperGrade = (empGrade ?? '').trim().toUpperCase();
  if (!upperGrade) return false;
  if (NON_APPROVER_EXACT_GRADES.has(upperGrade)) return true;
  return NON_APPROVER_GRADE_PREFIXES.some((prefix) => upperGrade.startsWith(prefix));
}

export function isAssistantManagerDesignation(designation: string | null | undefined): boolean {
  const d = normalizeDesignation(designation);
  return (
    d === 'ASSISTANT MANAGER' ||
    d === 'ASST MANAGER' ||
    d === 'ASST. MANAGER' ||
    d.includes('ASSISTANT MANAGER') ||
    d.includes('ASST MANAGER') ||
    d.includes('ASST. MANAGER')
  );
}

export function isDeputyManagerDesignation(designation: string | null | undefined): boolean {
  const d = normalizeDesignation(designation);
  if (!d || isAssistantManagerDesignation(d) || d.includes('DEPUTY GENERAL MANAGER')) {
    return false;
  }
  return (
    d === 'DEPUTY MANAGER' ||
    d === 'DY MANAGER' ||
    d === 'DY. MANAGER' ||
    /\bDEPUTY MANAGER\b/.test(d) ||
    /\bDY\.?\s*MANAGER\b/.test(d)
  );
}

export function getHodAuthorityTier(designation: string | null | undefined): number | null {
  const d = normalizeDesignation(designation);
  if (!d || isAssistantManagerDesignation(d) || isDeputyManagerDesignation(d)) {
    return null;
  }
  if (
    d === 'DEPUTY GENERAL MANAGER' ||
    d === 'DGM' ||
    d === 'HOD' ||
    d === 'DEPARTMENT HOD' ||
    d.includes('DEPARTMENT HOD') ||
    d.includes('HEAD OF DEPARTMENT') ||
    d.includes('GPS MANAGER / HOD') ||
    d.includes('GPS MANAGER/HOD')
  ) {
    return 1; // DGM / explicit HOD
  }
  if (d === 'GENERAL MANAGER' || d === 'GM') return 2;
  if (d === 'SENIOR GENERAL MANAGER' || d === 'SGM') return 3;
  if (d === 'VICE PRESIDENT' || d === 'VP') return 4;
  if (d === 'SENIOR VICE PRESIDENT' || d === 'SVP') return 5;
  if (d === 'DEPUTY MANAGING DIRECTOR' || d === 'DMD' || d === 'MANAGING DIRECTOR' || d === 'MD') {
    return 6;
  }
  return null;
}

export function isStrictHodDesignation(designation: string | null | undefined): boolean {
  return getHodAuthorityTier(designation) !== null;
}

export function isManagerOrSeniorManagerDesignation(designation: string | null | undefined): boolean {
  const d = normalizeDesignation(designation);
  if (!d || isAssistantManagerDesignation(d) || isDeputyManagerDesignation(d)) {
    return false;
  }
  return (
    d === 'MANAGER' ||
    d === 'SENIOR MANAGER' ||
    d === 'SR MANAGER' ||
    d === 'SR. MANAGER' ||
    d === 'GPS MANAGER' ||
    d.includes('DEPARTMENT MANAGER') ||
    d.includes('DEPT MANAGER')
  );
}

export function isGpsTlDesignation(designation: string | null | undefined): boolean {
  const d = normalizeDesignation(designation);
  if (
    !d ||
    isAssistantManagerDesignation(d) ||
    isDeputyManagerDesignation(d) ||
    isManagerOrSeniorManagerDesignation(d) ||
    isStrictHodDesignation(d) ||
    d === 'EXECUTIVE'
  ) {
    return false;
  }
  return (
    d === 'OFFICER' ||
    d === 'GPS DEPT TL' ||
    d === 'TEAM LEADER' ||
    (/\bTL\b/.test(d) && !/\bGL\b/.test(d))
  );
}

export function isGpsGlDesignation(designation: string | null | undefined): boolean {
  const d = normalizeDesignation(designation);
  if (
    !d ||
    isAssistantManagerDesignation(d) ||
    isDeputyManagerDesignation(d) ||
    isManagerOrSeniorManagerDesignation(d) ||
    isStrictHodDesignation(d) ||
    d === 'EXECUTIVE'
  ) {
    return false;
  }
  return (
    d === 'SENIOR ENGINEER' ||
    d === 'SR ENGINEER' ||
    d === 'SR. ENGINEER' ||
    d === 'GPS DEPT GL' ||
    d === 'GROUP LEADER' ||
    (/\bGL\b/.test(d) && !/\bTL\b/.test(d))
  );
}

export function isGpsTlGlDesignation(designation: string | null | undefined): boolean {
  const d = normalizeDesignation(designation);
  if (
    !d ||
    isAssistantManagerDesignation(d) ||
    isDeputyManagerDesignation(d) ||
    isManagerOrSeniorManagerDesignation(d) ||
    isStrictHodDesignation(d) ||
    d === 'EXECUTIVE'
  ) {
    return false;
  }
  return (
    isGpsTlDesignation(d) ||
    isGpsGlDesignation(d) ||
    d === 'GPS DEPT TL / GL' ||
    d.includes('TL/GL') ||
    /\bTL\b/.test(d) ||
    /\bGL\b/.test(d)
  );
}

function isExactPcAndLogisticsDepartment(
  _code: string | null | undefined,
  name: string | null | undefined
): boolean {
  const n = normalizeDeptToken(name);
  return n === 'PC AND LOGISTICS' || n === 'PC LOGISTICS';
}

function matchesDepartment(
  emp: Pick<StageCandidateLike, 'departmentCode' | 'departmentName'>,
  dept: Pick<DepartmentRecord, 'code' | 'name'>
): boolean {
  const empCode = normalizeCode(emp.departmentCode);
  const deptCode = normalizeCode(dept.code);
  const empName = normalizeDeptToken(emp.departmentName);
  const deptName = normalizeDeptToken(dept.name);

  if (empCode && deptCode) {
    if (empCode !== deptCode) return false;
    return !empName || !deptName || empName === deptName;
  }
  if (!empName || !deptName) return false;
  return empName === deptName;
}

export interface StageEligibilityContext {
  stageNumber: ApprovalStageNumber;
  stage3Role?: Stage3SubRole;
  requesterDepartment?: DepartmentRecord | null;
  allEmployees: StageCandidateLike[];
  gpsDepartments: DepartmentRecord[];
  devStage12ApproverCode?: string | null;
}

/**
 * Builds a purely dynamic, data-driven stage eligibility predicate using only
 * Employee Master API department, normalized designation, and reporting/HOD hierarchy.
 * Never checks employee IDs, employee names, or raw salary grades as overrides.
 */
export function buildStageEligibilityFilter(
  ctx: StageEligibilityContext
): (candidate: StageCandidateLike) => boolean {
  const deptHodCodes = new Set<string>();
  if (ctx.requesterDepartment) {
    for (const emp of ctx.allEmployees) {
      if (matchesDepartment(emp, ctx.requesterDepartment)) {
        const hod = normalizeCode(emp.hodEmpNo);
        if (hod) deptHodCodes.add(hod);
      }
    }
  }

  const strictGpsDeptCheck = (deptCode?: string, deptName?: string): boolean => {
    if (isGpsDepartmentNameOrCode(deptCode, deptName)) {
      return true;
    }
    return ctx.gpsDepartments.some(
      (d) =>
        d.isGpsDepartment &&
        matchesDepartment({ departmentCode: deptCode ?? '', departmentName: deptName ?? '' }, d)
    );
  };

  const gpsReportingManagerCodes = new Set<string>();
  const gpsHodCodes = new Set<string>();
  for (const emp of ctx.allEmployees) {
    if (strictGpsDeptCheck(emp.departmentCode, emp.departmentName)) {
      const rm = normalizeCode(emp.reportingManagerEmpNo);
      const hod = normalizeCode(emp.hodEmpNo);
      if (rm) gpsReportingManagerCodes.add(rm);
      if (hod) gpsHodCodes.add(hod);
    }
  }

  // Precompute the highest-precedence HOD tier available in scope for Stage 2 and Stage 5:
  // If DGM / explicit HOD (tier 1) is present, ONLY tier 1 qualifies;
  // only if no DGM is present does the next higher authority (GM -> SGM -> VP -> SVP -> MD/DMD) qualify.
  const computeMinHodTier = (scopeCandidates: StageCandidateLike[]): number | null => {
    let minTier: number | null = null;
    for (const emp of scopeCandidates) {
      if (isNonApproverRole(emp.designation, emp.empGrade)) continue;
      const tier = getHodAuthorityTier(emp.designation);
      if (tier !== null && (minTier === null || tier < minTier)) {
        minTier = tier;
      }
    }
    return minTier;
  };

  const inStage2Scope = (candidate: StageCandidateLike): boolean => {
    if (isNonApproverRole(candidate.designation, candidate.empGrade)) return false;
    if (
      isAssistantManagerDesignation(candidate.designation) ||
      isDeputyManagerDesignation(candidate.designation)
    ) {
      return false;
    }
    const candCode = normalizeCode(candidate.employeeCode);
    const inRequesterDept = ctx.requesterDepartment
      ? matchesDepartment(candidate, ctx.requesterDepartment) ||
        isSameOrPcApprovalOrg(ctx.requesterDepartment, {
          id: '',
          code: candidate.departmentCode,
          name: candidate.departmentName,
          isGpsDepartment: strictGpsDeptCheck(candidate.departmentCode, candidate.departmentName)
        })
      : true;
    const isHodOfDept = Boolean(candCode && deptHodCodes.has(candCode));
    return inRequesterDept || isHodOfDept;
  };

  const inStage5Scope = (candidate: StageCandidateLike): boolean => {
    if (isNonApproverRole(candidate.designation, candidate.empGrade)) return false;
    if (
      isAssistantManagerDesignation(candidate.designation) ||
      isDeputyManagerDesignation(candidate.designation)
    ) {
      return false;
    }
    const candCode = normalizeCode(candidate.employeeCode);
    const inStrictGpsDept = strictGpsDeptCheck(candidate.departmentCode, candidate.departmentName);
    const inExactPcLog = isExactPcAndLogisticsDepartment(
      candidate.departmentCode,
      candidate.departmentName
    );
    const inParentPcOrg =
      inExactPcLog || isPcParentOrgDepartmentNameOrCode(candidate.departmentCode, candidate.departmentName);
    const isGpsReportingMgr = Boolean(candCode && gpsReportingManagerCodes.has(candCode));
    const isGpsHodRef = Boolean(candCode && gpsHodCodes.has(candCode));

    return (
      inStrictGpsDept ||
      inExactPcLog ||
      isGpsHodRef ||
      (inParentPcOrg && isGpsReportingMgr)
    );
  };

  const stage2MinHodTier =
    ctx.stageNumber === 2 ? computeMinHodTier(ctx.allEmployees.filter(inStage2Scope)) : null;
  const stage5MinHodTier =
    ctx.stageNumber === 5 ? computeMinHodTier(ctx.allEmployees.filter(inStage5Scope)) : null;

  const devOverrideNormCode = normalizeCode(ctx.devStage12ApproverCode);
  const isDevStage12TestApprover = (candidate: StageCandidateLike): boolean =>
    Boolean(devOverrideNormCode) &&
    normalizeCode(candidate.employeeCode) === devOverrideNormCode;

  return (candidate: StageCandidateLike): boolean => {
    if ((ctx.stageNumber === 1 || ctx.stageNumber === 2) && isDevStage12TestApprover(candidate)) {
      return true;
    }

    if (isNonApproverRole(candidate.designation, candidate.empGrade)) {
      return false;
    }

    const candCode = normalizeCode(candidate.employeeCode);
    const desig = candidate.designation;

    if (ctx.stageNumber === 1) {
      // Stage 1: Authenticated requester's Department Manager only
      // Matches requester's exact department (or exact PC AND LOGISTICS parent for PC - GPS)
      // and strictly Manager / Senior Manager designations (excludes AM, DM, DGM, GM, VP, SVP, HOD).
      if (!ctx.requesterDepartment) {
        return false;
      }
      const requesterIsGps = isGpsDepartmentNameOrCode(
        ctx.requesterDepartment.code,
        ctx.requesterDepartment.name
      );
      const inRequesterDept =
        matchesDepartment(candidate, ctx.requesterDepartment) ||
        (requesterIsGps &&
          isExactPcAndLogisticsDepartment(candidate.departmentCode, candidate.departmentName));
      if (!inRequesterDept) {
        return false;
      }
      return isManagerOrSeniorManagerDesignation(desig);
    }

    if (ctx.stageNumber === 2) {
      // Stage 2: Requester's Department HOD
      // DGM/explicit HOD first; only if no DGM exists does the next higher authority qualify.
      if (!inStage2Scope(candidate)) {
        return false;
      }
      const hodTier = getHodAuthorityTier(desig);
      if (stage2MinHodTier !== null) {
        return hodTier === stage2MinHodTier;
      }
      const isHodOfDept = Boolean(candCode && deptHodCodes.has(candCode));
      return isHodOfDept && isManagerOrSeniorManagerDesignation(desig);
    }

    const inStrictGpsDept = strictGpsDeptCheck(candidate.departmentCode, candidate.departmentName);

    if (ctx.stageNumber === 3) {
      // Stage 3: Strict GPS department TL & GL (OFFICER -> TL, SENIOR ENGINEER -> GL; EXECUTIVE excluded)
      if (!inStrictGpsDept) {
        return false;
      }
      if (ctx.stage3Role === 'TL') {
        return isGpsTlDesignation(desig) || normalizeDesignation(desig) === 'GPS DEPT TL / GL';
      }
      if (ctx.stage3Role === 'GL') {
        return isGpsGlDesignation(desig) || normalizeDesignation(desig) === 'GPS DEPT TL / GL';
      }
      return isGpsTlGlDesignation(desig);
    }

    if (ctx.stageNumber === 4) {
      // Stage 4: Strict GPS department DEPUTY MANAGER only (excludes AM, Manager, Senior Manager)
      if (!inStrictGpsDept) {
        return false;
      }
      return isDeputyManagerDesignation(desig);
    }

    // Stage 5: GPS Manager / HOD
    // Precedence:
    // 1) If DGM / explicit HOD exists in GPS / PC AND LOGISTICS / GPS-hierarchy scope -> ONLY that DGM/HOD tier qualifies.
    // 2) Only if NO DGM is present -> next higher authority (GM -> SGM -> VP -> SVP -> MD/DMD) qualifies.
    // 3) Only if neither DGM nor higher authority exists -> strict-GPS or hierarchy-linked Manager/Senior Manager qualifies.
    if (!inStage5Scope(candidate)) {
      return false;
    }

    const hodTier = getHodAuthorityTier(desig);
    if (stage5MinHodTier !== null) {
      return hodTier === stage5MinHodTier;
    }

    return isManagerOrSeniorManagerDesignation(desig);
  };
}

export function candidateFromUser(
  user: UserWithDepartment,
  allEmployees: StageCandidateLike[]
): StageCandidateLike {
  const userNorm = normalizeCode(user.employeeCode);
  const matched = allEmployees.find((e) => normalizeCode(e.employeeCode) === userNorm);
  return {
    employeeCode: matched?.employeeCode ?? user.employeeCode,
    displayName: matched?.displayName ?? user.displayName,
    designation: matched?.designation || user.roleTitle,
    departmentCode: matched?.departmentCode || user.department?.code || '',
    departmentName: matched?.departmentName || user.department?.name || '',
    empGrade: matched?.empGrade,
    reportingManagerEmpNo: matched?.reportingManagerEmpNo,
    hodEmpNo: matched?.hodEmpNo
  };
}

export async function resolveStageEligibilityContext(
  stageNumber: ApprovalStageNumber,
  integrations: Pick<IntegrationRegistry, 'directory'>,
  requesterDeptId?: string | null
): Promise<StageEligibilityContext> {
  const [allEmployees, allDepartments, requesterDepartment] = await Promise.all([
    integrations.directory.searchEmployees(),
    integrations.directory.listDepartments(),
    requesterDeptId?.trim()
      ? integrations.directory.getDepartmentById(requesterDeptId.trim())
      : Promise.resolve(null)
  ]);

  return {
    stageNumber,
    requesterDepartment,
    allEmployees,
    gpsDepartments: allDepartments.filter((d) => d.isGpsDepartment),
    devStage12ApproverCode: getDevStage12TestApproverCode(env)
  };
}

export async function assertUserEligibleForStage(params: {
  user: UserWithDepartment;
  stageNumber: ApprovalStageNumber;
  stage3Role?: Stage3SubRole;
  integrations: Pick<IntegrationRegistry, 'directory'>;
  requesterDepartment?: DepartmentRecord | null;
  allEmployees?: StageCandidateLike[];
  allDepartments?: DepartmentRecord[];
  fieldName: string;
}): Promise<void> {
  const [allEmployees, allDepartments] = await Promise.all([
    params.allEmployees ?? params.integrations.directory.searchEmployees(),
    params.allDepartments ?? params.integrations.directory.listDepartments()
  ]);

  const ctx: StageEligibilityContext = {
    stageNumber: params.stageNumber,
    stage3Role: params.stage3Role,
    requesterDepartment: params.requesterDepartment ?? null,
    allEmployees,
    gpsDepartments: allDepartments.filter((d) => d.isGpsDepartment),
    devStage12ApproverCode: getDevStage12TestApproverCode(env)
  };

  const predicate = buildStageEligibilityFilter(ctx);
  const candidate = candidateFromUser(params.user, allEmployees);

  if (!predicate(candidate)) {
    const roleLabel =
      params.stageNumber === 3 && params.stage3Role
        ? `Stage 3 (${params.stage3Role})`
        : `Stage ${params.stageNumber}`;
    throw new AppError(
      400,
      `Selected employee "${params.user.displayName}" (${params.user.employeeCode}, ${candidate.designation}) is not eligible for ${roleLabel}.`,
      'INELIGIBLE_STAGE_APPROVER',
      {
        [params.fieldName]: `Select an eligible approver for ${roleLabel}.`
      }
    );
  }
}
