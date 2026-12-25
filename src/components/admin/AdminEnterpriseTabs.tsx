import React, { useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Link2,
  Lock,
  Megaphone,
  Radio,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AdminLivePresenceRow,
  AdminShareLinkRow,
  AdminStorageProjectRow,
  OrgSettingsRecord,
} from '../../core/api/kuboApiClient';
import type { OrgPricebookEntry } from '../../core/schema/kuboSchema';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string | null): string {
  if (!iso) return 'Không giới hạn';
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

/* ============================================================
 * TAB: SHARE LINKS & CLIENT PORTAL MONITOR
 * ============================================================ */
export const AdminShareLinksTab: React.FC<{
  shareLinks: AdminShareLinkRow[];
  onRevoke: (linkId: string) => Promise<void>;
  onCopySuccess: (msg: string) => void;
}> = ({ shareLinks, onRevoke, onCopySuccess }) => {
  const activeCount = shareLinks.filter((l) => !l.revokedAt).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink-primary">
            Trung tâm Quản lý Link Chia sẻ &amp; Phê duyệt Chủ đầu tư
          </h3>
          <p className="text-xs text-ink-muted">
            {activeCount} link đang hoạt động / {shareLinks.length} tổng số link trong tổ chức.
          </p>
        </div>
      </div>

      {shareLinks.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-surface-border text-center text-xs text-ink-muted">
          Chưa có Link chia sẻ nào được tạo trong tổ chức.
        </div>
      ) : (
        <div className="space-y-2">
          {shareLinks.map((link) => {
            const isRevoked = Boolean(link.revokedAt);
            const isExpired =
              !isRevoked && link.expiresAt ? new Date(link.expiresAt).getTime() < Date.now() : false;
            const shareUrl = `${window.location.origin}/?share=${link.token}`;

            return (
              <div
                key={link.id}
                className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isRevoked || isExpired
                    ? 'border-surface-border bg-surface-elevated/30 opacity-65'
                    : 'border-surface-border bg-surface-elevated/60'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-brand-400 shrink-0" />
                    <span className="text-xs font-bold text-ink-primary truncate">
                      {link.projectName}
                    </span>
                    {link.hasPin && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-semibold flex items-center gap-0.5">
                        <Lock className="w-2.5 h-2.5" /> PIN
                      </span>
                    )}
                    {isRevoked ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 text-[10px] font-semibold">
                        Đã thu hồi
                      </span>
                    ) : isExpired ? (
                      <span className="px-1.5 py-0.5 rounded bg-slate-500/20 text-slate-400 text-[10px] font-semibold">
                        Hết hạn
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-semibold">
                        Đang mở
                      </span>
                    )}
                    {link.latestApprovalStatus && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          link.latestApprovalStatus === 'approved'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {link.latestApprovalStatus === 'approved'
                          ? `CĐT Đã duyệt (${link.latestReviewerName || ''})`
                          : `CĐT Yêu cầu sửa (${link.latestReviewerName || ''})`}
                      </span>
                    )}
                    {link.openCommentCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-400 text-[10px] font-bold">
                        {link.openCommentCount} góp ý mở
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-ink-muted flex flex-wrap items-center gap-3">
                    <span>Người tạo: {link.createdByName || '—'}</span>
                    <span>Tạo lúc: {formatDate(link.createdAt)}</span>
                    <span>Hết hạn: {formatDate(link.expiresAt)}</span>
                  </div>
                </div>

                {!isRevoked && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(shareUrl);
                        onCopySuccess('Đã sao chép Link Cổng Chủ đầu tư.');
                      }}
                      className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </button>
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-ink-secondary hover:text-ink-primary flex items-center justify-center"
                      title="Mở Cổng Chủ đầu tư"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void onRevoke(link.id)}
                      className="h-8 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-400 hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Thu hồi
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================
 * TAB: LIVE PRESENCE MONITOR & STORAGE QUOTA CLEANUP
 * ============================================================ */
export const AdminLiveAndStorageTab: React.FC<{
  livePresence: AdminLivePresenceRow[];
  storage: AdminStorageProjectRow[];
  onCleanup: (opts: { purgeTrashOlderThanDays?: number; keepRevisionsPerProject?: number }) => Promise<void>;
}> = ({ livePresence, storage, onCleanup }) => {
  const [trashDays, setTrashDays] = useState(30);
  const [keepRevs, setKeepRevs] = useState(10);
  const [busy, setBusy] = useState(false);

  const totalBytes = storage.reduce((s, r) => s + r.totalBytes, 0);

  return (
    <div className="space-y-5">
      {/* Live Presence Board */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
            <span>Giám sát Nhân sự Đang trực tuyến ({livePresence.length})</span>
          </h3>
        </div>
        {livePresence.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-surface-border text-xs text-ink-muted">
            Hiện chưa có nhân sự nào đang mở dự án Cloud trong 45 giây vừa qua.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {livePresence.map((p) => (
              <div
                key={`${p.projectId}-${p.userId}`}
                className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/8 space-y-1 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-ink-primary flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    {p.userName}
                  </span>
                  <span className="text-[10px] font-mono text-emerald-400">
                    {p.scope === 'site' ? 'Site' : `Tầng ${p.floorIndex + 1}`}
                  </span>
                </div>
                <div className="text-[11px] text-ink-secondary truncate">{p.projectName}</div>
                <div className="text-[10px] text-ink-muted truncate">{p.userEmail}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Storage Quota & Cleanup */}
      <div className="space-y-3 pt-2 border-t border-surface-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-brand-400" />
              <span>Dung lượng Lưu trữ Database ({formatBytes(totalBytes)})</span>
            </h3>
            <p className="text-xs text-ink-muted">
              Phân tích dung lượng Payload 3D, Revisions, Bản vẽ đính kèm và Ảnh tiến độ của từng dự án.
            </p>
          </div>
        </div>

        {/* One-click Cleanup Toolbar */}
        <div className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/60 flex flex-wrap items-end gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[11px] text-ink-muted block">Xóa thùng rác cũ hơn (ngày)</span>
            <input
              type="number"
              min={0}
              max={365}
              value={trashDays}
              onChange={(e) => setTrashDays(Math.max(0, Number(e.target.value) || 0))}
              className="w-28 h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-ink-muted block">Giữ lại tối đa (Revisions/dự án)</span>
            <input
              type="number"
              min={1}
              max={50}
              value={keepRevs}
              onChange={(e) => setKeepRevs(Math.max(1, Number(e.target.value) || 5))}
              className="w-28 h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border font-mono"
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onCleanup({
                  purgeTrashOlderThanDays: trashDays,
                  keepRevisionsPerProject: keepRevs,
                });
              } finally {
                setBusy(false);
              }
            }}
            className="h-8 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{busy ? 'Đang dọn dẹp...' : 'Dọn dẹp & Tối ưu DB'}</span>
          </button>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-elevated text-ink-muted">
              <tr>
                <th className="p-2.5 text-left">Dự án</th>
                <th className="p-2.5 text-right">Payload 2D/3D</th>
                <th className="p-2.5 text-right">Revisions</th>
                <th className="p-2.5 text-right">Bản vẽ &amp; Ảnh</th>
                <th className="p-2.5 text-right">Tổng cộng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {storage.map((row) => (
                <tr key={row.projectId}>
                  <td className="p-2.5">
                    <div className="font-semibold text-ink-primary">{row.projectName}</div>
                    {row.deletedAt && (
                      <span className="text-[10px] text-rose-400 font-semibold">Trong thùng rác</span>
                    )}
                  </td>
                  <td className="p-2.5 text-right font-mono">{formatBytes(row.payloadBytes)}</td>
                  <td className="p-2.5 text-right font-mono">
                    {row.revisionCount} ({formatBytes(row.revisionsBytes)})
                  </td>
                  <td className="p-2.5 text-right font-mono">
                    {formatBytes(row.drawingsBytes + row.progressBytes)}
                  </td>
                  <td className="p-2.5 text-right font-mono font-bold text-brand-400">
                    {formatBytes(row.totalBytes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ============================================================
 * TAB: ORG BRANDING, SECURITY POLICIES & SYSTEM BROADCAST
 * ============================================================ */
export const AdminOrgSettingsTab: React.FC<{
  settings: OrgSettingsRecord | null;
  onSave: (patch: Partial<Omit<OrgSettingsRecord, 'orgId' | 'updatedAt'>>) => Promise<void>;
}> = ({ settings, onSave }) => {
  const [companyName, setCompanyName] = useState(settings?.companyName ?? '');
  const [companySubtitle, setCompanySubtitle] = useState(settings?.companySubtitle ?? '');
  const [taxCode, setTaxCode] = useState(settings?.taxCode ?? '');
  const [address, setAddress] = useState(settings?.address ?? '');
  const [representativeName, setRepresentativeName] = useState(settings?.representativeName ?? '');
  const [logoUrl, setLogoUrl] = useState(settings?.logoUrl ?? '');
  const [allowSelfRegister, setAllowSelfRegister] = useState(settings?.allowSelfRegister ?? true);
  const [minPasswordLength, setMinPasswordLength] = useState(settings?.minPasswordLength ?? 8);
  const [broadcastMessage, setBroadcastMessage] = useState(settings?.broadcastMessage ?? '');
  const [broadcastLevel, setBroadcastLevel] = useState<'info' | 'warning' | 'success'>(
    settings?.broadcastLevel ?? 'info'
  );
  const [broadcastActive, setBroadcastActive] = useState(settings?.broadcastActive ?? false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        companyName: companyName.trim(),
        companySubtitle: companySubtitle.trim(),
        taxCode: taxCode.trim(),
        address: address.trim(),
        representativeName: representativeName.trim(),
        logoUrl: logoUrl.trim(),
        allowSelfRegister,
        minPasswordLength,
        broadcastMessage: broadcastMessage.trim(),
        broadcastLevel,
        broadcastActive,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 text-xs">
      {/* Branding */}
      <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/45 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Building2 className="w-4 h-4 text-brand-400" />
          <span>Hồ sơ Thương hiệu Doanh nghiệp (Tự động điền vào Hồ sơ PDF &amp; Báo giá)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-[11px] text-ink-muted font-semibold">Tên doanh nghiệp</span>
            <input
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-panel border border-surface-border"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-ink-muted font-semibold">Mã số thuế</span>
            <input
              value={taxCode}
              onChange={(e) => setTaxCode(e.target.value)}
              placeholder="VD: 0109xxxxxx"
              className="w-full h-9 px-3 rounded-lg bg-surface-panel border border-surface-border font-mono"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] text-ink-muted font-semibold">Khẩu hiệu / Chuyên môn</span>
            <input
              value={companySubtitle}
              onChange={(e) => setCompanySubtitle(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-panel border border-surface-border"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-ink-muted font-semibold">Người đại diện / Người lập mặc định</span>
            <input
              value={representativeName}
              onChange={(e) => setRepresentativeName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-panel border border-surface-border"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-ink-muted font-semibold">Địa chỉ trụ sở</span>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full h-9 px-3 rounded-lg bg-surface-panel border border-surface-border"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] text-ink-muted font-semibold">Đường dẫn Logo (URL tùy chọn)</span>
            <input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-9 px-3 rounded-lg bg-surface-panel border border-surface-border"
            />
          </label>
        </div>
      </div>

      {/* Security Policy */}
      <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/45 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <Shield className="w-4 h-4 text-amber-400" />
          <span>Chính sách Bảo mật &amp; Đăng ký Tổ chức</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={allowSelfRegister}
              onChange={(e) => setAllowSelfRegister(e.target.checked)}
              className="w-4 h-4"
            />
            <div>
              <div className="font-semibold text-ink-primary">Cho phép người ngoài tự đăng ký tài khoản</div>
              <div className="text-[11px] text-ink-muted">
                Tắt mục này nếu chỉ muốn Admin cấp tài khoản nội bộ công ty.
              </div>
            </div>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-ink-secondary font-semibold">Độ dài mật khẩu tối thiểu:</span>
            <input
              type="number"
              min={6}
              max={24}
              value={minPasswordLength}
              onChange={(e) => setMinPasswordLength(Math.max(6, Number(e.target.value) || 8))}
              className="w-16 h-8 px-2 rounded-lg bg-surface-panel border border-surface-border font-mono text-center"
            />
          </label>
        </div>
      </div>

      {/* System Broadcast Banner */}
      <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/45 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Megaphone className="w-4 h-4 text-emerald-400" />
            <span>Thông báo Hệ thống Toàn công ty (Broadcast Banner)</span>
          </div>
          <label className="flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={broadcastActive}
              onChange={(e) => setBroadcastActive(e.target.checked)}
              className="w-4 h-4"
            />
            <span className={broadcastActive ? 'text-emerald-400' : 'text-ink-muted'}>
              {broadcastActive ? 'Đang bật hiển thị' : 'Đang tắt'}
            </span>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <select
            value={broadcastLevel}
            onChange={(e) =>
              setBroadcastLevel(e.target.value as 'info' | 'warning' | 'success')
            }
            className="h-9 px-2.5 rounded-lg bg-surface-panel border border-surface-border"
          >
            <option value="info">Thông tin (Xanh dương)</option>
            <option value="success">Cập nhật mới (Xanh lá)</option>
            <option value="warning">Cảnh báo / Bảo trì (Vàng)</option>
          </select>
          <input
            value={broadcastMessage}
            onChange={(e) => setBroadcastMessage(e.target.value)}
            placeholder="VD: Đã cập nhật Bảng đơn giá Quý 1/2026 — các đội vui lòng bấm Đồng bộ giá."
            className="sm:col-span-3 h-9 px-3 rounded-lg bg-surface-panel border border-surface-border"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-bold flex items-center gap-2 cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{saving ? 'Đang lưu...' : 'Lưu toàn bộ Cấu hình Tổ chức'}</span>
        </button>
      </div>
    </form>
  );
};

/* ============================================================
 * TAB: ENHANCED ORG PRICEBOOK (REGION FILTER + BULK CSV IMPORT/EXPORT)
 * ============================================================ */
export const AdminPricebookTab: React.FC<{
  pricebook: OrgPricebookEntry[];
  onUpsert: (item: {
    code: string;
    name: string;
    targetType: OrgPricebookEntry['targetType'];
    targetKey: string;
    unit: string;
    unitPrice: number;
    region: string;
  }) => Promise<void>;
  onBulkImport: (
    items: Array<{
      code: string;
      name: string;
      targetType: OrgPricebookEntry['targetType'];
      targetKey: string;
      unit: string;
      unitPrice: number;
      region: string;
    }>
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSyncToProject: (items: OrgPricebookEntry[]) => void;
}> = ({ pricebook, onUpsert, onBulkImport, onDelete, onSyncToProject }) => {
  const [regionFilter, setRegionFilter] = useState('all');
  const [pbCode, setPbCode] = useState('DG-CAM-01');
  const [pbName, setPbName] = useState('Camera IP thân trụ ngoài trời');
  const [pbType, setPbType] = useState<OrgPricebookEntry['targetType']>('site_device');
  const [pbKey, setPbKey] = useState('bullet_camera');
  const [pbUnit, setPbUnit] = useState('bộ');
  const [pbPrice, setPbPrice] = useState('14500000');
  const [pbRegion, setPbRegion] = useState('Miền Bắc');
  const fileRef = useRef<HTMLInputElement>(null);

  const regions = Array.from(new Set(pricebook.map((p) => p.region).filter(Boolean)));
  const visible =
    regionFilter === 'all' ? pricebook : pricebook.filter((p) => p.region === regionFilter);

  const handleExportCsv = () => {
    const header = 'code,name,targetType,targetKey,unit,unitPrice,region';
    const rows = (visible.length > 0 ? visible : [
      {
        code: 'DG-CAM-01',
        name: 'Camera IP thân trụ ngoài trời',
        targetType: 'site_device',
        targetKey: 'bullet_camera',
        unit: 'bộ',
        unitPrice: 14500000,
        region: 'Miền Bắc',
      },
    ]).map(
      (r) =>
        `${r.code},"${r.name.replace(/"/g, '""')}",${r.targetType},${r.targetKey},${r.unit},${r.unitPrice},"${r.region}"`
    );
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kubo-org-pricebook.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportCsvFile = async (file: File) => {
    const text = await file.text();
    const lines = text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: Array<{
      code: string;
      name: string;
      targetType: OrgPricebookEntry['targetType'];
      targetKey: string;
      unit: string;
      unitPrice: number;
      region: string;
    }> = [];
    const validTypes = new Set(['material', 'site_device', 'site_cable', 'furniture', 'cable_tray']);
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 6) continue;
      const tType = validTypes.has(cols[2])
        ? (cols[2] as OrgPricebookEntry['targetType'])
        : 'material';
      const price = Number(cols[5]);
      if (!cols[0] || !cols[1] || !Number.isFinite(price)) continue;
      parsed.push({
        code: cols[0],
        name: cols[1],
        targetType: tType,
        targetKey: cols[3] || cols[0],
        unit: cols[4] || 'bộ',
        unitPrice: Math.max(0, price),
        region: cols[6] || 'Toàn quốc',
      });
    }
    if (parsed.length > 0) {
      await onBulkImport(parsed);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">Thư viện Đơn giá Chuẩn Tổ chức ({visible.length})</h3>
          <p className="text-xs text-ink-muted">
            Hỗ trợ lọc vùng miền, nhập/xuất CSV hàng loạt và đồng bộ trực tiếp vào dự án đang mở.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border text-xs"
          >
            <option value="all">Tất cả vùng miền</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV / Mẫu</span>
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="h-8 px-2.5 rounded-lg border border-sky-500/40 bg-sky-500/12 text-sky-400 hover:bg-sky-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportCsvFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={visible.length === 0}
            onClick={() => onSyncToProject(visible)}
            className="h-8 px-3 rounded-lg bg-emerald-600 disabled:opacity-40 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            Đồng bộ vào Dự án
          </button>
        </div>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await onUpsert({
            code: pbCode.trim(),
            name: pbName.trim(),
            targetType: pbType,
            targetKey: pbKey.trim(),
            unit: pbUnit.trim() || 'bộ',
            unitPrice: Number(pbPrice) || 0,
            region: pbRegion.trim() || 'Toàn quốc',
          });
        }}
        className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/50 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"
      >
        <input
          value={pbCode}
          onChange={(e) => setPbCode(e.target.value)}
          placeholder="Mã (VD: DG-01)"
          className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border font-mono"
          required
        />
        <input
          value={pbName}
          onChange={(e) => setPbName(e.target.value)}
          placeholder="Tên vật tư / thiết bị"
          className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border sm:col-span-2"
          required
        />
        <select
          value={pbType}
          onChange={(e) => setPbType(e.target.value as OrgPricebookEntry['targetType'])}
          className="h-8 px-2 rounded-lg bg-surface-panel border border-surface-border"
        >
          <option value="site_device">Thiết bị Site</option>
          <option value="site_cable">Cáp Site</option>
          <option value="material">Vật liệu Xây dựng</option>
          <option value="furniture">Thiết bị / Tủ Server</option>
          <option value="cable_tray">Máng cáp</option>
        </select>
        <input
          value={pbKey}
          onChange={(e) => setPbKey(e.target.value)}
          placeholder="Khóa hệ thống (VD: bullet_camera)"
          className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border font-mono"
          required
        />
        <input
          value={pbUnit}
          onChange={(e) => setPbUnit(e.target.value)}
          placeholder="ĐVT (m, m2, bộ)"
          className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border"
          required
        />
        <input
          type="number"
          value={pbPrice}
          onChange={(e) => setPbPrice(e.target.value)}
          placeholder="Đơn giá VNĐ"
          className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border font-mono"
          required
        />
        <div className="flex gap-1.5">
          <input
            value={pbRegion}
            onChange={(e) => setPbRegion(e.target.value)}
            placeholder="Vùng miền"
            className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-surface-panel border border-surface-border"
          />
          <button
            type="submit"
            className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-bold cursor-pointer shrink-0"
          >
            Lưu
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-surface-border overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-surface-elevated text-ink-muted">
            <tr>
              <th className="p-2 text-left">Mã</th>
              <th className="p-2 text-left">Tên hạng mục</th>
              <th className="p-2 text-left">Loại / Khóa</th>
              <th className="p-2 text-left">Vùng</th>
              <th className="p-2 text-right">Đơn giá (VNĐ)</th>
              <th className="p-2 text-right">Xóa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {visible.map((item) => (
              <tr key={item.id}>
                <td className="p-2 font-mono font-bold text-brand-400">{item.code}</td>
                <td className="p-2 font-semibold">{item.name}</td>
                <td className="p-2 font-mono text-[11px] text-ink-muted">
                  {item.targetType}:{item.targetKey}
                </td>
                <td className="p-2">{item.region}</td>
                <td className="p-2 text-right font-mono font-bold">
                  {item.unitPrice.toLocaleString('vi-VN')} đ/{item.unit}
                </td>
                <td className="p-2 text-right">
                  <button
                    type="button"
                    onClick={() => void onDelete(item.id)}
                    className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-ink-muted">
                  Chưa có mục đơn giá phù hợp.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
