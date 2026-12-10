import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { isGpsPrivilegedUser, RequestService } from '../services/requestService';
import { AppError } from '../utils/errors';

export class RequestController {
  constructor(private readonly requestService: RequestService) {}

  list = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
      const status = typeof req.query.status === 'string' && req.query.status !== 'ALL'
        ? req.query.status
        : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;

      const filter: {
        requesterId?: string;
        requesterDeptId?: string;
        assignedApproverId?: string;
        status?: string;
        search?: string;
      } = { status, search };

      if (scope === 'mine') {
        filter.requesterId = actor.id;
      } else if (scope === 'inbox') {
        const canAccessInbox = await this.requestService.isAuthorizedApprover(actor);
        if (!canAccessInbox) {
          throw new AppError(
            403,
            'Forbidden: Approval Inbox is restricted to authorized approvers.',
            'APPROVER_REQUIRED'
          );
        }
        filter.assignedApproverId = actor.id;
      } else if (!isGpsPrivilegedUser(actor)) {
        filter.requesterDeptId = actor.departmentId;
      }

      const requests = await this.requestService.listRequests(filter);
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  };

  dashboardSummary = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      const isGpsUser = isGpsPrivilegedUser(actor);
      const isApprover = await this.requestService.isAuthorizedApprover(actor);

      const [scopedRequests, myRequests, pendingMyApproval] = await Promise.all([
        this.requestService.listRequests(isGpsUser ? undefined : { requesterDeptId: actor.departmentId }),
        this.requestService.listRequests({ requesterId: actor.id }),
        isApprover
          ? this.requestService.listRequests({ assignedApproverId: actor.id })
          : Promise.resolve([])
      ]);

      const counts = {
        total: scopedRequests.length,
        draft: scopedRequests.filter((r) => r.status === 'DRAFT').length,
        inApproval: scopedRequests.filter((r) => r.status === 'IN_APPROVAL').length,
        finalApproved: scopedRequests.filter((r) => r.status === 'FINAL_APPROVED').length,
        rejected: scopedRequests.filter(
          (r) => r.status === 'REJECTED' || r.status === 'RETURNED_FOR_CORRECTION'
        ).length,
        myRequestsCount: myRequests.length,
        pendingMyApprovalCount: pendingMyApproval.length
      };

      res.json({
        visibilityScope: isGpsUser ? 'ALL_DEPARTMENTS' : 'DEPARTMENT_ONLY',
        departmentName: actor.department?.name ?? '',
        isApprover,
        counts,
        pendingApprovals: pendingMyApproval,
        recentRequests: scopedRequests.slice(0, 8)
      });
    } catch (err) {
      next(err);
    }
  };

  previewNextChangeNo = async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const nextChangeNo = await this.requestService.previewNextChangeNo();
      res.json({
        nextChangeNo,
        rule: 'GPS+MMYY+Serial (Ex. GPS090615001)'
      });
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const request = await this.requestService.getRequestByIdForUser(
        String(req.params.id),
        req.currentUser!
      );
      res.json({ request });
    } catch (err) {
      next(err);
    }
  };

  downloadPdf = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { buffer, filename } = await this.requestService.generateRequestPdfForUser(
        String(req.params.id),
        req.currentUser!
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  };

  createDraft = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const created = await this.requestService.createDraft(req.body, req.currentUser!);
      res.status(201).json({ request: created });
    } catch (err) {
      next(err);
    }
  };

  updateDraft = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.requestService.updateDraft(
        String(req.params.id),
        req.body,
        req.currentUser!
      );
      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  };

  cancelDraft = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.requestService.cancelDraft(
        String(req.params.id),
        req.currentUser!
      );
      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  };

  submitNew = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('x-idempotency-key') ?? undefined;
      const submitted = await this.requestService.submitNewOrDraft(
        req.body,
        req.currentUser!,
        undefined,
        idempotencyKey
      );
      res.status(201).json({ request: submitted });
    } catch (err) {
      next(err);
    }
  };

  submitExistingDraft = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const idempotencyKey = req.header('x-idempotency-key') ?? undefined;
      const submitted = await this.requestService.submitNewOrDraft(
        req.body,
        req.currentUser!,
        String(req.params.id),
        idempotencyKey
      );
      res.json({ request: submitted });
    } catch (err) {
      next(err);
    }
  };
}
