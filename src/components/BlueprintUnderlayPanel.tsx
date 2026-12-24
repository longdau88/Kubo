import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  ImagePlus,
  Lock,
  RotateCcw,
  Ruler,
  Trash2,
  Unlock,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { compressImageFile } from '../core/models/mediaStorage';
import { renderPdfFilePageToImage } from '../core/models/pdfDrawingRenderer';
import { roundToMm } from '../core/geometry/geometryEngine';

export const BlueprintUnderlayPanel: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    viewMode,
    setViewMode,
    underlayPanelOpen,
    setUnderlayPanelOpen,
    underlayCalibrating,
    setUnderlayCalibrating,
    setFloorUnderlay,
    updateFloorUnderlay,
    removeFloorUnderlay,
    setFloorplanImportModalOpen,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      underlayPanelOpen: s.underlayPanelOpen,
      setUnderlayPanelOpen: s.setUnderlayPanelOpen,
      underlayCalibrating: s.underlayCalibrating,
      setUnderlayCalibrating: s.setUnderlayCalibrating,
      setFloorUnderlay: s.setFloorUnderlay,
      updateFloorUnderlay: s.updateFloorUnderlay,
      removeFloorUnderlay: s.removeFloorUnderlay,
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      showToast: s.showToast,
    }))
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfBufferRef = useRef<ArrayBuffer | null>(null);
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  if (!underlayPanelOpen) return null;

  const floor = getActiveFloor(project, activeFloorIndex);
  const underlay = floor.underlay ?? null;

  const applyPdfPageAsUnderlay = async (buffer: ArrayBuffer, name: string, pageNum: number) => {
    setIsLoading(true);
    try {
      const rendered = await renderPdfFilePageToImage(buffer, pageNum, 2200);
      setPdfPage(rendered.pageNumber);
      setPdfPageCount(rendered.pageCount);
      const defaultWidth = underlay?.widthMeters || 12.0;
      const defaultHeight = roundToMm(defaultWidth / Math.max(0.1, rendered.aspectRatio));
      setFloorUnderlay({
        id: `underlay-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${name} (Tr.${rendered.pageNumber}/${rendered.pageCount})`,
        widthMeters: defaultWidth,
        heightMeters: defaultHeight,
        aspectRatio: rendered.aspectRatio,
        offsetX: underlay?.offsetX ?? 0,
        offsetY: underlay?.offsetY ?? 0,
        rotation: underlay?.rotation ?? 0,
        opacity: underlay?.opacity ?? 0.48,
        visible: true,
        locked: true,
        showIn3D: underlay?.showIn3D ?? true,
        dataUrl: rendered.dataUrl,
      });
    } catch {
      showToast('Không thể giải mã trang PDF làm ảnh nền.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFilePick = async (file: File) => {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      const buffer = await file.arrayBuffer();
      pdfBufferRef.current = buffer;
      setPdfFileName(file.name);
      await applyPdfPageAsUnderlay(buffer, file.name, 1);
      return;
    }
    if (!file.type.startsWith('image/')) {
      showToast('Vui lòng chọn tệp bản vẽ (.PDF, .PNG, .JPG, .WEBP)');
      return;
    }
    pdfBufferRef.current = null;
    setPdfPageCount(0);
    setIsLoading(true);
    try {
      const res = await compressImageFile(file, { maxEdge: 2048, quality: 0.86, preferPng: true });
      const defaultWidth = 12.0;
      const defaultHeight = roundToMm(defaultWidth / Math.max(0.1, res.aspectRatio));
      setFloorUnderlay({
        id: `underlay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        widthMeters: defaultWidth,
        heightMeters: defaultHeight,
        aspectRatio: res.aspectRatio,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        opacity: 0.48,
        visible: true,
        locked: true,
        showIn3D: true,
        dataUrl: res.dataUrl,
      });
    } catch {
      showToast('Không thể tải ảnh mặt bằng nền.');
    } finally {
      setIsLoading(false);
    }
  };

  const startTwoPointCalibration = () => {
    if (viewMode === '3d') {
      setViewMode('2d');
    }
    setUnderlayCalibrating(!underlayCalibrating);
    if (!underlayCalibrating) {
      showToast('Chạm 2 điểm trên ảnh nền 2D theo 1 cạnh đã biết kích thước');
    }
  };

  const rotDeg = underlay
    ? Math.round((((underlay.rotation * 180) / Math.PI) % 360 + 360) % 360)
    : 0;
  const signedRotDeg = rotDeg > 180 ? rotDeg - 360 : rotDeg;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-end bg-black/45 backdrop-blur-xs md:pointer-events-none md:bg-transparent md:backdrop-blur-none md:block kubo-fade-in md:animate-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) setUnderlayPanelOpen(false);
      }}
    >
      <div className="pointer-events-auto w-full max-h-[78dvh] overflow-y-auto pb-safe md:pb-3.5 md:fixed md:top-[106px] md:left-[84px] md:w-[324px] md:max-h-[calc(100dvh-132px)] rounded-t-3xl md:rounded-2xl border-t md:border border-brand-500/40 bg-surface-panel/98 backdrop-blur-md shadow-kubo-float p-4 md:p-3.5 space-y-3 select-none kubo-slide-up md:kubo-pop-in">
        {/* Mobile Grab Handle */}
        <div className="md:hidden flex justify-center -mt-1.5 pb-0.5">
          <div className="w-10 h-1 rounded-full bg-surface-border" />
        </div>
        {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ImagePlus className="w-4 h-4 text-brand-500 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-ink-primary truncate">
              Ảnh mặt bằng nền (Blueprint)
            </h3>
            <p className="text-[10px] text-ink-muted truncate">
              {floor.name.replace(/\s*\(.*?\)/, '')} • Đồ lại tường trực tiếp trên ảnh
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setUnderlayPanelOpen(false)}
          className="p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFilePick(f);
          e.target.value = '';
        }}
      />

      {!underlay ? (
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-xl border-2 border-dashed border-surface-border hover:border-brand-500 bg-surface-elevated/50 hover:bg-brand-500/8 p-5 text-center space-y-2 cursor-pointer transition-all"
          >
            <Upload className="w-6 h-6 text-brand-500 mx-auto" />
            <div className="text-xs font-semibold text-ink-primary">
              {isLoading ? 'Đang xử lý bản vẽ...' : 'Tải bản vẽ nền (.PDF, .PNG, .JPG, .WEBP)'}
            </div>
            <p className="text-[10px] text-ink-muted leading-relaxed">
              Hỗ trợ file PDF nhiều trang (chọn từng bản vẽ BV-01..07), ảnh chụp bản vẽ giấy hoặc mặt bằng chủ đầu tư để đồ lại tỷ lệ 2 điểm.
            </p>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Active File Bar + Quick Controls */}
          <div className="rounded-xl border border-surface-border bg-surface-elevated/70 p-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-ink-primary truncate">{underlay.name}</div>
              <div className="text-[10px] font-mono text-ink-muted">
                {underlay.widthMeters.toFixed(2)}m × {underlay.heightMeters.toFixed(2)}m
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => updateFloorUnderlay({ visible: !underlay.visible })}
                title={underlay.visible ? 'Ẩn ảnh nền' : 'Hiện ảnh nền'}
                className={`h-7 w-7 rounded-lg flex items-center justify-center cursor-pointer border ${
                  underlay.visible
                    ? 'bg-brand-600/15 border-brand-500/40 text-brand-400'
                    : 'bg-surface-panel border-surface-border text-ink-muted'
                }`}
              >
                {underlay.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => updateFloorUnderlay({ locked: !underlay.locked })}
                title={underlay.locked ? 'Đã khóa nền (chống trượt khi vẽ)' : 'Mở khóa để kéo dịch ảnh'}
                className={`h-7 w-7 rounded-lg flex items-center justify-center cursor-pointer border ${
                  underlay.locked
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                    : 'bg-surface-panel border-surface-border text-ink-muted'
                }`}
              >
                {underlay.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={removeFloorUnderlay}
                title="Gỡ ảnh nền"
                className="h-7 w-7 rounded-lg bg-rose-500/12 text-rose-500 hover:bg-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Multi-page PDF Switcher inside Underlay Panel */}
          {pdfPageCount > 1 && pdfBufferRef.current && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                <FileText className="w-3.5 h-3.5" />
                <span>Trang PDF {pdfPage}/{pdfPageCount}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={pdfPage <= 1 || isLoading}
                  onClick={() =>
                    pdfBufferRef.current && void applyPdfPageAsUnderlay(pdfBufferRef.current, pdfFileName, pdfPage - 1)
                  }
                  className="h-6 w-6 rounded-md bg-surface-panel border border-surface-border flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={pdfPage >= pdfPageCount || isLoading}
                  onClick={() =>
                    pdfBufferRef.current && void applyPdfPageAsUnderlay(pdfBufferRef.current, pdfFileName, pdfPage + 1)
                  }
                  className="h-6 w-6 rounded-md bg-surface-panel border border-surface-border flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 2-Point Real-World Scale Calibration CTA */}
          <button
            type="button"
            onClick={startTwoPointCalibration}
            className={`w-full h-9 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              underlayCalibrating
                ? 'bg-amber-500 text-white shadow-md ring-2 ring-amber-400/40'
                : 'bg-brand-600 hover:bg-brand-700 text-white shadow-sm'
            }`}
          >
            <Ruler className="w-4 h-4" />
            <span>
              {underlayCalibrating
                ? 'Đang chọn 2 điểm trên 2D... (Nhấn để hủy)'
                : 'Hiệu chuẩn tỷ lệ thực bằng 2 điểm'}
            </span>
          </button>

          {/* Auto-vectorize walls directly from this underlay */}
          <button
            type="button"
            onClick={() => {
              setUnderlayPanelOpen(false);
              setFloorplanImportModalOpen(true, { fromUnderlay: true });
            }}
            className="w-full h-8 px-3 rounded-xl border border-emerald-500/45 bg-emerald-600/15 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Tự động dựng tường từ ảnh này</span>
          </button>

          {/* Opacity Slider */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-ink-secondary font-medium">Độ mờ ảnh nền</span>
              <span className="font-mono font-semibold text-ink-primary">
                {Math.round(underlay.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={underlay.opacity}
              onChange={(e) =>
                updateFloorUnderlay({ opacity: Number(e.target.value) }, { skipHistory: true })
              }
              className="w-full accent-brand-600 cursor-pointer"
            />
          </div>

          {/* Real Width + Rotation */}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-ink-secondary">Rộng thực tế (m)</label>
              <input
                type="number"
                step={0.5}
                min={1}
                max={200}
                value={underlay.widthMeters}
                onChange={(e) => {
                  const parsed = parseFloat(e.target.value);
                  if (!Number.isFinite(parsed) || parsed <= 0) return;
                  const nextW = Math.max(1, Math.min(200, parsed));
                  const nextH = roundToMm(nextW / Math.max(0.1, underlay.aspectRatio));
                  updateFloorUnderlay({ widthMeters: roundToMm(nextW), heightMeters: nextH });
                }}
                className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-ink-secondary">
                Xoay góc ({signedRotDeg}°)
              </label>
              <input
                type="number"
                step={1}
                min={-180}
                max={180}
                value={signedRotDeg}
                onChange={(e) => {
                  const deg = parseFloat(e.target.value);
                  if (!Number.isFinite(deg)) return;
                  updateFloorUnderlay({ rotation: (deg * Math.PI) / 180 });
                }}
                className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
              />
            </div>
          </div>

          {/* Offset X / Y + Center Reset */}
          <div className="grid grid-cols-3 gap-1.5 items-end">
            <div className="space-y-1">
              <label className="text-[10px] text-ink-muted">Dịch X (m)</label>
              <input
                type="number"
                step={0.2}
                value={underlay.offsetX}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!Number.isFinite(val)) return;
                  updateFloorUnderlay({ offsetX: roundToMm(val) });
                }}
                className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-ink-muted">Dịch Y (m)</label>
              <input
                type="number"
                step={0.2}
                value={underlay.offsetY}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!Number.isFinite(val)) return;
                  updateFloorUnderlay({ offsetY: roundToMm(val) });
                }}
                className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
              />
            </div>
            <button
              type="button"
              onClick={() => updateFloorUnderlay({ offsetX: 0, offsetY: 0, rotation: 0 })}
              title="Đặt ảnh về tâm (0,0) và góc 0°"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-[10px] font-semibold text-ink-secondary flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Tâm
            </button>
          </div>

          {/* Show on 3D Floor + Replace Image */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-surface-border">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={underlay.showIn3D}
                onChange={(e) => updateFloorUnderlay({ showIn3D: e.target.checked })}
                className="w-3.5 h-3.5 accent-brand-600 rounded"
              />
              <Box className="w-3.5 h-3.5 text-emerald-500" />
              <span>Hiện trên sàn 3D</span>
            </label>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2 py-1 rounded-lg bg-surface-elevated border border-surface-border hover:border-brand-500 text-[10px] font-semibold text-ink-primary flex items-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3 h-3 text-brand-500" />
              Đổi ảnh
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
