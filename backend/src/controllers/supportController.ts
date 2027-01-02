import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { AuthenticatedRequest } from '../middleware/auth';
import { IDataRepository } from '../repositories/types';
import { AdminSetupService } from '../services/adminSetupService';
import { AuditService } from '../services/auditService';
import { canBypassApproverEligibility } from '../services/developerAccess';
import { canUserCreateRequests, canUserViewRequest } from '../services/requestService';
import {
  ApprovalStageNumber,
  buildStageEligibilityFilter,
  Stage3SubRole
} from '../services/stageEligibility';
import {
  isDefaultDropdownOption,
  ManagedDropdownFieldKey,
  resolveMappingStageApproverIds,
  UserWithDepartment
} from '../types/domain';
import { AppError } from '../utils/errors';
import { createDropdownOptionSchema, zodErrorsToFieldMap } from '../validators/requestSchemas';

const DEFAULT_GLOBAL_LOG_LIMIT = 200;
const MAX_LOG_LIMIT = 500;

function parseOptionalLogLimit(rawLimit: unknown, fallbackLimit?: number): number | undefined {
  if (typeof rawLimit === 'string' && rawLimit.trim() !== '') {
    const trimmed = rawLimit.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new AppError(
        400,
        `Query parameter "limit" must be an integer between 1 and ${MAX_LOG_LIMIT}.`,
        'VALIDATION_ERROR'
      );
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_LOG_LIMIT) {
      throw new AppError(
        400,
        `Query parameter "limit" must be an integer between 1 and ${MAX_LOG_LIMIT}.`,
        'VALIDATION_ERROR'
      );
    }
    return parsed;
  }
  return fallbackLimit;
}

export class SupportController {
  constructor(
    private readonly integrations: IntegrationRegistry,
    private readonly auditService: AuditService,
    private readonly adminService: AdminSetupService,
    private readonly repo: IDataRepository
  ) {}

  searchEmployees = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : undefined;
      const rawStage = typeof req.query.stage === 'string' ? req.query.stage.trim() : '';
      const rawDeptParam =
        typeof req.query.requesterDeptId === 'string' ? req.query.requesterDeptId.trim() : '';
      const includeAllRequested =
        typeof req.query.includeAll === 'string' && req.query.includeAll.trim().toLowerCase() === 'true';
      const actor = (req as AuthenticatedRequest).currentUser;

      // Only non-production authorized developers may bypass stage eligibility filtering in search
      if (!rawStage || (includeAllRequested && canBypassApproverEligibility(actor))) {
        const employees = await this.integrations.directory.searchEmployees(q);
        res.json({
          adapter: this.integrations.directory.adapterName,
          employees
        });
        return;
      }

      const stageNum = Number(rawStage);
      if (!Number.isInteger(stageNum) || stageNum < 1 || stageNum > 5) {
        throw new AppError(400, 'Invalid stage filter. Expected stage 1 through 5.', 'VALIDATION_ERROR', {
          stage: 'Stage filter must be an integer between 1 and 5.'
        });
      }

      const rawRole = typeof req.query.role === 'string' ? req.query.role.trim().toUpperCase() : '';
      let stage3Role: Stage3SubRole | undefined;
      if (rawRole) {
        if (stageNum !== 3 || (rawRole !== 'TL' && rawRole !== 'GL')) {
          throw new AppError(400, 'Invalid role filter. Expected TL or GL for stage 3.', 'VALIDATION_ERROR', {
            role: 'Role filter must be TL or GL for Stage 3.'
          });
        }
        stage3Role = rawRole;
      }

      const authDeptId = (req as AuthenticatedRequest).currentUser?.departmentId?.trim() ?? '';
      const effectiveDeptId =
        rawDeptParam || (stageNum === 1 || stageNum === 2 ? authDeptId : '');

      const [allEmployees, allDepartments, requesterDepartment] = await Promise.all([
        this.integrations.directory.searchEmployees(),
        this.integrations.directory.listDepartments(),
        effectiveDeptId
          ? this.integrations.directory.getDepartmentById(effectiveDeptId)
          : Promise.resolve(null)
      ]);

      const predicate = buildStageEligibilityFilter({
        stageNumber: stageNum as ApprovalStageNumber,
        stage3Role,
        requesterDepartment,
        allEmployees,
        gpsDepartments: allDepartments.filter((d) => d.isGpsDepartment)
      });

      const baseList = q
        ? await this.integrations.directory.searchEmployees(q)
        : allEmployees;
      const employees = baseList.filter((emp) => predicate(emp));
      res.json({
        adapter: this.integrations.directory.adapterName,
        employees
      });
    } catch (err) {
      next(err);
    }
  };

  searchParts = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : undefined;
      const parts = await this.integrations.partMaster.searchParts(q);
      res.json({
        adapter: this.integrations.partMaster.adapterName,
        parts
      });
    } catch (err) {
      next(err);
    }
  };

  getPartByNumber = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const part = await this.integrations.partMaster.getPartByNumber(String(req.params.partNumber));
      if (!part) {
        throw new AppError(404, 'GPS Part Number not found in catalog.', 'PART_NOT_FOUND');
      }
      res.json({ part });
    } catch (err) {
      next(err);
    }
  };

  listDepartments = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const [departments, mappings] = await Promise.all([
        this.integrations.directory.listDepartments(),
        this.integrations.approvalMapping.listMappings()
      ]);

      const neededUserIds = new Set<string>();
      for (const m of mappings) {
        if (m.deptManagerId) neededUserIds.add(m.deptManagerId);
        if (m.deptHodId) neededUserIds.add(m.deptHodId);
        if (m.gpsDmId) neededUserIds.add(m.gpsDmId);
        for (const id of resolveMappingStageApproverIds(m, 3)) neededUserIds.add(id);
        for (const id of resolveMappingStageApproverIds(m, 5)) neededUserIds.add(id);
      }

      const users =
        neededUserIds.size === 0
          ? []
          : this.repo.listUsersByIds
          ? await this.repo.listUsersByIds(Array.from(neededUserIds))
          : await this.integrations.directory.listUsers();

      const activeUsers = users.filter((u) => u.isActive);
      const gpsDept = departments.find((d) => d.isGpsDepartment);
      const gpsMapping = gpsDept ? mappings.find((m) => m.departmentId === gpsDept.id) : undefined;
      const gpsTlGlIds = gpsMapping ? resolveMappingStageApproverIds(gpsMapping, 3) : [];
      const gpsTlGlUsers = gpsTlGlIds
        .map((uid) => activeUsers.find((u) => u.id === uid))
        .filter((u): u is (typeof activeUsers)[number] => Boolean(u));
      const gpsTlGlMissing = gpsTlGlIds.length === 0 || gpsTlGlUsers.length !== gpsTlGlIds.length;
      const gpsDm = gpsMapping ? activeUsers.find((u) => u.id === gpsMapping.gpsDmId) : undefined;
      const gpsHodIds = gpsMapping ? resolveMappingStageApproverIds(gpsMapping, 5) : [];
      const gpsHodUsers = gpsHodIds
        .map((uid) => activeUsers.find((u) => u.id === uid))
        .filter((u): u is (typeof activeUsers)[number] => Boolean(u));
      const gpsHodMissing = gpsHodIds.length === 0 || gpsHodUsers.length !== gpsHodIds.length;
      const stage3Policy = gpsMapping?.stage3ApprovalPolicy ?? env.STAGE3_APPROVAL_POLICY;
      const stage5Policy = gpsMapping?.stage5ApprovalPolicy ?? env.STAGE5_APPROVAL_POLICY;

      const enriched = departments.map((dept) => {
        const mapping = mappings.find((m) => m.departmentId === dept.id);
        const mgr = mapping ? activeUsers.find((u) => u.id === mapping.deptManagerId) : undefined;
        const hod = mapping ? activeUsers.find((u) => u.id === mapping.deptHodId) : undefined;
        return {
          ...dept,
          approvalChainPreview: mapping
            ? {
                deptManagerName: mgr?.displayName ?? 'Unassigned',
                deptManagerCode: mgr?.employeeCode ?? null,
                deptHodName: hod?.displayName ?? 'Unassigned',
                deptHodCode: hod?.employeeCode ?? null,
                gpsTlGlName: gpsTlGlMissing
                  ? 'Unassigned'
                  : gpsTlGlUsers.map((u) => u.displayName).join(' / '),
                gpsTlGlNames: gpsTlGlMissing ? [] : gpsTlGlUsers.map((u) => u.displayName),
                gpsTlGlCodes: gpsTlGlMissing ? [] : gpsTlGlUsers.map((u) => u.employeeCode),
                gpsDmName: gpsDm?.displayName ?? 'Unassigned',
                gpsDmCode: gpsDm?.employeeCode ?? null,
                gpsHodName: gpsHodMissing
                  ? 'Unassigned'
                  : gpsHodUsers.map((u) => u.displayName).join(' / '),
                gpsHodNames: gpsHodMissing ? [] : gpsHodUsers.map((u) => u.displayName),
                gpsHodCodes: gpsHodMissing ? [] : gpsHodUsers.map((u) => u.employeeCode),
                stage3Policy,
                stage5Policy
              }
            : null
        };
      });

      res.json({ departments: enriched });
    } catch (err) {
      next(err);
    }
  };

  listDropdownOptions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawFieldKey =
        typeof req.query.fieldKey === 'string' ? req.query.fieldKey.trim().toUpperCase() : '';
      let filterField: ManagedDropdownFieldKey | undefined;
      if (rawFieldKey) {
        if (rawFieldKey !== 'DIVISION' && rawFieldKey !== 'LINE') {
          throw new AppError(400, 'Invalid dropdown fieldKey.', 'VALIDATION_ERROR', {
            fieldKey: 'fieldKey must be DIVISION or LINE.'
          });
        }
        filterField = rawFieldKey;
      }

      const list = await this.repo.listDropdownOptions(filterField);
      res.json({
        options: {
          DIVISION: list.filter((o) => o.fieldKey === 'DIVISION'),
          LINE: list.filter((o) => o.fieldKey === 'LINE')
        },
        items: list
      });
    } catch (err) {
      next(err);
    }
  };

  private async assertCanManageDropdowns(actor: UserWithDepartment): Promise<void> {
    if (!actor.isActive) {
      throw new AppError(403, 'Forbidden: Inactive users cannot manage dropdown options.', 'FORBIDDEN');
    }

    const isDeptStageApproverRole =
      actor.systemRole === 'MANAGER' || actor.systemRole === 'HOD';
    let isMappedDeptApprover = false;
    if (!isDeptStageApproverRole && !canUserCreateRequests(actor) && actor.systemRole !== 'ADMIN') {
      const mappings = await this.integrations.approvalMapping.listMappings();
      isMappedDeptApprover = mappings.some(
        (m) => m.deptManagerId === actor.id || m.deptHodId === actor.id
      );
    }

    const canManageDropdowns =
      canUserCreateRequests(actor) ||
      isDeptStageApproverRole ||
      isMappedDeptApprover ||
      actor.systemRole === 'ADMIN';

    if (!canManageDropdowns) {
      throw new AppError(
        403,
        'Forbidden: You are not authorized to manage dropdown options.',
        'DROPDOWN_MANAGE_FORBIDDEN'
      );
    }
  }

  createDropdownOption = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      await this.assertCanManageDropdowns(actor);

      const parsed = createDropdownOptionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          400,
          'Invalid dropdown option.',
          'VALIDATION_ERROR',
          zodErrorsToFieldMap(parsed.error)
        );
      }

      const option = await this.repo.createDropdownOption({
        fieldKey: parsed.data.fieldKey,
        value: parsed.data.value,
        createdById: actor.id
      });

      await this.auditService.record({
        requestId: null,
        changeNo: null,
        actor,
        action: 'DROPDOWN_OPTION_ADDED',
        summary: `Added user-managed ${option.fieldKey} option "${option.value}".`,
        metadata: {
          fieldKey: option.fieldKey,
          optionId: option.id,
          value: option.value,
          normalizedValue: option.normalizedValue
        }
      });

      res.status(201).json({ option });
    } catch (err) {
      next(err);
    }
  };

  deleteDropdownOption = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      await this.assertCanManageDropdowns(actor);

      const id = String(req.params.id ?? '').trim();
      if (!id) {
        throw new AppError(400, 'Dropdown option id is required.', 'VALIDATION_ERROR');
      }

      const existing = await this.repo.getDropdownOptionById(id);
      if (!existing || !existing.isActive) {
        throw new AppError(404, 'Dropdown option not found.', 'DROPDOWN_OPTION_NOT_FOUND');
      }

      if (isDefaultDropdownOption(existing.fieldKey, existing.normalizedValue)) {
        throw new AppError(
          403,
          'Forbidden: Built-in default dropdown options cannot be deleted.',
          'DEFAULT_DROPDOWN_PROTECTED'
        );
      }

      if (actor.systemRole !== 'ADMIN' && existing.createdById !== actor.id) {
        throw new AppError(
          403,
          'Forbidden: Only an administrator or the user who added this option can delete it.',
          'DROPDOWN_DELETE_FORBIDDEN'
        );
      }

      const removed = await this.repo.deactivateDropdownOption(existing.id);
      await this.auditService.record({
        requestId: null,
        changeNo: null,
        actor,
        action: 'DROPDOWN_OPTION_REMOVED',
        summary: `Removed user-added ${existing.fieldKey} option "${existing.value}".`,
        metadata: {
          fieldKey: existing.fieldKey,
          optionId: existing.id,
          value: existing.value,
          normalizedValue: existing.normalizedValue
        }
      });

      res.json({ option: removed });
    } catch (err) {
      next(err);
    }
  };

  listNotifications = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const requestId = typeof req.query.requestId === 'string' ? req.query.requestId : undefined;
      const actor = req.currentUser!;

      if (!requestId) {
        // Global development email preview log is restricted to ADMIN only
        if (actor.systemRole !== 'ADMIN') {
          throw new AppError(
            403,
            'Forbidden: Global development notification logs require ADMIN role.',
            'ADMIN_REQUIRED'
          );
        }
      } else {
        const target = await this.repo.getRequestById(requestId);
        if (!target) {
          throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
        }
        if (!canUserViewRequest(actor, target)) {
          throw new AppError(
            403,
            'Forbidden: You are not authorized to view notifications for this request.',
            'FORBIDDEN'
          );
        }
      }

      const limit = parseOptionalLogLimit(
        req.query.limit,
        requestId ? undefined : DEFAULT_GLOBAL_LOG_LIMIT
      );
      const notifications = await this.integrations.notifications.listLogs({ requestId, limit });
      res.json({
        adapter: this.integrations.notifications.adapterName,
        notifications
      });
    } catch (err) {
      next(err);
    }
  };

  listAuditEvents = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const requestId = typeof req.query.requestId === 'string' ? req.query.requestId : undefined;
      const actor = req.currentUser!;
      if (!requestId) {
        if (actor.systemRole !== 'ADMIN') {
          throw new AppError(
            403,
            'Forbidden: Global audit logs require ADMIN role.',
            'ADMIN_REQUIRED'
          );
        }
      } else {
        const target = await this.repo.getRequestById(requestId);
        if (!target) {
          throw new AppError(404, 'Change request not found.', 'NOT_FOUND');
        }
        if (!canUserViewRequest(actor, target)) {
          throw new AppError(
            403,
            'Forbidden: You are not authorized to view audit events for this request.',
            'FORBIDDEN'
          );
        }
      }
      const limit = parseOptionalLogLimit(
        req.query.limit,
        requestId ? undefined : DEFAULT_GLOBAL_LOG_LIMIT
      );
      const events = await this.auditService.list({ requestId, limit });
      res.json({ events });
    } catch (err) {
      next(err);
    }
  };

  getAdminSetup = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const setup = await this.adminService.getSetupOverview();
      res.json({
        ...setup,
        adapters: {
          partMaster: this.integrations.partMaster.adapterName,
          directory: this.integrations.directory.adapterName,
          approvalMapping: this.integrations.approvalMapping.adapterName,
          auth: this.integrations.auth.adapterName,
          notifications: this.integrations.notifications.adapterName
        }
      });
    } catch (err) {
      next(err);
    }
  };

  updateMapping = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.adminService.updateApprovalMapping(
        String(req.params.departmentId),
        req.body,
        req.currentUser!
      );
      res.json({ mapping: updated });
    } catch (err) {
      next(err);
    }
  };
}
