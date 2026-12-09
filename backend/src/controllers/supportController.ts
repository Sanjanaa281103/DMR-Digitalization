import { NextFunction, Request, Response } from 'express';
import { IntegrationRegistry } from '../integrations/registry';
import { AuthenticatedRequest } from '../middleware/auth';
import { IDataRepository } from '../repositories/types';
import { AdminSetupService } from '../services/adminSetupService';
import { AuditService } from '../services/auditService';
import { canUserViewRequest } from '../services/requestService';
import { AppError } from '../utils/errors';

export class SupportController {
  constructor(
    private readonly integrations: IntegrationRegistry,
    private readonly auditService: AuditService,
    private readonly adminService: AdminSetupService,
    private readonly repo: IDataRepository
  ) {}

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
      const [departments, mappings, users] = await Promise.all([
        this.integrations.directory.listDepartments(),
        this.integrations.approvalMapping.listMappings(),
        this.integrations.directory.listUsers()
      ]);

      const gpsDept = departments.find((d) => d.isGpsDepartment);
      const gpsMapping = gpsDept ? mappings.find((m) => m.departmentId === gpsDept.id) : undefined;
      const gpsTlGl = gpsMapping
        ? users.find((u) => u.id === gpsMapping.gpsTlGlId)
        : undefined;
      const gpsDm = gpsMapping ? users.find((u) => u.id === gpsMapping.gpsDmId) : undefined;
      const gpsHod = gpsMapping ? users.find((u) => u.id === gpsMapping.gpsHodId) : undefined;

      const enriched = departments.map((dept) => {
        const mapping = mappings.find((m) => m.departmentId === dept.id);
        const mgr = mapping ? users.find((u) => u.id === mapping.deptManagerId) : undefined;
        const hod = mapping ? users.find((u) => u.id === mapping.deptHodId) : undefined;
        return {
          ...dept,
          approvalChainPreview: mapping
            ? {
                deptManagerName: mgr?.displayName ?? 'Unassigned',
                deptHodName: hod?.displayName ?? 'Unassigned',
                gpsTlGlName: gpsTlGl?.displayName ?? 'Unassigned',
                gpsDmName: gpsDm?.displayName ?? 'Unassigned',
                gpsHodName: gpsHod?.displayName ?? 'Unassigned'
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
