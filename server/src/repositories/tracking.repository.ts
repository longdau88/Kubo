import crypto from 'node:crypto';
import type { DbClient } from '../db/database.js';

export type DrawingKind = 'as_is' | 'design' | 'as_built';

export interface DrawingSummaryRow {
  id: string;
  project_id: string;
  kind: DrawingKind;
  title: string;
  description: string;
  file_name: string | null;
  mime_type: string | null;
  file_size: number;
  has_file: boolean;
  has_model: boolean;
  created_by: string;
  created_at: string;
  author_name?: string | null;
}

export interface DrawingDetailRow extends DrawingSummaryRow {
  data_url: string | null;
  model_snapshot: Record<string, unknown> | null;
}

export interface ProgressWorkItem {
  name: string;
  percent: number;
}

export interface ProgressRow {
  id: string;
  project_id: string;
  title: string;
  note: string;
  percent: number;
  work_items: ProgressWorkItem[];
  photos: string[];
  drawing_id: string | null;
  created_by: string;
  created_at: string;
  author_name?: string | null;
  author_email?: string | null;
}

function parseJson<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

export class TrackingRepository {
  constructor(private readonly db: DbClient) {}

  // --- DRAWINGS (Bản vẽ hiện trạng / thiết kế dự kiến / hoàn công) ---
  async listDrawings(projectId: string): Promise<DrawingSummaryRow[]> {
    const rows = await this.db.query<
      Omit<DrawingSummaryRow, 'has_file' | 'has_model'> & { has_file: unknown; has_model: unknown }
    >(
      `SELECT d.id, d.project_id, d.kind, d.title, d.description, d.file_name, d.mime_type, d.file_size,
              CASE WHEN d.data_url IS NULL THEN 0 ELSE 1 END AS has_file,
              CASE WHEN d.model_snapshot IS NULL THEN 0 ELSE 1 END AS has_model,
              d.created_by, d.created_at, u.full_name AS author_name
       FROM project_drawings d
       LEFT JOIN users u ON u.id = d.created_by
       WHERE d.project_id = $1
       ORDER BY d.created_at DESC`,
      [projectId]
    );
    return rows.map((r) => ({
      ...r,
      file_size: Number(r.file_size ?? 0),
      has_file: Number(r.has_file) === 1,
      has_model: Number(r.has_model) === 1,
    }));
  }

  async findDrawing(projectId: string, drawingId: string): Promise<DrawingDetailRow | null> {
    const row = await this.db.queryOne<Record<string, unknown>>(
      `SELECT d.*, u.full_name AS author_name
       FROM project_drawings d
       LEFT JOIN users u ON u.id = d.created_by
       WHERE d.project_id = $1 AND d.id = $2`,
      [projectId, drawingId]
    );
    if (!row) return null;
    const modelSnapshot = parseJson<Record<string, unknown> | null>(row.model_snapshot, null);
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      kind: row.kind as DrawingKind,
      title: String(row.title),
      description: String(row.description ?? ''),
      file_name: (row.file_name as string | null) ?? null,
      mime_type: (row.mime_type as string | null) ?? null,
      file_size: Number(row.file_size ?? 0),
      has_file: Boolean(row.data_url),
      has_model: Boolean(modelSnapshot),
      data_url: (row.data_url as string | null) ?? null,
      model_snapshot: modelSnapshot,
      created_by: String(row.created_by),
      created_at: String(row.created_at),
      author_name: (row.author_name as string | null) ?? null,
    };
  }

  async createDrawing(input: {
    projectId: string;
    kind: DrawingKind;
    title: string;
    description: string;
    fileName: string | null;
    mimeType: string | null;
    dataUrl: string | null;
    modelSnapshot: Record<string, unknown> | null;
    createdBy: string;
  }): Promise<DrawingSummaryRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const fileSize = input.dataUrl ? Math.round((input.dataUrl.length * 3) / 4) : 0;
    await this.db.execute(
      `INSERT INTO project_drawings (id, project_id, kind, title, description, file_name, mime_type, file_size, data_url, model_snapshot, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        input.projectId,
        input.kind,
        input.title,
        input.description,
        input.fileName,
        input.mimeType,
        fileSize,
        input.dataUrl,
        input.modelSnapshot ? JSON.stringify(input.modelSnapshot) : null,
        input.createdBy,
        now,
      ]
    );
    const list = await this.listDrawings(input.projectId);
    const created = list.find((d) => d.id === id);
    if (!created) throw new Error('Failed to create drawing');
    return created;
  }

  async deleteDrawing(projectId: string, drawingId: string): Promise<number> {
    return this.db.execute(`DELETE FROM project_drawings WHERE project_id = $1 AND id = $2`, [
      projectId,
      drawingId,
    ]);
  }

  // --- CONSTRUCTION PROGRESS UPDATES (Nhật ký / tiến độ thi công) ---
  private mapProgress(row: Record<string, unknown>): ProgressRow {
    return {
      id: String(row.id),
      project_id: String(row.project_id),
      title: String(row.title),
      note: String(row.note ?? ''),
      percent: Number(row.percent ?? 0),
      work_items: parseJson<ProgressWorkItem[]>(row.work_items, []),
      photos: parseJson<string[]>(row.photos, []),
      drawing_id: (row.drawing_id as string | null) ?? null,
      created_by: String(row.created_by),
      created_at: String(row.created_at),
      author_name: (row.author_name as string | null) ?? null,
      author_email: (row.author_email as string | null) ?? null,
    };
  }

  async listProgress(projectId: string, limit = 100): Promise<ProgressRow[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT p.*, u.full_name AS author_name, u.email AS author_email
       FROM project_progress p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.project_id = $1
       ORDER BY p.created_at DESC
       LIMIT $2`,
      [projectId, limit]
    );
    return rows.map((r) => this.mapProgress(r));
  }

  async findProgress(projectId: string, progressId: string): Promise<ProgressRow | null> {
    const row = await this.db.queryOne<Record<string, unknown>>(
      `SELECT p.*, u.full_name AS author_name, u.email AS author_email
       FROM project_progress p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.project_id = $1 AND p.id = $2`,
      [projectId, progressId]
    );
    return row ? this.mapProgress(row) : null;
  }

  async createProgress(input: {
    projectId: string;
    title: string;
    note: string;
    percent: number;
    workItems: ProgressWorkItem[];
    photos: string[];
    drawingId: string | null;
    createdBy: string;
  }): Promise<ProgressRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO project_progress (id, project_id, title, note, percent, work_items, photos, drawing_id, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        input.projectId,
        input.title,
        input.note,
        Math.round(input.percent),
        JSON.stringify(input.workItems),
        JSON.stringify(input.photos),
        input.drawingId,
        input.createdBy,
        now,
      ]
    );
    const created = await this.findProgress(input.projectId, id);
    if (!created) throw new Error('Failed to create progress update');
    return created;
  }

  async deleteProgress(projectId: string, progressId: string): Promise<number> {
    return this.db.execute(`DELETE FROM project_progress WHERE project_id = $1 AND id = $2`, [
      projectId,
      progressId,
    ]);
  }

  async getLatestPercent(projectId: string): Promise<number | null> {
    const row = await this.db.queryOne<{ percent: number | string }>(
      `SELECT percent FROM project_progress WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [projectId]
    );
    return row ? Number(row.percent) : null;
  }
}
