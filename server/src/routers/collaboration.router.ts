import { Router, type RequestHandler } from 'express';
import type { CollaborationController } from '../controllers/collaboration.controller.js';
import { requireSystemRole } from '../middlewares/auth.middleware.js';

export function createOrgPricebookRouter(
  controller: CollaborationController,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);

  // All org members can read the org pricebook to sync into their project
  router.get('/', controller.listPricebook);
  // Only org_admin / super_admin can mutate org pricebook
  router.post('/', requireSystemRole(['super_admin', 'org_admin']), controller.upsertPricebookItem);
  router.post('/bulk', requireSystemRole(['super_admin', 'org_admin']), controller.bulkImportPricebook);
  router.delete(
    '/:itemId',
    requireSystemRole(['super_admin', 'org_admin']),
    controller.deletePricebookItem
  );
  return router;
}

export function createProjectCollaborationRouter(
  controller: CollaborationController,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/:id/portal', controller.getProjectPortalState);
  router.patch('/:id/portal/comments/:commentId', controller.toggleProjectCommentStatus);
  router.post('/:id/presence/heartbeat', controller.heartbeatPresence);
  router.get('/:id/presence', controller.listPresence);
  router.delete('/:id/presence', controller.leavePresence);
  return router;
}

export function createPublicPortalRouter(controller: CollaborationController): Router {
  const router = Router();
  router.get('/:token/portal', controller.getPublicPortalState);
  router.post('/:token/portal/comments', controller.addPublicPortalComment);
  router.post('/:token/portal/approval', controller.submitPublicPortalApproval);
  return router;
}
