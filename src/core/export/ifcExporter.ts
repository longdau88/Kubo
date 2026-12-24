import type { KuboProject } from '../schema/kuboSchema';
import { wallAngle, wallLength } from '../geometry/geometryEngine';
import { getCableTrayPath3D } from '../mep/cableTrayCatalog';

const IFC_B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

function generateIfcGuid(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let out = '';
  let state = hash >>> 0;
  for (let i = 0; i < 22; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out += IFC_B64[state % 64];
  }
  return out;
}

function ifcStr(raw: string): string {
  // ASCII-safe STEP string encoding
  const clean = raw.replace(/'/g, "''").replace(/[\r\n]+/g, ' ');
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      out += clean[i];
    } else {
      out += `\\X2\\${code.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`;
    }
  }
  return `'${out}'`;
}

/**
 * Generates an OpenBIM IFC4 (ISO-10303-21 STEP) file from a KuboProject,
 * mapping Floors -> IFCBUILDINGSTOREY, Walls -> IFCWALLSTANDARDCASE,
 * Openings -> IFCDOOR/IFCWINDOW, Columns/Beams -> IFCCOLUMN/IFCBEAM,
 * Cable Trays -> IFCCABLECARRIERSEGMENT, Equipment/Furniture -> IFCFURNISHINGELEMENT.
 */
export function exportProjectToIFC(project: KuboProject): string {
  let nextId = 1;
  const lines: string[] = [];
  const emit = (body: string): number => {
    const id = nextId++;
    lines.push(`#${id}=${body};`);
    return id;
  };

  const nowIso = new Date().toISOString().replace(/\.\d+Z$/, '');
  const ts = Math.floor(Date.now() / 1000);

  // Owner History & Units
  const person = emit(`IFCPERSON($,'Kubo','Engineer',$,$,$,$,$)`);
  const org = emit(`IFCORGANIZATION($,'Kubo Studio',$,$,$)`);
  const personOrg = emit(`IFCPERSONANDORGANIZATION(#${person},#${org},$)`);
  const app = emit(`IFCAPPLICATION(#${org},'1.0','Kubo Studio BIM-lite','KUBO')`);
  const ownerHistory = emit(
    `IFCOWNERHISTORY(#${personOrg},#${app},$,.ADDED.,$,$,$,${ts})`
  );

  const lengthUnit = emit(`IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`);
  const areaUnit = emit(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`);
  const volumeUnit = emit(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`);
  const unitAssign = emit(`IFCUNITASSIGNMENT((#${lengthUnit},#${areaUnit},#${volumeUnit}))`);

  const originPt = emit(`IFCCARTESIANPOINT((0.,0.,0.))`);
  const dirZ = emit(`IFCDIRECTION((0.,0.,1.))`);
  const dirX = emit(`IFCDIRECTION((1.,0.,0.))`);
  const worldAxis = emit(`IFCAXIS2PLACEMENT3D(#${originPt},#${dirZ},#${dirX})`);
  const geomCtx = emit(
    `IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.0E-5,#${worldAxis},$)`
  );
  const bodySubCtx = emit(
    `IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#${geomCtx},$,.MODEL_VIEW.,$)`
  );

  const projectId = emit(
    `IFCPROJECT('${generateIfcGuid(project.id)}',#${ownerHistory},${ifcStr(project.name)},${ifcStr(project.address)},$,$,$,(#${geomCtx}),#${unitAssign})`
  );

  const sitePlacement = emit(`IFCLOCALPLACEMENT($,#${worldAxis})`);
  const siteId = emit(
    `IFCSITE('${generateIfcGuid(`${project.id}-site`)}',#${ownerHistory},${ifcStr(project.site?.title || 'Kubo Site')},$,$,#${sitePlacement},$,$,.ELEMENT.,$,$,$,$,$)`
  );
  emit(
    `IFCRELAGGREGATES('${generateIfcGuid('rel-proj-site')}',#${ownerHistory},$,$,#${projectId},(#${siteId}))`
  );

  const bldPlacement = emit(`IFCLOCALPLACEMENT(#${sitePlacement},#${worldAxis})`);
  const buildingId = emit(
    `IFCBUILDING('${generateIfcGuid(`${project.id}-bld`)}',#${ownerHistory},${ifcStr(project.name)},${ifcStr(project.clientName)},$,#${bldPlacement},$,$,.ELEMENT.,$,$,$)`
  );
  emit(
    `IFCRELAGGREGATES('${generateIfcGuid('rel-site-bld')}',#${ownerHistory},$,$,#${siteId},(#${buildingId}))`
  );

  const createBoxRep = (
    widthX: number,
    depthY: number,
    heightZ: number
  ): number => {
    const profileOrigin = emit(`IFCCARTESIANPOINT((0.,0.))`);
    const profileAxis = emit(`IFCAXIS2PLACEMENT2D(#${profileOrigin},$)`);
    const profile = emit(
      `IFCRECTANGLEPROFILEDEF(.AREA.,$,#${profileAxis},${Math.max(0.01, widthX).toFixed(4)},${Math.max(0.01, depthY).toFixed(4)})`
    );
    const solid = emit(
      `IFCEXTRUDEDAREASOLID(#${profile},#${worldAxis},#${dirZ},${Math.max(0.01, heightZ).toFixed(4)})`
    );
    const shapeRep = emit(
      `IFCSHAPEREPRESENTATION(#${bodySubCtx},'Body','SweptSolid',(#${solid}))`
    );
    return emit(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${shapeRep}))`);
  };

  const createLocalPlacement = (
    parentPlacement: number,
    x: number,
    y: number,
    z: number,
    rotRad = 0
  ): number => {
    const pt = emit(
      `IFCCARTESIANPOINT((${x.toFixed(4)},${(-y).toFixed(4)},${z.toFixed(4)}))`
    );
    const dx = Math.cos(-rotRad);
    const dy = Math.sin(-rotRad);
    const refDir = emit(`IFCDIRECTION((${dx.toFixed(6)},${dy.toFixed(6)},0.))`);
    const axis = emit(`IFCAXIS2PLACEMENT3D(#${pt},#${dirZ},#${refDir})`);
    return emit(`IFCLOCALPLACEMENT(#${parentPlacement},#${axis})`);
  };

  const storeyIds: number[] = [];

  project.floors.forEach((floor, fIdx) => {
    const storeyPlacement = createLocalPlacement(bldPlacement, 0, 0, floor.elevation, 0);
    const storeyId = emit(
      `IFCBUILDINGSTOREY('${generateIfcGuid(floor.id)}',#${ownerHistory},${ifcStr(floor.name)},$,$,#${storeyPlacement},$,$,.ELEMENT.,${floor.elevation.toFixed(4)})`
    );
    storeyIds.push(storeyId);

    const containedElements: number[] = [];

    // 1. Walls
    for (const wall of floor.walls) {
      const len = wallLength(wall);
      if (len < 0.02) continue;
      const mx = (wall.start.x + wall.end.x) / 2;
      const my = (wall.start.y + wall.end.y) / 2;
      const angle = wallAngle(wall);
      const placement = createLocalPlacement(storeyPlacement, mx, my, 0, angle);
      const shape = createBoxRep(len, wall.thickness, wall.height);
      const wallId = emit(
        `IFCWALLSTANDARDCASE('${generateIfcGuid(wall.id)}',#${ownerHistory},${ifcStr(`Wall_${wall.id.slice(0, 6)}`)},${ifcStr(`Phase:${wall.phase}`)},$,#${placement},#${shape},$,$)`
      );
      containedElements.push(wallId);
    }

    // 2. Doors & Windows
    const wallsById = new Map(floor.walls.map((w) => [w.id, w]));
    for (const op of floor.openings) {
      const wall = wallsById.get(op.wallId);
      if (!wall) continue;
      const len = wallLength(wall);
      if (len < 0.05) continue;
      const t = op.offsetFromStart / len;
      const cx = wall.start.x + (wall.end.x - wall.start.x) * t;
      const cy = wall.start.y + (wall.end.y - wall.start.y) * t;
      const angle = wallAngle(wall);
      const placement = createLocalPlacement(storeyPlacement, cx, cy, op.sillHeight, angle);
      const shape = createBoxRep(op.width, wall.thickness + 0.04, op.height);
      const cls = op.type === 'window' ? 'IFCWINDOW' : 'IFCDOOR';
      const opId = emit(
        `${cls}('${generateIfcGuid(op.id)}',#${ownerHistory},${ifcStr(op.label || op.type)},$,$,#${placement},#${shape},$,${op.height.toFixed(4)},${op.width.toFixed(4)})`
      );
      containedElements.push(opId);
    }

    // 3. Structures (Columns / Beams / Shafts)
    for (const st of floor.structures ?? []) {
      const placement = createLocalPlacement(
        storeyPlacement,
        st.position.x,
        st.position.y,
        st.elevationOffset,
        st.rotation
      );
      const shape = createBoxRep(st.width, st.depth, st.height);
      const cls = st.type === 'beam' ? 'IFCBEAM' : 'IFCCOLUMN';
      const stId = emit(
        `${cls}('${generateIfcGuid(st.id)}',#${ownerHistory},${ifcStr(st.name)},$,$,#${placement},#${shape},$,$)`
      );
      containedElements.push(stId);
    }

    // 4. Cable Trays
    for (const tray of floor.cableTrays ?? []) {
      const pts = getCableTrayPath3D(tray);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 0.05) continue;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const mz = (a.z + b.z) / 2;
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const placement = createLocalPlacement(storeyPlacement, mx, my, mz, ang);
        const shape = createBoxRep(segLen, tray.width, tray.height);
        const segId = emit(
          `IFCCABLECARRIERSEGMENT('${generateIfcGuid(`${tray.id}-${i}`)}',#${ownerHistory},${ifcStr(tray.name)},$,$,#${placement},#${shape},$,.CABLETRAYSEGMENT.)`
        );
        containedElements.push(segId);
      }
    }

    // 5. Furniture & MEP Equipment
    for (const furn of floor.furniture ?? []) {
      const placement = createLocalPlacement(
        storeyPlacement,
        furn.position.x,
        furn.position.y,
        furn.elevationOffset ?? 0,
        furn.rotation
      );
      const shape = createBoxRep(furn.width, furn.depth, furn.height);
      const furnId = emit(
        `IFCFURNISHINGELEMENT('${generateIfcGuid(furn.id)}',#${ownerHistory},${ifcStr(furn.name)},${ifcStr(furn.deployment?.ipAddress || furn.category)},$,#${placement},#${shape},$)`
      );
      containedElements.push(furnId);
    }

    if (containedElements.length > 0) {
      const refs = containedElements.map((id) => `#${id}`).join(',');
      emit(
        `IFCRELCONTAINEDINSPATIALSTRUCTURE('${generateIfcGuid(`rel-storey-${fIdx}`)}',#${ownerHistory},$,$,(${refs}),#${storeyId})`
      );
    }
  });

  if (storeyIds.length > 0) {
    emit(
      `IFCRELAGGREGATES('${generateIfcGuid('rel-bld-storeys')}',#${ownerHistory},$,$,#${buildingId},(${storeyIds.map((id) => `#${id}`).join(',')}))`
    );
  }

  return [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');`,
    `FILE_NAME(${ifcStr(`${project.name}.ifc`)},'${nowIso}',('Kubo Studio'),('Kubo BIM-lite'),'Kubo IFC4 Exporter','Kubo Studio','');`,
    `FILE_SCHEMA(('IFC4'));`,
    'ENDSEC;',
    'DATA;',
    ...lines,
    'ENDSEC;',
    'END-ISO-10303-21;',
  ].join('\n');
}
