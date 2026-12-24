import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { AppEnv } from './config/env.js';
import type { DbClient } from './db/database.js';
import { UserRepository } from './repositories/user.repository.js';
import { ProjectRepository } from './repositories/project.repository.js';
import { AuthService } from './services/auth.service.js';
import { ProjectService } from './services/project.service.js';
import { AuthController } from './controllers/auth.controller.js';
import { ProjectController } from './controllers/project.controller.js';
import { createRequireAuth } from './middlewares/auth.middleware.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { createAuthRouter, createUsersRouter } from './routers/auth.router.js';
import { createProjectRouter, createPublicShareRouter } from './routers/project.router.js';
import { sendSuccess } from './utils/apiResponse.js';

export function createApp(db: DbClient, cfg: AppEnv): Express {
  const app = express();

  const allowedOrigins = cfg.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '15mb' }));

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
  const authService = new AuthService(userRepo, cfg);
  const projectService = new ProjectService(projectRepo, userRepo);
  const authController = new AuthController(authService, cfg);
  const projectController = new ProjectController(projectService);
  const requireAuth = createRequireAuth(cfg);

  app.use('/api/v1/auth', createAuthRouter(authController, requireAuth));
  app.use('/api/v1/users', createUsersRouter(authController, requireAuth));
  app.use('/api/v1/projects', createProjectRouter(projectController, requireAuth));
  app.use('/api/v1/share', createPublicShareRouter(projectController));

  // Centralized 404 & Error Handler
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
