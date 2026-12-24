import type {
  CableTrayElement,
  CableTrayType,
  CableTrayTypeDefinition,
  Point3D,
} from '../schema/kuboSchema';
import { distance2D } from '../geometry/geometryEngine';

export type CableTrayPreset = CableTrayTypeDefinition;

const STANDARD_ELV_MESH_GROUPS = [
  {
    minHeightMm: 30,
    maxHeightMm: 35,
    widthsMm: [50, 100, 150, 200, 300],
    description:
      'Đi trên trần giả chật hẹp, dưới sàn nâng, tuyến nhánh ra thiết bị đầu cuối ít cáp (dưới 15–20 sợi Cat6).',
  },
  {
    minHeightMm: 50,
    maxHeightMm: 55,
    widthsMm: [50, 100, 150, 200, 250, 300, 400, 450, 500, 600],
    description:
      'Tuyến trục hành lang tòa nhà, nhà xưởng, hệ thống camera tập trung và cáp mạng trục tầng.',
  },
  {
    minHeightMm: 100,
    maxHeightMm: 105,
    widthsMm: [100, 150, 200, 250, 300, 400, 500, 600],
    description:
      'Trục chính hội tụ về phòng server/MDF, Data Center hoặc tuyến bó cáp ELV mật độ cao.',
  },
] as const;

const STANDARD_ELV_MESH_PRESETS: CableTrayPreset[] = STANDARD_ELV_MESH_GROUPS.flatMap(
  (group) =>
    group.widthsMm.map((widthMm) => {
      const heightRangeMm = `${group.minHeightMm}–${group.maxHeightMm}`;
      return {
        type: `elv_mesh_${widthMm}x${group.minHeightMm}_${group.maxHeightMm}`,
        name: `Máng lưới ELV ${widthMm}×${heightRangeMm}`,
        shortName: 'ELV lưới',
        specLabel: `${widthMm}×${heightRangeMm}`,
        width: widthMm / 1000,
        height: (group.minHeightMm + group.maxHeightMm) / 2000,
        heightRangeMm,
        defaultElevation: 2.38,
        defaultColor: '#10B981',
        defaultUnitPrice: 0,
        isMesh: true,
        description: group.description,
      };
    })
);

export const CABLE_TRAY_PRESETS: CableTrayPreset[] = [
  {
    type: 'elv_mesh',
    name: 'Máng lưới ELV 200×100',
    shortName: 'Máng ELV',
    specLabel: '200×100',
    width: 0.2,
    height: 0.1,
    defaultElevation: 2.38,
    defaultColor: '#10B981',
    defaultUnitPrice: 285000,
    isMesh: true,
    description: 'Máng lưới inox/mạ kẽm đi cáp mạng, quang ELV trên nóc tủ Rack',
  },
  {
    type: 'power_trunk',
    name: 'Máng điện 100×100',
    shortName: 'Máng điện',
    specLabel: '100×100',
    width: 0.1,
    height: 0.1,
    defaultElevation: 2.25,
    defaultColor: '#EF4444',
    defaultUnitPrice: 215000,
    isMesh: false,
    description: 'Máng tôn sơn tĩnh điện có nắp đi cáp nguồn tủ điện & UPS',
  },
  {
    type: 'heavy_tray',
    name: 'Máng cáp trục 300×100',
    shortName: 'Máng 300×100',
    specLabel: '300×100',
    width: 0.3,
    height: 0.1,
    defaultElevation: 2.45,
    defaultColor: '#3B82F6',
    defaultUnitPrice: 360000,
    isMesh: false,
    description: 'Máng cáp trục chính dung lượng lớn phòng Server / Data Center',
  },
  {
    type: 'underfloor_duct',
    name: 'Máng dưới sàn nâng 150×60',
    shortName: 'Dưới sàn',
    specLabel: '150×60',
    width: 0.15,
    height: 0.06,
    defaultElevation: 0.05,
    defaultColor: '#F59E0B',
    defaultUnitPrice: 240000,
    isMesh: false,
    description: 'Máng cáp nguồn / ELV chạy ngầm dưới gầm sàn nâng kỹ thuật (+50..+110mm)',
  },
  {
    type: 'ups_branch_duct',
    name: 'Nhánh cáp UPS 80×50 (Vượt máng)',
    shortName: 'Nhánh UPS',
    specLabel: '80×50',
    width: 0.08,
    height: 0.05,
    defaultElevation: 0.16,
    defaultColor: '#EC4899',
    defaultUnitPrice: 175000,
    isMesh: false,
    description: 'Nhánh cáp nguồn UPS 80×50 vượt vuông góc trên máng ELV (cao độ +160..+210mm dưới sàn nâng +300)',
  },
  {
    type: 'signal_tray_50x50',
    name: 'Máng tín hiệu 50×50',
    shortName: 'Tín hiệu',
    specLabel: '50×50',
    width: 0.05,
    height: 0.05,
    thicknessRangeMm: '0,8–1,2',
    defaultElevation: 2.4,
    defaultColor: '#06B6D4',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Cáp tín hiệu, mạng LAN (Cat5e/Cat6), camera giám sát ít dây',
  },
  {
    type: 'signal_tray_100x50',
    name: 'Máng tín hiệu 100×50',
    shortName: 'Tín hiệu',
    specLabel: '100×50',
    width: 0.1,
    height: 0.05,
    thicknessRangeMm: '0,8–1,2',
    defaultElevation: 2.4,
    defaultColor: '#06B6D4',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Cáp tín hiệu, mạng LAN (Cat5e/Cat6), camera giám sát ít dây',
  },
  {
    type: 'branch_tray_150x75',
    name: 'Máng nhánh 150×75',
    shortName: 'Máng nhánh',
    specLabel: '150×75',
    width: 0.15,
    height: 0.075,
    thicknessRangeMm: '1,0–1,5',
    defaultElevation: 2.4,
    defaultColor: '#8B5CF6',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Tuyến nhánh văn phòng, tầng hầm, trục cáp điện nhẹ tập trung',
  },
  {
    type: 'branch_tray_200x100',
    name: 'Máng nhánh 200×100',
    shortName: 'Máng nhánh',
    specLabel: '200×100',
    width: 0.2,
    height: 0.1,
    thicknessRangeMm: '1,0–1,5',
    defaultElevation: 2.4,
    defaultColor: '#8B5CF6',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Tuyến nhánh văn phòng, tầng hầm, trục cáp điện nhẹ tập trung',
  },
  {
    type: 'main_tray_300x100',
    name: 'Máng trục chính 300×100',
    shortName: 'Trục chính',
    specLabel: '300×100',
    width: 0.3,
    height: 0.1,
    thicknessRangeMm: '1,2–1,5',
    defaultElevation: 2.4,
    defaultColor: '#F97316',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Tuyến trục chính nhà xưởng, phòng máy, cáp động lực cỡ vừa',
  },
  {
    type: 'main_tray_400x100',
    name: 'Máng trục chính 400×100',
    shortName: 'Trục chính',
    specLabel: '400×100',
    width: 0.4,
    height: 0.1,
    thicknessRangeMm: '1,2–1,5',
    defaultElevation: 2.4,
    defaultColor: '#F97316',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Tuyến trục chính nhà xưởng, phòng máy, cáp động lực cỡ vừa',
  },
  {
    type: 'heavy_tray_500x100',
    name: 'Máng tải lớn 500×100',
    shortName: 'Tải lớn',
    specLabel: '500×100',
    width: 0.5,
    height: 0.1,
    thicknessRangeMm: '1,5–2,0',
    defaultElevation: 2.4,
    defaultColor: '#DC2626',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Trục cáp chính tải trọng lớn, nhà máy công nghiệp, trạm biến áp',
  },
  {
    type: 'heavy_tray_600x150',
    name: 'Máng tải lớn 600×150',
    shortName: 'Tải lớn',
    specLabel: '600×150',
    width: 0.6,
    height: 0.15,
    thicknessRangeMm: '1,5–2,0',
    defaultElevation: 2.4,
    defaultColor: '#DC2626',
    defaultUnitPrice: 0,
    isMesh: false,
    description: 'Trục cáp chính tải trọng lớn, nhà máy công nghiệp, trạm biến áp',
  },
  ...STANDARD_ELV_MESH_PRESETS,
];

export function getCableTrayCatalog(customTypes: CableTrayTypeDefinition[] = []): CableTrayPreset[] {
  const presets = new Map<CableTrayType, CableTrayPreset>(
    CABLE_TRAY_PRESETS.map((preset) => [preset.type, preset])
  );
  for (const preset of customTypes) presets.set(preset.type, preset);
  return [...presets.values()];
}

export function getCableTrayPreset(
  type: CableTrayType,
  customTypes: CableTrayTypeDefinition[] = []
): CableTrayPreset {
  return (
    getCableTrayCatalog(customTypes).find((preset) => preset.type === type) ??
    CABLE_TRAY_PRESETS[0]
  );
}

type CableTrayPathSource = Pick<CableTrayElement, 'points'> &
  Partial<Pick<CableTrayElement, 'points3D' | 'elevation'>>;

export const CABLE_TRAY_SECTION_LENGTH_METERS = 3;

export interface CableTrayStraightJointPlacement {
  point: Point3D;
  tangent: Point3D;
}

export function getCableTrayPath3D(tray: CableTrayPathSource): Point3D[] {
  if (tray.points3D && tray.points3D.length >= 2) {
    return tray.points3D;
  }
  return tray.points.map((point) => ({ ...point, z: tray.elevation ?? 0 }));
}

export function getCableTrayStraightJoints(
  tray: CableTrayPathSource
): CableTrayStraightJointPlacement[] {
  const path = getCableTrayPath3D(tray);
  const joints: CableTrayStraightJointPlacement[] = [];
  let runLength = 0;
  let nextJointDistance = CABLE_TRAY_SECTION_LENGTH_METERS;
  let previousTangent: Point3D | null = null;

  for (let i = 1; i < path.length; i++) {
    const start = path[i - 1];
    const end = path[i];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dz = end.z - start.z;
    const segmentLength = Math.hypot(dx, dy, dz);
    if (segmentLength < 1e-6) continue;

    const tangent = {
      x: dx / segmentLength,
      y: dy / segmentLength,
      z: dz / segmentLength,
    };
    if (
      previousTangent &&
      previousTangent.x * tangent.x +
        previousTangent.y * tangent.y +
        previousTangent.z * tangent.z <
        0.9999
    ) {
      runLength = 0;
      nextJointDistance = CABLE_TRAY_SECTION_LENGTH_METERS;
    }

    const segmentStartDistance = runLength;
    const segmentEndDistance = segmentStartDistance + segmentLength;
    while (nextJointDistance < segmentEndDistance - 1e-6) {
      const t = (nextJointDistance - segmentStartDistance) / segmentLength;
      joints.push({
        point: {
          x: start.x + dx * t,
          y: start.y + dy * t,
          z: start.z + dz * t,
        },
        tangent,
      });
      nextJointDistance += CABLE_TRAY_SECTION_LENGTH_METERS;
    }

    runLength = segmentEndDistance;
    previousTangent = tangent;
  }

  return joints;
}

export function cableTrayStraightJointCount(tray: CableTrayPathSource): number {
  return getCableTrayStraightJoints(tray).length;
}

export function getCableTrayPlanRotationDegrees(points: Point3D[], fallbackDegrees = 0): number {
  if (points.length < 2) return 0;
  const origin = points[0];
  const next = points
    .slice(1)
    .find((point) => Math.hypot(point.x - origin.x, point.y - origin.y) > 1e-6);
  if (!next) return ((fallbackDegrees % 360) + 360) % 360;
  return ((Math.atan2(next.y - origin.y, next.x - origin.x) * 180) / Math.PI + 360) % 360;
}

export function rotateCableTrayPlan(
  points: Point3D[],
  targetDegrees: number,
  currentDegrees = getCableTrayPlanRotationDegrees(points)
): Point3D[] {
  if (points.length < 2 || !Number.isFinite(targetDegrees)) {
    return points.map((point) => ({ ...point }));
  }

  const normalizedTarget = ((targetDegrees % 360) + 360) % 360;
  const delta = ((normalizedTarget - currentDegrees) * Math.PI) / 180;
  const center = points.reduce(
    (sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }),
    { x: 0, y: 0 }
  );
  const cos = Math.cos(delta);
  const sin = Math.sin(delta);
  return points.map((point) => ({
    ...point,
    x: Math.round((center.x + (point.x - center.x) * cos - (point.y - center.y) * sin) * 1000) / 1000,
    y: Math.round((center.y + (point.x - center.x) * sin + (point.y - center.y) * cos) * 1000) / 1000,
  }));
}

export function rotateCableTrayDrops<T extends { position: { x: number; y: number } }>(
  drops: T[] | undefined,
  points: Point3D[],
  targetDegrees: number,
  currentDegrees = getCableTrayPlanRotationDegrees(points)
): T[] {
  if (!drops || drops.length === 0) return [];
  if (points.length < 2 || !Number.isFinite(targetDegrees)) {
    return drops.map((drop) => ({ ...drop, position: { ...drop.position } }));
  }
  const normalizedTarget = ((targetDegrees % 360) + 360) % 360;
  const delta = ((normalizedTarget - currentDegrees) * Math.PI) / 180;
  const center = points.reduce(
    (sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }),
    { x: 0, y: 0 }
  );
  const cos = Math.cos(delta);
  const sin = Math.sin(delta);
  return drops.map((drop) => ({
    ...drop,
    position: {
      x:
        Math.round(
          (center.x + (drop.position.x - center.x) * cos - (drop.position.y - center.y) * sin) * 1000
        ) / 1000,
      y:
        Math.round(
          (center.y + (drop.position.x - center.x) * sin + (drop.position.y - center.y) * cos) * 1000
        ) / 1000,
    },
  }));
}

export function cableTrayLengthMeters(tray: CableTrayPathSource): number {
  if (tray.points3D && tray.points3D.length >= 2) {
    let total = 0;
    for (let i = 0; i < tray.points3D.length - 1; i++) {
      const a = tray.points3D[i];
      const b = tray.points3D[i + 1];
      total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    return Math.round(total * 100) / 100;
  }
  if (!tray.points || tray.points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < tray.points.length - 1; i++) {
    total += distance2D(tray.points[i], tray.points[i + 1]);
  }
  return Math.round(total * 100) / 100;
}

export function cableTrayFittingCount(tray: Pick<CableTrayElement, 'points' | 'drops'>): number {
  const bends = Math.max(0, (tray.points?.length ?? 0) - 2);
  const drops = tray.drops?.length ?? 0;
  return bends + drops;
}
