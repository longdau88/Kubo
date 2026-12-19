import type {
  BlueprintUnderlay,
  CableRouteElement,
  InfraDeviceElement,
  InfraDeviceType,
  NormalizedCropRect,
  Point2D,
  SiteBuildingGroup,
  SiteDxfSegment,
  SiteZoneBuilding,
} from '../schema/kuboSchema';
import { createEmptyBuildingFloors } from '../schema/kuboSchema';
import {
  distance2D,
  polygonArea,
  roundToMm,
} from '../geometry/geometryEngine';
import {
  SITE_BUILDING_GROUPS,
  extractSiteDxfBackground,
  findContainingZoneId,
  getCableRouteSpec,
  getInfraDeviceSpec,
  polygonBoundingSize,
} from './siteInfraCatalog';
import type { ParsedDxfDocument } from '../models/dxfImporter';

export interface SiteVectorizeOptions {
  /** Real-world width of the image in meters (matches underlay.widthMeters) */
  widthMeters: number;
  /** Real-world height of the image in meters (matches underlay.heightMeters) */
  heightMeters: number;
  /** Underlay center offset X in meters */
  offsetX?: number;
  /** Underlay center offset Y in meters */
  offsetY?: number;
  /** Underlay rotation in radians */
  rotation?: number;
  /** Optional normalized [0..1] crop region of the actual map (excluding legend/title blocks) */
  mapCropRect?: NormalizedCropRect;
  /** Line sensitivity 1..10 (higher picks up fainter light-gray CAD building outlines; default 6) */
  lineSensitivity?: number;
  /** Extract 3D building/warehouse footprints */
  extractBuildings?: boolean;
  /** Extract blue fiber-optic / trunk cable polylines */
  extractBlueCables?: boolean;
  /** Extract red/colored equipment markers (cameras, cabinets, manholes) */
  extractRedDevices?: boolean;
  /** Extract dark/gray linework (roads, fences, site outline) as CAD vector lines */
  extractVectorSketch?: boolean;
  /** Automatically exclude right-side legend/table & top title banner when mapCropRect is not manually overridden */
  excludeRightLegend?: boolean;
  /** Minimum building area in m² (default 18) */
  minBuildingAreaM2?: number;
  /** Maximum building area in m² (default 4500) */
  maxBuildingAreaM2?: number;
}

export interface SitePreviewDeviceFov {
  /** Normalized [0..1] camera position */
  x: number;
  y: number;
  /** Heading rotation in radians (0 = +X right, PI/2 = +Y down) */
  rotation: number;
  /** Horizontal FOV opening angle in degrees */
  fovDeg: number;
  /** Normalized radius relative to image width */
  rangeNormX: number;
  /** Normalized radius relative to image height */
  rangeNormY: number;
}

export interface SiteVectorizeResult {
  zones: SiteZoneBuilding[];
  routes: CableRouteElement[];
  devices: InfraDeviceElement[];
  dxfLines: SiteDxfSegment[];
  /** Normalized [0..1] overlay geometry for instant visual preview on top of the uploaded image */
  previewOverlays: {
    activeMapRect: NormalizedCropRect;
    buildingPolys: Array<{ code: string; points: Point2D[] }>;
    routeLines: Array<Point2D[]>;
    devicePoints: Point2D[];
    deviceFovs?: SitePreviewDeviceFov[];
  };
  stats: {
    buildingCount: number;
    routeCount: number;
    deviceCount: number;
    vectorLineCount: number;
    legendCutoffRatioX: number;
    invertedBackground: boolean;
  };
}

function imgPixelToSiteWorld(
  px: number,
  py: number,
  imgW: number,
  imgH: number,
  opts: { widthMeters: number; heightMeters: number; offsetX: number; offsetY: number; rotation: number }
): Point2D {
  const localX = (px / Math.max(1, imgW) - 0.5) * opts.widthMeters;
  const localY = (py / Math.max(1, imgH) - 0.5) * opts.heightMeters;
  if (Math.abs(opts.rotation) < 1e-5) {
    return {
      x: roundToMm(localX + opts.offsetX),
      y: roundToMm(localY + opts.offsetY),
    };
  }
  const c = Math.cos(opts.rotation);
  const s = Math.sin(opts.rotation);
  return {
    x: roundToMm(localX * c - localY * s + opts.offsetX),
    y: roundToMm(localX * s + localY * c + opts.offsetY),
  };
}

function rdpSimplify(points: Point2D[], epsilon: number): Point2D[] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let index = 0;
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    let d: number;
    if (lenSq < 1e-9) {
      d = distance2D(p, a);
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
      d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    }
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, index + 1), epsilon);
    const right = rdpSimplify(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

function dilateBinary(src: Uint8Array, w: number, h: number, radius = 1): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let dy = -radius; dy <= radius && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          if (src[ny * w + nx]) {
            hit = 1;
            break;
          }
        }
      }
      out[y * w + x] = hit;
    }
  }
  return out;
}

function erodeBinary(src: Uint8Array, w: number, h: number, radius = 1): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let keep = 1;
      for (let dy = -radius; dy <= radius && keep; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) {
          keep = 0;
          break;
        }
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || !src[ny * w + nx]) {
            keep = 0;
            break;
          }
        }
      }
      out[y * w + x] = keep;
    }
  }
  return out;
}

function thinBinaryMask(src: Uint8Array, w: number, h: number, maxIter = 14): Uint8Array {
  const img = new Uint8Array(src);
  const toRemove = new Uint8Array(w * h);

  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    for (let step = 0; step < 2; step++) {
      toRemove.fill(0);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * w + x;
          if (!img[idx]) continue;
          const p2 = img[(y - 1) * w + x];
          const p3 = img[(y - 1) * w + (x + 1)];
          const p4 = img[y * w + (x + 1)];
          const p5 = img[(y + 1) * w + (x + 1)];
          const p6 = img[(y + 1) * w + x];
          const p7 = img[(y + 1) * w + (x - 1)];
          const p8 = img[y * w + (x - 1)];
          const p9 = img[(y - 1) * w + (x - 1)];

          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;

          let a = 0;
          if (p2 === 0 && p3 === 1) a++;
          if (p3 === 0 && p4 === 1) a++;
          if (p4 === 0 && p5 === 1) a++;
          if (p5 === 0 && p6 === 1) a++;
          if (p6 === 0 && p7 === 1) a++;
          if (p7 === 0 && p8 === 1) a++;
          if (p8 === 0 && p9 === 1) a++;
          if (p9 === 0 && p2 === 1) a++;
          if (a !== 1) continue;

          if (step === 0) {
            if (p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0) {
              toRemove[idx] = 1;
            }
          } else {
            if (p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) {
              toRemove[idx] = 1;
            }
          }
        }
      }
      for (let i = 0; i < img.length; i++) {
        if (toRemove[i]) {
          img[i] = 0;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return img;
}

function traceSkeletonPolylines(
  skel: Uint8Array,
  w: number,
  h: number,
  minPixelLen = 8
): Array<Array<{ x: number; y: number }>> {
  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  const degree = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (!skel[idx]) continue;
      let d = 0;
      for (const [dx, dy] of dirs) {
        if (skel[(y + dy) * w + (x + dx)]) d++;
      }
      degree[idx] = d;
    }
  }

  const visitedEdge = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const polylines: Array<Array<{ x: number; y: number }>> = [];

  const walkFrom = (startIdx: number, nextIdx: number) => {
    const chain: Array<{ x: number; y: number }> = [
      { x: startIdx % w, y: Math.floor(startIdx / w) },
    ];
    let prev = startIdx;
    let curr = nextIdx;
    visitedEdge.add(edgeKey(prev, curr));
    let guard = 0;

    while (guard < 4000) {
      guard++;
      const cx = curr % w;
      const cy = Math.floor(curr / w);
      chain.push({ x: cx, y: cy });

      if (degree[curr] !== 2) break;

      let foundNext = -1;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (!skel[nIdx] || nIdx === prev) continue;
        if (!visitedEdge.has(edgeKey(curr, nIdx))) {
          foundNext = nIdx;
          break;
        }
      }
      if (foundNext === -1) break;
      visitedEdge.add(edgeKey(curr, foundNext));
      prev = curr;
      curr = foundNext;
    }

    if (chain.length >= minPixelLen) {
      polylines.push(chain);
    }
  };

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (!skel[idx] || degree[idx] === 2 || degree[idx] === 0) continue;
      for (const [dx, dy] of dirs) {
        const nIdx = (y + dy) * w + (x + dx);
        if (skel[nIdx] && !visitedEdge.has(edgeKey(idx, nIdx))) {
          walkFrom(idx, nIdx);
        }
      }
    }
  }

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (!skel[idx] || degree[idx] !== 2) continue;
      for (const [dx, dy] of dirs) {
        const nIdx = (y + dy) * w + (x + dx);
        if (skel[nIdx] && !visitedEdge.has(edgeKey(idx, nIdx))) {
          walkFrom(idx, nIdx);
        }
      }
    }
  }

  return polylines;
}

/**
 * Detects right-side legend / schedule table ("CHÚ THÍCH" + "BẢNG THỐNG KÊ") even when there is NO full-height divider line!
 * Combines 2 signals on the right zone (x in [0.58w .. 0.90w]):
 *   1. Full or partial vertical separator line, OR
 *   2. Left edge of a stacked horizontal-line table / legend box block (many aligned horizontal bars in [x..w]).
 */
function detectLegendCutoffX(strongDarkMask: Uint8Array, w: number, h: number): number {
  const minX = Math.floor(w * 0.56);
  const maxX = Math.floor(w * 0.9);

  // Signal 1: Clear vertical divider line (full or >= 40% height)
  let bestDivider = w;
  let bestRunRatio = 0;
  for (let x = minX; x <= maxX; x++) {
    let darkCount = 0;
    let longestRun = 0;
    let curRun = 0;
    for (let y = Math.floor(h * 0.06); y < Math.floor(h * 0.94); y++) {
      if (strongDarkMask[y * w + x]) {
        darkCount++;
        curRun++;
        if (curRun > longestRun) longestRun = curRun;
      } else {
        curRun = 0;
      }
    }
    const runRatio = longestRun / Math.max(1, h * 0.88);
    const totalRatio = darkCount / Math.max(1, h * 0.88);
    if (runRatio > 0.38 && totalRatio > 0.45 && runRatio > bestRunRatio) {
      bestRunRatio = runRatio;
      bestDivider = x;
    }
  }
  if (bestDivider < Math.floor(w * 0.9) && w - bestDivider >= w * 0.1) {
    return bestDivider;
  }

  // Signal 2: Floating stacked table / legend boxes on the right (like "CHÚ THÍCH" + "BẢNG THỐNG KÊ"!)
  // Find long horizontal dark strokes (>= 10% of image width) starting in x >= 0.56w
  const leftEdgeHist = new Int32Array(w);
  const minBarLen = Math.max(18, Math.floor(w * 0.12));

  for (let y = Math.floor(h * 0.12); y < Math.floor(h * 0.96); y++) {
    let x = minX;
    while (x < w - 4) {
      if (!strongDarkMask[y * w + x]) {
        x++;
        continue;
      }
      const startX = x;
      let gap = 0;
      while (x < w && gap <= 2) {
        if (strongDarkMask[y * w + x]) {
          gap = 0;
        } else {
          gap++;
        }
        x++;
      }
      const runLen = x - gap - startX;
      if (runLen >= minBarLen && startX >= minX && startX <= maxX) {
        // Bucket within +-3px to absorb tiny anti-aliasing shifts
        const bucket = Math.floor(startX / 4) * 4;
        leftEdgeHist[bucket]++;
      }
    }
  }

  // If a column bucket has >= 6 stacked horizontal table lines starting at the same left X, that's a legend/schedule table!
  let tableStartX = w;
  for (let bx = minX; bx <= maxX; bx++) {
    const count =
      leftEdgeHist[bx] +
      (bx >= 4 ? leftEdgeHist[bx - 4] : 0) +
      (bx + 4 < w ? leftEdgeHist[bx + 4] : 0);
    if (count >= 6) {
      tableStartX = Math.max(minX, bx - 4);
      break;
    }
  }

  if (tableStartX < Math.floor(w * 0.88)) {
    return tableStartX;
  }

  return w;
}

/**
 * Computes minimum-area oriented rectangle (4 corners in image pixel coordinates) using PCA on the pixel cloud.
 * Handles both axis-aligned AND rotated/tilted warehouses accurately!
 */
function computeOrientedBuildingBox(
  xs: Int32Array,
  ys: Int32Array,
  count: number
): {
  corners: Array<{ x: number; y: number }>;
  orientedW: number;
  orientedH: number;
  fillRatio: number;
} {
  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < count; i++) {
    meanX += xs[i];
    meanY += ys[i];
  }
  meanX /= count;
  meanY /= count;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < count; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  // Principal axis angle; snap gently to 0°/90° when within 6° so orthogonal buildings stay crisp!
  let theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const nearestOrtho = Math.round(theta / (Math.PI / 2)) * (Math.PI / 2);
  if (Math.abs(theta - nearestOrtho) < (6 * Math.PI) / 180) {
    theta = nearestOrtho;
  }

  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < count; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    const u = dx * cosT + dy * sinT;
    const v = -dx * sinT + dy * cosT;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // Pad by 1px to restore wall thickness consumed by dilation
  minU -= 1;
  maxU += 1;
  minV -= 1;
  maxV += 1;

  const orientedW = Math.max(1, maxU - minU);
  const orientedH = Math.max(1, maxV - minV);
  const fillRatio = count / Math.max(1, (orientedW - 2) * (orientedH - 2));

  const toImg = (u: number, v: number) => ({
    x: meanX + u * cosT - v * sinT,
    y: meanY + u * sinT + v * cosT,
  });

  return {
    corners: [
      toImg(minU, minV),
      toImg(maxU, minV),
      toImg(maxU, maxV),
      toImg(minU, maxV),
    ],
    orientedW,
    orientedH,
    fillRatio,
  };
}

/**
 * Pure RGBA Site Masterplan Vectorizer (v2):
 * - Adaptive background luminance + Sobel edge detection catches FAINT LIGHT-GRAY CAD building outlines!
 * - Automatic table/legend detector + table-cell-grid rejection prevents legend boxes from ever becoming 3D buildings!
 * - Oriented PCA rectangles accurately reconstruct tilted/rotated warehouses!
 * - Extracts blue fiber-optic trunk cables, red device markers, and clean CAD vector sketch linework!
 */
export function vectorizeSitePlanFromRGBA(
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  options: SiteVectorizeOptions
): SiteVectorizeResult {
  const {
    widthMeters,
    heightMeters,
    offsetX = 0,
    offsetY = 0,
    rotation = 0,
    mapCropRect,
    lineSensitivity = 6,
    extractBuildings = true,
    extractBlueCables = true,
    extractRedDevices = true,
    extractVectorSketch = true,
    excludeRightLegend = true,
    minBuildingAreaM2 = 18,
    maxBuildingAreaM2 = 4500,
  } = options;

  const worldOpts = { widthMeters, heightMeters, offsetX, offsetY, rotation };
  const totalPx = imgW * imgH;

  // 1. Compute luminance buffer + 90th-percentile background brightness (auto-handles white/cream/gray/dark CAD sheets!)
  const lumaBuf = new Uint8Array(totalPx);
  const hist = new Int32Array(256);
  for (let i = 0; i < totalPx; i++) {
    const o = i * 4;
    const l = Math.round(rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114);
    lumaBuf[i] = l;
    hist[l]++;
  }

  let borderLumaSum = 0;
  let borderCount = 0;
  for (let x = 0; x < imgW; x += 2) {
    for (const y of [2, imgH - 3]) {
      borderLumaSum += lumaBuf[Math.max(0, Math.min(imgH - 1, y)) * imgW + x];
      borderCount++;
    }
  }
  const avgBorderLuma = borderCount > 0 ? borderLumaSum / borderCount : 245;
  const invertedBackground = avgBorderLuma < 110;

  // Dominant background luma (85th percentile for light background, 15th for dark CAD)
  let bgLuma = invertedBackground ? 20 : 250;
  let acc = 0;
  const targetRank = totalPx * (invertedBackground ? 0.15 : 0.85);
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= targetRank) {
      bgLuma = v;
      break;
    }
  }

  // Sensitivity 1..10 maps to contrast delta (sensitivity 6 => ~18 luma drop catches faint gray CAD walls!)
  const sensClamped = Math.max(1, Math.min(10, lineSensitivity));
  const faintInkDelta = Math.round(36 - sensClamped * 2.8); // sens 1 -> 33, sens 6 -> 19, sens 10 -> 8
  const edgeGradThresh = Math.round(40 - sensClamped * 2.6); // sens 6 -> 24

  // 2. Color-channel segmentation masks
  const strongDarkMask = new Uint8Array(totalPx); // For legend/table detection & clean vector sketch
  const faintWallMask = new Uint8Array(totalPx);  // For catching thin light-gray CAD building outlines!
  const blueMask = new Uint8Array(totalPx);
  const redMask = new Uint8Array(totalPx);
  const pinkFovMask = new Uint8Array(totalPx);    // Translucent red/pink camera FOV cones on white/gray paper

  for (let y = 0; y < imgH; y++) {
    for (let x = 0; x < imgW; x++) {
      const i = y * imgW + x;
      const o = i * 4;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      const a = rgba[o + 3];
      if (a < 80) continue;

      const luma = lumaBuf[i];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;

      // Saturated BLUE cable trunk pixels
      if (b >= 100 && b - r >= 40 && b - g >= 20) {
        blueMask[i] = 1;
        continue;
      }

      // Translucent pink / salmon / light-red camera FOV wedge pixels
      if (r >= 120 && r - g >= 13 && r - b >= 13) {
        pinkFovMask[i] = 1;
      }

      // Saturated RED/CRIMSON device markers
      if (r >= 135 && r - g >= 50 && r - b >= 44) {
        redMask[i] = 1;
        continue;
      }

      const contrastFromBg = invertedBackground ? luma - bgLuma : bgLuma - luma;

      // Strong dark CAD ink
      if (contrastFromBg >= Math.max(38, faintInkDelta + 16) && sat < 55) {
        strongDarkMask[i] = 1;
        faintWallMask[i] = 1;
        continue;
      }

      // Faint light-gray CAD building lines (intensity OR local gradient edge!)
      if (contrastFromBg >= faintInkDelta && sat < 45) {
        faintWallMask[i] = 1;
        continue;
      }

      if (x > 0 && x < imgW - 1 && y > 0 && y < imgH - 1 && sat < 40) {
        const gx = Math.abs(lumaBuf[i + 1] - lumaBuf[i - 1]);
        const gy = Math.abs(lumaBuf[i + imgW] - lumaBuf[i - imgW]);
        if (gx + gy >= edgeGradThresh && contrastFromBg >= Math.max(6, faintInkDelta * 0.5)) {
          faintWallMask[i] = 1;
        }
      }
    }
  }

  // 3. Determine active map region (either user-supplied mapCropRect OR auto legend/title-banner exclusion!)
  let mapX0 = 0;
  let mapY0 = 0;
  let mapX1 = imgW;
  let mapY1 = imgH;

  if (mapCropRect) {
    mapX0 = Math.max(0, Math.min(imgW - 10, Math.round(mapCropRect.x * imgW)));
    mapY0 = Math.max(0, Math.min(imgH - 10, Math.round(mapCropRect.y * imgH)));
    mapX1 = Math.max(mapX0 + 10, Math.min(imgW, Math.round((mapCropRect.x + mapCropRect.w) * imgW)));
    mapY1 = Math.max(mapY0 + 10, Math.min(imgH, Math.round((mapCropRect.y + mapCropRect.h) * imgH)));
  } else if (excludeRightLegend) {
    mapX1 = detectLegendCutoffX(strongDarkMask, imgW, imgH);
    // Exclude narrow top title banner box if present (top ~7% often holds "MẶT BẰNG TRUYỀN DẪN...")
    mapY0 = Math.floor(imgH * 0.06);
  }

  const activeMapRect: NormalizedCropRect = {
    x: Math.round((mapX0 / Math.max(1, imgW)) * 1000) / 1000,
    y: Math.round((mapY0 / Math.max(1, imgH)) * 1000) / 1000,
    w: Math.round(((mapX1 - mapX0) / Math.max(1, imgW)) * 1000) / 1000,
    h: Math.round(((mapY1 - mapY0) / Math.max(1, imgH)) * 1000) / 1000,
  };

  const metersPerPxX = widthMeters / Math.max(1, imgW);
  const metersPerPxY = heightMeters / Math.max(1, imgH);
  const m2PerPx = metersPerPxX * metersPerPxY;
  const ts = Date.now();

  // ==================== A. EXTRACT 3D BUILDINGS / WAREHOUSES ====================
  const zones: SiteZoneBuilding[] = [];
  const previewBuildingPolys: Array<{ code: string; points: Point2D[] }> = [];

  if (extractBuildings) {
    // Combine faint CAD walls + bridge tiny 1px breaks where red/blue markers touch a wall corner
    const wallBarrier = new Uint8Array(totalPx);
    for (let y = mapY0; y < mapY1; y++) {
      for (let x = mapX0; x < mapX1; x++) {
        const idx = y * imgW + x;
        if (faintWallMask[idx]) {
          wallBarrier[idx] = 1;
        } else if (redMask[idx] || blueMask[idx]) {
          // If a red/blue symbol sits right on a CAD wall line, bridge it so the building polygon stays sealed!
          let hasWallNeighbor = false;
          for (let dy = -2; dy <= 2 && !hasWallNeighbor; dy++) {
            const ny = y + dy;
            if (ny < mapY0 || ny >= mapY1) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              if (nx < mapX0 || nx >= mapX1) continue;
              if (faintWallMask[ny * imgW + nx]) {
                hasWallNeighbor = true;
                break;
              }
            }
          }
          if (hasWallNeighbor) wallBarrier[idx] = 1;
        }
      }
    }

    const closedLines = dilateBinary(wallBarrier, imgW, imgH, 1);
    const visited = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);

    const floodMarkBackground = (seedIdx: number) => {
      if (visited[seedIdx] || closedLines[seedIdx]) return;
      let head = 0;
      let tail = 0;
      queue[tail++] = seedIdx;
      visited[seedIdx] = 1;
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % imgW;
        const cy = (cur - cx) / imgW;
        if (cx > mapX0) {
          const n = cur - 1;
          if (!visited[n] && !closedLines[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cx + 1 < mapX1) {
          const n = cur + 1;
          if (!visited[n] && !closedLines[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy > mapY0) {
          const n = cur - imgW;
          if (!visited[n] && !closedLines[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (cy + 1 < mapY1) {
          const n = cur + imgW;
          if (!visited[n] && !closedLines[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    };

    for (let x = mapX0; x < mapX1; x++) {
      floodMarkBackground(mapY0 * imgW + x);
      floodMarkBackground((mapY1 - 1) * imgW + x);
    }
    for (let y = mapY0; y < mapY1; y++) {
      floodMarkBackground(y * imgW + mapX0);
      floodMarkBackground(y * imgW + (mapX1 - 1));
    }

    interface BuildingCandidate {
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      cornersImg: Array<{ x: number; y: number }>;
      areaM2: number;
      fillRatio: number;
      aspect: number;
    }
    const candidates: BuildingCandidate[] = [];
    const compXs = new Int32Array(totalPx);
    const compYs = new Int32Array(totalPx);
    const mapAreaM2 = Math.max(1, (mapX1 - mapX0) * (mapY1 - mapY0) * m2PerPx);

    for (let y = mapY0 + 2; y < mapY1 - 2; y++) {
      for (let x = mapX0 + 2; x < mapX1 - 2; x++) {
        const startIdx = y * imgW + x;
        if (visited[startIdx] || closedLines[startIdx]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = startIdx;
        visited[startIdx] = 1;

        let minX = x;
        let maxX = x;
        let minY = y;
        let maxY = y;
        let touchesBorder = false;

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % imgW;
          const cy = (cur - cx) / imgW;
          compXs[head - 1] = cx;
          compYs[head - 1] = cy;

          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          if (cx <= mapX0 + 1 || cy <= mapY0 + 1 || cx >= mapX1 - 2 || cy >= mapY1 - 2) {
            touchesBorder = true;
          }

          if (cx > mapX0) {
            const n = cur - 1;
            if (!visited[n] && !closedLines[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cx + 1 < mapX1) {
            const n = cur + 1;
            if (!visited[n] && !closedLines[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cy > mapY0) {
            const n = cur - imgW;
            if (!visited[n] && !closedLines[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cy + 1 < mapY1) {
            const n = cur + imgW;
            if (!visited[n] && !closedLines[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
        }

        if (touchesBorder || tail < 12) continue;
        const areaM2 = tail * m2PerPx;
        if (areaM2 < minBuildingAreaM2 || areaM2 > maxBuildingAreaM2) continue;
        if (areaM2 > mapAreaM2 * 0.18) continue; // Reject outer compound boundary / big yards

        const obb = computeOrientedBuildingBox(compXs, compYs, tail);
        const wM = obb.orientedW * metersPerPxX;
        const hM = obb.orientedH * metersPerPxY;
        if (wM < 2.8 || hM < 2.8) continue;

        const aspect = Math.max(wM / hM, hM / wM);
        if (aspect > 7.5) continue; // Reject thin roads & title banners
        if (obb.fillRatio < 0.58) continue; // Reject irregular empty yard polygons

        candidates.push({
          minX,
          maxX,
          minY,
          maxY,
          cornersImg: obb.corners,
          areaM2,
          fillRatio: obb.fillRatio,
          aspect,
        });
      }
    }

    // Reject stacked legend/schedule TABLE CELLS even if they fell inside the map area:
    // Any group of >= 4 boxes sharing nearly identical minX & maxX (within 4px) and stacked tightly vertically!
    const isTableCell = new Array<boolean>(candidates.length).fill(false);
    for (let i = 0; i < candidates.length; i++) {
      const a = candidates[i];
      let alignedStack = 0;
      for (let j = 0; j < candidates.length; j++) {
        if (i === j) continue;
        const b = candidates[j];
        if (Math.abs(a.minX - b.minX) <= 4 && Math.abs(a.maxX - b.maxX) <= 4) {
          const vertGap = Math.min(Math.abs(a.maxY - b.minY), Math.abs(b.maxY - a.minY));
          if (vertGap <= Math.max(8, (a.maxY - a.minY) * 1.4)) {
            alignedStack++;
          }
        }
      }
      if (alignedStack >= 3) {
        isTableCell[i] = true;
      }
    }

    const filtered = candidates.filter((_, idx) => !isTableCell[idx]);
    filtered.sort((a, b) => b.areaM2 - a.areaM2);

    const kept: BuildingCandidate[] = [];
    for (const c of filtered) {
      if (kept.length >= 60) break;
      const isNestedInsideExisting = kept.some(
        (k) => c.minX >= k.minX - 2 && c.maxX <= k.maxX + 2 && c.minY >= k.minY - 2 && c.maxY <= k.maxY + 2
      );
      if (isNestedInsideExisting) continue;
      kept.push(c);
    }

    // Sort top-to-bottom, left-to-right for natural K1, K2, K3... numbering
    kept.sort((a, b) => {
      const rowDiff =
        Math.floor(a.minY / Math.max(1, imgH * 0.08)) -
        Math.floor(b.minY / Math.max(1, imgH * 0.08));
      if (rowDiff !== 0) return rowDiff;
      return a.minX - b.minX;
    });

    kept.forEach((b, idx) => {
      const poly = b.cornersImg.map((p) =>
        imgPixelToSiteWorld(p.x, p.y, imgW, imgH, worldOpts)
      );
      const fpArea = Math.round(polygonArea(poly) * 10) / 10;
      const bb = polygonBoundingSize(poly);
      const isWarehouse = fpArea >= 95;
      const group: SiteBuildingGroup = isWarehouse ? 'warehouse' : 'technical';
      const groupMeta =
        SITE_BUILDING_GROUPS.find((g) => g.id === group) ?? SITE_BUILDING_GROUPS[0];
      const code = isWarehouse ? `K${idx + 1}` : `CT${idx + 1}`;
      const name = isWarehouse ? `Nhà kho ${code}` : `Công trình ${code}`;

      zones.push({
        id: `zone-auto-${ts}-${idx + 1}`,
        code,
        name,
        group,
        floorCount: 1,
        plannedAreaM2: fpArea,
        heightMeters: groupMeta.defaultHeight,
        polygon: poly,
        color: groupMeta.defaultColor,
        phase: 'existing',
        note: 'Tự động phác dựng từ ảnh Tổng mặt bằng',
        floors: createEmptyBuildingFloors(
          code,
          name,
          1,
          groupMeta.defaultHeight,
          { width: bb.width, depth: bb.depth },
          isWarehouse
        ),
      });

      previewBuildingPolys.push({
        code,
        points: b.cornersImg.map((p) => ({
          x: p.x / Math.max(1, imgW),
          y: p.y / Math.max(1, imgH),
        })),
      });
    });
  }

  // ==================== B. EXTRACT BLUE CABLE TRUNK ROUTES ====================
  const routes: CableRouteElement[] = [];
  const previewRouteLines: Array<Point2D[]> = [];

  if (extractBlueCables) {
    const cleanBlue = new Uint8Array(totalPx);
    for (let y = mapY0; y < mapY1; y++) {
      for (let x = mapX0; x < mapX1; x++) {
        cleanBlue[y * imgW + x] = blueMask[y * imgW + x];
      }
    }
    const closedBlue = erodeBinary(dilateBinary(cleanBlue, imgW, imgH, 2), imgW, imgH, 1);
    const skel = thinBinaryMask(closedBlue, imgW, imgH, 14);
    const rawChains = traceSkeletonPolylines(skel, imgW, imgH, 10);

    const spec = getCableRouteSpec('fiber_optic');
    const simplifyTolM = Math.max(0.8, Math.min(2.5, widthMeters * 0.006));
    let routeIdx = 1;

    for (const chain of rawChains) {
      const worldPts = chain.map((p) => imgPixelToSiteWorld(p.x, p.y, imgW, imgH, worldOpts));
      const simplified = rdpSimplify(worldPts, simplifyTolM);
      if (simplified.length < 2) continue;

      let totalLen = 0;
      for (let i = 1; i < simplified.length; i++) {
        totalLen += distance2D(simplified[i - 1], simplified[i]);
      }
      if (totalLen < Math.max(4, widthMeters * 0.015)) continue;

      const code = `${spec.codePrefix}-${routeIdx}`;
      routes.push({
        id: `route-auto-${ts}-${routeIdx}`,
        type: 'fiber_optic',
        code,
        name: `Tuyến cáp quang ${code}`,
        points: simplified,
        cableCount: 1,
        slackPercent: spec.defaultSlackPercent,
        unitPricePerMeter: spec.defaultPricePerMeter,
        phase: 'new',
        note: 'Tự động tách từ tuyến màu xanh trên bản vẽ',
      });
      previewRouteLines.push(
        rdpSimplify(
          chain.map((p) => ({ x: p.x / Math.max(1, imgW), y: p.y / Math.max(1, imgH) })),
          0.004
        )
      );
      routeIdx++;
      if (routeIdx > 45) break;
    }
  }

  // ==================== C. EXTRACT RED / COLORED DEVICE MARKERS & CAMERA FOV CONES ====================
  const devices: InfraDeviceElement[] = [];
  const previewDevicePoints: Point2D[] = [];
  const previewDeviceFovs: SitePreviewDeviceFov[] = [];

  if (extractRedDevices) {
    const dilatedRed = dilateBinary(redMask, imgW, imgH, 1);
    const visited = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);
    const camSpec = getInfraDeviceSpec('bullet_camera');
    let devIdx = 1;

    // Estimates camera heading (rotation), opening angle (fovDeg) & range (m) from surrounding pink/red FOV cone!
    const estimateImageCameraFov = (
      cxPx: number,
      cyPx: number
    ): { rotationImg: number; fovDeg: number; fovRange: number; hasCone: boolean } => {
      const bins = 36; // 10 deg per bin
      const binCount = new Int32Array(bins);
      const binMaxR = new Float32Array(bins);
      const maxR = Math.min(160, Math.max(40, Math.round(Math.min(imgW, imgH) * 0.24)));
      const minR = 5;
      const step = maxR > 60 ? 2 : 1;

      for (let dy = -maxR; dy <= maxR; dy += step) {
        const py = Math.round(cyPx + dy);
        if (py < mapY0 || py >= mapY1) continue;
        for (let dx = -maxR; dx <= maxR; dx += step) {
          const px = Math.round(cxPx + dx);
          if (px < mapX0 || px >= mapX1) continue;
          const dist = Math.hypot(dx, dy);
          if (dist < minR || dist > maxR) continue;
          if (!pinkFovMask[py * imgW + px]) continue;
          let ang = Math.atan2(dy, dx);
          if (ang < 0) ang += Math.PI * 2;
          const b = Math.min(bins - 1, Math.floor((ang / (Math.PI * 2)) * bins));
          binCount[b]++;
          if (dist > binMaxR[b]) binMaxR[b] = dist;
        }
      }

      let maxBin = 0;
      let peakIdx = -1;
      for (let b = 0; b < bins; b++) {
        if (binCount[b] > maxBin) {
          maxBin = binCount[b];
          peakIdx = b;
        }
      }
      if (peakIdx < 0 || maxBin < 4) {
        return {
          rotationImg: 0,
          fovDeg: camSpec.defaultFovDeg ?? 65,
          fovRange: camSpec.defaultFovRange ?? 24,
          hasCone: false,
        };
      }

      // Expand contiguous wedge around peakIdx where binCount >= 28% of peak
      const thresh = Math.max(2, maxBin * 0.28);
      let left = 0;
      let right = 0;
      while (left < 9 && binCount[(peakIdx - left - 1 + bins) % bins] >= thresh) left++;
      while (right < 9 && binCount[(peakIdx + right + 1) % bins] >= thresh) right++;

      const spanBins = left + right + 1;
      let sinSum = 0;
      let cosSum = 0;
      const radii: number[] = [];
      for (let k = -left; k <= right; k++) {
        const b = (peakIdx + k + bins) % bins;
        const w = binCount[b];
        const midAng = ((b + 0.5) / bins) * Math.PI * 2;
        sinSum += Math.sin(midAng) * w;
        cosSum += Math.cos(midAng) * w;
        if (binMaxR[b] > 0) radii.push(binMaxR[b]);
      }
      const rotImg = Math.atan2(sinSum, cosSum);
      const fovDeg = Math.max(30, Math.min(135, Math.round(spanBins * 10)));
      radii.sort((a, b) => a - b);
      const rPx = radii.length > 0 ? radii[Math.floor(radii.length * 0.8)] : 32;
      const fovRange = Math.max(
        8,
        Math.min(65, Math.round(rPx * ((metersPerPxX + metersPerPxY) * 0.5) * 10) / 10)
      );
      return { rotationImg: rotImg, fovDeg, fovRange, hasCone: true };
    };

    for (let y = mapY0 + 1; y < mapY1 - 1; y++) {
      for (let x = mapX0 + 1; x < mapX1 - 1; x++) {
        const start = y * imgW + x;
        if (!dilatedRed[start] || visited[start]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        let sumX = 0;
        let sumY = 0;
        let minX = x;
        let maxX = x;
        let minY = y;
        let maxY = y;

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % imgW;
          const cy = (cur - cx) / imgW;
          sumX += cx;
          sumY += cy;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < mapY0 || ny >= mapY1) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx;
              if (nx < mapX0 || nx >= mapX1) continue;
              const nIdx = ny * imgW + nx;
              if (dilatedRed[nIdx] && !visited[nIdx]) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }

        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        if (tail < 6 || bw > imgW * 0.08 || bh > imgH * 0.08) continue;
        const aspect = Math.max(bw / bh, bh / bw);
        if (aspect > 3.6) continue;

        const avgX = sumX / tail;
        const avgY = sumY / tail;
        const worldPt = imgPixelToSiteWorld(avgX, avgY, imgW, imgH, worldOpts);
        if (devices.some((d) => distance2D(d.position, worldPt) < Math.max(2.0, widthMeters * 0.01))) {
          continue;
        }

        const fovEst = estimateImageCameraFov(avgX, avgY);
        const containingZoneId = findContainingZoneId(worldPt, zones);
        const type: InfraDeviceType = containingZoneId ? 'dome_camera' : 'bullet_camera';
        const spec = getInfraDeviceSpec(type);
        const code = `${spec.codePrefix}-${String(devIdx).padStart(2, '0')}`;
        const worldRot = fovEst.rotationImg + (worldOpts.rotation || 0);
        const finalFovDeg = fovEst.hasCone ? fovEst.fovDeg : (spec.defaultFovDeg ?? camSpec.defaultFovDeg ?? 65);
        const finalFovRange = fovEst.hasCone ? fovEst.fovRange : (spec.defaultFovRange ?? camSpec.defaultFovRange ?? 24);

        devices.push({
          id: `dev-auto-${ts}-${devIdx}`,
          type,
          code,
          name: `${spec.shortName} ${code}`,
          position: worldPt,
          elevationOffset: spec.defaultElevation,
          rotation: worldRot,
          fovDeg: finalFovDeg,
          fovRange: finalFovRange,
          zoneId: containingZoneId,
          unitPrice: spec.defaultPriceVnd,
          phase: 'new',
          note: fovEst.hasCone
            ? `Tự động tách thiết bị & vùng camera (${finalFovDeg}°, ${finalFovRange}m)`
            : 'Tự động tách từ ký hiệu đỏ trên bản vẽ',
        });
        const nx = avgX / Math.max(1, imgW);
        const ny = avgY / Math.max(1, imgH);
        previewDevicePoints.push({ x: nx, y: ny });
        previewDeviceFovs.push({
          x: nx,
          y: ny,
          rotation: fovEst.rotationImg,
          fovDeg: finalFovDeg,
          rangeNormX: finalFovRange / Math.max(1, widthMeters),
          rangeNormY: finalFovRange / Math.max(1, heightMeters),
        });
        devIdx++;
        if (devIdx > 90) break;
      }
      if (devIdx > 90) break;
    }
  }

  // ==================== D. EXTRACT CLEAN CAD VECTOR SKETCH LINEWORK ====================
  const dxfLines: SiteDxfSegment[] = [];
  if (extractVectorSketch) {
    const cleanInk = new Uint8Array(totalPx);
    for (let y = mapY0; y < mapY1; y++) {
      for (let x = mapX0; x < mapX1; x++) {
        cleanInk[y * imgW + x] = faintWallMask[y * imgW + x];
      }
    }
    const skel = thinBinaryMask(cleanInk, imgW, imgH, 6);
    const chains = traceSkeletonPolylines(skel, imgW, imgH, 6);
    const simplifyTolM = Math.max(0.45, widthMeters * 0.0025);

    for (const chain of chains) {
      const worldPts = chain.map((p) => imgPixelToSiteWorld(p.x, p.y, imgW, imgH, worldOpts));
      const simp = rdpSimplify(worldPts, simplifyTolM);
      for (let i = 1; i < simp.length; i++) {
        if (distance2D(simp[i - 1], simp[i]) < Math.max(0.8, widthMeters * 0.003)) continue;
        dxfLines.push({
          x1: simp[i - 1].x,
          y1: simp[i - 1].y,
          x2: simp[i].x,
          y2: simp[i].y,
          layer: 'SITE-SKETCH',
        });
        if (dxfLines.length >= 9000) break;
      }
      if (dxfLines.length >= 9000) break;
    }
  }

  return {
    zones,
    routes,
    devices,
    dxfLines,
    previewOverlays: {
      activeMapRect,
      buildingPolys: previewBuildingPolys,
      routeLines: previewRouteLines,
      devicePoints: previewDevicePoints,
      deviceFovs: previewDeviceFovs,
    },
    stats: {
      buildingCount: zones.length,
      routeCount: routes.length,
      deviceCount: devices.length,
      vectorLineCount: dxfLines.length,
      legendCutoffRatioX: Math.round((mapX1 / Math.max(1, imgW)) * 100) / 100,
      invertedBackground,
    },
  };
}

export async function vectorizeSitePlanFromDataUrl(
  imageDataUrl: string,
  options: SiteVectorizeOptions
): Promise<SiteVectorizeResult> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không thể đọc ảnh Tổng mặt bằng để phác dựng.'));
    el.src = imageDataUrl;
  });

  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const maxEdge = 1100;
  const scale = Math.min(1, maxEdge / Math.max(natW, natH));
  const w = Math.max(64, Math.round(natW * scale));
  const h = Math.max(64, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  return vectorizeSitePlanFromRGBA(imgData.data, w, h, options);
}

const NON_BUILDING_CAD_LAYER_RE =
  /(defpoints|dim|dims|dimension|kich_thuoc|text|mtext|chu|note|notes|ghi_chu|chu_thich|legend|khung|title|border|frame|table|bang|grid|axis|truc|tree|cay|cay_xanh|green|car|xe|hatch|viewport|vport|cable|cap|cam|camera|cctv|elv|road|duong|giao_thong|contour|dong_muc|pipe|ong|water|nuoc|drain|thoat|fence|hang_rao|ranh|boundary|kubo_dim|kubo_pins)/i;

const LEGEND_TITLE_TEXT_RE =
  /(ch[uú]\s*th[ií]ch|b[aả]ng\s*th[oố]ng\s*k[eê]|ghi\s*ch[uú]|khung\s*t[eê]n|t[yỷ]\s*l[eệ]\s*b[aả]n|ch[uủ]\s*[dđ][aầ]u\s*t[uư]|ng[uư][oờ]i\s*v[eẽ]|ki[eể]m\s*tra)/i;

/**
 * Selects CAD layers likely containing buildings/warehouses (excluding annotations,
 * title frames, trees, cables, and dimensions). Falls back to all layers if none match.
 */
export function selectDefaultSiteBuildingLayers(layers: string[]): string[] {
  const structural = layers.filter((l) => !NON_BUILDING_CAD_LAYER_RE.test(l.trim()));
  return structural.length > 0 ? structural : layers;
}

function pointInPoly2D(pt: Point2D, poly: Point2D[]): boolean {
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

function polyCentroid2D(poly: Point2D[]): Point2D {
  let sx = 0;
  let sy = 0;
  for (const p of poly) {
    sx += p.x;
    sy += p.y;
  }
  const n = Math.max(1, poly.length);
  return { x: sx / n, y: sy / n };
}

function simplifyClosedPolygon(pts: Point2D[], minEdge = 0.25): Point2D[] {
  const deduped: Point2D[] = [];
  for (const p of pts) {
    const prev = deduped[deduped.length - 1];
    if (!prev || distance2D(prev, p) >= minEdge) {
      deduped.push({ x: roundToMm(p.x), y: roundToMm(p.y) });
    }
  }
  if (deduped.length >= 2 && distance2D(deduped[0], deduped[deduped.length - 1]) < minEdge) {
    deduped.pop();
  }
  if (deduped.length <= 4) return deduped;

  // Remove nearly-collinear vertices along straight walls
  const simplified: Point2D[] = [];
  const n = deduped.length;
  for (let i = 0; i < n; i++) {
    const prev = deduped[(i - 1 + n) % n];
    const curr = deduped[i];
    const next = deduped[(i + 1) % n];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const l1 = Math.hypot(dx1, dy1);
    const l2 = Math.hypot(dx2, dy2);
    if (l1 < 1e-4 || l2 < 1e-4) continue;
    const cross = Math.abs((dx1 * dy2 - dy1 * dx2) / (l1 * l2));
    if (cross > 0.04) {
      simplified.push(curr);
    }
  }
  return simplified.length >= 3 ? simplified : deduped;
}

function computePolyObbMetrics(poly: Point2D[]): {
  w: number;
  h: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  obbArea: number;
  fillRatio: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  // Test orientation along the longest polygon edge (exact for rotated rectangles/L-shapes)
  let bestAngle = 0;
  let bestLen = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      bestAngle = Math.atan2(b.y - a.y, b.x - a.x);
    }
  }
  const cos = Math.cos(bestAngle);
  const sin = Math.sin(bestAngle);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of poly) {
    const u = p.x * cos + p.y * sin;
    const v = -p.x * sin + p.y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const w = Math.max(0.01, maxU - minU);
  const h = Math.max(0.01, maxV - minV);
  const obbArea = w * h;
  const area = polygonArea(poly);
  return {
    w,
    h,
    minX,
    maxX,
    minY,
    maxY,
    obbArea,
    fillRatio: Math.min(1, area / Math.max(1e-3, obbArea)),
  };
}

function drawGridLine(
  grid: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;

  let guard = 0;
  const maxSteps = dx + dy + 2;
  while (guard++ <= maxSteps) {
    if (ix0 >= 0 && ix0 < w && iy0 >= 0 && iy0 < h) {
      grid[iy0 * w + ix0] = 1;
    }
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

function classifyBuildingFromLabel(
  label: string | null,
  areaM2: number
): { group: SiteBuildingGroup; code?: string; name?: string } {
  if (label) {
    const clean = label.trim();
    const lower = clean.toLowerCase();
    let group: SiteBuildingGroup = areaM2 >= 120 ? 'warehouse' : 'technical';
    if (/(b[aả]o\s*v[eệ]|g[aá]c|c[oổ]ng|tr[uự]c\s*ban|v[eệ]\s*binh|tr[aạ]m|[dđ]i[eệ]n|bi[eế]n\s*[aá]p|b[oơ]m|pccc|n[uư][oớ]c|m[aá]y\s*ph[aá]t|x[uử]\s*l[yý])/i.test(lower)) {
      group = 'utility';
    } else if (/(v[aă]n\s*ph[oò]ng|[dđ]i[eề]u\s*h[aà]nh|ch[iỉ]\s*huy|h[aà]nh\s*ch[ií]nh|h[oộ]i\s*tr[uư][oờ]ng|ban\s*ql|nh[aà]\s*[oở]|k[yý]\s*t[uú]c|ngh[iỉ]|b[eế]p|nh[aà]\s*[aă]n|c[aă]n\s*tin)/i.test(lower)) {
      group = 'residential';
    } else if (/(s[aâ]n|b[aã]i\s*t[aậ]p|qu[aả]ng\s*tr[uư][oờ]ng)/i.test(lower)) {
      group = 'outdoor';
    } else if (/(kho|x[uư][oở]ng|nh[aà]\s*xe|gara|l[uư]u\s*tr[uữ])/i.test(lower)) {
      group = 'warehouse';
    }

    // Extract short building code like K1, K15, A1, B2, CT3, TBA, BV...
    const codeMatch = clean.match(/\b([A-Z]{1,3}[-.]?\d{1,3}[A-Z]?)\b/i);
    const code = codeMatch
      ? codeMatch[1].toUpperCase()
      : clean.length <= 8
        ? clean.toUpperCase()
        : undefined;
    return { group, code, name: clean };
  }
  return { group: areaM2 >= 120 ? 'warehouse' : 'technical' };
}

function isUsefulBuildingText(raw: string): boolean {
  const s = raw.trim();
  if (s.length < 2 || s.length > 48) return false;
  if (LEGEND_TITLE_TEXT_RE.test(s)) return false;
  // Reject pure numbers, elevation markers (+0.300, ±0.00), scales (1:500), area tags (S=450m2)
  if (/^[+-±]?\d+([.,]\d+)?\s*(m2|m²|mm|cm|m|%|°)?$/i.test(s)) return false;
  if (/^s\s*=\s*[\d.,]+/i.test(s)) return false;
  if (/^1\s*:\s*\d+$/.test(s)) return false;
  return /[A-Za-zÀ-ỹ]/i.test(s);
}

export interface ExtractSiteZonesDxfOptions {
  unitOverride?: 'auto' | 'm' | 'cm' | 'mm';
  selectedLayers?: Set<string>;
  /** Optional stricter layer filter specifically for building footprints */
  buildingLayers?: Set<string>;
  minBuildingAreaM2?: number;
  maxBuildingAreaM2?: number;
  /** Exclude right-side CHÚ THÍCH / BẢNG THỐNG KÊ / KHUNG TÊN blocks (default true) */
  excludeRightLegend?: boolean;
  /** Optional manual right cutoff ratio 0.35..1.0 of drawing width */
  rightLimitRatio?: number;
  defaultWarehouseHeight?: number;
  defaultBuildingHeight?: number;
}

export interface ExtractSiteZonesDxfResult {
  zones: SiteZoneBuilding[];
  legendCutoffRatioX: number;
  detectedUnit: 'm' | 'cm' | 'mm';
  widthMeters: number;
  heightMeters: number;
}

/**
 * High-accuracy 2-stage AutoCAD (.DWG / .DXF) building/warehouse 3D massing extractor:
 *  - Stage A: Direct closed CAD polygons (`LWPOLYLINE`, `POLYLINE2D`, `SOLID`) preserving exact rotated/L-shape geometry.
 *  - Stage B: Fast virtual-grid Bresenham rasterization + exterior flood-fill on structural CAD `LINE`s
 *    so warehouses drawn with loose lines, roof ridges, double walls, or T-junctions are STILL cleanly extracted!
 *  - Automatically rejects title frames, stacked legend/schedule tables, and outer compound fences.
 *  - Automatically reads CAD `TEXT` / `MTEXT` inside buildings to name & classify each 3D building!
 */
export function extractSiteZonesFromDxfDetailed(
  doc: ParsedDxfDocument,
  options: ExtractSiteZonesDxfOptions = {}
): ExtractSiteZonesDxfResult {
  const {
    unitOverride = 'auto',
    selectedLayers,
    buildingLayers,
    minBuildingAreaM2 = 15,
    maxBuildingAreaM2 = 12000,
    excludeRightLegend = true,
    rightLimitRatio,
    defaultWarehouseHeight = 7.0,
    defaultBuildingHeight = 4.0,
  } = options;

  const bg = extractSiteDxfBackground(doc, {
    unitOverride,
    selectedLayers,
    maxSegments: 16000,
  });

  if (bg.segments.length === 0 && doc.polygons.length === 0) {
    return {
      zones: [],
      legendCutoffRatioX: 1,
      detectedUnit: bg.detectedUnit,
      widthMeters: bg.widthMeters,
      heightMeters: bg.heightMeters,
    };
  }

  const { cx, cy, scale } = bg.transform;
  const toWorld = (x: number, y: number): Point2D => ({
    x: roundToMm((x - cx) * scale),
    y: roundToMm((-y - cy) * scale),
  });

  const halfW = bg.widthMeters * 0.5;
  const halfH = bg.heightMeters * 0.5;
  const minWorldX = -halfW;
  const minWorldY = -halfH;
  const siteAreaM2 = Math.max(1, bg.widthMeters * bg.heightMeters);

  // Determine structural building layers (prefer explicit buildingLayers -> else filter annotation layers from selectedLayers)
  const baseLayers =
    selectedLayers && selectedLayers.size > 0 ? Array.from(selectedLayers) : doc.layers;
  const effectiveBuildingLayerSet =
    buildingLayers && buildingLayers.size > 0
      ? buildingLayers
      : new Set(selectDefaultSiteBuildingLayers(baseLayers));

  // Map CAD texts into Kubo world meters
  const worldTexts = doc.texts
    .filter((t) => !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(t.layer))
    .map((t) => {
      const pos = toWorld(t.position.x, t.position.y);
      return { text: t.text.trim(), pos, layer: t.layer };
    })
    .filter((t) => t.text.length > 0);

  // Determine right-side legend / title-block cutoff X (using CAD text hints when available)
  let legendCutoffRatioX = 1.0;
  if (typeof rightLimitRatio === 'number' && rightLimitRatio >= 0.35 && rightLimitRatio <= 1.0) {
    legendCutoffRatioX = rightLimitRatio;
  } else if (excludeRightLegend && bg.widthMeters >= 60) {
    let earliestLegendRatio = 1.0;
    for (const wt of worldTexts) {
      if (!LEGEND_TITLE_TEXT_RE.test(wt.text)) continue;
      const rx = (wt.pos.x - minWorldX) / Math.max(1e-3, bg.widthMeters);
      if (rx >= 0.58 && rx <= 0.96) {
        earliestLegendRatio = Math.min(earliestLegendRatio, Math.max(0.55, rx - 0.03));
      }
    }
    legendCutoffRatioX = earliestLegendRatio;
  }
  const activeMaxWorldX = minWorldX + bg.widthMeters * legendCutoffRatioX;

  interface CadBuildingCandidate {
    polygon: Point2D[];
    area: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    centroid: Point2D;
    source: 'polygon' | 'grid';
    layer: string;
  }

  const rawCandidates: CadBuildingCandidate[] = [];

  // ==================== STAGE A: DIRECT CLOSED CAD POLYGONS ====================
  for (const poly of doc.polygons) {
    if (!effectiveBuildingLayerSet.has(poly.layer)) continue;
    if (!poly.points || poly.points.length < 3) continue;

    const worldPts = poly.points.map((p) => toWorld(p.x, p.y));
    const first = worldPts[0];
    const last = worldPts[worldPts.length - 1];
    let perim = 0;
    for (let i = 0; i < worldPts.length - 1; i++) {
      perim += distance2D(worldPts[i], worldPts[i + 1]);
    }
    const closeDist = distance2D(first, last);
    const isClosed = poly.closed || closeDist <= Math.max(0.6, perim * 0.02);
    if (!isClosed) continue;

    const cleaned = simplifyClosedPolygon(worldPts, 0.2);
    if (cleaned.length < 3) continue;
    // Skip red/colored camera FOV cones (triangles/sectors) so they are never mistaken for 3D buildings!
    if ((isAciAccentColor(poly.colorIndex, poly.rgb) || poly.isSolid) && detectCameraFovCone(cleaned)) {
      continue;
    }

    const area = Math.round(polygonArea(cleaned) * 10) / 10;
    if (area < minBuildingAreaM2 || area > maxBuildingAreaM2) continue;

    const m = computePolyObbMetrics(cleaned);
    const minSide = Math.min(m.w, m.h);
    const maxSide = Math.max(m.w, m.h);
    if (minSide < 2.5) continue;
    if (maxSide / Math.max(0.1, minSide) > 8.5) continue;
    if (m.fillRatio < 0.4) continue;

    const centroid = polyCentroid2D(cleaned);
    if (centroid.x > activeMaxWorldX) continue;

    rawCandidates.push({
      polygon: cleaned,
      area,
      minX: m.minX,
      maxX: m.maxX,
      minY: m.minY,
      maxY: m.maxY,
      centroid,
      source: 'polygon',
      layer: poly.layer,
    });
  }

  // ==================== STAGE A2: EXACT VECTOR CLOSED LOOPS FROM LOOSE LINE SEGMENTS ====================
  const structuralSegs = doc.segments.filter(
    (s) => effectiveBuildingLayerSet.has(s.layer) && !isAciRed(s.colorIndex, s.rgb)
  );
  if (structuralSegs.length >= 3) {
    const vKey = (x: number, y: number) => `${Math.round(x * 10)}:${Math.round(y * 10)}`;
    const adj = new Map<string, Array<{ nextKey: string; layer: string }>>();
    const ptByKey = new Map<string, Point2D>();
    for (const s of structuralSegs) {
      if (s.fromClosedPoly) continue; // Already handled in Stage A1
      const p1 = toWorld(s.start.x, s.start.y);
      const p2 = toWorld(s.end.x, s.end.y);
      if (distance2D(p1, p2) < 0.5) continue;
      const k1 = vKey(p1.x, p1.y);
      const k2 = vKey(p2.x, p2.y);
      if (k1 === k2) continue;
      ptByKey.set(k1, p1);
      ptByKey.set(k2, p2);
      const a1 = adj.get(k1) ?? [];
      if (!a1.some((e) => e.nextKey === k2)) a1.push({ nextKey: k2, layer: s.layer });
      adj.set(k1, a1);
      const a2 = adj.get(k2) ?? [];
      if (!a2.some((e) => e.nextKey === k1)) a2.push({ nextKey: k1, layer: s.layer });
      adj.set(k2, a2);
    }

    const visitedLoopKey = new Set<string>();
    for (const [startKey, neighbors] of adj.entries()) {
      if (visitedLoopKey.has(startKey) || neighbors.length !== 2) continue;
      const loopKeys: string[] = [startKey];
      visitedLoopKey.add(startKey);
      let prev = startKey;
      let curr = neighbors[0].nextKey;
      let closed = false;
      let guard = 0;
      while (guard++ < 32) {
        if (curr === startKey) {
          closed = true;
          break;
        }
        if (visitedLoopKey.has(curr)) break;
        const curN = adj.get(curr);
        if (!curN || curN.length !== 2) break;
        visitedLoopKey.add(curr);
        loopKeys.push(curr);
        const next = curN[0].nextKey === prev ? curN[1].nextKey : curN[0].nextKey;
        prev = curr;
        curr = next;
      }
      if (!closed || loopKeys.length < 3) continue;
      const cleaned = simplifyClosedPolygon(loopKeys.map((k) => ptByKey.get(k)!), 0.2);
      if (cleaned.length < 3) continue;
      const area = Math.round(polygonArea(cleaned) * 10) / 10;
      if (area < minBuildingAreaM2 || area > maxBuildingAreaM2) continue;
      const m = computePolyObbMetrics(cleaned);
      if (Math.min(m.w, m.h) < 2.5 || Math.max(m.w, m.h) / Math.max(0.1, Math.min(m.w, m.h)) > 8.5) continue;
      if (m.fillRatio < 0.4) continue;
      const centroid = polyCentroid2D(cleaned);
      if (centroid.x > activeMaxWorldX) continue;

      rawCandidates.push({
        polygon: cleaned,
        area,
        minX: m.minX,
        maxX: m.maxX,
        minY: m.minY,
        maxY: m.maxY,
        centroid,
        source: 'polygon',
        layer: neighbors[0].layer,
      });
    }
  }

  // ==================== STAGE B: VIRTUAL GRID RASTER FLOOD-FILL FOR LOOSE LINES ====================
  // Catches buildings drawn from separate LINE segments, roof ridges, double walls, or T-junctions!
  if (structuralSegs.length >= 4 && bg.widthMeters >= 3 && bg.heightMeters >= 3) {
    const pad = 4; // 4px border padding so buildings touching the outer drawing edge still close cleanly
    const activeW = Math.max(3, activeMaxWorldX - minWorldX);
    const activeH = Math.max(3, bg.heightMeters);
    const maxGridEdge = 860;
    const gridScale = maxGridEdge / Math.max(activeW, activeH);
    const innerW = Math.max(32, Math.round(activeW * gridScale));
    const innerH = Math.max(32, Math.round(activeH * gridScale));
    const gw = innerW + pad * 2;
    const gh = innerH + pad * 2;
    const totalPx = gw * gh;

    const lineGrid = new Uint8Array(totalPx);
    const wxToGx = (wx: number) => pad + ((wx - minWorldX) / activeW) * (innerW - 1);
    const wyToGy = (wy: number) => pad + ((wy - minWorldY) / activeH) * (innerH - 1);
    const gxToWx = (gx: number) => minWorldX + ((gx - pad) / Math.max(1, innerW - 1)) * activeW;
    const gyToWy = (gy: number) => minWorldY + ((gy - pad) / Math.max(1, innerH - 1)) * activeH;

    for (const s of structuralSegs) {
      const a = toWorld(s.start.x, s.start.y);
      const b = toWorld(s.end.x, s.end.y);
      if (distance2D(a, b) < 0.2) continue;
      if (a.x > activeMaxWorldX + 2 && b.x > activeMaxWorldX + 2) continue;
      drawGridLine(lineGrid, gw, gh, wxToGx(a.x), wyToGy(a.y), wxToGx(b.x), wyToGy(b.y));
    }

    // Seal tiny 1px CAD drafting snaps/gaps
    const barrier = dilateBinary(lineGrid, gw, gh, 1);
    const visited = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);

    const floodExterior = (seed: number) => {
      if (visited[seed] || barrier[seed]) return;
      let head = 0;
      let tail = 0;
      queue[tail++] = seed;
      visited[seed] = 1;
      while (head < tail) {
        const cur = queue[head++];
        const x = cur % gw;
        const y = (cur - x) / gw;
        if (x > 0) {
          const n = cur - 1;
          if (!visited[n] && !barrier[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (x + 1 < gw) {
          const n = cur + 1;
          if (!visited[n] && !barrier[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (y > 0) {
          const n = cur - gw;
          if (!visited[n] && !barrier[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (y + 1 < gh) {
          const n = cur + gw;
          if (!visited[n] && !barrier[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    };

    for (let x = 0; x < gw; x++) {
      floodExterior(x);
      floodExterior((gh - 1) * gw + x);
    }
    for (let y = 0; y < gh; y++) {
      floodExterior(y * gw);
      floodExterior(y * gw + (gw - 1));
    }

    const mPerPxX = activeW / Math.max(1, innerW - 1);
    const mPerPxY = activeH / Math.max(1, innerH - 1);
    const m2PerPx = mPerPxX * mPerPxY;
    const compXs = new Int32Array(totalPx);
    const compYs = new Int32Array(totalPx);

    for (let y = pad; y < gh - pad; y++) {
      for (let x = pad; x < gw - pad; x++) {
        const startIdx = y * gw + x;
        if (visited[startIdx] || barrier[startIdx]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = startIdx;
        visited[startIdx] = 1;
        while (head < tail) {
          const cur = queue[head++];
          const cxPx = cur % gw;
          const cyPx = (cur - cxPx) / gw;
          compXs[head - 1] = cxPx;
          compYs[head - 1] = cyPx;

          if (cxPx > 0) {
            const n = cur - 1;
            if (!visited[n] && !barrier[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cxPx + 1 < gw) {
            const n = cur + 1;
            if (!visited[n] && !barrier[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cyPx > 0) {
            const n = cur - gw;
            if (!visited[n] && !barrier[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cyPx + 1 < gh) {
            const n = cur + gw;
            if (!visited[n] && !barrier[n]) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
        }

        if (tail < 12) continue;
        // Compensate slightly for the 1px dilation inward erosion of the perimeter
        const obb = computeOrientedBuildingBox(compXs, compYs, tail);
        const wM = (obb.orientedW + 2) * mPerPxX;
        const hM = (obb.orientedH + 2) * mPerPxY;
        const estArea = Math.round(Math.max(tail * m2PerPx, wM * hM * obb.fillRatio) * 10) / 10;
        if (estArea < minBuildingAreaM2 || estArea > maxBuildingAreaM2) continue;
        if (Math.min(wM, hM) < 2.6) continue;
        if (Math.max(wM / hM, hM / wM) > 7.5) continue;
        if (obb.fillRatio < 0.52) continue;

        // Expand corners outward by ~1px along their offset from center to compensate dilation
        const centerPxX = obb.corners.reduce((s, p) => s + p.x, 0) / 4;
        const centerPxY = obb.corners.reduce((s, p) => s + p.y, 0) / 4;
        const worldCorners: Point2D[] = obb.corners.map((p) => {
          const dx = p.x - centerPxX;
          const dy = p.y - centerPxY;
          const len = Math.max(1e-3, Math.hypot(dx, dy));
          return {
            x: roundToMm(gxToWx(p.x + (dx / len) * 1.0)),
            y: roundToMm(gyToWy(p.y + (dy / len) * 1.0)),
          };
        });
        const area = Math.round(polygonArea(worldCorners) * 10) / 10;
        if (area < minBuildingAreaM2 || area > maxBuildingAreaM2) continue;

        const m = computePolyObbMetrics(worldCorners);
        const centroid = polyCentroid2D(worldCorners);
        if (centroid.x > activeMaxWorldX) continue;

        rawCandidates.push({
          polygon: worldCorners,
          area,
          minX: m.minX,
          maxX: m.maxX,
          minY: m.minY,
          maxY: m.maxY,
          centroid,
          source: 'grid',
          layer: 'CAD',
        });
      }
    }
  }

  if (rawCandidates.length === 0) {
    return {
      zones: [],
      legendCutoffRatioX,
      detectedUnit: bg.detectedUnit,
      widthMeters: bg.widthMeters,
      heightMeters: bg.heightMeters,
    };
  }

  // ==================== STAGE C: REJECT OUTER COMPOUND FENCES & SCHEDULE TABLE CELLS ====================
  const tolTable = Math.max(1.0, bg.widthMeters * 0.008);
  const rejected = new Array<boolean>(rawCandidates.length).fill(false);

  for (let i = 0; i < rawCandidates.length; i++) {
    const a = rawCandidates[i];

    // 1. Reject outer site perimeter / compound boundary that encloses >= 2 other building candidates
    let enclosedCount = 0;
    for (let j = 0; j < rawCandidates.length; j++) {
      if (i === j) continue;
      const b = rawCandidates[j];
      if (b.area < a.area * 0.65 && pointInPoly2D(b.centroid, a.polygon)) {
        enclosedCount++;
      }
    }
    if (enclosedCount >= 2 && a.area > siteAreaM2 * 0.2) {
      rejected[i] = true;
      continue;
    }

    // 2. Reject stacked legend / schedule TABLE CELLS (>= 4 boxes aligned vertically with same X span)
    let alignedStack = 0;
    for (let j = 0; j < rawCandidates.length; j++) {
      if (i === j) continue;
      const b = rawCandidates[j];
      if (Math.abs(a.minX - b.minX) <= tolTable && Math.abs(a.maxX - b.maxX) <= tolTable) {
        const vertGap = Math.min(Math.abs(a.maxY - b.minY), Math.abs(b.maxY - a.minY));
        const rowH = Math.max(1, a.maxY - a.minY);
        if (vertGap <= Math.max(2.0, rowH * 1.4)) {
          alignedStack++;
        }
      }
    }
    if (alignedStack >= 3) {
      rejected[i] = true;
    }
  }

  const survivors = rawCandidates.filter((_, idx) => !rejected[idx]);

  // Deduplicate & resolve nesting:
  // Sort exact vector polygons ('polygon') before rasterized ('grid'), and larger areas before smaller inner rooms
  survivors.sort((a, b) => {
    if (a.source !== b.source) return a.source === 'polygon' ? -1 : 1;
    return b.area - a.area;
  });

  const kept: CadBuildingCandidate[] = [];
  for (const cand of survivors) {
    if (kept.length >= 80) break;

    const overlapsExisting = kept.some((existing) => {
      // Exact centroid containment (duplicate detection or inner partition inside warehouse)
      if (pointInPoly2D(cand.centroid, existing.polygon)) return true;
      if (pointInPoly2D(existing.centroid, cand.polygon) && cand.source === 'grid') return true;

      // Bounding box IoU overlap check
      const ix0 = Math.max(cand.minX, existing.minX);
      const iy0 = Math.max(cand.minY, existing.minY);
      const ix1 = Math.min(cand.maxX, existing.maxX);
      const iy1 = Math.min(cand.maxY, existing.maxY);
      if (ix1 > ix0 && iy1 > iy0) {
        const inter = (ix1 - ix0) * (iy1 - iy0);
        const minBox = Math.min(
          (cand.maxX - cand.minX) * (cand.maxY - cand.minY),
          (existing.maxX - existing.minX) * (existing.maxY - existing.minY)
        );
        if (inter / Math.max(1e-3, minBox) > 0.55) return true;
      }
      return false;
    });

    if (!overlapsExisting) {
      kept.push(cand);
    }
  }

  // Sort top-to-bottom, left-to-right for tidy default K1, K2... numbering
  kept.sort((a, b) => {
    const rowBand = Math.max(8, bg.heightMeters * 0.08);
    const rDiff = Math.floor((a.minY - minWorldY) / rowBand) - Math.floor((b.minY - minWorldY) / rowBand);
    if (rDiff !== 0) return rDiff;
    return a.minX - b.minX;
  });

  // ==================== STAGE D: AUTO-NAME FROM CAD TEXTS & BUILD 3D ZONES ====================
  const usedCodes = new Set<string>();
  const ts = Date.now();
  const zones: SiteZoneBuilding[] = [];

  kept.forEach((item, idx) => {
    // Match best CAD TEXT / MTEXT inside or right next to this building footprint
    const insideTexts = worldTexts
      .filter((wt) => isUsefulBuildingText(wt.text) && pointInPoly2D(wt.pos, item.polygon))
      .sort((a, b) => distance2D(a.pos, item.centroid) - distance2D(b.pos, item.centroid));

    const matchedLabel = insideTexts[0]?.text ?? null;
    const classified = classifyBuildingFromLabel(matchedLabel, item.area);
    const isWarehouse = classified.group === 'warehouse';
    const groupMeta =
      SITE_BUILDING_GROUPS.find((g) => g.id === classified.group) ?? SITE_BUILDING_GROUPS[0];

    let code = classified.code ?? (isWarehouse ? `K${idx + 1}` : `CT${idx + 1}`);
    if (usedCodes.has(code)) {
      let suffix = 2;
      while (usedCodes.has(`${code}-${suffix}`)) suffix++;
      code = `${code}-${suffix}`;
    }
    usedCodes.add(code);

    const name =
      classified.name ?? (isWarehouse ? `Nhà kho ${code}` : `${groupMeta.label} ${code}`);
    const heightMeters = isWarehouse
      ? defaultWarehouseHeight
      : Math.max(2.6, Math.min(defaultBuildingHeight, groupMeta.defaultHeight));
    const bb = polygonBoundingSize(item.polygon);

    zones.push({
      id: `zone-cad-${ts}-${idx + 1}`,
      code,
      name,
      group: classified.group,
      floorCount: 1,
      plannedAreaM2: item.area,
      heightMeters,
      polygon: item.polygon,
      color: groupMeta.defaultColor,
      phase: 'existing',
      note: matchedLabel
        ? `Tự tách khối 3D từ bản vẽ CAD (${matchedLabel})`
        : 'Tự tách khối 3D từ bản vẽ AutoCAD (.DWG/.DXF)',
      floors: createEmptyBuildingFloors(
        code,
        name,
        1,
        heightMeters,
        { width: bb.width, depth: bb.depth },
        isWarehouse
      ),
    });
  });

  return {
    zones,
    legendCutoffRatioX,
    detectedUnit: bg.detectedUnit,
    widthMeters: bg.widthMeters,
    heightMeters: bg.heightMeters,
  };
}

/**
 * Promotes closed building-sized footprints (polylines AND loose-line loops) in an AutoCAD .DWG/.DXF
 * masterplan into real 3D SiteZoneBuildings!
 */
export function extractSiteZonesFromDxf(
  doc: ParsedDxfDocument,
  options: ExtractSiteZonesDxfOptions = {}
): SiteZoneBuilding[] {
  return extractSiteZonesFromDxfDetailed(doc, options).zones;
}

export interface GeminiSitePlanAnalysis {
  summary: string;
  buildings: Array<{
    code: string;
    name: string;
    group: SiteBuildingGroup;
    x: number;
    y: number;
    w: number;
    h: number;
    heightMeters?: number;
  }>;
  routes: Array<{
    type: 'fiber_optic' | 'control_cable' | 'cat6_utp' | 'power_cable' | 'conduit_hdpe';
    name?: string;
    points: Array<{ x: number; y: number }>;
  }>;
  devices: Array<{
    type: InfraDeviceType;
    code?: string;
    name?: string;
    x: number;
    y: number;
  }>;
}

export function buildSiteEntitiesFromGeminiAnalysis(
  analysis: GeminiSitePlanAnalysis,
  underlay: Pick<BlueprintUnderlay, 'widthMeters' | 'heightMeters' | 'offsetX' | 'offsetY' | 'rotation'>
): Pick<SiteVectorizeResult, 'zones' | 'routes' | 'devices'> {
  const worldOpts = {
    widthMeters: underlay.widthMeters,
    heightMeters: underlay.heightMeters,
    offsetX: underlay.offsetX,
    offsetY: underlay.offsetY,
    rotation: underlay.rotation,
  };
  const toWorld = (nx: number, ny: number): Point2D =>
    imgPixelToSiteWorld(nx * 1000, ny * 1000, 1000, 1000, worldOpts);

  const ts = Date.now();
  const zones: SiteZoneBuilding[] = [];

  analysis.buildings.forEach((b, idx) => {
    const p1 = toWorld(b.x, b.y);
    const p2 = toWorld(b.x + b.w, b.y);
    const p3 = toWorld(b.x + b.w, b.y + b.h);
    const p4 = toWorld(b.x, b.y + b.h);
    const poly = [p1, p2, p3, p4];
    const area = Math.round(polygonArea(poly) * 10) / 10;
    if (area < 8) return;
    const bb = polygonBoundingSize(poly);
    const groupMeta =
      SITE_BUILDING_GROUPS.find((g) => g.id === b.group) ?? SITE_BUILDING_GROUPS[0];
    const heightMeters = b.heightMeters && b.heightMeters >= 1.5 ? b.heightMeters : groupMeta.defaultHeight;
    const code = b.code?.trim() || `K${idx + 1}`;
    const name = b.name?.trim() || `Nhà ${code}`;

    zones.push({
      id: `zone-ai-${ts}-${idx + 1}`,
      code,
      name,
      group: b.group,
      floorCount: 1,
      plannedAreaM2: area,
      heightMeters,
      polygon: poly,
      color: groupMeta.defaultColor,
      phase: 'existing',
      note: 'AI Gemini nhận diện từ bản vẽ Tổng mặt bằng',
      floors: createEmptyBuildingFloors(
        code,
        name,
        1,
        heightMeters,
        { width: bb.width, depth: bb.depth },
        b.group === 'warehouse'
      ),
    });
  });

  const routes: CableRouteElement[] = [];
  analysis.routes.forEach((r, idx) => {
    const pts = r.points.map((p) => toWorld(p.x, p.y));
    if (pts.length < 2) return;
    const spec = getCableRouteSpec(r.type);
    const code = `${spec.codePrefix}-${idx + 1}`;
    routes.push({
      id: `route-ai-${ts}-${idx + 1}`,
      type: r.type,
      code,
      name: r.name?.trim() || `${spec.shortName} ${code}`,
      points: pts,
      cableCount: 1,
      slackPercent: spec.defaultSlackPercent,
      unitPricePerMeter: spec.defaultPricePerMeter,
      phase: 'new',
      note: 'AI Gemini nhận diện từ bản vẽ Tổng mặt bằng',
    });
  });

  const devices: InfraDeviceElement[] = [];
  analysis.devices.forEach((d, idx) => {
    const pos = toWorld(d.x, d.y);
    const spec = getInfraDeviceSpec(d.type);
    const code = d.code?.trim() || `${spec.codePrefix}-${String(idx + 1).padStart(2, '0')}`;
    devices.push({
      id: `dev-ai-${ts}-${idx + 1}`,
      type: d.type,
      code,
      name: d.name?.trim() || `${spec.shortName} ${code}`,
      position: pos,
      elevationOffset: spec.defaultElevation,
      rotation: 0,
      fovDeg: spec.defaultFovDeg,
      fovRange: spec.defaultFovRange,
      zoneId: findContainingZoneId(pos, zones),
      unitPrice: spec.defaultPriceVnd,
      phase: 'new',
      note: 'AI Gemini nhận diện từ bản vẽ Tổng mặt bằng',
    });
  });

  return { zones, routes, devices };
}

const CAD_CABLE_LAYER_RE =
  /(cap|cable|quang|fiber|fibre|elv|truyen|mang|lan|net|signal|tin_hieu|tuyen|conduit|ong_luon)/i;
const CAD_DEVICE_LAYER_RE =
  /(cam|camera|cctv|an_ninh|thiet_bi|thietbi|tb_|_tb|device|dev|sensor|cb_|tu_dien|tu_mang|tu_tt|cabinet|rack|switch|poe|ho_ga|hoga|manhole|rfid|den|light|loa|speaker|barrier|cong_tu|fov|vung_cam|goc_quay)/i;
const CAD_NON_DEVICE_BLOCK_RE =
  /(khung|title|border|north|bac|mui_ten|arrow|tree|cay|car|xe|dim|leader|grid|axis|truc|scale|ty_le|cot|column|door|cua|window|stair|cau_thang)/i;

function rgbChannels(rgb: number | undefined): { r: number; g: number; b: number } | null {
  if (typeof rgb !== 'number' || rgb <= 0 || rgb > 0xffffff) return null;
  return { r: (rgb >> 16) & 255, g: (rgb >> 8) & 255, b: rgb & 255 };
}

function isAciBlue(colorIndex: number | undefined, rgb?: number): boolean {
  const ch = rgbChannels(rgb);
  if (ch && ch.b >= 120 && ch.b - ch.r >= 35 && ch.b >= ch.g - 15) return true;
  if (!colorIndex) return false;
  return colorIndex === 5 || (colorIndex >= 130 && colorIndex <= 179);
}

function isAciRed(colorIndex: number | undefined, rgb?: number): boolean {
  const ch = rgbChannels(rgb);
  if (ch && ch.r >= 135 && ch.r - ch.g >= 35 && ch.r - ch.b >= 30) return true;
  if (!colorIndex) return false;
  return colorIndex === 1 || (colorIndex >= 10 && colorIndex <= 29);
}

function isAciCyan(colorIndex: number | undefined, rgb?: number): boolean {
  const ch = rgbChannels(rgb);
  if (ch && ch.g >= 130 && ch.b >= 130 && ch.r <= 110) return true;
  if (!colorIndex) return false;
  return colorIndex === 4 || (colorIndex >= 120 && colorIndex <= 129);
}

function isAciAccentColor(colorIndex: number | undefined, rgb?: number): boolean {
  if (isAciRed(colorIndex, rgb) || isAciCyan(colorIndex, rgb)) return true;
  if (!colorIndex) return false;
  // Magenta / orange / vivid yellow-orange often used for ELV symbols & FOV cones
  return colorIndex === 6 || (colorIndex >= 30 && colorIndex <= 49) || (colorIndex >= 190 && colorIndex <= 245);
}

function aciToCanvasStroke(
  colorIndex: number | undefined,
  layer: string,
  rgb?: number
): { color: string; width: number } {
  if (isAciRed(colorIndex, rgb) || CAD_DEVICE_LAYER_RE.test(layer)) {
    return { color: '#DC2626', width: 2.2 };
  }
  if (isAciBlue(colorIndex, rgb) || CAD_CABLE_LAYER_RE.test(layer)) {
    return { color: '#2563EB', width: 2.4 };
  }
  const ch = rgbChannels(rgb);
  if (ch) {
    // Avoid white/ultra-light TrueColor vanishing on white CAD paper
    const luma = 0.299 * ch.r + 0.587 * ch.g + 0.114 * ch.b;
    if (luma < 215) {
      return { color: `rgb(${ch.r},${ch.g},${ch.b})`, width: 1.4 };
    }
  }
  if (!colorIndex || colorIndex === 7 || colorIndex === 8 || colorIndex === 9 || colorIndex >= 250) {
    return { color: '#334155', width: 1.1 };
  }
  if (colorIndex === 3 || (colorIndex >= 70 && colorIndex <= 119)) {
    return { color: '#15803D', width: 1.2 };
  }
  if (colorIndex === 4 || (colorIndex >= 120 && colorIndex <= 129)) {
    return { color: '#0284C7', width: 1.4 };
  }
  if (colorIndex === 2 || (colorIndex >= 30 && colorIndex <= 59)) {
    return { color: '#B45309', width: 1.2 };
  }
  if (colorIndex === 6 || (colorIndex >= 190 && colorIndex <= 239)) {
    return { color: '#9333EA', width: 1.4 };
  }
  return { color: '#334155', width: 1.1 };
}

interface DetectedCadFovCone {
  apex: Point2D;
  /** Heading direction in Kubo 2D world (+X right, +Y down) */
  rotation: number;
  fovDeg: number;
  fovRange: number;
  layer: string;
  used: boolean;
}

/**
 * Geometrically detects whether a CAD closed polygon (HATCH / SOLID / LWPOLYLINE)
 * represents a Camera Field-of-View (FOV) triangle or circular fan/sector wedge.
 * Returns exact camera apex, heading angle, opening angle (deg), and range (m).
 */
function detectCameraFovCone(rawPts: Point2D[]): Omit<DetectedCadFovCone, 'layer' | 'used'> | null {
  const pts = simplifyClosedPolygon(rawPts, 0.15);
  if (pts.length < 3 || pts.length > 48) return null;

  const n = pts.length;
  let bestScore = -1;
  let bestCone: Omit<DetectedCadFovCone, 'layer' | 'used'> | null = null;

  for (let i = 0; i < n; i++) {
    const apex = pts[i];
    const pPrev = pts[(i - 1 + n) % n];
    const pNext = pts[(i + 1) % n];
    const len1 = distance2D(apex, pPrev);
    const len2 = distance2D(apex, pNext);

    // Camera FOV rays typically range from 3.5m to 85m and are nearly equal length
    if (len1 < 3.5 || len2 < 3.5 || len1 > 85 || len2 > 85) continue;
    const ratio = Math.min(len1, len2) / Math.max(len1, len2);
    if (ratio < 0.72) continue;

    const avgR = (len1 + len2) * 0.5;
    const v1x = (pPrev.x - apex.x) / len1;
    const v1y = (pPrev.y - apex.y) / len1;
    const v2x = (pNext.x - apex.x) / len2;
    const v2y = (pNext.y - apex.y) / len2;
    const dot = Math.max(-1, Math.min(1, v1x * v2x + v1y * v2y));
    const angleRad = Math.acos(dot);
    const angleDeg = (angleRad * 180) / Math.PI;
    if (angleDeg < 18 || angleDeg > 155) continue;

    // For > 3 vertices (circular sector fan), verify all other vertices lie near the arc radius avgR!
    let radialErrSum = 0;
    let validArc = true;
    if (n > 3) {
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const dk = distance2D(apex, pts[k]);
        const relErr = Math.abs(dk - avgR) / avgR;
        if (relErr > 0.25) {
          validArc = false;
          break;
        }
        radialErrSum += relErr;
      }
      if (!validArc) continue;
    } else {
      // Triangle wedge: verify base edge isn't much longer than rays (reject ultra-flat obtuse slivers)
      const baseLen = distance2D(pPrev, pNext);
      if (baseLen < avgR * 0.28 || baseLen > avgR * 1.98) continue;
    }

    // Bisector direction pointing from apex through the interior of the wedge
    let bx = v1x + v2x;
    let by = v1y + v2y;
    if (Math.hypot(bx, by) < 1e-3) continue;
    // Ensure bisector points toward the centroid of the wedge (handles >180 wrap safety)
    const ctr = polyCentroid2D(pts);
    if (bx * (ctr.x - apex.x) + by * (ctr.y - apex.y) < 0) {
      bx = -bx;
      by = -by;
    }
    const rotation = Math.atan2(by, bx);
    const score = (n > 3 ? 2.0 : 1.0) + ratio - (n > 3 ? radialErrSum / (n - 1) : 0);
    if (score > bestScore) {
      bestScore = score;
      bestCone = {
        apex,
        rotation,
        fovDeg: Math.max(25, Math.min(150, Math.round(angleDeg))),
        fovRange: Math.max(5, Math.min(70, Math.round(avgR * 10) / 10)),
      };
    }
  }

  return bestCone;
}

function classifyCadDeviceType(
  hintText: string,
  isInsideBuilding: boolean,
  colorIndex?: number,
  rgb?: number
): InfraDeviceType | null {
  const s = hintText.toLowerCase();
  if (/(ho_ga|hoga|h[oố]\s*ga|manhole|be_cap|b[eể]\s*c[aá]p|ga_cap)/i.test(s)) return 'manhole';
  if (/(tu_trung_tam|trung_tam|central|nvr|dvr|dieu_khien|tu_dk)/i.test(s)) return 'central_cabinet';
  if (/(rack|tu_mang|t[uủ]\s*m[aạ]ng|switch|server|odf)/i.test(s)) return 'network_rack';
  if (/(tu_moi_truong|moi_truong|env|tu_ngoai|tu_dien|cabinet|tu_pccc|jb|junction)/i.test(s)) return 'env_cabinet';
  if (/(nhiet|do_am|temp|humid|th_sens)/i.test(s)) return 'temp_humidity_sensor';
  if (/(gas|khi|khoi|smoke|fire|bao_chay|chay)/i.test(s)) return 'gas_sensor';
  if (/(rfid_ant|anten|antenna)/i.test(s)) return 'rfid_antenna';
  if (/(rfid|dau_doc|reader|access|the_tu)/i.test(s)) return 'rfid_reader';
  if (/(dome|hinh_cau|cau|ban_cau|trong_nha|cam_in|cam_trong)/i.test(s)) return 'dome_camera';
  if (/(bullet|hinh_hop|than|ngoai_troi|cam_out|cam_ngoai|ptz|box_cam)/i.test(s)) return 'bullet_camera';
  if (/(cam|camera|cctv|an_ninh|fov|vung_cam)/i.test(s)) {
    return isInsideBuilding ? 'dome_camera' : 'bullet_camera';
  }
  if (isAciCyan(colorIndex, rgb)) return 'manhole';
  if (isAciRed(colorIndex, rgb)) return isInsideBuilding ? 'dome_camera' : 'bullet_camera';
  return null;
}

/**
 * Renders a parsed AutoCAD (.DWG / .DXF) document into a high-resolution crisp blueprint PNG Data URL
 * preserving AutoCAD colors (red devices, blue cables, slate architecture) and readable TEXT/MTEXT labels.
 * Enables full Image-parity features for CAD files: 2D/3D underlay, 2-point scale calibration, opacity,
 * North rotation, visual verification preview, and Gemini AI Vision label reading!
 */
export function renderCadDocToDataUrl(
  doc: ParsedDxfDocument,
  options: {
    unitOverride?: 'auto' | 'm' | 'cm' | 'mm';
    selectedLayers?: Set<string>;
    maxEdge?: number;
  } = {}
): {
  dataUrl: string;
  aspectRatio: number;
  widthMeters: number;
  heightMeters: number;
  detectedUnit: 'm' | 'cm' | 'mm';
} {
  const { unitOverride = 'auto', selectedLayers, maxEdge = 2200 } = options;
  const bg = extractSiteDxfBackground(doc, {
    unitOverride,
    selectedLayers,
    maxSegments: 28000,
  });

  const wM = Math.max(1, bg.widthMeters || 100);
  const hM = Math.max(1, bg.heightMeters || 80);
  const aspectRatio = Math.max(0.15, Math.min(8, wM / hM));

  let canvasW = maxEdge;
  let canvasH = Math.max(200, Math.round(maxEdge / aspectRatio));
  if (canvasH > maxEdge) {
    canvasH = maxEdge;
    canvasW = Math.max(200, Math.round(maxEdge * aspectRatio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', aspectRatio, widthMeters: wM, heightMeters: hM, detectedUnit: bg.detectedUnit };
  }

  // Clean CAD paper background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const { cx, cy, scale } = bg.transform;
  const toCanvasX = (wx: number) => ((wx + wM * 0.5) / wM) * canvasW;
  const toCanvasY = (wy: number) => ((wy + hM * 0.5) / hM) * canvasH;

  // Render translucent CAD HATCH fills first (so red camera FOV cones & zone fills show vividly!)
  const visibleHatches = (doc.hatches ?? []).filter(
    (h) => !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(h.layer)
  );
  if (visibleHatches.length > 0) {
    ctx.save();
    const hatchCap = Math.min(visibleHatches.length, 600);
    for (let i = 0; i < hatchCap; i++) {
      const h = visibleHatches[i];
      if (!h.points || h.points.length < 3) continue;
      const isRedFill = isAciRed(h.colorIndex, h.rgb) || CAD_DEVICE_LAYER_RE.test(h.layer);
      const isBlueFill = isAciBlue(h.colorIndex, h.rgb) || CAD_CABLE_LAYER_RE.test(h.layer);
      if (!isRedFill && !isBlueFill && !h.solidFill) continue;
      ctx.beginPath();
      ctx.moveTo(toCanvasX((h.points[0].x - cx) * scale), toCanvasY((-h.points[0].y - cy) * scale));
      for (let k = 1; k < h.points.length; k++) {
        ctx.lineTo(toCanvasX((h.points[k].x - cx) * scale), toCanvasY((-h.points[k].y - cy) * scale));
      }
      ctx.closePath();
      if (isRedFill) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.24)';
      } else if (isBlueFill) {
        ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
      } else {
        const st = aciToCanvasStroke(h.colorIndex, h.layer, h.rgb);
        ctx.fillStyle = st.color;
        ctx.globalAlpha = 0.12;
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // Render CAD vector segments grouped by stroke style for fast crisp output
  const buckets = new Map<string, { color: string; width: number; segs: Array<[number, number, number, number]> }>();
  const allSegs = doc.segments.filter(
    (s) => !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(s.layer)
  );
  const maxDrawSegs = 40000;
  const stride = allSegs.length > maxDrawSegs ? allSegs.length / maxDrawSegs : 1;

  for (let i = 0; i < (allSegs.length > maxDrawSegs ? maxDrawSegs : allSegs.length); i++) {
    const s = allSegs[Math.floor(i * stride)];
    const x1 = toCanvasX((s.start.x - cx) * scale);
    const y1 = toCanvasY((-s.start.y - cy) * scale);
    const x2 = toCanvasX((s.end.x - cx) * scale);
    const y2 = toCanvasY((-s.end.y - cy) * scale);
    if (
      (x1 < -50 && x2 < -50) ||
      (x1 > canvasW + 50 && x2 > canvasW + 50) ||
      (y1 < -50 && y2 < -50) ||
      (y1 > canvasH + 50 && y2 > canvasH + 50)
    ) {
      continue;
    }
    const style = aciToCanvasStroke(s.colorIndex, s.layer, s.rgb);
    const key = `${style.color}|${style.width}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { color: style.color, width: style.width, segs: [] };
      buckets.set(key, bucket);
    }
    bucket.segs.push([x1, y1, x2, y2]);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Draw architectural base lines first, then vivid colored cable/device overlays on top
  const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.width - b.width);
  for (const b of sortedBuckets) {
    ctx.strokeStyle = b.color;
    ctx.lineWidth = b.width;
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of b.segs) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  }

  // Render readable CAD TEXT / MTEXT labels on the rendered blueprint (capped for speed)
  const visibleTexts = doc.texts.filter(
    (t) => !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(t.layer)
  );
  if (visibleTexts.length > 0) {
    ctx.fillStyle = '#0F172A';
    ctx.textBaseline = 'middle';
    const pxPerMeter = canvasW / wM;
    const textCap = Math.min(visibleTexts.length, 600);
    for (let i = 0; i < textCap; i++) {
      const t = visibleTexts[i];
      const txt = t.text.trim();
      if (!txt || txt.length > 60) continue;
      const wx = (t.position.x - cx) * scale;
      const wy = (-t.position.y - cy) * scale;
      const px = toCanvasX(wx);
      const py = toCanvasY(wy);
      if (px < 0 || px > canvasW || py < 0 || py > canvasH) continue;
      const fontPx = Math.max(9, Math.min(28, Math.round((t.height || 1.2) * scale * pxPerMeter)));
      ctx.font = `600 ${fontPx}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillText(txt, px, py);
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspectRatio,
    widthMeters: wM,
    heightMeters: hM,
    detectedUnit: bg.detectedUnit,
  };
}

/**
 * Full-parity AutoCAD (.DWG / .DXF) site masterplan extractor returning the EXACT SAME
 * `SiteVectorizeResult` structure as `vectorizeSitePlanFromDataUrl` (buildings + cables + devices +
 * crisp CAD vector lines + normalized preview overlays + calibrated underlay alignment).
 */
export function extractSitePlanFromCadDoc(
  doc: ParsedDxfDocument,
  options: ExtractSiteZonesDxfOptions & {
    extractBuildings?: boolean;
    extractBlueCables?: boolean;
    extractRedDevices?: boolean;
    extractVectorSketch?: boolean;
    /** Optional calibrated underlay transform so CAD outputs follow user's 2-point calibration / rotation / offset */
    underlayTransform?: {
      widthMeters: number;
      heightMeters: number;
      offsetX: number;
      offsetY: number;
      rotation: number;
    };
  } = {}
): SiteVectorizeResult {
  const {
    unitOverride = 'auto',
    selectedLayers,
    extractBuildings = true,
    extractBlueCables = true,
    extractRedDevices = true,
    extractVectorSketch = true,
    excludeRightLegend = true,
    rightLimitRatio,
    minBuildingAreaM2 = 15,
    maxBuildingAreaM2 = 12000,
    defaultWarehouseHeight = 7.0,
    defaultBuildingHeight = 4.0,
    underlayTransform,
  } = options;

  const bg = extractSiteDxfBackground(doc, {
    unitOverride,
    selectedLayers,
    maxSegments: 16000,
  });

  const rawW = Math.max(1, bg.widthMeters || 100);
  const rawH = Math.max(1, bg.heightMeters || 80);
  const { cx, cy, scale } = bg.transform;

  // Map raw CAD meters (-rawW/2..rawW/2, -rawH/2..rawH/2) into calibrated underlay world space!
  const targetW = underlayTransform?.widthMeters ?? rawW;
  const targetH = underlayTransform?.heightMeters ?? rawH;
  const scaleX = targetW / rawW;
  const scaleY = targetH / rawH;
  const offX = underlayTransform?.offsetX ?? 0;
  const offY = underlayTransform?.offsetY ?? 0;
  const rot = underlayTransform?.rotation ?? 0;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const rawToWorld = (rx: number, ry: number): Point2D => {
    const sx = rx * scaleX;
    const sy = ry * scaleY;
    return {
      x: roundToMm(offX + sx * cosR - sy * sinR),
      y: roundToMm(offY + sx * sinR + sy * cosR),
    };
  };

  const rawToNorm = (rx: number, ry: number): Point2D => ({
    x: Math.max(0, Math.min(1, (rx + rawW * 0.5) / rawW)),
    y: Math.max(0, Math.min(1, (ry + rawH * 0.5) / rawH)),
  });

  // 1. Extract 3D buildings / warehouses
  const detail = extractBuildings
    ? extractSiteZonesFromDxfDetailed(doc, {
        unitOverride,
        selectedLayers,
        minBuildingAreaM2,
        maxBuildingAreaM2,
        excludeRightLegend,
        rightLimitRatio,
        defaultWarehouseHeight,
        defaultBuildingHeight,
      })
    : {
        zones: [],
        legendCutoffRatioX: rightLimitRatio ?? 1,
        detectedUnit: bg.detectedUnit,
        widthMeters: rawW,
        heightMeters: rawH,
      };

  const legendCutoffRatioX = detail.legendCutoffRatioX;
  const activeMaxRawX = legendCutoffRatioX >= 0.999 ? Infinity : -rawW * 0.5 + rawW * legendCutoffRatioX;

  const previewBuildingPolys: Array<{ code: string; points: Point2D[] }> = [];
  const zones: SiteZoneBuilding[] = detail.zones.map((z) => {
    previewBuildingPolys.push({
      code: z.code,
      points: z.polygon.map((p) => rawToNorm(p.x, p.y)),
    });
    const worldPoly = z.polygon.map((p) => rawToWorld(p.x, p.y));
    const area = Math.round(polygonArea(worldPoly) * 10) / 10;
    const bb = polygonBoundingSize(worldPoly);
    return {
      ...z,
      plannedAreaM2: area,
      polygon: worldPoly,
      floors: createEmptyBuildingFloors(
        z.code,
        z.name,
        z.floorCount,
        z.heightMeters,
        { width: bb.width, depth: bb.depth },
        z.group === 'warehouse'
      ),
    };
  });

  // 2. Extract Cable Routes from CAD cable layers OR AutoCAD Blue segments (ACI 5 / 130..179)
  const routes: CableRouteElement[] = [];
  const previewRouteLines: Point2D[][] = [];
  const ts = Date.now();

  if (extractBlueCables) {
    const cableSegs: Array<{ a: Point2D; b: Point2D }> = [];
    for (const s of doc.segments) {
      if (selectedLayers && selectedLayers.size > 0 && !selectedLayers.has(s.layer)) continue;
      if (!isAciBlue(s.colorIndex, s.rgb) && !CAD_CABLE_LAYER_RE.test(s.layer)) continue;
      const a: Point2D = { x: (s.start.x - cx) * scale, y: (-s.start.y - cy) * scale };
      const b: Point2D = { x: (s.end.x - cx) * scale, y: (-s.end.y - cy) * scale };
      if (distance2D(a, b) < 0.3) continue;
      if (a.x > activeMaxRawX && b.x > activeMaxRawX) continue;
      cableSegs.push({ a, b });
    }

    // Chain connected cable segments into clean continuous polylines
    const used = new Uint8Array(cableSegs.length);
    const snapTol = Math.max(0.6, rawW * 0.004);
    const chains: Point2D[][] = [];

    for (let i = 0; i < cableSegs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const chain: Point2D[] = [cableSegs[i].a, cableSegs[i].b];

      let extended = true;
      while (extended && chain.length < 160) {
        extended = false;
        const tail = chain[chain.length - 1];
        for (let j = 0; j < cableSegs.length; j++) {
          if (used[j]) continue;
          if (distance2D(tail, cableSegs[j].a) <= snapTol) {
            used[j] = 1;
            chain.push(cableSegs[j].b);
            extended = true;
            break;
          }
          if (distance2D(tail, cableSegs[j].b) <= snapTol) {
            used[j] = 1;
            chain.push(cableSegs[j].a);
            extended = true;
            break;
          }
        }
        const head = chain[0];
        for (let j = 0; j < cableSegs.length; j++) {
          if (used[j]) continue;
          if (distance2D(head, cableSegs[j].b) <= snapTol) {
            used[j] = 1;
            chain.unshift(cableSegs[j].a);
            extended = true;
            break;
          }
          if (distance2D(head, cableSegs[j].a) <= snapTol) {
            used[j] = 1;
            chain.unshift(cableSegs[j].b);
            extended = true;
            break;
          }
        }
      }

      const simplified = rdpSimplify(chain, Math.max(0.4, rawW * 0.002));
      let len = 0;
      for (let k = 0; k < simplified.length - 1; k++) {
        len += distance2D(simplified[k], simplified[k + 1]);
      }
      if (simplified.length >= 2 && len >= 3.0) {
        chains.push(simplified);
      }
    }

    chains.sort((a, b) => b.length - a.length);
    const fiberSpec = getCableRouteSpec('fiber_optic');
    for (let i = 0; i < Math.min(chains.length, 45); i++) {
      const ch = chains[i];
      previewRouteLines.push(ch.map((p) => rawToNorm(p.x, p.y)));
      const worldPts = ch.map((p) => rawToWorld(p.x, p.y));
      const code = `${fiberSpec.codePrefix}-${i + 1}`;
      routes.push({
        id: `route-cad-${ts}-${i + 1}`,
        type: 'fiber_optic',
        code,
        name: `Tuyến cáp ${code}`,
        points: worldPts,
        cableCount: 1,
        slackPercent: fiberSpec.defaultSlackPercent,
        unitPricePerMeter: fiberSpec.defaultPricePerMeter,
        phase: 'new',
        note: 'Tự tách tuyến cáp từ bản vẽ AutoCAD (.DWG/.DXF)',
      });
    }
  }

  // 3. Extract ELV Devices & Camera FOV Cones (4-stage CAD engine: FOV Cones + INSERT Blocks + Standalone Cones + Colored Symbols)
  const devices: InfraDeviceElement[] = [];
  const previewDevicePoints: Point2D[] = [];
  const previewDeviceFovs: SitePreviewDeviceFov[] = [];

  if (extractRedDevices) {
    const layerAllowed = (layer: string) =>
      !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(layer);

    // ---- Stage 3A: Detect ALL Camera FOV Cones from HATCHes, SOLID/fan LWPOLYLINEs, and ARCs ----
    const fovCones: DetectedCadFovCone[] = [];
    const addConeIfUnique = (
      cone: Omit<DetectedCadFovCone, 'layer' | 'used'>,
      layer: string
    ) => {
      if (cone.apex.x > activeMaxRawX) return;
      const dup = fovCones.some(
        (existing) =>
          distance2D(existing.apex, cone.apex) <= Math.max(1.8, rawW * 0.008) &&
          Math.abs(Math.atan2(Math.sin(existing.rotation - cone.rotation), Math.cos(existing.rotation - cone.rotation))) < 0.35
      );
      if (!dup) {
        fovCones.push({ ...cone, layer, used: false });
      }
    };

    for (const h of doc.hatches ?? []) {
      if (!layerAllowed(h.layer)) continue;
      if (!isAciAccentColor(h.colorIndex, h.rgb) && !CAD_DEVICE_LAYER_RE.test(h.layer)) continue;
      const pts = h.points.map((p) => ({ x: (p.x - cx) * scale, y: (-p.y - cy) * scale }));
      const cone = detectCameraFovCone(pts);
      if (cone) addConeIfUnique(cone, h.layer);
    }

    for (const poly of doc.polygons) {
      if (!layerAllowed(poly.layer)) continue;
      const isFovStyled =
        Boolean(poly.isSolid) ||
        isAciAccentColor(poly.colorIndex, poly.rgb) ||
        CAD_DEVICE_LAYER_RE.test(poly.layer);
      if (!isFovStyled || poly.points.length < 3) continue;
      const pts = poly.points.map((p) => ({ x: (p.x - cx) * scale, y: (-p.y - cy) * scale }));
      const cone = detectCameraFovCone(pts);
      if (cone) addConeIfUnique(cone, poly.layer);
    }

    for (const arc of doc.arcs) {
      if (!layerAllowed(arc.layer)) continue;
      if (!isAciAccentColor(arc.colorIndex, arc.rgb) && !CAD_DEVICE_LAYER_RE.test(arc.layer)) continue;
      const rMeters = arc.radius * scale;
      if (rMeters < 4 || rMeters > 80) continue;
      if (arc.spanDeg < 20 || arc.spanDeg > 155) continue;
      const apex: Point2D = { x: (arc.center.x - cx) * scale, y: (-arc.center.y - cy) * scale };
      const sp: Point2D = { x: (arc.startPoint.x - cx) * scale, y: (-arc.startPoint.y - cy) * scale };
      const ep: Point2D = { x: (arc.endPoint.x - cx) * scale, y: (-arc.endPoint.y - cy) * scale };
      const midX = (sp.x + ep.x) * 0.5 - apex.x;
      const midY = (sp.y + ep.y) * 0.5 - apex.y;
      if (Math.hypot(midX, midY) < 0.2) continue;
      addConeIfUnique(
        {
          apex,
          rotation: Math.atan2(midY, midX),
          fovDeg: Math.max(25, Math.min(150, Math.round(arc.spanDeg))),
          fovRange: Math.max(5, Math.min(70, Math.round(rMeters * 10) / 10)),
        },
        arc.layer
      );
    }

    // Track per-type numbering counters for clean CAM-01, RACK-01, HG-01 codes
    const typeCounters = new Map<InfraDeviceType, number>();
    const minDevSpacing = Math.max(1.6, rawW * 0.008);
    const fovSnapRadius = Math.max(4.0, rawW * 0.024);

    const pushCadDevice = (
      rawPos: Point2D,
      type: InfraDeviceType,
      rawRot: number,
      fovDegOpt: number | undefined,
      fovRangeOpt: number | undefined,
      customCode: string | undefined,
      note: string
    ) => {
      if (rawPos.x > activeMaxRawX || devices.length >= 140) return;
      const worldPos = rawToWorld(rawPos.x, rawPos.y);
      if (devices.some((d) => distance2D(d.position, worldPos) < minDevSpacing)) return;

      const spec = getInfraDeviceSpec(type);
      const nextN = (typeCounters.get(type) ?? 0) + 1;
      typeCounters.set(type, nextN);
      const code = customCode?.trim() || `${spec.codePrefix}-${String(nextN).padStart(2, '0')}`;
      const worldRot = rawRot + rot;
      const scaleAvg = (scaleX + scaleY) * 0.5;
      const finalFovDeg = spec.hasFov ? (fovDegOpt ?? spec.defaultFovDeg ?? 65) : undefined;
      const finalFovRange = spec.hasFov
        ? Math.round((fovRangeOpt ?? spec.defaultFovRange ?? 24) * scaleAvg * 10) / 10
        : undefined;

      devices.push({
        id: `dev-cad-${ts}-${devices.length + 1}`,
        type,
        code,
        name: `${spec.shortName} ${code}`,
        position: worldPos,
        elevationOffset: spec.defaultElevation,
        rotation: worldRot,
        fovDeg: finalFovDeg,
        fovRange: finalFovRange,
        zoneId: findContainingZoneId(worldPos, zones),
        unitPrice: spec.defaultPriceVnd,
        phase: 'new',
        note,
      });

      const normPt = rawToNorm(rawPos.x, rawPos.y);
      previewDevicePoints.push(normPt);
      if (spec.hasFov && finalFovDeg && finalFovRange) {
        const rawRange = fovRangeOpt ?? spec.defaultFovRange ?? 24;
        previewDeviceFovs.push({
          x: normPt.x,
          y: normPt.y,
          rotation: rawRot,
          fovDeg: finalFovDeg,
          rangeNormX: rawRange / rawW,
          rangeNormY: rawRange / rawH,
        });
      }
    };

    const claimNearestCone = (rawPos: Point2D): DetectedCadFovCone | null => {
      let best: DetectedCadFovCone | null = null;
      let bestDist = fovSnapRadius;
      for (const cone of fovCones) {
        if (cone.used) continue;
        const d = distance2D(rawPos, cone.apex);
        if (d < bestDist) {
          bestDist = d;
          best = cone;
        }
      }
      if (best) best.used = true;
      return best;
    };

    // ---- Stage 3B: AutoCAD INSERT Blocks (Cameras, Racks, Cabinets, Manholes, Sensors) ----
    const allInserts = (doc.inserts ?? []).filter((ins) => layerAllowed(ins.layer));
    // Count how many times each block name repeats (helps detect anonymous device symbols placed near FOVs!)
    const blockFreq = new Map<string, number>();
    for (const ins of allInserts) {
      const k = ins.blockName.toUpperCase();
      blockFreq.set(k, (blockFreq.get(k) ?? 0) + 1);
    }

    for (const ins of allInserts) {
      if (CAD_NON_DEVICE_BLOCK_RE.test(ins.blockName) || CAD_NON_DEVICE_BLOCK_RE.test(ins.layer)) {
        continue;
      }
      const rawPos: Point2D = {
        x: (ins.position.x - cx) * scale,
        y: (-ins.position.y - cy) * scale,
      };
      if (rawPos.x > activeMaxRawX) continue;
      const worldPos = rawToWorld(rawPos.x, rawPos.y);
      const isInside = Boolean(findContainingZoneId(worldPos, zones));
      const hint = `${ins.blockName} ${ins.layer} ${ins.attribText ?? ''}`;
      let devType = classifyCadDeviceType(hint, isInside, ins.colorIndex, ins.rgb);

      // Even if a block has an anonymous name like "A$C123", match it if a FOV cone apex sits right on it!
      const nearCone = claimNearestCone(rawPos);
      if (!devType && nearCone) {
        devType = isInside ? 'dome_camera' : 'bullet_camera';
      }
      // Or if it's a repeated colored symbol on a device layer
      if (!devType && (blockFreq.get(ins.blockName.toUpperCase()) ?? 0) >= 2 && CAD_DEVICE_LAYER_RE.test(ins.layer)) {
        devType = isInside ? 'dome_camera' : 'bullet_camera';
      }
      if (!devType) continue;

      const rotFromInsert = -ins.rotationRad; // Flip CAD CCW +Y-up to Kubo +Y-down
      const finalRot = nearCone ? nearCone.rotation : rotFromInsert;
      const codeMatch = ins.attribText?.match(/\b([A-Z]{1,4}[-.]?\d{1,3}[A-Z]?)\b/i)?.[1]?.toUpperCase();
      pushCadDevice(
        rawPos,
        devType,
        finalRot,
        nearCone?.fovDeg,
        nearCone?.fovRange,
        codeMatch,
        nearCone
          ? `Tự tách Block ${ins.blockName} & vùng camera (${nearCone.fovDeg}°, ${nearCone.fovRange}m)`
          : `Tự tách thiết bị từ Block CAD (${ins.blockName})`
      );
    }

    // ---- Stage 3C: Standalone Unmatched Camera FOV Cones -> Auto-create Cameras right at Apex! ----
    for (const cone of fovCones) {
      if (cone.used) continue;
      cone.used = true;
      const worldPos = rawToWorld(cone.apex.x, cone.apex.y);
      const isInside = Boolean(findContainingZoneId(worldPos, zones));
      const devType: InfraDeviceType = isInside ? 'dome_camera' : 'bullet_camera';
      pushCadDevice(
        cone.apex,
        devType,
        cone.rotation,
        cone.fovDeg,
        cone.fovRange,
        undefined,
        `Tự tách vị trí & vùng quét camera (${cone.fovDeg}°, ${cone.fovRange}m) từ CAD`
      );
    }

    // ---- Stage 3D: Fallback Small Colored CAD Symbol Clustering (for Exploded Drawings without Blocks) ----
    const rawDevicePts: Array<{ pt: Point2D; layer: string; colorIndex?: number; rgb?: number }> = [];
    for (const poly of doc.polygons) {
      if (!layerAllowed(poly.layer)) continue;
      if (!isAciRed(poly.colorIndex, poly.rgb) && !CAD_DEVICE_LAYER_RE.test(poly.layer)) continue;
      if (poly.points.length < 3) continue;
      const wPts = poly.points.map((p) => ({ x: (p.x - cx) * scale, y: (-p.y - cy) * scale }));
      const bb = polygonBoundingSize(wPts);
      if (bb.width <= 6.0 && bb.depth <= 6.0) {
        const ctr = polyCentroid2D(wPts);
        if (ctr.x <= activeMaxRawX) {
          rawDevicePts.push({ pt: ctr, layer: poly.layer, colorIndex: poly.colorIndex, rgb: poly.rgb });
        }
      }
    }
    for (const s of doc.segments) {
      if (!layerAllowed(s.layer)) continue;
      if (!isAciRed(s.colorIndex, s.rgb) && !CAD_DEVICE_LAYER_RE.test(s.layer)) continue;
      const a: Point2D = { x: (s.start.x - cx) * scale, y: (-s.start.y - cy) * scale };
      const b: Point2D = { x: (s.end.x - cx) * scale, y: (-s.end.y - cy) * scale };
      if (distance2D(a, b) <= 4.5) {
        const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
        if (mid.x <= activeMaxRawX) {
          rawDevicePts.push({ pt: mid, layer: s.layer, colorIndex: s.colorIndex, rgb: s.rgb });
        }
      }
    }

    const clusterRadius = Math.max(2.0, rawW * 0.012);
    const clusters: Array<{
      sumX: number;
      sumY: number;
      count: number;
      layer: string;
      colorIndex?: number;
      rgb?: number;
    }> = [];
    for (const item of rawDevicePts) {
      let matched = false;
      for (const cl of clusters) {
        if (Math.hypot(item.pt.x - cl.sumX / cl.count, item.pt.y - cl.sumY / cl.count) <= clusterRadius) {
          cl.sumX += item.pt.x;
          cl.sumY += item.pt.y;
          cl.count++;
          matched = true;
          break;
        }
      }
      if (!matched && clusters.length < 160) {
        clusters.push({
          sumX: item.pt.x,
          sumY: item.pt.y,
          count: 1,
          layer: item.layer,
          colorIndex: item.colorIndex,
          rgb: item.rgb,
        });
      }
    }

    for (const cl of clusters) {
      const rawPos: Point2D = { x: cl.sumX / cl.count, y: cl.sumY / cl.count };
      const worldPos = rawToWorld(rawPos.x, rawPos.y);
      const isInside = Boolean(findContainingZoneId(worldPos, zones));
      const devType =
        classifyCadDeviceType(cl.layer, isInside, cl.colorIndex, cl.rgb) ??
        (isInside ? 'dome_camera' : 'bullet_camera');
      pushCadDevice(
        rawPos,
        devType,
        0,
        undefined,
        undefined,
        undefined,
        'Tự tách ký hiệu thiết bị từ bản vẽ AutoCAD (.DWG/.DXF)'
      );
    }
  }

  // 4. Crisp CAD vector sketch lines transformed into calibrated world space
  const dxfLines: SiteDxfSegment[] = extractVectorSketch
    ? bg.segments
        .filter((s) => !(s.x1 > activeMaxRawX && s.x2 > activeMaxRawX))
        .map((s) => {
          const p1 = rawToWorld(s.x1, s.y1);
          const p2 = rawToWorld(s.x2, s.y2);
          return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer: s.layer };
        })
    : [];

  return {
    zones,
    routes,
    devices,
    dxfLines,
    stats: {
      buildingCount: zones.length,
      routeCount: routes.length,
      deviceCount: devices.length,
      vectorLineCount: dxfLines.length,
      legendCutoffRatioX,
      invertedBackground: false,
    },
    previewOverlays: {
      activeMapRect: {
        x: 0,
        y: 0,
        w: roundToMm(legendCutoffRatioX),
        h: 1,
      },
      buildingPolys: previewBuildingPolys,
      routeLines: previewRouteLines,
      devicePoints: previewDevicePoints,
      deviceFovs: previewDeviceFovs,
    },
  };
}
