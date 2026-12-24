import type { FloorLevel, KuboProject } from '../schema/kuboSchema';
import { calculateFloorsBOQ } from '../boq/boqEngine';
import { calculateSiteBOQ } from '../site/siteInfraCatalog';
import { roundToMm, wallLength } from '../geometry/geometryEngine';

export type DiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface DiffElementChange {
  id: string;
  domain: 'building' | 'site';
  entityType:
    | 'wall'
    | 'opening'
    | 'furniture'
    | 'structure'
    | 'cable_tray'
    | 'site_zone'
    | 'site_device'
    | 'site_route';
  label: string;
  status: DiffStatus;
  detail: string;
}

export interface BoqDeltaRow {
  code: string;
  name: string;
  unit: string;
  baseQty: number;
  targetQty: number;
  deltaQty: number;
  baseCostVnd: number;
  targetCostVnd: number;
  deltaCostVnd: number;
}

export interface ProjectVisualDiffReport {
  baseName: string;
  targetName: string;
  changes: DiffElementChange[];
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  boqDeltas: BoqDeltaRow[];
  baseGrandTotalVnd: number;
  targetGrandTotalVnd: number;
  deltaGrandTotalVnd: number;
}

function approxEq(a: number, b: number, eps = 0.02): boolean {
  return Math.abs(a - b) <= eps;
}

function compareFloors(baseFloor: FloorLevel | undefined, targetFloor: FloorLevel | undefined): DiffElementChange[] {
  const changes: DiffElementChange[] = [];
  const baseWalls = new Map((baseFloor?.walls ?? []).map((w) => [w.id, w]));
  const targetWalls = new Map((targetFloor?.walls ?? []).map((w) => [w.id, w]));

  for (const [id, tw] of targetWalls) {
    const bw = baseWalls.get(id);
    if (!bw) {
      changes.push({
        id: `wall-${id}`,
        domain: 'building',
        entityType: 'wall',
        label: `Tường ${id.slice(0, 6)}`,
        status: 'added',
        detail: `Thêm mới tường dài ${wallLength(tw).toFixed(2)}m × dày ${Math.round(tw.thickness * 1000)}mm`,
      });
    } else if (
      !approxEq(bw.start.x, tw.start.x) ||
      !approxEq(bw.start.y, tw.start.y) ||
      !approxEq(bw.end.x, tw.end.x) ||
      !approxEq(bw.end.y, tw.end.y) ||
      !approxEq(bw.height, tw.height) ||
      bw.phase !== tw.phase
    ) {
      changes.push({
        id: `wall-${id}`,
        domain: 'building',
        entityType: 'wall',
        label: `Tường ${id.slice(0, 6)}`,
        status: 'modified',
        detail: `Đổi kích thước/vị trí (${wallLength(bw).toFixed(2)}m → ${wallLength(tw).toFixed(2)}m)`,
      });
    }
  }
  for (const [id, bw] of baseWalls) {
    if (!targetWalls.has(id)) {
      changes.push({
        id: `wall-${id}`,
        domain: 'building',
        entityType: 'wall',
        label: `Tường ${id.slice(0, 6)}`,
        status: 'removed',
        detail: `Đã tháo dỡ/xóa đoạn tường dài ${wallLength(bw).toFixed(2)}m`,
      });
    }
  }

  // Furniture / Equipment
  const baseFurn = new Map((baseFloor?.furniture ?? []).map((f) => [f.id, f]));
  const targetFurn = new Map((targetFloor?.furniture ?? []).map((f) => [f.id, f]));
  for (const [id, tf] of targetFurn) {
    const bf = baseFurn.get(id);
    if (!bf) {
      changes.push({
        id: `furn-${id}`,
        domain: 'building',
        entityType: 'furniture',
        label: tf.name,
        status: 'added',
        detail: `Bổ sung thiết bị/nội thất tại (${tf.position.x.toFixed(2)}, ${tf.position.y.toFixed(2)})`,
      });
    } else if (
      !approxEq(bf.position.x, tf.position.x) ||
      !approxEq(bf.position.y, tf.position.y) ||
      !approxEq(bf.rotation, tf.rotation, 0.05)
    ) {
      changes.push({
        id: `furn-${id}`,
        domain: 'building',
        entityType: 'furniture',
        label: tf.name,
        status: 'modified',
        detail: `Di chuyển vị trí (${bf.position.x.toFixed(1)},${bf.position.y.toFixed(1)}) → (${tf.position.x.toFixed(1)},${tf.position.y.toFixed(1)})`,
      });
    }
  }
  for (const [id, bf] of baseFurn) {
    if (!targetFurn.has(id)) {
      changes.push({
        id: `furn-${id}`,
        domain: 'building',
        entityType: 'furniture',
        label: bf.name,
        status: 'removed',
        detail: `Đã gỡ bỏ thiết bị/nội thất`,
      });
    }
  }

  // Cable trays
  const baseTrays = new Map((baseFloor?.cableTrays ?? []).map((t) => [t.id, t]));
  const targetTrays = new Map((targetFloor?.cableTrays ?? []).map((t) => [t.id, t]));
  for (const [id, tt] of targetTrays) {
    const bt = baseTrays.get(id);
    if (!bt) {
      changes.push({
        id: `tray-${id}`,
        domain: 'building',
        entityType: 'cable_tray',
        label: tt.name,
        status: 'added',
        detail: `Thêm mới tuyến máng cáp cao độ ${tt.elevation.toFixed(2)}m`,
      });
    } else if (
      !approxEq(bt.elevation, tt.elevation) ||
      bt.points.length !== tt.points.length
    ) {
      changes.push({
        id: `tray-${id}`,
        domain: 'building',
        entityType: 'cable_tray',
        label: tt.name,
        status: 'modified',
        detail: `Thay đổi cao độ/hướng tuyến (${bt.elevation.toFixed(2)}m → ${tt.elevation.toFixed(2)}m)`,
      });
    }
  }
  for (const [id, bt] of baseTrays) {
    if (!targetTrays.has(id)) {
      changes.push({
        id: `tray-${id}`,
        domain: 'building',
        entityType: 'cable_tray',
        label: bt.name,
        status: 'removed',
        detail: `Xóa tuyến máng cáp`,
      });
    }
  }

  return changes;
}

export function compareProjectsVisualDiff(
  baseProject: KuboProject,
  targetProject: KuboProject,
  baseLabel?: string,
  targetLabel?: string
): ProjectVisualDiffReport {
  const changes: DiffElementChange[] = [];

  const maxFloors = Math.max(baseProject.floors.length, targetProject.floors.length);
  for (let i = 0; i < maxFloors; i++) {
    changes.push(...compareFloors(baseProject.floors[i], targetProject.floors[i]));
  }

  // Site Masterplan diff
  const baseDevs = new Map((baseProject.site?.devices ?? []).map((d) => [d.id, d]));
  const targetDevs = new Map((targetProject.site?.devices ?? []).map((d) => [d.id, d]));
  for (const [id, td] of targetDevs) {
    const bd = baseDevs.get(id);
    if (!bd) {
      changes.push({
        id: `sdev-${id}`,
        domain: 'site',
        entityType: 'site_device',
        label: `${td.code} — ${td.name}`,
        status: 'added',
        detail: `Bổ sung thiết bị Site tại (${td.position.x.toFixed(1)}, ${td.position.y.toFixed(1)})`,
      });
    } else if (
      !approxEq(bd.position.x, td.position.x, 0.05) ||
      !approxEq(bd.position.y, td.position.y, 0.05) ||
      !approxEq(bd.rotation, td.rotation, 0.08)
    ) {
      changes.push({
        id: `sdev-${id}`,
        domain: 'site',
        entityType: 'site_device',
        label: `${td.code} — ${td.name}`,
        status: 'modified',
        detail: `Điều chỉnh vị trí/góc quay thiết bị Site`,
      });
    }
  }
  for (const [id, bd] of baseDevs) {
    if (!targetDevs.has(id)) {
      changes.push({
        id: `sdev-${id}`,
        domain: 'site',
        entityType: 'site_device',
        label: `${bd.code} — ${bd.name}`,
        status: 'removed',
        detail: `Loại bỏ thiết bị khỏi Tổng mặt bằng`,
      });
    }
  }

  const baseRoutes = new Map((baseProject.site?.routes ?? []).map((r) => [r.id, r]));
  const targetRoutes = new Map((targetProject.site?.routes ?? []).map((r) => [r.id, r]));
  for (const [id, tr] of targetRoutes) {
    const br = baseRoutes.get(id);
    if (!br) {
      changes.push({
        id: `sroute-${id}`,
        domain: 'site',
        entityType: 'site_route',
        label: `${tr.code} — ${tr.name}`,
        status: 'added',
        detail: `Bổ sung tuyến cáp hạ tầng mới`,
      });
    } else if (br.points.length !== tr.points.length || br.cableCount !== tr.cableCount) {
      changes.push({
        id: `sroute-${id}`,
        domain: 'site',
        entityType: 'site_route',
        label: `${tr.code} — ${tr.name}`,
        status: 'modified',
        detail: `Cập nhật tuyến cáp / số lượng sợi`,
      });
    }
  }
  for (const [id, br] of baseRoutes) {
    if (!targetRoutes.has(id)) {
      changes.push({
        id: `sroute-${id}`,
        domain: 'site',
        entityType: 'site_route',
        label: `${br.code} — ${br.name}`,
        status: 'removed',
        detail: `Gỡ bỏ tuyến cáp`,
      });
    }
  }

  // BOQ Delta (Variation Order) combining Building + Site
  const baseBld = calculateFloorsBOQ(baseProject.floors, baseProject.materials, 'all');
  const targetBld = calculateFloorsBOQ(targetProject.floors, targetProject.materials, 'all');
  const baseSite = baseProject.site ? calculateSiteBOQ(baseProject.site, 'all') : null;
  const targetSite = targetProject.site ? calculateSiteBOQ(targetProject.site, 'all') : null;

  const boqMap = new Map<string, BoqDeltaRow>();

  const addLine = (
    key: string,
    code: string,
    name: string,
    unit: string,
    qty: number,
    cost: number,
    side: 'base' | 'target'
  ) => {
    const existing = boqMap.get(key) ?? {
      code,
      name,
      unit,
      baseQty: 0,
      targetQty: 0,
      deltaQty: 0,
      baseCostVnd: 0,
      targetCostVnd: 0,
      deltaCostVnd: 0,
    };
    if (side === 'base') {
      existing.baseQty = roundToMm(existing.baseQty + qty);
      existing.baseCostVnd += Math.round(cost);
    } else {
      existing.targetQty = roundToMm(existing.targetQty + qty);
      existing.targetCostVnd += Math.round(cost);
    }
    existing.deltaQty = roundToMm(existing.targetQty - existing.baseQty);
    existing.deltaCostVnd = existing.targetCostVnd - existing.baseCostVnd;
    boqMap.set(key, existing);
  };

  for (const item of baseBld.lineItems) {
    addLine(`bld:${item.code}`, item.code, item.name, item.unit, item.quantity, item.totalPrice, 'base');
  }
  for (const item of targetBld.lineItems) {
    addLine(`bld:${item.code}`, item.code, item.name, item.unit, item.quantity, item.totalPrice, 'target');
  }
  if (baseSite) {
    for (const item of baseSite.deviceRows) {
      addLine(`site-dev:${item.type}`, item.type.toUpperCase(), item.name, 'bộ', item.quantity, item.totalPrice, 'base');
    }
    for (const item of baseSite.cableRows) {
      addLine(`site-cab:${item.type}`, item.type.toUpperCase(), item.name, 'm', item.billableLengthMeters, item.totalPrice, 'base');
    }
  }
  if (targetSite) {
    for (const item of targetSite.deviceRows) {
      addLine(`site-dev:${item.type}`, item.type.toUpperCase(), item.name, 'bộ', item.quantity, item.totalPrice, 'target');
    }
    for (const item of targetSite.cableRows) {
      addLine(`site-cab:${item.type}`, item.type.toUpperCase(), item.name, 'm', item.billableLengthMeters, item.totalPrice, 'target');
    }
  }

  const boqDeltas = Array.from(boqMap.values()).filter(
    (r) => Math.abs(r.deltaQty) > 0.001 || Math.abs(r.deltaCostVnd) > 0
  );

  const baseGrandTotalVnd = Math.round(baseBld.grandTotal + (baseSite?.grandTotalVnd ?? 0));
  const targetGrandTotalVnd = Math.round(targetBld.grandTotal + (targetSite?.grandTotalVnd ?? 0));

  return {
    baseName: baseLabel || baseProject.name,
    targetName: targetLabel || targetProject.name,
    changes,
    addedCount: changes.filter((c) => c.status === 'added').length,
    removedCount: changes.filter((c) => c.status === 'removed').length,
    modifiedCount: changes.filter((c) => c.status === 'modified').length,
    boqDeltas,
    baseGrandTotalVnd,
    targetGrandTotalVnd,
    deltaGrandTotalVnd: targetGrandTotalVnd - baseGrandTotalVnd,
  };
}

export function exportBoqDeltaToCsv(report: ProjectVisualDiffReport): string {
  const header = [
    'Mã hạng mục',
    'Tên công việc / Vật tư',
    'ĐVT',
    'KL Cơ sở',
    'KL So sánh',
    'Chênh lệch KL',
    'Giá trị Cơ sở (VND)',
    'Giá trị So sánh (VND)',
    'Phát sinh (VND)',
  ];
  const rows = report.boqDeltas.map((r) => [
    r.code,
    `"${r.name.replace(/"/g, '""')}"`,
    r.unit,
    r.baseQty.toFixed(2),
    r.targetQty.toFixed(2),
    r.deltaQty.toFixed(2),
    String(r.baseCostVnd),
    String(r.targetCostVnd),
    String(r.deltaCostVnd),
  ]);
  return [
    `\uFEFF# BẢNG PHÁT SINH KHỐI LƯỢNG (VARIATION ORDER): ${report.baseName} -> ${report.targetName}`,
    header.join(','),
    ...rows.map((r) => r.join(',')),
    `,,,,TỔNG CHÊNH LỆCH,,${report.baseGrandTotalVnd},${report.targetGrandTotalVnd},${report.deltaGrandTotalVnd}`,
  ].join('\n');
}
