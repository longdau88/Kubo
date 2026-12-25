import React, { useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  FileText,
  GitCompare,
  Network,
  Printer,
  QrCode,
  ScanLine,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getActiveFloor, useKuboStore, type EngineeringTab } from '../store/useKuboStore';
import { useAuthStore } from '../store/useAuthStore';
import { analyzeSiteCctvCoverage } from '../core/analysis/cctvFovEngine';
import { detectProjectClashes } from '../core/analysis/clashDetectionEngine';
import {
  analyzeTopologyAndBudgets,
  generateElectricalSldSvg,
  generateNetworkTopologySvg,
} from '../core/analysis/topologyBudgetEngine';
import {
  compareProjectsVisualDiff,
  exportBoqDeltaToCsv,
} from '../core/analysis/visualDiffEngine';
import { exportProjectToIFC } from '../core/export/ifcExporter';
import { exportSiteMasterplanToDXF } from '../core/export/siteDxfExporter';
import {
  exportObject3DToGlb,
  exportObject3DToUsdz,
  getActive3DViewport,
} from '../core/export/scene3DExporter';
import {
  buildBrandedPdfDossierHtml,
  generateElevationSectionSvg,
  generateFloorPlan2DSvg,
} from '../core/export/brandedPdfDossier';
import {
  buildBatchLabelPrintHtml,
  collectQrLabelsForProject,
  parseKuboQrPayload,
  renderQrSvg,
} from '../core/field/qrLabelEngine';
import { createBchhElectricalSystem } from '../core/mep/powerPanelEngine';
import { INSTALL_STATUS_LABELS } from '../core/enterprise/enterpriseEngine';
import type { DeviceInstallStatus, KuboProject } from '../core/schema/kuboSchema';

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function openPrintHtml(html: string) {
  const win = window.open('', '_blank', 'width=1024,height=780');
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
}

function formatVnd(v: number): string {
  return `${Math.round(v).toLocaleString('vi-VN')} đ`;
}

export const EngineeringSuiteModal: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    savedProjects,
    workspaceScope,
    engineeringModalOpen,
    engineeringActiveTab,
    setEngineeringModalOpen,
    showBlindSpotOverlay,
    toggleBlindSpotOverlay,
    showClashOverlay,
    toggleClashOverlay,
    setCameraPovDeviceId,
    requestCameraFocus,
    setActiveFloorIndex,
    updateCableTray,
    updateSiteDevice,
    updateFurniture,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      savedProjects: s.savedProjects,
      workspaceScope: s.workspaceScope,
      engineeringModalOpen: s.engineeringModalOpen,
      engineeringActiveTab: s.engineeringActiveTab,
      setEngineeringModalOpen: s.setEngineeringModalOpen,
      showBlindSpotOverlay: s.showBlindSpotOverlay,
      toggleBlindSpotOverlay: s.toggleBlindSpotOverlay,
      showClashOverlay: s.showClashOverlay,
      toggleClashOverlay: s.toggleClashOverlay,
      setCameraPovDeviceId: s.setCameraPovDeviceId,
      requestCameraFocus: s.requestCameraFocus,
      setActiveFloorIndex: s.setActiveFloorIndex,
      updateCableTray: s.updateCableTray,
      updateSiteDevice: s.updateSiteDevice,
      updateFurniture: s.updateFurniture,
      showToast: s.showToast,
    }))
  );

  // Topology diagram switch
  const [topoView, setTopoView] = useState<'network' | 'sld'>('network');

  // Visual Diff states
  const [selectedBaseId, setSelectedBaseId] = useState<string>('');
  const [uploadedBaseProject, setUploadedBaseProject] = useState<KuboProject | null>(null);
  const diffFileInputRef = useRef<HTMLInputElement>(null);

  // QR Labels & Field Scanner states
  const [selectedQrIds, setSelectedQrIds] = useState<Set<string>>(new Set());
  const [qrLayout, setQrLayout] = useState<'a4_grid' | 'thermal_50x30'>('a4_grid');
  const [scanInput, setScanInput] = useState('');
  const [scannedAssetKey, setScannedAssetKey] = useState<string | null>(null);
  const [cameraScanActive, setCameraScanActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const orgSettings = useAuthStore((s) => s.orgSettings);

  // Branded PDF Dossier states (auto-hydrated from Org Branding settings when available!)
  const [companyName, setCompanyName] = useState(
    orgSettings?.companyName ||
      project.enterprise?.contractorName ||
      'CÔNG TY GIẢI PHÁP KỸ THUẬT KUBO'
  );
  const [companySubtitle, setCompanySubtitle] = useState(
    orgSettings?.companySubtitle ||
      'Khảo sát 3D BIM-lite · Thiết kế ELV/MEP · Bóc tách Dự toán'
  );
  const [docCode, setDocCode] = useState(
    project.enterprise?.contractCode || `HS-${new Date().getFullYear()}-01`
  );
  const [preparedBy, setPreparedBy] = useState(
    orgSettings?.representativeName || 'Kỹ sư Khảo sát & Thiết kế'
  );
  const [approvedBy, setApprovedBy] = useState(project.clientName || 'Đại diện Chủ đầu tư');
  const [inc2D, setInc2D] = useState(true);
  const [incElev, setIncElev] = useState(true);
  const [inc3D, setInc3D] = useState(true);
  const [incBoq, setIncBoq] = useState(true);
  const [incSld, setIncSld] = useState(true);
  const [incRack, setIncRack] = useState(true);

  const floor = getActiveFloor(project, activeFloorIndex);

  const cctvReport = useMemo(
    () => (project.site ? analyzeSiteCctvCoverage(project.site, 36) : null),
    [project.site]
  );

  const clashReport = useMemo(() => detectProjectClashes(project.floors), [project.floors]);
  const topoReport = useMemo(() => analyzeTopologyAndBudgets(project), [project]);
  const qrLabels = useMemo(() => collectQrLabelsForProject(project), [project]);

  const sldSvg = useMemo(() => {
    const elec = project.electrical ?? createBchhElectricalSystem();
    return generateElectricalSldSvg(project.name, elec);
  }, [project.electrical, project.name]);

  const networkSvg = useMemo(() => generateNetworkTopologySvg(project), [project]);

  const baseProjectForDiff = useMemo(() => {
    if (uploadedBaseProject) return uploadedBaseProject;
    if (selectedBaseId) {
      return savedProjects.find((p) => p.id === selectedBaseId)?.project ?? null;
    }
    return savedProjects.find((p) => p.id !== project.id)?.project ?? savedProjects[0]?.project ?? null;
  }, [uploadedBaseProject, selectedBaseId, savedProjects, project.id]);

  const diffReport = useMemo(() => {
    if (!baseProjectForDiff) return null;
    return compareProjectsVisualDiff(
      baseProjectForDiff,
      project,
      `${baseProjectForDiff.name} (Cơ sở)`,
      `${project.name} (Hiện tại)`
    );
  }, [baseProjectForDiff, project]);

  const stopQrCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraScanActive(false);
  };

  if (!engineeringModalOpen) return null;

  const tabs: Array<{ id: EngineeringTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'fov', label: 'Camera & Điểm mù 3D', icon: Camera, badge: cctvReport?.highBlindSpotCameraCount || undefined },
    { id: 'clash', label: 'Xung đột 3D', icon: ShieldAlert, badge: clashReport.clashes.length || undefined },
    { id: 'topology', label: 'SLD & Quỹ Công suất', icon: Network, badge: topoReport.utpExceededCount + topoReport.poeOverloadCount || undefined },
    { id: 'diff', label: 'So sánh & Phát sinh', icon: GitCompare },
    { id: 'qr', label: 'Tem QR & Nghiệm thu', icon: QrCode },
    { id: 'dossier', label: 'Hồ sơ PDF & BIM/3D', icon: FileText },
  ];

  const slug =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-project';

  const startQrCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraScanActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
      const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      if (DetectorCtor) {
        const detector = new DetectorCtor({ formats: ['qr_code', 'code_128'] });
        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              setScanInput(codes[0].rawValue);
              handleLookupQr(codes[0].rawValue);
              stopQrCamera();
              return;
            }
          } catch {
            // ignore frame read error
          }
          requestAnimationFrame(() => void tick());
        };
        requestAnimationFrame(() => void tick());
      } else {
        showToast('Trình duyệt không có BarcodeDetector — hãy nhập/dán mã QR hoặc mã thiết bị bên dưới.');
      }
    } catch {
      showToast('Không thể mở camera để quét QR.');
    }
  };

  const handleLookupQr = (raw: string) => {
    const parsed = parseKuboQrPayload(raw);
    const match = qrLabels.find(
      (item) =>
        item.qrPayload === raw.trim() ||
        item.code.toLowerCase() === parsed.code.toLowerCase() ||
        (parsed.entityId && item.id.endsWith(parsed.entityId))
    );
    if (match) {
      setScannedAssetKey(match.id);
      showToast(`Đã nhận diện: ${match.code} — ${match.title}`);
    } else {
      showToast('Không tìm thấy thiết bị khớp với mã QR vừa quét.');
    }
  };

  const handleQuickUpdateScannedDevice = (
    itemId: string,
    patch: { installStatus?: DeviceInstallStatus; serialNumber?: string; macAddress?: string }
  ) => {
    const [, source, entityId] = itemId.split(':');
    if (source === 'site') {
      const dev = project.site?.devices.find((d) => d.id === entityId);
      if (!dev) return;
      updateSiteDevice(entityId, { deployment: { ...dev.deployment, ...patch } });
      showToast(`Đã cập nhật trạng thái nghiệm thu cho ${dev.code}.`);
    } else if (source === 'floor') {
      const fl = project.floors.find((f) => (f.furniture ?? []).some((x) => x.id === entityId));
      const furn = fl?.furniture?.find((x) => x.id === entityId);
      if (!furn) return;
      updateFurniture(entityId, { deployment: { ...furn.deployment, ...patch } });
      showToast(`Đã cập nhật trạng thái nghiệm thu cho ${furn.name}.`);
    }
  };

  const handleExport3DFromSuite = async (fmt: 'glb' | 'usdz') => {
    const entry = getActive3DViewport(workspaceScope) ?? getActive3DViewport('building') ?? getActive3DViewport('site');
    const root = entry?.getWorldGroup() ?? null;
    if (!root) {
      showToast('Hãy bật khung nhìn 3D (hoặc 2D/3D) trước khi xuất file 3D .GLB/.USDZ.');
      return;
    }
    try {
      if (fmt === 'glb') {
        await exportObject3DToGlb(root, `${slug}-${workspaceScope}.glb`);
        showToast('Đã xuất mô hình 3D .GLB thành công.');
      } else {
        await exportObject3DToUsdz(root, `${slug}-${workspaceScope}.usdz`);
        showToast('Đã xuất file AR Quick Look .USDZ thành công.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi xuất file 3D.');
    }
  };

  const handlePrintBrandedDossier = () => {
    const vp = getActive3DViewport(workspaceScope) ?? getActive3DViewport('building') ?? getActive3DViewport('site');
    const snapshot = inc3D ? vp?.captureSnapshotDataUrl() ?? null : null;
    const html = buildBrandedPdfDossierHtml(project, activeFloorIndex, {
      companyName,
      companySubtitle,
      documentCode: docCode,
      preparedBy,
      approvedBy,
      include2DPlan: inc2D,
      includeElevation: incElev,
      include3DSnapshot: inc3D,
      includeBoq: incBoq,
      includeSld: incSld,
      includeRackAndCocq: incRack,
      snapshot3DDataUrl: snapshot,
    });
    openPrintHtml(html);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          stopQrCamera();
          setEngineeringModalOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Phân tích Kỹ thuật 3D & Hồ sơ Chuẩn ngành"
        className="w-full max-w-6xl h-[92dvh] rounded-2xl border border-surface-border bg-surface-panel text-ink-primary shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-2 bg-surface-elevated/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-600/20 border border-sky-500/40 flex items-center justify-center shrink-0">
              <Wrench className="w-4.5 h-4.5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold truncate">
                Phân tích Kỹ thuật 3D, Kiểm tra Xung đột &amp; Hồ sơ Chuẩn ngành
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                CCTV Điểm mù · Clash Detection 3D · SLD/PoE/Quang · Visual Diff &amp; Phát sinh · Tem QR · PDF/IFC/GLB/USDZ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopQrCamera();
              setEngineeringModalOpen(false);
            }}
            className="w-8 h-8 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-3 py-2 border-b border-surface-border flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-surface-panel">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = engineeringActiveTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setEngineeringModalOpen(true, t.id)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-ink-secondary hover:bg-surface-elevated'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                {t.badge ? (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-rose-500/20 text-rose-400'
                    }`}
                  >
                    {t.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* TAB 1: CCTV FOV & BLIND-SPOT */}
          {engineeringActiveTab === 'fov' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold">Phân tích Vùng phủ Camera CCTV &amp; Điểm mù 3D (IEC 62676-4)</h3>
                  <p className="text-xs text-ink-muted">
                    Chiếu tia Line-of-Sight qua toàn bộ khối nhà kho &amp; tường rào để phát hiện điểm mù và tính khoảng cách nhận diện PPM.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleBlindSpotOverlay}
                  className={`h-9 px-3 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${
                    showBlindSpotOverlay
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-surface-elevated border-surface-border text-ink-primary hover:border-brand-500'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showBlindSpotOverlay ? 'Đang bật phủ Điểm mù 2D/3D' : 'Bật lớp phủ Điểm mù lên 2D/3D'}</span>
                </button>
              </div>

              {!cctvReport || cctvReport.totalCameraCount === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-surface-border text-center text-xs text-ink-muted">
                  Chưa có Camera nào trên Tổng mặt bằng (Site Masterplan). Hãy chuyển sang chế độ Tổng mặt bằng và đặt Camera để phân tích.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-surface-elevated border border-surface-border">
                      <div className="text-[10px] uppercase font-bold text-ink-muted">Tổng Camera</div>
                      <div className="text-lg font-bold text-brand-400">{cctvReport.totalCameraCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-elevated border border-surface-border">
                      <div className="text-[10px] uppercase font-bold text-ink-muted">Vùng nhìn thấy</div>
                      <div className="text-lg font-bold text-emerald-400">{cctvReport.totalVisibleAreaM2.toFixed(0)} m²</div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-elevated border border-surface-border">
                      <div className="text-[10px] uppercase font-bold text-ink-muted">Diện tích bị che khuất</div>
                      <div className="text-lg font-bold text-rose-400">{cctvReport.totalBlindSpotAreaM2.toFixed(0)} m²</div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-elevated border border-surface-border">
                      <div className="text-[10px] uppercase font-bold text-ink-muted">Tỷ lệ điểm mù TB</div>
                      <div className="text-lg font-bold text-amber-400">{cctvReport.averageBlindSpotPercent}%</div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-surface-border">
                    <table className="w-full text-xs">
                      <thead className="bg-surface-elevated text-ink-muted">
                        <tr>
                          <th className="p-2.5 text-left">Mã / Tên Camera</th>
                          <th className="p-2.5 text-right">FOV / Tầm</th>
                          <th className="p-2.5 text-right">Nhìn thấy</th>
                          <th className="p-2.5 text-right">Điểm mù</th>
                          <th className="p-2.5 text-left">Dải IEC PPM (Nhận diện / Phát hiện)</th>
                          <th className="p-2.5 text-left">Vật cản</th>
                          <th className="p-2.5 text-right">Hành động</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-border">
                        {cctvReport.cameras.map((cam) => (
                          <tr key={cam.deviceId} className="hover:bg-surface-elevated/40">
                            <td className="p-2.5">
                              <div className="font-bold font-mono text-brand-400">{cam.code}</div>
                              <div className="text-[11px] text-ink-muted">{cam.name}</div>
                            </td>
                            <td className="p-2.5 text-right font-mono">
                              {cam.fovDeg}° / {cam.fovRange}m
                            </td>
                            <td className="p-2.5 text-right font-mono text-emerald-400 font-semibold">
                              {cam.visibleAreaM2.toFixed(1)} m²
                            </td>
                            <td className="p-2.5 text-right font-mono">
                              <span
                                className={`px-2 py-0.5 rounded-full font-bold ${
                                  cam.blindSpotPercent >= 25
                                    ? 'bg-rose-500/20 text-rose-400'
                                    : cam.blindSpotPercent >= 10
                                      ? 'bg-amber-500/20 text-amber-400'
                                      : 'bg-emerald-500/15 text-emerald-400'
                                }`}
                              >
                                {cam.blindSpotPercent}%
                              </span>
                            </td>
                            <td className="p-2.5 text-[11px] font-mono text-ink-secondary">
                              ID ≤ {cam.ppmZones.identificationMaxM}m · Rec ≤ {cam.ppmZones.recognitionMaxM}m · Det ≤ {cam.ppmZones.detectionMaxM}m
                            </td>
                            <td className="p-2.5 text-[11px] text-ink-muted max-w-[180px] truncate">
                              {cam.occluderNames.length > 0 ? cam.occluderNames.join(', ') : 'Thông thoáng'}
                            </td>
                            <td className="p-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setCameraPovDeviceId(cam.deviceId);
                                  setEngineeringModalOpen(false);
                                }}
                                className="h-7 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Xem góc kính (POV)
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: 3D CLASH DETECTION */}
          {engineeringActiveTab === 'clash' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold">Kiểm tra Xung đột 3D (MEP Máng cáp ↔ Kết cấu / Cửa / Thiết bị / Trần)</h3>
                  <p className="text-xs text-ink-muted">
                    Quét {clashReport.scannedTrays} tuyến máng cáp, {clashReport.scannedStructures} kết cấu và {clashReport.scannedFurniture} thiết bị trên {project.floors.length} tầng.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleClashOverlay}
                  className={`h-9 px-3 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${
                    showClashOverlay
                      ? 'bg-rose-600 text-white border-rose-500'
                      : 'bg-surface-elevated border-surface-border text-ink-primary hover:border-brand-500'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{showClashOverlay ? 'Đang hiện điểm Xung đột trên 3D' : 'Hiện điểm Xung đột trên 3D'}</span>
                </button>
              </div>

              {clashReport.clashes.length === 0 ? (
                <div className="p-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-3 text-emerald-400">
                  <CheckCircle2 className="w-6 h-6 shrink-0" />
                  <div>
                    <div className="font-bold text-sm">Không phát hiện xung đột 3D nào!</div>
                    <div className="text-xs opacity-85">
                      Toàn bộ máng cáp, cột/dầm, cửa và tủ thiết bị trên các tầng đều đảm bảo khoảng hở an toàn.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {clashReport.clashes.map((c) => (
                    <div
                      key={c.id}
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                        c.severity === 'critical'
                          ? 'border-rose-500/40 bg-rose-500/10'
                          : 'border-amber-500/40 bg-amber-500/10'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              c.severity === 'critical'
                                ? 'bg-rose-500 text-white'
                                : 'bg-amber-500 text-slate-950'
                            }`}
                          >
                            {c.severity === 'critical' ? 'Nghiêm trọng' : 'Cảnh báo'}
                          </span>
                          <span className="text-xs font-bold">{c.floorName}</span>
                          <span className="text-[11px] font-mono text-ink-muted">
                            X:{c.position3D.x}m · Y:{c.position3D.y}m · Z:{c.position3D.z}m
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-ink-primary">{c.description}</div>
                        <div className="text-[11px] text-ink-secondary">Gợi ý: {c.suggestion}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveFloorIndex(c.floorIndex);
                            if (!showClashOverlay) toggleClashOverlay();
                            const flElev = project.floors[c.floorIndex]?.elevation ?? 0;
                            requestCameraFocus({
                              scope: 'building',
                              position: {
                                x: c.position3D.x + 2.4,
                                y: c.position3D.y + 2.4,
                                z: flElev + c.position3D.z + 1.4,
                              },
                              target: {
                                x: c.position3D.x,
                                y: c.position3D.y,
                                z: flElev + c.position3D.z,
                              },
                            });
                            setEngineeringModalOpen(false);
                          }}
                          className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-xs font-semibold cursor-pointer"
                        >
                          Xem trên 3D
                        </button>
                        {c.primaryType === 'cable_tray' && c.recommendedElevationM !== undefined && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFloorIndex(c.floorIndex);
                              updateCableTray(c.primaryId, { elevation: c.recommendedElevationM });
                              showToast(
                                `Đã tự động điều chỉnh cao độ "${c.primaryName}" thành ${c.recommendedElevationM?.toFixed(2)}m.`
                              );
                            }}
                            className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            Tự động né ({c.recommendedElevationM.toFixed(2)}m)
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: AUTO SLD, NETWORK TOPOLOGY, POE & OPTICAL BUDGET */}
          {engineeringActiveTab === 'topology' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTopoView('network')}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      topoView === 'network' ? 'bg-brand-600 text-white' : 'bg-surface-elevated text-ink-secondary'
                    }`}
                  >
                    Sơ đồ Topology Mạng &amp; Quang
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopoView('sld')}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      topoView === 'sld' ? 'bg-brand-600 text-white' : 'bg-surface-elevated text-ink-secondary'
                    }`}
                  >
                    Sơ đồ nguyên lý Tủ điện (SLD)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      topoView === 'sld' ? sldSvg : networkSvg,
                      `${slug}-${topoView === 'sld' ? 'sld-tu-dien' : 'topology-mang'}.svg`,
                      'image/svg+xml'
                    )
                  }
                  className="h-8 px-3 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-600 text-sky-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải Sơ đồ SVG</span>
                </button>
              </div>

              <div
                className="rounded-xl border border-surface-border overflow-x-auto bg-slate-950 p-2"
                dangerouslySetInnerHTML={{ __html: topoView === 'sld' ? sldSvg : networkSvg }}
              />

              {/* PoE Switch Budget & Optical Loss & UTP Checks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-surface-border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-brand-400">
                      Quỹ công suất PoE theo Switch ({topoReport.totalPoeWatts.toFixed(1)} W)
                    </h4>
                  </div>
                  {topoReport.poeSwitches.length === 0 ? (
                    <p className="text-xs text-ink-muted">Chưa có thiết bị PoE trên mặt bằng.</p>
                  ) : (
                    <table className="w-full text-xs">
                      <thead className="text-ink-muted border-b border-surface-border">
                        <tr>
                          <th className="py-1.5 text-left">Switch</th>
                          <th className="py-1.5 text-right">Thiết bị</th>
                          <th className="py-1.5 text-right">Công suất</th>
                          <th className="py-1.5 text-right">Tải %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-border/60">
                        {topoReport.poeSwitches.map((sw, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 font-semibold">{sw.switchName}</td>
                            <td className="py-1.5 text-right font-mono">{sw.connectedCount}</td>
                            <td className="py-1.5 text-right font-mono">
                              {sw.usedWatts.toFixed(1)}/{sw.budgetWatts}W
                            </td>
                            <td className="py-1.5 text-right font-mono">
                              <span
                                className={
                                  sw.status === 'overload'
                                    ? 'text-rose-400 font-bold'
                                    : sw.status === 'warning'
                                      ? 'text-amber-400 font-bold'
                                      : 'text-emerald-400'
                                }
                              >
                                {sw.utilizationPercent}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="rounded-xl border border-surface-border p-3 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    Suy hao Quang (dB) &amp; Kiểm tra giới hạn cáp UTP 90m
                  </h4>
                  {topoReport.opticalLinks.length === 0 && topoReport.utpChecks.length === 0 ? (
                    <p className="text-xs text-ink-muted">Chưa có tuyến cáp quang hoặc CAT6 trên Tổng mặt bằng.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {topoReport.opticalLinks.map((opt) => (
                        <div
                          key={opt.id}
                          className="p-2 rounded-lg bg-surface-elevated/70 border border-surface-border flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{opt.name}</div>
                            <div className="text-[10.5px] text-ink-muted font-mono">
                              {opt.lengthMeters}m · Fiber {opt.fiberLossDb}dB + Conn {opt.connectorLossDb}dB + Splice {opt.spliceLossDb}dB + Margin {opt.safetyMarginDb}dB
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full font-mono font-bold text-[11px] shrink-0 ${
                              opt.status === 'exceeded'
                                ? 'bg-rose-500/20 text-rose-400'
                                : opt.status === 'warning'
                                  ? 'bg-amber-500/20 text-amber-400'
                                  : 'bg-emerald-500/15 text-emerald-400'
                            }`}
                          >
                            {opt.totalLossDb} / {opt.transceiverBudgetDb} dB
                          </span>
                        </div>
                      ))}
                      {topoReport.utpChecks.map((u) => (
                        <div
                          key={u.id}
                          className={`p-2 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                            u.status !== 'ok'
                              ? 'bg-rose-500/10 border-rose-500/40'
                              : 'bg-surface-elevated/70 border-surface-border'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {u.code} — {u.name}
                            </div>
                            <div className="text-[10.5px] text-ink-muted">{u.note}</div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full font-mono font-bold text-[11px] shrink-0 ${
                              u.status === 'exceeded'
                                ? 'bg-rose-500 text-white'
                                : u.status === 'warning'
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-emerald-500/15 text-emerald-400'
                            }`}
                          >
                            {u.slackLengthMeters} m
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: VISUAL DIFF & VARIATION ORDER (BOQ DELTA) */}
          {engineeringActiveTab === 'diff' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-surface-elevated/60 border border-surface-border">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold">Bản vẽ Cơ sở (Hiện trạng / Bản cũ):</span>
                  <select
                    value={selectedBaseId}
                    onChange={(e) => {
                      setUploadedBaseProject(null);
                      setSelectedBaseId(e.target.value);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border text-xs"
                  >
                    <option value="">-- Chọn dự án đã lưu trên máy --</option>
                    {savedProjects.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name} ({new Date(sp.savedAt).toLocaleDateString('vi-VN')})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => diffFileInputRef.current?.click()}
                    className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-xs font-semibold cursor-pointer"
                  >
                    Hoặc nạp file .kubo.json
                  </button>
                  <input
                    ref={diffFileInputRef}
                    type="file"
                    accept=".json,.kubo.json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        try {
                          const parsed = JSON.parse(String(reader.result)) as KuboProject;
                          if (Array.isArray(parsed.floors)) {
                            setUploadedBaseProject(parsed);
                            showToast(`Đã nạp bản cơ sở: ${parsed.name}`);
                          }
                        } catch {
                          showToast('File .kubo.json không hợp lệ.');
                        }
                      };
                      reader.readAsText(file);
                    }}
                  />
                </div>
                {diffReport && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadText(
                        exportBoqDeltaToCsv(diffReport),
                        `${slug}-phat-sinh-boq-delta.csv`,
                        'text/csv;charset=utf-8'
                      )
                    }
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Xuất Bảng Phát sinh (CSV)</span>
                  </button>
                )}
              </div>

              {!diffReport ? (
                <div className="p-6 rounded-xl border border-dashed border-surface-border text-center text-xs text-ink-muted">
                  Hãy lưu ít nhất 1 phiên bản dự án hoặc nạp file `.kubo.json` cơ sở để so sánh thay đổi 2D/3D và tính bảng phát sinh khối lượng (Variation Order).
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                      <div className="text-[10px] uppercase font-bold text-emerald-400">Thêm mới</div>
                      <div className="text-lg font-bold text-emerald-400">+{diffReport.addedCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
                      <div className="text-[10px] uppercase font-bold text-rose-400">Tháo dỡ / Xóa</div>
                      <div className="text-lg font-bold text-rose-400">-{diffReport.removedCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                      <div className="text-[10px] uppercase font-bold text-amber-400">Điều chỉnh</div>
                      <div className="text-lg font-bold text-amber-400">~{diffReport.modifiedCount}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-elevated border border-surface-border">
                      <div className="text-[10px] uppercase font-bold text-ink-muted">Chênh lệch Dự toán</div>
                      <div
                        className={`text-base font-bold font-mono ${
                          diffReport.deltaGrandTotalVnd >= 0 ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {diffReport.deltaGrandTotalVnd >= 0 ? '+' : ''}
                        {formatVnd(diffReport.deltaGrandTotalVnd)}
                      </div>
                    </div>
                  </div>

                  {/* Side-by-side 2D Floorplan Comparison */}
                  {baseProjectForDiff && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-surface-border p-2.5 bg-surface-elevated/40">
                        <div className="text-[11px] font-bold text-amber-400 mb-1.5">
                          Bản Cơ sở: {diffReport.baseName}
                        </div>
                        <div
                          dangerouslySetInnerHTML={{
                            __html: generateFloorPlan2DSvg(
                              baseProjectForDiff.floors[activeFloorIndex] ?? baseProjectForDiff.floors[0]
                            ),
                          }}
                        />
                      </div>
                      <div className="rounded-xl border border-surface-border p-2.5 bg-surface-elevated/40">
                        <div className="text-[11px] font-bold text-emerald-400 mb-1.5">
                          Bản Hiện tại: {diffReport.targetName}
                        </div>
                        <div
                          dangerouslySetInnerHTML={{
                            __html: generateFloorPlan2DSvg(floor),
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* BOQ Delta Table */}
                  <div className="rounded-xl border border-surface-border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-surface-elevated text-ink-muted">
                        <tr>
                          <th className="p-2 text-left">Mã</th>
                          <th className="p-2 text-left">Hạng mục phát sinh (Variation Order)</th>
                          <th className="p-2 text-right">Cơ sở</th>
                          <th className="p-2 text-right">Hiện tại</th>
                          <th className="p-2 text-right">Chênh lệch KL</th>
                          <th className="p-2 text-right">Chênh lệch Chi phí</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-border">
                        {diffReport.boqDeltas.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-4 text-center text-ink-muted">
                              Hai phiên bản có khối lượng dự toán giống hệt nhau.
                            </td>
                          </tr>
                        ) : (
                          diffReport.boqDeltas.map((r) => (
                            <tr key={r.code}>
                              <td className="p-2 font-mono text-ink-muted">{r.code}</td>
                              <td className="p-2 font-semibold">{r.name}</td>
                              <td className="p-2 text-right font-mono">{r.baseQty.toFixed(2)} {r.unit}</td>
                              <td className="p-2 text-right font-mono">{r.targetQty.toFixed(2)} {r.unit}</td>
                              <td className={`p-2 text-right font-mono font-bold ${r.deltaQty > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {r.deltaQty > 0 ? '+' : ''}{r.deltaQty.toFixed(2)}
                              </td>
                              <td className={`p-2 text-right font-mono font-bold ${r.deltaCostVnd > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                {r.deltaCostVnd > 0 ? '+' : ''}{formatVnd(r.deltaCostVnd)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 5: QR LABELS & FIELD SCANNER */}
          {engineeringActiveTab === 'qr' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Left: Batch QR Label Printer */}
              <div className="rounded-xl border border-surface-border p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold">In Tem QR Thiết bị &amp; Nhãn Cáp ODF</h3>
                    <p className="text-[11px] text-ink-muted">
                      Tổng {qrLabels.length} tem từ thiết bị Site/Server &amp; danh sách nhãn ODF.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={qrLayout}
                      onChange={(e) => setQrLayout(e.target.value as 'a4_grid' | 'thermal_50x30')}
                      className="h-8 px-2 rounded-lg bg-surface-elevated border border-surface-border text-xs"
                    >
                      <option value="a4_grid">Khổ A4 (3 cột)</option>
                      <option value="thermal_50x30">Tem nhiệt 50×30mm</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const list =
                          selectedQrIds.size > 0
                            ? qrLabels.filter((x) => selectedQrIds.has(x.id))
                            : qrLabels;
                        if (list.length === 0) {
                          showToast('Chưa có tem nào để in.');
                          return;
                        }
                        openPrintHtml(buildBatchLabelPrintHtml(project.name, list, qrLayout));
                      }}
                      className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>In {selectedQrIds.size > 0 ? selectedQrIds.size : qrLabels.length} tem</span>
                    </button>
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto space-y-1.5">
                  {qrLabels.map((item) => {
                    const checked = selectedQrIds.has(item.id);
                    return (
                      <label
                        key={item.id}
                        className="flex items-center gap-2.5 p-2 rounded-lg bg-surface-elevated/60 border border-surface-border hover:border-brand-500/50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedQrIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.id)) next.delete(item.id);
                              else next.add(item.id);
                              return next;
                            });
                          }}
                        />
                        <div
                          className="shrink-0 rounded overflow-hidden border border-slate-300 bg-white"
                          dangerouslySetInnerHTML={{ __html: renderQrSvg(item.qrPayload, 44) }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-mono font-bold text-brand-400 truncate">{item.code}</div>
                          <div className="text-xs font-semibold truncate">{item.title}</div>
                          <div className="text-[10.5px] text-ink-muted truncate">{item.subtitle}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Right: Field QR / Barcode Commissioning Scanner */}
              <div className="rounded-xl border border-surface-border p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold">Quét QR Nghiệm thu Hiện trường</h3>
                    <p className="text-[11px] text-ink-muted">
                      Quét QR trên cột camera / tủ rack để cập nhật trạng thái &amp; số Serial tức thì.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => (cameraScanActive ? stopQrCamera() : void startQrCamera())}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                      cameraScanActive
                        ? 'bg-rose-600 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    <span>{cameraScanActive ? 'Tắt Camera' : 'Mở Camera quét'}</span>
                  </button>
                </div>

                {cameraScanActive && (
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-44 object-cover rounded-xl border border-emerald-500/50 bg-black"
                  />
                )}

                <div className="flex gap-1.5">
                  <input
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Dán chuỗi QR hoặc gõ mã thiết bị (VD: CAM-01, RACK-01)..."
                    className="flex-1 h-9 px-3 rounded-lg bg-surface-elevated border border-surface-border text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleLookupQr(scanInput)}
                    className="h-9 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Tra cứu
                  </button>
                </div>

                {scannedAssetKey ? (
                  (() => {
                    const found = qrLabels.find((x) => x.id === scannedAssetKey);
                    if (!found) return null;
                    return (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/40 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-xs font-mono font-bold text-emerald-400">{found.code}</div>
                            <div className="text-sm font-bold">{found.title}</div>
                            <div className="text-[11px] text-ink-muted">{found.subtitle}</div>
                          </div>
                        </div>
                        {found.kind === 'asset' && (
                          <>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(['installed', 'tested', 'commissioned'] as DeviceInstallStatus[]).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    handleQuickUpdateScannedDevice(found.id, { installStatus: st })
                                  }
                                  className="h-8 rounded-lg bg-surface-panel border border-surface-border hover:border-emerald-500 text-[11px] font-semibold cursor-pointer"
                                >
                                  {INSTALL_STATUS_LABELS[st]}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                placeholder="Nhập Serial Number..."
                                onBlur={(e) => {
                                  if (e.target.value.trim()) {
                                    handleQuickUpdateScannedDevice(found.id, {
                                      serialNumber: e.target.value.trim(),
                                    });
                                  }
                                }}
                                className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border text-xs font-mono"
                              />
                              <input
                                placeholder="Nhập MAC Address..."
                                onBlur={(e) => {
                                  if (e.target.value.trim()) {
                                    handleQuickUpdateScannedDevice(found.id, {
                                      macAddress: e.target.value.trim(),
                                    });
                                  }
                                }}
                                className="h-8 px-2.5 rounded-lg bg-surface-panel border border-surface-border text-xs font-mono"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <div className="p-4 rounded-xl bg-surface-elevated/50 border border-dashed border-surface-border text-xs text-ink-muted">
                    Quét mã QR hoặc nhập mã thiết bị ở trên để mở phiếu cập nhật nghiệm thu nhanh tại công trường.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: BRANDED PDF DOSSIER & OPENBIM / 3D EXPORTS */}
          {engineeringActiveTab === 'dossier' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-surface-border p-4 space-y-3">
                <h3 className="text-sm font-bold">Xuất Bộ Hồ sơ Báo giá &amp; Bàn giao PDF (Có thương hiệu)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted font-semibold">Tên doanh nghiệp / Nhà thầu</span>
                    <input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted font-semibold">Mã hồ sơ / Gói thầu</span>
                    <input
                      value={docCode}
                      onChange={(e) => setDocCode(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border font-mono"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[11px] text-ink-muted font-semibold">Khẩu hiệu / Chuyên môn</span>
                    <input
                      value={companySubtitle}
                      onChange={(e) => setCompanySubtitle(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted font-semibold">Người lập (Nhà thầu)</span>
                    <input
                      value={preparedBy}
                      onChange={(e) => setPreparedBy(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-ink-muted font-semibold">Người duyệt (Chủ đầu tư)</span>
                    <input
                      value={approvedBy}
                      onChange={(e) => setApprovedBy(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg bg-surface-elevated border border-surface-border"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={inc2D} onChange={(e) => setInc2D(e.target.checked)} />
                    <span>Mặt bằng 2D có dim</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={incElev} onChange={(e) => setIncElev(e.target.checked)} />
                    <span>Mặt cắt đứng tự động</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={inc3D} onChange={(e) => setInc3D(e.target.checked)} />
                    <span>Ảnh phối cảnh 3D</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={incBoq} onChange={(e) => setIncBoq(e.target.checked)} />
                    <span>Bảng dự toán BOQ</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={incSld} onChange={(e) => setIncSld(e.target.checked)} />
                    <span>Sơ đồ nguyên lý SLD</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={incRack} onChange={(e) => setIncRack(e.target.checked)} />
                    <span>Tủ Rack 42U &amp; CO/CQ</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handlePrintBrandedDossier}
                  className="w-full h-10 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Tạo &amp; In Bộ Hồ sơ PDF Hoàn chỉnh</span>
                </button>
              </div>

              <div className="space-y-3">
                <div className="rounded-xl border border-surface-border p-4 space-y-2.5">
                  <h3 className="text-sm font-bold">Xuất Tương thích Chuẩn Ngành (OpenBIM / CAD / AR)</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const ifc = exportProjectToIFC(project);
                        downloadText(ifc, `${slug}.ifc`, 'application/x-step');
                        showToast('Đã xuất mô hình OpenBIM chuẩn .IFC (IFC4) thành công.');
                      }}
                      className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 hover:text-white text-left cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-2 font-bold text-xs text-emerald-400 group-hover:text-white">
                        <FileCode2 className="w-4 h-4" />
                        <span>Xuất OpenBIM .IFC (IFC4)</span>
                      </div>
                      <div className="text-[10.5px] text-ink-muted group-hover:text-white/85 mt-1">
                        Mở trực tiếp trong Autodesk Revit, Navisworks, ArchiCAD.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!project.site) {
                          showToast('Dự án chưa có Tổng mặt bằng Site Masterplan.');
                          return;
                        }
                        const dxf = exportSiteMasterplanToDXF(project, project.site, 'all');
                        downloadText(dxf, `${slug}-site-masterplan.dxf`, 'application/dxf');
                        showToast('Đã xuất Tổng mặt bằng AutoCAD .DXF (phân tách layer) thành công.');
                      }}
                      className="p-3 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-600 hover:text-white text-left cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-2 font-bold text-xs text-sky-400 group-hover:text-white">
                        <Download className="w-4 h-4" />
                        <span>Xuất Site Masterplan .DXF</span>
                      </div>
                      <div className="text-[10.5px] text-ink-muted group-hover:text-white/85 mt-1">
                        Tách layer riêng: Nhà kho, Camera, FOV, Cáp quang, UTP.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleExport3DFromSuite('glb')}
                      className="p-3 rounded-xl border border-brand-500/40 bg-brand-500/10 hover:bg-brand-600 hover:text-white text-left cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-2 font-bold text-xs text-brand-400 group-hover:text-white">
                        <Box className="w-4 h-4" />
                        <span>Xuất Mô hình 3D .GLB</span>
                      </div>
                      <div className="text-[10.5px] text-ink-muted group-hover:text-white/85 mt-1">
                        Tương thích Blender, SketchUp, Unreal, WebGL &amp; PowerPoint 3D.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleExport3DFromSuite('usdz')}
                      className="p-3 rounded-xl border border-violet-500/40 bg-violet-500/10 hover:bg-violet-600 hover:text-white text-left cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-2 font-bold text-xs text-violet-400 group-hover:text-white">
                        <Box className="w-4 h-4" />
                        <span>Xuất Apple AR .USDZ</span>
                      </div>
                      <div className="text-[10.5px] text-ink-muted group-hover:text-white/85 mt-1">
                        Xem thực tế tăng cường (AR Quick Look) ngay trên iPhone/iPad.
                      </div>
                    </button>
                  </div>
                </div>

                {/* Live Preview of Auto Elevation / Section View */}
                <div className="rounded-xl border border-surface-border p-3 space-y-1.5">
                  <div className="text-xs font-bold text-ink-secondary">Xem trước Mặt cắt đứng tự động (A-A)</div>
                  <div
                    dangerouslySetInnerHTML={{
                      __html: generateElevationSectionSvg(project),
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
