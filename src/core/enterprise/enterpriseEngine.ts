import * as XLSX from '@e965/xlsx';
import type {
  DeviceDeploymentInfo,
  DeviceInstallStatus,
  EnterpriseOperationsData,
  FiberSegmentRecord,
  GanttTaskRecord,
  InspectionEquipmentRecord,
  KuboProject,
  OdfLabelRecord,
  RackElevationPlan,
  ToolInventoryItem,
  ToolTransferRecord,
  VlanPlanRow,
} from '../schema/kuboSchema';
import { calculateSiteBOQ, getInfraDeviceSpec, polylineLength } from '../site/siteInfraCatalog';
import { getFurniturePreset } from '../furniture/furnitureCatalog';
import { calculateFloorsBOQ } from '../boq/boqEngine';

export const INSTALL_STATUS_LABELS: Record<DeviceInstallStatus, string> = {
  in_stock: 'Trong kho',
  delivered: 'Đã tập kết',
  installed: 'Đã lắp đặt',
  tested: 'Đã đo kiểm',
  commissioned: 'Đã nghiệm thu',
  fault: 'Lỗi / Tồn đọng',
};

export const INSTALL_STATUS_COLORS: Record<DeviceInstallStatus, string> = {
  in_stock: '#94A3B8',
  delivered: '#38BDF8',
  installed: '#F59E0B',
  tested: '#10B981',
  commissioned: '#22C55E',
  fault: '#EF4444',
};

export const TOOL_CONDITION_LABELS: Record<ToolInventoryItem['condition'], string> = {
  normal: 'Bình thường',
  missing_parts: 'Thiếu phụ kiện',
  check_needed: 'Cần kiểm tra',
  broken: 'Hỏng',
};

export function formatOdfLabel(
  poleCode: string,
  cameraRole: OdfLabelRecord['cameraRole'],
  ipLastOctet: string,
  odfNumber: number,
  portNumber: number
): string {
  const cleanPole = poleCode.trim().replace(/^C/i, '') || '0';
  const octet = ipLastOctet.trim() || '0';
  return `C${cleanPole}-${cameraRole}-${octet}-P${Math.max(1, odfNumber)}.${Math.max(1, portNumber)}`;
}

export function extractLastIpOctet(ip?: string): string {
  if (!ip) return '';
  const parts = ip.trim().split('.');
  return parts.length === 4 ? parts[3] : '';
}

export function findDuplicateOdfPorts(labels: OdfLabelRecord[]): Set<string> {
  const counts = new Map<string, number>();
  for (const row of labels) {
    const key = `${row.odfNumber}:${row.portNumber}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const dup = new Set<string>();
  for (const [k, c] of counts.entries()) {
    if (c > 1) dup.add(k);
  }
  return dup;
}

export function findDuplicateVlanOrSubnets(plans: VlanPlanRow[]): {
  duplicateVlans: Set<number>;
  duplicateSubnets: Set<string>;
} {
  const vlanCounts = new Map<number, number>();
  const subnetCounts = new Map<string, number>();
  for (const p of plans) {
    vlanCounts.set(p.vlanId, (vlanCounts.get(p.vlanId) ?? 0) + 1);
    const normSubnet = p.subnetCidr.trim().toLowerCase();
    if (normSubnet) {
      subnetCounts.set(normSubnet, (subnetCounts.get(normSubnet) ?? 0) + 1);
    }
  }
  const duplicateVlans = new Set<number>();
  for (const [id, c] of vlanCounts.entries()) if (c > 1) duplicateVlans.add(id);
  const duplicateSubnets = new Set<string>();
  for (const [sub, c] of subnetCounts.entries()) if (c > 1) duplicateSubnets.add(sub);
  return { duplicateVlans, duplicateSubnets };
}

export interface FiberSegmentSummary {
  totalDesignMeters: number;
  totalDeliveredMeters: number;
  totalSurplusMeters: number;
  highCoreUsageCount: number;
}

export function computeFiberSegmentSummary(segments: FiberSegmentRecord[]): FiberSegmentSummary {
  let totalDesignMeters = 0;
  let totalDeliveredMeters = 0;
  let highCoreUsageCount = 0;
  for (const seg of segments) {
    totalDesignMeters += Math.max(0, seg.designMeters);
    totalDeliveredMeters += Math.max(0, seg.deliveredMeters);
    if (seg.totalCores > 0 && seg.usedCores / seg.totalCores >= 0.85) {
      highCoreUsageCount += 1;
    }
  }
  return {
    totalDesignMeters: Math.round(totalDesignMeters * 100) / 100,
    totalDeliveredMeters: Math.round(totalDeliveredMeters * 100) / 100,
    totalSurplusMeters: Math.round((totalDeliveredMeters - totalDesignMeters) * 100) / 100,
    highCoreUsageCount,
  };
}

export interface UnifiedAssetRow {
  source: 'site' | 'floor';
  floorIndex?: number;
  id: string;
  code: string;
  deviceTypeLabel: string;
  name: string;
  locationLabel: string;
  deployment: DeviceDeploymentInfo;
}

export function collectProjectAssets(project: KuboProject): UnifiedAssetRow[] {
  const rows: UnifiedAssetRow[] = [];
  if (project.site) {
    const zoneById = new Map(project.site.zones.map((z) => [z.id, z]));
    for (const dev of project.site.devices) {
      const spec = getInfraDeviceSpec(dev.type);
      const zone = dev.zoneId ? zoneById.get(dev.zoneId) : undefined;
      rows.push({
        source: 'site',
        id: dev.id,
        code: dev.deployment?.assetCode || dev.code,
        deviceTypeLabel: spec.name,
        name: dev.name,
        locationLabel:
          dev.deployment?.locationLabel ||
          (zone ? `${zone.code} - ${zone.name}` : 'Tổng mặt bằng'),
        deployment: {
          installStatus: 'in_stock',
          ...dev.deployment,
        },
      });
    }
  }

  project.floors.forEach((floor, floorIndex) => {
    for (const furn of floor.furniture ?? []) {
      if (furn.category !== 'mep_server' && !furn.deployment) continue;
      const preset = getFurniturePreset(furn.presetId);
      rows.push({
        source: 'floor',
        floorIndex,
        id: furn.id,
        code: furn.deployment?.assetCode || furn.id.slice(0, 10).toUpperCase(),
        deviceTypeLabel: preset.name,
        name: furn.name,
        locationLabel: furn.deployment?.locationLabel || floor.name,
        deployment: {
          installStatus: 'in_stock',
          ...furn.deployment,
        },
      });
    }
  });
  return rows;
}

export function createDefaultEnterpriseData(project: KuboProject): EnterpriseOperationsData {
  const todayIso = new Date().toISOString().slice(0, 10);
  const unitCode = project.name.slice(0, 12).toUpperCase() || 'DV-01';

  const defaultRacks: RackElevationPlan[] = [
    {
      id: 'rack-42u-main',
      name: 'RACK 42U — Phòng Máy Chủ',
      location: 'Phòng máy chủ trung tâm',
      totalU: 42,
      slots: [
        {
          id: 'slot-odf-1',
          uStart: 40,
          uHeight: 2,
          hostname: 'ODF-96FO-01',
          deviceName: 'ODF Quang 96FO (Gắn Rack)',
          model: 'FiberTel F-ODF-I96',
          category: 'odf',
        },
        {
          id: 'slot-sw-core',
          uStart: 36,
          uHeight: 1,
          hostname: 'SW-CORE-01',
          deviceName: 'Switch Trung tâm 48P + 4×10G SFP+',
          model: 'Cisco C1300-48T-4X',
          ip: '192.168.22.2',
          category: 'switch',
        },
        {
          id: 'slot-nvr-1',
          uStart: 28,
          uHeight: 4,
          hostname: 'NVR-128CH-01',
          deviceName: 'Đầu ghi hình 128 kênh (24 HDD)',
          model: 'Hikvision DG-KN128-T24',
          ip: '192.168.22.5',
          category: 'nvr',
        },
        {
          id: 'slot-ups-1',
          uStart: 1,
          uHeight: 4,
          hostname: 'UPS-10KVA-01',
          deviceName: 'Bộ lưu điện Online 10kVA',
          model: 'Hyundai HD-10KT9',
          category: 'ups',
        },
      ],
    },
  ];

  const defaultInspection: InspectionEquipmentRecord[] = [
    {
      id: 'insp-1-6',
      contractItem: '1.6',
      sectionTitle: 'I.1. Sở chỉ huy / Phòng máy chủ',
      equipmentName: 'Hệ thống giám sát môi trường (HTS401 + TĐK-1.1)',
      model: 'HTS401-M1T1A6F4 / TĐK-1.1',
      manufacturer: 'E+E Elektronik / SeArack',
      origin: 'Áo / Việt Nam',
      unit: 'Hệ thống',
      contractQty: 1,
      actualQty: 1,
      allocation: 'Sở chỉ huy',
      coNumber: '310044146',
      coDate: '2026-09-30',
      cqStatus: 'ok',
      catalogStatus: 'ok',
      serialsText: '',
      testSheetCode: 'Phiếu KT 1.6',
      status: 'pending',
      subComponents: [
        {
          id: 'sub-plc-1',
          name: 'PLC CPU 1214C DC/DC/RLY',
          model: '6ES7214-1HH50-0XB0',
          manufacturer: 'Siemens',
          origin: 'Trung Quốc',
          unit: 'Cái',
          actualQty: 1,
          coNumber: '40556648',
          coDate: '2026-08-18',
          cqStatus: 'ok',
        },
        {
          id: 'sub-ai-1',
          name: 'Module SM 1231 8AI',
          model: '6ES7231-4HF50-0XB0',
          manufacturer: 'Siemens',
          origin: 'Trung Quốc',
          unit: 'Cái',
          actualQty: 1,
          coNumber: '40556648',
          coDate: '2026-08-18',
          cqStatus: 'ok',
        },
        {
          id: 'sub-hmi-1',
          name: 'Màn hình HMI Smart 700 IE V4',
          model: '6AV6648-2AC11-3AX1',
          manufacturer: 'Siemens',
          origin: 'Trung Quốc',
          unit: 'Cái',
          actualQty: 1,
          coNumber: '40374771',
          coDate: '2026-07-02',
          cqStatus: 'ok',
        },
        {
          id: 'sub-psu-1',
          name: 'Bộ nguồn 24VDC 5A 120W',
          model: 'DRL-24V120W1EN',
          manufacturer: 'Delta',
          origin: 'Trung Quốc',
          unit: 'Cái',
          actualQty: 1,
          coNumber: 'CCPIT 25C3205B3078/50427',
          coDate: '2025-09-09',
          cqStatus: 'ok',
        },
      ],
    },
    {
      id: 'insp-3-4',
      contractItem: '3.4',
      sectionTitle: 'I.2–I.4. Khu kho kỹ thuật',
      equipmentName: 'Cảm biến rò rỉ khí CH4 / CO phòng nổ',
      model: 'P-3133 / P-4434B',
      manufacturer: 'Prosense',
      origin: 'Thổ Nhĩ Kỳ',
      unit: 'Cái',
      contractQty: 10,
      actualQty: 10,
      allocation: 'Lạc Thủy / Đoài Phương / Lữ 86',
      coNumber: '',
      coDate: '',
      cqStatus: 'pending',
      catalogStatus: 'ok',
      serialsText: '',
      testSheetCode: 'Phiếu KT 3.4',
      status: 'incomplete',
      subComponents: [],
    },
  ];

  const defaultGantt: GanttTaskRecord[] = [
    {
      id: 'gt-1',
      phaseGroup: 'GĐ 1 — Chuẩn bị thi công',
      name: 'Nhận mặt bằng, đăng ký nhân sự & trình duyệt BPTC',
      crewLocation: '04 địa điểm',
      startWeek: 2,
      endWeek: 6,
      workers: 6,
      progressPercent: 100,
    },
    {
      id: 'gt-2',
      phaseGroup: 'GĐ 2 — Hạ tầng ngầm & Truyền dẫn',
      name: 'Đào rãnh, lắp ống HDPE, xây hố ga & tiếp địa chống sét',
      crewLocation: 'Lạc Thủy / Đoài Phương / Lữ 86',
      startWeek: 3,
      endWeek: 12,
      workers: 18,
      progressPercent: 75,
    },
    {
      id: 'gt-3',
      phaseGroup: 'GĐ 2 — Hạ tầng ngầm & Truyền dẫn',
      name: 'Kéo cáp quang trục, hàn nối ODF, đo suy hao OTDR hai chiều',
      crewLocation: '04 địa điểm',
      startWeek: 7,
      endWeek: 11,
      workers: 8,
      progressPercent: 60,
    },
    {
      id: 'gt-m1',
      phaseGroup: 'GĐ 2 — Hạ tầng ngầm & Truyền dẫn',
      name: 'MỐC 1: Nghiệm thu chuyển bước phần ngầm & tuyến truyền dẫn',
      crewLocation: '04 địa điểm',
      startWeek: 12,
      endWeek: 12,
      workers: 4,
      progressPercent: 50,
      isMilestone: true,
    },
    {
      id: 'gt-4',
      phaseGroup: 'GĐ 3 — Tủ Rack, Thiết bị mạng & Cáp đồng',
      name: 'Lắp tủ Rack 42U/27U/10U, Switch, ODF, máng cáp & dán nhãn',
      crewLocation: '04 địa điểm',
      startWeek: 12,
      endWeek: 14,
      workers: 10,
      progressPercent: 30,
    },
    {
      id: 'gt-5',
      phaseGroup: 'GĐ 4 — Thiết bị đầu cuối & Bàn giao',
      name: 'Dựng cột 5m/10m, lắp Camera/ANPR/TĐK/Cảm biến, đào tạo & bàn giao',
      crewLocation: '04 địa điểm',
      startWeek: 10,
      endWeek: 20,
      workers: 12,
      progressPercent: 20,
    },
  ];

  const base: EnterpriseOperationsData = {
    programName: project.name || 'Dự án Kho thông minh & Giám sát An ninh',
    contractCode: 'MS-01/2026',
    contractorName: 'CÔNG TY CỔ PHẦN ĐẦU TƯ CÔNG NGHỆ VÀ THƯƠNG MẠI TOÀN CẦU',
    siteUnitCode: unitCode,
    totalWeeks: 22,
    contractStartDate: todayIso,
    vlanPlans: [
      {
        id: 'vlan-1',
        unitCode: 'K856',
        purpose: 'Dải IP dành cho camera',
        vlanId: 14,
        subnetCidr: '192.168.14.0/24',
        gateway: '192.168.14.1',
      },
      {
        id: 'vlan-2',
        unitCode: 'K899',
        purpose: 'Dải IP dành cho camera',
        vlanId: 20,
        subnetCidr: '192.168.20.0/24',
        gateway: '192.168.20.1',
      },
      {
        id: 'vlan-3',
        unitCode: 'X265',
        purpose: 'Dải IP dành cho camera',
        vlanId: 22,
        subnetCidr: '192.168.22.0/24',
        gateway: '192.168.22.1',
      },
    ],
    rackLayouts: defaultRacks,
    fiberSegments: [],
    odfLabels: [],
    inspectionItems: defaultInspection,
    inspectionComments: [],
    ganttTasks: defaultGantt,
    personnel: [],
    fieldLogs: [],
    toolInventory: [
      {
        id: 'tool-1',
        category: 'Máy móc & Thiết bị',
        name: 'Súng bắn vít pin',
        spec: 'TOYAMA (pin)',
        quantity: 2,
        unit: 'Cái',
        condition: 'normal',
        crewLocation: 'Mũi 1 - Đoài Phương',
      },
      {
        id: 'tool-2',
        category: 'Máy móc & Thiết bị',
        name: 'Máy cắt điện',
        spec: 'Makita',
        quantity: 1,
        unit: 'Cái',
        condition: 'missing_parts',
        crewLocation: 'Mũi 1 - Đoài Phương',
        note: 'Thiếu mặt bích lưỡi',
      },
      {
        id: 'tool-3',
        category: 'Dụng cụ cầm tay',
        name: 'Kìm bấm cốt',
        spec: 'Tiêu chuẩn MEP',
        quantity: 2,
        unit: 'Cái',
        condition: 'normal',
        crewLocation: 'Mũi 2 - Lữ 86 Sóc Sơn',
      },
    ],
    toolTransfers: [],
    licenses: [
      {
        id: 'lic-1',
        productName: 'HikCentral Professional VSS Base',
        sku: 'HikCentral-P-VSS-Base',
        channelCount: 64,
        licenseKey: '',
        unitLocation: unitCode,
      },
      {
        id: 'lic-2',
        productName: 'HikCentral ANPR (Nhận diện biển số)',
        sku: 'HikCentral-P-ANPR-1Ch',
        channelCount: 4,
        licenseKey: '',
        unitLocation: unitCode,
      },
    ],
    keyHandovers: [],
    systemCredentials: [],
    vehiclePasses: [],
  };

  return syncEnterpriseFromProject(project, base);
}

/**
 * Syncs live 2D/3D site fiber routes and camera/ODF devices into Enterprise tables
 * without clobbering manually entered delivery meters, serials, or custom rows.
 */
export function syncEnterpriseFromProject(
  project: KuboProject,
  existing: EnterpriseOperationsData
): EnterpriseOperationsData {
  const nextFiber = [...existing.fiberSegments];
  const nextOdf = [...existing.odfLabels];

  if (project.site) {
    // 1. Sync fiber routes from Site Masterplan
    const existingByRouteId = new Map<string, number>();
    nextFiber.forEach((seg, idx) => {
      if (seg.linkedRouteId) existingByRouteId.set(seg.linkedRouteId, idx);
    });

    for (const route of project.site.routes) {
      if (route.type !== 'fiber_optic') continue;
      const rawLen = Math.round(
        polylineLength(route.points) *
          Math.max(1, route.cableCount || 1) *
          (1 + Math.max(0, route.slackPercent || 0) / 100)
      );
      const idx = existingByRouteId.get(route.id);
      if (idx !== undefined) {
        nextFiber[idx] = {
          ...nextFiber[idx],
          segmentName: route.name || route.code,
          designMeters: rawLen,
        };
      } else {
        nextFiber.push({
          id: `fib-${route.id}`,
          siteLabel: existing.siteUnitCode || project.name,
          segmentName: route.name || route.code,
          fiberType: '24FO',
          designMeters: rawLen,
          deliveredMeters: Math.ceil(rawLen / 100) * 100,
          usedCores: 4,
          totalCores: 24,
          linkedRouteId: route.id,
          note: route.note,
        });
      }
    }

    // 2. Sync camera / pole devices into ODF label rows
    const existingOdfByDevId = new Map<string, number>();
    nextOdf.forEach((row, idx) => {
      if (row.linkedDeviceId) existingOdfByDevId.set(row.linkedDeviceId, idx);
    });
    let nextAutoPort =
      nextOdf.reduce((max, r) => Math.max(max, r.portNumber), 0) + 1;

    project.site.devices.forEach((dev, i) => {
      const isCamera =
        dev.type === 'bullet_camera' ||
        dev.type === 'dome_camera' ||
        dev.type === 'camera_pole_5m' ||
        dev.type === 'camera_pole_10m' ||
        dev.type === 'anpr_camera';
      if (!isCamera) return;
      const dep = dev.deployment;
      const poleCode = dep?.poleCode || dev.code.replace(/[^0-9]/g, '') || String(i + 1);
      const role: OdfLabelRecord['cameraRole'] =
        dep?.cameraRole ??
        (dev.type === 'camera_pole_10m'
          ? 'TC'
          : dev.type === 'anpr_camera'
            ? 'ANPR'
            : dev.type === 'dome_camera'
              ? 'DOME'
              : 'TT');
      const fullIp = dep?.ipAddress || `192.168.22.${11 + i}`;
      const lastOctet = extractLastIpOctet(fullIp) || String(11 + i);
      const odfNumber = dep?.odfNumber ?? 1;
      const idx = existingOdfByDevId.get(dev.id);
      if (idx !== undefined) {
        const cur = nextOdf[idx];
        const portNumber = dep?.odfPort ?? cur.portNumber;
        nextOdf[idx] = {
          ...cur,
          poleCode,
          cameraRole: role,
          fullIp,
          ipLastOctet: lastOctet,
          odfNumber,
          portNumber,
          cameraName: dev.name,
          label: formatOdfLabel(poleCode, role, lastOctet, odfNumber, portNumber),
        };
      } else {
        const portNumber = dep?.odfPort ?? nextAutoPort++;
        nextOdf.push({
          id: `odf-${dev.id}`,
          label: formatOdfLabel(poleCode, role, lastOctet, odfNumber, portNumber),
          poleCode,
          cameraRole: role,
          ipLastOctet: lastOctet,
          fullIp,
          odfNumber,
          portNumber,
          cameraName: dev.name,
          cameraTypeLabel: getInfraDeviceSpec(dev.type).shortName,
          linkedDeviceId: dev.id,
        });
      }
    });
  }

  return {
    ...existing,
    fiberSegments: nextFiber,
    odfLabels: nextOdf,
  };
}

export function transferToolBetweenCrews(
  inventory: ToolInventoryItem[],
  transfers: ToolTransferRecord[],
  payload: {
    itemId: string;
    quantity: number;
    toCrew: string;
    receiver: string;
    dateIso?: string;
    note?: string;
  }
): {
  ok: boolean;
  error?: string;
  inventory: ToolInventoryItem[];
  transfers: ToolTransferRecord[];
} {
  const source = inventory.find((i) => i.id === payload.itemId);
  if (!source) {
    return { ok: false, error: 'Không tìm thấy dụng cụ nguồn.', inventory, transfers };
  }
  const qty = Math.floor(payload.quantity);
  const toCrew = payload.toCrew.trim();
  if (!Number.isFinite(qty) || qty <= 0 || qty > source.quantity) {
    return {
      ok: false,
      error: `Số lượng chuyển phải từ 1 đến ${source.quantity}.`,
      inventory,
      transfers,
    };
  }
  if (!toCrew || toCrew.toLowerCase() === source.crewLocation.trim().toLowerCase()) {
    return { ok: false, error: 'Vui lòng chọn mũi nhận khác mũi gửi.', inventory, transfers };
  }

  const nextInventory: ToolInventoryItem[] = [];
  let mergedIntoTarget = false;

  for (const item of inventory) {
    if (item.id === source.id) {
      const remain = item.quantity - qty;
      if (remain > 0) {
        nextInventory.push({ ...item, quantity: remain });
      }
    } else if (
      !mergedIntoTarget &&
      item.crewLocation.trim().toLowerCase() === toCrew.toLowerCase() &&
      item.name.trim().toLowerCase() === source.name.trim().toLowerCase() &&
      item.spec.trim().toLowerCase() === source.spec.trim().toLowerCase() &&
      item.condition === source.condition
    ) {
      mergedIntoTarget = true;
      nextInventory.push({ ...item, quantity: item.quantity + qty });
    } else {
      nextInventory.push(item);
    }
  }

  if (!mergedIntoTarget) {
    nextInventory.push({
      ...source,
      id: `tool-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      quantity: qty,
      crewLocation: toCrew,
      note: payload.note || `Nhận chuyển từ ${source.crewLocation}`,
    });
  }

  const record: ToolTransferRecord = {
    id: `trf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dateIso: payload.dateIso || new Date().toISOString().slice(0, 10),
    itemName: `${source.name}${source.spec ? ` (${source.spec})` : ''}`,
    quantity: qty,
    unit: source.unit,
    fromCrew: source.crewLocation,
    toCrew,
    receiver: payload.receiver.trim() || 'Chưa ghi nhận',
    note: payload.note,
  };

  return {
    ok: true,
    inventory: nextInventory,
    transfers: [record, ...transfers],
  };
}

export interface MultiSiteProcurementRow {
  key: string;
  name: string;
  unit: string;
  unitPrice: number;
  bySite: Record<string, number>;
  totalQty: number;
  totalPrice: number;
}

export interface MultiSiteProcurementMatrix {
  siteLabels: string[];
  rows: MultiSiteProcurementRow[];
  grandTotal: number;
}

export function buildMultiSiteProcurementMatrix(
  projects: KuboProject[]
): MultiSiteProcurementMatrix {
  const siteLabels: string[] = [];
  const rowMap = new Map<string, MultiSiteProcurementRow>();

  const addEntry = (
    siteLabel: string,
    key: string,
    name: string,
    unit: string,
    qty: number,
    unitPrice: number
  ) => {
    if (qty <= 0) return;
    let row = rowMap.get(key);
    if (!row) {
      row = {
        key,
        name,
        unit,
        unitPrice,
        bySite: {},
        totalQty: 0,
        totalPrice: 0,
      };
      rowMap.set(key, row);
    }
    row.bySite[siteLabel] = Math.round(((row.bySite[siteLabel] ?? 0) + qty) * 100) / 100;
    row.totalQty = Math.round((row.totalQty + qty) * 100) / 100;
    if (row.unitPrice === 0 && unitPrice > 0) row.unitPrice = unitPrice;
    row.totalPrice = Math.round(row.totalQty * row.unitPrice);
  };

  projects.forEach((proj, idx) => {
    const label = proj.enterprise?.siteUnitCode || proj.name || `Khu vực ${idx + 1}`;
    const uniqueLabel = siteLabels.includes(label) ? `${label} (#${idx + 1})` : label;
    siteLabels.push(uniqueLabel);

    if (proj.site) {
      const siteBoq = calculateSiteBOQ(proj.site, 'all');
      for (const cable of siteBoq.cableRows) {
        addEntry(
          uniqueLabel,
          `site-cable-${cable.type}`,
          cable.name,
          'm',
          cable.billableLengthMeters,
          cable.unitPricePerMeter
        );
      }
      for (const dev of siteBoq.deviceRows) {
        addEntry(
          uniqueLabel,
          `site-dev-${dev.type}`,
          dev.name,
          'bộ',
          dev.quantity,
          dev.unitPrice
        );
      }
    }

    const buildingBoq = calculateFloorsBOQ(proj.floors, proj.materials, 'all');
    for (const line of buildingBoq.lineItems) {
      if (line.category === 'cable_tray' || line.category === 'furniture') {
        addEntry(
          uniqueLabel,
          `bldg-${line.id}`,
          line.name,
          line.unit,
          line.quantity,
          line.unitPrice
        );
      }
    }
  });

  const rows = [...rowMap.values()].sort((a, b) => b.totalPrice - a.totalPrice);
  const grandTotal = rows.reduce((sum, r) => sum + r.totalPrice, 0);
  return { siteLabels, rows, grandTotal };
}

// ============================================================================
// EXCEL (.XLSX) & MYTOOLCAMERA IMPORT / EXPORT
// ============================================================================

export function exportAssetRegisterToXlsx(project: KuboProject): Uint8Array {
  const assets = collectProjectAssets(project);
  const wb = XLSX.utils.book_new();
  const data: Array<Array<string | number>> = [
    [`${project.enterprise?.siteUnitCode || project.name}`],
    [`Tổng số: ${assets.length} thiết bị • Xuất từ Kubo Studio ${new Date().toLocaleString('vi-VN')}`],
    [],
    [
      '#',
      'Mã',
      'Loại thiết bị',
      'Hãng',
      'Model',
      'Serial',
      'MAC',
      'IP',
      'Cột',
      'Hạng mục',
      'Vị trí',
      'Trạng thái',
      'Ngày lắp',
    ],
    ...assets.map((a, idx) => [
      idx + 1,
      a.code,
      a.deviceTypeLabel,
      a.deployment.manufacturer ?? '',
      a.deployment.model ?? '',
      a.deployment.serialNumber ?? '',
      a.deployment.macAddress ?? '',
      a.deployment.ipAddress ?? '',
      a.deployment.poleCode ?? '',
      a.deployment.categoryItem ?? '',
      a.locationLabel,
      INSTALL_STATUS_LABELS[a.deployment.installStatus ?? 'in_stock'],
      a.deployment.installedAt ?? '',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Du lieu');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export interface ImportedAssetPatch {
  code?: string;
  name?: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  macAddress?: string;
  ipAddress?: string;
  poleCode?: string;
  locationLabel?: string;
  installStatus?: DeviceInstallStatus;
  installedAt?: string;
}

function parseVietnameseStatus(raw: string): DeviceInstallStatus | undefined {
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  if (s.includes('nghiệm thu') || s.includes('nghiem thu')) return 'commissioned';
  if (s.includes('đo kiểm') || s.includes('test') || s.includes('online')) return 'tested';
  if (s.includes('đã lắp') || s.includes('da lap')) return 'installed';
  if (s.includes('tập kết') || s.includes('tap ket')) return 'delivered';
  if (s.includes('lỗi') || s.includes('hỏng') || s.includes('fault')) return 'fault';
  if (s.includes('kho')) return 'in_stock';
  return undefined;
}

export function parseAssetRegisterXlsx(buffer: ArrayBuffer): ImportedAssetPatch[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<Array<string | number>>(sheet, { header: 1 });
  const headerIdx = rows.findIndex((r) =>
    r.some((c) => /serial|mac|loại thiết bị|loai thiet bi/i.test(String(c ?? '')))
  );
  if (headerIdx < 0) return [];
  const headers = rows[headerIdx].map((h) => String(h ?? '').trim().toLowerCase());
  const findCol = (re: RegExp) => headers.findIndex((h) => re.test(h));
  const cCode = findCol(/^mã$|^ma$|code/);
  const cName = findCol(/loại thiết bị|loai thiet bi|tên|ten|name/);
  const cBrand = findCol(/hãng|hang|manufacturer|brand/);
  const cModel = findCol(/model/);
  const cSerial = findCol(/serial/);
  const cMac = findCol(/^mac$|mac address/);
  const cIp = findCol(/^ip$|ip đầy đủ|ip address/);
  const cPole = findCol(/cột|cot|pole/);
  const cLoc = findCol(/vị trí|vi tri|location/);
  const cStatus = findCol(/trạng thái|trang thai|status/);
  const cDate = findCol(/ngày lắp|ngay lap|date/);

  const result: ImportedAssetPatch[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((cell) => String(cell ?? '').trim() === '')) continue;
    const cell = (idx: number) => (idx >= 0 ? String(r[idx] ?? '').trim() : '');
    const patch: ImportedAssetPatch = {
      code: cell(cCode) || undefined,
      name: cell(cName) || undefined,
      manufacturer: cell(cBrand) || undefined,
      model: cell(cModel) || undefined,
      serialNumber: cell(cSerial) || undefined,
      macAddress: cell(cMac) || undefined,
      ipAddress: cell(cIp) || undefined,
      poleCode: cell(cPole) || undefined,
      locationLabel: cell(cLoc) || undefined,
      installStatus: parseVietnameseStatus(cell(cStatus)),
      installedAt: cell(cDate) || undefined,
    };
    if (patch.name || patch.serialNumber || patch.ipAddress || patch.macAddress) {
      result.push(patch);
    }
  }
  return result;
}

export function parseMyToolCameraImport(rawText: string): ImportedAssetPatch[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { devices?: unknown[] })?.devices)
          ? (parsed as { devices: unknown[] }).devices
          : Array.isArray((parsed as { cameras?: unknown[] })?.cameras)
            ? (parsed as { cameras: unknown[] }).cameras
            : [];
      return list
        .map((item): ImportedAssetPatch => {
          const rec = item as Record<string, unknown>;
          return {
            code: String(rec.code ?? rec.id ?? '').trim() || undefined,
            name: String(rec.name ?? rec.deviceName ?? rec.channelName ?? '').trim() || undefined,
            manufacturer: String(rec.manufacturer ?? rec.brand ?? 'Hikvision').trim() || undefined,
            model: String(rec.model ?? rec.deviceType ?? '').trim() || undefined,
            serialNumber: String(rec.serial ?? rec.serialNumber ?? rec.sn ?? '').trim() || undefined,
            macAddress: String(rec.mac ?? rec.macAddress ?? '').trim() || undefined,
            ipAddress: String(rec.ip ?? rec.ipAddress ?? rec.host ?? '').trim() || undefined,
            poleCode: String(rec.pole ?? rec.poleCode ?? '').trim() || undefined,
            installStatus: rec.online === true || rec.status === 'online' ? 'tested' : 'installed',
          };
        })
        .filter((p) => Boolean(p.ipAddress || p.macAddress || p.serialNumber || p.name));
    } catch {
      return [];
    }
  }

  // CSV fallback (MyToolCamera / SADP CSV export)
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(sep).map((h) => h.replace(/^"|"$/g, '').trim().toLowerCase());
  const idxOf = (re: RegExp) => headers.findIndex((h) => re.test(h));
  const cIp = idxOf(/ip/);
  const cMac = idxOf(/mac/);
  const cSn = idxOf(/serial|sn/);
  const cModel = idxOf(/model|type/);
  const cName = idxOf(/name|camera|tên/);
  const cPole = idxOf(/pole|cột|cot/);

  return lines.slice(1).map((line): ImportedAssetPatch => {
    const cols = line.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
    const get = (i: number) => (i >= 0 ? cols[i] || undefined : undefined);
    return {
      ipAddress: get(cIp),
      macAddress: get(cMac),
      serialNumber: get(cSn),
      model: get(cModel),
      name: get(cName),
      poleCode: get(cPole),
      installStatus: 'tested',
    };
  });
}

export function exportIpAndRackToXlsx(enterprise: EnterpriseOperationsData): Uint8Array {
  const wb = XLSX.utils.book_new();
  const rack = enterprise.rackLayouts[0];
  const rackRows: Array<Array<string | number>> = [
    [rack ? rack.name : 'RACK 42U'],
    ['U', 'Hostname', 'Device', 'Model', 'Serial', 'IP', 'U'],
  ];
  const totalU = rack?.totalU ?? 42;
  for (let u = totalU; u >= 1; u--) {
    const slot = rack?.slots.find((s) => u >= s.uStart && u < s.uStart + s.uHeight);
    const isTop = slot && u === slot.uStart + slot.uHeight - 1;
    rackRows.push([
      u,
      isTop ? slot.hostname : slot ? '↑' : '',
      isTop ? slot.deviceName : '',
      isTop ? slot.model ?? '' : '',
      isTop ? slot.serial ?? '' : '',
      isTop ? slot.ip ?? '' : '',
      u,
    ]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rackRows), 'Rack');

  const vlanRows: Array<Array<string | number>> = [
    ['STT', 'Đơn vị, Kho', 'Ý nghĩa', 'VLAN ID', 'Dải IP', 'Gateway', 'Ghi chú'],
    ...enterprise.vlanPlans.map((v, i) => [
      i + 1,
      v.unitCode,
      v.purpose,
      v.vlanId,
      v.subnetCidr,
      v.gateway,
      v.note ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(vlanRows), 'Quy Hoach IP');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export function exportOdfLabelsToXlsx(enterprise: EnterpriseOperationsData): Uint8Array {
  const wb = XLSX.utils.book_new();
  const listRows: Array<Array<string | number>> = [
    [
      'STT',
      'Nhãn',
      'Cột',
      'Loại',
      'IP (octet cuối)',
      'ODF',
      'Port',
      'Tên camera',
      'Loại camera',
      'IP đầy đủ',
      'Ghi chú',
    ],
    ...enterprise.odfLabels.map((r, i) => [
      i + 1,
      r.label,
      r.poleCode,
      r.cameraRole,
      r.ipLastOctet,
      r.odfNumber,
      r.portNumber,
      r.cameraName,
      r.cameraTypeLabel,
      r.fullIp,
      r.note ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(listRows), 'Danh sach nhan');

  const stripRows: Array<Array<string | number>> = [
    ['ODF', 'Port', 'Nhãn in thanh quản lý', 'IP', 'Tên thiết bị'],
    ...[...enterprise.odfLabels]
      .sort((a, b) => a.odfNumber - b.odfNumber || a.portNumber - b.portNumber)
      .map((r) => [`ODF-${r.odfNumber}`, `P${r.portNumber}`, r.label, r.fullIp, r.cameraName]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(stripRows), 'In nhan thanh quan ly');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export function exportFiberSegmentsToXlsx(enterprise: EnterpriseOperationsData): Uint8Array {
  const wb = XLSX.utils.book_new();
  const rows: Array<Array<string | number>> = [
    [
      'STT',
      'Khu vực',
      'Loại cáp',
      'ĐVT',
      'Tuyến',
      'Tính toán mặt bằng (m)',
      'Cáp về (m)',
      'Thừa / Thiếu (m)',
      'Sợi sử dụng',
      'Tổng sợi',
      'Ghi chú',
    ],
    ...enterprise.fiberSegments.map((s, i) => [
      i + 1,
      s.siteLabel,
      `Cáp quang ${s.fiberType}`,
      'm',
      s.segmentName,
      s.designMeters,
      s.deliveredMeters,
      s.deliveredMeters - s.designMeters,
      s.usedCores,
      s.totalCores,
      s.note ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Doan cap');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export function exportInspectionToXlsx(enterprise: EnterpriseOperationsData): Uint8Array {
  const wb = XLSX.utils.book_new();
  const rows: Array<Array<string | number>> = [
    [
      'STT',
      'Mục HĐ',
      'Thiết bị / Thành phần',
      'Model / Mã',
      'Hãng',
      'Xuất xứ',
      'ĐVT',
      'SL HĐ',
      'SL thực tế',
      'Phân bổ',
      'Số C/O',
      'Ngày C/O',
      'C/Q',
      'Catalog',
      'Phiếu KT',
      'Trạng thái',
    ],
  ];
  enterprise.inspectionItems.forEach((item, idx) => {
    rows.push([
      idx + 1,
      item.contractItem,
      item.equipmentName,
      item.model,
      item.manufacturer,
      item.origin,
      item.unit,
      item.contractQty,
      item.actualQty,
      item.allocation,
      item.coNumber,
      item.coDate,
      item.cqStatus === 'ok' ? 'Đủ' : item.cqStatus === 'missing' ? 'Thiếu' : 'Chờ',
      item.catalogStatus === 'ok' ? 'Đủ' : 'Thiếu',
      item.testSheetCode,
      item.status === 'passed' ? 'Đạt' : item.status === 'incomplete' ? 'Thiếu hồ sơ' : 'Chờ kiểm',
    ]);
    item.subComponents.forEach((sub, sIdx) => {
      rows.push([
        `${idx + 1}.${sIdx + 1}`,
        '',
        `  └ ${sub.name}`,
        sub.model,
        sub.manufacturer,
        sub.origin,
        sub.unit,
        '-',
        sub.actualQty,
        '',
        sub.coNumber,
        sub.coDate,
        sub.cqStatus === 'ok' ? 'Đủ' : sub.cqStatus === 'missing' ? 'Thiếu' : 'Chờ',
        '',
        '',
        '',
      ]);
    });
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Thiet bi giam dinh');

  const commentRows: Array<Array<string | number>> = [
    ['STT', 'Nguồn', 'Mã tham chiếu', 'Nội dung comment', 'Phương án xử lý', 'Phụ trách', 'Hạn chốt', 'Trạng thái'],
    ...enterprise.inspectionComments.map((c, i) => [
      i + 1,
      c.source,
      c.refCode,
      c.comment,
      c.resolution,
      c.owner,
      c.dueDate,
      c.status,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(commentRows), 'Ra soat comment');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export function exportToolInventoryToXlsx(enterprise: EnterpriseOperationsData): Uint8Array {
  const wb = XLSX.utils.book_new();
  const invRows: Array<Array<string | number>> = [
    ['STT', 'Nhóm danh mục', 'Tên thiết bị / Dụng cụ', 'Hãng / Quy cách', 'SL', 'ĐVT', 'Tình trạng', 'Mũi thi công', 'Ghi chú'],
    ...enterprise.toolInventory.map((t, i) => [
      i + 1,
      t.category,
      t.name,
      t.spec,
      t.quantity,
      t.unit,
      TOOL_CONDITION_LABELS[t.condition],
      t.crewLocation,
      t.note ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(invRows), 'Kiem ke con lai');

  const trfRows: Array<Array<string | number>> = [
    ['STT', 'Ngày', 'Dụng cụ', 'SL', 'ĐVT', 'Từ mũi', 'Đến mũi', 'Người nhận', 'Ghi chú'],
    ...enterprise.toolTransfers.map((tr, i) => [
      i + 1,
      tr.dateIso,
      tr.itemName,
      tr.quantity,
      tr.unit,
      tr.fromCrew,
      tr.toCrew,
      tr.receiver,
      tr.note ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(trfRows), 'Luan chuyen');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

export function exportMultiSiteProcurementToXlsx(matrix: MultiSiteProcurementMatrix): Uint8Array {
  const wb = XLSX.utils.book_new();
  const header: Array<string | number> = [
    'STT',
    'Tên vật tư / thiết bị',
    'ĐVT',
    ...matrix.siteLabels,
    'Tổng KL',
    'Đơn giá (VND)',
    'Thành tiền (VND)',
  ];
  const rows: Array<Array<string | number>> = [
    ['TỔNG HỢP ĐẶT HÀNG VẬT TƯ / THIẾT BỊ LIÊN KHU VỰC'],
    header,
    ...matrix.rows.map((r, i) => [
      i + 1,
      r.name,
      r.unit,
      ...matrix.siteLabels.map((lbl) => r.bySite[lbl] ?? 0),
      r.totalQty,
      r.unitPrice,
      r.totalPrice,
    ]),
    [
      '',
      'TỔNG CỘNG',
      '',
      ...matrix.siteLabels.map(() => ''),
      '',
      '',
      matrix.grandTotal,
    ],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Dat hang');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildOdfLabelsPrintHtml(
  project: KuboProject,
  enterprise: EnterpriseOperationsData
): string {
  const cards = enterprise.odfLabels
    .map(
      (r) => `<div class="lbl">
        <div class="code">${escapeHtml(r.label)}</div>
        <div class="meta">${escapeHtml(r.cameraName)} • ${escapeHtml(r.fullIp)}</div>
        <div class="sub">ODF-${r.odfNumber} • Port ${r.portNumber} • Cột ${escapeHtml(r.poleCode)}</div>
      </div>`
    )
    .join('');

  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><title>In tem nhãn ODF — ${escapeHtml(project.name)}</title>
  <style>
    body{font-family:Arial,sans-serif;margin:12mm;color:#0f172a}
    h1{font-size:15px;margin:0 0 10px}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
    .lbl{border:1.5px solid #0f172a;border-radius:4px;padding:6px 8px;break-inside:avoid}
    .code{font-family:monospace;font-size:13px;font-weight:700;color:#1d4ed8}
    .meta{font-size:10px;margin-top:2px;font-weight:600}
    .sub{font-size:9px;color:#475569;margin-top:1px}
  </style></head><body>
  <h1>TEM NHÃN THIẾT BỊ & THANH ODF — ${escapeHtml(enterprise.siteUnitCode)} (${enterprise.odfLabels.length} nhãn)</h1>
  <div class="grid">${cards}</div>
  </body></html>`;
}

export function buildHandoverMinutesPrintHtml(
  project: KuboProject,
  enterprise: EnterpriseOperationsData,
  kind: 'equipment' | 'keys' | 'progress_report'
): string {
  const todayStr = new Date().toLocaleDateString('vi-VN');
  const assets = collectProjectAssets(project);

  let title = 'BIÊN BẢN BÀN GIAO THIẾT BỊ CHO ĐƠN VỊ SỬ DỤNG';
  let bodyHtml = '';

  if (kind === 'equipment') {
    bodyHtml = `<table><thead><tr><th>STT</th><th>Mã</th><th>Thiết bị</th><th>Hãng / Model</th><th>Serial</th><th>IP / MAC</th><th>Vị trí</th><th>Trạng thái</th></tr></thead><tbody>
      ${assets
        .map(
          (a, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(a.code)}</td><td>${escapeHtml(a.name)}</td><td>${escapeHtml([a.deployment.manufacturer, a.deployment.model].filter(Boolean).join(' '))}</td><td>${escapeHtml(a.deployment.serialNumber ?? '')}</td><td>${escapeHtml([a.deployment.ipAddress, a.deployment.macAddress].filter(Boolean).join(' / '))}</td><td>${escapeHtml(a.locationLabel)}</td><td>${escapeHtml(INSTALL_STATUS_LABELS[a.deployment.installStatus ?? 'in_stock'])}</td></tr>`
        )
        .join('')}
    </tbody></table>`;
  } else if (kind === 'keys') {
    title = 'BIÊN BẢN BÀN GIAO CHÌA KHÓA TỦ KỸ THUẬT';
    bodyHtml = `<table><thead><tr><th>STT</th><th>Mã tủ</th><th>Vị trí</th><th>Số chìa</th><th>Người nhận</th><th>Ngày bàn giao</th><th>Trạng thái</th></tr></thead><tbody>
      ${enterprise.keyHandovers
        .map(
          (k, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(k.cabinetCode)}</td><td>${escapeHtml(k.location)}</td><td>${k.keyCount}</td><td>${escapeHtml(k.handedOverTo)}</td><td>${escapeHtml(k.handedOverAt ?? '')}</td><td>${k.status === 'handed_over' ? 'Đã bàn giao' : 'Chờ bàn giao'}</td></tr>`
        )
        .join('')}
    </tbody></table>`;
  } else {
    title = 'BÁO CÁO TIẾN ĐỘ & NHẬT KÝ HIỆN TRƯỜNG';
    const ganttHtml = `<h3>1. Tiến độ các hạng mục (${enterprise.totalWeeks} tuần)</h3>
      <table><thead><tr><th>Giai đoạn</th><th>Hạng mục</th><th>Mũi</th><th>Tuần</th><th>Tiến độ</th></tr></thead><tbody>
      ${enterprise.ganttTasks
        .map(
          (g) => `<tr><td>${escapeHtml(g.phaseGroup)}</td><td>${escapeHtml(g.name)}</td><td>${escapeHtml(g.crewLocation)}</td><td>T${g.startWeek}–T${g.endWeek}</td><td>${g.progressPercent}%</td></tr>`
        )
        .join('')}
      </tbody></table>`;
    const photoHtml =
      enterprise.fieldLogs.length > 0
        ? `<h3>2. Ảnh hiện trường theo ngày (${enterprise.fieldLogs.length} ảnh)</h3>
        <div class="photos">${enterprise.fieldLogs
          .map(
            (p) => `<figure><img src="${p.dataUrl}"/><figcaption><strong>${escapeHtml(p.dateIso)} • ${escapeHtml(p.poleOrZone)}</strong> — ${escapeHtml(p.workCategory)}: ${escapeHtml(p.caption)}</figcaption></figure>`
          )
          .join('')}</div>`
        : '';
    bodyHtml = ganttHtml + photoHtml;
  }

  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
  <style>
    body{font-family:'Times New Roman',serif;margin:16mm;color:#0f172a;font-size:12pt}
    .hdr{text-align:center;margin-bottom:14px}
    .hdr h2{margin:6px 0 4px;font-size:15pt}
    .meta{font-size:11pt;margin-bottom:12px;line-height:1.5}
    table{width:100%;border-collapse:collapse;font-size:10pt;margin:8px 0 16px}
    th,td{border:1px solid #334155;padding:5px 6px;text-align:left}
    th{background:#e2e8f0}
    .photos{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
    figure{margin:0;border:1px solid #cbd5e1;padding:6px;break-inside:avoid}
    figure img{width:100%;height:auto;display:block}
    figcaption{font-size:9.5pt;margin-top:4px}
    .sig{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:28px;text-align:center}
  </style></head><body>
  <div class="hdr">
    <div><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br/>Độc lập - Tự do - Hạnh phúc</div>
    <h2>${escapeHtml(title)}</h2>
    <div><em>Ngày lập: ${escapeHtml(todayStr)}</em></div>
  </div>
  <div class="meta">
    <div><strong>Gói thầu / Dự án:</strong> ${escapeHtml(enterprise.programName)} (${escapeHtml(enterprise.contractCode)})</div>
    <div><strong>Đơn vị sử dụng:</strong> ${escapeHtml(project.clientName || enterprise.siteUnitCode)} — ${escapeHtml(project.address || '')}</div>
    <div><strong>Nhà thầu thực hiện:</strong> ${escapeHtml(enterprise.contractorName)}</div>
  </div>
  ${bodyHtml}
  <div class="sig">
    <div><strong>ĐẠI DIỆN ĐƠN VỊ SỬ DỤNG</strong><br/><em>(Ký, ghi rõ họ tên)</em></div>
    <div><strong>ĐẠI DIỆN NHÀ THẦU</strong><br/><em>(Ký, ghi rõ họ tên)</em></div>
  </div>
  </body></html>`;
}

export async function watermarkFieldPhotoFile(
  file: File,
  stampLines: string[]
): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được ảnh tải lên.'));
      el.src = url;
    });
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(1, img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
    ctx.drawImage(img, 0, 0, w, h);

    const cleanLines = stampLines.filter((l) => l.trim().length > 0);
    if (cleanLines.length > 0) {
      const fontSize = Math.max(13, Math.round(w * 0.018));
      const lineH = Math.round(fontSize * 1.38);
      const pad = Math.round(fontSize * 0.75);
      const boxH = cleanLines.length * lineH + pad * 2;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(0, h - boxH, w, boxH);
      ctx.font = `600 ${fontSize}px monospace, sans-serif`;
      ctx.fillStyle = '#F8FAFC';
      cleanLines.forEach((line, idx) => {
        ctx.fillText(line, pad, h - boxH + pad + fontSize + idx * lineH);
      });
    }
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
