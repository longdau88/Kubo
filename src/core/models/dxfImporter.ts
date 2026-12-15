import * as THREE from 'three';
import type {
  OpeningElement,
  Point2D,
  RoomSpace,
  StructureElement,
  WallElement,
  WallPhase,
} from '../schema/kuboSchema';
import {
  detectClosedRooms,
  distance2D,
  polygonSignedArea,
  projectPointOntoWall,
  roundToMm,
  wallAngle,
  wallLength,
} from '../geometry/geometryEngine';

export interface DxfVec3 {
  x: number;
  y: number;
  z: number;
}

export interface DxfSegment {
  start: DxfVec3;
  end: DxfVec3;
  layer: string;
  fromClosedPoly?: boolean;
  isArc?: boolean;
}

export interface DxfArc {
  center: DxfVec3;
  startPoint: DxfVec3;
  endPoint: DxfVec3;
  radius: number;
  spanDeg: number;
  layer: string;
}

export interface DxfPolygon {
  points: DxfVec3[];
  closed: boolean;
  layer: string;
}

export interface DxfFace3D {
  vertices: DxfVec3[];
  layer: string;
}

interface LwPolyVertex {
  x: number;
  y: number;
  z: number;
  bulge: number;
}

interface RawDxfEntity {
  type: string;
  layer: string;
  start?: DxfVec3;
  end?: DxfVec3;
  lwVerts?: LwPolyVertex[];
  points?: DxfVec3[];
  closed?: boolean;
  center?: DxfVec3;
  majorAxis?: DxfVec3;
  axisRatio?: number;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  startParam?: number;
  endParam?: number;
  faceVerts?: DxfVec3[];
  blockName?: string;
  insertPos?: DxfVec3;
  scale?: DxfVec3;
  rotationDeg?: number;
}

interface DxfBlockDef {
  name: string;
  basePoint: DxfVec3;
  entities: RawDxfEntity[];
}

export interface ParsedDxfDocument {
  insUnits: 'm' | 'cm' | 'mm' | null;
  segments: DxfSegment[];
  polygons: DxfPolygon[];
  faces3D: DxfFace3D[];
  arcs: DxfArc[];
  layers: string[];
  has3DGeometry: boolean;
}

export type DxfItemOrientation = 'plan' | 'elevation';

function mapInsUnitsCode(code: number): 'm' | 'cm' | 'mm' | null {
  if (code === 4) return 'mm';
  if (code === 5) return 'cm';
  if (code === 6) return 'm';
  return null;
}

/**
 * Filters out common AutoCAD annotation/dimension layers when importing an item drawing,
 * falling back to all layers if none remain.
 */
export function selectDefaultItemLayers(layers: string[]): string[] {
  const geom = layers.filter(
    (l) => !/^(defpoints|dim|dims|dimension|text|mtext|note|notes|grid|axis|truc|khung_ten|title|border|kubo_dim|kubo_rooms|kubo_pins)/i.test(l.trim())
  );
  return geom.length > 0 ? geom : layers;
}

/**
 * Filters out dimension/text/grid/furniture layers when importing an architectural CAD floorplan,
 * keeping walls, doors, windows, and columns/shafts. Falls back to all layers if none remain.
 */
export function selectDefaultFloorplanLayers(layers: string[]): string[] {
  const arch = layers.filter(
    (l) =>
      !/^(defpoints|dim|dims|dimension|text|mtext|note|notes|grid|axis|truc|khung_ten|title|border|hatch|kubo_dim|kubo_rooms|kubo_pins|kubo_furniture|furniture|noi_that|tree|cay|sanitary|equip)/i.test(
        l.trim()
      )
  );
  return arch.length > 0 ? arch : layers;
}

/**
 * Heuristic to detect whether a DXF document is likely an architectural floorplan
 * (spanning > 3.5m or containing wall/room/door/column layers) vs a single furniture item.
 */
export function isLikelyFloorplanDxf(doc: ParsedDxfDocument): boolean {
  const hasArchLayer = doc.layers.some((l) =>
    /(wall|tuong|kubo_wall|door|cua|window|room|phong|column|cot|a-wall|a-door)/i.test(l)
  );
  if (hasArchLayer) return true;
  if (doc.segments.length < 4) return false;

  const unit = detectDxfUnit(doc, 'auto');
  const s = unitScale(unit);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const seg of doc.segments) {
    minX = Math.min(minX, seg.start.x * s, seg.end.x * s);
    maxX = Math.max(maxX, seg.start.x * s, seg.end.x * s);
    minY = Math.min(minY, seg.start.y * s, seg.end.y * s);
    maxY = Math.max(maxY, seg.start.y * s, seg.end.y * s);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  return Number.isFinite(span) && span >= 3.5;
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

/**
 * Expands LWPOLYLINE vertices with AutoCAD bulge (code 42) into smooth arc points.
 */
function expandBulgePolyline(verts: LwPolyVertex[], closed: boolean): DxfVec3[] {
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
        const theta = 4 * Math.atan(a.bulge); // signed included angle
        const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const h = Math.sqrt(Math.max(0, radius * radius - (chord / 2) * (chord / 2)));
        const sign = a.bulge > 0 ? 1 : -1;
        const perpX = (-dy / chord) * sign * (Math.abs(theta) > Math.PI ? -1 : 1);
        const perpY = (dx / chord) * sign * (Math.abs(theta) > Math.PI ? -1 : 1);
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

  if (!closed) {
    const last = verts[verts.length - 1];
    result.push({ x: last.x, y: last.y, z: last.z });
  }
  return result;
}

/**
 * Pure-TypeScript AutoCAD ASCII DXF parser supporting HEADER ($INSUNITS),
 * BLOCKS / INSERT references, LINE, LWPOLYLINE (with bulge arcs), POLYLINE/VERTEX,
 * CIRCLE, ARC, ELLIPSE, SPLINE, SOLID/TRACE, and 3DFACE.
 */
export function parseDxfText(dxfText: string): ParsedDxfDocument {
  // Strip UTF-8 BOM if present so first group code ("0") is not parsed as NaN
  const cleanedText = dxfText.replace(/^\uFEFF/, '');
  const rawLines = cleanedText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: Array<{ code: number; value: string }> = [];

  // Advance past any leading blank lines before the first numeric group code
  let startLine = 0;
  while (startLine < rawLines.length && rawLines[startLine].trim() === '') {
    startLine++;
  }

  for (let i = startLine; i + 1 < rawLines.length; ) {
    const codeStr = rawLines[i].trim();
    if (!/^-?\d+$/.test(codeStr)) {
      // Skip unexpected non-code stray line without shifting all subsequent pairs
      i += 1;
      continue;
    }
    const code = parseInt(codeStr, 10);
    pairs.push({ code, value: rawLines[i + 1].trim() });
    i += 2;
  }

  let insUnits: 'm' | 'cm' | 'mm' | null = null;
  const blocks = new Map<string, DxfBlockDef>();
  const modelEntities: RawDxfEntity[] = [];

  let section = '';
  let idx = 0;

  const parseEntityAt = (startIdx: number): { entity: RawDxfEntity; nextIdx: number } => {
    const type = pairs[startIdx].value.toUpperCase();
    let i = startIdx + 1;
    let layer = '0';

    if (type === 'LINE') {
      const s: DxfVec3 = { x: 0, y: 0, z: 0 };
      const e: DxfVec3 = { x: 0, y: 0, z: 0 };
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 10) s.x = num || 0;
        else if (code === 20) s.y = num || 0;
        else if (code === 30) s.z = num || 0;
        else if (code === 11) e.x = num || 0;
        else if (code === 21) e.y = num || 0;
        else if (code === 31) e.z = num || 0;
        i++;
      }
      return { entity: { type, layer, start: s, end: e }, nextIdx: i };
    }

    if (type === 'LWPOLYLINE') {
      const lwVerts: LwPolyVertex[] = [];
      let closed = false;
      let elev = 0;
      let current: LwPolyVertex | null = null;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 70) closed = (parseInt(value, 10) & 1) === 1;
        else if (code === 38) elev = num || 0;
        else if (code === 10) {
          if (current) lwVerts.push(current);
          current = { x: num || 0, y: 0, z: elev, bulge: 0 };
        } else if (code === 20 && current) {
          current.y = num || 0;
        } else if (code === 42 && current) {
          current.bulge = num || 0;
        }
        i++;
      }
      if (current) lwVerts.push(current);
      if (elev !== 0) {
        lwVerts.forEach((v) => (v.z = elev));
      }
      return { entity: { type, layer, lwVerts, closed }, nextIdx: i };
    }

    if (type === 'POLYLINE') {
      const lwVerts: LwPolyVertex[] = [];
      let closed = false;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        if (code === 8) layer = value || '0';
        else if (code === 70) closed = (parseInt(value, 10) & 1) === 1;
        i++;
      }
      while (i < pairs.length) {
        if (pairs[i].code === 0) {
          const sub = pairs[i].value.toUpperCase();
          if (sub === 'SEQEND') {
            i++;
            while (i < pairs.length && pairs[i].code !== 0) i++;
            break;
          }
          if (sub === 'VERTEX') {
            i++;
            const v: LwPolyVertex = { x: 0, y: 0, z: 0, bulge: 0 };
            while (i < pairs.length && pairs[i].code !== 0) {
              const { code, value } = pairs[i];
              const num = parseFloat(value);
              if (code === 10) v.x = num || 0;
              else if (code === 20) v.y = num || 0;
              else if (code === 30) v.z = num || 0;
              else if (code === 42) v.bulge = num || 0;
              i++;
            }
            lwVerts.push(v);
            continue;
          }
          break;
        }
        i++;
      }
      return { entity: { type, layer, lwVerts, closed }, nextIdx: i };
    }

    if (type === 'CIRCLE' || type === 'ARC') {
      const c: DxfVec3 = { x: 0, y: 0, z: 0 };
      let radius = 0;
      let startAngle = 0;
      let endAngle = 360;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 10) c.x = num || 0;
        else if (code === 20) c.y = num || 0;
        else if (code === 30) c.z = num || 0;
        else if (code === 40) radius = num || 0;
        else if (code === 50) startAngle = num || 0;
        else if (code === 51) endAngle = num || 0;
        i++;
      }
      return { entity: { type, layer, center: c, radius, startAngle, endAngle }, nextIdx: i };
    }

    if (type === 'ELLIPSE') {
      const center: DxfVec3 = { x: 0, y: 0, z: 0 };
      const majorAxis: DxfVec3 = { x: 1, y: 0, z: 0 };
      let axisRatio = 1;
      let startParam = 0;
      let endParam = Math.PI * 2;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 10) center.x = num || 0;
        else if (code === 20) center.y = num || 0;
        else if (code === 30) center.z = num || 0;
        else if (code === 11) majorAxis.x = num || 0;
        else if (code === 21) majorAxis.y = num || 0;
        else if (code === 31) majorAxis.z = num || 0;
        else if (code === 40) axisRatio = num || 1;
        else if (code === 41) startParam = num || 0;
        else if (code === 42) endParam = num || Math.PI * 2;
        i++;
      }
      return {
        entity: { type, layer, center, majorAxis, axisRatio, startParam, endParam },
        nextIdx: i,
      };
    }

    if (type === 'SPLINE') {
      const ctrlPts: DxfVec3[] = [];
      const fitPts: DxfVec3[] = [];
      let closed = false;
      let curCtrl: DxfVec3 | null = null;
      let curFit: DxfVec3 | null = null;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 70) closed = (parseInt(value, 10) & 1) === 1;
        else if (code === 10) {
          if (curCtrl) ctrlPts.push(curCtrl);
          curCtrl = { x: num || 0, y: 0, z: 0 };
        } else if (code === 20 && curCtrl) curCtrl.y = num || 0;
        else if (code === 30 && curCtrl) curCtrl.z = num || 0;
        else if (code === 11) {
          if (curFit) fitPts.push(curFit);
          curFit = { x: num || 0, y: 0, z: 0 };
        } else if (code === 21 && curFit) curFit.y = num || 0;
        else if (code === 31 && curFit) curFit.z = num || 0;
        i++;
      }
      if (curCtrl) ctrlPts.push(curCtrl);
      if (curFit) fitPts.push(curFit);
      const pts = fitPts.length >= 2 ? fitPts : ctrlPts;
      return { entity: { type, layer, points: pts, closed }, nextIdx: i };
    }

    if (type === '3DFACE' || type === 'SOLID' || type === 'TRACE') {
      const v0: DxfVec3 = { x: 0, y: 0, z: 0 };
      const v1: DxfVec3 = { x: 0, y: 0, z: 0 };
      const v2: DxfVec3 = { x: 0, y: 0, z: 0 };
      const v3: DxfVec3 = { x: 0, y: 0, z: 0 };
      let hasV3 = false;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 10) v0.x = num || 0;
        else if (code === 20) v0.y = num || 0;
        else if (code === 30) v0.z = num || 0;
        else if (code === 11) v1.x = num || 0;
        else if (code === 21) v1.y = num || 0;
        else if (code === 31) v1.z = num || 0;
        else if (code === 12) v2.x = num || 0;
        else if (code === 22) v2.y = num || 0;
        else if (code === 32) v2.z = num || 0;
        else if (code === 13) {
          v3.x = num || 0;
          hasV3 = true;
        } else if (code === 23) {
          v3.y = num || 0;
          hasV3 = true;
        } else if (code === 33) {
          v3.z = num || 0;
          hasV3 = true;
        }
        i++;
      }
      // Note: AutoCAD SOLID/TRACE orders vertices as bowtie (v0, v1, v3, v2)
      const verts =
        type === 'SOLID' || type === 'TRACE'
          ? hasV3
            ? [v0, v1, v3, v2]
            : [v0, v1, v2]
          : hasV3
            ? [v0, v1, v2, v3]
            : [v0, v1, v2];
      return { entity: { type, layer, faceVerts: verts }, nextIdx: i };
    }

    if (type === 'INSERT') {
      let blockName = '';
      const insertPos: DxfVec3 = { x: 0, y: 0, z: 0 };
      const scale: DxfVec3 = { x: 1, y: 1, z: 1 };
      let rotationDeg = 0;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 2) blockName = value;
        else if (code === 10) insertPos.x = num || 0;
        else if (code === 20) insertPos.y = num || 0;
        else if (code === 30) insertPos.z = num || 0;
        else if (code === 41) scale.x = num || 1;
        else if (code === 42) scale.y = num || 1;
        else if (code === 43) scale.z = num || 1;
        else if (code === 50) rotationDeg = num || 0;
        i++;
      }
      return {
        entity: { type, layer, blockName, insertPos, scale, rotationDeg },
        nextIdx: i,
      };
    }

    while (i < pairs.length && pairs[i].code !== 0) i++;
    return { entity: { type, layer }, nextIdx: i };
  };

  while (idx < pairs.length) {
    const p = pairs[idx];
    if (p.code === 0 && p.value.toUpperCase() === 'SECTION') {
      if (idx + 1 < pairs.length && pairs[idx + 1].code === 2) {
        section = pairs[idx + 1].value.toUpperCase();
        idx += 2;
        continue;
      }
    }
    if (p.code === 0 && p.value.toUpperCase() === 'ENDSEC') {
      section = '';
      idx++;
      continue;
    }

    if (section === 'HEADER') {
      if (p.code === 9 && p.value === '$INSUNITS') {
        if (idx + 1 < pairs.length && pairs[idx + 1].code === 70) {
          insUnits = mapInsUnitsCode(parseInt(pairs[idx + 1].value, 10));
          idx += 2;
          continue;
        }
      }
      idx++;
      continue;
    }

    if (section === 'BLOCKS') {
      if (p.code === 0 && p.value.toUpperCase() === 'BLOCK') {
        idx++;
        let bName = '';
        const basePoint: DxfVec3 = { x: 0, y: 0, z: 0 };
        while (idx < pairs.length && pairs[idx].code !== 0) {
          const { code, value } = pairs[idx];
          const num = parseFloat(value);
          if (code === 2) bName = value;
          else if (code === 10) basePoint.x = num || 0;
          else if (code === 20) basePoint.y = num || 0;
          else if (code === 30) basePoint.z = num || 0;
          idx++;
        }
        const blockEntities: RawDxfEntity[] = [];
        while (idx < pairs.length) {
          if (pairs[idx].code === 0 && pairs[idx].value.toUpperCase() === 'ENDBLK') {
            idx++;
            while (idx < pairs.length && pairs[idx].code !== 0) idx++;
            break;
          }
          if (pairs[idx].code === 0) {
            const { entity, nextIdx } = parseEntityAt(idx);
            blockEntities.push(entity);
            idx = nextIdx;
          } else {
            idx++;
          }
        }
        if (bName) {
          blocks.set(bName, { name: bName, basePoint, entities: blockEntities });
        }
        continue;
      }
      idx++;
      continue;
    }

    if (section === 'ENTITIES') {
      if (p.code === 0) {
        const { entity, nextIdx } = parseEntityAt(idx);
        modelEntities.push(entity);
        idx = nextIdx;
        continue;
      }
      idx++;
      continue;
    }

    idx++;
  }

  // Flatten entities + expand INSERT block references recursively
  const segments: DxfSegment[] = [];
  const polygons: DxfPolygon[] = [];
  const faces3D: DxfFace3D[] = [];
  const arcs: DxfArc[] = [];
  const layerSet = new Set<string>();

  const emitEntity = (
    ent: RawDxfEntity,
    xform?: (v: DxfVec3) => DxfVec3,
    overrideLayer?: string,
    depth = 0
  ) => {
    if (depth > 5) return;
    const layer = ent.layer === '0' && overrideLayer ? overrideLayer : ent.layer;
    const mapPt = (v: DxfVec3) => (xform ? xform(v) : v);

    if (ent.type === 'LINE' && ent.start && ent.end) {
      const a = mapPt(ent.start);
      const b = mapPt(ent.end);
      if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 1e-5) {
        layerSet.add(layer);
        segments.push({ start: a, end: b, layer });
      }
      return;
    }

    if ((ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') && ent.lwVerts && ent.lwVerts.length >= 2) {
      const expanded = expandBulgePolyline(ent.lwVerts, Boolean(ent.closed));
      const mapped = expanded.map(mapPt);
      layerSet.add(layer);
      const isClosed =
        Boolean(ent.closed) ||
        (mapped.length >= 3 &&
          Math.hypot(
            mapped[0].x - mapped[mapped.length - 1].x,
            mapped[0].y - mapped[mapped.length - 1].y
          ) < 1e-3);
      polygons.push({ points: mapped, closed: isClosed, layer });
      for (let i = 0; i < mapped.length - 1; i++) {
        segments.push({ start: mapped[i], end: mapped[i + 1], layer, fromClosedPoly: isClosed });
      }
      if (isClosed && mapped.length >= 3) {
        segments.push({ start: mapped[mapped.length - 1], end: mapped[0], layer, fromClosedPoly: true });
      }
      return;
    }

    if (ent.type === 'CIRCLE' && ent.center && ent.radius && ent.radius > 1e-5) {
      const segCount = 32;
      const pts: DxfVec3[] = [];
      for (let k = 0; k < segCount; k++) {
        const ang = (k / segCount) * Math.PI * 2;
        pts.push(
          mapPt({
            x: ent.center.x + Math.cos(ang) * ent.radius,
            y: ent.center.y + Math.sin(ang) * ent.radius,
            z: ent.center.z,
          })
        );
      }
      layerSet.add(layer);
      polygons.push({ points: pts, closed: true, layer });
      return;
    }

    if (ent.type === 'ARC' && ent.center && ent.radius && ent.radius > 1e-5) {
      let sDeg = ent.startAngle ?? 0;
      let eDeg = ent.endAngle ?? 360;
      while (eDeg <= sDeg) eDeg += 360;
      const spanDeg = eDeg - sDeg;
      const steps = Math.max(6, Math.round((spanDeg / 360) * 32));
      const pts: DxfVec3[] = [];
      for (let k = 0; k <= steps; k++) {
        const ang = ((sDeg + (spanDeg * k) / steps) * Math.PI) / 180;
        pts.push(
          mapPt({
            x: ent.center.x + Math.cos(ang) * ent.radius,
            y: ent.center.y + Math.sin(ang) * ent.radius,
            z: ent.center.z,
          })
        );
      }
      layerSet.add(layer);
      for (let i = 0; i < pts.length - 1; i++) {
        segments.push({ start: pts[i], end: pts[i + 1], layer, isArc: true });
      }
      if (pts.length >= 2) {
        const mappedCenter = mapPt(ent.center);
        const mappedEdge = pts[0];
        const scaledRadius = Math.hypot(mappedEdge.x - mappedCenter.x, mappedEdge.y - mappedCenter.y);
        arcs.push({
          center: mappedCenter,
          startPoint: pts[0],
          endPoint: pts[pts.length - 1],
          radius: scaledRadius,
          spanDeg,
          layer,
        });
      }
      return;
    }

    if (ent.type === 'ELLIPSE' && ent.center && ent.majorAxis) {
      const majLen = Math.hypot(ent.majorAxis.x, ent.majorAxis.y);
      if (majLen < 1e-5) return;
      const ratio = Math.max(0.05, Math.min(1, ent.axisRatio ?? 1));
      const minLen = majLen * ratio;
      const rot = Math.atan2(ent.majorAxis.y, ent.majorAxis.x);
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const startP = ent.startParam ?? 0;
      let endP = ent.endParam ?? Math.PI * 2;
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
            x: ent.center.x + lx * cosR - ly * sinR,
            y: ent.center.y + lx * sinR + ly * cosR,
            z: ent.center.z,
          })
        );
      }
      layerSet.add(layer);
      if (fullLoop) {
        polygons.push({ points: pts, closed: true, layer });
      } else {
        for (let i = 0; i < pts.length - 1; i++) {
          segments.push({ start: pts[i], end: pts[i + 1], layer });
        }
      }
      return;
    }

    if (ent.type === 'SPLINE' && ent.points && ent.points.length >= 2) {
      const rawPts = ent.points.map(mapPt);
      const curveVecs = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      const isClosed =
        Boolean(ent.closed) ||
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
      } else {
        for (let i = 0; i < sampled.length - 1; i++) {
          segments.push({ start: sampled[i], end: sampled[i + 1], layer });
        }
      }
      return;
    }

    if ((ent.type === 'SOLID' || ent.type === 'TRACE') && ent.faceVerts && ent.faceVerts.length >= 3) {
      layerSet.add(layer);
      polygons.push({ points: ent.faceVerts.map(mapPt), closed: true, layer });
      return;
    }

    if (ent.type === '3DFACE' && ent.faceVerts && ent.faceVerts.length >= 3) {
      layerSet.add(layer);
      faces3D.push({ vertices: ent.faceVerts.map(mapPt), layer });
      return;
    }

    if (ent.type === 'INSERT' && ent.blockName && ent.insertPos && ent.scale) {
      const block = blocks.get(ent.blockName);
      if (!block) return;
      const rotRad = ((ent.rotationDeg ?? 0) * Math.PI) / 180;
      const nextXform = (v: DxfVec3) =>
        mapPt(transformPoint(v, block.basePoint, ent.insertPos!, ent.scale!, rotRad));
      for (const child of block.entities) {
        emitEntity(child, nextXform, layer, depth + 1);
      }
    }
  };

  for (const ent of modelEntities) {
    emitEntity(ent);
  }

  let minZ = Infinity;
  let maxZ = -Infinity;
  const trackZ = (z: number) => {
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  segments.forEach((s) => {
    trackZ(s.start.z);
    trackZ(s.end.z);
  });
  faces3D.forEach((f) => f.vertices.forEach((v) => trackZ(v.z)));

  const has3DGeometry = faces3D.length > 0 || (Number.isFinite(minZ) && maxZ - minZ > 1e-2);

  return {
    insUnits,
    segments,
    polygons,
    faces3D,
    arcs,
    layers: Array.from(layerSet).sort(),
    has3DGeometry,
  };
}

function detectDxfUnit(
  doc: ParsedDxfDocument,
  unitOverride: 'auto' | 'm' | 'cm' | 'mm'
): 'm' | 'cm' | 'mm' {
  if (unitOverride !== 'auto') return unitOverride;
  if (doc.insUnits) return doc.insUnits;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const visit = (v: DxfVec3) => {
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  };
  doc.segments.forEach((s) => {
    visit(s.start);
    visit(s.end);
  });
  doc.polygons.forEach((p) => p.points.forEach(visit));
  doc.faces3D.forEach((f) => f.vertices.forEach(visit));

  const span = Math.max(maxX - minX, maxY - minY);
  if (!Number.isFinite(span)) return 'm';
  if (span > 120) return 'mm';
  if (span > 25) return 'cm';
  return 'm';
}

function unitScale(u: 'm' | 'cm' | 'mm'): number {
  return u === 'mm' ? 0.001 : u === 'cm' ? 0.01 : 1;
}

/**
 * Extracts minimal closed 2D planar loops formed by separate DXF LINE segments
 * (so an AutoCAD cabinet/table drawn with 4 individual LINEs extrudes as a SOLID 3D block!).
 */
function extractClosedLoopsFromSegments(
  segs: Array<{ a: Point2D; b: Point2D }>,
  mergeTol: number
): Point2D[][] {
  if (segs.length < 3) return [];

  const verts: Point2D[] = [];
  const findOrAdd = (p: Point2D): number => {
    for (let i = 0; i < verts.length; i++) {
      if (distance2D(verts[i], p) <= mergeTol) return i;
    }
    verts.push({ x: p.x, y: p.y });
    return verts.length - 1;
  };

  const adj = new Map<number, number[]>();
  const edgeSet = new Set<string>();
  const addNeighbor = (u: number, v: number) => {
    const arr = adj.get(u) ?? [];
    if (!arr.includes(v)) arr.push(v);
    adj.set(u, arr);
  };

  for (const s of segs) {
    const u = findOrAdd(s.a);
    const v = findOrAdd(s.b);
    if (u === v) continue;
    const key = u < v ? `${u}-${v}` : `${v}-${u}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      addNeighbor(u, v);
      addNeighbor(v, u);
    }
  }

  for (const [u, nbrs] of adj.entries()) {
    const p = verts[u];
    nbrs.sort(
      (a, b) =>
        Math.atan2(verts[a].y - p.y, verts[a].x - p.x) -
        Math.atan2(verts[b].y - p.y, verts[b].x - p.x)
    );
  }

  const visited = new Set<string>();
  const loops: Point2D[][] = [];

  for (const [u, nbrs] of adj.entries()) {
    for (const v of nbrs) {
      const startKey = `${u}->${v}`;
      if (visited.has(startKey)) continue;
      const cycle: number[] = [];
      let cu = u;
      let cv = v;
      let guard = 0;
      while (guard < 64) {
        guard++;
        const he = `${cu}->${cv}`;
        if (visited.has(he)) break;
        visited.add(he);
        cycle.push(cu);
        const nextNbrs = adj.get(cv);
        if (!nextNbrs || nextNbrs.length < 2) {
          cycle.length = 0;
          break;
        }
        const inc = nextNbrs.indexOf(cu);
        if (inc === -1) {
          cycle.length = 0;
          break;
        }
        const nextW = nextNbrs[(inc - 1 + nextNbrs.length) % nextNbrs.length];
        cu = cv;
        cv = nextW;
        if (cu === u && cv === v) break;
      }
      if (cycle.length >= 3 && cu === u && cv === v) {
        const poly = cycle.map((id) => verts[id]);
        if (polygonSignedArea(poly) > 0.002) {
          loops.push(poly);
        }
      }
    }
  }

  return loops;
}

/**
 * Converts a parsed AutoCAD DXF item drawing into a centered, floor-aligned 3D THREE.Group.
 * Supports:
 * - 'plan': Top-view CAD drawing (XY -> XZ floor) extruded upward by extrudeHeight
 * - 'elevation': Front-elevation CAD drawing (XY -> upright X-width x Y-height) extruded in depth by extrudeHeight
 * - Automatic solid-loop filling from separate LINE segments + 3DFACE meshes + curves (ARC/ELLIPSE/SPLINE/bulge)
 */
export function buildThreeGroupFromDxf(
  doc: ParsedDxfDocument,
  options: {
    unitOverride?: 'auto' | 'm' | 'cm' | 'mm';
    extrudeHeight?: number;
    defaultColor?: string;
    selectedLayers?: Set<string>;
    orientation?: DxfItemOrientation;
    solidFill?: boolean;
  } = {}
): {
  prototype: THREE.Group;
  naturalSize: { width: number; depth: number; height: number };
  detectedUnit: 'm' | 'cm' | 'mm';
  hasEmbeddedMaterial: boolean;
} {
  const {
    unitOverride = 'auto',
    extrudeHeight = 0.85,
    defaultColor = '#94A3B8',
    selectedLayers,
    orientation = 'plan',
    solidFill = true,
  } = options;

  const detectedUnit = detectDxfUnit(doc, unitOverride);
  const s = unitScale(detectedUnit);

  const allowLayer = (layer: string) =>
    !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(layer);

  const faces = doc.faces3D.filter((f) => allowLayer(f.layer));
  const polys = doc.polygons.filter((p) => allowLayer(p.layer));
  const segs = doc.segments.filter((seg) => allowLayer(seg.layer));

  if (faces.length === 0 && polys.length === 0 && segs.length === 0) {
    throw new Error('Các layer đã chọn không chứa nét vẽ hình học hợp lệ (LINE, POLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE, 3DFACE).');
  }

  const rawGroup = new THREE.Group();
  const solidMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(defaultColor),
    roughness: 0.62,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const detailMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(defaultColor).multiplyScalar(0.82),
    roughness: 0.55,
    metalness: 0.16,
  });

  // 1. Direct 3D faces from 3D AutoCAD models
  if (faces.length > 0) {
    const positions: number[] = [];
    for (const f of faces) {
      const pts = f.vertices.map((v) => new THREE.Vector3(v.x * s, v.z * s, -v.y * s));
      if (pts.length >= 3) {
        positions.push(pts[0].x, pts[0].y, pts[0].z, pts[1].x, pts[1].y, pts[1].z, pts[2].x, pts[2].y, pts[2].z);
      }
      if (pts.length >= 4 && pts[2].distanceTo(pts[3]) > 1e-5) {
        positions.push(pts[0].x, pts[0].y, pts[0].z, pts[2].x, pts[2].y, pts[2].z, pts[3].x, pts[3].y, pts[3].z);
      }
    }
    if (positions.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.computeVertexNormals();
      rawGroup.add(new THREE.Mesh(geo, solidMat));
    }
  }

  const safeDepth = Math.max(0.05, extrudeHeight);

  const addExtruded2DShape = (pts: Point2D[], baseElev = 0) => {
    if (pts.length < 3) return;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, pts[i].y);
    }
    shape.closePath();

    try {
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: safeDepth,
        bevelEnabled: false,
      });
      const mesh = new THREE.Mesh(geo, solidMat);
      if (orientation === 'plan') {
        // Lies flat on XZ floor, extruded vertically up (+Y)
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = baseElev;
      } else {
        // Stands upright on XY front plane, extruded centered in depth (Z)
        mesh.position.z = -safeDepth / 2;
      }
      rawGroup.add(mesh);
    } catch {
      // Ignore degenerate shapes
    }
  };

  // 2. Closed 2D AutoCAD shapes (LWPOLYLINE / POLYLINE / CIRCLE / ELLIPSE / SPLINE / SOLID)
  if (faces.length === 0) {
    for (const poly of polys) {
      if (!poly.closed || poly.points.length < 3) continue;
      addExtruded2DShape(
        poly.points.map((p) => ({ x: p.x * s, y: p.y * s })),
        (poly.points[0].z ?? 0) * s
      );
    }

    // 3. Auto-detect closed solid loops from standalone LINE/open segments (even when CIRCLE/ELLIPSE also exist!)
    const standaloneSegs = segs.filter((seg) => !seg.fromClosedPoly);
    let detectedLineLoopsCount = 0;
    if (solidFill && standaloneSegs.length >= 3) {
      const scaledSegs = standaloneSegs.map((seg) => ({
        a: { x: seg.start.x * s, y: seg.start.y * s },
        b: { x: seg.end.x * s, y: seg.end.y * s },
      }));
      const detectedLoops = extractClosedLoopsFromSegments(scaledSegs, 0.015);
      detectedLineLoopsCount = detectedLoops.length;
      for (const loop of detectedLoops) {
        addExtruded2DShape(loop, 0);
      }
    }

    // 4. Extrude remaining open CAD linework as crisp 3D ribs when not already solid-filled
    if (standaloneSegs.length > 0 && detectedLineLoopsCount === 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const seg of standaloneSegs) {
        minX = Math.min(minX, seg.start.x * s, seg.end.x * s);
        maxX = Math.max(maxX, seg.start.x * s, seg.end.x * s);
        minY = Math.min(minY, seg.start.y * s, seg.end.y * s);
        maxY = Math.max(maxY, seg.start.y * s, seg.end.y * s);
      }
      const span = Math.max(0.2, Math.hypot(maxX - minX, maxY - minY));
      const ribThickness = Math.max(0.02, Math.min(0.1, span * 0.026));

      for (const seg of standaloneSegs) {
        if (orientation === 'plan') {
          const ax = seg.start.x * s;
          const az = -seg.start.y * s;
          const bx = seg.end.x * s;
          const bz = -seg.end.y * s;
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.005) continue;
          const ang = Math.atan2(bz - az, bx - ax);
          const geo = new THREE.BoxGeometry(len + ribThickness * 0.4, safeDepth, ribThickness);
          const mesh = new THREE.Mesh(geo, detailMat);
          mesh.position.set(
            (ax + bx) / 2,
            ((seg.start.z + seg.end.z) / 2) * s + safeDepth / 2,
            (az + bz) / 2
          );
          mesh.rotation.y = -ang;
          rawGroup.add(mesh);
        } else {
          // Upright front elevation rib extruded along Z depth
          const ax = seg.start.x * s;
          const ay = seg.start.y * s;
          const bx = seg.end.x * s;
          const by = seg.end.y * s;
          const len = Math.hypot(bx - ax, by - ay);
          if (len < 0.005) continue;
          const ang = Math.atan2(by - ay, bx - ax);
          const geo = new THREE.BoxGeometry(len + ribThickness * 0.4, ribThickness, safeDepth);
          const mesh = new THREE.Mesh(geo, detailMat);
          mesh.position.set((ax + bx) / 2, (ay + by) / 2, 0);
          mesh.rotation.z = ang;
          rawGroup.add(mesh);
        }
      }
    }
  }

  rawGroup.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(rawGroup);
  if (rawBox.isEmpty()) {
    throw new Error('Không thể tạo khối 3D từ các nét vẽ trong file DXF.');
  }

  const rawCenter = new THREE.Vector3();
  const rawSize = new THREE.Vector3();
  rawBox.getCenter(rawCenter);
  rawBox.getSize(rawSize);

  const prototype = new THREE.Group();
  rawGroup.position.set(
    rawGroup.position.x - rawCenter.x,
    rawGroup.position.y - rawBox.min.y,
    rawGroup.position.z - rawCenter.z
  );
  prototype.add(rawGroup);

  return {
    prototype,
    naturalSize: {
      width: Math.max(0.05, roundToMm(rawSize.x)),
      depth: Math.max(0.05, roundToMm(rawSize.z)),
      height: Math.max(0.05, roundToMm(rawSize.y)),
    },
    detectedUnit,
    hasEmbeddedMaterial: false,
  };
}

export interface DxfFloorplanResult {
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  structures: StructureElement[];
  detectedUnit: 'm' | 'cm' | 'mm';
  stats: {
    rawSegmentCount: number;
    wallCount: number;
    openingCount: number;
    roomCount: number;
    structureCount: number;
  };
}

interface PlanSeg {
  a: Point2D;
  b: Point2D;
  layer: string;
  len: number;
  angle: number;
}

const DOOR_LAYER_RE = /(^|[_-])(kubo_doors?|doors?|cua_di|cuadi|a-door)/i;
const WINDOW_LAYER_RE = /(^|[_-])(kubo_windows?|windows?|cua_so|cuaso|a-glaz|a-wind)/i;
const COLUMN_LAYER_RE = /(^|[_-])(kubo_columns?|columns?|cot|kc_cot|s-cols?)/i;
const SHAFT_LAYER_RE = /(^|[_-])(kubo_shafts?|shafts?|hop_ky_thuat|gen_ky_thuat)/i;
const SKIP_NON_WALL_LAYER_RE = /(^|[_-])(kubo_dim|kubo_rooms|kubo_pins|kubo_furniture|furniture|noi_that|defpoints|dim|dims|dimension|text|mtext|khung_ten|title|border)/i;

/**
 * Extracts architectural 2D/3D walls, openings (doors/windows), structural columns/shafts,
 * and auto-detected rooms directly from an AutoCAD DXF floorplan.
 * Automatically merges AutoCAD parallel double-line walls into clean single parametric walls!
 */
export function extractFloorplanFromDxf(
  doc: ParsedDxfDocument,
  options: {
    unitOverride?: 'auto' | 'm' | 'cm' | 'mm';
    defaultWallThickness?: number;
    wallHeight?: number;
    phase?: WallPhase;
    selectedLayers?: Set<string>;
    mergeDoubleWalls?: boolean;
    extractOpeningsAndStructures?: boolean;
  } = {}
): DxfFloorplanResult {
  const {
    unitOverride = 'auto',
    defaultWallThickness = 0.15,
    wallHeight = 2.8,
    phase = 'existing',
    selectedLayers,
    mergeDoubleWalls = true,
    extractOpeningsAndStructures = true,
  } = options;

  const detectedUnit = detectDxfUnit(doc, unitOverride);
  const s = unitScale(detectedUnit);

  const allowLayer = (layer: string) =>
    !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(layer);

  const rawSegs: PlanSeg[] = [];
  const openingSegs: Array<{ a: Point2D; b: Point2D; type: 'door' | 'window'; len: number }> = [];

  for (const seg of doc.segments) {
    if (!allowLayer(seg.layer)) continue;
    if (seg.isArc) continue;
    if (!selectedLayers && SKIP_NON_WALL_LAYER_RE.test(seg.layer.trim())) continue;

    const a: Point2D = { x: seg.start.x * s, y: -seg.start.y * s };
    const b: Point2D = { x: seg.end.x * s, y: -seg.end.y * s };
    const len = distance2D(a, b);

    if (DOOR_LAYER_RE.test(seg.layer.trim())) {
      if (extractOpeningsAndStructures && len >= 0.45 && len <= 2.6) {
        openingSegs.push({ a, b, type: 'door', len });
      }
      continue;
    }
    if (WINDOW_LAYER_RE.test(seg.layer.trim())) {
      if (extractOpeningsAndStructures && len >= 0.45 && len <= 4.5) {
        openingSegs.push({ a, b, type: 'window', len });
      }
      continue;
    }
    if (COLUMN_LAYER_RE.test(seg.layer.trim()) || SHAFT_LAYER_RE.test(seg.layer.trim())) {
      continue;
    }

    if (len < 0.28 || len > 80) continue;
    let angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (angle < 0) angle += Math.PI;
    if (angle >= Math.PI - 1e-4) angle = 0;
    rawSegs.push({ a, b, layer: seg.layer, len, angle });
  }

  if (rawSegs.length === 0) {
    return {
      walls: [],
      openings: [],
      rooms: [],
      structures: [],
      detectedUnit,
      stats: {
        rawSegmentCount: 0,
        wallCount: 0,
        openingCount: 0,
        roomCount: 0,
        structureCount: 0,
      },
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const seg of rawSegs) {
    minX = Math.min(minX, seg.a.x, seg.b.x);
    maxX = Math.max(maxX, seg.a.x, seg.b.x);
    minY = Math.min(minY, seg.a.y, seg.b.y);
    maxY = Math.max(maxY, seg.a.y, seg.b.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const centered: PlanSeg[] = rawSegs.map((seg) => ({
    ...seg,
    a: { x: seg.a.x - cx, y: seg.a.y - cy },
    b: { x: seg.b.x - cx, y: seg.b.y - cy },
  }));

  const used = new Set<number>();
  const centerlines: Array<{ start: Point2D; end: Point2D; thickness: number; phase: WallPhase }> = [];

  const inferPhaseFromLayer = (layer: string): WallPhase => {
    const up = layer.toUpperCase();
    if (up.includes('DEMOLISH') || up.includes('PHA')) return 'demolish';
    if (up.includes('NEW') || up.includes('MOI')) return 'new';
    return phase;
  };

  if (mergeDoubleWalls) {
    for (let i = 0; i < centered.length; i++) {
      if (used.has(i)) continue;
      const s1 = centered[i];
      const ux = Math.cos(s1.angle);
      const uy = Math.sin(s1.angle);
      const nx = -uy;
      const ny = ux;

      const s1pA = s1.a.x * ux + s1.a.y * uy;
      const s1pB = s1.b.x * ux + s1.b.y * uy;
      const s1Min = Math.min(s1pA, s1pB);
      const s1Max = Math.max(s1pA, s1pB);
      const s1Offset = s1.a.x * nx + s1.a.y * ny;

      let bestPair = -1;
      let bestSep = Infinity;

      for (let j = i + 1; j < centered.length; j++) {
        if (used.has(j)) continue;
        const s2 = centered[j];
        const angDiff = Math.min(Math.abs(s1.angle - s2.angle), Math.PI - Math.abs(s1.angle - s2.angle));
        if (angDiff > 0.06) continue;

        const s2Offset = s2.a.x * nx + s2.a.y * ny;
        const sep = Math.abs(s2Offset - s1Offset);
        if (sep < 0.06 || sep > 0.36) continue;

        const s2pA = s2.a.x * ux + s2.a.y * uy;
        const s2pB = s2.b.x * ux + s2.b.y * uy;
        const s2Min = Math.min(s2pA, s2pB);
        const s2Max = Math.max(s2pA, s2pB);
        const overlap = Math.min(s1Max, s2Max) - Math.max(s1Min, s2Min);
        const minLen = Math.min(s1.len, s2.len);
        if (overlap >= minLen * 0.72 && sep < bestSep) {
          bestSep = sep;
          bestPair = j;
        }
      }

      if (bestPair !== -1) {
        const s2 = centered[bestPair];
        used.add(i);
        used.add(bestPair);
        const s2pA = s2.a.x * ux + s2.a.y * uy;
        const s2pB = s2.b.x * ux + s2.b.y * uy;
        const s2Offset = s2.a.x * nx + s2.a.y * ny;
        const midOffset = (s1Offset + s2Offset) / 2;
        const pStart = (Math.min(s1pA, s1pB) + Math.min(s2pA, s2pB)) / 2;
        const pEnd = (Math.max(s1pA, s1pB) + Math.max(s2pA, s2pB)) / 2;

        centerlines.push({
          start: {
            x: roundToMm(ux * pStart + nx * midOffset),
            y: roundToMm(uy * pStart + ny * midOffset),
          },
          end: {
            x: roundToMm(ux * pEnd + nx * midOffset),
            y: roundToMm(uy * pEnd + ny * midOffset),
          },
          thickness: roundToMm(Math.max(0.08, Math.min(0.35, bestSep))),
          phase: inferPhaseFromLayer(s1.layer),
        });
      }
    }
  }

  for (let i = 0; i < centered.length; i++) {
    if (used.has(i)) continue;
    const seg = centered[i];
    centerlines.push({
      start: { x: roundToMm(seg.a.x), y: roundToMm(seg.a.y) },
      end: { x: roundToMm(seg.b.x), y: roundToMm(seg.b.y) },
      thickness: defaultWallThickness,
      phase: inferPhaseFromLayer(seg.layer),
    });
  }

  const snappedPts: Point2D[] = [];
  const snapEndpoint = (p: Point2D): Point2D => {
    for (const existing of snappedPts) {
      if (distance2D(existing, p) <= 0.06) return { ...existing };
    }
    const rounded = { x: roundToMm(p.x), y: roundToMm(p.y) };
    snappedPts.push(rounded);
    return rounded;
  };

  const ts = Date.now();
  const walls: WallElement[] = [];
  const dedupeKeys = new Set<string>();

  centerlines.forEach((cl, idx) => {
    const start = snapEndpoint(cl.start);
    const end = snapEndpoint(cl.end);
    if (distance2D(start, end) < 0.2) return;
    const k1 = `${start.x.toFixed(2)},${start.y.toFixed(2)}-${end.x.toFixed(2)},${end.y.toFixed(2)}`;
    const k2 = `${end.x.toFixed(2)},${end.y.toFixed(2)}-${start.x.toFixed(2)},${start.y.toFixed(2)}`;
    if (dedupeKeys.has(k1) || dedupeKeys.has(k2)) return;
    dedupeKeys.add(k1);

    walls.push({
      id: `w-dxf-${ts}-${idx}`,
      start,
      end,
      thickness: cl.thickness,
      height: wallHeight,
      phase: cl.phase,
      materialId: 'mat-paint-white',
      captureSource: 'manual',
    });
  });

  // Optional: Extract doors & windows from dedicated CAD layers or 90-deg door swing ARCs
  const openings: OpeningElement[] = [];
  const addOpeningIfUnique = (
    wall: WallElement,
    type: 'door' | 'window',
    offsetFromStart: number,
    width: number
  ) => {
    const wLen = wallLength(wall);
    const safeW = roundToMm(Math.max(0.5, Math.min(wLen - 0.12, width)));
    if (safeW < 0.45) return;
    const clampedOffset = roundToMm(
      Math.max(safeW / 2 + 0.06, Math.min(wLen - safeW / 2 - 0.06, offsetFromStart))
    );
    const duplicate = openings.some(
      (o) => o.wallId === wall.id && Math.abs(o.offsetFromStart - clampedOffset) < Math.max(0.35, safeW * 0.5)
    );
    if (duplicate) return;

    openings.push({
      id: `op-dxf-${ts}-${openings.length}`,
      wallId: wall.id,
      type,
      offsetFromStart: clampedOffset,
      width: safeW,
      height: type === 'door' ? Math.min(2.15, wall.height - 0.1) : Math.min(1.3, wall.height - 1.0),
      sillHeight: type === 'door' ? 0 : 0.9,
      label: type === 'door' ? 'Cửa đi CAD' : 'Cửa sổ CAD',
    });
  };

  if (extractOpeningsAndStructures && walls.length > 0) {
    for (const oSeg of openingSegs) {
      const mid: Point2D = {
        x: (oSeg.a.x + oSeg.b.x) / 2 - cx,
        y: (oSeg.a.y + oSeg.b.y) / 2 - cy,
      };
      const segAng = Math.atan2(oSeg.b.y - oSeg.a.y, oSeg.b.x - oSeg.a.x);
      let bestWall: WallElement | null = null;
      let bestDist = 0.35;
      let bestOffset = 0;

      for (const w of walls) {
        const wAng = wallAngle(w);
        const diff = Math.abs(Math.sin(wAng - segAng));
        if (diff > 0.25) continue;
        const proj = projectPointOntoWall(mid, w);
        if (proj && proj.distance < bestDist) {
          bestDist = proj.distance;
          bestWall = w;
          bestOffset = proj.offsetFromStart;
        }
      }
      if (bestWall) {
        addOpeningIfUnique(bestWall, oSeg.type, bestOffset, oSeg.len);
      }
    }

    // Detect classic 90° door-swing ARCs near walls (radius 0.55m .. 1.35m)
    for (const arc of doc.arcs ?? []) {
      if (!allowLayer(arc.layer)) continue;
      if (arc.spanDeg < 70 || arc.spanDeg > 110) continue;
      const radiusM = arc.radius * s;
      if (radiusM < 0.55 || radiusM > 1.35) continue;

      const cPt: Point2D = { x: arc.center.x * s - cx, y: -arc.center.y * s - cy };
      const sPt: Point2D = { x: arc.startPoint.x * s - cx, y: -arc.startPoint.y * s - cy };
      const ePt: Point2D = { x: arc.endPoint.x * s - cx, y: -arc.endPoint.y * s - cy };

      // Hinge is arc.center, closed leaf endpoint on the wall is whichever arc endpoint sits closer to a wall
      let bestWall: WallElement | null = null;
      let bestDist = 0.25;
      let hingeOffset = 0;
      let latchOffset = 0;

      for (const w of walls) {
        const pHinge = projectPointOntoWall(cPt, w);
        if (!pHinge || pHinge.distance > bestDist) continue;
        const pS = projectPointOntoWall(sPt, w);
        const pE = projectPointOntoWall(ePt, w);
        const leafProj =
          pS && pE ? (pS.distance < pE.distance ? pS : pE) : pS ?? pE;
        if (!leafProj || leafProj.distance > 0.3) continue;

        bestDist = pHinge.distance;
        bestWall = w;
        hingeOffset = pHinge.offsetFromStart;
        latchOffset = leafProj.offsetFromStart;
      }

      if (bestWall) {
        addOpeningIfUnique(bestWall, 'door', (hingeOffset + latchOffset) / 2, radiusM);
      }
    }
  }

  // Optional: Extract structural columns & shafts from CAD column/shaft layers
  const structures: StructureElement[] = [];
  if (extractOpeningsAndStructures) {
    const structPolys = (doc.polygons ?? []).filter(
      (p) =>
        p.closed &&
        p.points.length >= 3 &&
        allowLayer(p.layer) &&
        (COLUMN_LAYER_RE.test(p.layer.trim()) || SHAFT_LAYER_RE.test(p.layer.trim()))
    );
    structPolys.forEach((poly, idx) => {
      let pMinX = Infinity;
      let pMaxX = -Infinity;
      let pMinY = Infinity;
      let pMaxY = -Infinity;
      for (const pt of poly.points) {
        const wx = pt.x * s - cx;
        const wy = -pt.y * s - cy;
        pMinX = Math.min(pMinX, wx);
        pMaxX = Math.max(pMaxX, wx);
        pMinY = Math.min(pMinY, wy);
        pMaxY = Math.max(pMaxY, wy);
      }
      const wM = roundToMm(pMaxX - pMinX);
      const dM = roundToMm(pMaxY - pMinY);
      if (wM < 0.12 || wM > 2.5 || dM < 0.12 || dM > 2.5) return;

      const isShaft = SHAFT_LAYER_RE.test(poly.layer.trim());
      const isRound = poly.points.length >= 16;
      structures.push({
        id: `str-dxf-${ts}-${idx}`,
        type: isShaft ? 'shaft' : 'column',
        shape: isRound ? 'round' : 'rect',
        name: isShaft ? `Hộp kỹ thuật CAD ${idx + 1}` : `Cột CAD ${idx + 1}`,
        position: { x: roundToMm((pMinX + pMaxX) / 2), y: roundToMm((pMinY + pMaxY) / 2) },
        width: wM,
        depth: dM,
        height: wallHeight,
        elevationOffset: 0,
        rotation: 0,
        phase,
      });
    });
  }

  const rooms = detectClosedRooms(walls, []);

  return {
    walls,
    openings,
    rooms,
    structures,
    detectedUnit,
    stats: {
      rawSegmentCount: rawSegs.length,
      wallCount: walls.length,
      openingCount: openings.length,
      roomCount: rooms.length,
      structureCount: structures.length,
    },
  };
}
