import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { CollaborationRepository } from '../repositories/collaboration.repository.js';
import type { ProjectRepository } from '../repositories/project.repository.js';
import { AppError, sendSuccess } from '../utils/apiResponse.js';

import { serverCache } from '../utils/ttlCache.js';

const pricebookUpsertSchema = z.object({
  id: z.string().optional(),
  code: z.string().min(1).max(60),
  name: z.string().min(1).max(200),
  targetType: z.enum(['material', 'site_device', 'site_cable', 'furniture', 'cable_tray']),
  targetKey: z.string().min(1).max(120),
  unit: z.string().min(1).max(30),
  unitPrice: z.number().min(0),
  region: z.string().min(1).max(80).default('Toàn quốc'),
  note: z.string().max(400).optional(),
});

const portalCommentSchema = z.object({
  authorName: z.string().min(1).max(120),
  authorRole: z.enum(['client', 'supervisor', 'contractor']).default('client'),
  scope: z.enum(['building', 'site']).default('building'),
  floorIndex: z.number().int().min(0).default(0),
  position: z
    .object({
      x: z.number(),
      y: z.number(),
      z: z.number(),
    })
    .optional(),
  text: z.string().min(1).max(2000),
});

const portalApprovalSchema = z.object({
  status: z.enum(['approved', 'changes_requested']),
  reviewerName: z.string().min(1).max(120),
  reviewerOrg: z.string().max(160).optional(),
  note: z.string().max(2000).optional(),
});

const presenceHeartbeatSchema = z.object({
  scope: z.enum(['building', 'site']).default('building'),
  floorIndex: z.number().int().min(0).default(0),
  lockedZone: z.string().max(120).nullable().optional(),
});

function parsePosition(raw: string | Record<string, unknown> | null) {
  if (!raw) return undefined;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export class CollaborationController {
  constructor(
    private readonly collabRepo: CollaborationRepository,
    private readonly projectRepo: ProjectRepository
  ) {}

  private async ensureProjectAccess(projectId: string, userId: string, orgId: string, sysRole: string) {
    const project = await this.projectRepo.findById(projectId);
    if (!project || project.deleted_at) {
      throw new AppError(404, 'Không tìm thấy dự án.');
    }
    if (sysRole === 'super_admin' || (sysRole === 'org_admin' && project.org_id === orgId)) {
      return project;
    }
    const role = await this.projectRepo.getMemberRole(projectId, userId);
    if (role) {
      return project;
    }
    if (project.visibility === 'public_org' && project.org_id === orgId) {
      return project;
    }
    throw new AppError(403, 'Bạn không có quyền truy cập dự án này.');
  }

  // --- Org Pricebook (TTL cached for fast reads + Bulk Import support) ---
  listPricebook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const orgId = req.authUser!.orgId;
      const items = await serverCache.getOrLoad(`org:${orgId}:pricebook`, 20_000, async () => {
        const rows = await this.collabRepo.listOrgPricebook(orgId);
        return rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          targetType: r.target_type,
          targetKey: r.target_key,
          unit: r.unit,
          unitPrice: Number(r.unit_price),
          region: r.region,
          note: r.note,
          updatedAt: r.updated_at,
        }));
      });
      sendSuccess(res, { items }, 'Bảng đơn giá chuẩn tổ chức');
    } catch (err) {
      next(err);
    }
  };

  bulkImportPricebook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const list = z.array(pricebookUpsertSchema).min(1).max(500).parse(req.body?.items ?? []);
      const orgId = req.authUser!.orgId;
      const updatedBy = req.authUser!.sub;
      let count = 0;
      for (const item of list) {
        await this.collabRepo.upsertOrgPricebookItem({
          ...item,
          orgId,
          updatedBy,
        });
        count += 1;
      }
      serverCache.invalidatePrefix(`org:${orgId}:`);
      sendSuccess(res, { importedCount: count }, `Đã nhập hàng loạt ${count} mục đơn giá`);
    } catch (err) {
      next(err);
    }
  };

  upsertPricebookItem = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = pricebookUpsertSchema.parse(req.body);
      const saved = await this.collabRepo.upsertOrgPricebookItem({
        ...parsed,
        orgId: req.authUser!.orgId,
        updatedBy: req.authUser!.sub,
      });
      serverCache.invalidatePrefix(`org:${req.authUser!.orgId}:`);
      sendSuccess(
        res,
        {
          item: {
            id: saved.id,
            code: saved.code,
            name: saved.name,
            targetType: saved.target_type,
            targetKey: saved.target_key,
            unit: saved.unit,
            unitPrice: Number(saved.unit_price),
            region: saved.region,
            note: saved.note,
            updatedAt: saved.updated_at,
          },
        },
        'Đã lưu đơn giá tổ chức'
      );
    } catch (err) {
      next(err);
    }
  };

  deletePricebookItem = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ok = await this.collabRepo.deleteOrgPricebookItem(
        req.authUser!.orgId,
        String(req.params.itemId)
      );
      if (!ok) throw new AppError(404, 'Không tìm thấy mục đơn giá.');
      serverCache.invalidatePrefix(`org:${req.authUser!.orgId}:`);
      sendSuccess(res, null, 'Đã xóa mục đơn giá');
    } catch (err) {
      next(err);
    }
  };

  // --- Client Portal (Public Share Link) ---
  getPublicPortalState = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = String(req.params.token);
      const projectId = await this.collabRepo.findValidShareProjectId(token);
      if (!projectId) throw new AppError(404, 'Link chia sẻ không tồn tại hoặc đã hết hạn.');
      const [comments, approvals] = await Promise.all([
        this.collabRepo.listPortalComments(projectId),
        this.collabRepo.listPortalApprovals(projectId),
      ]);
      sendSuccess(
        res,
        {
          comments: comments.map((c) => ({
            id: c.id,
            authorName: c.author_name,
            authorRole: c.author_role,
            scope: c.scope,
            floorIndex: c.floor_index,
            position: parsePosition(c.position_json),
            text: c.text,
            status: c.status,
            createdAt: c.created_at,
          })),
          latestApproval: approvals[0]
            ? {
                status: approvals[0].status,
                reviewerName: approvals[0].reviewer_name,
                reviewerOrg: approvals[0].reviewer_org,
                note: approvals[0].note,
                decidedAt: approvals[0].decided_at,
              }
            : null,
        },
        'Dữ liệu cổng Chủ đầu tư'
      );
    } catch (err) {
      next(err);
    }
  };

  addPublicPortalComment = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const token = String(req.params.token);
      const projectId = await this.collabRepo.findValidShareProjectId(token);
      if (!projectId) throw new AppError(404, 'Link chia sẻ không tồn tại hoặc đã hết hạn.');
      const parsed = portalCommentSchema.parse(req.body);
      const created = await this.collabRepo.createPortalComment({
        projectId,
        shareToken: token,
        ...parsed,
      });
      sendSuccess(
        res,
        {
          comment: {
            id: created.id,
            authorName: created.author_name,
            authorRole: created.author_role,
            scope: created.scope,
            floorIndex: created.floor_index,
            position: parsePosition(created.position_json),
            text: created.text,
            status: created.status,
            createdAt: created.created_at,
          },
        },
        'Đã gửi bình luận',
        201
      );
    } catch (err) {
      next(err);
    }
  };

  submitPublicPortalApproval = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const token = String(req.params.token);
      const projectId = await this.collabRepo.findValidShareProjectId(token);
      if (!projectId) throw new AppError(404, 'Link chia sẻ không tồn tại hoặc đã hết hạn.');
      const parsed = portalApprovalSchema.parse(req.body);
      const created = await this.collabRepo.createPortalApproval({
        projectId,
        shareToken: token,
        ...parsed,
      });
      sendSuccess(
        res,
        {
          approval: {
            status: created.status,
            reviewerName: created.reviewer_name,
            reviewerOrg: created.reviewer_org,
            note: created.note,
            decidedAt: created.decided_at,
          },
        },
        'Đã ghi nhận quyết định phê duyệt',
        201
      );
    } catch (err) {
      next(err);
    }
  };

  // --- Authenticated Project Portal State ---
  getProjectPortalState = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      await this.ensureProjectAccess(
        projectId,
        req.authUser!.sub,
        req.authUser!.orgId,
        req.authUser!.systemRole
      );
      const [comments, approvals] = await Promise.all([
        this.collabRepo.listPortalComments(projectId),
        this.collabRepo.listPortalApprovals(projectId),
      ]);
      sendSuccess(
        res,
        {
          comments: comments.map((c) => ({
            id: c.id,
            authorName: c.author_name,
            authorRole: c.author_role,
            scope: c.scope,
            floorIndex: c.floor_index,
            position: parsePosition(c.position_json),
            text: c.text,
            status: c.status,
            createdAt: c.created_at,
          })),
          approvals: approvals.map((a) => ({
            id: a.id,
            status: a.status,
            reviewerName: a.reviewer_name,
            reviewerOrg: a.reviewer_org,
            note: a.note,
            decidedAt: a.decided_at,
          })),
        },
        'Bình luận & Phê duyệt dự án'
      );
    } catch (err) {
      next(err);
    }
  };

  toggleProjectCommentStatus = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      await this.ensureProjectAccess(
        projectId,
        req.authUser!.sub,
        req.authUser!.orgId,
        req.authUser!.systemRole
      );
      const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
      const ok = await this.collabRepo.updatePortalCommentStatus(
        projectId,
        String(req.params.commentId),
        status
      );
      if (!ok) throw new AppError(404, 'Không tìm thấy bình luận.');
      sendSuccess(res, { status }, 'Đã cập nhật trạng thái bình luận');
    } catch (err) {
      next(err);
    }
  };

  // --- Real-Time Live Presence & Soft Locks ---
  heartbeatPresence = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      await this.ensureProjectAccess(
        projectId,
        req.authUser!.sub,
        req.authUser!.orgId,
        req.authUser!.systemRole
      );
      const parsed = presenceHeartbeatSchema.parse(req.body ?? {});
      await this.collabRepo.upsertPresence({
        projectId,
        userId: req.authUser!.sub,
        userName: req.authUser!.fullName || req.authUser!.email.split('@')[0],
        userEmail: req.authUser!.email,
        scope: parsed.scope,
        floorIndex: parsed.floorIndex,
        lockedZone: parsed.lockedZone ?? null,
      });
      const active = await this.collabRepo.listActivePresence(projectId);
      sendSuccess(res, { active }, 'Đã cập nhật trạng thái cộng tác');
    } catch (err) {
      next(err);
    }
  };

  listPresence = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      await this.ensureProjectAccess(
        projectId,
        req.authUser!.sub,
        req.authUser!.orgId,
        req.authUser!.systemRole
      );
      const active = await this.collabRepo.listActivePresence(projectId);
      sendSuccess(res, { active }, 'Danh sách thành viên đang trực tuyến');
    } catch (err) {
      next(err);
    }
  };

  leavePresence = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      await this.collabRepo.removePresence(projectId, req.authUser!.sub);
      sendSuccess(res, null, 'Đã rời phiên cộng tác');
    } catch (err) {
      next(err);
    }
  };
}
