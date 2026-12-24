import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Copy,
  Cpu,
  Eye,
  Filter,
  Globe2,
  ImagePlus,
  Layers,
  Map as MapIcon,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { CEILING_PRESETS, getCeilingPreset } from '../core/architecture/architecturalCatalog';
import type { CeilingType, PhaseFilter, WallPhase } from '../core/schema/kuboSchema';

const PHASE_FILTERS: Array<{
  id: PhaseFilter;
  label: string;
  dotClass: string;
  activeClass: string;
}> = [
  {
    id: 'all',
    label: 'Tất cả',
    dotClass: 'bg-brand-500',
    activeClass: 'bg-brand-600 text-white border-brand-500',
  },
  {
    id: 'existing',
    label: 'Hiện trạng',
    dotClass: 'bg-slate-400',
    activeClass: 'bg-slate-600 text-white border-slate-500',
  },
  {
    id: 'demolish',
    label: 'Đập phá',
    dotClass: 'bg-rose-500',
    activeClass: 'bg-rose-600 text-white border-rose-500',
  },
  {
    id: 'new',
    label: 'Xây mới',
    dotClass: 'bg-emerald-500',
    activeClass: 'bg-emerald-600 text-white border-emerald-500',
  },
];

const DRAW_PHASE_OPTIONS: Array<{ id: WallPhase; label: string; badgeClass: string }> = [
  { id: 'existing', label: 'Hiện trạng', badgeClass: 'text-slate-300' },
  { id: 'demolish', label: 'Đập phá', badgeClass: 'text-rose-400' },
  { id: 'new', label: 'Xây mới', badgeClass: 'text-emerald-400' },
];

export const DesignBar: React.FC = () => {
  const {
    project,
    workspaceScope,
    activeZoneId,
    enterSiteMasterplan,
    openZoneBuildingDetail,
    setSiteUnderlayModalOpen,
    siteInfraPanelOpen,
    setSiteInfraPanelOpen,
    activeFloorIndex,
    setActiveFloorIndex,
    addFloor,
    updateFloorMeta,
    deleteFloor,
    showAllFloors3D,
    toggleShowAllFloors3D,
    showBelowFloorGhost2D,
    toggleShowBelowFloorGhost2D,
    phaseFilter,
    setPhaseFilter,
    defaultDrawPhase,
    setDefaultDrawPhase,
    underlayPanelOpen,
    setUnderlayPanelOpen,
    setFloorplanImportModalOpen,
    electricalModalOpen,
    setElectricalModalOpen,
    enterpriseModalOpen,
    setEnterpriseModalOpen,
    activeTool,
    setActiveTool,
    undo,
    redo,
    pastCount,
    futureCount,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      workspaceScope: s.workspaceScope,
      activeZoneId: s.activeZoneId,
      enterSiteMasterplan: s.enterSiteMasterplan,
      openZoneBuildingDetail: s.openZoneBuildingDetail,
      setSiteUnderlayModalOpen: s.setSiteUnderlayModalOpen,
      siteInfraPanelOpen: s.siteInfraPanelOpen,
      setSiteInfraPanelOpen: s.setSiteInfraPanelOpen,
      activeFloorIndex: s.activeFloorIndex,
      setActiveFloorIndex: s.setActiveFloorIndex,
      addFloor: s.addFloor,
      updateFloorMeta: s.updateFloorMeta,
      deleteFloor: s.deleteFloor,
      showAllFloors3D: s.showAllFloors3D,
      toggleShowAllFloors3D: s.toggleShowAllFloors3D,
      showBelowFloorGhost2D: s.showBelowFloorGhost2D,
      toggleShowBelowFloorGhost2D: s.toggleShowBelowFloorGhost2D,
      phaseFilter: s.phaseFilter,
      setPhaseFilter: s.setPhaseFilter,
      defaultDrawPhase: s.defaultDrawPhase,
      setDefaultDrawPhase: s.setDefaultDrawPhase,
      underlayPanelOpen: s.underlayPanelOpen,
      setUnderlayPanelOpen: s.setUnderlayPanelOpen,
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      electricalModalOpen: s.electricalModalOpen,
      setElectricalModalOpen: s.setElectricalModalOpen,
      enterpriseModalOpen: s.enterpriseModalOpen,
      setEnterpriseModalOpen: s.setEnterpriseModalOpen,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      undo: s.undo,
      redo: s.redo,
      pastCount: s.past.length,
      futureCount: s.future.length,
    }))
  );

  const [floorMenuOpen, setFloorMenuOpen] = useState(false);

  const isSiteMode = workspaceScope === 'site';
  const siteZones = project.site?.zones ?? [];
  const activeZone = activeZoneId ? siteZones.find((z) => z.id === activeZoneId) : null;
  const activeFloor = getActiveFloor(project, activeFloorIndex);
  const floorWalls = activeFloor.walls;
  const floorFurniture = activeFloor.furniture ?? [];
  const floorStructures = activeFloor.structures ?? [];
  const hasUnderlay = Boolean(activeFloor.underlay);
  const hasSiteBg = Boolean(project.site?.underlay) || (project.site?.dxfLines?.length ?? 0) > 0;

  const counts: Record<PhaseFilter, number> = isSiteMode
    ? {
        all:
          siteZones.length +
          (project.site?.devices.length ?? 0) +
          (project.site?.routes.length ?? 0),
        existing:
          siteZones.filter((z) => z.phase === 'existing').length +
          (project.site?.devices.filter((d) => d.phase === 'existing').length ?? 0) +
          (project.site?.routes.filter((r) => r.phase === 'existing').length ?? 0),
        demolish:
          siteZones.filter((z) => z.phase === 'demolish').length +
          (project.site?.devices.filter((d) => d.phase === 'demolish').length ?? 0) +
          (project.site?.routes.filter((r) => r.phase === 'demolish').length ?? 0),
        new:
          siteZones.filter((z) => z.phase === 'new').length +
          (project.site?.devices.filter((d) => d.phase === 'new').length ?? 0) +
          (project.site?.routes.filter((r) => r.phase === 'new').length ?? 0),
      }
    : {
        all: floorWalls.length + floorFurniture.length + floorStructures.length,
        existing:
          floorWalls.filter((w) => w.phase === 'existing').length +
          floorFurniture.filter((f) => f.phase === 'existing').length +
          floorStructures.filter((s) => s.phase === 'existing').length,
        demolish:
          floorWalls.filter((w) => w.phase === 'demolish').length +
          floorFurniture.filter((f) => f.phase === 'demolish').length +
          floorStructures.filter((s) => s.phase === 'demolish').length,
        new:
          floorWalls.filter((w) => w.phase === 'new').length +
          floorFurniture.filter((f) => f.phase === 'new').length +
          floorStructures.filter((s) => s.phase === 'new').length,
      };

  return (
    <div className="h-11 sm:h-10 shrink-0 border-b border-surface-border bg-surface-panel/95 px-2 sm:px-3 lg:px-4 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar z-20 select-none">
      {/* LEFT: Mobile Undo/Redo + Multi-Floor Switcher & Floor Manager */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Mobile-only compact Undo/Redo (keeps TopBar uncluttered on 360-430px phones) */}
        <div className="flex sm:hidden items-center bg-surface-elevated p-0.5 rounded-lg border border-surface-border shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={pastCount === 0}
            aria-label="Hoàn tác"
            title="Hoàn tác"
            className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary hover:text-ink-primary active:scale-95 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-all"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={futureCount === 0}
            aria-label="Làm lại"
            title="Làm lại"
            className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary hover:text-ink-primary active:scale-95 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-all"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* SITE MASTERPLAN <-> BUILDING DETAIL SWITCHER */}
        <button
          type="button"
          onClick={enterSiteMasterplan}
          title="Chuyển sang Tổng mặt bằng toàn khu vực (Nhiều nhà kho, tuyến cáp quang/mạng, thiết bị ELV)"
          className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
            isSiteMode
              ? 'bg-emerald-600 text-white border-emerald-500 shadow-xs'
              : activeZone
                ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-400 hover:bg-emerald-600 hover:text-white'
                : 'bg-surface-elevated border-surface-border text-ink-secondary hover:text-ink-primary hover:border-emerald-500/50'
          }`}
        >
          {activeZone ? <ArrowLeft className="w-3.5 h-3.5" /> : <Globe2 className="w-3.5 h-3.5" />}
          <span>{activeZone ? 'Tổng mặt bằng' : 'Tổng mặt bằng khu'}</span>
        </button>

        {isSiteMode ? (
          <>
            {siteZones.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) openZoneBuildingDetail(e.target.value);
                }}
                aria-label="Mở nhanh chi tiết 2D/3D từng nhà kho"
                className="h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated text-[11px] font-semibold text-ink-primary cursor-pointer"
              >
                <option value="">Mở chi tiết hạng mục ({siteZones.length})...</option>
                {siteZones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.code} — {z.name} ({z.plannedAreaM2} m²)
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setSiteInfraPanelOpen(!siteInfraPanelOpen)}
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                siteInfraPanelOpen
                  ? 'bg-violet-600 text-white border-violet-500'
                  : 'border-violet-500/40 bg-violet-500/12 text-violet-300 hover:bg-violet-600 hover:text-white'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Thư viện ELV & Cáp</span>
            </button>

            <button
              type="button"
              onClick={() => setSiteUnderlayModalOpen(true)}
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                hasSiteBg
                  ? 'border-brand-500/60 bg-brand-600/15 text-brand-400'
                  : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{hasSiteBg ? 'Nền Ảnh/DXF ✓' : 'Nạp Ảnh / DXF Khu vực'}</span>
            </button>

            <button
              type="button"
              onClick={() => setEnterpriseModalOpen(true)}
              title="Quản trị triển khai: Thiết bị/IP/Serial, Sơ đồ Rack 42U, Cáp quang & Nhãn ODF, Kiểm định CO/CQ, Tiến độ Gantt, Kho dụng cụ & Bàn giao"
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                enterpriseModalOpen || Boolean(project.enterprise)
                  ? 'border-sky-500/55 bg-sky-500/15 hover:bg-sky-600 hover:text-white text-sky-400'
                  : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-sky-400 hover:border-sky-500/50'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              <span>Quản trị Triển khai</span>
            </button>
          </>
        ) : (
          <>
            {activeZone && (
              <span className="px-2 py-0.5 rounded-md bg-brand-600/20 border border-brand-500/40 text-[11px] font-mono font-bold text-brand-400 whitespace-nowrap">
                {activeZone.code} • {activeZone.name}
              </span>
            )}

            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted mr-0.5">
              <Building2 className="w-3.5 h-3.5 text-brand-500" />
              Tầng
            </span>

        <div className="flex items-center gap-1 bg-surface-elevated p-0.5 rounded-lg border border-surface-border">
          {project.floors.map((fl, idx) => {
            const active = idx === activeFloorIndex;
            return (
              <button
                key={fl.id}
                type="button"
                onClick={() => setActiveFloorIndex(idx)}
                title={`${fl.name} (Cos +${fl.elevation.toFixed(2)}m • Cao ${fl.defaultCeilingHeight.toFixed(2)}m)`}
                className={`h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-brand-600 text-white shadow-xs'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-panel/60'
                }`}
              >
                <span className="max-w-[92px] sm:max-w-[160px] truncate">
                  {fl.name.replace(/\s*\(.*?\)/, '')}
                </span>
                <span className={`hidden sm:inline font-mono text-[9px] ${active ? 'text-brand-100' : 'text-ink-muted'}`}>
                  +{fl.elevation.toFixed(1)}m
                </span>
              </button>
            );
          })}

          <div className="relative">
            <button
              type="button"
              onClick={() => setFloorMenuOpen((v) => !v)}
              title="Quản lý & Thêm tầng mới (Multi-Floor)"
              className={`h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                floorMenuOpen
                  ? 'bg-emerald-600 text-white'
                  : 'text-emerald-500 hover:bg-emerald-500/15'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Thêm tầng</span>
            </button>

            {floorMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-black/35 sm:bg-transparent"
                  onClick={() => setFloorMenuOpen(false)}
                />
                <div className="fixed inset-x-3 top-[106px] sm:inset-x-auto sm:left-3 md:left-[84px] sm:w-80 max-h-[calc(100dvh-132px)] overflow-y-auto rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-3.5 z-50 space-y-3 kubo-pop-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-brand-500" />
                      Quản lý Nhiều tầng ({project.floors.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setFloorMenuOpen(false)}
                      className="p-1 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Quick Add Floor Actions */}
                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        addFloor({ copyWallsFromActive: true });
                        setFloorMenuOpen(false);
                      }}
                      className="w-full h-9 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span>Thêm tầng trên (Nhân bản khung tường)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        addFloor({ copyWallsFromActive: false });
                        setFloorMenuOpen(false);
                      }}
                      className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>Thêm tầng trên trống mới</span>
                    </button>
                  </div>

                  <div className="h-px bg-surface-border" />

                  {/* Active Floor Settings */}
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      Cấu hình tầng đang chọn
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-ink-secondary">Tên tầng</label>
                      <input
                        type="text"
                        value={activeFloor.name}
                        onChange={(e) => updateFloorMeta(activeFloorIndex, { name: e.target.value })}
                        className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] text-ink-secondary">Chiều cao trần / kho (m)</label>
                        <input
                          type="number"
                          step={0.1}
                          min={1.8}
                          max={15.0}
                          value={activeFloor.defaultCeilingHeight}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (!Number.isFinite(val)) return;
                            updateFloorMeta(activeFloorIndex, {
                              defaultCeilingHeight: val,
                            });
                          }}
                          className="w-24 h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-right text-ink-primary focus:outline-none focus:border-brand-500"
                        />
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {[2.8, 3.2, 4.5, 6.5, 9.0].map((h) => (
                          <button
                            key={h}
                            type="button"
                            onClick={() => updateFloorMeta(activeFloorIndex, { defaultCeilingHeight: h })}
                            className={`h-6 rounded-md text-[10px] font-mono font-semibold border cursor-pointer ${
                              Math.abs(activeFloor.defaultCeilingHeight - h) < 0.05
                                ? 'bg-brand-600 text-white border-brand-600'
                                : 'bg-surface-elevated text-ink-secondary border-surface-border hover:border-brand-500'
                            }`}
                          >
                            {h.toFixed(1)}m
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-ink-secondary">
                        Trần / Mái tổng tầng (Kho / Nhà)
                      </label>
                      <select
                        value={activeFloor.ceilingType ?? 'none'}
                        onChange={(e) =>
                          updateFloorMeta(activeFloorIndex, {
                            ceilingType: e.target.value as CeilingType,
                          })
                        }
                        className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                      >
                        {CEILING_PRESETS.map((cp) => (
                          <option key={cp.id} value={cp.id}>
                            {cp.name}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-ink-muted leading-snug">
                        {activeFloor.ceilingType && activeFloor.ceilingType !== 'none'
                          ? `${getCeilingPreset(activeFloor.ceilingType).description} • Phòng kín bên trong vẫn có thể đặt trần thấp hơn riêng.`
                          : 'Bật Mái tôn / Kèo thép cho nhà kho cao, sau đó vẽ phòng kín trần thấp (2.8m) bên trong.'}
                      </p>
                    </div>

                    {project.floors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          deleteFloor(activeFloorIndex);
                          setFloorMenuOpen(false);
                        }}
                        className="w-full h-8 px-2.5 rounded-lg bg-rose-500/12 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa tầng đang chọn</span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Multi-Floor Display Toggles (when >= 2 floors) */}
        {project.floors.length > 1 && (
          <div className="hidden lg:flex items-center gap-1">
            <button
              type="button"
              onClick={toggleShowAllFloors3D}
              title="Chế độ 3D: Hiển thị xếp chồng tất cả các tầng hoặc chỉ tầng đang chọn"
              className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                showAllFloors3D
                  ? 'border-brand-500/50 bg-brand-500/15 text-brand-500'
                  : 'border-surface-border bg-surface-elevated text-ink-secondary'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{showAllFloors3D ? '3D: Cả tòa' : '3D: 1 tầng'}</span>
            </button>

            {activeFloorIndex > 0 && (
              <button
                type="button"
                onClick={toggleShowBelowFloorGhost2D}
                title="Hiển thị nét mờ tường tầng dưới trên 2D để căn trục tường & cầu thang"
                className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                  showBelowFloorGhost2D
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-500'
                    : 'border-surface-border bg-surface-elevated text-ink-secondary'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>2D: Mờ tầng dưới</span>
              </button>
            )}
          </div>
        )}
        {/* Quick Ceiling / Roof Tool Trigger */}
        <button
          type="button"
          onClick={() => setActiveTool(activeTool === 'ceiling' ? 'select' : 'ceiling')}
          title="Tạo & chỉnh Trần 3D / Mái kho cho từng phòng hoặc cả tầng (Phím C)"
          className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            activeTool === 'ceiling' ||
            (activeFloor.ceilingType && activeFloor.ceilingType !== 'none') ||
            activeFloor.rooms.some((r) => r.ceilingType && r.ceilingType !== 'none')
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-500'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">
            {activeFloor.ceilingType && activeFloor.ceilingType !== 'none'
              ? `Trần: ${getCeilingPreset(activeFloor.ceilingType).shortName}`
              : 'Trần / Mái'}
          </span>
          <span className="sm:hidden">Trần</span>
        </button>

        {/* Blueprint Underlay Quick Trigger */}
        <button
          type="button"
          onClick={() => setUnderlayPanelOpen(!underlayPanelOpen)}
          title="Chèn ảnh mặt bằng làm nền đồ lại (Blueprint Underlay)"
          className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            underlayPanelOpen || hasUnderlay
              ? 'border-brand-500/60 bg-brand-600/15 text-brand-400'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <ImagePlus className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{hasUnderlay ? 'Ảnh nền ✓' : 'Ảnh nền'}</span>
        </button>

        {/* Import Floorplan (PDF / Image / CAD DXF) -> Auto Build Floorplan */}
        <button
          type="button"
          onClick={() => setFloorplanImportModalOpen(true)}
          title="Import bản vẽ mặt bằng (PDF nhiều trang, Ảnh hoặc AutoCAD .DWG / .DXF) để tự động dựng thành mặt bằng 2D & 3D"
          className="h-7 px-2 rounded-lg border border-emerald-500/45 bg-emerald-600/12 hover:bg-emerald-600 hover:text-white text-emerald-400 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
        >
          <MapIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="sm:hidden">Mặt bằng</span>
          <span className="hidden sm:inline">Import PDF / CAD</span>
        </button>

        {/* Electrical Panel (TĐ.PP), Parallel UPS 1+1, Cable Schedule & Commissioning */}
        <button
          type="button"
          onClick={() => setElectricalModalOpen(true)}
          title="Cân pha 3 pha Tủ điện TĐ.PP, UPS song song 1+1, Bảng tuyến cáp & Tiến độ nghiệm thu B1–B14"
          className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            electricalModalOpen || Boolean(project.electrical)
              ? 'border-amber-500/55 bg-amber-500/15 hover:bg-amber-600 hover:text-white text-amber-400'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-amber-400 hover:border-amber-500/50'
          }`}
        >
          <Zap className="w-3.5 h-3.5 shrink-0" />
          <span className="sm:hidden">TĐ.PP</span>
          <span className="hidden sm:inline">Điện & UPS (TĐ.PP)</span>
        </button>

        {/* Enterprise Operations Suite: Assets/IP, Rack 42U, Fiber/ODF, ANAT CO/CQ, Gantt, Tools, Handover */}
        <button
          type="button"
          onClick={() => setEnterpriseModalOpen(true)}
          title="Quản trị triển khai: Thiết bị/IP/Serial, Sơ đồ Rack 42U, Cáp quang & Nhãn ODF, Kiểm định CO/CQ, Tiến độ Gantt, Kho dụng cụ & Bàn giao"
          className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
            enterpriseModalOpen || Boolean(project.enterprise)
              ? 'border-sky-500/55 bg-sky-500/15 hover:bg-sky-600 hover:text-white text-sky-400'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-sky-400 hover:border-sky-500/50'
          }`}
        >
          <Briefcase className="w-3.5 h-3.5 shrink-0" />
          <span className="sm:hidden">Triển khai</span>
          <span className="hidden sm:inline">Quản trị Triển khai</span>
        </button>
          </>
        )}
      </div>

      {/* RIGHT: Renovation Phase Filter (Hiện trạng / Đập phá / Xây mới) + Draw Phase */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <span className="hidden xl:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted mr-0.5">
            <Filter className="w-3 h-3 text-amber-500" />
            Giai đoạn
          </span>
          <div className="flex items-center gap-0.5 bg-surface-elevated p-0.5 rounded-lg border border-surface-border">
            {PHASE_FILTERS.map((pf) => {
              const active = phaseFilter === pf.id;
              return (
                <button
                  key={pf.id}
                  type="button"
                  onClick={() => setPhaseFilter(pf.id)}
                  title={`Lọc hiển thị & BOQ theo giai đoạn: ${pf.label}`}
                  className={`h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1.5 border transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? pf.activeClass
                      : 'border-transparent text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-white' : pf.dotClass}`} />
                  <span>{pf.label}</span>
                  <span className={`font-mono text-[9px] ${active ? 'opacity-90' : 'text-ink-muted'}`}>
                    {counts[pf.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Draw Phase Indicator / Picker */}
        <div className="hidden xl:flex items-center gap-1.5 pl-2 border-l border-surface-border">
          <span className="text-[10px] text-ink-muted whitespace-nowrap">Vẽ mới:</span>
          <select
            value={defaultDrawPhase}
            onChange={(e) => setDefaultDrawPhase(e.target.value as WallPhase)}
            aria-label="Trạng thái mặc định khi vẽ mới"
            className="h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated text-[11px] font-semibold text-ink-primary focus:outline-none focus:border-brand-500 cursor-pointer"
          >
            {DRAW_PHASE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
};
