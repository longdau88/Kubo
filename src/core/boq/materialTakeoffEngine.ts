import type {
  BOQSummary,
  FloorLevel,
  KuboProject,
  PhaseFilter,
} from '../schema/kuboSchema';
import * as XLSX from '@e965/xlsx';
import { calculateFloorsBOQ, formatVND } from './boqEngine';
import { CABLE_TRAY_SECTION_LENGTH_METERS } from '../mep/cableTrayCatalog';

export type MaterialGroupKey =
  | 'demolition'
  | 'masonry'
  | 'paint'
  | 'flooring'
  | 'raised_floor'
  | 'ceiling'
  | 'openings'
  | 'mep_tray'
  | 'electrical'
  | 'equipment';

export const MATERIAL_GROUP_LABELS: Record<MaterialGroupKey, string> = {
  demolition: '1. Phá dỡ & Vận chuyển',
  masonry: '2. Vật tư Xây trát thô',
  paint: '3. Sơn nước & Bả hoàn thiện',
  flooring: '4. Lát sàn & Len chân tường',
  raised_floor: '5. Sàn nâng kỹ thuật',
  ceiling: '6. Trần hoàn thiện',
  openings: '7. Cửa đi & Cửa sổ',
  mep_tray: '8. Máng cáp ELV / Điện',
  electrical: '9. Cáp điện & Thiết bị đóng cắt',
  equipment: '10. Thiết bị MEP & Nội thất 3D',
};

export interface MaterialTakeoffItem {
  id: string;
  code: string;
  group: MaterialGroupKey;
  groupLabel: string;
  name: string;
  spec: string;
  netQuantity: number;
  wastePercent: number;
  orderQuantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  note: string;
}

export interface MaterialTakeoffSummary {
  projectName: string;
  clientName: string;
  address: string;
  generatedAt: string;
  phaseFilter: PhaseFilter;
  wastePercentOverride: number;
  boq: BOQSummary;
  items: MaterialTakeoffItem[];
  groupTotals: Array<{
    group: MaterialGroupKey;
    label: string;
    itemCount: number;
    totalPrice: number;
  }>;
  totalEstimatedCost: number;
}

export interface TakeoffOptions {
  phaseFilter?: PhaseFilter;
  /** Global default wastage percentage applied to raw materials (default 5%) */
  wastePercent?: number;
  /** Floor subset (defaults to all floors in project) */
  floors?: FloorLevel[];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function applyWaste(qty: number, wastePct: number, roundUpInteger = false): number {
  const raw = qty * (1 + Math.max(0, wastePct) / 100);
  return roundUpInteger ? Math.ceil(raw) : round2(raw);
}

/**
 * Computes a detailed purchasable Construction Material Takeoff (BOM) from a KuboProject
 * using Vietnamese construction norms (Thông tư 12/2021/TT-BXD reference rates) plus
 * 3D MEP equipment, cable trays, raised floors, and TĐ.PP electrical schedules.
 */
export function calculateMaterialTakeoff(
  project: KuboProject,
  options: TakeoffOptions = {}
): MaterialTakeoffSummary {
  const phaseFilter = options.phaseFilter ?? 'all';
  const wastePct = Math.max(0, Math.min(30, options.wastePercent ?? 5));
  const targetFloors = options.floors && options.floors.length > 0 ? options.floors : project.floors;
  const boq = calculateFloorsBOQ(targetFloors, project.materials, phaseFilter);

  const items: MaterialTakeoffItem[] = [];
  let seq = 1;
  const pushItem = (
    group: MaterialGroupKey,
    data: Omit<MaterialTakeoffItem, 'id' | 'code' | 'group' | 'groupLabel' | 'totalPrice'>
  ) => {
    const code = `VT-${String(seq++).padStart(3, '0')}`;
    items.push({
      id: `takeoff-${code}`,
      code,
      group,
      groupLabel: MATERIAL_GROUP_LABELS[group],
      ...data,
      totalPrice: Math.round(data.orderQuantity * data.unitPrice),
    });
  };

  // 1. Demolition
  if (boq.demolishWallArea > 0.01) {
    const debrisM3 = round2(boq.demolishWallArea * 0.18);
    pushItem('demolition', {
      name: 'Phá dỡ tường hiện trạng',
      spec: 'Đục phá tường gạch + dọn mặt bằng',
      netQuantity: boq.demolishWallArea,
      wastePercent: 0,
      orderQuantity: boq.demolishWallArea,
      unit: 'm²',
      unitPrice: 180000,
      note: 'Theo diện tích tường đánh dấu Đập phá',
    });
    pushItem('demolition', {
      name: 'Vận chuyển xà bần đổ thải',
      spec: 'Hệ số nở rời ~0.18 m³/m² tường',
      netQuantity: debrisM3,
      wastePercent: 10,
      orderQuantity: applyWaste(debrisM3, 10),
      unit: 'm³',
      unitPrice: 350000,
      note: 'Xe ben vận chuyển ra bãi thải quy định',
    });
  }

  // 2. Masonry (Brick, Cement, Sand)
  if (boq.wallMasonryVolume > 0.01) {
    const bricks = Math.ceil(boq.wallMasonryVolume * 550);
    const cementKg = boq.wallMasonryVolume * 185;
    const cementBags = cementKg / 50;
    const sandM3 = round2(boq.wallMasonryVolume * 0.45);

    pushItem('masonry', {
      name: 'Gạch ống 4 lỗ 80×80×180mm',
      spec: 'Định mức ~550 viên / m³ khối xây',
      netQuantity: bricks,
      wastePercent: wastePct,
      orderQuantity: applyWaste(bricks, wastePct, true),
      unit: 'viên',
      unitPrice: 1450,
      note: `Từ ${boq.wallMasonryVolume.toFixed(2)} m³ tường xây`,
    });
    pushItem('masonry', {
      name: 'Xi măng PCB40 (Xây + Trát)',
      spec: 'Bao 50kg • Định mức ~185 kg / m³',
      netQuantity: round2(cementBags),
      wastePercent: wastePct,
      orderQuantity: applyWaste(cementBags, wastePct, true),
      unit: 'bao (50kg)',
      unitPrice: 92000,
      note: `~${Math.round(cementKg)} kg xi măng`,
    });
    pushItem('masonry', {
      name: 'Cát xây trát (hạt trung/mịn)',
      spec: 'Định mức ~0.45 m³ / m³ tường xây trát',
      netQuantity: sandM3,
      wastePercent: wastePct,
      orderQuantity: applyWaste(sandM3, wastePct),
      unit: 'm³',
      unitPrice: 380000,
      note: 'Bao gồm vữa xây + vữa trát 2 mặt dày 15mm',
    });
  }

  // 3. Paint & Putty
  if (boq.netPaintArea > 0.01) {
    const puttyBags = (boq.netPaintArea * 1.2) / 40;
    const primerPails = (boq.netPaintArea * 0.1) / 18;
    const finishPails = (boq.netPaintArea * 0.22) / 18;

    pushItem('paint', {
      name: 'Bột trét tường nội thất (2 lớp)',
      spec: 'Bao 40kg • Định mức ~1.2 kg / m²',
      netQuantity: round2(puttyBags),
      wastePercent: wastePct,
      orderQuantity: applyWaste(puttyBags, wastePct, true),
      unit: 'bao (40kg)',
      unitPrice: 285000,
      note: `Diện tích sơn 2 mặt: ${boq.netPaintArea.toFixed(2)} m²`,
    });
    pushItem('paint', {
      name: 'Sơn lót chống kiềm (1 lớp)',
      spec: 'Thùng 18L • Định mức ~10 m² / lít',
      netQuantity: round2(primerPails),
      wastePercent: wastePct,
      orderQuantity: applyWaste(primerPails, wastePct, true),
      unit: 'thùng (18L)',
      unitPrice: 1450000,
      note: `~${round2(boq.netPaintArea * 0.1)} lít sơn lót`,
    });
    pushItem('paint', {
      name: 'Sơn nước hoàn thiện (2 lớp)',
      spec: 'Thùng 18L • Định mức ~4.5 m² / lít (2 lớp)',
      netQuantity: round2(finishPails),
      wastePercent: wastePct,
      orderQuantity: applyWaste(finishPails, wastePct, true),
      unit: 'thùng (18L)',
      unitPrice: 1950000,
      note: `~${round2(boq.netPaintArea * 0.22)} lít sơn phủ`,
    });
  }

  // 4. Standard Flooring & Skirting
  const normalFloorArea = round2(Math.max(0, boq.totalFloorArea - boq.raisedFloorArea));
  if (normalFloorArea > 0.01) {
    const tileBoxes = normalFloorArea / 1.44;
    const adhesiveBags = (normalFloorArea * 5) / 25;
    pushItem('flooring', {
      name: 'Gạch lát nền / Sàn hoàn thiện 600×600',
      spec: '1.44 m² / hộp (4 viên)',
      netQuantity: normalFloorArea,
      wastePercent: Math.max(wastePct, 6),
      orderQuantity: applyWaste(normalFloorArea, Math.max(wastePct, 6)),
      unit: 'm²',
      unitPrice: 320000,
      note: `~${Math.ceil(applyWaste(tileBoxes, Math.max(wastePct, 6)))} hộp gạch 600×600`,
    });
    pushItem('flooring', {
      name: 'Keo dán gạch / Vữa cán nền',
      spec: 'Bao 25kg • Định mức ~5 kg / m²',
      netQuantity: round2(adhesiveBags),
      wastePercent: wastePct,
      orderQuantity: applyWaste(adhesiveBags, wastePct, true),
      unit: 'bao (25kg)',
      unitPrice: 165000,
      note: 'Keo dán gạch gốc xi măng C1/C2',
    });
  }

  if (boq.totalSkirtingLength > 0.1) {
    const bars = boq.totalSkirtingLength / 2.4;
    pushItem('flooring', {
      name: 'Len chân tường hoàn thiện',
      spec: 'Thanh dài tiêu chuẩn 2.4m',
      netQuantity: round2(bars),
      wastePercent: wastePct,
      orderQuantity: applyWaste(bars, wastePct, true),
      unit: 'thanh (2.4m)',
      unitPrice: 165000,
      note: `Tổng chu vi trừ cửa: ${boq.totalSkirtingLength.toFixed(2)} m`,
    });
  }

  // 5. Modular Raised Technical Floor
  if (boq.raisedFloorArea > 0.01) {
    const tilesNet = Math.ceil(boq.raisedFloorArea / 0.36);
    const tilesOrder = applyWaste(tilesNet, Math.max(wastePct, 5), true);
    const pedestals = Math.ceil(tilesOrder * 1.15);
    const stringers = Math.ceil(tilesOrder * 1.85);

    pushItem('raised_floor', {
      name: 'Tấm sàn nâng kỹ thuật lõi thép / Calcium Sulphate 600×600',
      spec: '600×600×35mm phủ HPL chống tĩnh điện',
      netQuantity: tilesNet,
      wastePercent: Math.max(wastePct, 5),
      orderQuantity: tilesOrder,
      unit: 'tấm',
      unitPrice: 360000,
      note: `Diện tích sàn nâng: ${boq.raisedFloorArea.toFixed(2)} m²`,
    });
    pushItem('raised_floor', {
      name: 'Chân đế thép mạ kẽm tăng chỉnh (Pedestal)',
      spec: 'Đế 100×100mm + ty ren M16 điều chỉnh cao độ',
      netQuantity: pedestals,
      wastePercent: 3,
      orderQuantity: applyWaste(pedestals, 3, true),
      unit: 'bộ',
      unitPrice: 55000,
      note: 'Hệ số ~1.15 chân đế / tấm (kể cả biên)',
    });
    pushItem('raised_floor', {
      name: 'Thanh giằng ngang (Stringer 600mm)',
      spec: 'Thép hộp mạ kẽm bắt vít cố định khung sàn',
      netQuantity: stringers,
      wastePercent: 3,
      orderQuantity: applyWaste(stringers, 3, true),
      unit: 'thanh',
      unitPrice: 28000,
      note: 'Hệ số ~1.85 thanh giằng / tấm',
    });
  }

  // 6. Ceiling
  if (boq.totalCeilingArea > 0.01) {
    const boards = boq.totalCeilingArea / 2.9768;
    pushItem('ceiling', {
      name: 'Tấm trần thạch cao tiêu chuẩn / chống ẩm',
      spec: 'Khổ 1220×2440×9mm (2.98 m²/tấm)',
      netQuantity: round2(boards),
      wastePercent: wastePct,
      orderQuantity: applyWaste(boards, wastePct, true),
      unit: 'tấm',
      unitPrice: 175000,
      note: `Diện tích trần: ${boq.totalCeilingArea.toFixed(2)} m²`,
    });
    pushItem('ceiling', {
      name: 'Hệ khung xương trần chìm / thả + Ty treo + Vít',
      spec: 'Đồng bộ thanh chính, thanh phụ, V-viền, ty ren M6',
      netQuantity: boq.totalCeilingArea,
      wastePercent: wastePct,
      orderQuantity: applyWaste(boq.totalCeilingArea, wastePct),
      unit: 'm²',
      unitPrice: 145000,
      note: 'Trọn bộ phụ kiện treo trần',
    });
  }

  // 7. Openings (Doors & Windows)
  if (boq.doorCount > 0) {
    pushItem('openings', {
      name: 'Cửa đi hoàn thiện (khung + cánh + khóa + bản lề)',
      spec: 'Cửa thép chống cháy / Composite / Gỗ CN',
      netQuantity: boq.doorCount,
      wastePercent: 0,
      orderQuantity: boq.doorCount,
      unit: 'bộ',
      unitPrice: 4200000,
      note: 'Đếm tự động từ đối tượng cửa trên mặt bằng',
    });
  }
  const windowBoq = boq.lineItems.find((l) => l.category === 'window');
  if (windowBoq && windowBoq.quantity > 0.01) {
    pushItem('openings', {
      name: `Cửa sổ nhôm kính cường lực (${boq.windowCount} bộ)`,
      spec: 'Nhôm hệ Xingfa + kính cường lực 8mm + phụ kiện',
      netQuantity: windowBoq.quantity,
      wastePercent: 0,
      orderQuantity: windowBoq.quantity,
      unit: 'm²',
      unitPrice: windowBoq.unitPrice,
      note: 'Tổng diện tích các ô cửa sổ',
    });
  }

  // 8. Indoor MEP / ELV Cable Trays (grouped from BOQ lineItems)
  for (const line of boq.lineItems.filter((l) => l.category === 'cable_tray')) {
    if (line.unit === 'cái' || line.id.startsWith('boq-tray-straight-joints-')) {
      pushItem('mep_tray', {
        name: line.name,
        spec: `Bản mã / kẹp nối thẳng đoạn ${CABLE_TRAY_SECTION_LENGTH_METERS}m`,
        netQuantity: line.quantity,
        wastePercent: 0,
        orderQuantity: Math.ceil(line.quantity),
        unit: 'cái',
        unitPrice: line.unitPrice,
        note: line.formulaNote,
      });
      continue;
    }

    const sectionLen = CABLE_TRAY_SECTION_LENGTH_METERS;
    const sticks = line.quantity / sectionLen;
    pushItem('mep_tray', {
      name: line.name,
      spec: `Cây tiêu chuẩn dài ${sectionLen}m (mạ kẽm / sơn tĩnh điện)`,
      netQuantity: round2(sticks),
      wastePercent: wastePct,
      orderQuantity: applyWaste(sticks, wastePct, true),
      unit: `cây (${sectionLen}m)`,
      unitPrice: Math.round(line.unitPrice * sectionLen),
      note: `${line.quantity.toFixed(2)} m thực tế • ${line.formulaNote}`,
    });
  }
  if (boq.cableTrayLength > 0.1) {
    const supports = Math.ceil(boq.cableTrayLength * 1.2);
    pushItem('mep_tray', {
      name: 'Phụ kiện nối máng, giá đỡ, ty ren M8 & tắc kê nở',
      spec: 'Ước tính ~1.2 bộ giá treo + nối / mét dài máng',
      netQuantity: supports,
      wastePercent: 5,
      orderQuantity: applyWaste(supports, 5, true),
      unit: 'bộ',
      unitPrice: 65000,
      note: `Phục vụ ${boq.cableTrayLength.toFixed(2)} m tuyến máng cáp`,
    });
  }

  // 9. Electrical Panel Cables & Breakers (from project.electrical)
  if (project.electrical && project.electrical.circuits.length > 0) {
    const cableMap = new Map<string, { spec: string; netMeters: number; orderMeters: number; routes: number; fire: boolean }>();
    const breakerMap = new Map<string, { spec: string; count: number; codes: string[] }>();

    for (const c of project.electrical.circuits) {
      if (c.cableSpec && c.lengthMeters > 0) {
        const key = `${c.cableSpec}|${c.fireResistant ? 'FR' : 'STD'}`;
        const prev = cableMap.get(key) ?? {
          spec: c.cableSpec,
          netMeters: 0,
          orderMeters: 0,
          routes: 0,
          fire: Boolean(c.fireResistant),
        };
        prev.netMeters += c.lengthMeters;
        prev.orderMeters += c.lengthMeters * (1 + (c.reservePercent || 5) / 100);
        prev.routes += 1;
        cableMap.set(key, prev);
      }
      if (c.breakerSpec) {
        const prev = breakerMap.get(c.breakerSpec) ?? { spec: c.breakerSpec, count: 0, codes: [] };
        prev.count += 1;
        prev.codes.push(c.breakerCode);
        breakerMap.set(c.breakerSpec, prev);
      }
    }

    for (const cab of cableMap.values()) {
      const orderM = Math.ceil(cab.orderMeters);
      pushItem('electrical', {
        name: `Cáp điện ${cab.spec}${cab.fire ? ' (Chống cháy FR)' : ''}`,
        spec: `${cab.routes} tuyến cáp theo bảng ${project.electrical.panelCode}`,
        netQuantity: round2(cab.netMeters),
        wastePercent: 5,
        orderQuantity: orderM,
        unit: 'm',
        unitPrice: cab.fire ? 95000 : 75000,
        note: 'Tổng hợp trực tiếp từ danh mục tuyến cáp tủ điện',
      });
    }

    for (const brk of breakerMap.values()) {
      pushItem('electrical', {
        name: `Aptomat / CB ${brk.spec}`,
        spec: `Ký hiệu: ${brk.codes.slice(0, 6).join(', ')}${brk.codes.length > 6 ? '...' : ''}`,
        netQuantity: brk.count,
        wastePercent: 0,
        orderQuantity: brk.count,
        unit: 'cái',
        unitPrice: 480000,
        note: `Lắp đặt trong tủ ${project.electrical.panelCode}`,
      });
    }
  }

  // 10. 3D Equipment & Furniture (grouped by name + dimensions)
  const equipMap = new Map<
    string,
    { name: string; spec: string; count: number; unitPrice: number }
  >();
  for (const fl of targetFloors) {
    for (const f of fl.furniture ?? []) {
      if (f.phase === 'demolish') continue;
      if (phaseFilter !== 'all' && f.phase !== phaseFilter) continue;
      const spec = `${Math.round(f.width * 1000)}×${Math.round(f.depth * 1000)}×${Math.round(f.height * 1000)} mm`;
      const key = `${f.name}|${spec}|${f.unitPrice}`;
      const prev = equipMap.get(key) ?? { name: f.name, spec, count: 0, unitPrice: Math.max(0, Math.round(f.unitPrice)) };
      prev.count += 1;
      equipMap.set(key, prev);
    }
  }
  for (const eq of equipMap.values()) {
    pushItem('equipment', {
      name: eq.name,
      spec: `KT ${eq.spec}`,
      netQuantity: eq.count,
      wastePercent: 0,
      orderQuantity: eq.count,
      unit: 'bộ',
      unitPrice: eq.unitPrice,
      note: 'Thống kê từ mô hình thiết bị 3D',
    });
  }

  // Group totals in display order
  const groupOrder: MaterialGroupKey[] = [
    'demolition',
    'masonry',
    'paint',
    'flooring',
    'raised_floor',
    'ceiling',
    'openings',
    'mep_tray',
    'electrical',
    'equipment',
  ];
  const groupTotals = groupOrder
    .map((group) => {
      const grpItems = items.filter((i) => i.group === group);
      return {
        group,
        label: MATERIAL_GROUP_LABELS[group],
        itemCount: grpItems.length,
        totalPrice: grpItems.reduce((s, i) => s + i.totalPrice, 0),
      };
    })
    .filter((g) => g.itemCount > 0);

  const totalEstimatedCost = items.reduce((s, i) => s + i.totalPrice, 0);

  return {
    projectName: project.name,
    clientName: project.clientName,
    address: project.address,
    generatedAt: new Date().toISOString(),
    phaseFilter,
    wastePercentOverride: wastePct,
    boq,
    items,
    groupTotals,
    totalEstimatedCost,
  };
}

function escapeCsv(raw: string): string {
  let safe = String(raw ?? '').replace(/\r\n|\r|\n/g, ' ');
  if (/^[=+\-@\t]/.test(safe)) safe = `'${safe}`;
  return `"${safe.replace(/"/g, '""')}"`;
}

function escapeXml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportMaterialTakeoffToCSV(summary: MaterialTakeoffSummary): string {
  const header = [
    'STT',
    'Mã vật tư',
    'Nhóm vật tư',
    'Tên vật tư / Thiết bị',
    'Quy cách / Định mức',
    'KL thực tế',
    'Hao hụt (%)',
    'KL cần đặt mua',
    'ĐVT',
    'Đơn giá tham khảo (VND)',
    'Thành tiền (VND)',
    'Ghi chú',
  ];
  const rows = summary.items.map((item, idx) => [
    String(idx + 1),
    escapeCsv(item.code),
    escapeCsv(item.groupLabel),
    escapeCsv(item.name),
    escapeCsv(item.spec),
    item.netQuantity.toFixed(2),
    String(item.wastePercent),
    item.orderQuantity.toFixed(2),
    escapeCsv(item.unit),
    String(item.unitPrice),
    String(item.totalPrice),
    escapeCsv(item.note),
  ]);
  const footer = [
    [],
    [
      'TỔNG CỘNG VẬT TƯ DỰ KIẾN',
      escapeCsv(summary.projectName),
      escapeCsv(summary.clientName),
      escapeCsv(summary.address),
      '',
      '',
      '',
      '',
      '',
      '',
      String(summary.totalEstimatedCost),
      escapeCsv(`Hao hụt chuẩn ${summary.wastePercentOverride}%`),
    ],
  ];
  return '\uFEFF' + [header, ...rows, ...footer].map((r) => r.join(',')).join('\n');
}

export function exportMaterialTakeoffToJSON(summary: MaterialTakeoffSummary): string {
  return JSON.stringify(summary, null, 2);
}

/**
 * Generates a native multi-sheet Microsoft Excel Workbook (.xls via SpreadsheetML 2003 XML)
 * with Vietnamese UTF-8 support, styled headers, number formatting, and 2 worksheets:
 * 1) "Vat_Tu_Thi_Cong" (Material Takeoff BOM)
 * 2) "Du_Toan_BOQ" (Work-Item BOQ Summary)
 */
export function exportMaterialTakeoffToExcelXml(summary: MaterialTakeoffSummary): string {
  const cell = (val: string | number, type: 'String' | 'Number' = 'String', styleId?: string) => {
    const s = styleId ? ` ss:StyleID="${styleId}"` : '';
    const v = type === 'Number' ? String(val) : escapeXml(String(val));
    return `<Cell${s}><Data ss:Type="${type}">${v}</Data></Cell>`;
  };

  const vtRows = summary.items
    .map(
      (item, idx) =>
        `<Row>${cell(idx + 1, 'Number')}${cell(item.code)}${cell(item.groupLabel)}${cell(item.name)}${cell(item.spec)}${cell(item.netQuantity, 'Number', 'num')}${cell(item.wastePercent, 'Number')}${cell(item.orderQuantity, 'Number', 'numBold')}${cell(item.unit)}${cell(item.unitPrice, 'Number', 'vnd')}${cell(item.totalPrice, 'Number', 'vnd')}${cell(item.note)}</Row>`
    )
    .join('');

  const boqRows = summary.boq.lineItems
    .map(
      (item, idx) =>
        `<Row>${cell(idx + 1, 'Number')}${cell(item.code)}${cell(item.name)}${cell(item.quantity, 'Number', 'num')}${cell(item.unit)}${cell(item.unitPrice, 'Number', 'vnd')}${cell(item.totalPrice, 'Number', 'vnd')}${cell(item.formulaNote)}</Row>`
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="title"><Font ss:Bold="1" ss:Size="13" ss:Color="#0F172A"/></Style>
    <Style ss:ID="header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#1E3A8A" ss:Pattern="Solid"/></Style>
    <Style ss:ID="total"><Font ss:Bold="1" ss:Color="#0F172A"/><Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/><NumberFormat ss:Format="#,##0"/></Style>
    <Style ss:ID="num"><NumberFormat ss:Format="0.00"/></Style>
    <Style ss:ID="numBold"><Font ss:Bold="1"/><NumberFormat ss:Format="0.00"/></Style>
    <Style ss:ID="vnd"><NumberFormat ss:Format="#,##0"/></Style>
  </Styles>
  <Worksheet ss:Name="Vat_Tu_Thi_Cong">
    <Table>
      <Row>${cell(`BẢNG TỔNG HỢP KHỐI LƯỢNG VẬT TƯ THI CÔNG — ${summary.projectName}`, 'String', 'title')}</Row>
      <Row>${cell(`Chủ đầu tư: ${summary.clientName || '—'} | Địa chỉ: ${summary.address || '—'} | Hao hụt mặc định: ${summary.wastePercentOverride}%`)}</Row>
      <Row></Row>
      <Row>${[
        'STT',
        'Mã VT',
        'Nhóm vật tư',
        'Tên vật tư / Thiết bị',
        'Quy cách / Định mức',
        'KL thực tế',
        'Hao hụt (%)',
        'KL đặt mua',
        'ĐVT',
        'Đơn giá (VND)',
        'Thành tiền (VND)',
        'Ghi chú',
      ]
        .map((h) => cell(h, 'String', 'header'))
        .join('')}</Row>
      ${vtRows}
      <Row>${cell('', 'String', 'total')}${cell('TỔNG', 'String', 'total')}${cell('TỔNG CHI PHÍ VẬT TƯ DỰ KIẾN', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell(summary.totalEstimatedCost, 'Number', 'total')}${cell('VND', 'String', 'total')}</Row>
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Du_Toan_BOQ">
    <Table>
      <Row>${cell(`BẢNG DỰ TOÁN HẠNG MỤC CÔNG VIỆC (BOQ) — ${summary.projectName}`, 'String', 'title')}</Row>
      <Row></Row>
      <Row>${['STT', 'Mã HM', 'Tên hạng mục', 'Khối lượng', 'ĐVT', 'Đơn giá (VND)', 'Thành tiền (VND)', 'Công thức bóc tách']
        .map((h) => cell(h, 'String', 'header'))
        .join('')}</Row>
      ${boqRows}
      <Row>${cell('', 'String', 'total')}${cell('TỔNG', 'String', 'total')}${cell('TỔNG DỰ TOÁN HẠNG MỤC', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell('', 'String', 'total')}${cell(summary.boq.grandTotal, 'Number', 'total')}${cell('VND', 'String', 'total')}</Row>
    </Table>
  </Worksheet>
</Workbook>`;
}

export function exportMaterialTakeoffToXlsx(summary: MaterialTakeoffSummary): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  const materialRows: Array<Array<string | number>> = [
    [`BẢNG TỔNG HỢP KHỐI LƯỢNG VẬT TƯ THI CÔNG — ${summary.projectName}`],
    [`Chủ đầu tư: ${summary.clientName || '—'}`, `Địa chỉ: ${summary.address || '—'}`],
    [`Hao hụt mặc định: ${summary.wastePercentOverride}%`],
    [],
    [
      'STT',
      'Mã VT',
      'Nhóm vật tư',
      'Tên vật tư / Thiết bị',
      'Quy cách / Định mức',
      'KL thực tế',
      'Hao hụt (%)',
      'KL đặt mua',
      'ĐVT',
      'Đơn giá (VND)',
      'Thành tiền (VND)',
      'Ghi chú',
    ],
    ...summary.items.map((item, index) => [
      index + 1,
      item.code,
      item.groupLabel,
      item.name,
      item.spec,
      item.netQuantity,
      item.wastePercent,
      item.orderQuantity,
      item.unit,
      item.unitPrice,
      item.totalPrice,
      item.note,
    ]),
    [],
    [
      '',
      'TỔNG',
      'TỔNG CHI PHÍ VẬT TƯ DỰ KIẾN',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      summary.totalEstimatedCost,
      'VND',
    ],
  ];
  const materialSheet = XLSX.utils.aoa_to_sheet(materialRows);
  materialSheet['!cols'] = [
    { wch: 7 },
    { wch: 12 },
    { wch: 28 },
    { wch: 38 },
    { wch: 38 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 20 },
    { wch: 38 },
  ];
  const materialHeaderRow = 5;
  materialSheet['!autofilter'] = {
    ref: `A${materialHeaderRow}:L${materialHeaderRow + summary.items.length}`,
  };
  XLSX.utils.book_append_sheet(workbook, materialSheet, 'Vat_Tu_Thi_Cong');

  const boqRows: Array<Array<string | number>> = [
    [`BẢNG DỰ TOÁN HẠNG MỤC CÔNG VIỆC (BOQ) — ${summary.projectName}`],
    [],
    ['STT', 'Mã HM', 'Tên hạng mục', 'Khối lượng', 'ĐVT', 'Đơn giá (VND)', 'Thành tiền (VND)', 'Công thức bóc tách'],
    ...summary.boq.lineItems.map((item, index) => [
      index + 1,
      item.code,
      item.name,
      item.quantity,
      item.unit,
      item.unitPrice,
      item.totalPrice,
      item.formulaNote,
    ]),
    [],
    ['', 'TỔNG', 'TỔNG DỰ TOÁN HẠNG MỤC', '', '', '', summary.boq.grandTotal, 'VND'],
  ];
  const boqSheet = XLSX.utils.aoa_to_sheet(boqRows);
  boqSheet['!cols'] = [
    { wch: 7 },
    { wch: 12 },
    { wch: 42 },
    { wch: 16 },
    { wch: 12 },
    { wch: 18 },
    { wch: 20 },
    { wch: 48 },
  ];
  boqSheet['!autofilter'] = { ref: `A3:H${3 + summary.boq.lineItems.length}` };
  XLSX.utils.book_append_sheet(workbook, boqSheet, 'Du_Toan_BOQ');

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array', compression: true });
  const result = new ArrayBuffer(output.byteLength);
  new Uint8Array(result).set(new Uint8Array(output));
  return result;
}

/**
 * Generates a print-ready HTML report (for Browser Print / Save as PDF).
 */
export function buildMaterialTakeoffPrintHtml(summary: MaterialTakeoffSummary): string {
  const dateStr = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(summary.generatedAt));

  const rowsHtml = summary.items
    .map(
      (item, idx) => `
      <tr>
        <td class="c">${idx + 1}</td>
        <td class="mono">${escapeHtml(item.code)}</td>
        <td><strong>${escapeHtml(item.name)}</strong><div class="sub">${escapeHtml(item.spec)}</div></td>
        <td>${escapeHtml(item.groupLabel)}</td>
        <td class="r">${item.netQuantity.toFixed(2)}</td>
        <td class="c">${item.wastePercent}%</td>
        <td class="r bold">${item.orderQuantity.toFixed(2)}</td>
        <td class="c">${escapeHtml(item.unit)}</td>
        <td class="r">${formatVND(item.unitPrice)}</td>
        <td class="r bold">${formatVND(item.totalPrice)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>Bảng vật tư thi công — ${escapeHtml(summary.projectName)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 4px; color: #1e3a8a; }
  .meta { color: #475569; margin-bottom: 14px; font-size: 11px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
  .kpi .lbl { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .kpi .val { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 7px; vertical-align: top; }
  th { background: #1e3a8a; color: #fff; font-size: 11px; text-align: left; }
  .c { text-align: center; } .r { text-align: right; } .bold { font-weight: 700; }
  .mono { font-family: ui-monospace, monospace; font-size: 11px; }
  .sub { font-size: 10.5px; color: #64748b; margin-top: 2px; }
  tfoot td { background: #fef3c7; font-weight: 800; font-size: 13px; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 32px; text-align: center; }
  .sigs .role { font-weight: 700; margin-bottom: 54px; }
  @media print { body { margin: 10mm; } }
</style>
</head>
<body>
  <h1>BẢNG THỐNG KÊ KHỐI LƯỢNG VẬT TƯ THI CÔNG</h1>
  <div class="meta">
    Dự án: <strong>${escapeHtml(summary.projectName)}</strong> •
    Chủ đầu tư: ${escapeHtml(summary.clientName || '—')} •
    Địa chỉ: ${escapeHtml(summary.address || '—')} •
    Xuất lúc: ${escapeHtml(dateStr)}
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Số đầu mục vật tư</div><div class="val">${summary.items.length} mục</div></div>
    <div class="kpi"><div class="lbl">Diện tích sàn</div><div class="val">${summary.boq.totalFloorArea.toFixed(2)} m²</div></div>
    <div class="kpi"><div class="lbl">Hao hụt chuẩn</div><div class="val">${summary.wastePercentOverride}%</div></div>
    <div class="kpi"><div class="lbl">Tổng vật tư dự kiến</div><div class="val">${formatVND(summary.totalEstimatedCost)}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="c">STT</th>
        <th>Mã VT</th>
        <th>Tên vật tư / Quy cách</th>
        <th>Nhóm</th>
        <th class="r">KL thực</th>
        <th class="c">Hao hụt</th>
        <th class="r">KL đặt mua</th>
        <th class="c">ĐVT</th>
        <th class="r">Đơn giá</th>
        <th class="r">Thành tiền</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="9" class="r">TỔNG CỘNG CHI PHÍ VẬT TƯ DỰ KIẾN</td>
        <td class="r">${formatVND(summary.totalEstimatedCost)}</td>
      </tr>
    </tfoot>
  </table>
  <div class="sigs">
    <div><div class="role">Người lập bảng</div><div>(Ký, ghi rõ họ tên)</div></div>
    <div><div class="role">Chỉ huy trưởng / Giám sát</div><div>(Ký, ghi rõ họ tên)</div></div>
    <div><div class="role">Chủ đầu tư / Phê duyệt</div><div>(Ký, đóng dấu)</div></div>
  </div>
</body>
</html>`;
}
