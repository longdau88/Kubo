export type AuditTone = 'emerald' | 'sky' | 'amber' | 'rose' | 'violet' | 'slate';

export interface AuditActionDisplay {
  label: string;
  category: string;
  tone: AuditTone;
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Chủ dự án',
  editor: 'Chỉnh sửa',
  field_inspector: 'Giám sát hiện trường',
  viewer: 'Chỉ xem',
  super_admin: 'Super Admin',
  org_admin: 'Quản trị công ty',
  member: 'Thành viên',
};

const VISIBILITY_LABELS: Record<string, string> = {
  private: 'Riêng tư',
  public_org: 'Mọi người xem',
};

const STATUS_LABELS: Record<string, string> = {
  draft: 'Nháp',
  survey: 'Khảo sát',
  design: 'Thiết kế',
  approved: 'Đã duyệt',
  archived: 'Lưu trữ',
};

export const AUDIT_ACTION_META: Record<string, AuditActionDisplay> = {
  'auth.register': { label: 'Tài khoản mới tự đăng ký', category: 'Tài khoản', tone: 'emerald' },
  'auth.login': { label: 'Đăng nhập hệ thống', category: 'Tài khoản', tone: 'sky' },
  'project.create': { label: 'Tạo dự án mới', category: 'Dự án', tone: 'emerald' },
  'project.update': { label: 'Cập nhật dự án', category: 'Dự án', tone: 'sky' },
  'project.visibility_change': { label: 'Đổi chế độ xem dự án', category: 'Quyền xem', tone: 'sky' },
  'project.field_inspection': { label: 'Cập nhật hiện trường', category: 'Hiện trường', tone: 'sky' },
  'project.delete': { label: 'Chuyển dự án vào thùng rác', category: 'Dự án', tone: 'amber' },
  'project.restore': { label: 'Khôi phục dự án', category: 'Dự án', tone: 'emerald' },
  'member.upsert': { label: 'Cấp quyền thành viên', category: 'Phân quyền', tone: 'emerald' },
  'member.role_change': { label: 'Đổi vai trò thành viên', category: 'Phân quyền', tone: 'amber' },
  'member.remove': { label: 'Gỡ thành viên khỏi dự án', category: 'Phân quyền', tone: 'rose' },
  'revision.create': { label: 'Chốt phiên bản (Snapshot)', category: 'Phiên bản', tone: 'violet' },
  'revision.restore': { label: 'Khôi phục phiên bản cũ', category: 'Phiên bản', tone: 'amber' },
  'share.create': { label: 'Tạo link chia sẻ', category: 'Chia sẻ', tone: 'sky' },
  'share.revoke': { label: 'Thu hồi link chia sẻ', category: 'Chia sẻ', tone: 'rose' },
  'drawing.create': { label: 'Tải lên bản vẽ dự án', category: 'Bản vẽ', tone: 'emerald' },
  'drawing.delete': { label: 'Xóa bản vẽ dự án', category: 'Bản vẽ', tone: 'rose' },
  'progress.create': { label: 'Cập nhật tiến độ thi công', category: 'Tiến độ', tone: 'emerald' },
  'progress.delete': { label: 'Xóa mục tiến độ', category: 'Tiến độ', tone: 'rose' },
  'admin.revoke_sessions': { label: 'Thu hồi phiên đăng nhập', category: 'Bảo mật', tone: 'amber' },
  'admin.revoke_all_sessions': { label: 'Đăng xuất khẩn cấp toàn tổ chức', category: 'Bảo mật', tone: 'rose' },
  'admin.project_purge': { label: 'Xóa vĩnh viễn dự án', category: 'Quản trị', tone: 'rose' },
  'admin.project_transfer_owner': { label: 'Chuyển quyền Chủ dự án', category: 'Quản trị', tone: 'amber' },
  'admin.project_status': { label: 'Đổi trạng thái dự án', category: 'Quản trị', tone: 'sky' },
  'admin.share_revoke': { label: 'Admin thu hồi link chia sẻ', category: 'Bảo mật', tone: 'rose' },
  'admin.storage_cleanup': { label: 'Dọn dẹp dữ liệu lưu trữ', category: 'Hệ thống', tone: 'violet' },
  'admin.settings_update': { label: 'Cập nhật cấu hình & thương hiệu', category: 'Tổ chức', tone: 'sky' },
};

export const AUDIT_TONE_CLASSES: Record<
  AuditTone,
  { dot: string; badge: string; border: string }
> = {
  emerald: {
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/30',
    border: 'border-l-emerald-500/70',
  },
  sky: {
    dot: 'bg-sky-400',
    badge: 'bg-sky-500/12 text-sky-400 border-sky-500/30',
    border: 'border-l-sky-500/70',
  },
  amber: {
    dot: 'bg-amber-400',
    badge: 'bg-amber-500/12 text-amber-400 border-amber-500/30',
    border: 'border-l-amber-500/70',
  },
  rose: {
    dot: 'bg-rose-400',
    badge: 'bg-rose-500/12 text-rose-400 border-rose-500/30',
    border: 'border-l-rose-500/70',
  },
  violet: {
    dot: 'bg-violet-400',
    badge: 'bg-violet-500/12 text-violet-300 border-violet-500/30',
    border: 'border-l-violet-500/70',
  },
  slate: {
    dot: 'bg-slate-400',
    badge: 'bg-slate-500/12 text-slate-300 border-slate-500/30',
    border: 'border-l-slate-500/60',
  },
};

export function getAuditActionDisplay(action: string): AuditActionDisplay {
  return (
    AUDIT_ACTION_META[action] ?? {
      label: action.replace(/[._]/g, ' '),
      category: 'Hệ thống',
      tone: 'slate',
    }
  );
}

/**
 * Converts raw technical diff_meta JSON objects into concise, human-friendly Vietnamese chips.
 * Never dumps raw UUIDs or braces to admins unless they explicitly expand "Chi tiết JSON".
 */
export function formatAuditMetaChips(
  action: string,
  meta: Record<string, unknown> | null | undefined
): string[] {
  if (!meta || typeof meta !== 'object') return [];
  const chips: string[] = [];

  if (action === 'project.visibility_change') {
    const from = VISIBILITY_LABELS[String(meta.from ?? '')] ?? String(meta.from ?? '');
    const to = VISIBILITY_LABELS[String(meta.to ?? '')] ?? String(meta.to ?? '');
    if (from && to) chips.push(`${from} → ${to}`);
    return chips;
  }

  if (action === 'member.role_change') {
    const from = ROLE_LABELS[String(meta.from ?? '')] ?? String(meta.from ?? '');
    const to = ROLE_LABELS[String(meta.to ?? '')] ?? String(meta.to ?? '');
    if (from && to) chips.push(`Vai trò: ${from} → ${to}`);
    if (meta.targetEmail) chips.push(String(meta.targetEmail));
    return chips;
  }

  if (action === 'member.upsert') {
    const role = ROLE_LABELS[String(meta.role ?? '')] ?? String(meta.role ?? '');
    if (role) chips.push(`Quyền: ${role}`);
    if (meta.targetEmail) chips.push(String(meta.targetEmail));
    return chips;
  }

  if (action === 'admin.project_status') {
    const to = STATUS_LABELS[String(meta.status ?? meta.to ?? '')] ?? String(meta.status ?? meta.to ?? '');
    if (to) chips.push(`Trạng thái mới: ${to}`);
    return chips;
  }

  if (action === 'auth.register') {
    if (meta.fullName) chips.push(`Họ tên: ${String(meta.fullName)}`);
    if (meta.email) chips.push(String(meta.email));
    return chips;
  }

  if (action === 'admin.project_purge' || action === 'project.create' || action === 'project.update') {
    if (meta.name) chips.push(`Dự án: ${String(meta.name)}`);
    if (meta.version !== undefined) chips.push(`Phiên bản v${String(meta.version)}`);
    if (meta.visibility) {
      chips.push(VISIBILITY_LABELS[String(meta.visibility)] ?? String(meta.visibility));
    }
    return chips;
  }

  if (action === 'admin.storage_cleanup') {
    if (meta.purgedProjects !== undefined) chips.push(`Xóa vĩnh viễn: ${String(meta.purgedProjects)} dự án`);
    if (meta.trimmedRevisions !== undefined) chips.push(`Cắt gọn: ${String(meta.trimmedRevisions)} phiên bản`);
    return chips;
  }

  if (action === 'admin.revoke_all_sessions' && meta.revokedCount !== undefined) {
    chips.push(`Thu hồi ${String(meta.revokedCount)} phiên`);
    return chips;
  }

  // Generic safe fallback (skip noisy raw UUID fields)
  for (const [key, val] of Object.entries(meta)) {
    if (val === null || val === undefined || val === '') continue;
    if (/id$/i.test(key) && typeof val === 'string' && val.length >= 20) continue;
    if (typeof val === 'object') continue;
    chips.push(`${key}: ${String(val)}`);
    if (chips.length >= 3) break;
  }
  return chips;
}

export function formatAuditDayHeader(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
    if (sameDay(d, now)) return 'Hôm nay';
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (sameDay(d, yesterday)) return 'Hôm qua';
    return new Intl.DateTimeFormat('vi-VN', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d);
  } catch {
    return iso.slice(0, 10);
  }
}
