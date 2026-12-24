export type SystemRole = 'super_admin' | 'org_admin' | 'member';
export type ProjectRole = 'owner' | 'editor' | 'field_inspector' | 'viewer';
export type CloudProjectStatus = 'draft' | 'survey' | 'design' | 'approved' | 'archived';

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
  version: number;
  myRole: ProjectRole;
  memberCount: number;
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

  if (res.status === 401 && retryOn401 && (!path.startsWith('/auth/') || path === '/auth/me')) {
    // Attempt deduplicated silent refresh using HttpOnly cookie
    const refreshed = await trySilentRefreshDetailed();
    if (refreshed.status === 'ok') {
      return rawRequest<T>(path, init, false);
    }
    if (refreshed.status === 'unauthorized') {
      onUnauthorizedCallback?.();
    }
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
};
