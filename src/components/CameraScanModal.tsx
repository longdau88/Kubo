import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileJson,
  Layers,
  ScanLine,
  Smartphone,
  Sparkles,
  Upload,
  VideoOff,
  Wand2,
  X,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  DEFAULT_NORMALIZE_OPTIONS,
  normalizeRoomScan,
  parseUploadedScanJson,
  SAMPLE_RAW_SCANS,
  type NormalizeScanOptions,
  type RawRoomScanPayload,
} from '../core/scan/roomScanNormalizer';
import {
  detectScannerCapabilities,
  launchNativeRoomScan,
  type KuboScannerCapabilities,
} from '../native/kuboScannerPlugin';
import { polygonArea } from '../core/geometry/geometryEngine';

type ModalTab = 'camera' | 'import';

export const CameraScanModal: React.FC = () => {
  const { scanModalOpen, setScanModalOpen, applyNormalizedScan } = useKuboStore();

  const [tab, setTab] = useState<ModalTab>('camera');
  const [caps, setCaps] = useState<KuboScannerCapabilities>({
    capability: 'web_fallback',
    hasLidar: false,
    hasArSupport: false,
    platform: 'web',
  });

  // Live WebRTC Camera state
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Scanning animation & active payload
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [selectedSampleId, setSelectedSampleId] = useState(SAMPLE_RAW_SCANS[0].id);
  const [activePayload, setActivePayload] = useState<RawRoomScanPayload | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // RoomScanNormalizer options
  const [opts, setOpts] = useState<NormalizeScanOptions>({
    ...DEFAULT_NORMALIZE_OPTIONS,
    ceilingHeightOverride: 2.85,
  });

  useEffect(() => {
    if (!scanModalOpen) return;
    detectScannerCapabilities().then(setCaps);
  }, [scanModalOpen]);

  // Clean up camera stream when modal closes or switches away from camera tab
  useEffect(() => {
    if (!scanModalOpen || tab !== 'camera') {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraActive(false);
    }
  }, [scanModalOpen, tab]);

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt không hỗ trợ WebRTC Camera. Bạn vẫn có thể chạy quét mô phỏng LiDAR bên dưới.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError('Chưa cấp quyền Camera hoặc thiết bị không có Webcam. Bạn vẫn có thể chạy quét mô phỏng 3D ngay.');
    }
  };

  const handleStartScan = async () => {
    setUploadError(null);
    // If running inside Native Capacitor iOS/Android app, invoke real LiDAR RoomPlan / ARCore!
    if (caps.capability === 'ios_roomplan' || caps.capability === 'android_arcore') {
      try {
        setIsScanning(true);
        const nativeResult = await launchNativeRoomScan({
          defaultCeilingHeight: opts.ceilingHeightOverride ?? 2.8,
          preferLidar: caps.hasLidar,
        });
        setActivePayload(nativeResult);
        setOpts((prev) => ({ ...prev, ceilingHeightOverride: nativeResult.defaultCeilingHeight }));
      } catch (err) {
        setCameraError(err instanceof Error ? err.message : 'Không thể khởi chạy cảm biến AR Native.');
      } finally {
        setIsScanning(false);
      }
      return;
    }

    // Web / Desktop Interactive LiDAR Sweep Simulation (using realistic noisy raw scan payload)
    const sample = SAMPLE_RAW_SCANS.find((s) => s.id === selectedSampleId) ?? SAMPLE_RAW_SCANS[0];
    setIsScanning(true);
    setScanProgress(0);

    const startTime = performance.now();
    const duration = 1800;
    const tick = (now: number) => {
      const pct = Math.min(100, Math.round(((now - startTime) / duration) * 100));
      setScanProgress(pct);
      if (pct < 100) {
        requestAnimationFrame(tick);
      } else {
        setIsScanning(false);
        setActivePayload(sample.payload);
        setOpts((prev) => ({
          ...prev,
          ceilingHeightOverride: sample.payload.defaultCeilingHeight,
        }));
      }
    };
    requestAnimationFrame(tick);
  };

  const handleUploadJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseUploadedScanJson(String(reader.result ?? ''));
      if (parsed.ok) {
        setUploadError(null);
        setActivePayload(parsed.payload);
        setOpts((prev) => ({
          ...prev,
          ceilingHeightOverride: parsed.payload.defaultCeilingHeight,
        }));
      } else {
        setUploadError(parsed.error);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Run RoomScanNormalizer reactively whenever payload or options change
  const previewPayload = activePayload ?? (tab === 'import' ? SAMPLE_RAW_SCANS[0].payload : null);
  const normalized = useMemo(() => {
    if (!previewPayload) return null;
    return normalizeRoomScan(previewPayload, opts);
  }, [previewPayload, opts]);

  const totalPreviewArea = useMemo(() => {
    if (!normalized) return 0;
    return normalized.rooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0);
  }, [normalized]);

  if (!scanModalOpen) return null;

  // Compute SVG viewBox for Before-vs-After normalizer preview
  const previewSvgBounds = (() => {
    if (!normalized) return { minX: -5, minY: -5, width: 10, height: 10 };
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of [...normalized.rawCenteredWalls, ...normalized.walls]) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    if (!Number.isFinite(minX)) return { minX: -4, minY: -4, width: 8, height: 8 };
    const pad = 1.0;
    return {
      minX: minX - pad,
      minY: minY - pad,
      width: Math.max(3, maxX - minX + pad * 2),
      height: Math.max(3, maxY - minY + pad * 2),
    };
  })();

  const handleApplyToStudio = () => {
    if (!normalized || normalized.walls.length === 0) return;
    applyNormalizedScan(normalized, previewPayload?.label ?? 'Mặt bằng quét Camera 3D');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-6">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl border border-surface-border bg-surface-panel text-ink-primary shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <ScanLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink-primary flex items-center gap-2">
                Quét Camera dựng nhanh 3D
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-brand-500/15 text-brand-500">
                  {caps.capability === 'ios_roomplan'
                    ? 'iOS LiDAR RoomPlan'
                    : caps.capability === 'android_arcore'
                      ? 'Android ARCore'
                      : 'Capacitor Ready • Web Preview'}
                </span>
              </h2>
              <p className="text-xs text-ink-muted truncate">
                Quét nhanh ra khung 3D + tự nắn vuông 90° & khép góc (RoomScanNormalizer), sau đó chỉnh kích thước chi tiết.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setScanModalOpen(false)}
            className="h-9 w-9 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`h-9 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 border cursor-pointer transition-colors ${
              tab === 'camera'
                ? 'bg-brand-600 text-white border-brand-600'
                : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>Quét Camera trực tiếp</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('import');
              if (!activePayload) setActivePayload(SAMPLE_RAW_SCANS[0].payload);
            }}
            className={`h-9 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 border cursor-pointer transition-colors ${
              tab === 'import'
                ? 'bg-brand-600 text-white border-brand-600'
                : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
            }`}
          >
            <FileJson className="w-4 h-4" />
            <span>Nhập file RoomPlan / Dữ liệu quét thô</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column (7 cols): Live Camera Viewfinder OR JSON Sample/Upload */}
          <div className="lg:col-span-7 space-y-4">
            {tab === 'camera' ? (
              <>
                {/* AR Camera Viewfinder */}
                <div className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden border border-surface-border bg-slate-950 flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                  />

                  {!cameraActive && (
                    <div className="text-center p-6 space-y-3 z-10">
                      <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 text-emerald-400 flex items-center justify-center mx-auto">
                        {cameraError ? <VideoOff className="w-6 h-6 text-amber-400" /> : <Camera className="w-6 h-6" />}
                      </div>
                      <div className="space-y-1 max-w-sm mx-auto">
                        <div className="text-sm font-semibold text-white">
                          Khung ngắm Camera AR / LiDAR
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          {cameraError ??
                            'Bật Camera để trải nghiệm khung ngắm thực tế hoặc bấm "Quét mặt bằng nhanh" bên dưới để kiểm thử luồng LiDAR → RoomScanNormalizer.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={startLiveCamera}
                        className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-emerald-400" />
                        Bật Camera thiết bị
                      </button>
                    </div>
                  )}

                  {/* Architectural AR Corner Brackets & Crosshair Overlay */}
                  <div className="absolute inset-4 pointer-events-none">
                    <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-emerald-400/80 rounded-tl-md" />
                    <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-emerald-400/80 rounded-tr-md" />
                    <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-emerald-400/80 rounded-bl-md" />
                    <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-emerald-400/80 rounded-br-md" />

                    {/* Animated LiDAR Sweep Line */}
                    {isScanning && (
                      <div
                        className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_16px_#10b981] transition-all"
                        style={{ top: `${scanProgress}%` }}
                      />
                    )}
                  </div>

                  {/* Scanning Progress Pill */}
                  {isScanning && (
                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-slate-900/90 border border-emerald-500/50 text-white text-xs font-mono font-semibold flex items-center gap-2 shadow-lg">
                      <Sparkles className="w-4 h-4 text-emerald-400 animate-spin" />
                      Đang quét tường & ô cửa... {scanProgress}%
                    </div>
                  )}
                </div>

                {/* Preset Room Selector for Web LiDAR Simulation */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-ink-secondary">
                      Kịch bản phòng quét thử (Web Fallback):
                    </label>
                    <span className="text-[11px] text-ink-muted flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5" />
                      Trên iOS/Android app sẽ gọi RoomPlan/ARCore thật
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {SAMPLE_RAW_SCANS.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => setSelectedSampleId(sample.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          selectedSampleId === sample.id
                            ? 'border-brand-500 bg-brand-500/10'
                            : 'border-surface-border bg-surface-elevated hover:border-brand-500/50'
                        }`}
                      >
                        <div className="text-xs font-semibold text-ink-primary line-clamp-1">
                          {sample.title}
                        </div>
                        <div className="text-[10px] text-ink-muted line-clamp-2 mt-0.5">
                          {sample.subtitle}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStartScan}
                  disabled={isScanning}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md cursor-pointer transition-colors"
                >
                  <ScanLine className="w-4 h-4" />
                  {isScanning
                    ? `Đang xử lý đám mây điểm... ${scanProgress}%`
                    : caps.capability === 'ios_roomplan'
                      ? 'Bắt đầu quét Apple RoomPlan (LiDAR)'
                      : caps.capability === 'android_arcore'
                        ? 'Bắt đầu quét Google ARCore'
                        : 'Quét mặt bằng 3D nhanh (Chạy thử LiDAR + Normalizer)'}
                </button>
              </>
            ) : (
              /* Tab 2: Import Real Apple RoomPlan JSON or Sample Raw Scans */
              <div className="space-y-4">
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-2xl border-2 border-dashed border-surface-border hover:border-brand-500 bg-surface-elevated/50 p-6 text-center cursor-pointer transition-colors space-y-2"
                >
                  <Upload className="w-7 h-7 text-brand-500 mx-auto" />
                  <div className="text-sm font-bold text-ink-primary">
                    Tải file quét Apple RoomPlan (CapturedRoom .json) hoặc Kubo Raw Scan
                  </div>
                  <p className="text-xs text-ink-muted max-w-md mx-auto">
                    Hệ thống tự trích xuất ma trận 4×4 của tường, cửa đi, cửa sổ từ Apple RoomPlan hoặc danh sách tọa độ góc từ ARCore.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleUploadJson}
                    className="hidden"
                  />
                </div>

                {uploadError && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-500 font-medium">
                    {uploadError}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                    Hoặc chọn bộ dữ liệu quét thô có sẵn để kiểm thử Normalizer
                  </div>
                  <div className="space-y-2">
                    {SAMPLE_RAW_SCANS.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => {
                          setActivePayload(sample.payload);
                          setOpts((prev) => ({
                            ...prev,
                            ceilingHeightOverride: sample.payload.defaultCeilingHeight,
                          }));
                        }}
                        className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer ${
                          previewPayload?.label === sample.payload.label
                            ? 'border-brand-500 bg-brand-500/10'
                            : 'border-surface-border bg-surface-elevated/60 hover:border-brand-500/50'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold text-ink-primary">{sample.title}</div>
                          <div className="text-[11px] text-ink-muted mt-0.5">{sample.subtitle}</div>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-1 rounded-md bg-surface-panel border border-surface-border text-ink-secondary shrink-0">
                          {sample.payload.source}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column (5 cols): RoomScanNormalizer Before-vs-After Preview & Settings */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="rounded-2xl border border-surface-border bg-surface-elevated/70 p-3.5 flex-1 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                  <Wand2 className="w-4 h-4 text-brand-500" />
                  RoomScanNormalizer (Trước ↔ Sau)
                </span>
                {normalized && (
                  <span className="text-[11px] font-mono font-semibold text-emerald-500">
                    {totalPreviewArea.toFixed(1)} m²
                  </span>
                )}
              </div>

              {/* Before vs After Mini SVG Plan */}
              <div className="aspect-[4/3] w-full rounded-xl bg-surface-canvas border border-surface-border overflow-hidden relative flex items-center justify-center">
                {normalized ? (
                  <>
                    <svg
                      viewBox={`${previewSvgBounds.minX} ${previewSvgBounds.minY} ${previewSvgBounds.width} ${previewSvgBounds.height}`}
                      className="w-full h-full"
                    >
                      {/* Auto-detected clean rooms */}
                      {normalized.rooms.map((r) => (
                        <polygon
                          key={r.id}
                          points={r.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="#10B981"
                          fillOpacity={0.18}
                        />
                      ))}

                      {/* BEFORE: Raw noisy tilted walls (red dashed) */}
                      {normalized.rawCenteredWalls.map((w, i) => (
                        <line
                          key={`raw-${i}`}
                          x1={w.start.x}
                          y1={w.start.y}
                          x2={w.end.x}
                          y2={w.end.y}
                          stroke="#F43F5E"
                          strokeWidth={0.07}
                          strokeDasharray="0.16 0.12"
                          strokeOpacity={0.75}
                        />
                      ))}

                      {/* AFTER: Clean orthogonal Kubo walls (crisp blue solid) */}
                      {normalized.walls.map((w) => (
                        <line
                          key={w.id}
                          x1={w.start.x}
                          y1={w.start.y}
                          x2={w.end.x}
                          y2={w.end.y}
                          stroke="#3B82F6"
                          strokeWidth={Math.max(0.12, w.thickness)}
                          strokeLinecap="square"
                        />
                      ))}
                    </svg>

                    {/* Legend */}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] px-2 py-1 rounded-lg bg-surface-panel/90 border border-surface-border">
                      <span className="flex items-center gap-1 text-rose-500 font-medium">
                        <span className="w-3 h-0.5 bg-rose-500 inline-block" /> Quét thô (lệch góc)
                      </span>
                      <span className="flex items-center gap-1 text-brand-500 font-semibold">
                        <span className="w-3 h-1 bg-brand-500 inline-block rounded-xs" /> Đã nắn 90° & khép kín
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="text-center p-4 text-xs text-ink-muted space-y-1">
                    <Layers className="w-6 h-6 mx-auto opacity-50" />
                    <div>Bấm "Quét mặt bằng 3D nhanh" để xem kết quả tự động nắn vuông tường</div>
                  </div>
                )}
              </div>

              {/* Normalizer Quick Toggles */}
              <div className="space-y-2 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-ink-secondary">Tự xoay thẳng trục lưới X/Y</span>
                  <input
                    type="checkbox"
                    checked={opts.alignToAxes}
                    onChange={(e) => setOpts((p) => ({ ...p, alignToAxes: e.target.checked }))}
                    className="accent-brand-600 w-4 h-4"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-ink-secondary">Tự nắn tường vuông góc 90° (±10°)</span>
                  <input
                    type="checkbox"
                    checked={opts.orthogonalizeWalls}
                    onChange={(e) => setOpts((p) => ({ ...p, orthogonalizeWalls: e.target.checked }))}
                    className="accent-brand-600 w-4 h-4"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-1">Cao độ trần (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={2.0}
                      max={6.0}
                      value={opts.ceilingHeightOverride ?? 2.8}
                      onChange={(e) =>
                        setOpts((p) => ({
                          ...p,
                          ceilingHeightOverride: Math.max(1.8, Number(e.target.value) || 2.8),
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs font-semibold text-ink-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-1">Khép góc hở (cm)</label>
                    <input
                      type="number"
                      step={5}
                      min={5}
                      max={50}
                      value={Math.round(opts.cornerMergeToleranceM * 100)}
                      onChange={(e) =>
                        setOpts((p) => ({
                          ...p,
                          cornerMergeToleranceM: Math.max(0.05, (Number(e.target.value) || 25) / 100),
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs font-semibold text-ink-primary"
                    />
                  </div>
                </div>
              </div>

              {/* Normalization Telemetry Stats */}
              {normalized && (
                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-surface-border text-[11px]">
                  <div className="px-2 py-1.5 rounded-lg bg-surface-panel">
                    <span className="text-ink-muted">Tường / Cửa:</span>{' '}
                    <strong className="font-mono text-ink-primary">
                      {normalized.stats.outputWallCount} / {normalized.stats.outputOpeningCount}
                    </strong>
                  </div>
                  <div className="px-2 py-1.5 rounded-lg bg-surface-panel">
                    <span className="text-ink-muted">Phòng kín:</span>{' '}
                    <strong className="font-mono text-emerald-500">
                      {normalized.stats.detectedRoomCount} phòng
                    </strong>
                  </div>
                  <div className="px-2 py-1.5 rounded-lg bg-surface-panel">
                    <span className="text-ink-muted">Đã xoay trục:</span>{' '}
                    <strong className="font-mono text-brand-500">
                      {normalized.stats.dominantRotationDeg}°
                    </strong>
                  </div>
                  <div className="px-2 py-1.5 rounded-lg bg-surface-panel">
                    <span className="text-ink-muted">Khép góc hở:</span>{' '}
                    <strong className="font-mono text-amber-500">
                      {normalized.stats.closedCornerClusters} góc
                    </strong>
                  </div>
                </div>
              )}
            </div>

            {/* Apply CTA */}
            <button
              type="button"
              disabled={!normalized || normalized.walls.length === 0}
              onClick={handleApplyToStudio}
              className="w-full h-11 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-lg cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              Dựng vào Kubo 3D & Bóc tách BOQ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
