import type { FloorLevel, Point2D, Point3D } from '../schema/kuboSchema';
import { getCableTrayPath3D } from '../mep/cableTrayCatalog';

export const WALKER_RADIUS = 0.23;
export const WALKER_HEIGHT = 1.72;
export const WALKER_EYE_HEIGHT = 1.62;
export const MAX_WALK_STEP_HEIGHT = 1.2;

export interface WalkSpawnPoint {
  x: number;
  z: number;
  floorY: number;
}

export function isPointInsidePolygon(point: Point2D, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function getWalkSurfaceElevation(
  floor: FloorLevel,
  floorElevation: number,
  x: number,
  z: number
): number {
  const point = { x, y: z };
  let elevation = floorElevation;

  for (const room of floor.rooms) {
    const height = room.raisedFloorHeight ?? 0;
    if (height > 0.01 && isPointInsidePolygon(point, room.polygon)) {
      elevation = Math.max(elevation, floorElevation + height);
    }
  }

  for (const zone of floor.raisedFloors ?? []) {
    if (
      zone.phase !== 'demolish' &&
      zone.height > 0.01 &&
      isPointInsidePolygon(point, zone.polygon)
    ) {
      elevation = Math.max(elevation, floorElevation + zone.height);
    }
  }

  return elevation;
}

function isVerticalOverlap(bottom: number, top: number, floorY: number): boolean {
  return top > floorY + 0.04 && bottom < floorY + WALKER_HEIGHT;
}

function circleOverlapsRectangle(
  x: number,
  z: number,
  centerX: number,
  centerZ: number,
  width: number,
  depth: number,
  rotation: number,
  radius: number
): boolean {
  const dx = x - centerX;
  const dz = z - centerZ;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const localX = cos * dx + sin * dz;
  const localZ = -sin * dx + cos * dz;
  const nearestX = Math.max(-width / 2, Math.min(width / 2, localX));
  const nearestZ = Math.max(-depth / 2, Math.min(depth / 2, localZ));
  return Math.hypot(localX - nearestX, localZ - nearestZ) < radius;
}

function pointToSegmentDistanceXZ(
  x: number,
  z: number,
  start: Point3D,
  end: Point3D
): { distance: number; t: number } {
  const dx = end.x - start.x;
  const dz = end.y - start.y;
  const lengthSquared = dx * dx + dz * dz;
  const t =
    lengthSquared > 1e-8
      ? Math.max(0, Math.min(1, ((x - start.x) * dx + (z - start.y) * dz) / lengthSquared))
      : 0;
  return {
    distance: Math.hypot(x - (start.x + t * dx), z - (start.y + t * dz)),
    t,
  };
}

export function isWalkPositionBlocked(
  floor: FloorLevel,
  floorElevation: number,
  x: number,
  z: number,
  floorY: number,
  openDoorIds: ReadonlySet<string>
): boolean {
  const surfaceY = getWalkSurfaceElevation(floor, floorElevation, x, z);
  if (Math.abs(surfaceY - floorY) > MAX_WALK_STEP_HEIGHT) return true;
  const collisionFloorY = surfaceY;

  for (const wall of floor.walls) {
    if (wall.phase === 'demolish') continue;
    if (floorElevation + wall.height <= collisionFloorY + 0.04) continue;

    const vx = wall.end.x - wall.start.x;
    const vz = wall.end.y - wall.start.y;
    const lengthSquared = vx * vx + vz * vz;
    if (lengthSquared < 1e-8) continue;
    const t = Math.max(
      0,
      Math.min(1, ((x - wall.start.x) * vx + (z - wall.start.y) * vz) / lengthSquared)
    );
    const nearestX = wall.start.x + t * vx;
    const nearestZ = wall.start.y + t * vz;
    if (Math.hypot(x - nearestX, z - nearestZ) >= WALKER_RADIUS + wall.thickness / 2) continue;

    const offset = t * Math.sqrt(lengthSquared);
    const canPass = floor.openings.some((opening) => {
      if (opening.wallId !== wall.id) return false;
      const withinOpening =
        Math.abs(offset - opening.offsetFromStart) <= opening.width / 2 - WALKER_RADIUS;
      const fullHeight =
        opening.sillHeight <= collisionFloorY - floorElevation + 0.04 &&
        opening.sillHeight + opening.height >= collisionFloorY - floorElevation + WALKER_HEIGHT;
      return (
        withinOpening &&
        fullHeight &&
        (opening.type === 'arch' ||
          opening.variant === 'arch' ||
          (opening.type === 'door' && openDoorIds.has(opening.id)))
      );
    });
    if (!canPass) return true;
  }

  for (const item of floor.furniture ?? []) {
    if (item.phase === 'demolish') continue;
    const bottom = floorElevation + (item.elevationOffset ?? 0);
    if (!isVerticalOverlap(bottom, bottom + item.height, collisionFloorY)) continue;
    if (
      circleOverlapsRectangle(
        x,
        z,
        item.position.x,
        item.position.y,
        item.width,
        item.depth,
        item.rotation,
        WALKER_RADIUS
      )
    ) {
      return true;
    }
  }

  for (const item of floor.structures ?? []) {
    if (item.phase === 'demolish') continue;
    const bottom = floorElevation + item.elevationOffset;
    if (!isVerticalOverlap(bottom, bottom + item.height, collisionFloorY)) continue;
    const overlaps =
      item.shape === 'round'
        ? Math.hypot(x - item.position.x, z - item.position.y) <
          Math.max(item.width, item.depth) / 2 + WALKER_RADIUS
        : circleOverlapsRectangle(
            x,
            z,
            item.position.x,
            item.position.y,
            item.width,
            item.depth,
            item.rotation,
            WALKER_RADIUS
          );
    if (overlaps) return true;
  }

  for (const tray of floor.cableTrays ?? []) {
    if (tray.phase === 'demolish') continue;
    const path = getCableTrayPath3D(tray);
    for (let i = 1; i < path.length; i++) {
      const start = path[i - 1];
      const end = path[i];
      const nearest = pointToSegmentDistanceXZ(x, z, start, end);
      if (nearest.distance >= WALKER_RADIUS + tray.width / 2) continue;
      const isVerticalSegment = Math.hypot(end.x - start.x, end.y - start.y) < 1e-4;
      let lower: number;
      let upper: number;
      if (isVerticalSegment) {
        lower = floorElevation + Math.min(start.z, end.z);
        upper = floorElevation + Math.max(start.z, end.z) + tray.height;
      } else {
        const segZ = start.z + (end.z - start.z) * nearest.t;
        lower = floorElevation + segZ;
        upper = floorElevation + segZ + tray.height;
      }
      if (isVerticalOverlap(lower, upper, collisionFloorY)) return true;
    }

    for (const drop of tray.drops ?? []) {
      const lower = floorElevation + Math.min(tray.elevation, drop.targetElevation);
      const upper = floorElevation + Math.max(tray.elevation, drop.targetElevation) + tray.height;
      if (
        isVerticalOverlap(lower, upper, collisionFloorY) &&
        Math.hypot(x - drop.position.x, z - drop.position.y) < WALKER_RADIUS + tray.width / 2
      ) {
        return true;
      }
    }
  }

  return false;
}

export function findWalkSpawnPoint(
  floor: FloorLevel,
  floorElevation: number,
  point: Point2D,
  openDoorIds: ReadonlySet<string>
): WalkSpawnPoint | null {
  const offsets = [{ x: 0, z: 0 }];
  for (const distance of [0.35, 0.6, 0.9, 1.25, 1.7, 2.2]) {
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      offsets.push({ x: Math.cos(angle) * distance, z: Math.sin(angle) * distance });
    }
  }

  for (const offset of offsets) {
    const x = point.x + offset.x;
    const z = point.y + offset.z;
    const floorY = getWalkSurfaceElevation(floor, floorElevation, x, z);
    if (!isWalkPositionBlocked(floor, floorElevation, x, z, floorY, openDoorIds)) {
      return { x, z, floorY };
    }
  }

  return null;
}
