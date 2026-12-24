import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Camera,
  Download,
  Eye,
  EyeOff,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import type {
  EnterpriseOperationsData,
  KuboProject,
  ToolInventoryItem,
} from '../../core/schema/kuboSchema';
import {
  TOOL_CONDITION_LABELS,
  buildHandoverMinutesPrintHtml,
  buildMultiSiteProcurementMatrix,
  exportMultiSiteProcurementToXlsx,
  exportToolInventoryToXlsx,
  watermarkFieldPhotoFile,
} from '../../core/enterprise/enterpriseEngine';
import { formatVND } from '../../core/boq/boqEngine';
import { downloadBinaryFile, openPrintableHtml } from './downloadUtils';

interface CommonProps {
  project: KuboProject;
  enterprise: EnterpriseOperationsData;
  onUpdateEnterprise: (updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData) => void;
}

export const GanttAndPersonnelTab: React.FC<CommonProps> = ({
  enterprise,
  onUpdateEnterprise,
}) => {
  const weeks = Math.max(8, Math.min(32, enterprise.totalWeeks || 22));
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-ink-primary">
            Biểu đồ Tiến độ Thi công Gantt ({weeks} tuần • {enterprise.ganttTasks.length} hạng mục)
          </h4>
          <button
            type="button"
            onClick={() =>
              onUpdateEnterprise((prev) => ({
                ...prev,
                ganttTasks: [
                  ...prev.ganttTasks,
                  {
                    id: `gt-${Date.now()}`,
                    phaseGroup: 'GĐ 4 — Thiết bị đầu cuối',
                    name: 'Hạng mục thi công mới',
                    crewLocation: prev.siteUnitCode,
                    startWeek: 10,
                    endWeek: 14,
                    workers: 4,
                    progressPercent: 0,
                  },
                ],
              }))
            }
            className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm hạng mục
          </button>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-surface-elevated text-[10px] text-ink-muted">
              <tr>
                <th className="px-2 py-1.5 min-w-[200px]">Hạng mục</th>
                <th className="px-2 py-1.5 min-w-[110px]">Mũi</th>
                <th className="px-2 py-1.5">Tuần</th>
                <th className="px-2 py-1.5">%</th>
                <th className="px-2 py-1.5 min-w-[260px]">Thanh tiến độ (T1 → T{weeks})</th>
                <th className="px-2 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {enterprise.ganttTasks.map((t) => {
                const leftPct = ((Math.max(1, t.startWeek) - 1) / weeks) * 100;
                const widthPct =
                  ((Math.max(1, t.endWeek - t.startWeek + 1)) / weeks) * 100;
                return (
                  <tr key={t.id}>
                    <td className="px-2 py-1.5">
                      <input
                        value={t.name}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            ganttTasks: prev.ganttTasks.map((x) =>
                              x.id === t.id ? { ...x, name: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={t.crewLocation}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            ganttTasks: prev.ganttTasks.map((x) =>
                              x.id === t.id ? { ...x, crewLocation: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                      />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap font-mono">
                      <input
                        type="number"
                        min={1}
                        max={weeks}
                        value={t.startWeek}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            ganttTasks: prev.ganttTasks.map((x) =>
                              x.id === t.id ? { ...x, startWeek: Number(e.target.value) || 1 } : x
                            ),
                          }))
                        }
                        className="w-11 h-7 px-1 rounded border border-surface-border bg-surface-panel"
                      />
                      –
                      <input
                        type="number"
                        min={1}
                        max={weeks}
                        value={t.endWeek}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            ganttTasks: prev.ganttTasks.map((x) =>
                              x.id === t.id ? { ...x, endWeek: Number(e.target.value) || 1 } : x
                            ),
                          }))
                        }
                        className="w-11 h-7 px-1 rounded border border-surface-border bg-surface-panel"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={t.progressPercent}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            ganttTasks: prev.ganttTasks.map((x) =>
                              x.id === t.id
                                ? {
                                    ...x,
                                    progressPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                  }
                                : x
                            ),
                          }))
                        }
                        className="w-14 h-7 px-1 rounded border border-surface-border bg-surface-panel font-mono"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="relative h-5 rounded bg-surface-elevated overflow-hidden">
                        <div
                          style={{ left: `${leftPct}%`, width: `${Math.max(4, widthPct)}%` }}
                          className={`absolute top-0.5 bottom-0.5 rounded ${
                            t.isMilestone ? 'bg-amber-500' : 'bg-brand-600/35 border border-brand-500/60'
                          }`}
                        >
                          {!t.isMilestone && (
                            <div
                              style={{ width: `${t.progressPercent}%` }}
                              className="h-full bg-emerald-500 rounded-l"
                            />
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            ganttTasks: prev.ganttTasks.filter((x) => x.id !== t.id),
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

      {/* Site Personnel & Access Passes */}
      <div className="space-y-2 pt-3 border-t border-surface-border">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-ink-primary">
            Danh sách Nhân sự & Phương tiện đăng ký ra vào đơn vị ({enterprise.personnel.length})
          </h4>
          <button
            type="button"
            onClick={() =>
              onUpdateEnterprise((prev) => ({
                ...prev,
                personnel: [
                  ...prev.personnel,
                  {
                    id: `per-${Date.now()}`,
                    fullName: '',
                    role: 'Kỹ thuật triển khai',
                    crewLocation: prev.siteUnitCode,
                    idCardNumber: '',
                    phone: '',
                    vehiclePlate: '',
                    passExpiryDate: '',
                    safetyTrained: true,
                    status: 'active',
                  },
                ],
              }))
            }
            className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm nhân sự
          </button>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted">
              <tr>
                <th className="px-2 py-1.5">Họ và tên</th>
                <th className="px-2 py-1.5">Vai trò / Mũi</th>
                <th className="px-2 py-1.5">CCCD</th>
                <th className="px-2 py-1.5">Biển số xe</th>
                <th className="px-2 py-1.5">Hạn giấy GT</th>
                <th className="px-2 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {enterprise.personnel.map((p) => {
                const isExpired = Boolean(p.passExpiryDate && p.passExpiryDate < todayIso);
                return (
                  <tr key={p.id} className={isExpired ? 'bg-rose-500/10' : ''}>
                    <td className="px-2 py-1">
                      <input
                        value={p.fullName}
                        placeholder="Nguyễn Văn A"
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            personnel: prev.personnel.map((x) =>
                              x.id === p.id ? { ...x, fullName: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-36 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={p.crewLocation}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            personnel: prev.personnel.map((x) =>
                              x.id === p.id ? { ...x, crewLocation: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={p.idCardNumber}
                        placeholder="001..."
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            personnel: prev.personnel.map((x) =>
                              x.id === p.id ? { ...x, idCardNumber: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={p.vehiclePlate ?? ''}
                        placeholder="29A-123.45"
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            personnel: prev.personnel.map((x) =>
                              x.id === p.id ? { ...x, vehiclePlate: e.target.value } : x
                            ),
                          }))
                        }
                        className="w-28 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="date"
                        value={p.passExpiryDate ?? ''}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            personnel: prev.personnel.map((x) =>
                              x.id === p.id ? { ...x, passExpiryDate: e.target.value } : x
                            ),
                          }))
                        }
                        className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            personnel: prev.personnel.filter((x) => x.id !== p.id),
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

interface ToolsTabProps extends CommonProps {
  onTransferTool: (payload: {
    itemId: string;
    quantity: number;
    toCrew: string;
    receiver: string;
    note?: string;
  }) => boolean;
}

export const ToolsInventoryTab: React.FC<ToolsTabProps> = ({
  enterprise,
  onUpdateEnterprise,
  onTransferTool,
}) => {
  const [transferItemId, setTransferItemId] = useState(enterprise.toolInventory[0]?.id ?? '');
  const [transferQty, setTransferQty] = useState(1);
  const [toCrew, setToCrew] = useState('Mũi 2 - Lữ 86 Sóc Sơn');
  const [receiver, setReceiver] = useState('');

  const counts = useMemo(() => {
    const out = { normal: 0, issue: 0, broken: 0 };
    for (const t of enterprise.toolInventory) {
      if (t.condition === 'normal') out.normal += 1;
      else if (t.condition === 'broken') out.broken += 1;
      else out.issue += 1;
    }
    return out;
  }, [enterprise.toolInventory]);

  return (
    <div className="space-y-4">
      {/* KPI summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="p-2.5 rounded-xl border border-surface-border bg-surface-elevated/60">
          <div className="text-[10px] text-ink-muted">Tổng đầu mục</div>
          <div className="text-lg font-bold">{enterprise.toolInventory.length}</div>
        </div>
        <div className="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
          <div className="text-[10px] text-emerald-300">Bình thường</div>
          <div className="text-lg font-bold text-emerald-400">{counts.normal}</div>
        </div>
        <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10">
          <div className="text-[10px] text-amber-300">Thiếu PK / Cần KT</div>
          <div className="text-lg font-bold text-amber-400">{counts.issue}</div>
        </div>
        <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10">
          <div className="text-[10px] text-rose-300">Thiết bị hỏng</div>
          <div className="text-lg font-bold text-rose-400">{counts.broken}</div>
        </div>
      </div>

      {/* Quick Transfer Panel */}
      <div className="p-3 rounded-xl border border-brand-500/40 bg-brand-500/8 space-y-2">
        <div className="text-xs font-bold text-brand-400 flex items-center gap-1.5">
          <ArrowRightLeft className="w-3.5 h-3.5" />
          <span>Lập phiếu Luân chuyển dụng cụ giữa các mũi thi công (tự động trừ/cộng kho)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[1.6fr_70px_1.2fr_1fr_auto] gap-2">
          <select
            value={transferItemId}
            onChange={(e) => setTransferItemId(e.target.value)}
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
          >
            <option value="">-- Chọn dụng cụ cần chuyển --</option>
            {enterprise.toolInventory.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.quantity} {t.unit}) • {t.crewLocation}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={transferQty}
            onChange={(e) => setTransferQty(Number(e.target.value) || 1)}
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
          />
          <input
            value={toCrew}
            onChange={(e) => setToCrew(e.target.value)}
            placeholder="Mũi nhận (vd: Sóc Sơn)"
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
          />
          <input
            value={receiver}
            onChange={(e) => setReceiver(e.target.value)}
            placeholder="Người nhận"
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
          />
          <button
            type="button"
            onClick={() => {
              if (!transferItemId) return;
              onTransferTool({
                itemId: transferItemId,
                quantity: transferQty,
                toCrew,
                receiver,
              });
            }}
            className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            Chuyển mũi
          </button>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() =>
            onUpdateEnterprise((prev) => ({
              ...prev,
              toolInventory: [
                ...prev.toolInventory,
                {
                  id: `tool-${Date.now()}`,
                  category: 'Dụng cụ cầm tay',
                  name: 'Dụng cụ mới',
                  spec: '',
                  quantity: 1,
                  unit: 'Cái',
                  condition: 'normal',
                  crewLocation: prev.siteUnitCode,
                },
              ],
            }))
          }
          className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border text-xs font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Thêm dụng cụ
        </button>
        <button
          type="button"
          onClick={() =>
            downloadBinaryFile(
              exportToolInventoryToXlsx(enterprise),
              `${enterprise.siteUnitCode || 'kubo'}-KiemKeDungCu.xlsx`
            )
          }
          className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Xuất Excel Kiểm kê & Luân chuyển
        </button>
      </div>

      <div className="rounded-xl border border-surface-border overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted">
            <tr>
              <th className="px-2 py-1.5">Tên dụng cụ</th>
              <th className="px-2 py-1.5">Hãng / Quy cách</th>
              <th className="px-2 py-1.5">SL</th>
              <th className="px-2 py-1.5">Mũi đang giữ</th>
              <th className="px-2 py-1.5">Tình trạng</th>
              <th className="px-2 py-1.5 w-8"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {enterprise.toolInventory.map((t) => (
              <tr key={t.id}>
                <td className="px-2 py-1">
                  <input
                    value={t.name}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        toolInventory: prev.toolInventory.map((x) =>
                          x.id === t.id ? { ...x, name: e.target.value } : x
                        ),
                      }))
                    }
                    className="w-40 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-semibold text-xs"
                  />
                </td>
                <td className="px-2 py-1">
                  <input
                    value={t.spec}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        toolInventory: prev.toolInventory.map((x) =>
                          x.id === t.id ? { ...x, spec: e.target.value } : x
                        ),
                      }))
                    }
                    className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                  />
                </td>
                <td className="px-2 py-1">
                  <input
                    type="number"
                    min={0}
                    value={t.quantity}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        toolInventory: prev.toolInventory.map((x) =>
                          x.id === t.id ? { ...x, quantity: Number(e.target.value) || 0 } : x
                        ),
                      }))
                    }
                    className="w-16 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                  />
                </td>
                <td className="px-2 py-1">
                  <input
                    value={t.crewLocation}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        toolInventory: prev.toolInventory.map((x) =>
                          x.id === t.id ? { ...x, crewLocation: e.target.value } : x
                        ),
                      }))
                    }
                    className="w-40 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                  />
                </td>
                <td className="px-2 py-1">
                  <select
                    value={t.condition}
                    onChange={(e) =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        toolInventory: prev.toolInventory.map((x) =>
                          x.id === t.id
                            ? { ...x, condition: e.target.value as ToolInventoryItem['condition'] }
                            : x
                        ),
                      }))
                    }
                    className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                  >
                    {(Object.keys(TOOL_CONDITION_LABELS) as ToolInventoryItem['condition'][]).map(
                      (c) => (
                        <option key={c} value={c}>
                          {TOOL_CONDITION_LABELS[c]}
                        </option>
                      )
                    )}
                  </select>
                </td>
                <td className="px-2 py-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        toolInventory: prev.toolInventory.filter((x) => x.id !== t.id),
                      }))
                    }
                    className="h-7 w-7 rounded flex items-center justify-center text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {enterprise.toolTransfers.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-surface-border">
          <div className="text-xs font-bold text-ink-secondary">
            Lịch sử luân chuyển ({enterprise.toolTransfers.length} phiếu)
          </div>
          {enterprise.toolTransfers.slice(0, 8).map((tr) => (
            <div
              key={tr.id}
              className="text-[11px] px-2.5 py-1.5 rounded-lg bg-surface-elevated/60 border border-surface-border flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                <strong className="font-mono text-brand-400">{tr.dateIso}</strong> •{' '}
                <strong>
                  {tr.quantity} {tr.unit}
                </strong>{' '}
                {tr.itemName}
              </span>
              <span className="text-ink-muted">
                {tr.fromCrew} → <strong className="text-emerald-400">{tr.toCrew}</strong> ({tr.receiver})
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const FieldLogsAndHandoverTab: React.FC<
  CommonProps & { showToast: (msg: string) => void }
> = ({ project, enterprise, onUpdateEnterprise, showToast }) => {
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [poleOrZone, setPoleOrZone] = useState('Cột C1 / Khu kho');
  const [workCategory, setWorkCategory] = useState('Lắp cột 5m / Kéo cáp');
  const [caption, setCaption] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const now = new Date();
      const dateIso = now.toISOString().slice(0, 10);
      const stamped = await watermarkFieldPhotoFile(file, [
        `${enterprise.siteUnitCode} — ${project.name}`,
        `${now.toLocaleString('vi-VN')} | ${poleOrZone} | ${workCategory}`,
        caption.trim(),
      ]);
      onUpdateEnterprise((prev) => ({
        ...prev,
        fieldLogs: [
          {
            id: `log-${Date.now()}`,
            dateIso,
            weekLabel: `Tuần ${Math.ceil(now.getDate() / 7)}`,
            crewLocation: prev.siteUnitCode,
            workCategory,
            poleOrZone,
            caption: caption.trim() || workCategory,
            dataUrl: stamped,
            createdAt: now.toISOString(),
          },
          ...prev.fieldLogs,
        ],
      }));
      setCaption('');
      showToast('Đã đóng dấu Watermark và lưu ảnh vào Nhật ký hiện trường.');
    } catch {
      showToast('Không thể xử lý ảnh hiện trường.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Handover Print Suite */}
      <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/8 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-emerald-400">
            Xuất Bộ Hồ sơ Bàn giao & Báo cáo Hoàn thành (In / Lưu PDF)
          </h4>
          <p className="text-[11px] text-ink-muted">
            Tự động đổ dữ liệu từ danh sách thiết bị 2D/3D, Serial, IP, chìa khóa, Gantt và ảnh hiện trường.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              openPrintableHtml(buildHandoverMinutesPrintHtml(project, enterprise, 'equipment'))
            }
            className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> BB Bàn giao Thiết bị
          </button>
          <button
            type="button"
            onClick={() =>
              openPrintableHtml(buildHandoverMinutesPrintHtml(project, enterprise, 'keys'))
            }
            className="h-8 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> BB Bàn giao Chìa khóa
          </button>
          <button
            type="button"
            onClick={() =>
              openPrintableHtml(
                buildHandoverMinutesPrintHtml(project, enterprise, 'progress_report')
              )
            }
            className="h-8 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Báo cáo Tiến độ & Ảnh
          </button>
        </div>
      </div>

      {/* Field Photo Log with Auto-Watermark */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-ink-primary">
          Nhật ký Ảnh Hiện trường (tự động đóng dấu Watermark Ngày / Cột / Công trình)
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1.4fr_auto] gap-2">
          <input
            value={poleOrZone}
            onChange={(e) => setPoleOrZone(e.target.value)}
            placeholder="Vị trí / Mã cột"
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs"
          />
          <input
            value={workCategory}
            onChange={(e) => setWorkCategory(e.target.value)}
            placeholder="Hạng mục (Tiếp địa, Dựng cột...)"
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs"
          />
          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Ghi chú thi công..."
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs"
          />
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handlePhotoUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" /> Thêm ảnh Watermark
          </button>
        </div>

        {enterprise.fieldLogs.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-1">
            {enterprise.fieldLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-surface-border overflow-hidden bg-surface-elevated/50"
              >
                <img
                  src={log.dataUrl}
                  alt={log.caption}
                  className="w-full h-32 object-cover"
                />
                <div className="p-2 flex items-start justify-between gap-1 text-[10.5px]">
                  <div className="min-w-0">
                    <div className="font-bold text-ink-primary truncate">
                      {log.dateIso} • {log.poleOrZone}
                    </div>
                    <div className="text-ink-muted truncate">{log.caption}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateEnterprise((prev) => ({
                        ...prev,
                        fieldLogs: prev.fieldLogs.filter((x) => x.id !== log.id),
                      }))
                    }
                    className="text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Licenses, Keys & Credentials Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-surface-border">
        {/* Software Licenses */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-ink-primary">
              License Phần mềm ({enterprise.licenses.length})
            </h4>
            <button
              type="button"
              onClick={() =>
                onUpdateEnterprise((prev) => ({
                  ...prev,
                  licenses: [
                    ...prev.licenses,
                    {
                      id: `lic-${Date.now()}`,
                      productName: 'HikCentral / Antivirus',
                      sku: '',
                      channelCount: 1,
                      licenseKey: '',
                      unitLocation: prev.siteUnitCode,
                    },
                  ],
                }))
              }
              className="text-[11px] font-semibold text-brand-400 cursor-pointer"
            >
              + Thêm License
            </button>
          </div>
          {enterprise.licenses.map((lic) => (
            <div
              key={lic.id}
              className="p-2 rounded-lg border border-surface-border bg-surface-elevated/40 grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center"
            >
              <input
                value={lic.productName}
                onChange={(e) =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    licenses: prev.licenses.map((x) =>
                      x.id === lic.id ? { ...x, productName: e.target.value } : x
                    ),
                  }))
                }
                className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
              />
              <input
                value={lic.licenseKey}
                placeholder="Key kích hoạt..."
                onChange={(e) =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    licenses: prev.licenses.map((x) =>
                      x.id === lic.id ? { ...x, licenseKey: e.target.value } : x
                    ),
                  }))
                }
                className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    licenses: prev.licenses.filter((x) => x.id !== lic.id),
                  }))
                }
                className="text-rose-400 cursor-pointer"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        {/* Key Handovers & Credentials Vault */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-ink-primary">
                Bàn giao Chìa khóa tủ ({enterprise.keyHandovers.length})
              </h4>
              <button
                type="button"
                onClick={() =>
                  onUpdateEnterprise((prev) => ({
                    ...prev,
                    keyHandovers: [
                      ...prev.keyHandovers,
                      {
                        id: `key-${Date.now()}`,
                        cabinetCode: 'RACK-42U',
                        location: 'Phòng máy chủ',
                        keyCount: 2,
                        handedOverTo: '',
                        status: 'pending',
                      },
                    ],
                  }))
                }
                className="text-[11px] font-semibold text-brand-400 cursor-pointer"
              >
                + Thêm chìa khóa
              </button>
            </div>
            {enterprise.keyHandovers.map((k) => (
              <div
                key={k.id}
                className="p-2 rounded-lg border border-surface-border bg-surface-elevated/40 grid grid-cols-[1fr_55px_1fr_auto] gap-1.5 items-center"
              >
                <input
                  value={k.cabinetCode}
                  onChange={(e) =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      keyHandovers: prev.keyHandovers.map((x) =>
                        x.id === k.id ? { ...x, cabinetCode: e.target.value } : x
                      ),
                    }))
                  }
                  className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
                />
                <input
                  type="number"
                  min={1}
                  value={k.keyCount}
                  onChange={(e) =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      keyHandovers: prev.keyHandovers.map((x) =>
                        x.id === k.id ? { ...x, keyCount: Number(e.target.value) || 1 } : x
                      ),
                    }))
                  }
                  className="h-7 px-1 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                />
                <input
                  value={k.handedOverTo}
                  placeholder="Người nhận..."
                  onChange={(e) =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      keyHandovers: prev.keyHandovers.map((x) =>
                        x.id === k.id ? { ...x, handedOverTo: e.target.value } : x
                      ),
                    }))
                  }
                  className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      keyHandovers: prev.keyHandovers.filter((x) => x.id !== k.id),
                    }))
                  }
                  className="text-rose-400 cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-ink-primary">
                Tài khoản Bàn giao ({enterprise.systemCredentials.length})
              </h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="text-[11px] text-ink-muted hover:text-ink-primary flex items-center gap-1 cursor-pointer"
                >
                  {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showPasswords ? 'Ẩn MK' : 'Hiện MK'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      systemCredentials: [
                        ...prev.systemCredentials,
                        {
                          id: `cred-${Date.now()}`,
                          systemName: 'DigiCam / HikCentral',
                          ipOrUrl: '192.168.22.5',
                          username: 'admin',
                          password: '',
                          roleNote: 'Quản trị',
                        },
                      ],
                    }))
                  }
                  className="text-[11px] font-semibold text-brand-400 cursor-pointer"
                >
                  + Thêm TK
                </button>
              </div>
            </div>
            {enterprise.systemCredentials.map((cred) => (
              <div
                key={cred.id}
                className="p-2 rounded-lg border border-surface-border bg-surface-elevated/40 grid grid-cols-[1fr_0.9fr_0.9fr_auto] gap-1.5 items-center"
              >
                <input
                  value={cred.systemName}
                  onChange={(e) =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      systemCredentials: prev.systemCredentials.map((x) =>
                        x.id === cred.id ? { ...x, systemName: e.target.value } : x
                      ),
                    }))
                  }
                  className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs font-semibold"
                />
                <input
                  value={cred.username}
                  placeholder="User"
                  onChange={(e) =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      systemCredentials: prev.systemCredentials.map((x) =>
                        x.id === cred.id ? { ...x, username: e.target.value } : x
                      ),
                    }))
                  }
                  className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                />
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={cred.password}
                  placeholder="Password"
                  onChange={(e) =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      systemCredentials: prev.systemCredentials.map((x) =>
                        x.id === cred.id ? { ...x, password: e.target.value } : x
                      ),
                    }))
                  }
                  className="h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    onUpdateEnterprise((prev) => ({
                      ...prev,
                      systemCredentials: prev.systemCredentials.filter((x) => x.id !== cred.id),
                    }))
                  }
                  className="text-rose-400 cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface MultiSiteTabProps {
  currentProject: KuboProject;
  savedProjects: Array<{ id: string; name: string; project: KuboProject }>;
}

export const MultiSiteProgramTab: React.FC<MultiSiteTabProps> = ({
  currentProject,
  savedProjects,
}) => {
  const candidates = useMemo(() => {
    const map = new Map<string, KuboProject>();
    map.set(currentProject.id, currentProject);
    for (const entry of savedProjects) {
      if (!map.has(entry.project.id)) map.set(entry.project.id, entry.project);
    }
    return [...map.values()];
  }, [currentProject, savedProjects]);

  const [selectedIds, setSelectedIds] = useState<string[]>(() => candidates.map((c) => c.id));

  const selectedProjects = useMemo(
    () => candidates.filter((c) => selectedIds.includes(c.id)),
    [candidates, selectedIds]
  );

  const matrix = useMemo(
    () => buildMultiSiteProcurementMatrix(selectedProjects),
    [selectedProjects]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-ink-primary">
            Tổng hợp Đặt hàng Gói thầu Đa địa điểm ({selectedProjects.length} khu vực)
          </h4>
          <p className="text-[11px] text-ink-muted">
            Cộng gộp khối lượng cáp quang, máng cáp & thiết bị từ dự án hiện tại và các địa điểm đã lưu trong máy.
          </p>
        </div>
        <button
          type="button"
          disabled={matrix.rows.length === 0}
          onClick={() =>
            downloadBinaryFile(
              exportMultiSiteProcurementToXlsx(matrix),
              `TongHop-DatHang-DaDiaDiem-${Date.now()}.xlsx`
            )
          }
          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Xuất Excel Đặt hàng Liên khu vực
        </button>
      </div>

      {/* Project selector chips */}
      <div className="flex flex-wrap gap-1.5">
        {candidates.map((p) => {
          const checked = selectedIds.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                setSelectedIds((prev) =>
                  prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                )
              }
              className={`h-7 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                checked
                  ? 'bg-brand-600/20 border-brand-500 text-brand-300'
                  : 'bg-surface-elevated border-surface-border text-ink-muted'
              }`}
            >
              {checked ? '✓ ' : '+ '}
              {p.enterprise?.siteUnitCode || p.name}
            </button>
          );
        })}
      </div>

      {/* Regional Order Matrix */}
      <div className="rounded-xl border border-surface-border overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted">
            <tr>
              <th className="px-2.5 py-2">Vật tư / Thiết bị</th>
              <th className="px-2.5 py-2">ĐVT</th>
              {matrix.siteLabels.map((lbl) => (
                <th key={lbl} className="px-2.5 py-2 text-right">
                  {lbl}
                </th>
              ))}
              <th className="px-2.5 py-2 text-right">Tổng KL</th>
              <th className="px-2.5 py-2 text-right">Thành tiền</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {matrix.rows.length === 0 ? (
              <tr>
                <td colSpan={4 + matrix.siteLabels.length} className="px-4 py-6 text-center text-ink-muted">
                  Chưa có khối lượng cáp/thiết bị nào trong các dự án đã chọn.
                </td>
              </tr>
            ) : (
              matrix.rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-2.5 py-1.5 font-semibold">{r.name}</td>
                  <td className="px-2.5 py-1.5 text-ink-muted">{r.unit}</td>
                  {matrix.siteLabels.map((lbl) => (
                    <td key={lbl} className="px-2.5 py-1.5 text-right font-mono">
                      {r.bySite[lbl] ?? 0}
                    </td>
                  ))}
                  <td className="px-2.5 py-1.5 text-right font-mono font-bold text-brand-400">
                    {r.totalQty}
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-emerald-400">
                    {formatVND(r.totalPrice)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {matrix.rows.length > 0 && (
            <tfoot className="bg-surface-elevated font-bold">
              <tr>
                <td colSpan={3 + matrix.siteLabels.length} className="px-2.5 py-2 text-right">
                  TỔNG GIÁ TRỊ ĐẶT HÀNG LIÊN KHU VỰC
                </td>
                <td className="px-2.5 py-2 text-right font-mono text-emerald-400">
                  {formatVND(matrix.grandTotal)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
};
