import { z } from 'zod';

const kuboProjectPayloadSchema = z
  .object({
    schemaVersion: z.string().min(1),
    id: z.string().min(1),
    name: z.string().min(1),
    floors: z.array(z.record(z.string(), z.unknown())).min(1),
  })
  .passthrough();

export const createProjectSchema = z.object({
  code: z.string().trim().max(40).optional(),
  name: z.string().trim().min(1, 'Tên dự án không được để trống').max(200),
  clientName: z.string().trim().max(200).optional().default(''),
  address: z.string().trim().max(300).optional().default(''),
  status: z.enum(['draft', 'survey', 'design', 'approved', 'archived']).optional().default('draft'),
  payload: kuboProjectPayloadSchema,
});

export const updateProjectSchema = z.object({
  code: z.string().trim().max(40).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  clientName: z.string().trim().max(200).optional(),
  address: z.string().trim().max(300).optional(),
  status: z.enum(['draft', 'survey', 'design', 'approved', 'archived']).optional(),
  expectedVersion: z.number().int().min(1).optional(),
  payload: kuboProjectPayloadSchema,
});

export const fieldInspectionPatchSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
  floorId: z.string().min(1).optional(),
  pins: z.array(z.record(z.string(), z.unknown())).optional(),
  steps: z.array(z.record(z.string(), z.unknown())).optional(),
  checks: z.array(z.record(z.string(), z.unknown())).optional(),
  issues: z.array(z.record(z.string(), z.unknown())).optional(),
});

export const upsertMemberSchema = z.object({
  email: z.string().trim().email('Email thành viên không hợp lệ'),
  role: z.enum(['owner', 'editor', 'field_inspector', 'viewer']),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['owner', 'editor', 'field_inspector', 'viewer']),
});

export const createRevisionSchema = z.object({
  label: z.string().trim().min(1, 'Nhập nhãn phiên bản (VD: PA1-v3)').max(120),
});

export const createShareLinkSchema = z.object({
  pin: z.string().trim().regex(/^\d{4,8}$/, 'Mã PIN gồm 4–8 chữ số').optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export const projectIdParamSchema = z.object({
  id: z.string().uuid('ID dự án không hợp lệ'),
});

export const projectMemberParamSchema = z.object({
  id: z.string().uuid('ID dự án không hợp lệ'),
  userId: z.string().uuid('ID thành viên không hợp lệ'),
});

export const projectRevisionParamSchema = z.object({
  id: z.string().uuid('ID dự án không hợp lệ'),
  revisionId: z.string().uuid('ID phiên bản không hợp lệ'),
});
