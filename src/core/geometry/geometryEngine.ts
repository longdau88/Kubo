import type { DisplayUnit, OpeningElement, OpeningType, Point2D, Point3D, RoomSpace, WallElement } from '../schema/kuboSchema';

export function distance2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distance3D(a: Point3D, b: Point3D): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function formatDimension(meters: number, unit: DisplayUnit): string {
  return unit === 'mm' ? `${Math.round(meters * 1000)} mm` : `${meters.toFixed(2)} m`;
}

export function wallLength(wall: Pick<WallElement, 'start' | 'end'>): number {
  return distance2D(wall.start, wall.end);
}

export function wallAngle(wall: Pick<WallElement, 'start' | 'end'>): number {
  return Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x);
}

export function roundToMm(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function snapPoint(
  raw: Point2D,
  walls: WallElement[],
  gridSize = 0.1,
  endpointTolerance = 0.25
): { point: Point2D; snappedTo: 'endpoint' | 'wall' | 'grid' } {
  // 1. Priority: snap to existing wall endpoints (ensures watertight closed rooms)
  let bestEndpoint: Point2D | null = null;
  let bestDist = endpointTolerance;

  for (const w of walls) {
    const dStart = distance2D(raw, w.start);
    if (dStart < bestDist) {
      bestDist = dStart;
      bestEndpoint = w.start;
    }
    const dEnd = distance2D(raw, w.end);
    if (dEnd < bestDist) {
      bestDist = dEnd;
      bestEndpoint = w.end;
    }
  }

  if (bestEndpoint) {
    return {
      point: { x: roundToMm(bestEndpoint.x), y: roundToMm(bestEndpoint.y) },
      snappedTo: 'endpoint',
    };
  }

  // 2. Priority: snap to existing wall segment (for T-junction partitions)
  let bestWallProj: Point2D | null = null;
  let bestWallDist = endpointTolerance * 0.75;
  for (const w of walls) {
    const proj = projectPointOntoWall(raw, w);
    if (proj && proj.distance < bestWallDist) {
      bestWallDist = proj.distance;
      bestWallProj = proj.projected;
    }
  }
  if (bestWallProj) {
    return {
      point: { x: roundToMm(bestWallProj.x), y: roundToMm(bestWallProj.y) },
      snappedTo: 'wall',
    };
  }

  // 3. Fallback: snap to metric grid
  return {
    point: {
      x: roundToMm(Math.round(raw.x / gridSize) * gridSize),
      y: roundToMm(Math.round(raw.y / gridSize) * gridSize),
    },
    snappedTo: 'grid',
  };
}

export function applyOrthoSnap(start: Point2D, target: Point2D, enabled: boolean): Point2D {
  if (!enabled) return target;
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.01) return target;

  const angle = Math.atan2(dy, dx);
  // Snap to nearest 45 degrees (0, 45, 90, 135, 180...)
  const snapStep = Math.PI / 4;
  const snappedAngle = Math.round(angle / snapStep) * snapStep;
  const delta = Math.abs(angle - snappedAngle);

  // Lock strongly when close to 0/90/45 deg
  if (delta < 0.22) {
    return {
      x: roundToMm(start.x + Math.cos(snappedAngle) * len),
      y: roundToMm(start.y + Math.sin(snappedAngle) * len),
    };
  }
  return target;
}

export function projectPointOntoWall(
  point: Point2D,
  wall: WallElement
): { projected: Point2D; offsetFromStart: number; distance: number; t: number } | null {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return null;

  const t = Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / lenSq));
  const projected = {
    x: wall.start.x + t * dx,
    y: wall.start.y + t * dy,
  };
  const len = Math.sqrt(lenSq);
  return {
    projected,
    offsetFromStart: roundToMm(t * len),
    distance: distance2D(point, projected),
    t,
  };
}

export function computeSnappedPoint(
  raw: Point2D,
  walls: WallElement[],
  options: {
    anchor?: Point2D | null;
    orthoSnap: boolean;
    gridSnap: boolean;
    gridSize?: number;
    endpointTolerance?: number;
  }
): { point: Point2D; kind: 'endpoint' | 'wall' | 'grid' } {
  const { anchor = null, orthoSnap, gridSnap, gridSize = 0.1, endpointTolerance = 0.28 } = options;
  const base = anchor ? applyOrthoSnap(anchor, raw, orthoSnap) : raw;
  const res = snapPoint(base, walls, gridSize, endpointTolerance);
  // Always honor wall endpoint & segment snaps even when grid rounding is toggled off
  if (res.snappedTo === 'endpoint' || res.snappedTo === 'wall') {
    return { point: res.point, kind: res.snappedTo };
  }
  if (!gridSnap) {
    return { point: { x: roundToMm(base.x), y: roundToMm(base.y) }, kind: 'grid' };
  }
  if (anchor) {
    return { point: applyOrthoSnap(anchor, res.point, orthoSnap), kind: 'grid' };
  }
  return { point: res.point, kind: 'grid' };
}

export interface OpeningSnapPreview {
  wall: WallElement;
  offset: number;
  clampedOffset: number;
  projected: Point2D;
  clampedPoint: Point2D;
  dist: number;
  canFit: boolean;
  defaultWidth: number;
}

export function findNearestWallForOpening(
  worldPt: Point2D,
  walls: WallElement[],
  type: OpeningType = 'door',
  maxDist = 0.55,
  preferredWallId?: string,
  desiredWidth?: number
): OpeningSnapPreview | null {
  const defaultWidth = desiredWidth ?? (type === 'door' || type === 'arch' ? 0.9 : 1.4);

  const buildPreview = (wall: WallElement, proj: NonNullable<ReturnType<typeof projectPointOntoWall>>): OpeningSnapPreview => {
    const len = wallLength(wall);
    const canFit = len >= defaultWidth + 0.15;
    const clampedOffset = canFit
      ? roundToMm(Math.max(defaultWidth / 2 + 0.08, Math.min(len - defaultWidth / 2 - 0.08, proj.offsetFromStart)))
      : roundToMm(len / 2);
    const angle = wallAngle(wall);
    const clampedPoint = {
      x: roundToMm(wall.start.x + Math.cos(angle) * clampedOffset),
      y: roundToMm(wall.start.y + Math.sin(angle) * clampedOffset),
    };
    return {
      wall,
      offset: proj.offsetFromStart,
      clampedOffset,
      projected: proj.projected,
      clampedPoint,
      dist: proj.distance,
      canFit,
      defaultWidth,
    };
  };

  if (preferredWallId) {
    const preferred = walls.find((w) => w.id === preferredWallId);
    if (preferred) {
      const proj = projectPointOntoWall(worldPt, preferred);
      if (proj) {
        return buildPreview(preferred, proj);
      }
    }
  }

  let best: OpeningSnapPreview | null = null;
  for (const w of walls) {
    const proj = projectPointOntoWall(worldPt, w);
    if (proj && proj.distance < maxDist) {
      if (!best || proj.distance < best.dist) {
        best = buildPreview(w, proj);
      }
    }
  }
  return best;
}

export function polygonArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(sum) / 2;
}

export function polygonSignedArea(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return sum / 2;
}

export function polygonPerimeter(points: Point2D[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    total += distance2D(points[i], points[(i + 1) % points.length]);
  }
  return total;
}

export function polygonCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length >= 3) {
    // True area-weighted shoelace centroid (invariant to extra collinear T-junction vertices)
    let twiceArea = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < points.length; i++) {
      const p1 = points[i];
      const p2 = points[(i + 1) % points.length];
      const cross = p1.x * p2.y - p2.x * p1.y;
      twiceArea += cross;
      cx += (p1.x + p2.x) * cross;
      cy += (p1.y + p2.y) * cross;
    }
    if (Math.abs(twiceArea) > 1e-6) {
      return { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) };
    }
  }
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  return { x: cx / points.length, y: cy / points.length };
}

function segmentIntersectionParams(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): { t: number; u: number; point: Point2D } | null {
  const rdx = a2.x - a1.x;
  const rdy = a2.y - a1.y;
  const sdx = b2.x - b1.x;
  const sdy = b2.y - b1.y;
  const denom = rdx * sdy - rdy * sdx;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const t = (qpx * sdy - qpy * sdx) / denom;
  const u = (qpx * rdy - qpy * rdx) / denom;
  if (t > 0 && t < 1 && u > 0 && u < 1) {
    return {
      t,
      u,
      point: {
        x: a1.x + t * rdx,
        y: a1.y + t * rdy,
      },
    };
  }
  return null;
}

/**
 * Splits walls at T-junctions and X-intersections, prunes dead-end stub walls,
 * and extracts minimal bounded planar faces (rooms).
 * Preserves existing room names/materials when centroids match closely.
 */
export function detectClosedRooms(
  walls: WallElement[],
  existingRooms: RoomSpace[] = [],
  defaultFloorMaterialId = 'mat-floor-wood'
): RoomSpace[] {
  if (walls.length < 3) return [];

  const EPS = 0.03; // 3cm vertex merge tolerance
  const vertices: Point2D[] = [];

  const findOrAddVertex = (p: Point2D): number => {
    for (let i = 0; i < vertices.length; i++) {
      if (distance2D(vertices[i], p) <= EPS) return i;
    }
    vertices.push({ x: roundToMm(p.x), y: roundToMm(p.y) });
    return vertices.length - 1;
  };

  // Collect all split points along each wall (endpoints + T-junctions + X-intersections)
  const rawSegments: Array<[number, number]> = [];
  for (const w of walls) {
    const wLen = wallLength(w);
    if (wLen < EPS) continue;

    const splitPoints: Array<{ t: number; p: Point2D }> = [
      { t: 0, p: w.start },
      { t: 1, p: w.end },
    ];

    for (const other of walls) {
      if (other.id === w.id) continue;
      // 1. T-junction splits (endpoints of other wall landing on interior of w)
      for (const candidate of [other.start, other.end]) {
        const proj = projectPointOntoWall(candidate, w);
        if (
          proj &&
          proj.distance <= EPS &&
          proj.t * wLen > EPS &&
          (1 - proj.t) * wLen > EPS
        ) {
          splitPoints.push({ t: proj.t, p: proj.projected });
        }
      }
      // 2. X-intersection splits (proper crossing of two walls)
      const hit = segmentIntersectionParams(w.start, w.end, other.start, other.end);
      if (hit) {
        const otherLen = wallLength(other);
        if (
          hit.t * wLen > EPS &&
          (1 - hit.t) * wLen > EPS &&
          hit.u * otherLen > EPS &&
          (1 - hit.u) * otherLen > EPS
        ) {
          splitPoints.push({ t: hit.t, p: hit.point });
        }
      }
    }

    splitPoints.sort((a, b) => a.t - b.t);
    for (let i = 0; i < splitPoints.length - 1; i++) {
      const aIdx = findOrAddVertex(splitPoints[i].p);
      const bIdx = findOrAddVertex(splitPoints[i + 1].p);
      if (aIdx !== bIdx) {
        rawSegments.push([aIdx, bIdx]);
      }
    }
  }

  // Deduplicate undirected edges
  const edgeSet = new Set<string>();
  const adjacency = new Map<number, number[]>();
  const addNeighbor = (u: number, v: number) => {
    const arr = adjacency.get(u) ?? [];
    if (!arr.includes(v)) arr.push(v);
    adjacency.set(u, arr);
  };

  for (const [u, v] of rawSegments) {
    const key = u < v ? `${u}-${v}` : `${v}-${u}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      addNeighbor(u, v);
      addNeighbor(v, u);
    }
  }

  // Iteratively prune degree-1 vertices (stub / dead-end partition walls)
  // so open-ended interior partitions do not break surrounding closed room detection.
  const pruneQueue: number[] = [];
  for (const [u, neighbors] of adjacency.entries()) {
    if (neighbors.length <= 1) {
      pruneQueue.push(u);
    }
  }
  while (pruneQueue.length > 0) {
    const u = pruneQueue.pop()!;
    const neighbors = adjacency.get(u);
    if (!neighbors || neighbors.length > 1) continue;
    adjacency.delete(u);
    for (const v of neighbors) {
      const vNeighbors = adjacency.get(v);
      if (!vNeighbors) continue;
      const idx = vNeighbors.indexOf(u);
      if (idx !== -1) vNeighbors.splice(idx, 1);
      if (vNeighbors.length <= 1) {
        pruneQueue.push(v);
      }
    }
  }

  // Sort outgoing neighbors counter-clockwise by angle
  for (const [u, neighbors] of adjacency.entries()) {
    const p = vertices[u];
    neighbors.sort((a, b) => {
      const angA = Math.atan2(vertices[a].y - p.y, vertices[a].x - p.x);
      const angB = Math.atan2(vertices[b].y - p.y, vertices[b].x - p.x);
      return angA - angB;
    });
  }

  // Half-edge minimal face walk
  const visitedHalfEdges = new Set<string>();
  const faces: Point2D[][] = [];

  for (const [u, neighbors] of adjacency.entries()) {
    for (const v of neighbors) {
      const startKey = `${u}->${v}`;
      if (visitedHalfEdges.has(startKey)) continue;

      const cycle: number[] = [];
      let currU = u;
      let currV = v;
      let guard = 0;

      while (guard < 64) {
        guard++;
        const heKey = `${currU}->${currV}`;
        if (visitedHalfEdges.has(heKey)) break;
        visitedHalfEdges.add(heKey);
        cycle.push(currU);

        const nextNeighbors = adjacency.get(currV);
        if (!nextNeighbors || nextNeighbors.length < 2) {
          cycle.length = 0;
          break;
        }
        const incomingIdx = nextNeighbors.indexOf(currU);
        if (incomingIdx === -1) {
          cycle.length = 0;
          break;
        }
        // Take the sharpest clockwise / next turn to trace minimal interior faces
        const nextIdx = (incomingIdx - 1 + nextNeighbors.length) % nextNeighbors.length;
        const nextW = nextNeighbors[nextIdx];
        currU = currV;
        currV = nextW;
        if (currU === u && currV === v) {
          break;
        }
      }

      if (cycle.length >= 3 && currU === u && currV === v) {
        const poly = cycle.map((idx) => vertices[idx]);
        // Keep interior faces (positive signed area in standard orientation, ignore huge outer boundary)
        const signed = polygonSignedArea(poly);
        if (signed > 0.4) {
          faces.push(poly);
        }
      }
    }
  }

  // Convert detected faces to RoomSpace, preserving existing room names when centroids match
  const usedExisting = new Set<string>();
  return faces.map((poly, index) => {
    const centroid = polygonCentroid(poly);
    let matched: RoomSpace | undefined;
    let minD = 0.8;
    for (const existing of existingRooms) {
      if (usedExisting.has(existing.id)) continue;
      const d = distance2D(centroid, polygonCentroid(existing.polygon));
      if (d < minD) {
        minD = d;
        matched = existing;
      }
    }
    if (matched) {
      usedExisting.add(matched.id);
      return {
        ...matched,
        polygon: poly,
        autoDetected: true,
      };
    }
    return {
      id: `room-auto-${index + 1}`,
      name: `Phòng ${index + 1}`,
      polygon: poly,
      floorMaterialId: defaultFloorMaterialId,
      autoDetected: true,
    };
  });
}

export interface WallSolidBox {
  /** Local horizontal start along wall (meters from wall.start) */
  xStart: number;
  /** Local horizontal end along wall (meters from wall.start) */
  xEnd: number;
  /** Bottom elevation from floor (meters) */
  yBottom: number;
  /** Top elevation from floor (meters) */
  yTop: number;
}

/**
 * Splits a wall into exact solid rectangular boxes around its doors & windows
 * so 3D rendering produces real open cutouts without fragile CSG boolean artifacts.
 */
export function computeWallSolidBoxes(
  wall: WallElement,
  wallOpenings: OpeningElement[]
): WallSolidBox[] {
  const len = wallLength(wall);
  if (len < 0.01) return [];

  // Clamp and sort openings along wall length
  const valid = wallOpenings
    .map((op) => {
      const half = op.width / 2;
      const left = Math.max(0.02, op.offsetFromStart - half);
      const right = Math.min(len - 0.02, op.offsetFromStart + half);
      const bottom = Math.max(0, op.sillHeight);
      const top = Math.min(wall.height, op.sillHeight + op.height);
      return { left, right, bottom, top };
    })
    .filter((o) => o.right - o.left > 0.05 && o.top - o.bottom > 0.05)
    .sort((a, b) => a.left - b.left);

  if (valid.length === 0) {
    return [{ xStart: 0, xEnd: len, yBottom: 0, yTop: wall.height }];
  }

  const boxes: WallSolidBox[] = [];
  let cursor = 0;

  for (const op of valid) {
    const opLeft = Math.max(cursor, op.left);
    if (opLeft > cursor + 0.005) {
      boxes.push({ xStart: cursor, xEnd: opLeft, yBottom: 0, yTop: wall.height });
    }
    if (op.right > opLeft + 0.005) {
      // Sill below window
      if (op.bottom > 0.01) {
        boxes.push({ xStart: opLeft, xEnd: op.right, yBottom: 0, yTop: op.bottom });
      }
      // Header lintel above door/window
      if (op.top < wall.height - 0.01) {
        boxes.push({ xStart: opLeft, xEnd: op.right, yBottom: op.top, yTop: wall.height });
      }
      cursor = op.right;
    }
  }

  if (cursor < len - 0.005) {
    boxes.push({ xStart: cursor, xEnd: len, yBottom: 0, yTop: wall.height });
  }

  return boxes;
}
