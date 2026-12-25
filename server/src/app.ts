import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { AppEnv } from './config/env.js';
import type { DbClient } from './db/database.js';
import { UserRepository } from './repositories/user.repository.js';
import { ProjectRepository } from './repositories/project.repository.js';
import { TrackingRepository } from './repositories/tracking.repository.js';
import { AdminRepository } from './repositories/admin.repository.js';
import { CollaborationRepository } from './repositories/collaboration.repository.js';
import { AuthService } from './services/auth.service.js';
import { ProjectService } from './services/project.service.js';
import { AdminService } from './services/admin.service.js';
import { AuthController } from './controllers/auth.controller.js';
import { ProjectController } from './controllers/project.controller.js';
import { AdminController } from './controllers/admin.controller.js';
import { CollaborationController } from './controllers/collaboration.controller.js';
import { createRequireAuth } from './middlewares/auth.middleware.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { performanceMiddleware } from './middlewares/performance.middleware.js';
import { createAuthRouter, createUsersRouter } from './routers/auth.router.js';
import { createProjectRouter, createPublicShareRouter } from './routers/project.router.js';
import { createAdminRouter, createOrgContextRouter } from './routers/admin.router.js';
import {
  createOrgPricebookRouter,
  createProjectCollaborationRouter,
  createPublicPortalRouter,
} from './routers/collaboration.router.js';
import { sendSuccess } from './utils/apiResponse.js';

export function createApp(db: DbClient, cfg: AppEnv): Express {
  const app = express();

  const allowedOrigins = cfg.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const vercelOrigin = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null;
  const vercelProdOrigin = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : null;

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          allowedOrigins.includes('*') ||
          allowedOrigins.includes(origin) ||
          (vercelOrigin && origin === vercelOrigin) ||
          (vercelProdOrigin && origin === vercelProdOrigin) ||
          (Boolean(process.env.VERCEL) && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin))
        ) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(performanceMiddleware);
  const jsonParser = express.json({ limit: '15mb' });
  app.use((req, res, next) => {
    // If Vercel's runtime already parsed req.body into a plain object, don't re-read the drained stream
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  // Healthcheck
  app.get('/api/v1/health', (_req, res) => {
    sendSuccess(
      res,
      {
        service: 'kubo-backend',
        dialect: db.dialect,
        timestamp: new Date().toISOString(),
      },
      'Kubo Backend hoạt động bình thường'
    );
  });

  // Dependency Injection (Repositories -> Services -> Controllers -> Routers)
  const userRepo = new UserRepository(db);
  const projectRepo = new ProjectRepository(db);
  const trackingRepo = new TrackingRepository(db);
  const adminRepo = new AdminRepository(db);
  const collabRepo = new CollaborationRepository(db);
  const authService = new AuthService(userRepo, cfg, adminRepo);
  const projectService = new ProjectService(projectRepo, userRepo, trackingRepo);
  const adminService = new AdminService(adminRepo, userRepo, collabRepo);
  const authController = new AuthController(authService, cfg);
  const projectController = new ProjectController(projectService);
  const adminController = new AdminController(adminService);
  const collabController = new CollaborationController(collabRepo, projectRepo);
  const requireAuth = createRequireAuth(cfg);

  app.use('/api/v1/auth', createAuthRouter(authController, requireAuth));
  app.use('/api/v1/users', createUsersRouter(authController, requireAuth));
  app.use('/api/v1/projects', createProjectRouter(projectController, requireAuth));
  app.use('/api/v1/projects', createProjectCollaborationRouter(collabController, requireAuth));
  app.use('/api/v1/pricebook', createOrgPricebookRouter(collabController, requireAuth));
  app.use('/api/v1/org', createOrgContextRouter(adminController, requireAuth));
  app.use('/api/v1/admin', createAdminRouter(adminController, requireAuth));
  app.use('/api/v1/share', createPublicShareRouter(projectController));
  app.use('/api/v1/share', createPublicPortalRouter(collabController));

  // Centralized 404 & Error Handler
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
