import { NextFunction, Response, Router } from 'express';
import { AuthController } from '../controllers/authController';
import { DevToolsController } from '../controllers/devToolsController';
import { RequestController } from '../controllers/requestController';
import { SupportController } from '../controllers/supportController';
import { WorkflowController } from '../controllers/workflowController';
import { IntegrationRegistry } from '../integrations/productionRegistry';
import { AuthenticatedRequest, createAuthMiddleware } from '../middleware/auth';
import { AuthRateLimitConfig, createAuthRateLimitMiddleware } from '../middleware/authRateLimit';
import { IDataRepository } from '../repositories/types';
import { AdminSetupService } from '../services/adminSetupService';
import { AuditService } from '../services/auditService';
import { canAccessDevTools } from '../services/developerAccess';
import { RequestService } from '../services/requestService';
import { WorkflowService } from '../services/workflowService';
import { AppError } from '../utils/errors';

function requireAdmin(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  if (!req.currentUser || req.currentUser.systemRole !== 'ADMIN') {
    return next(
      new AppError(
        403,
        'Forbidden: Development/Admin Setup modifications require ADMIN role.',
        'ADMIN_REQUIRED'
      )
    );
  }
  return next();
}

function requireDeveloper(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  if (!req.currentUser || !canAccessDevTools(req.currentUser)) {
    return next(
      new AppError(
        403,
        'Forbidden: Developer Testing Tools are restricted to authorized non-production developers.',
        'DEVELOPER_ACCESS_REQUIRED'
      )
    );
  }
  return next();
}

export function createApiRouter(
  repo: IDataRepository,
  integrations: IntegrationRegistry,
  options?: { authRateLimit?: AuthRateLimitConfig }
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(integrations);

  const requestService = new RequestService(repo, integrations);
  const workflowService = new WorkflowService(repo, integrations);
  const auditService = new AuditService(repo);
  const adminService = new AdminSetupService(repo, integrations);

  const authController = new AuthController(integrations, repo);
  const devToolsController = new DevToolsController(repo, integrations, auditService);
  const requestController = new RequestController(requestService);
  const workflowController = new WorkflowController(workflowService);
  const supportController = new SupportController(integrations, auditService, adminService, repo);

  // Health & auth status (unauthenticated)
  router.get('/health', async (_req, res) => {
    try {
      if (repo.ping) {
        await repo.ping();
      }
      res.json({
        status: 'ok',
        database: 'ok',
        dataStore: repo.kind,
        authMode: integrations.auth.mode
      });
    } catch (err) {
      console.error('[Health Check Failed]', {
        dataStore: repo.kind,
        error: err instanceof Error ? err.message : String(err)
      });
      res.status(503).json({
        status: 'degraded',
        database: 'unavailable',
        dataStore: repo.kind,
        authMode: integrations.auth.mode
      });
    }
  });

  // Employee Authentication, Self-Service SMTP Activation, Password Reset & Session Endpoints
  router.get('/auth/status', authController.authStatus);
  router.post(
    '/auth/login',
    createAuthRateLimitMiddleware(repo, 'login', options?.authRateLimit),
    authController.login
  );
  router.post(
    '/auth/activate/request',
    createAuthRateLimitMiddleware(repo, 'activateRequest', options?.authRateLimit),
    authController.requestActivation
  );
  router.post(
    '/auth/activate',
    createAuthRateLimitMiddleware(repo, 'activateConfirm', options?.authRateLimit),
    authController.activate
  );
  router.post(
    '/auth/forgot-password',
    createAuthRateLimitMiddleware(repo, 'forgotPassword', options?.authRateLimit),
    authController.forgotPassword
  );
  router.post(
    '/auth/reset-password',
    createAuthRateLimitMiddleware(repo, 'resetPassword', options?.authRateLimit),
    authController.resetPassword
  );
  router.post('/auth/logout', requireAuth, authController.logout);
  router.get('/auth/me', requireAuth, authController.me);

  // Form options & directory
  router.get('/departments', requireAuth, supportController.listDepartments);
  router.get('/dropdown-options', requireAuth, supportController.listDropdownOptions);
  router.post('/dropdown-options', requireAuth, supportController.createDropdownOption);
  router.delete('/dropdown-options/:id', requireAuth, supportController.deleteDropdownOption);
  router.get('/employees', requireAuth, supportController.searchEmployees);
  router.get('/parts', requireAuth, supportController.searchParts);
  router.get('/parts/:partNumber', requireAuth, supportController.getPartByNumber);

  // Dashboard & Requests
  router.get('/dashboard', requireAuth, requestController.dashboardSummary);
  router.get('/requests/next-change-no', requireAuth, requestController.previewNextChangeNo);
  router.get('/requests/export', requireAuth, requestController.exportExcel);
  router.get('/requests', requireAuth, requestController.list);
  router.get('/requests/:id', requireAuth, requestController.getById);
  router.get('/requests/:id/pdf', requireAuth, requestController.downloadPdf);
  router.post('/requests/drafts', requireAuth, requestController.createDraft);
  router.put('/requests/:id/draft', requireAuth, requestController.updateDraft);
  router.put('/requests/:id', requireAuth, requestController.updateByApprover);
  router.post('/requests/:id/cancel', requireAuth, requestController.cancelDraft);
  router.post('/requests/submit', requireAuth, requestController.submitNew);
  router.post('/requests/:id/submit', requireAuth, requestController.submitExistingDraft);

  // Sequential Approval Workflow actions
  router.post('/requests/:id/approve', requireAuth, workflowController.approve);
  router.post('/requests/:id/reject', requireAuth, workflowController.reject);

  // Notifications & Audit
  router.get('/notifications', requireAuth, supportController.listNotifications);
  router.get('/audit-events', requireAuth, supportController.listAuditEvents);

  // Admin Setup (strictly restricted to ADMIN role on server)
  router.get('/admin/setup', requireAuth, requireAdmin, supportController.getAdminSetup);
  router.put('/admin/mappings/:departmentId', requireAuth, requireAdmin, supportController.updateMapping);

  // Non-Production Developer Testing Tools (strictly blocked in production & for ordinary users)
  router.get('/dev-tools/overview', requireAuth, requireDeveloper, devToolsController.getOverview);
  router.post(
    '/dev-tools/notifications/:id/retry',
    requireAuth,
    requireDeveloper,
    devToolsController.retryNotification
  );
  router.post(
    '/dev-tools/test-email',
    requireAuth,
    requireDeveloper,
    devToolsController.sendTestEmail
  );

  return router;
}
