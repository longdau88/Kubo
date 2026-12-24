import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  Armchair,
  ArrowLeftRight,
  Building2,
  Cable,
  Calculator,
  Camera,
  Columns3,
  Copy,
  Droplets,
  Image as ImageIcon,
  Info,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  Package,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { calculateFloorBOQ, calculateFloorsBOQ, formatVND } from '../core/boq/boqEngine';
import {
  CEILING_PRESETS,
  DOOR_PRESETS,
  WINDOW_PRESETS,
  getCeilingPreset,
  resolveOpeningVariant,
} from '../core/architecture/architecturalCatalog';
import { polygonArea, polygonPerimeter, roundToMm, wallLength } from '../core/geometry/geometryEngine';
import {
  CABLE_TRAY_SECTION_LENGTH_METERS,
  cableTrayLengthMeters,
  cableTrayStraightJointCount,
  getCableTrayCatalog,
  getCableTrayPreset,
  getCableTrayPlanRotationDegrees,
  rotateCableTrayDrops,
  rotateCableTrayPlan,
} from '../core/mep/cableTrayCatalog';
import {
  compressImageFile,
  getCachedMediaDataUrl,
  subscribeMediaUpdated,
} from '../core/models/mediaStorage';
import type {
  CableTrayType,
  CeilingType,
  PhaseFilter,
  PinCategory,
  PinPhoto,
  PinSeverity,
  StructureShape,
  StructureType,
  WallPhase,
} from '../core/schema/kuboSchema';

const PHASE_LABEL: Record<PhaseFilter, string> = {
  all: 'Tất cả giai đoạn',
  existing: 'Hiện trạng',
  demolish: 'Đập phá',
  new: 'Xây mới',
};

const FURNITURE_COLOR_SWATCHES = [
  '#64748B',
  '#475569',
  '#92400E',
  '#A16207',
  '#CBD5E1',
  '#E2E8F0',
  '#0F766E',
  '#1E3A8A',
];

const CEILING_COLOR_SWATCHES = [
  '#F8FAFC',
  '#E2E8F0',
  '#FEF3C7',
  '#A16207',
  '#94A3B8',
  '#475569',
  '#1E3A8A',
];

export const InspectorBOQPanel: React.FC = () => {
  const {
    project,
    deviceCableTrayTypes,
    activeFloorIndex,
    phaseFilter,
    boqScope,
    setBoqScope,
    rightTab,
    setRightTab,
    selection,
    setSelection,
    rightPanelOpen,
    mobileSheetOpen,
    setMobileSheetOpen,
    updateProjectMeta,
    updateWall,
    setWallLengthExact,
    deleteWall,
    updateOpening,
    deleteOpening,
    updateRoom,
    syncRoomWallsHeight,
    updatePin,
    deletePin,
    addPinPhoto,
    updatePinPhotoCaption,
    deletePinPhoto,
    updateFurniture,
    rotateFurniture,
    duplicateFurniture,
    deleteFurniture,
    updateStructure,
    rotateStructure,
    duplicateStructure,
    deleteStructure,
    updateCableTray,
    deleteCableTrayDrop,
    deleteCableTray,
    updateRaisedFloor,
    deleteRaisedFloor,
    updateMaterialPrice,
    setMaterialTakeoffModalOpen,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      deviceCableTrayTypes: s.deviceCableTrayTypes,
      activeFloorIndex: s.activeFloorIndex,
      phaseFilter: s.phaseFilter,
      boqScope: s.boqScope,
      setBoqScope: s.setBoqScope,
      rightTab: s.rightTab,
      setRightTab: s.setRightTab,
      selection: s.selection,
      setSelection: s.setSelection,
      rightPanelOpen: s.rightPanelOpen,
      mobileSheetOpen: s.mobileSheetOpen,
      setMobileSheetOpen: s.setMobileSheetOpen,
      updateProjectMeta: s.updateProjectMeta,
      updateWall: s.updateWall,
      setWallLengthExact: s.setWallLengthExact,
      deleteWall: s.deleteWall,
      updateOpening: s.updateOpening,
      deleteOpening: s.deleteOpening,
      updateRoom: s.updateRoom,
      syncRoomWallsHeight: s.syncRoomWallsHeight,
      updatePin: s.updatePin,
      deletePin: s.deletePin,
      addPinPhoto: s.addPinPhoto,
      updatePinPhotoCaption: s.updatePinPhotoCaption,
      deletePinPhoto: s.deletePinPhoto,
      updateFurniture: s.updateFurniture,
      rotateFurniture: s.rotateFurniture,
      duplicateFurniture: s.duplicateFurniture,
      deleteFurniture: s.deleteFurniture,
      updateStructure: s.updateStructure,
      rotateStructure: s.rotateStructure,
      duplicateStructure: s.duplicateStructure,
      deleteStructure: s.deleteStructure,
      updateCableTray: s.updateCableTray,
      deleteCableTrayDrop: s.deleteCableTrayDrop,
      deleteCableTray: s.deleteCableTray,
      updateRaisedFloor: s.updateRaisedFloor,
      deleteRaisedFloor: s.deleteRaisedFloor,
      updateMaterialPrice: s.updateMaterialPrice,
      setMaterialTakeoffModalOpen: s.setMaterialTakeoffModalOpen,
      showToast: s.showToast,
    }))
  );

  const pinCameraInputRef = useRef<HTMLInputElement>(null);
  const pinGalleryInputRef = useRef<HTMLInputElement>(null);
  const [, setMediaVersion] = useState(0);
  useEffect(() => subscribeMediaUpdated(() => setMediaVersion((v) => v + 1)), []);
  const resolvePhotoUrl = (ph: PinPhoto): string => ph.dataUrl || getCachedMediaDataUrl(ph.id) || '';
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    pinId: string;
    pinTitle: string;
    pinZ: number;
    photo: PinPhoto;
  } | null>(null);

  const floor = getActiveFloor(project, activeFloorIndex);
  const cableTrayPresets = useMemo(
    () =>
      getCableTrayCatalog([
        ...(project.customCableTrayTypes ?? []),
        ...deviceCableTrayTypes,
      ]),
    [project.customCableTrayTypes, deviceCableTrayTypes]
  );
  const boq = useMemo(() => {
    if (boqScope === 'all_floors' && project.floors.length > 1) {
      return calculateFloorsBOQ(project.floors, project.materials, phaseFilter);
    }
    return calculateFloorBOQ(floor, project.materials, phaseFilter);
  }, [boqScope, project.floors, floor, project.materials, phaseFilter]);

  const selectedWall =
    selection?.type === 'wall' ? floor.walls.find((w) => w.id === selection.id) : undefined;
  const selectedOpening =
    selection?.type === 'opening' ? floor.openings.find((o) => o.id === selection.id) : undefined;
  const selectedRoom =
    selection?.type === 'room' ? floor.rooms.find((r) => r.id === selection.id) : undefined;
  const selectedPin =
    selection?.type === 'pin' ? floor.pins.find((p) => p.id === selection.id) : undefined;
  const selectedFurniture =
    selection?.type === 'furniture'
      ? (floor.furniture ?? []).find((f) => f.id === selection.id)
      : undefined;
  const selectedStructure =
    selection?.type === 'structure'
      ? (floor.structures ?? []).find((s) => s.id === selection.id)
      : undefined;
  const selectedCableTray =
    selection?.type === 'cable_tray'
      ? (floor.cableTrays ?? []).find((t) => t.id === selection.id)
      : undefined;

  const [trayWidthDraft, setTrayWidthDraft] = useState('');
  const [trayHeightDraft, setTrayHeightDraft] = useState('');
  const [trayElevDraft, setTrayElevDraft] = useState('');
  const [trayRotDraft, setTrayRotDraft] = useState('');

  const selectedTrayCurrentDeg = useMemo(() => {
    if (!selectedCableTray) return 0;
    const route =
      selectedCableTray.points3D ??
      selectedCableTray.points.map((point) => ({
        ...point,
        z: selectedCableTray.elevation,
      }));
    return Number(
      getCableTrayPlanRotationDegrees(route, selectedCableTray.planRotationDegrees).toFixed(1)
    );
  }, [selectedCableTray]);

  useEffect(() => {
    if (!selectedCableTray) return;
    setTrayWidthDraft(String(Math.round(selectedCableTray.width * 1000)));
    setTrayHeightDraft(String(Math.round(selectedCableTray.height * 1000)));
    setTrayElevDraft(String(selectedCableTray.elevation));
    setTrayRotDraft(String(selectedTrayCurrentDeg));
  }, [
    selectedCableTray?.id,
    selectedCableTray?.width,
    selectedCableTray?.height,
    selectedCableTray?.elevation,
    selectedTrayCurrentDeg,
  ]);

  const commitTrayWidth = () => {
    if (!selectedCableTray) return;
    const parsed = Number(trayWidthDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setTrayWidthDraft(String(Math.round(selectedCableTray.width * 1000)));
      return;
    }
    const clampedM = roundToMm(Math.max(0.03, Math.min(1.5, parsed / 1000)));
    updateCableTray(selectedCableTray.id, { width: clampedM });
    setTrayWidthDraft(String(Math.round(clampedM * 1000)));
  };

  const commitTrayHeight = () => {
    if (!selectedCableTray) return;
    const parsed = Number(trayHeightDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setTrayHeightDraft(String(Math.round(selectedCableTray.height * 1000)));
      return;
    }
    const clampedM = roundToMm(Math.max(0.025, Math.min(0.6, parsed / 1000)));
    updateCableTray(selectedCableTray.id, { height: clampedM });
    setTrayHeightDraft(String(Math.round(clampedM * 1000)));
  };

  const commitTrayElevation = () => {
    if (!selectedCableTray) return;
    const parsed = Number(trayElevDraft);
    if (!Number.isFinite(parsed)) {
      setTrayElevDraft(String(selectedCableTray.elevation));
      return;
    }
    const clamped = roundToMm(Math.max(0.02, Math.min(15, parsed)));
    updateCableTray(selectedCableTray.id, { elevation: clamped });
    setTrayElevDraft(String(clamped));
  };

  const applyTrayRotation = (targetDegrees: number) => {
    if (!selectedCableTray || !Number.isFinite(targetDegrees)) return;
    const route =
      selectedCableTray.points3D ??
      selectedCableTray.points.map((point) => ({
        ...point,
        z: selectedCableTray.elevation,
      }));
    const currentDegrees = getCableTrayPlanRotationDegrees(
      route,
      selectedCableTray.planRotationDegrees
    );
    const normalizedTarget = ((targetDegrees % 360) + 360) % 360;
    const points3D = rotateCableTrayPlan(route, normalizedTarget, currentDegrees);
    const drops = rotateCableTrayDrops(
      selectedCableTray.drops,
      route,
      normalizedTarget,
      currentDegrees
    );
    updateCableTray(selectedCableTray.id, {
      points3D,
      points: points3D.map(({ x, y }) => ({ x, y })),
      drops,
      planRotationDegrees: normalizedTarget,
    });
    setTrayRotDraft(String(Number(normalizedTarget.toFixed(1))));
  };

  const commitTrayRotation = () => {
    if (!selectedCableTray) return;
    const trimmed = trayRotDraft.trim();
    if (!trimmed) {
      setTrayRotDraft(String(selectedTrayCurrentDeg));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setTrayRotDraft(String(selectedTrayCurrentDeg));
      return;
    }
    applyTrayRotation(parsed);
  };
  const selectedRaisedFloor =
    selection?.type === 'raised_floor'
      ? (floor.raisedFloors ?? []).find((rf) => rf.id === selection.id)
      : undefined;
  const selectedCustomAsset =
    selectedFurniture?.presetId === 'custom_model' && selectedFurniture.customModelId
      ? (project.customModels ?? []).find((m) => m.id === selectedFurniture.customModelId)
      : undefined;
  const [lockFurnitureRatio, setLockFurnitureRatio] = useState(true);

  const handlePinImageFiles = async (pinId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    let failedCount = 0;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const res = await compressImageFile(file, { maxEdge: 1024, quality: 0.78 });
        const baseCaption = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        addPinPhoto(pinId, {
          caption: baseCaption || 'Ảnh khảo sát hiện trường',
          dataUrl: res.dataUrl,
        });
      } catch {
        failedCount += 1;
      }
    }
    if (failedCount > 0) {
      showToast(`Không thể đọc ${failedCount} tệp ảnh (định dạng không hỗ trợ hoặc tệp lỗi).`);
    }
  };

  const wallMaterials = project.materials.filter((m) => m.category === 'wall_paint');
  const floorMaterials = project.materials.filter((m) => m.category === 'floor_finish');

  const panelContent = (
    <div className="flex flex-col h-full bg-surface-panel text-ink-primary">
      {/* Header Tabs */}
      <div className="p-2 border-b border-surface-border flex items-center justify-between gap-2 shrink-0">
        <div className="flex-1 grid grid-cols-2 gap-1 bg-surface-elevated p-1 rounded-xl border border-surface-border">
          <button
            type="button"
            onClick={() => setRightTab('boq')}
            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              rightTab === 'boq'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Bóc tách (BOQ)</span>
          </button>
          <button
            type="button"
            onClick={() => setRightTab('inspector')}
            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              rightTab === 'inspector'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Thuộc tính</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileSheetOpen(false)}
          className="lg:hidden h-9 w-9 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {rightTab === 'boq' ? (
          <>
            {/* Multi-Floor BOQ Scope Toggle */}
            {project.floors.length > 1 && (
              <div className="grid grid-cols-2 gap-1 bg-surface-elevated p-1 rounded-xl border border-surface-border">
                <button
                  type="button"
                  onClick={() => setBoqScope('active_floor')}
                  className={`h-7 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    boqScope === 'active_floor'
                      ? 'bg-brand-600 text-white'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span>{floor.name.replace(/\s*\(.*?\)/, '')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBoqScope('all_floors')}
                  className={`h-7 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    boqScope === 'all_floors'
                      ? 'bg-emerald-600 text-white'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Building2 className="w-3 h-3" />
                  <span>Cả {project.floors.length} tầng</span>
                </button>
              </div>
            )}

            {/* Grand Total Hero Card */}
            <div className="rounded-2xl bg-gradient-to-br from-brand-600 to-brand-700 p-4 text-white shadow-md">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-medium text-brand-100 uppercase tracking-wider">
                  Dự toán hoàn thiện sơ bộ
                </div>
                {phaseFilter !== 'all' && (
                  <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-semibold text-white">
                    Lọc: {PHASE_LABEL[phaseFilter]}
                  </span>
                )}
              </div>
              <div className="text-2xl font-bold font-mono tracking-tight mt-1">
                {formatVND(boq.grandTotal)}
              </div>
              <div className="mt-2 pt-2 border-t border-white/15 flex items-center justify-between text-[11px] text-brand-100">
                <span>
                  {boqScope === 'all_floors' && project.floors.length > 1
                    ? `Tổng hợp ${project.floors.length} tầng`
                    : `${floor.name.replace(/\s*\(.*?\)/, '')} • ${PHASE_LABEL[phaseFilter]}`}
                </span>
                <span className="font-mono font-semibold">{boq.lineItems.length} hạng mục</span>
              </div>
            </div>

            {/* Detailed Material Takeoff & Statistics Export CTA */}
            <button
              type="button"
              onClick={() => setMaterialTakeoffModalOpen(true)}
              className="w-full p-3 rounded-xl border border-emerald-500/45 bg-emerald-500/12 hover:bg-emerald-600 text-emerald-400 hover:text-white transition-all flex items-center justify-between gap-2 cursor-pointer group"
            >
              <div className="flex items-center gap-2.5 min-w-0 text-left">
                <Package className="w-4 h-4 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">
                    Tính khối lượng Vật tư & Xuất thống kê
                  </div>
                  <div className="text-[10px] opacity-80 truncate">
                    Gạch, xi măng, sơn, cáp... • Xuất Excel, CSV, PDF, JSON
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 group-hover:bg-white/20 text-[10px] font-bold shrink-0">
                Mở BOM
              </span>
            </button>

            {/* 4 Key Architectural Takeoff KPIs */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Tổng diện tích sàn</div>
                <div className="text-lg font-bold font-mono text-ink-primary mt-0.5">
                  {boq.totalFloorArea.toFixed(2)} <span className="text-xs font-normal text-ink-muted">m²</span>
                </div>
                <div className="text-[10px] text-emerald-500 mt-0.5">{boq.roomCount} phòng kín</div>
              </div>

              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Sơn tường 2 mặt (thực)</div>
                <div className="text-lg font-bold font-mono text-ink-primary mt-0.5">
                  {boq.netPaintArea.toFixed(2)} <span className="text-xs font-normal text-ink-muted">m²</span>
                </div>
                <div className="text-[10px] text-brand-500 mt-0.5">
                  Đã trừ {boq.openingDeductionOneFace.toFixed(1)} m² cửa
                </div>
              </div>

              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Khối xây tường</div>
                <div className="text-base font-bold font-mono text-ink-primary mt-0.5">
                  {boq.wallMasonryVolume.toFixed(2)} <span className="text-xs font-normal text-ink-muted">m³</span>
                </div>
                <div className="text-[10px] text-ink-muted mt-0.5">Tổng dài {boq.totalWallLength.toFixed(1)} m</div>
              </div>

              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Cửa đi / Cửa sổ</div>
                <div className="text-base font-bold font-mono text-ink-primary mt-0.5">
                  {boq.doorCount} <span className="text-xs font-normal text-ink-muted">đi</span> / {boq.windowCount}{' '}
                  <span className="text-xs font-normal text-ink-muted">sổ</span>
                </div>
                <div className="text-[10px] text-ink-muted mt-0.5">Len tường {boq.totalSkirtingLength.toFixed(1)} m</div>
              </div>
            </div>

            {/* Extra KPI Strip for Ceilings, Furniture, Structures & Demolition when present */}
            {(boq.totalCeilingArea > 0 || boq.furnitureCount > 0 || boq.demolishWallArea > 0 || boq.structureCount > 0) && (
              <div className="grid grid-cols-2 gap-2">
                {boq.totalCeilingArea > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-2.5">
                    <div className="text-[10px] text-ink-muted flex items-center gap-1">
                      <Layers className="w-3 h-3 text-amber-500" /> Trần & Mái 3D
                    </div>
                    <div className="text-sm font-bold font-mono text-ink-primary mt-0.5">
                      {boq.totalCeilingArea.toFixed(2)}{' '}
                      <span className="text-[10px] font-normal text-ink-muted">m²</span>
                    </div>
                    <div className="text-[10px] text-amber-500">Đã tính vào BOQ</div>
                  </div>
                )}
                {boq.furnitureCount > 0 && (
                  <div className="rounded-xl border border-violet-500/30 bg-violet-500/8 p-2.5">
                    <div className="text-[10px] text-ink-muted flex items-center gap-1">
                      <Armchair className="w-3 h-3 text-violet-500" /> Nội thất 3D
                    </div>
                    <div className="text-sm font-bold font-mono text-ink-primary mt-0.5">
                      {boq.furnitureCount} <span className="text-[10px] font-normal text-ink-muted">món</span>
                    </div>
                    <div className="text-[10px] font-mono text-violet-400">{formatVND(boq.furnitureTotal)}</div>
                  </div>
                )}
                {boq.structureCount > 0 && (
                  <div className="rounded-xl border border-sky-500/30 bg-sky-500/8 p-2.5">
                    <div className="text-[10px] text-ink-muted flex items-center gap-1">
                      <Columns3 className="w-3 h-3 text-sky-400" /> Kết cấu (Cột/Dầm/Gen)
                    </div>
                    <div className="text-sm font-bold font-mono text-ink-primary mt-0.5">
                      {boq.structureCount} <span className="text-[10px] font-normal text-ink-muted">cấu kiện</span>
                    </div>
                    <div className="text-[10px] font-mono text-sky-400">
                      Thể tích {boq.structureVolume.toFixed(2)} m³
                    </div>
                  </div>
                )}
                {boq.demolishWallArea > 0 && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/8 p-2.5">
                    <div className="text-[10px] text-ink-muted">Tường đập phá</div>
                    <div className="text-sm font-bold font-mono text-ink-primary mt-0.5">
                      {boq.demolishWallArea.toFixed(2)}{' '}
                      <span className="text-[10px] font-normal text-ink-muted">m²</span>
                    </div>
                    <div className="text-[10px] text-rose-400">Hạng mục phá dỡ</div>
                  </div>
                )}
              </div>
            )}

            {/* Detailed Editable BOQ Table */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                  Bảng bóc tách & Đơn giá (VNĐ)
                </h3>
                <span className="text-[10px] text-ink-muted shrink-0">Sửa đơn giá trực tiếp</span>
              </div>

              {boq.lineItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-surface-border p-4 text-center text-xs text-ink-muted">
                  Chưa có đối tượng tường hoặc phòng nào để bóc tách.
                </div>
              ) : (
                <div className="space-y-2">
                  {boq.lineItems.map((item) => {
                    const matchedMat =
                      project.materials.find((m) => item.id.endsWith(m.id)) ??
                      project.materials.find((m) => m.category === item.category);
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-surface-border bg-surface-elevated/70 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="shrink-0 whitespace-nowrap text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-500">
                                {item.code}
                              </span>
                              <span className="text-xs font-semibold text-ink-primary truncate">
                                {item.name}
                              </span>
                            </div>
                            <div className="text-[10px] text-ink-muted mt-1">{item.formulaNote}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold font-mono text-emerald-500">
                              {formatVND(item.totalPrice)}
                            </div>
                            <div className="text-[11px] font-mono text-ink-secondary">
                              {item.quantity} {item.unit}
                            </div>
                          </div>
                        </div>

                        {matchedMat && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-surface-border/60">
                            <label className="text-[10px] text-ink-muted">Đơn giá/{item.unit}:</label>
                            <input
                              type="number"
                              step={5000}
                              min={0}
                              value={matchedMat.unitPrice}
                              onChange={(e) =>
                                updateMaterialPrice(matchedMat.id, Number(e.target.value) || 0)
                              }
                              className="w-28 h-7 px-2 rounded-md border border-surface-border bg-surface-panel text-right text-xs font-mono font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Room Breakdown List */}
            {floor.rooms.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-brand-500" />
                  Danh sách phòng nhận diện tự động ({floor.rooms.length})
                </h3>
                <div className="space-y-1.5">
                  {floor.rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setSelection({ type: 'room', id: room.id })}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-surface-border bg-surface-elevated/60 hover:border-brand-500 transition-colors text-left cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-semibold text-ink-primary">{room.name}</div>
                        <div className="text-[10px] text-ink-muted">
                          Chu vi {polygonPerimeter(room.polygon).toFixed(2)} m
                        </div>
                      </div>
                      <span className="text-xs font-mono font-bold text-brand-500">
                        {polygonArea(room.polygon).toFixed(2)} m²
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          /* INSPECTOR TAB */
          <div className="space-y-4">
            {selectedWall ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-brand-500 uppercase">Đối tượng IfcWall</div>
                    <h3 className="text-sm font-bold text-ink-primary">Thông số Tường</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteWall(selectedWall.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                {/* Exact Length Input (Syncs 2D & 3D immediately) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    Chiều dài chính xác ({project.displayUnit})
                  </label>
                  <input
                    type="number"
                    step={project.displayUnit === 'mm' ? 50 : 0.05}
                    min={0.2}
                    key={`${selectedWall.id}-${wallLength(selectedWall).toFixed(3)}-${project.displayUnit}`}
                    defaultValue={
                      project.displayUnit === 'mm'
                        ? Math.round(wallLength(selectedWall) * 1000)
                        : Number(wallLength(selectedWall).toFixed(3))
                    }
                    onBlur={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val) && val > 0) {
                        setWallLengthExact(
                          selectedWall.id,
                          project.displayUnit === 'mm' ? val / 1000 : val
                        );
                      }
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-bold text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                  <div className="text-[10px] text-ink-muted">
                    Nguồn đo: <span className="font-mono">{selectedWall.captureSource}</span> • Nhập số rồi nhấn ra ngoài để khóa kích thước.
                  </div>
                </div>

                {/* Thickness Quick Pills */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Bề dày tường (mm)</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[0.11, 0.2, 0.22].map((th) => (
                      <button
                        key={th}
                        type="button"
                        onClick={() => updateWall(selectedWall.id, { thickness: th })}
                        className={`h-9 rounded-lg text-xs font-mono font-semibold border cursor-pointer ${
                          Math.abs(selectedWall.thickness - th) < 0.01
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {Math.round(th * 1000)} mm
                      </button>
                    ))}
                  </div>
                </div>

                {/* Wall Height */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chiều cao tường (m)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={1.0}
                    max={15.0}
                    value={selectedWall.height}
                    onChange={(e) =>
                      updateWall(selectedWall.id, {
                        height: Math.max(1, Math.min(15, Number(e.target.value) || 2.8)),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {[2.8, 3.2, 4.5, 6.0, 8.0].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => updateWall(selectedWall.id, { height: h })}
                        className={`h-7 rounded-md text-[10px] font-mono font-semibold border cursor-pointer ${
                          Math.abs(selectedWall.height - h) < 0.05
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border hover:border-brand-500'
                        }`}
                      >
                        {h.toFixed(1)}m
                      </button>
                    ))}
                  </div>
                </div>

                {/* Phase: Existing / New / Demolish */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Trạng thái cải tạo</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'existing', label: 'Hiện trạng' },
                        { id: 'new', label: 'Xây mới' },
                        { id: 'demolish', label: 'Đập phá' },
                      ] as Array<{ id: WallPhase; label: string }>
                    ).map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => updateWall(selectedWall.id, { phase: ph.id })}
                        className={`h-9 rounded-lg text-xs font-semibold border cursor-pointer ${
                          selectedWall.phase === ph.id
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {ph.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Surface Finish Material */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Vật liệu hoàn thiện</label>
                  <select
                    value={selectedWall.materialId}
                    onChange={(e) => updateWall(selectedWall.id, { materialId: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-medium text-ink-primary"
                  >
                    {wallMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({formatVND(m.unitPrice)}/m²)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : selectedOpening ? (() => {
              const isDoorLike = selectedOpening.type === 'door' || selectedOpening.type === 'arch';
              const activeVariant = resolveOpeningVariant(selectedOpening);
              const hostWall = floor.walls.find((w) => w.id === selectedOpening.wallId);
              const maxHostW = hostWall ? Math.max(0.4, wallLength(hostWall) - 0.15) : 10;
              const maxHostH = hostWall ? Math.max(0.4, hostWall.height - 0.05) : 10;

              return (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-amber-500 uppercase">
                      {selectedOpening.type === 'window'
                        ? 'IfcWindow'
                        : selectedOpening.type === 'arch'
                          ? 'IfcOpening (Ô thông)'
                          : 'IfcDoor'}
                    </div>
                    <h3 className="text-sm font-bold text-ink-primary">
                      {selectedOpening.label ?? 'Cửa / Ô mở'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteOpening(selectedOpening.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                {/* Opening Variant Picker */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    {isDoorLike ? 'Kiểu cửa đi (7 loại)' : 'Kiểu cửa sổ (6 loại)'}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(isDoorLike ? DOOR_PRESETS : WINDOW_PRESETS).map((preset) => {
                      const active = activeVariant === preset.id;
                      const presetSill = 'defaultSillHeight' in preset ? preset.defaultSillHeight : 0;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            const nextW = roundToMm(Math.min(preset.defaultWidth, maxHostW));
                            const nextSill = roundToMm(
                              Math.min(presetSill, Math.max(0, maxHostH - 0.45))
                            );
                            const nextH = roundToMm(
                              Math.max(0.4, Math.min(preset.defaultHeight, maxHostH - nextSill))
                            );
                            updateOpening(selectedOpening.id, {
                              type: preset.id === 'arch' ? 'arch' : isDoorLike ? 'door' : 'window',
                              variant: preset.id,
                              width: nextW,
                              height: nextH,
                              sillHeight: nextSill,
                            });
                          }}
                          title={preset.description}
                          className={`px-2 py-1.5 rounded-lg text-left border transition-colors cursor-pointer ${
                            active
                              ? isDoorLike
                                ? 'bg-amber-600 text-white border-amber-500'
                                : 'bg-sky-600 text-white border-sky-500'
                              : 'bg-surface-elevated text-ink-secondary border-surface-border hover:border-brand-500'
                          }`}
                        >
                          <div className="text-[11px] font-semibold truncate">{preset.shortName}</div>
                          <div className={`text-[9.5px] font-mono ${active ? 'text-white/85' : 'text-ink-muted'}`}>
                            {preset.defaultWidth.toFixed(1)}×{preset.defaultHeight.toFixed(1)}m
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Flip Swing / Projection Direction */}
                <button
                  type="button"
                  onClick={() =>
                    updateOpening(selectedOpening.id, { swingFlip: !selectedOpening.swingFlip })
                  }
                  className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-brand-500" />
                  <span>
                    Lật chiều mở ({selectedOpening.swingFlip ? 'Mặt ngược lại' : 'Mặt mặc định'})
                  </span>
                </button>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Ký hiệu cửa</label>
                  <input
                    type="text"
                    value={selectedOpening.label ?? ''}
                    onChange={(e) => updateOpening(selectedOpening.id, { label: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Rộng (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={10}
                      value={selectedOpening.width}
                      onChange={(e) =>
                        updateOpening(selectedOpening.id, {
                          width: Math.max(0.4, Math.min(10, Number(e.target.value) || 0.9)),
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Cao (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={10}
                      value={selectedOpening.height}
                      onChange={(e) =>
                        updateOpening(selectedOpening.id, {
                          height: Math.max(0.4, Math.min(10, Number(e.target.value) || 2.1)),
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    Cao độ bậu cửa so với sàn (m)
                  </label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={10.0}
                    value={selectedOpening.sillHeight}
                    onChange={(e) =>
                      updateOpening(selectedOpening.id, {
                        sillHeight: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                  />
                </div>

                <div className="rounded-xl bg-surface-elevated p-3 text-xs text-ink-secondary">
                  Diện tích ô cửa tự động trừ khi sơn tường:{' '}
                  <strong className="font-mono text-brand-500">
                    {(selectedOpening.width * selectedOpening.height).toFixed(2)} m²
                  </strong>{' '}
                  (×2 mặt = {(selectedOpening.width * selectedOpening.height * 2).toFixed(2)} m²)
                </div>
              </div>
              );
            })() : selectedRoom ? (() => {
              const roomCeilType: CeilingType = selectedRoom.ceilingType ?? 'none';
              const roomCeilH = selectedRoom.ceilingHeight ?? floor.defaultCeilingHeight;
              const isLowerThanFloor = roomCeilH < floor.defaultCeilingHeight - 0.15;
              const ceilPreset = getCeilingPreset(roomCeilType);

              return (
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-bold text-emerald-500 uppercase">Không gian IfcSpace</div>
                  <h3 className="text-sm font-bold text-ink-primary">Thông số Phòng</h3>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tên phòng</label>
                  <input
                    type="text"
                    value={selectedRoom.name}
                    onChange={(e) => updateRoom(selectedRoom.id, { name: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Vật liệu lát sàn</label>
                  <select
                    value={selectedRoom.floorMaterialId}
                    onChange={(e) => updateRoom(selectedRoom.id, { floorMaterialId: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-medium text-ink-primary"
                  >
                    {floorMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({formatVND(m.unitPrice)}/m²)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Raised Technical Floor (+150mm, 600x600 Server Room grid) */}
                <div className="rounded-xl border border-sky-500/35 bg-sky-500/8 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-sky-400" />
                      Sàn nâng kỹ thuật (Server / MEP)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateRoom(selectedRoom.id, {
                          raisedFloorHeight: (selectedRoom.raisedFloorHeight ?? 0) > 0.01 ? 0 : 0.15,
                          raisedFloorTileSize: selectedRoom.raisedFloorTileSize ?? 0.6,
                        })
                      }
                      className={`h-6 px-2.5 rounded-lg text-[10px] font-bold border cursor-pointer transition-colors ${
                        (selectedRoom.raisedFloorHeight ?? 0) > 0.01
                          ? 'bg-sky-600 text-white border-sky-500'
                          : 'bg-surface-panel text-ink-secondary border-surface-border hover:border-sky-500'
                      }`}
                    >
                      {(selectedRoom.raisedFloorHeight ?? 0) > 0.01 ? 'Đang bật ✓' : 'Bật sàn +150'}
                    </button>
                  </div>

                  {(selectedRoom.raisedFloorHeight ?? 0) > 0.01 && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-ink-muted mb-0.5">Cao độ nâng (mm)</label>
                          <div className="flex items-center gap-1">
                            {[0.15, 0.2, 0.3].map((h) => (
                              <button
                                key={h}
                                type="button"
                                onClick={() => updateRoom(selectedRoom.id, { raisedFloorHeight: h })}
                                className={`flex-1 h-7 rounded-md text-[10px] font-mono font-bold border cursor-pointer ${
                                  Math.abs((selectedRoom.raisedFloorHeight ?? 0) - h) < 0.01
                                    ? 'bg-sky-600 text-white border-sky-500'
                                    : 'bg-surface-panel text-ink-secondary border-surface-border'
                                }`}
                              >
                                +{Math.round(h * 1000)}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] text-ink-muted mb-0.5">Khổ tấm (m)</label>
                          <input
                            type="number"
                            step={0.1}
                            min={0.3}
                            max={1.2}
                            value={selectedRoom.raisedFloorTileSize ?? 0.6}
                            onChange={(e) =>
                              updateRoom(selectedRoom.id, {
                                raisedFloorTileSize: roundToMm(Math.max(0.3, Number(e.target.value) || 0.6)),
                              })
                            }
                            className="w-full h-7 px-2 rounded-md border border-surface-border bg-surface-panel font-mono text-xs font-semibold text-ink-primary"
                          />
                        </div>
                      </div>
                      <div className="text-[10.5px] text-sky-400 font-mono">
                        Ước tính: ~
                        {Math.ceil(
                          (polygonArea(selectedRoom.polygon) /
                            Math.pow(selectedRoom.raisedFloorTileSize ?? 0.6, 2)) *
                            1.05
                        )}{' '}
                        tấm {Math.round((selectedRoom.raisedFloorTileSize ?? 0.6) * 1000)}×
                        {Math.round((selectedRoom.raisedFloorTileSize ?? 0.6) * 1000)}mm (+5% cắt góc)
                      </div>
                    </div>
                  )}
                </div>

                {/* 3D Ceiling & Independent Room Height (Warehouse / Room-in-Room support) */}
                <div className="rounded-xl border border-surface-border bg-surface-elevated/60 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-amber-500" />
                      Trần 3D của phòng
                    </span>
                    <span className="text-[10px] font-mono text-ink-muted">
                      Tầng/Kho: {floor.defaultCeilingHeight.toFixed(1)}m
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-ink-secondary">Kiểu trần 3D</label>
                    <select
                      value={roomCeilType}
                      onChange={(e) =>
                        updateRoom(selectedRoom.id, {
                          ceilingType: e.target.value as CeilingType,
                          ceilingHeight: selectedRoom.ceilingHeight ?? floor.defaultCeilingHeight,
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-semibold text-ink-primary"
                    >
                      {CEILING_PRESETS.map((cp) => (
                        <option key={cp.id} value={cp.id}>
                          {cp.name}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-ink-muted leading-snug">{ceilPreset.description}</p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-ink-secondary">
                        Cao độ trần phòng (m)
                      </label>
                      <input
                        type="number"
                        step={0.1}
                        min={1.8}
                        max={15.0}
                        value={roomCeilH}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (!Number.isFinite(val)) return;
                          updateRoom(selectedRoom.id, {
                            ceilingHeight: roundToMm(Math.max(1.8, Math.min(15.0, val))),
                          });
                        }}
                        className="w-24 h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono font-bold text-right text-ink-primary"
                      />
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[2.6, 2.8, 3.2, floor.defaultCeilingHeight].map((h, idx) => (
                        <button
                          key={`${idx}-${h}`}
                          type="button"
                          onClick={() => updateRoom(selectedRoom.id, { ceilingHeight: h })}
                          className={`h-6 rounded-md text-[10px] font-mono font-semibold border cursor-pointer ${
                            Math.abs(roomCeilH - h) < 0.05
                              ? 'bg-amber-600 text-white border-amber-500'
                              : 'bg-surface-panel text-ink-secondary border-surface-border hover:border-brand-500'
                          }`}
                        >
                          {idx === 3 ? 'Theo tầng' : `${h.toFixed(1)}m`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {isLowerThanFloor && (
                    <div className="rounded-lg bg-emerald-500/12 border border-emerald-500/30 px-2.5 py-1.5 text-[10.5px] text-emerald-500 leading-snug">
                      Phòng kín trần thấp ({roomCeilH.toFixed(1)}m &lt; kho {floor.defaultCeilingHeight.toFixed(1)}m) — luôn hiển thị đặc bên trong mái kho ở chế độ 3D X-Ray.
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => syncRoomWallsHeight(selectedRoom.id, roomCeilH)}
                    title="Tự động hạ/nâng chiều cao các đoạn tường bao quanh phòng này khớp với cao độ trần phòng (không làm thay đổi tường bao ngoài dài của kho)"
                    className="w-full h-8 px-2.5 rounded-lg bg-brand-600/15 hover:bg-brand-600 text-brand-500 hover:text-white border border-brand-500/35 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Đồng bộ tường quanh phòng = {roomCeilH.toFixed(1)}m
                  </button>

                  {roomCeilType !== 'none' && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">Màu trần</label>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {CEILING_COLOR_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => updateRoom(selectedRoom.id, { ceilingColor: hex })}
                            style={{ backgroundColor: hex }}
                            className={`w-6 h-6 rounded-md border-2 cursor-pointer transition-transform ${
                              (selectedRoom.ceilingColor ?? ceilPreset.defaultColor).toLowerCase() ===
                              hex.toLowerCase()
                                ? 'border-brand-500 scale-110'
                                : 'border-surface-border'
                            }`}
                            title={hex}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-surface-elevated p-3">
                    <div className="text-[11px] text-ink-muted">Diện tích sàn</div>
                    <div className="text-base font-bold font-mono text-brand-500">
                      {polygonArea(selectedRoom.polygon).toFixed(2)} m²
                    </div>
                  </div>
                  <div className="rounded-xl bg-surface-elevated p-3">
                    <div className="text-[11px] text-ink-muted">Chu vi phòng</div>
                    <div className="text-base font-bold font-mono text-ink-primary">
                      {polygonPerimeter(selectedRoom.polygon).toFixed(2)} m
                    </div>
                  </div>
                </div>
              </div>
              );
            })() : selectedFurniture ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-violet-500 uppercase flex items-center gap-1.5">
                      <span>
                        {selectedCustomAsset
                          ? `Mô hình 3D Import (.${selectedCustomAsset.format.toUpperCase()})`
                          : 'Nội thất 3D (IfcFurniture)'}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-ink-primary truncate">{selectedFurniture.name}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => rotateFurniture(selectedFurniture.id, Math.PI / 2)}
                      title="Xoay 90° (Space)"
                      className="h-8 w-8 rounded-lg bg-violet-500/15 text-violet-500 hover:bg-violet-600 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateFurniture(selectedFurniture.id)}
                      title="Nhân bản món nội thất này"
                      className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border text-ink-secondary hover:text-ink-primary flex items-center justify-center cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteFurniture(selectedFurniture.id)}
                      title="Xóa nội thất (Delete)"
                      className="h-8 px-2 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tên vật phẩm / nội thất</label>
                  <input
                    type="text"
                    value={selectedFurniture.name}
                    onChange={(e) => updateFurniture(selectedFurniture.id, { name: e.target.value })}
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                {/* Dimensions W x D x H with Ratio Lock & Reset */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-ink-secondary">Kích thước (m)</label>
                    <div className="flex items-center gap-1">
                      {selectedCustomAsset && (
                        <button
                          type="button"
                          onClick={() =>
                            updateFurniture(selectedFurniture.id, {
                              width: selectedCustomAsset.width,
                              depth: selectedCustomAsset.depth,
                              height: selectedCustomAsset.height,
                            })
                          }
                          title="Khôi phục kích thước gốc theo bản vẽ import"
                          className="px-1.5 py-0.5 rounded-md border border-surface-border bg-surface-elevated hover:border-brand-500 text-[10px] font-semibold text-ink-secondary flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-2.5 h-2.5" /> Gốc
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setLockFurnitureRatio((v) => !v)}
                        className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                          lockFurnitureRatio
                            ? 'border-violet-500/40 bg-violet-500/15 text-violet-400'
                            : 'border-surface-border bg-surface-elevated text-ink-muted'
                        }`}
                      >
                        {lockFurnitureRatio ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                        <span>{lockFurnitureRatio ? 'Tỷ lệ' : 'Tự do'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { axis: 'width', label: 'Rộng (X)' },
                        { axis: 'depth', label: 'Sâu (Y)' },
                        { axis: 'height', label: 'Cao (Z)' },
                      ] as const
                    ).map(({ axis, label }) => (
                      <div key={axis} className="space-y-1">
                        <label className="text-[10px] text-ink-muted">{label}</label>
                        <input
                          type="number"
                          step={0.05}
                          min={0.05}
                          max={20}
                          value={selectedFurniture[axis]}
                          onChange={(e) => {
                            const nextVal = Math.max(0.05, Number(e.target.value) || selectedFurniture[axis]);
                            if (!lockFurnitureRatio) {
                              updateFurniture(selectedFurniture.id, { [axis]: roundToMm(nextVal) });
                            } else {
                              const ratio = nextVal / Math.max(0.05, selectedFurniture[axis]);
                              updateFurniture(selectedFurniture.id, {
                                width: roundToMm(Math.max(0.05, selectedFurniture.width * ratio)),
                                depth: roundToMm(Math.max(0.05, selectedFurniture.depth * ratio)),
                                height: roundToMm(Math.max(0.05, selectedFurniture.height * ratio)),
                              });
                            }
                          }}
                          className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Exact Position (X, Y) + Elevation Offset Z above floor */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    Vị trí X / Y & Cao độ so với sàn (m)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <span className="block text-[10px] text-ink-muted mb-0.5">X (m)</span>
                      <input
                        type="number"
                        step={0.1}
                        value={selectedFurniture.position.x}
                        onChange={(e) =>
                          updateFurniture(selectedFurniture.id, {
                            position: { ...selectedFurniture.position, x: roundToMm(Number(e.target.value) || 0) },
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-ink-muted mb-0.5">Y (m)</span>
                      <input
                        type="number"
                        step={0.1}
                        value={selectedFurniture.position.y}
                        onChange={(e) =>
                          updateFurniture(selectedFurniture.id, {
                            position: { ...selectedFurniture.position, y: roundToMm(Number(e.target.value) || 0) },
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-ink-muted mb-0.5">Cao độ Z</span>
                      <input
                        type="number"
                        step={0.1}
                        min={0}
                        max={6}
                        value={selectedFurniture.elevationOffset ?? 0}
                        onChange={(e) =>
                          updateFurniture(selectedFurniture.id, {
                            elevationOffset: roundToMm(Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-emerald-400"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { label: 'Sàn 0m', val: 0 },
                      { label: 'Bàn 0.8m', val: 0.8 },
                      { label: 'Treo 1.6m', val: 1.6 },
                      { label: 'Trần 2.2m', val: 2.2 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => updateFurniture(selectedFurniture.id, { elevationOffset: preset.val })}
                        className={`h-6 rounded-md text-[10px] font-mono font-semibold border cursor-pointer ${
                          Math.abs((selectedFurniture.elevationOffset ?? 0) - preset.val) < 0.02
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-surface-elevated text-ink-muted border-surface-border hover:text-ink-primary'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rotation Quick Presets + Free Angle Input */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-ink-secondary">Góc xoay</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step={15}
                        min={0}
                        max={360}
                        value={Math.round((((selectedFurniture.rotation * 180) / Math.PI) % 360 + 360) % 360)}
                        onChange={(e) => {
                          const deg = ((Number(e.target.value) || 0) % 360 + 360) % 360;
                          updateFurniture(selectedFurniture.id, { rotation: (deg * Math.PI) / 180 });
                        }}
                        className="w-16 h-6 px-1.5 rounded-md border border-surface-border bg-surface-elevated text-right text-[11px] font-mono font-semibold text-ink-primary"
                      />
                      <span className="text-[11px] text-ink-muted">°</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[0, 90, 180, 270].map((deg) => {
                      const curDeg = Math.round((((selectedFurniture.rotation * 180) / Math.PI) % 360 + 360) % 360);
                      const isCur = Math.abs(curDeg - deg) < 3;
                      return (
                        <button
                          key={deg}
                          type="button"
                          onClick={() =>
                            updateFurniture(selectedFurniture.id, { rotation: (deg * Math.PI) / 180 })
                          }
                          className={`h-8 rounded-lg text-xs font-mono font-semibold border cursor-pointer ${
                            isCur
                              ? 'bg-violet-600 text-white border-violet-600'
                              : 'bg-surface-elevated text-ink-secondary border-surface-border'
                          }`}
                        >
                          {deg}°
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color Swatches */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Màu vật liệu</label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {FURNITURE_COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateFurniture(selectedFurniture.id, { color: hex })}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-lg border-2 cursor-pointer transition-transform ${
                          selectedFurniture.color.toLowerCase() === hex.toLowerCase()
                            ? 'border-white scale-110 ring-2 ring-brand-500'
                            : 'border-surface-border'
                        }`}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>

                {/* Phase: Existing / New / Demolish */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Giai đoạn cải tạo</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'existing', label: 'Hiện trạng' },
                        { id: 'new', label: 'Xây mới' },
                        { id: 'demolish', label: 'Đập phá' },
                      ] as Array<{ id: WallPhase; label: string }>
                    ).map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => updateFurniture(selectedFurniture.id, { phase: ph.id })}
                        className={`h-8 rounded-lg text-xs font-semibold border cursor-pointer ${
                          selectedFurniture.phase === ph.id
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {ph.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Estimated Unit Price */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Dự toán đơn giá (VNĐ)</label>
                  <input
                    type="number"
                    step={500000}
                    min={0}
                    value={selectedFurniture.unitPrice}
                    onChange={(e) =>
                      updateFurniture(selectedFurniture.id, {
                        unitPrice: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-bold text-emerald-500"
                  />
                </div>
              </div>
            ) : selectedStructure ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-sky-400 uppercase">
                      {selectedStructure.type === 'column'
                        ? 'Cột kết cấu (IfcColumn)'
                        : selectedStructure.type === 'beam'
                          ? 'Dầm trần (IfcBeam)'
                          : 'Hộp kỹ thuật (MEP Shaft)'}
                    </div>
                    <h3 className="text-sm font-bold text-ink-primary truncate">{selectedStructure.name}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => rotateStructure(selectedStructure.id, Math.PI / 2)}
                      title="Xoay 90° (Space)"
                      className="h-8 w-8 rounded-lg bg-sky-500/15 text-sky-400 hover:bg-sky-600 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateStructure(selectedStructure.id)}
                      title="Nhân bản cấu kiện này"
                      className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border text-ink-secondary hover:text-ink-primary flex items-center justify-center cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteStructure(selectedStructure.id)}
                      title="Xóa cấu kiện (Delete)"
                      className="h-8 px-2 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tên / Ký hiệu cấu kiện</label>
                  <input
                    type="text"
                    value={selectedStructure.name}
                    onChange={(e) => updateStructure(selectedStructure.id, { name: e.target.value })}
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                {/* Type & Cross-Section Shape */}
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'column', label: 'Cột' },
                      { id: 'beam', label: 'Dầm' },
                      { id: 'shaft', label: 'Hộp gen' },
                    ] as Array<{ id: StructureType; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateStructure(selectedStructure.id, {
                          type: opt.id,
                          shape: opt.id === 'column' ? selectedStructure.shape : 'rect',
                          elevationOffset:
                            opt.id === 'beam'
                              ? roundToMm(Math.max(0.5, floor.defaultCeilingHeight - Math.min(0.5, selectedStructure.height)))
                              : 0,
                          height: opt.id === 'beam' ? Math.min(0.6, selectedStructure.height) : floor.defaultCeilingHeight,
                        })
                      }
                      className={`h-8 rounded-lg text-xs font-semibold border cursor-pointer ${
                        selectedStructure.type === opt.id
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-surface-elevated text-ink-secondary border-surface-border'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {selectedStructure.type === 'column' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'rect', label: '▢ Tiết diện Vuông / CN' },
                        { id: 'round', label: '◯ Tiết diện Tròn' },
                      ] as Array<{ id: StructureShape; label: string }>
                    ).map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => updateStructure(selectedStructure.id, { shape: sh.id })}
                        className={`h-8 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                          selectedStructure.shape === sh.id
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {sh.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Dimensions W x D x H */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-0.5">
                      {selectedStructure.type === 'beam' ? 'Nhịp dài (m)' : 'Rộng X (m)'}
                    </label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      max={20}
                      value={selectedStructure.width}
                      onChange={(e) =>
                        updateStructure(selectedStructure.id, {
                          width: roundToMm(Math.max(0.1, Number(e.target.value) || 0.3)),
                        })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-0.5">
                      {selectedStructure.type === 'beam' ? 'Bề rộng (m)' : 'Sâu Y (m)'}
                    </label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      max={10}
                      value={selectedStructure.depth}
                      onChange={(e) =>
                        updateStructure(selectedStructure.id, {
                          depth: roundToMm(Math.max(0.1, Number(e.target.value) || 0.3)),
                        })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-0.5">Cao Z (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      max={15}
                      value={selectedStructure.height}
                      onChange={(e) =>
                        updateStructure(selectedStructure.id, {
                          height: roundToMm(Math.max(0.1, Number(e.target.value) || 0.4)),
                        })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                {/* Bottom Elevation Offset + Quick Floor/Ceiling Snap */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-ink-secondary">Cao độ đáy so với sàn (m)</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateStructure(selectedStructure.id, { elevationOffset: 0 })}
                        className="px-1.5 py-0.5 rounded bg-surface-elevated border border-surface-border text-[10px] font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
                      >
                        Sát sàn
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateStructure(selectedStructure.id, {
                            elevationOffset: roundToMm(Math.max(0, floor.defaultCeilingHeight - selectedStructure.height)),
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-semibold text-amber-400 cursor-pointer"
                      >
                        Sát trần
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={8}
                    value={selectedStructure.elevationOffset}
                    onChange={(e) =>
                      updateStructure(selectedStructure.id, {
                        elevationOffset: roundToMm(Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-amber-400"
                  />
                </div>

                {/* Phase */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Trạng thái cải tạo</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'existing', label: 'Hiện trạng' },
                        { id: 'new', label: 'Xây mới' },
                        { id: 'demolish', label: 'Đập phá' },
                      ] as Array<{ id: WallPhase; label: string }>
                    ).map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => updateStructure(selectedStructure.id, { phase: ph.id })}
                        className={`h-8 rounded-lg text-xs font-semibold border cursor-pointer ${
                          selectedStructure.phase === ph.id
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {ph.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Technical Note */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Ghi chú kỹ thuật / Kết cấu</label>
                  <textarea
                    rows={3}
                    value={selectedStructure.note ?? ''}
                    onChange={(e) => updateStructure(selectedStructure.id, { note: e.target.value })}
                    placeholder="VD: Cột chịu lực không đập phá, đáy dầm +2.40m cần hạ trần..."
                    className="w-full p-2.5 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary leading-relaxed"
                  />
                </div>
              </div>
            ) : selectedCableTray ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-emerald-500 uppercase flex items-center gap-1.5">
                      <Cable className="w-3.5 h-3.5" />
                      <span>Hệ thống Máng cáp 3D (IfcCableCarrier)</span>
                    </div>
                    <h3 className="text-sm font-bold text-ink-primary truncate">{selectedCableTray.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteCableTray(selectedCableTray.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tên tuyến máng</label>
                  <input
                    type="text"
                    value={selectedCableTray.name}
                    onChange={(e) => updateCableTray(selectedCableTray.id, { name: e.target.value })}
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chủng loại máng</label>
                  <select
                    value={selectedCableTray.type}
                    onChange={(e) => {
                      const nextType = e.target.value as CableTrayType;
                      const preset = getCableTrayPreset(nextType, [
                        ...(project.customCableTrayTypes ?? []),
                        ...deviceCableTrayTypes,
                      ]);
                      updateCableTray(selectedCableTray.id, {
                        type: nextType,
                        typeName: preset.name,
                        isMesh: preset.isMesh,
                        heightRangeMm: preset.heightRangeMm,
                        thicknessRangeMm: preset.thicknessRangeMm,
                        width: preset.width,
                        height: preset.height,
                        color: preset.defaultColor,
                        unitPricePerMeter: preset.defaultUnitPrice,
                        elevation: preset.defaultElevation,
                      });
                    }}
                    className="w-full h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  >
                    {cableTrayPresets.map((p) => (
                      <option key={p.type} value={p.type}>
                        {p.name}
                        {p.heightRangeMm ? ` • H ${p.heightRangeMm} mm` : ''}
                        {p.thicknessRangeMm ? ` • t${p.thicknessRangeMm} mm` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-0.5">Rộng (mm)</label>
                    <input
                      type="number"
                      step={50}
                      min={30}
                      max={1500}
                      value={trayWidthDraft}
                      onChange={(e) => setTrayWidthDraft(e.target.value)}
                      onBlur={commitTrayWidth}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-0.5">Cao (mm)</label>
                    <input
                      type="number"
                      step={10}
                      min={25}
                      max={600}
                      value={trayHeightDraft}
                      onChange={(e) => setTrayHeightDraft(e.target.value)}
                      onBlur={commitTrayHeight}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ink-muted mb-0.5">Cao độ Z (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.02}
                      max={15}
                      value={trayElevDraft}
                      onChange={(e) => setTrayElevDraft(e.target.value)}
                      onBlur={commitTrayElevation}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="cable-tray-rotation"
                      className="text-xs font-semibold text-ink-secondary"
                    >
                      Góc xoay mặt bằng (°)
                    </label>
                    <div className="flex items-center gap-1">
                      {[-90, -45, 45, 90].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => applyTrayRotation(selectedTrayCurrentDeg + delta)}
                          className="h-6 px-1.5 rounded-md border border-surface-border bg-surface-elevated hover:border-brand-500 text-[10px] font-mono font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
                        >
                          {delta > 0 ? `+${delta}°` : `${delta}°`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="cable-tray-rotation"
                    aria-label="Góc xoay mặt bằng (độ)"
                    type="number"
                    min={0}
                    max={360}
                    step={1}
                    value={trayRotDraft}
                    onChange={(event) => setTrayRotDraft(event.currentTarget.value)}
                    onBlur={commitTrayRotation}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.currentTarget.blur();
                      }
                    }}
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                  />
                  <p className="text-[10px] text-ink-muted">
                    Nhập góc rồi nhấn Enter hoặc bấm nút ±45°/±90°; các đầu rẽ nhánh và đoạn đứng xoay đồng bộ.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    Tọa độ tuyến 3D (X/Y mặt bằng, Z cao độ m)
                  </label>
                  {(selectedCableTray.points3D ??
                    selectedCableTray.points.map((point) => ({
                      ...point,
                      z: selectedCableTray.elevation,
                    }))).map((point, index, points) => (
                    <div key={`${selectedCableTray.id}-route-${index}`} className="grid grid-cols-[32px_1fr_1fr_1fr] gap-1">
                      <span className="self-center text-[10px] text-ink-muted">P{index + 1}</span>
                      {(['x', 'y', 'z'] as const).map((axis) => (
                        <input
                          key={`${axis}-${point[axis]}`}
                          aria-label={`Điểm ${index + 1}, ${axis.toUpperCase()}`}
                          type="number"
                          step={0.05}
                          min={axis === 'z' ? 0.02 : undefined}
                          defaultValue={point[axis]}
                          onBlur={(event) => {
                            const parsed = Number(event.currentTarget.value);
                            if (!Number.isFinite(parsed)) {
                              event.currentTarget.value = String(point[axis]);
                              return;
                            }
                            const value = axis === 'z' ? roundToMm(Math.max(0.02, parsed)) : roundToMm(parsed);
                            const next3D = points.map((current) => ({ ...current }));
                            next3D[index][axis] = value;
                            updateCableTray(selectedCableTray.id, {
                              points3D: next3D,
                              points: next3D.map(({ x, y }) => ({ x, y })),
                              elevation: next3D[0]?.z ?? selectedCableTray.elevation,
                            });
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                          }}
                          className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-elevated text-[10px] font-mono text-ink-primary"
                        />
                      ))}
                    </div>
                  ))}
                </div>

                {/* Quick elevation presets: Under raised floor vs Overhead */}
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: 'Dưới sàn +0.06m', z: 0.06 },
                    { label: 'Máng điện +2.25m', z: 2.25 },
                    { label: 'Máng ELV +2.38m', z: 2.38 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => updateCableTray(selectedCableTray.id, { elevation: p.z })}
                      className={`h-7 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                        Math.abs(selectedCableTray.elevation - p.z) < 0.04
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-surface-elevated text-ink-secondary border-surface-border'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Đơn giá (VNĐ / mét dài)</label>
                  <input
                    type="number"
                    step={5000}
                    min={0}
                    value={selectedCableTray.unitPricePerMeter}
                    onChange={(e) =>
                      updateCableTray(selectedCableTray.id, {
                        unitPricePerMeter: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-surface-elevated p-3">
                    <div className="text-[11px] text-ink-muted">Tổng chiều dài</div>
                    <div className="text-base font-bold font-mono text-emerald-500">
                      {cableTrayLengthMeters(selectedCableTray).toFixed(2)} m
                    </div>
                  </div>
                  <div className="rounded-xl bg-surface-elevated p-3">
                    <div className="text-[11px] text-ink-muted">Thành tiền dự toán</div>
                    <div className="text-sm font-bold font-mono text-brand-500 mt-0.5">
                      {formatVND(
                        Math.round(
                          cableTrayLengthMeters(selectedCableTray) * selectedCableTray.unitPricePerMeter
                        )
                      )}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-ink-muted">
                  Nối thẳng: {cableTrayStraightJointCount(selectedCableTray)} cái (
                  {CABLE_TRAY_SECTION_LENGTH_METERS} m/đoạn)
                </p>

                {/* Vertical Drops into Racks / Panels */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-ink-secondary">
                    Điểm rẽ xuống tủ ({selectedCableTray.drops?.length ?? 0})
                  </div>
                  {(selectedCableTray.drops ?? []).length === 0 ? (
                    <div className="text-[11px] text-ink-muted rounded-xl border border-dashed border-surface-border p-2.5">
                      Bấm nút <strong>"+ Thêm điểm rẽ xuống tủ (Drop)"</strong> trên khung 2D rồi chạm vị trí các tủ Rack / Tủ điện để dựng ống rẽ đứng 3D.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {(selectedCableTray.drops ?? []).map((drop, i) => (
                        <div
                          key={drop.id}
                          className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface-elevated border border-surface-border text-xs"
                        >
                          <span className="font-mono text-[11px] text-ink-primary">
                            Drop #{i + 1} ({drop.position.x.toFixed(1)}, {drop.position.y.toFixed(1)}) → Z={drop.targetElevation}m
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteCableTrayDrop(selectedCableTray.id, drop.id)}
                            className="p-1 text-rose-500 hover:bg-rose-500/15 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : selectedRaisedFloor ? (() => {
              const rfArea = polygonArea(selectedRaisedFloor.polygon);
              const rfPerim = polygonPerimeter(selectedRaisedFloor.polygon);
              const rfPitch = Math.max(0.3, selectedRaisedFloor.tileSize || 0.6);
              const rfTiles = Math.ceil((rfArea / (rfPitch * rfPitch)) * 1.05);
              const rfTotal = Math.round(rfArea * Math.max(0, selectedRaisedFloor.unitPricePerM2));
              return (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-sky-400 uppercase">Sàn nâng kỹ thuật 3D</div>
                      <h3 className="text-sm font-bold text-ink-primary">Vùng Sàn nâng đã vẽ</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteRaisedFloor(selectedRaisedFloor.id)}
                      className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Xóa
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Tên vùng sàn nâng</label>
                    <input
                      type="text"
                      value={selectedRaisedFloor.name}
                      onChange={(e) => updateRaisedFloor(selectedRaisedFloor.id, { name: e.target.value })}
                      className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-ink-secondary">Cao độ mặt sàn (m)</label>
                      <span className="font-mono text-xs font-bold text-sky-400">
                        +{Math.round(selectedRaisedFloor.height * 1000)} mm
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[0.15, 0.2, 0.3, 0.45].map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => updateRaisedFloor(selectedRaisedFloor.id, { height: h })}
                          className={`h-8 rounded-lg font-mono text-xs font-bold border cursor-pointer ${
                            Math.abs(selectedRaisedFloor.height - h) < 0.01
                              ? 'bg-sky-600 text-white border-sky-500'
                              : 'bg-surface-elevated text-ink-secondary border-surface-border hover:border-sky-500'
                          }`}
                        >
                          +{Math.round(h * 1000)}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      max={1.2}
                      value={selectedRaisedFloor.height}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v >= 0.05) {
                          updateRaisedFloor(selectedRaisedFloor.id, { height: roundToMm(Math.min(1.2, v)) });
                        }
                      }}
                      className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">Khổ tấm mô-đun</label>
                      <select
                        value={selectedRaisedFloor.tileSize}
                        onChange={(e) =>
                          updateRaisedFloor(selectedRaisedFloor.id, { tileSize: Number(e.target.value) || 0.6 })
                        }
                        className="w-full h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary cursor-pointer"
                      >
                        <option value={0.6}>600 × 600 mm</option>
                        <option value={0.5}>500 × 500 mm</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">Giai đoạn</label>
                      <select
                        value={selectedRaisedFloor.phase}
                        onChange={(e) =>
                          updateRaisedFloor(selectedRaisedFloor.id, { phase: e.target.value as WallPhase })
                        }
                        className="w-full h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary cursor-pointer"
                      >
                        <option value="new">Xây mới</option>
                        <option value="existing">Hiện trạng</option>
                        <option value="demolish">Đập phá</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-sky-500/35 bg-sky-500/8 cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-ink-primary">Chế độ Xuyên thấu 3D (X-Ray)</div>
                      <div className="text-[10px] text-ink-muted">Nhìn xuyên mặt sàn thấy chân đế thép & máng cáp âm sàn</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedRaisedFloor.translucentDeck)}
                      onChange={(e) =>
                        updateRaisedFloor(selectedRaisedFloor.id, { translucentDeck: e.target.checked })
                      }
                      className="w-4 h-4 accent-sky-500 rounded shrink-0"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Đơn giá hoàn thiện (VNĐ / m²)</label>
                    <input
                      type="number"
                      step={50000}
                      min={0}
                      value={selectedRaisedFloor.unitPricePerM2}
                      onChange={(e) =>
                        updateRaisedFloor(selectedRaisedFloor.id, {
                          unitPricePerM2: Math.max(0, Math.round(Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-surface-elevated p-3">
                      <div className="text-[11px] text-ink-muted">Diện tích • Số tấm (+5%)</div>
                      <div className="text-sm font-bold font-mono text-sky-400">
                        {rfArea.toFixed(2)} m² • {rfTiles} tấm
                      </div>
                      <div className="text-[10px] font-mono text-ink-muted">Chu vi: {rfPerim.toFixed(2)} m</div>
                    </div>
                    <div className="rounded-xl bg-surface-elevated p-3">
                      <div className="text-[11px] text-ink-muted">Thành tiền dự toán</div>
                      <div className="text-sm font-bold font-mono text-emerald-400 mt-0.5">
                        {formatVND(rfTotal)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })() : selectedPin ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-rose-500 uppercase">Ghim 3D (IfcAnnotation)</div>
                    <h3 className="text-sm font-bold text-ink-primary">Ghi chú Hiện trường</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deletePin(selectedPin.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tiêu đề ghim</label>
                  <input
                    type="text"
                    value={selectedPin.title}
                    onChange={(e) => updatePin(selectedPin.id, { title: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Phân loại</label>
                    <select
                      value={selectedPin.category}
                      onChange={(e) =>
                        updatePin(selectedPin.id, { category: e.target.value as PinCategory })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="mep_electric">MEP — Điện</option>
                      <option value="mep_plumbing">MEP — Nước</option>
                      <option value="defect">Lỗi / Thấm / Nứt</option>
                      <option value="photo">Ảnh hiện trường</option>
                      <option value="note">Ghi chú chung</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Mức độ</label>
                    <select
                      value={selectedPin.severity}
                      onChange={(e) =>
                        updatePin(selectedPin.id, { severity: e.target.value as PinSeverity })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="info">Thông tin</option>
                      <option value="warning">Cảnh báo</option>
                      <option value="critical">Nghiêm trọng</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Cao độ Z so với sàn (m)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={4.0}
                    value={selectedPin.position.z}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isFinite(val)) return;
                      updatePin(selectedPin.id, {
                        position: { ...selectedPin.position, z: Math.max(0, Math.min(10, val)) },
                      });
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Mô tả hiện trạng</label>
                  <textarea
                    rows={3}
                    value={selectedPin.description}
                    onChange={(e) => updatePin(selectedPin.id, { description: e.target.value })}
                    className="w-full p-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary leading-relaxed"
                  />
                </div>

                {/* Attached Site Inspection Photos (Camera Capture + Gallery Upload + Lightbox) */}
                <div className="space-y-2.5 pt-2 border-t border-surface-border">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-emerald-500" />
                      Ảnh chụp hiện trường ({selectedPin.photos?.length ?? 0})
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => pinCameraInputRef.current?.click()}
                      className="h-9 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Chụp ảnh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => pinGalleryInputRef.current?.click()}
                      className="h-9 px-2.5 rounded-xl border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-brand-500" />
                      <span>Tải ảnh lên</span>
                    </button>
                  </div>

                  {(selectedPin.photos?.length ?? 0) === 0 ? (
                    <div className="rounded-xl border border-dashed border-surface-border p-3 text-center text-[11px] text-ink-muted leading-relaxed">
                      Chưa có ảnh chụp đính kèm. Chụp ảnh hiện trạng (tủ điện, ống nước, vết thấm) để lưu trực tiếp vào tọa độ Ghim 3D này.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {(selectedPin.photos ?? []).map((ph) => (
                        <div
                          key={ph.id}
                          className="group rounded-xl border border-surface-border bg-surface-elevated/80 overflow-hidden flex flex-col"
                        >
                          <div
                            onClick={() =>
                              setLightboxPhoto({
                                pinId: selectedPin.id,
                                pinTitle: selectedPin.title,
                                pinZ: selectedPin.position.z,
                                photo: ph,
                              })
                            }
                            className="relative h-24 bg-slate-900 cursor-pointer overflow-hidden"
                          >
                            <img
                              src={resolvePhotoUrl(ph)}
                              alt={ph.caption}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                              <Maximize2 className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                deletePinPhoto(selectedPin.id, ph.id);
                              }}
                              title="Xóa ảnh này"
                              className="absolute top-1 right-1 p-1 rounded-md bg-black/65 text-white hover:bg-rose-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={ph.caption}
                            onChange={(e) =>
                              updatePinPhotoCaption(selectedPin.id, ph.id, e.target.value)
                            }
                            placeholder="Chú thích ảnh..."
                            className="w-full px-2 py-1 bg-transparent text-[10px] font-medium text-ink-primary focus:outline-none focus:bg-surface-panel"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Project Metadata & Site Pins Overview */
              <div className="space-y-5">
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                    Thông tin Công trình
                  </h3>
                  <div className="space-y-2">
                    <label className="block text-[11px] text-ink-muted">Tên dự án</label>
                    <input
                      type="text"
                      value={project.name}
                      onChange={(e) => updateProjectMeta({ name: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-[11px] text-ink-muted">Chủ đầu tư</label>
                    <input
                      type="text"
                      value={project.clientName}
                      onChange={(e) => updateProjectMeta({ clientName: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-[11px] text-ink-muted">Địa chỉ hiện trường</label>
                    <input
                      type="text"
                      value={project.address}
                      onChange={(e) => updateProjectMeta({ address: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    />
                  </div>
                </div>

                {/* Placed Furniture Quick List */}
                {(floor.furniture ?? []).length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
                      <Armchair className="w-3.5 h-3.5 text-violet-500" />
                      Nội thất 3D tầng này ({(floor.furniture ?? []).length})
                    </h3>
                    <div className="space-y-1.5">
                      {(floor.furniture ?? []).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelection({ type: 'furniture', id: item.id })}
                          className="w-full px-3 py-2 rounded-xl border border-surface-border bg-surface-elevated/60 hover:border-violet-500 text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink-primary truncate">{item.name}</div>
                            <div className="text-[10px] font-mono text-ink-muted">
                              {item.width.toFixed(2)} × {item.depth.toFixed(2)}m
                            </div>
                          </div>
                          <span className="text-[11px] font-mono font-semibold text-emerald-500 shrink-0">
                            {formatVND(item.unitPrice)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Site Pins List */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-rose-500" />
                    Ghim hiện trường ({floor.pins.length})
                  </h3>
                  {floor.pins.length === 0 ? (
                    <div className="text-xs text-ink-muted rounded-xl border border-dashed border-surface-border p-3">
                      Chưa có điểm ghim khảo sát. Chọn công cụ Ghim 3D để gắn ghi chú.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {floor.pins.map((pin) => (
                        <button
                          key={pin.id}
                          type="button"
                          onClick={() => setSelection({ type: 'pin', id: pin.id })}
                          className="w-full p-2.5 rounded-xl border border-surface-border bg-surface-elevated/60 hover:border-brand-500 text-left flex items-start gap-2.5 cursor-pointer"
                        >
                          <div className="mt-0.5 shrink-0">
                            {pin.category === 'mep_electric' ? (
                              <Zap className="w-4 h-4 text-amber-500" />
                            ) : pin.category === 'mep_plumbing' ? (
                              <Droplets className="w-4 h-4 text-sky-500" />
                            ) : pin.category === 'defect' ? (
                              <AlertTriangle className="w-4 h-4 text-rose-500" />
                            ) : (
                              <Info className="w-4 h-4 text-violet-500" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="text-xs font-semibold text-ink-primary truncate">{pin.title}</div>
                              {(pin.photos?.length ?? 0) > 0 && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[9px] font-mono font-bold flex items-center gap-0.5">
                                  <Camera className="w-2.5 h-2.5" />
                                  {pin.photos!.length}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-ink-muted line-clamp-2 mt-0.5">
                              {pin.description}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Single shared hidden file inputs (prevents duplicate ref attachment across desktop aside & mobile sheet) */}
      <input
        ref={pinCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (selectedPin) {
            void handlePinImageFiles(selectedPin.id, e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={pinGalleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (selectedPin) {
            void handlePinImageFiles(selectedPin.id, e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Desktop / Large Tablet Collapsible Right Sidebar */}
      {rightPanelOpen && (
        <aside className="hidden lg:block w-[360px] xl:w-[392px] shrink-0 border-l border-surface-border h-full z-20">
          {panelContent}
        </aside>
      )}

      {/* Mobile / Small Tablet Slide-up Bottom Sheet (click scrim to close + grab handle + safe-area) */}
      {mobileSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-xs kubo-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSheetOpen(false);
          }}
        >
          <div className="h-[84dvh] pb-safe bg-surface-panel rounded-t-3xl overflow-hidden border-t border-surface-border shadow-kubo-float flex flex-col kubo-slide-up">
            <div className="flex justify-center pt-2 pb-1 shrink-0 bg-surface-panel">
              <div className="w-10 h-1 rounded-full bg-surface-border" />
            </div>
            <div className="flex-1 min-h-0">{panelContent}</div>
          </div>
        </div>
      )}
      {/* Full-Screen Site Pin Photo Lightbox */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="max-w-3xl w-full max-h-[90vh] rounded-2xl border border-surface-border bg-surface-panel overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-ink-primary truncate">{lightboxPhoto.pinTitle}</div>
                <div className="text-[11px] text-ink-muted truncate">
                  {lightboxPhoto.photo.caption} • Cao độ Z +{lightboxPhoto.pinZ.toFixed(2)}m
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    deletePinPhoto(lightboxPhoto.pinId, lightboxPhoto.photo.id);
                    setLightboxPhoto(null);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa ảnh
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="h-8 w-8 rounded-lg bg-surface-elevated text-ink-secondary hover:text-ink-primary flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-black flex items-center justify-center overflow-auto p-2" role="dialog" aria-modal="true">
              <img
                src={resolvePhotoUrl(lightboxPhoto.photo)}
                alt={lightboxPhoto.photo.caption}
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
