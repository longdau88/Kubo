import type { FloorLevel, KuboProject, PhaseFilter } from '../schema/kuboSchema';
import { polygonArea, polygonCentroid, wallAngle, wallLength } from '../geometry/geometryEngine';

function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number): string {
  // Invert Y so AutoCAD Y-up matches 2D screen plan cleanly
  return [
    '0',
    'LINE',
    '8',
    layer,
    '10',
    x1.toFixed(4),
    '20',
    (-y1).toFixed(4),
    '30',
    '0.0',
    '11',
    x2.toFixed(4),
    '21',
    (-y2).toFixed(4),
    '31',
    '0.0',
  ].join('\n');
}

function dxfCircle(layer: string, cx: number, cy: number, radius: number): string {
  return [
    '0',
    'CIRCLE',
    '8',
    layer,
    '10',
    cx.toFixed(4),
    '20',
    (-cy).toFixed(4),
    '30',
    '0.0',
    '40',
    radius.toFixed(4),
  ].join('\n');
}

function dxfText(layer: string, x: number, y: number, height: number, text: string): string {
  // Strip non-ASCII fallback safely or keep readable ASCII/Unicode text
  return [
    '0',
    'TEXT',
    '8',
    layer,
    '10',
    x.toFixed(4),
    '20',
    (-y).toFixed(4),
    '30',
    '0.0',
    '40',
    height.toFixed(3),
    '1',
    text.replace(/[\r\n]+/g, ' '),
  ].join('\n');
}

/**
 * Generates an AutoCAD-compatible DXF (R12 ASCII) file in meters (or mm scaled).
 */
export function exportFloorToDXF(
  project: KuboProject,
  floor: FloorLevel,
  phaseFilter: PhaseFilter = 'all'
): string {
  const scale = project.displayUnit === 'mm' ? 1000 : 1;
  const entities: string[] = [];

  const visibleWalls = floor.walls.filter((w) => phaseFilter === 'all' || w.phase === phaseFilter);
  const visibleWallIds = new Set(visibleWalls.map((w) => w.id));

  // 1. Walls as architectural double-lines + end caps
  for (const wall of visibleWalls) {
    const angle = wallAngle(wall);
    const nx = -Math.sin(angle) * (wall.thickness / 2);
    const ny = Math.cos(angle) * (wall.thickness / 2);

    const p1x = (wall.start.x + nx) * scale;
    const p1y = (wall.start.y + ny) * scale;
    const p2x = (wall.end.x + nx) * scale;
    const p2y = (wall.end.y + ny) * scale;

    const p3x = (wall.end.x - nx) * scale;
    const p3y = (wall.end.y - ny) * scale;
    const p4x = (wall.start.x - nx) * scale;
    const p4y = (wall.start.y - ny) * scale;

    const layer =
      wall.phase === 'new'
        ? 'KUBO_WALL_NEW'
        : wall.phase === 'demolish'
          ? 'KUBO_WALL_DEMOLISH'
          : 'KUBO_WALL_EXISTING';
    entities.push(dxfLine(layer, p1x, p1y, p2x, p2y));
    entities.push(dxfLine(layer, p4x, p4y, p3x, p3y));
    entities.push(dxfLine(layer, p1x, p1y, p4x, p4y));
    entities.push(dxfLine(layer, p2x, p2y, p3x, p3y));

    // Dimension label at midpoint
    const midX = ((wall.start.x + wall.end.x) / 2) * scale;
    const midY = ((wall.start.y + wall.end.y) / 2) * scale;
    const lenVal = wallLength(wall) * scale;
    const label = project.displayUnit === 'mm' ? `${Math.round(lenVal)}mm` : `${lenVal.toFixed(2)}m`;
    entities.push(dxfText('KUBO_DIM', midX, midY, 0.16 * scale, label));
  }

  // 2. Openings (doors & windows)
  for (const op of floor.openings) {
    if (!visibleWallIds.has(op.wallId)) continue;
    const wall = floor.walls.find((w) => w.id === op.wallId);
    if (!wall) continue;
    const angle = wallAngle(wall);
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const nx = -uy * (wall.thickness / 2);
    const ny = ux * (wall.thickness / 2);

    const cStart = op.offsetFromStart - op.width / 2;
    const cEnd = op.offsetFromStart + op.width / 2;

    const ax = (wall.start.x + ux * cStart) * scale;
    const ay = (wall.start.y + uy * cStart) * scale;
    const bx = (wall.start.x + ux * cEnd) * scale;
    const by = (wall.start.y + uy * cEnd) * scale;

    const layer = op.type === 'door' ? 'KUBO_DOORS' : 'KUBO_WINDOWS';
    entities.push(dxfLine(layer, ax, ay, bx, by));
    entities.push(
      dxfLine(layer, ax + nx * scale, ay + ny * scale, ax - nx * scale, ay - ny * scale)
    );
    entities.push(
      dxfLine(layer, bx + nx * scale, by + ny * scale, bx - nx * scale, by - ny * scale)
    );
  }

  // 3. Room labels & area (omit when inspecting demolition-only scope)
  if (phaseFilter !== 'demolish') {
    for (const room of floor.rooms) {
      const c = polygonCentroid(room.polygon);
      const area = polygonArea(room.polygon);
      entities.push(
        dxfText('KUBO_ROOMS', c.x * scale, c.y * scale, 0.22 * scale, `${room.name} (${area.toFixed(2)} m2)`)
      );
    }
  }

  // 4. Site pins
  for (const pin of floor.pins) {
    entities.push(dxfCircle('KUBO_PINS', pin.position.x * scale, pin.position.y * scale, 0.15 * scale));
    entities.push(
      dxfText(
        'KUBO_PINS',
        (pin.position.x + 0.2) * scale,
        pin.position.y * scale,
        0.14 * scale,
        `[${pin.category}] ${pin.title}`
      )
    );
  }

  // 5. Furniture footprints
  for (const item of floor.furniture ?? []) {
    if (phaseFilter !== 'all' && item.phase !== phaseFilter) continue;
    const cos = Math.cos(item.rotation);
    const sin = Math.sin(item.rotation);
    const hw = item.width / 2;
    const hd = item.depth / 2;
    const localCorners: Array<[number, number]> = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
    const pts = localCorners.map(([lx, ly]) => [
      (item.position.x + lx * cos - ly * sin) * scale,
      (item.position.y + lx * sin + ly * cos) * scale,
    ]);
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % 4];
      entities.push(dxfLine('KUBO_FURNITURE', ax, ay, bx, by));
    }
    entities.push(
      dxfText('KUBO_FURNITURE', item.position.x * scale, item.position.y * scale, 0.13 * scale, item.name)
    );
  }

  // 6. Structural elements (Columns, Beams, Technical Shafts)
  for (const st of floor.structures ?? []) {
    if (phaseFilter !== 'all' && st.phase !== phaseFilter) continue;
    const layer =
      st.type === 'column'
        ? 'KUBO_COLUMNS'
        : st.type === 'beam'
          ? 'KUBO_BEAMS'
          : 'KUBO_SHAFTS';

    if (st.shape === 'round') {
      entities.push(
        dxfCircle(layer, st.position.x * scale, st.position.y * scale, (Math.max(st.width, st.depth) / 2) * scale)
      );
    } else {
      const cos = Math.cos(st.rotation);
      const sin = Math.sin(st.rotation);
      const hw = st.width / 2;
      const hd = st.depth / 2;
      const localCorners: Array<[number, number]> = [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ];
      const pts = localCorners.map(([lx, ly]) => [
        (st.position.x + lx * cos - ly * sin) * scale,
        (st.position.y + lx * sin + ly * cos) * scale,
      ]);
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % 4];
        entities.push(dxfLine(layer, ax, ay, bx, by));
      }
      // X-cross inside shaft or column
      if (st.type === 'shaft' || st.type === 'column') {
        entities.push(dxfLine(layer, pts[0][0], pts[0][1], pts[2][0], pts[2][1]));
        entities.push(dxfLine(layer, pts[1][0], pts[1][1], pts[3][0], pts[3][1]));
      }
    }
    entities.push(
      dxfText(layer, st.position.x * scale, st.position.y * scale, 0.12 * scale, st.name)
    );
  }

  // 7. Indoor MEP / ELV Cable Trays (double-line width + drop terminals)
  for (const tray of floor.cableTrays ?? []) {
    if (phaseFilter !== 'all' && tray.phase !== phaseFilter) continue;
    const layer =
      tray.type === 'elv_mesh'
        ? 'KUBO_CABLE_TRAY_ELV'
        : tray.type === 'power_trunk'
          ? 'KUBO_CABLE_TRAY_POWER'
          : 'KUBO_CABLE_TRAY';
    const hw = tray.width / 2;
    for (let i = 0; i < tray.points.length - 1; i++) {
      const a = tray.points[i];
      const b = tray.points[i + 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const nx = -Math.sin(ang) * hw;
      const ny = Math.cos(ang) * hw;
      entities.push(dxfLine(layer, (a.x + nx) * scale, (a.y + ny) * scale, (b.x + nx) * scale, (b.y + ny) * scale));
      entities.push(dxfLine(layer, (a.x - nx) * scale, (a.y - ny) * scale, (b.x - nx) * scale, (b.y - ny) * scale));
      entities.push(dxfLine(layer, a.x * scale, a.y * scale, b.x * scale, b.y * scale));
    }
    for (const drop of tray.drops ?? []) {
      entities.push(dxfCircle(layer, drop.position.x * scale, drop.position.y * scale, Math.max(0.06, hw * 0.8) * scale));
    }
    if (tray.points.length >= 2) {
      const midX = ((tray.points[0].x + tray.points[1].x) / 2) * scale;
      const midY = ((tray.points[0].y + tray.points[1].y) / 2) * scale;
      entities.push(dxfText(layer, midX, midY, 0.12 * scale, `${tray.name} (Z=+${tray.elevation.toFixed(2)}m)`));
    }
  }

  // 7b. User-Drawn Modular Raised Technical Floor Zones
  for (const rf of floor.raisedFloors ?? []) {
    if (phaseFilter !== 'all' && rf.phase !== phaseFilter) continue;
    if (rf.polygon.length < 3) continue;
    for (let i = 0; i < rf.polygon.length; i++) {
      const a = rf.polygon[i];
      const b = rf.polygon[(i + 1) % rf.polygon.length];
      entities.push(dxfLine('KUBO_RAISED_FLOOR', a.x * scale, a.y * scale, b.x * scale, b.y * scale));
    }
    const c = polygonCentroid(rf.polygon);
    const area = polygonArea(rf.polygon);
    entities.push(
      dxfText(
        'KUBO_RAISED_FLOOR',
        c.x * scale,
        c.y * scale,
        0.13 * scale,
        `${rf.name} (${area.toFixed(2)} m2)`
      )
    );
  }

  const insUnitsCode = project.displayUnit === 'mm' ? '4' : '6';

  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1009',
    '9',
    '$INSUNITS',
    '70',
    insUnitsCode,
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
    ...entities,
    '0',
    'ENDSEC',
    '0',
    'EOF',
  ].join('\n');
}
