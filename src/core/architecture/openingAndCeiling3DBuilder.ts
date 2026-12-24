import * as THREE from 'three';
import type {
  CeilingType,
  FloorLevel,
  OpeningElement,
  Point2D,
  RoomSpace,
} from '../schema/kuboSchema';
import {
  getCeilingPreset,
  getDoorPreset,
  getWindowPreset,
  resolveOpeningVariant,
} from './architecturalCatalog';
import { polygonArea } from '../geometry/geometryEngine';

function pointInPoly(pt: Point2D, poly: Point2D[]): boolean {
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

type WalkDoorMechanism = 'hinge' | 'slide-x' | 'slide-y';

function markWalkDoorLeaf(
  leaf: THREE.Group,
  openingId: string,
  mechanism: WalkDoorMechanism,
  direction: number,
  distance: number,
  isActiveFloor: boolean
): void {
  if (!isActiveFloor) return;
  leaf.userData = {
    ...leaf.userData,
    walkDoorId: openingId,
    walkDoorMechanism: mechanism,
    walkDoorClosedRotation: leaf.rotation.y,
    walkDoorOpenRotation:
      mechanism === 'hinge' ? leaf.rotation.y + direction * distance : leaf.rotation.y,
    walkDoorClosedPosition: leaf.position.toArray(),
    walkDoorOpenPosition:
      mechanism === 'slide-x'
        ? [leaf.position.x + direction * distance, leaf.position.y, leaf.position.z]
        : mechanism === 'slide-y'
          ? [leaf.position.x, leaf.position.y + distance, leaf.position.z]
          : leaf.position.toArray(),
    walkDoorProgress: 0,
  };
}

/**
 * Computes how many strictly larger rooms contain `rooms[roomIndex]`
 * so enclosed rooms inside a warehouse render their floor slabs cleanly above the warehouse floor (zero z-fighting).
 */
export function computeRoomNestingDepth(roomIndex: number, rooms: RoomSpace[]): number {
  const target = rooms[roomIndex];
  if (!target || target.polygon.length < 3) return 0;
  const targetArea = polygonArea(target.polygon);
  let cx = 0;
  let cy = 0;
  for (const p of target.polygon) {
    cx += p.x;
    cy += p.y;
  }
  const samplePt: Point2D = { x: cx / target.polygon.length, y: cy / target.polygon.length };

  let depth = 0;
  for (let i = 0; i < rooms.length; i++) {
    if (i === roomIndex) continue;
    const other = rooms[i];
    if (other.polygon.length < 3) continue;
    if (polygonArea(other.polygon) > targetArea * 1.05 && pointInPoly(samplePt, other.polygon)) {
      depth += 1;
    }
  }
  return depth;
}

/**
 * Builds rich 3D Three.js geometry for all 7 Door variants and 6 Window variants.
 */
export function buildOpening3DGroup(
  op: OpeningElement,
  wallThickness: number,
  options: {
    isSelected?: boolean;
    isActiveFloor?: boolean;
    opacityOverride?: number;
  } = {}
): THREE.Group {
  const { isSelected = false, isActiveFloor = true, opacityOverride } = options;
  const isFaded = opacityOverride !== undefined && opacityOverride < 0.99;
  const opOpacity = opacityOverride ?? 1;
  const variant = resolveOpeningVariant(op);
  const flip = op.swingFlip ? -1 : 1;

  const opGroup = new THREE.Group();
  opGroup.position.set(op.offsetFromStart, op.sillHeight + op.height / 2, 0);
  if (isActiveFloor) {
    opGroup.userData = {
      kuboType: 'opening',
      kuboId: op.id,
      walkDoorId: op.type === 'door' && variant !== 'arch' ? op.id : undefined,
      walkDoorVariant: variant,
    };
  }

  const w = Math.max(0.25, op.width);
  const h = Math.max(0.25, op.height);
  const frameThick = Math.min(0.055, w * 0.08);
  const frameDepth = wallThickness + 0.03;

  const isDoorLike = op.type === 'door' || op.type === 'arch';
  const doorPreset = isDoorLike ? getDoorPreset(variant) : null;
  const winPreset = !isDoorLike ? getWindowPreset(variant) : null;

  const frameColorHex = isSelected
    ? 0x2563eb
    : new THREE.Color(doorPreset?.frameColor ?? winPreset?.frameColor ?? '#334155').getHex();

  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColorHex,
    roughness: isDoorLike && (variant === 'single' || variant === 'double') ? 0.55 : 0.38,
    metalness: isDoorLike && (variant === 'single' || variant === 'double') ? 0.1 : 0.45,
    transparent: isFaded,
    opacity: opOpacity,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: isSelected ? 0x3b82f6 : 0x7dd3fc,
    transparent: true,
    opacity: isFaded ? Math.min(0.18, opOpacity) : 0.36,
    roughness: 0.08,
    metalness: 0.12,
  });

  const metalHandleMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.25,
    metalness: 0.85,
    transparent: isFaded,
    opacity: opOpacity,
  });

  const addOuterFrame = (includeSill: boolean) => {
    const jambGeo = new THREE.BoxGeometry(frameThick, h, frameDepth);
    const leftJamb = new THREE.Mesh(jambGeo, frameMat);
    leftJamb.position.x = -w / 2 + frameThick / 2;
    const rightJamb = new THREE.Mesh(jambGeo, frameMat);
    rightJamb.position.x = w / 2 - frameThick / 2;
    opGroup.add(leftJamb, rightJamb);

    const headGeo = new THREE.BoxGeometry(w, frameThick, frameDepth);
    const topHead = new THREE.Mesh(headGeo, frameMat);
    topHead.position.y = h / 2 - frameThick / 2;
    opGroup.add(topHead);

    if (includeSill) {
      const sill = new THREE.Mesh(headGeo, frameMat);
      sill.position.y = -h / 2 + frameThick / 2;
      opGroup.add(sill);
    }
  };

  // ==================== DOORS ====================
  if (isDoorLike) {
    const innerW = Math.max(0.15, w - frameThick * 2);
    const innerH = Math.max(0.15, h - frameThick);
    const woodMat = new THREE.MeshStandardMaterial({
      color: isSelected ? 0x60a5fa : new THREE.Color(doorPreset?.panelColor ?? '#B45309').getHex(),
      roughness: 0.58,
      metalness: 0.06,
      transparent: isFaded,
      opacity: opOpacity,
    });

    if (variant === 'arch') {
      // Sculpted semicircular arch head spandrels + jamb trim, open walk-through
      const archR = Math.min(w / 2, h * 0.42);
      const spandrelShape = new THREE.Shape();
      spandrelShape.moveTo(-w / 2, h / 2 - archR);
      spandrelShape.lineTo(-w / 2, h / 2);
      spandrelShape.lineTo(w / 2, h / 2);
      spandrelShape.lineTo(w / 2, h / 2 - archR);
      spandrelShape.absarc(0, h / 2 - archR, archR, 0, Math.PI, false);
      spandrelShape.closePath();

      const spandrelGeo = new THREE.ExtrudeGeometry(spandrelShape, {
        depth: wallThickness + 0.005,
        bevelEnabled: false,
      });
      spandrelGeo.translate(0, 0, -(wallThickness + 0.005) / 2);
      const spandrelMat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x3b82f6 : 0xe2e8f0,
        roughness: 0.82,
        transparent: isFaded,
        opacity: opOpacity,
      });
      opGroup.add(new THREE.Mesh(spandrelGeo, spandrelMat));

      const trimH = Math.max(0.1, h - archR);
      const jambGeo = new THREE.BoxGeometry(frameThick * 0.8, trimH, frameDepth);
      const lJ = new THREE.Mesh(jambGeo, frameMat);
      lJ.position.set(-w / 2 + frameThick * 0.4, -h / 2 + trimH / 2, 0);
      const rJ = new THREE.Mesh(jambGeo, frameMat);
      rJ.position.set(w / 2 - frameThick * 0.4, -h / 2 + trimH / 2, 0);
      opGroup.add(lJ, rJ);
      return opGroup;
    }

    if (variant === 'double') {
      addOuterFrame(false);
      const leafW = Math.max(0.1, innerW / 2 - 0.006);
      const leafGeo = new THREE.BoxGeometry(leafW, innerH, 0.045);

      // Left leaf
      const leftPivot = new THREE.Group();
      leftPivot.position.set(-innerW / 2, -frameThick / 2, 0);
      leftPivot.rotation.y = 0.42 * flip;
      markWalkDoorLeaf(leftPivot, op.id, 'hinge', 1, 1.05, isActiveFloor);
      const leftLeaf = new THREE.Mesh(leafGeo, woodMat);
      leftLeaf.position.x = leafW / 2;
      leftLeaf.castShadow = !isFaded;
      const leftHandle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.16, 0.09), metalHandleMat);
      leftHandle.position.set(leafW - 0.08, -innerH * 0.05, 0);
      leftPivot.add(leftLeaf, leftHandle);

      // Right leaf
      const rightPivot = new THREE.Group();
      rightPivot.position.set(innerW / 2, -frameThick / 2, 0);
      rightPivot.rotation.y = -0.42 * flip;
      markWalkDoorLeaf(rightPivot, op.id, 'hinge', -1, 1.05, isActiveFloor);
      const rightLeaf = new THREE.Mesh(leafGeo, woodMat);
      rightLeaf.position.x = -leafW / 2;
      rightLeaf.castShadow = !isFaded;
      const rightHandle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.16, 0.09), metalHandleMat);
      rightHandle.position.set(-leafW + 0.08, -innerH * 0.05, 0);
      rightPivot.add(rightLeaf, rightHandle);

      opGroup.add(leftPivot, rightPivot);
      return opGroup;
    }

    if (variant === 'sliding') {
      addOuterFrame(true);
      const leafW = innerW * 0.54;
      const leafH = Math.max(0.15, h - frameThick * 2);
      const stileT = 0.045;
      const buildSlidingLeaf = (xPos: number, zPos: number, direction: number) => {
        const g = new THREE.Group();
        g.position.set(xPos, 0, zPos);
        markWalkDoorLeaf(g, op.id, 'slide-x', direction, innerW * 0.42, isActiveFloor);
        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.08, leafW - stileT * 2), Math.max(0.1, leafH - stileT * 2), 0.016),
          glassMat
        );
        const vBar = new THREE.BoxGeometry(stileT, leafH, 0.036);
        const hBar = new THREE.BoxGeometry(leafW, stileT, 0.036);
        const bL = new THREE.Mesh(vBar, frameMat);
        bL.position.x = -leafW / 2 + stileT / 2;
        const bR = new THREE.Mesh(vBar, frameMat);
        bR.position.x = leafW / 2 - stileT / 2;
        const bT = new THREE.Mesh(hBar, frameMat);
        bT.position.y = leafH / 2 - stileT / 2;
        const bB = new THREE.Mesh(hBar, frameMat);
        bB.position.y = -leafH / 2 + stileT / 2;
        g.add(glass, bL, bR, bT, bB);
        return g;
      };
      opGroup.add(
        buildSlidingLeaf(-innerW * 0.23, 0.024 * flip, -1),
        buildSlidingLeaf(innerW * 0.16, -0.024 * flip, 1)
      );
      return opGroup;
    }

    if (variant === 'folding') {
      addOuterFrame(false);
      const panelCount = 4;
      const panelW = innerW / panelCount;
      const foldAngle = 0.55;
      const stepX = panelW * Math.cos(foldAngle);
      const halfZ = (panelW * Math.sin(foldAngle)) / 2;
      const stileT = 0.04;

      for (let i = 0; i < panelCount; i++) {
        const pg = new THREE.Group();
        const xStart = -innerW / 2 + i * stepX;
        const xCenter = xStart + stepX / 2;
        const dir = i % 2 === 0 ? 1 : -1;
        pg.position.set(xCenter, -frameThick / 2, halfZ * flip);
        pg.rotation.y = dir * foldAngle * flip;
        markWalkDoorLeaf(pg, op.id, 'hinge', dir, 0.7, isActiveFloor);

        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(0.06, panelW - stileT * 2), Math.max(0.1, innerH - stileT * 2), 0.016),
          glassMat
        );
        const vBar = new THREE.BoxGeometry(stileT, innerH, 0.036);
        const hBar = new THREE.BoxGeometry(panelW, stileT, 0.036);
        const lB = new THREE.Mesh(vBar, frameMat);
        lB.position.x = -panelW / 2 + stileT / 2;
        const rB = new THREE.Mesh(vBar, frameMat);
        rB.position.x = panelW / 2 - stileT / 2;
        const tB = new THREE.Mesh(hBar, frameMat);
        tB.position.y = innerH / 2 - stileT / 2;
        const bB = new THREE.Mesh(hBar, frameMat);
        bB.position.y = -innerH / 2 + stileT / 2;
        pg.add(glass, lB, rB, tB, bB);
        opGroup.add(pg);
      }
      return opGroup;
    }

    if (variant === 'roller') {
      // Industrial / Warehouse roller shutter door: heavy guide rails + overhead drum box + slatted metal curtain
      addOuterFrame(false);
      const boxH = Math.min(0.36, h * 0.14);
      const boxDepth = frameDepth + 0.14;
      const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, boxH, boxDepth), frameMat);
      boxMesh.position.set(0, h / 2 - boxH / 2, 0.04 * flip);
      boxMesh.castShadow = !isFaded;
      opGroup.add(boxMesh);

      // Curtain rolled ~42% down so users clearly recognize it as a roller shutter while still seeing inside
      const curtainH = Math.max(0.45, (h - boxH) * 0.42);
      const curtainGroup = new THREE.Group();
      markWalkDoorLeaf(curtainGroup, op.id, 'slide-y', 1, curtainH + boxH, isActiveFloor);
      const slatMat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x60a5fa : 0x94a3b8,
        roughness: 0.42,
        metalness: 0.55,
        transparent: isFaded,
        opacity: opOpacity,
      });
      const curtainMesh = new THREE.Mesh(new THREE.BoxGeometry(innerW, curtainH, 0.032), slatMat);
      curtainMesh.position.set(0, h / 2 - boxH - curtainH / 2, 0);
      curtainGroup.add(curtainMesh);

      // Horizontal slat rib lines + bottom heavy lock bar
      const slatCount = Math.max(3, Math.min(12, Math.floor(curtainH / 0.11)));
      const ribGeo = new THREE.BoxGeometry(innerW, 0.014, 0.042);
      for (let i = 1; i <= slatCount; i++) {
        const rib = new THREE.Mesh(ribGeo, frameMat);
        rib.position.set(0, h / 2 - boxH - (curtainH * i) / (slatCount + 1), 0);
        curtainGroup.add(rib);
      }
      const bottomBar = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.055, 0.055), frameMat);
      bottomBar.position.set(0, h / 2 - boxH - curtainH, 0);
      curtainGroup.add(bottomBar);
      opGroup.add(curtainGroup);
      return opGroup;
    }

    if (variant === 'glass_pivot') {
      // Frameless tempered glass office door with stainless steel patch fittings & long tubular pull handle
      const slimFrame = 0.024;
      const jambGeo = new THREE.BoxGeometry(slimFrame, h, frameDepth * 0.7);
      const lJ = new THREE.Mesh(jambGeo, metalHandleMat);
      lJ.position.x = -w / 2 + slimFrame / 2;
      const rJ = new THREE.Mesh(jambGeo, metalHandleMat);
      rJ.position.x = w / 2 - slimFrame / 2;
      opGroup.add(lJ, rJ);

      const leafW = Math.max(0.15, w - slimFrame * 2);
      const pivot = new THREE.Group();
      pivot.position.set(-leafW / 2, 0, 0);
      pivot.rotation.y = 0.36 * flip;
      markWalkDoorLeaf(pivot, op.id, 'hinge', 1, 1.2, isActiveFloor);

      const glassLeaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, h - 0.02, 0.016), glassMat);
      glassLeaf.position.x = leafW / 2;
      const topPatch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.032), metalHandleMat);
      topPatch.position.set(0.08, h / 2 - 0.04, 0);
      const botPatch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.032), metalHandleMat);
      botPatch.position.set(0.08, -h / 2 + 0.04, 0);
      const pullBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.65, 10), metalHandleMat);
      pullBar.position.set(leafW - 0.1, 0, 0.05);
      const pullBarBack = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.65, 10), metalHandleMat);
      pullBarBack.position.set(leafW - 0.1, 0, -0.05);
      pivot.add(glassLeaf, topPatch, botPatch, pullBar, pullBarBack);
      opGroup.add(pivot);
      return opGroup;
    }

    // Default: 'single' 1-leaf hinged door with handle
    addOuterFrame(false);
    const panelGeo = new THREE.BoxGeometry(innerW, innerH, 0.045);
    const pivot = new THREE.Group();
    pivot.position.set(-innerW / 2, -frameThick / 2, 0);
    pivot.rotation.y = 0.48 * flip;
    markWalkDoorLeaf(pivot, op.id, 'hinge', 1, 1.2, isActiveFloor);
    const panelMesh = new THREE.Mesh(panelGeo, woodMat);
    panelMesh.position.x = innerW / 2;
    panelMesh.castShadow = !isFaded;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.09), metalHandleMat);
    handle.position.set(innerW - 0.1, -innerH * 0.05, 0);
    pivot.add(panelMesh, handle);
    opGroup.add(pivot);
    return opGroup;
  }

  // ==================== WINDOWS ====================
  const innerW = Math.max(0.15, w - frameThick * 2);
  const innerH = Math.max(0.15, h - frameThick * 2);

  if (variant === 'bay') {
    // Protruding 3-facet Bay Window with interior seat shelf & top roof cap
    addOuterFrame(true);
    const proj = 0.34 * flip;
    const sideW = w * 0.24;
    const frontW = Math.max(0.25, w - sideW * 1.4);

    // Bottom seat sill & top cap extending outward
    const shelfShape = new THREE.Shape();
    shelfShape.moveTo(-w / 2, 0);
    shelfShape.lineTo(w / 2, 0);
    shelfShape.lineTo(frontW / 2, Math.abs(proj));
    shelfShape.lineTo(-frontW / 2, Math.abs(proj));
    shelfShape.closePath();

    const slabGeo = new THREE.ExtrudeGeometry(shelfShape, { depth: 0.06, bevelEnabled: false });
    const botSlab = new THREE.Mesh(slabGeo, frameMat);
    botSlab.rotation.x = flip > 0 ? Math.PI / 2 : -Math.PI / 2;
    botSlab.position.y = -h / 2 + (flip > 0 ? 0.06 : 0);
    const topSlab = new THREE.Mesh(slabGeo, frameMat);
    topSlab.rotation.x = flip > 0 ? Math.PI / 2 : -Math.PI / 2;
    topSlab.position.y = h / 2 + (flip > 0 ? 0 : -0.06);
    opGroup.add(botSlab, topSlab);

    // Front glass panel
    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(frontW, innerH, 0.022), glassMat);
    frontGlass.position.set(0, 0, proj);
    // Corner vertical mullions
    const mGeo = new THREE.BoxGeometry(0.04, h, 0.04);
    const mL = new THREE.Mesh(mGeo, frameMat);
    mL.position.set(-frontW / 2, 0, proj);
    const mR = new THREE.Mesh(mGeo, frameMat);
    mR.position.set(frontW / 2, 0, proj);

    // Angled side glass panels
    const dxSide = (w - frontW) / 2;
    const sideLen = Math.hypot(dxSide, Math.abs(proj));
    const sideAng = Math.atan2(proj, dxSide);
    const leftSideGlass = new THREE.Mesh(new THREE.BoxGeometry(sideLen, innerH, 0.02), glassMat);
    leftSideGlass.position.set(-(w / 2 + frontW / 2) / 2, 0, proj / 2);
    leftSideGlass.rotation.y = -sideAng;
    const rightSideGlass = new THREE.Mesh(new THREE.BoxGeometry(sideLen, innerH, 0.02), glassMat);
    rightSideGlass.position.set((w / 2 + frontW / 2) / 2, 0, proj / 2);
    rightSideGlass.rotation.y = sideAng;

    opGroup.add(frontGlass, mL, mR, leftSideGlass, rightSideGlass);
    return opGroup;
  }

  if (variant === 'louver') {
    // Industrial ventilation louver window with angled horizontal metal blades
    addOuterFrame(true);
    const bladeCount = Math.max(4, Math.min(14, Math.floor(innerH / 0.085)));
    const bladeGeo = new THREE.BoxGeometry(innerW, 0.012, Math.min(0.09, frameDepth * 0.65));
    const bladeMat = new THREE.MeshStandardMaterial({
      color: isSelected ? 0x60a5fa : 0x94a3b8,
      roughness: 0.4,
      metalness: 0.6,
      transparent: isFaded,
      opacity: opOpacity,
    });
    for (let i = 0; i < bladeCount; i++) {
      const t = (i + 0.5) / bladeCount;
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.position.y = -innerH / 2 + t * innerH;
      blade.rotation.x = 0.58 * flip;
      opGroup.add(blade);
    }
    return opGroup;
  }

  if (variant === 'awning') {
    // Top-hinged awning window tilted open outward
    addOuterFrame(true);
    const pivot = new THREE.Group();
    pivot.position.set(0, innerH / 2, 0);
    pivot.rotation.x = -0.38 * flip;
    const sashGlass = new THREE.Mesh(new THREE.BoxGeometry(innerW - 0.04, innerH - 0.04, 0.018), glassMat);
    sashGlass.position.y = -innerH / 2;
    const botRail = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.035, 0.035), frameMat);
    botRail.position.y = -innerH + 0.018;
    const lStile = new THREE.Mesh(new THREE.BoxGeometry(0.032, innerH, 0.035), frameMat);
    lStile.position.set(-innerW / 2 + 0.016, -innerH / 2, 0);
    const rStile = new THREE.Mesh(new THREE.BoxGeometry(0.032, innerH, 0.035), frameMat);
    rStile.position.set(innerW / 2 - 0.016, -innerH / 2, 0);
    pivot.add(sashGlass, botRail, lStile, rStile);
    opGroup.add(pivot);
    return opGroup;
  }

  if (variant === 'sliding_2') {
    addOuterFrame(true);
    const paneW = innerW * 0.53;
    const mkPane = (x: number, z: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(paneW - 0.04, innerH - 0.04, 0.014), glassMat);
      const stile = new THREE.BoxGeometry(0.028, innerH, 0.028);
      const l = new THREE.Mesh(stile, frameMat);
      l.position.x = -paneW / 2 + 0.014;
      const r = new THREE.Mesh(stile, frameMat);
      r.position.x = paneW / 2 - 0.014;
      g.add(glass, l, r);
      return g;
    };
    opGroup.add(mkPane(-innerW * 0.23, 0.018), mkPane(innerW * 0.23, -0.018));
    return opGroup;
  }

  if (variant === 'fixed') {
    addOuterFrame(true);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(innerW, innerH, 0.02), glassMat);
    opGroup.add(glass);
    // Optional slim horizontal transom or vertical mullion for large picture windows
    if (w >= 1.8) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, innerH, 0.035), frameMat);
      opGroup.add(m);
    }
    if (h >= 1.5) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.03, 0.035), frameMat);
      t.position.y = innerH * 0.22;
      opGroup.add(t);
    }
    return opGroup;
  }

  // Default: 'casement_2' 2-leaf casement window with center mullion
  addOuterFrame(true);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(innerW, innerH, 0.02), glassMat);
  const centerMullion = new THREE.Mesh(new THREE.BoxGeometry(0.038, innerH, frameDepth * 0.72), frameMat);
  opGroup.add(glass, centerMullion);
  return opGroup;
}

/**
 * Helper to create a 2D THREE.Shape from Kubo floor-plan points (x, y) mapped to Three.js (x, -y)
 * ready for `rotation.x = -Math.PI / 2`.
 */
function buildPlanShape(polygon: Point2D[]): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(polygon[0].x, -polygon[0].y);
  for (let i = 1; i < polygon.length; i++) {
    shape.lineTo(polygon[i].x, -polygon[i].y);
  }
  shape.closePath();
  return shape;
}

function getPolygonBounds(polygon: Point2D[]) {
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
  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    spanX: Math.max(0.2, maxX - minX),
    spanY: Math.max(0.2, maxY - minY),
  };
}

/**
 * Builds a rich 3D Ceiling assembly for a closed room polygon OR overarching warehouse shell.
 * Supports 6 distinct ceiling styles:
 * - flat_gypsum (plasterboard deck + recessed downlights)
 * - recessed_led (tray ceiling + warm glowing LED cove strip)
 * - grid_600 (600x600 suspended T-bar grid + office LED panels)
 * - wood_slat (parallel timber slats over dark acoustic backing)
 * - exposed_truss (industrial steel I-beams + roof purlins + deck)
 * - pitched_metal (2-slope corrugated metal warehouse roof + triangular gable steel trusses!)
 */
export function buildCeilingAssembly3D(
  polygon: Point2D[],
  ceilingType: CeilingType,
  ceilingHeight: number,
  options: {
    color?: string;
    opacity?: number;
    isSelected?: boolean;
    userData?: Record<string, unknown>;
  } = {}
): THREE.Group | null {
  if (ceilingType === 'none' || polygon.length < 3) return null;

  const preset = getCeilingPreset(ceilingType);
  const opacity = options.opacity ?? 1;
  const transparent = opacity < 0.99;
  const baseColorHex = options.isSelected
    ? 0x3b82f6
    : new THREE.Color(options.color ?? preset.defaultColor).getHex();

  const group = new THREE.Group();
  const bounds = getPolygonBounds(polygon);
  const shape = buildPlanShape(polygon);
  const slabThick = Math.max(0.08, preset.thickness);

  const mainMat = new THREE.MeshStandardMaterial({
    color: baseColorHex,
    roughness: ceilingType === 'pitched_metal' || ceilingType === 'exposed_truss' ? 0.45 : 0.85,
    metalness: ceilingType === 'pitched_metal' || ceilingType === 'exposed_truss' ? 0.45 : 0.04,
    transparent,
    opacity,
    side: THREE.DoubleSide,
  });

  // 1. Pitched Metal Roof (2-slope industrial warehouse roof + triangular trusses)
  if (ceilingType === 'pitched_metal') {
    const alongX = bounds.spanX >= bounds.spanY;
    const ridgeLen = alongX ? bounds.spanX : bounds.spanY;
    const spanAcross = alongX ? bounds.spanY : bounds.spanX;
    const rise = Math.max(0.55, Math.min(2.6, spanAcross * 0.18));
    const halfSpan = spanAcross / 2;
    const slopeLen = Math.hypot(halfSpan + 0.18, rise);
    const slopeAng = Math.atan2(rise, halfSpan);

    const roofGroup = new THREE.Group();
    roofGroup.position.set(bounds.cx, ceilingHeight, bounds.cy);
    if (!alongX) {
      roofGroup.rotation.y = Math.PI / 2;
    }

    const metalMat = new THREE.MeshStandardMaterial({
      color: options.isSelected ? 0x3b82f6 : new THREE.Color(options.color ?? '#475569').getHex(),
      roughness: 0.42,
      metalness: 0.52,
      transparent,
      opacity,
      side: THREE.DoubleSide,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.48,
      metalness: 0.65,
      transparent,
      opacity: Math.min(1, opacity + 0.2),
    });

    // Two pitched roof planes
    const panelGeo = new THREE.BoxGeometry(ridgeLen + 0.3, 0.06, slopeLen);
    const panelA = new THREE.Mesh(panelGeo, metalMat);
    panelA.position.set(0, rise / 2, -halfSpan / 2);
    panelA.rotation.x = -slopeAng;
    const panelB = new THREE.Mesh(panelGeo, metalMat);
    panelB.position.set(0, rise / 2, halfSpan / 2);
    panelB.rotation.x = slopeAng;
    roofGroup.add(panelA, panelB);

    // Ridge cap beam
    const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(ridgeLen + 0.34, 0.12, 0.18), steelMat);
    ridgeBeam.position.set(0, rise + 0.03, 0);
    roofGroup.add(ridgeBeam);

    // Industrial triangular steel trusses spaced every ~3.5m - 5m
    const trussCount = Math.max(2, Math.min(8, Math.round(ridgeLen / 4.0) + 1));
    for (let i = 0; i < trussCount; i++) {
      const tx = -ridgeLen / 2 + (ridgeLen * i) / (trussCount - 1);
      // Bottom tie chord
      const chord = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, spanAcross), steelMat);
      chord.position.set(tx, 0.06, 0);
      roofGroup.add(chord);
      // Center king post
      const king = new THREE.Mesh(new THREE.BoxGeometry(0.08, rise, 0.08), steelMat);
      king.position.set(tx, rise / 2, 0);
      roofGroup.add(king);
      // Two top rafters
      const rafterGeo = new THREE.BoxGeometry(0.09, 0.11, slopeLen * 0.96);
      const rA = new THREE.Mesh(rafterGeo, steelMat);
      rA.position.set(tx, rise / 2 - 0.05, -halfSpan / 2);
      rA.rotation.x = -slopeAng;
      const rB = new THREE.Mesh(rafterGeo, steelMat);
      rB.position.set(tx, rise / 2 - 0.05, halfSpan / 2);
      rB.rotation.x = slopeAng;
      roofGroup.add(rA, rB);
    }

    // Longitudinal purlins
    const purlinCount = 3;
    for (let k = 1; k <= purlinCount; k++) {
      const frac = k / (purlinCount + 1);
      const pz = frac * halfSpan;
      const py = rise * (1 - frac) - 0.02;
      const pGeo = new THREE.BoxGeometry(ridgeLen, 0.06, 0.06);
      const p1 = new THREE.Mesh(pGeo, steelMat);
      p1.position.set(0, py, pz);
      const p2 = new THREE.Mesh(pGeo, steelMat);
      p2.position.set(0, py, -pz);
      roofGroup.add(p1, p2);
    }

    group.add(roofGroup);
    if (options.userData) group.userData = options.userData;
    return group;
  }

  // Solid polygonal ceiling deck (for flat, recessed LED, 600x600 grid, wood slat, exposed truss)
  const deckGeo = new THREE.ExtrudeGeometry(shape, {
    depth: slabThick,
    bevelEnabled: false,
  });
  const deckMesh = new THREE.Mesh(deckGeo, mainMat);
  deckMesh.rotation.x = -Math.PI / 2;
  deckMesh.position.y = ceilingHeight;
  deckMesh.receiveShadow = !transparent;
  if (options.userData) {
    deckMesh.userData = options.userData;
  }
  group.add(deckMesh);

  // Clean architectural top rim edges so low enclosed rooms inside tall warehouses look crisp from above!
  const edgeMat = new THREE.LineBasicMaterial({
    color: options.isSelected ? 0x60a5fa : 0x94a3b8,
    transparent: true,
    opacity: Math.max(0.25, opacity * 0.6),
  });
  const deckEdges = new THREE.LineSegments(new THREE.EdgesGeometry(deckGeo), edgeMat);
  deckEdges.rotation.x = -Math.PI / 2;
  deckEdges.position.y = ceilingHeight;
  group.add(deckEdges);

  // 2. Detail layer on underside of ceiling
  if (ceilingType === 'flat_gypsum') {
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.75,
      transparent,
      opacity,
    });
    const cols = Math.max(1, Math.min(4, Math.floor(bounds.spanX / 2.2)));
    const rows = Math.max(1, Math.min(4, Math.floor(bounds.spanY / 2.2)));
    const lightGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.015, 12);
    for (let ix = 0; ix < cols; ix++) {
      for (let iy = 0; iy < rows; iy++) {
        const px = bounds.minX + ((ix + 0.5) / cols) * bounds.spanX;
        const py = bounds.minY + ((iy + 0.5) / rows) * bounds.spanY;
        if (!pointInPoly({ x: px, y: py }, polygon)) continue;
        const lamp = new THREE.Mesh(lightGeo, lightMat);
        lamp.position.set(px, ceilingHeight - 0.008, py);
        group.add(lamp);
      }
    }
  } else if (ceilingType === 'recessed_led') {
    // Inner glowing LED cove border inset from room bounds
    const inset = Math.min(0.45, Math.min(bounds.spanX, bounds.spanY) * 0.16);
    const wIn = Math.max(0.4, bounds.spanX - inset * 2);
    const dIn = Math.max(0.4, bounds.spanY - inset * 2);
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.0,
      transparent,
      opacity,
    });
    const dropMat = new THREE.MeshStandardMaterial({
      color: baseColorHex,
      roughness: 0.85,
      transparent,
      opacity,
    });
    // 4 glowing LED strips along cove perimeter + subtle soffit drop rim
    const ledH = 0.025;
    const ledT = 0.035;
    const stripN = new THREE.Mesh(new THREE.BoxGeometry(wIn, ledH, ledT), ledMat);
    stripN.position.set(bounds.cx, ceilingHeight - 0.04, bounds.cy - dIn / 2);
    const stripS = new THREE.Mesh(new THREE.BoxGeometry(wIn, ledH, ledT), ledMat);
    stripS.position.set(bounds.cx, ceilingHeight - 0.04, bounds.cy + dIn / 2);
    const stripW = new THREE.Mesh(new THREE.BoxGeometry(ledT, ledH, dIn), ledMat);
    stripW.position.set(bounds.cx - wIn / 2, ceilingHeight - 0.04, bounds.cy);
    const stripE = new THREE.Mesh(new THREE.BoxGeometry(ledT, ledH, dIn), ledMat);
    stripE.position.set(bounds.cx + wIn / 2, ceilingHeight - 0.04, bounds.cy);
    // Drop lip frame
    const lipN = new THREE.Mesh(new THREE.BoxGeometry(wIn + 0.08, 0.07, 0.05), dropMat);
    lipN.position.set(bounds.cx, ceilingHeight - 0.035, bounds.cy - dIn / 2 - 0.03);
    const lipS = new THREE.Mesh(new THREE.BoxGeometry(wIn + 0.08, 0.07, 0.05), dropMat);
    lipS.position.set(bounds.cx, ceilingHeight - 0.035, bounds.cy + dIn / 2 + 0.03);
    group.add(stripN, stripS, stripW, stripE, lipN, lipS);
  } else if (ceilingType === 'grid_600') {
    // 600x600mm office suspended ceiling T-bar grid + LED 600x600 light panels
    const gridMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.5,
      metalness: 0.35,
      transparent,
      opacity,
    });
    const panelLedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.7,
      transparent,
      opacity,
    });

    const step = 0.6;
    const maxLines = 24;
    const stepX = Math.max(step, bounds.spanX / maxLines);
    const stepY = Math.max(step, bounds.spanY / maxLines);

    for (let x = bounds.minX + stepX; x < bounds.maxX - 0.1; x += stepX) {
      if (!pointInPoly({ x, y: bounds.cy }, polygon)) continue;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.015, bounds.spanY * 0.96), gridMat);
      bar.position.set(x, ceilingHeight - 0.008, bounds.cy);
      group.add(bar);
    }
    for (let y = bounds.minY + stepY; y < bounds.maxY - 0.1; y += stepY) {
      if (!pointInPoly({ x: bounds.cx, y }, polygon)) continue;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bounds.spanX * 0.96, 0.015, 0.02), gridMat);
      bar.position.set(bounds.cx, ceilingHeight - 0.008, y);
      group.add(bar);
    }

    // 600x600 LED panel fixtures
    const pCols = Math.max(1, Math.min(4, Math.floor(bounds.spanX / 2.4)));
    const pRows = Math.max(1, Math.min(4, Math.floor(bounds.spanY / 2.4)));
    const panelGeo = new THREE.BoxGeometry(0.56, 0.014, 0.56);
    for (let ix = 0; ix < pCols; ix++) {
      for (let iy = 0; iy < pRows; iy++) {
        const px = bounds.minX + ((ix + 0.5) / pCols) * bounds.spanX;
        const py = bounds.minY + ((iy + 0.5) / pRows) * bounds.spanY;
        if (!pointInPoly({ x: px, y: py }, polygon)) continue;
        const panel = new THREE.Mesh(panelGeo, panelLedMat);
        panel.position.set(px, ceilingHeight - 0.01, py);
        group.add(panel);
      }
    }
  } else if (ceilingType === 'wood_slat') {
    const slatMat = new THREE.MeshStandardMaterial({
      color: options.isSelected ? 0x60a5fa : new THREE.Color(options.color ?? '#A16207').getHex(),
      roughness: 0.65,
      transparent,
      opacity,
    });
    const alongX = bounds.spanX >= bounds.spanY;
    const count = Math.max(4, Math.min(26, Math.floor((alongX ? bounds.spanY : bounds.spanX) / 0.18)));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      if (alongX) {
        const py = bounds.minY + t * bounds.spanY;
        if (!pointInPoly({ x: bounds.cx, y: py }, polygon)) continue;
        const slat = new THREE.Mesh(new THREE.BoxGeometry(bounds.spanX * 0.96, 0.06, 0.045), slatMat);
        slat.position.set(bounds.cx, ceilingHeight - 0.032, py);
        group.add(slat);
      } else {
        const px = bounds.minX + t * bounds.spanX;
        if (!pointInPoly({ x: px, y: bounds.cy }, polygon)) continue;
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.06, bounds.spanY * 0.96), slatMat);
        slat.position.set(px, ceilingHeight - 0.032, bounds.cy);
        group.add(slat);
      }
    }
  } else if (ceilingType === 'exposed_truss') {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.48,
      metalness: 0.65,
      transparent,
      opacity: Math.min(1, opacity + 0.15),
    });
    const alongX = bounds.spanX >= bounds.spanY;
    const primaryCount = Math.max(2, Math.min(7, Math.round((alongX ? bounds.spanX : bounds.spanY) / 3.5)));
    for (let i = 0; i < primaryCount; i++) {
      const t = (i + 0.5) / primaryCount;
      if (alongX) {
        const px = bounds.minX + t * bounds.spanX;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, bounds.spanY * 0.98), steelMat);
        beam.position.set(px, ceilingHeight - 0.14, bounds.cy);
        group.add(beam);
      } else {
        const py = bounds.minY + t * bounds.spanY;
        const beam = new THREE.Mesh(new THREE.BoxGeometry(bounds.spanX * 0.98, 0.28, 0.14), steelMat);
        beam.position.set(bounds.cx, ceilingHeight - 0.14, py);
        group.add(beam);
      }
    }
    // Cross purlins
    const purlinCount = Math.max(2, Math.min(6, Math.round((alongX ? bounds.spanY : bounds.spanX) / 2.2)));
    for (let j = 0; j < purlinCount; j++) {
      const t = (j + 0.5) / purlinCount;
      if (alongX) {
        const py = bounds.minY + t * bounds.spanY;
        const p = new THREE.Mesh(new THREE.BoxGeometry(bounds.spanX * 0.98, 0.08, 0.07), steelMat);
        p.position.set(bounds.cx, ceilingHeight - 0.04, py);
        group.add(p);
      } else {
        const px = bounds.minX + t * bounds.spanX;
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, bounds.spanY * 0.98), steelMat);
        p.position.set(px, ceilingHeight - 0.04, bounds.cy);
        group.add(p);
      }
    }
  }

  if (options.userData) {
    group.userData = options.userData;
  }
  return group;
}

/**
 * Builds the overarching floor/warehouse roof at `floor.defaultCeilingHeight`
 * covering the outer bounding footprint of the floor's walls.
 */
export function buildFloorRoof3DGroup(
  floor: FloorLevel,
  options: { opacity?: number } = {}
): THREE.Group | null {
  if (!floor.ceilingType || floor.ceilingType === 'none') return null;
  if (floor.walls.length < 3) return null;

  // Use outer envelope of all non-demolished walls (or tallest perimeter walls)
  const activeWalls = floor.walls.filter((w) => w.phase !== 'demolish');
  const sourceWalls = activeWalls.length >= 3 ? activeWalls : floor.walls;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of sourceWalls) {
    minX = Math.min(minX, w.start.x, w.end.x);
    maxX = Math.max(maxX, w.start.x, w.end.x);
    minY = Math.min(minY, w.start.y, w.end.y);
    maxY = Math.max(maxY, w.start.y, w.end.y);
  }
  if (!Number.isFinite(minX) || maxX - minX < 0.5 || maxY - minY < 0.5) return null;

  const pad = 0.1;
  const envelope: Point2D[] = [
    { x: minX - pad, y: minY - pad },
    { x: maxX + pad, y: minY - pad },
    { x: maxX + pad, y: maxY + pad },
    { x: minX - pad, y: maxY + pad },
  ];

  return buildCeilingAssembly3D(envelope, floor.ceilingType, floor.defaultCeilingHeight, {
    color: floor.ceilingColor,
    opacity: options.opacity ?? 1,
  });
}
