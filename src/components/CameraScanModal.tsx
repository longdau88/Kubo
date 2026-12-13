import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Compass,
  FileJson,
  Layers,
  Plus,
  RotateCcw,
  ScanLine,
  Smartphone,
  Upload,
  VideoOff,
  Wand2,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import {
  DEFAULT_NORMALIZE_OPTIONS,
  normalizeRoomScan,
  parseUploadedScanJson,
  type NormalizeScanOptions,
  type RawRoomScanPayload,
  type RawScannedWall,
} from '../core/scan/roomScanNormalizer';
import {
  detectScannerCapabilities,
  launchNativeRoomScan,
  type KuboScannerCapabilities,
} from '../native/kuboScannerPlugin';
import { polygonArea, roundToMm } from '../core/geometry/geometryEngine';
import type { Point2D } from '../core/schema/kuboSchema';

type ModalTab = 'camera' | 'import';

interface CapturedSegmentDraft {
  lengthM: number;
  headingDeg: number; // 0 = North (-y), 90 = East (+x), 180 = South (+y), 270 = West (-x)
}

function buildPayloadFromCameraSegments(
  segments: CapturedSegmentDraft[],
  ceilingHeight: number
): RawRoomScanPayload | null {
  if (segments.length === 0) return null;
  const walls: RawScannedWall[] = [];
  let cursor: Point2D = { x: 0, y: 0 };

  segments.forEach((seg, idx) => {
    const rad = ((seg.headingDeg - 90) * Math.PI) / 180;
    const end: Point2D = {
      x: roundToMm(cursor.x + Math.cos(rad) * seg.lengthM),
      y: roundToMm(cursor.y + Math.sin(rad) * seg.lengthM),
    };
    walls.push({
      id: `cam-seg-${idx + 1}`,
      start: { ...cursor },
      end,
      height: ceilingHeight,
      thickness: 0.15,
    });
    cursor = end;
  });

  return {
    source: 'web_camera_ar',
    label: 'Mặt bằng đo bằng Camera',
    capturedAt: new Date().toISOString(),
    defaultCeilingHeight: ceilingHeight,
    walls,
    openings: [],
  };
}

export const CameraScanModal: React.FC = () => {
  const { scanModalOpen, setScanModalOpen, applyNormalizedScan, displayUnit, activeCeilingHeight } =
    useKuboStore(
      useShallow((s) => ({
        scanModalOpen: s.scanModalOpen,
        setScanModalOpen: s.setScanModalOpen,
        applyNormalizedScan: s.applyNormalizedScan,
        displayUnit: s.project.displayUnit,
        activeCeilingHeight: getActiveFloor(s.project, s.activeFloorIndex).defaultCeilingHeight,
      }))
    );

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
  const [isNativeScanning, setIsNativeScanning] = useState(false);

  // Real camera-assisted heading + measured distance capture (zero mock presets)
  const [compassHeading, setCompassHeading] = useState<number>(0);
  const [hasCompass, setHasCompass] = useState(false);
  const [segmentLengthInput, setSegmentLengthInput] = useState(displayUnit === 'mm' ? '4000' : '4.0');
  const [manualAngleInput, setManualAngleInput] = useState('90');
  const [capturedSegments, setCapturedSegments] = useState<CapturedSegmentDraft[]>([]);
  const prevUnitRef = useRef(displayUnit);

  // Uploaded real scan JSON payload (Apple RoomPlan CapturedRoom / ARCore / Kubo Raw Scan)
  const [uploadedPayload, setUploadedPayload] = useState<RawRoomScanPayload | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // RoomScanNormalizer options
  const [opts, setOpts] = useState<NormalizeScanOptions>({
    ...DEFAULT_NORMALIZE_OPTIONS,
    ceilingHeightOverride: activeCeilingHeight,
  });

  useEffect(() => {
    if (prevUnitRef.current === displayUnit) return;
    const prevUnit = prevUnitRef.current;
    prevUnitRef.current = displayUnit;
    setSegmentLengthInput((prev) => {
      const n = parseFloat(prev);
      if (!Number.isFinite(n) || n <= 0) {
        return displayUnit === 'mm' ? '4000' : '4.0';
      }
      if (prevUnit === 'm' && displayUnit === 'mm') return String(Math.round(n * 1000));
      if (prevUnit === 'mm' && displayUnit === 'm') return String(Number((n / 1000).toFixed(3)));
      return prev;
    });
  }, [displayUnit]);

  useEffect(() => {
    if (!scanModalOpen) {
      // Reset transient modal state on close so reopen always starts fresh
      setTab('camera');
      setCameraError(null);
      setUploadedPayload(null);
      setUploadError(null);
      setUploadedFileName(null);
      setCapturedSegments([]);
      setManualAngleInput('90');
      setSegmentLengthInput(displayUnit === 'mm' ? '4000' : '4.0');
      return;
    }
    setOpts({
      ...DEFAULT_NORMALIZE_OPTIONS,
      ceilingHeightOverride: activeCeilingHeight,
    });
    let cancelled = false;
    detectScannerCapabilities()
      .then((nextCaps) => {
        if (!cancelled) setCaps(nextCaps);
      })
      .catch(() => {
        // Keep safe web_fallback capabilities
      });
    return () => {
      cancelled = true;
    };
  }, [scanModalOpen, activeCeilingHeight, displayUnit]);

  // Listen to real device compass (DeviceOrientation) on phones/tablets when camera tab is open
  useEffect(() => {
    if (!scanModalOpen || tab !== 'camera') return;
    const onOrient = (e: DeviceOrientationEvent) => {
      if (typeof e.alpha === 'number' && !Number.isNaN(e.alpha)) {
        const heading = Math.round((360 - e.alpha) % 360);
        setCompassHeading(heading);
        setHasCompass(true);
      }
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [scanModalOpen, tab]);

  const cameraSessionRef = useRef(0);
  const cameraAllowedRef = useRef(false);
  cameraAllowedRef.current = scanModalOpen && tab === 'camera';

  const stopCameraStream = () => {
    cameraSessionRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  // Clean up live camera stream when closing modal, switching tabs, OR unmounting
  useEffect(() => {
    if (!scanModalOpen || tab !== 'camera') {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [scanModalOpen, tab]);

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt hiện tại không hỗ trợ API mở Camera (WebRTC).');
      return;
    }
    stopCameraStream();
    const sessionId = ++cameraSessionRef.current;
    let acquiredStream: MediaStream | null = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
      acquiredStream = stream;
      // Guard against modal closing, tab switching, unmounting, or newer request while awaiting permission
      if (sessionId !== cameraSessionRef.current || !cameraAllowedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if (sessionId !== cameraSessionRef.current || !cameraAllowedRef.current) {
        stopCameraStream();
        return;
      }
      setCameraActive(true);
    } catch {
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((t) => t.stop());
      }
      if (streamRef.current === acquiredStream) {
        streamRef.current = null;
      }
      if (sessionId === cameraSessionRef.current) {
        setCameraActive(false);
        setCameraError(
          'Không thể mở Camera (chưa cấp quyền, không có camera, hoặc đang chạy trên HTTP không bảo mật).'
        );
      }
    }
  };

  const handleNativeScan = async () => {
    setCameraError(null);
    try {
      setIsNativeScanning(true);
      const nativeResult = await launchNativeRoomScan({
        defaultCeilingHeight: opts.ceilingHeightOverride ?? 2.8,
        preferLidar: caps.hasLidar,
      });
      setUploadedPayload(nativeResult);
      setUploadedFileName(
        caps.capability === 'ios_roomplan' ? 'Apple RoomPlan (LiDAR)' : 'Google ARCore'
      );
      setOpts((prev) => ({ ...prev, ceilingHeightOverride: nativeResult.defaultCeilingHeight }));
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Không thể khởi chạy cảm biến LiDAR / ARCore.'
      );
    } finally {
      setIsNativeScanning(false);
    }
  };

  const handleRecordCameraWall = () => {
    const rawLen = parseFloat(segmentLengthInput);
    if (!Number.isFinite(rawLen) || rawLen <= 0) return;
    const lenM = displayUnit === 'mm' ? rawLen / 1000 : rawLen;
    if (lenM < 0.2 || lenM > 100) return;
    const heading = hasCompass ? compassHeading : (parseFloat(manualAngleInput) || 0) % 360;
    const nextSegs = [...capturedSegments, { lengthM: roundToMm(lenM), headingDeg: heading }];
    setCapturedSegments(nextSegs);
    // Advance default manual heading by +90 deg clockwise for fast rectangular room capture
    if (!hasCompass) {
      setManualAngleInput(String((heading + 90) % 360));
    }
  };

  const handleUploadJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseUploadedScanJson(String(reader.result ?? ''));
      if (parsed.ok) {
        setUploadError(null);
        setUploadedPayload(parsed.payload);
        setUploadedFileName(file.name);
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

  const activePayload: RawRoomScanPayload | null = useMemo(() => {
    if (tab === 'import') return uploadedPayload;
    if (uploadedPayload && (caps.capability === 'ios_roomplan' || caps.capability === 'android_arcore')) {
      return uploadedPayload;
    }
    return buildPayloadFromCameraSegments(
      capturedSegments,
      opts.ceilingHeightOverride ?? 2.8
    );
  }, [tab, uploadedPayload, caps.capability, capturedSegments, opts.ceilingHeightOverride]);

  const normalized = useMemo(() => {
    if (!activePayload) return null;
    return normalizeRoomScan(activePayload, opts);
  }, [activePayload, opts]);

  const totalPreviewArea = useMemo(() => {
    if (!normalized) return 0;
    return normalized.rooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0);
  }, [normalized]);

  if (!scanModalOpen) return null;

  const previewSvgBounds = (() => {
    if (!normalized) return { minX: -4, minY: -4, width: 8, height: 8 };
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
    applyNormalizedScan(normalized, activePayload?.label);
    setCapturedSegments([]);
  };

  const isNativeCapable =
    caps.capability === 'ios_roomplan' || caps.capability === 'android_arcore';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setScanModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-4xl max-h-[94dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Mobile Grab Handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-surface-border" />
        </div>
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <ScanLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink-primary flex items-center gap-2 flex-wrap">
                Quét Camera dựng 3D
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-brand-500/15 text-brand-500">
                  {caps.capability === 'ios_roomplan'
                    ? 'iOS LiDAR RoomPlan'
                    : caps.capability === 'android_arcore'
                      ? 'Android ARCore'
                      : 'Web Camera & Nhập file quét'}
                </span>
              </h2>
              <p className="text-xs text-ink-muted truncate">
                Thu thập trực tiếp từ Camera / cảm biến thiết bị hoặc tải file quét LiDAR RoomPlan thật (`.json`).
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
            <span>Camera thiết bị</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`h-9 px-4 rounded-xl text-xs font-semibold flex items-center gap-2 border cursor-pointer transition-colors ${
              tab === 'import'
                ? 'bg-brand-600 text-white border-brand-600'
                : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
            }`}
          >
            <FileJson className="w-4 h-4" />
            <span>Nhập file quét RoomPlan / AR (.json)</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column (7 cols): Live Camera OR Real JSON File Upload */}
          <div className="lg:col-span-7 space-y-4">
            {tab === 'camera' ? (
              <>
                {/* Live Camera Viewfinder */}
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
                        {cameraError ? (
                          <VideoOff className="w-6 h-6 text-amber-400" />
                        ) : (
                          <Camera className="w-6 h-6" />
                        )}
                      </div>
                      <div className="space-y-1 max-w-sm mx-auto">
                        <div className="text-sm font-semibold text-white">
                          Khung ngắm Camera thực địa
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          {cameraError ??
                            'Bật Camera thiết bị để ngắm trực tiếp các bức tường công trình và ghi nhận chiều dài + góc hướng từng đoạn.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={startLiveCamera}
                        className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                      >
                        <Camera className="w-4 h-4" />
                        Bật Camera thật
                      </button>
                    </div>
                  )}

                  {/* Crosshair & Live Compass Overlay */}
                  <div className="absolute inset-4 pointer-events-none">
                    <div className="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-emerald-400/80 rounded-tl-md" />
                    <div className="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-emerald-400/80 rounded-tr-md" />
                    <div className="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-emerald-400/80 rounded-bl-md" />
                    <div className="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-emerald-400/80 rounded-br-md" />
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5">
                      <div className="absolute top-1/2 inset-x-0 h-px bg-emerald-400/80" />
                      <div className="absolute left-1/2 inset-y-0 w-px bg-emerald-400/80" />
                    </div>
                  </div>

                  {hasCompass && (
                    <div className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-700 text-[11px] font-mono text-emerald-400 flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5" />
                      La bàn: {compassHeading}°
                    </div>
                  )}
                </div>

                {/* Native LiDAR / ARCore Trigger OR Real Web Camera Wall-by-Wall Capture */}
                {isNativeCapable ? (
                  <button
                    type="button"
                    onClick={handleNativeScan}
                    disabled={isNativeScanning}
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md cursor-pointer"
                  >
                    <ScanLine className="w-4 h-4" />
                    {isNativeScanning
                      ? 'Đang mở cảm biến AR Native...'
                      : caps.capability === 'ios_roomplan'
                        ? 'Mở Apple RoomPlan (Quét LiDAR thật)'
                        : 'Mở Google ARCore (Chấm góc AR thật)'}
                  </button>
                ) : (
                  <div className="rounded-xl border border-surface-border bg-surface-elevated/70 p-3.5 space-y-3">
                    <div className="flex items-start gap-2 text-[11px] text-ink-secondary">
                      <Smartphone className="w-4 h-4 text-brand-500 shrink-0 mt-0.5" />
                      <span>
                        <strong>Chế độ đo trực tiếp theo Camera (Web):</strong> Ngắm camera dọc theo từng bức tường thật, nhập chiều dài đo được và góc hướng (tự lấy la bàn điện thoại nếu có), bấm <strong>Ghi đoạn tường</strong>.
                        <span className="text-ink-muted"> (Quét LiDAR tự động cần bản App iOS/Android Capacitor.)</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-5">
                        <label className="block text-[10px] text-ink-muted mb-1">
                          Chiều dài tường ({displayUnit})
                        </label>
                        <input
                          type="number"
                          step={displayUnit === 'mm' ? 100 : 0.1}
                          min={displayUnit === 'mm' ? 200 : 0.2}
                          value={segmentLengthInput}
                          onChange={(e) => setSegmentLengthInput(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs font-semibold text-ink-primary"
                        />
                      </div>

                      <div className="col-span-3">
                        <label className="block text-[10px] text-ink-muted mb-1">
                          Góc hướng (°)
                        </label>
                        <input
                          type="number"
                          step={15}
                          value={hasCompass ? compassHeading : manualAngleInput}
                          disabled={hasCompass}
                          onChange={(e) => setManualAngleInput(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs font-semibold text-ink-primary disabled:opacity-70"
                        />
                      </div>

                      <div className="col-span-4 flex gap-1.5">
                        <button
                          type="button"
                          onClick={handleRecordCameraWall}
                          className="flex-1 h-9 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Ghi tường
                        </button>
                        {capturedSegments.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setCapturedSegments([])}
                            title="Xóa các đoạn vừa ghi"
                            className="h-9 w-9 rounded-lg border border-surface-border bg-surface-panel hover:text-rose-500 flex items-center justify-center cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {capturedSegments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {capturedSegments.map((seg, i) => (
                          <span
                            key={i}
                            className="text-[10px] font-mono px-2 py-1 rounded-md bg-surface-panel border border-surface-border text-ink-secondary"
                          >
                            #{i + 1}: {seg.lengthM}m @ {seg.headingDeg}°
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* Tab 2: Real File Upload ONLY (No built-in mock scenarios) */
              <div className="space-y-4">
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-2xl border-2 border-dashed border-surface-border hover:border-brand-500 bg-surface-elevated/50 p-8 text-center cursor-pointer transition-colors space-y-2.5"
                >
                  <Upload className="w-8 h-8 text-brand-500 mx-auto" />
                  <div className="text-sm font-bold text-ink-primary">
                    Chọn file quét thực tế (.json) từ thiết bị
                  </div>
                  <p className="text-xs text-ink-muted max-w-md mx-auto leading-relaxed">
                    Hỗ trợ trực tiếp file JSON xuất từ <strong>Apple RoomPlan (CapturedRoom)</strong>, dữ liệu tọa độ góc từ <strong>ARCore</strong>, hoặc file <strong>Kubo Raw Scan</strong>.
                  </p>
                  {uploadedFileName && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-500 text-xs font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Đã nạp: {uploadedFileName}
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleUploadJson}
                    className="hidden"
                  />
                </div>

                {uploadError && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-500 font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{uploadError}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column (5 cols): RoomScanNormalizer Before-vs-After Preview & Settings */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="rounded-2xl border border-surface-border bg-surface-elevated/70 p-3.5 flex-1 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                  <Wand2 className="w-4 h-4 text-brand-500" />
                  Chuẩn hóa dữ liệu quét (Normalizer)
                </span>
                {normalized && (
                  <span className="text-[11px] font-mono font-semibold text-emerald-500">
                    {totalPreviewArea.toFixed(1)} m²
                  </span>
                )}
              </div>

              {/* Before vs After Mini SVG Plan */}
              <div className="aspect-[4/3] w-full rounded-xl bg-surface-canvas border border-surface-border overflow-hidden relative flex items-center justify-center">
                {normalized && normalized.walls.length > 0 ? (
                  <>
                    <svg
                      viewBox={`${previewSvgBounds.minX} ${previewSvgBounds.minY} ${previewSvgBounds.width} ${previewSvgBounds.height}`}
                      className="w-full h-full"
                    >
                      {normalized.rooms.map((r) => (
                        <polygon
                          key={r.id}
                          points={r.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="#10B981"
                          fillOpacity={0.18}
                        />
                      ))}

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

                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] px-2 py-1 rounded-lg bg-surface-panel/90 border border-surface-border">
                      <span className="flex items-center gap-1 text-rose-500 font-medium">
                        <span className="w-3 h-0.5 bg-rose-500 inline-block" /> Dữ liệu thô
                      </span>
                      <span className="flex items-center gap-1 text-brand-500 font-semibold">
                        <span className="w-3 h-1 bg-brand-500 inline-block rounded-xs" /> Đã nắn 90° & khép kín
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="text-center p-4 text-xs text-ink-muted space-y-1.5">
                    <Layers className="w-6 h-6 mx-auto opacity-50" />
                    <div>Chưa có dữ liệu quét</div>
                    <div className="text-[11px] opacity-80">
                      Ghi các đoạn tường bằng Camera hoặc tải file quét `.json` thực tế để xem bản xem trước.
                    </div>
                  </div>
                )}
              </div>

              {/* Normalizer Controls */}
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
                    onChange={(e) =>
                      setOpts((p) => ({ ...p, orthogonalizeWalls: e.target.checked }))
                    }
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

              {/* Stats */}
              {normalized && normalized.walls.length > 0 && (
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
