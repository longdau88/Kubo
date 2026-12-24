import { Router, type RequestHandler } from 'express';
import type { AdminController } from '../controllers/admin.controller.js';
import { requireSystemRole } from '../middlewares/auth.middleware.js';
import { validateParams } from '../middlewares/validate.middleware.js';
import { userIdParamSchema } from '../validators/auth.validator.js';
import { projectIdParamSchema } from '../validators/project.validator.js';

export function createAdminRouter(
  controller: AdminController,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth, requireSystemRole(['super_admin', 'org_admin']));

  router.get('/stats', controller.getStats);
  router.get('/users', controller.listUsers);
  router.get('/projects', controller.listProjects);
  router.get('/audit-logs', controller.listAuditLogs);
  router.post(
    '/users/:userId/revoke-sessions',
    validateParams(userIdParamSchema),
    controller.revokeUserSessions
  );
  router.delete(
    '/projects/:id/permanent',
    validateParams(projectIdParamSchema),
    controller.permanentlyDeleteProject
  );

  return router;
}
