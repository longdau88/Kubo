export type SystemRole = 'super_admin' | 'org_admin' | 'member';
export type ProjectRole = 'owner' | 'editor' | 'field_inspector' | 'viewer';
export type CloudProjectStatus = 'draft' | 'survey' | 'design' | 'approved' | 'archived';
export type CloudProjectVisibility = 'private' | 'public_org';

export interface CloudUser {
  id: string;
  orgId: string;
  email: string;
  fullName: string;
  systemRole: SystemRole;
  isActive: boolean;
  createdAt: string;
}

export interface CloudProjectSummary {
  id: string;
  createdBy?: string;
  code: string | null;
  name: string;
  clientName: string;
  address: string;
  status: CloudProjectStatus;
  visibility?: CloudProjectVisibility;
  version: number;
  myRole: ProjectRole;
  memberCount: number;
  progressPercent?: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CloudProjectDetail extends CloudProjectSummary {
  payload: Record<string, unknown>;
}

export interface CloudProjectMember {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  email: string;
  full_name: string;
  system_role: SystemRole;
  created_at: string;
}

export interface CloudProjectRevision {
  id: string;
  project_id: string;
  version_number: number;
  label: string;
  created_by: string;
  created_at: string;
  author_name?: string;
}

export interface CloudShareLink {
  id: string;
  project_id: string;
  token: string;
  pin_hash: string | null;
  expires_at: string | null;
  created_at: string;
}

export type CloudDrawingKind = 'as_is' | 'design' | 'as_built';

export interface CloudDrawingSummary {
  id: string;
  project_id: string;
  kind: CloudDrawingKind;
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

export interface CloudDrawingDetail extends CloudDrawingSummary {
  data_url: string | null;
  model_snapshot: Record<string, unknown> | null;
}

export interface CloudProgressWorkItem {
  name: string;
  percent: number;
}

export interface CloudProgressUpdate {
  id: string;
  project_id: string;
  title: string;
  note: string;
  percent: number;
  work_items: CloudProgressWorkItem[];
  photos: string[];
  drawing_id: string | null;
  created_by: string;
  created_at: string;
  author_name?: string | null;
  author_email?: string | null;
}

export interface AdminStats {
  users: { total: number; active: number; locked: number; admins: number };
  projects: {
    active: number;
    trashed: number;
    byStatus: Record<string, number>;
    avgProgress: number | null;
  };
  drawings: number;
  progressUpdates: number;
  activeSessions: number;
  activeShareLinks?: number;
  liveOnlineUsers?: number;
  totalStorageBytes?: number;
}

export interface AdminShareLinkRow {
  id: string;
  projectId: string;
  projectName: string;
  token: string;
  hasPin: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  createdByName: string | null;
  createdAt: string;
  openCommentCount: number;
  latestApprovalStatus: string | null;
  latestReviewerName: string | null;
}

export interface AdminLivePresenceRow {
  projectId: string;
  projectName: string;
  userId: string;
  userName: string;
  userEmail: string;
  scope: string;
  floorIndex: number;
  lockedZone: string | null;
  lastSeenAt: string;
}

export interface AdminStorageProjectRow {
  projectId: string;
  projectName: string;
  status: string;
  deletedAt: string | null;
  payloadBytes: number;
  revisionCount: number;
  revisionsBytes: number;
  drawingsBytes: number;
  progressBytes: number;
  totalBytes: number;
}

export interface OrgSettingsRecord {
  orgId: string;
  companyName: string;
  companySubtitle: string;
  taxCode: string;
  address: string;
  logoUrl: string;
  representativeName: string;
  allowSelfRegister: boolean;
  minPasswordLength: number;
  broadcastMessage: string;
  broadcastLevel: 'info' | 'warning' | 'success';
  broadcastActive: boolean;
  updatedAt: string;
}

export interface AdminBootstrapPayload {
  stats: AdminStats;
  users: AdminUserRow[];
  projects: AdminProjectRow[];
  shareLinks: AdminShareLinkRow[];
  livePresence: AdminLivePresenceRow[];
  storage: AdminStorageProjectRow[];
  auditLogs: OrgAuditLog[];
  settings: OrgSettingsRecord;
  pricebook: Array<{
    id: string;
    code: string;
    name: string;
    targetType: 'material' | 'site_device' | 'site_cable' | 'furniture' | 'cable_tray';
    targetKey: string;
    unit: string;
    unitPrice: number;
    region: string;
    note?: string;
    updatedAt: string;
  }>;
}

export interface AdminUserRow {
  id: string;
  orgId: string;
  orgName: string;
  email: string;
  fullName: string;
  systemRole: SystemRole;
  isActive: boolean;
  ownedProjectCount: number;
  memberProjectCount: number;
  activeSessionCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminProjectRow {
  id: string;
  code: string | null;
  name: string;
  client_name: string;
  address: string;
  status: string;
  version: number;
  created_by: string;
  owner_name: string | null;
  owner_email: string | null;
  member_count: number;
  drawing_count: number;
  progress_count: number;
  progress_percent: number | null;
  open_comment_count?: number;
  approval_status?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface OrgAuditLog {
  id: string;
  project_id: string | null;
  project_name: string | null;
  actor_id: string;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  diff_meta: Record<string, unknown> | null;
  created_at: string;
}

export interface ApiEnvelope<T> {
  status: 'success' | 'error';
  message: string;
  data: T | null;
}

const API_BASE =
  ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL)?.replace(
    /\/+$/,
    ''
  ) || '/api/v1';

let currentAccessToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;
let onSessionRefreshedCallback:
  | ((session: { user: CloudUser; accessToken: string }) => void)
  | null = null;
let refreshInFlight: Promise<SilentRefreshResult> | null = null;

export type SilentRefreshResult =
  | { status: 'ok'; data: { user: CloudUser; accessToken: string } }
  | { status: 'unauthorized' }
  | { status: 'network_error' };

export function setApiAccessToken(token: string | null): void {
  currentAccessToken = token;
}

export function getApiAccessToken(): string | null {
  return currentAccessToken;
}

function getAccessTokenExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as {
      exp?: unknown;
    };
    return typeof claims.exp === 'number' ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
}

function requiresAuthentication(path: string): boolean {
  return ![
    '/health',
    '/auth/login',
    '/auth/register',
    '/auth/refresh',
    '/auth/logout',
  ].includes(path) && !path.startsWith('/share/');
}

function makeUnauthorizedError(): Error & { httpStatus: number } {
  return Object.assign(new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'), {
    httpStatus: 401,
  });
}

export function setApiUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorizedCallback = fn;
}

export function setApiSessionRefreshedHandler(
  fn: ((session: { user: CloudUser; accessToken: string }) => void) | null
): void {
  onSessionRefreshedCallback = fn;
}

async function rawRequest<T>(
  path: string,
  init: RequestInit = {},
  retryOn401 = true
): Promise<ApiEnvelope<T>> {
  const protectedRequest = requiresAuthentication(path);
  if (protectedRequest && !currentAccessToken) {
    throw makeUnauthorizedError();
  }

  if (protectedRequest && retryOn401 && currentAccessToken) {
    const tokenExpiry = getAccessTokenExpiry(currentAccessToken);
    const now = Date.now();
    if (tokenExpiry === null || tokenExpiry <= now + 60_000) {
      const refreshed = await trySilentRefreshDetailed();
      if (refreshed.status === 'unauthorized') {
        onUnauthorizedCallback?.();
        throw makeUnauthorizedError();
      }
      if (refreshed.status === 'network_error' && (tokenExpiry ?? 0) <= now) {
        throw new Error('Không thể làm mới phiên đăng nhập khi đang ngoại tuyến.');
      }
    }
  }

  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (currentAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${currentAccessToken}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new Error('Không kết nối được máy chủ Kubo Backend. Hãy kiểm tra server đã khởi động chưa.');
  }

  if (res.status === 401 && retryOn401 && protectedRequest) {
    // Attempt deduplicated silent refresh using HttpOnly cookie
    const refreshed = await trySilentRefreshDetailed();
    if (refreshed.status === 'ok') {
      return rawRequest<T>(path, init, false);
    }
    if (refreshed.status === 'unauthorized') {
      onUnauthorizedCallback?.();
    }
  }
  if (res.status === 401 && protectedRequest && !retryOn401) {
    onUnauthorizedCallback?.();
  }

  let json: ApiEnvelope<T>;
  try {
    json = (await res.json()) as ApiEnvelope<T>;
  } catch {
    throw new Error(`Lỗi máy chủ (HTTP ${res.status})`);
  }

  if (!res.ok || json.status === 'error') {
    const err = new Error(json.message || `Yêu cầu thất bại (HTTP ${res.status})`) as Error & {
      httpStatus?: number;
    };
    err.httpStatus = res.status;
    throw err;
  }

  return json;
}

export async function trySilentRefreshDetailed(): Promise<SilentRefreshResult> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  refreshInFlight = (async (): Promise<SilentRefreshResult> => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'X-Kubo-Silent-Refresh': '1',
        },
      });
      if (res.status === 401 || res.status === 403) {
        return { status: 'unauthorized' };
      }
      if (!res.ok) {
        return { status: 'network_error' };
      }
      const json = (await res.json()) as ApiEnvelope<{ user: CloudUser; accessToken: string }>;
      if (json.status === 'success' && json.data?.accessToken) {
        currentAccessToken = json.data.accessToken;
        onSessionRefreshedCallback?.(json.data);
        return { status: 'ok', data: json.data };
      }
      return { status: 'unauthorized' };
    } catch {
      return { status: 'network_error' };
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function trySilentRefresh(): Promise<{ user: CloudUser; accessToken: string } | null> {
  const result = await trySilentRefreshDetailed();
  return result.status === 'ok' ? result.data : null;
}

export const kuboApi = {
  health: () => rawRequest<{ service: string; dialect: string }>('/health', { method: 'GET' }, false),

  login: (email: string, password: string) =>
    rawRequest<{ user: CloudUser; accessToken: string }>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      false
    ),

  register: (email: string, password: string, fullName: string) =>
    rawRequest<{ user: CloudUser; accessToken: string }>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify({ email, password, fullName }) },
      false
    ),

  logout: () => rawRequest<null>('/auth/logout', { method: 'POST' }, false),

  me: () => rawRequest<{ user: CloudUser }>('/auth/me', { method: 'GET' }),

  changePassword: (currentPassword: string, newPassword: string) =>
    rawRequest<null>(
      '/auth/change-password',
      { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) },
      false
    ),

  listUsers: () => rawRequest<{ users: CloudUser[] }>('/users', { method: 'GET' }),

  createUser: (payload: {
    email: string;
    password: string;
    fullName: string;
    systemRole: SystemRole;
  }) =>
    rawRequest<{ user: CloudUser }>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: string,
    patch: { fullName?: string; systemRole?: SystemRole; isActive?: boolean; password?: string }
  ) =>
    rawRequest<{ user: CloudUser }>(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  listProjects: (trash = false) =>
    rawRequest<{ projects: CloudProjectSummary[] }>(`/projects${trash ? '?trash=true' : ''}`, {
      method: 'GET',
    }),

  getProject: (id: string) =>
    rawRequest<{ project: CloudProjectDetail }>(`/projects/${id}`, { method: 'GET' }),

  createProject: (body: {
    code?: string;
    name: string;
    clientName: string;
    address: string;
    status?: CloudProjectStatus;
    visibility?: CloudProjectVisibility;
    payload: Record<string, unknown>;
  }) =>
    rawRequest<{ project: CloudProjectDetail }>('/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProject: (
    id: string,
    body: {
      name?: string;
      clientName?: string;
      address?: string;
      status?: CloudProjectStatus;
      expectedVersion?: number;
      payload: Record<string, unknown>;
    }
  ) =>
    rawRequest<{ project: CloudProjectDetail }>(`/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  patchFieldInspection: (
    id: string,
    body: {
      expectedVersion?: number;
      floorId?: string;
      pins?: unknown[];
      steps?: unknown[];
      checks?: unknown[];
      issues?: unknown[];
    }
  ) =>
    rawRequest<{ project: CloudProjectDetail }>(`/projects/${id}/field-inspection`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteProject: (id: string) =>
    rawRequest<null>(`/projects/${id}`, { method: 'DELETE' }),

  updateProjectVisibility: (id: string, visibility: CloudProjectVisibility) =>
    rawRequest<{ project: CloudProjectSummary }>(`/projects/${id}/visibility`, {
      method: 'PATCH',
      body: JSON.stringify({ visibility }),
    }),

  restoreProject: (id: string) =>
    rawRequest<null>(`/projects/${id}/restore`, { method: 'POST' }),

  listMembers: (projectId: string) =>
    rawRequest<{ members: CloudProjectMember[] }>(`/projects/${projectId}/members`, {
      method: 'GET',
    }),

  upsertMember: (projectId: string, email: string, role: ProjectRole) =>
    rawRequest<{ members: CloudProjectMember[] }>(`/projects/${projectId}/members`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),

  updateMemberRole: (projectId: string, userId: string, role: ProjectRole) =>
    rawRequest<{ members: CloudProjectMember[] }>(`/projects/${projectId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  removeMember: (projectId: string, userId: string) =>
    rawRequest<{ members: CloudProjectMember[] }>(`/projects/${projectId}/members/${userId}`, {
      method: 'DELETE',
    }),

  listRevisions: (projectId: string) =>
    rawRequest<{ revisions: CloudProjectRevision[] }>(`/projects/${projectId}/revisions`, {
      method: 'GET',
    }),

  createRevision: (projectId: string, label: string) =>
    rawRequest<{ revision: CloudProjectRevision }>(`/projects/${projectId}/revisions`, {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  restoreRevision: (projectId: string, revisionId: string) =>
    rawRequest<{ project: CloudProjectDetail }>(
      `/projects/${projectId}/revisions/${revisionId}/restore`,
      { method: 'POST' }
    ),

  createShareLink: (projectId: string, opts: { pin?: string; expiresInDays?: number }) =>
    rawRequest<{ shareLink: CloudShareLink }>(`/projects/${projectId}/share-links`, {
      method: 'POST',
      body: JSON.stringify(opts),
    }),

  listShareLinks: (projectId: string) =>
    rawRequest<{ shareLinks: CloudShareLink[] }>(`/projects/${projectId}/share-links`, {
      method: 'GET',
    }),

  revokeShareLink: (projectId: string, linkId: string) =>
    rawRequest<null>(`/projects/${projectId}/share-links/${linkId}`, { method: 'DELETE' }),

  // Drawings dossier (Hiện trạng / Thiết kế dự kiến / Hoàn công)
  listDrawings: (projectId: string) =>
    rawRequest<{ drawings: CloudDrawingSummary[]; myRole: ProjectRole }>(
      `/projects/${projectId}/drawings`,
      { method: 'GET' }
    ),

  getDrawing: (projectId: string, drawingId: string) =>
    rawRequest<{ drawing: CloudDrawingDetail }>(
      `/projects/${projectId}/drawings/${drawingId}`,
      { method: 'GET' }
    ),

  createDrawing: (
    projectId: string,
    body: {
      kind: CloudDrawingKind;
      title: string;
      description?: string;
      fileName?: string;
      mimeType?: string;
      dataUrl?: string;
      modelSnapshot?: Record<string, unknown>;
    }
  ) =>
    rawRequest<{ drawing: CloudDrawingSummary }>(`/projects/${projectId}/drawings`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteDrawing: (projectId: string, drawingId: string) =>
    rawRequest<null>(`/projects/${projectId}/drawings/${drawingId}`, { method: 'DELETE' }),

  // Construction Progress Updates (Nhật ký tiến độ thi công)
  listProgress: (projectId: string) =>
    rawRequest<{
      updates: CloudProgressUpdate[];
      myRole: ProjectRole;
      progressPercent: number | null;
    }>(`/projects/${projectId}/progress`, { method: 'GET' }),

  createProgress: (
    projectId: string,
    body: {
      title: string;
      note?: string;
      percent: number;
      workItems?: CloudProgressWorkItem[];
      photos?: string[];
      drawingId?: string;
    }
  ) =>
    rawRequest<{ update: CloudProgressUpdate }>(`/projects/${projectId}/progress`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteProgress: (projectId: string, progressId: string) =>
    rawRequest<null>(`/projects/${projectId}/progress/${progressId}`, { method: 'DELETE' }),

  // Admin Governance Suite (Single-roundtrip fast Bootstrap + granular endpoints)
  adminBootstrap: () => rawRequest<AdminBootstrapPayload>('/admin/bootstrap', { method: 'GET' }),

  adminStats: () => rawRequest<{ stats: AdminStats }>('/admin/stats', { method: 'GET' }),

  adminUsers: () => rawRequest<{ users: AdminUserRow[] }>('/admin/users', { method: 'GET' }),

  adminProjects: (includeDeleted = true) =>
    rawRequest<{ projects: AdminProjectRow[] }>(
      `/admin/projects?includeDeleted=${includeDeleted ? 'true' : 'false'}`,
      { method: 'GET' }
    ),

  adminAuditLogs: (
    opts: number | { limit?: number; action?: string; actorId?: string; from?: string; to?: string } = 120
  ) => {
    const q = new URLSearchParams();
    if (typeof opts === 'number') {
      q.set('limit', String(opts));
    } else {
      if (opts.limit) q.set('limit', String(opts.limit));
      if (opts.action && opts.action !== 'all') q.set('action', opts.action);
      if (opts.actorId && opts.actorId !== 'all') q.set('actorId', opts.actorId);
      if (opts.from) q.set('from', opts.from);
      if (opts.to) q.set('to', opts.to);
    }
    return rawRequest<{ logs: OrgAuditLog[] }>(`/admin/audit-logs?${q.toString()}`, { method: 'GET' });
  },

  adminTransferProjectOwner: (projectId: string, newOwnerUserId: string) =>
    rawRequest<null>(`/admin/projects/${projectId}/transfer-owner`, {
      method: 'POST',
      body: JSON.stringify({ newOwnerUserId }),
    }),

  adminUpdateProjectStatus: (projectId: string, status: CloudProjectStatus) =>
    rawRequest<null>(`/admin/projects/${projectId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  adminRevokeShareLink: (linkId: string) =>
    rawRequest<null>(`/admin/share-links/${linkId}`, { method: 'DELETE' }),

  adminCleanupStorage: (body: { purgeTrashOlderThanDays?: number; keepRevisionsPerProject?: number }) =>
    rawRequest<{ purgedProjects: number; trimmedRevisions: number }>('/admin/storage/cleanup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  adminUpdateSettings: (body: Partial<Omit<OrgSettingsRecord, 'orgId' | 'updatedAt'>>) =>
    rawRequest<{ settings: OrgSettingsRecord }>('/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  adminRevokeUserSessions: (userId: string) =>
    rawRequest<null>(`/admin/users/${userId}/revoke-sessions`, { method: 'POST' }),

  adminRevokeAllOrgSessions: () =>
    rawRequest<{ revokedCount: number }>('/admin/users/revoke-all-sessions', { method: 'POST' }),

  adminPurgeProject: (projectId: string) =>
    rawRequest<null>(`/admin/projects/${projectId}/permanent`, { method: 'DELETE' }),

  // Org Context (available to all authenticated org members: Branding + Broadcast Banner)
  getOrgContext: () => rawRequest<{ settings: OrgSettingsRecord }>('/org/context', { method: 'GET' }),

  bulkImportPricebook: (
    items: Array<{
      code: string;
      name: string;
      targetType: 'material' | 'site_device' | 'site_cable' | 'furniture' | 'cable_tray';
      targetKey: string;
      unit: string;
      unitPrice: number;
      region: string;
      note?: string;
    }>
  ) =>
    rawRequest<{ importedCount: number }>('/pricebook/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  // Org Pricebook
  listPricebook: () =>
    rawRequest<{
      items: Array<{
        id: string;
        code: string;
        name: string;
        targetType: 'material' | 'site_device' | 'site_cable' | 'furniture' | 'cable_tray';
        targetKey: string;
        unit: string;
        unitPrice: number;
        region: string;
        note?: string;
        updatedAt: string;
      }>;
    }>('/pricebook', { method: 'GET' }),

  upsertPricebookItem: (body: {
    id?: string;
    code: string;
    name: string;
    targetType: 'material' | 'site_device' | 'site_cable' | 'furniture' | 'cable_tray';
    targetKey: string;
    unit: string;
    unitPrice: number;
    region: string;
    note?: string;
  }) =>
    rawRequest<{ item: Record<string, unknown> }>('/pricebook', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deletePricebookItem: (itemId: string) =>
    rawRequest<null>(`/pricebook/${itemId}`, { method: 'DELETE' }),

  // Client Portal (Public Share & Project)
  resolvePublicShare: (token: string, pin?: string) =>
    rawRequest<{ project: Record<string, unknown> }>(
      `/share/${token}${pin ? `?pin=${encodeURIComponent(pin)}` : ''}`,
      { method: 'GET' },
      false
    ),

  getPublicPortalState: (token: string) =>
    rawRequest<{
      comments: Array<{
        id: string;
        authorName: string;
        authorRole: 'client' | 'supervisor' | 'contractor';
        scope: 'building' | 'site';
        floorIndex: number;
        position?: { x: number; y: number; z: number };
        text: string;
        status: 'open' | 'resolved';
        createdAt: string;
      }>;
      latestApproval: {
        status: 'approved' | 'changes_requested';
        reviewerName: string;
        reviewerOrg?: string;
        note: string;
        decidedAt: string;
      } | null;
    }>(`/share/${token}/portal`, { method: 'GET' }, false),

  addPublicPortalComment: (
    token: string,
    body: {
      authorName: string;
      authorRole: 'client' | 'supervisor' | 'contractor';
      scope: 'building' | 'site';
      floorIndex: number;
      position?: { x: number; y: number; z: number };
      text: string;
    }
  ) =>
    rawRequest<{ comment: Record<string, unknown> }>(
      `/share/${token}/portal/comments`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      false
    ),

  submitPublicPortalApproval: (
    token: string,
    body: {
      status: 'approved' | 'changes_requested';
      reviewerName: string;
      reviewerOrg?: string;
      note?: string;
    }
  ) =>
    rawRequest<{ approval: Record<string, unknown> }>(
      `/share/${token}/portal/approval`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      false
    ),

  // Real-time Collaboration Presence & Soft Locks
  heartbeatPresence: (
    projectId: string,
    body: { scope: 'building' | 'site'; floorIndex: number; lockedZone?: string | null }
  ) =>
    rawRequest<{
      active: Array<{
        project_id: string;
        user_id: string;
        user_name: string;
        user_email: string;
        scope: string;
        floor_index: number;
        locked_zone: string | null;
        last_seen_at: string;
      }>;
    }>(`/projects/${projectId}/presence/heartbeat`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  leavePresence: (projectId: string) =>
    rawRequest<null>(`/projects/${projectId}/presence`, { method: 'DELETE' }),
};
