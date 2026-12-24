import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { requireSystemRole } from '../middlewares/auth.middleware.js';
import { validateBody, validateParams } from '../middlewares/validate.middleware.js';
import {
  changePasswordSchema,
  createUserSchema,
  loginSchema,
  registerSchema,
  updateUserSchema,
  userIdParamSchema,
} from '../validators/auth.validator.js';

export function createAuthRouter(
  controller: AuthController,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.post('/login', validateBody(loginSchema), controller.login);
  router.post('/register', validateBody(registerSchema), controller.register);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', requireAuth, controller.me);
  router.post(
    '/change-password',
    requireAuth,
    validateBody(changePasswordSchema),
    controller.changePassword
  );

  return router;
}

export function createUsersRouter(
  controller: AuthController,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.use(requireAuth);
  router.get('/', controller.listUsers);
  router.post(
    '/',
    requireSystemRole(['super_admin', 'org_admin']),
    validateBody(createUserSchema),
    controller.createUser
  );
  router.patch(
    '/:userId',
    requireSystemRole(['super_admin', 'org_admin']),
    validateParams(userIdParamSchema),
    validateBody(updateUserSchema),
    controller.updateUser
  );

  return router;
}
