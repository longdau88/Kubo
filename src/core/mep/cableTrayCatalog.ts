import type {
  CableTrayElement,
  CableTrayType,
  CableTrayTypeDefinition,
  Point3D,
} from '../schema/kuboSchema';
import { distance2D } from '../geometry/geometryEngine';

export type CableTrayPreset = CableTrayTypeDefinition;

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

export function getCableTrayPath3D(tray: CableTrayPathSource): Point3D[] {
  if (tray.points3D && tray.points3D.length >= 2) {
    return tray.points3D;
  }
  return tray.points.map((point) => ({ ...point, z: tray.elevation ?? 0 }));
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
