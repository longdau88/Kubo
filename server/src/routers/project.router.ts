import { Router, type RequestHandler } from 'express';
import type { ProjectController } from '../controllers/project.controller.js';
import { validateBody, validateParams } from '../middlewares/validate.middleware.js';
import {
  createDrawingSchema,
  createProgressSchema,
  createProjectSchema,
  createRevisionSchema,
  createShareLinkSchema,
  fieldInspectionPatchSchema,
  projectDrawingParamSchema,
  projectIdParamSchema,
  projectMemberParamSchema,
  projectProgressParamSchema,
  projectRevisionParamSchema,
  updateMemberRoleSchema,
  updateProjectSchema,
  updateProjectVisibilitySchema,
  upsertMemberSchema,
} from '../validators/project.validator.js';

export function createProjectRouter(
  controller: ProjectController,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);

  // Project CRUD
  router.get('/', controller.list);
  router.post('/', validateBody(createProjectSchema), controller.create);
  router.get('/:id', validateParams(projectIdParamSchema), controller.getById);
  router.put(
    '/:id',
    validateParams(projectIdParamSchema),
    validateBody(updateProjectSchema),
    controller.update
  );
  router.patch(
    '/:id/field-inspection',
    validateParams(projectIdParamSchema),
    validateBody(fieldInspectionPatchSchema),
    controller.patchFieldInspection
  );
  router.patch(
    '/:id/visibility',
    validateParams(projectIdParamSchema),
    validateBody(updateProjectVisibilitySchema),
    controller.updateVisibility
  );
  router.delete('/:id', validateParams(projectIdParamSchema), controller.delete);
  router.post('/:id/restore', validateParams(projectIdParamSchema), controller.restore);

  // RBAC Project Members
  router.get('/:id/members', validateParams(projectIdParamSchema), controller.listMembers);
  router.post(
    '/:id/members',
    validateParams(projectIdParamSchema),
    validateBody(upsertMemberSchema),
    controller.upsertMember
  );
  router.patch(
    '/:id/members/:userId',
    validateParams(projectMemberParamSchema),
    validateBody(updateMemberRoleSchema),
    controller.updateMemberRole
  );
  router.delete(
    '/:id/members/:userId',
    validateParams(projectMemberParamSchema),
    controller.removeMember
  );

  // Revision Snapshots (Version History)
  router.get('/:id/revisions', validateParams(projectIdParamSchema), controller.listRevisions);
  router.post(
    '/:id/revisions',
    validateParams(projectIdParamSchema),
    validateBody(createRevisionSchema),
    controller.createRevision
  );
  router.post(
    '/:id/revisions/:revisionId/restore',
    validateParams(projectRevisionParamSchema),
    controller.restoreRevision
  );

  // Read-only Share Links
  router.get('/:id/share-links', validateParams(projectIdParamSchema), controller.listShareLinks);
  router.post(
    '/:id/share-links',
    validateParams(projectIdParamSchema),
    validateBody(createShareLinkSchema),
    controller.createShareLink
  );
  router.delete('/:id/share-links/:linkId', controller.revokeShareLink);

  // Audit Logs
  router.get('/:id/audit-logs', validateParams(projectIdParamSchema), controller.listAuditLogs);

  // Drawing dossier (Hiện trạng / Thiết kế dự kiến / Hoàn công)
  router.get('/:id/drawings', validateParams(projectIdParamSchema), controller.listDrawings);
  router.post(
    '/:id/drawings',
    validateParams(projectIdParamSchema),
    validateBody(createDrawingSchema),
    controller.createDrawing
  );
  router.get(
    '/:id/drawings/:drawingId',
    validateParams(projectDrawingParamSchema),
    controller.getDrawing
  );
  router.delete(
    '/:id/drawings/:drawingId',
    validateParams(projectDrawingParamSchema),
    controller.deleteDrawing
  );

  // Construction progress timeline (Nhật ký tiến độ thi công)
  router.get('/:id/progress', validateParams(projectIdParamSchema), controller.listProgress);
  router.post(
    '/:id/progress',
    validateParams(projectIdParamSchema),
    validateBody(createProgressSchema),
    controller.createProgress
  );
  router.delete(
    '/:id/progress/:progressId',
    validateParams(projectProgressParamSchema),
    controller.deleteProgress
  );

  return router;
}

export function createPublicShareRouter(controller: ProjectController): Router {
  const router = Router();
  router.get('/:token', controller.resolvePublicShare);
  return router;
}
