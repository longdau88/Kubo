import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertCircle,
  Box,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileImage,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { useKuboStore } from '../store/useKuboStore';
import {
  kuboApi,
  type CloudDrawingDetail,
  type CloudDrawingKind,
  type CloudDrawingSummary,
  type CloudProgressUpdate,
  type CloudProgressWorkItem,
} from '../core/api/kuboApiClient';
import { compressImageFile } from '../core/models/mediaStorage';
import { hydrateProjectForExport } from '../core/export/projectExporter';

const DRAWING_KIND_META: Record<
  CloudDrawingKind,
  { label: string; shortLabel: string; cls: string; desc: string }
> = {
  as_is: {
    label: 'Bản vẽ hiện trạng ban đầu',
    shortLabel: 'Hiện trạng',
    cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40',
    desc: 'Mặt bằng khảo sát ban đầu trước khi cải tạo / thi công',
  },
  design: {
    label: 'Bản vẽ thiết kế dự tính',
    shortLabel: 'Dự tính sau thi công',
    cls: 'bg-brand-500/15 text-brand-400 border-brand-500/40',
    desc: 'Phương án thiết kế dự kiến sau khi thi công, sửa chữa',
  },
  as_built: {
    label: 'Bản vẽ hoàn công / thực tế',
    shortLabel: 'Hoàn công',
    cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
    desc: 'Bản vẽ cập nhật thực tế trong quá trình và sau thi công',
  },
};

const QUICK_WORK_ITEM_PRESETS = [
  'Phá dỡ hiện trạng',
  'Xây trát tường',
  'Điện nước & MEP',
  'Trần thạch cao',
  'Sơn bả hoàn thiện',
  'Lát sàn / Sàn nâng',
  'Lắp đặt thiết bị & nội thất',
];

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

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    reader.readAsDataURL(file);
  });
}

export const ProjectTrackingModal: React.FC = () => {
  const { user, trackingTarget, closeTrackingModal, refreshCloudProjects } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      trackingTarget: s.trackingTarget,
      closeTrackingModal: s.closeTrackingModal,
      refreshCloudProjects: s.refreshCloudProjects,
    }))
  );

  const { project, importProjectJson, showToast } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      importProjectJson: s.importProjectJson,
      showToast: s.showToast,
    }))
  );

  const [tab, setTab] = useState<'drawings' | 'progress'>('drawings');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [drawings, setDrawings] = useState<CloudDrawingSummary[]>([]);
  const [updates, setUpdates] = useState<CloudProgressUpdate[]>([]);
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [effectiveRole, setEffectiveRole] = useState<string>('viewer');

  // Drawings filter & create form
  const [kindFilter, setKindFilter] = useState<'all' | CloudDrawingKind>('all');
  const [showAddDrawing, setShowAddDrawing] = useState(false);
  const [drawKind, setDrawKind] = useState<CloudDrawingKind>('as_is');
  const [drawTitle, setDrawTitle] = useState('');
  const [drawDesc, setDrawDesc] = useState('');
  const [drawFileName, setDrawFileName] = useState<string | undefined>(undefined);
  const [drawMimeType, setDrawMimeType] = useState<string | undefined>(undefined);
  const [drawDataUrl, setDrawDataUrl] = useState<string | undefined>(undefined);
  const [attachStudioModel, setAttachStudioModel] = useState(false);
  const drawingFileRef = useRef<HTMLInputElement>(null);

  // Drawing preview modal
  const [previewDrawing, setPreviewDrawing] = useState<CloudDrawingDetail | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Progress create form
  const [showAddProgress, setShowAddProgress] = useState(false);
  const [progTitle, setProgTitle] = useState('');
  const [progNote, setProgNote] = useState('');
  const [progPercent, setProgPercent] = useState<number>(0);
  const [progDrawingId, setProgDrawingId] = useState<string>('');
  const [progWorkItems, setProgWorkItems] = useState<CloudProgressWorkItem[]>([]);
  const [newWorkItemName, setNewWorkItemName] = useState('');
  const [progPhotos, setProgPhotos] = useState<string[]>([]);
  const progressPhotosRef = useRef<HTMLInputElement>(null);

  // Photo lightbox
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const projectId = trackingTarget?.projectId ?? null;

  const loadData = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const [dRes, pRes] = await Promise.all([
        kuboApi.listDrawings(projectId),
        kuboApi.listProgress(projectId),
      ]);
      setDrawings(dRes.data?.drawings ?? []);
      setUpdates(pRes.data?.updates ?? []);
      const latestPct = pRes.data?.progressPercent ?? null;
      setProgressPercent(latestPct);
      setEffectiveRole(dRes.data?.myRole ?? trackingTarget?.myRole ?? 'viewer');
      if (latestPct !== null) {
        setProgPercent(latestPct);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được hồ sơ bản vẽ & tiến độ.');
    } finally {
      setLoading(false);
    }
  }, [projectId, trackingTarget?.myRole]);

  useEffect(() => {
    if (trackingTarget) {
      setTab(trackingTarget.initialTab ?? 'drawings');
      setError(null);
      setNotice(null);
      setShowAddDrawing(false);
      setShowAddProgress(false);
      setPreviewDrawing(null);
      setLightboxSrc(null);
      setEffectiveRole(trackingTarget.myRole);
      setDrawKind(trackingTarget.myRole === 'field_inspector' ? 'as_built' : 'as_is');
      void loadData();
    }
  }, [trackingTarget, loadData]);

  const canUploadModelDrawings = effectiveRole === 'owner' || effectiveRole === 'editor';
  const canUploadAsBuilt = canUploadModelDrawings || effectiveRole === 'field_inspector';
  const canUpdateProgress = canUploadModelDrawings || effectiveRole === 'field_inspector';

  const drawingCounts = useMemo(
    () => ({
      all: drawings.length,
      as_is: drawings.filter((d) => d.kind === 'as_is').length,
      design: drawings.filter((d) => d.kind === 'design').length,
      as_built: drawings.filter((d) => d.kind === 'as_built').length,
    }),
    [drawings]
  );

  const filteredDrawings = useMemo(
    () => (kindFilter === 'all' ? drawings : drawings.filter((d) => d.kind === kindFilter)),
    [drawings, kindFilter]
  );

  const drawingsById = useMemo(() => {
    const map = new Map<string, CloudDrawingSummary>();
    drawings.forEach((d) => map.set(d.id, d));
    return map;
  }, [drawings]);

  if (!trackingTarget || !projectId) return null;

  const handleDrawingFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    try {
      if (file.type === 'application/pdf') {
        if (file.size > 2.9 * 1024 * 1024) {
          setError('Tệp PDF vượt quá giới hạn ~2.9MB. Vui lòng nén PDF hoặc tách thành từng trang.');
          return;
        }
        const dataUrl = await readFileAsDataUrl(file);
        setDrawFileName(file.name);
        setDrawMimeType('application/pdf');
        setDrawDataUrl(dataUrl);
      } else if (file.type.startsWith('image/')) {
        const compressed = await compressImageFile(file, { maxEdge: 1800, quality: 0.82 });
        if (compressed.dataUrl.length > 4_000_000) {
          const smaller = await compressImageFile(file, { maxEdge: 1280, quality: 0.72 });
          setDrawDataUrl(smaller.dataUrl);
        } else {
          setDrawDataUrl(compressed.dataUrl);
        }
        setDrawFileName(file.name);
        setDrawMimeType('image/jpeg');
      } else {
        setError('Chỉ hỗ trợ tệp ảnh (PNG, JPG, WEBP) hoặc tài liệu PDF.');
        return;
      }

      if (!drawTitle.trim()) {
        setDrawTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý tệp bản vẽ.');
    }
  };

  const handleCreateDrawing = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!drawDataUrl && !attachStudioModel) {
      setError('Vui lòng chọn tệp ảnh/PDF bản vẽ hoặc tick đính kèm mô hình 2D/3D Kubo hiện tại.');
      return;
    }

    setBusy(true);
    try {
      let modelSnapshot: Record<string, unknown> | undefined;
      if (attachStudioModel) {
        const hydrated = await hydrateProjectForExport(project);
        modelSnapshot = hydrated as unknown as Record<string, unknown>;
      }

      await kuboApi.createDrawing(projectId, {
        kind: drawKind,
        title: drawTitle.trim(),
        description: drawDesc.trim() || undefined,
        fileName: drawFileName,
        mimeType: drawMimeType,
        dataUrl: drawDataUrl,
        modelSnapshot,
      });

      setDrawTitle('');
      setDrawDesc('');
      setDrawFileName(undefined);
      setDrawMimeType(undefined);
      setDrawDataUrl(undefined);
      setAttachStudioModel(false);
      setShowAddDrawing(false);
      setNotice('Đã lưu bản vẽ vào hồ sơ dự án.');
      showToast('Đã tải lên bản vẽ mới cho dự án');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu bản vẽ.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenDrawingPreview = async (drawingId: string) => {
    setPreviewLoading(true);
    setError(null);
    try {
      const res = await kuboApi.getDrawing(projectId, drawingId);
      if (res.data?.drawing) {
        setPreviewDrawing(res.data.drawing);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được nội dung bản vẽ.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDeleteDrawing = async (drawing: CloudDrawingSummary) => {
    setError(null);
    setBusy(true);
    try {
      await kuboApi.deleteDrawing(projectId, drawing.id);
      setNotice(`Đã xóa bản vẽ "${drawing.title}".`);
      if (previewDrawing?.id === drawing.id) setPreviewDrawing(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa bản vẽ.');
    } finally {
      setBusy(false);
    }
  };

  const handleProgressPhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    e.target.value = '';
    if (!files || files.length === 0) return;
    setError(null);

    const remaining = Math.max(0, 6 - progPhotos.length);
    const chosen = Array.from(files).slice(0, remaining);
    const next: string[] = [];

    for (const file of chosen) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const res = await compressImageFile(file, { maxEdge: 1024, quality: 0.74 });
        next.push(res.dataUrl);
      } catch {
        // skip unreadable photo
      }
    }
    if (next.length > 0) {
      setProgPhotos((prev) => [...prev, ...next].slice(0, 6));
    }
  };

  const handleAddWorkItem = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (progWorkItems.some((w) => w.name.toLowerCase() === trimmed.toLowerCase())) return;
    setProgWorkItems((prev) => [...prev, { name: trimmed, percent: progPercent }]);
    setNewWorkItemName('');
  };

  const handleCreateProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await kuboApi.createProgress(projectId, {
        title: progTitle.trim(),
        note: progNote.trim() || undefined,
        percent: Math.max(0, Math.min(100, Math.round(progPercent))),
        workItems: progWorkItems.length > 0 ? progWorkItems : undefined,
        photos: progPhotos.length > 0 ? progPhotos : undefined,
        drawingId: progDrawingId || undefined,
      });

      setProgTitle('');
      setProgNote('');
      setProgWorkItems([]);
      setProgPhotos([]);
      setProgDrawingId('');
      setShowAddProgress(false);
      setNotice('Đã cập nhật tiến độ thi công! Mọi thành viên trong dự án có thể theo dõi ngay.');
      showToast(`Đã cập nhật tiến độ dự án (${Math.round(progPercent)}%)`);
      await Promise.all([loadData(), refreshCloudProjects()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật tiến độ thi công.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProgress = async (entry: CloudProgressUpdate) => {
    setError(null);
    setBusy(true);
    try {
      await kuboApi.deleteProgress(projectId, entry.id);
      setNotice(`Đã xóa mục tiến độ "${entry.title}".`);
      await Promise.all([loadData(), refreshCloudProjects()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa mục tiến độ.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeTrackingModal();
      }}
    >
      <div className="w-full sm:max-w-5xl h-[92dvh] sm:h-[88dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Hồ sơ Bản vẽ & Tiến độ Thi công — {trackingTarget.projectName}
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Lưu bản vẽ hiện trạng, bản vẽ thiết kế dự tính, hoàn công & cập nhật tiến độ cho toàn bộ thành viên
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>
            <button
              type="button"
              onClick={closeTrackingModal}
              className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Strip */}
        <div className="px-5 py-2.5 border-b border-surface-border bg-surface-elevated/40 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('drawings')}
              className={`h-8 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer whitespace-nowrap ${
                tab === 'drawings'
                  ? 'bg-brand-600 text-white border-brand-500'
                  : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <FileImage className="w-3.5 h-3.5" />
              <span>Hồ sơ Bản vẽ ({drawings.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('progress')}
              className={`h-8 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer whitespace-nowrap ${
                tab === 'progress'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>
                Tiến độ thi công ({progressPercent !== null ? `${progressPercent}%` : 'Chưa cập nhật'})
              </span>
            </button>
          </div>

          <span className="text-[11px] text-ink-muted hidden md:inline">
            Vai trò của bạn: <strong className="text-ink-primary">{effectiveRole}</strong>
          </span>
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

          {/* TAB 1: DRAWINGS */}
          {tab === 'drawings' && (
            <div className="space-y-4">
              {/* 3-phase summary cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(['as_is', 'design', 'as_built'] as CloudDrawingKind[]).map((k) => {
                  const meta = DRAWING_KIND_META[k];
                  const active = kindFilter === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKindFilter(active ? 'all' : k)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'border-brand-500 bg-brand-500/10'
                          : 'border-surface-border bg-surface-elevated/50 hover:border-brand-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.cls}`}>
                          {meta.shortLabel}
                        </span>
                        <span className="text-base font-bold font-mono text-ink-primary">
                          {drawingCounts[k]}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-muted mt-1.5 line-clamp-2">{meta.desc}</div>
                    </button>
                  );
                })}
              </div>

              {/* Filter + Add button row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: `Tất cả (${drawingCounts.all})` },
                      { id: 'as_is', label: `Hiện trạng (${drawingCounts.as_is})` },
                      { id: 'design', label: `Dự tính (${drawingCounts.design})` },
                      { id: 'as_built', label: `Hoàn công (${drawingCounts.as_built})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setKindFilter(f.id)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        kindFilter === f.id
                          ? 'bg-brand-600 text-white border-brand-500'
                          : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {canUploadAsBuilt && (
                  <button
                    type="button"
                    onClick={() => setShowAddDrawing((v) => !v)}
                    className="h-8 px-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showAddDrawing ? 'Đóng biểu mẫu' : 'Thêm bản vẽ mới'}</span>
                  </button>
                )}
              </div>

              {/* Add Drawing Form */}
              {showAddDrawing && canUploadAsBuilt && (
                <form
                  onSubmit={handleCreateDrawing}
                  className="p-4 rounded-2xl border border-brand-500/40 bg-brand-500/6 space-y-3"
                >
                  <div className="text-xs font-bold text-ink-primary">
                    Tải lên Bản vẽ (Hiện trạng / Thiết kế dự tính / Hoàn công)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">Loại bản vẽ *</label>
                      <select
                        value={drawKind}
                        onChange={(e) => setDrawKind(e.target.value as CloudDrawingKind)}
                        className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs font-semibold text-ink-primary cursor-pointer"
                      >
                        {canUploadModelDrawings && (
                          <option value="as_is">1. Bản vẽ hiện trạng ban đầu</option>
                        )}
                        {canUploadModelDrawings && (
                          <option value="design">2. Bản vẽ dự tính sau thi công / sửa chữa</option>
                        )}
                        <option value="as_built">3. Bản vẽ hoàn công / thực tế thi công</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">Tên bản vẽ *</label>
                      <input
                        type="text"
                        required
                        value={drawTitle}
                        onChange={(e) => setDrawTitle(e.target.value)}
                        placeholder="VD: Mặt bằng hiện trạng tầng 1 / Phương án cải tạo PA2"
                        className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs text-ink-primary"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-secondary">Mô tả / Ghi chú kỹ thuật</label>
                    <textarea
                      rows={2}
                      value={drawDesc}
                      onChange={(e) => setDrawDesc(e.target.value)}
                      placeholder="Ghi chú phạm vi sửa chữa, hạng mục thay đổi, kích thước lưu ý..."
                      className="w-full px-3 py-2 rounded-xl border border-surface-border bg-surface-panel text-xs text-ink-primary"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border border-surface-border bg-surface-panel/70 space-y-2">
                      <div className="text-[11px] font-semibold text-ink-secondary">
                        Tệp bản vẽ (Ảnh PNG/JPG/WEBP hoặc PDF ≤ 2.9MB)
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => drawingFileRef.current?.click()}
                          className="h-8 px-3 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-brand-400" />
                          <span>{drawFileName ? 'Đổi tệp...' : 'Chọn ảnh / PDF...'}</span>
                        </button>
                        {drawFileName && (
                          <button
                            type="button"
                            onClick={() => {
                              setDrawFileName(undefined);
                              setDrawMimeType(undefined);
                              setDrawDataUrl(undefined);
                            }}
                            className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                          >
                            Gỡ tệp
                          </button>
                        )}
                      </div>
                      {drawFileName && (
                        <div className="text-[11px] font-mono text-emerald-400 truncate">
                          ✓ {drawFileName}
                        </div>
                      )}
                      <input
                        ref={drawingFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={(e) => void handleDrawingFilePick(e)}
                        className="hidden"
                      />
                    </div>

                    <label className="p-3 rounded-xl border border-surface-border bg-surface-panel/70 flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={attachStudioModel}
                        onChange={(e) => setAttachStudioModel(e.target.checked)}
                        className="mt-0.5 accent-brand-600"
                      />
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-ink-primary flex items-center gap-1">
                          <Box className="w-3.5 h-3.5 text-brand-400" />
                          Đính kèm mô hình 2D/3D Kubo hiện tại
                        </div>
                        <div className="text-[10.5px] text-ink-muted">
                          Lưu nguyên bản thiết kế hiện tại ({project.name}) để thành viên có thể mở lại trực tiếp trong Studio 3D.
                        </div>
                      </div>
                    </label>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddDrawing(false)}
                      className="h-8 px-3 rounded-lg border border-surface-border text-xs text-ink-secondary cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {busy ? 'Đang tải lên...' : 'Lưu vào hồ sơ bản vẽ'}
                    </button>
                  </div>
                </form>
              )}

              {/* Drawings List */}
              {filteredDrawings.length === 0 ? (
                <div className="p-10 rounded-2xl border border-dashed border-surface-border text-center space-y-2">
                  <FileImage className="w-9 h-9 text-ink-muted mx-auto opacity-60" />
                  <div className="text-sm font-semibold text-ink-primary">Chưa có bản vẽ nào</div>
                  <p className="text-xs text-ink-muted max-w-md mx-auto">
                    Thêm <strong>Bản vẽ hiện trạng ban đầu</strong> và <strong>Bản vẽ dự tính sau thi công / sửa chữa</strong> để mọi thành viên đối chiếu xuyên suốt dự án.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredDrawings.map((d) => {
                    const meta = DRAWING_KIND_META[d.kind];
                    const canDelete =
                      effectiveRole === 'owner' ||
                      (d.created_by === user?.id && effectiveRole !== 'viewer');
                    return (
                      <div
                        key={d.id}
                        className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/50 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.cls}`}>
                              {meta.shortLabel}
                            </span>
                            {d.has_file && (
                              <span className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border text-[10px] font-mono text-ink-muted">
                                {d.mime_type === 'application/pdf' ? 'PDF' : 'Ảnh'} • {formatBytes(d.file_size)}
                              </span>
                            )}
                            {d.has_model && (
                              <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/35 text-[10px] font-bold flex items-center gap-0.5">
                                <Box className="w-2.5 h-2.5" /> 3D Kubo
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-bold text-ink-primary">{d.title}</div>
                          {d.description && (
                            <p className="text-xs text-ink-secondary line-clamp-2">{d.description}</p>
                          )}
                          <div className="text-[10.5px] text-ink-muted flex items-center gap-2 pt-0.5">
                            <span>{d.author_name || 'Thành viên'}</span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {formatDateTime(d.created_at)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-surface-border/70">
                          <button
                            type="button"
                            disabled={previewLoading}
                            onClick={() => void handleOpenDrawingPreview(d.id)}
                            className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Xem chi tiết</span>
                          </button>

                          {canDelete && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteDrawing(d)}
                              title="Xóa bản vẽ"
                              className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel hover:bg-rose-600 hover:text-white hover:border-rose-500 text-ink-muted flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CONSTRUCTION PROGRESS TIMELINE */}
          {tab === 'progress' && (
            <div className="space-y-4">
              {/* Hero Progress Card */}
              <div className="p-4 rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-600/15 to-brand-600/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Tiến độ thi công hiện tại của dự án
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="text-3xl font-extrabold font-mono text-ink-primary">
                      {progressPercent !== null ? `${progressPercent}%` : '0%'}
                    </span>
                    <span className="text-xs text-ink-muted">
                      {updates.length > 0
                        ? `${updates.length} đợt cập nhật • Mới nhất: ${formatDateTime(updates[0].created_at)}`
                        : 'Chưa có đợt cập nhật tiến độ nào'}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-surface-panel border border-surface-border overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-brand-500 to-emerald-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, progressPercent ?? 0))}%` }}
                    />
                  </div>
                </div>

                {canUpdateProgress && (
                  <button
                    type="button"
                    onClick={() => setShowAddProgress((v) => !v)}
                    className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-sm"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{showAddProgress ? 'Đóng biểu mẫu' : 'Cập nhật tiến độ'}</span>
                  </button>
                )}
              </div>

              {/* Add Progress Update Form */}
              {showAddProgress && canUpdateProgress && (
                <form
                  onSubmit={handleCreateProgress}
                  className="p-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/6 space-y-3.5"
                >
                  <div className="text-xs font-bold text-ink-primary">
                    Ghi nhận Tiến độ Thi công Mới (Hiển thị ngay tới mọi thành viên dự án)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">
                        Tiêu đề đợt thi công *
                      </label>
                      <input
                        type="text"
                        required
                        value={progTitle}
                        onChange={(e) => setProgTitle(e.target.value)}
                        placeholder="VD: Hoàn thiện xây tường ngăn & đi ống điện âm tường tầng 1"
                        className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-panel text-xs text-ink-primary"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">
                        Liên kết bản vẽ (tùy chọn)
                      </label>
                      <select
                        value={progDrawingId}
                        onChange={(e) => setProgDrawingId(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-xl border border-surface-border bg-surface-panel text-xs text-ink-primary cursor-pointer"
                      >
                        <option value="">Không gắn bản vẽ</option>
                        {drawings.map((d) => (
                          <option key={d.id} value={d.id}>
                            [{DRAWING_KIND_META[d.kind].shortLabel}] {d.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Overall % slider */}
                  <div className="p-3 rounded-xl border border-surface-border bg-surface-panel/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-ink-primary">
                        Tiến độ hoàn thành tổng thể: <span className="font-mono text-emerald-400">{progPercent}%</span>
                      </label>
                      <div className="flex items-center gap-1">
                        {[10, 25, 50, 75, 100].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setProgPercent(v)}
                            className={`h-6 px-2 rounded text-[10.5px] font-mono font-bold cursor-pointer ${
                              progPercent === v
                                ? 'bg-emerald-600 text-white'
                                : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
                            }`}
                          >
                            {v}%
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={progPercent}
                      onChange={(e) => setProgPercent(Number(e.target.value))}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  {/* Work Items Breakdown */}
                  <div className="p-3 rounded-xl border border-surface-border bg-surface-panel/70 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink-primary">
                        Chi tiết tiến độ từng hạng mục ({progWorkItems.length})
                      </span>
                      {progWorkItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const avg = Math.round(
                              progWorkItems.reduce((s, w) => s + w.percent, 0) / progWorkItems.length
                            );
                            setProgPercent(avg);
                          }}
                          className="text-[11px] font-semibold text-emerald-400 hover:underline cursor-pointer"
                        >
                          Lấy trung bình ({Math.round(progWorkItems.reduce((s, w) => s + w.percent, 0) / progWorkItems.length)}%) làm % tổng
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {QUICK_WORK_ITEM_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleAddWorkItem(preset)}
                          className="px-2 py-0.5 rounded-full border border-surface-border bg-surface-elevated hover:border-emerald-500 text-[10.5px] text-ink-secondary hover:text-ink-primary cursor-pointer"
                        >
                          + {preset}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newWorkItemName}
                        onChange={(e) => setNewWorkItemName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddWorkItem(newWorkItemName);
                          }
                        }}
                        placeholder="Thêm hạng mục khác (VD: Lắp tủ điện TĐ.PP)..."
                        className="flex-1 h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddWorkItem(newWorkItemName)}
                        className="h-8 px-3 rounded-lg bg-surface-elevated border border-surface-border hover:border-emerald-500 text-xs font-semibold cursor-pointer"
                      >
                        Thêm
                      </button>
                    </div>

                    {progWorkItems.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {progWorkItems.map((wi, idx) => (
                          <div
                            key={`${wi.name}-${idx}`}
                            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface-elevated/60 border border-surface-border"
                          >
                            <span className="text-xs font-medium text-ink-primary flex-1 truncate">
                              {wi.name}
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={wi.percent}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setProgWorkItems((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, percent: val } : item))
                                );
                              }}
                              className="w-24 sm:w-32 accent-emerald-500 cursor-pointer"
                            />
                            <span className="w-10 text-right font-mono text-xs font-bold text-emerald-400">
                              {wi.percent}%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setProgWorkItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Note & Photos */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-secondary">
                      Chi tiết khối lượng đã thi công / Vướng mắc hiện trường
                    </label>
                    <textarea
                      rows={2}
                      value={progNote}
                      onChange={(e) => setProgNote(e.target.value)}
                      placeholder="Ghi rõ khối lượng hoàn thành hôm nay, nhân công, vật tư đã dùng hoặc vấn đề cần xử lý..."
                      className="w-full px-3 py-2 rounded-xl border border-surface-border bg-surface-panel text-xs text-ink-primary"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-ink-secondary">
                        Ảnh chụp hiện trường ({progPhotos.length}/6)
                      </span>
                      <button
                        type="button"
                        disabled={progPhotos.length >= 6}
                        onClick={() => progressPhotosRef.current?.click()}
                        className="h-8 px-3 rounded-lg border border-surface-border bg-surface-panel hover:border-emerald-500 disabled:opacity-40 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Chọn ảnh hiện trường</span>
                      </button>
                      <input
                        ref={progressPhotosRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => void handleProgressPhotoPick(e)}
                        className="hidden"
                      />
                    </div>
                    {progPhotos.length > 0 && (
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {progPhotos.map((src, idx) => (
                          <div
                            key={idx}
                            className="relative aspect-square rounded-lg overflow-hidden border border-surface-border bg-black"
                          >
                            <img src={src} alt={`Ảnh ${idx + 1}`} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setProgPhotos((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddProgress(false)}
                      className="h-8 px-3 rounded-lg border border-surface-border text-xs text-ink-secondary cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {busy ? 'Đang lưu...' : 'Đăng cập nhật tiến độ'}
                    </button>
                  </div>
                </form>
              )}

              {/* Timeline Feed */}
              {updates.length === 0 ? (
                <div className="p-10 rounded-2xl border border-dashed border-surface-border text-center space-y-2">
                  <TrendingUp className="w-9 h-9 text-ink-muted mx-auto opacity-60" />
                  <div className="text-sm font-semibold text-ink-primary">
                    Chưa có nhật ký tiến độ thi công
                  </div>
                  <p className="text-xs text-ink-muted max-w-md mx-auto">
                    Khi công trình thi công được hạng mục nào, kỹ sư hoặc giám sát có thể cập nhật % hoàn thành & ảnh hiện trường tại đây để mọi thành viên cùng theo dõi.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {updates.map((upd) => {
                    const linkedDrawing = upd.drawing_id ? drawingsById.get(upd.drawing_id) : undefined;
                    const canDelete = effectiveRole === 'owner' || upd.created_by === user?.id;
                    return (
                      <div
                        key={upd.id}
                        className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/45 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 font-mono text-xs font-extrabold text-emerald-400">
                                {upd.percent}%
                              </span>
                              <span className="text-sm font-bold text-ink-primary">{upd.title}</span>
                            </div>
                            <div className="text-[11px] text-ink-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>
                                Cập nhật bởi:{' '}
                                <strong className="text-ink-secondary">
                                  {upd.author_name || upd.author_email || 'Thành viên'}
                                </strong>
                              </span>
                              <span>•</span>
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {formatDateTime(upd.created_at)}
                              </span>
                            </div>
                          </div>

                          {canDelete && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteProgress(upd)}
                              title="Xóa bản cập nhật này"
                              className="h-7 w-7 rounded-lg border border-surface-border bg-surface-panel hover:bg-rose-600 hover:text-white text-ink-muted flex items-center justify-center cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {upd.note && (
                          <p className="text-xs text-ink-secondary whitespace-pre-line leading-relaxed">
                            {upd.note}
                          </p>
                        )}

                        {linkedDrawing && (
                          <button
                            type="button"
                            onClick={() => void handleOpenDrawingPreview(linkedDrawing.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-brand-500/40 bg-brand-500/10 text-xs font-semibold text-brand-400 hover:bg-brand-600 hover:text-white cursor-pointer"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>
                              Bản vẽ đính kèm: [{DRAWING_KIND_META[linkedDrawing.kind].shortLabel}]{' '}
                              {linkedDrawing.title}
                            </span>
                          </button>
                        )}

                        {upd.work_items && upd.work_items.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {upd.work_items.map((wi, idx) => (
                              <div
                                key={idx}
                                className="px-3 py-2 rounded-xl border border-surface-border bg-surface-panel/70 space-y-1"
                              >
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-ink-primary truncate">{wi.name}</span>
                                  <span className="font-mono font-bold text-emerald-400">{wi.percent}%</span>
                                </div>
                                <div className="h-1.5 rounded-full bg-surface-elevated overflow-hidden">
                                  <div
                                    className="h-full bg-emerald-500 rounded-full"
                                    style={{ width: `${Math.min(100, Math.max(0, wi.percent))}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {upd.photos && upd.photos.length > 0 && (
                          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
                            {upd.photos.map((src, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setLightboxSrc(src)}
                                className="aspect-square rounded-xl overflow-hidden border border-surface-border bg-black hover:border-emerald-500 cursor-pointer"
                              >
                                <img
                                  src={src}
                                  alt={`Hiện trường ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Drawing Detail Preview Overlay */}
      {previewDrawing && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewDrawing(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90dvh] rounded-2xl border border-surface-border bg-surface-panel overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${DRAWING_KIND_META[previewDrawing.kind].cls}`}
                  >
                    {DRAWING_KIND_META[previewDrawing.kind].shortLabel}
                  </span>
                  <span className="text-sm font-bold text-ink-primary truncate">{previewDrawing.title}</span>
                </div>
                {previewDrawing.description && (
                  <div className="text-[11px] text-ink-muted truncate mt-0.5">
                    {previewDrawing.description}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {previewDrawing.model_snapshot && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = importProjectJson(JSON.stringify(previewDrawing.model_snapshot));
                      if (res.ok) {
                        showToast(`Đã nạp mô hình "${previewDrawing.title}" vào Studio 2D/3D`);
                        setPreviewDrawing(null);
                        closeTrackingModal();
                      } else {
                        setError(res.error || 'Không thể nạp mô hình 3D này.');
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>Mở mô hình 3D</span>
                  </button>
                )}
                {previewDrawing.data_url && (
                  <a
                    href={previewDrawing.data_url}
                    download={previewDrawing.file_name || `${previewDrawing.title}.bin`}
                    className="h-8 px-3 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Tải xuống</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewDrawing(null)}
                  className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-black/90 flex items-center justify-center p-4 min-h-[320px]">
              {previewDrawing.data_url ? (
                previewDrawing.mime_type === 'application/pdf' ? (
                  <iframe
                    src={previewDrawing.data_url}
                    title={previewDrawing.title}
                    className="w-full h-[70vh] rounded-lg bg-white"
                  />
                ) : (
                  <img
                    src={previewDrawing.data_url}
                    alt={previewDrawing.title}
                    className="max-w-full max-h-[72vh] object-contain rounded-lg"
                  />
                )
              ) : (
                <div className="text-center space-y-2 text-ink-muted">
                  <FileText className="w-10 h-10 mx-auto opacity-60" />
                  <div className="text-xs">
                    Bản vẽ này lưu dạng mô hình 2D/3D Kubo. Bấm <strong>Mở mô hình 3D</strong> ở góc trên để xem trực tiếp trong Studio.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
        >
          <img
            src={lightboxSrc}
            alt="Ảnh tiến độ thi công"
            className="max-w-full max-h-[85dvh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
