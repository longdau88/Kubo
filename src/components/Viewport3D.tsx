import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Box,
  Check,
  Compass,
  Eye,
  Footprints,
  Layers,
  Magnet,
  RotateCcw,
  RotateCw,
  Scissors,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import {
  applyOrthoSnap,
  computeSnappedPoint,
  computeWallSolidBoxes,
  distance2D,
  findNearestWallForOpening,
  formatDimension,
  polygonArea,
  polygonCentroid,
  roundToMm,
  snapPoint,
  wallAngle,
  wallLength,
  type OpeningSnapPreview,
} from '../core/geometry/geometryEngine';
import { buildFurniture3DGroup } from '../core/furniture/furniture3DBuilder';
import { getFurniturePreset } from '../core/furniture/furnitureCatalog';
import {
  buildCableTray3DGroup,
  buildRaisedFloor3DAssembly,
  buildRaisedFloorZone3DGroup,
} from '../core/mep/cableTray3DBuilder';
import {
  CEILING_PRESETS,
  DOOR_PRESETS,
  WINDOW_PRESETS,
  getDoorPreset,
  getWindowPreset,
} from '../core/architecture/architecturalCatalog';
import {
  buildCeilingAssembly3D,
  buildFloorRoof3DGroup,
  buildOpening3DGroup,
  computeRoomNestingDepth,
} from '../core/architecture/openingAndCeiling3DBuilder';
import {
  buildCustomModel3DGroup,
  disposeObject3DDeep,
  subscribeCustomModelLoaded,
} from '../core/models/customModelLoader';
import {
  getCachedMediaDataUrl,
  loadMediaDataUrl,
  subscribeMediaUpdated,
} from '../core/models/mediaStorage';
import { CUSTOM_MODEL_DRAG_MIME, FURNITURE_DRAG_MIME } from './FurnitureLibraryPanel';
import type {
  CeilingViewMode,
  CustomModelAsset,
  FloorLevel,
  FurnitureElement,
  FurniturePresetId,
  MaterialItem,
  PhaseFilter,
  Point2D,
  Point3D,
  SitePin,
  StructureElement,
  StructureType,
} from '../core/schema/kuboSchema';

const PIN_HEX_MAP: Record<SitePin['category'], number> = {
  mep_electric: 0xf59e0b,
  mep_plumbing: 0x0ea5e9,
  defect: 0xf43f5e,
  note: 0x8b5cf6,
  photo: 0x10b981,
};

const SNAP_HEX_MAP: Record<'endpoint' | 'wall' | 'grid', number> = {
  endpoint: 0x10b981,
  wall: 0xf59e0b,
  grid: 0x3b82f6,
};

interface FloatingBadgeState {
  primary: string;
  secondary?: string;
  variant: 'blue' | 'amber' | 'violet' | 'rose';
}

interface Measure3DState {
  start: THREE.Vector3;
  end: THREE.Vector3 | null;
}

function disposeObject3D(root: THREE.Object3D): void {
  disposeObject3DDeep(root);
}

function clearGroup(group: THREE.Group | null): void {
  if (!group) return;
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject3D(child);
  }
}

function createCylinderBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  material: THREE.Material
): THREE.Mesh | null {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.005) return null;
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.renderOrder = 998;
  return mesh;
}

function createPreviewWallBox(
  start: Point2D,
  end: Point2D,
  height: number,
  thickness: number,
  fillMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial
): THREE.Group | null {
  const len = distance2D(start, end);
  if (len < 0.05) return null;
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const g = new THREE.Group();
  g.position.set(start.x, 0, start.y);
  g.rotation.y = -angle;

  const geo = new THREE.BoxGeometry(len, height, thickness);
  const mesh = new THREE.Mesh(geo, fillMat);
  mesh.position.set(len / 2, height / 2, 0);
  g.add(mesh);

  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
  edges.position.copy(mesh.position);
  g.add(edges);
  return g;
}

function buildStructure3DGroup(
  st: StructureElement,
  options: { isSelected?: boolean; isGhost?: boolean; opacityOverride?: number } = {}
): THREE.Group {
  const { isSelected = false, isGhost = false, opacityOverride } = options;
  const isDemolish = st.phase === 'demolish';
  const group = new THREE.Group();

  const baseColor = isSelected
    ? 0x3b82f6
    : isDemolish
      ? 0xf43f5e
      : st.type === 'column'
        ? 0x64748b
        : st.type === 'beam'
          ? 0x94a3b8
          : 0x0e7490;

  const baseOpacity = isGhost
    ? 0.48
    : isDemolish
      ? 0.45
      : st.type === 'beam'
        ? 0.82
        : 1;
  const finalOpacity = opacityOverride !== undefined ? Math.min(baseOpacity, opacityOverride) : baseOpacity;

  const mat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: st.type === 'shaft' ? 0.5 : 0.82,
    metalness: st.type === 'shaft' ? 0.2 : 0.05,
    transparent: finalOpacity < 0.99,
    opacity: finalOpacity,
    emissive: isSelected ? new THREE.Color(0x1d4ed8) : new THREE.Color(0x000000),
    emissiveIntensity: isSelected ? 0.25 : 0,
  });

  const geo =
    st.shape === 'round'
      ? new THREE.CylinderGeometry(0.5, 0.5, st.height, 24)
      : new THREE.BoxGeometry(st.width, st.height, st.depth);

  const mesh = new THREE.Mesh(geo, mat);
  if (st.shape === 'round') {
    mesh.scale.set(st.width, 1, st.depth);
  }
  mesh.position.y = st.height / 2;
  mesh.castShadow = !isGhost && finalOpacity > 0.6;
  mesh.receiveShadow = !isGhost && finalOpacity > 0.6;
  group.add(mesh);

  // Subtle architectural edge accent (amber for overhead beams, cyan for MEP shafts, blue when selected)
  if (st.type === 'beam' || st.type === 'shaft' || isSelected || isGhost) {
    const edgeColor = isSelected
      ? 0x60a5fa
      : st.type === 'beam'
        ? 0xf59e0b
        : st.type === 'shaft'
          ? 0x38bdf8
          : 0x93c5fd;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: edgeColor })
    );
    edges.position.copy(mesh.position);
    edges.scale.copy(mesh.scale);
    group.add(edges);
  }

  group.position.set(st.position.x, st.elevationOffset, st.position.y);
  group.rotation.y = -st.rotation;
  group.userData = { kuboType: 'structure', kuboId: st.id };
  return group;
}

function buildFloor3DGroup(
  floor: FloorLevel,
  materials: MaterialItem[],
  customModels: CustomModelAsset[],
  phaseFilter: PhaseFilter,
  selection: { type: string; id: string } | null,
  options: { isActiveFloor: boolean; opacityOverride?: number; ceilingViewMode?: CeilingViewMode }
): THREE.Group {
  const { isActiveFloor, opacityOverride, ceilingViewMode = 'xray' } = options;
  const group = new THREE.Group();
  group.position.y = floor.elevation;

  const matLookup = new Map(materials.map((m) => [m.id, m]));
  const isFaded = opacityOverride !== undefined && opacityOverride < 0.99;

  // 1. Floor Slabs from detected/defined Rooms (offset nested rooms slightly to prevent z-fighting)
  for (let roomIdx = 0; roomIdx < floor.rooms.length; roomIdx++) {
    const room = floor.rooms[roomIdx];
    if (room.polygon.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(room.polygon[0].x, -room.polygon[0].y);
    for (let i = 1; i < room.polygon.length; i++) {
      shape.lineTo(room.polygon[i].x, -room.polygon[i].y);
    }
    shape.closePath();

    const floorGeo = new THREE.ShapeGeometry(shape);
    const matDef = matLookup.get(room.floorMaterialId);
    const isSelected = isActiveFloor && selection?.type === 'room' && selection.id === room.id;

    const floorMat = new THREE.MeshStandardMaterial({
      color: isSelected ? 0x3b82f6 : new THREE.Color(matDef?.color ?? '#C29B6F'),
      roughness: room.floorMaterialId.includes('tile') ? 0.35 : 0.72,
      metalness: 0.05,
      side: THREE.DoubleSide,
      transparent: isFaded,
      opacity: opacityOverride ?? 1,
    });

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    const nestingDepth = computeRoomNestingDepth(roomIdx, floor.rooms);
    const floorBaseY = 0.015 + nestingDepth * 0.006;
    floorMesh.position.y = floorBaseY;
    floorMesh.receiveShadow = !isFaded;
    if (isActiveFloor) {
      floorMesh.userData = { kuboType: 'room', kuboId: room.id };
    }
    group.add(floorMesh);

    // 1b. Raised Technical Floor (+150mm 600x600 modular tiles & skirt) when enabled on room
    if ((room.raisedFloorHeight ?? 0) > 0.01) {
      const rfGroup = buildRaisedFloor3DAssembly(room, floorBaseY, isSelected, opacityOverride);
      if (rfGroup) {
        group.add(rfGroup);
      }
    }
  }

  // 1c. User-Drawn Modular Raised Technical Floor Zones (custom rectangles / L-notched polygons + steel pedestals)
  for (const rfZone of floor.raisedFloors ?? []) {
    if (phaseFilter !== 'all' && rfZone.phase !== phaseFilter) continue;
    const isSelected = isActiveFloor && selection?.type === 'raised_floor' && selection.id === rfZone.id;
    const rfGroup = buildRaisedFloorZone3DGroup(rfZone, 0.022, isSelected, opacityOverride);
    if (rfGroup) {
      if (!isActiveFloor) {
        rfGroup.userData = {};
      }
      group.add(rfGroup);
    }
  }

  // 2. Walls (filtered by PhaseFilter) with real 3D cutouts around Doors & Windows
  const visibleWalls = floor.walls.filter((w) => phaseFilter === 'all' || w.phase === phaseFilter);

  for (const wall of visibleWalls) {
    const wallOpenings = floor.openings.filter((o) => o.wallId === wall.id);
    const boxes = computeWallSolidBoxes(wall, wallOpenings);
    const angle = wallAngle(wall);
    const isSelected = isActiveFloor && selection?.type === 'wall' && selection.id === wall.id;
    const matDef = matLookup.get(wall.materialId);

    const wallColor = isSelected
      ? new THREE.Color(0x3b82f6)
      : wall.phase === 'demolish'
        ? new THREE.Color(0xf43f5e)
        : wall.phase === 'new'
          ? new THREE.Color(0xd1fae5)
          : new THREE.Color(matDef?.color ?? '#E2E8F0');

    const baseOpacity = wall.phase === 'demolish' ? 0.45 : 1;
    const finalOpacity = opacityOverride !== undefined ? Math.min(baseOpacity, opacityOverride) : baseOpacity;

    const wallMat = new THREE.MeshStandardMaterial({
      color: wallColor,
      roughness: 0.85,
      metalness: 0.02,
      transparent: finalOpacity < 0.99,
      opacity: finalOpacity,
    });

    const wallGroup = new THREE.Group();
    wallGroup.position.set(wall.start.x, 0, wall.start.y);
    wallGroup.rotation.y = -angle;
    if (isActiveFloor) {
      wallGroup.userData = { kuboType: 'wall', kuboId: wall.id };
    }

    for (const box of boxes) {
      const segW = box.xEnd - box.xStart;
      const segH = box.yTop - box.yBottom;
      if (segW < 0.005 || segH < 0.005) continue;

      const geo = new THREE.BoxGeometry(segW, segH, wall.thickness);
      const mesh = new THREE.Mesh(geo, wallMat);
      mesh.position.set(box.xStart + segW / 2, box.yBottom + segH / 2, 0);
      mesh.castShadow = !isFaded;
      mesh.receiveShadow = !isFaded;
      if (isActiveFloor) {
        mesh.userData = { kuboType: 'wall', kuboId: wall.id };
      }
      wallGroup.add(mesh);
    }

    // 3. Render detailed 3D Door / Window variants inside the wall cutouts
    for (const op of wallOpenings) {
      const opSelected = isActiveFloor && selection?.type === 'opening' && selection.id === op.id;
      const opGroup = buildOpening3DGroup(op, wall.thickness, {
        isSelected: opSelected,
        isActiveFloor,
        opacityOverride,
      });
      wallGroup.add(opGroup);
    }

    group.add(wallGroup);
  }

  // 4. 3D Furniture & Custom Imported 3D Model Elements (filtered by PhaseFilter)
  const visibleFurniture = (floor.furniture ?? []).filter(
    (f) => phaseFilter === 'all' || f.phase === phaseFilter
  );
  const customModelMap = new Map(customModels.map((m) => [m.id, m]));
  for (const item of visibleFurniture) {
    const isSelected = isActiveFloor && selection?.type === 'furniture' && selection.id === item.id;
    const furnGroup =
      item.presetId === 'custom_model'
        ? buildCustomModel3DGroup(
            item,
            item.customModelId ? customModelMap.get(item.customModelId) : undefined,
            { isSelected, opacityOverride }
          )
        : buildFurniture3DGroup(item, {
            isSelected,
            opacityOverride,
          });
    if (!isActiveFloor) {
      furnGroup.userData = {};
    }
    group.add(furnGroup);
  }

  // 4b. Structural Elements (Columns, Beams, Technical Shafts)
  const visibleStructures = (floor.structures ?? []).filter(
    (s) => phaseFilter === 'all' || s.phase === phaseFilter
  );
  for (const st of visibleStructures) {
    const isSelected = isActiveFloor && selection?.type === 'structure' && selection.id === st.id;
    const stGroup = buildStructure3DGroup(st, { isSelected, opacityOverride });
    if (!isActiveFloor) {
      stGroup.userData = {};
    }
    group.add(stGroup);
  }

  // 4c. 3D Ceilings per Room + Overarching Building/Warehouse Roof
  if (ceilingViewMode !== 'hidden' && phaseFilter !== 'demolish') {
    for (const room of floor.rooms) {
      if (!room.ceilingType || room.ceilingType === 'none' || room.polygon.length < 3) continue;
      const ceilH = room.ceilingHeight ?? floor.defaultCeilingHeight;
      const isLowEnclosed = ceilH < floor.defaultCeilingHeight - 0.15;
      const isSelected = isActiveFloor && selection?.type === 'room' && selection.id === room.id;

      // In X-Ray mode, keep low enclosed interior rooms solid while making full-height roofs semi-transparent
      const baseCeilOp =
        ceilingViewMode === 'xray' ? (isLowEnclosed ? 1 : 0.42) : 1;
      const finalCeilOp =
        opacityOverride !== undefined ? Math.min(baseCeilOp, opacityOverride) : baseCeilOp;

      const ceilGroup = buildCeilingAssembly3D(room.polygon, room.ceilingType, ceilH, {
        color: room.ceilingColor,
        isSelected,
        opacity: finalCeilOp,
      });
      if (ceilGroup) {
        if (isActiveFloor && finalCeilOp >= 0.5) {
          ceilGroup.userData = { kuboType: 'room', kuboId: room.id };
        }
        group.add(ceilGroup);
      }
    }

    if (
      floor.ceilingType &&
      floor.ceilingType !== 'none' &&
      (ceilingViewMode === 'xray' || ceilingViewMode === 'show_all')
    ) {
      const baseRoofOp = ceilingViewMode === 'xray' ? 0.38 : 1;
      const finalRoofOp =
        opacityOverride !== undefined ? Math.min(baseRoofOp, opacityOverride) : baseRoofOp;
      const roofGroup = buildFloorRoof3DGroup(floor, { opacity: finalRoofOp });
      if (roofGroup) {
        group.add(roofGroup);
      }
    }
  }

  // 5. 3D Site Pins (active floor only so multi-floor stays clean)
  if (isActiveFloor) {
    for (const pin of floor.pins) {
      const isSelected = selection?.type === 'pin' && selection.id === pin.id;
      const color = isSelected ? 0x2563eb : PIN_HEX_MAP[pin.category];

      const pinGroup = new THREE.Group();
      pinGroup.position.set(pin.position.x, 0, pin.position.y);
      pinGroup.userData = { kuboType: 'pin', kuboId: pin.id };

      const height = Math.max(0.3, pin.position.z);
      const stemGeo = new THREE.CylinderGeometry(0.02, 0.02, height, 8);
      const stemMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 });
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = height / 2;
      pinGroup.add(stem);

      const headGeo = new THREE.SphereGeometry(isSelected ? 0.18 : 0.14, 16, 16);
      const headMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.4,
        roughness: 0.25,
      });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = height;
      head.castShadow = true;
      pinGroup.add(head);

      // Emerald halo ring around pin head when field photos are attached!
      if ((pin.photos?.length ?? 0) > 0) {
        const haloGeo = new THREE.TorusGeometry(0.24, 0.025, 10, 24);
        const haloMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.position.y = height;
        halo.rotation.x = Math.PI / 2;
        pinGroup.add(halo);
      }

      group.add(pinGroup);
    }
  }

  // 6. Indoor 3D MEP / ELV Cable Trays (wire-mesh, solid trunking, hanger rods & vertical drops)
  for (const tray of floor.cableTrays ?? []) {
    if (phaseFilter !== 'all' && tray.phase !== phaseFilter) continue;
    const isSelected = isActiveFloor && selection?.type === 'cable_tray' && selection.id === tray.id;
    const trayGroup = buildCableTray3DGroup(tray, {
      ceilingHeight: floor.defaultCeilingHeight,
      isSelected,
      opacityOverride,
    });
    if (!isActiveFloor) {
      trayGroup.userData = {};
    }
    group.add(trayGroup);
  }

  return group;
}

export const Viewport3D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const floatingLabelElRef = useRef<HTMLDivElement>(null);

  const {
    project,
    activeFloorIndex,
    showAllFloors3D,
    phaseFilter,
    activeTool,
    activeFurniturePresetId,
    activeCustomModelId,
    furniturePlaceRotation,
    rotateFurniturePlacement,
    selection,
    setSelection,
    sunlightMode,
    orthoSnap,
    toggleOrthoSnap,
    gridSnap,
    toggleGridSnap,
    defaultWallThickness,
    setDefaultWallThickness,
    defaultDrawWallHeight,
    setDefaultDrawWallHeight,
    activeDoorVariant,
    setActiveDoorVariant,
    activeWindowVariant,
    setActiveWindowVariant,
    activeCeilingType,
    setActiveCeilingType,
    activeCeilingHeight,
    setActiveCeilingHeight,
    applyCeilingToRoom,
    applyCeilingToAllRooms,
    applyFloorRoofCeiling,
    ceilingViewMode,
    setCeilingViewMode,
    walkMode3D,
    setWalkMode3D,
    addWall,
    addRectangularRoom,
    updateWall,
    pushHistorySnapshot,
    addOpening,
    addPin,
    addFurniture,
    addCustomModelInstance,
    updateFurniture,
    rotateFurniture,
    activeStructureType,
    activeStructureShape,
    structurePlaceRotation,
    setActiveStructureType,
    setActiveStructureShape,
    rotateStructurePlacement,
    addStructure,
    updateStructure,
    rotateStructure,
    showToast,
    cameraFitNonce,
    setMobileSheetOpen,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      showAllFloors3D: s.showAllFloors3D,
      phaseFilter: s.phaseFilter,
      activeTool: s.activeTool,
      activeFurniturePresetId: s.activeFurniturePresetId,
      activeCustomModelId: s.activeCustomModelId,
      furniturePlaceRotation: s.furniturePlaceRotation,
      rotateFurniturePlacement: s.rotateFurniturePlacement,
      selection: s.selection,
      setSelection: s.setSelection,
      sunlightMode: s.sunlightMode,
      orthoSnap: s.orthoSnap,
      toggleOrthoSnap: s.toggleOrthoSnap,
      gridSnap: s.gridSnap,
      toggleGridSnap: s.toggleGridSnap,
      defaultWallThickness: s.defaultWallThickness,
      setDefaultWallThickness: s.setDefaultWallThickness,
      defaultDrawWallHeight: s.defaultDrawWallHeight,
      setDefaultDrawWallHeight: s.setDefaultDrawWallHeight,
      activeDoorVariant: s.activeDoorVariant,
      setActiveDoorVariant: s.setActiveDoorVariant,
      activeWindowVariant: s.activeWindowVariant,
      setActiveWindowVariant: s.setActiveWindowVariant,
      activeCeilingType: s.activeCeilingType,
      setActiveCeilingType: s.setActiveCeilingType,
      activeCeilingHeight: s.activeCeilingHeight,
      setActiveCeilingHeight: s.setActiveCeilingHeight,
      applyCeilingToRoom: s.applyCeilingToRoom,
      applyCeilingToAllRooms: s.applyCeilingToAllRooms,
      applyFloorRoofCeiling: s.applyFloorRoofCeiling,
      ceilingViewMode: s.ceilingViewMode,
      setCeilingViewMode: s.setCeilingViewMode,
      walkMode3D: s.walkMode3D,
      setWalkMode3D: s.setWalkMode3D,
      addWall: s.addWall,
      addRectangularRoom: s.addRectangularRoom,
      updateWall: s.updateWall,
      pushHistorySnapshot: s.pushHistorySnapshot,
      addOpening: s.addOpening,
      addPin: s.addPin,
      addFurniture: s.addFurniture,
      addCustomModelInstance: s.addCustomModelInstance,
      updateFurniture: s.updateFurniture,
      rotateFurniture: s.rotateFurniture,
      activeStructureType: s.activeStructureType,
      activeStructureShape: s.activeStructureShape,
      structurePlaceRotation: s.structurePlaceRotation,
      setActiveStructureType: s.setActiveStructureType,
      setActiveStructureShape: s.setActiveStructureShape,
      rotateStructurePlacement: s.rotateStructurePlacement,
      addStructure: s.addStructure,
      updateStructure: s.updateStructure,
      rotateStructure: s.rotateStructure,
      showToast: s.showToast,
      cameraFitNonce: s.cameraFitNonce,
      setMobileSheetOpen: s.setMobileSheetOpen,
    }))
  );

  const floor = getActiveFloor(project, activeFloorIndex);
  const floorElevation = floor.elevation;

  const visibleWalls = useMemo(
    () => floor.walls.filter((w) => phaseFilter === 'all' || w.phase === phaseFilter),
    [floor.walls, phaseFilter]
  );

  // Three.js persistent refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const contextFloorsGroupRef = useRef<THREE.Group | null>(null);
  const underlayGroupRef = useRef<THREE.Group | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const handlesGroupRef = useRef<THREE.Group | null>(null);
  const previewGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const shadowGroundRef = useRef<THREE.Mesh | null>(null);
  const prevElevationRef = useRef<number>(floorElevation);

  // Interactive 3D drafting states
  const [drawStart, setDrawStart] = useState<Point2D | null>(null);
  const [roomStart, setRoomStart] = useState<Point2D | null>(null);
  const [measurePts, setMeasurePts] = useState<Measure3DState | null>(null);
  const [cursor2D, setCursor2D] = useState<Point2D | null>(null);
  const [cursor3D, setCursor3D] = useState<THREE.Vector3 | null>(null);
  const [snapKind, setSnapKind] = useState<'endpoint' | 'wall' | 'grid'>('grid');
  const [openingPreview, setOpeningPreview] = useState<OpeningSnapPreview | null>(null);
  const [pinPreview, setPinPreview] = useState<Point3D | null>(null);
  const [dragOverFurniturePreset, setDragOverFurniturePreset] = useState<FurniturePresetId | null>(null);
  const [dragOverCustomModelId, setDragOverCustomModelId] = useState<string | null>(null);
  const [customModelVersion, setCustomModelVersion] = useState(0);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [floatingBadge, setFloatingBadge] = useState<FloatingBadgeState | null>(null);
  const [hoveringHandle, setHoveringHandle] = useState(false);
  const [isDraggingCamera, setIsDraggingCamera] = useState(false);
  const [sectionCutEnabled, setSectionCutEnabled] = useState(false);
  const [sectionCutHeight, setSectionCutHeight] = useState<number>(() =>
    Math.max(1.8, roundToMm(floor.defaultCeilingHeight - 0.35))
  );
  const [walkEyeHeight, setWalkEyeHeight] = useState(1.65);

  // Refs for GPU section clipping plane & 60fps interior walkthrough camera
  const sectionPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(0, -1, 0), 100));
  const walkModeRef = useRef<boolean>(walkMode3D);
  walkModeRef.current = walkMode3D;
  const walkEulerRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const walkDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const walkKeysRef = useRef<Set<string>>(new Set());

  // Refs synced with latest state for WebGL DOM listeners & 60fps animation loop
  const labelWorldPosRef = useRef<THREE.Vector3 | null>(null);
  const underlayTexCacheRef = useRef<{ url: string; texture: THREE.Texture } | null>(null);
  const draggingHandleRef = useRef<{
    wallId: string;
    endpoint: 'start' | 'end';
    hasPushedHistory: boolean;
  } | null>(null);
  const draggingFurnitureRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
    hasPushedHistory: boolean;
  } | null>(null);
  const draggingStructureRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
    hasPushedHistory: boolean;
  } | null>(null);

  const latestRef = useRef({
    project,
    floor,
    visibleWalls,
    floorElevation,
    phaseFilter,
    activeTool,
    activeFurniturePresetId,
    activeCustomModelId,
    furniturePlaceRotation,
    selection,
    orthoSnap,
    gridSnap,
    defaultWallThickness,
    defaultDrawWallHeight,
    activeDoorVariant,
    activeWindowVariant,
    applyCeilingToRoom,
    drawStart,
    roomStart,
    measurePts,
    setSelection,
    setMobileSheetOpen,
    addWall,
    addRectangularRoom,
    updateWall,
    pushHistorySnapshot,
    addOpening,
    addPin,
    addFurniture,
    addCustomModelInstance,
    updateFurniture,
    activeStructureType,
    activeStructureShape,
    structurePlaceRotation,
    addStructure,
    updateStructure,
    showToast,
  });

  latestRef.current = {
    project,
    floor,
    visibleWalls,
    floorElevation,
    phaseFilter,
    activeTool,
    activeFurniturePresetId,
    activeCustomModelId,
    furniturePlaceRotation,
    selection,
    orthoSnap,
    gridSnap,
    defaultWallThickness,
    defaultDrawWallHeight,
    activeDoorVariant,
    activeWindowVariant,
    applyCeilingToRoom,
    drawStart,
    roomStart,
    measurePts,
    setSelection,
    setMobileSheetOpen,
    addWall,
    addRectangularRoom,
    updateWall,
    pushHistorySnapshot,
    addOpening,
    addPin,
    addFurniture,
    addCustomModelInstance,
    updateFurniture,
    activeStructureType,
    activeStructureShape,
    structurePlaceRotation,
    addStructure,
    updateStructure,
    showToast,
  };

  // Re-render 3D scene automatically when an async IndexedDB custom 3D model or blueprint finishes loading
  useEffect(() => {
    const u1 = subscribeCustomModelLoaded(() => setCustomModelVersion((v) => v + 1));
    const u2 = subscribeMediaUpdated(() => setMediaVersion((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, []);

  const clearDrafting = useCallback(() => {
    setDrawStart(null);
    setRoomStart(null);
    setMeasurePts(null);
    setOpeningPreview(null);
    setPinPreview(null);
    setFloatingBadge(null);
    labelWorldPosRef.current = null;
  }, []);

  // Cancel active drafting chains on tool switch, floor switch, or Escape
  useEffect(() => {
    clearDrafting();
    setCursor2D(null);
    setCursor3D(null);
  }, [activeTool, activeFloorIndex, clearDrafting]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearDrafting();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearDrafting]);

  // Helper to raycast client coordinates onto active floor elevation plane
  const raycastClientToActiveFloor = useCallback((clientX: number, clientY: number): Point2D | null => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    if (!renderer || !camera) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -latestRef.current.floorElevation);
    const out = new THREE.Vector3();
    if (!rc.ray.intersectPlane(plane, out)) return null;
    if (Math.hypot(out.x, out.z) > 120) return null;
    return { x: out.x, y: out.z };
  }, []);

  // Initialize Three.js WebGL Engine once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      250
    );
    camera.position.set(8.2, 11.5, 11.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      latestRef.current.showToast(
        'Ngữ cảnh đồ họa 3D (WebGL) tạm bị gián đoạn — đang chờ tự khôi phục...'
      );
    };
    const onContextRestored = () => {
      latestRef.current.showToast('Đã khôi phục khung nhìn 3D WebGL.');
      renderer.render(scene, camera);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.minDistance = 0.35;
    controls.maxDistance = 85;
    controls.target.set(0, 1.0, 0);
    controlsRef.current = controls;

    // Architectural Studio Lighting (bright bounce light so undersides of ceilings & room interiors look crisp)
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x64748b, 1.08);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    dirLight.position.set(12, 22, 10);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 65;
    const d = 16;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fillLight.position.set(-10, 10, -8);
    scene.add(fillLight);

    // Subtle ground grid (tracks active floor elevation)
    const grid = new THREE.GridHelper(36, 36, 0x3b82f6, 0x334155);
    grid.position.y = -0.01;
    scene.add(grid);
    gridRef.current = grid;

    // Ground plane to catch crisp architectural shadows
    const groundGeo = new THREE.PlaneGeometry(80, 80);
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.22 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.008;
    ground.receiveShadow = true;
    scene.add(ground);
    shadowGroundRef.current = ground;

    const contextFloorsGroup = new THREE.Group();
    scene.add(contextFloorsGroup);
    contextFloorsGroupRef.current = contextFloorsGroup;

    const underlayGroup = new THREE.Group();
    scene.add(underlayGroup);
    underlayGroupRef.current = underlayGroup;

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    const handlesGroup = new THREE.Group();
    scene.add(handlesGroup);
    handlesGroupRef.current = handlesGroup;

    const previewGroup = new THREE.Group();
    scene.add(previewGroup);
    previewGroupRef.current = previewGroup;

    // Raycasting helpers
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const hitVec = new THREE.Vector3();

    const setRayFromClient = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      return true;
    };

    const raycastGround = (clientX: number, clientY: number): Point2D | null => {
      if (!setRayFromClient(clientX, clientY)) return null;
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -latestRef.current.floorElevation);
      const intersected = raycaster.ray.intersectPlane(plane, hitVec);
      if (!intersected) return null;
      if (Math.hypot(hitVec.x, hitVec.z) > 120) return null;
      return { x: hitVec.x, y: hitVec.z };
    };

    const raycastOpening = (clientX: number, clientY: number, type: 'door' | 'window'): OpeningSnapPreview | null => {
      if (!setRayFromClient(clientX, clientY)) return null;
      const { visibleWalls: currWalls, activeDoorVariant: doorVar, activeWindowVariant: winVar } = latestRef.current;
      const desiredWidth =
        type === 'door'
          ? getDoorPreset(doorVar).defaultWidth
          : getWindowPreset(winVar).defaultWidth;

      const hits = raycaster.intersectObjects(modelGroup.children, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.kuboType === 'wall' && obj.userData?.kuboId) {
            return findNearestWallForOpening(
              { x: hit.point.x, y: hit.point.z },
              currWalls,
              type,
              0.75,
              obj.userData.kuboId,
              desiredWidth
            );
          }
          obj = obj.parent;
        }
      }

      const groundPt = raycastGround(clientX, clientY);
      if (!groundPt) return null;
      return findNearestWallForOpening(groundPt, currWalls, type, 0.55, undefined, desiredWidth);
    };

    const raycastPin = (clientX: number, clientY: number): Point3D | null => {
      if (!setRayFromClient(clientX, clientY)) return null;
      const { visibleWalls: currWalls, floorElevation: elev, orthoSnap: currOrtho, gridSnap: currGrid } = latestRef.current;

      const hits = raycaster.intersectObjects(modelGroup.children, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.kuboType === 'wall' || obj.userData?.kuboType === 'opening') {
            return {
              x: roundToMm(hit.point.x),
              y: roundToMm(hit.point.z),
              z: roundToMm(Math.max(0.2, Math.min(15.0, hit.point.y - elev))),
            };
          }
          obj = obj.parent;
        }
      }

      const groundPt = raycastGround(clientX, clientY);
      if (!groundPt) return null;
      const snapped = computeSnappedPoint(groundPt, currWalls, {
        orthoSnap: currOrtho,
        gridSnap: currGrid,
      });
      return { x: snapped.point.x, y: snapped.point.y, z: 1.5 };
    };

    const raycastMeasure = (
      clientX: number,
      clientY: number,
      anchor: THREE.Vector3 | null
    ): { point3D: THREE.Vector3; kind: 'endpoint' | 'wall' | 'grid' } | null => {
      if (!setRayFromClient(clientX, clientY)) return null;
      const { visibleWalls: currWalls, floorElevation: elev, orthoSnap: currOrtho, gridSnap: currGrid } = latestRef.current;

      const hits = raycaster.intersectObjects(modelGroup.children, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.kuboType === 'wall' && obj.userData?.kuboId) {
            const wall = currWalls.find((w) => w.id === obj!.userData.kuboId);
            const localY = hit.point.y - elev;
            if (wall && localY > 0.12) {
              const horiz = computeSnappedPoint(
                { x: hit.point.x, y: hit.point.z },
                currWalls,
                { orthoSnap: false, gridSnap: currGrid, endpointTolerance: 0.25 }
              );
              let snappedLocalY = roundToMm(localY);
              if (currGrid) {
                if (Math.abs(snappedLocalY - wall.height) < 0.2) snappedLocalY = wall.height;
                else if (Math.abs(snappedLocalY) < 0.2) snappedLocalY = 0;
                else snappedLocalY = roundToMm(Math.round(snappedLocalY / 0.1) * 0.1);
              }
              return {
                point3D: new THREE.Vector3(horiz.point.x, snappedLocalY, horiz.point.y),
                kind: horiz.kind,
              };
            }
          }
          obj = obj.parent;
        }
      }

      const groundPt = raycastGround(clientX, clientY);
      if (!groundPt) return null;
      const anchor2D = anchor && anchor.y <= 0.05 ? { x: anchor.x, y: anchor.z } : null;
      const snapped = computeSnappedPoint(groundPt, currWalls, {
        anchor: anchor2D,
        orthoSnap: currOrtho,
        gridSnap: currGrid,
      });
      return {
        point3D: new THREE.Vector3(snapped.point.x, 0, snapped.point.y),
        kind: snapped.kind,
      };
    };

    let downPos = { x: 0, y: 0 };
    let downButton = -1;
    let pointerStartedOnCanvas = false;

    // Capture-phase pointerdown so wall handles, selected furniture drag, and Interior Walk look intercept BEFORE OrbitControls
    const onPointerDownCapture = (e: PointerEvent) => {
      if (walkModeRef.current) {
        if (e.button === 0 || e.button === 2) {
          e.stopPropagation();
          e.preventDefault();
          walkDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
          setIsDraggingCamera(true);
          try {
            renderer.domElement.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
        return;
      }

      pointerStartedOnCanvas = true;
      downPos = { x: e.clientX, y: e.clientY };
      downButton = e.button;

      const state = latestRef.current;

      if (e.button === 0 && state.activeTool === 'select') {
        if (handlesGroup.children.length > 0 && setRayFromClient(e.clientX, e.clientY)) {
          const handleHits = raycaster.intersectObjects(handlesGroup.children, true);
          for (const hit of handleHits) {
            let obj: THREE.Object3D | null = hit.object;
            while (obj) {
              if (obj.userData?.kuboHandle && obj.userData?.wallId) {
                e.stopPropagation();
                e.preventDefault();
                draggingHandleRef.current = {
                  wallId: obj.userData.wallId,
                  endpoint: obj.userData.kuboHandle,
                  hasPushedHistory: false,
                };
                controls.enabled = false;
                try {
                  renderer.domElement.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                return;
              }
              obj = obj.parent;
            }
          }
        }

        // Check closest visible hit so selected objects behind an occluding wall cannot be grabbed through the wall
        const resolveHitTarget = (hit: THREE.Intersection): { type?: string; id?: string } | null => {
          let obj: THREE.Object3D | null = hit.object;
          while (obj) {
            if (obj.userData?.kuboType && obj.userData?.kuboId) {
              return { type: obj.userData.kuboType, id: obj.userData.kuboId };
            }
            obj = obj.parent;
          }
          return null;
        };

        // If a structure element is already selected and is the closest clicked object, drag it across the 3D floor!
        if (state.selection?.type === 'structure' && setRayFromClient(e.clientX, e.clientY)) {
          const hits = raycaster.intersectObjects(modelGroup.children, true);
          const firstTarget = hits[0] ? resolveHitTarget(hits[0]) : null;
          if (firstTarget?.type === 'structure' && firstTarget.id === state.selection.id) {
            const st = (state.floor.structures ?? []).find((s) => s.id === state.selection?.id);
            const groundPt = raycastGround(e.clientX, e.clientY);
            if (st && groundPt) {
              e.stopPropagation();
              e.preventDefault();
              draggingStructureRef.current = {
                id: st.id,
                offsetX: groundPt.x - st.position.x,
                offsetY: groundPt.y - st.position.y,
                hasPushedHistory: false,
              };
              controls.enabled = false;
              try {
                renderer.domElement.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              return;
            }
          }
        }

        // If a furniture item is already selected and is the closest clicked object, drag it across the 3D floor!
        if (state.selection?.type === 'furniture' && setRayFromClient(e.clientX, e.clientY)) {
          const hits = raycaster.intersectObjects(modelGroup.children, true);
          const firstTarget = hits[0] ? resolveHitTarget(hits[0]) : null;
          if (firstTarget?.type === 'furniture' && firstTarget.id === state.selection.id) {
            const furn = (state.floor.furniture ?? []).find((f) => f.id === state.selection?.id);
            const groundPt = raycastGround(e.clientX, e.clientY);
            if (furn && groundPt) {
              e.stopPropagation();
              e.preventDefault();
              draggingFurnitureRef.current = {
                id: furn.id,
                offsetX: groundPt.x - furn.position.x,
                offsetY: groundPt.y - furn.position.y,
                hasPushedHistory: false,
              };
              controls.enabled = false;
              try {
                renderer.domElement.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              return;
            }
          }
        }
      }

      if (state.activeTool === 'pan' && e.button === 0) {
        setIsDraggingCamera(true);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (walkModeRef.current) {
        if (walkDragRef.current.active) {
          const dx = e.clientX - walkDragRef.current.lastX;
          const dy = e.clientY - walkDragRef.current.lastY;
          walkDragRef.current.lastX = e.clientX;
          walkDragRef.current.lastY = e.clientY;
          walkEulerRef.current.yaw -= dx * 0.0055;
          walkEulerRef.current.pitch = Math.max(
            -1.42,
            Math.min(1.42, walkEulerRef.current.pitch - dy * 0.005)
          );
        }
        return;
      }

      const state = latestRef.current;

      // 1a. Active 3D structure drag
      if (draggingStructureRef.current) {
        const drag = draggingStructureRef.current;
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const rawX = groundPt.x - drag.offsetX;
        const rawY = groundPt.y - drag.offsetY;
        const nextPos = state.gridSnap
          ? { x: roundToMm(Math.round(rawX / 0.1) * 0.1), y: roundToMm(Math.round(rawY / 0.1) * 0.1) }
          : { x: roundToMm(rawX), y: roundToMm(rawY) };
        const st = (state.floor.structures ?? []).find((s) => s.id === drag.id);
        if (st && (st.position.x !== nextPos.x || st.position.y !== nextPos.y)) {
          if (!drag.hasPushedHistory) {
            state.pushHistorySnapshot();
            drag.hasPushedHistory = true;
          }
          state.updateStructure(drag.id, { position: nextPos }, { skipHistory: true });
        }

        labelWorldPosRef.current = new THREE.Vector3(
          nextPos.x,
          state.floorElevation + (st ? st.elevationOffset + st.height : 1.5) + 0.3,
          nextPos.y
        );
        setFloatingBadge({
          primary: st?.name ?? 'Kết cấu',
          secondary: `X: ${nextPos.x.toFixed(2)}m • Y: ${nextPos.y.toFixed(2)}m`,
          variant: 'blue',
        });
        return;
      }

      // 1b. Active 3D furniture drag
      if (draggingFurnitureRef.current) {
        const drag = draggingFurnitureRef.current;
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const rawX = groundPt.x - drag.offsetX;
        const rawY = groundPt.y - drag.offsetY;
        const nextPos = state.gridSnap
          ? { x: roundToMm(Math.round(rawX / 0.1) * 0.1), y: roundToMm(Math.round(rawY / 0.1) * 0.1) }
          : { x: roundToMm(rawX), y: roundToMm(rawY) };
        const furn = (state.floor.furniture ?? []).find((f) => f.id === drag.id);
        if (furn && (furn.position.x !== nextPos.x || furn.position.y !== nextPos.y)) {
          if (!drag.hasPushedHistory) {
            state.pushHistorySnapshot();
            drag.hasPushedHistory = true;
          }
          state.updateFurniture(drag.id, { position: nextPos }, { skipHistory: true });
        }

        labelWorldPosRef.current = new THREE.Vector3(
          nextPos.x,
          state.floorElevation + (furn?.elevationOffset ?? 0) + (furn?.height ?? 1) + 0.35,
          nextPos.y
        );
        setFloatingBadge({
          primary: furn?.name ?? 'Nội thất',
          secondary: `X: ${nextPos.x.toFixed(2)}m • Y: ${nextPos.y.toFixed(2)}m`,
          variant: 'violet',
        });
        return;
      }

      // 1c. Active 3D wall endpoint handle drag
      if (draggingHandleRef.current) {
        const drag = draggingHandleRef.current;
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const wall = state.floor.walls.find((w) => w.id === drag.wallId);
        if (!wall) return;
        const otherWalls = state.floor.walls.filter((w) => w.id !== drag.wallId);
        const anchor = drag.endpoint === 'start' ? wall.end : wall.start;
        const orthoRaw = applyOrthoSnap(anchor, groundPt, state.orthoSnap);
        const nextPt = state.gridSnap
          ? snapPoint(orthoRaw, otherWalls, 0.1, 0.25).point
          : { x: roundToMm(orthoRaw.x), y: roundToMm(orthoRaw.y) };

        const currentEndpoint = wall[drag.endpoint];
        if (currentEndpoint.x !== nextPt.x || currentEndpoint.y !== nextPt.y) {
          if (!drag.hasPushedHistory) {
            state.pushHistorySnapshot();
            drag.hasPushedHistory = true;
          }
          state.updateWall(drag.wallId, { [drag.endpoint]: nextPt }, { skipHistory: true });
        }

        const newLen = distance2D(anchor, nextPt);
        labelWorldPosRef.current = new THREE.Vector3(
          (anchor.x + nextPt.x) / 2,
          state.floorElevation + wall.height + 0.35,
          (anchor.y + nextPt.y) / 2
        );
        setFloatingBadge({
          primary: formatDimension(newLen, state.project.displayUnit),
          variant: 'blue',
        });
        return;
      }

      // Skip hover preview updates while user is dragging camera or hovering outside canvas
      if (e.buttons !== 0 || e.target !== renderer.domElement) return;

      // 2. Hover feedback on handles / selected furniture in Select mode
      if (state.activeTool === 'select') {
        if (handlesGroup.children.length > 0 && setRayFromClient(e.clientX, e.clientY)) {
          const hits = raycaster.intersectObjects(handlesGroup.children, true);
          setHoveringHandle(hits.length > 0);
        } else {
          setHoveringHandle(false);
        }
        return;
      }

      // 3. Wall / Room / Furniture / Structure drafting hover
      if (
        state.activeTool === 'wall' ||
        state.activeTool === 'room' ||
        state.activeTool === 'furniture' ||
        state.activeTool === 'structure'
      ) {
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) {
          setCursor2D(null);
          return;
        }
        const anchor = state.activeTool === 'wall' ? state.drawStart : null;
        const snapped = computeSnappedPoint(groundPt, state.visibleWalls, {
          anchor,
          orthoSnap: state.orthoSnap,
          gridSnap: state.gridSnap,
        });
        setCursor2D(snapped.point);
        setSnapKind(snapped.kind);
        return;
      }

      // 4. Door / Window hover
      if (state.activeTool === 'door' || state.activeTool === 'window') {
        const best = raycastOpening(e.clientX, e.clientY, state.activeTool);
        setOpeningPreview(best);
        return;
      }

      // 5. Measure 3D hover
      if (state.activeTool === 'measure') {
        const anchor = state.measurePts && !state.measurePts.end ? state.measurePts.start : null;
        const res = raycastMeasure(e.clientX, e.clientY, anchor);
        if (res) {
          setCursor3D(res.point3D);
          setCursor2D({ x: res.point3D.x, y: res.point3D.z });
          setSnapKind(res.kind);
        } else {
          setCursor3D(null);
          setCursor2D(null);
        }
        return;
      }

      // 6. Pin 3D hover
      if (state.activeTool === 'pin') {
        const pos = raycastPin(e.clientX, e.clientY);
        setPinPreview(pos);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (walkDragRef.current.active) {
        walkDragRef.current.active = false;
        setIsDraggingCamera(false);
        return;
      }
      if (walkModeRef.current) return;

      setIsDraggingCamera(false);

      if (draggingStructureRef.current) {
        draggingStructureRef.current = null;
        pointerStartedOnCanvas = false;
        downButton = -1;
        controls.enabled = true;
        labelWorldPosRef.current = null;
        setFloatingBadge(null);
        return;
      }

      if (draggingFurnitureRef.current) {
        draggingFurnitureRef.current = null;
        pointerStartedOnCanvas = false;
        downButton = -1;
        controls.enabled = true;
        labelWorldPosRef.current = null;
        setFloatingBadge(null);
        return;
      }

      if (draggingHandleRef.current) {
        draggingHandleRef.current = null;
        pointerStartedOnCanvas = false;
        downButton = -1;
        controls.enabled = true;
        labelWorldPosRef.current = null;
        setFloatingBadge(null);
        return;
      }

      if (!pointerStartedOnCanvas) return;
      pointerStartedOnCanvas = false;
      const button = downButton;
      downButton = -1;

      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      const state = latestRef.current;

      // Right-click tap cancels active drafting chain
      if (button === 2 && moved < 6) {
        setDrawStart(null);
        setRoomStart(null);
        setMeasurePts(null);
        setFloatingBadge(null);
        labelWorldPosRef.current = null;
        return;
      }

      if (button !== 0 || moved > 6) return;
      if (state.activeTool === 'pan') return;

      // Ceiling tool: click directly on any room floor or ceiling in 3D to apply active ceiling style
      if (state.activeTool === 'ceiling') {
        if (!setRayFromClient(e.clientX, e.clientY)) return;
        const hits = raycaster.intersectObjects(modelGroup.children, true);
        for (const hit of hits) {
          let obj: THREE.Object3D | null = hit.object;
          while (obj) {
            if (obj.userData?.kuboType === 'room' && obj.userData?.kuboId) {
              state.applyCeilingToRoom(obj.userData.kuboId);
              return;
            }
            obj = obj.parent;
          }
        }
        state.showToast('Chạm trực tiếp vào nền phòng 3D để gắn trần, hoặc bấm "+ Mái/Trần tổng tầng"');
        return;
      }

      // Select tool
      if (state.activeTool === 'select') {
        if (!setRayFromClient(e.clientX, e.clientY)) return;
        const hits = raycaster.intersectObjects(modelGroup.children, true);
        for (const hit of hits) {
          let obj: THREE.Object3D | null = hit.object;
          while (obj) {
            if (obj.userData?.kuboType && obj.userData?.kuboId) {
              state.setSelection({ type: obj.userData.kuboType, id: obj.userData.kuboId });
              if (window.innerWidth < 1024) state.setMobileSheetOpen(true);
              return;
            }
            obj = obj.parent;
          }
        }
        state.setSelection(null);
        return;
      }

      // Wall tool
      if (state.activeTool === 'wall') {
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const { point } = computeSnappedPoint(groundPt, state.visibleWalls, {
          anchor: state.drawStart,
          orthoSnap: state.orthoSnap,
          gridSnap: state.gridSnap,
        });
        if (!state.drawStart) {
          setDrawStart(point);
          setCursor2D(point);
        } else {
          const created = state.addWall(state.drawStart, point, 'manual');
          if (created) {
            setDrawStart(created.end);
            setCursor2D(created.end);
          }
        }
        return;
      }

      // Room tool
      if (state.activeTool === 'room') {
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const { point } = computeSnappedPoint(groundPt, state.visibleWalls, {
          orthoSnap: state.orthoSnap,
          gridSnap: state.gridSnap,
        });
        if (!state.roomStart) {
          setRoomStart(point);
          setCursor2D(point);
        } else {
          const created = state.addRectangularRoom(state.roomStart, point);
          if (!created) {
            state.showToast('Phòng quá nhỏ (tối thiểu 0.4m × 0.4m)');
          }
          setRoomStart(null);
        }
        return;
      }

      // Furniture / Custom 3D Model click-to-place tool
      if (state.activeTool === 'furniture') {
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const { point } = computeSnappedPoint(groundPt, state.visibleWalls, {
          orthoSnap: false,
          gridSnap: state.gridSnap,
        });
        if (state.activeFurniturePresetId === 'custom_model' && state.activeCustomModelId) {
          state.addCustomModelInstance(state.activeCustomModelId, point);
        } else {
          state.addFurniture(state.activeFurniturePresetId, point);
        }
        return;
      }

      // Structure (Column / Beam / Technical Shaft) click-to-place tool
      if (state.activeTool === 'structure') {
        const groundPt = raycastGround(e.clientX, e.clientY);
        if (!groundPt) return;
        const { point } = computeSnappedPoint(groundPt, state.visibleWalls, {
          orthoSnap: false,
          gridSnap: state.gridSnap,
        });
        state.addStructure(state.activeStructureType, point);
        return;
      }

      // Door / Window tool
      if (state.activeTool === 'door' || state.activeTool === 'window') {
        const target = raycastOpening(e.clientX, e.clientY, state.activeTool);
        if (target) {
          const variant =
            state.activeTool === 'door' ? state.activeDoorVariant : state.activeWindowVariant;
          const preset =
            state.activeTool === 'door'
              ? getDoorPreset(state.activeDoorVariant)
              : getWindowPreset(state.activeWindowVariant);
          const created = state.addOpening(target.wall.id, state.activeTool, target.offset, {
            variant,
          });
          if (!created) {
            state.showToast(
              `Đoạn tường quá ngắn để đặt ${preset.shortName} (cần ≥ ${(preset.defaultWidth + 0.15).toFixed(2)}m)`
            );
          }
        } else {
          state.showToast('Hãy chạm trực tiếp lên tường 3D để đặt cửa');
        }
        return;
      }

      // Measure tool
      if (state.activeTool === 'measure') {
        const anchor = state.measurePts && !state.measurePts.end ? state.measurePts.start : null;
        const res = raycastMeasure(e.clientX, e.clientY, anchor);
        if (!res) return;
        if (!state.measurePts || state.measurePts.end) {
          setMeasurePts({ start: res.point3D.clone(), end: null });
          setCursor3D(res.point3D.clone());
        } else {
          setMeasurePts({ start: state.measurePts.start.clone(), end: res.point3D.clone() });
        }
        return;
      }

      // Pin tool
      if (state.activeTool === 'pin') {
        const pos = raycastPin(e.clientX, e.clientY);
        if (!pos) return;
        state.addPin(pos, 'note');
      }
    };

    const onPointerLeave = () => {
      if (draggingHandleRef.current || draggingFurnitureRef.current || draggingStructureRef.current) return;
      setHoveringHandle(false);
      setOpeningPreview(null);
      setPinPreview(null);
      setCursor2D(null);
      setCursor3D(null);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onWheelWalk = (e: WheelEvent) => {
      if (!walkModeRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      const step = e.deltaY < 0 ? 0.55 : -0.55;
      const yaw = walkEulerRef.current.yaw;
      camera.position.x += -Math.sin(yaw) * step;
      camera.position.z += -Math.cos(yaw) * step;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('wheel', onWheelWalk, { passive: false, capture: true });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height);
        }
      }
    });
    ro.observe(container);

    const projected = new THREE.Vector3();
    let lastFrameMs = performance.now();
    let rafId = 0;
    const animate = (nowMs: number) => {
      rafId = requestAnimationFrame(animate);
      // Pause GPU rendering when hidden (2D-only mode or background tab) to save CPU/GPU & battery
      if (document.hidden || container.offsetParent === null) {
        lastFrameMs = nowMs;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      if (walkModeRef.current) {
        const keys = walkKeysRef.current;
        const speed = keys.has('shift') ? 6.5 : 3.2;
        const yaw = walkEulerRef.current.yaw;
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);

        let fwd = 0;
        let strafe = 0;
        let lift = 0;
        if (keys.has('w') || keys.has('arrowup')) fwd += 1;
        if (keys.has('s') || keys.has('arrowdown')) fwd -= 1;
        if (keys.has('d') || keys.has('arrowright')) strafe += 1;
        if (keys.has('a') || keys.has('arrowleft')) strafe -= 1;
        if (keys.has('e') || keys.has('pageup')) lift += 1;
        if (keys.has('q') || keys.has('pagedown')) lift -= 1;

        if (fwd !== 0 || strafe !== 0) {
          const norm = Math.hypot(fwd, strafe);
          const nf = fwd / norm;
          const ns = strafe / norm;
          camera.position.x += (fx * nf + rx * ns) * speed * dt;
          camera.position.z += (fz * nf + rz * ns) * speed * dt;
        }
        if (lift !== 0) {
          const minEye = latestRef.current.floorElevation + 0.5;
          const maxEye = latestRef.current.floorElevation + 16.0;
          camera.position.y = Math.max(minEye, Math.min(maxEye, camera.position.y + lift * 2.2 * dt));
        }

        camera.rotation.order = 'YXZ';
        camera.rotation.set(walkEulerRef.current.pitch, walkEulerRef.current.yaw, 0);
      } else {
        controls.update();
      }
      renderer.render(scene, camera);

      const labelEl = floatingLabelElRef.current;
      const worldPos = labelWorldPosRef.current;
      if (labelEl) {
        if (worldPos) {
          projected.copy(worldPos).project(camera);
          if (projected.z >= -1 && projected.z <= 1) {
            const sx = (projected.x * 0.5 + 0.5) * container.clientWidth;
            const sy = (-projected.y * 0.5 + 0.5) * container.clientHeight;
            labelEl.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -120%)`;
            labelEl.style.opacity = '1';
          } else {
            labelEl.style.opacity = '0';
          }
        } else {
          labelEl.style.opacity = '0';
        }
      }
    };
    animate(performance.now());

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('wheel', onWheelWalk, { capture: true });
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      clearGroup(contextFloorsGroup);
      clearGroup(underlayGroup);
      if (underlayTexCacheRef.current) {
        underlayTexCacheRef.current.texture.dispose();
        underlayTexCacheRef.current = null;
      }
      clearGroup(modelGroup);
      clearGroup(handlesGroup);
      clearGroup(previewGroup);
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach((m) => m.dispose());
      } else {
        grid.material.dispose();
      }
      groundGeo.dispose();
      groundMat.dispose();
      dirLight.shadow.map?.dispose();
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Configure OrbitControls mouse & touch bindings per active tool & Interior Walk Mode
  useEffect(() => {
    const controls = controlsRef.current;
    const camera = cameraRef.current;
    if (!controls || !camera) return;

    if (walkMode3D) {
      controls.enabled = false;
      return;
    }

    controls.enabled = true;
    camera.rotation.order = 'XYZ';
    controls.screenSpacePanning = false;
    if (activeTool === 'pan') {
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      controls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
      };
    } else {
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    }
    controls.update();
  }, [activeTool, walkMode3D]);

  // Keyboard listener for 60fps WASD / Arrow walkthrough inside 3D model
  useEffect(() => {
    if (!walkMode3D) {
      walkKeysRef.current.clear();
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'pageup', 'pagedown'].includes(k)) {
        e.preventDefault();
        walkKeysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      walkKeysRef.current.delete(e.key.toLowerCase());
    };
    const onBlur = () => walkKeysRef.current.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      walkKeysRef.current.clear();
    };
  }, [walkMode3D]);

  // Apply GPU Horizontal Section Clipping Plane for slicing roofs/ceilings at any elevation
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (sectionCutEnabled) {
      sectionPlaneRef.current.set(
        new THREE.Vector3(0, -1, 0),
        floorElevation + sectionCutHeight
      );
      renderer.clippingPlanes = [sectionPlaneRef.current];
    } else {
      renderer.clippingPlanes = [];
    }
  }, [sectionCutEnabled, sectionCutHeight, floorElevation]);

  // Keep section cut height within valid range when floor ceiling height changes
  useEffect(() => {
    setSectionCutHeight((prev) => {
      const maxH = Math.max(floor.defaultCeilingHeight + 3.0, 5.0);
      if (prev > maxH) return roundToMm(Math.max(1.8, floor.defaultCeilingHeight - 0.35));
      return prev;
    });
  }, [floor.defaultCeilingHeight]);

  // Shift grid, shadow plane, and camera elevation smoothly when active floor changes
  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.position.y = floorElevation - 0.01;
    }
    if (shadowGroundRef.current) {
      shadowGroundRef.current.position.y = floorElevation - 0.008;
    }
    const deltaY = floorElevation - prevElevationRef.current;
    if (Math.abs(deltaY) > 0.001 && cameraRef.current && controlsRef.current) {
      cameraRef.current.position.y += deltaY;
      controlsRef.current.target.y += deltaY;
      controlsRef.current.update();
    }
    prevElevationRef.current = floorElevation;
  }, [floorElevation]);

  // Update background color when toggling Sunlight Mode
  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(sunlightMode ? 0xf1f5f9 : 0x0f172a);
    }
    if (gridRef.current) {
      const mat = gridRef.current.material as THREE.Material | THREE.Material[];
      const mats = Array.isArray(mat) ? mat : [mat];
      mats.forEach((m) => {
        const lineMat = m as THREE.LineBasicMaterial;
        lineMat.transparent = true;
        lineMat.opacity = sunlightMode ? 0.3 : 0.45;
        lineMat.needsUpdate = true;
      });
    }
  }, [sunlightMode]);

  // Rebuild 3D parametric geometry for Active Floor + Multi-Floor Context Floors
  useEffect(() => {
    const activeGroup = modelGroupRef.current;
    const contextGroup = contextFloorsGroupRef.current;
    if (!activeGroup || !contextGroup) return;

    clearGroup(activeGroup);
    clearGroup(contextGroup);

    // Active floor (interactive). When walking inside, render solid realistic ceilings unless explicitly hidden.
    const effectiveCeilingMode: CeilingViewMode =
      walkMode3D && ceilingViewMode === 'xray' ? 'show_all' : ceilingViewMode;
    const customModels = project.customModels ?? [];
    const activeBuilt = buildFloor3DGroup(floor, project.materials, customModels, phaseFilter, selection, {
      isActiveFloor: true,
      ceilingViewMode: effectiveCeilingMode,
    });
    activeGroup.add(activeBuilt);

    // Other floors stacked at their real elevation when showAllFloors3D is ON
    if (showAllFloors3D && project.floors.length > 1) {
      project.floors.forEach((fl, idx) => {
        if (idx === activeFloorIndex) return;
        const isAbove = idx > activeFloorIndex;
        const built = buildFloor3DGroup(fl, project.materials, customModels, phaseFilter, null, {
          isActiveFloor: false,
          opacityOverride: isAbove ? 0.22 : 0.88,
          ceilingViewMode: effectiveCeilingMode,
        });
        contextGroup.add(built);
      });
    }
  }, [
    project.floors,
    project.materials,
    project.customModels,
    floor,
    floorElevation,
    activeFloorIndex,
    showAllFloors3D,
    phaseFilter,
    selection,
    ceilingViewMode,
    walkMode3D,
    customModelVersion,
  ]);

  // Dedicated Blueprint Underlay plane updater: caches GPU texture per URL to prevent 60fps VRAM leaks
  useEffect(() => {
    const ulGroup = underlayGroupRef.current;
    if (!ulGroup) return;

    clearGroup(ulGroup);
    ulGroup.position.y = floorElevation + 0.005;

    const ul = floor.underlay;
    if (!ul || !ul.visible || !ul.showIn3D) {
      if (underlayTexCacheRef.current) {
        underlayTexCacheRef.current.texture.dispose();
        underlayTexCacheRef.current = null;
      }
      return;
    }

    const url = ul.dataUrl ?? getCachedMediaDataUrl(ul.id);
    if (!url) {
      void loadMediaDataUrl(ul.id);
      return;
    }

    let texture: THREE.Texture;
    if (underlayTexCacheRef.current && underlayTexCacheRef.current.url === url) {
      texture = underlayTexCacheRef.current.texture;
    } else {
      if (underlayTexCacheRef.current) {
        underlayTexCacheRef.current.texture.dispose();
      }
      const loader = new THREE.TextureLoader();
      texture = loader.load(url);
      texture.colorSpace = THREE.SRGBColorSpace;
      underlayTexCacheRef.current = { url, texture };
    }

    const geo = new THREE.PlaneGeometry(ul.widthMeters, ul.heightMeters);
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: ul.opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(geo, mat);
    // Cached texture lifecycle is owned by underlayTexCacheRef
    plane.userData.__sharedPrototypeTextures = true;
    plane.rotation.x = -Math.PI / 2;
    const wrap = new THREE.Group();
    wrap.position.set(ul.offsetX, 0, ul.offsetY);
    wrap.rotation.y = -ul.rotation;
    wrap.add(plane);
    ulGroup.add(wrap);
  }, [floor.underlay, floorElevation, mediaVersion]);

  // Render draggable 3D wall endpoint handles when a Wall is selected in Select mode
  useEffect(() => {
    const handles = handlesGroupRef.current;
    if (!handles) return;
    clearGroup(handles);
    handles.position.y = floorElevation;

    if (activeTool !== 'select' || selection?.type !== 'wall') {
      setHoveringHandle(false);
      return;
    }

    const wall = visibleWalls.find((w) => w.id === selection.id);
    if (!wall) return;

    const endpoints: Array<{ key: 'start' | 'end'; pt: Point2D }> = [
      { key: 'start', pt: wall.start },
      { key: 'end', pt: wall.end },
    ];

    for (const ep of endpoints) {
      const handleGroup = new THREE.Group();
      handleGroup.position.set(ep.pt.x, 0, ep.pt.y);
      handleGroup.userData = { kuboHandle: ep.key, wallId: wall.id };

      const topY = wall.height + 0.24;

      const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, topY, 12);
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x3b82f6,
        emissive: 0x2563eb,
        emissiveIntensity: 0.55,
      });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = topY / 2;
      handleGroup.add(pole);

      const knobGeo = new THREE.SphereGeometry(0.18, 18, 18);
      const knobMat = new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        emissive: 0x3b82f6,
        emissiveIntensity: 0.55,
        roughness: 0.25,
      });
      const knob = new THREE.Mesh(knobGeo, knobMat);
      knob.position.y = topY;
      handleGroup.add(knob);

      const ringGeo = new THREE.RingGeometry(0.18, 0.26, 24);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      handleGroup.add(ring);

      handles.add(handleGroup);
    }
  }, [activeTool, selection, visibleWalls, floorElevation]);

  // Render live 3D interactive previews for Wall, Room, Door, Window, Measure, Pin, Furniture
  useEffect(() => {
    const preview = previewGroupRef.current;
    if (!preview) return;
    clearGroup(preview);
    preview.position.y = floorElevation;

    if (draggingHandleRef.current || draggingFurnitureRef.current || draggingStructureRef.current) return;

    const ceilingH = floor.defaultCeilingHeight;
    const drawWallH = defaultDrawWallHeight ?? ceilingH;

    // 0. Live 3D Structure (Column / Beam / Shaft) Ghost Preview
    if (activeTool === 'structure' && cursor2D) {
      const ghostSt: StructureElement = {
        id: 'ghost-st-3d',
        type: activeStructureType,
        shape: activeStructureType === 'column' ? activeStructureShape : 'rect',
        name:
          activeStructureType === 'column'
            ? 'Cột BTCT'
            : activeStructureType === 'beam'
              ? 'Dầm treo'
              : 'Hộp kỹ thuật',
        position: cursor2D,
        width: activeStructureType === 'beam' ? 3.0 : activeStructureType === 'shaft' ? 0.65 : 0.3,
        depth: activeStructureType === 'beam' ? 0.22 : activeStructureType === 'shaft' ? 0.45 : 0.3,
        height: activeStructureType === 'beam' ? 0.4 : ceilingH,
        elevationOffset: activeStructureType === 'beam' ? Math.max(0.5, ceilingH - 0.4) : 0,
        rotation: structurePlaceRotation,
        phase: 'existing',
      };
      preview.add(buildStructure3DGroup(ghostSt, { isGhost: true }));

      labelWorldPosRef.current = new THREE.Vector3(
        cursor2D.x,
        floorElevation + ghostSt.elevationOffset + ghostSt.height + 0.28,
        cursor2D.y
      );
      setFloatingBadge({
        primary: ghostSt.name,
        secondary:
          activeStructureType === 'beam'
            ? `${ghostSt.width.toFixed(1)}×${ghostSt.depth.toFixed(2)}m • Đáy +${ghostSt.elevationOffset.toFixed(1)}m`
            : `${Math.round(ghostSt.width * 1000)}×${Math.round(ghostSt.depth * 1000)}mm`,
        variant: 'blue',
      });
      return;
    }

    // 1. Live 3D Furniture / Custom 3D Model Ghost Preview (click-to-place OR HTML5 drag-over!)
    if ((activeTool === 'furniture' || dragOverFurniturePreset || dragOverCustomModelId) && cursor2D) {
      const targetCustomId =
        dragOverCustomModelId ??
        (activeFurniturePresetId === 'custom_model' ? activeCustomModelId : null);
      const customAsset = targetCustomId
        ? (project.customModels ?? []).find((m) => m.id === targetCustomId)
        : undefined;
      const rotDeg = Math.round(((furniturePlaceRotation * 180) / Math.PI) % 360);

      if (customAsset) {
        const ghostElem: FurnitureElement = {
          id: 'ghost-custom-3d',
          presetId: 'custom_model',
          customModelId: customAsset.id,
          name: customAsset.name,
          category: customAsset.category,
          position: cursor2D,
          elevationOffset: 0,
          width: customAsset.width,
          depth: customAsset.depth,
          height: customAsset.height,
          rotation: furniturePlaceRotation,
          color: customAsset.defaultColor,
          unitPrice: customAsset.defaultPrice,
          phase: 'new',
        };
        const ghostGroup = buildCustomModel3DGroup(ghostElem, customAsset, { isGhost: true });
        preview.add(ghostGroup);

        labelWorldPosRef.current = new THREE.Vector3(
          cursor2D.x,
          floorElevation + ghostElem.height + 0.3,
          cursor2D.y
        );
        setFloatingBadge({
          primary: `${customAsset.name} (3D)`,
          secondary: `${customAsset.width.toFixed(2)}×${customAsset.depth.toFixed(2)}m • Xoay ${rotDeg}°`,
          variant: 'violet',
        });
        return;
      }

      const preset = getFurniturePreset(
        dragOverFurniturePreset && dragOverFurniturePreset !== 'custom_model'
          ? dragOverFurniturePreset
          : activeFurniturePresetId
      );
      const ghostElem: FurnitureElement = {
        id: 'ghost-3d',
        presetId: preset.presetId,
        name: preset.shortName,
        category: preset.category,
        position: cursor2D,
        width: preset.width,
        depth: preset.depth,
        height: preset.presetId === 'stair_straight' ? ceilingH : preset.height,
        rotation: furniturePlaceRotation,
        color: preset.defaultColor,
        unitPrice: preset.defaultPrice,
        phase: 'new',
      };
      const ghostGroup = buildFurniture3DGroup(ghostElem, { isGhost: true });
      preview.add(ghostGroup);

      labelWorldPosRef.current = new THREE.Vector3(
        cursor2D.x,
        floorElevation + ghostElem.height + 0.3,
        cursor2D.y
      );
      setFloatingBadge({
        primary: preset.shortName,
        secondary: `${preset.summary} • Xoay ${rotDeg}°`,
        variant: 'violet',
      });
      return;
    }

    // 2. Snap cursor marker on ground plane for Wall / Room / Measure
    if ((activeTool === 'wall' || activeTool === 'room' || activeTool === 'measure') && cursor2D) {
      const snapHex = SNAP_HEX_MAP[snapKind];
      const cursorGroup = new THREE.Group();
      const markerY = activeTool === 'measure' && cursor3D ? Math.max(0.025, cursor3D.y + 0.02) : 0.025;
      cursorGroup.position.set(cursor2D.x, markerY, cursor2D.y);

      const ringGeo = new THREE.RingGeometry(0.14, 0.21, 24);
      const ringMat = new THREE.MeshBasicMaterial({
        color: snapHex,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 995;
      cursorGroup.add(ring);

      const dotGeo = new THREE.SphereGeometry(0.06, 12, 12);
      const dotMat = new THREE.MeshBasicMaterial({ color: snapHex, depthTest: false });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.renderOrder = 996;
      cursorGroup.add(dot);

      preview.add(cursorGroup);
    }

    // 3. Wall live 3D rubber-band extrusion preview
    if (activeTool === 'wall' && drawStart) {
      const anchorGeo = new THREE.CylinderGeometry(0.06, 0.06, drawWallH, 12);
      const anchorMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.75 });
      const anchorMesh = new THREE.Mesh(anchorGeo, anchorMat);
      anchorMesh.position.set(drawStart.x, drawWallH / 2, drawStart.y);
      preview.add(anchorMesh);

      if (cursor2D) {
        const len = distance2D(drawStart, cursor2D);
        if (len >= 0.08) {
          const fillMat = new THREE.MeshStandardMaterial({
            color: 0x3b82f6,
            transparent: true,
            opacity: 0.45,
            roughness: 0.4,
          });
          const edgeMat = new THREE.LineBasicMaterial({ color: 0x93c5fd });
          const wallBox = createPreviewWallBox(drawStart, cursor2D, drawWallH, defaultWallThickness, fillMat, edgeMat);
          if (wallBox) preview.add(wallBox);

          labelWorldPosRef.current = new THREE.Vector3(
            (drawStart.x + cursor2D.x) / 2,
            floorElevation + drawWallH + 0.25,
            (drawStart.y + cursor2D.y) / 2
          );
          setFloatingBadge({
            primary: formatDimension(len, project.displayUnit),
            secondary: `Cao ${drawWallH.toFixed(1)}m`,
            variant: 'blue',
          });
          return;
        }
      }
    }

    // 4. Room live 3D 4-wall + floor preview
    if (activeTool === 'room' && roomStart && cursor2D) {
      const minX = Math.min(roomStart.x, cursor2D.x);
      const maxX = Math.max(roomStart.x, cursor2D.x);
      const minY = Math.min(roomStart.y, cursor2D.y);
      const maxY = Math.max(roomStart.y, cursor2D.y);
      const wM = maxX - minX;
      const hM = maxY - minY;

      if (wM >= 0.08 && hM >= 0.08) {
        const valid = wM >= 0.4 && hM >= 0.4;
        const accentHex = valid ? 0x3b82f6 : 0xf43f5e;

        const floorGeo = new THREE.PlaneGeometry(wM, hM);
        const floorMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
        });
        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.set((minX + maxX) / 2, 0.03, (minY + maxY) / 2);
        preview.add(floorMesh);

        const wallFillMat = new THREE.MeshStandardMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.36,
          roughness: 0.4,
        });
        const edgeMat = new THREE.LineBasicMaterial({ color: valid ? 0x93c5fd : 0xfda4af });

        const corners: Array<[Point2D, Point2D]> = [
          [{ x: minX, y: minY }, { x: maxX, y: minY }],
          [{ x: maxX, y: minY }, { x: maxX, y: maxY }],
          [{ x: maxX, y: maxY }, { x: minX, y: maxY }],
          [{ x: minX, y: maxY }, { x: minX, y: minY }],
        ];
        for (const [a, b] of corners) {
          const seg = createPreviewWallBox(a, b, drawWallH, defaultWallThickness, wallFillMat, edgeMat);
          if (seg) preview.add(seg);
        }

        labelWorldPosRef.current = new THREE.Vector3(
          (minX + maxX) / 2,
          floorElevation + drawWallH + 0.3,
          (minY + maxY) / 2
        );
        setFloatingBadge({
          primary: `${formatDimension(wM, project.displayUnit)} × ${formatDimension(hM, project.displayUnit)}`,
          secondary: `${(wM * hM).toFixed(2)} m² • Cao ${drawWallH.toFixed(1)}m`,
          variant: valid ? 'blue' : 'rose',
        });
        return;
      }
    }

    // 5. Door / Window live 3D ghost cutout preview on wall
    if ((activeTool === 'door' || activeTool === 'window') && openingPreview) {
      const { wall, clampedOffset, canFit, defaultWidth } = openingPreview;
      const preset =
        activeTool === 'door'
          ? getDoorPreset(activeDoorVariant)
          : getWindowPreset(activeWindowVariant);
      const presetSill = 'defaultSillHeight' in preset ? preset.defaultSillHeight : 0;
      const sillH = Math.min(presetSill, Math.max(0, wall.height - 0.5));
      const opH = Math.max(0.4, Math.min(preset.defaultHeight, wall.height - sillH - 0.05));
      const angle = wallAngle(wall);
      const colorHex = !canFit ? 0xf43f5e : activeTool === 'door' ? 0xf59e0b : 0x0ea5e9;

      const opGroup = new THREE.Group();
      opGroup.position.set(wall.start.x, 0, wall.start.y);
      opGroup.rotation.y = -angle;

      const geo = new THREE.BoxGeometry(defaultWidth, opH, wall.thickness + 0.09);
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.5,
        roughness: 0.3,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(clampedOffset, sillH + opH / 2, 0);
      opGroup.add(mesh);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0xffffff })
      );
      edges.position.copy(mesh.position);
      opGroup.add(edges);

      preview.add(opGroup);

      labelWorldPosRef.current = new THREE.Vector3(
        openingPreview.clampedPoint.x,
        floorElevation + sillH + opH + 0.28,
        openingPreview.clampedPoint.y
      );
      setFloatingBadge({
        primary: !canFit
          ? 'Tường quá ngắn'
          : `${preset.shortName} ${formatDimension(defaultWidth, project.displayUnit)}×${formatDimension(opH, project.displayUnit)}`,
        secondary: canFit ? `Cách đầu tường ${formatDimension(clampedOffset, project.displayUnit)}` : undefined,
        variant: !canFit ? 'rose' : activeTool === 'door' ? 'amber' : 'blue',
      });
      return;
    }

    // 6. 3D Distance Measurement Tape
    if (activeTool === 'measure' && measurePts) {
      const endVec = measurePts.end ?? cursor3D;
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
      const startRender = measurePts.start.clone();
      if (startRender.y < 0.02) startRender.y = 0.02;
      const startDot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 14), dotMat);
      startDot.position.copy(startRender);
      startDot.renderOrder = 999;
      preview.add(startDot);

      if (endVec) {
        const endRender = endVec.clone();
        if (endRender.y < 0.02) endRender.y = 0.02;
        const endDot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 14), dotMat);
        endDot.position.copy(endRender);
        endDot.renderOrder = 999;
        preview.add(endDot);

        const tapeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
        const cyl = createCylinderBetween(startRender, endRender, 0.025, tapeMat);
        if (cyl) preview.add(cyl);

        const dist = measurePts.start.distanceTo(endVec);
        const deltaH = Math.abs(endVec.y - measurePts.start.y);
        const mid = new THREE.Vector3().addVectors(startRender, endRender).multiplyScalar(0.5);
        mid.y += floorElevation + 0.22;

        if (deltaH > 0.05) {
          const corner = new THREE.Vector3(endRender.x, startRender.y, endRender.z);
          const guideGeo = new THREE.BufferGeometry().setFromPoints([startRender, corner, endRender]);
          const guideMat = new THREE.LineBasicMaterial({
            color: 0xfde68a,
            transparent: true,
            opacity: 0.75,
            depthTest: false,
          });
          const guideLine = new THREE.Line(guideGeo, guideMat);
          guideLine.renderOrder = 997;
          preview.add(guideLine);
        }

        labelWorldPosRef.current = mid;
        setFloatingBadge({
          primary: formatDimension(dist, project.displayUnit),
          secondary: deltaH > 0.05 ? `ΔCao độ ${formatDimension(deltaH, project.displayUnit)}` : undefined,
          variant: 'amber',
        });
        return;
      }
    }

    // 7. 3D Pin ghost preview
    if (activeTool === 'pin' && pinPreview) {
      const height = Math.max(0.3, pinPreview.z);
      const pinGroup = new THREE.Group();
      pinGroup.position.set(pinPreview.x, 0, pinPreview.y);

      const stemGeo = new THREE.CylinderGeometry(0.018, 0.018, height, 8);
      const stemMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.7 });
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = height / 2;
      pinGroup.add(stem);

      const headGeo = new THREE.SphereGeometry(0.14, 16, 16);
      const headMat = new THREE.MeshStandardMaterial({
        color: 0x8b5cf6,
        emissive: 0x8b5cf6,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.85,
      });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = height;
      pinGroup.add(head);

      const ringGeo = new THREE.RingGeometry(0.12, 0.19, 20);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.025;
      pinGroup.add(ring);

      preview.add(pinGroup);

      labelWorldPosRef.current = new THREE.Vector3(pinPreview.x, floorElevation + height + 0.28, pinPreview.y);
      setFloatingBadge({
        primary: `Ghim cao độ +${formatDimension(height, project.displayUnit)}`,
        variant: 'violet',
      });
      return;
    }

    labelWorldPosRef.current = null;
    setFloatingBadge(null);
  }, [
    activeTool,
    activeFurniturePresetId,
    activeCustomModelId,
    furniturePlaceRotation,
    activeStructureType,
    activeStructureShape,
    structurePlaceRotation,
    dragOverFurniturePreset,
    dragOverCustomModelId,
    project.customModels,
    customModelVersion,
    cursor2D,
    cursor3D,
    snapKind,
    drawStart,
    roomStart,
    openingPreview,
    measurePts,
    pinPreview,
    defaultWallThickness,
    defaultDrawWallHeight,
    activeDoorVariant,
    activeWindowVariant,
    floor.defaultCeilingHeight,
    floorElevation,
    project.displayUnit,
  ]);

  // HTML5 Drag-and-Drop handlers for dropping built-in furniture OR imported 3D models onto 3D scene
  const handleDragOver3D = (e: React.DragEvent<HTMLDivElement>) => {
    const hasCustom = e.dataTransfer.types.includes(CUSTOM_MODEL_DRAG_MIME);
    const hasBuiltin = e.dataTransfer.types.includes(FURNITURE_DRAG_MIME);
    const hasText = e.dataTransfer.types.includes('text/plain');
    if (hasCustom || hasBuiltin || hasText) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const groundPt = raycastClientToActiveFloor(e.clientX, e.clientY);
      if (groundPt) {
        const snapped = computeSnappedPoint(groundPt, visibleWalls, {
          orthoSnap: false,
          gridSnap,
        });
        setCursor2D(snapped.point);
        if (hasCustom || (activeFurniturePresetId === 'custom_model' && activeCustomModelId)) {
          setDragOverCustomModelId(activeCustomModelId);
          setDragOverFurniturePreset('custom_model');
        } else {
          setDragOverCustomModelId(null);
          setDragOverFurniturePreset(activeFurniturePresetId);
        }
      }
    }
  };

  const handleDragLeave3D = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOverFurniturePreset(null);
    setDragOverCustomModelId(null);
    setCursor2D(null);
  };

  const handleDrop3D = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const customId =
      e.dataTransfer.getData(CUSTOM_MODEL_DRAG_MIME) ||
      (e.dataTransfer.getData('text/plain').startsWith('custom:')
        ? e.dataTransfer.getData('text/plain').slice(7)
        : '') ||
      dragOverCustomModelId;
    const rawPreset =
      (e.dataTransfer.getData(FURNITURE_DRAG_MIME) ||
        e.dataTransfer.getData('text/plain') ||
        dragOverFurniturePreset) as FurniturePresetId;

    setDragOverFurniturePreset(null);
    setDragOverCustomModelId(null);

    const groundPt = raycastClientToActiveFloor(e.clientX, e.clientY);
    if (!groundPt) return;
    const snapped = computeSnappedPoint(groundPt, visibleWalls, {
      orthoSnap: false,
      gridSnap,
    });
    if (customId) {
      addCustomModelInstance(customId, snapped.point);
      return;
    }
    if (rawPreset && rawPreset !== 'custom_model') {
      addFurniture(rawPreset, snapped.point);
    }
  };

  const computeSceneBounds = useCallback(() => {
    const allWalls = showAllFloors3D
      ? project.floors.flatMap((fl) => fl.walls)
      : floor.walls;
    if (allWalls.length === 0) {
      return { cx: 0, cz: 0, radius: 6 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const w of allWalls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minZ = Math.min(minZ, w.start.y, w.end.y);
      maxZ = Math.max(maxZ, w.start.y, w.end.y);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const radius = Math.max(3.5, Math.hypot(maxX - minX, maxZ - minZ) * 0.65);
    return { cx, cz, radius };
  }, [floor.walls, project.floors, showAllFloors3D]);

  const setCameraPreset = useCallback(
    (preset: 'iso' | 'top' | 'front') => {
      if (walkModeRef.current) {
        setWalkMode3D(false);
      }
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      if (!cam || !ctrl) return;
      cam.rotation.order = 'XYZ';
      const { cx, cz, radius } = computeSceneBounds();
      const targetY = floorElevation + 1.0;
      ctrl.target.set(cx, targetY, cz);
      if (preset === 'iso') {
        cam.position.set(cx + radius * 1.45, targetY + radius * 1.35, cz + radius * 1.55);
      } else if (preset === 'top') {
        cam.position.set(cx, targetY + radius * 2.4, cz + 0.01);
      } else {
        cam.position.set(cx, targetY + Math.max(2.5, radius * 0.6), cz + radius * 2.0);
      }
      ctrl.update();
    },
    [computeSceneBounds, floorElevation, setWalkMode3D]
  );

  const teleportWalkToRoom = useCallback(
    (roomId?: string) => {
      const cam = cameraRef.current;
      if (!cam) return;
      let spawnX = 0;
      let spawnZ = 0;
      let safeEye = 1.65;

      const targetRoom =
        (roomId ? floor.rooms.find((r) => r.id === roomId) : undefined) ??
        (selection?.type === 'room' ? floor.rooms.find((r) => r.id === selection.id) : undefined) ??
        (floor.rooms.length > 0
          ? [...floor.rooms].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0]
          : undefined);

      if (targetRoom && targetRoom.polygon.length >= 3) {
        const c = polygonCentroid(targetRoom.polygon);
        spawnX = c.x;
        spawnZ = c.y;
        const roomH = targetRoom.ceilingHeight ?? floor.defaultCeilingHeight;
        safeEye = Math.min(1.65, Math.max(1.1, roomH - 0.65));
      } else {
        const bounds = computeSceneBounds();
        spawnX = bounds.cx;
        spawnZ = bounds.cz;
      }

      cam.position.set(spawnX, floorElevation + safeEye, spawnZ);
      walkEulerRef.current = { yaw: 0, pitch: 0.06 };
      setWalkEyeHeight(roundToMm(safeEye));
      setWalkMode3D(true);
    },
    [floor.rooms, floor.defaultCeilingHeight, selection, computeSceneBounds, floorElevation, setWalkMode3D]
  );

  const stepWalkCamera = useCallback(
    (fwd: number, strafe: number, lift = 0) => {
      const cam = cameraRef.current;
      if (!cam) return;
      const yaw = walkEulerRef.current.yaw;
      cam.position.x += (-Math.sin(yaw) * fwd + Math.cos(yaw) * strafe);
      cam.position.z += (-Math.cos(yaw) * fwd - Math.sin(yaw) * strafe);
      if (lift !== 0) {
        const minEye = floorElevation + 0.5;
        const maxEye = floorElevation + 16.0;
        const nextY = Math.max(minEye, Math.min(maxEye, cam.position.y + lift));
        cam.position.y = nextY;
        setWalkEyeHeight(roundToMm(nextY - floorElevation));
      }
    },
    [floorElevation]
  );

  useEffect(() => {
    if (cameraFitNonce === 0) return;
    setCameraPreset('iso');
  }, [cameraFitNonce, setCameraPreset]);

  const statusText = walkMode3D
    ? 'Đi bộ bên trong 3D • Kéo chuột để nhìn 360° (kể cả ngước lên xem trần) • WASD / Cuộn chuột di chuyển'
    : activeTool === 'wall'
      ? drawStart
        ? 'Chạm điểm tiếp theo trên sàn 3D để nối tường (Esc / chuột phải để dừng)'
        : 'Chạm vào lưới 3D để vẽ tường • Kéo để xoay góc nhìn'
      : activeTool === 'room'
        ? roomStart
          ? 'Chạm góc đối diện trên sàn 3D để dựng phòng 4 tường'
          : 'Chạm góc thứ nhất trên sàn 3D để vẽ phòng chữ nhật'
        : activeTool === 'door'
          ? 'Chạm trực tiếp vào tường 3D để đặt Cửa đi'
          : activeTool === 'window'
            ? 'Chạm trực tiếp vào tường 3D để đặt Cửa sổ'
            : activeTool === 'measure'
              ? 'Chạm 2 điểm bất kỳ trên sàn hoặc tường 3D để đo khoảng cách'
              : activeTool === 'pin'
                ? 'Chạm lên tường hoặc sàn 3D để gắn Ghim đúng cao độ'
                : activeTool === 'furniture'
                  ? 'Chạm sàn 3D để đặt Nội thất hoặc kéo-thả từ Thư viện • Space xoay 90°'
                  : activeTool === 'structure'
                    ? 'Chạm sàn 3D để đặt Cột / Dầm / Hộp kỹ thuật • Space xoay 90°'
                    : activeTool === 'ceiling'
                      ? 'Chạm vào nền phòng 3D để tạo trần, hoặc bấm "+ Mái/Trần tổng tầng"'
                      : activeTool === 'pan'
                      ? 'Kéo chuột trái để di chuyển mặt bằng 3D • Chuột phải để xoay'
                      : 'Chạm đối tượng 3D để chọn & kéo chỉnh • Kéo nền để xoay';

  const canvasCursor = walkMode3D
    ? isDraggingCamera
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : activeTool === 'pan'
      ? isDraggingCamera
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : hoveringHandle
        ? 'cursor-move'
        : activeTool === 'wall' ||
            activeTool === 'room' ||
            activeTool === 'measure' ||
            activeTool === 'pin' ||
            activeTool === 'furniture' ||
            activeTool === 'structure'
          ? 'cursor-crosshair'
          : activeTool === 'ceiling'
            ? 'cursor-pointer'
            : activeTool === 'door' || activeTool === 'window'
            ? openingPreview?.canFit
              ? 'cursor-pointer'
              : 'cursor-crosshair'
            : 'cursor-default';

  const selectedWall =
    selection?.type === 'wall'
      ? visibleWalls.find((w) => w.id === selection.id)
      : undefined;

  return (
    <div
      className={`@container relative w-full h-full bg-surface-canvas overflow-hidden select-none ${
        dragOverFurniturePreset ? 'ring-2 ring-inset ring-violet-500/80' : ''
      }`}
      onDragOver={handleDragOver3D}
      onDragLeave={handleDragLeave3D}
      onDrop={handleDrop3D}
    >
      {/* Top-Left 3D Status Pill + Quick Actions */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="max-w-full px-2.5 py-1 rounded-xl bg-surface-panel/92 backdrop-blur-md border border-surface-border text-[11px] font-semibold text-ink-primary shadow-sm flex items-center gap-1.5 min-w-0">
          <Box className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span className="shrink-0">3D • {floor.name.replace(/\s*\(.*?\)/, '')}</span>
          <span className="text-ink-muted font-normal shrink-0">•</span>
          <span className="text-ink-secondary font-normal truncate">{statusText}</span>
        </div>

        {activeTool === 'wall' && drawStart && (
          <button
            type="button"
            onClick={() => setDrawStart(null)}
            className="pointer-events-auto px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold shadow-sm flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Xong nét vẽ
          </button>
        )}

        {/* Inline Quick Picker for 3D Door Variants */}
        {activeTool === 'door' && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg p-0.5 shadow-sm max-w-full overflow-x-auto no-scrollbar">
            {DOOR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setActiveDoorVariant(preset.id)}
                title={`${preset.name} (${preset.defaultWidth}m × ${preset.defaultHeight}m)`}
                className={`h-6 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeDoorVariant === preset.id
                    ? 'bg-amber-600 text-white'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
                }`}
              >
                {preset.shortName}
              </button>
            ))}
          </div>
        )}

        {/* Inline Quick Picker for 3D Window Variants */}
        {activeTool === 'window' && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg p-0.5 shadow-sm max-w-full overflow-x-auto no-scrollbar">
            {WINDOW_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setActiveWindowVariant(preset.id)}
                title={`${preset.name} (${preset.defaultWidth}m × ${preset.defaultHeight}m)`}
                className={`h-6 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeWindowVariant === preset.id
                    ? 'bg-sky-600 text-white'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
                }`}
              >
                {preset.shortName}
              </button>
            ))}
          </div>
        )}

        {/* Inline Quick Wall Height Picker in 3D */}
        {(activeTool === 'wall' || activeTool === 'room') && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg px-1.5 py-0.5 shadow-sm max-w-full overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-semibold text-ink-muted shrink-0">Cao:</span>
            <button
              type="button"
              onClick={() => setDefaultDrawWallHeight(null)}
              className={`h-6 px-1.5 rounded-md text-[10px] font-mono font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                defaultDrawWallHeight === null
                  ? 'bg-brand-600 text-white'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
              }`}
            >
              Tầng ({floor.defaultCeilingHeight.toFixed(1)}m)
            </button>
            {[2.8, 3.2, 4.5, 6.0, 8.0].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setDefaultDrawWallHeight(h)}
                className={`h-6 px-1.5 rounded-md text-[10px] font-mono font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  defaultDrawWallHeight !== null && Math.abs(defaultDrawWallHeight - h) < 0.05
                    ? 'bg-emerald-600 text-white'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
                }`}
              >
                {h.toFixed(1)}m
              </button>
            ))}
          </div>
        )}

        {/* Inline Quick Picker & 1-Click Ceiling Creator in 3D */}
        {activeTool === 'ceiling' && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 bg-surface-panel/96 backdrop-blur-md border border-amber-500/45 rounded-xl p-1.5 shadow-md max-w-full">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
              {CEILING_PRESETS.map((cp) => (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => setActiveCeilingType(cp.id)}
                  title={cp.description}
                  className={`h-6 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    activeCeilingType === cp.id
                      ? 'bg-amber-600 text-white'
                      : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
                  }`}
                >
                  {cp.id === 'none' ? 'Gỡ trần' : cp.shortName}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 border-l border-surface-border pl-1.5">
              <span className="text-[10px] text-ink-muted font-semibold">Cao:</span>
              <button
                type="button"
                onClick={() => setActiveCeilingHeight(null)}
                className={`h-6 px-1.5 rounded-md text-[10px] font-mono font-semibold cursor-pointer ${
                  activeCeilingHeight === null
                    ? 'bg-brand-600 text-white'
                    : 'text-ink-secondary hover:bg-surface-elevated'
                }`}
              >
                Tầng ({floor.defaultCeilingHeight.toFixed(1)}m)
              </button>
              {[2.8, 3.2, 6.5].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setActiveCeilingHeight(h)}
                  className={`h-6 px-1.5 rounded-md text-[10px] font-mono font-semibold cursor-pointer ${
                    activeCeilingHeight !== null && Math.abs(activeCeilingHeight - h) < 0.05
                      ? 'bg-emerald-600 text-white'
                      : 'text-ink-secondary hover:bg-surface-elevated'
                  }`}
                >
                  {h.toFixed(1)}m
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 border-l border-surface-border pl-1.5">
              <button
                type="button"
                onClick={() => applyFloorRoofCeiling(activeCeilingType)}
                className="h-6 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
              >
                + Mái/Trần tổng tầng
              </button>
              {floor.rooms.length > 0 && (
                <button
                  type="button"
                  onClick={() => applyCeilingToAllRooms()}
                  className="h-6 px-2 rounded-md bg-brand-600 hover:bg-brand-700 text-white text-[10.5px] font-bold whitespace-nowrap cursor-pointer"
                >
                  Gắn cả {floor.rooms.length} phòng
                </button>
              )}
            </div>
          </div>
        )}

        {/* Inline Quick Picker for 3D Structural Elements */}
        {activeTool === 'structure' && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg p-0.5 shadow-sm">
            {(
              [
                { id: 'column', label: 'Cột' },
                { id: 'beam', label: 'Dầm' },
                { id: 'shaft', label: 'Hộp gen' },
              ] as Array<{ id: StructureType; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActiveStructureType(opt.id, true)}
                className={`h-6 px-2 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                  activeStructureType === opt.id
                    ? 'bg-sky-600 text-white'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
            {activeStructureType === 'column' && (
              <button
                type="button"
                onClick={() => setActiveStructureShape(activeStructureShape === 'rect' ? 'round' : 'rect')}
                className="h-6 px-2 rounded-md bg-surface-elevated border border-surface-border text-[10px] font-mono font-semibold text-ink-primary cursor-pointer"
              >
                {activeStructureShape === 'round' ? '◯ Tròn' : '▢ Vuông'}
              </button>
            )}
          </div>
        )}

        {(activeTool === 'structure' || selection?.type === 'structure') && (
          <button
            type="button"
            onClick={() =>
              activeTool === 'structure'
                ? rotateStructurePlacement()
                : selection?.type === 'structure'
                  ? rotateStructure(selection.id, Math.PI / 2)
                  : undefined
            }
            className="pointer-events-auto px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold shadow-sm flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" /> Xoay 90° (Space)
          </button>
        )}

        {(activeTool === 'furniture' || selection?.type === 'furniture') && (
          <button
            type="button"
            onClick={() =>
              activeTool === 'furniture'
                ? rotateFurniturePlacement()
                : selection?.type === 'furniture'
                  ? rotateFurniture(selection.id, Math.PI / 2)
                  : undefined
            }
            className="pointer-events-auto px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold shadow-sm flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" /> Xoay 90° (Space)
          </button>
        )}

        {activeTool === 'select' && selectedWall && (
          <div className="px-2 py-1 rounded-lg bg-brand-600/90 text-white text-[10px] font-mono font-semibold shadow-sm">
            Tường đang chọn: {formatDimension(wallLength(selectedWall), project.displayUnit)} • Kéo cột xanh để chỉnh
          </div>
        )}
      </div>

      {/* 60fps 3D-Projected Floating Dimension / Elevation / Furniture Badge */}
      <div
        ref={floatingLabelElRef}
        style={{ opacity: 0 }}
        className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform transition-opacity duration-75"
      >
        {floatingBadge && (
          <div
            className={`px-2.5 py-1 rounded-lg shadow-xl border text-center whitespace-nowrap ${
              floatingBadge.variant === 'amber'
                ? 'bg-amber-600 border-amber-400 text-white'
                : floatingBadge.variant === 'violet'
                  ? 'bg-violet-600 border-violet-400 text-white'
                  : floatingBadge.variant === 'rose'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-brand-600 border-brand-400 text-white'
            }`}
          >
            <div className="font-mono text-[11px] font-bold leading-tight">{floatingBadge.primary}</div>
            {floatingBadge.secondary && (
              <div className="font-mono text-[10px] font-semibold opacity-90 leading-tight mt-0.5">
                {floatingBadge.secondary}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Interior Walk Mode HUD & Room Teleport Bar */}
      {walkMode3D && (
        <div className="absolute bottom-16 md:bottom-18 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-slate-950/90 backdrop-blur-md border border-emerald-500/50 text-white shadow-kubo-float">
          <div className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            <button
              type="button"
              onClick={() => stepWalkCamera(0.85, 0, 0)}
              title="Đi tới (W / ↑)"
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-emerald-600 text-[11px] font-mono font-bold cursor-pointer"
            >
              ↑
            </button>
            <button
              type="button"
              onClick={() => stepWalkCamera(-0.85, 0, 0)}
              title="Đi lùi (S / ↓)"
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-emerald-600 text-[11px] font-mono font-bold cursor-pointer"
            >
              ↓
            </button>
            <button
              type="button"
              onClick={() => stepWalkCamera(0, -0.85, 0)}
              title="Sang trái (A / ←)"
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-emerald-600 text-[11px] font-mono font-bold cursor-pointer"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => stepWalkCamera(0, 0.85, 0)}
              title="Sang phải (D / →)"
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-emerald-600 text-[11px] font-mono font-bold cursor-pointer"
            >
              →
            </button>
            <button
              type="button"
              onClick={() => stepWalkCamera(0, 0, 0.45)}
              title="Nâng tầm mắt lên cao (E)"
              className="h-7 px-1.5 rounded-lg bg-white/10 hover:bg-sky-600 text-[10px] font-mono font-semibold cursor-pointer"
            >
              +Cao
            </button>
            <button
              type="button"
              onClick={() => stepWalkCamera(0, 0, -0.45)}
              title="Hạ tầm mắt xuống (Q)"
              className="h-7 px-1.5 rounded-lg bg-white/10 hover:bg-sky-600 text-[10px] font-mono font-semibold cursor-pointer"
            >
              -Thấp
            </button>
            <span className="text-[10px] font-mono text-emerald-300 px-1 hidden sm:inline">
              Z:{walkEyeHeight.toFixed(1)}m
            </span>
          </div>

          {floor.rooms.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-[340px]">
              <span className="text-[10px] text-slate-400 shrink-0">Vào phòng:</span>
              {floor.rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => teleportWalkToRoom(r.id)}
                  className="h-6 px-2 rounded-md bg-white/10 hover:bg-brand-600 text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {r.name}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setCameraPreset('iso')}
            className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer shrink-0"
          >
            Thoát (Esc)
          </button>
        </div>
      )}

      {/* Floating 3D Horizontal Section Cutaway Slider */}
      {sectionCutEnabled && !walkMode3D && (
        <div className="absolute bottom-16 md:bottom-18 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-surface-panel/96 backdrop-blur-md border border-sky-500/50 shadow-kubo-float">
          <span className="text-[11px] font-bold text-sky-500 flex items-center gap-1 shrink-0">
            <Scissors className="w-3.5 h-3.5" />
            Mặt cắt ngang:
          </span>
          <input
            type="range"
            min={0.4}
            max={Math.max(floor.defaultCeilingHeight + 2.5, 5.0)}
            step={0.05}
            value={sectionCutHeight}
            onChange={(e) => setSectionCutHeight(parseFloat(e.target.value))}
            className="w-32 sm:w-44 accent-sky-500 cursor-pointer"
          />
          <span className="text-xs font-mono font-bold text-ink-primary w-12 text-right">
            {sectionCutHeight.toFixed(2)}m
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSectionCutHeight(2.2)}
              className="h-6 px-1.5 rounded-md bg-surface-elevated hover:bg-sky-600 hover:text-white border border-surface-border text-[10px] font-mono font-semibold cursor-pointer"
            >
              2.2m
            </button>
            <button
              type="button"
              onClick={() =>
                setSectionCutHeight(roundToMm(Math.max(1.2, floor.defaultCeilingHeight - 0.3)))
              }
              className="h-6 px-1.5 rounded-md bg-surface-elevated hover:bg-sky-600 hover:text-white border border-surface-border text-[10px] font-mono font-semibold cursor-pointer"
            >
              Dưới mái
            </button>
            <button
              type="button"
              onClick={() => setSectionCutEnabled(false)}
              className="h-6 px-2 rounded-md bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-[10px] font-semibold cursor-pointer"
            >
              Tắt
            </button>
          </div>
        </div>
      )}

      {/* Unified Bottom 3D HUD Bar (uses CSS container queries so narrow Split panes never clip) */}
      <div className="absolute bottom-3 md:bottom-4 inset-x-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
        {/* Left: Drafting Snap Controls */}
        <div className="pointer-events-auto flex items-center gap-1 p-1.5 rounded-2xl bg-surface-panel/94 backdrop-blur-md border border-surface-border shadow-kubo-float shrink-0">
          {(activeTool === 'wall' || activeTool === 'room') && (
            <div className="hidden @min-[620px]:flex items-center gap-1 pr-1.5 border-r border-surface-border shrink-0">
              <span className="text-[10px] text-ink-muted px-0.5">Dày:</span>
              {[0.11, 0.15, 0.22].map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => setDefaultWallThickness(th)}
                  className={`h-7 px-1.5 rounded-lg text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                    Math.abs(defaultWallThickness - th) < 0.01
                      ? 'bg-brand-600 text-white'
                      : 'text-ink-secondary hover:bg-surface-elevated'
                  }`}
                >
                  {Math.round(th * 1000)}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={toggleOrthoSnap}
            title="Khóa góc vuông 90° / 45° (Ortho)"
            className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-95 ${
              orthoSnap ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
            }`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden @min-[480px]:inline">90°</span>
          </button>

          <button
            type="button"
            onClick={toggleGridSnap}
            title="Bắt điểm đầu tường & lưới 10cm"
            className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-95 ${
              gridSnap ? 'bg-emerald-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
            }`}
          >
            <Magnet className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden @min-[480px]:inline">Bắt điểm</span>
          </button>

          {(drawStart || roomStart || measurePts) && (
            <button
              type="button"
              onClick={clearDrafting}
              title="Hủy thao tác hiện tại (Esc)"
              className="h-8 px-2 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white flex items-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Right: Ceiling View & Camera Preset Controls */}
        <div className="pointer-events-auto flex items-center gap-0.5 sm:gap-1 p-1.5 rounded-2xl bg-surface-panel/94 backdrop-blur-md border border-surface-border shadow-kubo-float overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              const order: CeilingViewMode[] = ['xray', 'show_all', 'rooms_only', 'hidden'];
              const nextMode = order[(order.indexOf(ceilingViewMode) + 1) % order.length];
              setCeilingViewMode(nextMode);
            }}
            title="Chuyển chế độ hiển thị Trần 3D & Mái kho (X-Ray mái / Hiện tất cả / Chỉ trần phòng kín / Ẩn trần)"
            className={`h-8 px-2 @min-[480px]:px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all active:scale-95 ${
              ceilingViewMode === 'hidden'
                ? 'text-ink-muted hover:bg-surface-elevated'
                : ceilingViewMode === 'xray'
                  ? 'bg-amber-500/15 text-amber-500 hover:bg-amber-500/25'
                  : ceilingViewMode === 'rooms_only'
                    ? 'bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25'
                    : 'bg-brand-600 text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>
              {ceilingViewMode === 'xray'
                ? 'Trần: X-Ray'
                : ceilingViewMode === 'show_all'
                  ? 'Trần: Hiện'
                  : ceilingViewMode === 'rooms_only'
                    ? 'Trần: Phòng'
                    : 'Trần: Ẩn'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (walkMode3D) {
                setCameraPreset('iso');
              } else {
                setSectionCutEnabled(false);
                teleportWalkToRoom();
              }
            }}
            title="Đi bộ bên trong mô hình 3D (nhìn 360° kể cả ngước lên xem trần, di chuyển bằng WASD / kéo chuột)"
            className={`h-8 px-2 @min-[480px]:px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all active:scale-95 ${
              walkMode3D
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-ink-primary hover:bg-surface-elevated'
            }`}
          >
            <Footprints className="w-3.5 h-3.5 text-emerald-500 shrink-0" style={walkMode3D ? { color: '#FFFFFF' } : undefined} />
            <span>{walkMode3D ? 'Đang đi bộ' : 'Đi bộ'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (walkMode3D) setWalkMode3D(false);
              setSectionCutEnabled((prev) => {
                const next = !prev;
                if (next) {
                  setSectionCutHeight(roundToMm(Math.max(1.8, floor.defaultCeilingHeight - 0.35)));
                }
                return next;
              });
            }}
            title="Mặt cắt ngang 3D theo cao độ — cắt bỏ mái/trần ở mọi độ cao để nhìn toàn bộ bên trong"
            className={`h-8 px-2 @min-[480px]:px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all active:scale-95 ${
              sectionCutEnabled
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-ink-primary hover:bg-surface-elevated'
            }`}
          >
            <Scissors className="w-3.5 h-3.5 text-sky-500 shrink-0" style={sectionCutEnabled ? { color: '#FFFFFF' } : undefined} />
            <span className="hidden @min-[560px]:inline">Mặt cắt</span>
          </button>
          <div className="w-px h-5 bg-surface-border mx-0.5 shrink-0" />
          <button
            type="button"
            onClick={() => setCameraPreset('iso')}
            className="h-8 px-2 @min-[480px]:px-2.5 rounded-xl text-xs font-semibold text-ink-primary hover:bg-surface-elevated active:scale-95 flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5 text-brand-500 shrink-0" />
            <span>Iso</span>
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('top')}
            className="h-8 px-2 @min-[480px]:px-2.5 rounded-xl text-xs font-semibold text-ink-primary hover:bg-surface-elevated active:scale-95 flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all"
          >
            <Eye className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="@min-[480px]:hidden">Bằng</span>
            <span className="hidden @min-[480px]:inline">Mặt bằng</span>
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('front')}
            className="h-8 px-2 @min-[480px]:px-2.5 rounded-xl text-xs font-semibold text-ink-primary hover:bg-surface-elevated active:scale-95 whitespace-nowrap cursor-pointer transition-all"
          >
            <span className="@min-[480px]:hidden">Đứng</span>
            <span className="hidden @min-[480px]:inline">Mặt đứng</span>
          </button>
        </div>
      </div>

      {/* Three.js Canvas Mount */}
      <div ref={containerRef} className={`w-full h-full touch-none ${canvasCursor}`} />
    </div>
  );
};
