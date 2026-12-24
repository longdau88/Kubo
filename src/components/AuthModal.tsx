import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Shield,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useKuboStore } from '../store/useKuboStore';
import { kuboApi, type CloudUser, type SystemRole } from '../core/api/kuboApiClient';

const SYSTEM_ROLE_LABELS: Record<SystemRole, { label: string; cls: string }> = {
  super_admin: { label: 'Super Admin', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/40' },
  org_admin: { label: 'Quản trị công ty', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40' },
  member: { label: 'Thành viên', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/40' },
};

export const AuthModal: React.FC = () => {
  const {
    user,
    authModalOpen,
    setAuthModalOpen,
    setAdminModalOpen,
    login,
    register,
    logout,
    clearSessionAfterPasswordChange,
  } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      authModalOpen: s.authModalOpen,
      setAuthModalOpen: s.setAuthModalOpen,
      setAdminModalOpen: s.setAdminModalOpen,
      login: s.login,
      register: s.register,
      logout: s.logout,
      clearSessionAfterPasswordChange: s.clearSessionAfterPasswordChange,
    }))
  );
  const showToast = useKuboStore((s) => s.showToast);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('admin@kubo.vn');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Logged-in account tabs
  const [accountTab, setAccountTab] = useState<'profile' | 'password' | 'users'>('profile');

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Admin Org Users quick tab
  const [orgUsers, setOrgUsers] = useState<CloudUser[]>([]);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('Kubo@2026');
  const [newUserRole, setNewUserRole] = useState<SystemRole>('member');

  const isAdmin = user?.systemRole === 'org_admin' || user?.systemRole === 'super_admin';

  const loadOrgUsers = async () => {
    try {
      const res = await kuboApi.listUsers();
      setOrgUsers(res.data?.users ?? []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (authModalOpen && user && isAdmin) {
      void loadOrgUsers();
    }
    if (!authModalOpen) {
      setError(null);
      setSuccessMsg(null);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  }, [authModalOpen, user, isAdmin]);

  if (!authModalOpen) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(email, password, fullName);
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xác thực thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (newPassword.length < 8) {
      setError('Mật khẩu mới phải có ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }
    if (currentPassword === newPassword) {
      setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
      return;
    }

    setSubmitting(true);
    try {
      const targetEmail = user?.email ?? '';
      await kuboApi.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      clearSessionAfterPasswordChange();
      setEmail(targetEmail);
      setPassword('');
      setMode('login');
      setSuccessMsg('Đổi mật khẩu thành công! Tất cả phiên cũ đã được đăng xuất, vui lòng đăng nhập lại bằng mật khẩu mới.');
      showToast('Đổi mật khẩu thành công. Vui lòng đăng nhập lại.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đổi mật khẩu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateOrgUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      await kuboApi.createUser({
        email: newUserEmail,
        password: newUserPassword,
        fullName: newUserName,
        systemRole: newUserRole,
      });
      setSuccessMsg(`Đã tạo tài khoản ${newUserEmail}`);
      setNewUserEmail('');
      setNewUserName('');
      await loadOrgUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo tài khoản.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleUserActive = async (target: CloudUser) => {
    setError(null);
    try {
      await kuboApi.updateUser(target.id, { isActive: !target.isActive });
      await loadOrgUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái tài khoản.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAuthModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[92dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-surface-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-600/15 border border-brand-500/35 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5 text-brand-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                {user ? 'Tài khoản Kubo Cloud & Bảo mật' : 'Đăng nhập Kubo Cloud'}
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                {user
                  ? `${user.fullName} • ${user.email}`
                  : 'Đồng bộ dự án, theo dõi tiến độ & phân quyền Xem / Sửa / Giám sát'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/12 text-xs text-rose-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-xs text-emerald-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {!user ? (
            <>
              <div className="grid grid-cols-2 gap-1.5 bg-surface-elevated p-1 rounded-xl border border-surface-border">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    mode === 'login' ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" /> Đăng nhập
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    mode === 'register' ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Đăng ký mới
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-3">
                {mode === 'register' && (
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-ink-secondary">Họ và tên *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="VD: Nguyễn Văn A (Kỹ sư MEP)"
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary focus:outline-none focus:border-brand-500"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-ink-secondary">Email *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@kubo.vn"
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-ink-secondary">Mật khẩu *</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu..."
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-10 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                  <span>
                    {submitting
                      ? 'Đang xử lý...'
                      : mode === 'login'
                        ? 'Đăng nhập vào Kubo Cloud'
                        : 'Tạo tài khoản mới'}
                  </span>
                </button>
              </form>

              {mode === 'login' && (
                <div className="rounded-xl border border-surface-border bg-surface-elevated/60 p-3 text-[11px] text-ink-muted space-y-1">
                  <div className="font-semibold text-ink-secondary">Tài khoản quản trị mặc định (Dev):</div>
                  <div className="font-mono">
                    Email: <strong className="text-ink-primary">admin@kubo.vn</strong> • Mật khẩu:{' '}
                    <strong className="text-ink-primary">KuboAdmin@2026</strong>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {/* Logged-in Profile Card */}
              <div className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/60 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-ink-primary truncate">{user.fullName}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${SYSTEM_ROLE_LABELS[user.systemRole].cls}`}
                    >
                      {SYSTEM_ROLE_LABELS[user.systemRole].label}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-ink-muted mt-0.5">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="h-8 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" /> Đăng xuất
                </button>
              </div>

              {/* Account Sub-tabs */}
              <div className={`grid ${isAdmin ? 'grid-cols-3' : 'grid-cols-2'} gap-1 bg-surface-elevated p-1 rounded-xl border border-surface-border`}>
                <button
                  type="button"
                  onClick={() => {
                    setAccountTab('profile');
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    accountTab === 'profile' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Tổng quan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountTab('password');
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    accountTab === 'password' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Đổi mật khẩu</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountTab('users');
                      setError(null);
                      setSuccessMsg(null);
                      void loadOrgUsers();
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      accountTab === 'users' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Nhân sự ({orgUsers.length})</span>
                  </button>
                )}
              </div>

              {accountTab === 'profile' && (
                <div className="space-y-3">
                  {isAdmin && (
                    <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                          <LayoutDashboard className="w-4 h-4 text-amber-400" />
                          <span>Bảng Quản trị Hệ thống (Admin Console)</span>
                        </div>
                        <p className="text-[11px] text-ink-muted">
                          Xem thống kê công ty, quản lý toàn bộ dự án & thùng rác, đặt lại mật khẩu, thu hồi phiên đăng nhập và kiểm tra nhật ký Audit Logs.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthModalOpen(false);
                          setAdminModalOpen(true);
                        }}
                        className="h-9 px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                      >
                        <LayoutDashboard className="w-3.5 h-3.5" />
                        <span>Mở Admin Console</span>
                      </button>
                    </div>
                  )}

                  <div className="p-3 rounded-xl border border-surface-border bg-surface-elevated/40 text-xs text-ink-muted flex items-start gap-2">
                    <Shield className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <span>
                      Quyền <strong>Chủ dự án / Chỉnh sửa / Giám sát hiện trường / Chỉ xem</strong> được phân riêng cho từng dự án trong mục{' '}
                      <strong className="text-ink-primary">Mở dự án → Dự án Cloud</strong>. Mọi thành viên trong dự án đều có thể xem bản vẽ & tiến độ thi công mới nhất.
                    </span>
                  </div>
                </div>
              )}

              {accountTab === 'password' && (
                <form onSubmit={handleChangePassword} className="space-y-3">
                  <div className="p-3 rounded-xl border border-sky-500/35 bg-sky-500/8 text-[11px] text-sky-300">
                    Sau khi đổi mật khẩu, hệ thống sẽ tự động thu hồi toàn bộ phiên đăng nhập trên các thiết bị khác để bảo vệ tài khoản của bạn.
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-ink-secondary">Mật khẩu hiện tại *</label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Nhập mật khẩu hiện tại..."
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary focus:outline-none focus:border-brand-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-ink-secondary">Mật khẩu mới (tối thiểu 8 ký tự) *</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nhập mật khẩu mới..."
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary focus:outline-none focus:border-brand-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-ink-secondary">Xác nhận mật khẩu mới *</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Nhập lại mật khẩu mới..."
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary focus:outline-none focus:border-brand-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-10 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{submitting ? 'Đang cập nhật...' : 'Cập nhật mật khẩu mới'}</span>
                  </button>
                </form>
              )}

              {/* Quick Admin User Management */}
              {accountTab === 'users' && isAdmin && (
                <div className="space-y-3">
                  <form
                    onSubmit={handleCreateOrgUser}
                    className="p-3 rounded-xl border border-surface-border bg-surface-elevated/50 space-y-2"
                  >
                    <div className="text-[11px] font-semibold text-ink-secondary">
                      Cấp nhanh tài khoản mới (để phân quyền vào các dự án)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                        placeholder="Họ tên (VD: Kỹ sư Tuấn)"
                        className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
                      />
                      <input
                        type="email"
                        required
                        value={newUserEmail}
                        onChange={(e) => setNewUserEmail(e.target.value)}
                        placeholder="Email (VD: tuan@kubo.vn)"
                        className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                      />
                      <input
                        type="text"
                        required
                        minLength={8}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        placeholder="Mật khẩu ban đầu (>=8 ký tự)"
                        className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                      />
                      <select
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value as SystemRole)}
                        className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-semibold text-ink-primary cursor-pointer"
                      >
                        <option value="member">Thành viên (Phân quyền theo từng dự án)</option>
                        <option value="org_admin">Quản trị công ty (Toàn quyền)</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Tạo tài khoản nhân sự
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthModalOpen(false);
                          setAdminModalOpen(true);
                        }}
                        className="text-[11px] font-semibold text-amber-400 hover:underline cursor-pointer"
                      >
                        Mở Quản trị nâng cao →
                      </button>
                    </div>
                  </form>

                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {orgUsers.map((u) => (
                      <div
                        key={u.id}
                        className="px-3 py-2 rounded-xl border border-surface-border bg-surface-elevated/40 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-semibold truncate ${
                                u.isActive ? 'text-ink-primary' : 'line-through text-ink-muted'
                              }`}
                            >
                              {u.fullName}
                            </span>
                            <span
                              className={`px-1.5 py-0.2 rounded border text-[9.5px] font-semibold ${SYSTEM_ROLE_LABELS[u.systemRole].cls}`}
                            >
                              {SYSTEM_ROLE_LABELS[u.systemRole].label}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-ink-muted truncate">{u.email}</div>
                        </div>
                        {u.id !== user.id && (
                          <button
                            type="button"
                            onClick={() => void handleToggleUserActive(u)}
                            title={u.isActive ? 'Khóa tài khoản này' : 'Mở khóa tài khoản này'}
                            className={`h-7 px-2 rounded-lg text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                              u.isActive
                                ? 'bg-rose-500/12 text-rose-400 hover:bg-rose-600 hover:text-white'
                                : 'bg-emerald-500/12 text-emerald-400 hover:bg-emerald-600 hover:text-white'
                            }`}
                          >
                            {u.isActive ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                            <span>{u.isActive ? 'Khóa' : 'Mở'}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
