import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, Plus, Printer, Trash2 } from 'lucide-react';
import type {
  EnterpriseOperationsData,
  FiberSegmentRecord,
  KuboProject,
  OdfLabelRecord,
} from '../../core/schema/kuboSchema';
import {
  buildOdfLabelsPrintHtml,
  computeFiberSegmentSummary,
  exportFiberSegmentsToXlsx,
  exportInspectionToXlsx,
  exportOdfLabelsToXlsx,
  extractLastIpOctet,
  findDuplicateOdfPorts,
  formatOdfLabel,
} from '../../core/enterprise/enterpriseEngine';
import { downloadBinaryFile, openPrintableHtml } from './downloadUtils';

interface TabCommonProps {
  project: KuboProject;
  enterprise: EnterpriseOperationsData;
  onUpdateEnterprise: (updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData) => void;
}

export const FiberAndOdfTab: React.FC<TabCommonProps> = ({
  project,
  enterprise,
  onUpdateEnterprise,
}) => {
  const fiberStats = useMemo(
    () => computeFiberSegmentSummary(enterprise.fiberSegments),
    [enterprise.fiberSegments]
  );
  const dupPorts = useMemo(
    () => findDuplicateOdfPorts(enterprise.odfLabels),
    [enterprise.odfLabels]
  );

  return (
    <div className="space-y-5">
      {/* Section 1: Fiber Optic Segments */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-ink-primary">
              Bảng chi tiết Đoạn Cáp Quang (Tính toán mặt bằng vs Cáp về vs Thừa/Thiếu)
            </h4>
            <div className="text-[11px] text-ink-muted mt-0.5 flex flex-wrap gap-3">
              <span>
                Mặt bằng: <strong className="text-ink-primary">{fiberStats.totalDesignMeters} m</strong>
              </span>
              <span>
                Cáp về: <strong className="text-sky-400">{fiberStats.totalDeliveredMeters} m</strong>
              </span>
              <span>
                Chênh lệch:{' '}
                <strong
                  className={fiberStats.totalSurplusMeters >= 0 ? 'text-emerald-400' : 'text-rose-400'}
                >
                  {fiberStats.totalSurplusMeters >= 0 ? '+' : ''}
                  {fiberStats.totalSurplusMeters} m
                </strong>
              </span>
              {fiberStats.highCoreUsageCount > 0 && (
                <span className="text-amber-400 font-semibold">
                  ⚠ {fiberStats.highCoreUsageCount} đoạn sử dụng ≥85% số sợi
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateEnterprise((prev) => ({
                  ...prev,
                  fiberSegments: [
                    ...prev.fiberSegments,
                    {
                      id: `fib-${Date.now()}`,
                      siteLabel: prev.siteUnitCode,
                      segmentName: `Đoạn mới #${prev.fiberSegments.length + 1}`,
                      fiberType: '24FO',
                      designMeters: 500,
                      deliveredMeters: 600,
                      usedCores: 8,
                      totalCores: 24,
                    },
                  ],
                }))
              }
              className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm đoạn cáp
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBinaryFile(
                  exportFiberSegmentsToXlsx(enterprise),
                  `${enterprise.siteUnitCode || 'kubo'}-ChiTietTuyenCapQuang.xlsx`
                )
              }
              className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Xuất Excel Cáp quang
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted">
              <tr>
                <th className="px-2 py-1.5">Tuyến / Đoạn</th>
                <th className="px-2 py-1.5">Loại</th>
                <th className="px-2 py-1.5">Mặt bằng (m)</th>
                <th className="px-2 py-1.5">Cáp về (m)</th>
                <th className="px-2 py-1.5">Thừa/Thiếu</th>
                <th className="px-2 py-1.5">Sợi dùng / Tổng</th>
                <th className="px-2 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {enterprise.fiberSegments.map((seg) => {
                const diff = seg.deliveredMeters - seg.designMeters;
                const highCore = seg.totalCores > 0 && seg.usedCores / seg.totalCores >= 0.85;
                return (
                  <tr key={seg.id}>
                    <td className="px-2 py-1">
                      <input
                        value={seg.segmentName}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            fiberSegments: prev.fiberSegments.map((s) =>
                              s.id === seg.id ? { ...s, segmentName: e.target.value } : s
                            ),
                          }))
                        }
                        className="w-40 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <select
                        value={seg.fiberType}
                        onChange={(e) => {
                          const ft = e.target.value as FiberSegmentRecord['fiberType'];
                          const cores = Number(ft.replace('FO', '')) || 24;
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            fiberSegments: prev.fiberSegments.map((s) =>
                              s.id === seg.id ? { ...s, fiberType: ft, totalCores: cores } : s
                            ),
                          }));
                        }}
                        className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      >
                        {(['96FO', '48FO', '24FO', '12FO', '8FO', '4FO'] as const).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        value={seg.designMeters}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            fiberSegments: prev.fiberSegments.map((s) =>
                              s.id === seg.id ? { ...s, designMeters: Number(e.target.value) || 0 } : s
                            ),
                          }))
                        }
                        className="w-24 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        value={seg.deliveredMeters}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            fiberSegments: prev.fiberSegments.map((s) =>
                              s.id === seg.id
                                ? { ...s, deliveredMeters: Number(e.target.value) || 0 }
                                : s
                            ),
                          }))
                        }
                        className="w-24 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td
                      className={`px-2 py-1 font-mono font-bold ${
                        diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {diff >= 0 ? `+${diff}` : diff} m
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={seg.usedCores}
                          onChange={(e) =>
                            onUpdateEnterprise((prev) => ({
                              ...prev,
                              fiberSegments: prev.fiberSegments.map((s) =>
                                s.id === seg.id ? { ...s, usedCores: Number(e.target.value) || 0 } : s
                              ),
                            }))
                          }
                          className={`w-14 h-7 px-1 rounded border bg-surface-panel font-mono text-xs ${
                            highCore ? 'border-amber-500 text-amber-300' : 'border-surface-border'
                          }`}
                        />
                        <span className="text-ink-muted">/ {seg.totalCores}</span>
                      </div>
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            fiberSegments: prev.fiberSegments.filter((s) => s.id !== seg.id),
                          }))
                        }
                        className="h-7 w-7 rounded flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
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
      </div>

      {/* Section 2: ODF Port Mapping & Auto Label Printer */}
      <div className="space-y-2 pt-3 border-t border-surface-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-ink-primary">
              Đấu nối ODF & Tự động sinh Tem nhãn ({enterprise.odfLabels.length} nhãn)
            </h4>
            {dupPorts.size > 0 && (
              <p className="text-[11px] text-rose-400 flex items-center gap-1 mt-0.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Phát hiện trùng ODF/Port — kiểm tra các dòng được tô đỏ!
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateEnterprise((prev) => {
                  const nextPort =
                    prev.odfLabels.reduce((m, r) => Math.max(m, r.portNumber), 0) + 1;
                  const pole = String(prev.odfLabels.length + 1);
                  const octet = String(10 + prev.odfLabels.length + 1);
                  const row: OdfLabelRecord = {
                    id: `odf-${Date.now()}`,
                    poleCode: pole,
                    cameraRole: 'TT',
                    ipLastOctet: octet,
                    fullIp: `192.168.22.${octet}`,
                    odfNumber: 1,
                    portNumber: nextPort,
                    cameraName: `${prev.siteUnitCode}-TT-${pole.padStart(2, '0')}`,
                    cameraTypeLabel: 'PTZ',
                    label: formatOdfLabel(pole, 'TT', octet, 1, nextPort),
                  };
                  return { ...prev, odfLabels: [...prev.odfLabels, row] };
                })
              }
              className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm nhãn ODF
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBinaryFile(
                  exportOdfLabelsToXlsx(enterprise),
                  `${enterprise.siteUnitCode || 'kubo'}_nhan_ODF.xlsx`
                )
              }
              className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Xuất Excel Nhãn ODF
            </button>
            <button
              type="button"
              onClick={() => openPrintableHtml(buildOdfLabelsPrintHtml(project, enterprise))}
              className="h-7 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> In Tem dán (PDF)
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted sticky top-0">
              <tr>
                <th className="px-2 py-1.5">Nhãn tự sinh</th>
                <th className="px-2 py-1.5">Cột</th>
                <th className="px-2 py-1.5">Loại</th>
                <th className="px-2 py-1.5">IP đầy đủ</th>
                <th className="px-2 py-1.5">ODF</th>
                <th className="px-2 py-1.5">Port</th>
                <th className="px-2 py-1.5">Tên thiết bị</th>
                <th className="px-2 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {enterprise.odfLabels.map((r) => {
                const isDup = dupPorts.has(`${r.odfNumber}:${r.portNumber}`);
                const updateRow = (patch: Partial<OdfLabelRecord>) => {
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    odfLabels: prev.odfLabels.map((item) => {
                      if (item.id !== r.id) return item;
                      const merged = { ...item, ...patch };
                      const oct = extractLastIpOctet(merged.fullIp) || merged.ipLastOctet;
                      return {
                        ...merged,
                        ipLastOctet: oct,
                        label: formatOdfLabel(
                          merged.poleCode,
                          merged.cameraRole,
                          oct,
                          merged.odfNumber,
                          merged.portNumber
                        ),
                      };
                    }),
                  }));
                };
                return (
                  <tr key={r.id} className={isDup ? 'bg-rose-500/15' : ''}>
                    <td className="px-2 py-1 font-mono font-bold text-brand-400 whitespace-nowrap">
                      {r.label}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={r.poleCode}
                        onChange={(e) => updateRow({ poleCode: e.target.value })}
                        className="w-12 h-7 px-1 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <select
                        value={r.cameraRole}
                        onChange={(e) =>
                          updateRow({ cameraRole: e.target.value as OdfLabelRecord['cameraRole'] })
                        }
                        className="h-7 px-1 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      >
                        {(['TT', 'CD', 'TC', 'ANPR', 'DOME', 'OTHER'] as const).map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={r.fullIp}
                        onChange={(e) => updateRow({ fullIp: e.target.value })}
                        className="w-28 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        min={1}
                        value={r.odfNumber}
                        onChange={(e) => updateRow({ odfNumber: Number(e.target.value) || 1 })}
                        className="w-12 h-7 px-1 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        min={1}
                        value={r.portNumber}
                        onChange={(e) => updateRow({ portNumber: Number(e.target.value) || 1 })}
                        className="w-14 h-7 px-1 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={r.cameraName}
                        onChange={(e) => updateRow({ cameraName: e.target.value })}
                        className="w-36 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            odfLabels: prev.odfLabels.filter((x) => x.id !== r.id),
                          }))
                        }
                        className="h-7 w-7 rounded flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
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
      </div>
    </div>
  );
};

export const InspectionAndCoCqTab: React.FC<TabCommonProps> = ({
  enterprise,
  onUpdateEnterprise,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(
    enterprise.inspectionItems[0]?.id ?? null
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-ink-primary">
            Tổng hợp Thiết bị Giám định ANAT / BTL86 & Hồ sơ CO/CQ ({enterprise.inspectionItems.length} mục HĐ)
          </h4>
          <p className="text-[11px] text-ink-muted">
            Quản lý BOM linh kiện con bên trong tủ điều khiển (TĐK-1.1/1.2), Số/Ngày CO, CQ, Catalog & Serial.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onUpdateEnterprise((prev) => ({
                ...prev,
                inspectionItems: [
                  ...prev.inspectionItems,
                  {
                    id: `insp-${Date.now()}`,
                    contractItem: `${prev.inspectionItems.length + 1}.1`,
                    sectionTitle: prev.siteUnitCode,
                    equipmentName: 'Thiết bị kiểm định mới',
                    model: '',
                    manufacturer: '',
                    origin: '',
                    unit: 'Bộ',
                    contractQty: 1,
                    actualQty: 1,
                    allocation: prev.siteUnitCode,
                    coNumber: '',
                    coDate: '',
                    cqStatus: 'pending',
                    catalogStatus: 'ok',
                    serialsText: '',
                    testSheetCode: 'Phiếu KT',
                    status: 'pending',
                    subComponents: [],
                  },
                ],
              }))
            }
            className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm mục HĐ
          </button>
          <button
            type="button"
            onClick={() =>
              downloadBinaryFile(
                exportInspectionToXlsx(enterprise),
                `${enterprise.siteUnitCode || 'kubo'}-HoSoGiamDinh-COCQ.xlsx`
              )
            }
            className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel Giám định
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {enterprise.inspectionItems.map((item) => {
          const isExp = expandedId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-xl border border-surface-border bg-surface-elevated/40 p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded bg-brand-600/20 text-brand-400 font-mono text-[11px] font-bold">
                    Mục {item.contractItem}
                  </span>
                  <input
                    value={item.equipmentName}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        inspectionItems: prev.inspectionItems.map((x) =>
                          x.id === item.id ? { ...x, equipmentName: e.target.value } : x
                        ),
                      }))
                    }
                    className="h-7 px-2 rounded border border-surface-border bg-surface-panel text-xs font-bold min-w-[240px]"
                  />
                  <span className="text-[11px] text-ink-muted">
                    SL: {item.actualQty}/{item.contractQty} {item.unit}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={item.status}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        inspectionItems: prev.inspectionItems.map((x) =>
                          x.id === item.id
                            ? {
                                ...x,
                                status: e.target.value as 'passed' | 'incomplete' | 'pending',
                              }
                            : x
                        ),
                      }))
                    }
                    className="h-7 px-2 rounded border border-surface-border bg-surface-panel text-[11px] font-semibold"
                  >
                    <option value="passed">✓ Đạt giám định</option>
                    <option value="pending">⏳ Chờ kiểm định</option>
                    <option value="incomplete">⚠ Thiếu chứng từ</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExp ? null : item.id)}
                    className="h-7 px-2 rounded border border-surface-border bg-surface-panel text-[11px] font-semibold cursor-pointer"
                  >
                    {isExp ? 'Thu gọn' : `Chi tiết (${item.subComponents.length} LK con)`}
                  </button>
                </div>
              </div>

              {isExp && (
                <div className="pt-2 border-t border-surface-border space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <label className="space-y-0.5 text-[11px]">
                      <span className="text-ink-muted">Model / Mã</span>
                      <input
                        value={item.model}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            inspectionItems: prev.inspectionItems.map((x) =>
                              x.id === item.id ? { ...x, model: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-full h-7 px-2 rounded border border-surface-border bg-surface-panel font-mono"
                      />
                    </label>
                    <label className="space-y-0.5 text-[11px]">
                      <span className="text-ink-muted">Số C/O</span>
                      <input
                        value={item.coNumber}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            inspectionItems: prev.inspectionItems.map((x) =>
                              x.id === item.id ? { ...x, coNumber: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-full h-7 px-2 rounded border border-surface-border bg-surface-panel font-mono"
                      />
                    </label>
                    <label className="space-y-0.5 text-[11px]">
                      <span className="text-ink-muted">Ngày C/O</span>
                      <input
                        type="date"
                        value={item.coDate}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            inspectionItems: prev.inspectionItems.map((x) =>
                              x.id === item.id ? { ...x, coDate: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-full h-7 px-2 rounded border border-surface-border bg-surface-panel font-mono"
                      />
                    </label>
                    <label className="space-y-0.5 text-[11px]">
                      <span className="text-ink-muted">C/Q & Catalog</span>
                      <select
                        value={item.cqStatus}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            inspectionItems: prev.inspectionItems.map((x) =>
                              x.id === item.id
                                ? { ...x, cqStatus: e.target.value as 'ok' | 'missing' | 'pending' }
                                : x
                            ),
                          }))
                        }
                        className="w-full h-7 px-2 rounded border border-surface-border bg-surface-panel"
                      >
                        <option value="ok">C/Q Đủ</option>
                        <option value="pending">C/Q Chờ bổ sung</option>
                        <option value="missing">C/Q Thiếu</option>
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-0.5 text-[11px]">
                    <span className="text-ink-muted">Danh sách số Serial đính kèm Phiếu kiểm tra</span>
                    <input
                      value={item.serialsText}
                      onChange={(e) =>
                        onUpdateEnterprise((prev) => ({
                          ...prev,
                          inspectionItems: prev.inspectionItems.map((x) =>
                            x.id === item.id ? { ...x, serialsText: e.target.value } : x
                          ),
                        }))
                      }
                      placeholder="Nhập các số Serial cách nhau bằng dấu phẩy..."
                      className="w-full h-7 px-2 rounded border border-surface-border bg-surface-panel font-mono"
                    />
                  </label>

                  {/* Sub-components BOM inside control panels */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-ink-secondary">
                        Linh kiện con bên trong tủ ({item.subComponents.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            inspectionItems: prev.inspectionItems.map((x) =>
                              x.id === item.id
                                ? {
                                    ...x,
                                    subComponents: [
                                      ...x.subComponents,
                                      {
                                        id: `sub-${Date.now()}`,
                                        name: 'Linh kiện con mới',
                                        model: '',
                                        manufacturer: '',
                                        origin: '',
                                        unit: 'Cái',
                                        actualQty: 1,
                                        coNumber: '',
                                        coDate: '',
                                        cqStatus: 'pending',
                                      },
                                    ],
                                  }
                                : x
                            ),
                          }))
                        }
                        className="text-[11px] font-semibold text-brand-400 hover:underline cursor-pointer"
                      >
                        + Thêm linh kiện con
                      </button>
                    </div>
                    {item.subComponents.map((sub) => (
                      <div
                        key={sub.id}
                        className="grid grid-cols-1 sm:grid-cols-[1.5fr_1fr_0.8fr_0.8fr_auto] gap-1.5 items-center bg-surface-panel p-1.5 rounded-lg border border-surface-border"
                      >
                        <input
                          value={sub.name}
                          onChange={(e) =>
                            onUpdateEnterprise((prev) => ({
                              ...prev,
                              inspectionItems: prev.inspectionItems.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      subComponents: x.subComponents.map((s) =>
                                        s.id === sub.id ? { ...s, name: e.target.value } : s
                                      ),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="h-6 px-1.5 rounded border border-surface-border bg-surface-elevated text-[11px]"
                        />
                        <input
                          value={sub.model}
                          placeholder="Model"
                          onChange={(e) =>
                            onUpdateEnterprise((prev) => ({
                              ...prev,
                              inspectionItems: prev.inspectionItems.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      subComponents: x.subComponents.map((s) =>
                                        s.id === sub.id ? { ...s, model: e.target.value } : s
                                      ),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="h-6 px-1.5 rounded border border-surface-border bg-surface-elevated font-mono text-[11px]"
                        />
                        <input
                          value={sub.coNumber}
                          placeholder="Số CO"
                          onChange={(e) =>
                            onUpdateEnterprise((prev) => ({
                              ...prev,
                              inspectionItems: prev.inspectionItems.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      subComponents: x.subComponents.map((s) =>
                                        s.id === sub.id ? { ...s, coNumber: e.target.value } : s
                                      ),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="h-6 px-1.5 rounded border border-surface-border bg-surface-elevated font-mono text-[11px]"
                        />
                        <input
                          type="number"
                          value={sub.actualQty}
                          onChange={(e) =>
                            onUpdateEnterprise((prev) => ({
                              ...prev,
                              inspectionItems: prev.inspectionItems.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      subComponents: x.subComponents.map((s) =>
                                        s.id === sub.id
                                          ? { ...s, actualQty: Number(e.target.value) || 0 }
                                          : s
                                      ),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="h-6 px-1.5 rounded border border-surface-border bg-surface-elevated font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateEnterprise((prev) => ({
                              ...prev,
                              inspectionItems: prev.inspectionItems.map((x) =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      subComponents: x.subComponents.filter((s) => s.id !== sub.id),
                                    }
                                  : x
                              ),
                            }))
                          }
                          className="text-rose-400 px-1 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Inspection Comments & Resolution Tracker */}
      <div className="space-y-2 pt-3 border-t border-surface-border">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-ink-primary">
            Rà soát Comment & Giải trình Tồn đọng ({enterprise.inspectionComments.length})
          </h4>
          <button
            type="button"
            onClick={() =>
              onUpdateEnterprise((prev) => ({
                ...prev,
                inspectionComments: [
                  ...prev.inspectionComments,
                  {
                    id: `cmt-${Date.now()}`,
                    source: 'BTL86 / TVGS',
                    refCode: `CMT-${String(prev.inspectionComments.length + 1).padStart(2, '0')}`,
                    comment: '',
                    resolution: '',
                    owner: 'Kỹ thuật Toàn Cầu',
                    dueDate: new Date().toISOString().slice(0, 10),
                    status: 'open',
                  },
                ],
              }))
            }
            className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm Comment
          </button>
        </div>

        <div className="space-y-1.5">
          {enterprise.inspectionComments.map((c) => (
            <div
              key={c.id}
              className="grid grid-cols-1 md:grid-cols-[110px_1fr_1fr_115px_30px] gap-1.5 items-center p-2 rounded-xl border border-surface-border bg-surface-elevated/40"
            >
              <input
                value={c.source}
                onChange={(e) =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    inspectionComments: prev.inspectionComments.map((x) =>
                      x.id === c.id ? { ...x, source: e.target.value } : x
                    ),
                  }))
                }
                className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
              />
              <input
                value={c.comment}
                placeholder="Nội dung nhận xét / tồn đọng..."
                onChange={(e) =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    inspectionComments: prev.inspectionComments.map((x) =>
                      x.id === c.id ? { ...x, comment: e.target.value } : x
                    ),
                  }))
                }
                className="h-7 px-2 rounded border border-surface-border bg-surface-panel text-xs"
              />
              <input
                value={c.resolution}
                placeholder="Phương án giải trình / xử lý..."
                onChange={(e) =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    inspectionComments: prev.inspectionComments.map((x) =>
                      x.id === c.id ? { ...x, resolution: e.target.value } : x
                    ),
                  }))
                }
                className="h-7 px-2 rounded border border-surface-border bg-surface-panel text-xs"
              />
              <select
                value={c.status}
                onChange={(e) =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    inspectionComments: prev.inspectionComments.map((x) =>
                      x.id === c.id
                        ? { ...x, status: e.target.value as 'open' | 'in_progress' | 'resolved' }
                        : x
                    ),
                  }))
                }
                className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px] font-semibold"
              >
                <option value="open">Chưa xử lý</option>
                <option value="in_progress">Đang xử lý</option>
                <option value="resolved">Đã chốt</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    inspectionComments: prev.inspectionComments.filter((x) => x.id !== c.id),
                  }))
                }
                className="h-7 w-7 rounded flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
