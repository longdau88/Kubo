import type {
  BlueprintUnderlay,
  NormalizedCropRect,
  OpeningElement,
  Point2D,
  RoomSpace,
  WallElement,
  WallPhase,
} from '../schema/kuboSchema';
import {
  detectClosedRooms,
  distance2D,
  polygonCentroid,
  projectPointOntoWall,
  roundToMm,
  wallLength,
} from '../geometry/geometryEngine';
import type { GeminiFloorplanAnalysis } from '../ai/ai3dProxyHandler';

export type ImageFloorplanStyle = 'auto' | 'filled' | 'double_line' | 'sketch';

export interface ImageFloorplanOptions {
  /** Wall linework detection strategy (default: 'auto') */
  style?: ImageFloorplanStyle;
  /** Contrast threshold 20..180 for separating wall ink from background (default: 85) */
  threshold?: number;
  /** Calibrated real-world width of the image (or crop region) in meters (default: 12.0) */
  targetWidthMeters?: number;
  /** Wall height in meters (default: 2.8) */
  wallHeight?: number;
  /** Default wall thickness in meters (default: 0.15) */
  defaultWallThickness?: number;
  /** Construction phase assigned to extracted walls (default: 'existing') */
  phase?: WallPhase;
  /** Snap nearly horizontal/vertical walls to exact 0°/90° (default: true) */
  orthogonalize?: boolean;
  /** Minimum wall segment length in meters to keep (default: 0.4) */
  minWallLengthMeters?: number;
}

export interface ImageFloorplanOverlayWall {
  /** Normalized 0..1 coordinates on the sampled image/crop */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ImageFloorplanResult {
  walls: WallElement[];
  rooms: RoomSpace[];
  overlayWalls: ImageFloorplanOverlayWall[];
  widthMeters: number;
  heightMeters: number;
  aspectRatio: number;
  /** Offset in meters so an aligned BlueprintUnderlay centered at (offsetX, offsetY) matches extracted walls pixel-for-pixel */
  underlayOffset: Point2D;
  detectedStyle: Exclude<ImageFloorplanStyle, 'auto'>;
  invertedBackground: boolean;
  stats: {
    rawSegmentCount: number;
    wallCount: number;
    roomCount: number;
  };
}

function dilate4(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (
        src[idx] ||
        (x > 0 && src[idx - 1]) ||
        (x + 1 < w && src[idx + 1]) ||
        (y > 0 && src[idx - w]) ||
        (y + 1 < h && src[idx + w])
      ) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

function dilate8(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (src[idx]) {
        out[idx] = 1;
        continue;
      }
      let hit = false;
      for (let dy = -1; dy <= 1 && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const nrow = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          if (src[nrow + nx]) {
            hit = true;
            break;
          }
        }
      }
      if (hit) out[idx] = 1;
    }
  }
  return out;
}

function erode4(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (src[idx] && src[idx - 1] && src[idx + 1] && src[idx - w] && src[idx + w]) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

function removeSmallComponents(src: Uint8Array, w: number, h: number, minPixels: number): Uint8Array {
  const total = w * h;
  const visited = new Uint8Array(total);
  const out = new Uint8Array(total);
  const queue = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (!src[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % w;
      const cy = (curr - cx) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        const nrow = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = nrow + nx;
          if (src[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    if (tail >= minPixels) {
      for (let k = 0; k < tail; k++) {
        out[queue[k]] = 1;
      }
    }
  }
  return out;
}

/**
 * Zhang-Suen parallel morphological thinning to produce a clean 1-pixel topological skeleton.
 */
function skeletonizeZhangSuen(src: Uint8Array, w: number, h: number, maxIters = 28): Uint8Array {
  const img = new Uint8Array(src);
  // Clear 1px border so 8-neighborhood checks stay strictly in-bounds
  for (let x = 0; x < w; x++) {
    img[x] = 0;
    img[(h - 1) * w + x] = 0;
  }
  for (let y = 0; y < h; y++) {
    img[y * w] = 0;
    img[y * w + (w - 1)] = 0;
  }

  const toZero: number[] = [];
  for (let iter = 0; iter < maxIters; iter++) {
    let changed = false;

    for (let step = 0; step < 2; step++) {
      toZero.length = 0;
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const idx = row + x;
          if (!img[idx]) continue;

          const p2 = img[idx - w];
          const p3 = img[idx - w + 1];
          const p4 = img[idx + 1];
          const p5 = img[idx + w + 1];
          const p6 = img[idx + w];
          const p7 = img[idx + w - 1];
          const p8 = img[idx - 1];
          const p9 = img[idx - w - 1];

          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;

          let a = 0;
          if (!p2 && p3) a++;
          if (!p3 && p4) a++;
          if (!p4 && p5) a++;
          if (!p5 && p6) a++;
          if (!p6 && p7) a++;
          if (!p7 && p8) a++;
          if (!p8 && p9) a++;
          if (!p9 && p2) a++;
          if (a !== 1) continue;

          if (step === 0) {
            if (p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0) {
              toZero.push(idx);
            }
          } else {
            if (p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) {
              toZero.push(idx);
            }
          }
        }
      }

      if (toZero.length > 0) {
        changed = true;
        for (let k = 0; k < toZero.length; k++) {
          img[toZero[k]] = 0;
        }
      }
    }

    if (!changed) break;
  }

  return img;
}

function perpDistToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function ramerDouglasPeucker(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let splitIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDistToSegment(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > epsilon && splitIdx > 0) {
    const left = ramerDouglasPeucker(pts.slice(0, splitIdx + 1), epsilon);
    const right = ramerDouglasPeucker(pts.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function simplifyClosedChain(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length < 4) return pts;
  const start = pts[0];
  let farIdx = 1;
  let maxD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - start.x, pts[i].y - start.y);
    if (d > maxD) {
      maxD = d;
      farIdx = i;
    }
  }
  if (farIdx <= 0 || farIdx >= pts.length - 1) {
    return ramerDouglasPeucker(pts, epsilon);
  }
  const half1 = ramerDouglasPeucker(pts.slice(0, farIdx + 1), epsilon);
  const half2 = ramerDouglasPeucker([...pts.slice(farIdx), start], epsilon);
  return [...half1.slice(0, -1), ...half2];
}

/**
 * Traces 1-pixel skeleton branches and closed loops into simplified polylines.
 */
function traceSkeletonPolylines(skel: Uint8Array, w: number, h: number): Array<{ points: Point2D[]; closed: boolean }> {
  const total = w * h;
  const neighborsOf = (idx: number): number[] => {
    const x = idx % w;
    const y = (idx - x) / w;
    const res: number[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      const nrow = ny * w;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const nIdx = nrow + nx;
        if (skel[nIdx]) res.push(nIdx);
      }
    }
    return res;
  };

  const degree = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (skel[i]) degree[i] = neighborsOf(i).length;
  }

  const visitedEdges = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const toPt = (idx: number): Point2D => ({ x: idx % w, y: Math.floor(idx / w) });

  const chains: Array<{ points: Point2D[]; closed: boolean }> = [];

  // 1. Trace all paths starting from endpoints (deg=1) and junctions (deg>=3)
  for (let i = 0; i < total; i++) {
    if (!skel[i] || degree[i] === 2) continue;
    const nbrs = neighborsOf(i);
    for (const next of nbrs) {
      const ek = edgeKey(i, next);
      if (visitedEdges.has(ek)) continue;

      const path: number[] = [i];
      let prev = i;
      let curr = next;
      visitedEdges.add(ek);

      let guard = 0;
      while (guard < total) {
        guard++;
        path.push(curr);
        if (degree[curr] !== 2) break;
        const cNbrs = neighborsOf(curr);
        const nxt = cNbrs.find((n) => n !== prev);
        if (nxt === undefined) break;
        const nek = edgeKey(curr, nxt);
        if (visitedEdges.has(nek)) break;
        visitedEdges.add(nek);
        prev = curr;
        curr = nxt;
      }

      if (path.length >= 4) {
        chains.push({
          points: ramerDouglasPeucker(path.map(toPt), 2.2),
          closed: path[0] === path[path.length - 1],
        });
      }
    }
  }

  // 2. Trace isolated closed loops where every pixel has degree === 2 (e.g. clean rectangle perimeter)
  for (let i = 0; i < total; i++) {
    if (!skel[i] || degree[i] !== 2) continue;
    const nbrs = neighborsOf(i);
    if (nbrs.length < 2) continue;
    const firstNext = nbrs[0];
    if (visitedEdges.has(edgeKey(i, firstNext))) continue;

    const path: number[] = [i];
    let prev = i;
    let curr = firstNext;
    visitedEdges.add(edgeKey(i, firstNext));

    let guard = 0;
    while (guard < total) {
      guard++;
      if (curr === i) break;
      path.push(curr);
      const cNbrs = neighborsOf(curr);
      const nxt = cNbrs.find((n) => n !== prev);
      if (nxt === undefined) break;
      const nek = edgeKey(curr, nxt);
      if (visitedEdges.has(nek)) {
        if (nxt === i) break;
        break;
      }
      visitedEdges.add(nek);
      prev = curr;
      curr = nxt;
    }

    if (path.length >= 8) {
      chains.push({
        points: simplifyClosedChain(path.map(toPt), 2.2),
        closed: true,
      });
    }
  }

  return chains;
}

interface MetricSeg {
  start: Point2D;
  end: Point2D;
  thickness?: number;
}

function finalizeMetricSegmentsToFloorplan(
  rawSegments: MetricSeg[],
  opts: {
    widthMeters: number;
    heightMeters: number;
    wallHeight: number;
    defaultWallThickness: number;
    phase: WallPhase;
    orthogonalize: boolean;
    minWallLengthMeters: number;
    parallelTol: number;
    gapTol: number;
    idPrefix: string;
  }
): {
  walls: WallElement[];
  rooms: RoomSpace[];
  overlayWalls: ImageFloorplanOverlayWall[];
  centerShift: Point2D;
} {
  const {
    widthMeters,
    heightMeters,
    wallHeight,
    defaultWallThickness,
    phase,
    orthogonalize,
    minWallLengthMeters,
    parallelTol,
    gapTol,
    idPrefix,
  } = opts;

  const orthoTolRad = (7.5 * Math.PI) / 180;
  const orthoSegs: MetricSeg[] = rawSegments.map((seg) => {
    if (!orthogonalize) return seg;
    const len = distance2D(seg.start, seg.end);
    const mid = { x: (seg.start.x + seg.end.x) / 2, y: (seg.start.y + seg.end.y) / 2 };
    const ang = Math.atan2(seg.end.y - seg.start.y, seg.end.x - seg.start.x);
    let norm = ang % Math.PI;
    if (norm < 0) norm += Math.PI;
    const distH = Math.min(norm, Math.PI - norm);
    const distV = Math.abs(norm - Math.PI / 2);

    if (distH <= orthoTolRad) {
      const dir = Math.cos(ang) >= 0 ? 1 : -1;
      return {
        ...seg,
        start: { x: mid.x - (dir * len) / 2, y: mid.y },
        end: { x: mid.x + (dir * len) / 2, y: mid.y },
      };
    }
    if (distV <= orthoTolRad) {
      const dir = Math.sin(ang) >= 0 ? 1 : -1;
      return {
        ...seg,
        start: { x: mid.x, y: mid.y - (dir * len) / 2 },
        end: { x: mid.x, y: mid.y + (dir * len) / 2 },
      };
    }
    return seg;
  });

  const merged = mergeCollinearAndParallelSegments(orthoSegs, parallelTol, gapTol);

  const snapTol = Math.max(0.16, Math.min(0.4, defaultWallThickness * 1.35));
  const clusters: Point2D[] = [];
  const snapCorner = (p: Point2D): Point2D => {
    for (const c of clusters) {
      if (distance2D(c, p) <= snapTol) return { ...c };
    }
    const rounded = { x: roundToMm(p.x), y: roundToMm(p.y) };
    clusters.push(rounded);
    return rounded;
  };

  let snappedSegs = merged
    .map((s) => ({
      start: snapCorner(s.start),
      end: snapCorner(s.end),
      thickness: s.thickness,
    }))
    .filter((s) => distance2D(s.start, s.end) >= minWallLengthMeters);

  const tempWalls: WallElement[] = snappedSegs.map((s, idx) => ({
    id: `tmp-${idx}`,
    start: s.start,
    end: s.end,
    thickness: s.thickness ?? defaultWallThickness,
    height: wallHeight,
    phase,
    materialId: 'mat-paint-white',
    captureSource: 'manual',
  }));

  snappedSegs = snappedSegs.map((s, idx) => {
    const snapEndToWall = (pt: Point2D): Point2D => {
      let best = pt;
      let bestDist = snapTol;
      for (let j = 0; j < tempWalls.length; j++) {
        if (j === idx) continue;
        const proj = projectPointOntoWall(pt, tempWalls[j]);
        if (proj && proj.distance > 0.005 && proj.distance < bestDist) {
          bestDist = proj.distance;
          best = { x: roundToMm(proj.projected.x), y: roundToMm(proj.projected.y) };
        }
      }
      return best;
    };
    return {
      ...s,
      start: snapEndToWall(s.start),
      end: snapEndToWall(s.end),
    };
  });

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of snappedSegs) {
    minX = Math.min(minX, s.start.x, s.end.x);
    maxX = Math.max(maxX, s.start.x, s.end.x);
    minY = Math.min(minY, s.start.y, s.end.y);
    maxY = Math.max(maxY, s.start.y, s.end.y);
  }
  const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
  const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;

  const ts = Date.now();
  const dedupe = new Set<string>();
  const walls: WallElement[] = [];
  const overlayWalls: ImageFloorplanOverlayWall[] = [];

  snappedSegs.forEach((s, idx) => {
    const start = { x: roundToMm(s.start.x - cx), y: roundToMm(s.start.y - cy) };
    const end = { x: roundToMm(s.end.x - cx), y: roundToMm(s.end.y - cy) };
    if (distance2D(start, end) < minWallLengthMeters) return;

    const k1 = `${start.x.toFixed(2)},${start.y.toFixed(2)}-${end.x.toFixed(2)},${end.y.toFixed(2)}`;
    const k2 = `${end.x.toFixed(2)},${end.y.toFixed(2)}-${start.x.toFixed(2)},${start.y.toFixed(2)}`;
    if (dedupe.has(k1) || dedupe.has(k2)) return;
    dedupe.add(k1);

    walls.push({
      id: `${idPrefix}-${ts}-${idx}`,
      start,
      end,
      thickness: s.thickness ?? defaultWallThickness,
      height: wallHeight,
      phase,
      materialId: 'mat-paint-white',
      captureSource: 'manual',
    });

    overlayWalls.push({
      x1: Math.max(0, Math.min(1, s.start.x / widthMeters + 0.5)),
      y1: Math.max(0, Math.min(1, s.start.y / heightMeters + 0.5)),
      x2: Math.max(0, Math.min(1, s.end.x / widthMeters + 0.5)),
      y2: Math.max(0, Math.min(1, s.end.y / heightMeters + 0.5)),
    });
  });

  const rooms = detectClosedRooms(walls, []);
  return {
    walls,
    rooms,
    overlayWalls,
    centerShift: { x: cx, y: cy },
  };
}

function mergeCollinearAndParallelSegments(segs: MetricSeg[], parallelTol = 0.14, gapTol = 0.22): MetricSeg[] {
  let working: MetricSeg[] = segs.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
    thickness: s.thickness,
  }));
  let mergedAny = true;
  let pass = 0;

  while (mergedAny && pass < 5) {
    mergedAny = false;
    pass++;
    const next: MetricSeg[] = [];
    const consumed = new Uint8Array(working.length);

    for (let i = 0; i < working.length; i++) {
      if (consumed[i]) continue;
      let a = working[i];
      let dx = a.end.x - a.start.x;
      let dy = a.end.y - a.start.y;
      let len = Math.hypot(dx, dy);
      if (len < 0.05) continue;

      let ux = dx / len;
      let uy = dy / len;
      let nx = -uy;
      let ny = ux;

      for (let j = i + 1; j < working.length; j++) {
        if (consumed[j]) continue;
        const b = working[j];
        const bdx = b.end.x - b.start.x;
        const bdy = b.end.y - b.start.y;
        const blen = Math.hypot(bdx, bdy);
        if (blen < 0.05) continue;

        const dot = Math.abs((bdx / blen) * ux + (bdy / blen) * uy);
        if (dot < 0.985) continue; // ~10 deg angle gate

        const aOff = a.start.x * nx + a.start.y * ny;
        const bOff1 = b.start.x * nx + b.start.y * ny;
        const bOff2 = b.end.x * nx + b.end.y * ny;
        const bOff = (bOff1 + bOff2) / 2;
        if (Math.abs(bOff - aOff) > parallelTol) continue;

        const a1 = a.start.x * ux + a.start.y * uy;
        const a2 = a.end.x * ux + a.end.y * uy;
        const aMin = Math.min(a1, a2);
        const aMax = Math.max(a1, a2);

        const b1 = b.start.x * ux + b.start.y * uy;
        const b2 = b.end.x * ux + b.end.y * uy;
        const bMin = Math.min(b1, b2);
        const bMax = Math.max(b1, b2);

        const gap = Math.max(bMin - aMax, aMin - bMax);
        if (gap <= gapTol) {
          consumed[j] = 1;
          mergedAny = true;
          const uMin = Math.min(aMin, bMin);
          const uMax = Math.max(aMax, bMax);
          const midOff = (aOff * len + bOff * blen) / (len + blen);
          a = {
            start: { x: ux * uMin + nx * midOff, y: uy * uMin + ny * midOff },
            end: { x: ux * uMax + nx * midOff, y: uy * uMax + ny * midOff },
            thickness: a.thickness ?? b.thickness,
          };
          dx = a.end.x - a.start.x;
          dy = a.end.y - a.start.y;
          len = Math.hypot(dx, dy);
          ux = dx / len;
          uy = dy / len;
          nx = -uy;
          ny = ux;
        }
      }

      next.push(a);
    }

    working = next;
  }

  return working;
}

/**
 * Pure pixel-buffer floorplan vectorizer (zero DOM dependency, safe for Vitest & Workers).
 * Detects structural wall strokes on light OR dark architectural floorplan images,
 * extracts clean skeletonized centerlines, orthogonalizes & closes corners, and detects rooms.
 */
export function extractFloorplanFromImageRGBA(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
  options: ImageFloorplanOptions = {}
): ImageFloorplanResult {
  const {
    style = 'auto',
    threshold = 85,
    targetWidthMeters = 12.0,
    wallHeight = 2.8,
    defaultWallThickness = 0.15,
    phase = 'existing',
    orthogonalize = true,
    minWallLengthMeters = 0.4,
  } = options;

  const safeW = Math.max(16, imgWidth);
  const safeH = Math.max(16, imgHeight);
  const aspectRatio = safeW / safeH;
  const widthMeters = Math.max(1, targetWidthMeters);
  const heightMeters = roundToMm(widthMeters / Math.max(0.1, aspectRatio));
  const mPerPx = widthMeters / safeW;

  const total = safeW * safeH;
  const lum = new Float32Array(total);
  const alpha = new Uint8Array(total);

  // Sample border luminance to detect white-background vs dark-background AutoCAD screenshots
  let borderLumSum = 0;
  let borderCount = 0;
  let transparentCount = 0;

  for (let y = 0; y < safeH; y++) {
    for (let x = 0; x < safeW; x++) {
      const idx = y * safeW + x;
      const o = idx * 4;
      const a = rgba[o + 3];
      alpha[idx] = a;
      const l = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
      lum[idx] = l;
      if (x === 0 || x === safeW - 1 || y === 0 || y === safeH - 1) {
        if (a < 100) transparentCount++;
        else {
          borderLumSum += l;
          borderCount++;
        }
      }
    }
  }

  const borderTotal = safeW * 2 + safeH * 2 - 4;
  const mostlyTransparent = transparentCount > borderTotal * 0.5;
  const bgLum = borderCount > 0 ? borderLumSum / borderCount : 255;
  const invertedBackground = !mostlyTransparent && bgLum < 95;

  const ink = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (mostlyTransparent) {
      ink[i] = alpha[i] >= 100 ? 1 : 0;
    } else if (invertedBackground) {
      // Bright CAD lines on dark AutoCAD viewport
      ink[i] = lum[i] - bgLum >= threshold ? 1 : 0;
    } else {
      // Dark architectural walls on white/cream/colored background
      ink[i] = bgLum - lum[i] >= threshold ? 1 : 0;
    }
  }

  // Auto-detect whether walls are thick filled strokes vs hollow double-line CAD / sketch
  let detectedStyle: Exclude<ImageFloorplanStyle, 'auto'>;
  if (style === 'auto') {
    let inkCount = 0;
    for (let i = 0; i < total; i++) {
      if (ink[i]) inkCount++;
    }
    const eroded1 = erode4(ink, safeW, safeH);
    let erodedCount = 0;
    for (let i = 0; i < total; i++) {
      if (eroded1[i]) erodedCount++;
    }
    const thickRatio = inkCount > 0 ? erodedCount / inkCount : 0;
    detectedStyle = thickRatio >= 0.36 ? 'filled' : 'double_line';
  } else {
    detectedStyle = style;
  }

  let wallMask: Uint8Array;
  const minCompPixels = Math.max(18, Math.round(Math.min(safeW, safeH) * 0.08));

  if (detectedStyle === 'filled') {
    // Strip 1-2px dimension lines & text, keep solid structural walls
    const opened = dilate4(erode4(ink, safeW, safeH), safeW, safeH);
    wallMask = removeSmallComponents(opened, safeW, safeH, minCompPixels);
  } else if (detectedStyle === 'double_line') {
    // Bridge hollow space between parallel AutoCAD wall lines (2px dilate -> 2px erode)
    const closed = erode4(erode4(dilate8(dilate4(ink, safeW, safeH), safeW, safeH), safeW, safeH), safeW, safeH);
    wallMask = removeSmallComponents(closed, safeW, safeH, minCompPixels);
  } else {
    // Sketch / single-line: gentle gap close without erasing 1px strokes
    const bridged = erode4(dilate4(ink, safeW, safeH), safeW, safeH);
    wallMask = removeSmallComponents(bridged, safeW, safeH, Math.max(12, Math.round(minCompPixels * 0.6)));
  }

  const skel = skeletonizeZhangSuen(wallMask, safeW, safeH);
  const chains = traceSkeletonPolylines(skel, safeW, safeH);

  // Convert skeleton polylines from pixel space -> metric space relative to image center
  const rawSegments: MetricSeg[] = [];
  for (const chain of chains) {
    const pts = chain.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const aPx = pts[i];
      const bPx = pts[i + 1];
      const lenM = Math.hypot((bPx.x - aPx.x) * mPerPx, (bPx.y - aPx.y) * mPerPx);
      if (lenM < 0.16) continue;
      rawSegments.push({
        start: { x: (aPx.x - safeW / 2) * mPerPx, y: (aPx.y - safeH / 2) * mPerPx },
        end: { x: (bPx.x - safeW / 2) * mPerPx, y: (bPx.y - safeH / 2) * mPerPx },
      });
    }
  }

  if (rawSegments.length === 0) {
    return {
      walls: [],
      rooms: [],
      overlayWalls: [],
      widthMeters,
      heightMeters,
      aspectRatio,
      underlayOffset: { x: 0, y: 0 },
      detectedStyle,
      invertedBackground,
      stats: { rawSegmentCount: 0, wallCount: 0, roomCount: 0 },
    };
  }

  const { walls, rooms, overlayWalls, centerShift } = finalizeMetricSegmentsToFloorplan(rawSegments, {
    widthMeters,
    heightMeters,
    wallHeight,
    defaultWallThickness,
    phase,
    orthogonalize,
    minWallLengthMeters,
    parallelTol: Math.max(0.14, mPerPx * 4.5),
    gapTol: Math.max(0.2, mPerPx * 5),
    idPrefix: 'w-img',
  });

  return {
    walls,
    rooms,
    overlayWalls,
    widthMeters,
    heightMeters,
    aspectRatio,
    underlayOffset: {
      x: roundToMm(-centerShift.x),
      y: roundToMm(-centerShift.y),
    },
    detectedStyle,
    invertedBackground,
    stats: {
      rawSegmentCount: rawSegments.length,
      wallCount: walls.length,
      roomCount: rooms.length,
    },
  };
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Converts a Gemini Vision floorplan JSON analysis into parametric Kubo walls,
 * openings (doors/windows), and named rooms calibrated to `targetWidthMeters`.
 */
export function buildFloorplanFromGeminiAnalysis(
  analysis: GeminiFloorplanAnalysis,
  aspectRatio: number,
  options: {
    targetWidthMeters?: number;
    wallHeight?: number;
    defaultWallThickness?: number;
    phase?: WallPhase;
  } = {}
): ImageFloorplanResult & { openings: OpeningElement[] } {
  const widthMeters = Math.max(2, options.targetWidthMeters ?? analysis.widthMeters ?? 12);
  const safeRatio = Math.max(0.1, aspectRatio);
  const heightMeters = roundToMm(widthMeters / safeRatio);
  const wallHeight = options.wallHeight ?? 2.8;
  const defaultWallThickness = options.defaultWallThickness ?? 0.15;
  const phase = options.phase ?? 'existing';

  const rawSegments: MetricSeg[] = analysis.walls.map((w) => ({
    start: { x: (w.x1 - 0.5) * widthMeters, y: (w.y1 - 0.5) * heightMeters },
    end: { x: (w.x2 - 0.5) * widthMeters, y: (w.y2 - 0.5) * heightMeters },
    thickness: w.thicknessM ?? defaultWallThickness,
  }));

  if (rawSegments.length === 0) {
    return {
      walls: [],
      openings: [],
      rooms: [],
      overlayWalls: [],
      widthMeters,
      heightMeters,
      aspectRatio: safeRatio,
      underlayOffset: { x: 0, y: 0 },
      detectedStyle: 'filled',
      invertedBackground: false,
      stats: { rawSegmentCount: 0, wallCount: 0, roomCount: 0 },
    };
  }

  const { walls, rooms, overlayWalls, centerShift } = finalizeMetricSegmentsToFloorplan(rawSegments, {
    widthMeters,
    heightMeters,
    wallHeight,
    defaultWallThickness,
    phase,
    orthogonalize: true,
    minWallLengthMeters: 0.35,
    parallelTol: 0.14,
    gapTol: 0.18,
    idPrefix: 'w-ai',
  });

  // Match Gemini room names onto auto-detected room polygons
  const labelPts = analysis.roomLabels.map((lbl) => ({
    name: lbl.name,
    pt: {
      x: (lbl.x - 0.5) * widthMeters - centerShift.x,
      y: (lbl.y - 0.5) * heightMeters - centerShift.y,
    },
  }));
  const usedLabels = new Set<number>();
  const namedRooms: RoomSpace[] = rooms.map((room) => {
    const matchIdx = labelPts.findIndex((l, idx) => !usedLabels.has(idx) && pointInPolygon(l.pt, room.polygon));
    if (matchIdx !== -1) {
      usedLabels.add(matchIdx);
      return { ...room, name: labelPts[matchIdx].name };
    }
    const centroid = polygonCentroid(room.polygon);
    let nearestIdx = -1;
    let nearestDist = 1.6;
    labelPts.forEach((l, idx) => {
      if (usedLabels.has(idx)) return;
      const d = distance2D(centroid, l.pt);
      if (d < nearestDist) {
        nearestDist = d;
        nearestIdx = idx;
      }
    });
    if (nearestIdx !== -1) {
      usedLabels.add(nearestIdx);
      return { ...room, name: labelPts[nearestIdx].name };
    }
    return room;
  });

  // Project Gemini openings onto extracted walls
  const ts = Date.now();
  const openings: OpeningElement[] = [];
  for (const op of analysis.openings) {
    const pt: Point2D = {
      x: (op.x - 0.5) * widthMeters - centerShift.x,
      y: (op.y - 0.5) * heightMeters - centerShift.y,
    };
    let bestWall: WallElement | null = null;
    let bestDist = 0.65;
    let bestOffset = 0;
    for (const w of walls) {
      const proj = projectPointOntoWall(pt, w);
      if (proj && proj.distance < bestDist) {
        bestDist = proj.distance;
        bestWall = w;
        bestOffset = proj.offsetFromStart;
      }
    }
    if (!bestWall) continue;
    const wLen = wallLength(bestWall);
    const desiredW = op.widthM ?? (op.type === 'door' ? 0.9 : 1.4);
    const safeW = roundToMm(Math.max(0.45, Math.min(wLen - 0.12, desiredW)));
    if (safeW < 0.45) continue;
    const offset = roundToMm(Math.max(safeW / 2 + 0.06, Math.min(wLen - safeW / 2 - 0.06, bestOffset)));
    if (openings.some((e) => e.wallId === bestWall!.id && Math.abs(e.offsetFromStart - offset) < safeW * 0.5)) {
      continue;
    }
    openings.push({
      id: `op-ai-${ts}-${openings.length}`,
      wallId: bestWall.id,
      type: op.type,
      offsetFromStart: offset,
      width: safeW,
      height: op.type === 'door' ? Math.min(2.15, bestWall.height - 0.1) : Math.min(1.3, bestWall.height - 1.0),
      sillHeight: op.type === 'door' ? 0 : 0.9,
      label: op.type === 'door' ? 'Cửa đi AI' : 'Cửa sổ AI',
    });
  }

  return {
    walls,
    openings,
    rooms: namedRooms,
    overlayWalls,
    widthMeters,
    heightMeters,
    aspectRatio: safeRatio,
    underlayOffset: {
      x: roundToMm(-centerShift.x),
      y: roundToMm(-centerShift.y),
    },
    detectedStyle: 'filled',
    invertedBackground: false,
    stats: {
      rawSegmentCount: rawSegments.length,
      wallCount: walls.length,
      roomCount: namedRooms.length,
    },
  };
}

/**
 * Browser helper: loads an image URL/DataURL onto an offscreen canvas (with optional crop),
 * extracts RGBA pixels, and runs `extractFloorplanFromImageRGBA`.
 */
export async function extractFloorplanFromImageUrl(
  imageUrl: string,
  options: ImageFloorplanOptions & { crop?: NormalizedCropRect; maxProcessingDim?: number } = {}
): Promise<ImageFloorplanResult & { underlayDraft: Omit<BlueprintUnderlay, 'id' | 'name'> & { dataUrl: string } }> {
  const { crop, maxProcessingDim = 540, ...extractOpts } = options;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh mặt bằng.'));
    el.src = imageUrl;
  });

  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  const sx = crop ? Math.max(0, Math.min(natW - 1, Math.round(crop.x * natW))) : 0;
  const sy = crop ? Math.max(0, Math.min(natH - 1, Math.round(crop.y * natH))) : 0;
  const sw = crop ? Math.max(16, Math.min(natW - sx, Math.round(crop.w * natW))) : natW;
  const sh = crop ? Math.max(16, Math.min(natH - sy, Math.round(crop.h * natH))) : natH;

  const scale = Math.min(1, maxProcessingDim / Math.max(sw, sh));
  const procW = Math.max(24, Math.round(sw * scale));
  const procH = Math.max(24, Math.round(sh * scale));

  const procCanvas = document.createElement('canvas');
  procCanvas.width = procW;
  procCanvas.height = procH;
  const pCtx = procCanvas.getContext('2d');
  if (!pCtx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
  pCtx.drawImage(img, sx, sy, sw, sh, 0, 0, procW, procH);
  const imgData = pCtx.getImageData(0, 0, procW, procH);

  const result = extractFloorplanFromImageRGBA(imgData.data, procW, procH, extractOpts);

  // Also create a crisp underlay dataUrl (up to 1600px) matching the exact crop region
  const ulScale = Math.min(1, 1600 / Math.max(sw, sh));
  const ulW = Math.max(64, Math.round(sw * ulScale));
  const ulH = Math.max(64, Math.round(sh * ulScale));
  const ulCanvas = document.createElement('canvas');
  ulCanvas.width = ulW;
  ulCanvas.height = ulH;
  const uCtx = ulCanvas.getContext('2d');
  if (uCtx) {
    uCtx.drawImage(img, sx, sy, sw, sh, 0, 0, ulW, ulH);
  }
  const underlayDataUrl = ulCanvas.toDataURL('image/png');

  return {
    ...result,
    underlayDraft: {
      widthMeters: result.widthMeters,
      heightMeters: result.heightMeters,
      aspectRatio: result.aspectRatio,
      offsetX: result.underlayOffset.x,
      offsetY: result.underlayOffset.y,
      rotation: 0,
      opacity: 0.42,
      visible: true,
      locked: true,
      showIn3D: false,
      dataUrl: underlayDataUrl,
    },
  };
}
