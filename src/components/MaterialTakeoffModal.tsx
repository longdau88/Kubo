import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Building2,
  Download,
  FileJson,
  FileSpreadsheet,
  Package,
  Printer,
  RotateCcw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { formatVND } from '../core/boq/boqEngine';
import {
  MATERIAL_GROUP_LABELS,
  buildMaterialTakeoffPrintHtml,
  calculateMaterialTakeoff,
  exportMaterialTakeoffToCSV,
  exportMaterialTakeoffToJSON,
  exportMaterialTakeoffToXlsx,
  type MaterialGroupKey,
  type MaterialTakeoffSummary,
} from '../core/boq/materialTakeoffEngine';
import type { PhaseFilter } from '../core/schema/kuboSchema';

function triggerDownload(content: BlobPart, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const PHASE_OPTIONS: Array<{ id: PhaseFilter; label: string }> = [
  { id: 'all', label: 'Tất cả giai đoạn' },
  { id: 'new', label: 'Chỉ xây mới / cải tạo' },
  { id: 'demolish', label: 'Chỉ đập phá' },
  { id: 'existing', label: 'Hiện trạng' },
];

export const MaterialTakeoffModal: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    phaseFilter: storePhaseFilter,
    materialTakeoffModalOpen,
    setMaterialTakeoffModalOpen,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      phaseFilter: s.phaseFilter,
      materialTakeoffModalOpen: s.materialTakeoffModalOpen,
      setMaterialTakeoffModalOpen: s.setMaterialTakeoffModalOpen,
      showToast: s.showToast,
    }))
  );

  const [scope, setScope] = useState<'all_floors' | 'active_floor'>('all_floors');
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>(storePhaseFilter);
  const [wastePercent, setWastePercent] = useState<number>(5);
  const [groupFilter, setGroupFilter] = useState<'all' | MaterialGroupKey>('all');
  const [searchText, setSearchText] = useState('');
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number>>({});
  const [excludedMaterialIds, setExcludedMaterialIds] = useState<Set<string>>(() => new Set());

  const activeFloor = getActiveFloor(project, activeFloorIndex);

  const baseSummary = useMemo(() => {
    const targetFloors =
      scope === 'active_floor' && project.floors.length > 1 ? [activeFloor] : project.floors;
    return calculateMaterialTakeoff(project, {
      phaseFilter,
      wastePercent,
      floors: targetFloors,
    });
  }, [project, activeFloor, scope, phaseFilter, wastePercent]);

  // Apply user inline unit-price overrides cleanly to both UI & all export formats
  const effectiveSummary: MaterialTakeoffSummary = useMemo(() => {
    const hasOverrides = Object.keys(priceOverrides).length > 0;
    if (!hasOverrides) return baseSummary;

    const items = baseSummary.items.map((item) => {
      const override = priceOverrides[item.code];
      if (typeof override !== 'number' || !Number.isFinite(override) || override < 0) return item;
      return {
        ...item,
        unitPrice: Math.round(override),
        totalPrice: Math.round(item.orderQuantity * override),
      };
    });

    const groupTotals = (Object.keys(MATERIAL_GROUP_LABELS) as MaterialGroupKey[])
      .map((group) => {
        const grp = items.filter((i) => i.group === group);
        return {
          group,
          label: MATERIAL_GROUP_LABELS[group],
          itemCount: grp.length,
          totalPrice: grp.reduce((s, i) => s + i.totalPrice, 0),
        };
      })
      .filter((g) => g.itemCount > 0);

    return {
      ...baseSummary,
      items,
      groupTotals,
      totalEstimatedCost: items.reduce((s, i) => s + i.totalPrice, 0),
    };
  }, [baseSummary, priceOverrides]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return effectiveSummary.items.filter((item) => {
      if (groupFilter !== 'all' && item.group !== groupFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.spec.toLowerCase().includes(q) ||
        item.groupLabel.toLowerCase().includes(q)
      );
    });
  }, [effectiveSummary.items, groupFilter, searchText]);

  const selectedSummary: MaterialTakeoffSummary = useMemo(() => {
    const items = filteredItems.filter((item) => !excludedMaterialIds.has(item.id));
    const groupTotals = (Object.keys(MATERIAL_GROUP_LABELS) as MaterialGroupKey[])
      .map((group) => {
        const groupItems = items.filter((item) => item.group === group);
        return {
          group,
          label: MATERIAL_GROUP_LABELS[group],
          itemCount: groupItems.length,
          totalPrice: groupItems.reduce((sum, item) => sum + item.totalPrice, 0),
        };
      })
      .filter((group) => group.itemCount > 0);

    return {
      ...effectiveSummary,
      items,
      groupTotals,
      totalEstimatedCost: items.reduce((sum, item) => sum + item.totalPrice, 0),
    };
  }, [effectiveSummary, excludedMaterialIds, filteredItems]);

  if (!materialTakeoffModalOpen) return null;

  const slug =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-project';

  const handleExportExcel = () => {
    const workbook = exportMaterialTakeoffToXlsx(selectedSummary);
    triggerDownload(
      workbook,
      `${slug}-thong-ke-vat-tu.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    showToast(`Đã xuất file Excel (.xlsx) gồm ${selectedSummary.items.length} vật tư đã chọn`);
  };

  const handleExportCsv = () => {
    const csv = exportMaterialTakeoffToCSV(selectedSummary);
    triggerDownload(csv, `${slug}-thong-ke-vat-tu.csv`, 'text/csv;charset=utf-8');
    showToast(`Đã xuất ${selectedSummary.items.length} vật tư đã chọn (.csv UTF-8)`);
  };

  const handleExportJson = () => {
    const json = exportMaterialTakeoffToJSON(selectedSummary);
    triggerDownload(json, `${slug}-thong-ke-vat-tu.json`, 'application/json;charset=utf-8');
    showToast(`Đã xuất ${selectedSummary.items.length} vật tư đã chọn (.json)`);
  };

  const handlePrintPdf = () => {
    const html = buildMaterialTakeoffPrintHtml(selectedSummary);
    const win = window.open('', '_blank', 'width=1024,height=780');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
    } else {
      triggerDownload(html, `${slug}-bao-cao-vat-tu.html`, 'text/html;charset=utf-8');
      showToast('Đã tải báo cáo HTML (mở file rồi bấm Ctrl+P để lưu PDF)');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setMaterialTakeoffModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-6xl h-[93dvh] sm:h-[90dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-surface-border flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Tính toán Khối lượng Vật tư Thi công (BOM) — {project.name}
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Tự động quy đổi định mức vật tư (gạch, xi măng, cát, sơn, lát sàn, sàn nâng, cáp & thiết bị) + tỷ lệ hao hụt
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={selectedSummary.items.length === 0}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={selectedSummary.items.length === 0}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-emerald-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Table2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={selectedSummary.items.length === 0}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Printer className="w-3.5 h-3.5 text-brand-400" />
              <span>In / PDF</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={selectedSummary.items.length === 0}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-amber-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileJson className="w-3.5 h-3.5 text-amber-400" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => setMaterialTakeoffModalOpen(false)}
              className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Controls Bar */}
        <div className="px-5 py-2.5 border-b border-surface-border bg-surface-elevated/40 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {project.floors.length > 1 && (
              <div className="flex items-center bg-surface-panel p-0.5 rounded-lg border border-surface-border">
                <button
                  type="button"
                  onClick={() => setScope('all_floors')}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    scope === 'all_floors' ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                  }`}
                >
                  <Building2 className="w-3 h-3" /> Cả {project.floors.length} tầng
                </button>
                <button
                  type="button"
                  onClick={() => setScope('active_floor')}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                    scope === 'active_floor' ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                  }`}
                >
                  {activeFloor.name.replace(/\s*\(.*?\)/, '')}
                </button>
              </div>
            )}

            <select
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value as PhaseFilter)}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-semibold text-ink-primary cursor-pointer"
            >
              {PHASE_OPTIONS.map((p) => (
                <option key={p.id} value={p.id}>
                  Giai đoạn: {p.label}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2 px-2.5 h-8 rounded-lg border border-surface-border bg-surface-panel text-xs">
              <span className="text-ink-muted font-medium">Hao hụt:</span>
              <input
                type="number"
                min={0}
                max={30}
                step={1}
                value={wastePercent}
                onChange={(e) => setWastePercent(Math.max(0, Math.min(30, Number(e.target.value) || 0)))}
                className="w-12 bg-transparent font-mono font-bold text-amber-400 text-right focus:outline-none"
              />
              <span className="text-ink-muted">%</span>
            </div>

            {Object.keys(priceOverrides).length > 0 && (
              <button
                type="button"
                onClick={() => setPriceOverrides({})}
                className="h-8 px-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Khôi phục đơn giá gốc
              </button>
            )}
          </div>

          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Tìm mã hoặc tên vật tư..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-600/20 to-brand-600/10">
              <div className="text-[11px] font-semibold text-emerald-300 uppercase">
                Tổng chi phí vật tư dự kiến
              </div>
              <div className="text-xl font-extrabold font-mono text-ink-primary mt-1">
                {formatVND(effectiveSummary.totalEstimatedCost)}
              </div>
              <div className="text-[10.5px] text-ink-muted mt-0.5">
                Đã gồm hao hụt chuẩn {effectiveSummary.wastePercentOverride}%
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-surface-border bg-surface-elevated/55">
              <div className="text-[11px] text-ink-muted">Số đầu mục vật tư / thiết bị</div>
              <div className="text-xl font-extrabold font-mono text-ink-primary mt-1">
                {effectiveSummary.items.length} <span className="text-xs font-normal text-ink-muted">mục</span>
              </div>
              <div className="text-[10.5px] text-brand-400 mt-0.5">
                {effectiveSummary.groupTotals.length} nhóm vật tư thi công
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-surface-border bg-surface-elevated/55">
              <div className="text-[11px] text-ink-muted">Diện tích sàn / Sơn 2 mặt</div>
              <div className="text-base font-bold font-mono text-ink-primary mt-1">
                {effectiveSummary.boq.totalFloorArea.toFixed(2)} m² / {effectiveSummary.boq.netPaintArea.toFixed(1)} m²
              </div>
              <div className="text-[10.5px] text-ink-muted mt-0.5">
                Khối xây: {effectiveSummary.boq.wallMasonryVolume.toFixed(2)} m³
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-surface-border bg-surface-elevated/55">
              <div className="text-[11px] text-ink-muted">Dự toán Hạng mục (BOQ)</div>
              <div className="text-base font-bold font-mono text-ink-primary mt-1">
                {formatVND(effectiveSummary.boq.grandTotal)}
              </div>
              <div className="text-[10.5px] text-ink-muted mt-0.5">
                {effectiveSummary.boq.lineItems.length} hạng mục công việc
              </div>
            </div>
          </div>

          {/* Group Filter Chips with Cost Share */}
          {effectiveSummary.groupTotals.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setGroupFilter('all')}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  groupFilter === 'all'
                    ? 'bg-brand-600 text-white border-brand-500'
                    : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                }`}
              >
                Tất cả nhóm ({effectiveSummary.items.length})
              </button>
              {effectiveSummary.groupTotals.map((g) => (
                <button
                  key={g.group}
                  type="button"
                  onClick={() => setGroupFilter(groupFilter === g.group ? 'all' : g.group)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer flex items-center gap-1.5 ${
                    groupFilter === g.group
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                  }`}
                >
                  <span>{g.label}</span>
                  <span className="font-mono text-[10px] opacity-80">({g.itemCount})</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span>
              Sẽ xuất {selectedSummary.items.length}/{effectiveSummary.items.length} vật tư theo bộ lọc
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  setExcludedMaterialIds((previous) => {
                    const next = new Set(previous);
                    filteredItems.forEach((item) => next.delete(item.id));
                    return next;
                  })
                }
                className="text-brand-400 hover:text-brand-300 font-semibold cursor-pointer"
              >
                Chọn tất cả đang lọc
              </button>
              <button
                type="button"
                onClick={() =>
                  setExcludedMaterialIds((previous) => {
                    const next = new Set(previous);
                    filteredItems.forEach((item) => next.add(item.id));
                    return next;
                  })
                }
                className="text-ink-muted hover:text-ink-primary font-semibold cursor-pointer"
              >
                Bỏ chọn đang lọc
              </button>
            </div>
          </div>

          {/* Detailed Editable Table */}
          {filteredItems.length === 0 ? (
            <div className="p-10 rounded-2xl border border-dashed border-surface-border text-center space-y-2">
              <Download className="w-8 h-8 text-ink-muted mx-auto opacity-60" />
              <div className="text-sm font-semibold text-ink-primary">
                Chưa có khối lượng vật tư nào cho bộ lọc hiện tại
              </div>
              <p className="text-xs text-ink-muted">
                Hãy vẽ tường, phòng, sàn nâng, máng cáp hoặc đặt thiết bị 3D trong Studio, sau đó mở lại bảng này để tính vật tư tự động.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-surface-border overflow-x-auto bg-surface-elevated/30">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-surface-elevated border-b border-surface-border text-[10.5px] uppercase tracking-wider text-ink-muted">
                    <th className="py-2.5 px-2 w-10 text-center">
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả vật tư đang hiển thị"
                        checked={
                          filteredItems.length > 0 &&
                          filteredItems.every((item) => !excludedMaterialIds.has(item.id))
                        }
                        onChange={(event) => {
                          const checked = event.currentTarget.checked;
                          setExcludedMaterialIds((previous) => {
                            const next = new Set(previous);
                            filteredItems.forEach((item) => {
                              if (checked) next.delete(item.id);
                              else next.add(item.id);
                            });
                            return next;
                          });
                        }}
                      />
                    </th>
                    <th className="py-2.5 px-3 w-10 text-center">STT</th>
                    <th className="py-2.5 px-3 w-20">Mã VT</th>
                    <th className="py-2.5 px-3">Tên vật tư / Quy cách định mức</th>
                    <th className="py-2.5 px-3 text-right w-24">KL thực</th>
                    <th className="py-2.5 px-2 text-center w-16">Hao hụt</th>
                    <th className="py-2.5 px-3 text-right w-24">KL đặt mua</th>
                    <th className="py-2.5 px-2 text-center w-16">ĐVT</th>
                    <th className="py-2.5 px-3 text-right w-32">Đơn giá (VNĐ)</th>
                    <th className="py-2.5 px-3 text-right w-36">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border/70 text-xs">
                  {filteredItems.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-surface-elevated/50 transition-colors">
                      <td className="py-2.5 px-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${item.name}`}
                          checked={!excludedMaterialIds.has(item.id)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setExcludedMaterialIds((previous) => {
                              const next = new Set(previous);
                              if (checked) next.delete(item.id);
                              else next.add(item.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-ink-muted">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] font-bold text-brand-400">
                        {item.code}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-ink-primary">{item.name}</div>
                        <div className="text-[10.5px] text-ink-muted mt-0.5">
                          {item.spec} • <span className="text-sky-400/90">{item.groupLabel}</span>
                        </div>
                        {item.note && (
                          <div className="text-[10px] text-ink-muted/85 italic mt-0.5">{item.note}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-ink-secondary">
                        {item.netQuantity.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[11px] text-amber-400">
                        +{item.wastePercent}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400">
                        {item.orderQuantity.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-2 text-center text-[11px] text-ink-secondary">
                        {item.unit}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={item.unitPrice}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setPriceOverrides((prev) => ({ ...prev, [item.code]: val }));
                          }}
                          className="w-28 h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-right font-mono text-xs text-ink-primary focus:outline-none focus:border-brand-500"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-ink-primary">
                        {formatVND(item.totalPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-surface-elevated border-t-2 border-surface-border font-bold">
                    <td colSpan={9} className="py-3 px-3 text-right text-xs uppercase text-ink-secondary">
                      Tổng chi phí vật tư ({filteredItems.length} mục hiển thị)
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-sm text-emerald-400">
                      {formatVND(filteredItems.reduce((s, i) => s + i.totalPrice, 0))}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
