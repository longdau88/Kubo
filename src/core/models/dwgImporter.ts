import * as THREE from 'three';
import type {
  Dwg3dFaceEntity,
  DwgArcEdge,
  DwgArcEntity,
  DwgBlockRecordTableEntry,
  DwgCircleEntity,
  DwgDatabase,
  DwgEdgeBoundaryPath,
  DwgEllipseEdge,
  DwgEllipseEntity,
  DwgEntity,
  DwgGradientHatchEntity,
  DwgHatchEntityBase,
  DwgInsertEntity,
  DwgLineEdge,
  DwgLineEntity,
  DwgLWPolylineEntity,
  DwgMTextEntity,
  DwgPolyline2dEntity,
  DwgPolyline3dEntity,
  DwgPolylineBoundaryPath,
  DwgSolidEntity,
  DwgSplineEdge,
  DwgSplineEntity,
  DwgTextEntity,
  LibreDwgEx,
} from '@mlightcad/libredwg-web';
import {
  parseDxfText,
  type DxfArc,
  type DxfFace3D,
  type DxfHatch,
  type DxfInsertRef,
  type DxfPolygon,
  type DxfSegment,
  type DxfText,
  type DxfVec3,
  type ParsedDxfDocument,
} from './dxfImporter';

interface BulgeVertex {
  x: number;
  y: number;
  z: number;
  bulge: number;
}

let libreDwgPromise: Promise<LibreDwgEx> | null = null;

export function isDwgFileName(fileName: string): boolean {
  return fileName.trim().toLowerCase().endsWith('.dwg');
}

export function isCadFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return lower.endsWith('.dwg') || lower.endsWith('.dxf');
}

/**
 * Checks the binary header magic bytes of an ArrayBuffer for AutoCAD DWG
 * signatures ("AC10xx" for R10..AutoCAD 2024+ or "MC0.0" for early releases).
 */
export function isDwgBinaryBuffer(buffer: ArrayBuffer): boolean {
  if (!buffer || buffer.byteLength < 6) return false;
  const header = new Uint8Array(buffer, 0, 6);
  const sig = String.fromCharCode(header[0], header[1], header[2], header[3]);
  return sig === 'AC10' || sig === 'MC0.';
}

function mapInsUnitsCode(code: number | undefined): 'm' | 'cm' | 'mm' | null {
  if (code === 4) return 'mm';
  if (code === 5) return 'cm';
  if (code === 6) return 'm';
  return null;
}

function toVec3(
  pt: { x?: number; y?: number; z?: number } | undefined | null,
  fallbackZ = 0
): DxfVec3 {
  return {
    x: typeof pt?.x === 'number' && Number.isFinite(pt.x) ? pt.x : 0,
    y: typeof pt?.y === 'number' && Number.isFinite(pt.y) ? pt.y : 0,
    z: typeof pt?.z === 'number' && Number.isFinite(pt.z) ? pt.z : fallbackZ,
  };
}

function transformPoint(
  p: DxfVec3,
  base: DxfVec3,
  insertPos: DxfVec3,
  scale: DxfVec3,
  rotRad: number
): DxfVec3 {
  const lx = (p.x - base.x) * scale.x;
  const ly = (p.y - base.y) * scale.y;
  const lz = (p.z - base.z) * scale.z;
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  return {
    x: insertPos.x + lx * cos - ly * sin,
    y: insertPos.y + lx * sin + ly * cos,
    z: insertPos.z + lz,
  };
}

function expandBulgeVertices(verts: BulgeVertex[], closed: boolean): DxfVec3[] {
  if (verts.length < 2) return verts.map((v) => ({ x: v.x, y: v.y, z: v.z }));
  const result: DxfVec3[] = [];
  const segCount = closed ? verts.length : verts.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    result.push({ x: a.x, y: a.y, z: a.z });

    if (Math.abs(a.bulge) > 1e-4) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const chord = Math.hypot(dx, dy);
      if (chord > 1e-5) {
        const theta = 4 * Math.atan(a.bulge);
        const sinHalf = Math.sin(Math.abs(theta) / 2);
        if (sinHalf > 1e-6) {
          const radius = chord / (2 * sinHalf);
          const midX = (a.x + b.x) / 2;
          const midY = (a.y + b.y) / 2;
          const h = Math.sqrt(Math.max(0, radius * radius - (chord / 2) * (chord / 2)));
          const sign = a.bulge > 0 ? 1 : -1;
          const flip = Math.abs(theta) > Math.PI ? -1 : 1;
          const perpX = (-dy / chord) * sign * flip;
          const perpY = (dx / chord) * sign * flip;
          const cx = midX + perpX * h;
          const cy = midY + perpY * h;
          const startAng = Math.atan2(a.y - cy, a.x - cx);
          const steps = Math.max(4, Math.min(20, Math.round((Math.abs(theta) / Math.PI) * 12)));
          for (let step = 1; step < steps; step++) {
            const ang = startAng + (theta * step) / steps;
            result.push({
              x: cx + Math.cos(ang) * radius,
              y: cy + Math.sin(ang) * radius,
              z: a.z + ((b.z - a.z) * step) / steps,
            });
          }
        }
      }
    }
  }

  if (!closed) {
    const last = verts[verts.length - 1];
    result.push({ x: last.x, y: last.y, z: last.z });
  }
  return result;
}

/**
 * Cleans AutoCAD MTEXT / TEXT control sequences and decodes \U+XXXX Unicode escapes
 * (commonly used for Vietnamese diacritics in AutoCAD .DWG files).
 */
export function cleanDwgText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\P/gi, ' ')
    .replace(/\\[~LlOoKk]/g, '')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%c/gi, 'Ø')
    .replace(/%%d/gi, '°')
    .replace(/%%p/gi, '±')
    .replace(/%%[a-z]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts a LibreDWG `DwgDatabase` object into Kubo's unified `ParsedDxfDocument`
 * so all downstream pipelines (Site Masterplan vectorization, Building Floorplan
 * reconstruction, and 3D CAD item import) work identically for `.DWG` and `.DXF`.
 */
export function convertDwgDatabaseToParsedDxf(db: DwgDatabase): ParsedDxfDocument {
  const insUnits = mapInsUnitsCode(db.header?.INSUNITS);
  const segments: DxfSegment[] = [];
  const polygons: DxfPolygon[] = [];
  const faces3D: DxfFace3D[] = [];
  const arcs: DxfArc[] = [];
  const texts: DxfText[] = [];
  const hatches: DxfHatch[] = [];
  const inserts: DxfInsertRef[] = [];
  const layerSet = new Set<string>();

  // Index block definitions by uppercase name for INSERT expansion
  const blockMap = new Map<string, DwgBlockRecordTableEntry>();
  const blockEntries = db.tables?.BLOCK_RECORD?.entries ?? [];
  for (const blk of blockEntries) {
    if (!blk?.name) continue;
    const upper = blk.name.toUpperCase();
    if (upper.startsWith('*MODEL_SPACE') || upper.startsWith('*PAPER_SPACE')) continue;
    blockMap.set(upper, blk);
  }

  // Index layer default colors (both ACI colorIndex and 24-bit TrueColor rgb)
  const layerColorMap = new Map<string, number>();
  const layerRgbMap = new Map<string, number>();
  const layerEntries = db.tables?.LAYER?.entries ?? [];
  for (const lay of layerEntries) {
    if (!lay?.name) continue;
    const key = lay.name.trim().toUpperCase();
    const ci = Math.abs(typeof lay.colorIndex === 'number' ? lay.colorIndex : 0);
    if (ci >= 1 && ci <= 255) {
      layerColorMap.set(key, ci);
    }
    if (typeof lay.color === 'number' && lay.color > 0 && lay.color <= 0xffffff) {
      layerRgbMap.set(key, lay.color);
    }
  }

  const resolveColorIndex = (
    ent: DwgEntity,
    resolvedLayer: string,
    overrideColor?: number
  ): number | undefined => {
    const raw = typeof ent.colorIndex === 'number' ? Math.abs(ent.colorIndex) : undefined;
    if (raw === 0 && overrideColor) return overrideColor; // BYBLOCK
    if (raw && raw >= 1 && raw <= 255) return raw;
    const byLayer = layerColorMap.get(resolvedLayer.toUpperCase());
    if (byLayer) return byLayer;
    return overrideColor;
  };

  const resolveRgb = (
    ent: DwgEntity,
    resolvedLayer: string,
    overrideRgb?: number
  ): number | undefined => {
    const raw = typeof ent.color === 'number' && ent.color > 0 && ent.color <= 0xffffff ? ent.color : undefined;
    if (raw) return raw;
    const byLayer = layerRgbMap.get(resolvedLayer.toUpperCase());
    if (byLayer) return byLayer;
    return overrideRgb;
  };

  const emitEntity = (
    ent: DwgEntity,
    xform?: (v: DxfVec3) => DxfVec3,
    overrideLayer?: string,
    depth = 0,
    overrideColor?: number,
    overrideRgb?: number,
    parentRotRad = 0
  ) => {
    if (!ent || depth > 5) return;
    const rawLayer = typeof ent.layer === 'string' && ent.layer.trim() ? ent.layer.trim() : '0';
    const layer = rawLayer === '0' && overrideLayer ? overrideLayer : rawLayer;
    const colorIndex = resolveColorIndex(ent, layer, overrideColor);
    const rgb = resolveRgb(ent, layer, overrideRgb);
    const mapPt = (v: DxfVec3) => (xform ? xform(v) : v);

    switch (ent.type) {
      case 'LINE': {
        const line = ent as DwgLineEntity;
        if (!line.startPoint || !line.endPoint) return;
        const a = mapPt(toVec3(line.startPoint));
        const b = mapPt(toVec3(line.endPoint));
        if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 1e-5) {
          layerSet.add(layer);
          segments.push({ start: a, end: b, layer, colorIndex, rgb });
        }
        return;
      }

      case 'LWPOLYLINE': {
        const poly = ent as DwgLWPolylineEntity;
        if (!Array.isArray(poly.vertices) || poly.vertices.length < 2) return;
        const z = typeof poly.elevation === 'number' && Number.isFinite(poly.elevation) ? poly.elevation : 0;
        // In binary DWG, LWPOLYLINE closed flag is bit 0x200 (512); in DXF it's bit 0x1 (1).
        const closedFlag = Boolean((poly.flag & 0x200) || (poly.flag & 0x1));
        const verts: BulgeVertex[] = poly.vertices.map((v) => ({
          x: typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : 0,
          y: typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : 0,
          z,
          bulge: typeof v.bulge === 'number' && Number.isFinite(v.bulge) ? v.bulge : 0,
        }));
        const expanded = expandBulgeVertices(verts, closedFlag);
        const mapped = expanded.map(mapPt);
        if (mapped.length < 2) return;
        layerSet.add(layer);
        const isClosed =
          closedFlag ||
          (mapped.length >= 3 &&
            Math.hypot(
              mapped[0].x - mapped[mapped.length - 1].x,
              mapped[0].y - mapped[mapped.length - 1].y
            ) < 1e-3);
        polygons.push({ points: mapped, closed: isClosed, layer, colorIndex, rgb });
        for (let i = 0; i < mapped.length - 1; i++) {
          segments.push({ start: mapped[i], end: mapped[i + 1], layer, colorIndex, rgb, fromClosedPoly: isClosed });
        }
        if (isClosed && mapped.length >= 3) {
          segments.push({
            start: mapped[mapped.length - 1],
            end: mapped[0],
            layer,
            colorIndex,
            rgb,
            fromClosedPoly: true,
          });
        }
        return;
      }

      case 'POLYLINE2D': {
        const poly = ent as DwgPolyline2dEntity;
        if (!Array.isArray(poly.vertices) || poly.vertices.length < 2) return;
        if (poly.flag & 64 || poly.flag & 16) return;
        const z = typeof poly.elevation === 'number' && Number.isFinite(poly.elevation) ? poly.elevation : 0;
        const closedFlag = Boolean((poly.flag & 1) || (poly.flag & 0x200));
        const verts: BulgeVertex[] = poly.vertices.map((v) => ({
          x: typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : 0,
          y: typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : 0,
          z: typeof v.z === 'number' && Number.isFinite(v.z) && v.z !== 0 ? v.z : z,
          bulge: typeof v.bulge === 'number' && Number.isFinite(v.bulge) ? v.bulge : 0,
        }));
        const expanded = expandBulgeVertices(verts, closedFlag);
        const mapped = expanded.map(mapPt);
        if (mapped.length < 2) return;
        layerSet.add(layer);
        const isClosed =
          closedFlag ||
          (mapped.length >= 3 &&
            Math.hypot(
              mapped[0].x - mapped[mapped.length - 1].x,
              mapped[0].y - mapped[mapped.length - 1].y
            ) < 1e-3);
        polygons.push({ points: mapped, closed: isClosed, layer, colorIndex, rgb });
        for (let i = 0; i < mapped.length - 1; i++) {
          segments.push({ start: mapped[i], end: mapped[i + 1], layer, colorIndex, rgb, fromClosedPoly: isClosed });
        }
        if (isClosed && mapped.length >= 3) {
          segments.push({
            start: mapped[mapped.length - 1],
            end: mapped[0],
            layer,
            colorIndex,
            rgb,
            fromClosedPoly: true,
          });
        }
        return;
      }

      case 'POLYLINE3D': {
        const poly = ent as DwgPolyline3dEntity;
        if (!Array.isArray(poly.vertices) || poly.vertices.length < 2) return;
        const closedFlag = Boolean(poly.flag & 1);
        const mapped = poly.vertices.map((v) => mapPt(toVec3(v)));
        layerSet.add(layer);
        const isClosed =
          closedFlag ||
          (mapped.length >= 3 &&
            Math.hypot(
              mapped[0].x - mapped[mapped.length - 1].x,
              mapped[0].y - mapped[mapped.length - 1].y,
              mapped[0].z - mapped[mapped.length - 1].z
            ) < 1e-3);
        polygons.push({ points: mapped, closed: isClosed, layer, colorIndex, rgb });
        for (let i = 0; i < mapped.length - 1; i++) {
          segments.push({ start: mapped[i], end: mapped[i + 1], layer, colorIndex, rgb, fromClosedPoly: isClosed });
        }
        if (isClosed && mapped.length >= 3) {
          segments.push({
            start: mapped[mapped.length - 1],
            end: mapped[0],
            layer,
            colorIndex,
            rgb,
            fromClosedPoly: true,
          });
        }
        return;
      }

      case 'CIRCLE': {
        const circle = ent as DwgCircleEntity;
        if (!circle.center || !(circle.radius > 1e-5)) return;
        const center = toVec3(circle.center);
        const segCount = 32;
        const pts: DxfVec3[] = [];
        for (let k = 0; k < segCount; k++) {
          const ang = (k / segCount) * Math.PI * 2;
          pts.push(
            mapPt({
              x: center.x + Math.cos(ang) * circle.radius,
              y: center.y + Math.sin(ang) * circle.radius,
              z: center.z,
            })
          );
        }
        layerSet.add(layer);
        polygons.push({ points: pts, closed: true, layer, colorIndex, rgb });
        for (let i = 0; i < pts.length; i++) {
          segments.push({
            start: pts[i],
            end: pts[(i + 1) % pts.length],
            layer,
            colorIndex,
            rgb,
            fromClosedPoly: true,
          });
        }
        return;
      }

      case 'ARC': {
        const arc = ent as DwgArcEntity;
        if (!arc.center || !(arc.radius > 1e-5)) return;
        const center = toVec3(arc.center);
        const sRad = typeof arc.startAngle === 'number' && Number.isFinite(arc.startAngle) ? arc.startAngle : 0;
        let eRad = typeof arc.endAngle === 'number' && Number.isFinite(arc.endAngle) ? arc.endAngle : Math.PI * 2;
        while (eRad <= sRad) eRad += Math.PI * 2;
        const spanRad = eRad - sRad;
        const spanDeg = (spanRad * 180) / Math.PI;
        const steps = Math.max(6, Math.round((spanDeg / 360) * 32));
        const pts: DxfVec3[] = [];
        for (let k = 0; k <= steps; k++) {
          const ang = sRad + (spanRad * k) / steps;
          pts.push(
            mapPt({
              x: center.x + Math.cos(ang) * arc.radius,
              y: center.y + Math.sin(ang) * arc.radius,
              z: center.z,
            })
          );
        }
        layerSet.add(layer);
        for (let i = 0; i < pts.length - 1; i++) {
          segments.push({ start: pts[i], end: pts[i + 1], layer, colorIndex, rgb, isArc: true });
        }
        if (pts.length >= 2) {
          const mappedCenter = mapPt(center);
          const scaledRadius = Math.hypot(pts[0].x - mappedCenter.x, pts[0].y - mappedCenter.y);
          arcs.push({
            center: mappedCenter,
            startPoint: pts[0],
            endPoint: pts[pts.length - 1],
            radius: scaledRadius,
            spanDeg,
            layer,
            colorIndex,
            rgb,
          });
        }
        return;
      }

      case 'ELLIPSE': {
        const ell = ent as DwgEllipseEntity;
        if (!ell.center || !ell.majorAxisEndPoint) return;
        const center = toVec3(ell.center);
        const maj = toVec3(ell.majorAxisEndPoint);
        const majLen = Math.hypot(maj.x, maj.y);
        if (majLen < 1e-5) return;
        const ratio = Math.max(0.05, Math.min(1, ell.axisRatio ?? 1));
        const minLen = majLen * ratio;
        const rot = Math.atan2(maj.y, maj.x);
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const startP = typeof ell.startAngle === 'number' && Number.isFinite(ell.startAngle) ? ell.startAngle : 0;
        let endP = typeof ell.endAngle === 'number' && Number.isFinite(ell.endAngle) ? ell.endAngle : Math.PI * 2;
        while (endP <= startP) endP += Math.PI * 2;
        const fullLoop = Math.abs(endP - startP - Math.PI * 2) < 0.02;
        const steps = fullLoop ? 32 : Math.max(8, Math.round(((endP - startP) / (Math.PI * 2)) * 32));
        const pts: DxfVec3[] = [];
        for (let k = 0; k < (fullLoop ? steps : steps + 1); k++) {
          const t = startP + ((endP - startP) * k) / steps;
          const lx = Math.cos(t) * majLen;
          const ly = Math.sin(t) * minLen;
          pts.push(
            mapPt({
              x: center.x + lx * cosR - ly * sinR,
              y: center.y + lx * sinR + ly * cosR,
              z: center.z,
            })
          );
        }
        layerSet.add(layer);
        if (fullLoop) {
          polygons.push({ points: pts, closed: true, layer });
          for (let i = 0; i < pts.length; i++) {
            segments.push({
              start: pts[i],
              end: pts[(i + 1) % pts.length],
              layer,
              fromClosedPoly: true,
            });
          }
        } else {
          for (let i = 0; i < pts.length - 1; i++) {
            segments.push({ start: pts[i], end: pts[i + 1], layer });
          }
        }
        return;
      }

      case 'SPLINE': {
        const sp = ent as DwgSplineEntity;
        const srcPts =
          Array.isArray(sp.fitPoints) && sp.fitPoints.length >= 2
            ? sp.fitPoints
            : Array.isArray(sp.controlPoints) && sp.controlPoints.length >= 2
              ? sp.controlPoints
              : null;
        if (!srcPts) return;
        const rawPts = srcPts.map((p) => mapPt(toVec3(p)));
        const curveVecs = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        const isClosed =
          Boolean(sp.flag & 1) ||
          (rawPts.length >= 3 &&
            Math.hypot(
              rawPts[0].x - rawPts[rawPts.length - 1].x,
              rawPts[0].y - rawPts[rawPts.length - 1].y
            ) < 1e-2);
        const curve = new THREE.CatmullRomCurve3(curveVecs, isClosed);
        const sampled = curve
          .getPoints(Math.max(12, Math.min(48, rawPts.length * 6)))
          .map((v) => ({ x: v.x, y: v.y, z: v.z }));
        layerSet.add(layer);
        if (isClosed) {
          polygons.push({ points: sampled, closed: true, layer });
        }
        for (let i = 0; i < sampled.length - 1; i++) {
          segments.push({ start: sampled[i], end: sampled[i + 1], layer, fromClosedPoly: isClosed });
        }
        return;
      }

      case '3DFACE': {
        const f = ent as Dwg3dFaceEntity;
        const rawCorners = [f.corner1, f.corner2, f.corner3, f.corner4].filter(
          (c): c is NonNullable<typeof c> => Boolean(c)
        );
        if (rawCorners.length < 3) return;
        const pts = rawCorners.map((c) => mapPt(toVec3(c)));
        layerSet.add(layer);
        faces3D.push({ vertices: pts, layer });
        for (let i = 0; i < pts.length; i++) {
          const next = pts[(i + 1) % pts.length];
          if (Math.hypot(next.x - pts[i].x, next.y - pts[i].y, next.z - pts[i].z) > 1e-5) {
            segments.push({ start: pts[i], end: next, layer });
          }
        }
        return;
      }

      case 'SOLID': {
        const s = ent as DwgSolidEntity;
        const raw = [s.corner1, s.corner2, s.corner3, s.corner4].filter(
          (c): c is NonNullable<typeof c> => Boolean(c)
        );
        if (raw.length < 3) return;
        // AutoCAD SOLID vertex order swaps corner3 and corner4 for quad boundary
        const ordered =
          raw.length === 4 ? [raw[0], raw[1], raw[3], raw[2]] : [raw[0], raw[1], raw[2]];
        const pts = ordered.map((c) => mapPt(toVec3(c)));
        layerSet.add(layer);
        polygons.push({ points: pts, closed: true, layer, colorIndex, rgb, isSolid: true });
        for (let i = 0; i < pts.length; i++) {
          segments.push({
            start: pts[i],
            end: pts[(i + 1) % pts.length],
            layer,
            colorIndex,
            rgb,
            fromClosedPoly: true,
          });
        }
        return;
      }

      case 'HATCH': {
        const h = ent as DwgHatchEntityBase & Partial<DwgGradientHatchEntity>;
        if (!Array.isArray(h.boundaryPaths) || h.boundaryPaths.length === 0) return;
        // Gradient hatches store their primary RGB inside gradientColors[0]
        const gradRgb =
          Array.isArray(h.gradientColors) && h.gradientColors[0]?.rgb
            ? h.gradientColors[0].rgb
            : undefined;
        const gradCi =
          Array.isArray(h.gradientColors) && h.gradientColors[0]?.colorIndex
            ? Math.abs(h.gradientColors[0].colorIndex)
            : undefined;
        const hColorIdx = colorIndex ?? gradCi;
        const hRgb = rgb ?? gradRgb;

        for (const path of h.boundaryPaths) {
          let loopPts: DxfVec3[] = [];
          const polyPath = path as DwgPolylineBoundaryPath;
          const edgePath = path as DwgEdgeBoundaryPath<
            DwgLineEdge | DwgArcEdge | DwgEllipseEdge | DwgSplineEdge
          >;

          if (Array.isArray(polyPath.vertices) && polyPath.vertices.length >= 2) {
            const bVerts: BulgeVertex[] = polyPath.vertices.map((v) => ({
              x: typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : 0,
              y: typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : 0,
              z: 0,
              bulge: typeof v.bulge === 'number' && Number.isFinite(v.bulge) ? v.bulge : 0,
            }));
            loopPts = expandBulgeVertices(bVerts, Boolean(polyPath.isClosed)).map(mapPt);
          } else if (Array.isArray(edgePath.edges) && edgePath.edges.length > 0) {
            const rawEdgePts: DxfVec3[] = [];
            for (const edge of edgePath.edges) {
              if (edge.type === 1) {
                const le = edge as DwgLineEdge;
                if (le.start) rawEdgePts.push(mapPt(toVec3(le.start)));
                if (le.end) rawEdgePts.push(mapPt(toVec3(le.end)));
              } else if (edge.type === 2) {
                const ae = edge as DwgArcEdge;
                if (!ae.center || !(ae.radius > 1e-5)) continue;
                const sAng = ae.startAngle ?? 0;
                let eAng = ae.endAngle ?? Math.PI * 2;
                const ccw = ae.isCCW !== false;
                if (ccw) {
                  while (eAng <= sAng) eAng += Math.PI * 2;
                } else {
                  while (eAng >= sAng) eAng -= Math.PI * 2;
                }
                const steps = Math.max(6, Math.min(24, Math.round((Math.abs(eAng - sAng) / Math.PI) * 12)));
                for (let k = 0; k <= steps; k++) {
                  const ang = sAng + ((eAng - sAng) * k) / steps;
                  rawEdgePts.push(
                    mapPt({
                      x: ae.center.x + Math.cos(ang) * ae.radius,
                      y: ae.center.y + Math.sin(ang) * ae.radius,
                      z: 0,
                    })
                  );
                }
              } else if (edge.type === 4) {
                const se = edge as DwgSplineEdge;
                const src = se.fitDatum?.length ? se.fitDatum : se.controlPoints ?? [];
                for (const p of src) rawEdgePts.push(mapPt(toVec3(p)));
              }
            }
            loopPts = rawEdgePts;
          }

          if (loopPts.length >= 3) {
            layerSet.add(layer);
            hatches.push({
              points: loopPts,
              layer,
              colorIndex: hColorIdx,
              rgb: hRgb,
              solidFill: h.solidFill === 1 || h.gradientFlag === 1,
              patternName: h.patternName,
            });
          }
        }
        return;
      }

      case 'TEXT': {
        const t = ent as DwgTextEntity;
        const cleaned = cleanDwgText(t.text ?? '');
        if (!cleaned) return;
        const pos2d = t.startPoint ?? t.endPoint;
        if (!pos2d) return;
        layerSet.add(layer);
        texts.push({
          text: cleaned,
          position: mapPt(toVec3(pos2d, t.elevation ?? 0)),
          height: typeof t.textHeight === 'number' && t.textHeight > 0 ? t.textHeight : 0.25,
          layer,
        });
        return;
      }

      case 'MTEXT': {
        const mt = ent as DwgMTextEntity;
        const cleaned = cleanDwgText(mt.text ?? '');
        if (!cleaned || !mt.insertionPoint) return;
        layerSet.add(layer);
        texts.push({
          text: cleaned,
          position: mapPt(toVec3(mt.insertionPoint)),
          height: typeof mt.textHeight === 'number' && mt.textHeight > 0 ? mt.textHeight : 0.25,
          layer,
        });
        return;
      }

      case 'INSERT': {
        const ins = ent as DwgInsertEntity;
        // Extract any ATTRIB texts attached directly to the INSERT
        const attribParts: string[] = [];
        if (Array.isArray(ins.attribs)) {
          for (const attr of ins.attribs) {
            const tb = attr?.text;
            const rawText = typeof tb === 'string' ? tb : tb?.text ?? '';
            const cleaned = cleanDwgText(rawText);
            if (!cleaned) continue;
            attribParts.push(cleaned);
            const pos2d = (typeof tb === 'object' && tb ? tb.startPoint ?? tb.endPoint : undefined) ?? ins.insertionPoint;
            if (!pos2d) continue;
            const attrLayer =
              typeof attr.layer === 'string' && attr.layer.trim() && attr.layer !== '0'
                ? attr.layer.trim()
                : layer;
            layerSet.add(attrLayer);
            const elev = typeof tb === 'object' && tb ? tb.elevation ?? 0 : 0;
            const txtH =
              typeof tb === 'object' && tb && typeof tb.textHeight === 'number' && tb.textHeight > 0
                ? tb.textHeight
                : 0.25;
            texts.push({
              text: cleaned,
              position: mapPt(toVec3(pos2d, elev)),
              height: txtH,
              layer: attrLayer,
            });
          }
        }

        if (!ins.name) return;
        const insPos = toVec3(ins.insertionPoint);
        const scale: DxfVec3 = {
          x: typeof ins.xScale === 'number' && Number.isFinite(ins.xScale) && ins.xScale !== 0 ? ins.xScale : 1,
          y: typeof ins.yScale === 'number' && Number.isFinite(ins.yScale) && ins.yScale !== 0 ? ins.yScale : 1,
          z: typeof ins.zScale === 'number' && Number.isFinite(ins.zScale) && ins.zScale !== 0 ? ins.zScale : 1,
        };
        const rotRad = typeof ins.rotation === 'number' && Number.isFinite(ins.rotation) ? ins.rotation : 0;
        const worldRotRad = parentRotRad + rotRad;

        const cols = Math.max(1, Math.min(20, ins.columnCount || 1));
        const rows = Math.max(1, Math.min(20, ins.rowCount || 1));
        const colSpacing = typeof ins.columnSpacing === 'number' ? ins.columnSpacing : 0;
        const rowSpacing = typeof ins.rowSpacing === 'number' ? ins.rowSpacing : 0;
        const cosR = Math.cos(rotRad);
        const sinR = Math.sin(rotRad);

        const block = blockMap.get(ins.name.toUpperCase());
        const base = block ? toVec3(block.basePoint) : { x: 0, y: 0, z: 0 };

        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            const dxLocal = c * colSpacing;
            const dyLocal = r * rowSpacing;
            const cellPos: DxfVec3 = {
              x: insPos.x + dxLocal * cosR - dyLocal * sinR,
              y: insPos.y + dxLocal * sinR + dyLocal * cosR,
              z: insPos.z,
            };
            const worldCellPos = mapPt(cellPos);
            layerSet.add(layer);
            inserts.push({
              blockName: ins.name,
              position: worldCellPos,
              rotationRad: worldRotRad,
              scaleX: scale.x,
              scaleY: scale.y,
              layer,
              colorIndex,
              rgb,
              attribText: attribParts.length > 0 ? attribParts.join(' ') : undefined,
            });
            if (block && Array.isArray(block.entities) && block.entities.length > 0) {
              const localXform = (v: DxfVec3) => {
                const transformed = transformPoint(v, base, cellPos, scale, rotRad);
                return xform ? xform(transformed) : transformed;
              };
              for (const child of block.entities) {
                emitEntity(child, localXform, layer, depth + 1, colorIndex, rgb, worldRotRad);
              }
            }
          }
        }
        return;
      }

      default:
        return;
    }
  };

  const entities = Array.isArray(db.entities) ? db.entities : [];
  for (const ent of entities) {
    emitEntity(ent);
  }

  // Detect 3D geometry (any meaningful Z variation or 3DFACE entities)
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const seg of segments) {
    if (seg.start.z < minZ) minZ = seg.start.z;
    if (seg.start.z > maxZ) maxZ = seg.start.z;
    if (seg.end.z < minZ) minZ = seg.end.z;
    if (seg.end.z > maxZ) maxZ = seg.end.z;
  }
  for (const face of faces3D) {
    for (const v of face.vertices) {
      if (v.z < minZ) minZ = v.z;
      if (v.z > maxZ) maxZ = v.z;
    }
  }
  const has3DGeometry = faces3D.length > 0 || (Number.isFinite(minZ) && maxZ - minZ > 1e-2);

  return {
    insUnits,
    segments,
    polygons,
    faces3D,
    arcs,
    texts,
    hatches,
    inserts,
    layers: Array.from(layerSet).sort((a, b) => a.localeCompare(b)),
    has3DGeometry,
  };
}

async function loadLibreDwg(): Promise<LibreDwgEx> {
  if (!libreDwgPromise) {
    libreDwgPromise = (async () => {
      const { LibreDwg } = await import('@mlightcad/libredwg-web');
      const isBrowser = typeof window !== 'undefined';
      const metaEnv = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
      const baseUrl =
        isBrowser && typeof metaEnv?.BASE_URL === 'string'
          ? metaEnv.BASE_URL.replace(/\/$/, '')
          : '';
      const wasmDir = isBrowser ? `${baseUrl}/wasm` : './node_modules/@mlightcad/libredwg-web/wasm';
      return LibreDwg.create(wasmDir);
    })().catch((err) => {
      libreDwgPromise = null;
      throw err;
    });
  }
  return libreDwgPromise;
}

/**
 * Decodes an AutoCAD binary `.DWG` ArrayBuffer directly in the browser via
 * LibreDWG WebAssembly (lazy-loaded on first use) into Kubo's `ParsedDxfDocument`.
 */
export async function parseDwgBuffer(buffer: ArrayBuffer): Promise<ParsedDxfDocument> {
  if (!buffer || buffer.byteLength < 6) {
    throw new Error('File AutoCAD .DWG rỗng hoặc bị hỏng.');
  }

  const { Dwg_File_Type } = await import('@mlightcad/libredwg-web');
  const libredwg = await loadLibreDwg();

  const dwgPtr = libredwg.dwg_read_data(buffer, Dwg_File_Type.DWG);
  if (!dwgPtr) {
    throw new Error(
      'Không thể giải mã tệp AutoCAD .DWG này (có thể file bị lỗi, mã hóa, hoặc phiên bản quá mới). Bạn có thể thử lưu sang AutoCAD 2018 .DWG hoặc .DXF.'
    );
  }

  try {
    const db = libredwg.convert(dwgPtr);
    if (!db) {
      throw new Error('Không đọc được dữ liệu hình học từ tệp .DWG.');
    }
    return convertDwgDatabaseToParsedDxf(db);
  } finally {
    try {
      libredwg.dwg_free(dwgPtr);
    } catch {
      // Ignore double-free or cleanup issues
    }
  }
}

/**
 * Unified CAD file parser for Kubo: accepts both `.DWG` (binary AutoCAD via WASM)
 * and `.DXF` (ASCII AutoCAD) and returns a single normalized `ParsedDxfDocument`.
 */
export async function parseCadFileToDxfDoc(file: File): Promise<ParsedDxfDocument> {
  if (isDwgFileName(file.name)) {
    const buffer = await file.arrayBuffer();
    return parseDwgBuffer(buffer);
  }
  const buffer = await file.arrayBuffer();
  if (isDwgBinaryBuffer(buffer)) {
    return parseDwgBuffer(buffer);
  }
  const text = new TextDecoder().decode(buffer);
  return parseDxfText(text);
}
