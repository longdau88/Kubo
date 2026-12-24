import { create } from 'zustand';
import {
  kuboApi,
  setApiAccessToken,
  setApiUnauthorizedHandler,
  trySilentRefresh,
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

interface AuthStoreState {
  user: CloudUser | null;
  accessToken: string | null;
  hydrated: boolean;
  authModalOpen: boolean;
  cloudProjects: CloudProjectSummary[];
  cloudLoading: boolean;
  activeCloudBinding: ActiveCloudBinding | null;

  setAuthModalOpen: (open: boolean) => void;
  clearActiveCloudBinding: () => void;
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

function setSessionHint(active: boolean): void {
  try {
    if (active) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // ignore storage errors
  }
}

function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export const useAuthStore = create<AuthStoreState>((set, get) => {
  setApiUnauthorizedHandler(() => {
    setApiAccessToken(null);
    setSessionHint(false);
    set({ user: null, accessToken: null, cloudProjects: [], activeCloudBinding: null });
  });

  return {
    user: null,
    accessToken: null,
    hydrated: false,
    authModalOpen: false,
    cloudProjects: [],
    cloudLoading: false,
    activeCloudBinding: null,

    setAuthModalOpen: (open) => set({ authModalOpen: open }),
    clearActiveCloudBinding: () => set({ activeCloudBinding: null }),

    hydrateSession: async () => {
      if (!hasSessionHint()) {
        set({ hydrated: true });
        return;
      }
      const refreshed = await trySilentRefresh();
      if (refreshed) {
        set({ user: refreshed.user, accessToken: refreshed.accessToken, hydrated: true });
        void get().refreshCloudProjects();
      } else {
        setSessionHint(false);
        set({ hydrated: true });
      }
    },

    login: async (email, password) => {
      const res = await kuboApi.login(email, password);
      if (!res.data) throw new Error('Đăng nhập thất bại.');
      setApiAccessToken(res.data.accessToken);
      setSessionHint(true);
      set({
        user: res.data.user,
        accessToken: res.data.accessToken,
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
      set({
        user: res.data.user,
        accessToken: res.data.accessToken,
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
      set({
        user: null,
        accessToken: null,
        cloudProjects: [],
        activeCloudBinding: null,
      });
      useKuboStore.getState().showToast('Đã đăng xuất khỏi tài khoản Cloud');
    },

    refreshCloudProjects: async () => {
      if (!get().user) return;
      set({ cloudLoading: true });
      try {
        const res = await kuboApi.listProjects(false);
        set({ cloudProjects: res.data?.projects ?? [] });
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
      set({
        activeCloudBinding: {
          cloudId: detail.id,
          version: detail.version,
          myRole: detail.myRole,
          projectName: detail.name,
        },
      });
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
      set({ activeCloudBinding: binding });
      useKuboStore.setState({ isDirty: false, lastSavedAt: created.updatedAt });
      kubo.showToast(`Đã lưu dự án mới "${created.name}" lên Cloud (v1)`);
      await get().refreshCloudProjects();
      return binding;
    },

    deleteCloudProject: async (cloudId) => {
      await kuboApi.deleteProject(cloudId);
      if (get().activeCloudBinding?.cloudId === cloudId) {
        set({ activeCloudBinding: null });
      }
      useKuboStore.getState().showToast('Đã chuyển dự án Cloud vào thùng rác');
      await get().refreshCloudProjects();
    },
  };
});
