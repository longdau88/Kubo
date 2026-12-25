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

  // Single-roundtrip high-speed bootstrap
  router.get('/bootstrap', controller.getBootstrap);

  router.get('/stats', controller.getStats);
  router.get('/users', controller.listUsers);
  router.get('/projects', controller.listProjects);
  router.get('/audit-logs', controller.listAuditLogs);
  router.get('/share-links', controller.listShareLinks);
  router.delete('/share-links/:linkId', controller.revokeShareLink);
  router.get('/presence', controller.listLivePresence);
  router.get('/storage', controller.getStorageBreakdown);
  router.post('/storage/cleanup', controller.cleanupStorage);
  router.get('/settings', controller.getOrgSettings);
  router.put('/settings', controller.updateOrgSettings);

  router.post('/users/revoke-all-sessions', controller.revokeAllOrgSessions);
  router.post(
    '/users/:userId/revoke-sessions',
    validateParams(userIdParamSchema),
    controller.revokeUserSessions
  );
  router.post(
    '/projects/:id/transfer-owner',
    validateParams(projectIdParamSchema),
    controller.transferProjectOwner
  );
  router.patch(
    '/projects/:id/status',
    validateParams(projectIdParamSchema),
    controller.updateProjectStatus
  );
  router.delete(
    '/projects/:id/permanent',
    validateParams(projectIdParamSchema),
    controller.permanentlyDeleteProject
  );

  return router;
}

/**
 * Authenticated org context endpoint for ALL organization members
 * (returns org PDF branding & active system broadcast banner, cached in memory for <2ms response).
 */
export function createOrgContextRouter(
  controller: AdminController,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);
  router.get('/context', controller.getOrgSettings);
  return router;
}
