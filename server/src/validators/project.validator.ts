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
  visibility: z.enum(['private', 'public_org']).optional().default('private'),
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

export const updateProjectVisibilitySchema = z.object({
  visibility: z.enum(['private', 'public_org']),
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

// Vercel Serverless request body limit is ~4.5MB → keep each upload safely below it
const MAX_DRAWING_DATA_URL_CHARS = 4_200_000;
const MAX_PHOTO_DATA_URL_CHARS = 1_400_000;
const MAX_TOTAL_PHOTOS_CHARS = 4_000_000;

export const createDrawingSchema = z
  .object({
    kind: z.enum(['as_is', 'design', 'as_built']),
    title: z.string().trim().min(1, 'Nhập tên bản vẽ').max(200),
    description: z.string().trim().max(2000).optional(),
    fileName: z.string().trim().max(255).optional(),
    mimeType: z
      .string()
      .regex(/^(image\/(png|jpeg|jpg|webp|gif)|application\/pdf)$/i, 'Chỉ hỗ trợ ảnh PNG/JPG/WEBP hoặc PDF')
      .optional(),
    dataUrl: z
      .string()
      .max(MAX_DRAWING_DATA_URL_CHARS, 'Tệp bản vẽ quá lớn (tối đa ~3MB). Hãy nén ảnh hoặc tách PDF.')
      .regex(
        /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/pdf);base64,/i,
        'Tệp bản vẽ phải là ảnh hoặc PDF dạng base64'
      )
      .optional(),
    modelSnapshot: kuboProjectPayloadSchema.optional(),
  })
  .refine((v) => Boolean(v.dataUrl) || Boolean(v.modelSnapshot), {
    message: 'Cần đính kèm tệp bản vẽ (ảnh/PDF) hoặc mô hình Kubo hiện tại.',
    path: ['dataUrl'],
  });

export const createProgressSchema = z
  .object({
    title: z.string().trim().min(1, 'Nhập tiêu đề cập nhật tiến độ').max(200),
    note: z.string().trim().max(4000).optional(),
    percent: z.number().min(0).max(100),
    workItems: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(160),
          percent: z.number().min(0).max(100),
        })
      )
      .max(60)
      .optional(),
    photos: z
      .array(
        z
          .string()
          .max(MAX_PHOTO_DATA_URL_CHARS, 'Ảnh hiện trường quá lớn, hãy nén lại.')
          .regex(/^data:image\/(png|jpeg|jpg|webp);base64,/i, 'Ảnh hiện trường không hợp lệ')
      )
      .max(6, 'Tối đa 6 ảnh mỗi lần cập nhật')
      .optional(),
    drawingId: z.string().uuid().optional(),
  })
  .refine((v) => (v.photos ?? []).reduce((s, p) => s + p.length, 0) <= MAX_TOTAL_PHOTOS_CHARS, {
    message: 'Tổng dung lượng ảnh quá lớn (tối đa ~3MB mỗi lần cập nhật).',
    path: ['photos'],
  });

export const projectDrawingParamSchema = z.object({
  id: z.string().uuid('ID dự án không hợp lệ'),
  drawingId: z.string().uuid('ID bản vẽ không hợp lệ'),
});

export const projectProgressParamSchema = z.object({
  id: z.string().uuid('ID dự án không hợp lệ'),
  progressId: z.string().uuid('ID cập nhật tiến độ không hợp lệ'),
});
