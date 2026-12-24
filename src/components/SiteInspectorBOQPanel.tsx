import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowUpRight,
  Building2,
  Cable,
  Calculator,
  Copy,
  Cpu,
  Download,
  Hammer,
  Plus,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  CABLE_ROUTE_CATALOG,
  INFRA_DEVICE_CATALOG,
  SITE_BUILDING_GROUPS,
  calculateSiteBOQ,
  exportSiteBOQToCSV,
  getCableRouteSpec,
  getInfraDeviceSpec,
  polygonBoundingSize,
  polylineLength,
} from '../core/site/siteInfraCatalog';
import { formatVND } from '../core/boq/boqEngine';
import { polygonArea } from '../core/geometry/geometryEngine';
import type {
  CableRouteType,
  InfraDeviceType,
  SiteBuildingGroup,
  SiteMasterplan,
  WallPhase,
} from '../core/schema/kuboSchema';

export const SiteInspectorBOQPanel: React.FC = () => {
  const {
    project,
    phaseFilter,
    rightTab,
    setRightTab,
    rightPanelOpen,
    selection,
    setSelection,
    openZoneBuildingDetail,
    addSiteZoneByDimensions,
    duplicateSiteZone,
    rotateSiteZone,
    resizeSiteZone,
    updateSiteZone,
    deleteSiteZone,
    updateSiteDevice,
    rotateSiteDevice,
    deleteSiteDevice,
    updateSiteCableRoute,
    deleteSiteCableRoute,
    updateSitePath,
    deleteSitePath,
    createBlankManualSite,
    updateSitePin,
    deleteSitePin,
    loadSampleCompoundProject,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      phaseFilter: s.phaseFilter,
      rightTab: s.rightTab,
      setRightTab: s.setRightTab,
      rightPanelOpen: s.rightPanelOpen,
      selection: s.selection,
      setSelection: s.setSelection,
      openZoneBuildingDetail: s.openZoneBuildingDetail,
      addSiteZoneByDimensions: s.addSiteZoneByDimensions,
      duplicateSiteZone: s.duplicateSiteZone,
      rotateSiteZone: s.rotateSiteZone,
      resizeSiteZone: s.resizeSiteZone,
      updateSiteZone: s.updateSiteZone,
      deleteSiteZone: s.deleteSiteZone,
      updateSiteDevice: s.updateSiteDevice,
      rotateSiteDevice: s.rotateSiteDevice,
      deleteSiteDevice: s.deleteSiteDevice,
      updateSiteCableRoute: s.updateSiteCableRoute,
      deleteSiteCableRoute: s.deleteSiteCableRoute,
      updateSitePath: s.updateSitePath,
      deleteSitePath: s.deleteSitePath,
      createBlankManualSite: s.createBlankManualSite,
      updateSitePin: s.updateSitePin,
      deleteSitePin: s.deleteSitePin,
      loadSampleCompoundProject: s.loadSampleCompoundProject,
      showToast: s.showToast,
    }))
  );

  // Quick manual building creator state
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickGroup, setQuickGroup] = useState<SiteBuildingGroup>('warehouse');
  const [quickCode, setQuickCode] = useState('');
  const [quickWidth, setQuickWidth] = useState('30');
  const [quickDepth, setQuickDepth] = useState('16');
  const [quickHeight, setQuickHeight] = useState('7.0');

  const site: SiteMasterplan = useMemo(
    () =>
      project.site ?? {
        enabled: true,
        title: project.name,
        zones: [],
        devices: [],
        routes: [],
        pins: [],
      },
    [project.site, project.name]
  );

  const boq = useMemo(() => calculateSiteBOQ(site, phaseFilter), [site, phaseFilter]);

  if (!rightPanelOpen) return null;

  const selectedZone =
    selection?.type === 'site_zone' ? site.zones.find((z) => z.id === selection.id) : null;
  const selectedDevice =
    selection?.type === 'site_device' ? site.devices.find((d) => d.id === selection.id) : null;
  const selectedCable =
    selection?.type === 'site_cable' ? site.routes.find((r) => r.id === selection.id) : null;
  const selectedPath =
    selection?.type === 'site_path' ? (site.paths ?? []).find((p) => p.id === selection.id) : null;
  const selectedPin =
    selection?.type === 'pin' ? site.pins.find((p) => p.id === selection.id) : null;

  const handleExportCsv = () => {
    const csv = exportSiteBOQToCSV(project.name, site, boq);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^\w\s-]/g, '').trim() || 'tong-mat-bang'}-boq-elv.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Đã xuất Bảng thống kê Hạng mục & Dự toán ELV (.CSV)');
  };

  return (
    <aside className="hidden lg:flex w-[336px] shrink-0 border-l border-surface-border bg-surface-panel flex-col h-full z-20 select-none">
      {/* 3 Tabs: Hạng mục | BOQ ELV | Thuộc tính */}
      <div className="p-2 border-b border-surface-border grid grid-cols-3 gap-1 bg-surface-elevated/40">
        <button
          type="button"
          onClick={() => setRightTab('zones')}
          className={`h-8 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
            rightTab === 'zones'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Hạng mục ({boq.zoneCount})</span>
        </button>
        <button
          type="button"
          onClick={() => setRightTab('boq')}
          className={`h-8 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
            rightTab === 'boq'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          <span>BOQ ELV</span>
        </button>
        <button
          type="button"
          onClick={() => setRightTab('inspector')}
          className={`h-8 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
            rightTab === 'inspector'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Thuộc tính</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* TAB 1: BẢNG THỐNG KÊ CÁC HẠNG MỤC CÔNG TRÌNH */}
        {rightTab === 'zones' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-ink-primary">
                  Bảng thống kê Hạng mục công trình
                </h3>
                <p className="text-[10px] text-ink-muted">
                  Tổng DT sàn: <strong className="text-emerald-400">{boq.totalBuildingFloorAreaM2.toLocaleString('vi-VN')} m²</strong>
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setQuickOpen((v) => !v)}
                  className={`h-7 px-2 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                    quickOpen
                      ? 'bg-emerald-600 text-white'
                      : 'bg-brand-600 hover:bg-brand-500 text-white'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span>Thêm nhà</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-[10px] font-bold text-ink-primary flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3 text-emerald-400" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            {/* Quick Manual Building / Warehouse Creator by Exact Dimensions */}
            {(quickOpen || boq.zoneRows.length === 0) && (
              <div className="p-2.5 rounded-xl border border-brand-500/35 bg-brand-600/8 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-brand-400 flex items-center gap-1">
                    <Hammer className="w-3.5 h-3.5" />
                    <span>Tạo thủ công Nhà / Kho theo kích thước</span>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={quickGroup}
                    onChange={(e) => {
                      const g = e.target.value as SiteBuildingGroup;
                      setQuickGroup(g);
                      const meta = SITE_BUILDING_GROUPS.find((x) => x.id === g);
                      if (meta) setQuickHeight(String(meta.defaultHeight));
                    }}
                    className="h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] text-ink-primary"
                  >
                    {SITE_BUILDING_GROUPS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={quickCode}
                    onChange={(e) => setQuickCode(e.target.value)}
                    placeholder="Ký hiệu (vd: K1)"
                    className="h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-mono text-ink-primary"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="space-y-0.5">
                    <label className="text-[9.5px] text-ink-muted">Dài (m)</label>
                    <input
                      type="number"
                      min={2}
                      max={300}
                      value={quickWidth}
                      onChange={(e) => setQuickWidth(e.target.value)}
                      className="w-full h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <label className="text-[9.5px] text-ink-muted">Rộng (m)</label>
                    <input
                      type="number"
                      min={2}
                      max={300}
                      value={quickDepth}
                      onChange={(e) => setQuickDepth(e.target.value)}
                      className="w-full h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <label className="text-[9.5px] text-ink-muted">Cao 3D (m)</label>
                    <input
                      type="number"
                      min={1.5}
                      max={30}
                      step={0.5}
                      value={quickHeight}
                      onChange={(e) => setQuickHeight(e.target.value)}
                      className="w-full h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-mono font-bold text-ink-primary"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      addSiteZoneByDimensions({
                        group: quickGroup,
                        code: quickCode.trim() || undefined,
                        width: parseFloat(quickWidth) || 30,
                        depth: parseFloat(quickDepth) || 16,
                        height: parseFloat(quickHeight) || 7.0,
                      });
                      setQuickCode('');
                    }}
                    className="h-8 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Đặt lên mặt bằng</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => createBlankManualSite({ width: 120, depth: 80 })}
                    className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel hover:border-violet-500 text-ink-primary text-[10.5px] font-semibold cursor-pointer"
                  >
                    + Khung ranh giới 120×80m
                  </button>
                </div>
              </div>
            )}

            {boq.zoneRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-surface-border p-5 text-center space-y-2.5">
                <Building2 className="w-7 h-7 text-ink-muted mx-auto" />
                <p className="text-xs text-ink-muted leading-relaxed">
                  Chưa có hạng mục nhà/kho nào. Chọn công cụ <strong>Nhà/Kho (B)</strong> trên thanh trái để khoanh từng tòa nhà trên bản vẽ, hoặc tải mẫu Phân khu K61.
                </p>
                <button
                  type="button"
                  onClick={loadSampleCompoundProject}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Mở Phân khu mẫu K61</span>
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {boq.zoneRows.map((z, idx) => {
                  const isSel = selection?.type === 'site_zone' && selection.id === z.id;
                  return (
                    <div
                      key={z.id}
                      onClick={() => setSelection({ type: 'site_zone', id: z.id })}
                      className={`p-2.5 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                        isSel
                          ? 'border-brand-500 bg-brand-600/12'
                          : 'border-surface-border bg-surface-elevated/45 hover:border-brand-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-mono text-ink-muted w-4">{idx + 1}.</span>
                          <span className="px-1.5 py-0.5 rounded bg-brand-600/20 border border-brand-500/40 text-[10px] font-mono font-bold text-brand-400">
                            {z.code}
                          </span>
                          <span className="text-xs font-bold text-ink-primary truncate">{z.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openZoneBuildingDetail(z.id);
                          }}
                          title="Mở thiết kế 2D/3D chi tiết bên trong hạng mục này"
                          className="h-6 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-0.5 cursor-pointer shrink-0"
                        >
                          <span>Mở 2D/3D</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-ink-muted pl-6">
                        <span>
                          {z.floorCount} tầng • <strong className="text-ink-primary">{z.totalFloorAreaM2} m²</strong> • {z.deviceCount} thiết bị
                        </span>
                      </div>
                      {z.note && (
                        <div className="text-[10px] text-amber-400/90 pl-6 truncate">{z.note}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: BÓC TÁCH KHỐI LƯỢNG HẠ TẦNG ELV & TUYẾN CÁP */}
        {rightTab === 'boq' && (
          <div className="space-y-3">
            {/* Grand Total Hero Card */}
            <div className="p-3 rounded-xl border border-emerald-500/35 bg-gradient-to-br from-emerald-600/15 to-brand-600/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  Dự toán Hạ tầng ELV toàn khu
                </span>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-6 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Xuất Excel</span>
                </button>
              </div>
              <div className="text-lg font-mono font-bold text-ink-primary">
                {formatVND(boq.grandTotalVnd)}
              </div>
              <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-white/10 text-[10px]">
                <div>
                  <div className="text-ink-muted">Hạng mục</div>
                  <div className="font-mono font-bold text-ink-primary">{boq.zoneCount} nhà</div>
                </div>
                <div>
                  <div className="text-ink-muted">Thiết bị ELV</div>
                  <div className="font-mono font-bold text-ink-primary">{boq.deviceCount} bộ</div>
                </div>
                <div>
                  <div className="text-ink-muted">Tổng cáp (+DP)</div>
                  <div className="font-mono font-bold text-brand-400">
                    {boq.totalBillableCableMeters.toFixed(0)} m
                  </div>
                </div>
              </div>
            </div>

            {/* Cable Routes BOQ */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-ink-secondary flex items-center gap-1.5">
                <Cable className="w-3.5 h-3.5 text-brand-500" />
                <span>Tuyến cáp & Ống luồn ({boq.routeCount} tuyến)</span>
              </div>
              {boq.cableRows.length === 0 ? (
                <div className="text-[11px] text-ink-muted p-2.5 rounded-lg bg-surface-elevated/40">
                  Chưa có tuyến cáp nào. Chọn công cụ <strong>Tuyến cáp (L)</strong> để kéo tuyến quang/CAT6 và tự động đo mét.
                </div>
              ) : (
                boq.cableRows.map((c) => {
                  const spec = getCableRouteSpec(c.type);
                  return (
                    <div
                      key={c.type}
                      className="p-2.5 rounded-xl border border-surface-border bg-surface-elevated/50 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-3 h-1 rounded-full shrink-0"
                            style={{ backgroundColor: spec.color }}
                          />
                          <span className="text-xs font-bold text-ink-primary truncate">{c.name}</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono">
                        <span className="text-ink-muted">
                          Thực: {c.rawLengthMeters.toFixed(1)}m → <strong className="text-brand-400">{c.billableLengthMeters.toFixed(1)}m</strong>
                        </span>
                        <span className="font-bold text-emerald-400">{formatVND(c.totalPrice)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* ELV Devices BOQ */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-ink-secondary flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-violet-400" />
                <span>Thiết bị hạ tầng ({boq.deviceCount} bộ)</span>
              </div>
              {boq.deviceRows.length === 0 ? (
                <div className="text-[11px] text-ink-muted p-2.5 rounded-lg bg-surface-elevated/40">
                  Chưa có thiết bị ELV nào trên tổng mặt bằng.
                </div>
              ) : (
                boq.deviceRows.map((d) => {
                  const spec = getInfraDeviceSpec(d.type);
                  return (
                    <div
                      key={d.type}
                      className="p-2.5 rounded-xl border border-surface-border bg-surface-elevated/50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: spec.color }}
                          />
                          <span className="text-xs font-semibold text-ink-primary truncate">{d.name}</span>
                        </div>
                        <div className="text-[10px] text-ink-muted font-mono pl-4">
                          {d.quantity} bộ × {formatVND(d.unitPrice)}
                        </div>
                      </div>
                      <span className="text-xs font-mono font-bold text-emerald-400 shrink-0">
                        {formatVND(d.totalPrice)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: INSPECTOR FOR SELECTED ZONE / DEVICE / CABLE / PIN */}
        {rightTab === 'inspector' && (
          <div className="space-y-3">
            {selectedZone ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-brand-400">
                      HẠNG MỤC CÔNG TRÌNH / NHÀ KHO
                    </div>
                    <div className="text-sm font-bold text-ink-primary">
                      {selectedZone.code} — {selectedZone.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => duplicateSiteZone(selectedZone.id)}
                      title="Nhân bản hạng mục này"
                      className="p-1.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateSiteZone(selectedZone.id, Math.PI / 12)}
                      title="Xoay +15° (Space)"
                      className="p-1.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSiteZone(selectedZone.id)}
                      className="p-1.5 rounded-lg bg-rose-500/12 text-rose-400 hover:bg-rose-500 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* PRIMARY CTA: Drill down into this building's interior 2D/3D */}
                <button
                  type="button"
                  onClick={() => openZoneBuildingDetail(selectedZone.id)}
                  className="w-full h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                >
                  <Building2 className="w-4 h-4" />
                  <span>Mở chi tiết không gian 2D/3D bên trong {selectedZone.code}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-ink-secondary">Ký hiệu</label>
                    <input
                      type="text"
                      value={selectedZone.code}
                      onChange={(e) => updateSiteZone(selectedZone.id, { code: e.target.value })}
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <label className="text-[10px] font-semibold text-ink-secondary">Tên hạng mục</label>
                    <input
                      type="text"
                      value={selectedZone.name}
                      onChange={(e) => updateSiteZone(selectedZone.id, { name: e.target.value })}
                      className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-secondary">Nhóm công trình</label>
                  <select
                    value={selectedZone.group}
                    onChange={(e) => {
                      const g = e.target.value as SiteBuildingGroup;
                      const meta = SITE_BUILDING_GROUPS.find((x) => x.id === g);
                      updateSiteZone(selectedZone.id, {
                        group: g,
                        color: meta?.defaultColor ?? selectedZone.color,
                      });
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  >
                    {SITE_BUILDING_GROUPS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Exact W x D Resize + 90 deg Rotate controls */}
                {(() => {
                  const bb = polygonBoundingSize(selectedZone.polygon);
                  return (
                    <div className="grid grid-cols-3 gap-2 items-end">
                      <div className="space-y-1">
                        <label className="text-[10px] text-ink-muted">Dài (m)</label>
                        <input
                          type="number"
                          min={2}
                          max={400}
                          step={0.5}
                          key={`zw-${selectedZone.id}-${bb.width}`}
                          defaultValue={bb.width}
                          onBlur={(e) => {
                            const w = parseFloat(e.target.value);
                            if (Number.isFinite(w) && w >= 2) resizeSiteZone(selectedZone.id, w, bb.depth);
                          }}
                          className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] text-ink-muted">Rộng (m)</label>
                        <input
                          type="number"
                          min={2}
                          max={400}
                          step={0.5}
                          key={`zd-${selectedZone.id}-${bb.depth}`}
                          defaultValue={bb.depth}
                          onBlur={(e) => {
                            const d = parseFloat(e.target.value);
                            if (Number.isFinite(d) && d >= 2) resizeSiteZone(selectedZone.id, bb.width, d);
                          }}
                          className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => rotateSiteZone(selectedZone.id, Math.PI / 2)}
                        className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-[11px] font-bold text-ink-primary flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5 text-brand-400" />
                        <span>Xoay 90°</span>
                      </button>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Số tầng</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={selectedZone.floorCount}
                      onChange={(e) => {
                        const fl = Math.max(1, Math.round(Number(e.target.value) || 1));
                        const fp = polygonArea(selectedZone.polygon);
                        updateSiteZone(selectedZone.id, {
                          floorCount: fl,
                          plannedAreaM2: Math.round(fp * fl * 10) / 10,
                        });
                      }}
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">DT sàn (m²)</label>
                    <input
                      type="number"
                      min={1}
                      step={5}
                      value={selectedZone.plannedAreaM2}
                      onChange={(e) =>
                        updateSiteZone(selectedZone.id, {
                          plannedAreaM2: Math.max(1, Number(e.target.value) || 10),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Cao 3D (m)</label>
                    <input
                      type="number"
                      min={0.3}
                      max={40}
                      step={0.5}
                      value={selectedZone.heightMeters}
                      onChange={(e) =>
                        updateSiteZone(selectedZone.id, {
                          heightMeters: Math.max(0.3, Number(e.target.value) || 6.5),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-secondary">
                    Ghi chú công năng (vd: KHÍ TÀI TRINH SÁT / HÓA CHẤT)
                  </label>
                  <textarea
                    rows={2}
                    value={selectedZone.note ?? ''}
                    onChange={(e) => updateSiteZone(selectedZone.id, { note: e.target.value })}
                    className="w-full p-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  />
                </div>
              </div>
            ) : selectedDevice ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-violet-400">
                      THIẾT BỊ HẠ TẦNG ELV
                    </div>
                    <div className="text-sm font-bold text-ink-primary">
                      {selectedDevice.code} — {getInfraDeviceSpec(selectedDevice.type).shortName}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => rotateSiteDevice(selectedDevice.id, Math.PI / 4)}
                      title="Xoay hướng 45°"
                      className="p-1.5 rounded-lg border border-surface-border bg-surface-elevated text-ink-primary cursor-pointer"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSiteDevice(selectedDevice.id)}
                      className="p-1.5 rounded-lg bg-rose-500/12 text-rose-400 hover:bg-rose-500 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Mã TB</label>
                    <input
                      type="text"
                      value={selectedDevice.code}
                      onChange={(e) => updateSiteDevice(selectedDevice.id, { code: e.target.value })}
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <label className="text-[10px] text-ink-muted">Tên thiết bị</label>
                    <input
                      type="text"
                      value={selectedDevice.name}
                      onChange={(e) => updateSiteDevice(selectedDevice.id, { name: e.target.value })}
                      className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-secondary">Loại thiết bị</label>
                  <select
                    value={selectedDevice.type}
                    onChange={(e) => {
                      const t = e.target.value as InfraDeviceType;
                      const sp = getInfraDeviceSpec(t);
                      updateSiteDevice(selectedDevice.id, {
                        type: t,
                        unitPrice: sp.defaultPriceVnd,
                        fovDeg: sp.hasFov ? sp.defaultFovDeg : undefined,
                        fovRange: sp.hasFov ? sp.defaultFovRange : undefined,
                      });
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  >
                    {INFRA_DEVICE_CATALOG.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Cao độ lắp (m)</label>
                    <input
                      type="number"
                      step={0.2}
                      min={0}
                      max={30}
                      value={selectedDevice.elevationOffset}
                      onChange={(e) =>
                        updateSiteDevice(selectedDevice.id, {
                          elevationOffset: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Hướng xoay (°)</label>
                    <input
                      type="number"
                      step={15}
                      value={Math.round(((selectedDevice.rotation * 180) / Math.PI + 360) % 360)}
                      onChange={(e) => {
                        const deg = Number(e.target.value);
                        if (!Number.isFinite(deg)) return;
                        updateSiteDevice(selectedDevice.id, { rotation: (deg * Math.PI) / 180 });
                      }}
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                </div>

                {(selectedDevice.type === 'bullet_camera' || selectedDevice.type === 'dome_camera') && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10px] text-ink-muted">Góc mở FOV (°)</label>
                      <input
                        type="number"
                        min={20}
                        max={180}
                        value={selectedDevice.fovDeg ?? 70}
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            fovDeg: Math.max(20, Math.min(180, Number(e.target.value) || 70)),
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] text-ink-muted">Tầm quan sát (m)</label>
                      <input
                        type="number"
                        min={4}
                        max={100}
                        value={selectedDevice.fovRange ?? 26}
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            fovRange: Math.max(4, Math.min(100, Number(e.target.value) || 26)),
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                      />
                    </div>
                  </div>
                )}

                {/* Link device to any imported .GLB custom model in Project Library (e.g. AXIS P1488-LE!) */}
                {(project.customModels?.length ?? 0) > 0 && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-violet-400">
                      Gắn mô hình 3D thật (.GLB từ Thư viện dự án)
                    </label>
                    <select
                      value={selectedDevice.customModelId ?? ''}
                      onChange={(e) =>
                        updateSiteDevice(selectedDevice.id, {
                          customModelId: e.target.value || undefined,
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-violet-500/40 bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="">Biểu tượng 3D chuẩn Kubo</option>
                      {(project.customModels ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.format.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-secondary">Đơn giá (VNĐ)</label>
                  <input
                    type="number"
                    step={500000}
                    min={0}
                    value={selectedDevice.unitPrice}
                    onChange={(e) =>
                      updateSiteDevice(selectedDevice.id, {
                        unitPrice: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-emerald-400"
                  />
                </div>

                {/* Field Deployment Metadata (IP / Serial / MAC / Pole / Status) */}
                <div className="p-2.5 rounded-xl border border-sky-500/35 bg-sky-500/8 space-y-2">
                  <div className="text-[10.5px] font-bold text-sky-400">
                    Thông tin Triển khai & Vận hành
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="text-[9.5px] text-ink-muted">Trạng thái</label>
                      <select
                        value={selectedDevice.deployment?.installStatus ?? 'in_stock'}
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            deployment: {
                              ...selectedDevice.deployment,
                              installStatus: e.target.value as
                                | 'in_stock'
                                | 'delivered'
                                | 'installed'
                                | 'tested'
                                | 'commissioned'
                                | 'fault',
                            },
                          })
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px] font-semibold text-ink-primary"
                      >
                        <option value="in_stock">Trong kho</option>
                        <option value="delivered">Đã tập kết</option>
                        <option value="installed">Đã lắp đặt</option>
                        <option value="tested">Đã đo kiểm</option>
                        <option value="commissioned">Đã nghiệm thu</option>
                        <option value="fault">Lỗi / Tồn đọng</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[9.5px] text-ink-muted">Địa chỉ IP</label>
                      <input
                        value={selectedDevice.deployment?.ipAddress ?? ''}
                        placeholder="192.168.22.11"
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            deployment: {
                              ...selectedDevice.deployment,
                              ipAddress: e.target.value,
                            },
                          })
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="text-[9.5px] text-ink-muted">Serial Number</label>
                      <input
                        value={selectedDevice.deployment?.serialNumber ?? ''}
                        placeholder="SN..."
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            deployment: {
                              ...selectedDevice.deployment,
                              serialNumber: e.target.value,
                            },
                          })
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="text-[9.5px] text-ink-muted">MAC Address</label>
                      <input
                        value={selectedDevice.deployment?.macAddress ?? ''}
                        placeholder="AA:BB:CC..."
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            deployment: {
                              ...selectedDevice.deployment,
                              macAddress: e.target.value,
                            },
                          })
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="text-[9.5px] text-ink-muted">Mã cột / ODF Port</label>
                      <input
                        value={selectedDevice.deployment?.poleCode ?? ''}
                        placeholder="C1"
                        onChange={(e) =>
                          updateSiteDevice(selectedDevice.id, {
                            deployment: {
                              ...selectedDevice.deployment,
                              poleCode: e.target.value,
                            },
                          })
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="text-[9.5px] text-ink-muted">
                        {selectedDevice.type === 'grounding_pit' ? 'Điện trở R (Ω)' : 'Model'}
                      </label>
                      {selectedDevice.type === 'grounding_pit' ? (
                        <input
                          type="number"
                          step={0.1}
                          value={selectedDevice.deployment?.groundingResistanceOhm ?? ''}
                          placeholder="≤ 4.0 Ω"
                          onChange={(e) =>
                            updateSiteDevice(selectedDevice.id, {
                              deployment: {
                                ...selectedDevice.deployment,
                                groundingResistanceOhm: Number(e.target.value) || undefined,
                              },
                            })
                          }
                          className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                        />
                      ) : (
                        <input
                          value={selectedDevice.deployment?.model ?? ''}
                          placeholder="Model..."
                          onChange={(e) =>
                            updateSiteDevice(selectedDevice.id, {
                              deployment: {
                                ...selectedDevice.deployment,
                                model: e.target.value,
                              },
                            })
                          }
                          className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : selectedCable ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-brand-400">
                      TUYẾN CÁP / ỐNG HẠ TẦNG
                    </div>
                    <div className="text-sm font-bold text-ink-primary">
                      {selectedCable.code} — {polylineLength(selectedCable.points).toFixed(1)} m
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSiteCableRoute(selectedCable.id)}
                    className="p-1.5 rounded-lg bg-rose-500/12 text-rose-400 hover:bg-rose-500 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Mã tuyến</label>
                    <input
                      type="text"
                      value={selectedCable.code}
                      onChange={(e) => updateSiteCableRoute(selectedCable.id, { code: e.target.value })}
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <label className="text-[10px] text-ink-muted">Tên tuyến cáp</label>
                    <input
                      type="text"
                      value={selectedCable.name}
                      onChange={(e) => updateSiteCableRoute(selectedCable.id, { name: e.target.value })}
                      className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-secondary">Loại cáp / ống</label>
                  <select
                    value={selectedCable.type}
                    onChange={(e) => {
                      const t = e.target.value as CableRouteType;
                      const sp = getCableRouteSpec(t);
                      updateSiteCableRoute(selectedCable.id, {
                        type: t,
                        unitPricePerMeter: sp.defaultPricePerMeter,
                        slackPercent: sp.defaultSlackPercent,
                      });
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  >
                    {CABLE_ROUTE_CATALOG.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Số sợi chung</label>
                    <input
                      type="number"
                      min={1}
                      max={48}
                      value={selectedCable.cableCount}
                      onChange={(e) =>
                        updateSiteCableRoute(selectedCable.id, {
                          cableCount: Math.max(1, Math.round(Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Dự phòng (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      value={selectedCable.slackPercent}
                      onChange={(e) =>
                        updateSiteCableRoute(selectedCable.id, {
                          slackPercent: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">Giá/m (VNĐ)</label>
                    <input
                      type="number"
                      step={5000}
                      min={0}
                      value={selectedCable.unitPricePerMeter}
                      onChange={(e) =>
                        updateSiteCableRoute(selectedCable.id, {
                          unitPricePerMeter: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-emerald-400"
                    />
                  </div>
                </div>

                {(() => {
                  const baseM = polylineLength(selectedCable.points) * Math.max(1, selectedCable.cableCount);
                  const totalM = baseM * (1 + Math.max(0, selectedCable.slackPercent) / 100);
                  const totalCost = Math.round(totalM * selectedCable.unitPricePerMeter);
                  return (
                    <div className="p-2.5 rounded-xl bg-brand-600/12 border border-brand-500/35 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-ink-muted">Chiều dài thực ({selectedCable.points.length} nút):</span>
                        <span className="font-mono font-bold text-ink-primary">{baseM.toFixed(1)} m</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-ink-muted">Tổng tính dự toán (+{selectedCable.slackPercent}%):</span>
                        <span className="font-mono font-bold text-brand-400">{totalM.toFixed(1)} m</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-brand-500/20">
                        <span className="text-ink-muted">Thành tiền tuyến:</span>
                        <span className="font-mono font-bold text-emerald-400">{formatVND(totalCost)}</span>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-1">
                  <label className="text-[10px] text-ink-muted">Giai đoạn</label>
                  <select
                    value={selectedCable.phase}
                    onChange={(e) =>
                      updateSiteCableRoute(selectedCable.id, { phase: e.target.value as WallPhase })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  >
                    <option value="new">Xây mới / Kéo mới</option>
                    <option value="existing">Hiện trạng</option>
                    <option value="demolish">Tháo dỡ / Thay thế</option>
                  </select>
                </div>
              </div>
            ) : selectedPath ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-amber-400">
                      {selectedPath.type === 'road' ? 'ĐƯỜNG NỘI BỘ' : 'TƯỜNG RÀO / RANH GIỚI KHU'}
                    </div>
                    <div className="text-sm font-bold text-ink-primary">{selectedPath.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSitePath(selectedPath.id)}
                    className="p-1.5 rounded-lg bg-rose-500/12 text-rose-400 hover:bg-rose-500 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-secondary">Tên hiển thị</label>
                  <input
                    type="text"
                    value={selectedPath.name}
                    onChange={(e) => updateSitePath(selectedPath.id, { name: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">
                      {selectedPath.type === 'road' ? 'Bề rộng đường (m)' : 'Độ dày tường (m)'}
                    </label>
                    <input
                      type="number"
                      min={0.15}
                      max={30}
                      step={selectedPath.type === 'road' ? 0.5 : 0.05}
                      value={selectedPath.width}
                      onChange={(e) =>
                        updateSitePath(selectedPath.id, {
                          width: Math.max(0.15, Number(e.target.value) || 0.35),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-ink-muted">
                      {selectedPath.type === 'road' ? 'Cao độ mặt đường (m)' : 'Chiều cao tường rào (m)'}
                    </label>
                    <input
                      type="number"
                      min={0.04}
                      max={10}
                      step={0.1}
                      value={selectedPath.height}
                      onChange={(e) =>
                        updateSitePath(selectedPath.id, {
                          height: Math.max(0.04, Number(e.target.value) || 2.5),
                        })
                      }
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-surface-elevated/60 border border-surface-border flex items-center justify-between text-xs">
                  <span className="text-ink-secondary">
                    {selectedPath.closed ? 'Tổng chu vi khép kín:' : 'Tổng chiều dài:'}
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    {(() => {
                      const pts = selectedPath.closed
                        ? [...selectedPath.points, selectedPath.points[0]]
                        : selectedPath.points;
                      return `${polylineLength(pts).toFixed(1)} m`;
                    })()}
                  </span>
                </div>

                {selectedPath.points.length >= 3 && (
                  <label className="flex items-center gap-2 text-xs text-ink-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedPath.closed)}
                      onChange={(e) => updateSitePath(selectedPath.id, { closed: e.target.checked })}
                      className="accent-brand-600 w-3.5 h-3.5"
                    />
                    <span>Khép kín chu vi</span>
                  </label>
                )}
              </div>
            ) : selectedPin ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-400">GHIM HIỆN TRƯỜNG KHU VỰC</span>
                  <button
                    type="button"
                    onClick={() => deleteSitePin(selectedPin.id)}
                    className="p-1.5 rounded-lg bg-rose-500/12 text-rose-400 hover:bg-rose-500 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <input
                  type="text"
                  value={selectedPin.title}
                  onChange={(e) => updateSitePin(selectedPin.id, { title: e.target.value })}
                  className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-bold text-ink-primary"
                />
                <textarea
                  rows={3}
                  value={selectedPin.description}
                  onChange={(e) => updateSitePin(selectedPin.id, { description: e.target.value })}
                  placeholder="Ghi chú khảo sát hố ga, hướng đi cáp, vướng mắc thực tế..."
                  className="w-full p-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-surface-border p-5 text-center text-xs text-ink-muted leading-relaxed">
                Chạm chọn 1 <strong>Nhà kho / Hạng mục</strong>, <strong>Đường / Tường rào</strong>, <strong>Thiết bị ELV</strong> hoặc <strong>Tuyến cáp</strong> trên 2D/3D để chỉnh sửa thuộc tính và mở không gian 3D bên trong.
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
