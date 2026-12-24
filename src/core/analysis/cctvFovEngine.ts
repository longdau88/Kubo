import type {
  InfraDeviceElement,
  Point2D,
  SiteMasterplan,
  SiteZoneBuilding,
} from '../schema/kuboSchema';
import { getInfraDeviceSpec } from '../site/siteInfraCatalog';
import { polygonArea, roundToMm } from '../geometry/geometryEngine';

export interface RaySample {
  angle: number;
  maxDistance: number;
  visibleDistance: number;
  endVisible: Point2D;
  endIdeal: Point2D;
  occluded: boolean;
  occluderName?: string;
}

export interface BlindSpotWedge {
  polygon: Point2D[];
  areaM2: number;
  occluderName?: string;
}

export interface CameraPpmZones {
  /** >= 250 PPM (Identification / ANPR license plate) */
  identificationMaxM: number;
  /** >= 125 PPM (Recognition) */
  recognitionMaxM: number;
  /** >= 62 PPM (Observation) */
  observationMaxM: number;
  /** >= 25 PPM (Detection) */
  detectionMaxM: number;
}

export interface CameraFovAnalysis {
  deviceId: string;
  code: string;
  name: string;
  position: Point2D;
  elevation: number;
  rotation: number;
  fovDeg: number;
  fovRange: number;
  horizontalResolutionPx: number;
  idealAreaM2: number;
  visibleAreaM2: number;
  blindSpotAreaM2: number;
  blindSpotPercent: number;
  visiblePolygon: Point2D[];
  idealPolygon: Point2D[];
  blindSpotWedges: BlindSpotWedge[];
  ppmZones: CameraPpmZones;
  occluderNames: string[];
  samples: RaySample[];
}

export interface SiteCctvAnalysisReport {
  cameras: CameraFovAnalysis[];
  totalCameraCount: number;
  totalIdealAreaM2: number;
  totalVisibleAreaM2: number;
  totalBlindSpotAreaM2: number;
  averageBlindSpotPercent: number;
  highBlindSpotCameraCount: number;
}

interface ObstacleSegment {
  a: Point2D;
  b: Point2D;
  height: number;
  name: string;
}

function raySegmentIntersectionDistance(
  origin: Point2D,
  dir: Point2D,
  a: Point2D,
  b: Point2D
): number | null {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const denom = dir.x * vy - dir.y * vx;
  if (Math.abs(denom) < 1e-9) return null;

  const qpx = a.x - origin.x;
  const qpy = a.y - origin.y;
  const t = (qpx * vy - qpy * vx) / denom;
  const u = (qpx * dir.y - qpy * dir.x) / denom;

  if (t > 0.05 && u >= 0 && u <= 1) {
    return t;
  }
  return null;
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function collectSiteObstacleSegments(
  site: SiteMasterplan,
  camera: InfraDeviceElement
): ObstacleSegment[] {
  const segments: ObstacleSegment[] = [];

  for (const zone of site.zones) {
    if (zone.phase === 'demolish' || zone.polygon.length < 3) continue;
    // If camera is mounted inside or on the wall of this zone, don't self-occlude immediately if dome camera inside
    const isCameraInside = pointInPolygon(camera.position, zone.polygon);
    if (isCameraInside && camera.type === 'dome_camera') continue;
    // If camera is mounted well above a low structure, it can see over it
    if (camera.elevationOffset > zone.heightMeters + 1.5) continue;

    for (let i = 0; i < zone.polygon.length; i++) {
      const a = zone.polygon[i];
      const b = zone.polygon[(i + 1) % zone.polygon.length];
      segments.push({
        a,
        b,
        height: zone.heightMeters,
        name: `${zone.code} (${zone.name})`,
      });
    }
  }

  for (const path of site.paths ?? []) {
    if (path.type !== 'fence' || path.phase === 'demolish' || path.points.length < 2) continue;
    if (camera.elevationOffset > path.height + 1.0) continue;
    const count = path.closed ? path.points.length : path.points.length - 1;
    for (let i = 0; i < count; i++) {
      const a = path.points[i];
      const b = path.points[(i + 1) % path.points.length];
      segments.push({
        a,
        b,
        height: path.height,
        name: path.name || 'Tường rào',
      });
    }
  }

  return segments;
}

/**
 * Computes IEC 62676-4 horizontal Pixel-Per-Meter (PPM) distance bands:
 * sceneWidth(d) = 2 * d * tan(fov/2), PPM = horizontalResolutionPx / sceneWidth(d)
 * => d_max(targetPpm) = horizontalResolutionPx / (2 * targetPpm * tan(fov/2))
 */
export function computeIecPpmZones(
  fovDeg: number,
  fovRange: number,
  horizontalResolutionPx = 2688 // 4MP standard IP camera (2688x1520)
): CameraPpmZones {
  const halfRad = Math.max(0.05, ((fovDeg * Math.PI) / 180) / 2);
  const denom = 2 * Math.tan(halfRad);
  const clamp = (ppm: number) =>
    roundToMm(Math.min(fovRange, horizontalResolutionPx / (ppm * denom)));

  return {
    identificationMaxM: clamp(250),
    recognitionMaxM: clamp(125),
    observationMaxM: clamp(62),
    detectionMaxM: clamp(25),
  };
}

export function analyzeSingleCameraFov(
  site: SiteMasterplan,
  camera: InfraDeviceElement,
  rayCount = 36
): CameraFovAnalysis {
  const spec = getInfraDeviceSpec(camera.type);
  const fovDeg = camera.fovDeg ?? spec.defaultFovDeg ?? 75;
  const fovRange = camera.fovRange ?? spec.defaultFovRange ?? 24;
  const horizontalResolutionPx = camera.type === 'anpr_camera' ? 3840 : 2688;
  const halfRad = ((fovDeg * Math.PI) / 180) / 2;
  const steps = Math.max(8, Math.min(96, rayCount));

  const obstacles = collectSiteObstacleSegments(site, camera);
  const samples: RaySample[] = [];
  const occluderSet = new Set<string>();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = camera.rotation - halfRad + t * (2 * halfRad);
    const dir: Point2D = { x: Math.cos(angle), y: Math.sin(angle) };
    let nearest = fovRange;
    let occluderName: string | undefined;

    for (const seg of obstacles) {
      const d = raySegmentIntersectionDistance(camera.position, dir, seg.a, seg.b);
      if (d !== null && d < nearest) {
        nearest = d;
        occluderName = seg.name;
      }
    }

    const occluded = nearest < fovRange - 0.15;
    if (occluded && occluderName) occluderSet.add(occluderName);

    samples.push({
      angle,
      maxDistance: fovRange,
      visibleDistance: roundToMm(nearest),
      endVisible: {
        x: roundToMm(camera.position.x + dir.x * nearest),
        y: roundToMm(camera.position.y + dir.y * nearest),
      },
      endIdeal: {
        x: roundToMm(camera.position.x + dir.x * fovRange),
        y: roundToMm(camera.position.y + dir.y * fovRange),
      },
      occluded,
      occluderName,
    });
  }

  const visiblePolygon: Point2D[] = [camera.position, ...samples.map((s) => s.endVisible)];
  const idealPolygon: Point2D[] = [camera.position, ...samples.map((s) => s.endIdeal)];

  const idealAreaM2 = roundToMm(polygonArea(idealPolygon));
  const visibleAreaM2 = roundToMm(polygonArea(visiblePolygon));
  const blindSpotAreaM2 = roundToMm(Math.max(0, idealAreaM2 - visibleAreaM2));
  const blindSpotPercent =
    idealAreaM2 > 0.01 ? Math.round((blindSpotAreaM2 / idealAreaM2) * 1000) / 10 : 0;

  // Group contiguous occluded rays into clean blind-spot wedge polygons
  const blindSpotWedges: BlindSpotWedge[] = [];
  let runStart = -1;
  for (let i = 0; i <= samples.length; i++) {
    const isOcc = i < samples.length ? samples[i].occluded : false;
    if (isOcc && runStart === -1) {
      runStart = i;
    } else if (!isOcc && runStart !== -1) {
      const startIdx = Math.max(0, runStart - 1);
      const endIdx = Math.min(samples.length - 1, i);
      const slice = samples.slice(startIdx, endIdx + 1);
      if (slice.length >= 2) {
        const poly: Point2D[] = [
          ...slice.map((s) => s.endVisible),
          ...[...slice].reverse().map((s) => s.endIdeal),
        ];
        const areaM2 = roundToMm(polygonArea(poly));
        if (areaM2 > 0.2) {
          blindSpotWedges.push({
            polygon: poly,
            areaM2,
            occluderName: slice.find((s) => s.occluderName)?.occluderName,
          });
        }
      }
      runStart = -1;
    }
  }

  return {
    deviceId: camera.id,
    code: camera.code,
    name: camera.name,
    position: camera.position,
    elevation: camera.elevationOffset,
    rotation: camera.rotation,
    fovDeg,
    fovRange,
    horizontalResolutionPx,
    idealAreaM2,
    visibleAreaM2,
    blindSpotAreaM2,
    blindSpotPercent,
    visiblePolygon,
    idealPolygon,
    blindSpotWedges,
    ppmZones: computeIecPpmZones(fovDeg, fovRange, horizontalResolutionPx),
    occluderNames: Array.from(occluderSet),
    samples,
  };
}

export function analyzeSiteCctvCoverage(
  site: SiteMasterplan,
  rayCount = 36
): SiteCctvAnalysisReport {
  const cameraDevices = site.devices.filter((d) => {
    if (d.phase === 'demolish') return false;
    const spec = getInfraDeviceSpec(d.type);
    return Boolean(spec.hasFov);
  });

  const cameras = cameraDevices.map((cam) => analyzeSingleCameraFov(site, cam, rayCount));
  const totalIdealAreaM2 = roundToMm(cameras.reduce((s, c) => s + c.idealAreaM2, 0));
  const totalVisibleAreaM2 = roundToMm(cameras.reduce((s, c) => s + c.visibleAreaM2, 0));
  const totalBlindSpotAreaM2 = roundToMm(cameras.reduce((s, c) => s + c.blindSpotAreaM2, 0));
  const averageBlindSpotPercent =
    totalIdealAreaM2 > 0.01
      ? Math.round((totalBlindSpotAreaM2 / totalIdealAreaM2) * 1000) / 10
      : 0;
  const highBlindSpotCameraCount = cameras.filter((c) => c.blindSpotPercent >= 25).length;

  return {
    cameras,
    totalCameraCount: cameras.length,
    totalIdealAreaM2,
    totalVisibleAreaM2,
    totalBlindSpotAreaM2,
    averageBlindSpotPercent,
    highBlindSpotCameraCount,
  };
}

/** Utility: find zone name for a point */
export function findZoneLabelAt(zones: SiteZoneBuilding[], pt: Point2D): string | null {
  for (const z of zones) {
    if (pointInPolygon(pt, z.polygon)) return `${z.code} - ${z.name}`;
  }
  return null;
}
