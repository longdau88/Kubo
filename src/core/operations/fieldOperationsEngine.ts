import * as XLSX from '@e965/xlsx';
import type {
  AttendanceRecord,
  CableTrenchRecord,
  FiberSpliceRecord,
  TechnicalSpecComplianceRecord,
  VehiclePassRecord,
} from '../schema/kuboSchema';

export interface Tia598ColorInfo {
  index: number;
  nameVi: string;
  nameEn: string;
  hex: string;
  textHex: string;
}

/** Standard TIA/EIA-598-C 12-Color Optical Fiber Identification */
export const TIA598_COLORS: Tia598ColorInfo[] = [
  { index: 1, nameVi: 'Xanh dương', nameEn: 'Blue', hex: '#2563EB', textHex: '#FFFFFF' },
  { index: 2, nameVi: 'Cam', nameEn: 'Orange', hex: '#EA580C', textHex: '#FFFFFF' },
  { index: 3, nameVi: 'Xanh lá', nameEn: 'Green', hex: '#16A34A', textHex: '#FFFFFF' },
  { index: 4, nameVi: 'Nâu', nameEn: 'Brown', hex: '#92400E', textHex: '#FFFFFF' },
  { index: 5, nameVi: 'Xám', nameEn: 'Slate', hex: '#64748B', textHex: '#FFFFFF' },
  { index: 6, nameVi: 'Trắng', nameEn: 'White', hex: '#F8FAFC', textHex: '#0F172A' },
  { index: 7, nameVi: 'Đỏ', nameEn: 'Red', hex: '#DC2626', textHex: '#FFFFFF' },
  { index: 8, nameVi: 'Đen', nameEn: 'Black', hex: '#111827', textHex: '#FFFFFF' },
  { index: 9, nameVi: 'Vàng', nameEn: 'Yellow', hex: '#EAB308', textHex: '#0F172A' },
  { index: 10, nameVi: 'Tím', nameEn: 'Violet', hex: '#7C3AED', textHex: '#FFFFFF' },
  { index: 11, nameVi: 'Hồng', nameEn: 'Rose', hex: '#EC4899', textHex: '#FFFFFF' },
  { index: 12, nameVi: 'Xanh ngọc', nameEn: 'Aqua', hex: '#06B6D4', textHex: '#0F172A' },
];

export function getTia598Color(coreIndex: number): Tia598ColorInfo {
  const safe = ((Math.max(1, Math.round(coreIndex)) - 1) % 12) + 1;
  return TIA598_COLORS[safe - 1];
}

export function getTia598TubeAndCore(fiberNumber: number): {
  tube: Tia598ColorInfo;
  core: Tia598ColorInfo;
} {
  const n = Math.max(1, Math.round(fiberNumber));
  const tubeIdx = Math.floor((n - 1) / 12) + 1;
  const coreIdx = ((n - 1) % 12) + 1;
  return {
    tube: getTia598Color(tubeIdx),
    core: getTia598Color(coreIdx),
  };
}

export function createDefaultFiberSplices(): FiberSpliceRecord[] {
  return [
    {
      id: 'spl-1',
      rootOdf: 'PHÒNG SERVER ODF 96-1',
      rootCoreIndex: 1,
      branchOdf: 'ODF 24-1 C04',
      branchCoreIndex: 1,
      poleCode: 'C01',
      cameraCode: 'VT01-C01',
      fiberCount: 2,
      tubeColorIndex: 1,
      coreColorIndex: 1,
      spliceLossDb: 0.04,
      status: 'tested_otdr',
      note: 'Đo OTDR đạt < 0.1dB',
    },
    {
      id: 'spl-2',
      rootOdf: 'PHÒNG SERVER ODF 96-1',
      rootCoreIndex: 2,
      branchOdf: 'ODF 24-1 C04',
      branchCoreIndex: 2,
      poleCode: 'C02',
      cameraCode: 'VT02-C01',
      fiberCount: 2,
      tubeColorIndex: 1,
      coreColorIndex: 2,
      spliceLossDb: 0.05,
      status: 'spliced',
    },
    {
      id: 'spl-3',
      rootOdf: 'PHÒNG SERVER ODF 96-1',
      rootCoreIndex: 3,
      branchOdf: 'ODF 24-1 C04',
      branchCoreIndex: 3,
      poleCode: 'C03',
      cameraCode: 'VT03-C01',
      fiberCount: 2,
      tubeColorIndex: 1,
      coreColorIndex: 3,
      spliceLossDb: 0.06,
      status: 'planned',
    },
  ];
}

export function summarizeFiberSplices(splices: FiberSpliceRecord[]): {
  totalRows: number;
  totalSplicedCores: number;
  testedCount: number;
  avgLossDb: number;
  highLossCount: number;
} {
  let totalSplicedCores = 0;
  let testedCount = 0;
  let lossSum = 0;
  let lossItems = 0;
  let highLossCount = 0;
  for (const s of splices) {
    totalSplicedCores += Math.max(0, s.fiberCount);
    if (s.status === 'tested_otdr') testedCount++;
    if (typeof s.spliceLossDb === 'number' && Number.isFinite(s.spliceLossDb)) {
      lossSum += s.spliceLossDb;
      lossItems++;
      if (s.spliceLossDb > 0.15) highLossCount++;
    }
  }
  return {
    totalRows: splices.length,
    totalSplicedCores,
    testedCount,
    avgLossDb: lossItems > 0 ? Math.round((lossSum / lossItems) * 1000) / 1000 : 0,
    highLossCount,
  };
}

export function exportFiberSplicesXlsx(splices: FiberSpliceRecord[], unitCode: string): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`BẢNG HÀN NỐI CÁP QUANG CHI TIẾT (CHUẨN MÀU TIA-598) — ${unitCode}`],
    ['STT', 'ODF Gốc', 'Sợi gốc', 'ODF Nhánh', 'Sợi nhánh', 'Màu ống lỏng', 'Màu sợi', 'Vị trí Cột', 'Mã Camera', 'Số mối hàn', 'Suy hao OTDR (dB)', 'Trạng thái', 'Ghi chú'],
    ...splices.map((s, i) => [
      i + 1,
      s.rootOdf,
      s.rootCoreIndex,
      s.branchOdf,
      s.branchCoreIndex,
      getTia598Color(s.tubeColorIndex).nameVi,
      getTia598Color(s.coreColorIndex).nameVi,
      s.poleCode,
      s.cameraCode,
      s.fiberCount,
      s.spliceLossDb ?? '',
      s.status === 'tested_otdr' ? 'Đã đo OTDR' : s.status === 'spliced' ? 'Đã hàn' : 'Kế hoạch',
      s.note ?? '',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'HanCap');
  XLSX.writeFile(wb, `HanCap_Quang_${unitCode || 'Kubo'}.xlsx`);
}

export function createDefaultCableTrenches(unitCode: string): CableTrenchRecord[] {
  return [
    {
      id: 'tr-1',
      siteLabel: unitCode || 'Khu vực chính',
      routeSegment: 'Phòng Server -> Hố ga H1 -> Cột C04',
      conduitType: 'Ống HDPE D50/40',
      trenchType: 'Đào đất rãnh cáp',
      designMeters: 185,
      actualMeters: 192,
      manholeCount: 3,
      poleCount: 4,
      status: 'conduit_laid',
      note: 'Đã rải băng cảnh báo cáp ngầm',
    },
    {
      id: 'tr-2',
      siteLabel: unitCode || 'Khu vực chính',
      routeSegment: 'Cột C04 -> Cổng kiểm soát xe (ANPR)',
      conduitType: 'Ống HDPE D40/30',
      trenchType: 'Cắt bê tông',
      designMeters: 64,
      actualMeters: 64,
      manholeCount: 1,
      poleCount: 2,
      status: 'restored',
      note: 'Đã hoàn trả mặt đường bê tông',
    },
  ];
}

export function summarizeCableTrenches(trenches: CableTrenchRecord[]): {
  totalDesignMeters: number;
  totalActualMeters: number;
  totalManholes: number;
  totalPoles: number;
  restoredCount: number;
} {
  let totalDesignMeters = 0;
  let totalActualMeters = 0;
  let totalManholes = 0;
  let totalPoles = 0;
  let restoredCount = 0;
  for (const t of trenches) {
    totalDesignMeters += Math.max(0, t.designMeters);
    totalActualMeters += Math.max(0, t.actualMeters);
    totalManholes += Math.max(0, t.manholeCount);
    totalPoles += Math.max(0, t.poleCount);
    if (t.status === 'restored') restoredCount++;
  }
  return {
    totalDesignMeters: Math.round(totalDesignMeters * 100) / 100,
    totalActualMeters: Math.round(totalActualMeters * 100) / 100,
    totalManholes,
    totalPoles,
    restoredCount,
  };
}

export function exportCableTrenchesXlsx(trenches: CableTrenchRecord[], unitCode: string): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`TỔNG HỢP CHI TIẾT TUYẾN CÁP, ỐNG HDPE, HỐ GA & CỘT — ${unitCode}`],
    ['STT', 'Khu vực', 'Đoạn tuyến', 'Loại ống bảo vệ', 'Biện pháp thi công', 'Thiết kế (m)', 'Thực tế (m)', 'Chênh lệch (m)', 'Hố ga', 'Cột', 'Trạng thái', 'Ghi chú'],
    ...trenches.map((t, i) => [
      i + 1,
      t.siteLabel,
      t.routeSegment,
      t.conduitType,
      t.trenchType,
      t.designMeters,
      t.actualMeters,
      Math.round((t.actualMeters - t.designMeters) * 100) / 100,
      t.manholeCount,
      t.poleCount,
      t.status,
      t.note ?? '',
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Chi-tiet-tuyen');
  XLSX.writeFile(wb, `TH_Chi_Tiet_Tuyen_Cap_${unitCode || 'Kubo'}.xlsx`);
}

export interface AttendancePersonSummary {
  personnelName: string;
  crewLocation: string;
  daysLogged: number;
  totalWorkUnits: number;
  totalOvertimeHours: number;
}

export function summarizeAttendanceByPerson(records: AttendanceRecord[]): AttendancePersonSummary[] {
  const map = new Map<string, AttendancePersonSummary>();
  for (const r of records) {
    const key = r.personnelName.trim() || 'Chưa rõ tên';
    const existing = map.get(key) ?? {
      personnelName: key,
      crewLocation: r.crewLocation,
      daysLogged: 0,
      totalWorkUnits: 0,
      totalOvertimeHours: 0,
    };
    existing.daysLogged += 1;
    existing.totalWorkUnits = Math.round((existing.totalWorkUnits + (r.workUnits || 0)) * 100) / 100;
    existing.totalOvertimeHours = Math.round((existing.totalOvertimeHours + (r.overtimeHours || 0)) * 100) / 100;
    map.set(key, existing);
  }
  return Array.from(map.values()).sort((a, b) => b.totalWorkUnits - a.totalWorkUnits);
}

export function exportAttendanceXlsx(records: AttendanceRecord[], unitCode: string): void {
  const wb = XLSX.utils.book_new();
  const detailRows = [
    [`BẢNG CHẤM CÔNG HÀNG NGÀY — ${unitCode}`],
    ['Ngày', 'Họ và Tên Nhân Sự', 'Tổ / Khu vực', 'Giờ bắt đầu', 'Giờ kết thúc', 'Tổng số công', 'Tăng ca (giờ)', 'Ký xác nhận', 'Ghi chú'],
    ...records.map((r) => [
      r.dateIso,
      r.personnelName,
      r.crewLocation,
      r.startTime,
      r.endTime,
      r.workUnits,
      r.overtimeHours,
      r.confirmedBy ?? '',
      r.note ?? '',
    ]),
  ];
  const summary = summarizeAttendanceByPerson(records);
  const summaryRows = [
    [`TỔNG HỢP CÔNG NHÂN SỰ — ${unitCode}`],
    ['STT', 'Họ và tên', 'Tổ / Khu vực', 'Số ngày ghi nhận', 'Tổng công', 'Tổng tăng ca (giờ)'],
    ...summary.map((s, i) => [i + 1, s.personnelName, s.crewLocation, s.daysLogged, s.totalWorkUnits, s.totalOvertimeHours]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), 'Bảng Chấm Công');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Tổng Hợp Công');
  XLSX.writeFile(wb, `Bang_Cham_Cong_${unitCode || 'Kubo'}.xlsx`);
}

/** Import Vehicle Passes / Biển số xe Excel (danh sách Biển số xe.xlsx / DanhSachVeThang) */
export function parseVehiclePassesFromSheetRows(rows: unknown[][]): VehiclePassRecord[] {
  const out: VehiclePassRecord[] = [];
  let currentDept = 'Đơn vị';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].map((c) => String(c ?? '').trim());
    const nonEmpty = r.filter(Boolean);
    if (nonEmpty.length === 0) continue;
    // Detect section header row (only 1 non-empty cell like "Ban HC-KT")
    if (nonEmpty.length === 1 && !/danh sách|tt|stt|biển số/i.test(nonEmpty[0])) {
      currentDept = nonEmpty[0];
      continue;
    }
    // Skip table headers
    if (r.some((c) => /họ và tên|biển số xe|mã thẻ/i.test(c))) continue;
    // Find plate-like token (e.g. 37K 01339, 29A-123.45, TM-1234)
    const plateIdx = r.findIndex((c) => /^[0-9A-Z]{2,4}[\s-]?[0-9]{3,5}(\.[0-9]{2})?$/i.test(c) && /[0-9]{3}/.test(c));
    if (plateIdx < 0) continue;
    const plate = r[plateIdx].toUpperCase();
    const nameCandidate = r.find((c, idx) => idx !== plateIdx && c.length >= 3 && !/^\d+$/.test(c)) || 'Chưa rõ chủ xe';
    const cardCandidate = r.find((c, idx) => idx > plateIdx && c.length >= 3 && /^[A-Z0-9-]+$/i.test(c)) || `CARD-${String(out.length + 1).padStart(3, '0')}`;
    out.push({
      id: `veh-imp-${i}-${Date.now().toString(36)}`,
      plateNumber: plate,
      ownerName: nameCandidate,
      unitDepartment: currentDept,
      vehicleType: /xe máy/i.test(r.join(' ')) ? 'Xe máy' : 'Ô tô',
      cardCode: cardCandidate,
      passType: 'Nội bộ đơn vị',
      status: 'active',
    });
  }
  return out;
}

export function exportVehiclePassesXlsx(passes: VehiclePassRecord[], unitCode: string): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`DANH SÁCH BIỂN SỐ XE & VÉ THÁNG KIỂM SOÁT RA VÀO — ${unitCode}`],
    ['STT', 'Biển số xe', 'Họ và tên chủ xe', 'Đơn vị / Bộ phận', 'Loại xe', 'Mã thẻ từ', 'Loại vé', 'Hạn sử dụng', 'Trạng thái', 'Ghi chú'],
    ...passes.map((v, i) => [
      i + 1,
      v.plateNumber,
      v.ownerName,
      v.unitDepartment,
      v.vehicleType,
      v.cardCode,
      v.passType || 'Nội bộ đơn vị',
      v.expiryDate || '',
      v.status === 'active' ? 'Đang hoạt động' : 'Đã thu hồi',
      v.note || '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'DanhSachBienSoXe');
  XLSX.writeFile(wb, `Danh_Sach_Bien_So_Xe_${unitCode || 'Kubo'}.xlsx`);
}

export function createDefaultTechnicalSpecs(): TechnicalSpecComplianceRecord[] {
  return [
    {
      id: 'spec-1',
      itemCode: '1.6',
      equipmentName: 'Cảm biến nhiệt độ, độ ẩm công nghiệp 4–20mA',
      requiredSpec: 'Dải đo -40..+80°C, độ ẩm 0..100%RH, sai số ≤ ±2%RH, IP65',
      offeredModel: 'E+E Elektronik HTS401-M1T1A6F4',
      offeredSpec: 'Dải đo -40..+80°C, 0..100%RH, ±1.5%RH, vỏ IP65, ngõ ra 4–20mA',
      manufacturerOrigin: 'E+E Elektronik / Áo',
      catalogRef: 'Catalog HTS401 (Trang 1–4)',
      warrantyMonths: 24,
      compliance: 'pass',
    },
    {
      id: 'spec-2',
      itemCode: '3.2',
      equipmentName: 'Tủ điều khiển trung tâm giám sát môi trường',
      requiredSpec: 'Vỏ thép sơn tĩnh điện IP54, PLC + HMI 7 inch, cảnh báo còi đèn & Modbus TCP',
      offeredModel: 'SeArack TĐK-1.2',
      offeredSpec: 'Thép 1.5mm sơn tĩnh điện IP55, PLC công nghiệp, nguồn dự phòng 24VDC',
      manufacturerOrigin: 'SeArack / Việt Nam',
      catalogRef: 'Catalog SeArack TĐK',
      warrantyMonths: 24,
      compliance: 'pass',
    },
    {
      id: 'spec-3',
      itemCode: '3.4',
      equipmentName: 'Cảm biến phát hiện rò rỉ khí CH4 / CO phòng nổ',
      requiredSpec: 'Chuẩn chống cháy nổ Ex d IIC T6, IP65, tín hiệu 4–20mA + RS485',
      offeredModel: 'Prosense P-3133 (CH4) / P-4434B (CO)',
      offeredSpec: 'ATEX II 2G Ex d IIC T6 Gb, IP65, ngõ ra 4–20mA & Modbus RTU',
      manufacturerOrigin: 'Prosense / Thổ Nhĩ Kỳ',
      catalogRef: 'Catalog Prosense P-Series',
      warrantyMonths: 24,
      compliance: 'pass',
    },
    {
      id: 'spec-4',
      itemCode: '4.1',
      equipmentName: 'Camera IP thân trụ AI ngoài trời',
      requiredSpec: '≥ 4MP, hồng ngoại ≥ 50m, IP67, IK10, PoE, hỗ trợ ONVIF & AI vượt rào',
      offeredModel: 'DG-GK7C426-T(14F1)(P3)',
      offeredSpec: '4MP Starlight, IR 60m, IP67/IK10, PoE 802.3af, Deep Learning AI',
      manufacturerOrigin: 'DigiCam / Hikvision OEM',
      catalogRef: 'Datasheet DG-GK7C426-T',
      warrantyMonths: 24,
      compliance: 'pass',
    },
  ];
}

export function exportTechnicalSpecsXlsx(
  specs: TechnicalSpecComplianceRecord[],
  unitCode: string
): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    [`BẢNG ĐẶC TÍNH & ĐÁP ỨNG THÔNG SỐ KỸ THUẬT (TC_13-2) — ${unitCode}`],
    ['STT', 'Mục HĐ', 'Tên thiết bị', 'Yêu cầu HSMT', 'Model chào thầu', 'Thông số chào thầu', 'Hãng / Xuất xứ', 'Tài liệu Catalog', 'Bảo hành (tháng)', 'Đánh giá', 'Ghi chú'],
    ...specs.map((s, i) => [
      i + 1,
      s.itemCode,
      s.equipmentName,
      s.requiredSpec,
      s.offeredModel,
      s.offeredSpec,
      s.manufacturerOrigin,
      s.catalogRef,
      s.warrantyMonths,
      s.compliance === 'pass' ? 'Đáp ứng' : s.compliance === 'equivalent' ? 'Tương đương' : s.compliance === 'pending' ? 'Đang rà soát' : 'Sai khác',
      s.note ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'TC_13-2_DapUngKT');
  XLSX.writeFile(wb, `TC_13-2_Dap_Ung_Thong_So_${unitCode || 'Kubo'}.xlsx`);
}
