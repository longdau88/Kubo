import * as THREE from 'three';
import type {
  CableRouteType,
  InfraDeviceElement,
  InfraDeviceType,
  PhaseFilter,
  Point2D,
  SiteBuildingGroup,
  SiteDxfSegment,
  SiteMasterplan,
  SiteZoneBuilding,
} from '../schema/kuboSchema';
import { distance2D, polygonArea, roundToMm } from '../geometry/geometryEngine';
import { parseDxfText, type ParsedDxfDocument } from '../models/dxfImporter';

export interface InfraDeviceSpec {
  id: InfraDeviceType;
  name: string;
  shortName: string;
  codePrefix: string;
  category: 'cabinet' | 'camera' | 'sensor' | 'rfid' | 'civil';
  color: string;
  defaultElevation: number;
  defaultPriceVnd: number;
  hasFov?: boolean;
  defaultFovDeg?: number;
  defaultFovRange?: number;
  description: string;
}

export const INFRA_DEVICE_CATALOG: InfraDeviceSpec[] = [
  {
    id: 'network_rack',
    name: 'Tủ Rack mạng',
    shortName: 'Tủ Rack',
    codePrefix: 'RACK',
    category: 'cabinet',
    color: '#0F172A',
    defaultElevation: 0,
    defaultPriceVnd: 12500000,
    description: 'Tủ rack chứa switch quang/PoE phân phối tại từng nhà kho',
  },
  {
    id: 'env_cabinet',
    name: 'Tủ giám sát môi trường',
    shortName: 'Tủ GSMT',
    codePrefix: 'GSMT',
    category: 'cabinet',
    color: '#0284C7',
    defaultElevation: 0,
    defaultPriceVnd: 16800000,
    description: 'Tủ thu thập tín hiệu cảm biến nhiệt độ, độ ẩm, rò khí',
  },
  {
    id: 'central_cabinet',
    name: 'Tủ trung tâm hệ thống kho thông minh',
    shortName: 'Tủ Trung tâm',
    codePrefix: 'TT',
    category: 'cabinet',
    color: '#1E293B',
    defaultElevation: 0,
    defaultPriceVnd: 48000000,
    description: 'Tủ máy chủ trung tâm điều hành toàn phân khu',
  },
  {
    id: 'dome_camera',
    name: 'Camera IP, hình cầu, lắp trong nhà',
    shortName: 'Cam Dome',
    codePrefix: 'CAMD',
    category: 'camera',
    color: '#0EA5E9',
    defaultElevation: 3.4,
    defaultPriceVnd: 8900000,
    hasFov: true,
    defaultFovDeg: 95,
    defaultFovRange: 18,
    description: 'Camera IP bán cầu gắn trần/tường trong nhà kho & hành lang',
  },
  {
    id: 'bullet_camera',
    name: 'Camera IP, hình hộp, lắp ngoài trời',
    shortName: 'Cam Ngoài trời',
    codePrefix: 'CAM',
    category: 'camera',
    color: '#DC2626',
    defaultElevation: 4.5,
    defaultPriceVnd: 14500000,
    hasFov: true,
    defaultFovDeg: 70,
    defaultFovRange: 28,
    description: 'Camera IP thân trụ/hộp chống thời tiết giám sát chu vi & tuyến đường',
  },
  {
    id: 'temp_humidity_sensor',
    name: 'Cảm biến nhiệt độ, độ ẩm',
    shortName: 'CB Nhiệt-Ẩm',
    codePrefix: 'CBND',
    category: 'sensor',
    color: '#10B981',
    defaultElevation: 2.5,
    defaultPriceVnd: 3800000,
    description: 'Cảm biến đo nhiệt độ & độ ẩm bảo quản kho khí tài',
  },
  {
    id: 'gas_sensor',
    name: 'Cảm biến rò khí',
    shortName: 'CB Rò khí',
    codePrefix: 'CBRK',
    category: 'sensor',
    color: '#F59E0B',
    defaultElevation: 2.2,
    defaultPriceVnd: 5600000,
    description: 'Cảm biến cảnh báo rò rỉ khí độc / hóa chất',
  },
  {
    id: 'rfid_reader',
    name: 'Đầu đọc và giải mã tín hiệu RFID',
    shortName: 'Đầu đọc RFID',
    codePrefix: 'RFID',
    category: 'rfid',
    color: '#7C3AED',
    defaultElevation: 2.4,
    defaultPriceVnd: 18500000,
    description: 'Bộ đầu đọc quản lý xuất nhập tự động cửa kho thông minh',
  },
  {
    id: 'rfid_antenna',
    name: 'Anten mở rộng cho đầu đọc RFID',
    shortName: 'Anten RFID',
    codePrefix: 'ANT',
    category: 'rfid',
    color: '#A855F7',
    defaultElevation: 2.8,
    defaultPriceVnd: 5200000,
    description: 'Anten định hướng mở rộng vùng phủ sóng cổng RFID',
  },
  {
    id: 'manhole',
    name: 'Hố ga thao tác kéo cáp',
    shortName: 'Hố ga cáp',
    codePrefix: 'HG',
    category: 'civil',
    color: '#06B6D4',
    defaultElevation: 0,
    defaultPriceVnd: 6500000,
    description: 'Hố ga kỹ thuật kéo & đấu nối rẽ nhánh tuyến cáp quang ngầm',
  },
  {
    id: 'camera_pole_5m',
    name: 'Cột Camera thép mạ kẽm 5m + Tay gá TG-01',
    shortName: 'Cột Cam 5m',
    codePrefix: 'C5',
    category: 'camera',
    color: '#EF4444',
    defaultElevation: 5.0,
    defaultPriceVnd: 18500000,
    hasFov: true,
    defaultFovDeg: 75,
    defaultFovRange: 34,
    description: 'Cột thép mạ kẽm cao 5m, móng bê tông, tủ kỹ thuật cột và tay gá L1500',
  },
  {
    id: 'camera_pole_10m',
    name: 'Cột Camera PTZ tầm cao 10m (TC)',
    shortName: 'Cột PTZ 10m',
    codePrefix: 'C10',
    category: 'camera',
    color: '#B91C1C',
    defaultElevation: 10.0,
    defaultPriceVnd: 34500000,
    hasFov: true,
    defaultFovDeg: 95,
    defaultFovRange: 65,
    description: 'Cột bát giác mạ kẽm cao 10m lắp PTZ tầm cao quan sát toàn khu',
  },
  {
    id: 'anpr_camera',
    name: 'Camera ANPR nhận diện biển số (Cổng ra vào)',
    shortName: 'Cam ANPR',
    codePrefix: 'ANPR',
    category: 'camera',
    color: '#2563EB',
    defaultElevation: 2.2,
    defaultPriceVnd: 22000000,
    hasFov: true,
    defaultFovDeg: 42,
    defaultFovRange: 18,
    description: 'Camera chuyên dụng đọc biển số xe ra vào kết nối phần mềm SPM/HikCentral',
  },
  {
    id: 'barrier_gate',
    name: 'Barie tự động kiểm soát xe ra vào',
    shortName: 'Barie xe',
    codePrefix: 'BAR',
    category: 'civil',
    color: '#F97316',
    defaultElevation: 0,
    defaultPriceVnd: 28500000,
    description: 'Thanh chắn barie tự động cần 4–6m tích hợp vòng từ & cảm biến an toàn',
  },
  {
    id: 'guard_booth',
    name: 'Bốt gác bảo vệ / Trực kiểm soát cổng',
    shortName: 'Bốt gác',
    codePrefix: 'BG',
    category: 'civil',
    color: '#0D9488',
    defaultElevation: 0,
    defaultPriceVnd: 42000000,
    description: 'Bốt trực vệ binh kiểm soát ra vào (máy tính trực cổng, đèn LED, đầu đọc thẻ)',
  },
  {
    id: 'grounding_pit',
    name: 'Hố kiểm tra & Cọc tiếp địa chống sét',
    shortName: 'Tiếp địa',
    codePrefix: 'TD',
    category: 'civil',
    color: '#16A34A',
    defaultElevation: 0,
    defaultPriceVnd: 7800000,
    description: 'Hệ thống cọc tiếp địa đồng + hộp kiểm tra điện trở nối đất (R ≤ 4Ω)',
  },
  {
    id: 'solar_array',
    name: 'Giàn pin Năng lượng Mặt trời (Longi + Inverter)',
    shortName: 'Giàn Solar',
    codePrefix: 'SOL',
    category: 'civil',
    color: '#1D4ED8',
    defaultElevation: 0.8,
    defaultPriceVnd: 125000000,
    description: 'Hệ thống điện năng lượng mặt trời cấp nguồn dự phòng phòng máy chủ / vận hành',
  },
];

export interface CableRouteSpec {
  id: CableRouteType;
  name: string;
  shortName: string;
  codePrefix: string;
  color: string;
  strokeWidth: number;
  dash?: number[];
  defaultPricePerMeter: number;
  defaultSlackPercent: number;
  description: string;
}

export const CABLE_ROUTE_CATALOG: CableRouteSpec[] = [
  {
    id: 'fiber_optic',
    name: 'Tuyến cáp quang kết nối các nhà kho',
    shortName: 'Cáp quang FO',
    codePrefix: 'FO',
    color: '#1D4ED8',
    strokeWidth: 4,
    defaultPricePerMeter: 45000,
    defaultSlackPercent: 10,
    description: 'Tuyến cáp quang Singlemode trục chính liên kết nhà chỉ huy và các nhà kho',
  },
  {
    id: 'control_cable',
    name: 'Cáp điều khiển 2x2x18 AWG',
    shortName: 'Cáp ĐK 2x2x18',
    codePrefix: 'DK',
    color: '#334155',
    strokeWidth: 2.4,
    dash: [8, 4],
    defaultPricePerMeter: 28000,
    defaultSlackPercent: 8,
    description: 'Cáp tín hiệu chống nhiễu RS485 / cảm biến môi trường & rò khí',
  },
  {
    id: 'cat6_utp',
    name: 'Cáp mạng CAT6 UTP',
    shortName: 'Cáp CAT6',
    codePrefix: 'CAT6',
    color: '#0EA5E9',
    strokeWidth: 2.2,
    defaultPricePerMeter: 18000,
    defaultSlackPercent: 8,
    description: 'Cáp mạng đồng CAT6 kết nối Camera IP, RFID và thiết bị nhánh',
  },
  {
    id: 'power_cable',
    name: 'Cáp nguồn cấp điện hạ thế',
    shortName: 'Cáp nguồn',
    codePrefix: 'PWR',
    color: '#EF4444',
    strokeWidth: 2.8,
    dash: [10, 4],
    defaultPricePerMeter: 65000,
    defaultSlackPercent: 8,
    description: 'Tuyến cấp nguồn cho tủ Rack, camera chu vi và thiết bị kho',
  },
  {
    id: 'conduit_hdpe',
    name: 'Ống luồn cáp HDPE / Mương cáp ngầm',
    shortName: 'Ống HDPE',
    codePrefix: 'HDPE',
    color: '#F59E0B',
    strokeWidth: 3.4,
    dash: [4, 4],
    defaultPricePerMeter: 55000,
    defaultSlackPercent: 5,
    description: 'Ống xoắn HDPE D65/D90 bảo vệ tuyến cáp chôn ngầm ngoài trời',
  },
];

export const SITE_BUILDING_GROUPS: Array<{
  id: SiteBuildingGroup;
  label: string;
  defaultColor: string;
  defaultHeight: number;
}> = [
  { id: 'warehouse', label: 'Khu Nhà kho', defaultColor: '#64748B', defaultHeight: 6.5 },
  { id: 'residential', label: 'Khu Nhà ở / Chỉ huy', defaultColor: '#3B82F6', defaultHeight: 7.2 },
  { id: 'technical', label: 'Khu Kỹ thuật / Trạm', defaultColor: '#8B5CF6', defaultHeight: 4.5 },
  { id: 'utility', label: 'Hạ tầng phụ trợ', defaultColor: '#0EA5E9', defaultHeight: 3.6 },
  { id: 'outdoor', label: 'Sân bãi / Ao hồ / Cổng', defaultColor: '#10B981', defaultHeight: 0.4 },
];

export function getInfraDeviceSpec(type: InfraDeviceType): InfraDeviceSpec {
  return INFRA_DEVICE_CATALOG.find((d) => d.id === type) ?? INFRA_DEVICE_CATALOG[0];
}

export function getCableRouteSpec(type: CableRouteType): CableRouteSpec {
  return CABLE_ROUTE_CATALOG.find((c) => c.id === type) ?? CABLE_ROUTE_CATALOG[0];
}

export function polylineLength(points: Point2D[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance2D(points[i - 1], points[i]);
  }
  return roundToMm(total);
}

export function polygonBoundingSize(polygon: Point2D[]): {
  width: number;
  depth: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  if (polygon.length === 0) {
    return { width: 0, depth: 0, minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    width: roundToMm(maxX - minX),
    depth: roundToMm(maxY - minY),
    minX,
    maxX,
    minY,
    maxY,
  };
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findContainingZoneId(
  pt: Point2D,
  zones: SiteZoneBuilding[]
): string | undefined {
  for (const z of zones) {
    if (pointInPolygon(pt, z.polygon)) return z.id;
  }
  return undefined;
}

export interface SiteDeviceBOQRow {
  type: InfraDeviceType;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface SiteCableBOQRow {
  type: CableRouteType;
  name: string;
  routeCount: number;
  rawLengthMeters: number;
  billableLengthMeters: number;
  unitPricePerMeter: number;
  totalPrice: number;
}

export interface SiteZoneStatRow {
  id: string;
  code: string;
  name: string;
  group: SiteBuildingGroup;
  floorCount: number;
  footprintAreaM2: number;
  totalFloorAreaM2: number;
  deviceCount: number;
  note: string;
}

export interface SiteBOQSummary {
  zoneCount: number;
  totalBuildingFloorAreaM2: number;
  deviceCount: number;
  deviceTotalVnd: number;
  routeCount: number;
  totalRawCableMeters: number;
  totalBillableCableMeters: number;
  cableTotalVnd: number;
  grandTotalVnd: number;
  zoneRows: SiteZoneStatRow[];
  deviceRows: SiteDeviceBOQRow[];
  cableRows: SiteCableBOQRow[];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function calculateSiteBOQ(
  site: SiteMasterplan,
  phaseFilter: PhaseFilter = 'all'
): SiteBOQSummary {
  const matchPhase = (p: string) => {
    if (phaseFilter === 'all') return p !== 'demolish';
    return p === phaseFilter;
  };

  const activeZones = site.zones.filter((z) => matchPhase(z.phase));
  const activeDevices = site.devices.filter((d) => matchPhase(d.phase));
  const activeRoutes = site.routes.filter((r) => matchPhase(r.phase));

  const deviceCountByZone = new Map<string, number>();
  for (const d of activeDevices) {
    const zId = d.zoneId ?? findContainingZoneId(d.position, activeZones);
    if (zId) {
      deviceCountByZone.set(zId, (deviceCountByZone.get(zId) ?? 0) + 1);
    }
  }

  const zoneRows: SiteZoneStatRow[] = activeZones.map((z) => {
    const fp = round2(polygonArea(z.polygon));
    const totalArea = z.plannedAreaM2 > 0 ? round2(z.plannedAreaM2) : round2(fp * Math.max(1, z.floorCount));
    return {
      id: z.id,
      code: z.code,
      name: z.name,
      group: z.group,
      floorCount: z.floorCount,
      footprintAreaM2: fp,
      totalFloorAreaM2: totalArea,
      deviceCount: deviceCountByZone.get(z.id) ?? 0,
      note: z.note ?? '',
    };
  });

  const devMap = new Map<InfraDeviceType, { qty: number; total: number }>();
  for (const d of activeDevices) {
    const prev = devMap.get(d.type) ?? { qty: 0, total: 0 };
    prev.qty += 1;
    prev.total += Math.max(0, Math.round(d.unitPrice));
    devMap.set(d.type, prev);
  }

  const deviceRows: SiteDeviceBOQRow[] = [];
  for (const spec of INFRA_DEVICE_CATALOG) {
    const entry = devMap.get(spec.id);
    if (!entry || entry.qty <= 0) continue;
    deviceRows.push({
      type: spec.id,
      name: spec.name,
      quantity: entry.qty,
      unitPrice: Math.round(entry.total / entry.qty),
      totalPrice: entry.total,
    });
  }

  const cableMap = new Map<
    CableRouteType,
    { routeCount: number; rawM: number; billM: number; total: number }
  >();
  for (const r of activeRoutes) {
    const rawSeg = polylineLength(r.points) * Math.max(1, r.cableCount || 1);
    const slackFactor = 1 + Math.max(0, r.slackPercent || 0) / 100;
    const billM = rawSeg * slackFactor;
    const cost = Math.round(billM * Math.max(0, r.unitPricePerMeter));
    const prev = cableMap.get(r.type) ?? { routeCount: 0, rawM: 0, billM: 0, total: 0 };
    prev.routeCount += 1;
    prev.rawM += rawSeg;
    prev.billM += billM;
    prev.total += cost;
    cableMap.set(r.type, prev);
  }

  const cableRows: SiteCableBOQRow[] = [];
  for (const spec of CABLE_ROUTE_CATALOG) {
    const entry = cableMap.get(spec.id);
    if (!entry || entry.routeCount <= 0) continue;
    cableRows.push({
      type: spec.id,
      name: spec.name,
      routeCount: entry.routeCount,
      rawLengthMeters: round2(entry.rawM),
      billableLengthMeters: round2(entry.billM),
      unitPricePerMeter: entry.billM > 0 ? Math.round(entry.total / entry.billM) : spec.defaultPricePerMeter,
      totalPrice: entry.total,
    });
  }

  const totalBuildingFloorAreaM2 = round2(
    zoneRows.reduce((acc, z) => acc + z.totalFloorAreaM2, 0)
  );
  const deviceCount = activeDevices.length;
  const deviceTotalVnd = deviceRows.reduce((acc, d) => acc + d.totalPrice, 0);
  const totalRawCableMeters = round2(cableRows.reduce((acc, c) => acc + c.rawLengthMeters, 0));
  const totalBillableCableMeters = round2(
    cableRows.reduce((acc, c) => acc + c.billableLengthMeters, 0)
  );
  const cableTotalVnd = cableRows.reduce((acc, c) => acc + c.totalPrice, 0);

  return {
    zoneCount: zoneRows.length,
    totalBuildingFloorAreaM2,
    deviceCount,
    deviceTotalVnd,
    routeCount: activeRoutes.length,
    totalRawCableMeters,
    totalBillableCableMeters,
    cableTotalVnd,
    grandTotalVnd: deviceTotalVnd + cableTotalVnd,
    zoneRows,
    deviceRows,
    cableRows,
  };
}

function escapeCsv(raw: string): string {
  let safe = raw.replace(/\r\n|\r|\n/g, ' ');
  if (/^[=+\-@\t]/.test(safe)) safe = `'${safe}`;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportSiteBOQToCSV(projectName: string, site: SiteMasterplan, boq: SiteBOQSummary): string {
  const lines: string[][] = [];

  lines.push([escapeCsv(site.title || projectName)]);
  lines.push([]);
  lines.push(['I. BANG THONG KE CAC HANG MUC CONG TRINH']);
  lines.push(['STT', 'KY HIEU', 'TEN HANG MUC', 'SO TANG', 'DT SAN (M2)', 'SO THIET BI', 'GHI CHU']);
  boq.zoneRows.forEach((z, idx) => {
    lines.push([
      String(idx + 1),
      escapeCsv(z.code),
      escapeCsv(z.name),
      String(z.floorCount),
      z.totalFloorAreaM2.toFixed(1),
      String(z.deviceCount),
      escapeCsv(z.note),
    ]);
  });
  lines.push(['', '', 'TONG DIEN TICH SAN', '', boq.totalBuildingFloorAreaM2.toFixed(1), '', '']);

  lines.push([]);
  lines.push(['II. BANG TONG HOP THIET BI HA TANG ELV']);
  lines.push(['STT', 'TEN THIET BI', 'SO LUONG', 'DON VI', 'DON GIA (VND)', 'THANH TIEN (VND)']);
  boq.deviceRows.forEach((d, idx) => {
    lines.push([
      String(idx + 1),
      escapeCsv(d.name),
      String(d.quantity),
      'bo',
      String(d.unitPrice),
      String(d.totalPrice),
    ]);
  });

  lines.push([]);
  lines.push(['III. BANG TONG HOP TUYEN CAP & ONG LUON']);
  lines.push([
    'STT',
    'LOAI CAP / TUYEN',
    'SO TUYEN',
    'CHIEU DAI THUC (M)',
    'CO DU PHONG (M)',
    'DON GIA (VND/M)',
    'THANH TIEN (VND)',
  ]);
  boq.cableRows.forEach((c, idx) => {
    lines.push([
      String(idx + 1),
      escapeCsv(c.name),
      String(c.routeCount),
      c.rawLengthMeters.toFixed(1),
      c.billableLengthMeters.toFixed(1),
      String(c.unitPricePerMeter),
      String(c.totalPrice),
    ]);
  });

  lines.push([]);
  lines.push(['TONG DU TOAN HA TANG ELV TOAN PHAN KHU', '', '', '', '', String(boq.grandTotalVnd)]);

  return '\uFEFF' + lines.map((r) => r.join(',')).join('\n');
}

/**
 * Extracts a lightweight centered vector background (up to 16,000 segments) from a large AutoCAD .DXF
 * compound / campus masterplan (100m - 2000m) for crisp 2D & 3D rendering.
 */
export function extractSiteDxfBackground(
  dxfTextOrDoc: string | ParsedDxfDocument,
  options: {
    unitOverride?: 'auto' | 'm' | 'cm' | 'mm';
    selectedLayers?: Set<string>;
    maxSegments?: number;
  } = {}
): {
  segments: SiteDxfSegment[];
  detectedUnit: 'm' | 'cm' | 'mm';
  widthMeters: number;
  heightMeters: number;
  layers: string[];
  transform: { cx: number; cy: number; scale: number; minX: number; maxX: number; minY: number; maxY: number };
} {
  const doc = typeof dxfTextOrDoc === 'string' ? parseDxfText(dxfTextOrDoc) : dxfTextOrDoc;
  const maxSegments = options.maxSegments ?? 16000;

  const rawSegs: Array<{ x1: number; y1: number; x2: number; y2: number; layer: string }> = [];
  for (const s of doc.segments) {
    if (options.selectedLayers && options.selectedLayers.size > 0 && !options.selectedLayers.has(s.layer)) {
      continue;
    }
    rawSegs.push({
      x1: s.start.x,
      y1: -s.start.y, // Flip CAD +Y up -> Kubo 2D +Y down (screen/north-up consistent)
      x2: s.end.x,
      y2: -s.end.y,
      layer: s.layer,
    });
  }

  if (rawSegs.length === 0) {
    return {
      segments: [],
      detectedUnit: doc.insUnits ?? 'm',
      widthMeters: 0,
      heightMeters: 0,
      layers: doc.layers,
      transform: { cx: 0, cy: 0, scale: 1, minX: 0, maxX: 0, minY: 0, maxY: 0 },
    };
  }

  // Compute raw bounds and protect against single stray (0,0) origin outliers in VN-2000 CAD drawings
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of rawSegs) {
    if (s.x1 < minX) minX = s.x1;
    if (s.x1 > maxX) maxX = s.x1;
    if (s.x2 < minX) minX = s.x2;
    if (s.x2 > maxX) maxX = s.x2;
    if (s.y1 < minY) minY = s.y1;
    if (s.y1 > maxY) maxY = s.y1;
    if (s.y2 < minY) minY = s.y2;
    if (s.y2 > maxY) maxY = s.y2;
  }
  for (const ins of doc.inserts ?? []) {
    if (options.selectedLayers && options.selectedLayers.size > 0 && !options.selectedLayers.has(ins.layer)) continue;
    const ix = ins.position.x;
    const iy = -ins.position.y;
    if (ix < minX) minX = ix;
    if (ix > maxX) maxX = ix;
    if (iy < minY) minY = iy;
    if (iy > maxY) maxY = iy;
  }
  for (const h of doc.hatches ?? []) {
    if (options.selectedLayers && options.selectedLayers.size > 0 && !options.selectedLayers.has(h.layer)) continue;
    for (const p of h.points) {
      const hx = p.x;
      const hy = -p.y;
      if (hx < minX) minX = hx;
      if (hx > maxX) maxX = hx;
      if (hy < minY) minY = hy;
      if (hy > maxY) maxY = hy;
    }
  }

  let activeSegs = rawSegs;
  if (rawSegs.length >= 40) {
    const xs = rawSegs.map((s) => (s.x1 + s.x2) * 0.5).sort((a, b) => a - b);
    const ys = rawSegs.map((s) => (s.y1 + s.y2) * 0.5).sort((a, b) => a - b);
    const lo = Math.floor(xs.length * 0.02);
    const hi = Math.min(xs.length - 1, Math.ceil(xs.length * 0.98));
    const coreSpanX = Math.max(1e-3, xs[hi] - xs[lo]);
    const coreSpanY = Math.max(1e-3, ys[hi] - ys[lo]);
    const coreSpan = Math.max(coreSpanX, coreSpanY);
    const fullSpan = Math.max(maxX - minX, maxY - minY);
    // If <2% stray outlier points blow up the bounding box by > 6x (classic stray (0,0) block on VN-2000 map)
    if (fullSpan > coreSpan * 6) {
      const padX = coreSpanX * 0.35;
      const padY = coreSpanY * 0.35;
      const cMinX = xs[lo] - padX;
      const cMaxX = xs[hi] + padX;
      const cMinY = ys[lo] - padY;
      const cMaxY = ys[hi] + padY;
      const filtered = rawSegs.filter(
        (s) =>
          s.x1 >= cMinX && s.x1 <= cMaxX && s.x2 >= cMinX && s.x2 <= cMaxX &&
          s.y1 >= cMinY && s.y1 <= cMaxY && s.y2 >= cMinY && s.y2 <= cMaxY
      );
      if (filtered.length >= rawSegs.length * 0.8) {
        activeSegs = filtered;
        minX = Infinity;
        maxX = -Infinity;
        minY = Infinity;
        maxY = -Infinity;
        for (const s of activeSegs) {
          if (s.x1 < minX) minX = s.x1;
          if (s.x1 > maxX) maxX = s.x1;
          if (s.x2 < minX) minX = s.x2;
          if (s.x2 > maxX) maxX = s.x2;
          if (s.y1 < minY) minY = s.y1;
          if (s.y1 > maxY) maxY = s.y1;
          if (s.y2 < minY) minY = s.y2;
          if (s.y2 > maxY) maxY = s.y2;
        }
      }
    }
  }

  const rawSpan = Math.max(maxX - minX, maxY - minY);
  const inferUnitFromSpan = (span: number): 'm' | 'cm' | 'mm' => {
    if (span > 15000) return 'mm';
    if (span > 2500) return 'cm';
    return 'm';
  };

  let detectedUnit: 'm' | 'cm' | 'mm';
  if (options.unitOverride && options.unitOverride !== 'auto') {
    detectedUnit = options.unitOverride;
  } else if (doc.insUnits) {
    // Sanity-check $INSUNITS for site masterplans: many Vietnamese DWG templates leave
    // $INSUNITS=4 (mm) even when the site plan was drafted in meters (rawSpan ~ 100..2000).
    const insScale = doc.insUnits === 'mm' ? 0.001 : doc.insUnits === 'cm' ? 0.01 : 1;
    const insSpanMeters = rawSpan * insScale;
    if (insSpanMeters >= 15 && insSpanMeters <= 25000) {
      detectedUnit = doc.insUnits;
    } else {
      detectedUnit = inferUnitFromSpan(rawSpan);
    }
  } else {
    detectedUnit = inferUnitFromSpan(rawSpan);
  }

  const scale = detectedUnit === 'mm' ? 0.001 : detectedUnit === 'cm' ? 0.01 : 1;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Keep longest/most meaningful segments if DXF exceeds cap
  let kept = activeSegs;
  if (activeSegs.length > maxSegments) {
    const stride = activeSegs.length / maxSegments;
    kept = [];
    for (let i = 0; i < maxSegments; i++) {
      kept.push(activeSegs[Math.floor(i * stride)]);
    }
  }

  const segments: SiteDxfSegment[] = kept.map((s) => ({
    x1: roundToMm((s.x1 - cx) * scale),
    y1: roundToMm((s.y1 - cy) * scale),
    x2: roundToMm((s.x2 - cx) * scale),
    y2: roundToMm((s.y2 - cy) * scale),
    layer: s.layer,
  }));

  return {
    segments,
    detectedUnit,
    widthMeters: roundToMm((maxX - minX) * scale),
    heightMeters: roundToMm((maxY - minY) * scale),
    layers: doc.layers,
    transform: { cx, cy, scale, minX, maxX, minY, maxY },
  };
}

/**
 * Builds a clean, readable 3D Three.js representation for any ELV Infrastructure Device
 * on the campus-scale 3D Site Masterplan (scaled clearly for 50m–500m viewing).
 */
export function buildInfraDevice3DMesh(
  device: InfraDeviceElement,
  options: { isSelected?: boolean } = {}
): THREE.Group {
  const { isSelected = false } = options;
  const spec = getInfraDeviceSpec(device.type);
  const group = new THREE.Group();
  const baseColor = isSelected ? 0x3b82f6 : new THREE.Color(spec.color).getHex();

  if (device.type === 'manhole' || device.type === 'grounding_pit') {
    const isGround = device.type === 'grounding_pit';
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(isGround ? 1.5 : 2.2, 0.35, isGround ? 1.5 : 2.2),
      new THREE.MeshStandardMaterial({ color: isGround ? 0x16a34a : 0x06b6d4, roughness: 0.45, metalness: 0.25 })
    );
    base.position.y = 0.175;
    group.add(base);
    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(isGround ? 1.1 : 1.7, 0.1, isGround ? 1.1 : 1.7),
      new THREE.MeshStandardMaterial({ color: isSelected ? 0x3b82f6 : isGround ? 0xbbf7d0 : 0xe0f2fe, roughness: 0.35 })
    );
    lid.position.y = 0.38;
    group.add(lid);
  } else if (device.type === 'barrier_gate') {
    const pillar = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.8, 0.9),
      new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.4, metalness: 0.4 })
    );
    pillar.position.y = 0.9;
    group.add(pillar);
    const boom = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.22, 5.2),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.35 })
    );
    boom.position.set(0, 1.35, 2.7);
    group.add(boom);
  } else if (device.type === 'guard_booth') {
    const booth = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.8, 2.6),
      new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.45, metalness: 0.2 })
    );
    booth.position.y = 1.4;
    booth.castShadow = true;
    group.add(booth);
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.22, 3.2),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 })
    );
    roof.position.y = 2.9;
    group.add(roof);
  } else if (device.type === 'solar_array') {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(5.4, 0.18, 3.2),
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.25, metalness: 0.65 })
    );
    frame.position.y = 1.3;
    frame.rotation.x = 0.26;
    frame.castShadow = true;
    group.add(frame);
    for (const sx of [-2.0, 2.0]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.12, 1.3, 8),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 })
      );
      leg.position.set(sx, 0.65, 0);
      group.add(leg);
    }
  } else if (
    device.type === 'network_rack' ||
    device.type === 'env_cabinet' ||
    device.type === 'central_cabinet'
  ) {
    const w = device.type === 'central_cabinet' ? 2.4 : 1.5;
    const h = device.type === 'central_cabinet' ? 3.2 : 2.4;
    const d = 1.4;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.4, metalness: 0.45 })
    );
    body.position.y = h / 2;
    body.castShadow = true;
    group.add(body);
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.72, 0.22, 0.08),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x22c55e,
        emissiveIntensity: 0.85,
      })
    );
    ledStrip.position.set(0, h * 0.78, d / 2 + 0.03);
    group.add(ledStrip);
  } else if (
    device.type === 'bullet_camera' ||
    device.type === 'dome_camera' ||
    device.type === 'camera_pole_5m' ||
    device.type === 'camera_pole_10m' ||
    device.type === 'anpr_camera'
  ) {
    const mountY = Math.max(2.0, device.elevationOffset || spec.defaultElevation);
    // Mounting pole up to elevation
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.2, mountY, 10),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.6 })
    );
    pole.position.y = mountY / 2;
    group.add(pole);

    if (device.type === 'camera_pole_5m' || device.type === 'camera_pole_10m') {
      // Pole-mounted electrical/ODF junction cabinet + L1500 bracket arm
      const poleBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.9, 0.45),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.5 })
      );
      poleBox.position.set(0, 1.8, 0.32);
      group.add(poleBox);
      const arm = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.16, 1.5),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 })
      );
      arm.position.set(0, mountY - 0.1, 0.75);
      group.add(arm);
    }

    if (device.type !== 'dome_camera') {
      const camBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.75, 1.8),
        new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.35, metalness: 0.3 })
      );
      camBody.position.set(0, mountY, device.type === 'camera_pole_5m' || device.type === 'camera_pole_10m' ? 1.3 : 0.4);
      group.add(camBody);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 0.35, 14),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 })
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, mountY, device.type === 'camera_pole_5m' || device.type === 'camera_pole_10m' ? 2.25 : 1.35);
      group.add(lens);
    } else {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.75, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.65),
        new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.25, metalness: 0.35 })
      );
      dome.rotation.x = Math.PI;
      dome.position.y = mountY;
      group.add(dome);
    }

    // Translucent 3D Camera FOV Cone (ground-level visualization of coverage!)
    const fovRange = Math.max(4, Math.min(80, device.fovRange ?? spec.defaultFovRange ?? 22));
    const fovRad = ((device.fovDeg ?? spec.defaultFovDeg ?? 70) * Math.PI) / 180;
    const coneShape = new THREE.Shape();
    coneShape.moveTo(0, 0);
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const a = -fovRad / 2 + (i / steps) * fovRad;
      coneShape.lineTo(Math.sin(a) * fovRange, Math.cos(a) * fovRange);
    }
    coneShape.closePath();
    const fovGeo = new THREE.ShapeGeometry(coneShape);
    fovGeo.rotateX(Math.PI / 2); // lays flat on XZ pointing toward +Z
    const fovMesh = new THREE.Mesh(
      fovGeo,
      new THREE.MeshBasicMaterial({
        color: device.type === 'bullet_camera' ? 0xef4444 : 0x0ea5e9,
        transparent: true,
        opacity: isSelected ? 0.28 : 0.13,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    fovMesh.position.y = 0.22;
    group.add(fovMesh);
  } else {
    // Sensors & RFID markers: elevated beacon pillar + glowing sphere/panel
    const mountY = Math.max(2.0, device.elevationOffset || 2.5);
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, mountY, 10),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5, metalness: 0.5 })
    );
    stem.position.y = mountY / 2;
    group.add(stem);
    const head = new THREE.Mesh(
      device.type === 'rfid_reader' || device.type === 'rfid_antenna'
        ? new THREE.BoxGeometry(1.1, 1.1, 0.45)
        : new THREE.OctahedronGeometry(0.75),
      new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.3,
        metalness: 0.3,
        emissive: baseColor,
        emissiveIntensity: isSelected ? 0.35 : 0.12,
      })
    );
    head.position.y = mountY;
    group.add(head);
  }

  // Deployment install status ring on ground when status is tracked
  const statusColorMap: Record<string, number> = {
    in_stock: 0x94a3b8,
    delivered: 0x38bdf8,
    installed: 0xf59e0b,
    tested: 0x10b981,
    commissioned: 0x22c55e,
    fault: 0xef4444,
  };
  const statusHex = device.deployment?.installStatus
    ? statusColorMap[device.deployment.installStatus]
    : undefined;
  if (statusHex !== undefined && !isSelected) {
    const statusRing = new THREE.Mesh(
      new THREE.RingGeometry(1.35, 1.75, 24),
      new THREE.MeshBasicMaterial({ color: statusHex, side: THREE.DoubleSide })
    );
    statusRing.rotation.x = -Math.PI / 2;
    statusRing.position.y = 0.24;
    group.add(statusRing);
  }

  if (isSelected) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 2.35, 28),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.28;
    group.add(ring);
  }

  group.position.set(device.position.x, 0, device.position.y);
  // 2D angle 0 = +X, angle PI/2 = +Y (+Z in 3D). 3D camera forward is +Z => rotation.y = PI/2 - angle
  group.rotation.y = Math.PI / 2 - device.rotation;
  group.userData = { kuboSiteType: 'site_device', kuboSiteId: device.id };
  return group;
}
