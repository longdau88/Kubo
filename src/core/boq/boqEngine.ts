import type {
  BOQLineItem,
  BOQSummary,
  FloorLevel,
  KuboProject,
  MaterialItem,
} from '../schema/kuboSchema';
import { polygonArea, polygonPerimeter, wallLength } from '../geometry/geometryEngine';

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function calculateFloorBOQ(floor: FloorLevel, materials: MaterialItem[]): BOQSummary {
  const matMap = new Map<string, MaterialItem>(materials.map((m) => [m.id, m]));
  const findMatByCategory = (cat: MaterialItem['category']): MaterialItem | undefined =>
    materials.find((m) => m.category === cat);

  let totalWallLength = 0;
  let grossWallAreaOneFace = 0;
  let openingDeductionOneFace = 0;
  let wallMasonryVolume = 0;
  let doorCount = 0;
  let windowCount = 0;
  let windowAreaTotal = 0;
  let doorWidthTotal = 0;

  // Group net paint area by wall materialId
  const paintAreaByMat = new Map<string, number>();

  for (const wall of floor.walls) {
    if (wall.phase === 'demolish') continue; // Demolished walls don't count toward new paint/masonry

    const len = wallLength(wall);
    const grossOne = len * wall.height;
    const wallOpenings = floor.openings.filter((o) => o.wallId === wall.id);

    let wallOpenArea = 0;
    for (const op of wallOpenings) {
      const area = op.width * op.height;
      wallOpenArea += area;
      if (op.type === 'door') {
        doorCount += 1;
        doorWidthTotal += op.width;
      } else if (op.type === 'window') {
        windowCount += 1;
        windowAreaTotal += area;
      }
    }

    const netOne = Math.max(0, grossOne - wallOpenArea);
    totalWallLength += len;
    grossWallAreaOneFace += grossOne;
    openingDeductionOneFace += wallOpenArea;
    wallMasonryVolume += netOne * wall.thickness;

    const currentPaint = paintAreaByMat.get(wall.materialId) ?? 0;
    paintAreaByMat.set(wall.materialId, currentPaint + netOne * 2);
  }

  // Floor area & skirting grouped by room material
  let totalFloorArea = 0;
  let totalPerimeter = 0;
  const floorAreaByMat = new Map<string, number>();

  for (const room of floor.rooms) {
    const area = polygonArea(room.polygon);
    const perim = polygonPerimeter(room.polygon);
    totalFloorArea += area;
    totalPerimeter += perim;
    const cur = floorAreaByMat.get(room.floorMaterialId) ?? 0;
    floorAreaByMat.set(room.floorMaterialId, cur + area);
  }

  // Skirting subtracts door widths (2 sides for interior doors approximated cleanly via floor perimeter - door widths)
  const totalSkirtingLength = Math.max(0, totalPerimeter - doorWidthTotal);
  const netPaintArea = Math.max(0, (grossWallAreaOneFace - openingDeductionOneFace) * 2);

  const lineItems: BOQLineItem[] = [];
  let idx = 1;

  // 1. Wall paint / finish items
  for (const [matId, area] of paintAreaByMat.entries()) {
    if (area <= 0.01) continue;
    const mat = matMap.get(matId) ?? findMatByCategory('wall_paint');
    const unitPrice = mat?.unitPrice ?? 65000;
    const qty = round2(area);
    lineItems.push({
      id: `boq-paint-${matId}`,
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: mat?.name ?? 'Sơn nước tường 2 mặt',
      category: 'wall_paint',
      quantity: qty,
      unit: 'm2',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
      formulaNote: '2 × (Diện tích tường thô − Diện tích ô cửa)',
    });
  }

  // 2. Masonry volume (for new walls or total structural check)
  if (wallMasonryVolume > 0.01) {
    const mat = findMatByCategory('wall_masonry');
    const unitPrice = mat?.unitPrice ?? 1850000;
    const qty = round2(wallMasonryVolume);
    lineItems.push({
      id: 'boq-masonry',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: mat?.name ?? 'Khối xây tường (đã trừ lỗ mở)',
      category: 'wall_masonry',
      quantity: qty,
      unit: 'm3',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
      formulaNote: '∑ (Diện tích tường thực × Bề dày tường)',
    });
  }

  // 3. Floor finishes per room material
  for (const [matId, area] of floorAreaByMat.entries()) {
    if (area <= 0.01) continue;
    const mat = matMap.get(matId) ?? findMatByCategory('floor_finish');
    const unitPrice = mat?.unitPrice ?? 350000;
    const qty = round2(area);
    lineItems.push({
      id: `boq-floor-${matId}`,
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: mat?.name ?? 'Hoàn thiện lát sàn',
      category: 'floor_finish',
      quantity: qty,
      unit: 'm2',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
      formulaNote: 'Diện tích đa giác sàn phòng (Shoelace)',
    });
  }

  // 4. Skirting / Baseboard
  if (totalSkirtingLength > 0.1) {
    const mat = findMatByCategory('skirting');
    const unitPrice = mat?.unitPrice ?? 75000;
    const qty = round2(totalSkirtingLength);
    lineItems.push({
      id: 'boq-skirting',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: mat?.name ?? 'Len chân tường',
      category: 'skirting',
      quantity: qty,
      unit: 'm',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
      formulaNote: 'Tổng chu vi phòng − Tổng rộng cửa đi',
    });
  }

  // 5. Doors
  if (doorCount > 0) {
    const mat = findMatByCategory('door');
    const unitPrice = mat?.unitPrice ?? 4200000;
    lineItems.push({
      id: 'boq-doors',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: mat?.name ?? 'Cửa đi hoàn thiện',
      category: 'door',
      quantity: doorCount,
      unit: 'bộ',
      unitPrice,
      totalPrice: Math.round(doorCount * unitPrice),
      formulaNote: 'Đếm tự động theo đối tượng IfcDoor',
    });
  }

  // 6. Windows (billed by m2)
  if (windowAreaTotal > 0.01) {
    const mat = findMatByCategory('window');
    const unitPrice = mat?.unitPrice ?? 2150000;
    const qty = round2(windowAreaTotal);
    lineItems.push({
      id: 'boq-windows',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: `${mat?.name ?? 'Cửa sổ nhôm kính'} (${windowCount} bộ)`,
      category: 'window',
      quantity: qty,
      unit: 'm2',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
      formulaNote: '∑ (Rộng × Cao cửa sổ)',
    });
  }

  const grandTotal = lineItems.reduce((sum, item) => sum + item.totalPrice, 0);

  return {
    totalWallLength: round2(totalWallLength),
    grossWallAreaOneFace: round2(grossWallAreaOneFace),
    grossWallAreaTwoFaces: round2(grossWallAreaOneFace * 2),
    openingDeductionOneFace: round2(openingDeductionOneFace),
    netPaintArea: round2(netPaintArea),
    wallMasonryVolume: round2(wallMasonryVolume),
    totalFloorArea: round2(totalFloorArea),
    totalSkirtingLength: round2(totalSkirtingLength),
    doorCount,
    windowCount,
    roomCount: floor.rooms.length,
    pinCount: floor.pins.length,
    lineItems,
    grandTotal,
  };
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function exportBOQToCSV(project: KuboProject, boq: BOQSummary): string {
  const header = [
    'Mã hạng mục',
    'Tên hạng mục công việc',
    'Khối lượng',
    'Đơn vị',
    'Đơn giá (VND)',
    'Thành tiền (VND)',
    'Công thức bóc tách',
  ];

  const rows = boq.lineItems.map((item) => [
    item.code,
    `"${item.name.replace(/"/g, '""')}"`,
    item.quantity.toFixed(2),
    item.unit,
    String(item.unitPrice),
    String(item.totalPrice),
    `"${item.formulaNote}"`,
  ]);

  const summaryRows = [
    [],
    ['TỔNG DỰ TOÁN SƠ BỘ', `"${project.name}"`, '', '', '', String(boq.grandTotal), ''],
    ['Diện tích sàn tổng', '', boq.totalFloorArea.toFixed(2), 'm2', '', '', ''],
    ['Diện tích sơn tường 2 mặt (đã trừ cửa)', '', boq.netPaintArea.toFixed(2), 'm2', '', '', ''],
    ['Diện tích ô cửa đã trừ (1 mặt)', '', boq.openingDeductionOneFace.toFixed(2), 'm2', '', '', ''],
  ];

  // Add UTF-8 BOM for Microsoft Excel compatibility with Vietnamese
  return '\uFEFF' + [header, ...rows, ...summaryRows].map((r) => r.join(',')).join('\n');
}
