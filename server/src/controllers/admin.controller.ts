import type { NextFunction, Request, Response } from 'express';
import type { AdminService } from '../services/admin.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  getStats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const stats = await this.adminService.getDashboardStats(req.authUser!);
      sendSuccess(res, { stats }, 'Thống kê tổng quan hệ thống');
    } catch (err) {
      next(err);
    }
  };

  listUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const users = await this.adminService.listRegisteredUsers(req.authUser!);
      sendSuccess(res, { users }, 'Danh sách toàn bộ tài khoản đã đăng ký');
    } catch (err) {
      next(err);
    }
  };

  listProjects = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const includeDeleted = req.query.includeDeleted !== 'false';
      const projects = await this.adminService.listOrgProjects(req.authUser!, includeDeleted);
      sendSuccess(res, { projects }, 'Danh sách toàn bộ dự án trong tổ chức');
    } catch (err) {
      next(err);
    }
  };

  listAuditLogs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const limit = Number(req.query.limit ?? 100);
      const logs = await this.adminService.listOrgAuditLogs(
        req.authUser!,
        Number.isFinite(limit) ? limit : 100
      );
      sendSuccess(res, { logs }, 'Nhật ký hoạt động toàn hệ thống');
    } catch (err) {
      next(err);
    }
  };

  revokeUserSessions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.adminService.revokeUserSessions(req.authUser!, String(req.params.userId));
      sendSuccess(res, null, 'Đã đăng xuất tài khoản khỏi tất cả thiết bị');
    } catch (err) {
      next(err);
    }
  };

  permanentlyDeleteProject = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      await this.adminService.permanentlyDeleteProject(req.authUser!, String(req.params.id));
      sendSuccess(res, null, 'Đã xóa vĩnh viễn dự án khỏi hệ thống');
    } catch (err) {
      next(err);
    }
  };
}
