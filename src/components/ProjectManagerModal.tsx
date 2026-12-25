import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertCircle,
  Clock,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Globe,
  History,
  Home,
  Layers,
  Link2,
  Lock,
  RefreshCw,
  Save,
  Server,
  Shield,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useKuboStore, type SavedProjectEntry } from '../store/useKuboStore';
import { useAuthStore } from '../store/useAuthStore';
import {
  kuboApi,
  type CloudProjectMember,
  type CloudProjectRevision,
  type CloudShareLink,
  type ProjectRole,
} from '../core/api/kuboApiClient';
import { hydrateProjectForExport } from '../core/export/projectExporter';

const PROJECT_ROLE_META: Record<ProjectRole, { label: string; cls: string }> = {
  owner: { label: 'Chủ dự án', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40' },
  editor: { label: 'Chỉnh sửa', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40' },
  field_inspector: { label: 'Giám sát HT', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/40' },
  viewer: { label: 'Chỉ xem', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/40' },
};

function formatSavedTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function downloadJsonFile(entry: SavedProjectEntry) {
  const slug =
    entry.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-project';
  const portable = await hydrateProjectForExport(entry.project);
  const blob = new Blob([JSON.stringify(portable, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.kubo.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ProjectManagerModal: React.FC = () => {
  const {
    projectName,
    projectId,
    savedProjects,
    isDirty,
    projectModalMode,
    setProjectModalMode,
    createBlankProject,
    saveCurrentProject,
    openSavedProject,
    deleteSavedProject,
    importProjectJson,
    loadSampleProject,
    loadSampleCompoundProject,
    loadBchhServerRoomProject,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      projectName: s.project.name,
      projectId: s.project.id,
      savedProjects: s.savedProjects,
      isDirty: s.isDirty,
      projectModalMode: s.projectModalMode,
      setProjectModalMode: s.setProjectModalMode,
      createBlankProject: s.createBlankProject,
      saveCurrentProject: s.saveCurrentProject,
      openSavedProject: s.openSavedProject,
      deleteSavedProject: s.deleteSavedProject,
      importProjectJson: s.importProjectJson,
      loadSampleProject: s.loadSampleProject,
      loadSampleCompoundProject: s.loadSampleCompoundProject,
      loadBchhServerRoomProject: s.loadBchhServerRoomProject,
      showToast: s.showToast,
    }))
  );

  const {
    user,
    cloudProjects,
    cloudDrafts,
    cloudLoading,
    activeCloudBinding,
    clearActiveCloudBinding,
    setAuthModalOpen,
    openTrackingModal,
    refreshCloudProjects,
    openCloudProject,
    saveCurrentProjectToCloud,
    updateCloudProjectVisibility,
    deleteCloudProject,
  } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      cloudProjects: s.cloudProjects,
      cloudDrafts: s.cloudDrafts,
      cloudLoading: s.cloudLoading,
      activeCloudBinding: s.activeCloudBinding,
      clearActiveCloudBinding: s.clearActiveCloudBinding,
      setAuthModalOpen: s.setAuthModalOpen,
      openTrackingModal: s.openTrackingModal,
      refreshCloudProjects: s.refreshCloudProjects,
      openCloudProject: s.openCloudProject,
      saveCurrentProjectToCloud: s.saveCurrentProjectToCloud,
      updateCloudProjectVisibility: s.updateCloudProjectVisibility,
      deleteCloudProject: s.deleteCloudProject,
    }))
  );

  const [newName, setNewName] = useState('Công trình khảo sát mới');
  const [newClient, setNewClient] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newCeiling, setNewCeiling] = useState('2.8');
  const [newWidthM, setNewWidthM] = useState('');
  const [newDepthM, setNewDepthM] = useState('');
  const [newWithRoof, setNewWithRoof] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'new' | 'open' | 'cloud'>('open');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);

  // Per-project RBAC / Revisions / Share Link drawer state
  const [managingProjectId, setManagingProjectId] = useState<string | null>(null);
  const [projectMembers, setProjectMembers] = useState<CloudProjectMember[]>([]);
  const [projectRevisions, setProjectRevisions] = useState<CloudProjectRevision[]>([]);
  const [projectShares, setProjectShares] = useState<CloudShareLink[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('editor');
  const [revisionLabel, setRevisionLabel] = useState('');
  const [sharePin, setSharePin] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync modal tab when opened
  useEffect(() => {
    if (projectModalMode === 'new') {
      const count = useKuboStore.getState().savedProjects.length;
      setNewName(`Công trình khảo sát #${count + 1}`);
      setNewClient('');
      setNewAddress('');
      setNewCeiling('2.8');
      setNewWidthM('');
      setNewDepthM('');
      setNewWithRoof(false);
      setActiveTab('new');
    } else if (projectModalMode === 'open') {
      setActiveTab(user ? 'cloud' : 'open');
      if (user) void refreshCloudProjects();
    }
    setImportError(null);
    setCloudError(null);
    setManagingProjectId(null);
  }, [projectModalMode, user, refreshCloudProjects]);

  const loadProjectManageData = async (pid: string, role: ProjectRole) => {
    setCloudError(null);
    try {
      const [mRes, rRes] = await Promise.all([
        kuboApi.listMembers(pid),
        kuboApi.listRevisions(pid),
      ]);
      setProjectMembers(mRes.data?.members ?? []);
      setProjectRevisions(rRes.data?.revisions ?? []);
      if (role === 'owner') {
        const sRes = await kuboApi.listShareLinks(pid);
        setProjectShares(sRes.data?.shareLinks ?? []);
      } else {
        setProjectShares([]);
      }
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Không tải được chi tiết phân quyền.');
    }
  };

  if (!projectModalMode) return null;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearActiveCloudBinding();
    const w = parseFloat(newWidthM);
    const d = parseFloat(newDepthM);
    createBlankProject({
      name: newName,
      clientName: newClient || 'Khách hàng mới',
      address: newAddress || 'Chưa cập nhật địa chỉ',
      ceilingHeight: parseFloat(newCeiling) || 2.8,
      initialWidthM: Number.isFinite(w) && w >= 1 ? w : undefined,
      initialDepthM: Number.isFinite(d) && d >= 1 ? d : undefined,
      ceilingType: newWithRoof ? 'pitched_metal' : undefined,
    });
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importProjectJson(String(reader.result ?? ''));
      if (res.ok) {
        clearActiveCloudBinding();
      } else if (res.error) {
        setImportError(res.error);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setProjectModalMode(null);
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[92dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Mobile Grab Handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-surface-border" />
        </div>
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-surface-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className={`h-9 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all whitespace-nowrap ${
                activeTab === 'new'
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>Tạo mới</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('cloud');
                if (user) void refreshCloudProjects();
              }}
              className={`h-9 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all whitespace-nowrap ${
                activeTab === 'cloud'
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <Cloud className="w-4 h-4 shrink-0" />
              <span>Dự án Cloud</span>
              {user && (
                <span
                  className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    activeTab === 'cloud'
                      ? 'bg-white/20 text-white'
                      : 'bg-brand-500/15 text-brand-500'
                  }`}
                >
                  {cloudProjects.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('open')}
              className={`h-9 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all whitespace-nowrap ${
                activeTab === 'open'
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <FolderOpen className="w-4 h-4 shrink-0" />
              <span>Lưu trên máy</span>
              <span
                className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  activeTab === 'open'
                    ? 'bg-white/20 text-white'
                    : 'bg-brand-500/15 text-brand-500'
                }`}
              >
                {savedProjects.length}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setProjectModalMode(null)}
            className="h-9 w-9 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Local Auto-Save / Pending Cloud Sync Banner */}
        {isDirty && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-400 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Dự án <strong>"{projectName}"</strong> đã được <strong>tự động lưu nháp trên thiết bị</strong>
                {activeCloudBinding
                  ? ' — chưa đẩy cập nhật lên Cloud.'
                  : ' — bạn có thể lưu/đẩy lên Cloud bất cứ lúc nào.'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {user && (!activeCloudBinding || activeCloudBinding.myRole !== 'viewer') && (
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={async () => {
                    setCloudError(null);
                    setCloudBusy(true);
                    try {
                      await saveCurrentProjectToCloud(false);
                    } catch (err) {
                      setCloudError(err instanceof Error ? err.message : 'Không thể đẩy lên Cloud.');
                    } finally {
                      setCloudBusy(false);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>{activeCloudBinding ? 'Cập nhật Cloud' : 'Đẩy lên Cloud'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => saveCurrentProject()}
                className="h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Lưu máy
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'new' ? (
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-ink-secondary">Tên công trình / Dự án *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="VD: Căn hộ 2PN tòa S2, Nhà phố Q7..."
                  className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chủ đầu tư</label>
                  <input
                    type="text"
                    value={newClient}
                    onChange={(e) => setNewClient(e.target.value)}
                    placeholder="VD: Anh Minh Quân"
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chiều cao trần / nhà kho (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="2.0"
                    max="20.0"
                    value={newCeiling}
                    onChange={(e) => setNewCeiling(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              {/* Optional Instant Rectangular Room / Warehouse Dimensions */}
              <div className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/55 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink-primary">
                    Tạo sẵn khung Mặt bằng / Nhà kho (Tùy chọn)
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: 'Trống', w: '', d: '', h: '2.8', roof: false },
                      { label: 'Kho 50×30m', w: '50', d: '30', h: '6.5', roof: true },
                      { label: 'Kho 30×20m', w: '30', d: '20', h: '6.0', roof: true },
                      { label: 'Phòng 10×6m', w: '10', d: '6', h: '3.0', roof: false },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setNewWidthM(preset.w);
                          setNewDepthM(preset.d);
                          setNewCeiling(preset.h);
                          setNewWithRoof(preset.roof);
                        }}
                        className="h-6 px-2 rounded-md border border-surface-border bg-surface-panel hover:border-brand-500 text-[10.5px] font-semibold text-ink-secondary hover:text-brand-400 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted">Chiều dài (m, tối đa 300m)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="300"
                      value={newWidthM}
                      onChange={(e) => setNewWidthM(e.target.value)}
                      placeholder="VD: 50"
                      className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted">Chiều rộng (m, tối đa 300m)</span>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="300"
                      value={newDepthM}
                      onChange={(e) => setNewDepthM(e.target.value)}
                      placeholder="VD: 30"
                      className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-ink-secondary col-span-2 sm:col-span-1 pt-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newWithRoof}
                      onChange={(e) => setNewWithRoof(e.target.checked)}
                    />
                    <span>Mái tôn nhà kho</span>
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-ink-secondary">Địa chỉ công trình</label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="VD: TP. Thủ Đức, TP.HCM"
                  className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProjectModalMode(null)}
                  className="h-10 px-4 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold flex items-center gap-2 shadow-md cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  Tạo dự án mới trống
                </button>
              </div>
            </form>
          ) : activeTab === 'cloud' ? (
            <div className="space-y-4">
              {cloudError && (
                <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/12 text-xs text-rose-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{cloudError}</span>
                </div>
              )}

              {!user ? (
                <div className="rounded-2xl border border-dashed border-surface-border p-8 text-center space-y-3">
                  <Cloud className="w-10 h-10 text-brand-400 mx-auto" />
                  <div className="text-sm font-bold text-ink-primary">
                    Đăng nhập để quản lý dự án & phân quyền trên Cloud
                  </div>
                  <p className="text-xs text-ink-muted max-w-md mx-auto">
                    Lưu dự án lên máy chủ, mời kỹ sư / giám sát / chủ đầu tư với quyền chi tiết (Chủ dự án, Chỉnh sửa, Giám sát hiện trường, Chỉ xem) và quản lý lịch sử phiên bản.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectModalMode(null);
                      setAuthModalOpen(true);
                    }}
                    className="h-9 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Đăng nhập Kubo Cloud
                  </button>
                </div>
              ) : (
                <>
                  {/* Cloud Sync Action Strip */}
                  <div className="p-3 rounded-xl border border-brand-500/35 bg-brand-500/8 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink-primary truncate">
                        Đang mở: {projectName}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {activeCloudBinding
                          ? `Đã liên kết Cloud • v${activeCloudBinding.version} • Vai trò: ${PROJECT_ROLE_META[activeCloudBinding.myRole].label}`
                          : 'Dự án đang ở trên máy — bấm để lưu lên Cloud & phân quyền'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(!activeCloudBinding || activeCloudBinding.myRole !== 'viewer') && (
                        <button
                          type="button"
                          disabled={cloudBusy}
                          onClick={async () => {
                            setCloudError(null);
                            setCloudBusy(true);
                            try {
                              await saveCurrentProjectToCloud(false);
                            } catch (err) {
                              setCloudError(
                                err instanceof Error ? err.message : 'Không thể lưu lên Cloud.'
                              );
                            } finally {
                              setCloudBusy(false);
                            }
                          }}
                          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          <span>
                            {activeCloudBinding ? `Đồng bộ v${activeCloudBinding.version + 1}` : 'Lưu lên Cloud'}
                          </span>
                        </button>
                      )}
                      {activeCloudBinding && (
                        <button
                          type="button"
                          disabled={cloudBusy}
                          onClick={async () => {
                            setCloudError(null);
                            setCloudBusy(true);
                            try {
                              await saveCurrentProjectToCloud(true);
                            } catch (err) {
                              setCloudError(
                                err instanceof Error ? err.message : 'Không thể tạo bản sao Cloud.'
                              );
                            } finally {
                              setCloudBusy(false);
                            }
                          }}
                          className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-xs font-semibold text-ink-primary cursor-pointer"
                        >
                          Lưu bản mới
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void refreshCloudProjects()}
                        title="Làm mới danh sách Cloud"
                        className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${cloudLoading ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Cloud Projects List */}
                  {cloudProjects.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-surface-border p-8 text-center space-y-2">
                      <Cloud className="w-8 h-8 text-ink-muted mx-auto opacity-60" />
                      <div className="text-sm font-semibold text-ink-primary">
                        Chưa có dự án nào trên Cloud mà bạn được phân quyền
                      </div>
                      <p className="text-xs text-ink-muted">
                        Bấm <strong>Lưu lên Cloud</strong> ở trên để tải dự án hiện tại lên máy chủ, hoặc nhờ Chủ dự án phân quyền cho tài khoản <code className="font-mono">{user.email}</code>.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {cloudProjects.map((cp) => {
                        const roleMeta = PROJECT_ROLE_META[cp.myRole];
                        const isManaging = managingProjectId === cp.id;
                        const isActive = activeCloudBinding?.cloudId === cp.id;
                        const localDraft = cloudDrafts[cp.id];
                        return (
                          <div
                            key={cp.id}
                            className={`rounded-xl border transition-colors ${
                              isActive
                                ? 'border-brand-500 bg-brand-500/8'
                                : localDraft
                                  ? 'border-amber-500/50 bg-amber-500/6'
                                  : 'border-surface-border bg-surface-elevated/60'
                            }`}
                          >
                            <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-bold text-ink-primary truncate">
                                    {cp.name}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${roleMeta.cls}`}
                                  >
                                    {roleMeta.label}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-[10px] text-ink-muted">
                                    v{cp.version}
                                  </span>
                                  {cp.myRole === 'owner' ? (
                                    <button
                                      type="button"
                                      disabled={cloudBusy}
                                      onClick={async () => {
                                        setCloudError(null);
                                        setCloudBusy(true);
                                        try {
                                          const nextVis =
                                            cp.visibility === 'public_org' ? 'private' : 'public_org';
                                          await updateCloudProjectVisibility(cp.id, nextVis);
                                        } catch (err) {
                                          setCloudError(
                                            err instanceof Error
                                              ? err.message
                                              : 'Không thể đổi chế độ xem công khai / riêng tư.'
                                          );
                                        } finally {
                                          setCloudBusy(false);
                                        }
                                      }}
                                      title={
                                        cp.visibility === 'public_org'
                                          ? 'Mọi người có tài khoản đều xem được — bấm để chuyển về Riêng tư'
                                          : 'Đang Riêng tư (chỉ thành viên được phân quyền) — bấm để cho mọi người xem'
                                      }
                                      className={`px-1.5 py-0.5 rounded border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                        cp.visibility === 'public_org'
                                          ? 'bg-sky-500/15 text-sky-400 border-sky-500/40 hover:bg-sky-500/25'
                                          : 'bg-surface-panel text-ink-muted border-surface-border hover:border-sky-500/40 hover:text-ink-primary'
                                      }`}
                                    >
                                      {cp.visibility === 'public_org' ? (
                                        <>
                                          <Globe className="w-2.5 h-2.5" />
                                          <span>Mọi người xem</span>
                                        </>
                                      ) : (
                                        <>
                                          <Lock className="w-2.5 h-2.5" />
                                          <span>Riêng tư</span>
                                        </>
                                      )}
                                    </button>
                                  ) : (
                                    cp.visibility === 'public_org' && (
                                      <span
                                        title="Dự án mở chế độ Mọi người đều xem được"
                                        className="px-1.5 py-0.5 rounded border bg-sky-500/15 text-sky-400 border-sky-500/40 text-[10px] font-bold inline-flex items-center gap-1"
                                      >
                                        <Globe className="w-2.5 h-2.5" />
                                        <span>Mọi người xem</span>
                                      </span>
                                    )
                                  )}
                                  {localDraft && (
                                    <span
                                      title={`Đã tự động lưu trên máy lúc ${formatSavedTime(localDraft.savedAt)} — chưa đẩy lên Cloud`}
                                      className="px-1.5 py-0.5 rounded border border-amber-500/45 bg-amber-500/15 text-amber-400 text-[10px] font-bold"
                                    >
                                      Bản sửa trên máy • {formatSavedTime(localDraft.savedAt)}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                                  <span className="flex items-center gap-1">
                                    <Users className="w-3 h-3 text-brand-400" />
                                    {cp.memberCount} thành viên
                                  </span>
                                  <span className="flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatSavedTime(cp.updatedAt)}
                                  </span>
                                  {cp.progressPercent !== null && cp.progressPercent !== undefined && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono text-[10px] font-bold">
                                      Tiến độ: {cp.progressPercent}%
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={cloudBusy}
                                  onClick={async () => {
                                    setCloudError(null);
                                    setCloudBusy(true);
                                    try {
                                      await openCloudProject(cp.id);
                                      setProjectModalMode(null);
                                    } catch (err) {
                                      setCloudError(
                                        err instanceof Error ? err.message : 'Không thể mở dự án Cloud.'
                                      );
                                    } finally {
                                      setCloudBusy(false);
                                    }
                                  }}
                                  className={`h-8 px-3 rounded-lg text-white text-xs font-semibold cursor-pointer ${
                                    localDraft
                                      ? 'bg-amber-600 hover:bg-amber-700'
                                      : 'bg-brand-600 hover:bg-brand-700'
                                  }`}
                                >
                                  {localDraft ? 'Mở bản sửa' : 'Mở'}
                                </button>
                                {localDraft && (
                                  <button
                                    type="button"
                                    disabled={cloudBusy}
                                    onClick={async () => {
                                      setCloudError(null);
                                      setCloudBusy(true);
                                      try {
                                        await openCloudProject(cp.id, { ignoreLocalDraft: true });
                                        setProjectModalMode(null);
                                      } catch (err) {
                                        setCloudError(
                                          err instanceof Error
                                            ? err.message
                                            : 'Không thể tải bản trên Cloud.'
                                        );
                                      } finally {
                                        setCloudBusy(false);
                                      }
                                    }}
                                    title="Bỏ bản nháp trên máy và tải lại bản đang lưu trên Cloud"
                                    className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel hover:border-rose-500 text-[11px] font-semibold text-ink-secondary hover:text-rose-400 cursor-pointer"
                                  >
                                    Bỏ nháp
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProjectModalMode(null);
                                    openTrackingModal({
                                      projectId: cp.id,
                                      projectName: cp.name,
                                      myRole: cp.myRole,
                                      initialTab: 'drawings',
                                    });
                                  }}
                                  title="Bản vẽ Hiện trạng / Dự tính / Hoàn công & Cập nhật tiến độ thi công"
                                  className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <TrendingUp className="w-3.5 h-3.5" />
                                  <span>Bản vẽ & Tiến độ</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isManaging) {
                                      setManagingProjectId(null);
                                    } else {
                                      setManagingProjectId(cp.id);
                                      void loadProjectManageData(cp.id, cp.myRole);
                                    }
                                  }}
                                  title="Phân quyền thành viên, lịch sử phiên bản & chia sẻ"
                                  className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                                    isManaging
                                      ? 'bg-amber-600 text-white border-amber-500'
                                      : 'border-surface-border bg-surface-panel text-ink-secondary hover:text-ink-primary'
                                  }`}
                                >
                                  <Shield className="w-3.5 h-3.5" />
                                  <span>Phân quyền</span>
                                </button>
                                {cp.myRole === 'owner' && (
                                  <button
                                    type="button"
                                    disabled={cloudBusy}
                                    onClick={async () => {
                                      setCloudError(null);
                                      setCloudBusy(true);
                                      try {
                                        await deleteCloudProject(cp.id);
                                      } catch (err) {
                                        setCloudError(
                                          err instanceof Error ? err.message : 'Không thể xóa dự án.'
                                        );
                                      } finally {
                                        setCloudBusy(false);
                                      }
                                    }}
                                    title="Xóa dự án (chỉ Chủ dự án)"
                                    className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel hover:bg-rose-600 hover:border-rose-500 text-ink-secondary hover:text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Inline RBAC Members + Revisions + Share Links Panel */}
                            {isManaging && (
                              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-surface-border/80 space-y-3 bg-surface-panel/60 rounded-b-xl">
                                {/* 0. Visibility Mode Toggle (Private vs Everyone can view) */}
                                <div className="p-2.5 rounded-xl border border-surface-border bg-surface-elevated/55 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="space-y-0.5">
                                    <div className="text-[11px] font-bold text-ink-primary flex items-center gap-1.5">
                                      {cp.visibility === 'public_org' ? (
                                        <Globe className="w-3.5 h-3.5 text-sky-400" />
                                      ) : (
                                        <Lock className="w-3.5 h-3.5 text-ink-muted" />
                                      )}
                                      <span>Chế độ hiển thị dự án trên Cloud</span>
                                    </div>
                                    <div className="text-[10.5px] text-ink-muted">
                                      {cp.visibility === 'public_org'
                                        ? 'Mọi tài khoản trong hệ thống đều thấy và mở xem được dự án (quyền Chỉ xem).'
                                        : 'Riêng tư như mặc định — chỉ Chủ dự án và thành viên được phân quyền bên dưới mới thấy.'}
                                    </div>
                                  </div>
                                  {cp.myRole === 'owner' && (
                                    <div className="inline-flex rounded-lg border border-surface-border bg-surface-panel p-0.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={cloudBusy}
                                        onClick={async () => {
                                          if (cp.visibility !== 'public_org') return;
                                          setCloudError(null);
                                          setCloudBusy(true);
                                          try {
                                            await updateCloudProjectVisibility(cp.id, 'private');
                                          } catch (err) {
                                            setCloudError(
                                              err instanceof Error ? err.message : 'Lỗi cập nhật chế độ xem.'
                                            );
                                          } finally {
                                            setCloudBusy(false);
                                          }
                                        }}
                                        className={`h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                          cp.visibility !== 'public_org'
                                            ? 'bg-surface-elevated text-ink-primary shadow-sm'
                                            : 'text-ink-muted hover:text-ink-primary'
                                        }`}
                                      >
                                        <Lock className="w-3 h-3" />
                                        <span>Riêng tư</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={cloudBusy}
                                        onClick={async () => {
                                          if (cp.visibility === 'public_org') return;
                                          setCloudError(null);
                                          setCloudBusy(true);
                                          try {
                                            await updateCloudProjectVisibility(cp.id, 'public_org');
                                          } catch (err) {
                                            setCloudError(
                                              err instanceof Error ? err.message : 'Lỗi cập nhật chế độ xem.'
                                            );
                                          } finally {
                                            setCloudBusy(false);
                                          }
                                        }}
                                        className={`h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                                          cp.visibility === 'public_org'
                                            ? 'bg-sky-600 text-white shadow-sm'
                                            : 'text-ink-muted hover:text-ink-primary'
                                        }`}
                                      >
                                        <Globe className="w-3 h-3" />
                                        <span>Mọi người xem</span>
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* 1. RBAC Members */}
                                <div className="space-y-2">
                                  <div className="text-[11px] font-bold text-ink-primary flex items-center gap-1.5">
                                    <Users className="w-3.5 h-3.5 text-amber-400" />
                                    <span>Phân quyền Thành viên ({projectMembers.length})</span>
                                  </div>

                                  {cp.myRole === 'owner' && (
                                    <form
                                      onSubmit={async (e) => {
                                        e.preventDefault();
                                        if (!inviteEmail.trim()) return;
                                        setCloudError(null);
                                        try {
                                          const res = await kuboApi.upsertMember(
                                            cp.id,
                                            inviteEmail.trim(),
                                            inviteRole
                                          );
                                          setProjectMembers(res.data?.members ?? []);
                                          setInviteEmail('');
                                          showToast('Đã cấp quyền thành viên dự án');
                                          void refreshCloudProjects();
                                        } catch (err) {
                                          setCloudError(
                                            err instanceof Error ? err.message : 'Không thể phân quyền.'
                                          );
                                        }
                                      }}
                                      className="flex flex-wrap items-center gap-1.5"
                                    >
                                      <input
                                        type="email"
                                        required
                                        value={inviteEmail}
                                        onChange={(e) => setInviteEmail(e.target.value)}
                                        placeholder="Email thành viên (VD: viewer@kubo.vn)"
                                        className="flex-1 min-w-[180px] h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                                      />
                                      <select
                                        value={inviteRole}
                                        onChange={(e) => setInviteRole(e.target.value as ProjectRole)}
                                        className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary cursor-pointer"
                                      >
                                        <option value="viewer">Chỉ xem (Viewer)</option>
                                        <option value="field_inspector">Giám sát hiện trường</option>
                                        <option value="editor">Chỉnh sửa (Editor)</option>
                                        <option value="owner">Chủ dự án (Owner)</option>
                                      </select>
                                      <button
                                        type="submit"
                                        className="h-8 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                      >
                                        <UserPlus className="w-3.5 h-3.5" /> Cấp quyền
                                      </button>
                                    </form>
                                  )}

                                  <div className="space-y-1">
                                    {projectMembers.map((m) => {
                                      const isLockedOwner =
                                        m.user_id === cp.createdBy ||
                                        (m.role === 'owner' && user?.id !== cp.createdBy);
                                      const canEditRow = cp.myRole === 'owner' && !isLockedOwner;
                                      return (
                                        <div
                                          key={m.id}
                                          className="px-2.5 py-1.5 rounded-lg border border-surface-border bg-surface-elevated/60 flex items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-semibold text-ink-primary">{m.full_name}</span>{' '}
                                            <span className="font-mono text-[10.5px] text-ink-muted">({m.email})</span>
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {canEditRow ? (
                                              <>
                                                <select
                                                  value={m.role}
                                                  onChange={async (e) => {
                                                    setCloudError(null);
                                                    try {
                                                      const res = await kuboApi.updateMemberRole(
                                                        cp.id,
                                                        m.user_id,
                                                        e.target.value as ProjectRole
                                                      );
                                                      setProjectMembers(res.data?.members ?? []);
                                                    } catch (err) {
                                                      setCloudError(
                                                        err instanceof Error ? err.message : 'Lỗi đổi quyền.'
                                                      );
                                                    }
                                                  }}
                                                  className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px] font-semibold text-ink-primary cursor-pointer"
                                                >
                                                  <option value="viewer">Chỉ xem</option>
                                                  <option value="field_inspector">Giám sát HT</option>
                                                  <option value="editor">Chỉnh sửa</option>
                                                  <option value="owner">Chủ dự án</option>
                                                </select>
                                                <button
                                                  type="button"
                                                  onClick={async () => {
                                                    setCloudError(null);
                                                    try {
                                                      const res = await kuboApi.removeMember(cp.id, m.user_id);
                                                      setProjectMembers(res.data?.members ?? []);
                                                      void refreshCloudProjects();
                                                    } catch (err) {
                                                      setCloudError(
                                                        err instanceof Error ? err.message : 'Không thể gỡ thành viên.'
                                                      );
                                                    }
                                                  }}
                                                  className="p-1 text-rose-400 hover:bg-rose-500/20 rounded cursor-pointer"
                                                  title="Gỡ khỏi dự án"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              </>
                                            ) : (
                                              <span
                                                title={
                                                  isLockedOwner
                                                    ? 'Quyền Chủ dự án được bảo vệ (không thể hạ quyền hay gỡ)'
                                                    : undefined
                                                }
                                                className={`px-2 py-0.5 rounded border text-[10px] font-bold inline-flex items-center gap-1 ${PROJECT_ROLE_META[m.role].cls}`}
                                              >
                                                {isLockedOwner && <Lock className="w-2.5 h-2.5" />}
                                                <span>{PROJECT_ROLE_META[m.role].label}</span>
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* 2. Revisions Snapshot */}
                                <div className="space-y-1.5 pt-2 border-t border-surface-border/70">
                                  <div className="text-[11px] font-bold text-ink-primary flex items-center gap-1.5">
                                    <History className="w-3.5 h-3.5 text-sky-400" />
                                    <span>Lịch sử Phiên bản ({projectRevisions.length})</span>
                                  </div>
                                  {(cp.myRole === 'owner' || cp.myRole === 'editor') && (
                                    <form
                                      onSubmit={async (e) => {
                                        e.preventDefault();
                                        if (!revisionLabel.trim()) return;
                                        setCloudError(null);
                                        try {
                                          await kuboApi.createRevision(cp.id, revisionLabel.trim());
                                          setRevisionLabel('');
                                          const rRes = await kuboApi.listRevisions(cp.id);
                                          setProjectRevisions(rRes.data?.revisions ?? []);
                                          showToast('Đã chốt phiên bản (snapshot)');
                                        } catch (err) {
                                          setCloudError(
                                            err instanceof Error ? err.message : 'Không thể chốt phiên bản.'
                                          );
                                        }
                                      }}
                                      className="flex items-center gap-1.5"
                                    >
                                      <input
                                        type="text"
                                        value={revisionLabel}
                                        onChange={(e) => setRevisionLabel(e.target.value)}
                                        placeholder="Nhãn chốt phiên bản (VD: PA1-v3 gửi CĐT)"
                                        className="flex-1 h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                                      />
                                      <button
                                        type="submit"
                                        className="h-7 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold cursor-pointer"
                                      >
                                        Chốt bản
                                      </button>
                                    </form>
                                  )}
                                  {projectRevisions.length > 0 && (
                                    <div className="space-y-1">
                                      {projectRevisions.slice(0, 5).map((rev) => (
                                        <div
                                          key={rev.id}
                                          className="px-2.5 py-1 rounded-lg bg-surface-elevated/50 border border-surface-border flex items-center justify-between text-[11px]"
                                        >
                                          <span className="truncate">
                                            <strong className="font-mono text-sky-400">v{rev.version_number}</strong>{' '}
                                            — {rev.label}
                                          </span>
                                          {(cp.myRole === 'owner' || cp.myRole === 'editor') && (
                                            <button
                                              type="button"
                                              onClick={async () => {
                                                await kuboApi.restoreRevision(cp.id, rev.id);
                                                await openCloudProject(cp.id);
                                                setProjectModalMode(null);
                                              }}
                                              className="px-2 py-0.5 rounded bg-surface-panel border border-surface-border hover:border-sky-500 text-[10px] font-semibold cursor-pointer shrink-0"
                                            >
                                              Khôi phục
                                            </button>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                {/* 3. Read-only Client Share Link (Owner only) */}
                                {cp.myRole === 'owner' && (
                                  <div className="space-y-1.5 pt-2 border-t border-surface-border/70">
                                    <div className="text-[11px] font-bold text-ink-primary flex items-center gap-1.5">
                                      <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                                      <span>Link Chia sẻ Chỉ xem cho Chủ đầu tư / TVGS</span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        value={sharePin}
                                        onChange={(e) => setSharePin(e.target.value)}
                                        placeholder="Mã PIN tùy chọn (4–8 số)"
                                        className="w-44 h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                                      />
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          setCloudError(null);
                                          try {
                                            await kuboApi.createShareLink(cp.id, {
                                              pin: sharePin.trim() || undefined,
                                              expiresInDays: 14,
                                            });
                                            setSharePin('');
                                            const sRes = await kuboApi.listShareLinks(cp.id);
                                            setProjectShares(sRes.data?.shareLinks ?? []);
                                            showToast('Đã tạo link chia sẻ chỉ xem (hạn 14 ngày)');
                                          } catch (err) {
                                            setCloudError(
                                              err instanceof Error ? err.message : 'Lỗi tạo link.'
                                            );
                                          }
                                        }}
                                        className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                                      >
                                        + Tạo link
                                      </button>
                                    </div>
                                    {projectShares.map((lnk) => {
                                      const shareUrl = `${window.location.origin}/api/v1/share/${lnk.token}`;
                                      return (
                                        <div
                                          key={lnk.id}
                                          className="px-2.5 py-1 rounded-lg bg-surface-elevated/50 border border-surface-border flex items-center justify-between gap-2 text-[10.5px]"
                                        >
                                          <span className="font-mono text-emerald-400 truncate">
                                            {shareUrl} {lnk.pin_hash ? '(Có PIN)' : ''}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              void navigator.clipboard?.writeText(shareUrl);
                                              showToast('Đã sao chép link chia sẻ');
                                            }}
                                            className="p-1 text-ink-secondary hover:text-ink-primary cursor-pointer shrink-0"
                                            title="Sao chép"
                                          >
                                            <Copy className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Local Saved Projects List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                    Dự án đã lưu trên thiết bị ({savedProjects.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-3 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-brand-500" />
                    Mở file .kubo.json...
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.kubo.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>

                {importError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-500">
                    {importError}
                  </div>
                )}

                {savedProjects.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-surface-border p-8 text-center space-y-2">
                    <FolderOpen className="w-8 h-8 text-ink-muted mx-auto opacity-60" />
                    <div className="text-sm font-semibold text-ink-primary">Chưa có dự án nào được lưu</div>
                    <p className="text-xs text-ink-muted max-w-sm mx-auto">
                      Sau khi vẽ tường hoặc quét 3D, bấm nút <strong>Lưu</strong> (hoặc <code className="font-mono">Ctrl+S</code>) trên thanh công cụ để lưu dự án vào danh sách này.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {savedProjects.map((entry) => {
                      const isCurrent = entry.id === projectId;
                      return (
                        <div
                          key={entry.id}
                          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isCurrent
                              ? 'border-brand-500 bg-brand-500/8'
                              : 'border-surface-border bg-surface-elevated/60 hover:border-brand-500/50'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-ink-primary truncate">
                                {entry.name}
                              </span>
                              {isCurrent && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-500 shrink-0">
                                  Đang mở
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                              <span className="flex items-center gap-1">
                                <Layers className="w-3 h-3 text-brand-500" />
                                {entry.wallCount} tường • {entry.roomCount} phòng ({entry.totalFloorArea} m²)
                              </span>
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatSavedTime(entry.savedAt)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                clearActiveCloudBinding();
                                openSavedProject(entry.id);
                              }}
                              className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Mở
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void downloadJsonFile(entry).catch(() =>
                                  showToast('Không thể xuất bản sao .kubo.json.')
                                );
                              }}
                              title="Tải bản sao .kubo.json"
                              className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-ink-secondary hover:text-ink-primary flex items-center justify-center cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteSavedProject(entry.id)}
                              title="Xóa khỏi danh sách đã lưu"
                              className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel hover:bg-rose-500 hover:border-rose-500 text-ink-secondary hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Project Workspace Templates */}
              <div className="pt-3 border-t border-surface-border space-y-2.5">
                <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/8 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                      <Server className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink-primary">
                        Phòng Máy Chủ Sở Chỉ Huy — BCHH (Gói MS-01)
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Đúng kích thước BV-01..07 (3.35×5.48m), sàn nâng +300, 7 Rack, 2×UPS 20kVA, máng cáp âm sàn & TĐ.PP V4
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        clearActiveCloudBinding();
                        loadBchhServerRoomProject('pa1');
                      }}
                      className="h-8 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      Mở PA1
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearActiveCloudBinding();
                        loadBchhServerRoomProject('pa2');
                      }}
                      className="h-8 px-2.5 rounded-lg border border-amber-500/50 bg-amber-500/15 hover:bg-amber-600 hover:text-white text-amber-400 text-xs font-bold cursor-pointer transition-colors"
                    >
                      Mở PA2
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-brand-500/12 text-brand-500 flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink-primary">
                        Mẫu Tổng mặt bằng Phân khu Kho (K61)
                      </div>
                      <div className="text-[11px] text-ink-muted truncate">
                        8 nhà kho/chỉ huy, tuyến cáp quang, hố ga, camera & cảm biến ELV
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clearActiveCloudBinding();
                      loadSampleCompoundProject();
                    }}
                    className="h-8 px-3 rounded-lg border border-brand-500/40 bg-brand-500/10 hover:bg-brand-600 hover:text-white text-brand-400 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                  >
                    Mở Phân khu
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                      <Home className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink-primary">Mẫu Căn hộ 2PN nội thất</div>
                      <div className="text-[11px] text-ink-muted truncate">
                        Căn hộ 54 m², đầy đủ tường, cửa, nội thất 3D & ghim hiện trường
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clearActiveCloudBinding();
                      loadSampleProject();
                    }}
                    className="h-8 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 hover:text-white text-emerald-500 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                  >
                    Mở mẫu 2PN
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
