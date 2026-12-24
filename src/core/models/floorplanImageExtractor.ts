import type {
  BlueprintUnderlay,
  CableTrayElement,
  NormalizedCropRect,
  OpeningElement,
  Point2D,
  RoomSpace,
  WallElement,
  WallPhase,
} from '../schema/kuboSchema';
import { getCableTrayPreset } from '../mep/cableTrayCatalog';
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
  /** Suppress colorful floor fills & furniture icons on marketing floorplans (default: true) */
  ignoreColoredFills?: boolean;
  /** Bridge collinear 0.55m–1.55m doorway gaps into continuous walls + door openings (default: true) */
  detectDoorGaps?: boolean;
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
  /** Minimum wall segment length in meters to keep (default: 0.38) */
  minWallLengthMeters?: number;
  /** Auto-detect colored MEP cable tray bands (green ELV mesh & red power trunking) on technical drawings */
  detectMepCableTrays?: boolean;
}

export interface ImageFloorplanOverlayWall {
  wallId: string;
  /** Normalized 0..1 coordinates on the sampled image/crop */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ImageFloorplanResult {
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  cableTrays?: CableTrayElement[];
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
    openingCount: number;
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

function erode8(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (
        src[idx] &&
        src[idx - 1] &&
        src[idx + 1] &&
        src[idx - w] &&
        src[idx + w] &&
        src[idx - w - 1] &&
        src[idx - w + 1] &&
        src[idx + w - 1] &&
        src[idx + w + 1]
      ) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

/**
 * 2-pass L1 Manhattan distance transform on a binary mask (0 = background, >0 = distance to nearest 0).
 */
function computeDistanceTransform(mask: Uint8Array, w: number, h: number): Uint16Array {
  const total = w * h;
  const dist = new Uint16Array(total);
  const INF = 65000;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (!mask[idx]) {
        dist[idx] = 0;
        continue;
      }
      let d = INF;
      if (x === 0 || y === 0) {
        d = 1;
      } else {
        const up = dist[idx - w] + 1;
        const left = dist[idx - 1] + 1;
        d = up < left ? up : left;
      }
      dist[idx] = d;
    }
  }

  for (let y = h - 1; y >= 0; y--) {
    const row = y * w;
    for (let x = w - 1; x >= 0; x--) {
      const idx = row + x;
      if (!mask[idx]) continue;
      let d = dist[idx];
      if (x === w - 1 || y === h - 1) {
        d = 1;
      } else {
        const down = dist[idx + w] + 1;
        const right = dist[idx + 1] + 1;
        if (down < d) d = down;
        if (right < d) d = right;
      }
      dist[idx] = d;
    }
  }

  return dist;
}

/**
 * Isolates structural wall strokes in `filled` mode by:
 * 1) Estimating dominant wall stroke half-width via distance transform,
 * 2) Opening thin 1px furniture/dimension/text lines,
 * 3) Suppressing giant solid blobs (logos, black title boxes, photos) thicker than walls.
 */
function isolateFilledWallMask(ink: Uint8Array, w: number, h: number, expectedWallPx: number): Uint8Array {
  const dist = computeDistanceTransform(ink, w, h);
  const total = w * h;

  // Build histogram of ridge distances in plausible wall half-width range [2..16] px
  const hist = new Int32Array(20);
  let totalRidge = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const d = dist[idx];
      if (d < 2 || d >= 18) continue;
      // Local ridge check (horizontal or vertical center of a stroke)
      const isHorizRidge = d >= dist[idx - w] && d >= dist[idx + w];
      const isVertRidge = d >= dist[idx - 1] && d >= dist[idx + 1];
      if (isHorizRidge || isVertRidge) {
        hist[d]++;
        totalRidge++;
      }
    }
  }

  let dominantHalf = Math.max(2, Math.min(8, Math.round(expectedWallPx * 0.5)));
  if (totalRidge > 30) {
    let bestCount = -1;
    for (let d = 2; d <= 14; d++) {
      if (hist[d] > bestCount) {
        bestCount = hist[d];
        dominantHalf = d;
      }
    }
  }

  // Strip thin 1px lines when walls are at least 4px thick (half >= 2)
  const opened = dominantHalf >= 3 ? dilate4(erode4(ink, w, h), w, h) : dilate4(erode4(ink, w, h), w, h);

  // Suppress oversized solid blobs (logos / dark furniture patches / photo blocks) much thicker than structural walls
  const maxAllowedHalf = Math.max(12, Math.round(dominantHalf * 2.75), Math.round(expectedWallPx * 1.8));
  const coreBigBlob = new Uint8Array(total);
  let hasBigBlob = false;
  for (let i = 0; i < total; i++) {
    if (dist[i] > maxAllowedHalf) {
      coreBigBlob[i] = 1;
      hasBigBlob = true;
    }
  }

  if (!hasBigBlob) return opened;

  // Dilate oversized core slightly so its boundary doesn't create a fake rectangular wall ring
  let bigZone: Uint8Array = coreBigBlob;
  const expandSteps = Math.min(maxAllowedHalf + 1, 14);
  for (let k = 0; k < expandSteps; k++) {
    bigZone = dilate8(bigZone, w, h);
  }

  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    out[i] = opened[i] && !bigZone[i] ? 1 : 0;
  }
  return out;
}

function removeSmallComponents(
  src: Uint8Array,
  w: number,
  h: number,
  minPixels: number,
  minSpanPx = 0
): Uint8Array {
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

    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % w;
      const cy = (curr - cx) / w;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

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

    const span = Math.max(maxX - minX + 1, maxY - minY + 1);
    if (tail >= minPixels && span >= minSpanPx) {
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
function skeletonizeZhangSuen(src: Uint8Array, w: number, h: number, maxIters = 32): Uint8Array {
  const img = new Uint8Array(src);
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

/**
 * Prunes short skeleton barbs/Y-forks created at thick 90° corners and T-junctions
 * so traced polylines remain straight and crisp.
 */
function pruneSkeletonSpurs(skel: Uint8Array, w: number, h: number, maxSpurLen = 9): Uint8Array {
  const img = new Uint8Array(skel);
  const total = w * h;

  const getNbrs = (idx: number): number[] => {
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
        if (img[nrow + nx]) res.push(nrow + nx);
      }
    }
    return res;
  };

  for (let pass = 0; pass < 3; pass++) {
    let prunedAny = false;
    for (let i = 0; i < total; i++) {
      if (!img[i]) continue;
      const nbrs = getNbrs(i);
      if (nbrs.length !== 1) continue;

      // Walk from degree-1 endpoint up to maxSpurLen steps
      const branch: number[] = [i];
      let prev = i;
      let curr = nbrs[0];
      let hitJunction = false;

      while (branch.length <= maxSpurLen) {
        const cNbrs = getNbrs(curr);
        if (cNbrs.length >= 3) {
          hitJunction = true;
          break;
        }
        branch.push(curr);
        if (cNbrs.length <= 1) {
          // Tiny isolated short segment
          break;
        }
        const next = cNbrs[0] === prev ? cNbrs[1] : cNbrs[0];
        prev = curr;
        curr = next;
      }

      if ((hitJunction && branch.length <= maxSpurLen) || (!hitJunction && branch.length <= Math.min(6, maxSpurLen))) {
        for (const p of branch) {
          img[p] = 0;
        }
        prunedAny = true;
      }
    }
    if (!prunedAny) break;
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
          points: ramerDouglasPeucker(path.map(toPt), 2.4),
          closed: path[0] === path[path.length - 1],
        });
      }
    }
  }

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
      if (visitedEdges.has(nek)) break;
      visitedEdges.add(nek);
      prev = curr;
      curr = nxt;
    }

    if (path.length >= 8) {
      chains.push({
        points: simplifyClosedChain(path.map(toPt), 2.4),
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

interface InferredGapOpening {
  center: Point2D;
  width: number;
  orientation: 'h' | 'v';
}

function segAxisType(s: MetricSeg): 'h' | 'v' | 'angled' {
  const dx = Math.abs(s.end.x - s.start.x);
  const dy = Math.abs(s.end.y - s.start.y);
  if (dy <= 1e-4 && dx > 1e-4) return 'h';
  if (dx <= 1e-4 && dy > 1e-4) return 'v';
  return 'angled';
}

/**
 * Aligns parallel horizontal wall Y-coordinates and vertical wall X-coordinates
 * within `clusterTol` to length-weighted consensus grid coordinates (Manhattan alignment).
 */
function alignManhattanAxes(segs: MetricSeg[], clusterTol: number): MetricSeg[] {
  const out = segs.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
    thickness: s.thickness,
  }));

  const clusterAxis = (kind: 'h' | 'v') => {
    const items: Array<{ idx: number; coord: number; len: number }> = [];
    out.forEach((s, idx) => {
      if (segAxisType(s) !== kind) return;
      const len = distance2D(s.start, s.end);
      const coord = kind === 'h' ? (s.start.y + s.end.y) / 2 : (s.start.x + s.end.x) / 2;
      items.push({ idx, coord, len });
    });
    if (items.length < 2) return;
    items.sort((a, b) => a.coord - b.coord);

    let group: typeof items = [items[0]];
    const flush = () => {
      if (group.length === 0) return;
      let wSum = 0;
      let cSum = 0;
      for (const it of group) {
        wSum += it.len;
        cSum += it.coord * it.len;
      }
      const consensus = roundToMm(cSum / Math.max(1e-6, wSum));
      for (const it of group) {
        if (kind === 'h') {
          out[it.idx].start.y = consensus;
          out[it.idx].end.y = consensus;
        } else {
          out[it.idx].start.x = consensus;
          out[it.idx].end.x = consensus;
        }
      }
    };

    for (let i = 1; i < items.length; i++) {
      if (items[i].coord - group[group.length - 1].coord <= clusterTol) {
        group.push(items[i]);
      } else {
        flush();
        group = [items[i]];
      }
    }
    flush();
  };

  clusterAxis('h');
  clusterAxis('v');
  return out;
}

function mergeCollinearAndParallelSegments(segs: MetricSeg[], parallelTol = 0.14, gapTol = 0.22): MetricSeg[] {
  let working: MetricSeg[] = segs.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
    thickness: s.thickness,
  }));
  let mergedAny = true;
  let pass = 0;

  while (mergedAny && pass < 6) {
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
        if (dot < 0.985) continue;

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
 * Bridges collinear doorway gaps (0.55m .. 1.55m) between aligned H/V walls so rooms close cleanly,
 * while recording exact door opening locations to cut into the bridged walls.
 */
function bridgeCollinearDoorwayGaps(
  segs: MetricSeg[],
  minGapM = 0.55,
  maxGapM = 1.55
): { segs: MetricSeg[]; openings: InferredGapOpening[] } {
  const openings: InferredGapOpening[] = [];
  const working = segs.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
    thickness: s.thickness,
  }));

  const isCrossedByPerpWall = (
    kind: 'h' | 'v',
    axisCoord: number,
    gStart: number,
    gEnd: number
  ): boolean => {
    for (const s of working) {
      const t = segAxisType(s);
      if (kind === 'h' && t === 'v') {
        const vx = s.start.x;
        const vyMin = Math.min(s.start.y, s.end.y);
        const vyMax = Math.max(s.start.y, s.end.y);
        if (vx > gStart + 0.15 && vx < gEnd - 0.15 && vyMin < axisCoord - 0.2 && vyMax > axisCoord + 0.2) {
          return true;
        }
      } else if (kind === 'v' && t === 'h') {
        const hy = s.start.y;
        const hxMin = Math.min(s.start.x, s.end.x);
        const hxMax = Math.max(s.start.x, s.end.x);
        if (hy > gStart + 0.15 && hy < gEnd - 0.15 && hxMin < axisCoord - 0.2 && hxMax > axisCoord + 0.2) {
          return true;
        }
      }
    }
    return false;
  };

  let bridgedAny = true;
  let pass = 0;
  while (bridgedAny && pass < 4) {
    bridgedAny = false;
    pass++;

    for (const kind of ['h', 'v'] as const) {
      const indices: number[] = [];
      working.forEach((s, idx) => {
        if (segAxisType(s) === kind) indices.push(idx);
      });

      for (let aPos = 0; aPos < indices.length; aPos++) {
        const i = indices[aPos];
        const sA = working[i];
        if (!sA) continue;
        const axisA = kind === 'h' ? sA.start.y : sA.start.x;
        const aMin = kind === 'h' ? Math.min(sA.start.x, sA.end.x) : Math.min(sA.start.y, sA.end.y);
        const aMax = kind === 'h' ? Math.max(sA.start.x, sA.end.x) : Math.max(sA.start.y, sA.end.y);

        let bestJ = -1;
        let bestGap = Infinity;
        let bestGapSpan: [number, number] = [0, 0];

        for (let bPos = aPos + 1; bPos < indices.length; bPos++) {
          const j = indices[bPos];
          const sB = working[j];
          if (!sB) continue;
          const axisB = kind === 'h' ? sB.start.y : sB.start.x;
          if (Math.abs(axisA - axisB) > 0.12) continue;

          const bMin = kind === 'h' ? Math.min(sB.start.x, sB.end.x) : Math.min(sB.start.y, sB.end.y);
          const bMax = kind === 'h' ? Math.max(sB.start.x, sB.end.x) : Math.max(sB.start.y, sB.end.y);

          const gap = Math.max(bMin - aMax, aMin - bMax);
          if (gap >= minGapM && gap <= maxGapM && gap < bestGap) {
            const gStart = bMin > aMax ? aMax : bMax;
            const gEnd = bMin > aMax ? bMin : aMin;
            if (!isCrossedByPerpWall(kind, (axisA + axisB) / 2, gStart, gEnd)) {
              bestGap = gap;
              bestJ = j;
              bestGapSpan = [gStart, gEnd];
            }
          }
        }

        if (bestJ !== -1) {
          const sB = working[bestJ];
          const bMin = kind === 'h' ? Math.min(sB.start.x, sB.end.x) : Math.min(sB.start.y, sB.end.y);
          const bMax = kind === 'h' ? Math.max(sB.start.x, sB.end.x) : Math.max(sB.start.y, sB.end.y);
          const uMin = Math.min(aMin, bMin);
          const uMax = Math.max(aMax, bMax);
          const axisMid = roundToMm(((kind === 'h' ? sA.start.y + sB.start.y : sA.start.x + sB.start.x)) / 2);

          if (kind === 'h') {
            working[i] = {
              start: { x: uMin, y: axisMid },
              end: { x: uMax, y: axisMid },
              thickness: sA.thickness ?? sB.thickness,
            };
            openings.push({
              center: { x: (bestGapSpan[0] + bestGapSpan[1]) / 2, y: axisMid },
              width: roundToMm(bestGap),
              orientation: 'h',
            });
          } else {
            working[i] = {
              start: { x: axisMid, y: uMin },
              end: { x: axisMid, y: uMax },
              thickness: sA.thickness ?? sB.thickness,
            };
            openings.push({
              center: { x: axisMid, y: (bestGapSpan[0] + bestGapSpan[1]) / 2 },
              width: roundToMm(bestGap),
              orientation: 'v',
            });
          }
          working.splice(bestJ, 1);
          bridgedAny = true;
          break;
        }
      }
      if (bridgedAny) break;
    }
  }

  return { segs: working, openings };
}

/**
 * Axis-preserving L-corner & T-junction snapping:
 * Extends or trims orthogonal H/V walls strictly along their own axis to meet perpendicular walls
 * within `extendTol` meters — eliminating diagonal drift while sealing watertight corners!
 */
function snapOrthogonalIntersections(segs: MetricSeg[], extendTol: number): MetricSeg[] {
  const out = segs.map((s) => ({
    start: { ...s.start },
    end: { ...s.end },
    thickness: s.thickness,
  }));

  for (let i = 0; i < out.length; i++) {
    const s = out[i];
    const kind = segAxisType(s);
    if (kind === 'angled') continue;

    if (kind === 'h') {
      const y = s.start.y;
      const isStartLeft = s.start.x <= s.end.x;
      let leftX = Math.min(s.start.x, s.end.x);
      let rightX = Math.max(s.start.x, s.end.x);
      let bestLeftDist = extendTol;
      let bestRightDist = extendTol;
      let snappedLeft = leftX;
      let snappedRight = rightX;

      for (let j = 0; j < out.length; j++) {
        if (j === i || segAxisType(out[j]) !== 'v') continue;
        const v = out[j];
        const vx = v.start.x;
        const vyMin = Math.min(v.start.y, v.end.y);
        const vyMax = Math.max(v.start.y, v.end.y);
        if (y < vyMin - extendTol || y > vyMax + extendTol) continue;

        const dLeft = Math.abs(vx - leftX);
        if (dLeft < bestLeftDist) {
          bestLeftDist = dLeft;
          snappedLeft = vx;
        }
        const dRight = Math.abs(vx - rightX);
        if (dRight < bestRightDist) {
          bestRightDist = dRight;
          snappedRight = vx;
        }
      }

      if (snappedRight - snappedLeft > 0.15) {
        if (isStartLeft) {
          s.start.x = snappedLeft;
          s.end.x = snappedRight;
        } else {
          s.end.x = snappedLeft;
          s.start.x = snappedRight;
        }
      }
    } else if (kind === 'v') {
      const x = s.start.x;
      const isStartTop = s.start.y <= s.end.y;
      let topY = Math.min(s.start.y, s.end.y);
      let botY = Math.max(s.start.y, s.end.y);
      let bestTopDist = extendTol;
      let bestBotDist = extendTol;
      let snappedTop = topY;
      let snappedBot = botY;

      for (let j = 0; j < out.length; j++) {
        if (j === i || segAxisType(out[j]) !== 'h') continue;
        const hSeg = out[j];
        const hy = hSeg.start.y;
        const hxMin = Math.min(hSeg.start.x, hSeg.end.x);
        const hxMax = Math.max(hSeg.start.x, hSeg.end.x);
        if (x < hxMin - extendTol || x > hxMax + extendTol) continue;

        const dTop = Math.abs(hy - topY);
        if (dTop < bestTopDist) {
          bestTopDist = dTop;
          snappedTop = hy;
        }
        const dBot = Math.abs(hy - botY);
        if (dBot < bestBotDist) {
          bestBotDist = dBot;
          snappedBot = hy;
        }
      }

      if (snappedBot - snappedTop > 0.15) {
        if (isStartTop) {
          s.start.y = snappedTop;
          s.end.y = snappedBot;
        } else {
          s.end.y = snappedTop;
          s.start.y = snappedBot;
        }
      }
    }
  }

  return out;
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
    detectDoorGaps: boolean;
    minWallLengthMeters: number;
    parallelTol: number;
    gapTol: number;
    idPrefix: string;
  }
): {
  walls: WallElement[];
  openings: OpeningElement[];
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
    detectDoorGaps,
    minWallLengthMeters,
    parallelTol,
    gapTol,
    idPrefix,
  } = opts;

  // 1. Orthogonalize near-horizontal / near-vertical segments (within 8.5 deg)
  const orthoTolRad = (8.5 * Math.PI) / 180;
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

  // 2. Manhattan grid coordinate clustering (align collinear/parallel segments cleanly)
  const axisAligned = orthogonalize
    ? alignManhattanAxes(orthoSegs, Math.max(0.14, defaultWallThickness * 0.95))
    : orthoSegs;

  // 3. Merge touching / slightly gapped collinear & residual parallel double-line segments
  let merged = mergeCollinearAndParallelSegments(axisAligned, parallelTol, gapTol);

  // 4. Bridge collinear doorway & wide-window gaps (0.50m .. 2.35m) and infer door/window openings
  let inferredOpenings: InferredGapOpening[] = [];
  if (detectDoorGaps && orthogonalize) {
    const bridged = bridgeCollinearDoorwayGaps(merged, 0.5, 2.35);
    merged = bridged.segs;
    inferredOpenings = bridged.openings;
  }

  // 5. Axis-preserving L-corner & T-junction snapping (2 passes so L-corners lock mutually)
  const extendTol = Math.max(0.36, Math.min(0.52, defaultWallThickness * 2.6));
  let snappedSegs = orthogonalize
    ? snapOrthogonalIntersections(snapOrthogonalIntersections(merged, extendTol), extendTol)
    : merged;

  // 5b. Seal remaining dangling L-corners occluded by floorplan boxes/panels (e.g., Electrical Panel at room corner)
  if (orthogonalize && snappedSegs.length >= 3) {
    const isConnected = (pt: Point2D, selfIdx: number) =>
      snappedSegs.some(
        (other, j) =>
          j !== selfIdx &&
          (distance2D(pt, other.start) < 0.08 || distance2D(pt, other.end) < 0.08)
      );
    const cornerSealTol = 0.9;
    for (let i = 0; i < snappedSegs.length; i++) {
      const a = snappedSegs[i];
      const kindA = segAxisType(a);
      if (kindA === 'angled') continue;
      for (const endKeyA of ['start', 'end'] as const) {
        const ptA = a[endKeyA];
        if (isConnected(ptA, i)) continue;
        for (let j = i + 1; j < snappedSegs.length; j++) {
          const b = snappedSegs[j];
          const kindB = segAxisType(b);
          if (kindB === 'angled' || kindB === kindA) continue;
          for (const endKeyB of ['start', 'end'] as const) {
            const ptB = b[endKeyB];
            if (isConnected(ptB, j)) continue;
            // Intersection of H segment and V segment
            const ix = kindA === 'v' ? a.start.x : b.start.x;
            const iy = kindA === 'h' ? a.start.y : b.start.y;
            const cornerPt = { x: roundToMm(ix), y: roundToMm(iy) };
            const dA = distance2D(ptA, cornerPt);
            const dB = distance2D(ptB, cornerPt);
            if (dA <= cornerSealTol && dB <= cornerSealTol) {
              a[endKeyA] = { ...cornerPt };
              b[endKeyB] = { ...cornerPt };
            }
          }
        }
      }
    }
  }

  // 6. Snap remaining angled wall endpoints cleanly
  const angledSnapTol = Math.max(0.16, Math.min(0.35, defaultWallThickness * 1.4));
  const corners: Point2D[] = [];
  for (const s of snappedSegs) {
    if (segAxisType(s) !== 'angled') {
      corners.push(s.start, s.end);
    }
  }
  snappedSegs = snappedSegs
    .map((s) => {
      if (segAxisType(s) !== 'angled') return s;
      const snapPt = (p: Point2D): Point2D => {
        for (const c of corners) {
          if (distance2D(c, p) <= angledSnapTol) return { ...c };
        }
        return { x: roundToMm(p.x), y: roundToMm(p.y) };
      };
      return { ...s, start: snapPt(s.start), end: snapPt(s.end) };
    })
    .filter((s) => distance2D(s.start, s.end) >= minWallLengthMeters);

  // Final collinear merge after corner snapping
  snappedSegs = mergeCollinearAndParallelSegments(snappedSegs, 0.06, 0.08).filter(
    (s) => distance2D(s.start, s.end) >= minWallLengthMeters
  );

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

    const wallId = `${idPrefix}-${ts}-${idx}`;
    walls.push({
      id: wallId,
      start,
      end,
      thickness: s.thickness ?? defaultWallThickness,
      height: wallHeight,
      phase,
      materialId: 'mat-paint-white',
      captureSource: 'manual',
    });

    overlayWalls.push({
      wallId,
      x1: Math.max(0, Math.min(1, s.start.x / widthMeters + 0.5)),
      y1: Math.max(0, Math.min(1, s.start.y / heightMeters + 0.5)),
      x2: Math.max(0, Math.min(1, s.end.x / widthMeters + 0.5)),
      y2: Math.max(0, Math.min(1, s.end.y / heightMeters + 0.5)),
    });
  });

  // Project bridged doorway gaps onto final walls as OpeningElements
  const openings: OpeningElement[] = [];
  for (const inf of inferredOpenings) {
    const pt: Point2D = { x: inf.center.x - cx, y: inf.center.y - cy };
    let bestWall: WallElement | null = null;
    let bestDist = 0.25;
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
    const safeW = roundToMm(Math.max(0.6, Math.min(wLen - 0.14, inf.width)));
    if (safeW < 0.55) continue;
    const clampedOffset = roundToMm(
      Math.max(safeW / 2 + 0.07, Math.min(wLen - safeW / 2 - 0.07, bestOffset))
    );
    if (openings.some((o) => o.wallId === bestWall!.id && Math.abs(o.offsetFromStart - clampedOffset) < safeW * 0.55)) {
      continue;
    }
    const isWideWindow = safeW >= 1.55;
    openings.push({
      id: `op-img-${ts}-${openings.length}`,
      wallId: bestWall.id,
      type: isWideWindow ? 'window' : 'door',
      offsetFromStart: clampedOffset,
      width: safeW,
      height: isWideWindow ? Math.min(1.5, bestWall.height - 0.9) : Math.min(2.15, bestWall.height - 0.1),
      sillHeight: isWideWindow ? 0.9 : 0,
      label: isWideWindow ? 'Cửa sổ (tự nhận diện)' : 'Cửa đi (tự nhận diện)',
    });
  }

  const rooms = detectClosedRooms(walls, []);
  return {
    walls,
    openings,
    rooms,
    overlayWalls,
    centerShift: { x: cx, y: cy },
  };
}

/**
 * Pure pixel-buffer floorplan vectorizer (zero DOM dependency, safe for Vitest & Workers).
 * Detects structural wall strokes on light OR dark architectural floorplan images,
 * filters colored floors & thin furniture/text clutter, prunes skeleton spurs,
 * aligns Manhattan axes, bridges doorway gaps, closes corners, and detects rooms.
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
    ignoreColoredFills = true,
    detectDoorGaps = true,
    targetWidthMeters = 12.0,
    wallHeight = 2.8,
    defaultWallThickness = 0.15,
    phase = 'existing',
    orthogonalize = true,
    minWallLengthMeters = 0.38,
    detectMepCableTrays = false,
  } = options;

  const safeW = Math.max(16, imgWidth);
  const safeH = Math.max(16, imgHeight);
  const aspectRatio = safeW / safeH;
  const widthMeters = Math.max(1, targetWidthMeters);
  const heightMeters = roundToMm(widthMeters / Math.max(0.1, aspectRatio));
  const mPerPx = widthMeters / safeW;
  const expectedWallPx = Math.max(2, Math.min(18, defaultWallThickness / Math.max(1e-4, mPerPx)));

  const total = safeW * safeH;
  const lum = new Float32Array(total);
  const maxChan = new Float32Array(total);
  const sat = new Float32Array(total);
  const alpha = new Uint8Array(total);

  let borderLumSum = 0;
  let borderCount = 0;
  let transparentCount = 0;

  for (let y = 0; y < safeH; y++) {
    for (let x = 0; x < safeW; x++) {
      const idx = y * safeW + x;
      const o = idx * 4;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      const a = rgba[o + 3];
      alpha[idx] = a;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const hi = r > g ? (r > b ? r : b) : g > b ? g : b;
      const lo = r < g ? (r < b ? r : b) : g < b ? g : b;
      lum[idx] = l;
      maxChan[idx] = hi;
      sat[idx] = hi - lo;

      if (x <= 1 || x >= safeW - 2 || y <= 1 || y >= safeH - 2) {
        if (a < 100) transparentCount++;
        else {
          borderLumSum += l;
          borderCount++;
        }
      }
    }
  }

  const borderTotal = safeW * 4 + safeH * 4 - 16;
  const mostlyTransparent = transparentCount > borderTotal * 0.5;
  const bgLum = borderCount > 0 ? borderLumSum / borderCount : 255;
  const invertedBackground = !mostlyTransparent && bgLum < 95;

  const ink = new Uint8Array(total);
  const pureDarkInk = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (mostlyTransparent) {
      ink[i] = alpha[i] >= 100 ? 1 : 0;
    } else if (invertedBackground) {
      // Bright CAD lines (including colored cyan/yellow/blue/red lines) on dark AutoCAD viewport
      ink[i] = maxChan[i] - bgLum >= threshold ? 1 : 0;
    } else {
      // Dark architectural walls on white/cream/colored background
      const rawContrast = bgLum - lum[i];
      const chromaPenalty = ignoreColoredFills && lum[i] > 72 && sat[i] > 32 ? sat[i] * 0.85 : 0;
      ink[i] = rawContrast - chromaPenalty >= threshold ? 1 : 0;
      // Strict achromatic dark-wall ink (separates thick solid black walls from gray dimension lines & colored MEP/rack lines)
      if (lum[i] <= Math.min(72, bgLum - Math.max(threshold, 110)) && sat[i] <= 38) {
        pureDarkInk[i] = 1;
      }
    }
  }

  // Auto-detect whether walls are thick filled strokes vs hollow double-line CAD / sketch
  let detectedStyle: Exclude<ImageFloorplanStyle, 'auto'>;
  let effectiveInk = ink;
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

    // On light technical MEP/architectural drawings with lots of 1px gray dim lines & colored graphics,
    // check if pure-black solid walls exist with substantial thick core pixels.
    let hasStrongDarkFilledWalls = false;
    if (!mostlyTransparent && !invertedBackground && ignoreColoredFills) {
      const erodedDark = erode4(pureDarkInk, safeW, safeH);
      let darkCoreCount = 0;
      for (let i = 0; i < total; i++) {
        if (erodedDark[i]) darkCoreCount++;
      }
      if (darkCoreCount >= Math.round((safeW + safeH) * 0.45)) {
        hasStrongDarkFilledWalls = true;
        effectiveInk = pureDarkInk;
      }
    }

    detectedStyle = hasStrongDarkFilledWalls || thickRatio >= 0.34 ? 'filled' : 'double_line';
  } else {
    detectedStyle = style;
    if (style === 'filled' && !mostlyTransparent && !invertedBackground && ignoreColoredFills) {
      const erodedDark = erode4(pureDarkInk, safeW, safeH);
      let darkCoreCount = 0;
      for (let i = 0; i < total; i++) {
        if (erodedDark[i]) darkCoreCount++;
      }
      if (darkCoreCount >= Math.round((safeW + safeH) * 0.35)) {
        effectiveInk = pureDarkInk;
      }
    }
  }

  let wallMask: Uint8Array;
  const minCompPixels = Math.max(20, Math.round(Math.min(safeW, safeH) * 0.1));
  const minSpanPx = Math.max(8, Math.round(minWallLengthMeters / Math.max(1e-4, mPerPx) * 0.65));

  if (detectedStyle === 'filled') {
    const isolated = isolateFilledWallMask(effectiveInk, safeW, safeH, expectedWallPx);
    wallMask = removeSmallComponents(isolated, safeW, safeH, minCompPixels, minSpanPx);
  } else if (detectedStyle === 'double_line') {
    // Adaptive morphological closing to bridge hollow space between parallel AutoCAD wall faces
    const bridgeSteps = Math.max(2, Math.min(4, Math.round(expectedWallPx * 0.45)));
    let closed: Uint8Array = ink;
    for (let k = 0; k < bridgeSteps; k++) {
      closed = k === 0 ? dilate8(closed, safeW, safeH) : dilate4(closed, safeW, safeH);
    }
    for (let k = 0; k < bridgeSteps; k++) {
      closed = k === 0 ? erode8(closed, safeW, safeH) : erode4(closed, safeW, safeH);
    }
    wallMask = removeSmallComponents(closed, safeW, safeH, minCompPixels, minSpanPx);
  } else {
    const bridged = erode4(dilate4(ink, safeW, safeH), safeW, safeH);
    wallMask = removeSmallComponents(
      bridged,
      safeW,
      safeH,
      Math.max(12, Math.round(minCompPixels * 0.6)),
      Math.max(6, Math.round(minSpanPx * 0.7))
    );
  }

  const rawSkel = skeletonizeZhangSuen(wallMask, safeW, safeH);
  const spurLen = Math.max(7, Math.min(16, Math.round(expectedWallPx * 1.4)));
  const skel = pruneSkeletonSpurs(rawSkel, safeW, safeH, spurLen);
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
      openings: [],
      rooms: [],
      overlayWalls: [],
      widthMeters,
      heightMeters,
      aspectRatio,
      underlayOffset: { x: 0, y: 0 },
      detectedStyle,
      invertedBackground,
      stats: { rawSegmentCount: 0, wallCount: 0, openingCount: 0, roomCount: 0 },
    };
  }

  const { walls, openings, rooms, overlayWalls, centerShift } = finalizeMetricSegmentsToFloorplan(
    rawSegments,
    {
      widthMeters,
      heightMeters,
      wallHeight,
      defaultWallThickness,
      phase,
      orthogonalize,
      detectDoorGaps,
      minWallLengthMeters,
      parallelTol: Math.max(0.14, mPerPx * 4.5),
      gapTol: Math.max(0.22, mPerPx * 5.5),
      idPrefix: 'w-img',
    }
  );

  // Optional: extract vivid green (ELV mesh) & red (Power trunk) MEP cable tray polylines
  const cableTrays: CableTrayElement[] = [];
  if (detectMepCableTrays) {
    const extractColorBandTrays = (
      trayType: 'elv_mesh' | 'power_trunk',
      matcher: (r: number, g: number, b: number) => boolean
    ) => {
      const mask = new Uint8Array(total);
      let count = 0;
      for (let i = 0; i < total; i++) {
        if (alpha[i] < 100) continue;
        const o = i * 4;
        if (matcher(rgba[o], rgba[o + 1], rgba[o + 2])) {
          mask[i] = 1;
          count++;
        }
      }
      if (count < 40) return;

      // Close small interior text gaps inside colored tray band, then skeletonize
      const closed = erode4(dilate4(dilate4(mask, safeW, safeH), safeW, safeH), safeW, safeH);
      const cleaned = removeSmallComponents(
        closed,
        safeW,
        safeH,
        Math.max(25, Math.round(total * 0.0005)),
        Math.max(10, Math.round(0.35 / Math.max(1e-4, mPerPx)))
      );
      const rawTraySkel = skeletonizeZhangSuen(cleaned, safeW, safeH);
      const traySkel = pruneSkeletonSpurs(rawTraySkel, safeW, safeH, 6);
      const trayChains = traceSkeletonPolylines(traySkel, safeW, safeH);
      const preset = getCableTrayPreset(trayType);
      const tsTray = Date.now();

      for (const ch of trayChains) {
        if (ch.points.length < 2) continue;
        const pts: Point2D[] = [];
        for (const pxPt of ch.points) {
          const mx = roundToMm((pxPt.x - safeW / 2) * mPerPx - centerShift.x);
          const my = roundToMm((pxPt.y - safeH / 2) * mPerPx - centerShift.y);
          if (pts.length === 0) {
            pts.push({ x: mx, y: my });
          } else {
            const prev = pts[pts.length - 1];
            const dx = mx - prev.x;
            const dy = my - prev.y;
            if (Math.hypot(dx, dy) < 0.14) continue;
            // Orthogonalize gentle skew on cable tray runs
            if (orthogonalize && Math.abs(dx) < Math.abs(dy) * 0.18) {
              pts.push({ x: prev.x, y: my });
            } else if (orthogonalize && Math.abs(dy) < Math.abs(dx) * 0.18) {
              pts.push({ x: mx, y: prev.y });
            } else {
              pts.push({ x: mx, y: my });
            }
          }
        }
        if (pts.length < 2) continue;
        let runLen = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          runLen += distance2D(pts[i], pts[i + 1]);
        }
        if (runLen < 0.35) continue;

        cableTrays.push({
          id: `tray-img-${trayType}-${tsTray}-${cableTrays.length + 1}`,
          type: trayType,
          name: `${preset.name} #${cableTrays.length + 1}`,
          points: pts,
          width: preset.width,
          height: preset.height,
          elevation: Math.min(wallHeight - 0.25, preset.defaultElevation),
          color: preset.defaultColor,
          unitPricePerMeter: preset.defaultUnitPrice,
          drops: [],
          phase,
          note: 'Tự động nhận diện từ bản vẽ MEP',
        });
      }
    };

    // Vivid green ELV mesh tray (e.g. R<165, G>125, G - R > 28, G - B > 22)
    extractColorBandTrays('elv_mesh', (r, g, b) => g > 115 && g - r >= 26 && g - b >= 20 && r < 195);
    // Vivid red/salmon Power tray (e.g. R>165, R - G >= 38, R - B >= 32)
    extractColorBandTrays('power_trunk', (r, g, b) => r > 155 && r - g >= 36 && r - b >= 30 && g < 195);
  }

  return {
    walls,
    openings,
    rooms,
    cableTrays,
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
      openingCount: openings.length,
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
): ImageFloorplanResult {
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
      stats: { rawSegmentCount: 0, wallCount: 0, openingCount: 0, roomCount: 0 },
    };
  }

  const { walls, rooms, overlayWalls, centerShift } = finalizeMetricSegmentsToFloorplan(rawSegments, {
    widthMeters,
    heightMeters,
    wallHeight,
    defaultWallThickness,
    phase,
    orthogonalize: true,
    detectDoorGaps: false,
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
      openingCount: openings.length,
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
  const { crop, maxProcessingDim = 640, ...extractOpts } = options;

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
