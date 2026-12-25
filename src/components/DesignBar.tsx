import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Bot,
  Building2,
  ChevronDown,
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
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { CEILING_PRESETS, getCeilingPreset } from '../core/architecture/architecturalCatalog';
import type { CeilingType, PhaseFilter, WallPhase } from '../core/schema/kuboSchema';

const PHASE_FILTERS: Array<{
  id: PhaseFilter;
  label: string;
  dotClass: string;
}> = [
  { id: 'all', label: 'Tất cả', dotClass: 'bg-brand-500' },
  { id: 'existing', label: 'Hiện trạng', dotClass: 'bg-slate-400' },
  { id: 'demolish', label: 'Đập phá', dotClass: 'bg-rose-500' },
  { id: 'new', label: 'Xây mới', dotClass: 'bg-emerald-500' },
];

const DRAW_PHASE_OPTIONS: Array<{ id: WallPhase; label: string }> = [
  { id: 'existing', label: 'Hiện trạng' },
  { id: 'demolish', label: 'Đập phá' },
  { id: 'new', label: 'Xây mới' },
];

export const DesignBar: React.FC = () => {
  const {
    project,
    workspaceScope,
    activeZoneId,
    enterSiteMasterplan,
    exitSiteMasterplan,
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
    setCopilotOpen,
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
      exitSiteMasterplan: s.exitSiteMasterplan,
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
      setCopilotOpen: s.setCopilotOpen,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      undo: s.undo,
      redo: s.redo,
      pastCount: s.past.length,
      futureCount: s.future.length,
    }))
  );

  const [floorMenuOpen, setFloorMenuOpen] = useState(false);
  const [phaseMenuOpen, setPhaseMenuOpen] = useState(false);
  const [planMenuOpen, setPlanMenuOpen] = useState(false);

  const isSiteMode = workspaceScope === 'site';
  const siteZones = project.site?.zones ?? [];
  const activeZone = activeZoneId ? siteZones.find((z) => z.id === activeZoneId) : null;
  const activeFloor = getActiveFloor(project, activeFloorIndex);
  const hasUnderlay = Boolean(activeFloor.underlay);
  const hasSiteBg = Boolean(project.site?.underlay) || (project.site?.dxfLines?.length ?? 0) > 0;

  const activePhaseMeta = PHASE_FILTERS.find((p) => p.id === phaseFilter) ?? PHASE_FILTERS[0];

  const closeAllMenus = () => {
    setFloorMenuOpen(false);
    setPhaseMenuOpen(false);
    setPlanMenuOpen(false);
  };

  return (
    <div className="h-11 shrink-0 border-b border-surface-border bg-surface-panel/90 px-3 lg:px-4 flex items-center justify-between gap-2 z-30 select-none">
      {/* LEFT ZONE: Calm Segmented Workspace Switcher + Floors / Zones */}
      <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar">
        {/* Mobile Undo/Redo */}
        <div className="flex sm:hidden items-center bg-surface-elevated p-0.5 rounded-lg border border-surface-border shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={pastCount === 0}
            aria-label="Hoàn tác"
            className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={futureCount === 0}
            aria-label="Làm lại"
            className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Clean 2-Tab Mode Switcher: Công trình <-> Tổng mặt bằng */}
        <div className="flex items-center p-0.5 rounded-xl bg-surface-elevated border border-surface-border shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isSiteMode) exitSiteMasterplan();
            }}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              !isSiteMode
                ? 'bg-surface-panel text-ink-primary shadow-xs'
                : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 text-brand-400" />
            <span>{activeZone ? activeZone.code : 'Công trình'}</span>
          </button>
          <button
            type="button"
            onClick={enterSiteMasterplan}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              isSiteMode
                ? 'bg-surface-panel text-ink-primary shadow-xs'
                : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tổng mặt bằng</span>
          </button>
        </div>

        <div className="h-4 w-px bg-surface-border shrink-0 hidden sm:block" />

        {/* Context Navigator: Floors (Building) OR Zone Picker (Site) */}
        {isSiteMode ? (
          <div className="flex items-center gap-1.5 shrink-0">
            {siteZones.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) openZoneBuildingDetail(e.target.value);
                }}
                aria-label="Mở chi tiết hạng mục"
                className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated/80 text-xs font-medium text-ink-primary cursor-pointer"
              >
                <option value="">Vào chi tiết nhà / kho ({siteZones.length})...</option>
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
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                siteInfraPanelOpen
                  ? 'bg-brand-600 text-white border-brand-500'
                  : 'border-surface-border bg-surface-elevated/80 text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Thư viện ELV</span>
            </button>
            <button
              type="button"
              onClick={() => setSiteUnderlayModalOpen(true)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                hasSiteBg
                  ? 'border-brand-500/50 bg-brand-500/12 text-brand-400'
                  : 'border-surface-border bg-surface-elevated/80 text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{hasSiteBg ? 'Nền khu ✓' : 'Ảnh nền / DXF'}</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            {project.floors.map((fl, idx) => {
              const active = idx === activeFloorIndex;
              return (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => setActiveFloorIndex(idx)}
                  title={`${fl.name} · Cos +${fl.elevation.toFixed(2)}m · Cao ${fl.defaultCeilingHeight.toFixed(2)}m`}
                  className={`h-7 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-brand-600/18 text-brand-400 border border-brand-500/40 font-semibold'
                      : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated/80 border border-transparent'
                  }`}
                >
                  <span className="max-w-[100px] sm:max-w-[150px] truncate">
                    {fl.name.replace(/\s*\(.*?\)/, '')}
                  </span>
                </button>
              );
            })}

            {/* Add / Configure Floors Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !floorMenuOpen;
                  closeAllMenus();
                  setFloorMenuOpen(next);
                }}
                title="Quản lý tầng, chiều cao trần & hiển thị nhiều tầng"
                className="h-7 px-2 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated border border-transparent hover:border-surface-border flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Tầng</span>
              </button>

              {floorMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setFloorMenuOpen(false)} />
                  <div className="fixed inset-x-3 top-[106px] sm:inset-x-auto sm:left-48 sm:w-80 max-h-[calc(100dvh-132px)] overflow-y-auto rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-4 z-50 space-y-3 kubo-pop-in">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink-primary">
                        Quản lý Tầng ({project.floors.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setFloorMenuOpen(false)}
                        className="p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          addFloor({ copyWallsFromActive: true });
                          setFloorMenuOpen(false);
                        }}
                        className="w-full h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Thêm tầng trên (Copy khung tường)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          addFloor({ copyWallsFromActive: false });
                          setFloorMenuOpen(false);
                        }}
                        className="w-full h-8 px-3 rounded-xl border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Thêm tầng trống mới</span>
                      </button>
                    </div>

                    {project.floors.length > 1 && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={toggleShowAllFloors3D}
                          className={`h-8 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                            showAllFloors3D
                              ? 'border-brand-500/50 bg-brand-500/15 text-brand-400'
                              : 'border-surface-border bg-surface-elevated text-ink-secondary'
                          }`}
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>{showAllFloors3D ? '3D: Cả tòa' : '3D: 1 tầng'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={activeFloorIndex === 0}
                          onClick={toggleShowBelowFloorGhost2D}
                          className={`h-8 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${
                            showBelowFloorGhost2D
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                              : 'border-surface-border bg-surface-elevated text-ink-secondary'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Mờ tầng dưới</span>
                        </button>
                      </div>
                    )}

                    <div className="h-px bg-surface-border" />

                    <div className="space-y-2.5 text-xs">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-ink-muted">Tên tầng đang chọn</span>
                        <input
                          type="text"
                          value={activeFloor.name}
                          onChange={(e) => updateFloorMeta(activeFloorIndex, { name: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated font-medium text-ink-primary"
                        />
                      </label>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-ink-muted">Chiều cao trần (m)</span>
                          <input
                            type="number"
                            step={0.1}
                            min={1.8}
                            max={15.0}
                            value={activeFloor.defaultCeilingHeight}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (Number.isFinite(val)) {
                                updateFloorMeta(activeFloorIndex, { defaultCeilingHeight: val });
                              }
                            }}
                            className="w-20 h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated font-mono text-right"
                          />
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          {[2.8, 3.2, 4.5, 6.5, 9.0].map((h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() => updateFloorMeta(activeFloorIndex, { defaultCeilingHeight: h })}
                              className={`h-6 rounded-md text-[10px] font-mono font-medium border cursor-pointer ${
                                Math.abs(activeFloor.defaultCeilingHeight - h) < 0.05
                                  ? 'bg-brand-600 text-white border-brand-600'
                                  : 'bg-surface-elevated text-ink-secondary border-surface-border'
                              }`}
                            >
                              {h.toFixed(1)}m
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-[11px] text-ink-muted">Kiểu Trần / Mái tổng tầng</span>
                        <select
                          value={activeFloor.ceilingType ?? 'none'}
                          onChange={(e) =>
                            updateFloorMeta(activeFloorIndex, {
                              ceilingType: e.target.value as CeilingType,
                            })
                          }
                          className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                        >
                          {CEILING_PRESETS.map((cp) => (
                            <option key={cp.id} value={cp.id}>
                              {cp.name}
                            </option>
                          ))}
                        </select>
                      </label>

                      {project.floors.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            deleteFloor(activeFloorIndex);
                            setFloorMenuOpen(false);
                          }}
                          className="w-full h-8 rounded-lg bg-rose-500/12 text-rose-400 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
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
        )}
      </div>

      {/* RIGHT ZONE: Calm 3-Control Cluster (Bản vẽ & Nền, Giai đoạn, AI Copilot) */}
      <div className="flex items-center gap-1.5 shrink-0">
        {!isSiteMode && (
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                const next = !planMenuOpen;
                closeAllMenus();
                setPlanMenuOpen(next);
              }}
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                hasUnderlay || activeTool === 'ceiling'
                  ? 'border-brand-500/40 bg-brand-500/12 text-brand-400'
                  : 'border-surface-border bg-surface-elevated/70 text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Bản vẽ &amp; Trần</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {planMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPlanMenuOpen(false)} />
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-2 z-50 space-y-1 kubo-pop-in">
                  <button
                    type="button"
                    onClick={() => {
                      setPlanMenuOpen(false);
                      setFloorplanImportModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                  >
                    <MapIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div>
                      <div>Import PDF / Ảnh / CAD</div>
                      <div className="text-[10px] text-ink-muted">Tự tách tường &amp; dựng 3D</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlanMenuOpen(false);
                      setUnderlayPanelOpen(!underlayPanelOpen);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                  >
                    <ImagePlus className="w-4 h-4 text-brand-400 shrink-0" />
                    <div>
                      <div>{hasUnderlay ? 'Chỉnh Ảnh nền ✓' : 'Chèn Ảnh nền đồ lại'}</div>
                      <div className="text-[10px] text-ink-muted">Căn tỷ lệ &amp; độ mờ Blueprint</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlanMenuOpen(false);
                      setActiveTool(activeTool === 'ceiling' ? 'select' : 'ceiling');
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                  >
                    <Layers className="w-4 h-4 text-amber-400 shrink-0" />
                    <div>
                      <div>
                        {activeFloor.ceilingType && activeFloor.ceilingType !== 'none'
                          ? `Trần / Mái: ${getCeilingPreset(activeFloor.ceilingType).shortName}`
                          : 'Công cụ Trần 3D / Mái kho'}
                      </div>
                      <div className="text-[10px] text-ink-muted">Phím tắt C</div>
                    </div>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Compact Phase Filter + Default Draw Phase Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              const next = !phaseMenuOpen;
              closeAllMenus();
              setPhaseMenuOpen(next);
            }}
            title="Lọc hiển thị theo giai đoạn cải tạo & chọn trạng thái vẽ mới"
            className="h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated/70 hover:bg-surface-elevated text-[11px] font-medium text-ink-secondary hover:text-ink-primary flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <span className={`w-2 h-2 rounded-full ${activePhaseMeta.dotClass}`} />
            <span className="hidden sm:inline">{activePhaseMeta.label}</span>
            <Filter className="w-3 h-3 sm:hidden" />
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {phaseMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setPhaseMenuOpen(false)} />
              <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-3 z-50 space-y-3 kubo-pop-in">
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted px-1">
                    Hiển thị &amp; Tính BOQ theo giai đoạn
                  </div>
                  {PHASE_FILTERS.map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => {
                        setPhaseFilter(pf.id);
                        setPhaseMenuOpen(false);
                      }}
                      className={`w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center justify-between cursor-pointer transition-colors ${
                        phaseFilter === pf.id
                          ? 'bg-brand-600/18 text-brand-400 font-semibold'
                          : 'text-ink-primary hover:bg-surface-elevated'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${pf.dotClass}`} />
                        {pf.label}
                      </span>
                      {phaseFilter === pf.id && <span className="text-[10px]">✓</span>}
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t border-surface-border space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted px-1">
                    Trạng thái khi vẽ mới
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {DRAW_PHASE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDefaultDrawPhase(opt.id)}
                        className={`h-7 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                          defaultDrawPhase === opt.id
                            ? 'bg-brand-600 text-white'
                            : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Single Subtle AI Copilot Pill */}
        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          title="Mở Kubo AI Copilot (Kiểm toán nghiệm thu, Auto-Route A*, Trợ lý lệnh)"
          className="h-7 px-2.5 rounded-lg border border-violet-500/35 bg-violet-500/12 hover:bg-violet-600 text-violet-400 hover:text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
        >
          <Bot className="w-3.5 h-3.5" />
          <span className="hidden md:inline">AI Copilot</span>
        </button>
      </div>
    </div>
  );
};
