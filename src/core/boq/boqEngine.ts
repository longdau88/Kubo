import type {
  BOQLineItem,
  BOQSummary,
  FloorLevel,
  KuboProject,
  MaterialItem,
  PhaseFilter,
} from '../schema/kuboSchema';
import { polygonArea, polygonPerimeter, wallLength } from '../geometry/geometryEngine';

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

const DEMOLISH_UNIT_PRICE = 280000; // VND / m2 demolition & debris removal

export function calculateFloorsBOQ(
  floors: FloorLevel[],
  materials: MaterialItem[],
  phaseFilter: PhaseFilter = 'all'
): BOQSummary {
  const matMap = new Map<string, MaterialItem>(materials.map((m) => [m.id, m]));
  const findMatByCategory = (cat: MaterialItem['category']): MaterialItem | undefined =>
    materials.find((m) => m.category === cat);

  let totalWallLength = 0;
  let grossWallAreaOneFace = 0;
  let openingDeductionOneFace = 0;
  let wallMasonryVolume = 0;
  let demolishWallArea = 0;
  let doorCount = 0;
  let windowCount = 0;
  let windowAreaTotal = 0;
  let doorWidthTotal = 0;
  let totalFloorArea = 0;
  let totalCeilingArea = 0;
  let totalPerimeter = 0;
  let roomCount = 0;
  let pinCount = 0;
  let furnitureCount = 0;
  let furnitureTotal = 0;
  let structureCount = 0;
  let structureVolume = 0;

  const paintAreaByMat = new Map<string, number>();
  const floorAreaByMat = new Map<string, number>();

  for (const floor of floors) {
    pinCount += floor.pins.length;

    for (const wall of floor.walls) {
      if (phaseFilter !== 'all' && wall.phase !== phaseFilter) continue;

      const len = wallLength(wall);
      const grossOne = len * wall.height;
      const wallOpenings = floor.openings.filter((o) => o.wallId === wall.id);

      let wallOpenArea = 0;
      for (const op of wallOpenings) {
        wallOpenArea += Math.max(0, op.width * op.height);
      }

      if (wall.phase === 'demolish') {
        demolishWallArea += Math.max(0, grossOne - wallOpenArea);
        continue; // Demolished walls don't count toward new paint/masonry or new doors/windows
      }

      for (const op of wallOpenings) {
        const area = Math.max(0, op.width * op.height);
        if (op.type === 'door') {
          doorCount += 1;
          doorWidthTotal += op.width;
        } else if (op.type === 'arch') {
          doorWidthTotal += op.width;
        } else if (op.type === 'window') {
          windowCount += 1;
          windowAreaTotal += area;
        }
      }

      const clampedOpenArea = Math.min(grossOne, wallOpenArea);
      const netOne = Math.max(0, grossOne - clampedOpenArea);
      totalWallLength += len;
      grossWallAreaOneFace += grossOne;
      openingDeductionOneFace += clampedOpenArea;
      wallMasonryVolume += netOne * wall.thickness;

      const assignedMat = matMap.get(wall.materialId);
      const paintMatId =
        assignedMat && assignedMat.category === 'wall_paint'
          ? assignedMat.id
          : findMatByCategory('wall_paint')?.id ?? 'mat-paint-white';
      const currentPaint = paintAreaByMat.get(paintMatId) ?? 0;
      paintAreaByMat.set(paintMatId, currentPaint + netOne * 2);
    }

    // Floor area, ceilings & skirting (omit when exclusively inspecting demolition scope)
    if (phaseFilter !== 'demolish') {
      roomCount += floor.rooms.length;
      let largestRoomArea = 0;
      let hasFullHeightRoomCeiling = false;

      for (const room of floor.rooms) {
        const area = polygonArea(room.polygon);
        const perim = polygonPerimeter(room.polygon);
        totalFloorArea += area;
        totalPerimeter += perim;
        if (area > largestRoomArea) largestRoomArea = area;
        const cur = floorAreaByMat.get(room.floorMaterialId) ?? 0;
        floorAreaByMat.set(room.floorMaterialId, cur + area);

        if (room.ceilingType && room.ceilingType !== 'none') {
          totalCeilingArea += area;
          const roomCeilH = room.ceilingHeight ?? floor.defaultCeilingHeight;
          if (roomCeilH >= floor.defaultCeilingHeight - 0.15) {
            hasFullHeightRoomCeiling = true;
          }
        }
      }

      // Overarching floor/warehouse roof ceiling (e.g., pitched metal or truss roof over outer walls)
      if (floor.ceilingType && floor.ceilingType !== 'none' && !hasFullHeightRoomCeiling && floor.walls.length >= 3) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const w of floor.walls) {
          minX = Math.min(minX, w.start.x, w.end.x);
          maxX = Math.max(maxX, w.start.x, w.end.x);
          minY = Math.min(minY, w.start.y, w.end.y);
          maxY = Math.max(maxY, w.start.y, w.end.y);
        }
        const envArea = Math.max(0, (maxX - minX) * (maxY - minY));
        totalCeilingArea += largestRoomArea > 0 ? largestRoomArea : envArea;
      }
    }

    // Furniture items filtered by active phase (never bill demolished items as purchase cost)
    for (const item of floor.furniture ?? []) {
      if (item.phase === 'demolish') continue;
      if (phaseFilter !== 'all' && item.phase !== phaseFilter) continue;
      furnitureCount += 1;
      furnitureTotal += Math.max(0, Math.round(item.unitPrice));
    }

    // Structural elements (columns, beams, shafts) filtered by active phase
    for (const st of floor.structures ?? []) {
      if (phaseFilter !== 'all' && st.phase !== phaseFilter) continue;
      if (phaseFilter === 'all' && st.phase === 'demolish') continue;
      structureCount += 1;
      const area =
        st.shape === 'round'
          ? Math.PI * (st.width / 2) * (st.depth / 2)
          : st.width * st.depth;
      structureVolume += area * st.height;
    }
  }

  const totalSkirtingLength = Math.max(0, totalPerimeter - doorWidthTotal);
  const netPaintArea = Math.max(0, (grossWallAreaOneFace - openingDeductionOneFace) * 2);

  const lineItems: BOQLineItem[] = [];
  let idx = 1;

  // 0. Demolition scope (when demolish walls exist)
  if (demolishWallArea > 0.01) {
    const qty = round2(demolishWallArea);
    lineItems.push({
      id: 'boq-demolish',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: 'Phá dỡ tường hiện trạng & vận chuyển xà bần',
      category: 'wall_demolish',
      quantity: qty,
      unit: 'm2',
      unitPrice: DEMOLISH_UNIT_PRICE,
      totalPrice: Math.round(qty * DEMOLISH_UNIT_PRICE),
      formulaNote: '∑ (Dài × Cao các đoạn tường đánh dấu Đập phá)',
    });
  }

  // 1. Wall paint / finish items
  for (const [matId, area] of paintAreaByMat.entries()) {
    if (area <= 0.01) continue;
    const candidate = matMap.get(matId);
    const mat =
      candidate && candidate.category === 'wall_paint'
        ? candidate
        : findMatByCategory('wall_paint');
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

  // 2. Masonry volume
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

  // 3b. Ceiling finishes (only billed when rooms or floor explicitly configure a 3D ceiling)
  if (totalCeilingArea > 0.01) {
    const mat = findMatByCategory('ceiling');
    const unitPrice = mat?.unitPrice ?? 265000;
    const qty = round2(totalCeilingArea);
    lineItems.push({
      id: 'boq-ceiling',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: mat?.name ?? 'Trần hoàn thiện / Mái kho',
      category: 'ceiling',
      quantity: qty,
      unit: 'm2',
      unitPrice,
      totalPrice: Math.round(qty * unitPrice),
      formulaNote: '∑ Diện tích trần các phòng & mái tầng đã cấu hình',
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

  // 7. Interior Furniture Package
  if (furnitureCount > 0) {
    lineItems.push({
      id: 'boq-furniture',
      code: `HM-${String(idx++).padStart(2, '0')}`,
      name: `Gói Nội thất & Thiết bị rời (${furnitureCount} món)`,
      category: 'furniture',
      quantity: furnitureCount,
      unit: 'bộ',
      unitPrice: Math.round(furnitureTotal / furnitureCount),
      totalPrice: furnitureTotal,
      formulaNote: 'Tổng hợp trực tiếp từ Thư viện Nội thất 3D trên mặt bằng',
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
    totalCeilingArea: round2(totalCeilingArea),
    totalSkirtingLength: round2(totalSkirtingLength),
    doorCount,
    windowCount,
    roomCount,
    pinCount,
    furnitureCount,
    furnitureTotal,
    demolishWallArea: round2(demolishWallArea),
    structureCount,
    structureVolume: round2(structureVolume),
    lineItems,
    grandTotal,
  };
}

export function calculateFloorBOQ(
  floor: FloorLevel,
  materials: MaterialItem[],
  phaseFilter: PhaseFilter = 'all'
): BOQSummary {
  return calculateFloorsBOQ([floor], materials, phaseFilter);
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

function escapeCsvCell(raw: string): string {
  // Strip line breaks that could forge rows and neutralize Excel/Sheets formula triggers
  let safe = raw.replace(/\r\n|\r|\n/g, ' ');
  if (/^[=+\-@\t]/.test(safe)) {
    safe = `'${safe}`;
  }
  return `"${safe.replace(/"/g, '""')}"`;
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
    escapeCsvCell(item.code),
    escapeCsvCell(item.name),
    item.quantity.toFixed(2),
    escapeCsvCell(item.unit),
    String(item.unitPrice),
    String(item.totalPrice),
    escapeCsvCell(item.formulaNote),
  ]);

  const summaryRows = [
    [],
    ['TỔNG DỰ TOÁN SƠ BỘ', escapeCsvCell(project.name), '', '', '', String(boq.grandTotal), ''],
    ['Diện tích sàn tổng', '', boq.totalFloorArea.toFixed(2), 'm2', '', '', ''],
    ...(boq.totalCeilingArea > 0
      ? [['Diện tích trần hoàn thiện', '', boq.totalCeilingArea.toFixed(2), 'm2', '', '', '']]
      : []),
    ['Diện tích sơn tường 2 mặt (đã trừ cửa)', '', boq.netPaintArea.toFixed(2), 'm2', '', '', ''],
    ['Diện tích ô cửa đã trừ (1 mặt)', '', boq.openingDeductionOneFace.toFixed(2), 'm2', '', '', ''],
    ['Diện tích tường đập phá', '', boq.demolishWallArea.toFixed(2), 'm2', '', '', ''],
    ['Số lượng nội thất 3D', '', String(boq.furnitureCount), 'bộ', '', String(boq.furnitureTotal), ''],
  ];

  // Add UTF-8 BOM for Microsoft Excel compatibility with Vietnamese
  return '\uFEFF' + [header, ...rows, ...summaryRows].map((r) => r.join(',')).join('\n');
}
