import * as THREE from 'three';
import {
  distance2D,
  roundToMm,
  wallLength,
} from '../geometry/geometryEngine';
import type { OpeningType, Point2D } from '../schema/kuboSchema';
import type {
  RawRoomScanPayload,
  RawScannedOpening,
  RawScannedWall,
} from './roomScanNormalizer';

export interface ArCameraPose {
  /** World X position of the camera in meters */
  x: number;
  /** Camera height above floor (eye level) in meters (default ~1.55m) */
  y: number;
  /** World Z position of the camera in meters (corresponds to 2D plan Y) */
  z: number;
  /** Horizontal heading in radians (0 = looking along -Z / North, +PI/2 = looking along -X / West in Three.js Y-up) */
  yawRad: number;
  /** Vertical tilt in radians (0 = horizon, negative = looking down toward floor) */
  pitchRad: number;
  /** Roll tilt in radians */
  rollRad: number;
  /** Vertical field of view in degrees (smartphone back camera ~62°) */
  fovDeg: number;
}

export interface ArScannedWall {
  id: string;
  start: Point2D;
  end: Point2D;
  height: number;
  thickness: number;
}

export interface ArScannedOpening {
  id: string;
  wallId: string;
  type: Extract<OpeningType, 'door' | 'window'>;
  offsetFromStart: number;
  width: number;
  height: number;
  sillHeight: number;
}

export interface ArFloorHitResult {
  hit: boolean;
  /** Hit point on floor plane (x = world X, y = world Z) */
  point: Point2D | null;
  /** Horizontal distance from camera to hit point in meters */
  distanceM: number;
  /** Whether the hit point magnetically snapped to an existing corner or close-loop corner */
  snappedCorner: Point2D | null;
  /** True when snapping back to the current chain start corner to close a room */
  closesLoop: boolean;
  /** Reason if hit === false */
  reason?: 'look_down' | 'too_far';
}

export interface ArWallHitResult {
  wall: ArScannedWall;
  point2D: Point2D;
  hitY: number;
  offsetFromStart: number;
  distanceM: number;
}

export interface ArSessionState {
  walls: ArScannedWall[];
  openings: ArScannedOpening[];
  /** Current chain anchor point (last placed corner) */
  activeAnchor: Point2D | null;
  /** First corner of the current open chain (used for magnetic room closure) */
  chainStart: Point2D | null;
  /** Number of segments in current chain */
  chainSegmentCount: number;
}

export function createInitialArSession(): ArSessionState {
  return {
    walls: [],
    openings: [],
    activeAnchor: null,
    chainStart: null,
    chainSegmentCount: 0,
  };
}

/**
 * Builds a Three.js ray from camera pose & normalized screen coordinates (ndcX, ndcY in [-1, 1]).
 * (0, 0) corresponds to the exact center reticle of the camera viewfinder.
 */
export function buildRayFromArPose(
  pose: ArCameraPose,
  aspect: number,
  ndcX = 0,
  ndcY = 0
): THREE.Ray {
  const cam = new THREE.PerspectiveCamera(pose.fovDeg, Math.max(0.2, aspect), 0.05, 100);
  cam.position.set(pose.x, pose.y, pose.z);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(pose.pitchRad, pose.yawRad, pose.rollRad);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();

  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
  return rc.ray.clone();
}

/**
 * Converts browser DeviceOrientationEvent (alpha, beta, gamma) into Three.js YXZ camera Euler angles.
 * Accounts for portrait vs landscape screen rotation and a user-calibrated zeroYawRad offset.
 */
export function deviceOrientationToPoseEuler(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientationDeg = 0,
  zeroYawRad = 0
): { yawRad: number; pitchRad: number; rollRad: number } {
  const zee = new THREE.Vector3(0, 0, 1);
  const euler = new THREE.Euler();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X (phone upright)

  const alpha = THREE.MathUtils.degToRad(alphaDeg);
  const beta = THREE.MathUtils.degToRad(betaDeg);
  const gamma = THREE.MathUtils.degToRad(gammaDeg);
  const orient = THREE.MathUtils.degToRad(screenOrientationDeg);

  euler.set(beta, alpha, -gamma, 'YXZ');
  const q = new THREE.Quaternion().setFromEuler(euler);
  q.multiply(q1);
  q.multiply(q0.setFromAxisAngle(zee, -orient));

  const out = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  return {
    yawRad: out.y - zeroYawRad,
    pitchRad: Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.45, out.x)),
    rollRad: Math.max(-0.5, Math.min(0.5, out.z)),
  };
}

/**
 * Intersects the camera ray (center reticle or tapped screen pixel) with the physical floor plane y = 0.
 * Optionally snaps magnetically to existing wall corners or closes the active room loop.
 */
export function raycastPoseToFloorPlane(
  pose: ArCameraPose,
  aspect: number,
  options: {
    ndcX?: number;
    ndcY?: number;
    existingCorners?: Point2D[];
    chainStart?: Point2D | null;
    chainSegmentCount?: number;
    activeAnchor?: Point2D | null;
    orthoSnap?: boolean;
    snapToleranceM?: number;
    maxDistanceM?: number;
  } = {}
): ArFloorHitResult {
  const {
    ndcX = 0,
    ndcY = 0,
    existingCorners = [],
    chainStart = null,
    chainSegmentCount = 0,
    activeAnchor = null,
    orthoSnap = false,
    snapToleranceM = 0.42,
    maxDistanceM = 22.0,
  } = options;

  const ray = buildRayFromArPose(pose, aspect, ndcX, ndcY);

  // Must point downward enough to hit floor plane y = 0
  if (ray.direction.y >= -0.04) {
    return {
      hit: false,
      point: null,
      distanceM: 0,
      snappedCorner: null,
      closesLoop: false,
      reason: 'look_down',
    };
  }

  const t = -ray.origin.y / ray.direction.y;
  if (!Number.isFinite(t) || t <= 0.2) {
    return {
      hit: false,
      point: null,
      distanceM: 0,
      snappedCorner: null,
      closesLoop: false,
      reason: 'look_down',
    };
  }

  const hitX = ray.origin.x + ray.direction.x * t;
  const hitZ = ray.origin.z + ray.direction.z * t;
  const distM = Math.hypot(hitX - pose.x, hitZ - pose.z);

  if (distM > maxDistanceM) {
    return {
      hit: false,
      point: null,
      distanceM: distM,
      snappedCorner: null,
      closesLoop: false,
      reason: 'too_far',
    };
  }

  let pt: Point2D = { x: roundToMm(hitX), y: roundToMm(hitZ) };

  // Optional 90°/45° orthogonal guide relative to activeAnchor
  if (orthoSnap && activeAnchor) {
    const dx = pt.x - activeAnchor.x;
    const dy = pt.y - activeAnchor.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen > 0.25) {
      const ang = Math.atan2(dy, dx);
      const snappedAng = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(ang - snappedAng) < 0.2) {
        pt = {
          x: roundToMm(activeAnchor.x + Math.cos(snappedAng) * segLen),
          y: roundToMm(activeAnchor.y + Math.sin(snappedAng) * segLen),
        };
      }
    }
  }

  // 1. Highest priority: close the current room loop when returning near chainStart (after >= 2 segments)
  if (chainStart && chainSegmentCount >= 2 && distance2D(pt, chainStart) <= snapToleranceM) {
    return {
      hit: true,
      point: { ...chainStart },
      distanceM: Math.hypot(chainStart.x - pose.x, chainStart.y - pose.z),
      snappedCorner: { ...chainStart },
      closesLoop: true,
    };
  }

  // 2. Snap to any existing wall corner for watertight T/L joins
  let closestCorner: Point2D | null = null;
  let closestDist = snapToleranceM;
  for (const c of existingCorners) {
    const d = distance2D(pt, c);
    if (d < closestDist) {
      closestDist = d;
      closestCorner = c;
    }
  }
  if (closestCorner) {
    return {
      hit: true,
      point: { ...closestCorner },
      distanceM: Math.hypot(closestCorner.x - pose.x, closestCorner.y - pose.z),
      snappedCorner: { ...closestCorner },
      closesLoop: false,
    };
  }

  return {
    hit: true,
    point: pt,
    distanceM: roundToMm(distM),
    snappedCorner: null,
    closesLoop: false,
  };
}

/**
 * Intersects the camera ray with already-scanned vertical 3D walls to place Doors & Windows in AR.
 */
export function raycastPoseToScannedWall(
  pose: ArCameraPose,
  aspect: number,
  walls: ArScannedWall[],
  ndcX = 0,
  ndcY = 0
): ArWallHitResult | null {
  if (walls.length === 0) return null;
  const ray = buildRayFromArPose(pose, aspect, ndcX, ndcY);

  let best: ArWallHitResult | null = null;

  for (const w of walls) {
    const len = wallLength(w);
    if (len < 0.3) continue;

    // Wall plane normal in XZ
    const ux = (w.end.x - w.start.x) / len;
    const uz = (w.end.y - w.start.y) / len;
    const nx = -uz;
    const nz = ux;

    const denom = ray.direction.x * nx + ray.direction.z * nz;
    if (Math.abs(denom) < 1e-5) continue;

    const numer = (w.start.x - ray.origin.x) * nx + (w.start.y - ray.origin.z) * nz;
    const rayT = numer / denom;
    if (rayT <= 0.25 || rayT > 25) continue;

    const hx = ray.origin.x + ray.direction.x * rayT;
    const hy = ray.origin.y + ray.direction.y * rayT;
    const hz = ray.origin.z + ray.direction.z * rayT;

    if (hy < -0.1 || hy > w.height + 0.1) continue;

    const along = (hx - w.start.x) * ux + (hz - w.start.y) * uz;
    if (along < 0.05 || along > len - 0.05) continue;

    if (!best || rayT < best.distanceM) {
      best = {
        wall: w,
        point2D: { x: roundToMm(hx), y: roundToMm(hz) },
        hitY: roundToMm(Math.max(0, Math.min(w.height, hy))),
        offsetFromStart: roundToMm(along),
        distanceM: roundToMm(rayT),
      };
    }
  }

  return best;
}

/**
 * Appends a newly tapped floor corner to the active AR scan session.
 * Automatically connects from activeAnchor, closes room loop if snapped to chainStart,
 * and avoids degenerate <0.2m walls.
 */
export function appendCornerToArSession(
  session: ArSessionState,
  point: Point2D,
  options: {
    ceilingHeight: number;
    thickness?: number;
    closesLoop?: boolean;
  }
): { next: ArSessionState; createdWall: ArScannedWall | null; closedRoom: boolean } {
  const { ceilingHeight, thickness = 0.15, closesLoop = false } = options;
  const cleanPt: Point2D = { x: roundToMm(point.x), y: roundToMm(point.y) };

  if (!session.activeAnchor) {
    return {
      next: {
        ...session,
        activeAnchor: cleanPt,
        chainStart: cleanPt,
        chainSegmentCount: 0,
      },
      createdWall: null,
      closedRoom: false,
    };
  }

  const segLen = distance2D(session.activeAnchor, cleanPt);
  if (segLen < 0.2) {
    return { next: session, createdWall: null, closedRoom: false };
  }

  const newWall: ArScannedWall = {
    id: `ar-w-${Date.now()}-${session.walls.length + 1}`,
    start: { ...session.activeAnchor },
    end: cleanPt,
    height: ceilingHeight,
    thickness,
  };

  const didClose =
    closesLoop ||
    (session.chainStart !== null &&
      session.chainSegmentCount >= 2 &&
      distance2D(cleanPt, session.chainStart) <= 0.15);

  return {
    next: {
      ...session,
      walls: [...session.walls, newWall],
      activeAnchor: didClose ? null : cleanPt,
      chainStart: didClose ? null : session.chainStart,
      chainSegmentCount: didClose ? 0 : session.chainSegmentCount + 1,
    },
    createdWall: newWall,
    closedRoom: didClose,
  };
}

/**
 * Samples high-contrast structural edges from a live camera RGBA frame and back-projects them
 * into 3D space (hitting scanned walls, the floor plane, or a nominal depth surface) to drive
 * a real-time LiDAR-like scan point cloud inside the camera viewfinder.
 */
export function sampleVideoEdgesTo3DPoints(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  pose: ArCameraPose,
  walls: ArScannedWall[],
  options: {
    maxPoints?: number;
    edgeThreshold?: number;
    defaultWallDepthM?: number;
  } = {}
): Array<{ x: number; y: number; z: number; confidence: number }> {
  const { maxPoints = 90, edgeThreshold = 42, defaultWallDepthM = 3.2 } = options;
  if (width < 8 || height < 8 || rgba.length < width * height * 4) return [];

  const aspect = width / height;
  const cam = new THREE.PerspectiveCamera(pose.fovDeg, aspect, 0.05, 80);
  cam.position.set(pose.x, pose.y, pose.z);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(pose.pitchRad, pose.yawRad, pose.rollRad);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();

  const rc = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const luma = (px: number, py: number): number => {
    const idx = (py * width + px) * 4;
    return rgba[idx] * 0.299 + rgba[idx + 1] * 0.587 + rgba[idx + 2] * 0.114;
  };

  const candidates: Array<{ px: number; py: number; mag: number }> = [];
  const step = Math.max(2, Math.floor(Math.min(width, height) / 36));

  for (let py = step; py < height - step; py += step) {
    for (let px = step; px < width - step; px += step) {
      const gx = luma(px + 1, py) - luma(px - 1, py);
      const gy = luma(px, py + 1) - luma(px, py - 1);
      const mag = Math.abs(gx) + Math.abs(gy);
      if (mag >= edgeThreshold) {
        candidates.push({ px, py, mag });
      }
    }
  }

  // Sort strongest structural edges first
  candidates.sort((a, b) => b.mag - a.mag);
  const picked = candidates.slice(0, maxPoints);
  const out: Array<{ x: number; y: number; z: number; confidence: number }> = [];

  for (const c of picked) {
    ndc.x = (c.px / width) * 2 - 1;
    ndc.y = -(c.py / height) * 2 + 1;
    rc.setFromCamera(ndc, cam);
    const ray = rc.ray;

    // 1. Check hit on any already-scanned wall plane first
    let bestT = Infinity;
    let bestY = 0;
    for (const w of walls) {
      const len = wallLength(w);
      if (len < 0.3) continue;
      const ux = (w.end.x - w.start.x) / len;
      const uz = (w.end.y - w.start.y) / len;
      const nx = -uz;
      const nz = ux;
      const denom = ray.direction.x * nx + ray.direction.z * nz;
      if (Math.abs(denom) < 1e-5) continue;
      const t = ((w.start.x - ray.origin.x) * nx + (w.start.y - ray.origin.z) * nz) / denom;
      if (t <= 0.3 || t >= bestT || t > 18) continue;
      const hy = ray.origin.y + ray.direction.y * t;
      if (hy < 0 || hy > w.height) continue;
      const hx = ray.origin.x + ray.direction.x * t;
      const hz = ray.origin.z + ray.direction.z * t;
      const along = (hx - w.start.x) * ux + (hz - w.start.y) * uz;
      if (along >= 0 && along <= len) {
        bestT = t;
        bestY = hy;
      }
    }

    if (Number.isFinite(bestT)) {
      out.push({
        x: ray.origin.x + ray.direction.x * bestT,
        y: bestY,
        z: ray.origin.z + ray.direction.z * bestT,
        confidence: 1.0,
      });
      continue;
    }

    // 2. Otherwise intersect floor plane if ray points downward
    if (ray.direction.y < -0.1) {
      const floorT = -ray.origin.y / ray.direction.y;
      if (floorT > 0.5 && floorT < 10.0) {
        out.push({
          x: ray.origin.x + ray.direction.x * floorT,
          y: 0.02,
          z: ray.origin.z + ray.direction.z * floorT,
          confidence: 0.75,
        });
        continue;
      }
    }

    // 3. Fallback: project onto nominal room envelope distance (creates live spatial depth feedback)
    const fallbackT = defaultWallDepthM;
    const fy = ray.origin.y + ray.direction.y * fallbackT;
    if (fy >= 0.05 && fy <= 4.5) {
      out.push({
        x: ray.origin.x + ray.direction.x * fallbackT,
        y: fy,
        z: ray.origin.z + ray.direction.z * fallbackT,
        confidence: 0.45,
      });
    }
  }

  return out;
}

/**
 * Converts live AR scanned walls & openings into a RawRoomScanPayload compatible with RoomScanNormalizer.
 */
export function buildRawScanPayloadFromArSession(
  walls: ArScannedWall[],
  openings: ArScannedOpening[],
  ceilingHeight: number,
  label = 'Mặt bằng quét AR Camera 3D'
): RawRoomScanPayload | null {
  if (walls.length === 0) return null;

  const wallMap = new Map(walls.map((w) => [w.id, w]));
  const rawWalls: RawScannedWall[] = walls.map((w) => ({
    id: w.id,
    start: { ...w.start },
    end: { ...w.end },
    height: w.height,
    thickness: w.thickness,
  }));

  const rawOpenings: RawScannedOpening[] = [];
  let doorIdx = 1;
  let winIdx = 1;
  for (const op of openings) {
    const host = wallMap.get(op.wallId);
    if (!host) continue;
    const len = wallLength(host);
    if (len < 0.3) continue;
    const t = Math.max(0.05, Math.min(0.95, op.offsetFromStart / len));
    const center: Point2D = {
      x: roundToMm(host.start.x + (host.end.x - host.start.x) * t),
      y: roundToMm(host.start.y + (host.end.y - host.start.y) * t),
    };
    rawOpenings.push({
      id: op.id,
      type: op.type,
      center,
      width: op.width,
      height: op.height,
      sillHeight: op.sillHeight,
      label: op.type === 'door' ? `Cửa đi D${doorIdx++}` : `Cửa sổ W${winIdx++}`,
    });
  }

  return {
    source: 'web_camera_ar',
    label,
    capturedAt: new Date().toISOString(),
    defaultCeilingHeight: ceilingHeight,
    walls: rawWalls,
    openings: rawOpenings,
  };
}
