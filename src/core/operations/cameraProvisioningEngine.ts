import * as XLSX from '@e965/xlsx';
import type {
  CameraProvisioningRecord,
  InfraDeviceElement,
  KuboProject,
} from '../schema/kuboSchema';

export interface MapLocalticonEntry {
  ControlId: string;
  RelativeX: number;
  RelativeY: number;
  name: string;
}

export interface CameraConflictReport {
  duplicateIps: Set<string>;
  duplicateNewIps: Set<string>;
  duplicateMacs: Set<string>;
  duplicateSerials: Set<string>;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectBrandFromDeviceType(deviceType: string): string {
  const up = deviceType.toUpperCase();
  if (up.startsWith('DG-') || up.includes('DIGICAM')) return 'DigiCam';
  if (up.startsWith('DS-') || up.includes('HIK')) return 'Hikvision';
  if (up.startsWith('DH-') || up.startsWith('IPC-') || up.includes('DAHUA')) return 'Dahua';
  if (up.includes('UNV') || up.includes('UNIVIEW')) return 'Uniview';
  if (up.includes('AXIS')) return 'Axis';
  return 'ONVIF / IP';
}

export function generateRtspUrls(
  ip: string,
  brand: string,
  username = 'admin',
  password = ''
): { main: string; sub: string } {
  const cleanIp = ip.trim();
  if (!cleanIp) return { main: '', sub: '' };
  const cred = password ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : `${encodeURIComponent(username)}@`;
  const b = brand.toLowerCase();
  if (b.includes('dahua')) {
    return {
      main: `rtsp://${cred}${cleanIp}:554/cam/realmonitor?channel=1&subtype=0`,
      sub: `rtsp://${cred}${cleanIp}:554/cam/realmonitor?channel=1&subtype=1`,
    };
  }
  if (b.includes('uniview') || b.includes('unv')) {
    return {
      main: `rtsp://${cred}${cleanIp}:554/media/video1`,
      sub: `rtsp://${cred}${cleanIp}:554/media/video2`,
    };
  }
  // Hikvision / DigiCam standard ISAPI RTSP
  return {
    main: `rtsp://${cred}${cleanIp}:554/Streaming/Channels/101`,
    sub: `rtsp://${cred}${cleanIp}:554/Streaming/Channels/102`,
  };
}

/** Parse standard SADP CSV (e.g. X265-SADP.csv) into CameraProvisioningRecord[] */
export function parseSadpCsv(csvText: string): CameraProvisioningRecord[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const col = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const idxIndex = col(['index', 'stt']);
  const idxType = col(['device type', 'model', 'loại']);
  const idxIp = col(['ipv4 address', 'ip address', 'ip']);
  const idxMask = col(['subnet mask', 'mask']);
  const idxGw = col(['ipv4 gateway', 'gateway']);
  const idxHttp = col(['http port']);
  const idxSdk = col(['port']);
  const idxSerial = col(['serial']);
  const idxMac = col(['mac']);
  const idxFw = col(['software version', 'firmware']);

  const records: CameraProvisioningRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    if (cells.length < 3) continue;
    const deviceType = (idxType >= 0 ? cells[idxType] : cells[1]) || 'IP-CAMERA';
    const currentIp = (idxIp >= 0 ? cells[idxIp] : '') || '';
    if (!currentIp && !deviceType) continue;
    const brand = detectBrandFromDeviceType(deviceType);
    const lastOctet = currentIp.split('.')[3] || String(i);
    const rtsp = generateRtspUrls(currentIp, brand);
    records.push({
      id: `cam-sadp-${i}-${Date.now().toString(36)}`,
      index: Number(idxIndex >= 0 ? cells[idxIndex] : i) || i,
      deviceType,
      brand,
      currentIp,
      subnetMask: (idxMask >= 0 ? cells[idxMask] : '255.255.255.0') || '255.255.255.0',
      gateway: (idxGw >= 0 ? cells[idxGw] : '') || '',
      httpPort: Number(idxHttp >= 0 ? cells[idxHttp] : 80) || 80,
      sdkPort: Number(idxSdk >= 0 ? cells[idxSdk] : 8000) || 8000,
      macAddress: (idxMac >= 0 ? cells[idxMac] : '') || '',
      serialNumber: (idxSerial >= 0 ? cells[idxSerial] : '') || '',
      firmwareVersion: (idxFw >= 0 ? cells[idxFw] : '') || '',
      poleCode: `C${lastOctet.padStart(2, '0')}`,
      osdName: `CAM-${lastOctet.padStart(2, '0')}`,
      rtspMain: rtsp.main,
      rtspSub: rtsp.sub,
      onvifEnabled: true,
      status: 'discovered',
    });
  }
  return records;
}

export function exportSadpCsv(rows: CameraProvisioningRecord[]): string {
  const header = [
    'Index',
    'Device Type',
    'Status',
    'Port',
    'IPv4 Address',
    'Software Version',
    'IPv4 Gateway',
    'HTTP Port',
    'Device Serial Number',
    'Subnet Mask',
    'MAC Address',
    'OSD Name',
    'Target IP',
  ];
  const escapeCsv = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map((r, i) =>
    [
      String(r.index || i + 1).padStart(3, '0'),
      r.deviceType,
      'Active',
      r.sdkPort || 8000,
      r.newIp || r.currentIp,
      r.firmwareVersion || '',
      r.gateway,
      r.httpPort || 80,
      r.serialNumber,
      r.subnetMask || '255.255.255.0',
      r.macAddress,
      r.newOsdName || r.osdName,
      r.newIp || '',
    ]
      .map(escapeCsv)
      .join(',')
  );
  return [header.join(','), ...body].join('\n');
}

/** Parse MyToolCamera JSON export (mytoolcamera-data.json) */
export function parseMyToolCameraJson(jsonText: string): CameraProvisioningRecord[] {
  const parsed = JSON.parse(jsonText) as {
    projects?: Array<{ name?: string; cameras?: Array<Record<string, unknown>> }>;
    cameras?: Array<Record<string, unknown>>;
  };
  const rawCams: Array<Record<string, unknown>> = [];
  if (Array.isArray(parsed.cameras)) {
    rawCams.push(...parsed.cameras);
  }
  if (Array.isArray(parsed.projects)) {
    for (const proj of parsed.projects) {
      if (Array.isArray(proj.cameras)) rawCams.push(...proj.cameras);
    }
  }
  return rawCams.map((c, idx) => {
    const ip = String(c.ip ?? c.displayIp ?? '');
    const model = String(c.model ?? c.name ?? 'IP-CAMERA');
    const brand = String(c.brand ?? detectBrandFromDeviceType(model));
    const rtsp = generateRtspUrls(ip, brand);
    return {
      id: String(c.id ?? `cam-mtc-${idx + 1}`),
      index: idx + 1,
      deviceType: model,
      brand,
      currentIp: ip,
      newIp: c.customNewIp ? String(c.customNewIp) : undefined,
      subnetMask: String(c.subnetMask ?? '255.255.255.0'),
      gateway: String(c.gateway ?? ''),
      httpPort: Number(c.httpPort ?? c.port ?? 80) || 80,
      sdkPort: Number(c.commandPort ?? 8000) || 8000,
      macAddress: String(c.mac ?? ''),
      serialNumber: String(c.serialNumber ?? ''),
      firmwareVersion: String(c.firmwareVersion ?? ''),
      osdName: String(c.osdName ?? c.name ?? `CAM-${idx + 1}`),
      newOsdName: c.newOsdName ? String(c.newOsdName) : undefined,
      rtspMain: String(c.rtspMain ?? rtsp.main),
      rtspSub: String(c.rtspSub ?? rtsp.sub),
      trackingEnabled: Boolean(c.trackingEnabled),
      motionEnabled: Boolean(c.motionEnabled),
      onvifEnabled: c.onvifSupported !== false,
      status: 'discovered',
    };
  });
}

/** Export Kubo camera provisioning plan into MyToolCamera JSON format */
export function exportMyToolCameraJson(
  rows: CameraProvisioningRecord[],
  projectName: string
): string {
  const payload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    projects: [
      {
        id: 'kubo-export',
        name: projectName,
        updatedAt: new Date().toISOString(),
        cameras: rows.map((r) => ({
          id: r.id,
          ip: r.currentIp,
          port: r.httpPort || 80,
          httpPort: r.httpPort || 80,
          commandPort: r.sdkPort || 8000,
          name: r.osdName,
          model: r.deviceType,
          brand: r.brand,
          serialNumber: r.serialNumber,
          firmwareVersion: r.firmwareVersion || '',
          mac: r.macAddress,
          subnetMask: r.subnetMask || '255.255.255.0',
          gateway: r.gateway,
          osdName: r.osdName,
          newOsdName: r.newOsdName || r.osdName,
          customNewIp: r.newIp || r.currentIp,
          rtspMain: r.rtspMain || '',
          rtspSub: r.rtspSub || '',
          trackingEnabled: Boolean(r.trackingEnabled),
          motionEnabled: Boolean(r.motionEnabled),
          onvifSupported: r.onvifEnabled !== false,
        })),
      },
    ],
    history: [],
  };
  return JSON.stringify(payload, null, 2);
}

/** Parse DigiCam / iVMS Map_Localticon_*.json */
export function parseMapLocalticonJson(jsonText: string): MapLocalticonEntry[] {
  const parsed = JSON.parse(jsonText);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      ControlId: String((item as Record<string, unknown>).ControlId ?? '').trim(),
      RelativeX: Number((item as Record<string, unknown>).RelativeX ?? 0) || 0,
      RelativeY: Number((item as Record<string, unknown>).RelativeY ?? 0) || 0,
      name: String((item as Record<string, unknown>).name ?? '').trim(),
    }));
}

/** Convert DigiCam Map_Localticon entries into Site 2D/3D devices & camera provisioning rows */
export function convertMapLocalticonToSiteDevices(
  entries: MapLocalticonEntry[],
  mapWidthMeters = 200,
  mapHeightMeters = 140
): { devices: InfraDeviceElement[]; cameraRows: CameraProvisioningRecord[] } {
  if (entries.length === 0) return { devices: [], cameraRows: [] };
  const maxX = Math.max(1000, ...entries.map((e) => e.RelativeX));
  const maxY = Math.max(800, ...entries.map((e) => e.RelativeY));

  const devices: InfraDeviceElement[] = [];
  const cameraRows: CameraProvisioningRecord[] = [];

  entries.forEach((entry, idx) => {
    const x = Math.round(((entry.RelativeX / maxX - 0.5) * mapWidthMeters) * 100) / 100;
    const y = Math.round(((entry.RelativeY / maxY - 0.5) * mapHeightMeters) * 100) / 100;
    const id = `dev-map-${idx + 1}-${Date.now().toString(36)}`;
    const code = entry.name || `C${String(idx + 1).padStart(2, '0')}`;
    const isServer = /máy chủ|server|vận hành|trực/i.test(code);
    const isGate = /cổng|barie|anpr/i.test(code);
    devices.push({
      id,
      type: isServer ? 'central_cabinet' : isGate ? 'anpr_camera' : 'bullet_camera',
      code,
      name: isServer ? code : `Camera ${code}`,
      position: { x, y },
      elevationOffset: isServer ? 0 : 4.5,
      rotation: 0,
      fovDeg: isServer ? undefined : 78,
      fovRange: isServer ? undefined : 28,
      unitPrice: isServer ? 45000000 : 12500000,
      phase: 'new',
      deployment: {
        assetCode: code,
        ipAddress: entry.ControlId || undefined,
        poleCode: code,
        installStatus: 'installed',
      },
    });
    if (entry.ControlId) {
      const rtsp = generateRtspUrls(entry.ControlId, 'DigiCam');
      cameraRows.push({
        id: `cam-map-${idx + 1}-${Date.now().toString(36)}`,
        index: idx + 1,
        deviceType: isGate ? 'DG-ANPR' : 'DG-GK7C426-T',
        brand: 'DigiCam',
        currentIp: entry.ControlId,
        subnetMask: '255.255.255.0',
        gateway: entry.ControlId.split('.').slice(0, 3).concat('1').join('.'),
        httpPort: 80,
        sdkPort: 8000,
        macAddress: '',
        serialNumber: '',
        poleCode: code,
        osdName: code,
        rtspMain: rtsp.main,
        rtspSub: rtsp.sub,
        relativeX: entry.RelativeX,
        relativeY: entry.RelativeY,
        onvifEnabled: true,
        status: 'planned',
        linkedSiteDeviceId: id,
      });
    }
  });

  return { devices, cameraRows };
}

/** Export Kubo Site devices back to DigiCam Map_Localticon_2k.json (1000x800 normalized coords) */
export function exportSiteDevicesToMapLocalticon(project: KuboProject): MapLocalticonEntry[] {
  const devices = project.site?.devices ?? [];
  if (devices.length === 0) return [];
  const xs = devices.map((d) => d.position.x);
  const ys = devices.map((d) => d.position.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(10, maxX - minX);
  const spanY = Math.max(10, maxY - minY);

  return devices.map((d) => ({
    ControlId: d.deployment?.ipAddress || '',
    RelativeX: Math.round(((d.position.x - minX) / spanX * 900 + 50) * 1e6) / 1e6,
    RelativeY: Math.round(((d.position.y - minY) / spanY * 700 + 50) * 1e6) / 1e6,
    name: d.code || d.name,
  }));
}

export function detectCameraConflicts(rows: CameraProvisioningRecord[]): CameraConflictReport {
  const countMap = (vals: string[]): Set<string> => {
    const counts = new Map<string, number>();
    for (const v of vals) {
      const n = v.trim().toLowerCase();
      if (!n) continue;
      counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [k, c] of counts.entries()) if (c > 1) dups.add(k);
    return dups;
  };
  return {
    duplicateIps: countMap(rows.map((r) => r.currentIp)),
    duplicateNewIps: countMap(rows.map((r) => r.newIp || r.currentIp)),
    duplicateMacs: countMap(rows.map((r) => r.macAddress)),
    duplicateSerials: countMap(rows.map((r) => r.serialNumber)),
  };
}

/** Batch IP Planner (matches MyToolCamera sequential + keep_last_octet modes) */
export function planBatchCameraIps(
  rows: CameraProvisioningRecord[],
  config: {
    mode: 'sequential' | 'keep_last_octet';
    basePrefix3: string; // e.g. '192.168.22'
    startHost: number; // e.g. 11
    subnetMask: string;
    gateway: string;
  }
): CameraProvisioningRecord[] {
  const prefix = config.basePrefix3.replace(/\.+$/, '');
  return rows.map((row, idx) => {
    let host = config.startHost + idx;
    if (config.mode === 'keep_last_octet') {
      const curLast = Number(row.currentIp.split('.')[3]);
      if (Number.isFinite(curLast) && curLast >= 1 && curLast <= 254) {
        host = curLast;
      }
    }
    host = Math.max(1, Math.min(254, host));
    const nextIp = `${prefix}.${host}`;
    const rtsp = generateRtspUrls(nextIp, row.brand);
    return {
      ...row,
      newIp: nextIp,
      subnetMask: config.subnetMask || row.subnetMask,
      gateway: config.gateway || row.gateway,
      rtspMain: rtsp.main,
      rtspSub: rtsp.sub,
      status: 'planned',
    };
  });
}

/** Batch OSD Naming template (e.g. "{pole}-{brand}-{octet}") */
export function planBatchCameraOsd(
  rows: CameraProvisioningRecord[],
  prefix: string
): CameraProvisioningRecord[] {
  const cleanPrefix = prefix.trim();
  return rows.map((row, idx) => {
    const ip = row.newIp || row.currentIp;
    const octet = ip.split('.')[3] || String(idx + 1);
    const pole = row.poleCode || `C${String(idx + 1).padStart(2, '0')}`;
    const nextOsd = cleanPrefix ? `${cleanPrefix}-${pole}-${octet}` : `${pole}-CAM-${octet}`;
    return {
      ...row,
      newOsdName: nextOsd,
    };
  });
}

/** Export Camera IP & Provisioning Matrix to Excel (.xlsx) */
export function exportCameraPlanXlsx(
  rows: CameraProvisioningRecord[],
  unitCode: string
): void {
  const wb = XLSX.utils.book_new();
  const sheetData = [
    [`BẢNG QUY HOẠCH IP & CẤU HÌNH CAMERA — ${unitCode}`],
    ['STT', 'Vị trí / Cột', 'Loại thiết bị', 'Hãng', 'IP Hiện tại', 'IP Mục tiêu', 'Subnet Mask', 'Gateway', 'MAC', 'Serial Number', 'Tên OSD mới', 'RTSP Main', 'Trạng thái'],
    ...rows.map((r, i) => [
      i + 1,
      r.poleCode || '',
      r.deviceType,
      r.brand,
      r.currentIp,
      r.newIp || r.currentIp,
      r.subnetMask,
      r.gateway,
      r.macAddress,
      r.serialNumber,
      r.newOsdName || r.osdName,
      r.rtspMain || '',
      r.status,
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'QuyHoachCamera');
  XLSX.writeFile(wb, `QuyHoachCamera_LAN_${unitCode || 'Kubo'}.xlsx`);
}

/** Probe optional local MyToolCamera.exe HTTP agent (default http://127.0.0.1:3789) */
export async function probeMyToolCameraAgent(
  baseUrl = 'http://127.0.0.1:3789'
): Promise<{ connected: boolean; interfaces: Array<{ name: string; address: string; subnetCidr: string }>; error?: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/interfaces`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { connected: false, interfaces: [], error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      interfaces?: Array<{ name: string; address: string; subnetCidr: string }>;
    };
    return { connected: true, interfaces: data.interfaces ?? [] };
  } catch (err) {
    return {
      connected: false,
      interfaces: [],
      error: err instanceof Error ? err.message : 'Không kết nối được MyToolCamera Local Agent',
    };
  }
}
