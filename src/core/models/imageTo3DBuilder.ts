import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ImageTo3DConfig, NormalizedCropRect } from '../schema/kuboSchema';
import { roundToMm } from '../geometry/geometryEngine';

export interface BinaryMask {
  width: number;
  height: number;
  /** 1 = solid object pixel, 0 = empty exterior background */
  data: Uint8Array;
  /** Tight bounding box of solid pixels in mask coordinates */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

/**
 * Keeps only the largest 4-connected solid component (and any secondary components >= 25% of its area),
 * automatically stripping detached dimension text ("151 [5.94]"), arrows, and stray specks!
 */
function keepPrimaryComponents(data: Uint8Array, width: number, height: number): Uint8Array {
  const total = width * height;
  const labels = new Int32Array(total);
  const compSizes: number[] = [0]; // 1-indexed
  const queue = new Int32Array(total);
  let nextLabel = 1;

  for (let i = 0; i < total; i++) {
    if (!data[i] || labels[i]) continue;
    const label = nextLabel++;
    let head = 0;
    let tail = 0;
    labels[i] = label;
    queue[tail++] = i;

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % width;
      const cy = (curr - cx) / width;

      if (cx > 0 && data[curr - 1] && !labels[curr - 1]) {
        labels[curr - 1] = label;
        queue[tail++] = curr - 1;
      }
      if (cx + 1 < width && data[curr + 1] && !labels[curr + 1]) {
        labels[curr + 1] = label;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && data[curr - width] && !labels[curr - width]) {
        labels[curr - width] = label;
        queue[tail++] = curr - width;
      }
      if (cy + 1 < height && data[curr + width] && !labels[curr + width]) {
        labels[curr + width] = label;
        queue[tail++] = curr + width;
      }
    }
    compSizes.push(tail);
  }

  let maxSize = 0;
  for (let l = 1; l < compSizes.length; l++) {
    if (compSizes[l] > maxSize) maxSize = compSizes[l];
  }
  if (maxSize === 0) return data;

  const minKeepSize = Math.max(12, Math.floor(maxSize * 0.22));
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const l = labels[i];
    if (l > 0 && compSizes[l] >= minKeepSize) {
      out[i] = 1;
    }
  }
  return out;
}

/**
 * Pure pixel-buffer silhouette extractor tuned for BOTH:
 * - Black-on-white technical CAD datasheets (filters light-gray dimension lines, flood-fills
 *   exterior background so white interiors enclosed by dark outlines become SOLID, then removes
 *   detached dimension text & arrows via connected-component filtering!)
 * - Product photos on white/solid/transparent backgrounds.
 */
export function extractSilhouetteMaskFromRGBA(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = 90
): BinaryMask {
  const total = width * height;
  const ink = new Uint8Array(total);

  // Sample average background RGB from the 4 corners
  const sampleIndices = [
    0,
    Math.max(0, width - 1),
    Math.max(0, (height - 1) * width),
    Math.max(0, height * width - 1),
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgSamples = 0;
  let hasTransparency = false;

  for (const idx of sampleIndices) {
    const o = idx * 4;
    if (rgba[o + 3] < 128) {
      hasTransparency = true;
    } else {
      bgR += rgba[o];
      bgG += rgba[o + 1];
      bgB += rgba[o + 2];
      bgSamples++;
    }
  }
  if (bgSamples > 0) {
    bgR /= bgSamples;
    bgG /= bgSamples;
    bgB /= bgSamples;
  } else {
    bgR = 255;
    bgG = 255;
    bgB = 255;
  }

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const a = rgba[o + 3];
    if (hasTransparency) {
      ink[i] = a >= 100 ? 1 : 0;
      continue;
    }
    const dr = Math.abs(rgba[o] - bgR);
    const dg = Math.abs(rgba[o + 1] - bgG);
    const db = Math.abs(rgba[o + 2] - bgB);
    // Max-channel & average luminance difference cleanly separates dark black outlines from pale gray CAD dimension lines
    const diff = Math.max(dr, dg, db) * 0.5 + ((dr + dg + db) / 3) * 0.5;
    ink[i] = diff >= threshold ? 1 : 0;
  }

  if (hasTransparency) {
    return computeMaskBounds(keepPrimaryComponents(ink, width, height), width, height);
  }

  // 1px dilation seals hairline 1px anti-aliased gaps in CAD outlines before flood-filling exterior air
  const barrier = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (ink[row + x]) {
        barrier[row + x] = 1;
        if (x > 0) barrier[row + x - 1] = 1;
        if (x + 1 < width) barrier[row + x + 1] = 1;
        if (y > 0) barrier[row - width + x] = 1;
        if (y + 1 < height) barrier[row + width + x] = 1;
      }
    }
  }

  // BFS flood-fill from image border
  const outside = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const idx = y * width + x;
    if (!outside[idx] && !barrier[idx]) {
      outside[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr - cx) / width;

    if (cx > 0 && !outside[curr - 1] && !barrier[curr - 1]) {
      outside[curr - 1] = 1;
      queue[tail++] = curr - 1;
    }
    if (cx + 1 < width && !outside[curr + 1] && !barrier[curr + 1]) {
      outside[curr + 1] = 1;
      queue[tail++] = curr + 1;
    }
    if (cy > 0 && !outside[curr - width] && !barrier[curr - width]) {
      outside[curr - width] = 1;
      queue[tail++] = curr - width;
    }
    if (cy + 1 < height && !outside[curr + width] && !barrier[curr + width]) {
      outside[curr + width] = 1;
      queue[tail++] = curr + width;
    }
  }

  // Solid = interior + outline
  const solid = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    solid[i] = outside[i] ? 0 : 1;
  }

  // 1px morphological erosion recovers crisp outline boundary (and also snaps thin 1px dimension leader lines!)
  const eroded = new Uint8Array(total);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (solid[idx] && solid[idx - 1] && solid[idx + 1] && solid[idx - width] && solid[idx + width]) {
        eroded[idx] = 1;
      }
    }
  }

  // Keep only the main connected body -> removes all detached dimension numbers, arrows & noise!
  const cleaned = keepPrimaryComponents(eroded, width, height);

  // Restore 1px crisp outer skin so bounds stay exact
  const finalMask = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (cleaned[idx]) {
        finalMask[idx] = 1;
        if (x > 0) finalMask[idx - 1] = 1;
        if (x + 1 < width) finalMask[idx + 1] = 1;
        if (y > 0) finalMask[idx - width] = 1;
        if (y + 1 < height) finalMask[idx + width] = 1;
      }
    }
  }

  return computeMaskBounds(finalMask, width, height);
}

function computeMaskBounds(data: Uint8Array, width: number, height: number): BinaryMask {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (data[row + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return {
      width,
      height,
      data,
      bounds: { minX: 0, maxX: width - 1, minY: 0, maxY: height - 1 },
    };
  }
  return { width, height, data, bounds: { minX, maxX, minY, maxY } };
}

function sampleTightMask(mask: BinaryMask, nx: number, ny: number): boolean {
  const { minX, maxX, minY, maxY } = mask.bounds;
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const px = Math.min(mask.width - 1, Math.max(0, Math.floor(minX + nx * bw)));
  const py = Math.min(mask.height - 1, Math.max(0, Math.floor(minY + (1 - ny) * bh)));
  return mask.data[py * mask.width + px] === 1;
}

/**
 * Builds a high-precision 360° asymmetric swept 3D solid from a side/elevation silhouette!
 * Unlike basic symmetric LatheGeometry, this tracks BOTH (top, bottom) bounds per slice so
 * asymmetric features (like a slanted camera rain-visor or offset neck) keep their true profile,
 * and applies creased mechanical normals so 90° flanges & steps stay razor-sharp!
 */
export function buildLathe3DGeometryFromMask(
  mask: BinaryMask,
  dimensions: { width: number; depth: number; height: number },
  axis: 'horizontal' | 'vertical' = 'horizontal',
  radialSegments = 48
): THREE.BufferGeometry {
  const { minX, maxX, minY, maxY } = mask.bounds;
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);

  const slices = 110;
  const rawRadii: number[] = [];
  const rawOffsets: number[] = []; // centerline shift perpendicular to axis (-0.5..+0.5)

  if (axis === 'horizontal') {
    for (let i = 0; i <= slices; i++) {
      const px = Math.min(mask.width - 1, Math.floor(minX + (i / slices) * (bw - 1)));
      let topY = -1;
      let botY = -1;
      for (let py = minY; py <= maxY; py++) {
        if (mask.data[py * mask.width + px]) {
          if (topY === -1) topY = py;
          botY = py;
        }
      }
      if (topY === -1) {
        rawRadii.push(0);
        rawOffsets.push(0);
      } else {
        const normTop = 1 - (topY - minY) / bh; // +1 at top
        const normBot = 1 - (botY - minY + 1) / bh; // 0 at bottom
        rawRadii.push(Math.max(0.002, (normTop - normBot) * 0.5));
        rawOffsets.push((normTop + normBot) * 0.5 - 0.5);
      }
    }
  } else {
    for (let i = 0; i <= slices; i++) {
      const py = Math.min(mask.height - 1, Math.floor(maxY - (i / slices) * (bh - 1)));
      let leftX = -1;
      let rightX = -1;
      for (let px = minX; px <= maxX; px++) {
        if (mask.data[py * mask.width + px]) {
          if (leftX === -1) leftX = px;
          rightX = px;
        }
      }
      if (leftX === -1) {
        rawRadii.push(0);
        rawOffsets.push(0);
      } else {
        const normLeft = (leftX - minX) / bw;
        const normRight = (rightX - minX + 1) / bw;
        rawRadii.push(Math.max(0.002, (normRight - normLeft) * 0.5));
        rawOffsets.push((normLeft + normRight) * 0.5 - 0.5);
      }
    }
  }

  // Edge-preserving micro-smoothing: smooth tiny 1px jitter while keeping crisp mechanical steps > 4%
  const radii = rawRadii.map((r, i) => {
    const prev = rawRadii[Math.max(0, i - 1)];
    const next = rawRadii[Math.min(rawRadii.length - 1, i + 1)];
    if (Math.abs(r - prev) > 0.04 || Math.abs(r - next) > 0.04) return r;
    return prev * 0.2 + r * 0.6 + next * 0.2;
  });
  const offsets = rawOffsets.map((o, i) => {
    const prev = rawOffsets[Math.max(0, i - 1)];
    const next = rawOffsets[Math.min(rawOffsets.length - 1, i + 1)];
    if (Math.abs(o - prev) > 0.05 || Math.abs(o - next) > 0.05) return o;
    return prev * 0.2 + o * 0.6 + next * 0.2;
  });

  const positions: number[] = [];
  const indices: number[] = [];
  const ringStride = radialSegments;

  const length = axis === 'horizontal' ? dimensions.depth : dimensions.height;
  const maxR = Math.max(0.05, ...radii);
  const radScaleX = (axis === 'horizontal' ? dimensions.width : dimensions.width) / (2 * maxR);
  const radScaleY = (axis === 'horizontal' ? dimensions.height : dimensions.depth) / (2 * maxR);

  // Build ring vertices along slices
  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    const zPos = (t - 0.5) * length;
    const r = Math.max(0.001, radii[i]);
    const shift = offsets[i];

    for (let j = 0; j < radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      if (axis === 'horizontal') {
        const vx = cosT * r * radScaleX;
        const vy = (sinT * r + shift) * radScaleY;
        positions.push(vx, vy, zPos);
      } else {
        const vx = (cosT * r + shift) * radScaleX;
        const vz = sinT * r * radScaleY;
        positions.push(vx, t * length, vz);
      }
    }
  }

  // Side quads (ensure outward-facing CCW winding for both horizontal & vertical handedness!)
  for (let i = 0; i < slices; i++) {
    const rowA = i * ringStride;
    const rowB = (i + 1) * ringStride;
    for (let j = 0; j < radialSegments; j++) {
      const jNext = (j + 1) % radialSegments;
      const a = rowA + j;
      const b = rowA + jNext;
      const c = rowB + jNext;
      const d = rowB + j;
      if (axis === 'horizontal') {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, d, c, a, c, b);
      }
    }
  }

  // Flat start & end caps with outward-facing normals for crisp opaque mechanical ends
  const startCenterIdx = positions.length / 3;
  if (axis === 'horizontal') {
    positions.push(0, offsets[0] * radScaleY, -length / 2);
  } else {
    positions.push(offsets[0] * radScaleX, 0, 0);
  }
  for (let j = 0; j < radialSegments; j++) {
    const jNext = (j + 1) % radialSegments;
    if (axis === 'horizontal') {
      indices.push(startCenterIdx, jNext, j);
    } else {
      indices.push(startCenterIdx, j, jNext);
    }
  }

  const endCenterIdx = positions.length / 3;
  const lastRow = slices * ringStride;
  if (axis === 'horizontal') {
    positions.push(0, offsets[slices] * radScaleY, length / 2);
  } else {
    positions.push(offsets[slices] * radScaleX, length, 0);
  }
  for (let j = 0; j < radialSegments; j++) {
    const jNext = (j + 1) % radialSegments;
    if (axis === 'horizontal') {
      indices.push(endCenterIdx, lastRow + j, lastRow + jNext);
    } else {
      indices.push(endCenterIdx, lastRow + jNext, lastRow + j);
    }
  }

  let geo: THREE.BufferGeometry = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);

  // Fit exact requested width x height x depth & align bottom flush to Y = 0
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    geo.boundingBox.getSize(size);
    geo.boundingBox.getCenter(center);
    geo.translate(-center.x, -geo.boundingBox.min.y, -center.z);
    geo.scale(
      dimensions.width / Math.max(1e-4, size.x),
      dimensions.height / Math.max(1e-4, size.y),
      dimensions.depth / Math.max(1e-4, size.z)
    );
  }

  // Split normals at >= 28° creases so cylindrical sides stay smooth while 90° mechanical steps are razor-sharp!
  geo = toCreasedNormals(geo, (28 * Math.PI) / 180);
  return geo;
}

/**
 * Builds a smooth, watertight 3D Visual Hull mesh by intersecting 2 or 3 orthogonal binary silhouettes:
 * - frontMask: (X width × Y height)
 * - sideMask:  (Z depth × Y height)
 * - topMask (optional): (X width × Z depth)
 */
export function buildVisualHullGeometryFromMasks(
  frontMask: BinaryMask,
  sideMask: BinaryMask,
  dimensions: { width: number; depth: number; height: number },
  resolution = 36,
  topMask?: BinaryMask | null
): THREE.BufferGeometry {
  const res = Math.max(12, Math.min(48, resolution));
  const totalVoxels = res * res * res;
  const grid = new Uint8Array(totalVoxels);

  const idx3 = (x: number, y: number, z: number) => (y * res + z) * res + x;

  let solidCount = 0;
  for (let y = 0; y < res; y++) {
    const ny = (y + 0.5) / res;
    for (let x = 0; x < res; x++) {
      const nx = (x + 0.5) / res;
      if (!sampleTightMask(frontMask, nx, ny)) continue;
      for (let z = 0; z < res; z++) {
        const nz = (z + 0.5) / res;
        if (!sampleTightMask(sideMask, nz, ny)) continue;
        if (topMask && !sampleTightMask(topMask, nx, nz)) continue;
        grid[idx3(x, y, z)] = 1;
        solidCount++;
      }
    }
  }

  if (solidCount === 0) {
    return new THREE.BoxGeometry(dimensions.width, dimensions.height, dimensions.depth);
  }

  const vertMap = new Map<number, number>();
  const vertCoords: number[] = [];
  const neighbors: Set<number>[] = [];
  const indices: number[] = [];

  const strideY = (res + 1) * (res + 1);
  const strideZ = res + 1;

  const getVert = (gx: number, gy: number, gz: number): number => {
    const key = gy * strideY + gz * strideZ + gx;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const id = vertCoords.length / 3;
    vertMap.set(key, id);
    vertCoords.push(
      (gx / res - 0.5) * dimensions.width,
      (gy / res) * dimensions.height,
      (gz / res - 0.5) * dimensions.depth
    );
    neighbors.push(new Set<number>());
    return id;
  };

  const emitQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number]
  ) => {
    const ia = getVert(a[0], a[1], a[2]);
    const ib = getVert(b[0], b[1], b[2]);
    const ic = getVert(c[0], c[1], c[2]);
    const id = getVert(d[0], d[1], d[2]);

    indices.push(ia, ib, ic, ia, ic, id);

    const link = (u: number, v: number) => {
      neighbors[u].add(v);
      neighbors[v].add(u);
    };
    link(ia, ib);
    link(ib, ic);
    link(ic, id);
    link(id, ia);
  };

  const isSolid = (x: number, y: number, z: number) => {
    if (x < 0 || x >= res || y < 0 || y >= res || z < 0 || z >= res) return false;
    return grid[idx3(x, y, z)] === 1;
  };

  for (let y = 0; y < res; y++) {
    for (let z = 0; z < res; z++) {
      for (let x = 0; x < res; x++) {
        if (!grid[idx3(x, y, z)]) continue;

        if (!isSolid(x + 1, y, z)) {
          emitQuad([x + 1, y, z + 1], [x + 1, y, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1]);
        }
        if (!isSolid(x - 1, y, z)) {
          emitQuad([x, y, z], [x, y, z + 1], [x, y + 1, z + 1], [x, y + 1, z]);
        }
        if (!isSolid(x, y + 1, z)) {
          emitQuad([x, y + 1, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z], [x, y + 1, z]);
        }
        if (!isSolid(x, y - 1, z)) {
          emitQuad([x, y, z], [x + 1, y, z], [x + 1, y, z + 1], [x, y, z + 1]);
        }
        if (!isSolid(x, y, z + 1)) {
          emitQuad([x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]);
        }
        if (!isSolid(x, y, z - 1)) {
          emitQuad([x + 1, y, z], [x, y, z], [x, y + 1, z], [x + 1, y + 1, z]);
        }
      }
    }
  }

  // 1 gentle edge-preserving smoothing pass so mechanical angles stay crisp
  const vertCount = vertCoords.length / 3;
  let pos = new Float32Array(vertCoords);
  let nextPos = new Float32Array(vertCoords.length);

  for (let pass = 0; pass < 1; pass++) {
    for (let v = 0; v < vertCount; v++) {
      const nbrs = neighbors[v];
      const o = v * 3;
      if (nbrs.size === 0) {
        nextPos[o] = pos[o];
        nextPos[o + 1] = pos[o + 1];
        nextPos[o + 2] = pos[o + 2];
        continue;
      }
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const n of nbrs) {
        const no = n * 3;
        ax += pos[no];
        ay += pos[no + 1];
        az += pos[no + 2];
      }
      const inv = 1 / nbrs.size;
      const lambda = 0.34;
      nextPos[o] = pos[o] * (1 - lambda) + ax * inv * lambda;
      nextPos[o + 1] = pos[o + 1] * (1 - lambda) + ay * inv * lambda;
      nextPos[o + 2] = pos[o + 2] * (1 - lambda) + az * inv * lambda;
    }
    const tmp = pos;
    pos = nextPos;
    nextPos = tmp;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let v = 0; v < vertCount; v++) {
    const o = v * 3;
    minX = Math.min(minX, pos[o]);
    maxX = Math.max(maxX, pos[o]);
    minY = Math.min(minY, pos[o + 1]);
    maxY = Math.max(maxY, pos[o + 1]);
    minZ = Math.min(minZ, pos[o + 2]);
    maxZ = Math.max(maxZ, pos[o + 2]);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const sx = dimensions.width / Math.max(1e-4, maxX - minX);
  const sy = dimensions.height / Math.max(1e-4, maxY - minY);
  const sz = dimensions.depth / Math.max(1e-4, maxZ - minZ);
  for (let v = 0; v < vertCount; v++) {
    const o = v * 3;
    pos[o] = (pos[o] - cx) * sx;
    pos[o + 1] = (pos[o + 1] - minY) * sy;
    pos[o + 2] = (pos[o + 2] - cz) * sz;
  }

  const rawGeo = new THREE.BufferGeometry();
  rawGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rawGeo.setIndex(indices);
  return toCreasedNormals(rawGeo, (34 * Math.PI) / 180);
}

export function buildSingleViewExtrudeGeometryFromMask(
  mask: BinaryMask,
  dimensions: { width: number; depth: number; height: number },
  orientation: 'elevation' | 'plan' = 'elevation',
  resolution = 36
): THREE.BufferGeometry {
  const fullMask: BinaryMask = {
    width: 2,
    height: 2,
    data: new Uint8Array([1, 1, 1, 1]),
    bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 },
  };
  if (orientation === 'elevation') {
    return buildVisualHullGeometryFromMasks(mask, fullMask, dimensions, resolution);
  }
  const geo = buildVisualHullGeometryFromMasks(
    mask,
    fullMask,
    { width: dimensions.width, depth: dimensions.height, height: dimensions.depth },
    resolution
  );
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const cx = (geo.boundingBox.min.x + geo.boundingBox.max.x) / 2;
    const cz = (geo.boundingBox.min.z + geo.boundingBox.max.z) / 2;
    geo.translate(-cx, -geo.boundingBox.min.y, -cz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Splits a geometry by dominant face normal (±Z front/back, ±X left/right, ±Y top/bottom)
 * and assigns clean Tri-Planar UVs with ZERO zebra stretching!
 */
function buildTriPlanarTexturedMesh(
  indexedGeo: THREE.BufferGeometry,
  dimensions: { width: number; depth: number; height: number },
  materials: {
    frontMat: THREE.Material;
    sideMat: THREE.Material;
    topMat: THREE.Material;
  }
): THREE.Group {
  const nonIndexed = indexedGeo.index ? indexedGeo.toNonIndexed() : indexedGeo.clone();
  nonIndexed.computeVertexNormals();

  const posAttr = nonIndexed.attributes.position;
  const normAttr = nonIndexed.attributes.normal;
  const triCount = Math.floor(posAttr.count / 3);

  const buckets: [number[], number[], number[]] = [[], [], []]; // 0=front/back, 1=side, 2=top/bottom
  const uvBuckets: [number[], number[], number[]] = [[], [], []];

  const invW = 1 / Math.max(1e-4, dimensions.width);
  const invH = 1 / Math.max(1e-4, dimensions.height);
  const invD = 1 / Math.max(1e-4, dimensions.depth);

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const nx = Math.abs(normAttr.getX(i0) + normAttr.getX(i0 + 1) + normAttr.getX(i0 + 2));
    const ny = Math.abs(normAttr.getY(i0) + normAttr.getY(i0 + 1) + normAttr.getY(i0 + 2));
    const nz = Math.abs(normAttr.getZ(i0) + normAttr.getZ(i0 + 1) + normAttr.getZ(i0 + 2));

    const bucketIdx = nz >= nx && nz >= ny ? 0 : nx >= ny ? 1 : 2;
    const pb = buckets[bucketIdx];
    const ub = uvBuckets[bucketIdx];

    for (let k = 0; k < 3; k++) {
      const vi = i0 + k;
      const x = posAttr.getX(vi);
      const y = posAttr.getY(vi);
      const z = posAttr.getZ(vi);
      pb.push(x, y, z);

      if (bucketIdx === 0) {
        ub.push(Math.max(0, Math.min(1, x * invW + 0.5)), Math.max(0, Math.min(1, y * invH)));
      } else if (bucketIdx === 1) {
        ub.push(Math.max(0, Math.min(1, z * invD + 0.5)), Math.max(0, Math.min(1, y * invH)));
      } else {
        ub.push(Math.max(0, Math.min(1, x * invW + 0.5)), Math.max(0, Math.min(1, z * invD + 0.5)));
      }
    }
  }

  const matList = [materials.frontMat, materials.sideMat, materials.topMat];
  const group = new THREE.Group();
  for (let b = 0; b < 3; b++) {
    if (buckets[b].length < 9) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buckets[b], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvBuckets[b], 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, matList[b]);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  nonIndexed.dispose();
  return group;
}

function cropImageToCanvas(
  img: HTMLImageElement,
  crop: NormalizedCropRect,
  maxRes: number
): { canvas: HTMLCanvasElement; imageData: ImageData; aspect: number } {
  const sx = Math.max(0, Math.min(img.naturalWidth - 1, Math.floor(crop.x * img.naturalWidth)));
  const sy = Math.max(0, Math.min(img.naturalHeight - 1, Math.floor(crop.y * img.naturalHeight)));
  const sw = Math.max(4, Math.min(img.naturalWidth - sx, Math.floor(crop.w * img.naturalWidth)));
  const sh = Math.max(4, Math.min(img.naturalHeight - sy, Math.floor(crop.h * img.naturalHeight)));

  const scale = Math.min(1, maxRes / Math.max(sw, sh));
  const cw = Math.max(8, Math.round(sw * scale));
  const ch = Math.max(8, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  // Preserve alpha channel so transparent PNG cutouts keep true alpha for silhouette extraction
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
  const imageData = ctx.getImageData(0, 0, cw, ch);
  return { canvas, imageData, aspect: sw / Math.max(1, sh) };
}

function buildCutoutTextureCanvas(
  img: HTMLImageElement,
  crop: NormalizedCropRect,
  threshold: number,
  bgFillColor?: string
): { textureCanvas: HTMLCanvasElement; tightAspect: number; maskPreviewDataUrl: string } {
  const { imageData } = cropImageToCanvas(img, crop, 360);
  const mask = extractSilhouetteMaskFromRGBA(imageData.data, imageData.width, imageData.height, threshold);
  const { minX, maxX, minY, maxY } = mask.bounds;
  const tw = Math.max(2, maxX - minX + 1);
  const th = Math.max(2, maxY - minY + 1);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = tw;
  outCanvas.height = th;
  const outCtx = outCanvas.getContext('2d')!;
  if (bgFillColor) {
    outCtx.fillStyle = bgFillColor;
    outCtx.fillRect(0, 0, tw, th);
  }
  const outData = outCtx.getImageData(0, 0, tw, th);

  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const srcIdx = (minY + y) * imageData.width + (minX + x);
      const dstIdx = y * tw + x;
      const so = srcIdx * 4;
      const doff = dstIdx * 4;
      if (mask.data[srcIdx]) {
        outData.data[doff] = imageData.data[so];
        outData.data[doff + 1] = imageData.data[so + 1];
        outData.data[doff + 2] = imageData.data[so + 2];
        outData.data[doff + 3] = 255;
      } else if (!bgFillColor) {
        outData.data[doff + 3] = 0;
      }
    }
  }
  outCtx.putImageData(outData, 0, 0);

  // Small binary silhouette preview so user can visually confirm zero dimension text leaked in
  const prevCanvas = document.createElement('canvas');
  prevCanvas.width = imageData.width;
  prevCanvas.height = imageData.height;
  const pctx = prevCanvas.getContext('2d')!;
  const pdata = pctx.createImageData(imageData.width, imageData.height);
  for (let i = 0; i < mask.data.length; i++) {
    const o = i * 4;
    if (mask.data[i]) {
      pdata.data[o] = 56;
      pdata.data[o + 1] = 189;
      pdata.data[o + 2] = 248;
      pdata.data[o + 3] = 255;
    } else {
      pdata.data[o] = 15;
      pdata.data[o + 1] = 23;
      pdata.data[o + 2] = 42;
      pdata.data[o + 3] = 255;
    }
  }
  pctx.putImageData(pdata, 0, 0);

  return {
    textureCanvas: outCanvas,
    tightAspect: tw / Math.max(1, th),
    maskPreviewDataUrl: prevCanvas.toDataURL('image/png'),
  };
}

function loadHtmlImageFromBuffer(buffer: ArrayBuffer): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buffer]);
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể giải mã tệp ảnh.'));
    };
    img.src = url;
  });
}

export async function buildThreeGroupFromImageBuffer(
  buffer: ArrayBuffer,
  config: ImageTo3DConfig,
  options: {
    targetSize?: { width: number; depth: number; height: number };
    defaultColor?: string;
  } = {}
): Promise<{
  prototype: THREE.Group;
  naturalSize: { width: number; depth: number; height: number };
  detectedUnit: 'm' | 'cm' | 'mm';
  hasEmbeddedMaterial: boolean;
  maskPreviews?: { front?: string; side?: string; top?: string };
}> {
  const { defaultColor = '#E2E8F0' } = options;
  const img = await loadHtmlImageFromBuffer(buffer);
  const prototype = new THREE.Group();

  // Mode 1: Cutout 3D Card (background-removed crisp standee — ideal for isometric product view)
  if (config.mode === 'card') {
    const { textureCanvas, tightAspect, maskPreviewDataUrl } = buildCutoutTextureCanvas(
      img,
      config.frontCrop,
      config.threshold
    );
    const height = options.targetSize?.height ?? 0.3;
    const width = options.targetSize?.width ?? roundToMm(height * tightAspect);
    const depth = options.targetSize?.depth ?? Math.max(0.05, roundToMm(Math.min(width, height) * 0.25));

    const tex = new THREE.CanvasTexture(textureCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.55,
    });

    const planeGeo = new THREE.PlaneGeometry(width, height);
    const frontPlane = new THREE.Mesh(planeGeo, mat);
    frontPlane.position.y = height / 2;
    frontPlane.castShadow = true;
    prototype.add(frontPlane);

    return {
      prototype,
      naturalSize: {
        width: Math.max(0.05, roundToMm(width)),
        depth: Math.max(0.05, roundToMm(depth)),
        height: Math.max(0.05, roundToMm(height)),
      },
      detectedUnit: 'm',
      hasEmbeddedMaterial: true,
      maskPreviews: { front: maskPreviewDataUrl },
    };
  }

  // Extract clean high-resolution primary-component silhouette of main crop
  const frontSample = cropImageToCanvas(img, config.frontCrop, 260);
  const frontMask = extractSilhouetteMaskFromRGBA(
    frontSample.imageData.data,
    frontSample.imageData.width,
    frontSample.imageData.height,
    config.threshold
  );
  const frontW = Math.max(1, frontMask.bounds.maxX - frontMask.bounds.minX + 1);
  const frontH = Math.max(1, frontMask.bounds.maxY - frontMask.bounds.minY + 1);
  const frontAspect = frontW / frontH;

  const frontCutout = buildCutoutTextureCanvas(img, config.frontCrop, config.threshold, defaultColor);
  const maskPreviews: { front?: string; side?: string; top?: string } = {
    front: frontCutout.maskPreviewDataUrl,
  };

  let naturalW = options.targetSize?.width ?? roundToMm(Math.max(0.1, 0.35 * frontAspect));
  let naturalH = options.targetSize?.height ?? 0.35;
  let naturalD = options.targetSize?.depth ?? 0.35;

  let geometry: THREE.BufferGeometry;
  let sideCutoutCanvas: HTMLCanvasElement | null = null;
  let topCutoutCanvas: HTMLCanvasElement | null = null;

  // Mode 2: 360° Revolved Lathe 3D (BEST for bullet/dome cameras, lamps, round fixtures!)
  if (config.mode === 'lathe') {
    const axis = config.latheAxis ?? (frontAspect >= 1.15 ? 'horizontal' : 'vertical');
    if (!options.targetSize) {
      if (axis === 'horizontal') {
        naturalH = 0.14;
        naturalW = 0.14;
        naturalD = roundToMm(Math.max(0.1, naturalH * frontAspect));
      } else {
        naturalH = 0.35;
        const diam = roundToMm(Math.max(0.08, naturalH * frontAspect));
        naturalW = diam;
        naturalD = diam;
      }
    }
    geometry = buildLathe3DGeometryFromMask(
      frontMask,
      { width: naturalW, depth: naturalD, height: naturalH },
      axis,
      48
    );
    sideCutoutCanvas = frontCutout.textureCanvas;
  } else if (config.mode === 'dual_view' && config.sideCrop) {
    // Mode 3: 2-View or 3-View Orthogonal Visual Hull
    const sideSample = cropImageToCanvas(img, config.sideCrop, 240);
    const sideMask = extractSilhouetteMaskFromRGBA(
      sideSample.imageData.data,
      sideSample.imageData.width,
      sideSample.imageData.height,
      config.threshold
    );
    const sideW = Math.max(1, sideMask.bounds.maxX - sideMask.bounds.minX + 1);
    const sideH = Math.max(1, sideMask.bounds.maxY - sideMask.bounds.minY + 1);
    const sideAspect = sideW / sideH;
    const sideCutout = buildCutoutTextureCanvas(img, config.sideCrop, config.threshold, defaultColor);
    sideCutoutCanvas = sideCutout.textureCanvas;
    maskPreviews.side = sideCutout.maskPreviewDataUrl;

    let topMask: BinaryMask | null = null;
    if (config.topCrop) {
      const topSample = cropImageToCanvas(img, config.topCrop, 240);
      topMask = extractSilhouetteMaskFromRGBA(
        topSample.imageData.data,
        topSample.imageData.width,
        topSample.imageData.height,
        config.threshold
      );
      const topCutout = buildCutoutTextureCanvas(img, config.topCrop, config.threshold, defaultColor);
      topCutoutCanvas = topCutout.textureCanvas;
      maskPreviews.top = topCutout.maskPreviewDataUrl;
    }

    if (!options.targetSize) {
      naturalH = 0.15;
      naturalW = roundToMm(Math.max(0.08, naturalH * frontAspect));
      naturalD = roundToMm(Math.max(0.08, naturalH * sideAspect));
    }

    geometry = buildVisualHullGeometryFromMasks(
      frontMask,
      sideMask,
      { width: naturalW, depth: naturalD, height: naturalH },
      44,
      topMask
    );
  } else {
    // Mode 4: Single-view Silhouette Extrude
    if (!options.targetSize) {
      if (config.extrudeOrientation === 'plan') {
        naturalW = roundToMm(Math.max(0.15, 0.5 * frontAspect));
        naturalD = 0.5;
        naturalH = 0.3;
      } else {
        naturalH = 0.4;
        naturalW = roundToMm(Math.max(0.12, naturalH * frontAspect));
        naturalD = 0.2;
      }
    }
    geometry = buildSingleViewExtrudeGeometryFromMask(
      frontMask,
      { width: naturalW, depth: naturalD, height: naturalH },
      config.extrudeOrientation,
      36
    );
  }

  let hasEmbeddedMaterial = false;
  const solidMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(defaultColor),
    roughness: 0.45,
    metalness: 0.16,
  });

  if (config.applyTexture) {
    const frontTex = new THREE.CanvasTexture(frontCutout.textureCanvas);
    frontTex.colorSpace = THREE.SRGBColorSpace;
    const frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughness: 0.52,
      metalness: 0.1,
    });

    const sideMat = sideCutoutCanvas
      ? (() => {
          const st = new THREE.CanvasTexture(sideCutoutCanvas);
          st.colorSpace = THREE.SRGBColorSpace;
          return new THREE.MeshStandardMaterial({ map: st, roughness: 0.52, metalness: 0.1 });
        })()
      : solidMat;

    const topMat = topCutoutCanvas
      ? (() => {
          const tt = new THREE.CanvasTexture(topCutoutCanvas);
          tt.colorSpace = THREE.SRGBColorSpace;
          return new THREE.MeshStandardMaterial({ map: tt, roughness: 0.52, metalness: 0.1 });
        })()
      : solidMat;

    const triMesh = buildTriPlanarTexturedMesh(
      geometry,
      { width: naturalW, depth: naturalD, height: naturalH },
      { frontMat, sideMat, topMat }
    );
    geometry.dispose();
    prototype.add(triMesh);
    hasEmbeddedMaterial = true;
  } else {
    const mesh = new THREE.Mesh(geometry, solidMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    prototype.add(mesh);

    // Subtle crisp mechanical CAD crease edges so flanges, visors, and steps stand out sharply
    const creaseLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 26),
      new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.42 })
    );
    prototype.add(creaseLines);
  }

  return {
    prototype,
    naturalSize: {
      width: Math.max(0.05, roundToMm(naturalW)),
      depth: Math.max(0.05, roundToMm(naturalD)),
      height: Math.max(0.05, roundToMm(naturalH)),
    },
    detectedUnit: 'm',
    hasEmbeddedMaterial,
    maskPreviews,
  };
}

export interface DetectedDrawingView {
  id: string;
  label: string;
  rect: NormalizedCropRect;
  areaRatio: number;
}

export interface AutoDetectedViewsResult {
  views: DetectedDrawingView[];
  recommendedAiCrop: NormalizedCropRect;
  recommendedPrimaryCrop: NormalizedCropRect;
  recommendedSideCrop: NormalizedCropRect;
}

function estimateCornerBg(rgba: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  const pts: Array<[number, number]> = [
    [1, 1],
    [w - 2, 1],
    [1, h - 2],
    [w - 2, h - 2],
    [Math.floor(w / 2), 1],
    [1, Math.floor(h / 2)],
  ];
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (const [x, y] of pts) {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const idx = (cy * w + cx) * 4;
    if (rgba[idx + 3] < 20) continue;
    r += rgba[idx];
    g += rgba[idx + 1];
    b += rgba[idx + 2];
    n++;
  }
  if (n === 0) return [255, 255, 255];
  return [r / n, g / n, b / n];
}

function dilateBinaryMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return src;
  // Separable 1D horizontal then vertical dilation (O(W*H))
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let run = 0;
    for (let x = 0; x < Math.min(w, radius); x++) run += src[row + x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) run += src[row + x + radius];
      if (x - radius - 1 >= 0) run -= src[row + x - radius - 1];
      if (run > 0) tmp[row + x] = 1;
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y < Math.min(h, radius); y++) run += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      if (y + radius < h) run += tmp[(y + radius) * w + x];
      if (y - radius - 1 >= 0) run -= tmp[(y - radius - 1) * w + x];
      if (run > 0) out[y * w + x] = 1;
    }
  }
  return out;
}

function clampNormalizedRect(r: NormalizedCropRect): NormalizedCropRect {
  const x = Math.max(0.005, Math.min(0.95, r.x));
  const y = Math.max(0.005, Math.min(0.95, r.y));
  const w = Math.max(0.04, Math.min(1 - x - 0.005, r.w));
  const h = Math.max(0.04, Math.min(1 - y - 0.005, r.h));
  return { x, y, w, h };
}

/**
 * Automatically detects distinct drawing views / objects in a technical datasheet or product photo.
 * Pure RGBA implementation so it runs in <15ms and is directly unit-testable.
 */
export function detectDrawingViewRegionsFromRGBA(
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): AutoDetectedViewsResult {
  const fallbackRect: NormalizedCropRect = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  if (w < 8 || h < 8) {
    return {
      views: [],
      recommendedAiCrop: fallbackRect,
      recommendedPrimaryCrop: fallbackRect,
      recommendedSideCrop: fallbackRect,
    };
  }

  let transparentCount = 0;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] < 25) transparentCount++;
  }
  const hasTransparency = transparentCount > w * h * 0.05;

  const [bgR, bgG, bgB] = estimateCornerBg(rgba, w, h);
  const buildInkMask = (threshold: number): { mask: Uint8Array; count: number } => {
    const mask = new Uint8Array(w * h);
    let count = 0;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      const a = rgba[o + 3];
      if (a < 25) continue;
      if (hasTransparency) {
        mask[i] = 1;
        count++;
        continue;
      }
      const dr = Math.abs(rgba[o] - bgR);
      const dg = Math.abs(rgba[o + 1] - bgG);
      const db = Math.abs(rgba[o + 2] - bgB);
      const dist = (dr + dg + db) / 3;
      if (dist >= threshold) {
        mask[i] = 1;
        count++;
      }
    }
    return { mask, count };
  };

  // Start with crisp heavy-line threshold (ignores faint dimension extension lines), fallback if sparse
  let { mask: ink, count: inkCount } = buildInkMask(85);
  if (inkCount < w * h * 0.003) {
    ({ mask: ink, count: inkCount } = buildInkMask(38));
  }
  if (inkCount < 10) {
    return {
      views: [],
      recommendedAiCrop: fallbackRect,
      recommendedPrimaryCrop: fallbackRect,
      recommendedSideCrop: fallbackRect,
    };
  }

  // Dilate gently to bridge internal CAD strokes of each view without merging separate views
  const dilateR = Math.max(2, Math.round(Math.min(w, h) * 0.015));
  const dilated = dilateBinaryMask(ink, w, h, dilateR);

  // Connected-component labeling on dilated mask, measuring exact un-dilated ink bounds
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const candidates: Array<{
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    inkPixels: number;
    boxArea: number;
  }> = [];

  for (let i = 0; i < w * h; i++) {
    if (!dilated[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    let inkPixels = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (ink[cur]) {
        inkPixels++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
      }

      const nbs = [cur - 1, cur + 1, cur - w, cur + w];
      for (const nb of nbs) {
        if (nb < 0 || nb >= w * h || visited[nb] || !dilated[nb]) continue;
        const nx = nb % w;
        if (Math.abs(nx - cx) > 1) continue;
        visited[nb] = 1;
        queue[tail++] = nb;
      }
    }

    if (maxX < minX || maxY < minY) continue;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const boxArea = (bw * bh) / (w * h);

    // Filter out tiny dimension text labels & bottom-margin title blocks/logos
    const isTinyLabel = boxArea < 0.008 || bw < w * 0.055 || bh < h * 0.055;
    const isBottomTitleStrip = minY > h * 0.89 && bh < h * 0.11;
    const isTopTinyHeader = maxY < h * 0.08 && bh < h * 0.07;
    if (isTinyLabel || isBottomTitleStrip || isTopTinyHeader) continue;

    candidates.push({ minX, maxX, minY, maxY, inkPixels, boxArea });
  }

  if (candidates.length === 0) {
    return {
      views: [],
      recommendedAiCrop: fallbackRect,
      recommendedPrimaryCrop: fallbackRect,
      recommendedSideCrop: fallbackRect,
    };
  }

  // Sort left-to-right, top-to-bottom for intuitive numbering
  candidates.sort((a, b) => {
    const rowDiff = Math.floor((a.minY / h) * 3) - Math.floor((b.minY / h) * 3);
    if (rowDiff !== 0) return rowDiff;
    return a.minX - b.minX;
  });

  const padX = 0.016;
  const padY = 0.018;
  const views: DetectedDrawingView[] = candidates.slice(0, 10).map((c, idx) => {
    const rect = clampNormalizedRect({
      x: c.minX / w - padX,
      y: c.minY / h - padY,
      w: (c.maxX - c.minX + 1) / w + padX * 2,
      h: (c.maxY - c.minY + 1) / h + padY * 2,
    });
    return {
      id: `view-${idx + 1}`,
      label: `Hình ${idx + 1}`,
      rect,
      areaRatio: c.boxArea,
    };
  });

  // Pick best 3D perspective view for AI:
  // If datasheet has multiple views, the 3D isometric view is typically in the upper-right quadrant!
  let aiView = views[0];
  if (views.length > 1) {
    const scoredForAi = [...views].sort((a, b) => {
      const score = (v: DetectedDrawingView) => {
        const cx = v.rect.x + v.rect.w * 0.5;
        const cy = v.rect.y + v.rect.h * 0.5;
        const upperRightBonus = cx > 0.65 && cy < 0.52 ? 1.5 : cx > 0.55 && cy < 0.6 ? 0.6 : 0;
        const compactAspect = 1 - Math.min(0.6, Math.abs(v.rect.w / Math.max(0.01, v.rect.h) - 1) * 0.3);
        return upperRightBonus + v.areaRatio * 4 + compactAspect * 0.35;
      };
      return score(b) - score(a);
    });
    aiView = scoredForAi[0];
  }

  // Pick largest/clearest view for primary offline crop, and a distinct neighbor for side view
  const byArea = [...views].sort((a, b) => b.areaRatio - a.areaRatio);
  const primaryView = byArea.find((v) => v.id !== aiView.id) ?? byArea[0];
  const sideView =
    byArea.find((v) => v.id !== primaryView.id && v.id !== aiView.id) ??
    byArea.find((v) => v.id !== primaryView.id) ??
    primaryView;

  return {
    views,
    recommendedAiCrop: aiView.rect,
    recommendedPrimaryCrop: primaryView.rect,
    recommendedSideCrop: sideView.rect,
  };
}

/**
 * Tightens a rough user-drawn crop rectangle to hug the exact primary foreground object inside it.
 */
export function tightenCropRectToInkFromRGBA(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  crop: NormalizedCropRect
): NormalizedCropRect {
  if (w < 4 || h < 4) return crop;
  const sx = Math.max(0, Math.min(w - 2, Math.floor(crop.x * w)));
  const sy = Math.max(0, Math.min(h - 2, Math.floor(crop.y * h)));
  const ex = Math.max(sx + 2, Math.min(w, Math.ceil((crop.x + crop.w) * w)));
  const ey = Math.max(sy + 2, Math.min(h, Math.ceil((crop.y + crop.h) * h)));
  const cw = ex - sx;
  const ch = ey - sy;

  const subRgba = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcOff = ((sy + y) * w + sx) * 4;
    subRgba.set(rgba.subarray(srcOff, srcOff + cw * 4), y * cw * 4);
  }

  const mask = extractSilhouetteMaskFromRGBA(subRgba, cw, ch, 85);
  const bw = mask.bounds.maxX - mask.bounds.minX + 1;
  const bh = mask.bounds.maxY - mask.bounds.minY + 1;
  if (bw < 3 || bh < 3) return crop;

  const padX = Math.max(0.01, (bw / w) * 0.08);
  const padY = Math.max(0.01, (bh / h) * 0.08);
  return clampNormalizedRect({
    x: (sx + mask.bounds.minX) / w - padX,
    y: (sy + mask.bounds.minY) / h - padY,
    w: bw / w + padX * 2,
    h: bh / h + padY * 2,
  });
}

async function sampleImageUrlToRGBA(
  imageUrl: string,
  maxDim = 300
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không thể đọc ảnh để tự động nhận diện vùng cắt.'));
    el.src = imageUrl;
  });
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const cw = Math.max(16, Math.round(natW * scale));
  const ch = Math.max(16, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  // Keep alpha channel intact so transparent PNG cutouts are detected accurately
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(img, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch);
  return { rgba: data.data, width: cw, height: ch };
}

export async function detectDrawingViewRegions(imageUrl: string): Promise<AutoDetectedViewsResult> {
  const { rgba, width, height } = await sampleImageUrlToRGBA(imageUrl, 320);
  return detectDrawingViewRegionsFromRGBA(rgba, width, height);
}

export async function tightenCropRectToInk(
  imageUrl: string,
  crop: NormalizedCropRect
): Promise<NormalizedCropRect> {
  const { rgba, width, height } = await sampleImageUrlToRGBA(imageUrl, 360);
  return tightenCropRectToInkFromRGBA(rgba, width, height, crop);
}
