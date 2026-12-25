import type { NextFunction, Request, Response } from 'express';
import type { ProjectService } from '../services/project.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export class ProjectController {
  constructor(private readonly projectService: ProjectService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const includeDeleted = req.query.trash === 'true';
      const projects = await this.projectService.listProjects(req.authUser!, includeDeleted);
      sendSuccess(res, { projects }, 'Danh sách dự án');
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.projectService.getProject(String(req.params.id), req.authUser!);
      sendSuccess(res, { project }, 'Tải dự án thành công');
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.projectService.createProject(req.authUser!, req.body);
      sendSuccess(res, { project }, 'Đã lưu dự án mới lên Cloud', 201);
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.projectService.updateProject(
        String(req.params.id),
        req.authUser!,
        req.body
      );
      sendSuccess(res, { project }, 'Đã cập nhật dự án lên Cloud');
    } catch (err) {
      next(err);
    }
  };

  patchFieldInspection = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.projectService.patchFieldInspection(
        String(req.params.id),
        req.authUser!,
        req.body
      );
      sendSuccess(res, { project }, 'Đã cập nhật dữ liệu hiện trường & nghiệm thu');
    } catch (err) {
      next(err);
    }
  };

  updateVisibility = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.projectService.updateVisibility(
        String(req.params.id),
        req.authUser!,
        req.body.visibility
      );
      const msg =
        req.body.visibility === 'public_org'
          ? 'Đã bật chế độ mọi người đều xem được dự án'
          : 'Đã chuyển về chế độ riêng tư (chỉ thành viên được phân quyền)';
      sendSuccess(res, { project }, msg);
    } catch (err) {
      next(err);
    }
  };

  delete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.projectService.deleteProject(String(req.params.id), req.authUser!);
      sendSuccess(res, null, 'Đã chuyển dự án vào thùng rác (lưu giữ 30 ngày)');
    } catch (err) {
      next(err);
    }
  };

  restore = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.projectService.restoreProject(String(req.params.id), req.authUser!);
      sendSuccess(res, null, 'Đã khôi phục dự án từ thùng rác');
    } catch (err) {
      next(err);
    }
  };

  listMembers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const members = await this.projectService.listMembers(String(req.params.id), req.authUser!);
      sendSuccess(res, { members }, 'Danh sách thành viên dự án');
    } catch (err) {
      next(err);
    }
  };

  upsertMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const members = await this.projectService.addOrUpdateMemberByEmail(
        String(req.params.id),
        req.authUser!,
        req.body.email,
        req.body.role
      );
      sendSuccess(res, { members }, 'Đã cập nhật quyền thành viên dự án');
    } catch (err) {
      next(err);
    }
  };

  updateMemberRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const members = await this.projectService.updateMemberRole(
        String(req.params.id),
        req.authUser!,
        String(req.params.userId),
        req.body.role
      );
      sendSuccess(res, { members }, 'Đã thay đổi vai trò thành viên');
    } catch (err) {
      next(err);
    }
  };

  removeMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const members = await this.projectService.removeMember(
        String(req.params.id),
        req.authUser!,
        String(req.params.userId)
      );
      sendSuccess(res, { members }, 'Đã gỡ thành viên khỏi dự án');
    } catch (err) {
      next(err);
    }
  };

  listRevisions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const revisions = await this.projectService.listRevisions(
        String(req.params.id),
        req.authUser!
      );
      sendSuccess(res, { revisions }, 'Lịch sử phiên bản dự án');
    } catch (err) {
      next(err);
    }
  };

  createRevision = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const revision = await this.projectService.createRevision(
        String(req.params.id),
        req.authUser!,
        req.body.label
      );
      sendSuccess(res, { revision }, 'Đã chốt phiên bản (snapshot)', 201);
    } catch (err) {
      next(err);
    }
  };

  restoreRevision = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.projectService.restoreRevision(
        String(req.params.id),
        req.authUser!,
        String(req.params.revisionId)
      );
      sendSuccess(res, { project }, 'Đã khôi phục phiên bản đã chọn');
    } catch (err) {
      next(err);
    }
  };

  createShareLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const shareLink = await this.projectService.createShareLink(
        String(req.params.id),
        req.authUser!,
        req.body
      );
      sendSuccess(res, { shareLink }, 'Đã tạo link chia sẻ chỉ xem', 201);
    } catch (err) {
      next(err);
    }
  };

  listShareLinks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const shareLinks = await this.projectService.listShareLinks(
        String(req.params.id),
        req.authUser!
      );
      sendSuccess(res, { shareLinks }, 'Danh sách link chia sẻ');
    } catch (err) {
      next(err);
    }
  };

  revokeShareLink = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.projectService.revokeShareLink(
        String(req.params.id),
        req.authUser!,
        String(req.params.linkId)
      );
      sendSuccess(res, null, 'Đã thu hồi link chia sẻ');
    } catch (err) {
      next(err);
    }
  };

  resolvePublicShare = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pin =
        (typeof req.query.pin === 'string' ? req.query.pin : undefined) ??
        (typeof req.headers['x-share-pin'] === 'string' ? req.headers['x-share-pin'] : undefined);
      const project = await this.projectService.resolvePublicShare(String(req.params.token), pin);
      sendSuccess(res, { project }, 'Tải dự án chia sẻ thành công');
    } catch (err) {
      next(err);
    }
  };

  listAuditLogs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const logs = await this.projectService.listAuditLogs(String(req.params.id), req.authUser!);
      sendSuccess(res, { logs }, 'Nhật ký hoạt động dự án');
    } catch (err) {
      next(err);
    }
  };

  listDrawings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.projectService.listDrawings(String(req.params.id), req.authUser!);
      sendSuccess(res, result, 'Danh sách hồ sơ bản vẽ dự án');
    } catch (err) {
      next(err);
    }
  };

  getDrawing = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const drawing = await this.projectService.getDrawing(
        String(req.params.id),
        req.authUser!,
        String(req.params.drawingId)
      );
      sendSuccess(res, { drawing }, 'Tải bản vẽ thành công');
    } catch (err) {
      next(err);
    }
  };

  createDrawing = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const drawing = await this.projectService.createDrawing(
        String(req.params.id),
        req.authUser!,
        req.body
      );
      sendSuccess(res, { drawing }, 'Đã thêm bản vẽ vào hồ sơ dự án', 201);
    } catch (err) {
      next(err);
    }
  };

  deleteDrawing = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.projectService.deleteDrawing(
        String(req.params.id),
        req.authUser!,
        String(req.params.drawingId)
      );
      sendSuccess(res, null, 'Đã xóa bản vẽ khỏi hồ sơ dự án');
    } catch (err) {
      next(err);
    }
  };

  listProgress = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.projectService.listProgress(String(req.params.id), req.authUser!);
      sendSuccess(res, result, 'Nhật ký tiến độ thi công');
    } catch (err) {
      next(err);
    }
  };

  createProgress = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const update = await this.projectService.createProgress(
        String(req.params.id),
        req.authUser!,
        req.body
      );
      sendSuccess(res, { update }, 'Đã cập nhật tiến độ thi công', 201);
    } catch (err) {
      next(err);
    }
  };

  deleteProgress = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.projectService.deleteProgress(
        String(req.params.id),
        req.authUser!,
        String(req.params.progressId)
      );
      sendSuccess(res, null, 'Đã xóa mục cập nhật tiến độ');
    } catch (err) {
      next(err);
    }
  };
}
