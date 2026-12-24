import * as THREE from 'three';
import type { FurnitureElement } from '../schema/kuboSchema';

interface BuildOptions {
  isSelected?: boolean;
  isGhost?: boolean;
  opacityOverride?: number;
  isActiveFloor?: boolean;
}

function makeMat(
  color: string | number,
  opts: {
    roughness?: number;
    metalness?: number;
    transparent?: boolean;
    opacity?: number;
    isSelected?: boolean;
    isGhost?: boolean;
    isDemolish?: boolean;
    opacityOverride?: number;
  } = {}
): THREE.MeshStandardMaterial {
  const baseColor = opts.isSelected
    ? new THREE.Color(0x3b82f6)
    : opts.isDemolish
      ? new THREE.Color(0xf43f5e)
      : new THREE.Color(color);

  const effectiveOpacity =
    opts.opacityOverride !== undefined
      ? opts.opacityOverride
      : opts.isGhost
        ? 0.52
        : opts.isDemolish
          ? 0.45
          : (opts.opacity ?? 1);

  return new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.06,
    transparent: Boolean(opts.transparent || effectiveOpacity < 0.99),
    opacity: effectiveOpacity,
    emissive: opts.isSelected ? new THREE.Color(0x1d4ed8) : new THREE.Color(0x000000),
    emissiveIntensity: opts.isSelected ? 0.22 : 0,
  });
}

function addBox(
  group: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = true
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function addCabinetShell(
  group: THREE.Group,
  width: number,
  height: number,
  depth: number,
  frameMaterial: THREE.Material,
  interiorMaterial: THREE.Material
): void {
  addBox(group, 0.04, height, depth, -width / 2 + 0.02, height / 2, 0, frameMaterial);
  addBox(group, 0.04, height, depth, width / 2 - 0.02, height / 2, 0, frameMaterial);
  addBox(group, width, 0.04, depth, 0, 0.02, 0, frameMaterial);
  addBox(group, width, 0.04, depth, 0, height - 0.02, 0, frameMaterial);
  addBox(
    group,
    width - 0.08,
    height - 0.08,
    0.025,
    0,
    height / 2,
    -depth / 2 + 0.05,
    interiorMaterial
  );
}

function addWalkCabinetDoor(
  group: THREE.Group,
  doorId: string,
  width: number,
  height: number,
  depth: number,
  panelMaterial: THREE.Material,
  handleMaterial: THREE.Material,
  isActiveFloor: boolean,
  side: 1 | -1 = 1
): THREE.Group {
  const doorWidth = Math.max(0.08, width - 0.04);
  const doorHeight = Math.max(0.08, height - 0.1);
  const hinge = new THREE.Group();
  hinge.position.set(
    -doorWidth / 2,
    height / 2,
    side * (depth / 2 + 0.005)
  );
  const closedPosition = hinge.position.toArray();
  if (isActiveFloor) {
    hinge.userData = {
      walkDoorId: doorId,
      walkDoorMechanism: 'hinge',
      walkDoorClosedRotation: 0,
      walkDoorOpenRotation: -side * 1.4,
      walkDoorClosedPosition: closedPosition,
      walkDoorOpenPosition: closedPosition,
      walkDoorProgress: 0,
    };
  }
  addBox(hinge, doorWidth, doorHeight, 0.025, doorWidth / 2, 0, 0, panelMaterial);
  addBox(
    hinge,
    0.035,
    Math.min(0.18, doorHeight * 0.22),
    0.035,
    doorWidth - 0.08,
    0,
    side * 0.025,
    handleMaterial,
    false
  );
  group.add(hinge);
  return hinge;
}

/**
 * Builds a procedural architectural 3D model for any Kubo FurnitureElement.
 * Local origin is centered at the floor base (y = 0) of the furniture footprint.
 */
export function buildFurniture3DGroup(item: FurnitureElement, options: BuildOptions = {}): THREE.Group {
  const { isSelected = false, isGhost = false, opacityOverride, isActiveFloor = false } = options;
  const isDemolish = item.phase === 'demolish';
  const group = new THREE.Group();

  const w = item.width;
  const d = item.depth;
  const h = item.height;

  const primaryMat = makeMat(item.color, { isSelected, isGhost, isDemolish, opacityOverride });
  const darkWoodMat = makeMat('#451a03', { roughness: 0.65, isSelected, isGhost, isDemolish, opacityOverride });
  const metalMat = makeMat('#475569', { roughness: 0.35, metalness: 0.6, isSelected, isGhost, isDemolish, opacityOverride });
  const darkInteriorMat = makeMat('#0f172a', { roughness: 0.52, metalness: 0.28, isSelected, isGhost, isDemolish, opacityOverride });
  const whiteMat = makeMat('#f8fafc', { roughness: 0.4, isSelected, isGhost, isDemolish, opacityOverride });
  const cushionMat = makeMat('#e2e8f0', { roughness: 0.9, isSelected, isGhost, isDemolish, opacityOverride });
  const glassMat = makeMat('#7dd3fc', {
    roughness: 0.12,
    metalness: 0.15,
    transparent: true,
    opacity: opacityOverride !== undefined ? Math.min(0.35, opacityOverride) : 0.35,
    isSelected,
    isGhost,
    isDemolish,
  });

  switch (item.presetId) {
    case 'sofa_3': {
      const seatH = h * 0.46;
      const armW = Math.min(0.18, w * 0.1);
      const backD = Math.min(0.22, d * 0.25);
      // Base seat
      addBox(group, w, seatH * 0.72, d, 0, seatH * 0.36 + 0.06, 0, primaryMat);
      // 3 Seat cushions
      const innerW = w - armW * 2;
      const cushionW = innerW / 3 - 0.02;
      for (let i = -1; i <= 1; i++) {
        addBox(group, cushionW, seatH * 0.35, d - backD - 0.04, i * (innerW / 3), seatH * 0.88, backD / 2, primaryMat);
      }
      // Backrest
      addBox(group, w, h - seatH * 0.5, backD, 0, seatH * 0.5 + (h - seatH * 0.5) / 2, -d / 2 + backD / 2, primaryMat);
      // Armrests
      addBox(group, armW, h * 0.72, d, -w / 2 + armW / 2, h * 0.36 + 0.05, 0, primaryMat);
      addBox(group, armW, h * 0.72, d, w / 2 - armW / 2, h * 0.36 + 0.05, 0, primaryMat);
      // 4 legs
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(group, 0.05, 0.08, 0.05, sx * (w / 2 - 0.08), 0.04, sz * (d / 2 - 0.08), darkWoodMat);
        }
      }
      break;
    }

    case 'sofa_l': {
      const seatH = h * 0.46;
      const mainD = Math.min(0.9, d * 0.56);
      const chaiseW = Math.min(0.95, w * 0.38);
      const backD = 0.2;
      const armW = 0.16;
      // Main sofa section along back (-z)
      addBox(group, w, seatH, mainD, 0, seatH / 2 + 0.05, -d / 2 + mainD / 2, primaryMat);
      // Chaise extension on right (+x)
      const extD = d - mainD;
      addBox(group, chaiseW, seatH, extD, w / 2 - chaiseW / 2, seatH / 2 + 0.05, d / 2 - extD / 2, primaryMat);
      // Backrest
      addBox(group, w, h - seatH * 0.5, backD, 0, seatH * 0.5 + (h - seatH * 0.5) / 2, -d / 2 + backD / 2, primaryMat);
      // Armrests
      addBox(group, armW, h * 0.72, mainD, -w / 2 + armW / 2, h * 0.36 + 0.05, -d / 2 + mainD / 2, primaryMat);
      addBox(group, armW, h * 0.72, d * 0.65, w / 2 - armW / 2, h * 0.36 + 0.05, -d / 2 + d * 0.325, primaryMat);
      break;
    }

    case 'coffee_table': {
      const topT = 0.05;
      addBox(group, w, topT, d, 0, h - topT / 2, 0, primaryMat);
      addBox(group, w * 0.82, 0.03, d * 0.75, 0, h * 0.36, 0, darkWoodMat);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(group, 0.045, h - topT, 0.045, sx * (w / 2 - 0.08), (h - topT) / 2, sz * (d / 2 - 0.08), metalMat);
        }
      }
      break;
    }

    case 'tv_console': {
      addBox(group, w, h * 0.78, d, 0, h * 0.39 + 0.08, 0, primaryMat);
      // Subtle TV screen perched above console
      addBox(group, Math.min(w * 0.72, 1.35), 0.72, 0.04, 0, h + 0.44, -d * 0.1, metalMat);
      addBox(group, 0.32, 0.12, 0.18, 0, h + 0.06, -d * 0.1, metalMat);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(group, 0.04, 0.1, 0.04, sx * (w / 2 - 0.1), 0.05, sz * (d / 2 - 0.08), metalMat);
        }
      }
      break;
    }

    case 'bed_queen':
    case 'bed_single': {
      const frameH = 0.28;
      const mattH = 0.22;
      // Bed frame base
      addBox(group, w, frameH, d, 0, frameH / 2, 0, primaryMat);
      // Headboard at -z
      addBox(group, w, h, 0.1, 0, h / 2, -d / 2 + 0.05, primaryMat);
      // Mattress
      addBox(group, w - 0.08, mattH, d - 0.14, 0, frameH + mattH / 2, 0.04, whiteMat);
      // Blanket/duvet on lower 65%
      addBox(group, w - 0.05, mattH * 0.55, d * 0.62, 0, frameH + mattH * 0.85, d * 0.18, cushionMat);
      // Pillows
      const pillowCount = item.presetId === 'bed_queen' ? 2 : 1;
      const pW = pillowCount === 2 ? w * 0.4 : w * 0.6;
      for (let i = 0; i < pillowCount; i++) {
        const px = pillowCount === 2 ? (i === 0 ? -w * 0.23 : w * 0.23) : 0;
        addBox(group, pW, 0.12, 0.38, px, frameH + mattH + 0.06, -d / 2 + 0.34, whiteMat);
      }
      break;
    }

    case 'wardrobe': {
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      // Door seam lines + metallic vertical handles on +z face
      const doors = Math.max(2, Math.round(w / 0.6));
      for (let i = 0; i < doors; i++) {
        const doorCenter = -w / 2 + (w / doors) * (i + 0.5);
        addBox(group, 0.025, 0.45, 0.03, doorCenter + (i % 2 === 0 ? 0.12 : -0.12), h * 0.52, d / 2 + 0.015, metalMat, false);
      }
      break;
    }

    case 'nightstand': {
      addBox(group, w, h * 0.85, d, 0, h * 0.425 + h * 0.15, 0, primaryMat);
      addBox(group, w * 0.35, 0.025, 0.025, 0, h * 0.72, d / 2 + 0.015, metalMat, false);
      addBox(group, w * 0.35, 0.025, 0.025, 0, h * 0.42, d / 2 + 0.015, metalMat, false);
      break;
    }

    case 'kitchen_counter': {
      // Base cabinets
      addBox(group, w, h - 0.05, d - 0.03, 0, (h - 0.05) / 2, 0, primaryMat);
      // Stone countertop
      addBox(group, w + 0.02, 0.05, d, 0, h - 0.025, 0, whiteMat);
      // Stainless sink basin on left
      addBox(group, Math.min(0.68, w * 0.28), 0.03, d * 0.68, -w * 0.25, h + 0.005, 0, metalMat, false);
      // Faucet
      addBox(group, 0.03, 0.24, 0.03, -w * 0.25, h + 0.12, -d * 0.32, metalMat, false);
      // Induction cooktop on right
      addBox(group, Math.min(0.68, w * 0.28), 0.02, d * 0.65, w * 0.24, h + 0.01, 0, darkWoodMat, false);
      break;
    }

    case 'dining_table': {
      const topT = 0.05;
      addBox(group, w, topT, d, 0, h - topT / 2, 0, primaryMat);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(group, 0.055, h - topT, 0.055, sx * (w / 2 - 0.1), (h - topT) / 2, sz * (d / 2 - 0.1), darkWoodMat);
        }
      }
      // 6 dining chairs (3 on each long side)
      const chairsPerSide = Math.max(2, Math.round(w / 0.6));
      for (const side of [-1, 1]) {
        for (let i = 0; i < chairsPerSide; i++) {
          const cx = -w / 2 + (w / chairsPerSide) * (i + 0.5);
          const cz = side * (d / 2 + 0.18);
          addBox(group, 0.4, 0.04, 0.4, cx, 0.45, cz, cushionMat);
          addBox(group, 0.4, 0.42, 0.04, cx, 0.66, cz + side * 0.18, darkWoodMat);
        }
      }
      break;
    }

    case 'fridge': {
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      // Twin vertical handles
      addBox(group, 0.025, h * 0.55, 0.04, -0.06, h * 0.55, d / 2 + 0.02, metalMat, false);
      addBox(group, 0.025, h * 0.55, 0.04, 0.06, h * 0.55, d / 2 + 0.02, metalMat, false);
      break;
    }

    case 'toilet': {
      // Cistern tank at back (-z)
      addBox(group, w, h, d * 0.34, 0, h / 2, -d / 2 + (d * 0.34) / 2, primaryMat);
      // Bowl base + seat
      addBox(group, w * 0.88, h * 0.52, d * 0.66, 0, (h * 0.52) / 2, d * 0.17, primaryMat);
      break;
    }

    case 'vanity_sink': {
      // Floating/standing cabinet
      addBox(group, w, h * 0.72, d, 0, h * 0.36 + h * 0.22, 0, primaryMat);
      // Basin counter top
      addBox(group, w + 0.02, 0.05, d + 0.02, 0, h - 0.025, 0, whiteMat);
      // Wall mirror above
      addBox(group, w * 0.86, 0.75, 0.03, 0, h + 0.55, -d / 2 + 0.02, glassMat, false);
      break;
    }

    case 'shower_cabin': {
      // Floor tray
      addBox(group, w, 0.07, d, 0, 0.035, 0, whiteMat);
      // Two translucent glass walls (front + right)
      addBox(group, w, h - 0.07, 0.025, 0, 0.07 + (h - 0.07) / 2, d / 2 - 0.015, glassMat, false);
      addBox(group, 0.025, h - 0.07, d, w / 2 - 0.015, 0.07 + (h - 0.07) / 2, 0, glassMat, false);
      // Top chrome frame bars
      addBox(group, w, 0.03, 0.03, 0, h, d / 2 - 0.015, metalMat, false);
      addBox(group, 0.03, 0.03, d, w / 2 - 0.015, h, 0, metalMat, false);
      break;
    }

    case 'work_desk': {
      const topT = 0.04;
      addBox(group, w, topT, d, 0, h - topT / 2, 0, primaryMat);
      // Side metal legs
      addBox(group, 0.05, h - topT, d - 0.08, -w / 2 + 0.06, (h - topT) / 2, 0, metalMat);
      addBox(group, 0.05, h - topT, d - 0.08, w / 2 - 0.06, (h - topT) / 2, 0, metalMat);
      // Office chair tucked in front (+z)
      addBox(group, 0.46, 0.06, 0.46, 0, 0.45, d / 2 + 0.22, metalMat);
      addBox(group, 0.44, 0.48, 0.06, 0, 0.72, d / 2 + 0.42, metalMat);
      addBox(group, 0.06, 0.42, 0.06, 0, 0.21, d / 2 + 0.22, metalMat);
      break;
    }

    case 'bookshelf': {
      // Side walls + back panel
      addBox(group, 0.03, h, d, -w / 2 + 0.015, h / 2, 0, primaryMat);
      addBox(group, 0.03, h, d, w / 2 - 0.015, h / 2, 0, primaryMat);
      addBox(group, w, h, 0.02, 0, h / 2, -d / 2 + 0.01, primaryMat);
      // 5 horizontal shelves
      const levels = 5;
      for (let i = 0; i <= levels; i++) {
        const sy = (h / levels) * i;
        addBox(group, w, 0.03, d, 0, Math.min(h - 0.015, Math.max(0.015, sy)), 0, primaryMat);
      }
      break;
    }

    case 'stair_straight': {
      const steps = Math.max(8, Math.round(h / 0.18));
      const treadD = d / steps;
      const stepH = h / steps;
      for (let i = 0; i < steps; i++) {
        const curH = stepH * (i + 1);
        const sz = -d / 2 + treadD * (i + 0.5);
        addBox(group, w - 0.06, curH, treadD, 0, curH / 2, sz, primaryMat);
      }
      // Subtle side handrails
      const railLen = Math.hypot(d, h);
      const slope = Math.atan2(h, d);
      for (const side of [-1, 1]) {
        const railGeo = new THREE.BoxGeometry(0.04, 0.05, railLen);
        const rail = new THREE.Mesh(railGeo, metalMat);
        rail.position.set(side * (w / 2 - 0.03), h / 2 + 0.85, 0);
        rail.rotation.x = -slope;
        rail.castShadow = true;
        group.add(rail);
      }
      break;
    }

    case 'server_rack_42u':
    case 'server_rack_27u': {
      // Open steel frame with independently operable front and rear doors.
      const chassisMat = makeMat('#1e293b', { roughness: 0.45, metalness: 0.55, isSelected, isGhost, isDemolish, opacityOverride });
      const panelMat = makeMat('#0f172a', { roughness: 0.5, metalness: 0.4, isSelected, isGhost, isDemolish, opacityOverride });
      const ledGreen = new THREE.MeshBasicMaterial({ color: 0x10b981 });
      const ledBlue = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

      // Main cabinet frame and rear backing
      addCabinetShell(group, w, h - 0.06, d - 0.04, chassisMat, panelMat);
      // 4 leveling feet / casters
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBox(group, 0.06, 0.06, 0.06, sx * (w / 2 - 0.05), 0.03, sz * (d / 2 - 0.06), metalMat);
        }
      }
      // Top color-coded cap (Blue for 42U, Amber for 27U — matches technical floorplan legend!)
      addBox(group, w + 0.01, 0.04, d + 0.01, 0, h - 0.02, 0, primaryMat);
      addWalkCabinetDoor(group, `furniture:${item.id}:front`, w, h - 0.04, d, panelMat, metalMat, isActiveFloor);
      addWalkCabinetDoor(group, `furniture:${item.id}:rear`, w, h - 0.04, d, panelMat, metalMat, isActiveFloor, -1);
      // Front server blade horizontal ribs + tiny status LEDs
      const bladeCount = item.presetId === 'server_rack_42u' ? 8 : 5;
      for (let i = 0; i < bladeCount; i++) {
        const by = 0.22 + (i / bladeCount) * (h - 0.36);
        addBox(group, w - 0.1, 0.06, 0.02, 0, by, d / 2 - 0.06, metalMat, false);
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.025, 0.015, 0.015),
          i % 2 === 0 ? ledGreen : ledBlue
        );
        led.position.set(w / 2 - 0.1, by, d / 2 - 0.045);
        group.add(led);
      }
      break;
    }

    case 'ups_cabinet': {
      // Industrial UPS enclosure with an operable front door and visible inner bay.
      const bodyMat = makeMat('#334155', { roughness: 0.42, metalness: 0.5, isSelected, isGhost, isDemolish, opacityOverride });
      addCabinetShell(group, w, h, d, bodyMat, darkInteriorMat);
      addBox(group, w + 0.012, 0.05, d + 0.012, 0, h - 0.025, 0, primaryMat);
      const door = addWalkCabinetDoor(
        group,
        `furniture:${item.id}:front`,
        w,
        h,
        d,
        primaryMat,
        metalMat,
        isActiveFloor
      );
      addBox(
        door,
        w * 0.65,
        0.11,
        0.02,
        (w - 0.04) / 2,
        h * 0.28,
        0.028,
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
        false
      );
      break;
    }

    case 'electrical_panel': {
      // Industrial distribution enclosure with visible breakers behind an operable door.
      const bodyMat = makeMat('#475569', { roughness: 0.38, metalness: 0.55, isSelected, isGhost, isDemolish, opacityOverride });
      const interiorMat = makeMat('#1e293b', { roughness: 0.62, metalness: 0.2, isSelected, isGhost, isDemolish, opacityOverride });
      addCabinetShell(group, w, h, d, bodyMat, interiorMat);
      for (let i = 0; i < 3; i++) {
        addBox(group, Math.max(0.06, (w - 0.16) / 3), h * 0.44, 0.07, -w / 3 + i * (w / 3), h * 0.52, d / 2 - 0.11, metalMat);
      }
      const door = addWalkCabinetDoor(
        group,
        `furniture:${item.id}:front`,
        w,
        h,
        d,
        primaryMat,
        metalMat,
        isActiveFloor
      );
      // 3-phase pilot lights (Red, Yellow, Green) at top of panel
      const lampColors = [0xef4444, 0xf59e0b, 0x10b981];
      lampColors.forEach((col, i) => {
        const lamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.035, 0.035, 0.02),
          new THREE.MeshBasicMaterial({ color: col })
        );
        lamp.position.set((w - 0.04) / 2 - 0.12 + i * 0.07, h * 0.32, 0.03);
        door.add(lamp);
      });
      break;
    }

    case 'ac_server': {
      // Sleek wall-mounted / ceiling-hung Server Room AC unit with air-flow vent louver & sky accent
      addBox(group, w, h, d, 0, h / 2, 0, whiteMat);
      // Top color accent strip
      addBox(group, w + 0.008, 0.035, d + 0.008, 0, h - 0.018, 0, primaryMat);
      // Dark air outlet vent slot along bottom front edge
      addBox(group, 0.03, h * 0.28, d - 0.08, -w / 2 - 0.005, h * 0.25, 0, metalMat, false);
      addBox(group, 0.03, h * 0.28, d - 0.08, w / 2 + 0.005, h * 0.25, 0, metalMat, false);
      break;
    }

    case 'raised_floor_step': {
      // Anti-slip +150mm raised floor entry step with steel safety nosing
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      addBox(group, w, 0.02, 0.04, 0, h - 0.01, d / 2 - 0.02, metalMat, false);
      addBox(group, w, 0.02, 0.04, 0, h - 0.01, -d / 2 + 0.02, metalMat, false);
      break;
    }

    case 'battery_cabinet': {
      const bodyMat = makeMat('#312e81', { roughness: 0.5, metalness: 0.45, isSelected, isGhost, isDemolish, opacityOverride });
      addCabinetShell(group, w, h, d, bodyMat, darkInteriorMat);
      addBox(group, w + 0.012, 0.045, d + 0.012, 0, h - 0.022, 0, primaryMat);
      // 4 horizontal battery shelf tiers visible on front face
      for (let i = 0; i < 4; i++) {
        addBox(group, w - 0.1, 0.02, 0.08, 0, 0.25 + i * ((h - 0.35) / 4), d / 2 - 0.08, metalMat, false);
      }
      // DC breaker indicator box at top
      addBox(group, 0.12, 0.08, 0.03, 0, h - 0.14, d / 2 - 0.05, new THREE.MeshBasicMaterial({ color: 0xf59e0b }), false);
      addWalkCabinetDoor(
        group,
        `furniture:${item.id}:front`,
        w,
        h,
        d,
        primaryMat,
        metalMat,
        isActiveFloor
      );
      break;
    }

    case 'lioa_stabilizer': {
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      addBox(group, w * 0.65, 0.08, 0.02, 0, h - 0.12, d / 2 + 0.006, whiteMat, false);
      addBox(group, 0.06, 0.06, 0.02, -0.04, h - 0.12, d / 2 + 0.01, metalMat, false);
      addBox(group, 0.06, 0.06, 0.02, 0.04, h - 0.12, d / 2 + 0.01, metalMat, false);
      break;
    }

    case 'vertical_cable_ladder': {
      // Vertical 300x50 steel cable ladder with side rails, rungs every 0.25m & red firestop collar at ceiling
      const railW = 0.022;
      addBox(group, railW, h, d, -w / 2 + railW / 2, h / 2, 0, primaryMat);
      addBox(group, railW, h, d, w / 2 - railW / 2, h / 2, 0, primaryMat);
      const rungs = Math.max(4, Math.floor(h / 0.25));
      for (let i = 1; i < rungs; i++) {
        addBox(group, w - railW * 2, 0.018, d * 0.7, 0, (h / rungs) * i, 0, primaryMat, false);
      }
      // Firestop wall penetration seal collar near top
      const fireMat = makeMat('#ef4444', { roughness: 0.6, isSelected, isGhost, isDemolish, opacityOverride });
      addBox(group, w + 0.08, 0.07, d + 0.06, 0, h - 0.15, 0, fireMat, false);
      break;
    }

    case 'plc_fire_panel': {
      const bodyMat = makeMat('#475569', { roughness: 0.4, metalness: 0.45, isSelected, isGhost, isDemolish, opacityOverride });
      addCabinetShell(group, w, h, d, bodyMat, darkInteriorMat);
      const door = addWalkCabinetDoor(
        group,
        `furniture:${item.id}:front`,
        w,
        h,
        d,
        primaryMat,
        metalMat,
        isActiveFloor
      );
      addBox(door, w - 0.08, h * 0.32, 0.02, (w - 0.04) / 2, h * 0.16, 0.02, new THREE.MeshBasicMaterial({ color: 0x0f172a }), false);
      addBox(door, 0.04, 0.04, 0.02, (w - 0.04) / 2 - w * 0.2, -h * 0.2, 0.025, new THREE.MeshBasicMaterial({ color: 0x10b981 }), false);
      addBox(door, 0.04, 0.04, 0.02, (w - 0.04) / 2, -h * 0.2, 0.025, new THREE.MeshBasicMaterial({ color: 0xef4444 }), false);
      break;
    }

    case 'floor_grommet': {
      const frameMat = makeMat('#1e293b', { roughness: 0.5, metalness: 0.5, isSelected, isGhost, isDemolish, opacityOverride });
      addBox(group, w, h, d, 0, h / 2, 0, frameMat, false);
      addBox(group, w - 0.03, h + 0.004, d - 0.03, 0, h / 2, 0, primaryMat, false);
      break;
    }

    case 'tdk_control_panel':
    case 'network_rack_10u': {
      const shellMat = makeMat('#475569', { roughness: 0.38, metalness: 0.5, isSelected, isGhost, isDemolish, opacityOverride });
      addCabinetShell(group, w, h, d, shellMat, darkInteriorMat);
      // PLC / Switch DIN rail inside
      addBox(group, w * 0.72, h * 0.22, d * 0.35, 0, h * 0.62, -d * 0.1, metalMat, false);
      addBox(group, w * 0.72, h * 0.16, d * 0.3, 0, h * 0.3, -d * 0.1, metalMat, false);
      const door = addWalkCabinetDoor(
        group,
        `furniture:${item.id}:front`,
        w,
        h,
        d,
        primaryMat,
        metalMat,
        isActiveFloor
      );
      if (item.presetId === 'tdk_control_panel') {
        // Siemens HMI Smart 700 screen on door
        addBox(door, w * 0.52, h * 0.28, 0.02, (w - 0.04) / 2, h * 0.14, 0.022, new THREE.MeshBasicMaterial({ color: 0x0ea5e9 }), false);
        addBox(door, 0.03, 0.03, 0.02, (w - 0.04) / 2 - 0.06, -h * 0.18, 0.024, new THREE.MeshBasicMaterial({ color: 0x22c55e }), false);
        addBox(door, 0.03, 0.03, 0.02, (w - 0.04) / 2 + 0.06, -h * 0.18, 0.024, new THREE.MeshBasicMaterial({ color: 0xef4444 }), false);
      } else {
        // Tempered glass window on 10U rack door
        addBox(door, w * 0.72, h * 0.72, 0.014, (w - 0.04) / 2, 0, 0.018, glassMat, false);
      }
      break;
    }

    case 'env_sensor_hts401':
    case 'gas_sensor_prosense': {
      addBox(group, w, h * 0.72, d, 0, h * 0.64, 0, primaryMat);
      // Lower sensor probe cylinder
      const probe = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.min(w, d) * 0.24, Math.min(w, d) * 0.24, h * 0.36, 12),
        metalMat
      );
      probe.position.set(0, h * 0.18, 0);
      group.add(probe);
      addBox(group, w * 0.5, h * 0.2, 0.012, 0, h * 0.72, d / 2 + 0.005, new THREE.MeshBasicMaterial({ color: 0x0f172a }), false);
      break;
    }

    case 'fire_panel_yunyang': {
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      addBox(group, w * 0.78, h * 0.28, 0.015, 0, h * 0.68, d / 2 + 0.006, whiteMat, false);
      for (let i = 0; i < 4; i++) {
        addBox(group, 0.024, 0.024, 0.016, -w * 0.24 + i * (w * 0.16), h * 0.34, d / 2 + 0.008, new THREE.MeshBasicMaterial({ color: i === 0 ? 0x22c55e : 0xf59e0b }), false);
      }
      break;
    }

    case 'solar_inverter': {
      addBox(group, w, h, d, 0, h / 2, 0, whiteMat);
      addBox(group, w * 0.96, h * 0.18, d + 0.01, 0, h * 0.88, 0, primaryMat, false);
      addBox(group, w * 0.4, h * 0.12, 0.015, 0, h * 0.45, d / 2 + 0.008, new THREE.MeshBasicMaterial({ color: 0x10b981 }), false);
      break;
    }

    case 'video_wall_65': {
      const bezelMat = makeMat('#0f172a', { roughness: 0.3, metalness: 0.6, isSelected, isGhost, isDemolish, opacityOverride });
      addBox(group, w, h, d, 0, h / 2, 0, bezelMat);
      const screenMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        roughness: 0.2,
      });
      // 2x3 grid of 65" displays
      const cols = 3;
      const rows = 2;
      const cellW = (w - 0.08) / cols;
      const cellH = (h - 0.06) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          addBox(
            group,
            cellW - 0.018,
            cellH - 0.018,
            0.015,
            -w / 2 + 0.04 + cellW * (c + 0.5),
            0.03 + cellH * (r + 0.5),
            d / 2 + 0.008,
            screenMat,
            false
          );
        }
      }
      break;
    }

    case 'ptz_keyboard': {
      addBox(group, w, h * 0.55, d, 0, h * 0.28, 0, primaryMat);
      addBox(group, w * 0.42, 0.016, d * 0.48, -w * 0.2, h * 0.58, -d * 0.08, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }), false);
      // 4D Joystick
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, h * 0.55, 10), metalMat);
      stick.position.set(w * 0.24, h * 0.72, 0);
      group.add(stick);
      break;
    }

    case 'nvr_128ch': {
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 6; c++) {
          addBox(
            group,
            (w - 0.08) / 6 - 0.01,
            h * 0.34,
            0.014,
            -w / 2 + 0.04 + ((w - 0.08) / 6) * (c + 0.5),
            h * (0.28 + r * 0.42),
            d / 2 + 0.006,
            metalMat,
            false
          );
        }
      }
      break;
    }

    default: {
      addBox(group, w, h, d, 0, h / 2, 0, primaryMat);
      break;
    }
  }

  // Selection outline ring on floor when selected
  if (isSelected) {
    const pad = 0.08;
    const outlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + pad, Math.max(0.15, h + 0.05), d + pad));
    const outlineMat = new THREE.LineBasicMaterial({ color: 0x3b82f6 });
    const outline = new THREE.LineSegments(outlineGeo, outlineMat);
    outline.position.y = Math.max(0.15, h + 0.05) / 2;
    group.add(outline);
  }

  group.position.set(item.position.x, item.elevationOffset ?? 0, item.position.y);
  group.rotation.y = -item.rotation;
  group.userData = { kuboType: 'furniture', kuboId: item.id };
  return group;
}
