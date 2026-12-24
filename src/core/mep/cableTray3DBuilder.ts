import * as THREE from 'three';
import type { CableTrayElement, Point2D, RaisedFloorZone, RoomSpace } from '../schema/kuboSchema';
import {
  getCableTrayPath3D,
  getCableTrayPreset,
  getCableTrayStraightJoints,
} from './cableTrayCatalog';

interface BuildTrayOptions {
  ceilingHeight: number;
  isSelected?: boolean;
  opacityOverride?: number;
}

function getCableTrayFrame(tangent: THREE.Vector3, planRotationDegrees?: number): THREE.Matrix4 {
  const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
  if (side.lengthSq() < 1e-6) {
    side.set(0, 0, 1);
    if (planRotationDegrees !== undefined && Number.isFinite(planRotationDegrees)) {
      // Plan 2D (x, y) maps to 3D (X, Z), so +deg in plan equals -deg around Three.js +Y axis.
      side.applyAxisAngle(new THREE.Vector3(0, 1, 0), -(planRotationDegrees * Math.PI) / 180);
    }
  } else {
    side.normalize();
  }
  const up = side.clone().cross(tangent).normalize();
  return new THREE.Matrix4().makeBasis(tangent, up, side);
}

/**
 * Builds a realistic 3D Cable Tray / Wire-Mesh Basket assembly:
 * - Solid steel U-channel trunking (Power / Heavy / Underfloor) OR wire-mesh basket with rungs (ELV)
 * - Ceiling threaded hanger rods (for overhead trays) OR floor pedestals (for underfloor trays)
 * - Vertical drop-down chutes/elbows connecting tray into Racks / Panels / UPS
 */
export function buildCableTray3DGroup(
  tray: CableTrayElement,
  options: BuildTrayOptions
): THREE.Group {
  const { ceilingHeight, isSelected = false, opacityOverride } = options;
  const group = new THREE.Group();
  if (!tray.points || tray.points.length < 2) return group;

  const preset = getCableTrayPreset(tray.type);
  const isMesh = tray.isMesh ?? preset.isMesh;
  const isDemolish = tray.phase === 'demolish';
  const baseOpacity = isDemolish ? 0.42 : 1;
  const finalOpacity =
    opacityOverride !== undefined ? Math.min(baseOpacity, opacityOverride) : baseOpacity;
  const transparent = finalOpacity < 0.99;

  const mainColor = isSelected
    ? new THREE.Color(0x3b82f6)
    : isDemolish
      ? new THREE.Color(0xf43f5e)
      : new THREE.Color(tray.color || preset.defaultColor);

  const trayMat = new THREE.MeshStandardMaterial({
    color: mainColor,
    roughness: isMesh ? 0.32 : 0.45,
    metalness: isMesh ? 0.65 : 0.4,
    transparent,
    opacity: finalOpacity,
    emissive: isSelected ? new THREE.Color(0x1d4ed8) : mainColor,
    emissiveIntensity: isSelected ? 0.35 : 0.08,
  });

  const rodMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.4,
    metalness: 0.75,
    transparent,
    opacity: finalOpacity * 0.85,
  });

  const wallT = Math.min(0.014, tray.width * 0.08);
  const baseY = tray.elevation;
  const path = getCableTrayPath3D(tray);

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const start = new THREE.Vector3(a.x, a.z, a.y);
    const end = new THREE.Vector3(b.x, b.z, b.y);
    const direction = end.clone().sub(start);
    const segLen = direction.length();
    if (segLen < 0.02) continue;

    const tangent = direction.normalize();
    const verticalRun = Math.abs(tangent.y) > 0.7;
    const frame = getCableTrayFrame(tangent, tray.planRotationDegrees);

    const segGroup = new THREE.Group();
    segGroup.position.copy(start).add(end).multiplyScalar(0.5);
    segGroup.quaternion.setFromRotationMatrix(frame);

    if (isMesh) {
      // ELV Wire-Mesh Basket: longitudinal side rails + bottom rails + cross rungs every 0.14m
      const railR = 0.006;
      const railGeo = new THREE.BoxGeometry(segLen, railR * 2, railR * 2);
      const halfW = tray.width / 2;

      // Top & bottom side rails
      for (const sz of [-halfW, halfW]) {
        const bottomRail = new THREE.Mesh(railGeo, trayMat);
        bottomRail.position.set(0, railR, sz);
        segGroup.add(bottomRail);

        const topRail = new THREE.Mesh(railGeo, trayMat);
        topRail.position.set(0, tray.height, sz);
        segGroup.add(topRail);
      }

      // 2 inner bottom longitudinal wires
      for (const sz of [-halfW * 0.35, halfW * 0.35]) {
        const innerRail = new THREE.Mesh(railGeo, trayMat);
        innerRail.position.set(0, railR, sz);
        segGroup.add(innerRail);
      }

      // Translucent green base strip so wire-mesh reads crisply from bird's-eye 3D view
      const baseStripMat = new THREE.MeshStandardMaterial({
        color: mainColor,
        roughness: 0.5,
        metalness: 0.3,
        transparent: true,
        opacity: finalOpacity * 0.42,
      });
      const baseStrip = new THREE.Mesh(
        new THREE.BoxGeometry(segLen, 0.008, tray.width - 0.01),
        baseStripMat
      );
      baseStrip.position.y = 0.006;
      segGroup.add(baseStrip);

      // Transverse U-rungs along the length
      const rungSpacing = 0.16;
      const rungCount = Math.max(2, Math.floor(segLen / rungSpacing));
      const bottomRungGeo = new THREE.BoxGeometry(0.008, 0.008, tray.width);
      const sideRungGeo = new THREE.BoxGeometry(0.008, tray.height, 0.008);
      for (let r = 0; r <= rungCount; r++) {
        const lx = -segLen / 2 + (r / rungCount) * segLen;
        const br = new THREE.Mesh(bottomRungGeo, trayMat);
        br.position.set(lx, 0.006, 0);
        segGroup.add(br);

        for (const sz of [-halfW, halfW]) {
          const sr = new THREE.Mesh(sideRungGeo, trayMat);
          sr.position.set(lx, tray.height / 2, sz);
          segGroup.add(sr);
        }
      }
    } else {
      // Solid steel U-channel Power / Heavy / Underfloor Cable Trunking
      const bottomMesh = new THREE.Mesh(
        new THREE.BoxGeometry(segLen + tray.width * 0.35, wallT, tray.width),
        trayMat
      );
      bottomMesh.position.y = wallT / 2;
      bottomMesh.castShadow = !transparent;
      bottomMesh.receiveShadow = true;
      segGroup.add(bottomMesh);

      const sideGeo = new THREE.BoxGeometry(segLen + tray.width * 0.35, tray.height, wallT);
      for (const side of [-1, 1]) {
        const sideMesh = new THREE.Mesh(sideGeo, trayMat);
        sideMesh.position.set(0, tray.height / 2, side * (tray.width / 2 - wallT / 2));
        sideMesh.castShadow = !transparent;
        segGroup.add(sideMesh);
      }

      // Inner cable fill hint (subtle darker strip inside trunking)
      const innerCable = new THREE.Mesh(
        new THREE.BoxGeometry(segLen, tray.height * 0.38, Math.max(0.02, tray.width - wallT * 2.5)),
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          roughness: 0.85,
          transparent,
          opacity: finalOpacity * 0.85,
        })
      );
      innerCable.position.y = wallT + tray.height * 0.2;
      segGroup.add(innerCable);
    }

    // Ceiling suspension hanger rods (for overhead segments) or support feet (for underfloor segments)
    const segY = (a.z + b.z) / 2;
    const segUnderfloor = segY < 0.35;
    const hangerSpacing = 1.4;
    const hangerCount = Math.max(1, Math.floor(segLen / hangerSpacing));
    for (let hIdx = 0; hIdx < hangerCount; hIdx++) {
      const t = (hIdx + 0.5) / hangerCount;
      const lx = -segLen / 2 + t * segLen;

      if (!verticalRun && !segUnderfloor && ceilingHeight > segY + tray.height + 0.08) {
        const rodH = ceilingHeight - segY;
        const rodGeo = new THREE.CylinderGeometry(0.005, 0.005, rodH, 6);
        for (const side of [-1, 1]) {
          const rod = new THREE.Mesh(rodGeo, rodMat);
          rod.position.set(lx, rodH / 2, side * (tray.width / 2 + 0.01));
          segGroup.add(rod);
        }
        // Unistrut crossbar underneath tray
        const strut = new THREE.Mesh(
          new THREE.BoxGeometry(0.03, 0.02, tray.width + 0.05),
          rodMat
        );
        strut.position.set(lx, -0.01, 0);
        segGroup.add(strut);
      } else if (!verticalRun && segUnderfloor && segY > 0.015) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.009, 0.012, segY, 8),
          rodMat
        );
        leg.position.set(lx, -segY / 2, 0);
        segGroup.add(leg);
      }
    }

    group.add(segGroup);
  }

  const straightJoints = getCableTrayStraightJoints(tray);
  if (straightJoints.length > 0) {
    const plateThickness = Math.min(0.006, Math.max(0.003, tray.height * 0.1));
    const bandLength = Math.max(0.025, Math.min(0.06, tray.width * 0.2));
    const jointMat = new THREE.MeshStandardMaterial({
      color: isSelected ? 0x93c5fd : 0xcbd5e1,
      roughness: 0.35,
      metalness: 0.78,
      transparent,
      opacity: finalOpacity,
    });
    const sidePlateGeo = new THREE.BoxGeometry(bandLength, tray.height, plateThickness);
    const bottomPlateGeo = new THREE.BoxGeometry(
      bandLength,
      plateThickness,
      tray.width + plateThickness * 2
    );

    for (const joint of straightJoints) {
      const jointGroup = new THREE.Group();
      jointGroup.position.set(joint.point.x, joint.point.z, joint.point.y);
      const tangent = new THREE.Vector3(joint.tangent.x, joint.tangent.z, joint.tangent.y);
      jointGroup.quaternion.setFromRotationMatrix(
        getCableTrayFrame(tangent, tray.planRotationDegrees)
      );

      for (const side of [-1, 1]) {
        const plate = new THREE.Mesh(sidePlateGeo, jointMat);
        plate.position.set(
          0,
          tray.height / 2,
          side * (tray.width / 2 + plateThickness / 2)
        );
        plate.castShadow = !transparent;
        jointGroup.add(plate);
      }

      const bottomPlate = new THREE.Mesh(bottomPlateGeo, jointMat);
      bottomPlate.position.y = plateThickness / 2;
      bottomPlate.castShadow = !transparent;
      jointGroup.add(bottomPlate);
      jointGroup.userData = { kuboType: 'cable_tray', kuboId: tray.id, isStraightJoint: true };
      group.add(jointGroup);
    }
  }

  // Corner junction boxes so 90° elbows look crisp & solid
  for (let i = 1; i < path.length - 1; i++) {
    const pt = path[i];
    const corner = new THREE.Mesh(
      new THREE.BoxGeometry(tray.width * 1.04, tray.height, tray.width * 1.04),
      trayMat
    );
    corner.position.set(pt.x, pt.z + tray.height / 2, pt.y);
    group.add(corner);
  }

  // Vertical drop-down / riser chutes connecting tray to Racks / UPS / Electrical Panel
  for (const drop of tray.drops ?? []) {
    let trayZ = baseY;
    let bestDistSq = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq > 1e-8
          ? Math.max(0, Math.min(1, ((drop.position.x - a.x) * dx + (drop.position.y - a.y) * dy) / lenSq))
          : 0;
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const distSq = (drop.position.x - px) ** 2 + (drop.position.y - py) ** 2;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        trayZ = a.z + (b.z - a.z) * t;
      }
    }

    const trayAnchorY = trayZ + tray.height * 0.5;
    const targetY = Math.max(0.02, drop.targetElevation);
    const dropBottom = Math.max(0.02, Math.min(trayAnchorY, targetY));
    const dropTop = Math.max(dropBottom + 0.08, Math.max(trayAnchorY, targetY));
    const dropH = dropTop - dropBottom;
    const chuteSize = Math.max(0.08, Math.min(0.16, tray.width * 0.85));

    const chute = new THREE.Mesh(
      new THREE.BoxGeometry(chuteSize, dropH, chuteSize),
      trayMat
    );
    chute.position.set(drop.position.x, dropBottom + dropH / 2, drop.position.y);
    chute.castShadow = !transparent;
    group.add(chute);

    // Flange collar at tray entry
    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(chuteSize * 1.25, 0.03, chuteSize * 1.25),
      rodMat
    );
    collar.position.set(drop.position.x, trayAnchorY, drop.position.y);
    group.add(collar);
  }

  group.userData = { kuboType: 'cable_tray', kuboId: tray.id };
  return group;
}

function pointInPolygon2D(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function buildRaisedFloorPolygon3D(opts: {
  polygon: Point2D[];
  height: number;
  tileSize: number;
  colorHex: number | string;
  baseY: number;
  isSelected: boolean;
  translucentDeck?: boolean;
  opacityOverride?: number;
  userData: { kuboType: string; kuboId: string };
}): THREE.Group | null {
  const {
    polygon,
    height: rfH,
    tileSize: rawTileSize,
    colorHex,
    baseY,
    isSelected,
    translucentDeck = false,
    opacityOverride,
    userData,
  } = opts;
  if (rfH <= 0.01 || polygon.length < 3) return null;

  const tileSize = Math.max(0.3, rawTileSize || 0.6);
  const group = new THREE.Group();
  const baseOp = opacityOverride ?? 1;
  const deckOp = translucentDeck ? Math.min(baseOp, 0.44) : baseOp;
  const deckTransparent = deckOp < 0.99;

  // Build polygon shape in 3D ground coords (x, -y) for ExtrudeGeometry rotated -PI/2 around X
  const shape = new THREE.Shape();
  shape.moveTo(polygon[0].x, -polygon[0].y);
  for (let i = 1; i < polygon.length; i++) {
    shape.lineTo(polygon[i].x, -polygon[i].y);
  }
  shape.closePath();

  const panelThickness = Math.min(0.035, rfH * 0.3);
  const slabGeo = new THREE.ExtrudeGeometry(shape, {
    depth: panelThickness,
    bevelEnabled: false,
  });
  const slabMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0x3b82f6 : new THREE.Color(colorHex),
    roughness: translucentDeck ? 0.25 : 0.42,
    metalness: 0.14,
    transparent: deckTransparent,
    opacity: deckOp,
    depthWrite: !translucentDeck,
  });
  const slabMesh = new THREE.Mesh(slabGeo, slabMat);
  slabMesh.rotation.x = -Math.PI / 2;
  slabMesh.position.y = baseY + rfH - panelThickness;
  slabMesh.receiveShadow = !deckTransparent;
  slabMesh.userData = userData;
  group.add(slabMesh);

  // Perimeter dark steel fascia skirt (visible as thin edge trim in translucent mode, solid cavity skirt otherwise)
  const cavityH = Math.max(0.02, rfH - panelThickness);
  if (!translucentDeck) {
    const skirtGeo = new THREE.ExtrudeGeometry(shape, {
      depth: cavityH,
      bevelEnabled: false,
    });
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.75,
      metalness: 0.4,
      transparent: true,
      opacity: baseOp * 0.52,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.rotation.x = -Math.PI / 2;
    skirtMesh.position.y = baseY;
    skirtMesh.userData = userData;
    group.add(skirtMesh);
  } else {
    // Perimeter outline wireframe around deck edge so cutout shape reads crisply in X-Ray mode
    const edgePts: number[] = [];
    const topY = baseY + rfH + 0.004;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      edgePts.push(a.x, topY, a.y, b.x, topY, b.y);
      edgePts.push(a.x, baseY, a.y, a.x, topY, a.y);
    }
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePts, 3));
    group.add(
      new THREE.LineSegments(
        edgeGeo,
        new THREE.LineBasicMaterial({
          color: isSelected ? 0x2563eb : 0x38bdf8,
          transparent: true,
          opacity: baseOp * 0.85,
        })
      )
    );
  }

  // Compute bounding box for modular tile seam lines & galvanized steel pedestals
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const linePositions: number[] = [];
  const seamY = baseY + rfH + 0.004;

  const clipHoriz = (gy: number) => {
    const xs: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      if ((a.y <= gy && b.y > gy) || (b.y <= gy && a.y > gy)) {
        const t = (gy - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      linePositions.push(xs[k], seamY, gy, xs[k + 1], seamY, gy);
    }
  };
  const clipVert = (gx: number) => {
    const ys: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      if ((a.x <= gx && b.x > gx) || (b.x <= gx && a.x > gx)) {
        const t = (gx - a.x) / (b.x - a.x);
        ys.push(a.y + t * (b.y - a.y));
      }
    }
    ys.sort((u, v) => u - v);
    for (let k = 0; k + 1 < ys.length; k += 2) {
      linePositions.push(gx, seamY, ys[k], gx, seamY, ys[k + 1]);
    }
  };

  const xsGrid: number[] = [];
  const ysGrid: number[] = [];
  for (let gx = Math.ceil(minX / tileSize) * tileSize; gx < maxX; gx += tileSize) {
    xsGrid.push(gx);
    clipVert(gx);
  }
  for (let gy = Math.ceil(minY / tileSize) * tileSize; gy < maxY; gy += tileSize) {
    ysGrid.push(gy);
    clipHoriz(gy);
  }

  if (linePositions.length > 0) {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: isSelected ? 0x1d4ed8 : 0x64748b,
      transparent: true,
      opacity: baseOp * (translucentDeck ? 0.65 : 0.52),
    });
    group.add(new THREE.LineSegments(lineGeo, lineMat));
  }

  // Galvanized steel support pedestals at interior grid intersections (InstancedMesh for crisp 60fps performance)
  if (cavityH >= 0.05 && xsGrid.length > 0 && ysGrid.length > 0) {
    const pedCoords: Point2D[] = [];
    for (const gx of xsGrid) {
      for (const gy of ysGrid) {
        if (pointInPolygon2D({ x: gx, y: gy }, polygon)) {
          pedCoords.push({ x: gx, y: gy });
        }
      }
    }
    if (pedCoords.length > 0 && pedCoords.length <= 400) {
      const pedMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.35,
        metalness: 0.78,
        transparent: baseOp < 0.99,
        opacity: baseOp * 0.9,
      });
      const postGeo = new THREE.CylinderGeometry(0.012, 0.014, cavityH, 6);
      const posts = new THREE.InstancedMesh(postGeo, pedMat, pedCoords.length);
      const baseGeo = new THREE.BoxGeometry(0.075, 0.008, 0.075);
      const bases = new THREE.InstancedMesh(baseGeo, pedMat, pedCoords.length);
      const dummy = new THREE.Object3D();
      pedCoords.forEach((pt, idx) => {
        dummy.position.set(pt.x, baseY + cavityH / 2, pt.y);
        dummy.updateMatrix();
        posts.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(pt.x, baseY + 0.004, pt.y);
        dummy.updateMatrix();
        bases.setMatrixAt(idx, dummy.matrix);
      });
      posts.instanceMatrix.needsUpdate = true;
      bases.instanceMatrix.needsUpdate = true;
      group.add(posts);
      group.add(bases);
    }
  }

  group.userData = userData;
  return group;
}

/**
 * Builds a 3D Modular Raised Technical Floor assembly (+150..+450mm with 600x600mm tile seams & steel pedestals)
 * for a RoomSpace that has raisedFloorHeight enabled.
 */
export function buildRaisedFloor3DAssembly(
  room: RoomSpace,
  baseY: number,
  isSelected: boolean,
  opacityOverride?: number
): THREE.Group | null {
  return buildRaisedFloorPolygon3D({
    polygon: room.polygon,
    height: room.raisedFloorHeight ?? 0,
    tileSize: room.raisedFloorTileSize ?? 0.6,
    colorHex: 0xdbeafe,
    baseY,
    isSelected,
    translucentDeck: false,
    opacityOverride,
    userData: { kuboType: 'room', kuboId: room.id },
  });
}

/**
 * Builds a 3D Modular Raised Floor assembly for a user-drawn RaisedFloorZone
 * (supports custom L-notched / doorway-cutout polygons, steel pedestals & translucent X-Ray deck).
 */
export function buildRaisedFloorZone3DGroup(
  zone: RaisedFloorZone,
  baseY: number,
  isSelected: boolean,
  opacityOverride?: number
): THREE.Group | null {
  return buildRaisedFloorPolygon3D({
    polygon: zone.polygon,
    height: zone.height,
    tileSize: zone.tileSize,
    colorHex: zone.color || '#DBEAFE',
    baseY,
    isSelected,
    translucentDeck: Boolean(zone.translucentDeck),
    opacityOverride: zone.phase === 'demolish' ? Math.min(opacityOverride ?? 1, 0.4) : opacityOverride,
    userData: { kuboType: 'raised_floor', kuboId: zone.id },
  });
}
