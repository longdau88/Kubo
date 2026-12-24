import type { KuboProject, PhaseFilter, SiteMasterplan } from '../schema/kuboSchema';
import { getInfraDeviceSpec, polylineLength } from '../site/siteInfraCatalog';
import { polygonCentroid } from '../geometry/geometryEngine';

function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number): string {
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
 * Exports a Site Masterplan (Zones, Roads, Fences, ELV Devices + FOV, Cable Routes, Site Pins)
 * to an AutoCAD R12 ASCII .DXF file with clean per-system CAD layers.
 */
export function exportSiteMasterplanToDXF(
  project: KuboProject,
  site: SiteMasterplan,
  phaseFilter: PhaseFilter = 'all'
): string {
  const scale = project.displayUnit === 'mm' ? 1000 : 1;
  const entities: string[] = [];

  // 1. Zones / Buildings
  for (const zone of site.zones) {
    if (phaseFilter !== 'all' && zone.phase !== phaseFilter) continue;
    if (zone.polygon.length < 2) continue;
    for (let i = 0; i < zone.polygon.length; i++) {
      const a = zone.polygon[i];
      const b = zone.polygon[(i + 1) % zone.polygon.length];
      entities.push(dxfLine('KUBO_SITE_ZONES', a.x * scale, a.y * scale, b.x * scale, b.y * scale));
    }
    const c = polygonCentroid(zone.polygon);
    entities.push(
      dxfText(
        'KUBO_SITE_LABELS',
        c.x * scale,
        c.y * scale,
        1.2 * scale,
        `${zone.code} - ${zone.name}`
      )
    );
  }

  // 2. Roads & Fences
  for (const path of site.paths ?? []) {
    if (phaseFilter !== 'all' && path.phase !== phaseFilter) continue;
    if (path.points.length < 2) continue;
    const layer = path.type === 'road' ? 'KUBO_SITE_ROADS' : 'KUBO_SITE_FENCES';
    const count = path.closed ? path.points.length : path.points.length - 1;
    for (let i = 0; i < count; i++) {
      const a = path.points[i];
      const b = path.points[(i + 1) % path.points.length];
      entities.push(dxfLine(layer, a.x * scale, a.y * scale, b.x * scale, b.y * scale));
    }
  }

  // 3. ELV Devices & Camera FOV Cones
  for (const dev of site.devices) {
    if (phaseFilter !== 'all' && dev.phase !== phaseFilter) continue;
    const spec = getInfraDeviceSpec(dev.type);
    const layer =
      spec.category === 'camera'
        ? 'KUBO_SITE_CAMERAS'
        : spec.category === 'cabinet'
          ? 'KUBO_SITE_CABINETS'
          : spec.category === 'sensor' || spec.category === 'rfid'
            ? 'KUBO_SITE_SENSORS'
            : 'KUBO_SITE_CIVIL';

    const r = (spec.category === 'cabinet' ? 0.9 : 0.6) * scale;
    entities.push(dxfCircle(layer, dev.position.x * scale, dev.position.y * scale, r));
    entities.push(
      dxfText(
        'KUBO_SITE_LABELS',
        (dev.position.x + 0.8) * scale,
        (dev.position.y - 0.8) * scale,
        0.75 * scale,
        `${dev.code}${dev.deployment?.ipAddress ? ` (${dev.deployment.ipAddress})` : ''}`
      )
    );

    if (spec.hasFov) {
      const fovDeg = dev.fovDeg ?? spec.defaultFovDeg ?? 75;
      const fovRange = dev.fovRange ?? spec.defaultFovRange ?? 24;
      const halfRad = ((fovDeg * Math.PI) / 180) / 2;
      const a1 = dev.rotation - halfRad;
      const a2 = dev.rotation + halfRad;
      const p1x = (dev.position.x + Math.cos(a1) * fovRange) * scale;
      const p1y = (dev.position.y + Math.sin(a1) * fovRange) * scale;
      const p2x = (dev.position.x + Math.cos(a2) * fovRange) * scale;
      const p2y = (dev.position.y + Math.sin(a2) * fovRange) * scale;
      entities.push(dxfLine('KUBO_SITE_FOV', dev.position.x * scale, dev.position.y * scale, p1x, p1y));
      entities.push(dxfLine('KUBO_SITE_FOV', dev.position.x * scale, dev.position.y * scale, p2x, p2y));
      entities.push(dxfLine('KUBO_SITE_FOV', p1x, p1y, p2x, p2y));
    }
  }

  // 4. Cable Routes
  for (const route of site.routes) {
    if (phaseFilter !== 'all' && route.phase !== phaseFilter) continue;
    if (route.points.length < 2) continue;
    const layer =
      route.type === 'fiber_optic'
        ? 'KUBO_SITE_FIBER'
        : route.type === 'cat6_utp'
          ? 'KUBO_SITE_UTP'
          : route.type === 'power_cable'
            ? 'KUBO_SITE_POWER'
            : 'KUBO_SITE_CONTROL';
    for (let i = 0; i < route.points.length - 1; i++) {
      const a = route.points[i];
      const b = route.points[i + 1];
      entities.push(dxfLine(layer, a.x * scale, a.y * scale, b.x * scale, b.y * scale));
    }
    const mid = route.points[Math.floor(route.points.length / 2)];
    const len = polylineLength(route.points);
    entities.push(
      dxfText(
        'KUBO_SITE_LABELS',
        mid.x * scale,
        mid.y * scale,
        0.65 * scale,
        `${route.code} (${len.toFixed(1)}m)`
      )
    );
  }

  // 5. Site Pins
  for (const pin of site.pins) {
    entities.push(
      dxfCircle('KUBO_SITE_PINS', pin.position.x * scale, pin.position.y * scale, 0.5 * scale)
    );
    entities.push(
      dxfText(
        'KUBO_SITE_PINS',
        (pin.position.x + 0.6) * scale,
        pin.position.y * scale,
        0.6 * scale,
        `[${pin.severity.toUpperCase()}] ${pin.title}`
      )
    );
  }

  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1009',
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
