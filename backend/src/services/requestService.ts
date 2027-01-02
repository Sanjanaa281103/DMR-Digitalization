import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { IDataRepository } from '../repositories/types';
import {
  ApprovalStageRecordDto,
  ChangeRequestRecord,
  isRequestDetailsFrozen,
  normalizeDropdownOptionValue,
  resolveMappingStageApproverIds,
  resolveStageApproverIds,
  UserWithDepartment,
  WORKFLOW_STAGES
} from '../types/domain';
import { AppError } from '../utils/errors';
import {
  approverEditRequestSchema,
  draftRequestSchema,
  submitRequestSchema,
  zodErrorsToFieldMap
} from '../validators/requestSchemas';
import { AuditService } from './auditService';
import { ChangeNoService } from './changeNoService';
import {
  canBypassApproverEligibility,
  isConfiguredDeveloperEmployee
} from './developerAccess';
import { resolveAccessibleDepartmentIdsForApprover } from './designationHierarchy';
import { ApprovalStageNumber, assertUserEligibleForStage } from './stageEligibility';
import {
  buildRequestPreviewUrl,
  dispatchNotificationOnce,
  runNotificationTasks,
  sendApprovalRequestPreview
} from './notificationHelper';
import { buildPdfFilename, generateRequestPdfBuffer } from './pdfService';

const EXCLUDED_SECTION_KEYS = [
  'partDetail',
  'partDetails',
  'howToChange',
  'oldPartTreatment'
] as const;

function assertNoExcludedSections(rawBody: unknown): void {
  if (!rawBody || typeof rawBody !== 'object') return;
  const obj = rawBody as Record<string, unknown>;
  for (const key of EXCLUDED_SECTION_KEYS) {
    if (key in obj && obj[key] !== undefined) {
      throw new AppError(
        400,
        `Field "${key}" belongs to an excluded section in DMR1213.pdf (Part Details, How to Change, Old Part Treatment) and must not be submitted.`,
        'EXCLUDED_SECTION_REJECTED'
      );
    }
  }
}

const IMMUTABLE_REQUEST_KEYS = [
  'id',
  'changeNo',
  'status',
  'currentStage',
  'requesterId',
  'requesterDeptId',
  'requesterDepartmentName',
  'requesterPicEmail',
  'rejectionBehavior',
  'submittedAt',
  'finalApprovedAt',
  'rejectedAt',
  'approvalStages'
] as const;

function assertNoImmutableFieldTampering(
  rawBody: unknown,
  existing: ChangeRequestRecord
): void {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) return;
  const obj = rawBody as Record<string, unknown>;
  for (const key of IMMUTABLE_REQUEST_KEYS) {
    if (!(key in obj) || obj[key] === undefined) continue;
    const incoming = obj[key];
    const current = existing[key as keyof ChangeRequestRecord];
    if (
      key === 'approvalStages' ||
      incoming !== current
    ) {
      throw new AppError(
        400,
        `Field "${key}" is system-managed and cannot be modified by an approver.`,
        'IMMUTABLE_FIELD_FORBIDDEN'
      );
    }
  }
}

interface FieldDiffEntry {
  field: string;
  from: unknown;
  to: unknown;
}

function computeApproverEditDiff(
  existing: ChangeRequestRecord,
  nextValues: {
    requestType: string;
    locationDivision: string;
    line: string;
    operation: string;
    purpose: string;
    purposeOtherDetail: string | null;
    changingPoint: string;
    items: Array<{
      slNo: number;
      gpsPartNumber: string;
      itemDescriptionSpec: string;
      presentValue: string;
      proposedValue: string;
      remarks: string | null;
    }>;
  }
): FieldDiffEntry[] {
  const diffs: FieldDiffEntry[] = [];
  const scalarFields = [
    'requestType',
    'locationDivision',
    'line',
    'operation',
    'purpose',
    'purposeOtherDetail',
    'changingPoint'
  ] as const;

  for (const field of scalarFields) {
    const prev = existing[field] ?? null;
    const next = nextValues[field] ?? null;
    if (prev !== next) {
      diffs.push({ field, from: prev, to: next });
    }
  }

  const prevItems = existing.items.map((i) => ({
    slNo: i.slNo,
    gpsPartNumber: i.gpsPartNumber,
    itemDescriptionSpec: i.itemDescriptionSpec,
    presentValue: i.presentValue,
    proposedValue: i.proposedValue,
    remarks: i.remarks ?? null
  }));
  if (JSON.stringify(prevItems) !== JSON.stringify(nextValues.items)) {
    diffs.push({ field: 'items', from: prevItems, to: nextValues.items });
  }

  return diffs;
}

export const APPROVER_SYSTEM_ROLES = new Set([
  'MANAGER',
  'HOD',
  'GPS_TL_GL',
  'GPS_DM',
  'GPS_HOD'
]);

export function isGpsDepartmentUser(user: UserWithDepartment): boolean {
  return (
    Boolean(user.department?.isGpsDepartment) ||
    user.systemRole === 'GPS_TL_GL' ||
    user.systemRole === 'GPS_DM' ||
    user.systemRole === 'GPS_HOD'
  );
}

export function isGpsPrivilegedUser(user: UserWithDepartment): boolean {
  return isGpsDepartmentUser(user) || user.systemRole === 'ADMIN';
}

export function canUserCreateRequests(user: UserWithDepartment): boolean {
  return (
    (user.systemRole === 'REQUESTER' && !isGpsDepartmentUser(user)) ||
    isConfiguredDeveloperEmployee(user)
  );
}

export async function isUserAuthorizedApprover(
  user: UserWithDepartment,
  integrations: Pick<IntegrationRegistry, 'approvalMapping'>,
  repo?: IDataRepository,
  preloadedMappings?: Awaited<ReturnType<IntegrationRegistry['approvalMapping']['listMappings']>>
): Promise<boolean> {
  if (APPROVER_SYSTEM_ROLES.has(user.systemRole)) {
    return true;
  }
  const mappings = preloadedMappings ?? (await integrations.approvalMapping.listMappings());
  const mappedAsApprover = mappings.some(
    (m) =>
      m.deptManagerId === user.id ||
      m.deptHodId === user.id ||
      m.gpsTlGlId === user.id ||
      (m.gpsTlGlIds ?? []).includes(user.id) ||
      m.gpsDmId === user.id ||
      m.gpsHodId === user.id ||
      (m.gpsHodIds ?? []).includes(user.id)
  );
  if (mappedAsApprover) {
    return true;
  }
  if (repo) {
    if (repo.hasUserAssignedNonDraftStage) {
      return repo.hasUserAssignedNonDraftStage(user.id);
    }
    const allRequests = await repo.listRequests();
    const hasAssignedStage = allRequests.some(
      (req) =>
        req.status !== 'DRAFT' &&
        req.approvalStages.some((s) => resolveStageApproverIds(s).includes(user.id))
    );
    if (hasAssignedStage) return true;
  }
  return false;
}

export function canUserViewRequest(
  user: UserWithDepartment,
  req: ChangeRequestRecord,
  accessibleDeptIds?: Set<string>
): boolean {
  if (isGpsPrivilegedUser(user)) {
    return req.status !== 'DRAFT';
  }
  if (req.requesterId === user.id) return true;
  if (req.status === 'DRAFT') return false;
  if (req.approvalStages.some((s) => resolveStageApproverIds(s).includes(user.id))) return true;
  if (req.requesterDeptId && accessibleDeptIds?.has(req.requesterDeptId)) return true;
  if (req.requesterDeptId && req.requesterDeptId === user.departmentId) return true;
  return false;
}

const DEFAULT_IDEMPOTENCY_CACHE_TTL_MS = 15 * 60 * 1000;
const DEFAULT_IDEMPOTENCY_CACHE_MAX_SIZE = 500;

export interface RequestServiceOptions {
  idempotencyCacheTtlMs?: number;
  idempotencyCacheMaxSize?: number;
}

interface CachedIdempotencyEntry {
  value: ChangeRequestRecord;
  expiresAt: number;
}

export class RequestService {
  private readonly changeNoService: ChangeNoService;
  private readonly auditService: AuditService;
  private readonly inFlightDraftSubmits = new Set<string>();
  private readonly inFlightIdempotencySubmissions = new Map<string, Promise<ChangeRequestRecord>>();
  private readonly idempotencyCache = new Map<string, CachedIdempotencyEntry>();
  private readonly idempotencyCacheTtlMs: number;
  private readonly idempotencyCacheMaxSize: number;

  constructor(
    private readonly repo: IDataRepository,
    private readonly integrations: IntegrationRegistry,
    options?: RequestServiceOptions
  ) {
    this.changeNoService = new ChangeNoService(repo);
    this.auditService = new AuditService(repo);
    this.idempotencyCacheTtlMs =
      options?.idempotencyCacheTtlMs ?? DEFAULT_IDEMPOTENCY_CACHE_TTL_MS;
    this.idempotencyCacheMaxSize = Math.max(
      1,
      options?.idempotencyCacheMaxSize ?? DEFAULT_IDEMPOTENCY_CACHE_MAX_SIZE
    );
  }

  private getCachedIdempotencyResult(key: string): ChangeRequestRecord | null {
    const entry = this.idempotencyCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.idempotencyCache.delete(key);
      return null;
    }
    // Refresh insertion order for LRU-like eviction
    this.idempotencyCache.delete(key);
    this.idempotencyCache.set(key, entry);
    return entry.value;
  }

  private setCachedIdempotencyResult(key: string, value: ChangeRequestRecord): void {
    const now = Date.now();
    for (const [k, entry] of this.idempotencyCache) {
      if (entry.expiresAt <= now) {
        this.idempotencyCache.delete(k);
      }
    }
    if (this.idempotencyCache.has(key)) {
      this.idempotencyCache.delete(key);
    }
    while (this.idempotencyCache.size >= this.idempotencyCacheMaxSize) {
      const oldestKey = this.idempotencyCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.idempotencyCache.delete(oldestKey);
    }
    this.idempotencyCache.set(key, {
      value,
      expiresAt: now + this.idempotencyCacheTtlMs
    });
  }

  async listRequests(filter?: {
    requesterId?: string;
    requesterDeptId?: string;
    assignedApproverId?: string;
    status?: string;
    search?: string;
    fromDate?: Date;
    toDate?: Date;
    excludeDrafts?: boolean;
    limit?: number;
    offset?: number;
    visibleTo?: {
      userId: string;
      accessibleDeptIds: string[];
    };
  }): Promise<ChangeRequestRecord[]> {
    const list = await this.repo.listRequests(
      filter && Object.keys(filter).length > 0 ? filter : undefined
    );
    return filter?.excludeDrafts ? list.filter((r) => r.status !== 'DRAFT') : list;
  }

  async isAuthorizedApprover(
    actor: UserWithDepartment,
    preloadedMappings?: Awaited<ReturnType<IntegrationRegistry['approvalMapping']['listMappings']>>
  ): Promise<boolean> {
    return isUserAuthorizedApprover(actor, this.integrations, this.repo, preloadedMappings);
  }

  async getRequestById(id: string): Promise<ChangeRequestRecord> {
    const req = await this.repo.getRequestById(id);
    if (!req) {
      throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
    }
    return req;
  }

  async getAccessibleDepartmentIdsForUser(actor: UserWithDepartment): Promise<Set<string>> {
    const [allDepartments, mappings] = await Promise.all([
      this.integrations.directory.listDepartments(),
      this.integrations.approvalMapping.listMappings()
    ]);
    return resolveAccessibleDepartmentIdsForApprover({
      userId: actor.id,
      userDepartment: actor.department,
      allDepartments,
      mappings
    });
  }

  async listVisibleRequestsForUser(
    actor: UserWithDepartment,
    filter?: {
      status?: string;
      search?: string;
      fromDate?: Date;
      toDate?: Date;
      limit?: number;
      offset?: number;
    }
  ): Promise<ChangeRequestRecord[]> {
    const accessibleDeptIds = await this.getAccessibleDepartmentIdsForUser(actor);
    const matching = await this.listRequests({
      status: filter?.status,
      search: filter?.search,
      fromDate: filter?.fromDate,
      toDate: filter?.toDate,
      limit: filter?.limit,
      offset: filter?.offset,
      visibleTo: {
        userId: actor.id,
        accessibleDeptIds: Array.from(accessibleDeptIds)
      }
    });
    return matching.filter((req) => canUserViewRequest(actor, req, accessibleDeptIds));
  }

  async getDashboardSummary(
    actor: UserWithDepartment,
    dateRange?: { fromDate?: Date; toDate?: Date }
  ): Promise<{
    isGpsUser: boolean;
    canCreateRequest: boolean;
    isApprover: boolean;
    counts: {
      total: number;
      draft: number;
      inApproval: number;
      finalApproved: number;
      rejected: number;
      myRequestsCount: number;
      pendingMyApprovalCount: number;
    };
    pendingApprovals: ChangeRequestRecord[];
    recentRequests: ChangeRequestRecord[];
  }> {
    if (this.repo.getDashboardSummaryData) {
      const isGpsUser = isGpsPrivilegedUser(actor);
      const canCreateRequest = canUserCreateRequests(actor);
      const [allDepartments, mappings] = await Promise.all([
        isGpsUser ? Promise.resolve([]) : this.integrations.directory.listDepartments(),
        this.integrations.approvalMapping.listMappings()
      ]);

      const accessibleDeptIds = isGpsUser
        ? new Set<string>()
        : resolveAccessibleDepartmentIdsForApprover({
            userId: actor.id,
            userDepartment: actor.department,
            allDepartments,
            mappings
          });
      if (!isGpsUser && actor.departmentId) {
        accessibleDeptIds.add(actor.departmentId);
      }

      const isApprover = await this.isAuthorizedApprover(actor, mappings);
      const summary = await this.repo.getDashboardSummaryData({
        actorId: actor.id,
        isGpsUser,
        canCreateRequest,
        isApprover,
        fromDate: dateRange?.fromDate,
        toDate: dateRange?.toDate,
        accessibleDeptIds: Array.from(accessibleDeptIds),
        recentLimit: 8
      });

      return {
        isGpsUser,
        canCreateRequest,
        isApprover,
        counts: summary.counts,
        pendingApprovals: summary.pendingApprovals,
        recentRequests: summary.recentRequests
      };
    }

    const {
      isGpsUser,
      canCreateRequest,
      isApprover,
      scopedRequests,
      myRequests,
      pendingMyApproval
    } = await this.getDashboardData(actor, dateRange);

    return {
      isGpsUser,
      canCreateRequest,
      isApprover,
      counts: {
        total: scopedRequests.length,
        draft: isGpsUser ? 0 : scopedRequests.filter((r) => r.status === 'DRAFT').length,
        inApproval: scopedRequests.filter((r) => r.status === 'IN_APPROVAL').length,
        finalApproved: scopedRequests.filter((r) => r.status === 'FINAL_APPROVED').length,
        rejected: scopedRequests.filter(
          (r) => r.status === 'REJECTED' || r.status === 'RETURNED_FOR_CORRECTION'
        ).length,
        myRequestsCount: myRequests.length,
        pendingMyApprovalCount: pendingMyApproval.length
      },
      pendingApprovals: pendingMyApproval,
      recentRequests: scopedRequests.slice(0, 8)
    };
  }

  async getDashboardData(
    actor: UserWithDepartment,
    dateRange?: { fromDate?: Date; toDate?: Date }
  ): Promise<{
    isGpsUser: boolean;
    canCreateRequest: boolean;
    isApprover: boolean;
    scopedRequests: ChangeRequestRecord[];
    myRequests: ChangeRequestRecord[];
    pendingMyApproval: ChangeRequestRecord[];
  }> {
    const isGpsUser = isGpsPrivilegedUser(actor);
    const canCreateRequest = canUserCreateRequests(actor);
    const [allDepartments, mappings] = await Promise.all([
      isGpsUser ? Promise.resolve([]) : this.integrations.directory.listDepartments(),
      this.integrations.approvalMapping.listMappings()
    ]);

    const accessibleDeptIds = isGpsUser
      ? new Set<string>()
      : resolveAccessibleDepartmentIdsForApprover({
          userId: actor.id,
          userDepartment: actor.department,
          allDepartments,
          mappings
        });

    const [isApprover, rawScoped] = await Promise.all([
      this.isAuthorizedApprover(actor, mappings),
      isGpsUser
        ? this.listRequests({
            excludeDrafts: true,
            fromDate: dateRange?.fromDate,
            toDate: dateRange?.toDate
          })
        : this.listRequests({
            fromDate: dateRange?.fromDate,
            toDate: dateRange?.toDate,
            visibleTo: {
              userId: actor.id,
              accessibleDeptIds: Array.from(accessibleDeptIds)
            }
          })
    ]);

    const scopedRequests = isGpsUser
      ? rawScoped
      : rawScoped.filter((req) => canUserViewRequest(actor, req, accessibleDeptIds));

    const myRequests = canCreateRequest
      ? scopedRequests.filter((r) => r.requesterId === actor.id)
      : [];

    const pendingMyApproval = isApprover
      ? scopedRequests.filter(
          (r) =>
            r.status === 'IN_APPROVAL' &&
            r.approvalStages.some((s) => {
              if (s.stageNumber !== r.currentStage || s.status !== 'PENDING') return false;
              if (!resolveStageApproverIds(s).includes(actor.id)) return false;
              if (
                s.approvalPolicy === 'ALL_REQUIRED' &&
                s.stageApprovals?.some((a) => a.actorId === actor.id)
              ) {
                return false;
              }
              return true;
            })
        )
      : [];

    return {
      isGpsUser,
      canCreateRequest,
      isApprover,
      scopedRequests,
      myRequests,
      pendingMyApproval
    };
  }

  async getRequestByIdForUser(id: string, actor: UserWithDepartment): Promise<ChangeRequestRecord> {
    const req = await this.getRequestById(id);
    const accessibleDeptIds = await this.getAccessibleDepartmentIdsForUser(actor);
    if (!canUserViewRequest(actor, req, accessibleDeptIds)) {
      if (isGpsPrivilegedUser(actor) && req.status === 'DRAFT') {
        throw new AppError(
          403,
          'Forbidden: GPS department users are not permitted to view draft requests.',
          'DRAFT_ACCESS_FORBIDDEN'
        );
      }
      throw new AppError(
        403,
        'Forbidden: You can only view requests belonging to your department.',
        'FORBIDDEN'
      );
    }
    return req;
  }

  async generateRequestPdfForUser(
    id: string,
    actor: UserWithDepartment
  ): Promise<{ buffer: Buffer; filename: string }> {
    const req = await this.getRequestByIdForUser(id, actor);
    const requesterUser = await this.integrations.directory.getUserById(req.requesterId);
    const buffer = await generateRequestPdfBuffer({
      request: req,
      requesterEmployeeCode: requesterUser?.employeeCode ?? null
    });
    return {
      buffer,
      filename: buildPdfFilename(req)
    };
  }

  private async resolveManagedDropdownValues(params: {
    locationDivision: string | null | undefined;
    line: string | null | undefined;
    requireSelected: boolean;
    existingDivision?: string | null;
    existingLine?: string | null;
  }): Promise<{ locationDivision: string | null; line: string | null }> {
    const options = await this.repo.listDropdownOptions();
    const divMap = new Map<string, string>();
    const lineMap = new Map<string, string>();
    for (const opt of options) {
      if (opt.fieldKey === 'DIVISION') divMap.set(opt.normalizedValue, opt.value);
      if (opt.fieldKey === 'LINE') lineMap.set(opt.normalizedValue, opt.value);
    }

    const fieldErrors: Record<string, string> = {};
    let resolvedDivision: string | null = null;
    if (params.locationDivision?.trim()) {
      const norm = normalizeDropdownOptionValue(params.locationDivision);
      const match = divMap.get(norm);
      if (match) {
        resolvedDivision = match;
      } else if (
        params.existingDivision &&
        normalizeDropdownOptionValue(params.existingDivision) === norm
      ) {
        resolvedDivision = params.existingDivision;
      } else {
        fieldErrors['locationDivision'] = 'Select a valid Location/Division option.';
      }
    } else if (params.requireSelected) {
      fieldErrors['locationDivision'] = 'Location/Division is required.';
    }

    let resolvedLine: string | null = null;
    if (params.line?.trim()) {
      const norm = normalizeDropdownOptionValue(params.line);
      const match = lineMap.get(norm);
      if (match) {
        resolvedLine = match;
      } else if (params.existingLine && normalizeDropdownOptionValue(params.existingLine) === norm) {
        resolvedLine = params.existingLine;
      } else {
        fieldErrors['line'] = 'Select a valid Line option.';
      }
    } else if (params.requireSelected) {
      fieldErrors['line'] = 'Line is required.';
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new AppError(
        400,
        'Please select valid dropdown options.',
        'VALIDATION_ERROR',
        fieldErrors
      );
    }

    return { locationDivision: resolvedDivision, line: resolvedLine };
  }

  async previewNextChangeNo(): Promise<string> {
    return this.changeNoService.previewNextChangeNo(new Date());
  }

  async createDraft(rawBody: unknown, actor: UserWithDepartment): Promise<ChangeRequestRecord> {
    if (!canUserCreateRequests(actor)) {
      throw new AppError(
        403,
        'Forbidden: Only non-GPS requester accounts can create draft change requests.',
        'REQUESTER_REQUIRED'
      );
    }
    assertNoExcludedSections(rawBody);

    const parsed = draftRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'Draft validation failed.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }

    const data = parsed.data;
    const { locationDivision, line } = await this.resolveManagedDropdownValues({
      locationDivision: data.locationDivision,
      line: data.line,
      requireSelected: false
    });
    const requestedDeptId = data.requesterDeptId?.trim() || actor.departmentId?.trim() || '';
    if (!requestedDeptId) {
      throw new AppError(
        400,
        "Requester's Department is required to save a draft.",
        'VALIDATION_ERROR',
        { requesterDeptId: "Requester's Department is required." }
      );
    }
    const dept = await this.integrations.directory.getDepartmentById(requestedDeptId);
    if (!dept) {
      throw new AppError(400, 'Invalid requester department.', 'VALIDATION_ERROR', {
        requesterDeptId: 'Selected department does not exist.'
      });
    }
    const deptId = dept.id;
    const deptName = dept.name;

    const normalizedItems = data.items.map((item, idx) => ({
      slNo: idx + 1,
      gpsPartNumber: item.gpsPartNumber,
      itemDescriptionSpec: item.itemDescriptionSpec,
      presentValue: item.presentValue,
      proposedValue: item.proposedValue,
      remarks: item.remarks ?? null
    }));

    // Drafts NEVER generate an official Change Number and NEVER trigger approval routing/notifications.
    const created = await this.repo.createRequest({
      changeNo: null,
      status: 'DRAFT',
      currentStage: 0,
      requestType: data.requestType ?? null,
      locationDivision,
      line,
      operation: data.operation ?? null,
      purpose: data.purpose ?? null,
      purposeOtherDetail: data.purpose === 'Other' ? data.purposeOtherDetail ?? null : null,
      changingPoint: data.changingPoint ?? null,
      requesterId: actor.id,
      requesterDeptId: deptId,
      requesterDepartmentName: deptName,
      requesterPicEmail: data.requesterPicEmail,
      rejectionBehavior: env.REJECTION_BEHAVIOR,
      submittedAt: null,
      items: normalizedItems,
      approvalStages: []
    });

    await this.auditService.record({
      requestId: created.id,
      changeNo: null,
      actor,
      action: 'DRAFT_CREATED',
      summary: `Saved draft request (internal ID: ${created.id}) with ${normalizedItems.length} change point row(s).`
    });

    return created;
  }

  async updateDraft(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    if (!canUserCreateRequests(actor)) {
      throw new AppError(
        403,
        'Forbidden: Only non-GPS requester accounts can edit draft change requests.',
        'REQUESTER_REQUIRED'
      );
    }
    assertNoExcludedSections(rawBody);

    const existing = await this.getRequestById(requestId);
    if (existing.requesterId !== actor.id) {
      throw new AppError(
        403,
        'Only the original requester can update this draft.',
        'FORBIDDEN'
      );
    }
    if (isRequestDetailsFrozen(existing)) {
      throw new AppError(
        409,
        'Request details are frozen and read-only after Department HOD approval.',
        'REQUEST_FROZEN'
      );
    }
    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED_FOR_CORRECTION') {
      throw new AppError(
        409,
        `Cannot edit request in status "${existing.status}". Only drafts can be modified.`,
        'INVALID_STATE'
      );
    }

    const parsed = draftRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'Draft validation failed.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }

    const data = parsed.data;
    const { locationDivision, line } = await this.resolveManagedDropdownValues({
      locationDivision: data.locationDivision,
      line: data.line,
      requireSelected: false,
      existingDivision: existing.locationDivision,
      existingLine: existing.line
    });
    const requestedDeptId =
      data.requesterDeptId?.trim() ||
      existing.requesterDeptId?.trim() ||
      actor.departmentId?.trim() ||
      '';
    if (!requestedDeptId) {
      throw new AppError(
        400,
        "Requester's Department is required to save a draft.",
        'VALIDATION_ERROR',
        { requesterDeptId: "Requester's Department is required." }
      );
    }
    const dept = await this.integrations.directory.getDepartmentById(requestedDeptId);
    if (!dept) {
      throw new AppError(400, 'Invalid requester department.', 'VALIDATION_ERROR', {
        requesterDeptId: 'Selected department does not exist.'
      });
    }
    const deptId = dept.id;
    const deptName = dept.name;

    const normalizedItems = data.items.map((item, idx) => ({
      slNo: idx + 1,
      gpsPartNumber: item.gpsPartNumber,
      itemDescriptionSpec: item.itemDescriptionSpec,
      presentValue: item.presentValue,
      proposedValue: item.proposedValue,
      remarks: item.remarks ?? null
    }));

    const updated = await this.repo.updateRequest(existing.id, {
      requestType: data.requestType ?? null,
      locationDivision,
      line,
      operation: data.operation ?? null,
      purpose: data.purpose ?? null,
      purposeOtherDetail: data.purpose === 'Other' ? data.purposeOtherDetail ?? null : null,
      changingPoint: data.changingPoint ?? null,
      requesterDeptId: deptId,
      requesterDepartmentName: deptName,
      requesterPicEmail: data.requesterPicEmail,
      items: normalizedItems
    });

    await this.auditService.record({
      requestId: updated.id,
      changeNo: updated.changeNo,
      actor,
      action: 'DRAFT_UPDATED',
      summary: `Updated draft ${updated.changeNo ?? `(internal ID: ${updated.id})`} (${normalizedItems.length} row(s)).`
    });

    return updated;
  }

  /**
   * Allows the currently assigned Department Manager (Stage 1) or Department HOD (Stage 2)
   * to edit permitted business fields while the request is pending at their stage.
   * Once Stage 2 (Department HOD) approves and forwards to GPS (Stage 3+), request details are frozen.
   */
  async updateRequestByApprover(
    requestId: string,
    rawBody: unknown,
    actor: UserWithDepartment
  ): Promise<ChangeRequestRecord> {
    assertNoExcludedSections(rawBody);

    const existing = await this.getRequestById(requestId);
    if (!canUserViewRequest(actor, existing)) {
      throw new AppError(
        403,
        'Forbidden: You are not authorized to access or edit this request.',
        'FORBIDDEN'
      );
    }

    if (isRequestDetailsFrozen(existing)) {
      throw new AppError(
        409,
        'Request details are frozen and read-only after Department HOD approval.',
        'REQUEST_FROZEN'
      );
    }

    if (existing.status !== 'IN_APPROVAL') {
      throw new AppError(
        409,
        `Cannot edit request in status "${existing.status}" via approver edit.`,
        'INVALID_WORKFLOW_STATE'
      );
    }

    if (existing.currentStage !== 1 && existing.currentStage !== 2) {
      throw new AppError(
        409,
        'Request details are frozen and can only be edited during Department Manager (Stage 1) or Department HOD (Stage 2) approval.',
        'REQUEST_FROZEN'
      );
    }

    const activeStage = existing.approvalStages.find(
      (s) => s.stageNumber === existing.currentStage
    );
    if (!activeStage || activeStage.status !== 'PENDING') {
      throw new AppError(
        409,
        `Stage ${existing.currentStage} is not pending approval.`,
        'INVALID_WORKFLOW_STATE'
      );
    }

    const eligibleIds = resolveStageApproverIds(activeStage);
    if (!actor.isActive || !eligibleIds.includes(actor.id)) {
      throw new AppError(
        403,
        `Forbidden: Only the current pending Stage ${existing.currentStage} approver (${activeStage.stageName}) can edit this request.`,
        'UNAUTHORIZED_EDITOR'
      );
    }

    assertNoImmutableFieldTampering(rawBody, existing);

    const parsed = approverEditRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        400,
        'Please fix the mandatory and validation errors before saving.',
        'VALIDATION_ERROR',
        zodErrorsToFieldMap(parsed.error)
      );
    }

    const data = parsed.data;
    const { locationDivision: resolvedDivision, line: resolvedLine } =
      await this.resolveManagedDropdownValues({
        locationDivision: data.locationDivision,
        line: data.line,
        requireSelected: true,
        existingDivision: existing.locationDivision,
        existingLine: existing.line
      });
    const resolvedLocationDivision = resolvedDivision!;
    const resolvedLineValue = resolvedLine!;
    const itemFieldErrors: Record<string, string> = {};
    const resolvedParts = await Promise.all(
      data.items.map((item) => this.integrations.partMaster.getPartByNumber(item.gpsPartNumber))
    );
    resolvedParts.forEach((part, idx) => {
      if (!part) {
        itemFieldErrors[`items.${idx}.gpsPartNumber`] =
          'Select a valid GPS Part Number from the Part Master catalog.';
      }
    });
    if (Object.keys(itemFieldErrors).length > 0) {
      throw new AppError(
        400,
        'Please select valid GPS Part Numbers from the Part Master catalog.',
        'VALIDATION_ERROR',
        itemFieldErrors
      );
    }

    const normalizedItems = data.items.map((item, idx) => {
      const part = resolvedParts[idx]!;
      return {
        slNo: idx + 1,
        gpsPartNumber: part.gpsPartNumber,
        itemDescriptionSpec: item.itemDescriptionSpec.trim() || part.descriptionSpec,
        presentValue: item.presentValue,
        proposedValue: item.proposedValue,
        remarks: item.remarks ?? null
      };
    });

    const nextPurposeOtherDetail =
      data.purpose === 'Other' ? data.purposeOtherDetail ?? null : null;

    const diffs = computeApproverEditDiff(existing, {
      requestType: data.requestType,
      locationDivision: resolvedLocationDivision,
      line: resolvedLineValue,
      operation: data.operation,
      purpose: data.purpose,
      purposeOtherDetail: nextPurposeOtherDetail,
      changingPoint: data.changingPoint,
      items: normalizedItems
    });

    if (diffs.length === 0) {
      return existing;
    }

    const stageNumber = existing.currentStage as 1 | 2;
    const updated = await this.repo.updateRequestDetailsAtStage(existing.id, stageNumber, {
      requestType: data.requestType,
      locationDivision: resolvedLocationDivision,
      line: resolvedLineValue,
      operation: data.operation,
      purpose: data.purpose,
      purposeOtherDetail: nextPurposeOtherDetail,
      changingPoint: data.changingPoint,
      items: normalizedItems
    });

    const changedFieldNames = diffs.map((d) => d.field);
    await this.auditService.record({
      requestId: updated.id,
      changeNo: updated.changeNo,
      actor,
      action: 'REQUEST_UPDATED_BY_APPROVER',
      summary: `Updated request details at Stage ${stageNumber} (${activeStage.stageName}) by ${actor.displayName} (${actor.employeeCode}): modified ${changedFieldNames.join(', ')}.`,
      metadata: {
        stageNumber,
        stageName: activeStage.stageName,
        actorId: actor.id,
        actorEmployeeCode: actor.employeeCode,
        actorRole: actor.roleTitle,
        changedFields: diffs,
        editedAt: updated.updatedAt
      }
    });

    return updated;
  }

  async cancelDraft(requestId: string, actor: UserWithDepartment): Promise<ChangeRequestRecord> {
    if (!canUserCreateRequests(actor)) {
      throw new AppError(
        403,
        'Forbidden: Only non-GPS requester accounts can cancel draft change requests.',
        'REQUESTER_REQUIRED'
      );
    }
    const existing = await this.getRequestById(requestId);
    if (existing.requesterId !== actor.id) {
      throw new AppError(403, 'Only the requester can cancel this draft.', 'FORBIDDEN');
    }
    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED_FOR_CORRECTION') {
      throw new AppError(409, 'Only drafts can be cancelled.', 'INVALID_STATE');
    }
    const updated = await this.repo.updateRequest(existing.id, { status: 'CANCELLED' });
    await this.auditService.record({
      requestId: updated.id,
      changeNo: updated.changeNo,
      actor,
      action: 'DRAFT_CANCELLED',
      summary: `Cancelled draft request ${updated.changeNo ?? `(internal ID: ${updated.id})`}.`
    });
    return updated;
  }

  async submitNewOrDraft(
    rawBody: unknown,
    actor: UserWithDepartment,
    existingRequestId?: string,
    idempotencyKey?: string
  ): Promise<ChangeRequestRecord> {
    if (!canUserCreateRequests(actor)) {
      throw new AppError(
        403,
        'Forbidden: Only non-GPS requester accounts can submit change requests.',
        'REQUESTER_REQUIRED'
      );
    }
    assertNoExcludedSections(rawBody);

    const cacheKey = idempotencyKey?.trim()
      ? `${actor.id}:${existingRequestId ?? 'new'}:${idempotencyKey.trim()}`
      : null;
    if (cacheKey) {
      const cached = this.getCachedIdempotencyResult(cacheKey);
      if (cached) {
        return cached;
      }
      if (this.repo.getIdempotencyRequestId) {
        const persistedRequestId = await this.repo.getIdempotencyRequestId(cacheKey);
        if (persistedRequestId) {
          const persistedRequest = await this.repo.getRequestById(persistedRequestId);
          if (persistedRequest) {
            this.setCachedIdempotencyResult(cacheKey, persistedRequest);
            return persistedRequest;
          }
        }
      }
    }
    if (cacheKey && this.inFlightIdempotencySubmissions.has(cacheKey)) {
      return this.inFlightIdempotencySubmissions.get(cacheKey)!;
    }

    const execute = async (): Promise<ChangeRequestRecord> => {
      if (existingRequestId) {
        if (this.inFlightDraftSubmits.has(existingRequestId)) {
          throw new AppError(
            409,
            'Submission is already in progress for this draft. Duplicate submission blocked.',
            'DUPLICATE_SUBMISSION'
          );
        }
        this.inFlightDraftSubmits.add(existingRequestId);
      }

      try {
        if (existingRequestId) {
          const existingCheck = await this.getRequestById(existingRequestId);
          if (existingCheck.requesterId !== actor.id) {
            throw new AppError(403, 'Only the requester can submit this request.', 'FORBIDDEN');
          }
          if (
            existingCheck.status !== 'DRAFT' &&
            existingCheck.status !== 'RETURNED_FOR_CORRECTION'
          ) {
            throw new AppError(
              409,
              `Duplicate submission prevented: request ${existingCheck.changeNo ?? existingCheck.id} is already in status "${existingCheck.status}".`,
              'DUPLICATE_SUBMISSION'
            );
          }
        }

        const parsed = submitRequestSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new AppError(
          400,
          'Please fix the mandatory and validation errors before submitting.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const data = parsed.data;
      const { locationDivision: resolvedDivision, line: resolvedLine } =
        await this.resolveManagedDropdownValues({
          locationDivision: data.locationDivision,
          line: data.line,
          requireSelected: true
        });
      // Stage 1 and Stage 2 depend on the requester's selected department.
      // Stages 3, 4, and 5 use the configured GPS department approval mappings.
      const dept = await this.integrations.directory.getDepartmentById(data.requesterDeptId);
      if (!dept) {
        throw new AppError(400, 'Invalid requester department.', 'VALIDATION_ERROR', {
          requesterDeptId: 'Selected department does not exist.'
        });
      }

      const requesterMapping = await this.integrations.approvalMapping.getMappingForDepartment(dept.id);
      const allDepts = await this.integrations.directory.listDepartments();
      const gpsDept = allDepts.find((d) => d.isGpsDepartment) ?? dept;
      const gpsMapping = await this.integrations.approvalMapping.getMappingForDepartment(gpsDept.id);

      const hasExplicitStageApprovers = data.stageApprovers !== undefined;
      const selectedStageApprovers = data.stageApprovers ?? {};

      const resolveSelectedEmployee = async (
        stageKey: '1' | '2' | '3' | '3_TL' | '3_GL' | '4' | '5'
      ): Promise<UserWithDepartment | null> => {
        const code = selectedStageApprovers[stageKey]?.trim();
        if (!code) return null;
        const resolved = await this.integrations.directory.getUserByEmployeeCode(code);
        if (!resolved || !resolved.isActive) {
          const stageLabel =
            stageKey === '3_TL'
              ? 'Stage 3 (GPS TL)'
              : stageKey === '3_GL'
              ? 'Stage 3 (GPS GL)'
              : `Stage ${stageKey}`;
          throw new AppError(
            400,
            `Selected approver "${code}" for ${stageLabel} was not found or is inactive.`,
            'VALIDATION_ERROR',
            { [`stageApprovers.${stageKey}`]: `Select a valid active employee for ${stageLabel}.` }
          );
        }
        return resolved;
      };

      const [selectedS1, selectedS2, selectedS3, selectedS3Tl, selectedS3Gl, selectedS4, selectedS5] =
        await Promise.all([
          resolveSelectedEmployee('1'),
          resolveSelectedEmployee('2'),
          resolveSelectedEmployee('3'),
          resolveSelectedEmployee('3_TL'),
          resolveSelectedEmployee('3_GL'),
          resolveSelectedEmployee('4'),
          resolveSelectedEmployee('5')
        ]);

      if (selectedS3 && !selectedS3Tl && !selectedS3Gl) {
        throw new AppError(
          400,
          'Stage 3 requires both a GPS TL and a GPS GL approver.',
          'VALIDATION_ERROR',
          {
            'stageApprovers.3_TL': 'Select both a GPS TL and a GPS GL for Stage 3.',
            'stageApprovers.3_GL': 'Select both a GPS TL and a GPS GL for Stage 3.'
          }
        );
      }

      if ((selectedS3Tl && !selectedS3Gl) || (!selectedS3Tl && selectedS3Gl)) {
        const missingKey = selectedS3Tl ? '3_GL' : '3_TL';
        const missingLabel = selectedS3Tl ? 'GPS GL' : 'GPS TL';
        throw new AppError(
          400,
          `Both GPS TL and GPS GL must be selected for Stage 3 (missing ${missingLabel}).`,
          'VALIDATION_ERROR',
          { [`stageApprovers.${missingKey}`]: `Select an eligible ${missingLabel} for Stage 3.` }
        );
      }

      const allowDevOverride = canBypassApproverEligibility(actor);
      const stage3SameEmployeeForTesting = Boolean(
        selectedS3Tl && selectedS3Gl && selectedS3Tl.id === selectedS3Gl.id
      );
      if (stage3SameEmployeeForTesting && !allowDevOverride) {
        throw new AppError(
          400,
          'GPS TL and GPS GL for Stage 3 must be two different employees.',
          'VALIDATION_ERROR',
          { 'stageApprovers.3_GL': 'Select a different employee for GPS GL.' }
        );
      }

      const selectedStages: Array<{
        stage: ApprovalStageNumber;
        stage3Role?: 'TL' | 'GL';
        fieldKey: string;
        user: UserWithDepartment | null;
      }> = [
        { stage: 1, fieldKey: 'stageApprovers.1', user: selectedS1 },
        { stage: 2, fieldKey: 'stageApprovers.2', user: selectedS2 },
        { stage: 3, stage3Role: 'TL', fieldKey: 'stageApprovers.3_TL', user: selectedS3Tl },
        { stage: 3, stage3Role: 'GL', fieldKey: 'stageApprovers.3_GL', user: selectedS3Gl },
        { stage: 4, fieldKey: 'stageApprovers.4', user: selectedS4 },
        { stage: 5, fieldKey: 'stageApprovers.5', user: selectedS5 }
      ];
      const eligibilityOverrides: Array<{
        stageNumber: ApprovalStageNumber;
        stage3Role?: 'TL' | 'GL';
        fieldKey: string;
        employeeCode: string;
        employeeName: string;
        designation: string;
        reason: string;
      }> = [];
      if (stage3SameEmployeeForTesting && allowDevOverride && selectedS3Tl) {
        eligibilityOverrides.push({
          stageNumber: 3,
          stage3Role: 'GL',
          fieldKey: 'stageApprovers.3_GL',
          employeeCode: selectedS3Tl.employeeCode,
          employeeName: selectedS3Tl.displayName,
          designation: selectedS3Tl.roleTitle,
          reason:
            'Authorized non-production developer testing override (same employee selected for GPS TL & GPS GL)'
        });
      }
      if (selectedStages.some((entry) => entry.user !== null)) {
        const allEmployees = await this.integrations.directory.searchEmployees();
        for (const entry of selectedStages) {
          if (!entry.user) continue;
          try {
            await assertUserEligibleForStage({
              user: entry.user,
              stageNumber: entry.stage,
              stage3Role: entry.stage3Role,
              integrations: this.integrations,
              requesterDepartment: dept,
              allEmployees,
              allDepartments: allDepts,
              fieldName: entry.fieldKey
            });
          } catch (err) {
            if (
              allowDevOverride &&
              err instanceof AppError &&
              err.code === 'INELIGIBLE_STAGE_APPROVER'
            ) {
              eligibilityOverrides.push({
                stageNumber: entry.stage,
                ...(entry.stage3Role ? { stage3Role: entry.stage3Role } : {}),
                fieldKey: entry.fieldKey,
                employeeCode: entry.user.employeeCode,
                employeeName: entry.user.displayName,
                designation: entry.user.roleTitle,
                reason: err.message
              });
              continue;
            }
            throw err;
          }
        }
      }

      if (hasExplicitStageApprovers && !selectedS1) {
        throw new AppError(
          400,
          'Please select a Stage 1 approver before submitting.',
          'VALIDATION_ERROR',
          { 'stageApprovers.1': 'Please select a Stage 1 approver before submitting.' }
        );
      }

      if (!hasExplicitStageApprovers && !selectedS1 && !requesterMapping) {
        throw new AppError(
          400,
          `No approved department-to-approver mapping found for "${dept.name}". Select a Stage 1 approver or configure the mapping in Development/Admin Setup.`,
          'MISSING_APPROVAL_MAPPING'
        );
      }

      if (!hasExplicitStageApprovers && requesterMapping && !gpsMapping) {
        throw new AppError(
          400,
          `No GPS department approval mapping found for "${gpsDept.name}". Configure it in Development/Admin Setup.`,
          'MISSING_GPS_APPROVAL_MAPPING'
        );
      }

      const stage3Ids =
        selectedS3Tl && selectedS3Gl
          ? [selectedS3Tl.id, selectedS3Gl.id]
          : !hasExplicitStageApprovers && gpsMapping
          ? resolveMappingStageApproverIds(gpsMapping, 3)
          : [];
      const stage5Ids = selectedS5
        ? [selectedS5.id]
        : !hasExplicitStageApprovers && gpsMapping
        ? resolveMappingStageApproverIds(gpsMapping, 5)
        : [];
      const stage3Policy = 'ALL_REQUIRED' as const;
      const stage5Policy = selectedS5
        ? 'ANY_ONE'
        : gpsMapping?.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY;

      const stage1User =
        selectedS1 ??
        (!hasExplicitStageApprovers && requesterMapping
          ? await this.integrations.directory.getUserById(requesterMapping.deptManagerId)
          : null);
      const stage2User =
        selectedS2 ??
        (!hasExplicitStageApprovers && requesterMapping
          ? await this.integrations.directory.getUserById(requesterMapping.deptHodId)
          : null);
      const gpsTlGlUsers =
        selectedS3Tl && selectedS3Gl
          ? [selectedS3Tl, selectedS3Gl]
          : !hasExplicitStageApprovers && gpsMapping
          ? await Promise.all(stage3Ids.map((uid) => this.integrations.directory.getUserById(uid)))
          : [];
      const gpsDmUser =
        selectedS4 ??
        (!hasExplicitStageApprovers && gpsMapping
          ? await this.integrations.directory.getUserById(gpsMapping.gpsDmId)
          : null);
      const gpsHodUsers = selectedS5
        ? [selectedS5]
        : !hasExplicitStageApprovers && gpsMapping
        ? await Promise.all(stage5Ids.map((uid) => this.integrations.directory.getUserById(uid)))
        : [];

      if (!stage1User?.isActive) {
        throw new AppError(
          400,
          'Stage 1 approver is inactive or missing.',
          'INVALID_APPROVAL_MAPPING',
          { 'stageApprovers.1': 'Select an active employee for Stage 1.' }
        );
      }

      if (
        !hasExplicitStageApprovers &&
        ((requesterMapping && !selectedS2 && !stage2User?.isActive) ||
          (gpsMapping && !selectedS4 && !gpsDmUser?.isActive) ||
          (gpsMapping &&
            !(selectedS3Tl && selectedS3Gl) &&
            (gpsTlGlUsers.length < 2 || gpsTlGlUsers.some((u) => !u?.isActive))) ||
          (gpsMapping &&
            !selectedS5 &&
            (gpsHodUsers.length === 0 || gpsHodUsers.some((u) => !u?.isActive))))
      ) {
        throw new AppError(
          400,
          'Department or GPS approval mapping references an inactive or missing approver.',
          'INVALID_APPROVAL_MAPPING'
        );
      }

      const deptManagerUser = stage1User;

      const nowIso = new Date().toISOString();
      const itemFieldErrors: Record<string, string> = {};
      const resolvedParts = await Promise.all(
        data.items.map((item) => this.integrations.partMaster.getPartByNumber(item.gpsPartNumber))
      );
      resolvedParts.forEach((part, idx) => {
        if (!part) {
          itemFieldErrors[`items.${idx}.gpsPartNumber`] =
            'Select a valid GPS Part Number from the Part Master catalog.';
        }
      });
      if (Object.keys(itemFieldErrors).length > 0) {
        throw new AppError(
          400,
          'Please select valid GPS Part Numbers from the Part Master catalog.',
          'VALIDATION_ERROR',
          itemFieldErrors
        );
      }

      const normalizedItems = data.items.map((item, idx) => {
        const part = resolvedParts[idx]!;
        return {
          slNo: idx + 1,
          gpsPartNumber: part.gpsPartNumber,
          itemDescriptionSpec: item.itemDescriptionSpec.trim() || part.descriptionSpec,
          presentValue: item.presentValue,
          proposedValue: item.proposedValue ?? '',
          remarks: item.remarks ?? null
        };
      });

      // Exact 5 sequential approval stages after requester submission:
      // 1. Requester's Department Manager (requester's selected department)
      // 2. Requester's Department HOD (requester's selected department)
      // 3. GPS Department TL/GL (GPS department mapping)
      // 4. GPS Department Deputy Manager (DM) (GPS department mapping)
      // 5. GPS Manager/HOD — Final Approval (GPS department mapping)
      const approvalStages: Omit<
        ApprovalStageRecordDto,
        'id' | 'requestId' | 'assignedApproverName' | 'assignedApproverEmail' | 'actedByName'
      >[] = [
        {
          stageNumber: 1,
          stageName: WORKFLOW_STAGES[0].stageName,
          expectedRoleLabel: WORKFLOW_STAGES[0].expectedRoleLabel,
          assignedApproverId: stage1User.id,
          assignedApproverIds: [stage1User.id],
          approvalPolicy: 'ANY_ONE',
          stageApprovals: [],
          status: 'PENDING',
          actedById: null,
          actedByEmployeeCode: null,
          actedByRole: null,
          decision: null,
          comments: null,
          actedAt: null
        },
        {
          stageNumber: 2,
          stageName: WORKFLOW_STAGES[1].stageName,
          expectedRoleLabel: WORKFLOW_STAGES[1].expectedRoleLabel,
          assignedApproverId: stage2User?.id ?? null,
          assignedApproverIds: stage2User ? [stage2User.id] : [],
          approvalPolicy: 'ANY_ONE',
          stageApprovals: [],
          status: 'WAITING',
          actedById: null,
          actedByEmployeeCode: null,
          actedByRole: null,
          decision: null,
          comments: null,
          actedAt: null
        },
        {
          stageNumber: 3,
          stageName: WORKFLOW_STAGES[2].stageName,
          expectedRoleLabel: WORKFLOW_STAGES[2].expectedRoleLabel,
          assignedApproverId: stage3Ids[0] ?? null,
          assignedApproverIds: stage3Ids,
          approvalPolicy: stage3Policy,
          stageApprovals: [],
          status: 'WAITING',
          actedById: null,
          actedByEmployeeCode: null,
          actedByRole: null,
          decision: null,
          comments: null,
          actedAt: null
        },
        {
          stageNumber: 4,
          stageName: WORKFLOW_STAGES[3].stageName,
          expectedRoleLabel: WORKFLOW_STAGES[3].expectedRoleLabel,
          assignedApproverId: gpsDmUser?.id ?? null,
          assignedApproverIds: gpsDmUser ? [gpsDmUser.id] : [],
          approvalPolicy: 'ANY_ONE',
          stageApprovals: [],
          status: 'WAITING',
          actedById: null,
          actedByEmployeeCode: null,
          actedByRole: null,
          decision: null,
          comments: null,
          actedAt: null
        },
        {
          stageNumber: 5,
          stageName: WORKFLOW_STAGES[4].stageName,
          expectedRoleLabel: WORKFLOW_STAGES[4].expectedRoleLabel,
          assignedApproverId: stage5Ids[0] ?? null,
          assignedApproverIds: stage5Ids,
          approvalPolicy: stage5Policy,
          stageApprovals: [],
          status: 'WAITING',
          actedById: null,
          actedByEmployeeCode: null,
          actedByRole: null,
          decision: null,
          comments: null,
          actedAt: null
        }
      ];

      const idempotencyEntry = cacheKey
        ? {
            key: cacheKey,
            expiresAt: new Date(Date.now() + this.idempotencyCacheTtlMs)
          }
        : undefined;

      let submitted: ChangeRequestRecord;
      if (existingRequestId) {
        const existing = await this.getRequestById(existingRequestId);
        if (existing.requesterId !== actor.id) {
          throw new AppError(403, 'Only the requester can submit this request.', 'FORBIDDEN');
        }
        if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED_FOR_CORRECTION') {
          throw new AppError(
            409,
            `Duplicate submission prevented: request ${existing.changeNo ?? existing.id} is already in status "${existing.status}".`,
            'DUPLICATE_SUBMISSION'
          );
        }

        // Final Change No. is generated only after Stage 3 (GPS Department TL/GL) approval.
        submitted = await this.repo.updateRequest(
          existing.id,
          {
            changeNo: existing.changeNo ?? null,
            status: 'IN_APPROVAL',
            currentStage: 1,
            requestType: data.requestType ?? null,
            locationDivision: resolvedDivision,
            line: resolvedLine,
            operation: data.operation ?? null,
            purpose: data.purpose ?? null,
            purposeOtherDetail: data.purpose === 'Other' ? data.purposeOtherDetail ?? null : null,
            changingPoint: data.changingPoint,
            requesterDeptId: dept.id,
            requesterDepartmentName: dept.name,
            requesterPicEmail: data.requesterPicEmail,
            rejectionBehavior: env.REJECTION_BEHAVIOR,
            submittedAt: nowIso,
            finalApprovedAt: null,
            rejectedAt: null,
            items: normalizedItems,
            approvalStages
          },
          {
            expectedStatuses: ['DRAFT', 'RETURNED_FOR_CORRECTION'],
            ...(idempotencyEntry ? { idempotency: idempotencyEntry } : {})
          }
        );
      } else {
        // Final Change No. is generated only after Stage 3 (GPS Department TL/GL) approval.
        submitted = await this.repo.createRequest({
          changeNo: null,
          status: 'IN_APPROVAL',
          currentStage: 1,
          requestType: data.requestType ?? null,
          locationDivision: resolvedDivision,
          line: resolvedLine,
          operation: data.operation ?? null,
          purpose: data.purpose ?? null,
          purposeOtherDetail: data.purpose === 'Other' ? data.purposeOtherDetail ?? null : null,
          changingPoint: data.changingPoint,
          requesterId: actor.id,
          requesterDeptId: dept.id,
          requesterDepartmentName: dept.name,
          requesterPicEmail: data.requesterPicEmail,
          rejectionBehavior: env.REJECTION_BEHAVIOR,
          submittedAt: nowIso,
          items: normalizedItems,
          approvalStages,
          ...(idempotencyEntry ? { idempotency: idempotencyEntry } : {})
        });
      }

      if (cacheKey) {
        this.setCachedIdempotencyResult(cacheKey, submitted);
        if (this.repo.kind !== 'prisma' && this.repo.saveIdempotencyKey) {
          await this.repo.saveIdempotencyKey(
            cacheKey,
            submitted.id,
            idempotencyEntry!.expiresAt
          );
        }
      }

      const referenceNo = submitted.changeNo ?? `Pending-${submitted.id}`;
      const linkInfo = buildRequestPreviewUrl(submitted.id);

      await this.auditService.record({
        requestId: submitted.id,
        changeNo: submitted.changeNo,
        actor,
        action: 'REQUEST_SUBMITTED',
        summary: `Submitted request ${submitted.id} (${normalizedItems.length} item(s)) for ${dept.name}; routed to Stage 1 (${deptManagerUser.displayName}). Change No. pending Stage 3 (GPS TL/GL) approval.`,
        metadata: {
          stage1ApproverId: deptManagerUser.id,
          departmentId: dept.id,
          requesterPicEmail: submitted.requesterPicEmail,
          eligibilityOverrideCount: eligibilityOverrides.length
        }
      });

      if (eligibilityOverrides.length > 0) {
        const stageSummary = eligibilityOverrides
          .map(
            (o) =>
              `Stage ${o.stageNumber}${o.stage3Role ? ` (${o.stage3Role})` : ''}: ${o.employeeName} (${o.employeeCode}, ${o.designation})`
          )
          .join('; ');
        await this.auditService.record({
          requestId: submitted.id,
          changeNo: submitted.changeNo,
          actor,
          action: 'ELIGIBILITY_OVERRIDE_FOR_TESTING',
          summary: `Authorized developer testing override applied by ${actor.displayName} (${actor.employeeCode}): ${stageSummary}. All sequential approval stages remain mandatory.`,
          metadata: {
            reason: 'Authorized non-production developer testing override',
            actorId: actor.id,
            actorEmployeeCode: actor.employeeCode,
            actorRole: actor.systemRole,
            overrides: eligibilityOverrides
          }
        });
      }

      // Dispatch submission confirmation & Stage 1 approval email without blocking the HTTP response in live runtime
      await runNotificationTasks([
        () =>
          dispatchNotificationOnce(this.integrations, {
            requestId: submitted.id,
            changeNo: referenceNo,
            stageNumber: 0,
            eventType: 'SUBMISSION_CONFIRMATION',
            recipientEmail: submitted.requesterPicEmail,
            recipientName: actor.displayName,
            subject: 'DMR Request Submitted',
            messageBody: [
              `Hello ${actor.displayName},`,
              '',
              'Your DMR change request has been submitted and is pending review.',
              '',
              'Please open the application using the link below to view the request status.',
              '',
              `DMR Sheet: ${linkInfo.url}`,
              '',
              'Thank you,',
              'IS DIGITALISATION'
            ].join('\n')
          }),
        () =>
          sendApprovalRequestPreview(this.integrations, {
            request: submitted,
            stageNumber: 1,
            stageName: WORKFLOW_STAGES[0].stageName,
            approver: deptManagerUser,
            previousApprovalStatus: `Submitted by ${actor.displayName} at ${nowIso}`,
            requesterName: submitted.requesterName?.trim() || actor.displayName
          })
      ]);

      return submitted;
      } finally {
        if (existingRequestId) {
          this.inFlightDraftSubmits.delete(existingRequestId);
        }
      }
    };

    const runPromise = execute();
    if (cacheKey) {
      this.inFlightIdempotencySubmissions.set(cacheKey, runPromise);
    }
    try {
      return await runPromise;
    } finally {
      if (cacheKey) {
        this.inFlightIdempotencySubmissions.delete(cacheKey);
      }
    }
  }
}
