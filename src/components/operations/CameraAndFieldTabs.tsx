import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from '@e965/xlsx';
import {
  AlertTriangle,
  Cable,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  MapPin,
  Network,
  Plus,
  Printer,
  Radio,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CableTrenchRecord,
  CameraProvisioningRecord,
  EnterpriseOperationsData,
  FiberSpliceRecord,
  InfraDeviceElement,
  KuboProject,
  VehiclePassRecord,
  WeeklyReportRecord,
} from '../../core/schema/kuboSchema';
import {
  convertMapLocalticonToSiteDevices,
  detectCameraConflicts,
  exportCameraPlanXlsx,
  exportMyToolCameraJson,
  exportSadpCsv,
  exportSiteDevicesToMapLocalticon,
  parseMapLocalticonJson,
  parseMyToolCameraJson,
  parseSadpCsv,
  planBatchCameraIps,
  planBatchCameraOsd,
  probeMyToolCameraAgent,
} from '../../core/operations/cameraProvisioningEngine';
import {
  TIA598_COLORS,
  createDefaultCableTrenches,
  createDefaultFiberSplices,
  exportAttendanceXlsx,
  exportCableTrenchesXlsx,
  exportFiberSplicesXlsx,
  exportVehiclePassesXlsx,
  getTia598Color,
  parseVehiclePassesFromSheetRows,
  summarizeAttendanceByPerson,
  summarizeCableTrenches,
  summarizeFiberSplices,
} from '../../core/operations/fieldOperationsEngine';
import {
  buildWeeklyReportHtml,
  downloadWordDocument,
  printDocumentHtml,
} from '../../core/operations/dossierGeneratorEngine';

interface TabSharedProps {
  project: KuboProject;
  enterprise: EnterpriseOperationsData;
  onUpdateEnterprise: (updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData) => void;
  onImportMapDevicesToSite?: (devices: InfraDeviceElement[]) => void;
  showToast: (msg: string) => void;
}

function triggerDownloadText(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob(['\ufeff', content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const CameraLanAndMyToolTab: React.FC<TabSharedProps> = ({
  project,
  enterprise,
  onUpdateEnterprise,
  onImportMapDevicesToSite,
  showToast,
}) => {
  const rows = enterprise.cameraProvisioning ?? [];
  const [agentUrl, setAgentUrl] = useState('http://127.0.0.1:3789');
  const [agentStatus, setAgentStatus] = useState<{
    checked: boolean;
    connected: boolean;
    message: string;
  }>({ checked: false, connected: false, message: '' });

  const [ipMode, setIpMode] = useState<'sequential' | 'keep_last_octet'>('sequential');
  const [basePrefix3, setBasePrefix3] = useState('192.168.22');
  const [startHost, setStartHost] = useState(11);
  const [subnetMask, setSubnetMask] = useState('255.255.255.0');
  const [gateway, setGateway] = useState('192.168.22.254');
  const [osdPrefix, setOsdPrefix] = useState(enterprise.siteUnitCode || 'X265');

  const sadpInputRef = useRef<HTMLInputElement>(null);
  const mtcInputRef = useRef<HTMLInputElement>(null);
  const mapInputRef = useRef<HTMLInputElement>(null);

  const conflicts = useMemo(() => detectCameraConflicts(rows), [rows]);

  const persistRows = (next: CameraProvisioningRecord[]) => {
    onUpdateEnterprise((prev) => ({ ...prev, cameraProvisioning: next }));
  };

  const handleImportSadp = async (file: File) => {
    const text = await file.text();
    const parsed = parseSadpCsv(text);
    if (parsed.length === 0) {
      showToast('Không đọc được thiết bị nào từ file SADP CSV.');
      return;
    }
    persistRows(parsed);
    showToast(`Đã nạp ${parsed.length} thiết bị từ file SADP CSV (${file.name}).`);
  };

  const handleImportMyToolJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseMyToolCameraJson(text);
      if (parsed.length === 0) {
        showToast('File MyToolCamera JSON không có camera nào.');
        return;
      }
      persistRows(parsed);
      showToast(`Đã nạp ${parsed.length} camera từ MyToolCamera JSON.`);
    } catch {
      showToast('File JSON không đúng định dạng MyToolCamera.');
    }
  };

  const handleImportMapLocalticon = async (file: File) => {
    try {
      const text = await file.text();
      const entries = parseMapLocalticonJson(text);
      if (entries.length === 0) {
        showToast('File Map_Localticon JSON rỗng hoặc sai cấu trúc.');
        return;
      }
      const { devices, cameraRows } = convertMapLocalticonToSiteDevices(entries);
      if (cameraRows.length > 0) {
        persistRows(cameraRows);
      }
      if (onImportMapDevicesToSite && devices.length > 0) {
        onImportMapDevicesToSite(devices);
      }
      showToast(`Đã đồng bộ ${entries.length} vị trí từ ${file.name} lên bản đồ 2D/3D & bảng Camera!`);
    } catch {
      showToast('Không đọc được file Map_Localticon JSON.');
    }
  };

  const handleCheckAgent = async () => {
    const res = await probeMyToolCameraAgent(agentUrl);
    if (res.connected) {
      setAgentStatus({
        checked: true,
        connected: true,
        message: `Đã kết nối MyToolCamera LAN (${res.interfaces.length} card mạng: ${res.interfaces.map((i) => i.address).join(', ')})`,
      });
      showToast('Kết nối thành công tới MyToolCamera Local Agent!');
    } else {
      setAgentStatus({
        checked: true,
        connected: false,
        message: `Chưa phát hiện MyToolCamera.exe tại ${agentUrl} — Bạn vẫn có thể lập kế hoạch IP/OSD & xuất JSON/CSV nạp vào MyToolCamera bình thường.`,
      });
    }
  };

  const addManualCam = () => {
    const idx = rows.length + 1;
    const ip = `${basePrefix3}.${Math.min(254, startHost + rows.length)}`;
    persistRows([
      ...rows,
      {
        id: `cam-man-${Date.now().toString(36)}`,
        index: idx,
        deviceType: 'DG-GK7C426-T(14F1)(P3)',
        brand: 'DigiCam',
        currentIp: ip,
        subnetMask,
        gateway,
        httpPort: 80,
        sdkPort: 8000,
        macAddress: '',
        serialNumber: '',
        poleCode: `C${String(idx).padStart(2, '0')}`,
        osdName: `${osdPrefix}-C${String(idx).padStart(2, '0')}`,
        rtspMain: `rtsp://admin@${ip}:554/Streaming/Channels/101`,
        onvifEnabled: true,
        status: 'planned',
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <input
        ref={sadpInputRef}
        type="file"
        accept=".csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportSadp(f);
          e.target.value = '';
        }}
      />
      <input
        ref={mtcInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportMyToolJson(f);
          e.target.value = '';
        }}
      />
      <input
        ref={mapInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportMapLocalticon(f);
          e.target.value = '';
        }}
      />

      {/* Import / Export Strip */}
      <div className="p-3 rounded-xl border border-surface-border bg-surface-elevated/40 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => sadpInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Nạp SADP (.csv)</span>
          </button>
          <button
            type="button"
            onClick={() => mtcInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-600 text-sky-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Nạp MyToolCamera (.json)</span>
          </button>
          <button
            type="button"
            onClick={() => mapInputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Nạp Map_Localticon (.json) → 2D/3D</span>
          </button>
          <button
            type="button"
            onClick={addManualCam}
            className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:bg-surface-elevated text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm Camera</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              triggerDownloadText(
                exportMyToolCameraJson(rows, project.name),
                `mytoolcamera_${enterprise.siteUnitCode || 'kubo'}.json`,
                'application/json'
              );
              showToast('Đã xuất file JSON nạp trực tiếp vào MyToolCamera.exe!');
            }}
            className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500/50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất MyTool JSON</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerDownloadText(
                exportSadpCsv(rows),
                `SADP_Plan_${enterprise.siteUnitCode || 'kubo'}.csv`,
                'text/csv;charset=utf-8'
              );
              showToast('Đã xuất file SADP CSV!');
            }}
            className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500/50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất SADP CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const entries = exportSiteDevicesToMapLocalticon(project);
              triggerDownloadText(
                JSON.stringify(entries, null, 2),
                `Map_Localticon_${enterprise.siteUnitCode || 'kubo'}_2k.json`,
                'application/json'
              );
              showToast(`Đã xuất ${entries.length} tọa độ DigiCam Map_Localticon JSON!`);
            }}
            className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500/50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Xuất Map JSON</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportCameraPlanXlsx(rows, enterprise.siteUnitCode);
              showToast('Đã xuất Excel Quy hoạch IP Camera (.xlsx)');
            }}
            className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Batch IP / OSD Planner + MyToolCamera Bridge */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 p-3 rounded-xl border border-surface-border bg-surface-elevated/35 space-y-2.5">
          <div className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
            <Network className="w-4 h-4 text-brand-400" />
            <span>Quy hoạch IP & Đặt tên OSD hàng loạt (Batch Provisioning)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            <select
              value={ipMode}
              onChange={(e) => setIpMode(e.target.value as 'sequential' | 'keep_last_octet')}
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
            >
              <option value="sequential">Tăng dần (+1)</option>
              <option value="keep_last_octet">Giữ octet cuối</option>
            </select>
            <input
              value={basePrefix3}
              onChange={(e) => setBasePrefix3(e.target.value)}
              placeholder="192.168.22"
              title="3 octet đầu mạng đích"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
            />
            <input
              type="number"
              min={1}
              max={250}
              value={startHost}
              onChange={(e) => setStartHost(Number(e.target.value) || 1)}
              title="Octet bắt đầu"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
            />
            <input
              value={subnetMask}
              onChange={(e) => setSubnetMask(e.target.value)}
              placeholder="255.255.255.0"
              title="Subnet Mask"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
            />
            <input
              value={gateway}
              onChange={(e) => setGateway(e.target.value)}
              placeholder="Gateway"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-xs"
            />
            <input
              value={osdPrefix}
              onChange={(e) => setOsdPrefix(e.target.value)}
              placeholder="Tiền tố OSD"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                persistRows(
                  planBatchCameraIps(rows, { mode: ipMode, basePrefix3, startHost, subnetMask, gateway })
                );
                showToast(`Đã lập kế hoạch IP đích & RTSP cho ${rows.length} camera.`);
              }}
              className="h-7 px-3 rounded-lg bg-brand-600/20 hover:bg-brand-600 text-brand-400 hover:text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              Áp dụng Quy hoạch IP hàng loạt
            </button>
            <button
              type="button"
              onClick={() => {
                persistRows(planBatchCameraOsd(rows, osdPrefix));
                showToast(`Đã sinh tên OSD chuẩn (${osdPrefix}-Cột-Octet) cho ${rows.length} camera.`);
              }}
              className="h-7 px-3 rounded-lg border border-surface-border bg-surface-panel hover:bg-surface-elevated text-xs font-semibold cursor-pointer"
            >
              Đặt tên OSD hàng loạt
            </button>
            {(conflicts.duplicateNewIps.size > 0 || conflicts.duplicateMacs.size > 0) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-400 text-[11px] font-semibold">
                <AlertTriangle className="w-3.5 h-3.5" />
                Phát hiện {conflicts.duplicateNewIps.size} IP trùng, {conflicts.duplicateMacs.size} MAC trùng
              </span>
            )}
          </div>
        </div>

        {/* MyToolCamera Local Agent Bridge */}
        <div className="p-3 rounded-xl border border-surface-border bg-surface-elevated/35 space-y-2">
          <div className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
            <Radio className="w-4 h-4 text-emerald-400" />
            <span>Cầu nối LAN MyToolCamera.exe</span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              value={agentUrl}
              onChange={(e) => setAgentUrl(e.target.value)}
              className="flex-1 h-8 px-2 rounded-lg border border-surface-border bg-surface-panel font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={() => void handleCheckAgent()}
              className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
            >
              Kiểm tra
            </button>
          </div>
          <div className="text-[10.5px] text-ink-muted leading-snug">
            {agentStatus.checked ? (
              <span className={agentStatus.connected ? 'text-emerald-400' : 'text-amber-400'}>
                {agentStatus.message}
              </span>
            ) : (
              'Khi chạy MyToolCamera.exe trên máy kỹ thuật cùng mạng LAN, bấm Kiểm tra để liên kết hoặc dùng nút Xuất MyTool JSON nạp thẳng.'
            )}
          </div>
        </div>
      </div>

      {/* Camera Table */}
      <div className="rounded-xl border border-surface-border overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-surface-elevated/80 border-b border-surface-border text-[11px] text-ink-muted">
              <th className="py-2 px-2 w-12">#</th>
              <th className="py-2 px-2 w-20">Cột</th>
              <th className="py-2 px-2">Model / Hãng</th>
              <th className="py-2 px-2 w-32">IP Hiện tại</th>
              <th className="py-2 px-2 w-32">IP Mục tiêu</th>
              <th className="py-2 px-2 w-36">Tên OSD</th>
              <th className="py-2 px-2 w-36">MAC / Serial</th>
              <th className="py-2 px-2">RTSP Main</th>
              <th className="py-2 px-2 w-10"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border/60">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-ink-muted">
                  Chưa có camera nào. Hãy bấm <b>Nạp SADP (.csv)</b>, <b>Nạp Map_Localticon (.json)</b> hoặc <b>Thêm Camera</b>.
                </td>
              </tr>
            ) : (
              rows.map((cam, idx) => {
                const effIp = (cam.newIp || cam.currentIp).trim().toLowerCase();
                const isDupIp = conflicts.duplicateNewIps.has(effIp);
                const isDupMac = cam.macAddress && conflicts.duplicateMacs.has(cam.macAddress.trim().toLowerCase());
                return (
                  <tr key={cam.id} className="hover:bg-surface-elevated/35">
                    <td className="p-1.5 font-mono text-ink-muted">{idx + 1}</td>
                    <td className="p-1.5">
                      <input
                        value={cam.poleCode ?? ''}
                        onChange={(e) =>
                          persistRows(rows.map((r) => (r.id === cam.id ? { ...r, poleCode: e.target.value } : r)))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <div className="font-semibold text-ink-primary">{cam.deviceType}</div>
                      <div className="text-[10px] text-ink-muted">{cam.brand}</div>
                    </td>
                    <td className="p-1.5 font-mono text-[11px]">{cam.currentIp}</td>
                    <td className="p-1.5">
                      <input
                        value={cam.newIp ?? cam.currentIp}
                        onChange={(e) =>
                          persistRows(rows.map((r) => (r.id === cam.id ? { ...r, newIp: e.target.value } : r)))
                        }
                        className={`w-full h-7 px-1.5 rounded border font-mono text-[11px] ${
                          isDupIp
                            ? 'border-rose-500 bg-rose-500/10 text-rose-400'
                            : 'border-surface-border bg-surface-panel'
                        }`}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={cam.newOsdName ?? cam.osdName}
                        onChange={(e) =>
                          persistRows(rows.map((r) => (r.id === cam.id ? { ...r, newOsdName: e.target.value } : r)))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                      />
                    </td>
                    <td className="p-1.5 font-mono text-[10.5px]">
                      <div className={isDupMac ? 'text-rose-400 font-bold' : 'text-ink-primary'}>
                        {cam.macAddress || '—'}
                      </div>
                      <div className="text-ink-muted truncate max-w-[140px]" title={cam.serialNumber}>
                        {cam.serialNumber || '—'}
                      </div>
                    </td>
                    <td className="p-1.5 font-mono text-[10px] text-sky-400 truncate max-w-[200px]" title={cam.rtspMain}>
                      {cam.rtspMain || '—'}
                    </td>
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => persistRows(rows.filter((r) => r.id !== cam.id))}
                        className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const FiberSpliceAndTrenchTab: React.FC<TabSharedProps> = ({
  enterprise,
  onUpdateEnterprise,
  showToast,
}) => {
  const splices = useMemo(
    () =>
      enterprise.fiberSplices && enterprise.fiberSplices.length > 0
        ? enterprise.fiberSplices
        : createDefaultFiberSplices(),
    [enterprise.fiberSplices]
  );
  const trenches = useMemo(
    () =>
      enterprise.cableTrenches && enterprise.cableTrenches.length > 0
        ? enterprise.cableTrenches
        : createDefaultCableTrenches(enterprise.siteUnitCode),
    [enterprise.cableTrenches, enterprise.siteUnitCode]
  );

  const spliceSummary = useMemo(() => summarizeFiberSplices(splices), [splices]);
  const trenchSummary = useMemo(() => summarizeCableTrenches(trenches), [trenches]);

  const persistSplices = (next: FiberSpliceRecord[]) =>
    onUpdateEnterprise((prev) => ({ ...prev, fiberSplices: next }));
  const persistTrenches = (next: CableTrenchRecord[]) =>
    onUpdateEnterprise((prev) => ({ ...prev, cableTrenches: next }));

  return (
    <div className="space-y-5">
      {/* TIA-598 12-Color Reference Legend */}
      <div className="p-3 rounded-xl border border-surface-border bg-surface-elevated/40 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          Bảng chuẩn 12 màu sợi quang TIA/EIA-598-C (Ống lỏng & Sợi lõi)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TIA598_COLORS.map((c) => (
            <span
              key={c.index}
              style={{ backgroundColor: c.hex, color: c.textHex }}
              className="px-2 py-0.5 rounded-md text-[10.5px] font-bold border border-black/15"
            >
              {c.index}. {c.nameVi}
            </span>
          ))}
        </div>
      </div>

      {/* Section A: Fiber Splicing Matrix (HanCapK899) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cable className="w-4.5 h-4.5 text-brand-400" />
            <div>
              <h3 className="text-xs font-bold text-ink-primary">
                Bảng Hàn nối Cáp quang Chi tiết (Chuẩn HanCapK899)
              </h3>
              <div className="text-[11px] text-ink-muted">
                Tổng mối hàn: <b>{spliceSummary.totalSplicedCores}</b> · Đã đo OTDR: <b>{spliceSummary.testedCount}/{spliceSummary.totalRows}</b> · Suy hao TB: <b>{spliceSummary.avgLossDb} dB</b>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const n = splices.length + 1;
                persistSplices([
                  ...splices,
                  {
                    id: `spl-${Date.now().toString(36)}`,
                    rootOdf: 'PHÒNG SERVER ODF 96-1',
                    rootCoreIndex: n,
                    branchOdf: 'ODF 24-1',
                    branchCoreIndex: n,
                    poleCode: `C${String(n).padStart(2, '0')}`,
                    cameraCode: `VT${String(n).padStart(2, '0')}-C01`,
                    fiberCount: 2,
                    tubeColorIndex: Math.floor((n - 1) / 12) + 1,
                    coreColorIndex: ((n - 1) % 12) + 1,
                    spliceLossDb: 0.05,
                    status: 'planned',
                  },
                ]);
              }}
              className="h-7 px-2.5 rounded-lg border border-brand-500/40 bg-brand-500/10 hover:bg-brand-600 text-brand-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm mối hàn</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportFiberSplicesXlsx(splices, enterprise.siteUnitCode);
                showToast('Đã xuất Excel Bảng hàn nối cáp quang (.xlsx)');
              }}
              className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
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
                <th className="py-2 px-2">ODF Gốc</th>
                <th className="py-2 px-2 w-16">Sợi</th>
                <th className="py-2 px-2">ODF Nhánh</th>
                <th className="py-2 px-2 w-24">Màu sợi</th>
                <th className="py-2 px-2 w-20">Cột</th>
                <th className="py-2 px-2 w-24">Mã Cam</th>
                <th className="py-2 px-2 w-20">Suy hao</th>
                <th className="py-2 px-2 w-28">Trạng thái</th>
                <th className="py-2 px-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border/60">
              {splices.map((sp) => {
                const colInfo = getTia598Color(sp.coreColorIndex);
                return (
                  <tr key={sp.id} className="hover:bg-surface-elevated/35">
                    <td className="p-1.5">
                      <input
                        value={sp.rootOdf}
                        onChange={(e) =>
                          persistSplices(splices.map((s) => (s.id === sp.id ? { ...s, rootOdf: e.target.value } : s)))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min={1}
                        max={96}
                        value={sp.rootCoreIndex}
                        onChange={(e) => {
                          const v = Math.max(1, Number(e.target.value) || 1);
                          persistSplices(
                            splices.map((s) =>
                              s.id === sp.id
                                ? { ...s, rootCoreIndex: v, coreColorIndex: ((v - 1) % 12) + 1 }
                                : s
                            )
                          );
                        }}
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-center font-mono text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={sp.branchOdf}
                        onChange={(e) =>
                          persistSplices(splices.map((s) => (s.id === sp.id ? { ...s, branchOdf: e.target.value } : s)))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <span
                        style={{ backgroundColor: colInfo.hex, color: colInfo.textHex }}
                        className="inline-block px-2 py-0.5 rounded text-[10.5px] font-bold"
                      >
                        {colInfo.index}. {colInfo.nameVi}
                      </span>
                    </td>
                    <td className="p-1.5">
                      <input
                        value={sp.poleCode}
                        onChange={(e) =>
                          persistSplices(splices.map((s) => (s.id === sp.id ? { ...s, poleCode: e.target.value } : s)))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={sp.cameraCode}
                        onChange={(e) =>
                          persistSplices(splices.map((s) => (s.id === sp.id ? { ...s, cameraCode: e.target.value } : s)))
                        }
                        className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={sp.spliceLossDb ?? 0}
                        onChange={(e) =>
                          persistSplices(
                            splices.map((s) => (s.id === sp.id ? { ...s, spliceLossDb: Number(e.target.value) } : s))
                          )
                        }
                        className={`w-full h-7 px-1.5 rounded border text-center font-mono text-[11px] ${
                          (sp.spliceLossDb ?? 0) > 0.15
                            ? 'border-rose-500 text-rose-400 bg-rose-500/10'
                            : 'border-surface-border bg-surface-panel'
                        }`}
                      />
                    </td>
                    <td className="p-1.5">
                      <select
                        value={sp.status}
                        onChange={(e) =>
                          persistSplices(
                            splices.map((s) =>
                              s.id === sp.id ? { ...s, status: e.target.value as FiberSpliceRecord['status'] } : s
                            )
                          )
                        }
                        className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                      >
                        <option value="planned">Kế hoạch</option>
                        <option value="spliced">Đã hàn</option>
                        <option value="tested_otdr">Đã đo OTDR</option>
                      </select>
                    </td>
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => persistSplices(splices.filter((s) => s.id !== sp.id))}
                        className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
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

      {/* Section B: Cable Trench & HDPE Conduit Schedule */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-ink-primary">
              Bảng Chi tiết Tuyến cáp, Ống HDPE, Hố ga & Cột (TH chi tiết tuyến cáp)
            </h3>
            <div className="text-[11px] text-ink-muted">
              Thiết kế: <b>{trenchSummary.totalDesignMeters} m</b> · Thực tế: <b>{trenchSummary.totalActualMeters} m</b> · Hố ga: <b>{trenchSummary.totalManholes}</b> · Cột: <b>{trenchSummary.totalPoles}</b>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                persistTrenches([
                  ...trenches,
                  {
                    id: `tr-${Date.now().toString(36)}`,
                    siteLabel: enterprise.siteUnitCode || 'Khu vực',
                    routeSegment: `Đoạn tuyến ${trenches.length + 1}`,
                    conduitType: 'Ống HDPE D50/40',
                    trenchType: 'Đào đất rãnh cáp',
                    designMeters: 100,
                    actualMeters: 100,
                    manholeCount: 1,
                    poleCount: 2,
                    status: 'planned',
                  },
                ])
              }
              className="h-7 px-2.5 rounded-lg border border-brand-500/40 bg-brand-500/10 hover:bg-brand-600 text-brand-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm đoạn tuyến</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportCableTrenchesXlsx(trenches, enterprise.siteUnitCode);
                showToast('Đã xuất Excel Tổng hợp chi tiết tuyến cáp (.xlsx)');
              }}
              className="h-7 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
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
                <th className="py-2 px-2">Đoạn tuyến</th>
                <th className="py-2 px-2 w-36">Loại ống</th>
                <th className="py-2 px-2 w-36">Biện pháp</th>
                <th className="py-2 px-2 w-20">TK (m)</th>
                <th className="py-2 px-2 w-20">TT (m)</th>
                <th className="py-2 px-2 w-16">Hố ga</th>
                <th className="py-2 px-2 w-16">Cột</th>
                <th className="py-2 px-2 w-28">Trạng thái</th>
                <th className="py-2 px-2 w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border/60">
              {trenches.map((tr) => (
                <tr key={tr.id} className="hover:bg-surface-elevated/35">
                  <td className="p-1.5">
                    <input
                      value={tr.routeSegment}
                      onChange={(e) =>
                        persistTrenches(trenches.map((t) => (t.id === tr.id ? { ...t, routeSegment: e.target.value } : t)))
                      }
                      className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <select
                      value={tr.conduitType}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) =>
                            t.id === tr.id ? { ...t, conduitType: e.target.value as CableTrenchRecord['conduitType'] } : t
                          )
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                    >
                      <option value="Ống HDPE D40/30">Ống HDPE D40/30</option>
                      <option value="Ống HDPE D50/40">Ống HDPE D50/40</option>
                      <option value="Ống HDPE D65/50">Ống HDPE D65/50</option>
                      <option value="Ống thép IMC">Ống thép IMC</option>
                      <option value="Đi nổi cột/tường">Đi nổi cột/tường</option>
                    </select>
                  </td>
                  <td className="p-1.5">
                    <select
                      value={tr.trenchType}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) =>
                            t.id === tr.id ? { ...t, trenchType: e.target.value as CableTrenchRecord['trenchType'] } : t
                          )
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                    >
                      <option value="Đào đất rãnh cáp">Đào đất rãnh cáp</option>
                      <option value="Cắt bê tông">Cắt bê tông</option>
                      <option value="Khoan qua đường">Khoan qua đường</option>
                      <option value="Đi trên máng/cột">Đi trên máng/cột</option>
                    </select>
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      value={tr.designMeters}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) => (t.id === tr.id ? { ...t, designMeters: Number(e.target.value) || 0 } : t))
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-right font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      value={tr.actualMeters}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) => (t.id === tr.id ? { ...t, actualMeters: Number(e.target.value) || 0 } : t))
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-right font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      value={tr.manholeCount}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) => (t.id === tr.id ? { ...t, manholeCount: Number(e.target.value) || 0 } : t))
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-center font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      value={tr.poleCount}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) => (t.id === tr.id ? { ...t, poleCount: Number(e.target.value) || 0 } : t))
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-center font-mono text-[11px]"
                    />
                  </td>
                  <td className="p-1.5">
                    <select
                      value={tr.status}
                      onChange={(e) =>
                        persistTrenches(
                          trenches.map((t) =>
                            t.id === tr.id ? { ...t, status: e.target.value as CableTrenchRecord['status'] } : t
                          )
                        )
                      }
                      className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                    >
                      <option value="planned">Kế hoạch</option>
                      <option value="excavated">Đã đào rãnh</option>
                      <option value="conduit_laid">Đã đặt ống</option>
                      <option value="restored">Đã hoàn trả</option>
                    </select>
                  </td>
                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => persistTrenches(trenches.filter((t) => t.id !== tr.id))}
                      className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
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

export const FieldReportsAndVehiclesTab: React.FC<TabSharedProps> = ({
  project,
  enterprise,
  onUpdateEnterprise,
  showToast,
}) => {
  const [subTab, setSubTab] = useState<'attendance' | 'reports' | 'vehicles'>('attendance');
  const attendance = enterprise.attendanceLogs ?? [];
  const reports = enterprise.weeklyReports ?? [];
  const vehicles = enterprise.vehiclePasses ?? [];

  const today = new Date().toISOString().slice(0, 10);
  const [attName, setAttName] = useState(enterprise.personnel?.[0]?.fullName ?? '');
  const [attDate, setAttDate] = useState(today);
  const [attUnits, setAttUnits] = useState(1);
  const [attOt, setAttOt] = useState(0);

  const [repType, setRepType] = useState<'weekly' | 'daily'>('weekly');
  const [repTitle, setRepTitle] = useState(`Báo cáo tiến độ tuần tại ${enterprise.siteUnitCode}`);
  const [repPeriod, setRepPeriod] = useState('Tuần 18');
  const [repDone, setRepDone] = useState('- Kéo cáp quang, lắp cột camera và đấu nối ODF theo đúng tiến độ.\n- Hoàn thiện tiếp địa và đo kiểm thông mạch.');
  const [repIssues, setRepIssues] = useState('- Không phát sinh vướng mắc lớn.');
  const [repNext, setRepNext] = useState('- Tiếp tục hàn nối quang, cấu hình IP/OSD và chạy thử hệ thống.');

  const vehInputRef = useRef<HTMLInputElement>(null);

  const attSummary = useMemo(() => summarizeAttendanceByPerson(attendance), [attendance]);

  const handleImportVehiclesXlsx = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      const imported = parseVehiclePassesFromSheetRows(rawRows);
      if (imported.length === 0) {
        showToast('Không tìm thấy dòng biển số xe hợp lệ trong file Excel.');
        return;
      }
      onUpdateEnterprise((prev) => ({
        ...prev,
        vehiclePasses: [...imported, ...(prev.vehiclePasses ?? [])],
      }));
      showToast(`Đã nạp ${imported.length} biển số xe từ ${file.name}!`);
    } catch {
      showToast('Không đọc được file Excel danh sách biển số xe.');
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={vehInputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportVehiclesXlsx(f);
          e.target.value = '';
        }}
      />

      {/* Clean Sub-tab Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-surface-border pb-2.5">
        {[
          { id: 'attendance' as const, label: `Chấm công Công trường (${attendance.length})`, icon: Clock },
          { id: 'reports' as const, label: `Báo cáo Ngày / Tuần có ảnh (${reports.length})`, icon: FileText },
          { id: 'vehicles' as const, label: `Biển số xe & Vé tháng ANPR (${vehicles.length})`, icon: Car },
        ].map((st) => {
          const Icon = st.icon;
          const active = subTab === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setSubTab(st.id)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-elevated/60 text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{st.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-tab 1: Attendance */}
      {subTab === 'attendance' && (
        <div className="space-y-3">
          <div className="p-3 rounded-xl border border-surface-border bg-surface-elevated/40 flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-[10.5px] text-ink-muted mb-1">Ngày</label>
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
              />
            </div>
            <div className="flex-1 min-w-[160px]">
              <label className="block text-[10.5px] text-ink-muted mb-1">Họ và tên nhân sự</label>
              <input
                list="kubo-personnel-list"
                value={attName}
                onChange={(e) => setAttName(e.target.value)}
                placeholder="Nhập hoặc chọn nhân sự..."
                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs"
              />
              <datalist id="kubo-personnel-list">
                {(enterprise.personnel ?? []).map((p) => (
                  <option key={p.id} value={p.fullName} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-[10.5px] text-ink-muted mb-1">Số công</label>
              <input
                type="number"
                step="0.5"
                min={0.5}
                max={2}
                value={attUnits}
                onChange={(e) => setAttUnits(Number(e.target.value) || 1)}
                className="w-20 h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs text-center"
              />
            </div>
            <div>
              <label className="block text-[10.5px] text-ink-muted mb-1">Tăng ca (h)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={12}
                value={attOt}
                onChange={(e) => setAttOt(Number(e.target.value) || 0)}
                className="w-20 h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs text-center"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (!attName.trim()) return;
                const rec: AttendanceRecord = {
                  id: `att-${Date.now().toString(36)}`,
                  dateIso: attDate,
                  personnelName: attName.trim(),
                  crewLocation: enterprise.siteUnitCode,
                  startTime: '07:30',
                  endTime: '17:00',
                  workUnits: attUnits,
                  overtimeHours: attOt,
                };
                onUpdateEnterprise((p) => ({
                  ...p,
                  attendanceLogs: [rec, ...(p.attendanceLogs ?? [])],
                }));
                showToast(`Đã chấm ${attUnits} công cho ${attName.trim()}`);
              }}
              className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Chấm công</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportAttendanceXlsx(attendance, enterprise.siteUnitCode);
                showToast('Đã xuất Excel Bảng chấm công & Tổng hợp công (.xlsx)');
              }}
              className="h-8 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Xuất Excel</span>
            </button>
          </div>

          {attSummary.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {attSummary.map((s) => (
                <div key={s.personnelName} className="p-2.5 rounded-xl border border-surface-border bg-surface-panel">
                  <div className="text-xs font-bold text-ink-primary truncate">{s.personnelName}</div>
                  <div className="text-[11px] text-ink-muted mt-0.5">
                    Tổng: <b className="text-emerald-400">{s.totalWorkUnits} công</b> · OT: <b>{s.totalOvertimeHours}h</b> ({s.daysLogged} ngày)
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-surface-border overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-surface-elevated/80 border-b border-surface-border text-[11px] text-ink-muted">
                  <th className="py-2 px-2.5">Ngày</th>
                  <th className="py-2 px-2.5">Họ và tên</th>
                  <th className="py-2 px-2.5">Giờ làm</th>
                  <th className="py-2 px-2.5 text-center">Số công</th>
                  <th className="py-2 px-2.5 text-center">Tăng ca</th>
                  <th className="py-2 px-2.5 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border/60">
                {attendance.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-ink-muted">
                      Chưa có bản ghi chấm công nào.
                    </td>
                  </tr>
                ) : (
                  attendance.map((a) => (
                    <tr key={a.id} className="hover:bg-surface-elevated/35">
                      <td className="py-1.5 px-2.5 font-mono">{a.dateIso}</td>
                      <td className="py-1.5 px-2.5 font-semibold">{a.personnelName}</td>
                      <td className="py-1.5 px-2.5 font-mono text-ink-muted">
                        {a.startTime} – {a.endTime}
                      </td>
                      <td className="py-1.5 px-2.5 text-center font-bold text-emerald-400">{a.workUnits}</td>
                      <td className="py-1.5 px-2.5 text-center">{a.overtimeHours}h</td>
                      <td className="py-1.5 px-2.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              attendanceLogs: (p.attendanceLogs ?? []).filter((x) => x.id !== a.id),
                            }))
                          }
                          className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Daily / Weekly Progress Reports with Photos */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl border border-surface-border bg-surface-elevated/40 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={repType}
                onChange={(e) => setRepType(e.target.value as 'weekly' | 'daily')}
                className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
              >
                <option value="weekly">Báo cáo Tuần có ảnh</option>
                <option value="daily">Báo cáo Công tác Ngày</option>
              </select>
              <input
                value={repPeriod}
                onChange={(e) => setRepPeriod(e.target.value)}
                placeholder="VD: Tuần 18 (03/10 - 09/10/2026)"
                className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs"
              />
              <input
                value={repTitle}
                onChange={(e) => setRepTitle(e.target.value)}
                placeholder="Tiêu đề báo cáo..."
                className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10.5px] text-ink-muted mb-1">1. Công việc đã hoàn thành</label>
                <textarea
                  rows={3}
                  value={repDone}
                  onChange={(e) => setRepDone(e.target.value)}
                  className="w-full p-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-ink-muted mb-1">2. Khó khăn & Kiến nghị</label>
                <textarea
                  rows={3}
                  value={repIssues}
                  onChange={(e) => setRepIssues(e.target.value)}
                  className="w-full p-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-ink-muted mb-1">3. Kế hoạch tiếp theo</label>
                <textarea
                  rows={3}
                  value={repNext}
                  onChange={(e) => setRepNext(e.target.value)}
                  className="w-full p-2 rounded-lg border border-surface-border bg-surface-panel text-xs"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-ink-muted flex items-center gap-1">
                <Camera className="w-3.5 h-3.5 text-sky-400" />
                Tự động đính kèm ảnh từ Nhật ký hiện trường ({enterprise.fieldLogs?.length ?? 0} ảnh sẵn có)
              </span>
              <button
                type="button"
                onClick={() => {
                  const rec: WeeklyReportRecord = {
                    id: `rep-${Date.now().toString(36)}`,
                    reportType: repType,
                    title: repTitle.trim() || 'Báo cáo tiến độ',
                    periodLabel: repPeriod.trim() || today,
                    dateIso: today,
                    crewLocation: enterprise.siteUnitCode,
                    authorName: enterprise.personnel?.[0]?.fullName || 'Chỉ huy trưởng công trường',
                    completedWork: repDone,
                    issuesAndProposals: repIssues,
                    nextPlan: repNext,
                    workerCount: Math.max(1, enterprise.personnel?.length ?? 4),
                    progressPercent: 75,
                  };
                  onUpdateEnterprise((p) => ({
                    ...p,
                    weeklyReports: [rec, ...(p.weeklyReports ?? [])],
                  }));
                  const html = buildWeeklyReportHtml(rec, project, enterprise);
                  downloadWordDocument(html, `BaoCao_${rec.periodLabel}_${enterprise.siteUnitCode}`);
                  showToast('Đã lưu & tải file Word (.doc) Báo cáo tiến độ có ảnh!');
                }}
                className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Lưu & Xuất Word (.doc)</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {reports.map((rep) => (
              <div
                key={rep.id}
                className="p-3 rounded-xl border border-surface-border bg-surface-panel flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-bold text-ink-primary">{rep.title}</div>
                  <div className="text-[11px] text-ink-muted">
                    {rep.periodLabel} · {rep.dateIso} · {rep.workerCount} nhân sự · Tiến độ {rep.progressPercent}%
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      downloadWordDocument(
                        buildWeeklyReportHtml(rep, project, enterprise),
                        `BaoCao_${rep.periodLabel}_${enterprise.siteUnitCode}`
                      );
                      showToast('Đã tải lại file Word báo cáo.');
                    }}
                    className="h-7 px-2.5 rounded-md bg-brand-600/15 hover:bg-brand-600 text-brand-400 hover:text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>.doc</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => printDocumentHtml(buildWeeklyReportHtml(rep, project, enterprise))}
                    className="h-7 px-2.5 rounded-md border border-surface-border hover:bg-surface-elevated text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    <span>In PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateEnterprise((p) => ({
                        ...p,
                        weeklyReports: (p.weeklyReports ?? []).filter((x) => x.id !== rep.id),
                      }))
                    }
                    className="p-1.5 text-ink-muted hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Vehicle Plates & ANPR Monthly Passes */}
      {subTab === 'vehicles' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-ink-muted flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>
                Đang quản lý <b className="text-ink-primary">{vehicles.length}</b> biển số xe (tương thích file{' '}
                <code>danh sách Biển số xe.xlsx</code> & <code>DanhSachVeThang</code>)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => vehInputRef.current?.click()}
                className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Nhập Excel Biển số xe</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateEnterprise((p) => ({
                    ...p,
                    vehiclePasses: [
                      {
                        id: `veh-${Date.now().toString(36)}`,
                        plateNumber: '29A-000.00',
                        ownerName: 'Cán bộ đơn vị',
                        unitDepartment: 'Ban HC-KT',
                        vehicleType: 'Ô tô',
                        cardCode: `CARD-${String((p.vehiclePasses?.length ?? 0) + 1).padStart(3, '0')}`,
                        passType: 'Nội bộ đơn vị',
                        status: 'active',
                      },
                      ...(p.vehiclePasses ?? []),
                    ],
                  }))
                }
                className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm xe</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportVehiclePassesXlsx(vehicles, enterprise.siteUnitCode);
                  showToast('Đã xuất Excel Danh sách Biển số xe & Vé tháng (.xlsx)');
                }}
                className="h-8 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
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
                  <th className="py-2 px-2">Biển số xe</th>
                  <th className="py-2 px-2">Họ tên chủ xe</th>
                  <th className="py-2 px-2">Bộ phận / Đơn vị</th>
                  <th className="py-2 px-2 w-28">Loại xe</th>
                  <th className="py-2 px-2 w-28">Mã thẻ từ</th>
                  <th className="py-2 px-2 w-28">Trạng thái</th>
                  <th className="py-2 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border/60">
                {vehicles.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-ink-muted">
                      Chưa có biển số xe. Bấm <b>Nhập Excel Biển số xe</b> hoặc <b>Thêm xe</b>.
                    </td>
                  </tr>
                ) : (
                  vehicles.map((v) => (
                    <tr key={v.id} className="hover:bg-surface-elevated/35">
                      <td className="p-1.5">
                        <input
                          value={v.plateNumber}
                          onChange={(e) =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.map((x) =>
                                x.id === v.id ? { ...x, plateNumber: e.target.value.toUpperCase() } : x
                              ),
                            }))
                          }
                          className="w-28 h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono font-bold text-brand-400 text-[11px]"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={v.ownerName}
                          onChange={(e) =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.map((x) =>
                                x.id === v.id ? { ...x, ownerName: e.target.value } : x
                              ),
                            }))
                          }
                          className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          value={v.unitDepartment}
                          onChange={(e) =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.map((x) =>
                                x.id === v.id ? { ...x, unitDepartment: e.target.value } : x
                              ),
                            }))
                          }
                          className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel text-[11px]"
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={v.vehicleType}
                          onChange={(e) =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.map((x) =>
                                x.id === v.id
                                  ? { ...x, vehicleType: e.target.value as VehiclePassRecord['vehicleType'] }
                                  : x
                              ),
                            }))
                          }
                          className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                        >
                          <option value="Ô tô">Ô tô</option>
                          <option value="Xe máy">Xe máy</option>
                          <option value="Xe chuyên dụng">Xe chuyên dụng</option>
                        </select>
                      </td>
                      <td className="p-1.5">
                        <input
                          value={v.cardCode}
                          onChange={(e) =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.map((x) =>
                                x.id === v.id ? { ...x, cardCode: e.target.value } : x
                              ),
                            }))
                          }
                          className="w-full h-7 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[11px]"
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={v.status}
                          onChange={(e) =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.map((x) =>
                                x.id === v.id
                                  ? { ...x, status: e.target.value as VehiclePassRecord['status'] }
                                  : x
                              ),
                            }))
                          }
                          className="w-full h-7 px-1 rounded border border-surface-border bg-surface-panel text-[11px]"
                        >
                          <option value="active">Hoạt động</option>
                          <option value="revoked">Thu hồi</option>
                        </select>
                      </td>
                      <td className="p-1.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateEnterprise((p) => ({
                              ...p,
                              vehiclePasses: p.vehiclePasses.filter((x) => x.id !== v.id),
                            }))
                          }
                          className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
