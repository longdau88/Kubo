import type { FloorLevel, Point2D } from '../schema/kuboSchema';
import { roundToMm } from '../geometry/geometryEngine';

export interface AutoRouteResult {
  points: Point2D[];
  totalLengthMeters: number;
  bendCount: number;
  avoidedObstacles: boolean;
}

interface GridCell {
  gx: number;
  gy: number;
}

function pointToSegmentDistSq(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return (p.x - projX) ** 2 + (p.y - projY) ** 2;
}

function simplifyCollinear(pts: Point2D[]): Point2D[] {
  if (pts.length <= 2) return pts;
  const out: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const cross = (curr.x - prev.x) * (next.y - curr.y) - (curr.y - prev.y) * (next.x - curr.x);
    if (Math.abs(cross) > 1e-4) {
      out.push(curr);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Computes an orthogonal (90-degree Manhattan) A* cable tray route on a floor plan
 * while avoiding structural columns/shafts and minimizing total bends & length.
 */
export function computeOrthogonalCableTrayRoute(
  floor: FloorLevel,
  start: Point2D,
  goal: Point2D,
  gridStep = 0.4
): AutoRouteResult {
  const step = Math.max(0.2, Math.min(1.0, gridStep));

  // Compute bounding box covering start, goal, and all floor geometry + margin
  let minX = Math.min(start.x, goal.x) - 2.0;
  let maxX = Math.max(start.x, goal.x) + 2.0;
  let minY = Math.min(start.y, goal.y) - 2.0;
  let maxY = Math.max(start.y, goal.y) + 2.0;

  for (const w of floor.walls) {
    minX = Math.min(minX, w.start.x - 1, w.end.x - 1);
    maxX = Math.max(maxX, w.start.x + 1, w.end.x + 1);
    minY = Math.min(minY, w.start.y - 1, w.end.y - 1);
    maxY = Math.max(maxY, w.start.y + 1, w.end.y + 1);
  }

  const cols = Math.min(120, Math.max(8, Math.ceil((maxX - minX) / step) + 1));
  const rows = Math.min(120, Math.max(8, Math.ceil((maxY - minY) / step) + 1));
  const realStepX = (maxX - minX) / (cols - 1);
  const realStepY = (maxY - minY) / (rows - 1);

  const toGrid = (p: Point2D): GridCell => ({
    gx: Math.max(0, Math.min(cols - 1, Math.round((p.x - minX) / realStepX))),
    gy: Math.max(0, Math.min(rows - 1, Math.round((p.y - minY) / realStepY))),
  });
  const toWorld = (c: GridCell): Point2D => ({
    x: roundToMm(minX + c.gx * realStepX),
    y: roundToMm(minY + c.gy * realStepY),
  });

  const sCell = toGrid(start);
  const gCell = toGrid(goal);
  const key = (gx: number, gy: number) => gy * cols + gx;

  // Mark blocked cells: structural columns/shafts (high penalty) & wall crossings (soft penalty so tray can still pass via sleeve if enclosed)
  const structures = (floor.structures ?? []).filter(
    (s) => s.phase !== 'demolish' && s.type !== 'beam'
  );
  const walls = floor.walls.filter((w) => w.phase !== 'demolish');

  const cellCost = (gx: number, gy: number): number => {
    if ((gx === sCell.gx && gy === sCell.gy) || (gx === gCell.gx && gy === gCell.gy)) {
      return 1;
    }
    const wp = toWorld({ gx, gy });
    for (const s of structures) {
      const hw = s.width / 2 + 0.18;
      const hd = s.depth / 2 + 0.18;
      if (Math.abs(wp.x - s.position.x) <= hw && Math.abs(wp.y - s.position.y) <= hd) {
        return Infinity; // hard obstacle (column/shaft)
      }
    }
    for (const w of walls) {
      const dSq = pointToSegmentDistSq(wp, w.start, w.end);
      const rad = w.thickness / 2 + 0.12;
      if (dSq <= rad * rad) {
        return 14; // strong preference to avoid crossing walls unnecessarily
      }
    }
    return 1;
  };

  // A* with bend penalty
  const openSet = new Set<number>([key(sCell.gx, sCell.gy)]);
  const cameFrom = new Map<number, number>();
  const dirFrom = new Map<number, number>(); // 0:N,1:E,2:S,3:W
  const gScore = new Map<number, number>([[key(sCell.gx, sCell.gy), 0]]);
  const fScore = new Map<number, number>([
    [key(sCell.gx, sCell.gy), Math.abs(gCell.gx - sCell.gx) + Math.abs(gCell.gy - sCell.gy)],
  ]);

  const dirs = [
    { dx: 0, dy: -1, id: 0 },
    { dx: 1, dy: 0, id: 1 },
    { dx: 0, dy: 1, id: 2 },
    { dx: -1, dy: 0, id: 3 },
  ];

  const goalKey = key(gCell.gx, gCell.gy);
  let found = false;
  let iterations = 0;

  while (openSet.size > 0 && iterations < 12000) {
    iterations += 1;
    let current = -1;
    let bestF = Infinity;
    for (const node of openSet) {
      const f = fScore.get(node) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = node;
      }
    }
    if (current === -1) break;
    if (current === goalKey) {
      found = true;
      break;
    }

    openSet.delete(current);
    const cx = current % cols;
    const cy = Math.floor(current / cols);
    const prevDir = dirFrom.get(current);

    for (const d of dirs) {
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const stepCost = cellCost(nx, ny);
      if (!Number.isFinite(stepCost)) continue;

      const bendPenalty = prevDir !== undefined && prevDir !== d.id ? 0.65 : 0;
      const tentativeG = (gScore.get(current) ?? Infinity) + stepCost + bendPenalty;
      const nKey = key(nx, ny);
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current);
        dirFrom.set(nKey, d.id);
        gScore.set(nKey, tentativeG);
        const h = Math.abs(gCell.gx - nx) + Math.abs(gCell.gy - ny);
        fScore.set(nKey, tentativeG + h);
        openSet.add(nKey);
      }
    }
  }

  let worldPts: Point2D[];
  if (found) {
    const rev: Point2D[] = [];
    let cur: number | undefined = goalKey;
    while (cur !== undefined) {
      const gx = cur % cols;
      const gy = Math.floor(cur / cols);
      rev.push(toWorld({ gx, gy }));
      cur = cameFrom.get(cur);
    }
    rev.reverse();
    rev[0] = { x: roundToMm(start.x), y: roundToMm(start.y) };
    rev[rev.length - 1] = { x: roundToMm(goal.x), y: roundToMm(goal.y) };
    worldPts = simplifyCollinear(rev);
  } else {
    // Fallback clean L-shape orthogonal route
    worldPts = simplifyCollinear([
      { x: roundToMm(start.x), y: roundToMm(start.y) },
      { x: roundToMm(goal.x), y: roundToMm(start.y) },
      { x: roundToMm(goal.x), y: roundToMm(goal.y) },
    ]);
  }

  let totalLengthMeters = 0;
  for (let i = 0; i < worldPts.length - 1; i++) {
    totalLengthMeters += Math.hypot(
      worldPts[i + 1].x - worldPts[i].x,
      worldPts[i + 1].y - worldPts[i].y
    );
  }

  return {
    points: worldPts,
    totalLengthMeters: roundToMm(totalLengthMeters),
    bendCount: Math.max(0, worldPts.length - 2),
    avoidedObstacles: found,
  };
}
