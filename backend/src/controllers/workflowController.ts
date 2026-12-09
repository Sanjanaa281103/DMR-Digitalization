import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { WorkflowService } from '../services/workflowService';

export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  approve = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.workflowService.approveStage(
        String(req.params.id),
        req.body,
        req.currentUser!
      );
      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  };

  reject = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.workflowService.rejectStage(
        String(req.params.id),
        req.body,
        req.currentUser!
      );
      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  };
}
