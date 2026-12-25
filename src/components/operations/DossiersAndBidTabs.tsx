import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AcceptanceDocPhase,
  AcceptanceDocumentRecord,
  EnterpriseOperationsData,
  KuboProject,
  TechnicalSpecComplianceRecord,
} from '../../core/schema/kuboSchema';
import {
  ACCEPTANCE_PHASE_LABELS,
  ACCEPTANCE_STATUS_LABELS,
  buildAnatInspectionHtml,
  buildCompanyDossierHtml,
  buildTechnicalBidHtml,
  createDefaultAcceptanceDocs,
  downloadWordDocument,
  exportAcceptanceRegistryXlsx,
  printDocumentHtml,
} from '../../core/operations/dossierGeneratorEngine';
import {
  createDefaultTechnicalSpecs,
  exportTechnicalSpecsXlsx,
} from '../../core/operations/fieldOperationsEngine';

interface TabSharedProps {
  project: KuboProject;
  enterprise: EnterpriseOperationsData;
  onUpdateEnterprise: (updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData) => void;
  showToast: (msg: string) => void;
}

export const DossiersAndHandoverTab: React.FC<TabSharedProps> = ({
  project,
  enterprise,
  onUpdateEnterprise,
  showToast,
}) => {
  const docs = useMemo(
    () =>
      enterprise.acceptanceDocs && enterprise.acceptanceDocs.length > 0
        ? enterprise.acceptanceDocs
        : createDefaultAcceptanceDocs(enterprise),
    [enterprise]
  );

  const [phaseFilter, setPhaseFilter] = useState<'all' | AcceptanceDocPhase>('all');
  const [search, setSearch] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState<string>('all');

  const persistDocs = (nextDocs: AcceptanceDocumentRecord[]) => {
    onUpdateEnterprise((prev) => ({ ...prev, acceptanceDocs: nextDocs }));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      if (phaseFilter !== 'all' && d.phase !== phaseFilter) return false;
      if (!q) return true;
      return (
        d.code.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.docNumber.toLowerCase().includes(q)
      );
    });
  }, [docs, phaseFilter, search]);

  const counts = useMemo(() => {
    let signed = 0;
    let handed = 0;
    let drafted = 0;
    for (const d of docs) {
      if (d.status === 'signed') signed++;
      else if (d.status === 'handed_over') handed++;
      else if (d.status === 'drafted') drafted++;
    }
    return { total: docs.length, signed, handed, drafted };
  }, [docs]);

  const handleUpdateDoc = (id: string, patch: Partial<AcceptanceDocumentRecord>) => {
    persistDocs(docs.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const handleExportWord = (doc: AcceptanceDocumentRecord) => {
    const person =
      selectedPersonId !== 'all'
        ? (enterprise.personnel ?? []).find((p) => p.id === selectedPersonId)
        : undefined;
    const html = buildCompanyDossierHtml(doc, project, enterprise, { selectedPerson: person });
    downloadWordDocument(html, `${doc.code}_${doc.templateKey}_${enterprise.siteUnitCode || 'Kubo'}`);
    if (doc.status === 'pending') {
      handleUpdateDoc(doc.id, { status: 'drafted' });
    }
    showToast(`Đã tải file Word (.doc): ${doc.code} — ${doc.title}`);
  };

  const handlePrintPdf = (doc: AcceptanceDocumentRecord) => {
    const person =
      selectedPersonId !== 'all'
        ? (enterprise.personnel ?? []).find((p) => p.id === selectedPersonId)
        : undefined;
    const html = buildCompanyDossierHtml(doc, project, enterprise, { selectedPerson: person });
    if (!printDocumentHtml(html)) {
      showToast('Trình duyệt đang chặn cửa sổ bật lên — vui lòng cho phép Pop-up để In / Lưu PDF.');
      return;
    }
    if (doc.status === 'pending') {
      handleUpdateDoc(doc.id, { status: 'drafted' });
    }
  };

  const handleExportHandoverBundle = () => {
    const bundleCodes = new Set(['40', '41', '42', '43', '44', '35', '36', '38']);
    const bundleDocs = docs.filter((d) => bundleCodes.has(d.code));
    if (bundleDocs.length === 0) return;
    const combinedBody = bundleDocs
      .map((d, idx) => {
        const full = buildCompanyDossierHtml(d, project, enterprise);
        const bodyMatch = full.match(/<body[^>]*>([\s\S]*)<\/body>/i);
        return `<div class="${idx > 0 ? 'page-break' : ''}">${bodyMatch ? bodyMatch[1] : full}</div>`;
      })
      .join('');
    const first = buildCompanyDossierHtml(bundleDocs[0], project, enterprise);
    const merged = first.replace(/<body[^>]*>[\s\S]*<\/body>/i, `<body>${combinedBody}</body>`);
    downloadWordDocument(merged, `Bo_8_Ho_So_Ban_Giao_${enterprise.siteUnitCode || 'Kubo'}`);
    showToast(`Đã xuất trọn bộ ${bundleDocs.length} hồ sơ bàn giao & đào tạo vào 1 file Word (.doc)!`);
  };

  return (
    <div className="space-y-4">
      {/* Stakeholder Header Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 p-3 rounded-xl border border-surface-border bg-surface-elevated/40">
        <div>
          <label className="block text-[10.5px] font-semibold text-ink-muted mb-1">Chủ đầu tư / Ban QLDA</label>
          <input
            value={enterprise.investorName ?? ''}
            onChange={(e) => onUpdateEnterprise((p) => ({ ...p, investorName: e.target.value }))}
            placeholder="VD: Cục Quân khí / Ban QLDA..."
            className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
          />
        </div>
        <div>
          <label className="block text-[10.5px] font-semibold text-ink-muted mb-1">Tên gói thầu</label>
          <input
            value={enterprise.packageName ?? ''}
            onChange={(e) => onUpdateEnterprise((p) => ({ ...p, packageName: e.target.value }))}
            placeholder="VD: Gói thầu số 25 — Triển khai hệ thống..."
            className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
          />
        </div>
        <div>
          <label className="block text-[10.5px] font-semibold text-ink-muted mb-1">Tư vấn giám sát (TVGS)</label>
          <input
            value={enterprise.supervisorOrgName ?? ''}
            onChange={(e) => onUpdateEnterprise((p) => ({ ...p, supervisorOrgName: e.target.value }))}
            placeholder="Trưởng đoàn TVGS..."
            className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
          />
        </div>
        <div>
          <label className="block text-[10.5px] font-semibold text-ink-muted mb-1">Tư vấn thiết kế (TVTK)</label>
          <input
            value={enterprise.designOrgName ?? ''}
            onChange={(e) => onUpdateEnterprise((p) => ({ ...p, designOrgName: e.target.value }))}
            placeholder="Đơn vị TVTK..."
            className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
          />
        </div>
      </div>

      {/* KPI & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-surface-elevated border border-surface-border font-semibold">
            Tổng: {counts.total} mẫu
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-400 font-semibold">
            Dự thảo: {counts.drafted}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-semibold">
            Đã ký: {counts.signed}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-violet-500/15 text-violet-400 font-semibold">
            Bàn giao: {counts.handed}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportHandoverBundle}
            className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Xuất Bộ 8 Hồ sơ Bàn giao (.doc)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportAcceptanceRegistryXlsx(docs, enterprise);
              showToast('Đã xuất Excel 00. Danh mục hồ sơ ký & bàn giao (.xlsx)');
            }}
            className="h-8 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Xuất Excel Danh mục (00)</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mẫu hồ sơ (VD: khởi công, NTCV, chìa khóa, barie, cam kết, giới thiệu)..."
            className="w-full h-8 pl-8 pr-3 rounded-lg border border-surface-border bg-surface-elevated/60 text-xs text-ink-primary focus:outline-none focus:border-brand-500"
          />
        </div>
        <select
          value={phaseFilter}
          onChange={(e) => setPhaseFilter(e.target.value as 'all' | AcceptanceDocPhase)}
          className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
        >
          <option value="all">Tất cả 7 nhóm hồ sơ ({docs.length})</option>
          {(Object.keys(ACCEPTANCE_PHASE_LABELS) as AcceptanceDocPhase[]).map((ph) => (
            <option key={ph} value={ph}>
              {ACCEPTANCE_PHASE_LABELS[ph]}
            </option>
          ))}
        </select>
        {(enterprise.personnel?.length ?? 0) > 0 && (
          <select
            value={selectedPersonId}
            onChange={(e) => setSelectedPersonId(e.target.value)}
            title="Chọn nhân sự khi xuất Bản cam kết cá nhân / Giấy giới thiệu"
            className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
          >
            <option value="all">Nhân sự: Toàn bộ đoàn ({enterprise.personnel.length})</option>
            {enterprise.personnel.map((p) => (
              <option key={p.id} value={p.id}>
                Riêng: {p.fullName}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Document Registry Table */}
      <div className="rounded-xl border border-surface-border overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-surface-elevated/80 border-b border-surface-border text-[11px] text-ink-muted">
              <th className="py-2 px-2.5 w-14">Mã</th>
              <th className="py-2 px-2.5">Tên hồ sơ / Biên bản / Hướng dẫn</th>
              <th className="py-2 px-2.5 w-32">Số văn bản</th>
              <th className="py-2 px-2.5 w-28">Ngày ký</th>
              <th className="py-2 px-2.5 w-28">Trạng thái</th>
              <th className="py-2 px-2.5 w-36 text-right">Xuất tự động</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border/60">
            {filtered.map((doc) => (
              <tr key={doc.id} className="hover:bg-surface-elevated/40 transition-colors">
                <td className="py-2 px-2.5 font-mono font-bold text-brand-400">{doc.code}</td>
                <td className="py-2 px-2.5">
                  <div className="font-semibold text-ink-primary">{doc.title}</div>
                  <div className="text-[10.5px] text-ink-muted">
                    {ACCEPTANCE_PHASE_LABELS[doc.phase]} · {doc.copiesCount} bản
                  </div>
                </td>
                <td className="py-2 px-2.5">
                  <input
                    value={doc.docNumber}
                    onChange={(e) => handleUpdateDoc(doc.id, { docNumber: e.target.value })}
                    className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                  />
                </td>
                <td className="py-2 px-2.5">
                  <input
                    type="date"
                    value={doc.signDate}
                    onChange={(e) => handleUpdateDoc(doc.id, { signDate: e.target.value })}
                    className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                  />
                </td>
                <td className="py-2 px-2.5">
                  <select
                    value={doc.status}
                    onChange={(e) =>
                      handleUpdateDoc(doc.id, {
                        status: e.target.value as AcceptanceDocumentRecord['status'],
                      })
                    }
                    className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                  >
                    {(Object.keys(ACCEPTANCE_STATUS_LABELS) as AcceptanceDocumentRecord['status'][]).map(
                      (st) => (
                        <option key={st} value={st}>
                          {ACCEPTANCE_STATUS_LABELS[st]}
                        </option>
                      )
                    )}
                  </select>
                </td>
                <td className="py-2 px-2.5">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => handleExportWord(doc)}
                      title="Tải file Word (.doc) điền sẵn thông tin dự án"
                      className="h-7 px-2 rounded-md bg-brand-600/15 hover:bg-brand-600 text-brand-400 hover:text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      <span>.doc</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintPdf(doc)}
                      title="Xem trước & In / Lưu PDF"
                      className="h-7 px-2 rounded-md border border-surface-border hover:bg-surface-elevated text-ink-secondary hover:text-ink-primary text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Printer className="w-3 h-3" />
                      <span>In</span>
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AnatAndTechnicalBidTab: React.FC<TabSharedProps> = ({
  project,
  enterprise,
  onUpdateEnterprise,
  showToast,
}) => {
  const specs = useMemo(
    () =>
      enterprise.technicalSpecs && enterprise.technicalSpecs.length > 0
        ? enterprise.technicalSpecs
        : createDefaultTechnicalSpecs(),
    [enterprise.technicalSpecs]
  );
  const [selectedInspId, setSelectedInspId] = useState<string>(
    enterprise.inspectionItems?.[0]?.id ?? ''
  );

  const persistSpecs = (next: TechnicalSpecComplianceRecord[]) => {
    onUpdateEnterprise((prev) => ({ ...prev, technicalSpecs: next }));
  };

  const addSpecRow = () => {
    const nextItem: TechnicalSpecComplianceRecord = {
      id: `spec-${Date.now().toString(36)}`,
      itemCode: `${specs.length + 1}.1`,
      equipmentName: 'Thiết bị mới',
      requiredSpec: 'Thông số yêu cầu theo HSMT',
      offeredModel: 'Model chào thầu',
      offeredSpec: 'Đáp ứng / vượt yêu cầu kỹ thuật',
      manufacturerOrigin: 'Hãng / Xuất xứ',
      catalogRef: 'Catalog đính kèm',
      warrantyMonths: 24,
      compliance: 'pass',
    };
    persistSpecs([...specs, nextItem]);
  };

  const exportAnat = (
    mode: 'toc' | 'test_sheet' | 'serial_list' | 'explanation_comments',
    asPrint = false
  ) => {
    const selected = (enterprise.inspectionItems ?? []).find((x) => x.id === selectedInspId);
    const html = buildAnatInspectionHtml(mode, project, enterprise, selected);
    if (asPrint) {
      printDocumentHtml(html);
    } else {
      downloadWordDocument(html, `ANAT_${mode}_${enterprise.siteUnitCode || 'Kubo'}`);
      showToast(`Đã tải hồ sơ Giám định ANAT (${mode}) dạng Word (.doc)`);
    }
  };

  const exportBid = (
    mode: 'tc13_1_supply' | 'tc13_2_specs' | 'tc13_3_method' | 'tc13_4_staff' | 'tc13_8_warranty'
  ) => {
    const nextEnt: EnterpriseOperationsData = { ...enterprise, technicalSpecs: specs };
    const html = buildTechnicalBidHtml(mode, project, nextEnt);
    downloadWordDocument(html, `${mode.toUpperCase()}_${enterprise.siteUnitCode || 'Kubo'}`);
    showToast(`Đã tải hồ sơ kỹ thuật ${mode.toUpperCase()} (.doc)`);
  };

  return (
    <div className="space-y-5">
      {/* Section 1: ANAT BTL86 Export Suite */}
      <div className="p-4 rounded-xl border border-surface-border bg-surface-elevated/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4.5 h-4.5 text-emerald-400" />
            <div>
              <h3 className="text-xs font-bold text-ink-primary">
                Bộ Hồ sơ Kiểm định & Giám định ANAT (Chuẩn BTL86 / BCHH)
              </h3>
              <p className="text-[11px] text-ink-muted">
                Tự động lấy dữ liệu từ danh mục CO/CQ, thiết bị con và danh sách tồn đọng / Comment
              </p>
            </div>
          </div>
          {(enterprise.inspectionItems?.length ?? 0) > 0 && (
            <select
              value={selectedInspId}
              onChange={(e) => setSelectedInspId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs"
            >
              {enterprise.inspectionItems.map((it) => (
                <option key={it.id} value={it.id}>
                  Mục {it.contractItem}: {it.equipmentName}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            {
              mode: 'toc' as const,
              title: 'Mục lục Hồ sơ ANAT',
              desc: 'Ghi chú rõ Catalog in 2 mặt & CO/CQ in 1 mặt',
            },
            {
              mode: 'test_sheet' as const,
              title: 'Phiếu Kiểm tra Giám định',
              desc: 'Đầy đủ linh kiện con, số CO/CQ & kết quả kiểm tra',
            },
            {
              mode: 'serial_list' as const,
              title: 'DS Số Serial đính kèm',
              desc: 'Xuất bảng chi tiết Serial cảm biến & tủ điều khiển',
            },
            {
              mode: 'explanation_comments' as const,
              title: 'Giải trình & Comment BTL86',
              desc: 'Bảng rà soát tồn đọng & phương án khắc phục',
            },
          ].map((card) => (
            <div
              key={card.mode}
              className="p-3 rounded-xl border border-surface-border bg-surface-panel flex flex-col justify-between gap-2.5"
            >
              <div>
                <div className="text-xs font-bold text-ink-primary">{card.title}</div>
                <div className="text-[11px] text-ink-muted mt-0.5">{card.desc}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => exportAnat(card.mode, false)}
                  className="flex-1 h-7 rounded-md bg-brand-600/15 hover:bg-brand-600 text-brand-400 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportAnat(card.mode, true)}
                  className="h-7 px-2.5 rounded-md border border-surface-border hover:bg-surface-elevated text-ink-secondary text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3 h-3" />
                  <span>In</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Section 2: TC_13 Technical Bid Dossier */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="w-4.5 h-4.5 text-sky-400" />
            <div>
              <h3 className="text-xs font-bold text-ink-primary">
                Hồ sơ Kỹ thuật, Biện pháp Thi công & Bảo hành (Chuẩn TC_13)
              </h3>
              <p className="text-[11px] text-ink-muted">
                Quản lý bảng đáp ứng thông số kỹ thuật (HSMT vs Chào thầu) và xuất trọn bộ TC_13-1..TC_13-8
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => exportBid('tc13_1_supply')}
              className="h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500/50 text-[11px] font-semibold cursor-pointer"
            >
              TC_13-1 Tiến độ
            </button>
            <button
              type="button"
              onClick={() => exportBid('tc13_2_specs')}
              className="h-7 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-semibold cursor-pointer"
            >
              TC_13-2 Đáp ứng KT (.doc)
            </button>
            <button
              type="button"
              onClick={() => exportBid('tc13_3_method')}
              className="h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500/50 text-[11px] font-semibold cursor-pointer"
            >
              TC_13-3 BPTC
            </button>
            <button
              type="button"
              onClick={() => exportBid('tc13_4_staff')}
              className="h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500/50 text-[11px] font-semibold cursor-pointer"
            >
              TC_13-4 Nhân sự
            </button>
            <button
              type="button"
              onClick={() => exportBid('tc13_8_warranty')}
              className="h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500/50 text-[11px] font-semibold cursor-pointer"
            >
              TC_13-8 Bảo hành
            </button>
          </div>
        </div>

        {/* Spec Compliance Matrix Table */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-ink-muted">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              Đáp ứng: <b className="text-ink-primary">{specs.filter((s) => s.compliance === 'pass' || s.compliance === 'equivalent').length}/{specs.length}</b> hạng mục
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={addSpecRow}
              className="h-7 px-2.5 rounded-lg border border-brand-500/40 bg-brand-500/10 hover:bg-brand-600 text-brand-400 hover:text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm thiết bị</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportTechnicalSpecsXlsx(specs, enterprise.siteUnitCode);
                showToast('Đã xuất Excel Bảng đáp ứng thông số kỹ thuật TC_13-2 (.xlsx)');
              }}
              className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-surface-elevated/80 border-b border-surface-border text-[11px] text-ink-muted">
                <th className="py-2 px-2 w-16">Mục</th>
                <th className="py-2 px-2">Thiết bị & Model chào thầu</th>
                <th className="py-2 px-2">Yêu cầu HSMT</th>
                <th className="py-2 px-2">Thông số chào thầu</th>
                <th className="py-2 px-2 w-32">Hãng / Xuất xứ</th>
                <th className="py-2 px-2 w-20">BH (th)</th>
                <th className="py-2 px-2 w-28">Đánh giá</th>
                <th className="py-2 px-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border/60">
              {specs.map((row) => (
                <tr key={row.id} className="hover:bg-surface-elevated/35">
                  <td className="p-1.5">
                    <input
                      value={row.itemCode}
                      onChange={(e) =>
                        persistSpecs(specs.map((s) => (s.id === row.id ? { ...s, itemCode: e.target.value } : s)))
                      }
                      className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5 space-y-1">
                    <input
                      value={row.equipmentName}
                      onChange={(e) =>
                        persistSpecs(specs.map((s) => (s.id === row.id ? { ...s, equipmentName: e.target.value } : s)))
                      }
                      className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-semibold text-[11px]"
                    />
                    <input
                      value={row.offeredModel}
                      onChange={(e) =>
                        persistSpecs(specs.map((s) => (s.id === row.id ? { ...s, offeredModel: e.target.value } : s)))
                      }
                      placeholder="Model..."
                      className="w-full h-6 px-1.5 rounded border border-surface-border/70 bg-surface-panel/70 text-[10.5px] text-brand-400"
                    />
                  </td>
                  <td className="p-1.5">
                    <textarea
                      rows={2}
                      value={row.requiredSpec}
                      onChange={(e) =>
                        persistSpecs(specs.map((s) => (s.id === row.id ? { ...s, requiredSpec: e.target.value } : s)))
                      }
                      className="w-full p-1.5 rounded border border-surface-border bg-surface-panel text-[11px] resize-none"
                    />
                  </td>
                  <td className="p-1.5">
                    <textarea
                      rows={2}
                      value={row.offeredSpec}
                      onChange={(e) =>
                        persistSpecs(specs.map((s) => (s.id === row.id ? { ...s, offeredSpec: e.target.value } : s)))
                      }
                      className="w-full p-1.5 rounded border border-surface-border bg-surface-panel text-[11px] resize-none"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      value={row.manufacturerOrigin}
                      onChange={(e) =>
                        persistSpecs(
                          specs.map((s) => (s.id === row.id ? { ...s, manufacturerOrigin: e.target.value } : s))
                        )
                      }
                      className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      min={6}
                      max={60}
                      value={row.warrantyMonths}
                      onChange={(e) =>
                        persistSpecs(
                          specs.map((s) =>
                            s.id === row.id ? { ...s, warrantyMonths: Math.max(1, Number(e.target.value) || 12) } : s
                          )
                        )
                      }
                      className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-center text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <select
                      value={row.compliance}
                      onChange={(e) =>
                        persistSpecs(
                          specs.map((s) =>
                            s.id === row.id
                              ? { ...s, compliance: e.target.value as TechnicalSpecComplianceRecord['compliance'] }
                              : s
                          )
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                    >
                      <option value="pass">Đáp ứng</option>
                      <option value="equivalent">Tương đương</option>
                      <option value="pending">Đang rà soát</option>
                      <option value="deviation">Sai khác</option>
                    </select>
                  </td>
                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => persistSpecs(specs.filter((s) => s.id !== row.id))}
                      className="p-1 rounded text-ink-muted hover:text-rose-400 cursor-pointer"
                      title="Xóa dòng"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
