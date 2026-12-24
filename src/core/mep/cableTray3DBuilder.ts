import * as THREE from 'three';
import type { CableTrayElement, RoomSpace } from '../schema/kuboSchema';
import { getCableTrayPreset } from './cableTrayCatalog';
import { distance2D } from '../geometry/geometryEngine';

interface BuildTrayOptions {
  ceilingHeight: number;
  isSelected?: boolean;
  opacityOverride?: number;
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
    roughness: preset.isMesh ? 0.32 : 0.45,
    metalness: preset.isMesh ? 0.65 : 0.4,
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
  const isUnderfloor = baseY < 0.35;

  for (let i = 0; i < tray.points.length - 1; i++) {
    const a = tray.points[i];
    const b = tray.points[i + 1];
    const segLen = distance2D(a, b);
    if (segLen < 0.02) continue;

    const midX = (a.x + b.x) / 2;
    const midZ = (a.y + b.y) / 2;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);

    const segGroup = new THREE.Group();
    segGroup.position.set(midX, baseY, midZ);
    segGroup.rotation.y = -angle;

    if (preset.isMesh) {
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

    // Ceiling suspension hanger rods (for overhead trays) or support feet (for underfloor trays)
    const hangerSpacing = 1.4;
    const hangerCount = Math.max(1, Math.floor(segLen / hangerSpacing));
    for (let hIdx = 0; hIdx < hangerCount; hIdx++) {
      const t = (hIdx + 0.5) / hangerCount;
      const lx = -segLen / 2 + t * segLen;

      if (!isUnderfloor && ceilingHeight > baseY + tray.height + 0.08) {
        const rodH = ceilingHeight - baseY;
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
      } else if (isUnderfloor && baseY > 0.015) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.009, 0.012, baseY, 8),
          rodMat
        );
        leg.position.set(lx, -baseY / 2, 0);
        segGroup.add(leg);
      }
    }

    group.add(segGroup);
  }

  // Corner junction boxes so 90° elbows look crisp & solid
  for (let i = 1; i < tray.points.length - 1; i++) {
    const pt = tray.points[i];
    const corner = new THREE.Mesh(
      new THREE.BoxGeometry(tray.width * 1.04, tray.height, tray.width * 1.04),
      trayMat
    );
    corner.position.set(pt.x, baseY + tray.height / 2, pt.y);
    group.add(corner);
  }

  // Vertical drop-down chutes connecting tray to Racks / UPS / Electrical Panel
  for (const drop of tray.drops ?? []) {
    const dropTop = baseY + tray.height * 0.5;
    const dropBottom = Math.max(0.02, Math.min(drop.targetElevation, dropTop - 0.05));
    const dropH = Math.max(0.08, dropTop - dropBottom);
    const chuteSize = Math.max(0.08, Math.min(0.16, tray.width * 0.85));

    const chute = new THREE.Mesh(
      new THREE.BoxGeometry(chuteSize, dropH, chuteSize),
      trayMat
    );
    chute.position.set(drop.position.x, dropBottom + dropH / 2, drop.position.y);
    chute.castShadow = !transparent;
    group.add(chute);

    // Top flange collar at tray entry
    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(chuteSize * 1.25, 0.03, chuteSize * 1.25),
      rodMat
    );
    collar.position.set(drop.position.x, dropTop, drop.position.y);
    group.add(collar);
  }

  group.userData = { kuboType: 'cable_tray', kuboId: tray.id };
  return group;
}

/**
 * Builds a 3D Modular Raised Technical Floor assembly (+150mm with 600x600mm tile grid seams & steel pedestals)
 */
export function buildRaisedFloor3DAssembly(
  room: RoomSpace,
  baseY: number,
  isSelected: boolean,
  opacityOverride?: number
): THREE.Group | null {
  const rfH = room.raisedFloorHeight ?? 0;
  if (rfH <= 0.01 || room.polygon.length < 3) return null;

  const tileSize = Math.max(0.3, room.raisedFloorTileSize ?? 0.6);
  const group = new THREE.Group();
  const isFaded = opacityOverride !== undefined && opacityOverride < 0.99;

  // Build polygon shape in 3D ground coords (x, -y) for ExtrudeGeometry rotated -PI/2 around X
  const shape = new THREE.Shape();
  shape.moveTo(room.polygon[0].x, -room.polygon[0].y);
  for (let i = 1; i < room.polygon.length; i++) {
    shape.lineTo(room.polygon[i].x, -room.polygon[i].y);
  }
  shape.closePath();

  const panelThickness = Math.min(0.035, rfH * 0.3);
  const slabGeo = new THREE.ExtrudeGeometry(shape, {
    depth: panelThickness,
    bevelEnabled: false,
  });
  const slabMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0x3b82f6 : 0xdbeafe,
    roughness: 0.42,
    metalness: 0.12,
    transparent: isFaded,
    opacity: opacityOverride ?? 1,
  });
  const slabMesh = new THREE.Mesh(slabGeo, slabMat);
  slabMesh.rotation.x = -Math.PI / 2;
  slabMesh.position.y = baseY + rfH - panelThickness;
  slabMesh.receiveShadow = !isFaded;
  slabMesh.userData = { kuboType: 'room', kuboId: room.id };
  group.add(slabMesh);

  // Dark steel side skirt under perimeter of raised floor
  const skirtGeo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, rfH - panelThickness),
    bevelEnabled: false,
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.75,
    metalness: 0.4,
    transparent: true,
    opacity: (opacityOverride ?? 1) * 0.55,
  });
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.rotation.x = -Math.PI / 2;
  skirtMesh.position.y = baseY;
  group.add(skirtMesh);

  // 600x600mm modular tile seam lines clipped to room polygon
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of room.polygon) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const linePositions: number[] = [];
  const seamY = baseY + rfH + 0.004;

  // Clip vertical & horizontal grid lines against polygon via ray-segment intersections
  const poly = room.polygon;
  const clipHoriz = (gy: number) => {
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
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
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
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

  for (let gx = Math.ceil(minX / tileSize) * tileSize; gx < maxX; gx += tileSize) {
    clipVert(gx);
  }
  for (let gy = Math.ceil(minY / tileSize) * tileSize; gy < maxY; gy += tileSize) {
    clipHoriz(gy);
  }

  if (linePositions.length > 0) {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: isSelected ? 0x1d4ed8 : 0x64748b,
      transparent: true,
      opacity: (opacityOverride ?? 1) * 0.52,
    });
    group.add(new THREE.LineSegments(lineGeo, lineMat));
  }

  return group;
}
