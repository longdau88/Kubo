import { describe, expect, it } from 'vitest';
import * as XLSX from '@e965/xlsx';
import { createSampleCompoundProject } from '../schema/kuboSchema';
import {
  buildHandoverMinutesPrintHtml,
  buildMultiSiteProcurementMatrix,
  buildOdfLabelsPrintHtml,
  computeFiberSegmentSummary,
  createDefaultEnterpriseData,
  exportAssetRegisterToXlsx,
  exportInspectionToXlsx,
  exportIpAndRackToXlsx,
  exportMultiSiteProcurementToXlsx,
  exportOdfLabelsToXlsx,
  exportToolInventoryToXlsx,
  findDuplicateOdfPorts,
  findDuplicateVlanOrSubnets,
  formatOdfLabel,
  parseAssetRegisterXlsx,
  parseMyToolCameraImport,
  transferToolBetweenCrews,
} from '../enterprise/enterpriseEngine';
import { buildFurniture3DGroup } from '../furniture/furniture3DBuilder';
import { getFurniturePreset } from '../furniture/furnitureCatalog';
import { buildInfraDevice3DMesh, getInfraDeviceSpec } from '../site/siteInfraCatalog';

describe('Enterprise Operations Engine (M1-M9)', () => {
  it('formats ODF labels per company standard and detects port & VLAN conflicts', () => {
    expect(formatOdfLabel('1', 'TT', '11', 1, 76)).toBe('C1-TT-11-P1.76');
    expect(formatOdfLabel('C12', 'TC', '24', 1, 58)).toBe('C12-TC-24-P1.58');

    const dups = findDuplicateOdfPorts([
      {
        id: '1',
        label: 'C1-TT-11-P1.76',
        poleCode: '1',
        cameraRole: 'TT',
        ipLastOctet: '11',
        fullIp: '192.168.22.11',
        odfNumber: 1,
        portNumber: 76,
        cameraName: 'Cam 1',
        cameraTypeLabel: 'PTZ',
      },
      {
        id: '2',
        label: 'C2-TT-12-P1.76',
        poleCode: '2',
        cameraRole: 'TT',
        ipLastOctet: '12',
        fullIp: '192.168.22.12',
        odfNumber: 1,
        portNumber: 76,
        cameraName: 'Cam 2',
        cameraTypeLabel: 'PTZ',
      },
    ]);
    expect(dups.has('1:76')).toBe(true);

    const vlanConflicts = findDuplicateVlanOrSubnets([
      { id: 'v1', unitCode: 'K899', purpose: 'Cam', vlanId: 20, subnetCidr: '192.168.20.0/24', gateway: '192.168.20.1' },
      { id: 'v2', unitCode: 'X265', purpose: 'Cam', vlanId: 20, subnetCidr: '192.168.20.0/24', gateway: '192.168.20.1' },
    ]);
    expect(vlanConflicts.duplicateVlans.has(20)).toBe(true);
    expect(vlanConflicts.duplicateSubnets.has('192.168.20.0/24')).toBe(true);
  });

  it('computes fiber optic delivery surplus/deficit and core utilization warnings', () => {
    const summary = computeFiberSegmentSummary([
      {
        id: 'f1',
        siteLabel: 'K899',
        segmentName: 'Đoạn Sv-11',
        fiberType: '96FO',
        designMeters: 1808,
        deliveredMeters: 2200,
        usedCores: 48,
        totalCores: 96,
      },
      {
        id: 'f2',
        siteLabel: 'K899',
        segmentName: 'Đoạn 11-18',
        fiberType: '24FO',
        designMeters: 1125,
        deliveredMeters: 1931,
        usedCores: 21,
        totalCores: 24,
      },
    ]);
    expect(summary.totalDesignMeters).toBe(2933);
    expect(summary.totalDeliveredMeters).toBe(4131);
    expect(summary.totalSurplusMeters).toBe(1198);
    expect(summary.highCoreUsageCount).toBe(1);
  });

  it('transfers tools between crews atomically and prevents over-transfer', () => {
    const initial = [
      {
        id: 't1',
        category: 'Máy móc & Thiết bị' as const,
        name: 'Súng bắn vít pin',
        spec: 'TOYAMA',
        quantity: 3,
        unit: 'Cái',
        condition: 'normal' as const,
        crewLocation: 'Mũi 1 - Đoài Phương',
      },
    ];
    const invalid = transferToolBetweenCrews(initial, [], {
      itemId: 't1',
      quantity: 5,
      toCrew: 'Mũi 2 - Sóc Sơn',
      receiver: 'Anh Nam',
    });
    expect(invalid.ok).toBe(false);

    const moved = transferToolBetweenCrews(initial, [], {
      itemId: 't1',
      quantity: 2,
      toCrew: 'Mũi 2 - Sóc Sơn',
      receiver: 'Anh Nam',
    });
    expect(moved.ok).toBe(true);
    expect(moved.inventory).toHaveLength(2);
    expect(moved.inventory.find((i) => i.crewLocation === 'Mũi 1 - Đoài Phương')?.quantity).toBe(1);
    expect(moved.inventory.find((i) => i.crewLocation === 'Mũi 2 - Sóc Sơn')?.quantity).toBe(2);
    expect(moved.transfers).toHaveLength(1);
  });

  it('exports and roundtrip-imports App QL Excel and MyToolCamera JSON/CSV', () => {
    const project = createSampleCompoundProject();
    if (project.site && project.site.devices[0]) {
      project.site.devices[0].deployment = {
        assetCode: 'CAM-01',
        manufacturer: 'Hikvision',
        model: 'DS-2CD2047G2',
        serialNumber: 'GV6669091',
        macAddress: '84:94:59:3D:8F:9D',
        ipAddress: '192.168.22.11',
        poleCode: 'C1',
        installStatus: 'installed',
      };
    }

    const bytes = exportAssetRegisterToXlsx(project);
    const parsed = parseAssetRegisterXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(parsed.some((p) => p.serialNumber === 'GV6669091' && p.ipAddress === '192.168.22.11')).toBe(true);

    const fromJson = parseMyToolCameraImport(
      JSON.stringify([{ ip: '192.168.22.15', mac: 'AA:BB:CC:DD:EE:01', serial: 'SN123', online: true }])
    );
    expect(fromJson).toHaveLength(1);
    expect(fromJson[0].installStatus).toBe('tested');

    const fromCsv = parseMyToolCameraImport('IP,MAC,Serial,Name\n192.168.22.16,AA:BB:CC:DD:EE:02,SN456,Cam Cong');
    expect(fromCsv).toHaveLength(1);
    expect(fromCsv[0].serialNumber).toBe('SN456');
  });

  it('builds multi-site procurement matrix and exports all Excel & printable HTML packs cleanly', () => {
    const p1 = createSampleCompoundProject();
    p1.name = 'K61 Đoài Phương';
    const p2 = createSampleCompoundProject();
    p2.id = 'proj-2';
    p2.name = 'Lữ 86 Sóc Sơn';

    const enterprise = createDefaultEnterpriseData(p1);
    expect(enterprise.fiberSegments.length).toBeGreaterThan(0);
    expect(enterprise.odfLabels.length).toBeGreaterThan(0);

    const ipWb = XLSX.read(exportIpAndRackToXlsx(enterprise), { type: 'array' });
    expect(ipWb.SheetNames).toEqual(['Rack', 'Quy Hoach IP']);

    const odfWb = XLSX.read(exportOdfLabelsToXlsx(enterprise), { type: 'array' });
    expect(odfWb.SheetNames).toEqual(['Danh sach nhan', 'In nhan thanh quan ly']);

    const inspWb = XLSX.read(exportInspectionToXlsx(enterprise), { type: 'array' });
    expect(inspWb.SheetNames).toEqual(['Thiet bi giam dinh', 'Ra soat comment']);

    const toolWb = XLSX.read(exportToolInventoryToXlsx(enterprise), { type: 'array' });
    expect(toolWb.SheetNames).toEqual(['Kiem ke con lai', 'Luan chuyen']);

    const matrix = buildMultiSiteProcurementMatrix([p1, p2]);
    expect(matrix.siteLabels).toHaveLength(2);
    expect(matrix.rows.length).toBeGreaterThan(0);
    const msWb = XLSX.read(exportMultiSiteProcurementToXlsx(matrix), { type: 'array' });
    expect(msWb.SheetNames).toEqual(['Dat hang']);

    expect(buildOdfLabelsPrintHtml(p1, enterprise)).toContain('TEM NHÃN THIẾT BỊ');
    expect(buildHandoverMinutesPrintHtml(p1, enterprise, 'equipment')).toContain('BIÊN BẢN BÀN GIAO THIẾT BỊ');
    expect(buildHandoverMinutesPrintHtml(p1, enterprise, 'keys')).toContain('CHÌA KHÓA');
    expect(buildHandoverMinutesPrintHtml(p1, enterprise, 'progress_report')).toContain('BÁO CÁO TIẾN ĐỘ');
  });

  it('renders all M8 specialized indoor & outdoor 3D devices cleanly', () => {
    const indoorPresets = [
      'tdk_control_panel',
      'env_sensor_hts401',
      'gas_sensor_prosense',
      'fire_panel_yunyang',
      'solar_inverter',
      'video_wall_65',
      'ptz_keyboard',
      'nvr_128ch',
      'network_rack_10u',
    ] as const;

    for (const presetId of indoorPresets) {
      const preset = getFurniturePreset(presetId);
      const group = buildFurniture3DGroup({
        id: `f-${presetId}`,
        presetId,
        name: preset.name,
        category: preset.category,
        position: { x: 0, y: 0 },
        width: preset.width,
        depth: preset.depth,
        height: preset.height,
        rotation: 0,
        color: preset.defaultColor,
        unitPrice: preset.defaultPrice,
        phase: 'new',
      });
      expect(group.children.length).toBeGreaterThan(0);
    }

    const outdoorTypes = [
      'camera_pole_5m',
      'camera_pole_10m',
      'anpr_camera',
      'barrier_gate',
      'guard_booth',
      'grounding_pit',
      'solar_array',
    ] as const;

    for (const type of outdoorTypes) {
      const spec = getInfraDeviceSpec(type);
      const mesh = buildInfraDevice3DMesh({
        id: `d-${type}`,
        type,
        code: `${spec.codePrefix}-01`,
        name: spec.name,
        position: { x: 5, y: 5 },
        elevationOffset: spec.defaultElevation,
        rotation: 0,
        unitPrice: spec.defaultPriceVnd,
        phase: 'new',
        deployment: { installStatus: 'installed' },
      });
      expect(mesh.children.length).toBeGreaterThan(0);
    }
  });
});
