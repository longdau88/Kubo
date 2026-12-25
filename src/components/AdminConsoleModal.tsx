import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileImage,
  FolderKanban,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useKuboStore } from '../store/useKuboStore';
import {
  kuboApi,
  type AdminLivePresenceRow,
  type AdminProjectRow,
  type AdminShareLinkRow,
  type AdminStats,
  type AdminStorageProjectRow,
  type AdminUserRow,
  type CloudProjectStatus,
  type OrgAuditLog,
  type OrgSettingsRecord,
  type SystemRole,
} from '../core/api/kuboApiClient';
import type { OrgPricebookEntry } from '../core/schema/kuboSchema';
import {
  AdminLiveAndStorageTab,
  AdminOrgSettingsTab,
  AdminPricebookTab,
  AdminShareLinksTab,
} from './admin/AdminEnterpriseTabs';

type AdminTab =
  | 'overview'
  | 'users'
  | 'projects'
  | 'shares'
  | 'pricebook'
  | 'storage'
  | 'settings'
  | 'audit';

const SYSTEM_ROLE_META: Record<SystemRole, { label: string; cls: string }> = {
  super_admin: { label: 'Super Admin', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/40' },
  org_admin: { label: 'Quản trị công ty', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40' },
  member: { label: 'Thành viên', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/40' },
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Nháp', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/40' },
  survey: { label: 'Khảo sát', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40' },
  design: { label: 'Thiết kế', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/40' },
  approved: { label: 'Đã duyệt', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40' },
  archived: { label: 'Lưu trữ', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/40' },
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.register': 'Tài khoản mới tự đăng ký',
  'project.create': 'Tạo dự án mới',
  'project.update': 'Cập nhật dự án',
  'project.field_inspection': 'Cập nhật hiện trường',
  'project.delete': 'Chuyển dự án vào thùng rác',
  'project.restore': 'Khôi phục dự án',
  'member.upsert': 'Thêm / Cấp quyền thành viên',
  'member.role_change': 'Đổi vai trò thành viên',
  'member.remove': 'Gỡ thành viên khỏi dự án',
  'revision.create': 'Chốt phiên bản (Revision)',
  'revision.restore': 'Khôi phục phiên bản cũ',
  'share.create': 'Tạo link chia sẻ',
  'drawing.create': 'Tải lên bản vẽ dự án',
  'drawing.delete': 'Xóa bản vẽ dự án',
  'progress.create': 'Cập nhật tiến độ thi công',
  'progress.delete': 'Xóa mục tiến độ',
  'admin.revoke_sessions': 'Admin thu hồi phiên đăng nhập',
  'admin.revoke_all_sessions': 'Admin đăng xuất khẩn cấp toàn tổ chức',
  'admin.project_purge': 'Admin xóa vĩnh viễn dự án',
  'admin.project_transfer_owner': 'Admin chuyển quyền Chủ dự án',
  'admin.project_status': 'Admin đổi trạng thái dự án',
  'admin.share_revoke': 'Admin thu hồi link chia sẻ',
  'admin.storage_cleanup': 'Admin dọn dẹp dữ liệu lưu trữ',
  'admin.settings_update': 'Admin cập nhật cấu hình & thương hiệu',
};

function formatDateTime(iso: string): string {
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

export const AdminConsoleModal: React.FC = () => {
  const {
    user,
    adminModalOpen,
    setAdminModalOpen,
    openCloudProject,
    openTrackingModal,
    refreshCloudProjects,
    refreshOrgSettings,
  } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      adminModalOpen: s.adminModalOpen,
      setAdminModalOpen: s.setAdminModalOpen,
      openCloudProject: s.openCloudProject,
      openTrackingModal: s.openTrackingModal,
      refreshCloudProjects: s.refreshCloudProjects,
      refreshOrgSettings: s.refreshOrgSettings,
    }))
  );
  const showToast = useKuboStore((s) => s.showToast);
  const applyOrgPricebook = useKuboStore((s) => s.applyOrgPricebook);

  const isAdmin = user?.systemRole === 'org_admin' || user?.systemRole === 'super_admin';

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [projects, setProjects] = useState<AdminProjectRow[]>([]);
  const [shareLinks, setShareLinks] = useState<AdminShareLinkRow[]>([]);
  const [livePresence, setLivePresence] = useState<AdminLivePresenceRow[]>([]);
  const [storageRows, setStorageRows] = useState<AdminStorageProjectRow[]>([]);
  const [orgSettings, setOrgSettings] = useState<OrgSettingsRecord | null>(null);
  const [auditLogs, setAuditLogs] = useState<OrgAuditLog[]>([]);
  const [pricebook, setPricebook] = useState<OrgPricebookEntry[]>([]);
  const [transferProjectId, setTransferProjectId] = useState<string | null>(null);
  const [transferTargetUserId, setTransferTargetUserId] = useState<string>('');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');
  const [auditActorFilter, setAuditActorFilter] = useState<string>('all');
  const [auditDateFrom, setAuditDateFrom] = useState<string>('');
  const [auditDateTo, setAuditDateTo] = useState<string>('');

  // User create, filter & reset-password state
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'online' | 'locked' | 'admin' | 'member'>('all');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('Kubo@2026');
  const [newUserRole, setNewUserRole] = useState<SystemRole>('member');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  // Project filters & purge confirmation
  const [projectSearch, setProjectSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState<'all' | 'active' | 'trash'>('all');
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);

  // Audit search
  const [auditSearch, setAuditSearch] = useState('');

  // Single-roundtrip high-speed Bootstrap load (1 Gzipped API call instead of 8!)
  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await kuboApi.adminBootstrap();
      const d = res.data;
      if (d) {
        setStats(d.stats);
        setUsers(d.users);
        setProjects(d.projects);
        setShareLinks(d.shareLinks);
        setLivePresence(d.livePresence);
        setStorageRows(d.storage);
        setAuditLogs(d.auditLogs);
        setOrgSettings(d.settings);
        setPricebook(d.pricebook as OrgPricebookEntry[]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu quản trị.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminModalOpen && isAdmin) {
      setNotice(null);
      setConfirmPurgeId(null);
      setResetTargetId(null);
      void loadAll();
    }
  }, [adminModalOpen, isAdmin, loadAll]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userFilter === 'active' && !u.isActive) return false;
      if (userFilter === 'locked' && u.isActive) return false;
      if (userFilter === 'online' && u.activeSessionCount <= 0) return false;
      if (userFilter === 'admin' && u.systemRole === 'member') return false;
      if (userFilter === 'member' && u.systemRole !== 'member') return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.orgName.toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userFilter]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (projectFilter === 'active' && p.deleted_at) return false;
      if (projectFilter === 'trash' && !p.deleted_at) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.client_name ?? '').toLowerCase().includes(q) ||
        (p.owner_email ?? '').toLowerCase().includes(q) ||
        (p.owner_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [projects, projectSearch, projectFilter]);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditActionFilter !== 'all' && !l.action.startsWith(auditActionFilter)) return false;
      if (auditActorFilter !== 'all' && l.actor_id !== auditActorFilter) return false;
      if (auditDateFrom && l.created_at < auditDateFrom) return false;
      if (auditDateTo && l.created_at > `${auditDateTo}T23:59:59.999Z`) return false;
      if (!q) return true;
      const label = (AUDIT_ACTION_LABELS[l.action] ?? l.action).toLowerCase();
      return (
        label.includes(q) ||
        l.action.toLowerCase().includes(q) ||
        (l.actor_name ?? '').toLowerCase().includes(q) ||
        (l.actor_email ?? '').toLowerCase().includes(q) ||
        (l.project_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditActionFilter, auditActorFilter, auditDateFrom, auditDateTo]);

  if (!adminModalOpen || !user || !isAdmin) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await kuboApi.createUser({
        email: newUserEmail.trim(),
        password: newUserPassword,
        fullName: newUserName.trim(),
        systemRole: newUserRole,
      });
      setNotice(`Đã tạo tài khoản ${newUserEmail.trim()}`);
      showToast(`Đã tạo tài khoản ${newUserEmail.trim()}`);
      setNewUserName('');
      setNewUserEmail('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo tài khoản.');
    }
  };

  const handleUpdateUser = async (
    target: AdminUserRow,
    patch: { systemRole?: SystemRole; isActive?: boolean; password?: string },
    successText: string
  ) => {
    setError(null);
    setNotice(null);
    try {
      await kuboApi.updateUser(target.id, patch);
      setNotice(successText);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật tài khoản.');
    }
  };

  const handleRevokeSessions = async (target: AdminUserRow) => {
    setError(null);
    setNotice(null);
    try {
      await kuboApi.adminRevokeUserSessions(target.id);
      setNotice(`Đã thu hồi toàn bộ phiên đăng nhập của ${target.fullName} (${target.email}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể thu hồi phiên đăng nhập.');
    }
  };

  const handleExportUsersCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'STT',
      'Họ và tên',
      'Email',
      'Vai trò',
      'Trạng thái',
      'Tổ chức',
      'Dự án sở hữu',
      'Dự án tham gia',
      'Phiên đăng nhập',
      'Ngày đăng ký',
      'Đăng nhập gần nhất',
    ];
    const rows = filteredUsers.map((u, idx) => [
      idx + 1,
      esc(u.fullName),
      esc(u.email),
      esc(SYSTEM_ROLE_META[u.systemRole].label),
      esc(u.isActive ? 'Đang hoạt động' : 'Đã khóa'),
      esc(u.orgName),
      u.ownedProjectCount,
      u.memberProjectCount,
      u.activeSessionCount,
      esc(formatDateTime(u.createdAt)),
      esc(u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Chưa đăng nhập'),
    ]);
    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kubo-danh-sach-tai-khoan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Đã xuất danh sách ${filteredUsers.length} tài khoản (.CSV)`);
  };

  const handleRestoreProject = async (proj: AdminProjectRow) => {
    setError(null);
    try {
      await kuboApi.restoreProject(proj.id);
      setNotice(`Đã khôi phục dự án "${proj.name}".`);
      await Promise.all([loadAll(), refreshCloudProjects()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể khôi phục dự án.');
    }
  };

  const handleSoftDeleteProject = async (proj: AdminProjectRow) => {
    setError(null);
    try {
      await kuboApi.deleteProject(proj.id);
      setNotice(`Đã chuyển dự án "${proj.name}" vào thùng rác.`);
      await Promise.all([loadAll(), refreshCloudProjects()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa dự án.');
    }
  };

  const handlePurgeProject = async (proj: AdminProjectRow) => {
    setError(null);
    try {
      await kuboApi.adminPurgeProject(proj.id);
      setConfirmPurgeId(null);
      setNotice(`Đã xóa vĩnh viễn dự án "${proj.name}" cùng toàn bộ bản vẽ & tiến độ.`);
      showToast(`Đã xóa vĩnh viễn dự án "${proj.name}"`);
      await Promise.all([loadAll(), refreshCloudProjects()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa vĩnh viễn dự án.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAdminModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-5xl h-[92dvh] sm:h-[88dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <LayoutDashboard className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Bảng Quản trị Hệ thống — Kubo Admin Console
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Quản trị nhân sự, giám sát toàn bộ dự án, khôi phục / xóa vĩnh viễn & nhật ký bảo mật
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              title="Làm mới dữ liệu"
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>
            <button
              type="button"
              onClick={() => setAdminModalOpen(false)}
              className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 border-b border-surface-border bg-surface-elevated/40 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {(
            [
              { id: 'overview', label: 'Tổng quan', icon: <Activity className="w-3.5 h-3.5" /> },
              { id: 'users', label: `Tài khoản (${users.length})`, icon: <Users className="w-3.5 h-3.5" /> },
              { id: 'projects', label: `Dự án (${projects.length})`, icon: <FolderKanban className="w-3.5 h-3.5" /> },
              { id: 'shares', label: `Chia sẻ (${shareLinks.filter((s) => !s.revokedAt).length})`, icon: <Link2 className="w-3.5 h-3.5" /> },
              { id: 'pricebook', label: `Đơn giá (${pricebook.length})`, icon: <Shield className="w-3.5 h-3.5" /> },
              { id: 'storage', label: `Online & Lưu trữ`, icon: <HardDrive className="w-3.5 h-3.5" /> },
              { id: 'settings', label: 'Tổ chức & Thông báo', icon: <Settings className="w-3.5 h-3.5" /> },
              { id: 'audit', label: `Nhật ký (${auditLogs.length})`, icon: <ClipboardList className="w-3.5 h-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`h-8 px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-all cursor-pointer whitespace-nowrap ${
                tab === t.id
                  ? 'bg-amber-600 text-white border-amber-500 shadow-xs'
                  : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/12 text-xs text-rose-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-xs text-emerald-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-5">
              {stats ? (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/60 space-y-1">
                      <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-brand-400" /> Tài khoản Nhân sự
                      </div>
                      <div className="text-2xl font-bold font-mono text-ink-primary">{stats.users.total}</div>
                      <div className="text-[11px] text-ink-muted">
                        <span className="text-emerald-400 font-semibold">{stats.users.active} hoạt động</span> •{' '}
                        <span className="text-rose-400">{stats.users.locked} khóa</span> •{' '}
                        <span>{stats.users.admins} admin</span>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/60 space-y-1">
                      <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
                        <FolderKanban className="w-3.5 h-3.5 text-emerald-400" /> Dự án Tổ chức
                      </div>
                      <div className="text-2xl font-bold font-mono text-ink-primary">{stats.projects.active}</div>
                      <div className="text-[11px] text-ink-muted">
                        Thùng rác: <strong className="text-amber-400">{stats.projects.trashed}</strong> • Tiến độ TB:{' '}
                        <strong className="text-emerald-400">
                          {stats.projects.avgProgress !== null ? `${stats.projects.avgProgress}%` : '—'}
                        </strong>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/60 space-y-1">
                      <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
                        <FileImage className="w-3.5 h-3.5 text-sky-400" /> Hồ sơ Bản vẽ & Tiến độ
                      </div>
                      <div className="text-2xl font-bold font-mono text-ink-primary">{stats.drawings}</div>
                      <div className="text-[11px] text-ink-muted">
                        bản vẽ • <strong className="text-sky-400">{stats.progressUpdates}</strong> lượt báo cáo tiến độ
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/60 space-y-1">
                      <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-amber-400" /> Phiên &amp; Trực tuyến
                      </div>
                      <div className="text-2xl font-bold font-mono text-ink-primary">{stats.activeSessions}</div>
                      <div className="text-[11px] text-ink-muted">
                        <strong className="text-emerald-400">{stats.liveOnlineUsers ?? livePresence.length} đang online</strong> •{' '}
                        <strong className="text-brand-400">{stats.activeShareLinks ?? 0} share links</strong>
                      </div>
                    </div>
                  </div>

                  {/* Status Breakdown with Visual Progress Bar */}
                  <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink-primary">Phân bổ Dự án theo Trạng thái</span>
                      <span className="text-[11px] font-mono text-ink-muted">
                        Dung lượng Payload: {((stats.totalStorageBytes ?? 0) / (1024 * 1024)).toFixed(2)} MB
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {(['draft', 'survey', 'design', 'approved', 'archived'] as const).map((st) => {
                        const count = stats.projects.byStatus[st] ?? 0;
                        const pct = stats.projects.active > 0 ? Math.round((count / stats.projects.active) * 100) : 0;
                        return (
                          <div
                            key={st}
                            className="p-3 rounded-xl border border-surface-border bg-surface-panel flex flex-col gap-1.5"
                          >
                            <span className={`self-start px-2 py-0.5 rounded border text-[10px] font-bold ${STATUS_META[st].cls}`}>
                              {STATUS_META[st].label}
                            </span>
                            <div className="flex items-baseline justify-between">
                              <div className="text-xl font-bold font-mono text-ink-primary">{count}</div>
                              <span className="text-[10px] font-mono text-ink-muted">{pct}%</span>
                            </div>
                            <div className="h-1 rounded-full bg-surface-elevated overflow-hidden">
                              <div className="h-full bg-brand-500 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Recent Logs */}
                  <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/40 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink-primary">Hoạt động gần đây</span>
                      <button
                        type="button"
                        onClick={() => setTab('audit')}
                        className="text-[11px] font-semibold text-amber-400 hover:underline cursor-pointer"
                      >
                        Xem toàn bộ nhật ký →
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {auditLogs.slice(0, 6).map((log) => (
                        <div
                          key={log.id}
                          className="px-3 py-2 rounded-xl border border-surface-border bg-surface-panel/80 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-ink-primary">
                              {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                            </span>
                            {log.project_name && (
                              <span className="text-brand-400 font-medium"> • {log.project_name}</span>
                            )}
                            <div className="text-[10.5px] text-ink-muted truncate">
                              {log.actor_name || log.actor_email || log.actor_id}
                            </div>
                          </div>
                          <span className="text-[10.5px] font-mono text-ink-muted shrink-0">
                            {formatDateTime(log.created_at)}
                          </span>
                        </div>
                      ))}
                      {auditLogs.length === 0 && (
                        <div className="text-xs text-ink-muted py-3 text-center">Chưa có nhật ký hoạt động.</div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-12 text-center text-xs text-ink-muted">Đang tải thống kê...</div>
              )}
            </div>
          )}

          {/* TAB 2: USERS GOVERNANCE */}
          {tab === 'users' && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateUser}
                className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/50 space-y-3"
              >
                <div className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-emerald-400" />
                  <span>Cấp tài khoản Nhân sự mới</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    value={newUserName}
                    onChange={(e) => setNewUserName(e.target.value)}
                    placeholder="Họ tên (VD: KS. Minh)"
                    className="h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs text-ink-primary"
                  />
                  <input
                    type="email"
                    required
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    placeholder="Email (VD: minh@kubo.vn)"
                    className="h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                  />
                  <input
                    type="text"
                    required
                    minLength={8}
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder="Mật khẩu ban đầu (>=8 ký tự)"
                    className="h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                  />
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as SystemRole)}
                    className="h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs font-semibold text-ink-primary cursor-pointer"
                  >
                    <option value="member">Thành viên (Phân quyền dự án)</option>
                    <option value="org_admin">Quản trị công ty (Admin)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Tạo tài khoản
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Tìm tài khoản đã đăng ký theo tên, email..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportUsersCsv}
                  className="h-9 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất CSV ({filteredUsers.length})</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    try {
                      const res = await kuboApi.adminRevokeAllOrgSessions();
                      setNotice(`Đã đăng xuất khẩn cấp ${res.data?.revokedCount ?? 0} phiên làm việc khác trong tổ chức.`);
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Không thể thu hồi phiên.');
                    }
                  }}
                  title="Đăng xuất khẩn cấp toàn bộ thiết bị khác trong tổ chức (giữ nguyên phiên của bạn)"
                  className="h-9 px-3 rounded-xl border border-rose-500/40 bg-rose-500/12 hover:bg-rose-600 text-rose-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất toàn công ty</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `Tất cả (${users.length})` },
                    { id: 'active', label: `Hoạt động (${users.filter((u) => u.isActive).length})` },
                    { id: 'online', label: `Đang đăng nhập (${users.filter((u) => u.activeSessionCount > 0).length})` },
                    { id: 'locked', label: `Đã khóa (${users.filter((u) => !u.isActive).length})` },
                    { id: 'admin', label: `Admin (${users.filter((u) => u.systemRole !== 'member').length})` },
                    { id: 'member', label: `Thành viên (${users.filter((u) => u.systemRole === 'member').length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      userFilter === f.id
                        ? 'bg-brand-600 text-white border-brand-500'
                        : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredUsers.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-surface-border text-center text-xs text-ink-muted">
                  Không có tài khoản nào khớp bộ lọc.
                </div>
              ) : (
              <div className="space-y-2">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === user.id;
                  const isResetting = resetTargetId === u.id;
                  return (
                    <div
                      key={u.id}
                      className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/45 space-y-2.5"
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-xs font-bold ${
                                u.isActive ? 'text-ink-primary' : 'line-through text-ink-muted'
                              }`}
                            >
                              {u.fullName}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${SYSTEM_ROLE_META[u.systemRole].cls}`}
                            >
                              {SYSTEM_ROLE_META[u.systemRole].label}
                            </span>
                            {u.activeSessionCount > 0 && u.isActive && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-[10px] font-bold">
                                Online ({u.activeSessionCount} phiên)
                              </span>
                            )}
                            {!u.isActive && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 text-[10px] font-bold">
                                Đã khóa
                              </span>
                            )}
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-400 text-[10px] font-bold">
                                Bạn
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-ink-muted mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            <span>{u.email}</span>
                            <span>•</span>
                            <span>Đăng ký: {formatDateTime(u.createdAt)}</span>
                            <span>•</span>
                            <span>
                              Đăng nhập gần nhất: {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Chưa đăng nhập'}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-ink-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span>Sở hữu: <strong className="text-ink-secondary">{u.ownedProjectCount}</strong> dự án</span>
                            <span>Tham gia: <strong className="text-ink-secondary">{u.memberProjectCount}</strong> dự án</span>
                            {u.orgName && <span>Tổ chức: <strong className="text-ink-secondary">{u.orgName}</strong></span>}
                          </div>
                        </div>

                        {!isSelf && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <select
                              value={u.systemRole}
                              onChange={(e) =>
                                void handleUpdateUser(
                                  u,
                                  { systemRole: e.target.value as SystemRole },
                                  `Đã đổi vai trò hệ thống cho ${u.fullName}`
                                )
                              }
                              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-semibold text-ink-primary cursor-pointer"
                            >
                              <option value="member">Thành viên</option>
                              <option value="org_admin">Quản trị công ty</option>
                            </select>

                            <button
                              type="button"
                              onClick={() => {
                                if (isResetting) {
                                  setResetTargetId(null);
                                } else {
                                  setResetTargetId(u.id);
                                  setResetPasswordValue('Kubo@2026');
                                }
                              }}
                              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-sky-500 text-[11px] font-semibold text-sky-400 flex items-center gap-1 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>Đặt lại MK</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleRevokeSessions(u)}
                              title="Đăng xuất tài khoản này khỏi tất cả thiết bị"
                              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-amber-500 text-[11px] font-semibold text-amber-400 flex items-center gap-1 cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Thu hồi phiên</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateUser(
                                  u,
                                  { isActive: !u.isActive },
                                  u.isActive
                                    ? `Đã khóa tài khoản ${u.fullName}`
                                    : `Đã mở khóa tài khoản ${u.fullName}`
                                )
                              }
                              className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                                u.isActive
                                  ? 'bg-rose-500/15 text-rose-400 hover:bg-rose-600 hover:text-white'
                                  : 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-600 hover:text-white'
                              }`}
                            >
                              {u.isActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                              <span>{u.isActive ? 'Khóa' : 'Mở khóa'}</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {isResetting && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (resetPasswordValue.length < 8) {
                              setError('Mật khẩu đặt lại phải tối thiểu 8 ký tự.');
                              return;
                            }
                            await handleUpdateUser(
                              u,
                              { password: resetPasswordValue },
                              `Đã đặt lại mật khẩu mới cho ${u.fullName} và thu hồi phiên cũ.`
                            );
                            setResetTargetId(null);
                            setResetPasswordValue('');
                          }}
                          className="pt-2 border-t border-surface-border flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            required
                            minLength={8}
                            value={resetPasswordValue}
                            onChange={(e) => setResetPasswordValue(e.target.value)}
                            placeholder="Nhập mật khẩu mới (>=8 ký tự)"
                            className="flex-1 min-w-[200px] h-8 px-2.5 rounded-lg border border-sky-500/50 bg-surface-panel text-xs font-mono text-ink-primary"
                          />
                          <button
                            type="submit"
                            className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Lưu mật khẩu mới
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetTargetId(null)}
                            className="h-8 px-2.5 rounded-lg border border-surface-border text-xs text-ink-secondary cursor-pointer"
                          >
                            Hủy
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          )}

          {/* TAB 3: PROJECTS GOVERNANCE */}
          {tab === 'projects' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={projectSearch}
                    onChange={(e) => setProjectSearch(e.target.value)}
                    placeholder="Tìm dự án theo tên, chủ đầu tư, người tạo..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  />
                </div>
                <div className="flex items-center gap-1 bg-surface-elevated p-1 rounded-xl border border-surface-border">
                  {(
                    [
                      { id: 'all', label: 'Tất cả' },
                      { id: 'active', label: 'Đang hoạt động' },
                      { id: 'trash', label: 'Thùng rác' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setProjectFilter(f.id)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        projectFilter === f.id
                          ? 'bg-brand-600 text-white'
                          : 'text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredProjects.length === 0 ? (
                <div className="p-10 rounded-2xl border border-dashed border-surface-border text-center text-xs text-ink-muted">
                  Không có dự án nào khớp bộ lọc.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredProjects.map((p) => {
                    const isTrashed = Boolean(p.deleted_at);
                    const stMeta = STATUS_META[p.status] ?? STATUS_META.draft;
                    return (
                      <div
                        key={p.id}
                        className={`p-3.5 rounded-xl border space-y-2.5 ${
                          isTrashed
                            ? 'border-rose-500/35 bg-rose-500/6'
                            : 'border-surface-border bg-surface-elevated/45'
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-ink-primary truncate">{p.name}</span>
                              {!isTrashed && (
                                <select
                                  value={p.status}
                                  onChange={async (e) => {
                                    const nextStatus = e.target.value as CloudProjectStatus;
                                    try {
                                      await kuboApi.adminUpdateProjectStatus(p.id, nextStatus);
                                      setNotice(`Đã chuyển trạng thái "${p.name}" → ${STATUS_META[nextStatus]?.label ?? nextStatus}`);
                                      await loadAll();
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'Không thể đổi trạng thái.');
                                    }
                                  }}
                                  title="Đổi trạng thái dự án nhanh"
                                  className={`h-6 px-1.5 rounded border text-[10px] font-bold bg-surface-panel cursor-pointer ${stMeta.cls}`}
                                >
                                  {(['draft', 'survey', 'design', 'approved', 'archived'] as const).map((st) => (
                                    <option key={st} value={st} className="bg-surface-panel text-ink-primary">
                                      {STATUS_META[st].label}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {isTrashed && (
                                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${stMeta.cls}`}>
                                  {stMeta.label}
                                </span>
                              )}
                              {p.approval_status && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    p.approval_status === 'approved'
                                      ? 'bg-emerald-500/20 text-emerald-400'
                                      : 'bg-amber-500/20 text-amber-400'
                                  }`}
                                >
                                  {p.approval_status === 'approved' ? 'CĐT Đã duyệt' : 'CĐT Yêu cầu sửa'}
                                </span>
                              )}
                              {(p.open_comment_count ?? 0) > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-400 text-[10px] font-bold">
                                  {p.open_comment_count} góp ý
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-[10px] text-ink-muted">
                                v{p.version}
                              </span>
                              {isTrashed && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[10px] font-bold">
                                  Trong thùng rác
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                              <span>Chủ tạo: <strong className="text-ink-secondary">{p.owner_name || p.owner_email || '—'}</strong></span>
                              <span>{p.member_count} thành viên</span>
                              <span>{p.drawing_count} bản vẽ</span>
                              <span>{p.progress_count} báo cáo tiến độ</span>
                              <span>Cập nhật: {formatDateTime(p.updated_at)}</span>
                            </div>
                            {p.progress_percent !== null && (
                              <div className="flex items-center gap-2 max-w-xs pt-0.5">
                                <div className="flex-1 h-1.5 rounded-full bg-surface-panel overflow-hidden border border-surface-border">
                                  <div
                                    className="h-full bg-emerald-500 rounded-full"
                                    style={{ width: `${Math.min(100, Math.max(0, p.progress_percent))}%` }}
                                  />
                                </div>
                                <span className="text-[10.5px] font-mono font-bold text-emerald-400">
                                  {p.progress_percent}%
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {!isTrashed ? (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await openCloudProject(p.id);
                                      setAdminModalOpen(false);
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'Không thể mở dự án.');
                                    }
                                  }}
                                  className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Mở Studio
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdminModalOpen(false);
                                    openTrackingModal({
                                      projectId: p.id,
                                      projectName: p.name,
                                      myRole: 'owner',
                                      initialTab: 'progress',
                                    });
                                  }}
                                  className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold cursor-pointer"
                                >
                                  Bản vẽ & Tiến độ
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTransferProjectId(transferProjectId === p.id ? null : p.id);
                                    setTransferTargetUserId(
                                      users.find((u) => u.isActive && u.id !== p.created_by)?.id ?? ''
                                    );
                                  }}
                                  title="Chuyển quyền Chủ dự án (Owner) cho nhân sự khác"
                                  className="h-8 px-2.5 rounded-lg border border-amber-500/40 bg-amber-500/12 text-amber-400 hover:bg-amber-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Chuyển Owner</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSoftDeleteProject(p)}
                                  title="Chuyển vào thùng rác"
                                  className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:bg-rose-600 hover:text-white hover:border-rose-500 text-xs font-semibold text-ink-secondary flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Thùng rác</span>
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleRestoreProject(p)}
                                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" /> Khôi phục
                                </button>
                                {confirmPurgeId === p.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handlePurgeProject(p)}
                                      className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                                    >
                                      Xác nhận xóa vĩnh viễn
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmPurgeId(null)}
                                      className="h-8 px-2 rounded-lg border border-surface-border text-xs text-ink-secondary cursor-pointer"
                                    >
                                      Hủy
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmPurgeId(p.id)}
                                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Xóa vĩnh viễn
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {transferProjectId === p.id && !isTrashed && (
                          <div className="pt-2 border-t border-surface-border flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-amber-400">Chuyển Chủ dự án sang:</span>
                            <select
                              value={transferTargetUserId}
                              onChange={(e) => setTransferTargetUserId(e.target.value)}
                              className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border flex-1 min-w-[200px]"
                            >
                              {users
                                .filter((u) => u.isActive && u.id !== p.created_by)
                                .map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.fullName} ({u.email})
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              disabled={!transferTargetUserId}
                              onClick={async () => {
                                if (!transferTargetUserId) return;
                                try {
                                  await kuboApi.adminTransferProjectOwner(p.id, transferTargetUserId);
                                  setTransferProjectId(null);
                                  setNotice(`Đã chuyển quyền Chủ dự án "${p.name}".`);
                                  await Promise.all([loadAll(), refreshCloudProjects()]);
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Không thể chuyển quyền.');
                                }
                              }}
                              className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold cursor-pointer"
                            >
                              Xác nhận chuyển
                            </button>
                            <button
                              type="button"
                              onClick={() => setTransferProjectId(null)}
                              className="h-8 px-2.5 rounded-lg border border-surface-border text-ink-secondary cursor-pointer"
                            >
                              Hủy
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: SHARE LINKS & CLIENT PORTAL */}
          {tab === 'shares' && (
            <AdminShareLinksTab
              shareLinks={shareLinks}
              onRevoke={async (linkId) => {
                setError(null);
                try {
                  await kuboApi.adminRevokeShareLink(linkId);
                  setNotice('Đã thu hồi link chia sẻ thành công.');
                  await loadAll();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Không thể thu hồi link.');
                }
              }}
              onCopySuccess={(msg) => showToast(msg)}
            />
          )}

          {/* TAB 5: ORG PRICEBOOK */}
          {tab === 'pricebook' && (
            <AdminPricebookTab
              pricebook={pricebook}
              onUpsert={async (item) => {
                setError(null);
                try {
                  await kuboApi.upsertPricebookItem(item);
                  setNotice(`Đã lưu đơn giá ${item.code}.`);
                  await loadAll();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Không thể lưu đơn giá.');
                }
              }}
              onBulkImport={async (items) => {
                setError(null);
                try {
                  const res = await kuboApi.bulkImportPricebook(items);
                  setNotice(`Đã nhập hàng loạt ${res.data?.importedCount ?? items.length} mục đơn giá từ CSV.`);
                  await loadAll();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Không thể nhập CSV đơn giá.');
                }
              }}
              onDelete={async (id) => {
                await kuboApi.deletePricebookItem(id);
                await loadAll();
              }}
              onSyncToProject={(items) => {
                const count = applyOrgPricebook(items);
                setNotice(`Đã đồng bộ ${count} đơn giá vào dự án đang mở.`);
              }}
            />
          )}

          {/* TAB 6: LIVE PRESENCE & STORAGE CLEANUP */}
          {tab === 'storage' && (
            <AdminLiveAndStorageTab
              livePresence={livePresence}
              storage={storageRows}
              onCleanup={async (opts) => {
                setError(null);
                try {
                  const res = await kuboApi.adminCleanupStorage(opts);
                  setNotice(
                    `Đã dọn dẹp xong: xóa vĩnh viễn ${res.data?.purgedProjects ?? 0} dự án thùng rác & cắt gọn ${res.data?.trimmedRevisions ?? 0} revision cũ.`
                  );
                  await Promise.all([loadAll(), refreshCloudProjects()]);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Lỗi khi dọn dẹp dữ liệu.');
                }
              }}
            />
          )}

          {/* TAB 7: ORG BRANDING, SECURITY POLICIES & SYSTEM BROADCAST */}
          {tab === 'settings' && (
            <AdminOrgSettingsTab
              key={orgSettings?.updatedAt ?? 'init'}
              settings={orgSettings}
              onSave={async (patch) => {
                setError(null);
                try {
                  await kuboApi.adminUpdateSettings(patch);
                  setNotice('Đã lưu Hồ sơ Thương hiệu, Chính sách Bảo mật & Thông báo hệ thống.');
                  showToast('Đã cập nhật cấu hình Tổ chức!');
                  await Promise.all([loadAll(), refreshOrgSettings()]);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Không thể lưu cấu hình tổ chức.');
                }
              }}
            />
          )}

          {/* TAB 8: AUDIT LOGS (WITH ACTION/ACTOR/DATE FILTERS & CSV EXPORT) */}
          {tab === 'audit' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Tìm hành động, nhân sự, dự án..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  />
                </div>
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-xs"
                >
                  <option value="all">Mọi nhóm hành động</option>
                  <option value="auth.">Đăng nhập / Đăng ký</option>
                  <option value="project.">Dự án</option>
                  <option value="member.">Thành viên</option>
                  <option value="share.">Link chia sẻ</option>
                  <option value="admin.">Quản trị Admin</option>
                </select>
                <select
                  value={auditActorFilter}
                  onChange={(e) => setAuditActorFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-xs max-w-[160px]"
                >
                  <option value="all">Mọi nhân sự</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={auditDateFrom}
                  onChange={(e) => setAuditDateFrom(e.target.value)}
                  title="Từ ngày"
                  className="h-9 px-2 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono"
                />
                <input
                  type="date"
                  value={auditDateTo}
                  onChange={(e) => setAuditDateTo(e.target.value)}
                  title="Đến ngày"
                  className="h-9 px-2 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                    const csv =
                      '\uFEFF' +
                      [
                        'Thời gian,Hành động,Mã,Người thực hiện,Email,Dự án,Chi tiết',
                        ...filteredLogs.map((l) =>
                          [
                            esc(formatDateTime(l.created_at)),
                            esc(AUDIT_ACTION_LABELS[l.action] ?? l.action),
                            esc(l.action),
                            esc(l.actor_name ?? ''),
                            esc(l.actor_email ?? ''),
                            esc(l.project_name ?? ''),
                            esc(l.diff_meta ? JSON.stringify(l.diff_meta) : ''),
                          ].join(',')
                        ),
                      ].join('\n');
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `kubo-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    showToast(`Đã xuất ${filteredLogs.length} dòng Nhật ký Audit (.CSV).`);
                  }}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất CSV</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl border border-surface-border bg-surface-elevated/45 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-ink-primary">
                          {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-[10px] text-ink-muted">
                          {log.action}
                        </span>
                        {log.project_name && (
                          <span className="text-brand-400 font-semibold">• {log.project_name}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Thực hiện bởi:{' '}
                        <strong className="text-ink-secondary">
                          {log.actor_name || log.actor_email || log.actor_id}
                        </strong>
                        {log.diff_meta && Object.keys(log.diff_meta).length > 0 && (
                          <span className="ml-2 font-mono text-[10px] text-ink-muted">
                            {JSON.stringify(log.diff_meta)}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="text-[10.5px] font-mono text-ink-muted shrink-0">
                      {formatDateTime(log.created_at)}
                    </span>
                  </div>
                ))}
                {filteredLogs.length === 0 && (
                  <div className="p-8 rounded-2xl border border-dashed border-surface-border text-center text-xs text-ink-muted">
                    Không có bản ghi nhật ký phù hợp.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
