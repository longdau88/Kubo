import * as THREE from 'three';
import type {
  NormalizedCropRect,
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
  polygonCentroid,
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
  colorIndex?: number;
  /** 24-bit AutoCAD TrueColor 0xRRGGBB when specified */
  rgb?: number;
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
  colorIndex?: number;
  rgb?: number;
}

export interface DxfPolygon {
  points: DxfVec3[];
  closed: boolean;
  layer: string;
  colorIndex?: number;
  rgb?: number;
  isSolid?: boolean;
}

export interface DxfHatch {
  points: DxfVec3[];
  layer: string;
  colorIndex?: number;
  rgb?: number;
  solidFill?: boolean;
  patternName?: string;
}

export interface DxfInsertRef {
  blockName: string;
  position: DxfVec3;
  rotationRad: number;
  scaleX: number;
  scaleY: number;
  layer: string;
  colorIndex?: number;
  rgb?: number;
  attribText?: string;
}

export interface DxfFace3D {
  vertices: DxfVec3[];
  layer: string;
}

export interface DxfText {
  text: string;
  position: DxfVec3;
  height: number;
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
  colorIndex?: number;
  rgb?: number;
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
  textContent?: string;
  textPos?: DxfVec3;
  textHeight?: number;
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
  texts: DxfText[];
  hatches?: DxfHatch[];
  inserts?: DxfInsertRef[];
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
      let colorIndex: number | undefined;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 62) {
          const ci = Math.abs(parseInt(value, 10));
          if (ci >= 1 && ci <= 255) colorIndex = ci;
        }
        else if (code === 10) s.x = num || 0;
        else if (code === 20) s.y = num || 0;
        else if (code === 30) s.z = num || 0;
        else if (code === 11) e.x = num || 0;
        else if (code === 21) e.y = num || 0;
        else if (code === 31) e.z = num || 0;
        i++;
      }
      return { entity: { type, layer, colorIndex, start: s, end: e }, nextIdx: i };
    }

    if (type === 'LWPOLYLINE') {
      const lwVerts: LwPolyVertex[] = [];
      let closed = false;
      let elev = 0;
      let colorIndex: number | undefined;
      let current: LwPolyVertex | null = null;
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 62) {
          const ci = Math.abs(parseInt(value, 10));
          if (ci >= 1 && ci <= 255) colorIndex = ci;
        }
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
      return { entity: { type, layer, colorIndex, lwVerts, closed }, nextIdx: i };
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

    if (type === 'TEXT' || type === 'MTEXT') {
      const textPos: DxfVec3 = { x: 0, y: 0, z: 0 };
      let textHeight = 0.2;
      let textContent = '';
      while (i < pairs.length && pairs[i].code !== 0) {
        const { code, value } = pairs[i];
        const num = parseFloat(value);
        if (code === 8) layer = value || '0';
        else if (code === 10) textPos.x = num || 0;
        else if (code === 20) textPos.y = num || 0;
        else if (code === 30) textPos.z = num || 0;
        else if (code === 40) textHeight = num || 0.2;
        else if (code === 1 || code === 3) textContent += value;
        i++;
      }
      return { entity: { type, layer, textPos, textHeight, textContent }, nextIdx: i };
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
  const texts: DxfText[] = [];
  const hatches: DxfHatch[] = [];
  const inserts: DxfInsertRef[] = [];
  const layerSet = new Set<string>();

  const cleanDxfText = (raw: string): string =>
    raw
      .replace(/\\P/gi, ' ')
      .replace(/\\[~LlOoKk]/g, '')
      .replace(/\\[A-Za-z][^;]*;/g, '')
      .replace(/[{}]/g, '')
      .replace(/%%[cdpx]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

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
        segments.push({ start: a, end: b, layer, colorIndex: ent.colorIndex });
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
      polygons.push({ points: mapped, closed: isClosed, layer, colorIndex: ent.colorIndex });
      for (let i = 0; i < mapped.length - 1; i++) {
        segments.push({ start: mapped[i], end: mapped[i + 1], layer, colorIndex: ent.colorIndex, fromClosedPoly: isClosed });
      }
      if (isClosed && mapped.length >= 3) {
        segments.push({ start: mapped[mapped.length - 1], end: mapped[0], layer, colorIndex: ent.colorIndex, fromClosedPoly: true });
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
      polygons.push({ points: pts, closed: true, layer, colorIndex: ent.colorIndex });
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
      polygons.push({
        points: ent.faceVerts.map(mapPt),
        closed: true,
        layer,
        colorIndex: ent.colorIndex,
        rgb: ent.rgb,
        isSolid: true,
      });
      return;
    }

    if (ent.type === '3DFACE' && ent.faceVerts && ent.faceVerts.length >= 3) {
      layerSet.add(layer);
      faces3D.push({ vertices: ent.faceVerts.map(mapPt), layer });
      return;
    }

    if ((ent.type === 'TEXT' || ent.type === 'MTEXT') && ent.textPos && ent.textContent) {
      const cleaned = cleanDxfText(ent.textContent);
      if (cleaned) {
        layerSet.add(layer);
        texts.push({
          text: cleaned,
          position: mapPt(ent.textPos),
          height: ent.textHeight ?? 0.2,
          layer,
        });
      }
      return;
    }

    if (ent.type === 'INSERT' && ent.blockName && ent.insertPos && ent.scale) {
      const rotRad = ((ent.rotationDeg ?? 0) * Math.PI) / 180;
      layerSet.add(layer);
      inserts.push({
        blockName: ent.blockName,
        position: mapPt(ent.insertPos),
        rotationRad: rotRad,
        scaleX: ent.scale.x || 1,
        scaleY: ent.scale.y || 1,
        layer,
        colorIndex: ent.colorIndex,
        rgb: ent.rgb,
      });
      const block = blocks.get(ent.blockName);
      if (!block) return;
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
    texts,
    hatches,
    inserts,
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

export interface DxfSheetPreview {
  segments: Array<{ x1: number; y1: number; x2: number; y2: number; layer: string }>;
  aspectRatio: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

/**
 * Computes a lightweight normalized [0..1] 2D preview of all selected DXF segments
 * so users can visually inspect multi-drawing CAD sheets and crop to a single floorplan.
 */
export function getDxfSheetPreview(
  doc: ParsedDxfDocument,
  selectedLayers?: Set<string>,
  maxSegments = 2400
): DxfSheetPreview {
  const allowLayer = (layer: string) =>
    !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(layer);

  const filtered = doc.segments.filter((seg) => allowLayer(seg.layer));
  if (filtered.length === 0) {
    return {
      segments: [],
      aspectRatio: 1.4,
      bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 },
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const seg of filtered) {
    const ay = -seg.start.y;
    const by = -seg.end.y;
    minX = Math.min(minX, seg.start.x, seg.end.x);
    maxX = Math.max(maxX, seg.start.x, seg.end.x);
    minY = Math.min(minY, ay, by);
    maxY = Math.max(maxY, ay, by);
  }

  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  const step = Math.max(1, Math.ceil(filtered.length / maxSegments));
  const out: DxfSheetPreview['segments'] = [];

  for (let i = 0; i < filtered.length; i += step) {
    const seg = filtered[i];
    out.push({
      x1: (seg.start.x - minX) / spanX,
      y1: (-seg.start.y - minY) / spanY,
      x2: (seg.end.x - minX) / spanX,
      y2: (-seg.end.y - minY) / spanY,
      layer: seg.layer,
    });
  }

  return {
    segments: out,
    aspectRatio: Math.max(0.25, Math.min(4, spanX / spanY)),
    bounds: { minX, maxX, minY, maxY },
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

function makePlanSeg(a: Point2D, b: Point2D, layer: string): PlanSeg | null {
  const len = distance2D(a, b);
  if (len < 0.12) return null;
  let angle = Math.atan2(b.y - a.y, b.x - a.x);
  if (angle < 0) angle += Math.PI;
  if (angle >= Math.PI - 1e-4) angle = 0;
  return { a, b, layer, len, angle };
}

/**
 * Merges touching or overlapping collinear segments along the exact same wall face
 * before parallel double-line pairing so segmented CAD wall faces pair cleanly.
 */
function preMergeCollinearFaces(segs: PlanSeg[], offTol = 0.025, gapTol = 0.05): PlanSeg[] {
  let working = segs.slice();
  let mergedAny = true;
  let pass = 0;

  while (mergedAny && pass < 5) {
    mergedAny = false;
    pass++;
    const consumed = new Uint8Array(working.length);
    const next: PlanSeg[] = [];

    for (let i = 0; i < working.length; i++) {
      if (consumed[i]) continue;
      let cur = working[i];
      const ux = Math.cos(cur.angle);
      const uy = Math.sin(cur.angle);
      const nx = -uy;
      const ny = ux;
      let curOff = cur.a.x * nx + cur.a.y * ny;
      let p1 = cur.a.x * ux + cur.a.y * uy;
      let p2 = cur.b.x * ux + cur.b.y * uy;
      let cMin = Math.min(p1, p2);
      let cMax = Math.max(p1, p2);

      for (let j = i + 1; j < working.length; j++) {
        if (consumed[j]) continue;
        const o = working[j];
        const angDiff = Math.min(Math.abs(cur.angle - o.angle), Math.PI - Math.abs(cur.angle - o.angle));
        if (angDiff > 0.035) continue;
        const oOff = o.a.x * nx + o.a.y * ny;
        if (Math.abs(oOff - curOff) > offTol) continue;

        const q1 = o.a.x * ux + o.a.y * uy;
        const q2 = o.b.x * ux + o.b.y * uy;
        const oMin = Math.min(q1, q2);
        const oMax = Math.max(q1, q2);
        const gap = Math.max(oMin - cMax, cMin - oMax);
        if (gap <= gapTol) {
          consumed[j] = 1;
          mergedAny = true;
          const totalLen = cur.len + o.len;
          curOff = (curOff * cur.len + oOff * o.len) / totalLen;
          cMin = Math.min(cMin, oMin);
          cMax = Math.max(cMax, oMax);
          cur = {
            a: { x: ux * cMin + nx * curOff, y: uy * cMin + ny * curOff },
            b: { x: ux * cMax + nx * curOff, y: uy * cMax + ny * curOff },
            layer: cur.layer,
            len: cMax - cMin,
            angle: cur.angle,
          };
        }
      }
      next.push(cur);
    }
    working = next;
  }
  return working;
}

function intersectLines2D(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): { point: Point2D; t: number; u: number } | null {
  const rdx = a2.x - a1.x;
  const rdy = a2.y - a1.y;
  const sdx = b2.x - b1.x;
  const sdy = b2.y - b1.y;
  const denom = rdx * sdy - rdy * sdx;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const t = (qpx * sdy - qpy * sdx) / denom;
  const u = (qpx * rdy - qpy * rdx) / denom;
  return {
    point: { x: a1.x + t * rdx, y: a1.y + t * rdy },
    t,
    u,
  };
}

/**
 * Extends DXF wall centerlines strictly along their direction up to `extendTol`
 * to close L-corners and T-junctions caused by double-line inner-face offsets (thickness / 2).
 */
function extendDxfCenterlineJunctions(
  cls: Array<{ start: Point2D; end: Point2D; thickness: number; phase: WallPhase }>,
  extendTol = 0.28
): Array<{ start: Point2D; end: Point2D; thickness: number; phase: WallPhase }> {
  const out = cls.map((c) => ({
    ...c,
    start: { ...c.start },
    end: { ...c.end },
  }));

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < out.length; i++) {
      const wA = out[i];
      const lenA = distance2D(wA.start, wA.end);
      if (lenA < 0.2) continue;
      const maxExt = Math.max(extendTol, wA.thickness * 1.45);

      let bestStartDist = maxExt;
      let bestStartPt: Point2D | null = null;
      let bestEndDist = maxExt;
      let bestEndPt: Point2D | null = null;

      for (let j = 0; j < out.length; j++) {
        if (i === j) continue;
        const wB = out[j];
        const lenB = distance2D(wB.start, wB.end);
        if (lenB < 0.2) continue;
        const angA = Math.atan2(wA.end.y - wA.start.y, wA.end.x - wA.start.x);
        const angB = Math.atan2(wB.end.y - wB.start.y, wB.end.x - wB.start.x);
        // Require clearly non-parallel walls (>= 25 deg apart)
        if (Math.abs(Math.sin(angA - angB)) < 0.42) continue;

        const hit = intersectLines2D(wA.start, wA.end, wB.start, wB.end);
        if (!hit) continue;

        const uMargin = maxExt / lenB;
        if (hit.u < -uMargin || hit.u > 1 + uMargin) continue;

        // Near wA.start (t around 0, extending backward or trimming tiny overshoot)
        const distToStart = Math.abs(hit.t) * lenA;
        if (distToStart > 0.002 && distToStart < bestStartDist && hit.t <= 0.18) {
          bestStartDist = distToStart;
          bestStartPt = hit.point;
        }

        // Near wA.end (t around 1)
        const distToEnd = Math.abs(hit.t - 1) * lenA;
        if (distToEnd > 0.002 && distToEnd < bestEndDist && hit.t >= 0.82) {
          bestEndDist = distToEnd;
          bestEndPt = hit.point;
        }
      }

      if (bestStartPt) {
        wA.start = { x: roundToMm(bestStartPt.x), y: roundToMm(bestStartPt.y) };
      }
      if (bestEndPt) {
        wA.end = { x: roundToMm(bestEndPt.x), y: roundToMm(bestEndPt.y) };
      }
    }
  }

  return out;
}

function pointInRoomPolygon(pt: Point2D, poly: Point2D[]): boolean {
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

function isReadableRoomLabelText(raw: string): boolean {
  const t = raw.trim();
  if (t.length < 2 || t.length > 42) return false;
  // Exclude pure dimensions, areas, grid bubbles, elevations, scale tags
  if (/^[+-]?\d+([.,]\d+)?\s*(mm|cm|m|m2|m²|%)?$/i.test(t)) return false;
  if (/^[A-Z0-9]{1,2}$/.test(t) && !/^WC$/i.test(t)) return false;
  if (/^(TL|TỶ LỆ|SCALE|COS|±|\+)/i.test(t)) return false;
  if (/^\[.+\]/.test(t)) return false; // Kubo pin annotations
  return /[A-Za-zÀ-ỹ]{2,}/.test(t);
}

/**
 * Extracts architectural 2D/3D walls, openings (doors/windows), structural columns/shafts,
 * and auto-detected named rooms directly from an AutoCAD DXF floorplan.
 * Supports:
 * - Multi-drawing Model Space cropping (`boundsCrop`),
 * - Partial interval-based double-line pairing (long outer wall + split inner wall segments),
 * - Automatic L-corner & T-junction centerline extension,
 * - Door/window gap bridging across real CAD opening gaps,
 * - Automatic room naming from DXF TEXT/MTEXT entities.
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
    boundsCrop?: NormalizedCropRect;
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
    boundsCrop,
  } = options;

  const detectedUnit = detectDxfUnit(doc, unitOverride);
  const s = unitScale(detectedUnit);

  const allowLayer = (layer: string) =>
    !selectedLayers || selectedLayers.size === 0 || selectedLayers.has(layer);

  // Compute full-sheet bounds in raw DXF coordinates when boundsCrop is provided
  let cropWorldBox: { minX: number; maxX: number; minY: number; maxY: number } | null = null;
  if (boundsCrop) {
    const preview = getDxfSheetPreview(doc, selectedLayers);
    const { minX, maxX, minY, maxY } = preview.bounds;
    const spanX = Math.max(1e-4, maxX - minX);
    const spanY = Math.max(1e-4, maxY - minY);
    cropWorldBox = {
      minX: (minX + boundsCrop.x * spanX) * s,
      maxX: (minX + (boundsCrop.x + boundsCrop.w) * spanX) * s,
      minY: (minY + boundsCrop.y * spanY) * s,
      maxY: (minY + (boundsCrop.y + boundsCrop.h) * spanY) * s,
    };
  }

  const inCrop = (p: Point2D): boolean => {
    if (!cropWorldBox) return true;
    return (
      p.x >= cropWorldBox.minX - 0.05 &&
      p.x <= cropWorldBox.maxX + 0.05 &&
      p.y >= cropWorldBox.minY - 0.05 &&
      p.y <= cropWorldBox.maxY + 0.05
    );
  };

  const rawSegs: PlanSeg[] = [];
  const openingSegs: Array<{ a: Point2D; b: Point2D; type: 'door' | 'window'; len: number }> = [];
  const structSegs: Array<{ a: Point2D; b: Point2D; layer: string }> = [];

  for (const seg of doc.segments) {
    if (!allowLayer(seg.layer)) continue;
    if (seg.isArc) continue;
    if (!selectedLayers && SKIP_NON_WALL_LAYER_RE.test(seg.layer.trim())) continue;

    const a: Point2D = { x: seg.start.x * s, y: -seg.start.y * s };
    const b: Point2D = { x: seg.end.x * s, y: -seg.end.y * s };
    const mid: Point2D = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!inCrop(mid)) continue;

    const len = distance2D(a, b);
    const trimmedLayer = seg.layer.trim();

    if (DOOR_LAYER_RE.test(trimmedLayer)) {
      if (extractOpeningsAndStructures && len >= 0.45 && len <= 2.6) {
        openingSegs.push({ a, b, type: 'door', len });
      }
      continue;
    }
    if (WINDOW_LAYER_RE.test(trimmedLayer)) {
      if (extractOpeningsAndStructures && len >= 0.45 && len <= 4.5) {
        openingSegs.push({ a, b, type: 'window', len });
      }
      continue;
    }
    if (COLUMN_LAYER_RE.test(trimmedLayer) || SHAFT_LAYER_RE.test(trimmedLayer)) {
      if (extractOpeningsAndStructures && len >= 0.1 && len <= 3.0) {
        structSegs.push({ a, b, layer: trimmedLayer });
      }
      continue;
    }

    // Keep segments down to 0.24m so short returns work; end-caps <= 0.36m are pruned after double-line pairing
    if (len < 0.24 || len > 80) continue;
    const ps = makePlanSeg(a, b, seg.layer);
    if (ps) rawSegs.push(ps);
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

  const centeredRaw: PlanSeg[] = rawSegs.map((seg) => ({
    ...seg,
    a: { x: seg.a.x - cx, y: seg.a.y - cy },
    b: { x: seg.b.x - cx, y: seg.b.y - cy },
  }));

  const centered = preMergeCollinearFaces(centeredRaw, 0.025, 0.05);

  const inferPhaseFromLayer = (layer: string): WallPhase => {
    const up = layer.toUpperCase();
    if (up.includes('DEMOLISH') || up.includes('PHA')) return 'demolish';
    if (up.includes('NEW') || up.includes('MOI')) return 'new';
    return phase;
  };

  let centerlines: Array<{ start: Point2D; end: Point2D; thickness: number; phase: WallPhase }> = [];

  if (mergeDoubleWalls) {
    // Interval-based partial double-line pairing: preserves unpaired remainders of long outer walls!
    const pool: PlanSeg[] = centered.slice().sort((a, b) => b.len - a.len);
    const consumed = new Uint8Array(pool.length * 4);
    const pairedEnds: Point2D[] = [];

    for (let i = 0; i < pool.length; i++) {
      if (consumed[i]) continue;
      const s1 = pool[i];
      if (s1.len < 0.28) continue;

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
      let bestScore = -Infinity;
      let bestSep = Infinity;

      for (let j = i + 1; j < pool.length; j++) {
        if (consumed[j]) continue;
        const s2 = pool[j];
        if (s2.len < 0.24) continue;
        const angDiff = Math.min(Math.abs(s1.angle - s2.angle), Math.PI - Math.abs(s1.angle - s2.angle));
        if (angDiff > 0.055) continue;

        const s2Offset = s2.a.x * nx + s2.a.y * ny;
        const sep = Math.abs(s2Offset - s1Offset);
        if (sep < 0.06 || sep > 0.42) continue;

        const s2pA = s2.a.x * ux + s2.a.y * uy;
        const s2pB = s2.b.x * ux + s2.b.y * uy;
        const s2Min = Math.min(s2pA, s2pB);
        const s2Max = Math.max(s2pA, s2pB);
        const overlap = Math.min(s1Max, s2Max) - Math.max(s1Min, s2Min);
        const minLen = Math.min(s1.len, s2.len);
        // Require either substantial overlap of the shorter segment OR >= 0.45m overlap
        if (overlap < Math.min(minLen * 0.65, 0.45) || overlap < 0.25) continue;

        // Prefer closest separation & longest overlap
        const score = overlap - sep * 2.5;
        if (score > bestScore) {
          bestScore = score;
          bestSep = sep;
          bestPair = j;
        }
      }

      if (bestPair !== -1) {
        const s2 = pool[bestPair];
        consumed[i] = 1;
        consumed[bestPair] = 1;

        const s2pA = s2.a.x * ux + s2.a.y * uy;
        const s2pB = s2.b.x * ux + s2.b.y * uy;
        const s2Min = Math.min(s2pA, s2pB);
        const s2Max = Math.max(s2pA, s2pB);
        const s2Offset = s2.a.x * nx + s2.a.y * ny;
        const midOffset = (s1Offset + s2Offset) / 2;

        const ovStart = Math.max(s1Min, s2Min);
        const ovEnd = Math.min(s1Max, s2Max);

        // If both faces end near each other (within thickness + 8cm), average the ends nicely;
        // otherwise keep exact overlap bounds and push remainders back to pool!
        const leftDiff = Math.abs(s1Min - s2Min);
        const rightDiff = Math.abs(s1Max - s2Max);
        const endMatchTol = bestSep + 0.08;

        const clStart = leftDiff <= endMatchTol ? (s1Min + s2Min) / 2 : ovStart;
        const clEnd = rightDiff <= endMatchTol ? (s1Max + s2Max) / 2 : ovEnd;

        const startPt = {
          x: roundToMm(ux * clStart + nx * midOffset),
          y: roundToMm(uy * clStart + ny * midOffset),
        };
        const endPt = {
          x: roundToMm(ux * clEnd + nx * midOffset),
          y: roundToMm(uy * clEnd + ny * midOffset),
        };

        centerlines.push({
          start: startPt,
          end: endPt,
          thickness: roundToMm(Math.max(0.08, Math.min(0.4, bestSep))),
          phase: inferPhaseFromLayer(s1.layer),
        });
        pairedEnds.push(startPt, endPt);

        // Return unpaired long remainders to pool so a 10m outer wall pairs cleanly with all 3 inner partitions!
        const pushRemainder = (seg: PlanSeg, offset: number, rMin: number, rMax: number) => {
          if (rMax - rMin < 0.28 || pool.length >= consumed.length - 2) return;
          const rem = makePlanSeg(
            { x: ux * rMin + nx * offset, y: uy * rMin + ny * offset },
            { x: ux * rMax + nx * offset, y: uy * rMax + ny * offset },
            seg.layer
          );
          if (rem) pool.push(rem);
        };

        if (leftDiff > endMatchTol) {
          if (s1Min < ovStart) pushRemainder(s1, s1Offset, s1Min, ovStart);
          if (s2Min < ovStart) pushRemainder(s2, s2Offset, s2Min, ovStart);
        }
        if (rightDiff > endMatchTol) {
          if (s1Max > ovEnd) pushRemainder(s1, s1Offset, ovEnd, s1Max);
          if (s2Max > ovEnd) pushRemainder(s2, s2Offset, ovEnd, s2Max);
        }
      }
    }

    // Add remaining unpaired segments, skipping tiny end-caps connecting double-line wall ends
    for (let i = 0; i < pool.length; i++) {
      if (consumed[i]) continue;
      const seg = pool[i];
      if (seg.len < 0.36) {
        const mid = { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 };
        const isEndCap = pairedEnds.some((p) => distance2D(p, mid) <= 0.22);
        if (isEndCap) continue;
      }
      if (seg.len < 0.28) continue;
      centerlines.push({
        start: { x: roundToMm(seg.a.x), y: roundToMm(seg.a.y) },
        end: { x: roundToMm(seg.b.x), y: roundToMm(seg.b.y) },
        thickness: defaultWallThickness,
        phase: inferPhaseFromLayer(seg.layer),
      });
    }
  } else {
    for (const seg of centered) {
      if (seg.len < 0.28) continue;
      centerlines.push({
        start: { x: roundToMm(seg.a.x), y: roundToMm(seg.a.y) },
        end: { x: roundToMm(seg.b.x), y: roundToMm(seg.b.y) },
        thickness: defaultWallThickness,
        phase: inferPhaseFromLayer(seg.layer),
      });
    }
  }

  // Merge split collinear centerlines produced by multi-part pairing before extending corners
  const mergeCenterlines = (
    list: typeof centerlines,
    gapTol = 0.08
  ): typeof centerlines => {
    let working = list.slice();
    let changed = true;
    let pass = 0;
    while (changed && pass < 5) {
      changed = false;
      pass++;
      const usedIdx = new Uint8Array(working.length);
      const next: typeof centerlines = [];
      for (let i = 0; i < working.length; i++) {
        if (usedIdx[i]) continue;
        let a = working[i];
        let aLen = distance2D(a.start, a.end);
        if (aLen < 0.15) continue;
        let ang = Math.atan2(a.end.y - a.start.y, a.end.x - a.start.x);
        if (ang < 0) ang += Math.PI;
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const nx = -uy;
        const ny = ux;
        let aOff = a.start.x * nx + a.start.y * ny;
        let a1 = a.start.x * ux + a.start.y * uy;
        let a2 = a.end.x * ux + a.end.y * uy;
        let aMin = Math.min(a1, a2);
        let aMax = Math.max(a1, a2);

        for (let j = i + 1; j < working.length; j++) {
          if (usedIdx[j]) continue;
          const b = working[j];
          const bLen = distance2D(b.start, b.end);
          if (bLen < 0.15) continue;
          let bAng = Math.atan2(b.end.y - b.start.y, b.end.x - b.start.x);
          if (bAng < 0) bAng += Math.PI;
          const angDiff = Math.min(Math.abs(ang - bAng), Math.PI - Math.abs(ang - bAng));
          if (angDiff > 0.04) continue;
          const bOff = ((b.start.x + b.end.x) / 2) * nx + ((b.start.y + b.end.y) / 2) * ny;
          if (Math.abs(bOff - aOff) > 0.06) continue;
          const b1 = b.start.x * ux + b.start.y * uy;
          const b2 = b.end.x * ux + b.end.y * uy;
          const bMin = Math.min(b1, b2);
          const bMax = Math.max(b1, b2);
          const gap = Math.max(bMin - aMax, aMin - bMax);
          if (gap <= gapTol) {
            usedIdx[j] = 1;
            changed = true;
            aOff = (aOff * aLen + bOff * bLen) / (aLen + bLen);
            aMin = Math.min(aMin, bMin);
            aMax = Math.max(aMax, bMax);
            aLen = aMax - aMin;
            a = {
              start: { x: roundToMm(ux * aMin + nx * aOff), y: roundToMm(uy * aMin + ny * aOff) },
              end: { x: roundToMm(ux * aMax + nx * aOff), y: roundToMm(uy * aMax + ny * aOff) },
              thickness: roundToMm((a.thickness + b.thickness) / 2),
              phase: a.phase,
            };
          }
        }
        next.push(a);
      }
      working = next;
    }
    return working;
  };

  centerlines = mergeCenterlines(centerlines, 0.08);

  // Collect centered candidate opening markers (door/window segments & 90-deg door swing arcs)
  const centeredArcMarkers: Array<{
    center: Point2D;
    hinge: Point2D;
    leaf: Point2D;
    radius: number;
  }> = [];

  if (extractOpeningsAndStructures) {
    for (const arc of doc.arcs ?? []) {
      if (!allowLayer(arc.layer)) continue;
      if (arc.spanDeg < 70 || arc.spanDeg > 110) continue;
      const radiusM = arc.radius * s;
      if (radiusM < 0.55 || radiusM > 1.4) continue;
      const rawCenter: Point2D = { x: arc.center.x * s, y: -arc.center.y * s };
      if (!inCrop(rawCenter)) continue;
      const hinge: Point2D = { x: rawCenter.x - cx, y: rawCenter.y - cy };
      const sPt: Point2D = { x: arc.startPoint.x * s - cx, y: -arc.startPoint.y * s - cy };
      const ePt: Point2D = { x: arc.endPoint.x * s - cx, y: -arc.endPoint.y * s - cy };
      // Midpoint between hinge and arc endpoints approximates opening center
      centeredArcMarkers.push({
        center: { x: (hinge.x + (sPt.x + ePt.x) / 2) / 2, y: (hinge.y + (sPt.y + ePt.y) / 2) / 2 },
        hinge,
        leaf: sPt,
        radius: radiusM,
      });
    }
  }

  const centeredOpeningMarkers = openingSegs.map((o) => ({
    type: o.type,
    mid: { x: (o.a.x + o.b.x) / 2 - cx, y: (o.a.y + o.b.y) / 2 - cy },
    a: { x: o.a.x - cx, y: o.a.y - cy },
    b: { x: o.b.x - cx, y: o.b.y - cy },
    len: o.len,
  }));

  // Bridge real AutoCAD wall gaps where a door/window symbol sits between two collinear wall centerlines!
  const bridgedOpenings: Array<{ type: 'door' | 'window'; center: Point2D; width: number }> = [];
  if (extractOpeningsAndStructures && (centeredOpeningMarkers.length > 0 || centeredArcMarkers.length > 0)) {
    let bridgedAny = true;
    let guard = 0;
    while (bridgedAny && guard < 12) {
      bridgedAny = false;
      guard++;
      for (let i = 0; i < centerlines.length && !bridgedAny; i++) {
        const wA = centerlines[i];
        const lenA = distance2D(wA.start, wA.end);
        if (lenA < 0.25) continue;
        let ang = Math.atan2(wA.end.y - wA.start.y, wA.end.x - wA.start.x);
        if (ang < 0) ang += Math.PI;
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const nx = -uy;
        const ny = ux;
        const aOff = wA.start.x * nx + wA.start.y * ny;
        const a1 = wA.start.x * ux + wA.start.y * uy;
        const a2 = wA.end.x * ux + wA.end.y * uy;
        const aMin = Math.min(a1, a2);
        const aMax = Math.max(a1, a2);

        for (let j = i + 1; j < centerlines.length; j++) {
          const wB = centerlines[j];
          const lenB = distance2D(wB.start, wB.end);
          if (lenB < 0.25) continue;
          let bAng = Math.atan2(wB.end.y - wB.start.y, wB.end.x - wB.start.x);
          if (bAng < 0) bAng += Math.PI;
          const angDiff = Math.min(Math.abs(ang - bAng), Math.PI - Math.abs(ang - bAng));
          if (angDiff > 0.05) continue;
          const bOff = ((wB.start.x + wB.end.x) / 2) * nx + ((wB.start.y + wB.end.y) / 2) * ny;
          if (Math.abs(bOff - aOff) > 0.14) continue;

          const b1 = wB.start.x * ux + wB.start.y * uy;
          const b2 = wB.end.x * ux + wB.end.y * uy;
          const bMin = Math.min(b1, b2);
          const bMax = Math.max(b1, b2);
          const gap = Math.max(bMin - aMax, aMin - bMax);
          if (gap < 0.45 || gap > 3.5) continue;

          const gStart = bMin > aMax ? aMax : bMax;
          const gEnd = bMin > aMax ? bMin : aMin;
          const gMidOffset = (aOff + bOff) / 2;
          const gCenter: Point2D = {
            x: ux * ((gStart + gEnd) / 2) + nx * gMidOffset,
            y: uy * ((gStart + gEnd) / 2) + ny * gMidOffset,
          };

          // Check whether a door/window segment or 90-deg door arc sits in this gap
          let matchedType: 'door' | 'window' | null = null;
          for (const om of centeredOpeningMarkers) {
            const pAlong = om.mid.x * ux + om.mid.y * uy;
            const pPerp = Math.abs(om.mid.x * nx + om.mid.y * ny - gMidOffset);
            if (pAlong >= gStart - 0.25 && pAlong <= gEnd + 0.25 && pPerp <= 0.45) {
              matchedType = om.type;
              break;
            }
          }
          if (!matchedType) {
            for (const am of centeredArcMarkers) {
              const hAlong = am.hinge.x * ux + am.hinge.y * uy;
              const hPerp = Math.abs(am.hinge.x * nx + am.hinge.y * ny - gMidOffset);
              if (hAlong >= gStart - 0.35 && hAlong <= gEnd + 0.35 && hPerp <= 0.4 && Math.abs(am.radius - gap) <= 0.45) {
                matchedType = 'door';
                break;
              }
            }
          }

          if (matchedType) {
            const uMin = Math.min(aMin, bMin);
            const uMax = Math.max(aMax, bMax);
            centerlines[i] = {
              start: { x: roundToMm(ux * uMin + nx * gMidOffset), y: roundToMm(uy * uMin + ny * gMidOffset) },
              end: { x: roundToMm(ux * uMax + nx * gMidOffset), y: roundToMm(uy * uMax + ny * gMidOffset) },
              thickness: roundToMm((wA.thickness + wB.thickness) / 2),
              phase: wA.phase,
            };
            centerlines.splice(j, 1);
            bridgedOpenings.push({ type: matchedType, center: gCenter, width: roundToMm(gap) });
            bridgedAny = true;
            break;
          }
        }
      }
    }
  }

  // Extend centerlines at L-corners & T-junctions so 200mm/220mm double-line walls close cleanly
  centerlines = extendDxfCenterlineJunctions(centerlines, 0.28);

  const snappedPts: Point2D[] = [];
  const snapEndpoint = (p: Point2D): Point2D => {
    for (const existing of snappedPts) {
      if (distance2D(existing, p) <= 0.07) return { ...existing };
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

  // Extract doors & windows (from bridged gaps, dedicated CAD layers, and 90-deg door swing ARCs)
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
    // 1. Openings from bridged wall gaps
    for (const bo of bridgedOpenings) {
      let bestWall: WallElement | null = null;
      let bestDist = 0.3;
      let bestOffset = 0;
      for (const w of walls) {
        const proj = projectPointOntoWall(bo.center, w);
        if (proj && proj.distance < bestDist) {
          bestDist = proj.distance;
          bestWall = w;
          bestOffset = proj.offsetFromStart;
        }
      }
      if (bestWall) {
        addOpeningIfUnique(bestWall, bo.type, bestOffset, bo.width);
      }
    }

    // 2. Openings drawn directly on continuous walls (e.g. Kubo DXF or overlay symbols)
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

    // 3. Classic 90° door-swing ARCs near walls (radius 0.55m .. 1.35m)
    for (const arc of doc.arcs ?? []) {
      if (!allowLayer(arc.layer)) continue;
      if (arc.spanDeg < 70 || arc.spanDeg > 110) continue;
      const radiusM = arc.radius * s;
      if (radiusM < 0.55 || radiusM > 1.35) continue;
      const rawCenter: Point2D = { x: arc.center.x * s, y: -arc.center.y * s };
      if (!inCrop(rawCenter)) continue;

      const cPt: Point2D = { x: rawCenter.x - cx, y: rawCenter.y - cy };
      const sPt: Point2D = { x: arc.startPoint.x * s - cx, y: -arc.startPoint.y * s - cy };
      const ePt: Point2D = { x: arc.endPoint.x * s - cx, y: -arc.endPoint.y * s - cy };

      let bestWall: WallElement | null = null;
      let bestDist = 0.3;
      let hingeOffset = 0;
      let latchOffset = 0;

      for (const w of walls) {
        const pHinge = projectPointOntoWall(cPt, w);
        if (!pHinge || pHinge.distance > bestDist) continue;
        const pS = projectPointOntoWall(sPt, w);
        const pE = projectPointOntoWall(ePt, w);
        const leafProj =
          pS && pE ? (pS.distance < pE.distance ? pS : pE) : pS ?? pE;
        if (!leafProj || leafProj.distance > 0.32) continue;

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

  // Extract structural columns & shafts from closed polylines AND 4-line rectangles
  const structures: StructureElement[] = [];
  if (extractOpeningsAndStructures) {
    const pushStructPoly = (pts: Point2D[], layer: string) => {
      let pMinX = Infinity;
      let pMaxX = -Infinity;
      let pMinY = Infinity;
      let pMaxY = -Infinity;
      for (const pt of pts) {
        pMinX = Math.min(pMinX, pt.x);
        pMaxX = Math.max(pMaxX, pt.x);
        pMinY = Math.min(pMinY, pt.y);
        pMaxY = Math.max(pMaxY, pt.y);
      }
      const wM = roundToMm(pMaxX - pMinX);
      const dM = roundToMm(pMaxY - pMinY);
      if (wM < 0.12 || wM > 2.5 || dM < 0.12 || dM > 2.5) return;
      const pos = { x: roundToMm((pMinX + pMaxX) / 2), y: roundToMm((pMinY + pMaxY) / 2) };
      if (structures.some((st) => distance2D(st.position, pos) < 0.2)) return;

      const isShaft = SHAFT_LAYER_RE.test(layer);
      const isRound = pts.length >= 16;
      const idx = structures.length;
      structures.push({
        id: `str-dxf-${ts}-${idx}`,
        type: isShaft ? 'shaft' : 'column',
        shape: isRound ? 'round' : 'rect',
        name: isShaft ? `Hộp kỹ thuật CAD ${idx + 1}` : `Cột CAD ${idx + 1}`,
        position: pos,
        width: wM,
        depth: dM,
        height: wallHeight,
        elevationOffset: 0,
        rotation: 0,
        phase,
      });
    };

    const structPolys = (doc.polygons ?? []).filter(
      (p) =>
        p.closed &&
        p.points.length >= 3 &&
        allowLayer(p.layer) &&
        (COLUMN_LAYER_RE.test(p.layer.trim()) || SHAFT_LAYER_RE.test(p.layer.trim()))
    );
    for (const poly of structPolys) {
      const worldPts = poly.points.map((pt) => ({ x: pt.x * s, y: -pt.y * s }));
      const avg = worldPts.reduce((acc, p) => ({ x: acc.x + p.x / worldPts.length, y: acc.y + p.y / worldPts.length }), { x: 0, y: 0 });
      if (!inCrop(avg)) continue;
      pushStructPoly(
        worldPts.map((p) => ({ x: p.x - cx, y: p.y - cy })),
        poly.layer.trim()
      );
    }

    // Also recover columns drawn as 4 individual LINE entities on column/shaft layers
    if (structSegs.length >= 4) {
      const byLayer = new Map<string, Array<{ a: Point2D; b: Point2D }>>();
      for (const ss of structSegs) {
        const list = byLayer.get(ss.layer) ?? [];
        list.push({
          a: { x: ss.a.x - cx, y: ss.a.y - cy },
          b: { x: ss.b.x - cx, y: ss.b.y - cy },
        });
        byLayer.set(ss.layer, list);
      }
      for (const [layer, segs] of byLayer.entries()) {
        const loops = extractClosedLoopsFromSegments(segs, 0.03);
        for (const loop of loops) {
          pushStructPoly(loop, layer);
        }
      }
    }
  }

  // Auto-detect closed rooms and name them from DXF TEXT/MTEXT entities
  const rawRooms = detectClosedRooms(walls, []);
  const readableTexts = (doc.texts ?? [])
    .filter((t) => isReadableRoomLabelText(t.text))
    .map((t) => ({
      text: t.text.replace(/\s*\(\s*\d+([.,]\d+)?\s*m2\s*\)\s*/i, '').trim(),
      rawPos: { x: t.position.x * s, y: -t.position.y * s },
      pos: { x: t.position.x * s - cx, y: -t.position.y * s - cy },
    }))
    .filter((t) => t.text.length >= 2 && inCrop(t.rawPos));

  const usedTextIdx = new Set<number>();
  const rooms: RoomSpace[] = rawRooms.map((room) => {
    const insideIdx = readableTexts.findIndex(
      (t, idx) => !usedTextIdx.has(idx) && pointInRoomPolygon(t.pos, room.polygon)
    );
    if (insideIdx !== -1) {
      usedTextIdx.add(insideIdx);
      return { ...room, name: readableTexts[insideIdx].text };
    }
    const c = polygonCentroid(room.polygon);
    let nearest = -1;
    let bestD = 1.2;
    readableTexts.forEach((t, idx) => {
      if (usedTextIdx.has(idx)) return;
      const d = distance2D(c, t.pos);
      if (d < bestD) {
        bestD = d;
        nearest = idx;
      }
    });
    if (nearest !== -1) {
      usedTextIdx.add(nearest);
      return { ...room, name: readableTexts[nearest].text };
    }
    return room;
  });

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
