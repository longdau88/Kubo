import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Flame,
  Plus,
  Printer,
  ShieldAlert,
  ThermometerSnowflake,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  analyzeElectricalSystem,
  exportElectricalScheduleToCSV,
} from '../core/mep/powerPanelEngine';
import type {
  CircuitBusGroup,
  CommissioningCheckItem,
  ConstructionStepItem,
  ElectricalPhase,
  ProjectIssueItem,
} from '../core/schema/kuboSchema';

type ModalTab = 'power' | 'cables' | 'commissioning';

const BUS_GROUP_LABELS: Record<CircuitBusGroup, { label: string; badgeClass: string }> = {
  ups_feeder: { label: 'Cấp nguồn / UPS', badgeClass: 'bg-purple-500/15 text-purple-400 border-purple-500/35' },
  ups_load: { label: 'Tải sau UPS 1+1', badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35' },
  mains: { label: 'Thanh cái lưới', badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/35' },
  grounding: { label: 'Tiếp địa PE', badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/35' },
};

const STEP_STATUS_CYCLE: Record<ConstructionStepItem['status'], ConstructionStepItem['status']> = {
  pending: 'in_progress',
  in_progress: 'done',
  done: 'pending',
};

const CHECK_RESULT_CYCLE: Record<CommissioningCheckItem['result'], CommissioningCheckItem['result']> = {
  pending: 'pass',
  pass: 'fail',
  fail: 'pending',
};

export const ElectricalPanelModal: React.FC = () => {
  const {
    projectName,
    electrical,
    electricalModalOpen,
    setElectricalModalOpen,
    ensureElectricalSystem,
    updateElectricalConfig,
    addElectricalCircuit,
    updateElectricalCircuit,
    deleteElectricalCircuit,
    updateConstructionStep,
    updateCommissioningCheck,
    addProjectIssue,
    updateProjectIssue,
    deleteProjectIssue,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      projectName: s.project.name,
      electrical: s.project.electrical,
      electricalModalOpen: s.electricalModalOpen,
      setElectricalModalOpen: s.setElectricalModalOpen,
      ensureElectricalSystem: s.ensureElectricalSystem,
      updateElectricalConfig: s.updateElectricalConfig,
      addElectricalCircuit: s.addElectricalCircuit,
      updateElectricalCircuit: s.updateElectricalCircuit,
      deleteElectricalCircuit: s.deleteElectricalCircuit,
      updateConstructionStep: s.updateConstructionStep,
      updateCommissioningCheck: s.updateCommissioningCheck,
      addProjectIssue: s.addProjectIssue,
      updateProjectIssue: s.updateProjectIssue,
      deleteProjectIssue: s.deleteProjectIssue,
      showToast: s.showToast,
    }))
  );

  const [tab, setTab] = useState<ModalTab>('power');
  const [busFilter, setBusFilter] = useState<'all' | CircuitBusGroup>('all');
  const [newIssueTitle, setNewIssueTitle] = useState('');
  const [newIssueOwner, setNewIssueOwner] = useState('Ban QL / Toàn Cầu');

  useEffect(() => {
    if (electricalModalOpen && !electrical) {
      ensureElectricalSystem();
    }
  }, [electricalModalOpen, electrical, ensureElectricalSystem]);

  useEffect(() => {
    if (!electricalModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setElectricalModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [electricalModalOpen, setElectricalModalOpen]);

  const report = useMemo(() => {
    if (!electrical) return null;
    return analyzeElectricalSystem(electrical);
  }, [electrical]);

  if (!electricalModalOpen || !electrical || !report) return null;

  const filteredCircuits =
    busFilter === 'all'
      ? electrical.circuits
      : electrical.circuits.filter((c) => c.busGroup === busFilter);

  const stepsDone = electrical.steps.filter((s) => s.status === 'done').length;
  const checksPass = electrical.checks.filter((c) => c.result === 'pass').length;
  const checksFail = electrical.checks.filter((c) => c.result === 'fail').length;
  const issuesOpen = electrical.issues.filter((i) => i.status === 'open').length;

  const handleExportCsv = () => {
    const csv = exportElectricalScheduleToCSV(projectName, electrical, report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${electrical.panelCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-bang-dien-cap.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Đã xuất bảng phụ tải & cáp ${electrical.panelCode} (.CSV)`);
  };

  const handlePrintReport = () => {
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      showToast('Trình duyệt đang chặn cửa sổ in. Hãy cho phép popup để in biên bản.');
      return;
    }
    const escHtml = (s: string) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const html = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8" /><title>Biên bản TĐ.PP & Nghiệm thu — ${escHtml(projectName)}</title>
<style>
  body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  h2 { font-size: 14px; margin: 18px 0 8px; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4px; }
  .meta { color: #475569; margin-bottom: 14px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; }
  .kpi b { font-size: 15px; display: block; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; }
  .pass { color: #047857; font-weight: 700; }
  .fail { color: #be123c; font-weight: 700; }
  @media print { body { margin: 12mm; } }
</style></head><body>
  <h1>HỒ SƠ TỦ ĐIỆN ${escHtml(electrical.panelCode)} — UPS SONG SONG 1+1 & NGHIỆM THU</h1>
  <div class="meta">Dự án: <b>${escHtml(projectName)}</b> • Tủ: ${escHtml(electrical.panelDimensionsMm)} • QF0: ${electrical.mainBreakerAmps}A • UPS: ${electrical.upsCount}×${electrical.upsUnitKva} kVA</div>
  <div class="kpis">
    <div class="kpi">Tải sau UPS<b>${report.totalUpsKw.toFixed(2)} kW / ${report.totalUpsKva.toFixed(2)} kVA</b></div>
    <div class="kpi">Tải 1 UPS / Song song<b class="${report.checks.singleUpsPass ? 'pass' : 'fail'}">${report.singleUpsLoadPercent}% / ${report.parallelUpsLoadPercent}%</b></div>
    <div class="kpi">Lệch pha lớn nhất<b class="${report.checks.phaseBalancePass ? 'pass' : 'fail'}">${report.maxPhaseUpsPercent}% (L1/L2/L3)</b></div>
    <div class="kpi">Lạnh N+1<b>${report.coolingCapacityKw} kW / ${report.estimatedHeatLoadKw} kW</b></div>
  </div>
  <h2>1. Tổng hợp vật tư cáp đặt hàng</h2>
  <table><thead><tr><th>Quy cách cáp</th><th>Số tuyến</th><th>Dài tính toán (m)</th><th>Dự trù đặt hàng (m)</th><th>Ghi chú</th></tr></thead><tbody>
    ${report.cableAggregates.map((a) => `<tr><td>${escHtml(a.cableSpec)}</td><td>${a.routeCount}</td><td>${a.rawLengthM.toFixed(1)}</td><td><b>${a.reserveLengthM}</b></td><td>${a.fireResistant ? 'Cáp chống cháy - nhãn đỏ' : ''}</td></tr>`).join('')}
  </tbody></table>
  <h2>2. Bảng kiểm tra & Nghiệm thu (Bảng 8 — ${checksPass}/${electrical.checks.length} Đạt)</h2>
  <table><thead><tr><th>#</th><th>Hạng mục kiểm tra</th><th>Phương pháp</th><th>Tiêu chuẩn đạt</th><th>Kết quả đo</th><th>Trạng thái</th></tr></thead><tbody>
    ${electrical.checks.map((c) => `<tr><td>${c.index}</td><td>${escHtml(c.item)}</td><td>${escHtml(c.method)}</td><td>${escHtml(c.criteria)}</td><td>${escHtml(c.measuredValue || '—')}</td><td class="${c.result === 'pass' ? 'pass' : c.result === 'fail' ? 'fail' : ''}">${c.result === 'pass' ? 'ĐẠT' : c.result === 'fail' ? 'KHÔNG ĐẠT' : 'Chờ kiểm tra'}</td></tr>`).join('')}
  </tbody></table>
  <h2>3. Vấn đề tồn đọng cần làm rõ (Mục 10 — ${issuesOpen} đang mở)</h2>
  <table><thead><tr><th>#</th><th>Nội dung</th><th>Đề xuất</th><th>Đầu mối</th><th>Trạng thái</th></tr></thead><tbody>
    ${electrical.issues.map((i) => `<tr><td>${i.index}</td><td>${escHtml(i.title)}</td><td>${escHtml(i.proposal)}</td><td>${escHtml(i.owner)}</td><td>${i.status === 'resolved' ? 'Đã chốt' : i.status === 'confirmed' ? 'Đã xác nhận' : 'Đang mở'}</td></tr>`).join('')}
  </tbody></table>
  <script>window.onload = () => window.print();</script>
</body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handleAddCircuit = () => {
    const idx = electrical.circuits.length + 1;
    addElectricalCircuit({
      breakerCode: `Q${idx}`,
      cableCode: `W${String(idx).padStart(2, '0')}`,
      fromLabel: electrical.panelCode,
      toLabel: `Tải mới #${idx}`,
      busGroup: 'ups_load',
      phase: 'L1',
      powerKw: 1.5,
      powerFactor: 0.95,
      breakerSpec: 'MCB iC60N 2P C16A',
      breakerAmps: 16,
      cableSpec: 'Cu/PVC 3x2,5',
      lengthMeters: 10,
      reservePercent: 10,
    });
  };

  const handleAddIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIssueTitle.trim()) return;
    addProjectIssue({
      title: newIssueTitle.trim(),
      proposal: 'Cần xác nhận hiện trường với Ban QL & Tư vấn giám sát',
      owner: newIssueOwner.trim() || 'Ban QL / Toàn Cầu',
      status: 'open',
    });
    setNewIssueTitle('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setElectricalModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-6xl max-h-[94dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Hệ thống Điện {electrical.panelCode} • UPS Song song 1+1 & Quản lý Nghiệm thu
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                {projectName} • Vỏ tủ {electrical.panelDimensionsMm} • QF0 {electrical.mainBreakerAmps}A • {electrical.upsCount}×UPS {electrical.upsUnitKva}kVA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 hover:bg-emerald-600 hover:text-white text-emerald-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Xuất Excel (.CSV)</span>
            </button>
            <button
              type="button"
              onClick={handlePrintReport}
              className="h-8 px-2.5 rounded-lg border border-brand-500/40 bg-brand-600/15 hover:bg-brand-600 hover:text-white text-brand-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">In Biên bản</span>
            </button>
            <button
              type="button"
              onClick={() => setElectricalModalOpen(false)}
              className="h-8 w-8 rounded-lg bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 py-2 border-b border-surface-border bg-surface-elevated/40 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setTab('power')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'power'
                ? 'bg-amber-600 text-white border-amber-500'
                : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Phụ tải, Cân pha & UPS 1+1</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('cables')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'cables'
                ? 'bg-brand-600 text-white border-brand-500'
                : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
            }`}
          >
            <Cable className="w-3.5 h-3.5" />
            <span>Bảng Tuyến cáp & Đặt hàng ({report.totalCableReserveM} m)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('commissioning')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'commissioning'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Tiến độ B1–B14, Nghiệm thu & Vấn đề</span>
            <span className="px-1.5 py-0.2 rounded-full bg-black/20 font-mono text-[10px]">
              {stepsDone}/{electrical.steps.length}
            </span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'power' && (
            <>
              {/* 4 Engineering KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className={`rounded-xl border p-3 ${report.checks.singleUpsPass ? 'border-emerald-500/35 bg-emerald-500/8' : 'border-rose-500/50 bg-rose-500/12'}`}>
                  <div className="flex items-center justify-between text-[11px] text-ink-secondary">
                    <span>Tải 1 UPS (chế độ N)</span>
                    {report.checks.singleUpsPass ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-mono font-bold text-ink-primary">
                      {report.singleUpsLoadPercent}%
                    </span>
                    <span className="text-[11px] font-mono text-ink-muted">
                      (≤ {electrical.upsMaxLoadPercent}% • 2 UPS: {report.parallelUpsLoadPercent}%)
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-emerald-400 mt-0.5">
                    {report.totalUpsKw.toFixed(2)} kW / {report.totalUpsKva.toFixed(2)} kVA
                  </div>
                </div>

                <div className={`rounded-xl border p-3 ${report.checks.phaseBalancePass ? 'border-emerald-500/35 bg-emerald-500/8' : 'border-rose-500/50 bg-rose-500/12'}`}>
                  <div className="flex items-center justify-between text-[11px] text-ink-secondary">
                    <span>Pha lớn nhất sau UPS</span>
                    {report.checks.phaseBalancePass ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-mono font-bold text-ink-primary">
                      {report.maxPhaseUpsPercent}%
                    </span>
                    <span className="text-[11px] font-mono text-ink-muted">(Ngưỡng ≤ 85%)</span>
                  </div>
                  <div className="text-[11px] font-mono text-ink-secondary mt-0.5">
                    {report.phases.map((p) => `${p.phase}: ${p.upsSinglePhasePercent}%`).join(' • ')}
                  </div>
                </div>

                <div className={`rounded-xl border p-3 ${report.checks.mainBreakerPass ? 'border-emerald-500/35 bg-emerald-500/8' : 'border-rose-500/50 bg-rose-500/12'}`}>
                  <div className="flex items-center justify-between text-[11px] text-ink-secondary">
                    <span>Dòng thanh cái lưới vs QF0</span>
                    {report.checks.mainBreakerPass ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-mono font-bold text-ink-primary">
                      {report.maxMainsPhaseAmps.toFixed(1)} A
                    </span>
                    <span className="text-[11px] font-mono text-ink-muted">/ {electrical.mainBreakerAmps} A</span>
                  </div>
                  <div className="text-[11px] font-mono text-ink-secondary mt-0.5">
                    Tải lưới trực tiếp: {report.totalMainsOnlyKw.toFixed(2)} kW
                  </div>
                </div>

                <div className={`rounded-xl border p-3 ${report.checks.coolingN1Pass ? 'border-sky-500/35 bg-sky-500/8' : 'border-rose-500/50 bg-rose-500/12'}`}>
                  <div className="flex items-center justify-between text-[11px] text-ink-secondary">
                    <span>Cân bằng Nhiệt / Lạnh N+1</span>
                    <ThermometerSnowflake className="w-4 h-4 text-sky-400" />
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-mono font-bold text-ink-primary">
                      {report.coolingCapacityKw.toFixed(1)} kW
                    </span>
                    <span className="text-[11px] font-mono text-ink-muted">
                      ({electrical.coolingActiveCount}×{electrical.coolingUnitKw})
                    </span>
                  </div>
                  <div className={`text-[11px] font-mono mt-0.5 ${report.checks.coolingN1Pass ? 'text-sky-400' : 'text-rose-400'}`}>
                    Nhiệt IT + UPS ≈ {report.estimatedHeatLoadKw.toFixed(1)} kW ({report.checks.coolingN1Pass ? 'Đạt' : 'Thiếu lạnh'})
                  </div>
                </div>
              </div>

              {/* 3-Phase Load Balance Bars */}
              <div className="rounded-xl border border-surface-border bg-surface-elevated/50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink-primary">
                    Phân bổ cân pha L1 / L2 / L3 (Thanh cái sau UPS 1+1 — 1 UPS 20 kVA = 6.67 kVA/pha)
                  </span>
                  <span className="text-[11px] text-ink-muted">
                    Đổi pha trực tiếp ở bảng lộ dưới để tự động tối ưu cân pha
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {report.phases.map((p) => {
                    const barColor =
                      p.upsSinglePhasePercent > 85
                        ? 'bg-rose-500'
                        : p.upsSinglePhasePercent > 75
                          ? 'bg-amber-500'
                          : 'bg-emerald-500';
                    return (
                      <div key={p.phase} className="rounded-lg border border-surface-border bg-surface-panel p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-mono">
                          <span className="font-bold text-ink-primary">Pha {p.phase}</span>
                          <span className="font-bold text-ink-primary">
                            {p.upsKw.toFixed(2)} kW • {p.upsKva.toFixed(2)} kVA ({p.upsSinglePhasePercent}%)
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-surface-elevated overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${Math.min(100, p.upsSinglePhasePercent)}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-ink-muted">
                          <span>Lưới trực tiếp: {p.mainsOnlyKw.toFixed(2)} kW</span>
                          <span>Dòng lưới tổng: {p.totalBusAmps.toFixed(1)} A</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Filter & Add Circuit Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 flex-wrap">
                  {(['all', 'ups_load', 'mains', 'ups_feeder', 'grounding'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setBusFilter(g)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        busFilter === g
                          ? 'bg-brand-600 text-white border-brand-500'
                          : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
                      }`}
                    >
                      {g === 'all' ? `Tất cả lộ (${electrical.circuits.length})` : BUS_GROUP_LABELS[g].label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleAddCircuit}
                  className="h-7 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm lộ điện / cáp</span>
                </button>
              </div>

              {/* Editable Circuit Schedule Table */}
              <div className="rounded-xl border border-surface-border overflow-x-auto">
                <table className="w-full text-xs border-collapse min-w-[820px]">
                  <thead>
                    <tr className="bg-surface-elevated text-ink-secondary text-[11px] border-b border-surface-border">
                      <th className="py-2 px-2 text-left">Mã cáp</th>
                      <th className="py-2 px-2 text-left">CB</th>
                      <th className="py-2 px-2 text-left">Tuyến (Từ → Đến)</th>
                      <th className="py-2 px-2 text-left">Nhóm</th>
                      <th className="py-2 px-2 text-center">Pha</th>
                      <th className="py-2 px-2 text-right">Ptt (kW)</th>
                      <th className="py-2 px-2 text-left">Aptomat / Bảo vệ</th>
                      <th className="py-2 px-2 text-left">Quy cách cáp</th>
                      <th className="py-2 px-2 text-right">Dài (m)</th>
                      <th className="py-2 px-2 text-center">Xóa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border/70">
                    {filteredCircuits.map((c) => {
                      const grp = BUS_GROUP_LABELS[c.busGroup];
                      return (
                        <tr key={c.id} className="hover:bg-surface-elevated/40">
                          <td className="py-1.5 px-2 font-mono font-bold text-ink-primary whitespace-nowrap">
                            {c.cableCode}
                            {c.fireResistant && (
                              <span title="Cáp chống cháy — nhãn đỏ" className="ml-1 inline-flex align-middle text-rose-500">
                                <Flame className="w-3 h-3" />
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-amber-400 font-semibold whitespace-nowrap">
                            {c.breakerCode}
                          </td>
                          <td className="py-1.5 px-2">
                            <div className="font-semibold text-ink-primary leading-tight">{c.toLabel}</div>
                            <div className="text-[10px] text-ink-muted leading-tight">Từ: {c.fromLabel}</div>
                          </td>
                          <td className="py-1.5 px-2">
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${grp.badgeClass}`}>
                              {grp.label}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <select
                              value={c.phase}
                              onChange={(e) =>
                                updateElectricalCircuit(c.id, { phase: e.target.value as ElectricalPhase })
                              }
                              className="h-7 px-1.5 rounded border border-surface-border bg-surface-elevated font-mono text-[11px] font-bold text-ink-primary cursor-pointer"
                            >
                              <option value="L1">L1</option>
                              <option value="L2">L2</option>
                              <option value="L3">L3</option>
                              <option value="3P">3P</option>
                            </select>
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              value={c.powerKw}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v) && v >= 0) {
                                  updateElectricalCircuit(c.id, { powerKw: v });
                                }
                              }}
                              className="w-16 h-7 px-1.5 rounded border border-surface-border bg-surface-elevated font-mono text-right text-ink-primary"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-[11px] text-ink-secondary">{c.breakerSpec}</td>
                          <td className="py-1.5 px-2 font-mono text-[11px] text-ink-primary whitespace-nowrap">
                            {c.cableSpec}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <input
                              type="number"
                              step={1}
                              min={0}
                              value={c.lengthMeters}
                              onChange={(e) => {
                                const v = parseFloat(e.target.value);
                                if (Number.isFinite(v) && v >= 0) {
                                  updateElectricalCircuit(c.id, { lengthMeters: v });
                                }
                              }}
                              className="w-14 h-7 px-1.5 rounded border border-surface-border bg-surface-elevated font-mono text-right text-ink-primary"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => deleteElectricalCircuit(c.id)}
                              title="Xóa lộ này"
                              className="p-1 rounded hover:bg-rose-500/20 text-ink-muted hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'cables' && (
            <div className="space-y-4">
              {/* Panel & UPS Configuration Strip */}
              <div className="rounded-xl border border-surface-border bg-surface-elevated/50 p-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-muted">Mã tủ phân phối</label>
                  <input
                    type="text"
                    value={electrical.panelCode}
                    onChange={(e) => updateElectricalConfig({ panelCode: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono font-bold text-ink-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-muted">Kích thước vỏ tủ (mm)</label>
                  <input
                    type="text"
                    value={electrical.panelDimensionsMm}
                    onChange={(e) => updateElectricalConfig({ panelDimensionsMm: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-muted">Aptomat tổng QF0 (A)</label>
                  <input
                    type="number"
                    min={32}
                    max={400}
                    value={electrical.mainBreakerAmps}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v) && v >= 32) updateElectricalConfig({ mainBreakerAmps: v });
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono font-bold text-ink-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-ink-muted">Công suất 1 UPS (kVA)</label>
                  <input
                    type="number"
                    min={5}
                    max={200}
                    value={electrical.upsUnitKva}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v) && v >= 5) updateElectricalConfig({ upsUnitKva: v, upsUnitKw: v });
                    }}
                    className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono font-bold text-ink-primary"
                  />
                </div>
              </div>

              {/* Aggregated Cable Material Ordering Schedule */}
              <div className="rounded-xl border border-surface-border overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-surface-elevated text-ink-secondary text-[11px] border-b border-surface-border">
                      <th className="py-2.5 px-3 text-left">Quy cách chủng loại cáp</th>
                      <th className="py-2.5 px-3 text-center">Số tuyến</th>
                      <th className="py-2.5 px-3 text-right">Dài tính toán (m)</th>
                      <th className="py-2.5 px-3 text-right">Dự trù đặt hàng (m)</th>
                      <th className="py-2.5 px-3 text-left">Yêu cầu kỹ thuật</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border/70">
                    {report.cableAggregates.map((agg) => (
                      <tr key={agg.cableSpec} className="hover:bg-surface-elevated/40">
                        <td className="py-2 px-3 font-mono font-bold text-ink-primary">{agg.cableSpec}</td>
                        <td className="py-2 px-3 text-center font-mono text-ink-secondary">{agg.routeCount}</td>
                        <td className="py-2 px-3 text-right font-mono text-ink-secondary">
                          {agg.rawLengthM.toFixed(1)} m
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400">
                          {agg.reserveLengthM} m
                        </td>
                        <td className="py-2 px-3">
                          {agg.fireResistant ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-400 text-[10px] font-semibold">
                              <Flame className="w-3 h-3" />
                              Cáp chống cháy FR — Gắn nhãn đỏ riêng (Q4C)
                            </span>
                          ) : agg.cableSpec.includes('1x') && !agg.cableSpec.includes('1x35') ? (
                            <span className="text-[11px] text-sky-400">Dây tiếp địa vàng-xanh (≤ 4 Ω)</span>
                          ) : (
                            <span className="text-[11px] text-ink-muted">Bấm đầu cos & gắn nhãn 2 đầu tuyến</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-surface-elevated/80 font-bold border-t border-surface-border">
                      <td className="py-2.5 px-3 text-ink-primary">TỔNG KHỐI LƯỢNG CÁP</td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {report.cableAggregates.reduce((s, a) => s + a.routeCount, 0)} tuyến
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{report.totalCableRawM.toFixed(1)} m</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                        {report.totalCableReserveM} m
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-ink-muted font-normal">
                        Đã bao gồm +5% cáp lực & +10% cáp nhánh
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {tab === 'commissioning' && (
            <div className="space-y-5">
              {/* 14 Construction Steps (B1–B14) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-primary">
                    1. Trình tự thi công B1 – B14 ({stepsDone}/{electrical.steps.length} hoàn thành)
                  </h3>
                  <div className="w-36 h-2 rounded-full bg-surface-elevated overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.round((stepsDone / Math.max(1, electrical.steps.length)) * 100)}%` }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {electrical.steps.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        updateConstructionStep(st.id, { status: STEP_STATUS_CYCLE[st.status] })
                      }
                      className={`p-2.5 rounded-xl border text-left flex items-start gap-2.5 cursor-pointer transition-colors ${
                        st.status === 'done'
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : st.status === 'in_progress'
                            ? 'border-amber-500/45 bg-amber-500/10'
                            : 'border-surface-border bg-surface-elevated/50 hover:border-brand-500/50'
                      }`}
                    >
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                          st.status === 'done'
                            ? 'bg-emerald-600 text-white'
                            : st.status === 'in_progress'
                              ? 'bg-amber-500 text-white'
                              : 'bg-surface-panel text-ink-secondary border border-surface-border'
                        }`}
                      >
                        {st.code}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-ink-primary leading-snug">{st.title}</div>
                        <div className="text-[10px] text-ink-muted mt-0.5 leading-snug">
                          Điểm dừng: {st.holdPoint} •{' '}
                          <span className="font-semibold">
                            {st.status === 'done'
                              ? 'Hoàn thành ✓'
                              : st.status === 'in_progress'
                                ? 'Đang thi công'
                                : 'Chưa làm'}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 16 Commissioning Checks (Table 8) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-primary">
                    2. Bảng Kiểm tra & Nghiệm thu — Bảng 8 ({checksPass} Đạt • {checksFail} Chưa đạt)
                  </h3>
                  <span className="text-[11px] text-ink-muted">
                    Nhập trị số đo thực tế và bấm trạng thái để duyệt nghiệm thu
                  </span>
                </div>
                <div className="rounded-xl border border-surface-border overflow-x-auto">
                  <table className="w-full text-xs border-collapse min-w-[680px]">
                    <thead>
                      <tr className="bg-surface-elevated text-ink-secondary text-[11px] border-b border-surface-border">
                        <th className="py-2 px-2 text-center w-9">#</th>
                        <th className="py-2 px-2 text-left">Hạng mục kiểm tra</th>
                        <th className="py-2 px-2 text-left">Tiêu chuẩn đạt</th>
                        <th className="py-2 px-2 text-left w-40">Giá trị đo thực tế</th>
                        <th className="py-2 px-2 text-center w-28">Kết luận</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border/70">
                      {electrical.checks.map((chk) => (
                        <tr key={chk.id} className="hover:bg-surface-elevated/40">
                          <td className="py-1.5 px-2 text-center font-mono text-ink-muted">{chk.index}</td>
                          <td className="py-1.5 px-2">
                            <div className="font-medium text-ink-primary">{chk.item}</div>
                            <div className="text-[10px] text-ink-muted">{chk.method}</div>
                          </td>
                          <td className="py-1.5 px-2 text-[11px] text-ink-secondary">{chk.criteria}</td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              placeholder="VD: 1.8 Ω, 220V..."
                              value={chk.measuredValue ?? ''}
                              onChange={(e) =>
                                updateCommissioningCheck(chk.id, { measuredValue: e.target.value })
                              }
                              className="w-full h-7 px-2 rounded border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                updateCommissioningCheck(chk.id, {
                                  result: CHECK_RESULT_CYCLE[chk.result],
                                })
                              }
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                                chk.result === 'pass'
                                  ? 'bg-emerald-600 text-white'
                                  : chk.result === 'fail'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-surface-elevated border border-surface-border text-ink-secondary'
                              }`}
                            >
                              {chk.result === 'pass'
                                ? 'Đạt ✓'
                                : chk.result === 'fail'
                                  ? 'Chưa đạt !'
                                  : 'Chờ đo'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 9+ Open Issues / Clarifications (Section 10) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-primary flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                    <span>3. Vấn đề tồn đọng cần làm rõ trước thi công — Mục 10 ({issuesOpen} đang mở)</span>
                  </h3>
                </div>

                <div className="space-y-1.5">
                  {electrical.issues.map((iss: ProjectIssueItem) => (
                    <div
                      key={iss.id}
                      className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                        iss.status === 'resolved'
                          ? 'border-emerald-500/30 bg-emerald-500/8 opacity-80'
                          : 'border-amber-500/35 bg-amber-500/8'
                      }`}
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <span className="font-mono text-[11px] font-bold text-amber-400 shrink-0">
                          #{iss.index}
                        </span>
                        <div className="min-w-0">
                          <div className={`text-xs font-semibold ${iss.status === 'resolved' ? 'line-through text-ink-muted' : 'text-ink-primary'}`}>
                            {iss.title}
                          </div>
                          <div className="text-[10px] text-ink-muted">
                            Đề xuất: {iss.proposal} • Đầu mối: {iss.owner}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateProjectIssue(iss.id, {
                              status: iss.status === 'open' ? 'resolved' : 'open',
                            })
                          }
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                            iss.status === 'resolved'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500 hover:text-white'
                          }`}
                        >
                          {iss.status === 'resolved' ? 'Đã chốt ✓' : 'Đánh dấu đã chốt'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteProjectIssue(iss.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 text-ink-muted hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add new site issue */}
                <form onSubmit={handleAddIssue} className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newIssueTitle}
                    onChange={(e) => setNewIssueTitle(e.target.value)}
                    placeholder="Thêm vấn đề hiện trường cần chốt với CĐT / Tư vấn..."
                    className="flex-1 min-w-[220px] h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  />
                  <input
                    type="text"
                    value={newIssueOwner}
                    onChange={(e) => setNewIssueOwner(e.target.value)}
                    placeholder="Đầu mối"
                    className="w-40 h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                  />
                  <button
                    type="submit"
                    className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm mục</span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
