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
  try {
    const obj = JSON.parse(rawText) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') {
      return { ok: false, error: 'File JSON không hợp lệ.' };
    }

    // Format 1: Already a Kubo RawRoomScanPayload
    if (Array.isArray(obj.walls) || Array.isArray(obj.polygonCorners)) {
      const wallsArr = (obj.walls as Array<Record<string, unknown>>) ?? [];
      // Detect Apple RoomPlan CapturedRoom surface schema (has transform[] + dimensions[])
      const isAppleRoomPlan =
        wallsArr.length > 0 &&
        Array.isArray(wallsArr[0].transform) &&
        Array.isArray(wallsArr[0].dimensions);

      if (isAppleRoomPlan) {
        const parsedWalls: RawScannedWall[] = wallsArr.map((w, idx) => {
          const t = w.transform as number[];
          const dim = w.dimensions as number[];
          const cx = t[12] ?? 0;
          const cz = t[14] ?? 0;
          const ax = t[0] ?? 1;
          const az = t[2] ?? 0;
          const halfLen = (dim[0] ?? 2) / 2;
          return {
            id: String(w.identifier ?? `apple-w-${idx + 1}`),
            start: { x: cx - ax * halfLen, y: cz - az * halfLen },
            end: { x: cx + ax * halfLen, y: cz + az * halfLen },
            height: dim[1] ?? 2.8,
            thickness: Math.max(0.11, dim[2] ?? 0.15),
          };
        });

        const parsedOpenings: RawScannedOpening[] = [];
        const extractSurfaces = (list: unknown, type: OpeningType) => {
          if (!Array.isArray(list)) return;
          for (const item of list as Array<Record<string, unknown>>) {
            const t = item.transform as number[] | undefined;
            const dim = item.dimensions as number[] | undefined;
            if (!t || !dim) continue;
            parsedOpenings.push({
              type,
              center: { x: t[12] ?? 0, y: t[14] ?? 0 },
              width: dim[0] ?? (type === 'door' ? 0.9 : 1.4),
              height: dim[1] ?? (type === 'door' ? 2.1 : 1.4),
              sillHeight: type === 'door' ? 0 : 0.9,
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

      return {
        ok: true,
        payload: {
          source: (obj.source as RawScanSource) ?? 'imported_json',
          label: String(obj.label ?? 'Dữ liệu quét nhập từ JSON'),
          capturedAt: String(obj.capturedAt ?? new Date().toISOString()),
          defaultCeilingHeight: Number(obj.defaultCeilingHeight ?? 2.8),
          walls: (obj.walls as RawScannedWall[]) ?? [],
          openings: (obj.openings as RawScannedOpening[]) ?? [],
          polygonCorners: (obj.polygonCorners as Point2D[]) ?? undefined,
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

/**
 * Built-in realistic noisy scan samples (with authentic LiDAR tilt & small corner gaps)
 * so users can test RoomScanNormalizer and immediately edit the resulting 3D model on Web.
 */
export const SAMPLE_RAW_SCANS: Array<{ id: string; title: string; subtitle: string; payload: RawRoomScanPayload }> = [
  {
    id: 'scan-l-room-lidar',
    title: 'Phòng khách + Bếp chữ L (Quét LiDAR thô)',
    subtitle: 'Dữ liệu nghiêng 4.2°, hở góc 12–16 cm + 1 cửa đi & 2 cửa sổ',
    payload: {
      source: 'ios_roomplan',
      label: 'Phòng khách + Bếp chữ L (LiDAR)',
      capturedAt: new Date().toISOString(),
      defaultCeilingHeight: 2.85,
      // Raw L-shaped room rotated ~4 deg with realistic hand-held LiDAR jitter & corner gaps
      walls: [
        { start: { x: -3.28, y: -2.62 }, end: { x: 3.12, y: -2.14 }, height: 2.85, thickness: 0.18 },
        { start: { x: 3.21, y: -2.02 }, end: { x: 2.94, y: 1.04 }, height: 2.85, thickness: 0.18 },
        { start: { x: 2.83, y: 1.13 }, end: { x: 0.35, y: 0.94 }, height: 2.85, thickness: 0.15 },
        { start: { x: 0.26, y: 1.04 }, end: { x: 0.1, y: 3.02 }, height: 2.85, thickness: 0.15 },
        { start: { x: 0.01, y: 3.11 }, end: { x: -3.65, y: 2.82 }, height: 2.85, thickness: 0.18 },
        { start: { x: -3.72, y: 2.71 }, end: { x: -3.35, y: -2.5 }, height: 2.85, thickness: 0.18 },
      ],
      openings: [
        { type: 'window', center: { x: -0.2, y: -2.38 }, width: 2.2, height: 1.5, sillHeight: 0.85, label: 'Cửa sổ chính W1' },
        { type: 'window', center: { x: 3.08, y: -0.5 }, width: 1.4, height: 1.4, sillHeight: 0.9, label: 'Cửa sổ phụ W2' },
        { type: 'door', center: { x: -1.8, y: 2.95 }, width: 0.95, height: 2.2, sillHeight: 0, label: 'Cửa vào D1' },
      ],
    },
  },
  {
    id: 'scan-studio-arcore',
    title: 'Văn phòng Studio 2 khu (Quét ARCore chấm góc)',
    subtitle: 'Mặt bằng 7.2 × 4.6 m + vách ngăn phòng họp, lệch góc ±2.8°',
    payload: {
      source: 'android_arcore',
      label: 'Văn phòng Studio (ARCore)',
      capturedAt: new Date().toISOString(),
      defaultCeilingHeight: 3.0,
      walls: [
        { start: { x: -3.55, y: -2.35 }, end: { x: 3.62, y: -2.18 }, height: 3.0, thickness: 0.15 },
        { start: { x: 3.68, y: -2.1 }, end: { x: 3.52, y: 2.42 }, height: 3.0, thickness: 0.15 },
        { start: { x: 3.45, y: 2.48 }, end: { x: -3.72, y: 2.29 }, height: 3.0, thickness: 0.15 },
        { start: { x: -3.78, y: 2.21 }, end: { x: -3.61, y: -2.28 }, height: 3.0, thickness: 0.15 },
        // Interior meeting room partition (T-junction)
        { start: { x: 0.42, y: -2.18 }, end: { x: 0.34, y: 2.34 }, height: 3.0, thickness: 0.11 },
      ],
      openings: [
        { type: 'door', center: { x: -1.6, y: 2.35 }, width: 1.1, height: 2.2, sillHeight: 0, label: 'Cửa sảnh D1' },
        { type: 'door', center: { x: 0.38, y: 0.6 }, width: 0.9, height: 2.15, sillHeight: 0, label: 'Cửa phòng họp D2' },
        { type: 'window', center: { x: 2.0, y: -2.2 }, width: 2.0, height: 1.6, sillHeight: 0.85, label: 'Vách kính W1' },
      ],
    },
  },
  {
    id: 'scan-bedroom-quick',
    title: 'Phòng ngủ Master đơn giản (Quét nhanh 25s)',
    subtitle: '4 góc ARCore thô (~4.4 × 3.8 m) cần tự khép kín & dựng sàn',
    payload: {
      source: 'web_camera_ar',
      label: 'Phòng ngủ Master (Quét nhanh)',
      capturedAt: new Date().toISOString(),
      defaultCeilingHeight: 2.75,
      walls: [],
      polygonCorners: [
        { x: -2.18, y: -1.94 },
        { x: 2.24, y: -1.82 },
        { x: 2.14, y: 1.96 },
        { x: -2.28, y: 1.85 },
      ],
      openings: [
        { type: 'door', center: { x: -1.2, y: 1.9 }, width: 0.85, height: 2.1, sillHeight: 0, label: 'Cửa phòng ngủ' },
        { type: 'window', center: { x: 0.1, y: -1.88 }, width: 1.8, height: 1.5, sillHeight: 0.85, label: 'Cửa sổ lớn' },
      ],
    },
  },
];
