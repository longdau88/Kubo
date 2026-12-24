import {
  DEFAULT_MATERIALS,
  type CommissioningCheckItem,
  type ConstructionStepItem,
  type ElectricalCircuitItem,
  type ElectricalSystemData,
  type FloorLevel,
  type KuboProject,
  type ProjectIssueItem,
} from '../schema/kuboSchema';
import { distance2D, projectPointOntoWall } from '../geometry/geometryEngine';

export interface PhaseLoadSummary {
  phase: 'L1' | 'L2' | 'L3';
  upsKw: number;
  upsKva: number;
  upsSinglePhasePercent: number;
  mainsOnlyKw: number;
  totalBusAmps: number;
}

export interface CableMaterialAggregate {
  cableSpec: string;
  routeCount: number;
  rawLengthM: number;
  reserveLengthM: number;
  fireResistant: boolean;
}

export interface ElectricalAnalysisReport {
  phases: PhaseLoadSummary[];
  totalUpsKw: number;
  totalUpsKva: number;
  singleUpsLoadPercent: number;
  parallelUpsLoadPercent: number;
  maxPhaseUpsPercent: number;
  totalMainsOnlyKw: number;
  maxMainsPhaseAmps: number;
  coolingCapacityKw: number;
  estimatedHeatLoadKw: number;
  checks: {
    singleUpsPass: boolean;
    phaseBalancePass: boolean;
    mainBreakerPass: boolean;
    coolingN1Pass: boolean;
  };
  cableAggregates: CableMaterialAggregate[];
  totalCableRawM: number;
  totalCableReserveM: number;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Computes 3-phase load balance (L1/L2/L3), N+1 parallel UPS utilization,
 * main breaker sizing, N+1 cooling adequacy, and aggregated cable schedule with reserve %.
 */
export function analyzeElectricalSystem(data: ElectricalSystemData): ElectricalAnalysisReport {
  const phaseMap: Record<'L1' | 'L2' | 'L3', { upsKw: number; upsKva: number; mainsKw: number }> = {
    L1: { upsKw: 0, upsKva: 0, mainsKw: 0 },
    L2: { upsKw: 0, upsKva: 0, mainsKw: 0 },
    L3: { upsKw: 0, upsKva: 0, mainsKw: 0 },
  };

  for (const c of data.circuits) {
    if (c.powerKw <= 0) continue;
    const pf = Math.max(0.5, Math.min(1, c.powerFactor || 0.95));
    const kva = c.powerKw / pf;
    const targets: Array<'L1' | 'L2' | 'L3'> =
      c.phase === '3P' ? ['L1', 'L2', 'L3'] : [c.phase];
    const div = targets.length;

    for (const ph of targets) {
      if (c.busGroup === 'ups_load') {
        phaseMap[ph].upsKw += c.powerKw / div;
        phaseMap[ph].upsKva += kva / div;
      } else if (c.busGroup === 'mains') {
        phaseMap[ph].mainsKw += c.powerKw / div;
      }
    }
  }

  const singleUpsPhaseKva = Math.max(0.1, data.upsUnitKva / 3);
  const demandFactor = 0.9; // Kdt = 0.9 on mains bus per V4 design
  const phases: PhaseLoadSummary[] = (['L1', 'L2', 'L3'] as const).map((ph) => {
    const entry = phaseMap[ph];
    const upsKw = round2(entry.upsKw);
    const upsKva = round2(entry.upsKva);
    const mainsOnlyKw = round2(entry.mainsKw);
    const upsSinglePhasePercent = Math.round((upsKva / singleUpsPhaseKva) * 100);
    // Mains bus phase current (220V phase-neutral, PF ~0.92, Kdt 0.9)
    const totalPhaseKva = upsKva + mainsOnlyKw / 0.9;
    const totalBusAmps = Math.round(((totalPhaseKva * 1000 * demandFactor) / 220) * 10) / 10;
    return {
      phase: ph,
      upsKw,
      upsKva,
      upsSinglePhasePercent,
      mainsOnlyKw,
      totalBusAmps,
    };
  });

  const totalUpsKw = round2(phases.reduce((s, p) => s + p.upsKw, 0));
  const totalUpsKva = round2(phases.reduce((s, p) => s + p.upsKva, 0));
  const totalMainsOnlyKw = round2(phases.reduce((s, p) => s + p.mainsOnlyKw, 0));
  const singleUpsLoadPercent = Math.round((totalUpsKva / Math.max(0.1, data.upsUnitKva)) * 100);
  const parallelUpsLoadPercent = Math.round(
    (totalUpsKva / Math.max(0.1, data.upsUnitKva * Math.max(1, data.upsCount))) * 100
  );
  const maxPhaseUpsPercent = Math.max(...phases.map((p) => p.upsSinglePhasePercent));
  const maxMainsPhaseAmps = Math.max(...phases.map((p) => p.totalBusAmps));

  // Cooling N+1: active cooling capacity vs IT heat load (~1.10x UPS kW including UPS heat loss)
  const coolingCapacityKw = round2(data.coolingUnitKw * data.coolingActiveCount);
  const estimatedHeatLoadKw = round2(totalUpsKw * 1.1);

  // Aggregate cables by exact specification
  const cableMap = new Map<string, CableMaterialAggregate>();
  let totalCableRawM = 0;
  let totalCableReserveM = 0;

  for (const c of data.circuits) {
    if (c.lengthMeters <= 0 || !c.cableSpec.trim() || c.cableSpec.includes('chờ')) continue;
    const raw = round2(c.lengthMeters);
    const res = Math.ceil(raw * (1 + Math.max(0, c.reservePercent) / 100));
    totalCableRawM += raw;
    totalCableReserveM += res;
    const key = c.cableSpec.trim();
    const prev = cableMap.get(key);
    if (prev) {
      prev.routeCount += 1;
      prev.rawLengthM = round2(prev.rawLengthM + raw);
      prev.reserveLengthM += res;
      prev.fireResistant = prev.fireResistant || Boolean(c.fireResistant);
    } else {
      cableMap.set(key, {
        cableSpec: key,
        routeCount: 1,
        rawLengthM: raw,
        reserveLengthM: res,
        fireResistant: Boolean(c.fireResistant),
      });
    }
  }

  return {
    phases,
    totalUpsKw,
    totalUpsKva,
    singleUpsLoadPercent,
    parallelUpsLoadPercent,
    maxPhaseUpsPercent,
    totalMainsOnlyKw,
    maxMainsPhaseAmps,
    coolingCapacityKw,
    estimatedHeatLoadKw,
    checks: {
      singleUpsPass: singleUpsLoadPercent <= data.upsMaxLoadPercent,
      phaseBalancePass: maxPhaseUpsPercent <= 85,
      mainBreakerPass: maxMainsPhaseAmps <= data.mainBreakerAmps * 0.85,
      coolingN1Pass: coolingCapacityKw >= estimatedHeatLoadKw,
    },
    cableAggregates: Array.from(cableMap.values()),
    totalCableRawM: round2(totalCableRawM),
    totalCableReserveM,
  };
}

export function exportElectricalScheduleToCSV(
  projectName: string,
  data: ElectricalSystemData,
  report: ElectricalAnalysisReport
): string {
  const esc = (s: string) => `"${String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`;
  const lines: string[][] = [
    ['BẢNG PHỤ TẢI, TUYẾN CÁP & VẬT TƯ TỦ ĐIỆN', esc(data.panelCode), esc(projectName)],
    [],
    ['Mã tuyến', 'Aptomat', 'Từ', 'Đến', 'Nhóm thanh cái', 'Pha', 'Ptt (kW)', 'Quy cách Aptomat', 'Quy cách cáp', 'Dài (m)', 'Dự trù (%)', 'KL dự trù (m)'],
    ...data.circuits.map((c) => [
      esc(c.cableCode),
      esc(c.breakerCode),
      esc(c.fromLabel),
      esc(c.toLabel),
      esc(c.busGroup),
      esc(c.phase),
      c.powerKw.toFixed(2),
      esc(c.breakerSpec),
      esc(c.cableSpec),
      c.lengthMeters.toFixed(1),
      String(c.reservePercent),
      String(c.lengthMeters > 0 ? Math.ceil(c.lengthMeters * (1 + c.reservePercent / 100)) : 0),
    ]),
    [],
    ['TỔNG HỢP CÁP THEO CHỦNG LOẠI'],
    ['Quy cách cáp', 'Số tuyến', 'Tổng dài tính toán (m)', 'Tổng dài dự trù đặt hàng (m)', 'Ghi chú'],
    ...report.cableAggregates.map((a) => [
      esc(a.cableSpec),
      String(a.routeCount),
      a.rawLengthM.toFixed(1),
      String(a.reserveLengthM),
      a.fireResistant ? esc('Cáp chống cháy - nhãn đỏ') : esc(''),
    ]),
    [],
    ['TỔNG HỢP CÂN PHA 3 PHA & UPS 1+1'],
    ['Pha', 'Sau UPS (kW)', 'Sau UPS (kVA)', '% 1 pha UPS', 'Tải lưới (kW)', 'Itt lưới (A)'],
    ...report.phases.map((p) => [
      p.phase,
      p.upsKw.toFixed(2),
      p.upsKva.toFixed(2),
      `${p.upsSinglePhasePercent}%`,
      p.mainsOnlyKw.toFixed(2),
      p.totalBusAmps.toFixed(1),
    ]),
  ];
  return '\uFEFF' + lines.map((r) => r.join(',')).join('\n');
}

export interface RackClearanceReport {
  rackId: string;
  rackName: string;
  frontClearanceM: number;
  rearClearanceM: number;
  frontPass: boolean; // TCVN 9250:2012 >= 1.00 m
  rearPass: boolean;  // TCVN 9250:2012 >= 0.60 m
  turningDiameterM: number; // sqrt(W^2 + D^2) e.g. 1.166 m
  frontDir: { x: number; y: number };
}

/**
 * Evaluates TCVN 9250:2012 Server Room maintenance clearances for every Server Rack:
 * - Front aisle >= 1.00 m (1000 mm)
 * - Rear aisle >= 0.60 m (600 mm)
 * - Transport turning circle diameter = sqrt(width^2 + depth^2) (1166 mm for 600x1000 rack)
 */
export function evaluateTcvn9250Clearances(floor: FloorLevel): RackClearanceReport[] {
  const racks = (floor.furniture ?? []).filter(
    (f) => f.presetId === 'server_rack_42u' || f.presetId === 'server_rack_27u'
  );
  const obstacles = (floor.furniture ?? []).filter(
    (f) =>
      f.presetId !== 'floor_grommet' &&
      f.presetId !== 'raised_floor_step' &&
      (f.elevationOffset ?? 0) < 1.8
  );

  return racks.map((rack) => {
    // Local +Y is front face in Canvas2D; rotate (0, 1) by rack.rotation
    const fx = -Math.sin(rack.rotation);
    const fy = Math.cos(rack.rotation);
    const halfFront = rack.depth / 2;

    const rayDistance = (dirX: number, dirY: number): number => {
      let minDist = 4.0;
      const startX = rack.position.x + dirX * halfFront;
      const startY = rack.position.y + dirY * halfFront;

      // Distance to walls along ray (sampled cleanly via wall projections & intersections)
      for (const w of floor.walls) {
        const vx = w.end.x - w.start.x;
        const vy = w.end.y - w.start.y;
        const denom = dirX * vy - dirY * vx;
        if (Math.abs(denom) < 1e-6) continue;
        const qx = w.start.x - startX;
        const qy = w.start.y - startY;
        const t = (qx * vy - qy * vx) / denom;
        const u = (qx * dirY - qy * dirX) / denom;
        if (t > 0.02 && u >= -0.02 && u <= 1.02) {
          const net = Math.max(0, t - w.thickness / 2);
          if (net < minDist) minDist = net;
        }
      }

      // Distance to other floor-standing obstacles (UPS, electrical panel, other racks facing opposite)
      for (const ob of obstacles) {
        if (ob.id === rack.id) continue;
        const dx = ob.position.x - startX;
        const dy = ob.position.y - startY;
        const along = dx * dirX + dy * dirY;
        const perp = Math.abs(-dx * dirY + dy * dirX);
        const obHalfAlong =
          Math.abs(Math.cos(ob.rotation) * dirX + Math.sin(ob.rotation) * dirY) * (ob.width / 2) +
          Math.abs(-Math.sin(ob.rotation) * dirX + Math.cos(ob.rotation) * dirY) * (ob.depth / 2);
        const obHalfPerp =
          Math.abs(-Math.sin(ob.rotation) * dirX + Math.cos(ob.rotation) * dirY) * (ob.width / 2) +
          Math.abs(Math.cos(ob.rotation) * dirX + Math.sin(ob.rotation) * dirY) * (ob.depth / 2);

        if (along > 0.05 && perp < rack.width / 2 + obHalfPerp - 0.05) {
          const net = Math.max(0, along - obHalfAlong);
          if (net < minDist) minDist = net;
        }
      }

      // Also check closest wall if ray hits parallel wall edge
      const probe = { x: startX + dirX * 0.5, y: startY + dirY * 0.5 };
      for (const w of floor.walls) {
        const proj = projectPointOntoWall(probe, w);
        if (proj && proj.distance < 0.01) {
          const d = distance2D({ x: startX, y: startY }, proj.projected) - w.thickness / 2;
          if (d > 0 && d < minDist) minDist = d;
        }
      }

      return Math.round(minDist * 1000) / 1000;
    };

    const frontClearanceM = rayDistance(fx, fy);
    const rearClearanceM = rayDistance(-fx, -fy);
    const turningDiameterM = Math.round(Math.hypot(rack.width, rack.depth) * 1000) / 1000;

    return {
      rackId: rack.id,
      rackName: rack.name,
      frontClearanceM,
      rearClearanceM,
      frontPass: frontClearanceM >= 0.99,
      rearPass: rearClearanceM >= 0.59,
      turningDiameterM,
      frontDir: { x: fx, y: fy },
    };
  });
}

/**
 * Default BCHH Sở Chỉ Huy Electrical Panel TĐ.PP (PMC-TD) V4 Data
 * directly from TC-BCHH-SCH-TDPP-01 / BV-TU-06 / BV-TU-07 / 03_Khoi_luong_TD-PP_UPS.xlsx
 */
export function createBchhElectricalSystem(): ElectricalSystemData {
  const circuits: ElectricalCircuitItem[] = [
    // Feeders & UPS parallel links
    { id: 'c-w01', breakerCode: 'QF0', cableCode: 'W01', fromLabel: 'Tủ lọc sét 100A', toLabel: 'QF0 (đầu vào TĐ.PP)', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 0.95, breakerSpec: 'MCCB CVS100B 4P/3d 100A (LV510317)', breakerAmps: 100, cableSpec: 'Cu/XLPE/PVC 4x35+E16', lengthMeters: 5, reservePercent: 5 },
    { id: 'c-w11', breakerCode: 'QF1', cableCode: 'W11', fromLabel: 'QF1 (Thanh cái lưới)', toLabel: 'UPS-1 đầu vào', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 0.95, breakerSpec: 'MCB iC60N 4P C63A (A9F74463)', breakerAmps: 63, cableSpec: 'Cu/XLPE/PVC 4x16+E10', lengthMeters: 10, reservePercent: 5 },
    { id: 'c-w12', breakerCode: 'QF2', cableCode: 'W12', fromLabel: 'QF2 (Thanh cái lưới)', toLabel: 'UPS-2 đầu vào', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 0.95, breakerSpec: 'MCB iC60N 4P C63A (A9F74463)', breakerAmps: 63, cableSpec: 'Cu/XLPE/PVC 4x16+E10', lengthMeters: 10, reservePercent: 5 },
    { id: 'c-w21', breakerCode: 'QF3', cableCode: 'W21', fromLabel: 'UPS-1 đầu ra', toLabel: 'QF3 (Thanh cái UPS)', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 0.95, breakerSpec: 'MCB iC60N 4P C63A (A9F74463)', breakerAmps: 63, cableSpec: 'Cu/XLPE/PVC 4x16+E10', lengthMeters: 10, reservePercent: 5 },
    { id: 'c-w22', breakerCode: 'QF4', cableCode: 'W22', fromLabel: 'UPS-2 đầu ra', toLabel: 'QF4 (Thanh cái UPS)', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 0.95, breakerSpec: 'MCB iC60N 4P C63A (A9F74463)', breakerAmps: 63, cableSpec: 'Cu/XLPE/PVC 4x16+E10', lengthMeters: 10, reservePercent: 5 },
    { id: 'c-w31', breakerCode: 'DC-1', cableCode: 'W31', fromLabel: 'UPS-1 (DC)', toLabel: 'Tủ ắc quy 1', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 1, breakerSpec: 'Aptomat DC Tủ ắc quy 1', breakerAmps: 100, cableSpec: 'Cu/PVC 1x35 (DC 2 cực)', lengthMeters: 6, reservePercent: 5 },
    { id: 'c-w32', breakerCode: 'DC-2', cableCode: 'W32', fromLabel: 'UPS-2 (DC)', toLabel: 'Tủ ắc quy 2', busGroup: 'ups_feeder', phase: '3P', powerKw: 0, powerFactor: 1, breakerSpec: 'Aptomat DC Tủ ắc quy 2', breakerAmps: 100, cableSpec: 'Cu/PVC 1x35 (DC 2 cực)', lengthMeters: 6, reservePercent: 5 },

    // Mains loads (không qua UPS)
    { id: 'c-dh1', breakerCode: 'ĐH1', cableCode: 'C-ĐH1', fromLabel: 'ĐH1 (C20)', toLabel: 'Điều hòa ĐH-1 (18.000 BTU)', busGroup: 'mains', phase: 'L1', powerKw: 1.7, powerFactor: 0.9, breakerSpec: 'MCB iK60N 2P C20 (A9K27220)', breakerAmps: 20, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 25, reservePercent: 5 },
    { id: 'c-dh2', breakerCode: 'ĐH2', cableCode: 'C-ĐH2', fromLabel: 'ĐH2 (C20)', toLabel: 'Điều hòa ĐH-2 (18.000 BTU)', busGroup: 'mains', phase: 'L2', powerKw: 1.7, powerFactor: 0.9, breakerSpec: 'MCB iK60N 2P C20 (A9K27220)', breakerAmps: 20, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 25, reservePercent: 5 },
    { id: 'c-dh3', breakerCode: 'ĐH3', cableCode: 'C-ĐH3', fromLabel: 'ĐH3 (C20)', toLabel: 'Điều hòa ĐH-3 (18.000 BTU)', busGroup: 'mains', phase: 'L3', powerKw: 1.7, powerFactor: 0.9, breakerSpec: 'MCB iK60N 2P C20 (A9K27220)', breakerAmps: 20, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 25, reservePercent: 5 },
    { id: 'c-dh4', breakerCode: 'ĐH4', cableCode: 'C-ĐH4', fromLabel: 'ĐH4 (C20)', toLabel: 'Điều hòa ĐH-4 (Dự phòng N+1)', busGroup: 'mains', phase: 'L1', powerKw: 1.7, powerFactor: 0.9, breakerSpec: 'MCB iK60N 2P C20 (A9K27220)', breakerAmps: 20, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 25, reservePercent: 5 },
    { id: 'c-cs', breakerCode: 'CS', cableCode: 'C-CS', fromLabel: 'CS (C10)', toLabel: 'Chiếu sáng phòng máy', busGroup: 'mains', phase: 'L3', powerKw: 0.6, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C10 (A9K27210)', breakerAmps: 10, cableSpec: 'Cu/PVC/PVC 3x1,5', lengthMeters: 20, reservePercent: 5 },
    { id: 'c-oc', breakerCode: 'OC', cableCode: 'C-OC', fromLabel: 'OC (RCBO 30mA)', toLabel: 'Ổ cắm kỹ thuật phòng máy', busGroup: 'mains', phase: 'L3', powerKw: 1.0, powerFactor: 0.9, breakerSpec: 'RCBO 1P+N C16 30mA (A9D31616)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x2,5', lengthMeters: 20, reservePercent: 5 },
    { id: 'c-dp25', breakerCode: 'DP-25A', cableCode: 'C-DP25', fromLabel: 'DP-25A (C32)', toLabel: 'Tải dự phòng lưới 25A', busGroup: 'mains', phase: 'L2', powerKw: 4.14, powerFactor: 0.9, breakerSpec: 'MCB iK60N 2P C32 (A9K27232)', breakerAmps: 32, cableSpec: 'Cu/PVC/PVC 3x6', lengthMeters: 30, reservePercent: 5 },

    // Critical UPS loads (sau UPS 1+1)
    { id: 'c-q01', breakerCode: 'Q01', cableCode: 'C-Q01', fromLabel: 'Q01 (C16)', toLabel: 'Tủ Rack R1 (42U)', busGroup: 'ups_load', phase: 'L1', powerKw: 2.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 10, reservePercent: 5 },
    { id: 'c-q02', breakerCode: 'Q02', cableCode: 'C-Q02', fromLabel: 'Q02 (C16)', toLabel: 'Tủ Rack R2 (42U)', busGroup: 'ups_load', phase: 'L2', powerKw: 2.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 13, reservePercent: 5 },
    { id: 'c-q03', breakerCode: 'Q03', cableCode: 'C-Q03', fromLabel: 'Q03 (C16)', toLabel: 'Tủ Rack R3 (42U)', busGroup: 'ups_load', phase: 'L3', powerKw: 2.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 16, reservePercent: 5 },
    { id: 'c-q04', breakerCode: 'Q04', cableCode: 'C-Q04', fromLabel: 'Q04 (C16)', toLabel: 'Tủ Rack R4 (42U)', busGroup: 'ups_load', phase: 'L1', powerKw: 2.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 19, reservePercent: 5 },
    { id: 'c-q05', breakerCode: 'Q05', cableCode: 'C-Q05', fromLabel: 'Q05 (C16)', toLabel: 'Tủ Rack R5 (42U)', busGroup: 'ups_load', phase: 'L2', powerKw: 2.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 22, reservePercent: 5 },
    { id: 'c-q06', breakerCode: 'Q06', cableCode: 'C-Q06', fromLabel: 'Q06 (C16)', toLabel: 'Tủ Rack R6 (27U)', busGroup: 'ups_load', phase: 'L3', powerKw: 2.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 25, reservePercent: 5 },
    { id: 'c-q07', breakerCode: 'Q07', cableCode: 'C-Q07', fromLabel: 'Q07 (C16)', toLabel: 'Tủ Rack R7 - PDU A', busGroup: 'ups_load', phase: 'L1', powerKw: 1.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 28, reservePercent: 5 },
    { id: 'c-q08', breakerCode: 'Q08', cableCode: 'C-Q08', fromLabel: 'Q08 (C16)', toLabel: 'Tủ Rack R7 - PDU B', busGroup: 'ups_load', phase: 'L2', powerKw: 1.0, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C16 (A9K27216)', breakerAmps: 16, cableSpec: 'Cu/PVC/PVC 3x4', lengthMeters: 28, reservePercent: 5 },
    { id: 'c-q09', breakerCode: 'Q09', cableCode: 'C-Q09', fromLabel: 'Q09 (C10)', toLabel: 'Tủ PLC môi trường', busGroup: 'ups_load', phase: 'L3', powerKw: 0.2, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C10 (A9K27210)', breakerAmps: 10, cableSpec: 'Cu/PVC/PVC 3x2,5', lengthMeters: 15, reservePercent: 5 },
    { id: 'c-q10', breakerCode: 'Q10', cableCode: 'C-Q10', fromLabel: 'Q10 (C6)', toLabel: 'Tủ trung tâm báo cháy', busGroup: 'ups_load', phase: 'L3', powerKw: 0.1, powerFactor: 0.95, breakerSpec: 'MCB iK60N 2P C6 (A9K27206)', breakerAmps: 6, cableSpec: 'FR 3x2,5 (Chống cháy)', lengthMeters: 15, reservePercent: 5, fireResistant: true },

    // Grounding
    { id: 'c-w60', breakerCode: 'PE', cableCode: 'W60', fromLabel: 'Thanh PE tủ TĐ.PP', toLabel: 'Hệ tiếp địa tòa nhà (≤ 4 Ω)', busGroup: 'grounding', phase: '3P', powerKw: 0, powerFactor: 1, breakerSpec: 'Thanh cái đồng PE', breakerAmps: 100, cableSpec: 'Cu/PVC 1x25', lengthMeters: 20, reservePercent: 5 },
    { id: 'c-pe16', breakerCode: 'PE-V', cableCode: 'W61', fromLabel: 'Vỏ UPS, ắc quy, sàn nâng', toLabel: 'Thanh tiếp địa chung', busGroup: 'grounding', phase: '3P', powerKw: 0, powerFactor: 1, breakerSpec: 'Liên kết đẳng thế', breakerAmps: 63, cableSpec: 'Cu/PVC 1x16', lengthMeters: 22, reservePercent: 10 },
  ];

  const steps: ConstructionStepItem[] = [
    { id: 'st-b1', code: 'B1', title: 'Chuẩn bị & khảo sát hiện trường', description: 'Đo tuyến cáp, xác định tủ lọc sét 100A, điểm tiếp địa; duyệt kế hoạch cắt điện & chuyển tải 05 tủ rack đang chạy.', holdPoint: 'Biên bản khảo sát; KH cắt điện được duyệt', status: 'in_progress' },
    { id: 'st-b2', code: 'B2', title: 'Tiếp nhận vật tư, thiết bị', description: 'Kiểm tra tủ TĐ.PP (CNXX SEA-TĐPP-01/2026/BCHH), 02 UPS Valita 3320, 02 tủ ắc quy, cáp, CO/CQ.', holdPoint: 'Biên bản nghiệm thu vật tư đầu vào', status: 'pending' },
    { id: 'st-b3', code: 'B3', title: 'Định vị, lắp đặt tủ & UPS', description: 'Định vị tủ TĐ.PP, 02 UPS, 02 tủ ắc quy, 07 tủ Rack & sàn nâng +300mm đúng bản vẽ.', holdPoint: 'Đúng khoảng thoáng TCVN 9250', status: 'pending' },
    { id: 'st-b4', code: 'B4', title: 'Máng cáp & lỗ xuyên tường', description: 'Lắp máng lưới ELV 200×100, máng điện 100×100, nhánh UPS 80×50, thang đứng 300×50 & khoan rút lõi.', holdPoint: 'Máng thẳng, nối đất máng', status: 'pending' },
    { id: 'st-b5', code: 'B5', title: 'Kéo rải cáp & dán nhãn tạm', description: 'Rải W01, W11÷W22 (cùng chiều dài), W31/W32, lộ ĐH/Rack; tách cáp lực & ELV ≥ 100mm.', holdPoint: 'Đo cách điện ≥ 1 MΩ (500VDC)', status: 'pending' },
    { id: 'st-b6', code: 'B6', title: 'Đấu nối lộ ra tại tủ TĐ.PP', description: 'Ép cos thủy lực, bọc co nhiệt màu pha, đấu vào MCB nhánh; chưa đấu W01 & tải đang chạy.', holdPoint: 'Kiểm tra pha, lực siết, dấu sơn', status: 'pending' },
    { id: 'st-b7', code: 'B7', title: 'Đấu nối UPS & tủ ắc quy', description: 'Đấu W11÷W22 đúng thứ tự pha, lắp cáp song song W41, đấu DC W31/W32 khi aptomat DC OFF.', holdPoint: 'Đúng thứ tự pha & cực tính (+)/(−)', status: 'pending' },
    { id: 'st-b8', code: 'B8', title: 'Hệ thống tiếp địa', description: 'Nối đẳng thế vỏ UPS, tủ ắc quy, khung sàn nâng, máng cáp về thanh tiếp địa & kéo W60.', holdPoint: 'Điện trở nối đất ≤ 4 Ω', status: 'pending' },
    { id: 'st-b9', code: 'B9', title: 'Kiểm tra trước đóng điện', description: 'Tất cả aptomat OFF, khóa gạt ở QF5, hút bụi tủ, kiểm tra che chắn thanh cái.', holdPoint: 'Phiếu kiểm tra Bảng 8 ký xác nhận', status: 'pending' },
    { id: 'st-b10', code: 'B10', title: 'Đấu nguồn vào & đóng không tải', description: 'Cắt/khóa tủ lọc sét 100A, đấu W01, đóng QF0 kiểm tra U dây 380÷400V, PM2230, thứ tự pha thuận.', holdPoint: 'Đạt điện áp & thứ tự pha', status: 'pending' },
    { id: 'st-b11', code: 'B11', title: 'Khởi động UPS song song 1+1', description: 'Đóng QF1/QF2, cài Parallel ID 1 & ID 2, đóng DC, khởi động inverter, đóng QF3/QF4/QF5.', holdPoint: 'Hai UPS đồng bộ, không báo lỗi', status: 'pending' },
    { id: 'st-b12', code: 'B12', title: 'Thử nghiệm mất lưới & Bypass', description: 'Thử cắt QF1/QF2 (chạy ắc quy), thử tách 01 UPS (≤80%), thử chuyển khóa gạt QF5↔QF-BP.', holdPoint: 'Ghi biên bản thử nghiệm UPS', status: 'pending' },
    { id: 'st-b13', code: 'B13', title: 'Chuyển tải từng tủ Rack', description: 'Đóng tải lưới, PLC, báo cháy; cắt chuyển từng PDU A → PDU B của 05 tủ rack ngoài giờ.', holdPoint: 'Không gián đoạn đồng thời 2 nguồn', status: 'pending' },
    { id: 'st-b14', code: 'B14', title: 'Hoàn thiện & Nghiệm thu bàn giao', description: 'Dán sơ đồ BV-TU-06 trong cánh tủ, bịt lỗ xuyên tường chống cháy, hồ sơ hoàn công.', holdPoint: 'Biên bản nghiệm thu bàn giao', status: 'pending' },
  ];

  const checks: CommissioningCheckItem[] = [
    { id: 'chk-1', index: 1, item: 'Ngoại quan tủ TĐ.PP, UPS, tủ ắc quy', method: 'Quan sát', criteria: 'Đúng chủng loại, vị trí; không móp méo; nhãn đầy đủ', measuredValue: '', result: 'pending' },
    { id: 'chk-2', index: 2, item: 'Lực siết đầu cos, cực đấu', method: 'Cờ lê lực, dấu sơn', criteria: 'Đúng lực siết NSX; dấu sơn đầy đủ', measuredValue: '', result: 'pending' },
    { id: 'chk-3', index: 3, item: 'Điện trở cách điện cáp, thanh cái', method: 'Megomet 500VDC', criteria: '≥ 1 MΩ (tủ xuất xưởng ≥ 20 MΩ)', measuredValue: '', result: 'pending' },
    { id: 'chk-4', index: 4, item: 'Thông mạch PE đẳng thế', method: 'Đồng hồ vạn năng', criteria: 'Liên tục từ thanh PE đến vỏ thiết bị, tủ rack, sàn nâng', measuredValue: '', result: 'pending' },
    { id: 'chk-5', index: 5, item: 'Điện trở nối đất hệ tiếp địa', method: 'Máy đo điện trở đất', criteria: '≤ 4 Ω', measuredValue: '', result: 'pending' },
    { id: 'chk-6', index: 6, item: 'Điện áp & thứ tự pha đầu vào', method: 'PM2230, đồng hồ thứ tự pha', criteria: 'U dây 380÷400V; U pha 220÷240V; thứ tự thuận', measuredValue: '', result: 'pending' },
    { id: 'chk-7', index: 7, item: 'Khóa liên động QF5 ↔ QF-BP', method: 'Thao tác thử', criteria: 'Không đóng được đồng thời 2 aptomat', measuredValue: '', result: 'pending' },
    { id: 'chk-8', index: 8, item: 'RCBO lộ ổ cắm (OC 30mA)', method: 'Nút TEST', criteria: 'Tác động cắt tức thời', measuredValue: '', result: 'pending' },
    { id: 'chk-9', index: 9, item: 'UPS chạy song song 1+1', method: 'Màn hình UPS', criteria: 'Đồng bộ, chia tải ~38%/UPS; không cảnh báo', measuredValue: '', result: 'pending' },
    { id: 'chk-10', index: 10, item: 'Thử mất điện lưới', method: 'Cắt QF1, QF2', criteria: 'Tải sau UPS không gián đoạn; UPS chạy ắc quy', measuredValue: '', result: 'pending' },
    { id: 'chk-11', index: 11, item: 'Thử tách 01 UPS bảo trì', method: 'Mục 7.5', criteria: 'Tải không gián đoạn; UPS còn lại ≤ 80%', measuredValue: '', result: 'pending' },
    { id: 'chk-12', index: 12, item: 'Chuyển Bypass bảo trì (QF5→QF-BP)', method: 'Mục 7.5', criteria: 'Chuyển đúng trình tự; trở lại bình thường', measuredValue: '', result: 'pending' },
    { id: 'chk-13', index: 13, item: 'Dòng các pha khi mang tải', method: 'Ampe kìm, PM2230', criteria: 'Phù hợp Bảng 3; lệch pha trong giới hạn', measuredValue: '', result: 'pending' },
    { id: 'chk-14', index: 14, item: 'Nhiệt độ đầu cos sau 2 giờ tải', method: 'Nhiệt kế hồng ngoại', criteria: 'Không có điểm nóng bất thường', measuredValue: '', result: 'pending' },
    { id: 'chk-15', index: 15, item: 'Giám sát UPS qua mạng SNMP', method: 'VLAN 102', criteria: 'Đọc được trạng thái 2 UPS qua mạng quản trị', measuredValue: '', result: 'pending' },
    { id: 'chk-16', index: 16, item: 'Hồ sơ chất lượng & Hoàn công', method: 'Kiểm tra hồ sơ', criteria: 'CNXX, BB test xuất xưởng, CO/CQ, BB đo, BV hoàn công', measuredValue: '', result: 'pending' },
  ];

  const issues: ProjectIssueItem[] = [
    { id: 'iss-1', index: 1, title: 'Layout tủ BV-TU-05 ghi 7×16A + 10A + 6A + 2 DP (khác danh mục chốt 8×16A + 2×16A DP)', proposal: 'Tâm Phúc cập nhật layout & nhãn lộ mặt cánh theo Bảng 1', owner: 'Tâm Phúc', status: 'open' },
    { id: 'iss-2', index: 2, title: 'Sơ đồ nguyên lý CAD cũ ghi CT 3x300A, MCB rack 25A, 7 lộ rack', proposal: 'Áp dụng BV-TU-06 Lần 01; cập nhật file CAD hoàn công', owner: 'Kỹ thuật Toàn Cầu', status: 'confirmed' },
    { id: 'iss-3', index: 3, title: 'Chứng từ 03 CT đo lường 100/5A còn thiếu (BG ghi 1 CT)', proposal: 'Tâm Phúc bổ sung chứng từ đủ 03 CT', owner: 'Tâm Phúc', status: 'open' },
    { id: 'iss-4', index: 4, title: 'CNXX SEA-TĐPP-01/2026/BCHH sửa model "TĐ. PP" chưa ký lại', proposal: 'Ký lại CNXX & đồng bộ nhãn vỏ tủ theo HĐ', owner: 'Tâm Phúc', status: 'open' },
    { id: 'iss-5', index: 5, title: 'Biên bản test xuất xưởng ghi sai tên SP, số xuất xưởng & mục cắt sét', proposal: 'Hiệu đính theo dữ liệu tổng hợp sheet 4', owner: 'Tâm Phúc', status: 'open' },
    { id: 'iss-6', index: 6, title: 'Xác nhận dòng ngắn mạch Ik tại thanh cái tủ TĐ.PP ≤ 6kA', proposal: 'Đo/tính Ik hoặc xác nhận bảng phối hợp cascading với CVS100B', owner: 'Kỹ thuật Toàn Cầu', status: 'open' },
    { id: 'iss-7', index: 7, title: 'HĐ ghi 01 ĐH 24.000 BTU, tủ hiện bố trí 04 lộ ĐH 18.000 BTU (N+1)', proposal: 'Thống nhất số lượng & công suất điều hòa với Chủ đầu tư', owner: 'Chủ đầu tư / BCHH', status: 'open' },
    { id: 'iss-8', index: 8, title: 'Chuyển khóa gạt QF5↔QF-BP gây mất điện tức thời tải sau UPS', proposal: 'Chấp nhận theo quy trình 7.5 hoặc bổ sung liên động không gián đoạn', owner: 'Chủ đầu tư / BCHH', status: 'open' },
    { id: 'iss-9', index: 9, title: 'Chiều dài cáp tiếp địa W60, máng cáp & tiết diện cáp ắc quy giả định', proposal: 'Khảo sát đo lại thực tế tại hiện trường & đối chiếu NSX Valita 3320', owner: 'Đội thi công', status: 'open' },
  ];

  return {
    panelCode: 'TĐ. PP (PMC-TD)',
    panelDimensionsMm: '1600×700×400 + đế 100 (IP42, RAL 7035)',
    mainBreakerAmps: 100,
    upsUnitKva: 20,
    upsUnitKw: 20,
    upsCount: 2,
    upsMaxLoadPercent: 80,
    coolingUnitKw: 5.28,
    coolingActiveCount: 3,
    circuits,
    steps,
    checks,
    issues,
  };
}

/**
 * Generates an exact parametric 3D model of the BCHH Sở Chỉ Huy Server Room
 * matching drawings BV-02, BV-03, BV-04, BV-05 (PA1) or BV-06, BV-07 (PA2) to the millimeter:
 * - Room envelope: 3.350 × 5.480 m, top-right recess 1.370 × 0.500 m
 * - Raised floor +300mm (600×600mm tiles), 2 intermediate steps +150mm
 * - 7 Server Racks (5×42U, 2×27U), 2×UPS 20kVA, TĐ.PP, 3×AC (+2.8m), LiOA, Hộp kỹ thuật, Thang cáp đứng 300×50
 * - Underfloor ELV Mesh 200×100 (+0.05..+0.15m), Power 100×100 (+0.05..+0.15m), UPS branch 80×50 (+0.16m)
 * - Full TĐ.PP V4 electrical circuit schedule, 14 construction steps, 16 commissioning checks & 9 issues
 */
export function createBchhCommandServerRoomProject(variant: 'pa1' | 'pa2' = 'pa1'): KuboProject {
  const now = new Date().toISOString();
  // Local coordinates centered on room bounding box: X in [-1.675, +1.675] (width 3.35m), Y in [-2.74, +2.74] (depth 5.48m)
  // Top-right corner recess: X in [+0.305, +1.675] (1.37m), Y in [-2.74, -2.24] (0.50m)
  const xL = -1.675;
  const xN = 0.305; // -1.675 + 1.980
  const xR = 1.675;
  const yT = -2.74;
  const yN = -2.24; // -2.74 + 0.500
  const yB = 2.74;
  const ceilH = 3.1;

  const walls = [
    { id: 'bchh-w-top-l', start: { x: xL, y: yT }, end: { x: xN, y: yT }, thickness: 0.15, height: ceilH, phase: 'existing' as const, materialId: 'mat-paint-white', captureSource: 'manual' as const },
    { id: 'bchh-w-notch-v', start: { x: xN, y: yT }, end: { x: xN, y: yN }, thickness: 0.15, height: ceilH, phase: 'existing' as const, materialId: 'mat-paint-white', captureSource: 'manual' as const },
    { id: 'bchh-w-top-r', start: { x: xN, y: yN }, end: { x: xR, y: yN }, thickness: 0.15, height: ceilH, phase: 'existing' as const, materialId: 'mat-paint-white', captureSource: 'manual' as const },
    { id: 'bchh-w-right', start: { x: xR, y: yN }, end: { x: xR, y: yB }, thickness: 0.15, height: ceilH, phase: 'existing' as const, materialId: 'mat-paint-white', captureSource: 'manual' as const },
    { id: 'bchh-w-bottom', start: { x: xR, y: yB }, end: { x: xL, y: yB }, thickness: 0.15, height: ceilH, phase: 'existing' as const, materialId: 'mat-paint-white', captureSource: 'manual' as const },
    { id: 'bchh-w-left', start: { x: xL, y: yB }, end: { x: xL, y: yT }, thickness: 0.15, height: ceilH, phase: 'existing' as const, materialId: 'mat-paint-white', captureSource: 'manual' as const },
  ];

  // Bottom door 700mm at 1080mm from right corner (1080 + 350 = 1430mm from xR); right window ~1.6m centered
  const openings = [
    { id: 'bchh-op-door', wallId: 'bchh-w-bottom', type: 'door' as const, variant: 'single' as const, offsetFromStart: 1.43, width: 0.7, height: 2.2, sillHeight: 0, label: 'Cửa phòng máy (chặn 110°)' },
    { id: 'bchh-op-win', wallId: 'bchh-w-right', type: 'window' as const, variant: 'fixed' as const, offsetFromStart: 2.55, width: 1.55, height: 1.4, sillHeight: 1.0, label: 'Cửa sổ hiện hữu' },
  ];

  const rooms = [
    {
      id: 'bchh-room-server',
      name: variant === 'pa1' ? 'Phòng Máy Chủ (PA1)' : 'Phòng Máy Chủ (PA2)',
      polygon: [
        { x: xL, y: yT },
        { x: xN, y: yT },
        { x: xN, y: yN },
        { x: xR, y: yN },
        { x: xR, y: yB },
        { x: xL, y: yB },
      ],
      floorMaterialId: 'mat-floor-tile',
      raisedFloorHeight: 0,
      raisedFloorTileSize: 0.6,
      ceilingType: 'grid_600' as const,
      ceilingHeight: 2.95,
      autoDetected: false,
    },
  ];

  // Exact BV-03 Raised Floor (+300mm, 600x600mm tiles) excluding the 1780x750mm bottom-right entry door & TĐ.PP landing!
  const entryX = xR - 1.78; // -0.105m (1570mm from left wall)
  const entryY = yB - 0.75; // +1.990m (750mm from bottom wall)
  const raisedFloors = [
    {
      id: 'bchh-rf-main',
      name: 'Sàn nâng kỹ thuật +300mm (Chừa khu cửa & TĐ.PP)',
      polygon: [
        { x: xL, y: yT },
        { x: xN, y: yT },
        { x: xN, y: yN },
        { x: xR, y: yN },
        { x: xR, y: entryY },
        { x: entryX, y: entryY },
        { x: entryX, y: yB },
        { x: xL, y: yB },
      ],
      height: 0.3,
      tileSize: 0.6,
      color: '#DBEAFE',
      unitPricePerM2: 1450000,
      translucentDeck: true,
      phase: 'new' as const,
      note: 'Tấm 600×600mm cos +300mm (BV-03), khoang dưới 265mm đi máng ELV & Điện; chừa hố cửa ra vào & tủ TĐ.PP cos ±0.000',
    },
  ];

  // Rack row X center: rear aisle 980mm from left wall -> xL + 0.98 + 0.50 = -0.195; front aisle to xR = 1.37m!
  const rackX = -0.195;
  const rackRot = -Math.PI / 2; // Front (+Y) faces East (+X toward ACs!)

  const racksPA1 = [
    { id: 'r1', name: 'R1 · 42U', presetId: 'server_rack_42u' as const, y: -1.94, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r2', name: 'R2 · 42U', presetId: 'server_rack_42u' as const, y: -1.34, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r3', name: 'R3 · 42U', presetId: 'server_rack_42u' as const, y: -0.74, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r4', name: 'R4 · 42U', presetId: 'server_rack_42u' as const, y: -0.14, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r5', name: 'R5 · 42U', presetId: 'server_rack_42u' as const, y: 0.46, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r6', name: 'R6 · 27U', presetId: 'server_rack_27u' as const, y: 1.06, h: 1.38, color: '#F59E0B', price: 9800000 },
    { id: 'r7', name: 'R7 · 27U', presetId: 'server_rack_27u' as const, y: 1.66, h: 1.38, color: '#F59E0B', price: 9800000 },
  ];

  const racksPA2 = [
    { id: 'r1', name: 'R1 · 27U (Góc LiOA)', presetId: 'server_rack_27u' as const, x: 1.30, y: -1.59, rot: 0, h: 1.38, color: '#F59E0B', price: 9800000 },
    { id: 'r2', name: 'R2 · 42U', presetId: 'server_rack_42u' as const, x: rackX, y: -1.94, rot: rackRot, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r3', name: 'R3 · 42U', presetId: 'server_rack_42u' as const, x: rackX, y: -1.34, rot: rackRot, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r4', name: 'R4 · 42U', presetId: 'server_rack_42u' as const, x: rackX, y: -0.74, rot: rackRot, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r5', name: 'R5 · 42U', presetId: 'server_rack_42u' as const, x: rackX, y: -0.14, rot: rackRot, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r6', name: 'R6 · 42U', presetId: 'server_rack_42u' as const, x: rackX, y: 0.46, rot: rackRot, h: 2.05, color: '#3B82F6', price: 14500000 },
    { id: 'r7', name: 'R7 · 27U', presetId: 'server_rack_27u' as const, x: rackX, y: 1.06, rot: rackRot, h: 1.38, color: '#F59E0B', price: 9800000 },
  ];

  const rackItems =
    variant === 'pa1'
      ? racksPA1.map((r) => ({
          id: `bchh-${r.id}`,
          presetId: r.presetId,
          name: r.name,
          category: 'mep_server' as const,
          position: { x: rackX, y: r.y },
          elevationOffset: 0.3,
          width: 0.6,
          depth: 1.0,
          height: r.h,
          rotation: rackRot,
          color: r.color,
          unitPrice: r.price,
          phase: 'existing' as const,
        }))
      : racksPA2.map((r) => ({
          id: `bchh-${r.id}`,
          presetId: r.presetId,
          name: r.name,
          category: 'mep_server' as const,
          position: { x: r.x, y: r.y },
          elevationOffset: 0.3,
          width: 0.6,
          depth: 1.0,
          height: r.h,
          rotation: r.rot,
          color: r.color,
          unitPrice: r.price,
          phase: 'new' as const,
        }));

  const furniture = [
    ...rackItems,
    // 2x UPS 20kVA along left wall with 250mm gap (BV-02 / BV-04)
    { id: 'bchh-ups1', presetId: 'ups_cabinet' as const, name: 'UPS-1 (20kVA)', category: 'mep_server' as const, position: { x: xL + 0.22, y: 2.05 }, elevationOffset: 0.3, width: 0.3, depth: 0.7, height: 1.45, rotation: 0, color: '#A855F7', unitPrice: 38000000, phase: 'new' as const },
    { id: 'bchh-ups2', presetId: 'ups_cabinet' as const, name: 'UPS-2 (20kVA)', category: 'mep_server' as const, position: { x: xL + 0.22, y: 1.1 }, elevationOffset: 0.3, width: 0.3, depth: 0.7, height: 1.45, rotation: 0, color: '#A855F7', unitPrice: 38000000, phase: 'new' as const },
    // Tủ điện phân phối tổng TĐ.PP at bottom-right corner on floor slab ±0.000
    { id: 'bchh-tdpp', presetId: 'electrical_panel' as const, name: 'Tủ điện TĐ.PP (PMC-TD)', category: 'mep_server' as const, position: { x: xR - 0.28, y: yB - 0.42 }, elevationOffset: 0, width: 0.45, depth: 0.7, height: 1.7, rotation: Math.PI / 2, color: '#F43F5E', unitPrice: 34932100, phase: 'new' as const },
    // 3x AC units along right wall at cos +2.800 (2.5m above +300mm raised floor)
    { id: 'bchh-dh1', presetId: 'ac_server' as const, name: 'ĐH1 (18.000 BTU)', category: 'mep_server' as const, position: { x: xR - 0.2, y: 1.78 }, elevationOffset: 2.5, width: 0.26, depth: 0.95, height: 0.32, rotation: 0, color: '#0EA5E9', unitPrice: 24000000, phase: 'existing' as const },
    { id: 'bchh-dh2', presetId: 'ac_server' as const, name: 'ĐH2 (18.000 BTU)', category: 'mep_server' as const, position: { x: xR - 0.2, y: 0.2 }, elevationOffset: 2.5, width: 0.26, depth: 0.95, height: 0.32, rotation: 0, color: '#0EA5E9', unitPrice: 24000000, phase: 'existing' as const },
    { id: 'bchh-dh3', presetId: 'ac_server' as const, name: 'ĐH3 (18.000 BTU)', category: 'mep_server' as const, position: { x: xR - 0.2, y: -1.45 }, elevationOffset: 2.5, width: 0.26, depth: 0.95, height: 0.32, rotation: 0, color: '#0EA5E9', unitPrice: 24000000, phase: 'existing' as const },
    // LiOA stabilizer (PA1 only; removed in PA2)
    ...(variant === 'pa1'
      ? [{ id: 'bchh-lioa', presetId: 'lioa_stabilizer' as const, name: 'Ổn áp LiOA', category: 'mep_server' as const, position: { x: xR - 0.22, y: -2.02 }, elevationOffset: 0.3, width: 0.25, depth: 0.42, height: 0.65, rotation: 0, color: '#E11D48', unitPrice: 9500000, phase: 'existing' as const }]
      : []),
    // 2 intermediate steps +150mm at entry zone (880x300 & 300x700)
    { id: 'bchh-step1', presetId: 'raised_floor_step' as const, name: 'Bậc +150 (880×300)', category: 'mep_server' as const, position: { x: 0.72, y: 1.92 }, elevationOffset: 0, width: 0.88, depth: 0.3, height: 0.15, rotation: 0, color: '#D97706', unitPrice: 1650000, phase: 'new' as const },
    { id: 'bchh-step2', presetId: 'raised_floor_step' as const, name: 'Bậc +150 (300×700)', category: 'mep_server' as const, position: { x: -0.35, y: 2.34 }, elevationOffset: 0, width: 0.3, depth: 0.7, height: 0.15, rotation: 0, color: '#D97706', unitPrice: 1650000, phase: 'new' as const },
    // Vertical cable ladder 300x50 at bottom wall entering from corridor (BV-02 / BV-04)
    { id: 'bchh-ladder', presetId: 'vertical_cable_ladder' as const, name: 'Thang cáp đứng 300×50', category: 'mep_server' as const, position: { x: -1.12, y: yB - 0.12 }, elevationOffset: 0, width: 0.3, depth: 0.08, height: 2.95, rotation: 0, color: '#10B981', unitPrice: 1850000, phase: 'new' as const },
  ];

  // Technical Shaft / Hộp kỹ thuật moved to entry wall
  const structures = [
    {
      id: 'bchh-shaft-1',
      type: 'shaft' as const,
      shape: 'rect' as const,
      name: 'Hộp kỹ thuật',
      position: { x: -0.78, y: yB - 0.14 },
      width: 0.36,
      depth: 0.16,
      height: ceilH,
      elevationOffset: 0,
      rotation: 0,
      phase: 'new' as const,
      note: 'Chuyển từ cột trong phòng ra tường cửa (BV-02)',
    },
  ];

  // Underfloor Cable Trays (+50..+150mm under +300mm raised floor) + UPS Branch 80x50 crossing at +160mm!
  const elvX = -1.08;
  const pwrX = 0.52; // 1600mm separation between main ELV and Power trays per BV-03!
  const cableTrays = [
    {
      id: 'bchh-tray-elv-main',
      type: 'elv_mesh' as const,
      name: 'Máng lưới ELV 200×100 (Âm sàn)',
      points:
        variant === 'pa1'
          ? [
              { x: elvX, y: yB - 0.15 },
              { x: elvX, y: -1.94 },
              { x: -0.68, y: -1.94 },
            ]
          : [
              { x: elvX, y: yB - 0.15 },
              { x: elvX, y: -1.94 },
              { x: 1.3, y: -1.94 },
            ],
      width: 0.2,
      height: 0.1,
      elevation: 0.05,
      color: '#10B981',
      unitPricePerMeter: 285000,
      drops: rackItems.map((r, i) => ({
        id: `drop-elv-${i}`,
        position: { x: r.position.x - 0.42, y: r.position.y - 0.14 },
        targetElevation: 0.32,
        label: `ELV → ${r.name}`,
      })),
      phase: 'new' as const,
      note: 'Cao độ +50..+150mm dưới lối sau tủ, cách máng điện 1600mm (BV-03/BV-04)',
    },
    {
      id: 'bchh-tray-pwr-main',
      type: 'power_trunk' as const,
      name: 'Máng điện 100×100 (Âm sàn)',
      points: [
        { x: xR - 0.35, y: yB - 0.42 },
        { x: xR - 0.35, y: 1.72 },
        { x: pwrX, y: 1.72 },
        { x: pwrX, y: -1.82 },
      ],
      width: 0.1,
      height: 0.1,
      elevation: 0.05,
      color: '#EF4444',
      unitPricePerMeter: 215000,
      drops: rackItems.map((r, i) => ({
        id: `drop-pwr-${i}`,
        position: { x: r.position.x - 0.42, y: r.position.y + 0.14 },
        targetElevation: 0.32,
        label: `Nguồn → ${r.name}`,
      })),
      phase: 'new' as const,
      note: 'Từ hông TĐ.PP đi dưới lối trước tủ (cao độ +50..+150mm)',
    },
    {
      id: 'bchh-tray-ups-cross',
      type: 'ups_branch_duct' as const,
      name: 'Nhánh UPS 80×50 (Vượt máng ELV)',
      points: [
        { x: pwrX, y: 1.58 },
        { x: xL + 0.35, y: 1.58 },
      ],
      width: 0.08,
      height: 0.05,
      elevation: 0.16, // +160..+210mm crossing cleanly ABOVE ELV tray per BV-04!
      color: '#EC4899',
      unitPricePerMeter: 175000,
      drops: [],
      phase: 'new' as const,
      note: 'Vượt vuông góc trên máng ELV ở cao độ +160..+210mm, vào khe giữa UPS1–UPS2 (250mm)',
    },
  ];

  const pins = [
    {
      id: 'bchh-pin-fire',
      position: { x: -1.12, y: yB - 0.12, z: 2.75 },
      category: 'defect' as const,
      severity: 'warning' as const,
      title: 'Bịt chống cháy lỗ xuyên tường thang cáp 300×50',
      description: 'Khoan rút lõi từ hành lang vào phòng máy, bịt kín bằng vật liệu chống cháy theo BV-04 & B14.',
      createdAt: now,
    },
    {
      id: 'bchh-pin-leak',
      position: { x: xR - 0.25, y: 1.55, z: 0.12 },
      category: 'mep_plumbing' as const,
      severity: 'warning' as const,
      title: 'Máng hứng nước ngưng ĐH1 & dây cảm biến rò nước',
      description: 'Lắp máng hứng nước ngưng phía dưới ĐH1 bảo vệ tủ TĐ.PP; rải dây cảm biến rò nước dọc tường điều hòa dưới sàn nâng.',
      createdAt: now,
    },
    {
      id: 'bchh-pin-ground',
      position: { x: -1.12, y: yB - 0.35, z: 0.1 },
      category: 'mep_electric' as const,
      severity: 'info' as const,
      title: 'Thanh tiếp địa chung dưới sàn nâng (≤ 4 Ω)',
      description: 'Đặt cạnh chân thang cáp; nối chân sàn, máng cáp, khung thép tủ và vỏ UPS bằng dây Cu/PVC 1x16.',
      createdAt: now,
    },
  ];

  return {
    schemaVersion: '1.0.0',
    id: `proj-bchh-sch-${variant}-${Date.now()}`,
    name:
      variant === 'pa1'
        ? 'Phòng Máy Chủ Sở Chỉ Huy — BCHH (PA1)'
        : 'Phòng Máy Chủ Sở Chỉ Huy — BCHH (PA2)',
    address: 'Sở Chỉ Huy Cơ quan Binh chủng Hóa học, Hà Nội',
    clientName: 'Binh chủng Hóa học — Gói thầu MS-01 (Toàn Cầu)',
    displayUnit: 'mm',
    currency: 'VND',
    createdAt: now,
    updatedAt: now,
    materials: DEFAULT_MATERIALS.map((m) => ({ ...m })),
    floors: [
      {
        id: 'bchh-floor-1',
        name: 'Tầng 1 — Phòng Máy Chủ (Cos ±0.000 / Sàn nâng +300)',
        elevation: 0,
        defaultCeilingHeight: ceilH,
        walls,
        openings,
        rooms,
        pins,
        furniture,
        structures,
        cableTrays,
        raisedFloors,
        underlay: null,
      },
    ],
    electrical: createBchhElectricalSystem(),
  };
}
