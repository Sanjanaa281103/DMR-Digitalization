import { z } from 'zod';
import { env } from '../../config/env';
import { IDataRepository } from '../../repositories/types';
import {
  formatDesignationDisplay,
  isEligibleHodCandidate,
  isGpsDepartmentNameOrCode,
  isPcParentOrgDepartmentNameOrCode
} from '../../services/designationHierarchy';
import { DepartmentRecord, SystemRole, UserWithDepartment } from '../../types/domain';
import { AppError } from '../../utils/errors';
import { DirectoryEmployeeOption, IEmployeeDirectoryService } from '../interfaces';

export interface ApiEmployeeDirectoryOptions {
  apiUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxPages?: number;
  fetchFn?: typeof fetch;
}

export interface DirectoryApiEmployeeRecord {
  empNo: string;
  empName: string;
  empGrade: string;
  designation: string;
  departmentCode: string;
  departmentName: string;
  mailId: string;
  reportingManagerEmpNo: string;
  reportingManager: string;
  hodEmpNo: string;
  hod: string;
}

interface RawDirectoryResponse {
  data?: unknown;
  next?: unknown;
  nextPage?: unknown;
  next_page?: unknown;
  next_page_url?: unknown;
  totalPages?: unknown;
  total_pages?: unknown;
  last_page?: unknown;
  hasMore?: unknown;
  has_more?: unknown;
  total?: unknown;
  totalCount?: unknown;
  total_records?: unknown;
  links?: { next?: unknown } | null;
}

const emailSchema = z.string().trim().email();

function readRowField(row: Record<string, unknown>, candidates: string[]): string {
  for (const key of candidates) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      return String(row[key]).trim();
    }
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of candidates) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null) {
      return String(val).trim();
    }
  }
  return '';
}

function parseOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isDigitsOnly(value: string): boolean {
  return /^\d+$/.test(value);
}

function stripLeadingZeros(value: string): string {
  return value.replace(/^0+/, '') || '0';
}

/**
 * Production Employee Directory adapter querying the IT Employee Details API
 * (`API_EMP_DETAILS_DMR`) and synchronizing authenticated user/department
 * records into the application database (`IDataRepository`).
 *
 * NOTE: Directory lookup NEVER replaces password/credential verification.
 */
export class ApiEmployeeDirectoryService implements IEmployeeDirectoryService {
  readonly adapterName = 'ApiEmployeeDirectoryService (IT Employee Details API)';
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly maxPages: number;
  private readonly fetchFn: typeof fetch;
  private cachedEmployees: { items: DirectoryApiEmployeeRecord[]; expiresAt: number } | null = null;
  private inFlightFetch: Promise<DirectoryApiEmployeeRecord[]> | null = null;

  constructor(
    private readonly repo: IDataRepository,
    options?: ApiEmployeeDirectoryOptions
  ) {
    this.apiUrl = (options?.apiUrl ?? env.DIRECTORY_API_URL ?? '').trim();
    this.apiKey = (options?.apiKey ?? env.DIRECTORY_API_KEY ?? '').trim();
    this.timeoutMs = options?.timeoutMs ?? env.DIRECTORY_API_TIMEOUT_MS;
    this.cacheTtlMs = options?.cacheTtlMs ?? env.DIRECTORY_CACHE_TTL_MS;
    this.maxPages = options?.maxPages ?? env.DIRECTORY_API_MAX_PAGES ?? 100;
    this.fetchFn = options?.fetchFn ?? fetch;

    if (!this.apiUrl) {
      throw new AppError(
        500,
        'Employee Directory API configuration error: DIRECTORY_API_URL is required when DIRECTORY_ADAPTER="api".',
        'DIRECTORY_CONFIG_ERROR'
      );
    }
    try {
      const parsed = new URL(this.apiUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      throw new AppError(
        500,
        'Employee Directory API configuration error: DIRECTORY_API_URL must be a valid HTTP/HTTPS URL.',
        'DIRECTORY_CONFIG_ERROR'
      );
    }
  }

  private mapRow(raw: unknown): DirectoryApiEmployeeRecord | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    const row = raw as Record<string, unknown>;
    const empNo = readRowField(row, ['EMP_NO', 'EMPNO', 'employeeCode', 'EMPLOYEE_ID']);
    if (!empNo) {
      return null;
    }

    return {
      empNo,
      empName: readRowField(row, ['EMP_NAME', 'EMPNAME', 'displayName', 'NAME']),
      empGrade: readRowField(row, ['EMP_GRADE', 'GRADE']),
      designation: readRowField(row, ['DESIGNATION', 'ROLE_TITLE', 'roleTitle']),
      departmentCode: readRowField(row, ['DEPARTMENT', 'DEPT_CODE', 'DEPARTMENT_CODE']),
      departmentName: readRowField(row, ['DEPARTMENTNAME', 'DEPARTMENT_NAME', 'DEPT_NAME']),
      mailId: readRowField(row, ['MAILID', 'MAIL_ID', 'EMAIL', 'email']),
      reportingManagerEmpNo: readRowField(row, ['REPORTING_MANAGERNO', 'REPORTING_MANAGER_NO', 'REPORTING_MANAGEREMPNO', 'REPORTING_MANAGER_EMP_NO']),
      reportingManager: readRowField(row, ['REPORTING_MANAGER']),
      hodEmpNo: readRowField(row, ['HOD_NO', 'HODNO', 'HOD_EMPNO', 'HOD_EMP_NO']),
      hod: readRowField(row, ['HOD'])
    };
  }

  private resolveNextPageUrl(params: {
    currentUrl: string;
    body: RawDirectoryResponse;
    pageIndex: number;
    rawRowCount: number;
    totalAccumulatedRawRows: number;
  }): string | null {
    const { currentUrl, body, pageIndex, rawRowCount, totalAccumulatedRawRows } = params;

    const explicitNextLink =
      (typeof body.next === 'string' && body.next.trim()) ||
      (typeof body.next_page_url === 'string' && body.next_page_url.trim()) ||
      (typeof body.links?.next === 'string' && body.links.next.trim()) ||
      '';
    if (explicitNextLink) {
      try {
        return new URL(explicitNextLink, currentUrl).toString();
      } catch {
        return null;
      }
    }

    const totalPages = parseOptionalNumber(body.totalPages ?? body.total_pages ?? body.last_page);
    if (totalPages !== null) {
      if (pageIndex >= totalPages) return null;
      const nextUrl = new URL(currentUrl);
      nextUrl.searchParams.set('page', String(pageIndex + 1));
      return nextUrl.toString();
    }

    const hasMore = body.hasMore ?? body.has_more;
    if (typeof hasMore === 'boolean') {
      if (!hasMore) return null;
      const explicitNextPage = parseOptionalNumber(body.nextPage ?? body.next_page);
      const nextUrl = new URL(currentUrl);
      nextUrl.searchParams.set('page', String(explicitNextPage ?? pageIndex + 1));
      return nextUrl.toString();
    }

    const totalRecords = parseOptionalNumber(body.total ?? body.totalCount ?? body.total_records);
    if (totalRecords !== null) {
      if (totalAccumulatedRawRows >= totalRecords || rawRowCount === 0) {
        return null;
      }
      const nextUrl = new URL(currentUrl);
      nextUrl.searchParams.set('page', String(pageIndex + 1));
      return nextUrl.toString();
    }

    const parsedCurrent = new URL(currentUrl);
    if (parsedCurrent.searchParams.has('page') && rawRowCount > 0) {
      parsedCurrent.searchParams.set('page', String(pageIndex + 1));
      return parsedCurrent.toString();
    }

    return null;
  }

  private async fetchPage(url: string): Promise<RawDirectoryResponse> {
    const headers: Record<string, string> = {
      Accept: 'application/json'
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new AppError(
        isTimeout ? 504 : 502,
        isTimeout
          ? 'Employee Details API request timed out. Please verify network connectivity or retry.'
          : 'Unable to reach the Employee Details API. Please check network/firewall connectivity.',
        isTimeout ? 'DIRECTORY_TIMEOUT' : 'DIRECTORY_UNAVAILABLE'
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        502,
        'Employee Details API authentication failed. Please verify DIRECTORY_API_KEY on the server.',
        'DIRECTORY_AUTH_ERROR'
      );
    }

    if (!response.ok) {
      throw new AppError(
        502,
        `Employee Details API returned HTTP ${response.status}.`,
        'DIRECTORY_UNAVAILABLE'
      );
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new AppError(
        502,
        'Employee Details API returned an invalid non-JSON response.',
        'DIRECTORY_INVALID_RESPONSE'
      );
    }

    if (Array.isArray(parsed)) {
      return { data: parsed };
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as RawDirectoryResponse).data)) {
      throw new AppError(
        502,
        'Employee Details API response did not contain the expected "data" array.',
        'DIRECTORY_INVALID_RESPONSE'
      );
    }

    return parsed as RawDirectoryResponse;
  }

  private async fetchAllEmployees(): Promise<DirectoryApiEmployeeRecord[]> {
    const now = Date.now();
    if (this.cacheTtlMs > 0 && this.cachedEmployees) {
      if (this.cachedEmployees.expiresAt > now) {
        return this.cachedEmployees.items;
      }
      // Stale-while-revalidate: serve cached employees immediately and refresh in the background
      if (!this.inFlightFetch) {
        void this.startEmployeesFetch().catch((err) => {
          console.error('[Employee Directory API Background Refresh Failed]', {
            error: err instanceof Error ? err.message : String(err)
          });
        });
      }
      return this.cachedEmployees.items;
    }
    if (this.inFlightFetch) {
      return this.inFlightFetch;
    }
    return this.startEmployeesFetch();
  }

  private startEmployeesFetch(): Promise<DirectoryApiEmployeeRecord[]> {
    let promise: Promise<DirectoryApiEmployeeRecord[]>;
    promise = (async () => {
      const items: DirectoryApiEmployeeRecord[] = [];
      const visitedUrls = new Set<string>();

      const initialUrl = new URL(this.apiUrl);
      const initialPageParam = parseOptionalNumber(initialUrl.searchParams.get('page'));
      let pageIndex = initialPageParam && initialPageParam > 0 ? initialPageParam : 1;
      let nextUrl: string | null = initialUrl.toString();
      let totalAccumulatedRawRows = 0;
      let previousPageSignature: string | null = null;

      while (nextUrl && !visitedUrls.has(nextUrl) && visitedUrls.size < this.maxPages) {
        visitedUrls.add(nextUrl);
        const body = await this.fetchPage(nextUrl);
        const rawRows = Array.isArray(body.data) ? body.data : [];

        // If the server ignores `?page=N` and repeats the exact same page payload, stop cleanly
        const currentSignature = JSON.stringify(rawRows);
        if (pageIndex > 1 && rawRows.length > 0 && currentSignature === previousPageSignature) {
          break;
        }
        previousPageSignature = currentSignature;
        totalAccumulatedRawRows += rawRows.length;

        for (const raw of rawRows) {
          const mapped = this.mapRow(raw);
          if (mapped) {
            items.push(mapped);
          }
        }

        nextUrl = this.resolveNextPageUrl({
          currentUrl: nextUrl,
          body,
          pageIndex,
          rawRowCount: rawRows.length,
          totalAccumulatedRawRows
        });
        pageIndex += 1;
      }

      if (nextUrl && !visitedUrls.has(nextUrl) && visitedUrls.size >= this.maxPages) {
        const truncatedNextUrl = nextUrl;
        const safeNextUrl = (() => {
          try {
            const parsed = new URL(truncatedNextUrl);
            const page = parsed.searchParams.get('page');
            return `${parsed.origin}${parsed.pathname}${page ? `?page=${page}` : ''}`;
          } catch {
            return 'invalid-url';
          }
        })();
        console.error('[Employee Directory API Pagination Truncated]', {
          maxPages: this.maxPages,
          pagesFetched: visitedUrls.size,
          employeesLoaded: items.length,
          nextUrl: safeNextUrl
        });
      }

      if (this.cacheTtlMs > 0) {
        this.cachedEmployees = {
          items,
          expiresAt: Date.now() + this.cacheTtlMs
        };
      }
      return items;
    })().finally(() => {
      if (this.inFlightFetch === promise) {
        this.inFlightFetch = null;
      }
    });

    this.inFlightFetch = promise;
    return promise;
  }

  private findMatchingEmployee(
    employees: DirectoryApiEmployeeRecord[],
    rawEmployeeCode: string
  ): DirectoryApiEmployeeRecord | null {
    const trimmed = rawEmployeeCode.trim();
    if (!trimmed) return null;
    const upper = trimmed.toUpperCase();

    const exactMatches = employees.filter((e) => e.empNo.trim().toUpperCase() === upper);
    if (exactMatches.length > 1) {
      throw new AppError(
        409,
        `Multiple employee records matched Employee ID "${trimmed}" in the Employee Details API. Contact an administrator to resolve duplicate directory records.`,
        'DUPLICATE_EMPLOYEE_RECORD'
      );
    }
    if (exactMatches.length === 1) {
      return exactMatches[0];
    }

    const digitTarget = isDigitsOnly(trimmed)
      ? trimmed
      : /^E(\d+)$/i.test(trimmed)
      ? trimmed.slice(1)
      : null;

    if (digitTarget) {
      const normalizedTarget = stripLeadingZeros(digitTarget);
      const numericMatches = employees.filter((e) => {
        const rawCode = e.empNo.trim();
        const codeDigits = isDigitsOnly(rawCode)
          ? rawCode
          : /^E(\d+)$/i.test(rawCode)
          ? rawCode.slice(1)
          : null;
        return Boolean(codeDigits) && stripLeadingZeros(codeDigits!) === normalizedTarget;
      });
      if (numericMatches.length > 1) {
        throw new AppError(
          409,
          `Multiple employee records matched Employee ID "${trimmed}" in the Employee Details API. Contact an administrator to resolve duplicate directory records.`,
          'DUPLICATE_EMPLOYEE_RECORD'
        );
      }
      if (numericMatches.length === 1) {
        return numericMatches[0];
      }
    }

    return null;
  }

  async listDepartments(): Promise<DepartmentRecord[]> {
    return this.repo.listDepartments();
  }

  async getDepartmentById(id: string): Promise<DepartmentRecord | null> {
    return this.repo.getDepartmentById(id);
  }

  async listUsers(): Promise<UserWithDepartment[]> {
    return this.repo.listUsers();
  }

  async searchEmployees(query?: string): Promise<DirectoryEmployeeOption[]> {
    const employees = await this.fetchAllEmployees();
    const seenCodes = new Set<string>();
    const options: DirectoryEmployeeOption[] = [];

    for (const emp of employees) {
      if (!emp.empName || !emailSchema.safeParse(emp.mailId).success) {
        continue;
      }
      const key = emp.empNo.trim().toUpperCase();
      if (seenCodes.has(key)) {
        continue;
      }
      seenCodes.add(key);
      const designation = emp.designation || emp.empGrade || 'Employee';
      options.push({
        employeeCode: emp.empNo,
        displayName: emp.empName,
        designation,
        designationDisplay: formatDesignationDisplay(designation),
        empGrade: emp.empGrade || undefined,
        departmentCode: emp.departmentCode || '',
        departmentName: emp.departmentName || emp.departmentCode || '',
        email: emp.mailId,
        reportingManagerEmpNo: emp.reportingManagerEmpNo || undefined,
        hodEmpNo: emp.hodEmpNo || undefined
      });
    }

    const q = query?.trim().toLowerCase() ?? '';
    if (!q) {
      return options;
    }

    const qDigitSource = isDigitsOnly(q) ? q : /^e(\d+)$/i.test(q) ? q.slice(1) : null;
    const qDigitsNormalized = qDigitSource ? stripLeadingZeros(qDigitSource) : null;
    return options.filter((emp) => {
      const codeLower = emp.employeeCode.toLowerCase();
      if (
        codeLower.includes(q) ||
        emp.displayName.toLowerCase().includes(q) ||
        emp.designation.toLowerCase().includes(q) ||
        emp.departmentName.toLowerCase().includes(q) ||
        emp.departmentCode.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (qDigitsNormalized) {
        const rawCode = emp.employeeCode.trim();
        const empDigits = isDigitsOnly(rawCode)
          ? rawCode
          : /^e(\d+)$/i.test(rawCode)
          ? rawCode.slice(1)
          : null;
        if (empDigits) {
          return stripLeadingZeros(empDigits).includes(qDigitsNormalized);
        }
      }
      return false;
    });
  }

  async getUserById(id: string): Promise<UserWithDepartment | null> {
    return this.repo.getUserById(id);
  }

  private async syncApiRecord(
    record: DirectoryApiEmployeeRecord,
    defaultSystemRole: SystemRole
  ): Promise<UserWithDepartment> {
    if (!record.empName || !emailSchema.safeParse(record.mailId).success) {
      throw new AppError(
        502,
        `Employee Details API returned an incomplete or invalid record for Employee ID "${record.empNo}".`,
        'DIRECTORY_INVALID_RECORD'
      );
    }

    const deptCode = record.departmentCode || record.departmentName || 'GENERAL';
    const deptName = record.departmentName || record.departmentCode || 'General';
    const department = await this.repo.upsertDirectoryDepartment({
      code: deptCode,
      name: deptName,
      isGpsDepartment: isGpsDepartmentNameOrCode(deptCode, deptName)
    });

    return this.repo.syncDirectoryUser({
      employeeCode: record.empNo,
      displayName: record.empName,
      email: record.mailId,
      roleTitle: record.designation || record.empGrade || 'Employee',
      departmentId: department.id,
      defaultSystemRole
    });
  }

  private async trySyncApproverFromDirectory(
    employees: DirectoryApiEmployeeRecord[],
    approverEmpNo: string,
    defaultSystemRole: SystemRole,
    fallbackUser?: UserWithDepartment
  ): Promise<UserWithDepartment | null> {
    const clean = approverEmpNo.trim();
    if (!clean) return null;
    if (
      fallbackUser &&
      (fallbackUser.employeeCode.trim().toUpperCase() === clean.toUpperCase() ||
        (isDigitsOnly(clean) &&
          isDigitsOnly(fallbackUser.employeeCode.trim()) &&
          stripLeadingZeros(fallbackUser.employeeCode.trim()) === stripLeadingZeros(clean)))
    ) {
      return fallbackUser;
    }

    try {
      const record = this.findMatchingEmployee(employees, clean);
      if (!record || !record.empName || !emailSchema.safeParse(record.mailId).success) {
        return null;
      }
      return await this.syncApiRecord(record, defaultSystemRole);
    } catch {
      return null;
    }
  }

  async getUserByEmployeeCode(employeeCode: string): Promise<UserWithDepartment | null> {
    const employees = await this.fetchAllEmployees();
    const matched = this.findMatchingEmployee(employees, employeeCode);
    if (!matched) {
      return null;
    }

    const syncedUser = await this.syncApiRecord(matched, 'REQUESTER');

    let hodRecord: DirectoryApiEmployeeRecord | null = null;
    if (matched.hodEmpNo) {
      try {
        hodRecord = this.findMatchingEmployee(employees, matched.hodEmpNo);
      } catch {
        hodRecord = null;
      }
    }

    const [managerUser, hodUser] = await Promise.all([
      this.trySyncApproverFromDirectory(
        employees,
        matched.reportingManagerEmpNo,
        'MANAGER',
        syncedUser
      ),
      hodRecord &&
      isEligibleHodCandidate(hodRecord.designation, hodRecord.empGrade, {
        isApprovedOrgMappedHod: true
      })
        ? this.trySyncApproverFromDirectory(employees, matched.hodEmpNo, 'HOD', syncedUser)
        : Promise.resolve(null)
    ]);

    const existingMapping = await this.repo.getApprovalMappingByDepartmentId(
      syncedUser.departmentId
    );
    if (!existingMapping) {
      const allDepts = await this.repo.listDepartments();
      const gpsDept = allDepts.find((d) => d.isGpsDepartment);
      const gpsMapping = gpsDept
        ? await this.repo.getApprovalMappingByDepartmentId(gpsDept.id)
        : null;

      let resolvedMgrId = managerUser?.id ?? null;
      let resolvedHodId = hodUser?.id ?? null;

      if (
        (!resolvedMgrId || !resolvedHodId) &&
        isGpsDepartmentNameOrCode(syncedUser.department.code, syncedUser.department.name)
      ) {
        const pcParentDepts = allDepts.filter((d) =>
          isPcParentOrgDepartmentNameOrCode(d.code, d.name)
        );
        for (const parentDept of pcParentDepts) {
          const parentMapping = await this.repo.getApprovalMappingByDepartmentId(parentDept.id);
          if (parentMapping) {
            resolvedMgrId = resolvedMgrId ?? parentMapping.deptManagerId;
            resolvedHodId = resolvedHodId ?? parentMapping.deptHodId;
            break;
          }
        }
      }

      if (resolvedMgrId && resolvedHodId && gpsMapping) {
        await this.repo.upsertApprovalMapping(syncedUser.departmentId, {
          deptManagerId: resolvedMgrId,
          deptHodId: resolvedHodId,
          gpsTlGlId: gpsMapping.gpsTlGlId,
          gpsTlGlIds: gpsMapping.gpsTlGlIds,
          gpsDmId: gpsMapping.gpsDmId,
          gpsHodId: gpsMapping.gpsHodId,
          gpsHodIds: gpsMapping.gpsHodIds,
          stage3ApprovalPolicy: gpsMapping.stage3ApprovalPolicy,
          stage5ApprovalPolicy: gpsMapping.stage5ApprovalPolicy
        });
      }
    }

    return syncedUser;
  }
}
