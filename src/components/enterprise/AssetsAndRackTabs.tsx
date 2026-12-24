import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, Plus, Server, Trash2, Upload } from 'lucide-react';
import type {
  DeviceInstallStatus,
  EnterpriseOperationsData,
  KuboProject,
  RackSlotItem,
} from '../../core/schema/kuboSchema';
import {
  INSTALL_STATUS_COLORS,
  INSTALL_STATUS_LABELS,
  collectProjectAssets,
  exportAssetRegisterToXlsx,
  exportIpAndRackToXlsx,
  findDuplicateVlanOrSubnets,
  parseAssetRegisterXlsx,
  parseMyToolCameraImport,
  type ImportedAssetPatch,
} from '../../core/enterprise/enterpriseEngine';
import { downloadBinaryFile } from './downloadUtils';

interface AssetsTabProps {
  project: KuboProject;
  enterprise: EnterpriseOperationsData;
  onUpdateEnterprise: (updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData) => void;
  onImportAssets: (patches: ImportedAssetPatch[]) => number;
  onUpdateDeviceDeployment: (
    source: 'site' | 'floor',
    id: string,
    patch: Partial<{
      serialNumber: string;
      macAddress: string;
      ipAddress: string;
      poleCode: string;
      manufacturer: string;
      model: string;
      installStatus: DeviceInstallStatus;
    }>,
    floorIndex?: number
  ) => void;
  showToast: (msg: string) => void;
}

export const AssetsAndVlanTab: React.FC<AssetsTabProps> = ({
  project,
  enterprise,
  onUpdateEnterprise,
  onImportAssets,
  onUpdateDeviceDeployment,
  showToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DeviceInstallStatus>('all');

  const assets = useMemo(() => collectProjectAssets(project), [project]);
  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (statusFilter !== 'all' && (a.deployment.installStatus ?? 'in_stock') !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return `${a.code} ${a.name} ${a.deviceTypeLabel} ${a.deployment.manufacturer ?? ''} ${a.deployment.model ?? ''} ${a.deployment.serialNumber ?? ''} ${a.deployment.ipAddress ?? ''} ${a.deployment.macAddress ?? ''} ${a.locationLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [assets, search, statusFilter]);

  const { duplicateVlans, duplicateSubnets } = useMemo(
    () => findDuplicateVlanOrSubnets(enterprise.vlanPlans),
    [enterprise.vlanPlans]
  );

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      let patches: ImportedAssetPatch[] = [];
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        patches = parseAssetRegisterXlsx(buf);
      } else {
        const txt = await file.text();
        patches = parseMyToolCameraImport(txt);
      }
      if (patches.length === 0) {
        showToast('Không tìm thấy dòng thiết bị hợp lệ trong tệp tải lên.');
        return;
      }
      onImportAssets(patches);
    } catch {
      showToast('Không thể đọc tệp dữ liệu thiết bị.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Asset Register Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã, IP, Serial, MAC, Model..."
            className="h-8 w-56 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DeviceInstallStatus)}
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
          >
            <option value="all">Tất cả trạng thái ({assets.length})</option>
            {(Object.keys(INSTALL_STATUS_LABELS) as DeviceInstallStatus[]).map((st) => (
              <option key={st} value={st}>
                {INSTALL_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Excel App QL / MyToolCamera</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadBinaryFile(
                exportAssetRegisterToXlsx(project),
                `${enterprise.siteUnitCode || 'kubo'}-thiet-bi-app-ql.xlsx`
              )
            }
            className="h-8 px-2.5 rounded-lg border border-emerald-500/50 bg-emerald-600/15 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất Excel Thiết bị</span>
          </button>
        </div>
      </div>

      {/* Asset Register Table */}
      <div className="rounded-xl border border-surface-border overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted">
            <tr>
              <th className="px-2.5 py-2">#</th>
              <th className="px-2.5 py-2">Mã / Tên</th>
              <th className="px-2.5 py-2">Hãng / Model</th>
              <th className="px-2.5 py-2">Serial</th>
              <th className="px-2.5 py-2">MAC</th>
              <th className="px-2.5 py-2">IP</th>
              <th className="px-2.5 py-2">Cột</th>
              <th className="px-2.5 py-2">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {filteredAssets.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-ink-muted">
                  Chưa có thiết bị MEP/Site trên bản vẽ — đặt thiết bị lên 2D/3D hoặc Import file Excel App QL / MyToolCamera.
                </td>
              </tr>
            ) : (
              filteredAssets.map((a, idx) => (
                <tr key={`${a.source}-${a.id}`} className="hover:bg-surface-elevated/50">
                  <td className="px-2.5 py-1.5 font-mono text-ink-muted">{idx + 1}</td>
                  <td className="px-2.5 py-1.5">
                    <div className="font-semibold text-ink-primary">{a.name}</div>
                    <div className="text-[10px] text-ink-muted">
                      {a.code} • {a.locationLabel}
                    </div>
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="text"
                      defaultValue={a.deployment.model ?? ''}
                      placeholder="Model..."
                      onBlur={(e) =>
                        onUpdateDeviceDeployment(a.source, a.id, { model: e.target.value }, a.floorIndex)
                      }
                      className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="text"
                      defaultValue={a.deployment.serialNumber ?? ''}
                      placeholder="Serial..."
                      onBlur={(e) =>
                        onUpdateDeviceDeployment(
                          a.source,
                          a.id,
                          { serialNumber: e.target.value },
                          a.floorIndex
                        )
                      }
                      className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="text"
                      defaultValue={a.deployment.macAddress ?? ''}
                      placeholder="AA:BB:CC..."
                      onBlur={(e) =>
                        onUpdateDeviceDeployment(
                          a.source,
                          a.id,
                          { macAddress: e.target.value },
                          a.floorIndex
                        )
                      }
                      className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="text"
                      defaultValue={a.deployment.ipAddress ?? ''}
                      placeholder="192.168.x.x"
                      onBlur={(e) =>
                        onUpdateDeviceDeployment(
                          a.source,
                          a.id,
                          { ipAddress: e.target.value },
                          a.floorIndex
                        )
                      }
                      className="w-28 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <input
                      type="text"
                      defaultValue={a.deployment.poleCode ?? ''}
                      placeholder="C1"
                      onBlur={(e) =>
                        onUpdateDeviceDeployment(a.source, a.id, { poleCode: e.target.value }, a.floorIndex)
                      }
                      className="w-14 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                    />
                  </td>
                  <td className="px-2.5 py-1.5">
                    <select
                      value={a.deployment.installStatus ?? 'in_stock'}
                      onChange={(e) =>
                        onUpdateDeviceDeployment(
                          a.source,
                          a.id,
                          { installStatus: e.target.value as DeviceInstallStatus },
                          a.floorIndex
                        )
                      }
                      style={{
                        borderColor: INSTALL_STATUS_COLORS[a.deployment.installStatus ?? 'in_stock'],
                      }}
                      className="h-7 px-1.5 rounded border bg-surface-panel text-[11px] font-semibold"
                    >
                      {(Object.keys(INSTALL_STATUS_LABELS) as DeviceInstallStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {INSTALL_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* VLAN / IP Subnet Planning Table */}
      <div className="space-y-2 pt-2 border-t border-surface-border">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-ink-primary">
              Quy hoạch VLAN & Dải IP toàn gói thầu ({enterprise.vlanPlans.length} đơn vị)
            </h4>
            {(duplicateVlans.size > 0 || duplicateSubnets.size > 0) && (
              <p className="text-[11px] text-rose-400 flex items-center gap-1 mt-0.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Phát hiện trùng VLAN ID hoặc Dải IP — vui lòng kiểm tra các dòng bôi đỏ.
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateEnterprise((prev) => {
                  const nextVlan =
                    prev.vlanPlans.reduce((m, r) => Math.max(m, r.vlanId), 10) + 1;
                  return {
                    ...prev,
                    vlanPlans: [
                      ...prev.vlanPlans,
                      {
                        id: `vlan-${Date.now()}`,
                        unitCode: `K${800 + nextVlan}`,
                        purpose: 'Dải IP dành cho camera',
                        vlanId: nextVlan,
                        subnetCidr: `192.168.${nextVlan}.0/24`,
                        gateway: `192.168.${nextVlan}.1`,
                      },
                    ],
                  };
                })
              }
              className="h-7 px-2.5 rounded-lg bg-surface-elevated border border-surface-border hover:border-brand-500 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm VLAN
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBinaryFile(
                  exportIpAndRackToXlsx(enterprise),
                  `${enterprise.siteUnitCode || 'kubo'}-QuyHoachIP-Rack.xlsx`
                )
              }
              className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Xuất Excel IP + Rack
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-surface-border overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-elevated text-[10.5px] uppercase text-ink-muted">
              <tr>
                <th className="px-2.5 py-1.5">Đơn vị / Kho</th>
                <th className="px-2.5 py-1.5">Ý nghĩa</th>
                <th className="px-2.5 py-1.5">VLAN ID</th>
                <th className="px-2.5 py-1.5">Dải IP</th>
                <th className="px-2.5 py-1.5">Gateway</th>
                <th className="px-2.5 py-1.5 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {enterprise.vlanPlans.map((row) => {
                const isConflict =
                  duplicateVlans.has(row.vlanId) ||
                  duplicateSubnets.has(row.subnetCidr.trim().toLowerCase());
                return (
                  <tr key={row.id} className={isConflict ? 'bg-rose-500/10' : ''}>
                    <td className="px-2 py-1">
                      <input
                        value={row.unitCode}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            vlanPlans: prev.vlanPlans.map((v) =>
                              v.id === row.id ? { ...v, unitCode: e.target.value } : v
                            ),
                          }))
                        }
                        className="w-24 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-semibold text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={row.purpose}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            vlanPlans: prev.vlanPlans.map((v) =>
                              v.id === row.id ? { ...v, purpose: e.target.value } : v
                            ),
                          }))
                        }
                        className="w-48 h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        value={row.vlanId}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            vlanPlans: prev.vlanPlans.map((v) =>
                              v.id === row.id ? { ...v, vlanId: Number(e.target.value) || 1 } : v
                            ),
                          }))
                        }
                        className="w-16 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={row.subnetCidr}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            vlanPlans: prev.vlanPlans.map((v) =>
                              v.id === row.id ? { ...v, subnetCidr: e.target.value } : v
                            ),
                          }))
                        }
                        className="w-36 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        value={row.gateway}
                        onChange={(e) =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            vlanPlans: prev.vlanPlans.map((v) =>
                              v.id === row.id ? { ...v, gateway: e.target.value } : v
                            ),
                          }))
                        }
                        className="w-32 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-xs"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateEnterprise((prev) => ({
                            ...prev,
                            vlanPlans: prev.vlanPlans.filter((v) => v.id !== row.id),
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

interface RackTabProps {
  enterprise: EnterpriseOperationsData;
  onUpdateEnterprise: (updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData) => void;
}

const SLOT_COLORS: Record<RackSlotItem['category'], string> = {
  odf: 'bg-amber-600/25 border-amber-500/60 text-amber-200',
  switch: 'bg-sky-600/25 border-sky-500/60 text-sky-200',
  nvr: 'bg-violet-600/25 border-violet-500/60 text-violet-200',
  server: 'bg-emerald-600/25 border-emerald-500/60 text-emerald-200',
  ups: 'bg-rose-600/25 border-rose-500/60 text-rose-200',
  pdu: 'bg-slate-600/30 border-slate-500/60 text-slate-200',
  patch: 'bg-cyan-600/25 border-cyan-500/60 text-cyan-200',
  other: 'bg-surface-elevated border-surface-border text-ink-primary',
};

export const RackElevationTab: React.FC<RackTabProps> = ({ enterprise, onUpdateEnterprise }) => {
  const [selectedRackIdx, setSelectedRackIdx] = useState(0);
  const [newSlot, setNewSlot] = useState({
    uStart: 20,
    uHeight: 1,
    hostname: '',
    deviceName: '',
    model: '',
    serial: '',
    ip: '',
    category: 'switch' as RackSlotItem['category'],
  });

  const rack = enterprise.rackLayouts[selectedRackIdx] ?? enterprise.rackLayouts[0];

  const handleAddSlot = () => {
    if (!rack || !newSlot.deviceName.trim()) return;
    const uStart = Math.max(1, Math.min(rack.totalU, Math.floor(newSlot.uStart)));
    const uHeight = Math.max(1, Math.min(rack.totalU - uStart + 1, Math.floor(newSlot.uHeight)));
    const item: RackSlotItem = {
      id: `slot-${Date.now()}`,
      uStart,
      uHeight,
      hostname: newSlot.hostname.trim() || `DEV-U${uStart}`,
      deviceName: newSlot.deviceName.trim(),
      model: newSlot.model.trim() || undefined,
      serial: newSlot.serial.trim() || undefined,
      ip: newSlot.ip.trim() || undefined,
      category: newSlot.category,
    };
    onUpdateEnterprise((prev) => ({
      ...prev,
      rackLayouts: prev.rackLayouts.map((r) =>
        r.id === rack.id ? { ...r, slots: [...r.slots, item] } : r
      ),
    }));
    setNewSlot((s) => ({ ...s, hostname: '', deviceName: '', serial: '' }));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {enterprise.rackLayouts.map((r, idx) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedRackIdx(idx)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                idx === selectedRackIdx
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-elevated border border-surface-border text-ink-secondary'
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              <span>
                {r.name} ({r.totalU}U)
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const id = `rack-${Date.now()}`;
              onUpdateEnterprise((prev) => ({
                ...prev,
                rackLayouts: [
                  ...prev.rackLayouts,
                  {
                    id,
                    name: `Tủ mạng 10U #${prev.rackLayouts.length + 1}`,
                    location: 'Kho nhánh',
                    totalU: 10,
                    slots: [],
                  },
                ],
              }));
              setSelectedRackIdx(enterprise.rackLayouts.length);
            }}
            className="h-8 px-2.5 rounded-lg border border-dashed border-surface-border hover:border-brand-500 text-xs font-semibold text-ink-secondary cursor-pointer"
          >
            + Thêm tủ Rack
          </button>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadBinaryFile(
              exportIpAndRackToXlsx(enterprise),
              `${enterprise.siteUnitCode || 'kubo'}-SoDoRack.xlsx`
            )
          }
          className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Xuất Excel Sơ đồ Rack
        </button>
      </div>

      {rack && (
        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-4">
          {/* Visual U-Slot Rack Elevation */}
          <div className="rounded-xl border border-surface-border bg-surface-canvas p-3 max-h-[470px] overflow-y-auto">
            <div className="text-center text-xs font-bold text-emerald-400 pb-2 mb-2 border-b border-surface-border">
              {rack.name} • {rack.totalU}U ({rack.slots.length} thiết bị)
            </div>
            <div className="space-y-0.5">
              {Array.from({ length: rack.totalU }, (_, idx) => rack.totalU - idx).map((u) => {
                const slot = rack.slots.find((s) => u >= s.uStart && u < s.uStart + s.uHeight);
                const isTop = slot && u === slot.uStart + slot.uHeight - 1;
                return (
                  <div
                    key={u}
                    className="grid grid-cols-[28px_1fr_28px] items-center gap-1.5 text-[10.5px]"
                  >
                    <span className="font-mono text-right text-ink-muted">U{u}</span>
                    {slot ? (
                      <div
                        className={`h-6 px-2 rounded border flex items-center justify-between gap-2 ${SLOT_COLORS[slot.category]}`}
                      >
                        {isTop ? (
                          <>
                            <span className="font-bold truncate">
                              {slot.hostname} — {slot.deviceName}
                            </span>
                            <span className="font-mono text-[10px] opacity-85 shrink-0">
                              {slot.ip || slot.model || `${slot.uHeight}U`}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateEnterprise((prev) => ({
                                  ...prev,
                                  rackLayouts: prev.rackLayouts.map((r) =>
                                    r.id === rack.id
                                      ? { ...r, slots: r.slots.filter((x) => x.id !== slot.id) }
                                      : r
                                  ),
                                }))
                              }
                              className="text-rose-300 hover:text-rose-100 cursor-pointer shrink-0"
                            >
                              ×
                            </button>
                          </>
                        ) : (
                          <span className="text-[9.5px] opacity-70 truncate">
                            ↑ {slot.hostname} ({slot.uHeight}U)
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="h-5 rounded border border-dashed border-surface-border/60 bg-surface-panel/30" />
                    )}
                    <span className="font-mono text-ink-muted">U{u}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Add / Edit Rack Slot Form */}
          <div className="rounded-xl border border-surface-border bg-surface-elevated/50 p-3 space-y-2.5 h-fit">
            <h4 className="text-xs font-bold text-ink-primary">Thêm thiết bị vào vị trí U</h4>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] space-y-1">
                <span className="text-ink-muted">Từ U (1–{rack.totalU})</span>
                <input
                  type="number"
                  min={1}
                  max={rack.totalU}
                  value={newSlot.uStart}
                  onChange={(e) => setNewSlot((s) => ({ ...s, uStart: Number(e.target.value) || 1 }))}
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono"
                />
              </label>
              <label className="text-[11px] space-y-1">
                <span className="text-ink-muted">Chiều cao (U)</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={newSlot.uHeight}
                  onChange={(e) => setNewSlot((s) => ({ ...s, uHeight: Number(e.target.value) || 1 }))}
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono"
                />
              </label>
              <label className="text-[11px] space-y-1">
                <span className="text-ink-muted">Nhóm thiết bị</span>
                <select
                  value={newSlot.category}
                  onChange={(e) =>
                    setNewSlot((s) => ({ ...s, category: e.target.value as RackSlotItem['category'] }))
                  }
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
                >
                  <option value="odf">ODF Quang</option>
                  <option value="switch">Switch / Router</option>
                  <option value="nvr">Đầu ghi NVR</option>
                  <option value="server">Máy chủ / Server</option>
                  <option value="ups">UPS / Ắc quy</option>
                  <option value="patch">Patch Panel</option>
                  <option value="pdu">PDU Nguồn</option>
                  <option value="other">Khác</option>
                </select>
              </label>
              <label className="text-[11px] space-y-1">
                <span className="text-ink-muted">Hostname / Mã</span>
                <input
                  value={newSlot.hostname}
                  onChange={(e) => setNewSlot((s) => ({ ...s, hostname: e.target.value }))}
                  placeholder="SW-CORE-01"
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono"
                />
              </label>
              <label className="col-span-2 text-[11px] space-y-1">
                <span className="text-ink-muted">Tên thiết bị</span>
                <input
                  value={newSlot.deviceName}
                  onChange={(e) => setNewSlot((s) => ({ ...s, deviceName: e.target.value }))}
                  placeholder="Switch Cisco C1300-48T-4X / ODF 96FO..."
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
                />
              </label>
              <label className="text-[11px] space-y-1">
                <span className="text-ink-muted">Serial</span>
                <input
                  value={newSlot.serial}
                  onChange={(e) => setNewSlot((s) => ({ ...s, serial: e.target.value }))}
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono"
                />
              </label>
              <label className="text-[11px] space-y-1">
                <span className="text-ink-muted">IP Quản trị</span>
                <input
                  value={newSlot.ip}
                  onChange={(e) => setNewSlot((s) => ({ ...s, ip: e.target.value }))}
                  placeholder="192.168.22.2"
                  className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handleAddSlot}
              className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              + Gắn thiết bị vào Tủ Rack
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
