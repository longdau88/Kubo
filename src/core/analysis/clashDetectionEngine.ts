import type {
  CableTrayElement,
  FloorLevel,
  Point3D,
} from '../schema/kuboSchema';
import { getCableTrayPath3D } from '../mep/cableTrayCatalog';
import { roundToMm, wallAngle, wallLength } from '../geometry/geometryEngine';

export type ClashSeverity = 'critical' | 'warning';
export type ClashCategory =
  | 'tray_vs_structure'
  | 'tray_vs_opening'
  | 'tray_vs_furniture'
  | 'tray_vs_ceiling'
  | 'furniture_vs_structure';

export interface ClashItem {
  id: string;
  category: ClashCategory;
  severity: ClashSeverity;
  floorIndex: number;
  floorName: string;
  primaryId: string;
  primaryType: 'cable_tray' | 'furniture';
  primaryName: string;
  secondaryId: string;
  secondaryType: 'structure' | 'opening' | 'furniture' | 'room';
  secondaryName: string;
  /** 3D clash center in building coordinates (x, y plan meters, z height above floor slab) */
  position3D: Point3D;
  /** Overlap penetration depth in mm */
  penetrationMm: number;
  description: string;
  suggestion: string;
  /** Optional one-click fix: new safe elevation (meters) for cable_tray */
  recommendedElevationM?: number;
}

export interface ClashDetectionReport {
  clashes: ClashItem[];
  criticalCount: number;
  warningCount: number;
  scannedTrays: number;
  scannedStructures: number;
  scannedFurniture: number;
}

interface Box3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function boxesOverlap(a: Box3, b: Box3, tolerance = 0.005): {
  overlaps: boolean;
  center: Point3D;
  penetrationMm: number;
} {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  if (ox <= tolerance || oy <= tolerance || oz <= tolerance) {
    return { overlaps: false, center: { x: 0, y: 0, z: 0 }, penetrationMm: 0 };
  }
  const cx = (Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) / 2;
  const cy = (Math.max(a.minY, b.minY) + Math.min(a.maxY, b.maxY)) / 2;
  const cz = (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) / 2;
  return {
    overlaps: true,
    center: { x: roundToMm(cx), y: roundToMm(cy), z: roundToMm(cz) },
    penetrationMm: Math.round(Math.min(ox, oy, oz) * 1000),
  };
}

function rotatedRectAabb(
  cx: number,
  cy: number,
  w: number,
  d: number,
  rot: number,
  minZ: number,
  maxZ: number
): Box3 {
  const cos = Math.abs(Math.cos(rot));
  const sin = Math.abs(Math.sin(rot));
  const halfW = (w * cos + d * sin) / 2;
  const halfD = (w * sin + d * cos) / 2;
  return {
    minX: cx - halfW,
    maxX: cx + halfW,
    minY: cy - halfD,
    maxY: cy + halfD,
    minZ,
    maxZ,
  };
}

function buildCableTraySegmentBoxes(tray: CableTrayElement): Box3[] {
  const pts = getCableTrayPath3D(tray);
  const halfW = Math.max(0.03, tray.width / 2);
  const halfH = Math.max(0.025, tray.height / 2);
  const boxes: Box3[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    boxes.push({
      minX: Math.min(a.x, b.x) - halfW,
      maxX: Math.max(a.x, b.x) + halfW,
      minY: Math.min(a.y, b.y) - halfW,
      maxY: Math.max(a.y, b.y) + halfW,
      minZ: Math.min(a.z, b.z) - halfH,
      maxZ: Math.max(a.z, b.z) + halfH,
    });
  }
  return boxes;
}

export function detectFloorClashes(
  floor: FloorLevel,
  floorIndex: number
): ClashDetectionReport {
  const clashes: ClashItem[] = [];
  const trays = (floor.cableTrays ?? []).filter((t) => t.phase !== 'demolish');
  const structures = (floor.structures ?? []).filter((s) => s.phase !== 'demolish');
  const furniture = (floor.furniture ?? []).filter((f) => f.phase !== 'demolish');
  const wallsById = new Map(floor.walls.map((w) => [w.id, w]));

  // Precompute structure boxes
  const structBoxes = structures.map((s) => ({
    el: s,
    box: rotatedRectAabb(
      s.position.x,
      s.position.y,
      s.width,
      s.depth,
      s.rotation,
      s.elevationOffset,
      s.elevationOffset + s.height
    ),
  }));

  // Precompute furniture boxes
  const furnBoxes = furniture.map((f) => {
    const baseZ = f.elevationOffset ?? 0;
    return {
      el: f,
      box: rotatedRectAabb(
        f.position.x,
        f.position.y,
        f.width,
        f.depth,
        f.rotation,
        baseZ,
        baseZ + f.height
      ),
    };
  });

  // Precompute opening boxes (door / window headroom)
  const openingBoxes = floor.openings
    .map((op) => {
      const wall = wallsById.get(op.wallId);
      if (!wall || wall.phase === 'demolish') return null;
      const len = wallLength(wall);
      if (len < 0.05) return null;
      const t = op.offsetFromStart / len;
      const cx = wall.start.x + (wall.end.x - wall.start.x) * t;
      const cy = wall.start.y + (wall.end.y - wall.start.y) * t;
      const angle = wallAngle(wall);
      return {
        el: op,
        box: rotatedRectAabb(
          cx,
          cy,
          op.width,
          wall.thickness + 0.16,
          angle,
          op.sillHeight,
          op.sillHeight + op.height
        ),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  // 1. Cable Tray vs Structure / Opening / Furniture / Ceiling
  for (const tray of trays) {
    const segBoxes = buildCableTraySegmentBoxes(tray);

    // 1a. Tray vs Structure (Column / Beam / Shaft)
    for (const sb of structBoxes) {
      for (const tBox of segBoxes) {
        const hit = boxesOverlap(tBox, sb.box);
        if (hit.overlaps) {
          const isBeam = sb.el.type === 'beam';
          const recommendedElevationM = isBeam
            ? roundToMm(Math.max(0.2, sb.box.minZ - tray.height / 2 - 0.1))
            : undefined;
          clashes.push({
            id: `clash-${tray.id}-${sb.el.id}`,
            category: 'tray_vs_structure',
            severity: 'critical',
            floorIndex,
            floorName: floor.name,
            primaryId: tray.id,
            primaryType: 'cable_tray',
            primaryName: tray.name,
            secondaryId: sb.el.id,
            secondaryType: 'structure',
            secondaryName: sb.el.name,
            position3D: hit.center,
            penetrationMm: hit.penetrationMm,
            description: `Máng cáp "${tray.name}" (cao độ ${tray.elevation.toFixed(2)}m) đâm xuyên kết cấu "${sb.el.name}" (${hit.penetrationMm} mm).`,
            suggestion: recommendedElevationM
              ? `Hạ cao độ máng cáp xuống ${recommendedElevationM.toFixed(2)}m để đi dưới đáy dầm (dư 100mm).`
              : `Điều chỉnh tuyến máng cáp vòng tránh ${sb.el.name}.`,
            recommendedElevationM,
          });
          break;
        }
      }
    }

    // 1b. Tray vs Opening (Door / Window clearance)
    for (const ob of openingBoxes) {
      for (const tBox of segBoxes) {
        const hit = boxesOverlap(tBox, ob.box);
        if (hit.overlaps) {
          const safeElev = roundToMm(ob.box.maxZ + tray.height / 2 + 0.12);
          clashes.push({
            id: `clash-${tray.id}-${ob.el.id}`,
            category: 'tray_vs_opening',
            severity: 'critical',
            floorIndex,
            floorName: floor.name,
            primaryId: tray.id,
            primaryType: 'cable_tray',
            primaryName: tray.name,
            secondaryId: ob.el.id,
            secondaryType: 'opening',
            secondaryName: ob.el.label || (ob.el.type === 'door' ? 'Cửa đi' : 'Cửa sổ'),
            position3D: hit.center,
            penetrationMm: hit.penetrationMm,
            description: `Máng cáp "${tray.name}" cắt ngang ô thông thủy cửa (${ob.box.maxZ.toFixed(2)}m).`,
            suggestion: `Nâng cao độ máng cáp lên ${safeElev.toFixed(2)}m để vượt trên lanh-tô cửa.`,
            recommendedElevationM: safeElev,
          });
          break;
        }
      }
    }

    // 1c. Tray vs Tall Equipment / Furniture (Racks, UPS, AC)
    for (const fb of furnBoxes) {
      for (const tBox of segBoxes) {
        const hit = boxesOverlap(tBox, fb.box, 0.02);
        if (hit.overlaps) {
          const safeElev = roundToMm(fb.box.maxZ + tray.height / 2 + 0.15);
          clashes.push({
            id: `clash-${tray.id}-${fb.el.id}`,
            category: 'tray_vs_furniture',
            severity: 'warning',
            floorIndex,
            floorName: floor.name,
            primaryId: tray.id,
            primaryType: 'cable_tray',
            primaryName: tray.name,
            secondaryId: fb.el.id,
            secondaryType: 'furniture',
            secondaryName: fb.el.name,
            position3D: hit.center,
            penetrationMm: hit.penetrationMm,
            description: `Máng cáp "${tray.name}" chồng lấn thân thiết bị "${fb.el.name}" (${hit.penetrationMm} mm).`,
            suggestion: `Nâng máng cáp lên ${safeElev.toFixed(2)}m (cách nóc thiết bị 150mm) rồi dùng nhánh thả đứng.`,
            recommendedElevationM: safeElev,
          });
          break;
        }
      }
    }

    // 1d. Tray exceeding ceiling height
    const maxAllowedZ = floor.defaultCeilingHeight - 0.05;
    if (tray.elevation + tray.height / 2 > maxAllowedZ) {
      const pts = getCableTrayPath3D(tray);
      const mid = pts[Math.floor(pts.length / 2)] ?? { x: 0, y: 0, z: tray.elevation };
      const safeElev = roundToMm(Math.max(0.3, floor.defaultCeilingHeight - tray.height / 2 - 0.2));
      const penMm = Math.round((tray.elevation + tray.height / 2 - maxAllowedZ) * 1000);
      clashes.push({
        id: `clash-${tray.id}-ceiling`,
        category: 'tray_vs_ceiling',
        severity: 'warning',
        floorIndex,
        floorName: floor.name,
        primaryId: tray.id,
        primaryType: 'cable_tray',
        primaryName: tray.name,
        secondaryId: floor.id,
        secondaryType: 'room',
        secondaryName: `Trần ${floor.name} (${floor.defaultCeilingHeight.toFixed(2)}m)`,
        position3D: { x: roundToMm(mid.x), y: roundToMm(mid.y), z: roundToMm(tray.elevation) },
        penetrationMm: penMm,
        description: `Máng cáp "${tray.name}" cao hơn trần tầng (${tray.elevation.toFixed(2)}m > ${floor.defaultCeilingHeight.toFixed(2)}m).`,
        suggestion: `Hạ cao độ máng cáp xuống ${safeElev.toFixed(2)}m.`,
        recommendedElevationM: safeElev,
      });
    }
  }

  // 2. Furniture / Equipment vs Structure
  for (const fb of furnBoxes) {
    for (const sb of structBoxes) {
      const hit = boxesOverlap(fb.box, sb.box, 0.03);
      if (hit.overlaps) {
        clashes.push({
          id: `clash-${fb.el.id}-${sb.el.id}`,
          category: 'furniture_vs_structure',
          severity: 'warning',
          floorIndex,
          floorName: floor.name,
          primaryId: fb.el.id,
          primaryType: 'furniture',
          primaryName: fb.el.name,
          secondaryId: sb.el.id,
          secondaryType: 'structure',
          secondaryName: sb.el.name,
          position3D: hit.center,
          penetrationMm: hit.penetrationMm,
          description: `Thiết bị "${fb.el.name}" va chạm kết cấu "${sb.el.name}" (${hit.penetrationMm} mm).`,
          suggestion: `Dịch chuyển "${fb.el.name}" ra khỏi vị trí ${sb.el.name}.`,
        });
      }
    }
  }

  return {
    clashes,
    criticalCount: clashes.filter((c) => c.severity === 'critical').length,
    warningCount: clashes.filter((c) => c.severity === 'warning').length,
    scannedTrays: trays.length,
    scannedStructures: structures.length,
    scannedFurniture: furniture.length,
  };
}

export function detectProjectClashes(floors: FloorLevel[]): ClashDetectionReport {
  const reports = floors.map((f, idx) => detectFloorClashes(f, idx));
  const clashes = reports.flatMap((r) => r.clashes);
  return {
    clashes,
    criticalCount: clashes.filter((c) => c.severity === 'critical').length,
    warningCount: clashes.filter((c) => c.severity === 'warning').length,
    scannedTrays: reports.reduce((s, r) => s + r.scannedTrays, 0),
    scannedStructures: reports.reduce((s, r) => s + r.scannedStructures, 0),
    scannedFurniture: reports.reduce((s, r) => s + r.scannedFurniture, 0),
  };
}
