import { NextFunction, Request, Response } from 'express';
import { env, getDevStage12TestApproverCode } from '../config/env';
import { IntegrationRegistry } from '../integrations/registry';
import { AuthenticatedRequest } from '../middleware/auth';
import { IDataRepository } from '../repositories/types';
import { AdminSetupService } from '../services/adminSetupService';
import { AuditService } from '../services/auditService';
import { canUserViewRequest } from '../services/requestService';
import { ApprovalStageNumber, buildStageEligibilityFilter } from '../services/stageEligibility';
import { resolveMappingStageApproverIds } from '../types/domain';
import { AppError } from '../utils/errors';

export class SupportController {
  constructor(
    private readonly integrations: IntegrationRegistry,
    private readonly auditService: AuditService,
    private readonly adminService: AdminSetupService,
    private readonly repo: IDataRepository
  ) {}

  searchEmployees = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const rawStage = typeof req.query.stage === 'string' ? req.query.stage.trim() : '';
      const rawDeptParam =
        typeof req.query.requesterDeptId === 'string' ? req.query.requesterDeptId.trim() : '';

      if (!rawStage) {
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

      const authDeptId = (req as AuthenticatedRequest).currentUser?.departmentId?.trim() ?? '';
      const effectiveDeptId =
        rawDeptParam || (stageNum === 1 || stageNum === 2 ? authDeptId : '');

      const [allEmployees, queryMatched, allDepartments, requesterDepartment] = await Promise.all([
        this.integrations.directory.searchEmployees(),
        q?.trim() ? this.integrations.directory.searchEmployees(q) : Promise.resolve(null),
        this.integrations.directory.listDepartments(),
        effectiveDeptId
          ? this.integrations.directory.getDepartmentById(effectiveDeptId)
          : Promise.resolve(null)
      ]);

      const predicate = buildStageEligibilityFilter({
        stageNumber: stageNum as ApprovalStageNumber,
        requesterDepartment,
        allEmployees,
        gpsDepartments: allDepartments.filter((d) => d.isGpsDepartment),
        devStage12ApproverCode: getDevStage12TestApproverCode(env)
      });

      const baseList = queryMatched ?? allEmployees;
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
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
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

      const notifications = await this.integrations.notifications.listLogs({ requestId });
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
      const events = await this.auditService.list({ requestId });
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

  createMockUser = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await this.adminService.createMockUser(req.body, req.currentUser!);
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  };

  upsertMockPart = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const part = await this.adminService.upsertMockPart(req.body, req.currentUser!);
      res.status(201).json({ part });
    } catch (err) {
      next(err);
    }
  };
}
