import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import {
  buildExcelExportFilename,
  generateRequestsExcelBuffer
} from '../services/excelService';
import {
  canUserCreateRequests,
  isGpsPrivilegedUser,
  RequestService
} from '../services/requestService';
import { UserWithDepartment } from '../types/domain';
import { parseDateRangeQuery } from '../utils/dateRange';
import { AppError } from '../utils/errors';

function withAuthenticatedRequesterProfile(
  rawBody: unknown,
  actor: UserWithDepartment
): Record<string, unknown> {
  const base =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? { ...(rawBody as Record<string, unknown>) }
      : {};
  return {
    ...base,
    requesterDeptId: actor.departmentId?.trim() ?? '',
    requesterPicEmail: actor.email?.trim() ?? ''
  };
}

function parsePaginationParams(query: { limit?: unknown; offset?: unknown }): {
  limit?: number;
  offset?: number;
} {
  let limit: number | undefined;
  let offset: number | undefined;
  if (typeof query.limit === 'string' && query.limit.trim() !== '') {
    const parsedLimit = Number.parseInt(query.limit, 10);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
      throw new AppError(400, 'Query parameter "limit" must be an integer between 1 and 500.', 'VALIDATION_ERROR');
    }
    limit = parsedLimit;
  }
  if (typeof query.offset === 'string' && query.offset.trim() !== '') {
    const parsedOffset = Number.parseInt(query.offset, 10);
    if (!Number.isFinite(parsedOffset) || parsedOffset < 0) {
      throw new AppError(400, 'Query parameter "offset" must be a non-negative integer.', 'VALIDATION_ERROR');
    }
    offset = parsedOffset;
  }
  return { limit, offset };
}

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
      const { fromDate, toDate } = parseDateRangeQuery({
        fromDate: req.query.fromDate,
        toDate: req.query.toDate,
        tzOffset: req.query.tzOffset
      });
      const { limit, offset } = parsePaginationParams({
        limit: req.query.limit,
        offset: req.query.offset
      });

      const filter: {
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
      } = { status, search, fromDate, toDate, limit, offset };

      const isGpsUser = isGpsPrivilegedUser(actor);
      if (isGpsUser) {
        filter.excludeDrafts = true;
      }

      if (scope === 'mine') {
        if (!canUserCreateRequests(actor)) {
          throw new AppError(
            403,
            'Forbidden: My Requests is restricted to non-GPS requester roles.',
            'MY_REQUESTS_RESTRICTED'
          );
        }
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
        const requests = await this.requestService.listRequests(filter);
        res.json({ requests });
        return;
      } else if (!isGpsUser) {
        const requests = await this.requestService.listVisibleRequestsForUser(actor, {
          status,
          search,
          fromDate,
          toDate,
          limit,
          offset
        });
        res.json({ requests });
        return;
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
      const { fromDate, toDate } = parseDateRangeQuery({
        fromDate: req.query.fromDate,
        toDate: req.query.toDate,
        tzOffset: req.query.tzOffset
      });

      const {
        isGpsUser,
        canCreateRequest,
        isApprover,
        scopedRequests,
        myRequests,
        pendingMyApproval
      } = await this.requestService.getDashboardData(actor, { fromDate, toDate });

      const counts = {
        total: scopedRequests.length,
        draft: isGpsUser ? 0 : scopedRequests.filter((r) => r.status === 'DRAFT').length,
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
        canCreateRequest,
        isGpsUser,
        counts,
        pendingApprovals: pendingMyApproval,
        recentRequests: scopedRequests.slice(0, 8)
      });
    } catch (err) {
      next(err);
    }
  };

  previewNextChangeNo = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      if (!canUserCreateRequests(actor) && actor.systemRole !== 'GPS_TL_GL') {
        throw new AppError(
          403,
          'Forbidden: Change No. preview is restricted to authorized requesters and GPS TL/GL.',
          'REQUESTER_REQUIRED'
        );
      }
      const nextChangeNo = await this.requestService.previewNextChangeNo();
      res.json({
        nextChangeNo,
        rule: 'GPS+MM+YYYY+Serial (Ex. GPS0120260001) — assigned upon GPS TL/GL approval'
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

  exportExcel = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
      const status =
        typeof req.query.status === 'string' && req.query.status !== 'ALL'
          ? req.query.status
          : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const rawFrom = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
      const rawTo = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;

      const { fromDate, toDate } = parseDateRangeQuery({
        fromDate: req.query.fromDate,
        toDate: req.query.toDate,
        tzOffset: req.query.tzOffset
      });

      const isGpsUser = isGpsPrivilegedUser(actor);
      let matchingRequests;

      if (scope === 'mine') {
        if (!canUserCreateRequests(actor)) {
          throw new AppError(
            403,
            'Forbidden: My Requests export is restricted to non-GPS requester roles.',
            'MY_REQUESTS_RESTRICTED'
          );
        }
        matchingRequests = await this.requestService.listRequests({
          requesterId: actor.id,
          status,
          search,
          fromDate,
          toDate
        });
      } else if (isGpsUser) {
        matchingRequests = await this.requestService.listRequests({
          excludeDrafts: true,
          status,
          search,
          fromDate,
          toDate
        });
      } else {
        matchingRequests = await this.requestService.listVisibleRequestsForUser(actor, {
          status,
          search,
          fromDate,
          toDate
        });
      }

      const buffer = await generateRequestsExcelBuffer(matchingRequests);
      const filename = buildExcelExportFilename(rawFrom, rawTo);

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Export-Row-Count', String(matchingRequests.length));
      res.setHeader('Content-Length', String(buffer.length));
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  };

  createDraft = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      const created = await this.requestService.createDraft(
        withAuthenticatedRequesterProfile(req.body, actor),
        actor
      );
      res.status(201).json({ request: created });
    } catch (err) {
      next(err);
    }
  };

  updateDraft = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      const updated = await this.requestService.updateDraft(
        String(req.params.id),
        withAuthenticatedRequesterProfile(req.body, actor),
        actor
      );
      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  };

  updateByApprover = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const actor = req.currentUser!;
      const updated = await this.requestService.updateRequestByApprover(
        String(req.params.id),
        req.body,
        actor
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
      const actor = req.currentUser!;
      const idempotencyKey = req.header('x-idempotency-key') ?? undefined;
      const submitted = await this.requestService.submitNewOrDraft(
        withAuthenticatedRequesterProfile(req.body, actor),
        actor,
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
      const actor = req.currentUser!;
      const idempotencyKey = req.header('x-idempotency-key') ?? undefined;
      const submitted = await this.requestService.submitNewOrDraft(
        withAuthenticatedRequesterProfile(req.body, actor),
        actor,
        String(req.params.id),
        idempotencyKey
      );
      res.json({ request: submitted });
    } catch (err) {
      next(err);
    }
  };
}
