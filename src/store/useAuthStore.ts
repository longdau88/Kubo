import { create } from 'zustand';
import {
  getApiAccessToken,
  kuboApi,
  setApiAccessToken,
  setApiSessionRefreshedHandler,
  setApiUnauthorizedHandler,
  trySilentRefreshDetailed,
  type CloudProjectSummary,
  type CloudUser,
  type ProjectRole,
} from '../core/api/kuboApiClient';
import { hydrateProjectForExport } from '../core/export/projectExporter';
import { getActiveFloor, useKuboStore } from './useKuboStore';

export interface ActiveCloudBinding {
  cloudId: string;
  version: number;
  myRole: ProjectRole;
  projectName: string;
}

interface PersistedAuthSession {
  user: CloudUser;
  accessToken: string;
  activeCloudBinding: ActiveCloudBinding | null;
  savedAt: string;
}

export interface TrackingModalTarget {
  projectId: string;
  projectName: string;
  myRole: ProjectRole;
  initialTab?: 'drawings' | 'progress';
}

interface AuthStoreState {
  user: CloudUser | null;
  accessToken: string | null;
  hydrated: boolean;
  authModalOpen: boolean;
  adminModalOpen: boolean;
  trackingTarget: TrackingModalTarget | null;
  cloudProjects: CloudProjectSummary[];
  cloudLoading: boolean;
  activeCloudBinding: ActiveCloudBinding | null;

  setAuthModalOpen: (open: boolean) => void;
  setAdminModalOpen: (open: boolean) => void;
  openTrackingModal: (target: TrackingModalTarget) => void;
  closeTrackingModal: () => void;
  clearActiveCloudBinding: () => void;
  clearSessionAfterPasswordChange: () => void;
  hydrateSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshCloudProjects: () => Promise<void>;
  openCloudProject: (cloudId: string) => Promise<void>;
  saveCurrentProjectToCloud: (asNew?: boolean) => Promise<ActiveCloudBinding | null>;
  deleteCloudProject: (cloudId: string) => Promise<void>;
}

const SESSION_HINT_KEY = 'kubo_cloud_has_session';
const AUTH_SESSION_STORAGE_KEY = 'kubo_auth_session_v1';

function setSessionHint(active: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (active) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // ignore storage errors
  }
}

function hasSessionHint(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function loadPersistedAuthSession(): PersistedAuthSession | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedAuthSession>;
    if (!parsed || !parsed.user?.id || !parsed.user?.email || typeof parsed.accessToken !== 'string') {
      return null;
    }
    const binding =
      parsed.activeCloudBinding &&
      typeof parsed.activeCloudBinding.cloudId === 'string' &&
      typeof parsed.activeCloudBinding.version === 'number'
        ? parsed.activeCloudBinding
        : null;
    return {
      user: parsed.user,
      accessToken: parsed.accessToken,
      activeCloudBinding: binding,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function savePersistedAuthSession(
  user: CloudUser | null,
  accessToken: string | null,
  activeCloudBinding: ActiveCloudBinding | null
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!user || !accessToken) {
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return;
    }
    const payload: PersistedAuthSession = {
      user,
      accessToken,
      activeCloudBinding,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

const initialPersistedSession = loadPersistedAuthSession();
if (initialPersistedSession?.accessToken) {
  setApiAccessToken(initialPersistedSession.accessToken);
}

let hydrateInFlight: Promise<void> | null = null;

export const useAuthStore = create<AuthStoreState>((set, get) => {
  setApiUnauthorizedHandler(() => {
    setApiAccessToken(null);
    setSessionHint(false);
    savePersistedAuthSession(null, null, null);
    set({ user: null, accessToken: null, cloudProjects: [], activeCloudBinding: null });
  });

  setApiSessionRefreshedHandler((session) => {
    const binding = get().activeCloudBinding;
    setSessionHint(true);
    savePersistedAuthSession(session.user, session.accessToken, binding);
    set({ user: session.user, accessToken: session.accessToken });
  });

  return {
    user: initialPersistedSession?.user ?? null,
    accessToken: initialPersistedSession?.accessToken ?? null,
    hydrated: false,
    authModalOpen: false,
    adminModalOpen: false,
    trackingTarget: null,
    cloudProjects: [],
    cloudLoading: false,
    activeCloudBinding: initialPersistedSession?.activeCloudBinding ?? null,

    setAuthModalOpen: (open) => set({ authModalOpen: open }),
    setAdminModalOpen: (open) => set({ adminModalOpen: open }),
    openTrackingModal: (target) => set({ trackingTarget: target }),
    closeTrackingModal: () => set({ trackingTarget: null }),
    clearActiveCloudBinding: () => {
      const { user, accessToken } = get();
      savePersistedAuthSession(user, accessToken, null);
      set({ activeCloudBinding: null });
    },
    clearSessionAfterPasswordChange: () => {
      setApiAccessToken(null);
      setSessionHint(false);
      savePersistedAuthSession(null, null, null);
      set({
        user: null,
        accessToken: null,
        cloudProjects: [],
        activeCloudBinding: null,
        adminModalOpen: false,
        trackingTarget: null,
      });
    },

    hydrateSession: async () => {
      if (get().hydrated) return;
      if (hydrateInFlight) return hydrateInFlight;

      hydrateInFlight = (async () => {
        const cached = loadPersistedAuthSession();
        const existingToken = get().accessToken ?? cached?.accessToken ?? null;

        if (existingToken) {
          setApiAccessToken(existingToken);
          if (!get().user && cached?.user) {
            set({
              user: cached.user,
              accessToken: existingToken,
              activeCloudBinding: cached.activeCloudBinding,
            });
          }
          try {
            // Validates cached JWT without rotating refresh cookie; auto-refreshes if expired (401)
            const meRes = await kuboApi.me();
            const freshUser = meRes.data?.user ?? get().user;
            const latestToken = getApiAccessToken() ?? existingToken;
            if (freshUser && latestToken) {
              setSessionHint(true);
              savePersistedAuthSession(freshUser, latestToken, get().activeCloudBinding);
              set({ user: freshUser, accessToken: latestToken, hydrated: true });
              void get().refreshCloudProjects();
              return;
            }
          } catch (err) {
            const httpStatus = (err as Error & { httpStatus?: number })?.httpStatus;
            if (httpStatus === 401 || httpStatus === 403) {
              setApiAccessToken(null);
              setSessionHint(false);
              savePersistedAuthSession(null, null, null);
              set({
                user: null,
                accessToken: null,
                cloudProjects: [],
                activeCloudBinding: null,
                hydrated: true,
              });
              return;
            }
            // Keep cached session on transient offline / network blip
            set({ hydrated: true });
            return;
          }
        }

        if (!hasSessionHint()) {
          set({ hydrated: true });
          return;
        }

        const refreshed = await trySilentRefreshDetailed();
        if (refreshed.status === 'ok') {
          setSessionHint(true);
          savePersistedAuthSession(
            refreshed.data.user,
            refreshed.data.accessToken,
            get().activeCloudBinding
          );
          set({
            user: refreshed.data.user,
            accessToken: refreshed.data.accessToken,
            hydrated: true,
          });
          void get().refreshCloudProjects();
        } else if (refreshed.status === 'unauthorized') {
          setSessionHint(false);
          savePersistedAuthSession(null, null, null);
          set({
            user: null,
            accessToken: null,
            cloudProjects: [],
            activeCloudBinding: null,
            hydrated: true,
          });
        } else {
          set({ hydrated: true });
        }
      })().finally(() => {
        hydrateInFlight = null;
      });

      return hydrateInFlight;
    },

    login: async (email, password) => {
      const res = await kuboApi.login(email, password);
      if (!res.data) throw new Error('Đăng nhập thất bại.');
      setApiAccessToken(res.data.accessToken);
      setSessionHint(true);
      savePersistedAuthSession(res.data.user, res.data.accessToken, get().activeCloudBinding);
      set({
        user: res.data.user,
        accessToken: res.data.accessToken,
        hydrated: true,
        authModalOpen: false,
      });
      useKuboStore.getState().showToast(`Xin chào ${res.data.user.fullName}`);
      await get().refreshCloudProjects();
    },

    register: async (email, password, fullName) => {
      const res = await kuboApi.register(email, password, fullName);
      if (!res.data) throw new Error('Đăng ký thất bại.');
      setApiAccessToken(res.data.accessToken);
      setSessionHint(true);
      savePersistedAuthSession(res.data.user, res.data.accessToken, get().activeCloudBinding);
      set({
        user: res.data.user,
        accessToken: res.data.accessToken,
        hydrated: true,
        authModalOpen: false,
      });
      useKuboStore.getState().showToast(`Đã tạo tài khoản ${res.data.user.fullName}`);
      await get().refreshCloudProjects();
    },

    logout: async () => {
      try {
        await kuboApi.logout();
      } catch {
        // ignore network errors on logout
      }
      setApiAccessToken(null);
      setSessionHint(false);
      savePersistedAuthSession(null, null, null);
      set({
        user: null,
        accessToken: null,
        cloudProjects: [],
        activeCloudBinding: null,
        adminModalOpen: false,
        trackingTarget: null,
      });
      useKuboStore.getState().showToast('Đã đăng xuất khỏi tài khoản Cloud');
    },

    refreshCloudProjects: async () => {
      if (!get().user) return;
      set({ cloudLoading: true });
      try {
        const res = await kuboApi.listProjects(false);
        set({ cloudProjects: res.data?.projects ?? [] });
      } catch {
        // ignore transient errors during background list refresh
      } finally {
        set({ cloudLoading: false });
      }
    },

    openCloudProject: async (cloudId) => {
      const res = await kuboApi.getProject(cloudId);
      const detail = res.data?.project;
      if (!detail) throw new Error('Không tải được dữ liệu dự án.');
      const imported = useKuboStore.getState().importProjectJson(JSON.stringify(detail.payload));
      if (!imported.ok) {
        throw new Error(imported.error || 'Dữ liệu dự án Cloud không hợp lệ.');
      }
      const binding: ActiveCloudBinding = {
        cloudId: detail.id,
        version: detail.version,
        myRole: detail.myRole,
        projectName: detail.name,
      };
      savePersistedAuthSession(get().user, get().accessToken, binding);
      set({ activeCloudBinding: binding });
      useKuboStore
        .getState()
        .showToast(`Đã mở dự án Cloud "${detail.name}" (v${detail.version} • ${detail.myRole})`);
    },

    saveCurrentProjectToCloud: async (asNew = false) => {
      const { user, activeCloudBinding } = get();
      if (!user) {
        set({ authModalOpen: true });
        return null;
      }

      const kubo = useKuboStore.getState();
      const portable = await hydrateProjectForExport(kubo.project);

      // If user is a field_inspector on an existing bound cloud project, route through the specialized field-inspection endpoint!
      if (!asNew && activeCloudBinding && activeCloudBinding.myRole === 'field_inspector') {
        const floor = getActiveFloor(kubo.project, kubo.activeFloorIndex);
        const res = await kuboApi.patchFieldInspection(activeCloudBinding.cloudId, {
          expectedVersion: activeCloudBinding.version,
          floorId: floor.id,
          pins: floor.pins,
          steps: kubo.project.electrical?.steps,
          checks: kubo.project.electrical?.checks,
          issues: kubo.project.electrical?.issues,
        });
        const updated = res.data?.project;
        if (!updated) return null;
        const binding: ActiveCloudBinding = {
          cloudId: updated.id,
          version: updated.version,
          myRole: updated.myRole,
          projectName: updated.name,
        };
        savePersistedAuthSession(get().user, get().accessToken, binding);
        set({ activeCloudBinding: binding });
        useKuboStore.setState({ isDirty: false, lastSavedAt: updated.updatedAt });
        kubo.showToast(`Đã lưu dữ liệu hiện trường & nghiệm thu lên Cloud (v${updated.version})`);
        await get().refreshCloudProjects();
        return binding;
      }

      if (!asNew && activeCloudBinding) {
        const res = await kuboApi.updateProject(activeCloudBinding.cloudId, {
          name: kubo.project.name,
          clientName: kubo.project.clientName,
          address: kubo.project.address,
          expectedVersion: activeCloudBinding.version,
          payload: portable as unknown as Record<string, unknown>,
        });
        const updated = res.data?.project;
        if (!updated) return null;
        const binding: ActiveCloudBinding = {
          cloudId: updated.id,
          version: updated.version,
          myRole: updated.myRole,
          projectName: updated.name,
        };
        savePersistedAuthSession(get().user, get().accessToken, binding);
        set({ activeCloudBinding: binding });
        useKuboStore.setState({ isDirty: false, lastSavedAt: updated.updatedAt });
        kubo.showToast(`Đã đồng bộ "${updated.name}" lên Cloud (v${updated.version})`);
        await get().refreshCloudProjects();
        return binding;
      }

      const res = await kuboApi.createProject({
        name: kubo.project.name,
        clientName: kubo.project.clientName,
        address: kubo.project.address,
        status: 'design',
        payload: portable as unknown as Record<string, unknown>,
      });
      const created = res.data?.project;
      if (!created) return null;
      const binding: ActiveCloudBinding = {
        cloudId: created.id,
        version: created.version,
        myRole: created.myRole,
        projectName: created.name,
      };
      savePersistedAuthSession(get().user, get().accessToken, binding);
      set({ activeCloudBinding: binding });
      useKuboStore.setState({ isDirty: false, lastSavedAt: created.updatedAt });
      kubo.showToast(`Đã lưu dự án mới "${created.name}" lên Cloud (v1)`);
      await get().refreshCloudProjects();
      return binding;
    },

    deleteCloudProject: async (cloudId) => {
      await kuboApi.deleteProject(cloudId);
      if (get().activeCloudBinding?.cloudId === cloudId) {
        savePersistedAuthSession(get().user, get().accessToken, null);
        set({ activeCloudBinding: null });
      }
      useKuboStore.getState().showToast('Đã chuyển dự án Cloud vào thùng rác');
      await get().refreshCloudProjects();
    },
  };
});
