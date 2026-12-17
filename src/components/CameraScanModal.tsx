import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Compass,
  Crosshair,
  DoorOpen,
  FileJson,
  Layers,
  Plus,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Square,
  Undo2,
  Unlink,
  Upload,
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
} from '../core/scan/roomScanNormalizer';
import {
  appendCornerToArSession,
  buildRawScanPayloadFromArSession,
  createInitialArSession,
  deviceOrientationToPoseEuler,
  type ArCameraPose,
  type ArFloorHitResult,
  type ArScannedOpening,
  type ArSessionState,
  type ArWallHitResult,
} from '../core/scan/liveCameraArEngine';
import {
  detectScannerCapabilities,
  launchNativeRoomScan,
  type KuboScannerCapabilities,
} from '../native/kuboScannerPlugin';
import { polygonArea, roundToMm, wallLength } from '../core/geometry/geometryEngine';
import { LiveArCameraViewport, type ArScanActionMode } from './LiveArCameraViewport';

type ModalTab = 'camera' | 'import';

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

const DEFAULT_POSE: ArCameraPose = {
  x: 0,
  y: 1.55,
  z: 0,
  yawRad: 0,
  pitchRad: -0.44, // ~25° looking down toward floor corners (~3.3m ahead)
  rollRad: 0,
  fovDeg: 62,
};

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

  // Live AR 3D Camera Pose + Gyro state
  const [pose, setPose] = useState<ArCameraPose>(DEFAULT_POSE);
  const [gyroEnabled, setGyroEnabled] = useState(true);
  const [gyroActive, setGyroActive] = useState(false);
  const zeroYawRef = useRef<number | null>(null);
  const rawYawRef = useRef<number>(0);

  // Live AR Scan Session (walls, openings, active corner chain + undo stack)
  const [scanMode, setScanMode] = useState<ArScanActionMode>('corner');
  const [session, setSession] = useState<ArSessionState>(createInitialArSession);
  const [sessionHistory, setSessionHistory] = useState<ArSessionState[]>([]);
  const [orthoSnap, setOrthoSnap] = useState(true);
  const [pointCloudEnabled, setPointCloudEnabled] = useState(true);
  const [pointCloudResetNonce, setPointCloudResetNonce] = useState(0);
  const [showNormalizerPanel, setShowNormalizerPanel] = useState(false);
  const [showManualMeasureBar, setShowManualMeasureBar] = useState(false);
  const [manualLenInput, setManualLenInput] = useState(displayUnit === 'mm' ? '4000' : '4.0');
  const [liveAim, setLiveAim] = useState<{
    floorHit: ArFloorHitResult;
    wallHit: ArWallHitResult | null;
    scannedPointCount: number;
  }>({
    floorHit: { hit: false, point: null, distanceM: 0, snappedCorner: null, closesLoop: false },
    wallHit: null,
    scannedPointCount: 0,
  });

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

  const ceilingHeight = opts.ceilingHeightOverride ?? activeCeilingHeight ?? 2.8;

  // Reset modal state cleanly on close / init on open
  useEffect(() => {
    if (!scanModalOpen) {
      setTab('camera');
      setCameraError(null);
      setUploadedPayload(null);
      setUploadError(null);
      setUploadedFileName(null);
      setSession(createInitialArSession());
      setSessionHistory([]);
      setPose(DEFAULT_POSE);
      setGyroActive(false);
      zeroYawRef.current = null;
      setScanMode('corner');
      setShowNormalizerPanel(false);
      setShowManualMeasureBar(false);
      setPointCloudResetNonce((n) => n + 1);
      return;
    }
    setOpts({
      ...DEFAULT_NORMALIZE_OPTIONS,
      ceilingHeightOverride: activeCeilingHeight,
    });
    setManualLenInput(displayUnit === 'mm' ? '4000' : '4.0');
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

  // Listen to real device gyroscope (DeviceOrientationEvent) when gyroEnabled is ON
  useEffect(() => {
    if (!scanModalOpen || tab !== 'camera' || !gyroEnabled) {
      setGyroActive(false);
      return;
    }
    const onOrient = (e: DeviceOrientationEvent) => {
      const ev = e as DeviceOrientationEventWithPermission;
      if (
        typeof ev.alpha !== 'number' ||
        typeof ev.beta !== 'number' ||
        typeof ev.gamma !== 'number' ||
        Number.isNaN(ev.alpha) ||
        Number.isNaN(ev.beta) ||
        Number.isNaN(ev.gamma)
      ) {
        return;
      }
      const screenAngle =
        typeof window.screen?.orientation?.angle === 'number'
          ? window.screen.orientation.angle
          : 0;
      const rawEuler = deviceOrientationToPoseEuler(ev.alpha, ev.beta, ev.gamma, screenAngle, 0);
      rawYawRef.current = rawEuler.yawRad;
      if (zeroYawRef.current === null) {
        zeroYawRef.current = rawEuler.yawRad;
      }
      const calEuler = deviceOrientationToPoseEuler(
        ev.alpha,
        ev.beta,
        ev.gamma,
        screenAngle,
        zeroYawRef.current
      );
      setGyroActive(true);
      setPose((prev) => ({
        ...prev,
        // Light low-pass smoothing so AR walls stay rock-steady without jitter
        yawRad: prev.yawRad + (calEuler.yawRad - prev.yawRad) * 0.35,
        pitchRad: prev.pitchRad + (calEuler.pitchRad - prev.pitchRad) * 0.35,
        rollRad: prev.rollRad + (calEuler.rollRad - prev.rollRad) * 0.35,
      }));
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [scanModalOpen, tab, gyroEnabled]);

  const requestIosGyroAndCalibrate = async () => {
    try {
      const DevOrient = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DevOrient?.requestPermission === 'function') {
        const res = await DevOrient.requestPermission();
        if (res !== 'granted') return;
      }
    } catch {
      // Non-iOS or permission denied
    }
    zeroYawRef.current = rawYawRef.current;
    setGyroEnabled(true);
    setPose((prev) => ({ ...prev, yawRad: 0 }));
  };

  // WebRTC Camera lifecycle management
  const cameraSessionRef = useRef(0);
  const cameraAllowedRef = useRef(false);
  cameraAllowedRef.current = scanModalOpen && tab === 'camera';

  const stopCameraStream = useCallback(() => {
    cameraSessionRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startLiveCamera = useCallback(async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt không hỗ trợ mở Camera WebRTC.');
      return;
    }
    stopCameraStream();
    const sessionId = ++cameraSessionRef.current;
    let acquiredStream: MediaStream | null = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      acquiredStream = stream;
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
        setCameraError('Không thể mở Camera (chưa cấp quyền hoặc không có webcam).');
      }
    }
  }, [stopCameraStream]);

  // Auto-open live camera when entering camera tab, and cleanly release on exit
  useEffect(() => {
    if (scanModalOpen && tab === 'camera') {
      void startLiveCamera();
    } else {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [scanModalOpen, tab, startLiveCamera, stopCameraStream]);

  // AR Session Mutation Helpers
  const pushSessionState = useCallback((nextState: ArSessionState) => {
    setSession((prev) => {
      setSessionHistory((h) => [...h.slice(-29), prev]);
      return nextState;
    });
  }, []);

  const handlePlaceFloorCorner = useCallback(
    (hit: ArFloorHitResult) => {
      if (!hit.hit || !hit.point) return;
      const res = appendCornerToArSession(session, hit.point, {
        ceilingHeight,
        thickness: 0.15,
        closesLoop: hit.closesLoop,
      });
      if (res.next !== session) {
        pushSessionState(res.next);
      }
    },
    [session, ceilingHeight, pushSessionState]
  );

  const handlePlaceWallOpening = useCallback(
    (hit: ArWallHitResult, type: 'door' | 'window') => {
      const wLen = wallLength(hit.wall);
      const width = type === 'door' ? 0.9 : 1.4;
      if (wLen < width + 0.15) return;
      const clampedOff = roundToMm(
        Math.max(width / 2 + 0.08, Math.min(wLen - width / 2 - 0.08, hit.offsetFromStart))
      );
      const sillHeight = type === 'door' ? 0 : 0.9;
      const height =
        type === 'door'
          ? roundToMm(Math.min(2.15, hit.wall.height - 0.1))
          : roundToMm(Math.min(1.3, hit.wall.height - sillHeight - 0.1));
      const newOp: ArScannedOpening = {
        id: `ar-op-${Date.now()}-${session.openings.length + 1}`,
        wallId: hit.wall.id,
        type,
        offsetFromStart: clampedOff,
        width,
        height,
        sillHeight,
      };
      pushSessionState({
        ...session,
        openings: [...session.openings, newOp],
      });
    },
    [session, pushSessionState]
  );

  const handlePrimaryShutter = () => {
    if (scanMode === 'corner') {
      if (liveAim.floorHit.hit) {
        handlePlaceFloorCorner(liveAim.floorHit);
      }
    } else if (liveAim.wallHit) {
      handlePlaceWallOpening(liveAim.wallHit, scanMode);
    }
  };

  // Quick exact-length wall extension along current camera heading (for hybrid laser + camera workflow)
  const handleAddExactWallAlongHeading = () => {
    const raw = parseFloat(manualLenInput);
    if (!Number.isFinite(raw) || raw <= 0) return;
    const lenM = displayUnit === 'mm' ? raw / 1000 : raw;
    if (lenM < 0.2 || lenM > 100) return;

    const anchor = session.activeAnchor ?? liveAim.floorHit.point ?? { x: 0, y: -2.5 };
    const fx = -Math.sin(pose.yawRad);
    const fz = -Math.cos(pose.yawRad);
    const endPt = {
      x: roundToMm(anchor.x + fx * lenM),
      y: roundToMm(anchor.y + fz * lenM),
    };

    if (!session.activeAnchor) {
      const s1 = appendCornerToArSession(session, anchor, { ceilingHeight });
      const s2 = appendCornerToArSession(s1.next, endPt, { ceilingHeight });
      pushSessionState(s2.next);
    } else {
      const s2 = appendCornerToArSession(session, endPt, { ceilingHeight });
      pushSessionState(s2.next);
    }
  };

  const handleUndoScan = () => {
    if (sessionHistory.length === 0) return;
    const previous = sessionHistory[sessionHistory.length - 1];
    setSessionHistory((h) => h.slice(0, -1));
    setSession(previous);
  };

  const handleBreakChain = () => {
    if (!session.activeAnchor) return;
    pushSessionState({
      ...session,
      activeAnchor: null,
      chainStart: null,
      chainSegmentCount: 0,
    });
  };

  const handleResetScan = () => {
    setSessionHistory([]);
    setSession(createInitialArSession());
    setPointCloudResetNonce((n) => n + 1);
  };

  const handleNativeScan = async () => {
    setCameraError(null);
    try {
      setIsNativeScanning(true);
      const nativeResult = await launchNativeRoomScan({
        defaultCeilingHeight: ceilingHeight,
        preferLidar: caps.hasLidar,
      });
      setUploadedPayload(nativeResult);
      setUploadedFileName(
        caps.capability === 'ios_roomplan' ? 'Apple RoomPlan (LiDAR)' : 'Google ARCore'
      );
      setOpts((prev) => ({ ...prev, ceilingHeightOverride: nativeResult.defaultCeilingHeight }));
      setShowNormalizerPanel(true);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Không thể khởi chạy cảm biến LiDAR / ARCore.'
      );
    } finally {
      setIsNativeScanning(false);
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

  // Build normalized payload from either Live AR Session OR Uploaded/Native RoomPlan JSON
  const activePayload: RawRoomScanPayload | null = useMemo(() => {
    if (tab === 'import') return uploadedPayload;
    if (uploadedPayload && (caps.capability === 'ios_roomplan' || caps.capability === 'android_arcore')) {
      return uploadedPayload;
    }
    return buildRawScanPayloadFromArSession(session.walls, session.openings, ceilingHeight);
  }, [tab, uploadedPayload, caps.capability, session.walls, session.openings, ceilingHeight]);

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
    stopCameraStream();
    applyNormalizedScan(normalized, activePayload?.label);
  };

  const isNativeCapable =
    caps.capability === 'ios_roomplan' || caps.capability === 'android_arcore';

  const canCaptureNow =
    scanMode === 'corner' ? liveAim.floorHit.hit : Boolean(liveAim.wallHit);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setScanModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-6xl h-[96dvh] sm:h-[92dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <ScanLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-ink-primary flex items-center gap-2 flex-wrap">
                <span>Quét Camera AR dựng 3D trực tiếp</span>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
                  {caps.capability === 'ios_roomplan'
                    ? 'iOS LiDAR RoomPlan'
                    : caps.capability === 'android_arcore'
                      ? 'Android ARCore'
                      : 'AR Live 3D Overlay'}
                </span>
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Quét đến đâu dựng khối 3D ngay trong khung hình camera — kết thúc chuyển thẳng mô hình vào không gian 3D.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:flex items-center gap-1 bg-surface-elevated p-0.5 rounded-xl border border-surface-border">
              <button
                type="button"
                onClick={() => setTab('camera')}
                className={`h-7 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  tab === 'camera'
                    ? 'bg-emerald-600 text-white'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <Camera className="w-3.5 h-3.5" /> Quét AR Live
              </button>
              <button
                type="button"
                onClick={() => setTab('import')}
                className={`h-7 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  tab === 'import'
                    ? 'bg-brand-600 text-white'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <FileJson className="w-3.5 h-3.5" /> Nhập file (.json)
              </button>
            </div>

            <button
              type="button"
              onClick={() => setScanModalOpen(false)}
              className="h-9 w-9 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Tab Switcher */}
        <div className="sm:hidden px-4 pt-2 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`flex-1 h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
              tab === 'camera'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-surface-elevated text-ink-secondary border-surface-border'
            }`}
          >
            <Camera className="w-3.5 h-3.5" /> Quét AR Live
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`flex-1 h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
              tab === 'import'
                ? 'bg-brand-600 text-white border-brand-600'
                : 'bg-surface-elevated text-ink-secondary border-surface-border'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" /> Nhập file (.json)
          </button>
        </div>

        {/* Body */}
        {tab === 'camera' ? (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Main Live AR Camera 3D Scanner Column */}
            <div className="flex-1 min-h-0 flex flex-col p-3 sm:p-4 gap-3 overflow-hidden">
              {/* Compact AR Calibration & Height Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-elevated border border-surface-border text-[11px]">
                    <span className="text-ink-muted">Cao trần:</span>
                    <input
                      type="number"
                      step={0.1}
                      min={1.8}
                      max={15.0}
                      value={ceilingHeight}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isFinite(v)) return;
                        setOpts((p) => ({ ...p, ceilingHeightOverride: Math.max(1.8, Math.min(15, v)) }));
                      }}
                      className="w-12 bg-transparent font-mono font-bold text-ink-primary text-right focus:outline-none"
                    />
                    <span className="text-ink-muted font-mono">m</span>
                  </div>

                  <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-elevated border border-surface-border text-[11px]" title="Độ cao cầm điện thoại / mắt nhìn so với mặt sàn (dùng để tính khoảng cách sàn chính xác)">
                    <span className="text-ink-muted">Cao máy:</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.8}
                      max={2.4}
                      value={pose.y}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isFinite(v)) return;
                        setPose((p) => ({ ...p, y: Math.max(0.8, Math.min(2.4, v)) }));
                      }}
                      className="w-12 bg-transparent font-mono font-bold text-ink-primary text-right focus:outline-none"
                    />
                    <span className="text-ink-muted font-mono">m</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setOrthoSnap((v) => !v)}
                    className={`h-7 px-2 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                      orthoSnap
                        ? 'bg-brand-600 text-white border-brand-500'
                        : 'bg-surface-elevated text-ink-secondary border-surface-border'
                    }`}
                  >
                    Bắt vuông 90°
                  </button>

                  <button
                    type="button"
                    onClick={() => setPointCloudEnabled((v) => !v)}
                    title="Hiển thị đám mây điểm cấu trúc trích xuất trực tiếp từ khung hình camera"
                    className={`h-7 px-2 rounded-lg text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-colors ${
                      pointCloudEnabled
                        ? 'bg-sky-600/20 text-sky-400 border-sky-500/40'
                        : 'bg-surface-elevated text-ink-secondary border-surface-border'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span className="hidden sm:inline">Điểm quét</span>
                    {liveAim.scannedPointCount > 0 && (
                      <span className="font-mono text-[10px]">({liveAim.scannedPointCount})</span>
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void requestIosGyroAndCalibrate()}
                    title="Kích hoạt cảm biến xoay điện thoại (Gyro) & đặt lại hướng 0°"
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-colors ${
                      gyroActive
                        ? 'bg-emerald-600/20 text-emerald-400 border-emerald-500/40'
                        : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>{gyroActive ? 'Đặt lại 0°' : 'Gyro 0°'}</span>
                  </button>

                  {isNativeCapable && (
                    <button
                      type="button"
                      onClick={() => void handleNativeScan()}
                      disabled={isNativeScanning}
                      className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <ScanLine className="w-3.5 h-3.5" />
                      <span>{caps.capability === 'ios_roomplan' ? 'RoomPlan LiDAR' : 'ARCore'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowNormalizerPanel((v) => !v)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-colors ${
                      showNormalizerPanel
                        ? 'bg-brand-600 text-white border-brand-500'
                        : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Chuẩn hóa</span>
                  </button>
                </div>
              </div>

              {/* Full-Size Live AR Camera + 60fps 3D Overlay Viewport */}
              <div className="flex-1 min-h-0">
                <LiveArCameraViewport
                  videoRef={videoRef}
                  cameraActive={cameraActive}
                  cameraError={cameraError}
                  onStartCamera={() => void startLiveCamera()}
                  pose={pose}
                  onPoseChange={setPose}
                  gyroActive={gyroActive}
                  mode={scanMode}
                  walls={session.walls}
                  openings={session.openings}
                  activeAnchor={session.activeAnchor}
                  chainStart={session.chainStart}
                  chainSegmentCount={session.chainSegmentCount}
                  ceilingHeight={ceilingHeight}
                  orthoSnap={orthoSnap}
                  pointCloudEnabled={pointCloudEnabled}
                  pointCloudResetNonce={pointCloudResetNonce}
                  onLiveAimUpdate={setLiveAim}
                  onTapFloorPoint={handlePlaceFloorCorner}
                  onTapWallOpening={handlePlaceWallOpening}
                />
              </div>

              {/* Optional Quick Manual Distance Bar along current camera heading */}
              {showManualMeasureBar && (
                <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-surface-elevated border border-surface-border text-xs">
                  <span className="text-ink-secondary font-semibold">Nhập nhanh chiều dài theo hướng ngắm camera:</span>
                  <input
                    type="number"
                    step={displayUnit === 'mm' ? 100 : 0.1}
                    min={displayUnit === 'mm' ? 200 : 0.2}
                    value={manualLenInput}
                    onChange={(e) => setManualLenInput(e.target.value)}
                    className="w-24 h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono font-bold text-ink-primary"
                  />
                  <span className="text-ink-muted font-mono">{displayUnit}</span>
                  <button
                    type="button"
                    onClick={handleAddExactWallAlongHeading}
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Dựng đoạn tường
                  </button>
                </div>
              )}

              {/* Bottom AR Scanner Dock (Polycam / RoomPlan style) */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pt-1">
                {/* Left: Scan Target Mode Switcher */}
                <div className="flex items-center gap-1 bg-surface-elevated p-1 rounded-xl border border-surface-border">
                  <button
                    type="button"
                    onClick={() => setScanMode('corner')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      scanMode === 'corner'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Góc tường</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanMode('door')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      scanMode === 'door'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <DoorOpen className="w-3.5 h-3.5" />
                    <span>Cửa đi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanMode('window')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      scanMode === 'window'
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Cửa sổ</span>
                  </button>
                </div>

                {/* Center: Primary Shutter Capture Button */}
                <button
                  type="button"
                  onClick={handlePrimaryShutter}
                  disabled={!canCaptureNow}
                  className={`h-11 px-5 rounded-2xl text-xs sm:text-sm font-bold flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-95 ${
                    scanMode === 'corner' && liveAim.floorHit.closesLoop
                      ? 'bg-emerald-500 hover:bg-emerald-600 text-white ring-2 ring-emerald-300/60'
                      : scanMode === 'door'
                        ? 'bg-amber-600 hover:bg-amber-700 text-white'
                        : scanMode === 'window'
                          ? 'bg-sky-600 hover:bg-sky-700 text-white'
                          : 'bg-brand-600 hover:bg-brand-700 text-white'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {scanMode === 'corner'
                      ? liveAim.floorHit.closesLoop
                        ? 'Khép kín phòng ✓'
                        : session.activeAnchor
                          ? 'Chấm góc tiếp (+ Tường 3D)'
                          : 'Chấm góc tường #1'
                      : scanMode === 'door'
                        ? 'Đặt Cửa đi lên tường'
                        : 'Đặt Cửa sổ lên tường'}
                  </span>
                </button>

                {/* Right: Undo / New Chain / Exact Input / Reset */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleUndoScan}
                    disabled={sessionHistory.length === 0}
                    title="Hoàn tác điểm / tường vừa chấm"
                    className="h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary disabled:opacity-35 flex items-center gap-1 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">Hoàn tác</span>
                  </button>
                  {session.activeAnchor && (
                    <button
                      type="button"
                      onClick={handleBreakChain}
                      title="Ngắt mạch tường hiện tại để bắt đầu quét phòng / vách ngăn khác"
                      className="h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary flex items-center gap-1 text-xs font-semibold cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span className="hidden xl:inline">Tường mới</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowManualMeasureBar((v) => !v)}
                    title="Mở ô nhập kích thước chính xác theo hướng ngắm camera"
                    className={`h-9 px-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                      showManualMeasureBar
                        ? 'bg-brand-600/15 text-brand-500 border-brand-500/40'
                        : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                    }`}
                  >
                    Nhập số
                  </button>
                  {(session.walls.length > 0 || session.activeAnchor) && (
                    <button
                      type="button"
                      onClick={handleResetScan}
                      title="Quét lại từ đầu"
                      className="h-9 w-9 rounded-xl border border-surface-border bg-surface-elevated text-ink-secondary hover:text-rose-500 flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Optional Slide-Out Right Panel: RoomScanNormalizer Preview & Cleanup */}
            {showNormalizerPanel && (
              <div className="w-full lg:w-88 shrink-0 border-t lg:border-t-0 lg:border-l border-surface-border bg-surface-elevated/50 p-4 overflow-y-auto space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                    <Wand2 className="w-4 h-4 text-brand-500" />
                    Chuẩn hóa mô hình quét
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
                            fillOpacity={0.2}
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
                        <span className="text-rose-500 font-medium">Quét thô</span>
                        <span className="text-brand-500 font-semibold">Đã nắn 90° & khép kín</span>
                      </div>
                    </>
                  ) : (
                    <div className="text-center p-4 text-xs text-ink-muted space-y-1">
                      <Layers className="w-5 h-5 mx-auto opacity-50" />
                      <div>Chấm ít nhất 2 góc tường trong camera để xem bản chuẩn hóa</div>
                    </div>
                  )}
                </div>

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
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-ink-secondary">Khép góc hở (cm)</span>
                    <input
                      type="number"
                      step={5}
                      min={5}
                      max={60}
                      value={Math.round(opts.cornerMergeToleranceM * 100)}
                      onChange={(e) =>
                        setOpts((p) => ({
                          ...p,
                          cornerMergeToleranceM: Math.max(0.05, (Number(e.target.value) || 28) / 100),
                        }))
                      }
                      className="w-20 h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs font-semibold text-right text-ink-primary"
                    />
                  </div>
                </div>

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
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Tab 2: Real File Upload (.json from RoomPlan / ARCore / Kubo Raw Scan) */
          <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                className="rounded-2xl border-2 border-dashed border-surface-border hover:border-brand-500 bg-surface-elevated/50 p-10 text-center cursor-pointer transition-colors space-y-2.5"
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

            <div className="lg:col-span-5 rounded-2xl border border-surface-border bg-surface-elevated/70 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                  <Wand2 className="w-4 h-4 text-brand-500" />
                  Xem trước sau chuẩn hóa
                </span>
                {normalized && (
                  <span className="text-[11px] font-mono font-semibold text-emerald-500">
                    {totalPreviewArea.toFixed(1)} m²
                  </span>
                )}
              </div>
              <div className="aspect-[4/3] w-full rounded-xl bg-surface-canvas border border-surface-border overflow-hidden flex items-center justify-center">
                {normalized && normalized.walls.length > 0 ? (
                  <svg
                    viewBox={`${previewSvgBounds.minX} ${previewSvgBounds.minY} ${previewSvgBounds.width} ${previewSvgBounds.height}`}
                    className="w-full h-full"
                  >
                    {normalized.rooms.map((r) => (
                      <polygon
                        key={r.id}
                        points={r.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="#10B981"
                        fillOpacity={0.2}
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
                ) : (
                  <div className="text-xs text-ink-muted text-center p-4">
                    Chưa có tệp quét được nạp.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer: Live Summary + Transfer to 3D Studio CTA */}
        <div className="px-4 sm:px-5 py-3 border-t border-surface-border flex flex-wrap items-center justify-between gap-3 shrink-0 bg-surface-panel">
          <div className="flex items-center gap-2 text-xs text-ink-secondary min-w-0">
            {normalized && normalized.walls.length > 0 ? (
              <>
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 font-mono font-bold">
                  {normalized.stats.outputWallCount} tường
                </span>
                {normalized.stats.outputOpeningCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-500 font-mono font-bold">
                    {normalized.stats.outputOpeningCount} cửa
                  </span>
                )}
                {normalized.stats.detectedRoomCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-brand-500/15 text-brand-500 font-mono font-bold">
                    {normalized.stats.detectedRoomCount} phòng ({totalPreviewArea.toFixed(1)} m²)
                  </span>
                )}
              </>
            ) : (
              <span className="text-ink-muted truncate">
                Mẹo: Hướng camera xuống chân tường → chạm sàn hoặc bấm <strong>Chấm góc tường #1</strong> để bắt đầu dựng 3D trực tiếp.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setScanModalOpen(false)}
              className="h-9 px-3.5 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!normalized || normalized.walls.length === 0}
              onClick={handleApplyToStudio}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <span>Kết thúc & Chuyển vào không gian 3D</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
