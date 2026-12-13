import type {
  OpeningElement,
  OpeningType,
  Point2D,
  RoomSpace,
  WallElement,
} from '../schema/kuboSchema';
import {
  detectClosedRooms,
  distance2D,
  projectPointOntoWall,
  roundToMm,
  wallLength,
} from '../geometry/geometryEngine';

export type RawScanSource = 'ios_roomplan' | 'android_arcore' | 'web_camera_ar' | 'imported_json';

export interface RawScannedWall {
  id?: string;
  start: Point2D;
  end: Point2D;
  height?: number;
  thickness?: number;
}

export interface RawScannedOpening {
  id?: string;
  type: OpeningType;
  center: Point2D;
  width: number;
  height: number;
  sillHeight?: number;
  label?: string;
}

export interface RawRoomScanPayload {
  source: RawScanSource;
  label?: string;
  capturedAt: string;
  defaultCeilingHeight: number;
  walls: RawScannedWall[];
  openings?: RawScannedOpening[];
  /** Optional ordered floor corners from ARCore / Web Camera tap-to-measure */
  polygonCorners?: Point2D[];
}

export interface NormalizeScanOptions {
  /** Align overall room orientation to global X/Y axes (default: true) */
  alignToAxes: boolean;
  /** Snap individual walls within +/- tolerance degrees to 90deg orthogonal (default: true) */
  orthogonalizeWalls: boolean;
  /** Angular tolerance in degrees for snapping a wall to 0/90 deg (default: 10) */
  angleToleranceDeg: number;
  /** Merge nearby endpoints within this distance in meters to close LiDAR gaps (default: 0.25) */
  cornerMergeToleranceM: number;
  /** Override ceiling height (meters) */
  ceilingHeightOverride?: number;
  /** Default wall thickness (meters, default: 0.15) */
  defaultThickness?: number;
}

export interface ScanNormalizationStats {
  rawWallCount: number;
  outputWallCount: number;
  outputOpeningCount: number;
  detectedRoomCount: number;
  dominantRotationDeg: number;
  rectifiedWallCount: number;
  avgAngleCorrectionDeg: number;
  closedCornerClusters: number;
}

export interface NormalizedScanResult {
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  /** Centered raw walls (before orthogonal cleanup) for Before-vs-After UI preview */
  rawCenteredWalls: RawScannedWall[];
  stats: ScanNormalizationStats;
}

export const DEFAULT_NORMALIZE_OPTIONS: NormalizeScanOptions = {
  alignToAxes: true,
  orthogonalizeWalls: true,
  angleToleranceDeg: 10,
  cornerMergeToleranceM: 0.28,
  defaultThickness: 0.15,
};

function rotatePoint(p: Point2D, rad: number): Point2D {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  };
}

function normalizeAngleRad(rad: number): number {
  let a = rad % Math.PI;
  if (a < 0) a += Math.PI;
  return a;
}

/**
 * Computes dominant orthogonal room axis (mod 90 deg) weighted by wall length
 * using 4th-harmonic circular mean: atan2(sum(L * sin(4θ)), sum(L * cos(4θ))) / 4.
 */
function findDominantOrientationRad(walls: RawScannedWall[]): number {
  let sx = 0;
  let sy = 0;
  for (const w of walls) {
    const len = distance2D(w.start, w.end);
    if (len < 0.2) continue;
    const theta = Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x);
    sx += len * Math.cos(4 * theta);
    sy += len * Math.sin(4 * theta);
  }
  if (Math.hypot(sx, sy) < 1e-6) return 0;
  return Math.atan2(sy, sx) / 4;
}

/**
 * Converts noisy raw camera/LiDAR/ARCore room scan into clean, orthogonal,
 * watertight Kubo BIM-lite walls, openings, and auto-detected rooms.
 */
export function normalizeRoomScan(
  payload: RawRoomScanPayload,
  partialOpts?: Partial<NormalizeScanOptions>
): NormalizedScanResult {
  const opts: NormalizeScanOptions = { ...DEFAULT_NORMALIZE_OPTIONS, ...partialOpts };
  const ceilingHeight = opts.ceilingHeightOverride ?? payload.defaultCeilingHeight ?? 2.8;
  const defaultThickness = opts.defaultThickness ?? 0.15;

  // Step 1: Collect raw walls (either directly from RoomPlan or built from ARCore corner polygon)
  let workingWalls: RawScannedWall[] = payload.walls.map((w) => ({
    ...w,
    start: { ...w.start },
    end: { ...w.end },
  }));

  if (workingWalls.length === 0 && payload.polygonCorners && payload.polygonCorners.length >= 3) {
    const pts = payload.polygonCorners;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (distance2D(a, b) >= 0.2) {
        workingWalls.push({
          id: `ar-w-${i + 1}`,
          start: { ...a },
          end: { ...b },
          height: ceilingHeight,
          thickness: defaultThickness,
        });
      }
    }
  }

  let workingOpenings: RawScannedOpening[] = (payload.openings ?? []).map((o) => ({
    ...o,
    center: { ...o.center },
  }));

  if (workingWalls.length === 0) {
    return {
      walls: [],
      openings: [],
      rooms: [],
      rawCenteredWalls: [],
      stats: {
        rawWallCount: 0,
        outputWallCount: 0,
        outputOpeningCount: 0,
        detectedRoomCount: 0,
        dominantRotationDeg: 0,
        rectifiedWallCount: 0,
        avgAngleCorrectionDeg: 0,
        closedCornerClusters: 0,
      },
    };
  }

  // Step 2: Compute bounding center and shift to origin (0, 0)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of workingWalls) {
    minX = Math.min(minX, w.start.x, w.end.x);
    maxX = Math.max(maxX, w.start.x, w.end.x);
    minY = Math.min(minY, w.start.y, w.end.y);
    maxY = Math.max(maxY, w.start.y, w.end.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  workingWalls = workingWalls.map((w) => ({
    ...w,
    start: { x: w.start.x - cx, y: w.start.y - cy },
    end: { x: w.end.x - cx, y: w.end.y - cy },
  }));
  workingOpenings = workingOpenings.map((o) => ({
    ...o,
    center: { x: o.center.x - cx, y: o.center.y - cy },
  }));

  // Snapshot centered raw walls for Before/After comparison
  const rawCenteredWalls: RawScannedWall[] = workingWalls.map((w) => ({
    ...w,
    start: { x: roundToMm(w.start.x), y: roundToMm(w.start.y) },
    end: { x: roundToMm(w.end.x), y: roundToMm(w.end.y) },
  }));

  // Step 3: Dominant room rotation alignment
  const domRad = opts.alignToAxes ? findDominantOrientationRad(workingWalls) : 0;
  if (Math.abs(domRad) > 1e-4) {
    workingWalls = workingWalls.map((w) => ({
      ...w,
      start: rotatePoint(w.start, -domRad),
      end: rotatePoint(w.end, -domRad),
    }));
    workingOpenings = workingOpenings.map((o) => ({
      ...o,
      center: rotatePoint(o.center, -domRad),
    }));
  }

  // Step 4: Orthogonalize slightly tilted walls around their midpoint
  const tolRad = (opts.angleToleranceDeg * Math.PI) / 180;
  let rectifiedWallCount = 0;
  let totalCorrectionDeg = 0;

  interface RectifiedSeg {
    start: Point2D;
    end: Point2D;
    height: number;
    thickness: number;
    orientation: 'horizontal' | 'vertical' | 'angled';
  }

  const rectified: RectifiedSeg[] = workingWalls.map((w) => {
    const len = distance2D(w.start, w.end);
    const mid: Point2D = { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 };
    const rawAngle = Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x);
    const norm = normalizeAngleRad(rawAngle); // [0, PI)

    let start = { ...w.start };
    let end = { ...w.end };
    let orientation: 'horizontal' | 'vertical' | 'angled' = 'angled';

    if (opts.orthogonalizeWalls && len >= 0.15) {
      const distToHoriz = Math.min(norm, Math.PI - norm);
      const distToVert = Math.abs(norm - Math.PI / 2);

      if (distToHoriz <= tolRad) {
        orientation = 'horizontal';
        const dir = Math.cos(rawAngle) >= 0 ? 1 : -1;
        start = { x: mid.x - (dir * len) / 2, y: mid.y };
        end = { x: mid.x + (dir * len) / 2, y: mid.y };
        rectifiedWallCount++;
        totalCorrectionDeg += (distToHoriz * 180) / Math.PI;
      } else if (distToVert <= tolRad) {
        orientation = 'vertical';
        const dir = Math.sin(rawAngle) >= 0 ? 1 : -1;
        start = { x: mid.x, y: mid.y - (dir * len) / 2 };
        end = { x: mid.x, y: mid.y + (dir * len) / 2 };
        rectifiedWallCount++;
        totalCorrectionDeg += (distToVert * 180) / Math.PI;
      }
    }

    return {
      start,
      end,
      height: opts.ceilingHeightOverride ?? w.height ?? ceilingHeight,
      thickness: w.thickness ?? defaultThickness,
      orientation,
    };
  });

  // Step 5: Merge nearby wall endpoints into watertight corners (preserving orthogonal H/V intersections!)
  interface EndpointRef {
    segIndex: number;
    endKey: 'start' | 'end';
  }
  const allRefs: EndpointRef[] = [];
  for (let i = 0; i < rectified.length; i++) {
    allRefs.push({ segIndex: i, endKey: 'start' });
    allRefs.push({ segIndex: i, endKey: 'end' });
  }

  const visited = new Set<number>();
  let closedCornerClusters = 0;
  const mergeTol = Math.max(0.05, opts.cornerMergeToleranceM);

  for (let i = 0; i < allRefs.length; i++) {
    if (visited.has(i)) continue;
    const cluster: number[] = [i];
    visited.add(i);

    // BFS to gather all mutually close endpoints
    let head = 0;
    while (head < cluster.length) {
      const currIdx = cluster[head++];
      const currRef = allRefs[currIdx];
      const currPt = rectified[currRef.segIndex][currRef.endKey];
      for (let j = 0; j < allRefs.length; j++) {
        if (visited.has(j)) continue;
        const candRef = allRefs[j];
        const candPt = rectified[candRef.segIndex][candRef.endKey];
        if (distance2D(currPt, candPt) <= mergeTol) {
          visited.add(j);
          cluster.push(j);
        }
      }
    }

    if (cluster.length >= 2) {
      closedCornerClusters++;
      // If cluster joins a Horizontal and a Vertical wall, compute their exact orthogonal intersection (x from V, y from H)!
      let hYSum = 0;
      let hCount = 0;
      let vXSum = 0;
      let vCount = 0;
      let allX = 0;
      let allY = 0;

      for (const idx of cluster) {
        const ref = allRefs[idx];
        const seg = rectified[ref.segIndex];
        const pt = seg[ref.endKey];
        allX += pt.x;
        allY += pt.y;
        if (seg.orientation === 'horizontal') {
          hYSum += pt.y;
          hCount++;
        } else if (seg.orientation === 'vertical') {
          vXSum += pt.x;
          vCount++;
        }
      }

      const targetX = roundToMm(vCount > 0 ? vXSum / vCount : allX / cluster.length);
      const targetY = roundToMm(hCount > 0 ? hYSum / hCount : allY / cluster.length);

      for (const idx of cluster) {
        const ref = allRefs[idx];
        rectified[ref.segIndex][ref.endKey] = { x: targetX, y: targetY };
      }
    } else {
      const ref = allRefs[cluster[0]];
      const pt = rectified[ref.segIndex][ref.endKey];
      rectified[ref.segIndex][ref.endKey] = { x: roundToMm(pt.x), y: roundToMm(pt.y) };
    }
  }

  // Step 6: Snap T-junction loose endpoints onto nearby passing walls
  for (let i = 0; i < rectified.length; i++) {
    const seg = rectified[i];
    for (const endKey of ['start', 'end'] as const) {
      const pt = seg[endKey];
      for (let j = 0; j < rectified.length; j++) {
        if (i === j) continue;
        const host = rectified[j];
        const proj = projectPointOntoWall(pt, {
          id: '',
          start: host.start,
          end: host.end,
          thickness: host.thickness,
          height: host.height,
          phase: 'existing',
          materialId: 'mat-paint-white',
          captureSource: 'lidar_ar',
        });
        if (proj && proj.distance > 0.005 && proj.distance <= mergeTol && proj.t > 0.04 && proj.t < 0.96) {
          seg[endKey] = { x: roundToMm(proj.projected.x), y: roundToMm(proj.projected.y) };
          break;
        }
      }
    }
  }

  // Build final Kubo WallElements
  const ts = Date.now();
  const walls: WallElement[] = rectified
    .filter((s) => distance2D(s.start, s.end) >= 0.2)
    .map((s, idx) => ({
      id: `w-scan-${ts}-${idx + 1}`,
      start: { x: roundToMm(s.start.x), y: roundToMm(s.start.y) },
      end: { x: roundToMm(s.end.x), y: roundToMm(s.end.y) },
      thickness: roundToMm(s.thickness),
      height: roundToMm(s.height),
      phase: 'existing',
      materialId: 'mat-paint-white',
      captureSource: 'lidar_ar',
    }));

  // Step 7: Re-project scanned Doors & Windows onto their closest rectified host walls
  const openings: OpeningElement[] = [];
  let doorIdx = 1;
  let winIdx = 1;
  for (const rawOp of workingOpenings) {
    let bestWall: WallElement | null = null;
    let bestOffset = 0;
    let bestDist = 0.75; // max 75cm search tolerance from raw center to rectified wall

    for (const w of walls) {
      const proj = projectPointOntoWall(rawOp.center, w);
      if (proj && proj.distance < bestDist) {
        bestDist = proj.distance;
        bestWall = w;
        bestOffset = proj.offsetFromStart;
      }
    }

    if (bestWall) {
      const len = wallLength(bestWall);
      const safeWidth = Math.min(rawOp.width, Math.max(0.4, len - 0.16));
      const clampedOffset = roundToMm(
        Math.max(safeWidth / 2 + 0.08, Math.min(len - safeWidth / 2 - 0.08, bestOffset))
      );
      const isDoor = rawOp.type === 'door';
      openings.push({
        id: `op-scan-${ts}-${openings.length + 1}`,
        wallId: bestWall.id,
        type: rawOp.type,
        offsetFromStart: clampedOffset,
        width: roundToMm(safeWidth),
        height: roundToMm(Math.min(rawOp.height, bestWall.height - 0.1)),
        sillHeight: roundToMm(isDoor ? 0 : rawOp.sillHeight ?? 0.9),
        label: rawOp.label ?? (isDoor ? `Cửa đi D${doorIdx++}` : `Cửa sổ W${winIdx++}`),
      });
    }
  }

  // Step 8: Automatically detect closed rooms from normalized watertight walls
  const rooms = detectClosedRooms(walls, []);

  return {
    walls,
    openings,
    rooms,
    rawCenteredWalls,
    stats: {
      rawWallCount: workingWalls.length,
      outputWallCount: walls.length,
      outputOpeningCount: openings.length,
      detectedRoomCount: rooms.length,
      dominantRotationDeg: Math.round(((domRad * 180) / Math.PI) * 10) / 10,
      rectifiedWallCount,
      avgAngleCorrectionDeg:
        rectifiedWallCount > 0 ? Math.round((totalCorrectionDeg / rectifiedWallCount) * 10) / 10 : 0,
      closedCornerClusters,
    },
  };
}

/**
 * Parses either a Kubo RawRoomScanPayload JSON OR a direct Apple RoomPlan CapturedRoom JSON
 * (extracting wall endpoints from Apple's 4x4 column-major transform matrices + dimensions).
 */
export function parseUploadedScanJson(rawText: string): { ok: true; payload: RawRoomScanPayload } | { ok: false; error: string } {
  const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const parsePoint2D = (raw: unknown): Point2D | null => {
    if (!raw || typeof raw !== 'object') return null;
    const p = raw as Record<string, unknown>;
    const x = Number(p.x);
    const y = Number(p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  };
  const safeCeiling = (raw: unknown, fallback = 2.8): number => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1.2 || n > 12) return fallback;
    return n;
  };

  try {
    const obj = JSON.parse(rawText) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, error: 'File JSON không hợp lệ.' };
    }

    // Format 1: Already a Kubo RawRoomScanPayload or Apple RoomPlan CapturedRoom
    if (Array.isArray(obj.walls) || Array.isArray(obj.polygonCorners)) {
      const wallsArr = Array.isArray(obj.walls)
        ? obj.walls.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        : [];
      // Detect Apple RoomPlan CapturedRoom surface schema (has transform[] + dimensions[])
      const isAppleRoomPlan =
        wallsArr.length > 0 &&
        Array.isArray(wallsArr[0].transform) &&
        Array.isArray(wallsArr[0].dimensions);

      if (isAppleRoomPlan) {
        const parsedWalls: RawScannedWall[] = [];
        let minFloorY = Number.POSITIVE_INFINITY;

        for (let idx = 0; idx < wallsArr.length; idx++) {
          const w = wallsArr[idx];
          const t = Array.isArray(w.transform) ? (w.transform as unknown[]).map(Number) : [];
          const dim = Array.isArray(w.dimensions) ? (w.dimensions as unknown[]).map(Number) : [];
          if (t.length < 15 || dim.length < 2) continue;
          const cx = t[12];
          const cy = t[13];
          const cz = t[14];
          const rawAx = t[0];
          const rawAz = t[2];
          const axisLen = Math.hypot(rawAx, rawAz);
          const ax = axisLen > 1e-6 ? rawAx / axisLen : 1;
          const az = axisLen > 1e-6 ? rawAz / axisLen : 0;
          const len = dim[0];
          const height = dim[1];
          const thickness = Number.isFinite(dim[2]) ? Math.max(0.11, dim[2]) : 0.15;
          if (!isFiniteNum(cx) || !isFiniteNum(cz) || !isFiniteNum(len) || len <= 0.05) continue;
          const safeH = safeCeiling(height, 2.8);
          if (isFiniteNum(cy)) {
            minFloorY = Math.min(minFloorY, cy - safeH / 2);
          }
          const halfLen = len / 2;
          parsedWalls.push({
            id: String(w.identifier ?? `apple-w-${idx + 1}`),
            start: { x: cx - ax * halfLen, y: cz - az * halfLen },
            end: { x: cx + ax * halfLen, y: cz + az * halfLen },
            height: safeH,
            thickness,
          });
        }

        if (parsedWalls.length === 0) {
          return { ok: false, error: 'Không có đoạn tường hợp lệ trong file Apple RoomPlan.' };
        }

        const floorY = Number.isFinite(minFloorY) ? minFloorY : 0;
        const parsedOpenings: RawScannedOpening[] = [];
        const extractSurfaces = (list: unknown, type: OpeningType) => {
          if (!Array.isArray(list)) return;
          for (const rawItem of list) {
            if (!rawItem || typeof rawItem !== 'object') continue;
            const item = rawItem as Record<string, unknown>;
            const t = Array.isArray(item.transform) ? (item.transform as unknown[]).map(Number) : [];
            const dim = Array.isArray(item.dimensions) ? (item.dimensions as unknown[]).map(Number) : [];
            if (t.length < 15 || dim.length < 2) continue;
            const cx = t[12];
            const cy = t[13];
            const cz = t[14];
            if (!isFiniteNum(cx) || !isFiniteNum(cz)) continue;
            const width = isFiniteNum(dim[0]) && dim[0] > 0.1 ? dim[0] : type === 'door' ? 0.9 : 1.4;
            const height = isFiniteNum(dim[1]) && dim[1] > 0.1 ? dim[1] : type === 'door' ? 2.1 : 1.4;
            const computedSill =
              type === 'door'
                ? 0
                : isFiniteNum(cy)
                  ? Math.max(0.2, Math.min(2.2, cy - height / 2 - floorY))
                  : 0.9;
            parsedOpenings.push({
              type,
              center: { x: cx, y: cz },
              width,
              height,
              sillHeight: computedSill,
            });
          }
        };
        extractSurfaces(obj.doors, 'door');
        extractSurfaces(obj.windows, 'window');

        return {
          ok: true,
          payload: {
            source: 'ios_roomplan',
            label: 'Apple RoomPlan CapturedRoom',
            capturedAt: new Date().toISOString(),
            defaultCeilingHeight: parsedWalls[0]?.height ?? 2.8,
            walls: parsedWalls,
            openings: parsedOpenings,
          },
        };
      }

      const defaultCeilingHeight = safeCeiling(obj.defaultCeilingHeight, 2.8);

      const validWalls: RawScannedWall[] = [];
      for (let i = 0; i < wallsArr.length; i++) {
        const w = wallsArr[i];
        const start = parsePoint2D(w.start);
        const end = parsePoint2D(w.end);
        if (!start || !end) continue;
        const rawH = w.height !== undefined ? Number(w.height) : undefined;
        const rawT = w.thickness !== undefined ? Number(w.thickness) : undefined;
        validWalls.push({
          id: typeof w.id === 'string' && w.id.trim() ? w.id : `scan-w-${i + 1}`,
          start,
          end,
          height: rawH !== undefined && Number.isFinite(rawH) && rawH > 0.5 ? rawH : defaultCeilingHeight,
          thickness: rawT !== undefined && Number.isFinite(rawT) && rawT > 0.04 ? rawT : undefined,
        });
      }

      const validCorners: Point2D[] | undefined = Array.isArray(obj.polygonCorners)
        ? obj.polygonCorners
            .map(parsePoint2D)
            .filter((pt): pt is Point2D => pt !== null)
        : undefined;

      if (validWalls.length === 0 && (!validCorners || validCorners.length < 3)) {
        return {
          ok: false,
          error: 'Dữ liệu quét không chứa tọa độ tường (start/end) hoặc đa giác góc (polygonCorners) hợp lệ.',
        };
      }

      const validOpenings: RawScannedOpening[] = [];
      if (Array.isArray(obj.openings)) {
        for (const rawOp of obj.openings) {
          if (!rawOp || typeof rawOp !== 'object') continue;
          const op = rawOp as Record<string, unknown>;
          const center = parsePoint2D(op.center);
          if (!center) continue;
          const type: OpeningType =
            op.type === 'door' || op.type === 'window' || op.type === 'arch' ? op.type : 'window';
          const width = Number(op.width);
          const height = Number(op.height);
          const sillRaw = op.sillHeight !== undefined ? Number(op.sillHeight) : undefined;
          validOpenings.push({
            id: typeof op.id === 'string' ? op.id : undefined,
            type,
            center,
            width: Number.isFinite(width) && width > 0.1 ? width : type === 'door' ? 0.9 : 1.4,
            height: Number.isFinite(height) && height > 0.1 ? height : type === 'door' ? 2.15 : 1.4,
            sillHeight: sillRaw !== undefined && Number.isFinite(sillRaw) ? Math.max(0, sillRaw) : undefined,
          });
        }
      }

      return {
        ok: true,
        payload: {
          source: (obj.source as RawScanSource) ?? 'imported_json',
          label: String(obj.label ?? 'Dữ liệu quét nhập từ JSON'),
          capturedAt: String(obj.capturedAt ?? new Date().toISOString()),
          defaultCeilingHeight,
          walls: validWalls,
          openings: validOpenings,
          polygonCorners: validCorners && validCorners.length >= 3 ? validCorners : undefined,
        },
      };
    }

    return {
      ok: false,
      error: 'Không tìm thấy danh sách tường (walls) hoặc tọa độ góc (polygonCorners) trong file JSON.',
    };
  } catch {
    return { ok: false, error: 'Lỗi cú pháp JSON khi đọc file quét.' };
  }
}

