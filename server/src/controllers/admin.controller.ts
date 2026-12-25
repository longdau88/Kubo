import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AdminService } from '../services/admin.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

const transferOwnerSchema = z.object({
  newOwnerUserId: z.string().min(1),
});

const updateProjectStatusSchema = z.object({
  status: z.enum(['draft', 'survey', 'design', 'approved', 'archived']),
});

const cleanupStorageSchema = z.object({
  purgeTrashOlderThanDays: z.number().int().min(0).max(3650).optional(),
  keepRevisionsPerProject: z.number().int().min(1).max(100).optional(),
});

const updateOrgSettingsSchema = z.object({
  companyName: z.string().max(180).optional(),
  companySubtitle: z.string().max(260).optional(),
  taxCode: z.string().max(60).optional(),
  address: z.string().max(260).optional(),
  logoUrl: z.string().max(500).optional(),
  representativeName: z.string().max(140).optional(),
  allowSelfRegister: z.boolean().optional(),
  minPasswordLength: z.number().int().min(6).max(32).optional(),
  broadcastMessage: z.string().max(500).optional(),
  broadcastLevel: z.enum(['info', 'warning', 'success']).optional(),
  broadcastActive: z.boolean().optional(),
});

export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  getBootstrap = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bundle = await this.adminService.getAdminBootstrap(req.authUser!);
      sendSuccess(res, bundle, 'Dữ liệu tổng hợp Admin Console');
    } catch (err) {
      next(err);
    }
  };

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
      const limit = Number(req.query.limit ?? 120);
      const logs = await this.adminService.listOrgAuditLogs(req.authUser!, {
        limit: Number.isFinite(limit) ? limit : 120,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        actorId: typeof req.query.actorId === 'string' ? req.query.actorId : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
      });
      sendSuccess(res, { logs }, 'Nhật ký hoạt động toàn hệ thống');
    } catch (err) {
      next(err);
    }
  };

  listShareLinks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const shareLinks = await this.adminService.listOrgShareLinks(req.authUser!);
      sendSuccess(res, { shareLinks }, 'Danh sách link chia sẻ toàn tổ chức');
    } catch (err) {
      next(err);
    }
  };

  revokeShareLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.adminService.revokeOrgShareLink(req.authUser!, String(req.params.linkId));
      sendSuccess(res, null, 'Đã thu hồi link chia sẻ');
    } catch (err) {
      next(err);
    }
  };

  listLivePresence = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const livePresence = await this.adminService.listOrgLivePresence(req.authUser!);
      sendSuccess(res, { livePresence }, 'Danh sách nhân sự đang trực tuyến');
    } catch (err) {
      next(err);
    }
  };

  getStorageBreakdown = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const storage = await this.adminService.getStorageBreakdown(req.authUser!);
      sendSuccess(res, { storage }, 'Thống kê dung lượng lưu trữ theo dự án');
    } catch (err) {
      next(err);
    }
  };

  cleanupStorage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = cleanupStorageSchema.parse(req.body ?? {});
      const result = await this.adminService.cleanupStorage(req.authUser!, parsed);
      sendSuccess(res, result, 'Đã dọn dẹp dữ liệu lưu trữ thành công');
    } catch (err) {
      next(err);
    }
  };

  getOrgSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const settings = await this.adminService.getOrgSettings(req.authUser!.orgId);
      sendSuccess(res, { settings }, 'Cấu hình tổ chức & thương hiệu');
    } catch (err) {
      next(err);
    }
  };

  updateOrgSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = updateOrgSettingsSchema.parse(req.body ?? {});
      const settings = await this.adminService.updateOrgSettings(req.authUser!, parsed);
      sendSuccess(res, { settings }, 'Đã lưu cấu hình tổ chức & thông báo hệ thống');
    } catch (err) {
      next(err);
    }
  };

  transferProjectOwner = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = transferOwnerSchema.parse(req.body ?? {});
      await this.adminService.transferProjectOwnership(
        req.authUser!,
        String(req.params.id),
        parsed.newOwnerUserId
      );
      sendSuccess(res, null, 'Đã chuyển quyền sở hữu dự án');
    } catch (err) {
      next(err);
    }
  };

  updateProjectStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = updateProjectStatusSchema.parse(req.body ?? {});
      await this.adminService.updateProjectStatus(
        req.authUser!,
        String(req.params.id),
        parsed.status
      );
      sendSuccess(res, null, 'Đã cập nhật trạng thái dự án');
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

  revokeAllOrgSessions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const revokedCount = await this.adminService.revokeAllOrgSessions(req.authUser!);
      sendSuccess(
        res,
        { revokedCount },
        `Đã đăng xuất khẩn cấp ${revokedCount} phiên làm việc khác trong tổ chức`
      );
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
