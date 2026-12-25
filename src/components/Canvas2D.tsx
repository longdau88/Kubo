import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Bluetooth,
  Compass,
  Crosshair,
  FolderOpen,
  Magnet,
  Map as MapIcon,
  Maximize2,
  RotateCw,
  ScanLine,
  ShieldCheck,
  Square,
  ZoomIn,
  ZoomOut,
  Check,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import {
  applyOrthoSnap,
  computeSnappedPoint,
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
import { getFurniturePreset } from '../core/furniture/furnitureCatalog';
import {
  CABLE_TRAY_SECTION_LENGTH_METERS,
  cableTrayLengthMeters,
  getCableTrayCatalog,
  getCableTrayPreset,
  getCableTrayStraightJoints,
} from '../core/mep/cableTrayCatalog';
import { evaluateTcvn9250Clearances } from '../core/mep/powerPanelEngine';
import {
  CEILING_PRESETS,
  DOOR_PRESETS,
  WINDOW_PRESETS,
  getCeilingPreset,
  getDoorPreset,
  getWindowPreset,
  resolveOpeningVariant,
} from '../core/architecture/architecturalCatalog';
import {
  getCachedMediaDataUrl,
  loadMediaDataUrl,
  subscribeMediaUpdated,
} from '../core/models/mediaStorage';
import { CUSTOM_MODEL_DRAG_MIME, FURNITURE_DRAG_MIME } from './FurnitureLibraryPanel';
import { CableTrayTypeManager } from './CableTrayTypeManager';
import { CableTrayPresetPicker } from './CableTrayPresetPicker';
import type {
  FurnitureElement,
  FurniturePresetId,
  OpeningElement,
  Point2D,
  SitePin,
  StructureElement,
  StructureType,
} from '../core/schema/kuboSchema';

const PIN_COLOR_MAP: Record<SitePin['category'], string> = {
  mep_electric: '#F59E0B',
  mep_plumbing: '#0EA5E9',
  defect: '#F43F5E',
  note: '#8B5CF6',
  photo: '#10B981',
};

export const Canvas2D: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    showBelowFloorGhost2D,
    phaseFilter,
    activeTool,
    setActiveTool,
    activeFurniturePresetId,
    activeCustomModelId,
    furniturePlaceRotation,
    rotateFurniturePlacement,
    selection,
    setSelection,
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
    sunlightMode,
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
    activeCableTrayType,
    deviceCableTrayTypes,
    setActiveCableTrayType,
    addCableTray,
    addCableTrayDrop,
    raisedFloorDrawMode,
    setRaisedFloorDrawMode,
    activeRaisedFloorHeight,
    setActiveRaisedFloorHeight,
    activeRaisedFloorTileSize,
    setActiveRaisedFloorTileSize,
    activeRaisedFloorTranslucent,
    setActiveRaisedFloorTranslucent,
    addRaisedFloorRect,
    addRaisedFloorPolygon,
    addRaisedFloorFromRoom,
    underlayCalibrating,
    setUnderlayCalibrating,
    updateFloorUnderlay,
    calibrateFloorUnderlayScale,
    showToast,
    cameraFitNonce,
    setMobileSheetOpen,
    setScanModalOpen,
    setFloorplanImportModalOpen,
    setProjectModalMode,
    setLaserPanelOpen,
    showTcvn9250Overlay,
    toggleTcvn9250Overlay,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      showBelowFloorGhost2D: s.showBelowFloorGhost2D,
      phaseFilter: s.phaseFilter,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      activeFurniturePresetId: s.activeFurniturePresetId,
      activeCustomModelId: s.activeCustomModelId,
      furniturePlaceRotation: s.furniturePlaceRotation,
      rotateFurniturePlacement: s.rotateFurniturePlacement,
      selection: s.selection,
      setSelection: s.setSelection,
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
      sunlightMode: s.sunlightMode,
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
      activeCableTrayType: s.activeCableTrayType,
      deviceCableTrayTypes: s.deviceCableTrayTypes,
      setActiveCableTrayType: s.setActiveCableTrayType,
      addCableTray: s.addCableTray,
      addCableTrayDrop: s.addCableTrayDrop,
      raisedFloorDrawMode: s.raisedFloorDrawMode,
      setRaisedFloorDrawMode: s.setRaisedFloorDrawMode,
      activeRaisedFloorHeight: s.activeRaisedFloorHeight,
      setActiveRaisedFloorHeight: s.setActiveRaisedFloorHeight,
      activeRaisedFloorTileSize: s.activeRaisedFloorTileSize,
      setActiveRaisedFloorTileSize: s.setActiveRaisedFloorTileSize,
      activeRaisedFloorTranslucent: s.activeRaisedFloorTranslucent,
      setActiveRaisedFloorTranslucent: s.setActiveRaisedFloorTranslucent,
      addRaisedFloorRect: s.addRaisedFloorRect,
      addRaisedFloorPolygon: s.addRaisedFloorPolygon,
      addRaisedFloorFromRoom: s.addRaisedFloorFromRoom,
      underlayCalibrating: s.underlayCalibrating,
      setUnderlayCalibrating: s.setUnderlayCalibrating,
      updateFloorUnderlay: s.updateFloorUnderlay,
      calibrateFloorUnderlayScale: s.calibrateFloorUnderlayScale,
      showToast: s.showToast,
      cameraFitNonce: s.cameraFitNonce,
      setMobileSheetOpen: s.setMobileSheetOpen,
      setScanModalOpen: s.setScanModalOpen,
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      setProjectModalMode: s.setProjectModalMode,
      setLaserPanelOpen: s.setLaserPanelOpen,
      showTcvn9250Overlay: s.showTcvn9250Overlay,
      toggleTcvn9250Overlay: s.toggleTcvn9250Overlay,
    }))
  );

  const floor = getActiveFloor(project, activeFloorIndex);
  const cableTrayPresets = useMemo(
    () =>
      getCableTrayCatalog([
        ...(project.customCableTrayTypes ?? []),
        ...deviceCableTrayTypes,
      ]),
    [project.customCableTrayTypes, deviceCableTrayTypes]
  );
  const belowFloor =
    showBelowFloorGhost2D && activeFloorIndex > 0
      ? project.floors[activeFloorIndex - 1]
      : null;

  const visibleWalls = useMemo(
    () => floor.walls.filter((w) => phaseFilter === 'all' || w.phase === phaseFilter),
    [floor.walls, phaseFilter]
  );
  const visibleWallIds = useMemo(() => new Set(visibleWalls.map((w) => w.id)), [visibleWalls]);
  const visibleOpenings = useMemo(
    () => floor.openings.filter((o) => visibleWallIds.has(o.wallId)),
    [floor.openings, visibleWallIds]
  );
  const visibleFurniture = useMemo(
    () => (floor.furniture ?? []).filter((f) => phaseFilter === 'all' || f.phase === phaseFilter),
    [floor.furniture, phaseFilter]
  );
  const visibleStructures = useMemo(
    () => (floor.structures ?? []).filter((s) => phaseFilter === 'all' || s.phase === phaseFilter),
    [floor.structures, phaseFilter]
  );
  const visibleCableTrays = useMemo(
    () => (floor.cableTrays ?? []).filter((t) => phaseFilter === 'all' || t.phase === phaseFilter),
    [floor.cableTrays, phaseFilter]
  );
  const visibleRaisedFloors = useMemo(
    () => (floor.raisedFloors ?? []).filter((rf) => phaseFilter === 'all' || rf.phase === phaseFilter),
    [floor.raisedFloors, phaseFilter]
  );
  const hasServerRacks = useMemo(
    () =>
      visibleFurniture.some(
        (f) => f.presetId === 'server_rack_42u' || f.presetId === 'server_rack_27u'
      ),
    [visibleFurniture]
  );
  const tcvnReports = useMemo(
    () => (showTcvn9250Overlay && hasServerRacks ? evaluateTcvn9250Clearances(floor) : []),
    [showTcvn9250Overlay, hasServerRacks, floor]
  );

  const svgRef = useRef<SVGSVGElement>(null);

  // Camera state: pan (meters) and scale (pixels per meter)
  const [scale, setScale] = useState(58);
  const [quickRoomW, setQuickRoomW] = useState('50');
  const [quickRoomD, setQuickRoomD] = useState('30');
  const fitCameraNow = useKuboStore((s) => s.fitCameraNow);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [viewSize, setViewSize] = useState({ width: 800, height: 600 });

  // Interactive drafting states
  const [drawStart, setDrawStart] = useState<Point2D | null>(null);
  const [roomStart, setRoomStart] = useState<Point2D | null>(null);
  const [rfRectStart, setRfRectStart] = useState<Point2D | null>(null);
  const [rfPolyPoints, setRfPolyPoints] = useState<Point2D[]>([]);
  const [trayPoints, setTrayPoints] = useState<Point2D[]>([]);
  const [placingTrayDropForId, setPlacingTrayDropForId] = useState<string | null>(null);
  const [measurePts, setMeasurePts] = useState<{ start: Point2D; end: Point2D | null } | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [snapKind, setSnapKind] = useState<'endpoint' | 'wall' | 'grid'>('grid');

  // Panning state
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{ clientX: number; clientY: number; startPan: Point2D } | null>(null);

  // Dragging wall endpoint in Select mode
  const [draggingHandle, setDraggingHandle] = useState<{
    wallId: string;
    endpoint: 'start' | 'end';
  } | null>(null);

  // Dragging furniture item in Select mode
  const [draggingFurniture, setDraggingFurniture] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Dragging structure element (column/beam/shaft) in Select mode
  const [draggingStructure, setDraggingStructure] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Dragging unlocked blueprint underlay in Select mode
  const [draggingUnderlay, setDraggingUnderlay] = useState<{
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const dragHistoryPushedRef = useRef(false);

  // Release any active drag cleanly even if pointerup happens outside the SVG canvas
  useEffect(() => {
    const isDraggingAny =
      isPanning ||
      Boolean(draggingHandle) ||
      Boolean(draggingFurniture) ||
      Boolean(draggingStructure) ||
      Boolean(draggingUnderlay);
    if (!isDraggingAny) return;
    const onGlobalRelease = () => {
      setIsPanning(false);
      panOriginRef.current = null;
      setDraggingHandle(null);
      setDraggingFurniture(null);
      setDraggingStructure(null);
      setDraggingUnderlay(null);
      dragHistoryPushedRef.current = false;
    };
    window.addEventListener('pointerup', onGlobalRelease);
    window.addEventListener('pointercancel', onGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease);
      window.removeEventListener('pointercancel', onGlobalRelease);
    };
  }, [isPanning, draggingHandle, draggingFurniture, draggingStructure, draggingUnderlay]);

  // 2-Point Blueprint Underlay Scale Calibration
  const [calPts, setCalPts] = useState<{ start: Point2D; end: Point2D | null } | null>(null);
  const [calRealLengthInput, setCalRealLengthInput] = useState('4.0');
  const [, setMediaVersion] = useState(0);

  // Hydrate underlay image from IndexedDB if needed
  const underlayId = floor.underlay?.id ?? null;
  const underlayInlineUrl = floor.underlay?.dataUrl ?? null;
  useEffect(() => {
    const unsub = subscribeMediaUpdated(() => setMediaVersion((v) => v + 1));
    return unsub;
  }, []);
  useEffect(() => {
    if (underlayId && !underlayInlineUrl && !getCachedMediaDataUrl(underlayId)) {
      void loadMediaDataUrl(underlayId);
    }
  }, [underlayId, underlayInlineUrl]);
  useEffect(() => {
    if (!underlayCalibrating) setCalPts(null);
  }, [underlayCalibrating]);

  const underlayImageUrl = underlayId
    ? (underlayInlineUrl ?? getCachedMediaDataUrl(underlayId))
    : null;

  // HTML5 drag-and-drop state from Furniture Library (built-in preset or project custom 3D model)
  const [dragOverFurniturePreset, setDragOverFurniturePreset] = useState<FurniturePresetId | null>(null);
  const [dragOverCustomModelId, setDragOverCustomModelId] = useState<string | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  // Reset onboarding dismissal only when switching to a brand-new blank project
  useEffect(() => {
    setOnboardingDismissed(false);
  }, [project.id]);

  // Hover preview for Door/Window placement
  const [openingPreview, setOpeningPreview] = useState<OpeningSnapPreview | null>(null);

  // Track SVG container size cleanly without recreating ResizeObserver on every wall drag
  const hasAutoFitRef = useRef(false);
  const wallsRef = useRef(floor.walls);
  wallsRef.current = floor.walls;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setViewSize((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height }
          );
          const currentWalls = wallsRef.current;
          if (!hasAutoFitRef.current && currentWalls.length > 0) {
            hasAutoFitRef.current = true;
            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (const w of currentWalls) {
              minX = Math.min(minX, w.start.x, w.end.x);
              maxX = Math.max(maxX, w.start.x, w.end.x);
              minY = Math.min(minY, w.start.y, w.end.y);
              maxY = Math.max(maxY, w.start.y, w.end.y);
            }
            const spanX = Math.max(2, maxX - minX + 3.2);
            const spanY = Math.max(2, maxY - minY + 3.2);
            const nextScale = Math.max(3, Math.min(95, Math.min(width / spanX, height / spanY)));
            setScale(nextScale);
            setPan({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
          }
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Native non-passive wheel zoom listener (avoids browser passive-listener console errors)
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setScale((prev) => Math.max(3, Math.min(180, prev * factor)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Auto-fit 2D view cleanly whenever a newly scanned or loaded floor replaces the project
  useEffect(() => {
    if (cameraFitNonce === 0 || viewSize.width <= 0 || viewSize.height <= 0) return;
    if (floor.walls.length === 0) {
      setScale(58);
      setPan({ x: 0, y: 0 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of floor.walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    const spanX = Math.max(2, maxX - minX + 3.2);
    const spanY = Math.max(2, maxY - minY + 3.2);
    const nextScale = Math.max(3, Math.min(95, Math.min(viewSize.width / spanX, viewSize.height / spanY)));
    setScale(nextScale);
    setPan({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraFitNonce]);

  // Cancel active drafting chains on Escape or tool change
  useEffect(() => {
    setDrawStart(null);
    setRoomStart(null);
    setRfRectStart(null);
    setRfPolyPoints([]);
    setTrayPoints([]);
    setPlacingTrayDropForId(null);
    setMeasurePts(null);
    setOpeningPreview(null);
  }, [activeTool, raisedFloorDrawMode]);

  useEffect(() => {
    if (
      placingTrayDropForId &&
      (selection?.type !== 'cable_tray' || selection.id !== placingTrayDropForId)
    ) {
      setPlacingTrayDropForId(null);
    }
  }, [placingTrayDropForId, selection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      if (isEditable || document.querySelector('[role="dialog"]')) {
        return;
      }

      if (e.key === 'Escape') {
        setDrawStart(null);
        setRoomStart(null);
        setRfRectStart(null);
        setRfPolyPoints([]);
        setTrayPoints([]);
        setPlacingTrayDropForId(null);
        setMeasurePts(null);
      } else if (e.key === 'Enter' && trayPoints.length >= 2) {
        e.preventDefault();
        addCableTray(trayPoints);
        setTrayPoints([]);
      } else if (e.key === 'Enter' && rfPolyPoints.length >= 3) {
        e.preventDefault();
        addRaisedFloorPolygon(rfPolyPoints);
        setRfPolyPoints([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trayPoints, addCableTray, rfPolyPoints, addRaisedFloorPolygon]);

  const isSelectInteractive = activeTool === 'select' && !placingTrayDropForId;

  const worldToScreen = (p: Point2D): Point2D => ({
    x: viewSize.width / 2 + (p.x + pan.x) * scale,
    y: viewSize.height / 2 + (p.y + pan.y) * scale,
  });

  const screenToWorld = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - viewSize.width / 2) / scale - pan.x,
      y: (sy - viewSize.height / 2) / scale - pan.y,
    };
  };

  const fitToView = () => {
    if (floor.walls.length === 0) {
      setPan({ x: 0, y: 0 });
      setScale(58);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of floor.walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    const spanX = Math.max(2, maxX - minX + 2.5);
    const spanY = Math.max(2, maxY - minY + 2.5);
    const nextScale = Math.max(3, Math.min(110, Math.min(viewSize.width / spanX, viewSize.height / spanY)));
    setScale(nextScale);
    setPan({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
  };

  const computeSnappedWorld = (raw: Point2D, anchor?: Point2D | null) =>
    computeSnappedPoint(raw, visibleWalls, { anchor, orthoSnap, gridSnap });

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Dedicated Pan tool OR middle mouse OR Shift+click => pan canvas anywhere
    if (activeTool === 'pan' || e.button === 1 || (e.button === 0 && e.shiftKey)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panOriginRef.current = { clientX: e.clientX, clientY: e.clientY, startPan: pan };
      return;
    }

    // Right click cancels active drawing chain
    if (e.button === 2) {
      setDrawStart(null);
      setRoomStart(null);
      setRfRectStart(null);
      setRfPolyPoints([]);
      setTrayPoints([]);
      setMeasurePts(null);
      return;
    }

    const raw = screenToWorld(e.clientX, e.clientY);

    // 2-Point Blueprint Underlay Scale Calibration mode takes priority on left-click
    if (underlayCalibrating && e.button === 0) {
      if (!calPts || calPts.end) {
        setCalPts({ start: raw, end: null });
      } else {
        const measured = distance2D(calPts.start, raw);
        if (measured < 0.05) {
          showToast('2 điểm quá gần nhau, hãy chọn 2 đầu của một đoạn tường rõ ràng');
          return;
        }
        setCalPts({ start: calPts.start, end: raw });
        setCalRealLengthInput(measured.toFixed(2));
      }
      return;
    }

    if (activeTool === 'wall') {
      const { point } = computeSnappedWorld(raw, drawStart);
      if (!drawStart) {
        setDrawStart(point);
      } else {
        const created = addWall(drawStart, point, 'manual');
        if (created) {
          setDrawStart(created.end);
        }
      }
      return;
    }

    if (activeTool === 'room') {
      const { point } = computeSnappedWorld(raw, null);
      if (!roomStart) {
        setRoomStart(point);
      } else {
        const created = addRectangularRoom(roomStart, point);
        if (!created) {
          showToast('Phòng quá nhỏ (tối thiểu 0.4m × 0.4m)');
        }
        setRoomStart(null);
      }
      return;
    }

    if (activeTool === 'measure') {
      const { point } = computeSnappedWorld(raw, measurePts && !measurePts.end ? measurePts.start : null);
      if (!measurePts || measurePts.end) {
        setMeasurePts({ start: point, end: null });
      } else {
        setMeasurePts({ start: measurePts.start, end: point });
      }
      return;
    }

    if (activeTool === 'door' || activeTool === 'window') {
      const preset =
        activeTool === 'door'
          ? getDoorPreset(activeDoorVariant)
          : getWindowPreset(activeWindowVariant);
      const desiredWidth = preset.defaultWidth;
      const target = findNearestWallForOpening(
        raw,
        visibleWalls,
        activeTool,
        0.55,
        undefined,
        desiredWidth
      );
      if (target) {
        const created = addOpening(target.wall.id, activeTool, target.offset, {
          variant: activeTool === 'door' ? activeDoorVariant : activeWindowVariant,
        });
        if (!created) {
          showToast(
            `Đoạn tường quá ngắn để đặt ${preset.shortName} (cần ≥ ${(desiredWidth + 0.15).toFixed(2)}m)`
          );
        }
      } else {
        showToast('Hãy chạm trực tiếp lên một đoạn tường để đặt cửa');
      }
      return;
    }

    if (activeTool === 'furniture') {
      const { point } = computeSnappedWorld(raw, null);
      if (activeFurniturePresetId === 'custom_model' && activeCustomModelId) {
        addCustomModelInstance(activeCustomModelId, point);
      } else {
        addFurniture(activeFurniturePresetId, point);
      }
      return;
    }

    if (activeTool === 'structure') {
      const { point } = computeSnappedWorld(raw, null);
      addStructure(activeStructureType, point);
      return;
    }

    if (placingTrayDropForId) {
      const { point } = computeSnappedWorld(raw, null);
      addCableTrayDrop(placingTrayDropForId, point, 2.05);
      setPlacingTrayDropForId(null);
      return;
    }

    if (activeTool === 'raised_floor') {
      if (raisedFloorDrawMode === 'rect') {
        const { point } = computeSnappedWorld(raw, null);
        if (!rfRectStart) {
          setRfRectStart(point);
        } else {
          const created = addRaisedFloorRect(rfRectStart, point);
          if (!created) {
            showToast('Vùng sàn nâng quá nhỏ (tối thiểu 0.4m × 0.4m)');
          }
          setRfRectStart(null);
        }
        return;
      }
      if (raisedFloorDrawMode === 'polygon') {
        const anchor = rfPolyPoints.length > 0 ? rfPolyPoints[rfPolyPoints.length - 1] : null;
        const { point } = computeSnappedWorld(raw, anchor);
        if (rfPolyPoints.length >= 3 && distance2D(rfPolyPoints[0], point) < 0.28) {
          const created = addRaisedFloorPolygon(rfPolyPoints);
          if (!created) {
            showToast('Vùng sàn nâng đa giác quá nhỏ (tối thiểu 0.25 m²)');
          }
          setRfPolyPoints([]);
          return;
        }
        setRfPolyPoints((prev) => [...prev, point]);
        return;
      }
      return;
    }

    if (activeTool === 'cable_tray') {
      const anchor = trayPoints.length > 0 ? trayPoints[trayPoints.length - 1] : null;
      const { point } = computeSnappedWorld(raw, anchor);
      // Double-click / clicking same point finishes the cable tray route
      if (anchor && distance2D(anchor, point) < 0.14) {
        if (trayPoints.length >= 2) {
          addCableTray(trayPoints);
        }
        setTrayPoints([]);
        return;
      }
      setTrayPoints((prev) => [...prev, point]);
      return;
    }

    if (activeTool === 'pin') {
      const { point } = computeSnappedWorld(raw, null);
      addPin({ x: point.x, y: point.y, z: 1.5 }, 'note');
      return;
    }

    // In select mode: clicking empty canvas initiates pan
    if (activeTool === 'select' && (e.target as SVGElement).dataset?.canvasBg === 'true') {
      setSelection(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panOriginRef.current = { clientX: e.clientX, clientY: e.clientY, startPan: pan };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning && panOriginRef.current) {
      const dx = (e.clientX - panOriginRef.current.clientX) / scale;
      const dy = (e.clientY - panOriginRef.current.clientY) / scale;
      setPan({
        x: panOriginRef.current.startPan.x + dx,
        y: panOriginRef.current.startPan.y + dy,
      });
      return;
    }

    const raw = screenToWorld(e.clientX, e.clientY);

    if (draggingUnderlay && floor.underlay) {
      const nextX = roundToMm(raw.x - draggingUnderlay.offsetX);
      const nextY = roundToMm(raw.y - draggingUnderlay.offsetY);
      if (floor.underlay.offsetX !== nextX || floor.underlay.offsetY !== nextY) {
        if (!dragHistoryPushedRef.current) {
          pushHistorySnapshot();
          dragHistoryPushedRef.current = true;
        }
        updateFloorUnderlay({ offsetX: nextX, offsetY: nextY }, { skipHistory: true });
      }
      return;
    }

    if (draggingStructure) {
      const nextX = raw.x - draggingStructure.offsetX;
      const nextY = raw.y - draggingStructure.offsetY;
      const snappedPos = gridSnap
        ? { x: roundToMm(Math.round(nextX / 0.1) * 0.1), y: roundToMm(Math.round(nextY / 0.1) * 0.1) }
        : { x: roundToMm(nextX), y: roundToMm(nextY) };
      const st = (floor.structures ?? []).find((s) => s.id === draggingStructure.id);
      if (st && (st.position.x !== snappedPos.x || st.position.y !== snappedPos.y)) {
        if (!dragHistoryPushedRef.current) {
          pushHistorySnapshot();
          dragHistoryPushedRef.current = true;
        }
        updateStructure(draggingStructure.id, { position: snappedPos }, { skipHistory: true });
      }
      return;
    }

    if (draggingFurniture) {
      const nextX = raw.x - draggingFurniture.offsetX;
      const nextY = raw.y - draggingFurniture.offsetY;
      const snappedPos = gridSnap
        ? { x: roundToMm(Math.round(nextX / 0.1) * 0.1), y: roundToMm(Math.round(nextY / 0.1) * 0.1) }
        : { x: roundToMm(nextX), y: roundToMm(nextY) };
      const furn = (floor.furniture ?? []).find((f) => f.id === draggingFurniture.id);
      if (furn && (furn.position.x !== snappedPos.x || furn.position.y !== snappedPos.y)) {
        if (!dragHistoryPushedRef.current) {
          pushHistorySnapshot();
          dragHistoryPushedRef.current = true;
        }
        updateFurniture(draggingFurniture.id, { position: snappedPos }, { skipHistory: true });
      }
      return;
    }

    if (draggingHandle) {
      const otherWalls = floor.walls.filter((w) => w.id !== draggingHandle.wallId);
      const wall = floor.walls.find((w) => w.id === draggingHandle.wallId);
      const anchor = wall
        ? draggingHandle.endpoint === 'start'
          ? wall.end
          : wall.start
        : null;
      const orthoRaw = anchor ? applyOrthoSnap(anchor, raw, orthoSnap) : raw;
      const nextPt = gridSnap ? snapPoint(orthoRaw, otherWalls, 0.1, 0.25).point : orthoRaw;
      const currentPt = wall?.[draggingHandle.endpoint];
      if (!currentPt || currentPt.x !== nextPt.x || currentPt.y !== nextPt.y) {
        if (!dragHistoryPushedRef.current) {
          pushHistorySnapshot();
          dragHistoryPushedRef.current = true;
        }
        updateWall(
          draggingHandle.wallId,
          { [draggingHandle.endpoint]: nextPt },
          { skipHistory: true }
        );
      }
      return;
    }

    if (underlayCalibrating) {
      setCursorWorld(raw);
      return;
    }

    if (
      activeTool === 'wall' ||
      activeTool === 'room' ||
      activeTool === 'measure' ||
      activeTool === 'pin' ||
      activeTool === 'furniture' ||
      activeTool === 'structure' ||
      activeTool === 'raised_floor' ||
      activeTool === 'cable_tray' ||
      Boolean(placingTrayDropForId)
    ) {
      const anchor =
        activeTool === 'wall'
          ? drawStart
          : activeTool === 'raised_floor' && raisedFloorDrawMode === 'polygon' && rfPolyPoints.length > 0
            ? rfPolyPoints[rfPolyPoints.length - 1]
            : activeTool === 'cable_tray' && trayPoints.length > 0
              ? trayPoints[trayPoints.length - 1]
              : activeTool === 'measure' && measurePts && !measurePts.end
                ? measurePts.start
                : null;
      const { point, kind } = computeSnappedWorld(raw, anchor);
      setCursorWorld(point);
      setSnapKind(kind);
    } else if (activeTool === 'door' || activeTool === 'window') {
      const desiredWidth =
        activeTool === 'door'
          ? getDoorPreset(activeDoorVariant).defaultWidth
          : getWindowPreset(activeWindowVariant).defaultWidth;
      const best = findNearestWallForOpening(
        raw,
        visibleWalls,
        activeTool,
        0.55,
        undefined,
        desiredWidth
      );
      setOpeningPreview(best);
    } else {
      setCursorWorld(raw);
    }
  };

  const handlePointerUp = () => {
    setIsPanning(false);
    panOriginRef.current = null;
    setDraggingHandle(null);
    setDraggingFurniture(null);
    setDraggingStructure(null);
    setDraggingUnderlay(null);
    dragHistoryPushedRef.current = false;
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const hasCustom = e.dataTransfer.types.includes(CUSTOM_MODEL_DRAG_MIME);
    const hasBuiltin = e.dataTransfer.types.includes(FURNITURE_DRAG_MIME);
    const hasText = e.dataTransfer.types.includes('text/plain');
    if (hasCustom || hasBuiltin || hasText) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const raw = screenToWorld(e.clientX, e.clientY);
      const { point } = computeSnappedWorld(raw, null);
      setCursorWorld(point);
      if (hasCustom || (activeFurniturePresetId === 'custom_model' && activeCustomModelId)) {
        setDragOverCustomModelId(activeCustomModelId);
        setDragOverFurniturePreset('custom_model');
      } else {
        setDragOverCustomModelId(null);
        setDragOverFurniturePreset(activeFurniturePresetId);
      }
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOverFurniturePreset(null);
    setDragOverCustomModelId(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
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

    const raw = screenToWorld(e.clientX, e.clientY);
    const { point } = computeSnappedWorld(raw, null);

    if (customId) {
      addCustomModelInstance(customId, point);
      return;
    }
    if (rawPreset && rawPreset !== 'custom_model') {
      addFurniture(rawPreset, point);
    }
  };

  // Compute adaptive grid lines visible in viewport (stays crisp & 60 FPS even for 50m–300m warehouses!)
  const gridLines = useMemo(() => {
    const step = scale < 7 ? 5 : scale < 15 ? 2 : scale < 28 ? 1 : 0.5;
    const majorEvery = step >= 5 ? 10 : step >= 2 ? 10 : step >= 1 ? 5 : 1;
    const halfW = viewSize.width / 2 / scale;
    const halfH = viewSize.height / 2 / scale;
    const minX = Math.floor((-pan.x - halfW) / step) * step - step;
    const maxX = Math.ceil((-pan.x + halfW) / step) * step + step;
    const minY = Math.floor((-pan.y - halfH) / step) * step - step;
    const maxY = Math.ceil((-pan.y + halfH) / step) * step + step;

    const verticals: Array<{ x: number; major: boolean }> = [];
    for (let x = minX; x <= maxX && verticals.length < 260; x = Math.round((x + step) * 100) / 100) {
      verticals.push({ x, major: Math.abs(x % majorEvery) < 0.01 });
    }
    const horizontals: Array<{ y: number; major: boolean }> = [];
    for (let y = minY; y <= maxY && horizontals.length < 260; y = Math.round((y + step) * 100) / 100) {
      horizontals.push({ y, major: Math.abs(y % majorEvery) < 0.01 });
    }
    return { verticals, horizontals };
  }, [viewSize, scale, pan]);

  const materialColorMap = useMemo(
    () => new Map(project.materials.map((m) => [m.id, m.color])),
    [project.materials]
  );

  const renderOpeningSymbol = (op: OpeningElement) => {
    const wall = floor.walls.find((w) => w.id === op.wallId);
    if (!wall) return null;
    const angle = wallAngle(wall);
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const cx = wall.start.x + ux * op.offsetFromStart;
    const cy = wall.start.y + uy * op.offsetFromStart;
    const screenC = worldToScreen({ x: cx, y: cy });
    const wPx = op.width * scale;
    const tPx = Math.max(8, wall.thickness * scale + 2);
    const deg = (angle * 180) / Math.PI;
    const isSelected = selection?.type === 'opening' && selection.id === op.id;
    const variant = resolveOpeningVariant(op);
    const flip = op.swingFlip ? -1 : 1;
    const isDoorLike = op.type === 'door' || op.type === 'arch';
    const doorStroke = isSelected ? '#2563EB' : '#D97706';
    const doorArcStroke = isSelected ? '#2563EB' : '#F59E0B';
    const winStroke = isSelected ? '#2563EB' : '#0EA5E9';
    const winInner = isSelected ? '#2563EB' : '#38BDF8';

    return (
      <g
        key={op.id}
        transform={`translate(${screenC.x}, ${screenC.y}) rotate(${deg})`}
        pointerEvents={isSelectInteractive ? 'auto' : 'none'}
        onClick={(e) => {
          if (!isSelectInteractive) return;
          e.stopPropagation();
          setSelection({ type: 'opening', id: op.id });
          if (window.innerWidth < 1024) setMobileSheetOpen(true);
        }}
        className={isSelectInteractive ? 'cursor-pointer' : ''}
      >
        {/* Mask wall behind opening */}
        <rect
          x={-wPx / 2}
          y={-tPx / 2}
          width={wPx}
          height={tPx}
          fill={sunlightMode ? '#FFFFFF' : '#0F172A'}
        />
        {isDoorLike ? (
          <>
            {/* Jambs */}
            <line x1={-wPx / 2} y1={-tPx / 2} x2={-wPx / 2} y2={tPx / 2} stroke={doorStroke} strokeWidth={2.5} />
            <line x1={wPx / 2} y1={-tPx / 2} x2={wPx / 2} y2={tPx / 2} stroke={doorStroke} strokeWidth={2.5} />

            {variant === 'double' && (
              <>
                {/* 2 symmetric door leaves & swing arcs */}
                <path
                  d={`M ${-wPx / 2} 0 L ${-wPx / 2} ${flip * wPx * 0.48} A ${wPx * 0.48} ${wPx * 0.48} 0 0 ${flip > 0 ? 0 : 1} 0 0`}
                  fill={isSelected ? 'rgba(37, 99, 235, 0.16)' : 'rgba(245, 158, 11, 0.09)'}
                  stroke={doorArcStroke}
                  strokeWidth={isSelected ? 2.2 : 1.4}
                  strokeDasharray="4 3"
                />
                <path
                  d={`M ${wPx / 2} 0 L ${wPx / 2} ${flip * wPx * 0.48} A ${wPx * 0.48} ${wPx * 0.48} 0 0 ${flip > 0 ? 1 : 0} 0 0`}
                  fill={isSelected ? 'rgba(37, 99, 235, 0.16)' : 'rgba(245, 158, 11, 0.09)'}
                  stroke={doorArcStroke}
                  strokeWidth={isSelected ? 2.2 : 1.4}
                  strokeDasharray="4 3"
                />
                <line x1={-wPx / 2} y1={0} x2={-wPx / 2} y2={flip * wPx * 0.48} stroke={doorStroke} strokeWidth={2.8} strokeLinecap="round" />
                <line x1={wPx / 2} y1={0} x2={wPx / 2} y2={flip * wPx * 0.48} stroke={doorStroke} strokeWidth={2.8} strokeLinecap="round" />
              </>
            )}

            {variant === 'sliding' && (
              <>
                <rect x={-wPx / 2} y={-tPx * 0.35} width={wPx} height={tPx * 0.7} fill="rgba(56, 189, 248, 0.15)" stroke={doorArcStroke} strokeWidth={1.2} />
                <line x1={-wPx / 2 + 2} y1={-tPx * 0.16} x2={wPx * 0.08} y2={-tPx * 0.16} stroke={isSelected ? '#2563EB' : '#38BDF8'} strokeWidth={2.8} strokeLinecap="round" />
                <line x1={-wPx * 0.08} y1={tPx * 0.16} x2={wPx / 2 - 2} y2={tPx * 0.16} stroke={isSelected ? '#2563EB' : '#0284C7'} strokeWidth={2.8} strokeLinecap="round" />
                <path d={`M ${-wPx * 0.14} ${-tPx * 0.16} L ${wPx * 0.14} ${-tPx * 0.16}`} stroke="#FFFFFF" strokeOpacity={0.7} strokeWidth={1} />
              </>
            )}

            {variant === 'folding' && (
              <>
                <polyline
                  points={`${-wPx / 2},0 ${-wPx / 4},${flip * Math.min(22, wPx * 0.22)} 0,0 ${wPx / 4},${flip * Math.min(22, wPx * 0.22)} ${wPx / 2},0`}
                  fill="none"
                  stroke={doorStroke}
                  strokeWidth={2.6}
                  strokeLinejoin="round"
                />
                <line x1={-wPx / 2} y1={0} x2={wPx / 2} y2={0} stroke={doorArcStroke} strokeWidth={1.1} strokeDasharray="3 3" />
              </>
            )}

            {variant === 'roller' && (
              <>
                {/* Overhead roller shutter housing + double tracks */}
                <rect
                  x={-wPx / 2}
                  y={-tPx * 0.55}
                  width={wPx}
                  height={tPx * 1.1}
                  fill={isSelected ? 'rgba(37, 99, 235, 0.22)' : 'rgba(148, 163, 184, 0.28)'}
                  stroke={isSelected ? '#2563EB' : '#94A3B8'}
                  strokeWidth={1.8}
                  strokeDasharray="5 3"
                />
                <line x1={-wPx / 2 + 2} y1={-tPx * 0.18} x2={wPx / 2 - 2} y2={-tPx * 0.18} stroke={doorStroke} strokeWidth={2} />
                <line x1={-wPx / 2 + 2} y1={tPx * 0.18} x2={wPx / 2 - 2} y2={tPx * 0.18} stroke={doorStroke} strokeWidth={2} />
                {wPx > 48 && (
                  <text x={0} y={3} textAnchor="middle" className="font-mono text-[8px] font-bold pointer-events-none" fill={sunlightMode ? '#1E293B' : '#F8FAFC'}>
                    CỬA CUỐN
                  </text>
                )}
              </>
            )}

            {variant === 'glass_pivot' && (
              <>
                <path
                  d={`M ${-wPx / 2} 0 L ${-wPx / 2} ${flip * wPx * 0.48} A ${wPx * 0.48} ${wPx * 0.48} 0 0 ${flip > 0 ? 0 : 1} 0 0`}
                  fill="rgba(56, 189, 248, 0.14)"
                  stroke={winStroke}
                  strokeWidth={1.4}
                  strokeDasharray="4 3"
                />
                <path
                  d={`M ${wPx / 2} 0 L ${wPx / 2} ${flip * wPx * 0.48} A ${wPx * 0.48} ${wPx * 0.48} 0 0 ${flip > 0 ? 1 : 0} 0 0`}
                  fill="rgba(56, 189, 248, 0.14)"
                  stroke={winStroke}
                  strokeWidth={1.4}
                  strokeDasharray="4 3"
                />
                <line x1={-wPx / 2} y1={0} x2={-wPx / 2} y2={flip * wPx * 0.48} stroke={winInner} strokeWidth={3} strokeLinecap="round" />
                <line x1={wPx / 2} y1={0} x2={wPx / 2} y2={flip * wPx * 0.48} stroke={winInner} strokeWidth={3} strokeLinecap="round" />
                <circle cx={-wPx / 2 + 4} cy={0} r={2.2} fill="#E2E8F0" />
                <circle cx={wPx / 2 - 4} cy={0} r={2.2} fill="#E2E8F0" />
              </>
            )}

            {variant === 'arch' && (
              <>
                <line x1={-wPx / 2} y1={-tPx / 2} x2={wPx / 2} y2={-tPx / 2} stroke={doorArcStroke} strokeWidth={1.5} strokeDasharray="4 3" />
                <line x1={-wPx / 2} y1={tPx / 2} x2={wPx / 2} y2={tPx / 2} stroke={doorArcStroke} strokeWidth={1.5} strokeDasharray="4 3" />
              </>
            )}

            {variant === 'single' && (
              <>
                <path
                  d={`M ${-wPx / 2} 0 L ${-wPx / 2} ${flip * wPx * 0.85} A ${wPx * 0.85} ${wPx * 0.85} 0 0 ${flip > 0 ? 0 : 1} ${wPx / 2} 0`}
                  fill={isSelected ? 'rgba(37, 99, 235, 0.2)' : 'rgba(245, 158, 11, 0.08)'}
                  stroke={doorArcStroke}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  strokeDasharray="4 3"
                />
                <line
                  x1={-wPx / 2}
                  y1={0}
                  x2={-wPx / 2}
                  y2={flip * wPx * 0.85}
                  stroke={doorStroke}
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              </>
            )}
          </>
        ) : (
          <>
            {/* Window symbols per variant */}
            {variant === 'bay' ? (
              <>
                <polygon
                  points={`${-wPx / 2},${-tPx / 2} ${wPx / 2},${-tPx / 2} ${wPx / 2},${tPx / 2} ${wPx * 0.34},${flip * (tPx / 2 + Math.min(20, wPx * 0.22))} ${-wPx * 0.34},${flip * (tPx / 2 + Math.min(20, wPx * 0.22))} ${-wPx / 2},${tPx / 2}`}
                  fill={isSelected ? 'rgba(56, 189, 248, 0.4)' : 'rgba(56, 189, 248, 0.22)'}
                  stroke={winStroke}
                  strokeWidth={isSelected ? 2.4 : 1.8}
                />
              </>
            ) : (
              <rect
                x={-wPx / 2}
                y={-tPx / 2}
                width={wPx}
                height={tPx}
                fill={
                  variant === 'louver'
                    ? isSelected
                      ? 'rgba(56, 189, 248, 0.35)'
                      : 'rgba(148, 163, 184, 0.35)'
                    : isSelected
                      ? 'rgba(56, 189, 248, 0.45)'
                      : 'rgba(56, 189, 248, 0.25)'
                }
                stroke={variant === 'louver' && !isSelected ? '#64748B' : winStroke}
                strokeWidth={isSelected ? 2.5 : 1.8}
              />
            )}

            {variant === 'sliding_2' && (
              <>
                <line x1={-wPx / 2 + 2} y1={-tPx * 0.16} x2={wPx * 0.08} y2={-tPx * 0.16} stroke={winInner} strokeWidth={2.2} />
                <line x1={-wPx * 0.08} y1={tPx * 0.16} x2={wPx / 2 - 2} y2={tPx * 0.16} stroke={winStroke} strokeWidth={2.2} />
              </>
            )}

            {variant === 'fixed' && (
              <>
                <line x1={-wPx / 2} y1={0} x2={wPx / 2} y2={0} stroke={winInner} strokeWidth={2.4} />
                <line x1={0} y1={-tPx / 2} x2={0} y2={tPx / 2} stroke={winStroke} strokeWidth={1.6} />
              </>
            )}

            {variant === 'awning' && (
              <>
                <line x1={-wPx / 2} y1={0} x2={wPx / 2} y2={0} stroke={winInner} strokeWidth={1.5} />
                <polyline
                  points={`${-wPx / 2},${flip * tPx / 2} 0,${flip * (tPx / 2 + Math.min(14, wPx * 0.28))} ${wPx / 2},${flip * tPx / 2}`}
                  fill="none"
                  stroke={winStroke}
                  strokeWidth={1.3}
                  strokeDasharray="3 2"
                />
              </>
            )}

            {variant === 'louver' && (
              <>
                {Array.from({ length: Math.max(3, Math.min(10, Math.floor(wPx / 10))) }).map((_, i, arr) => {
                  const x = -wPx / 2 + ((i + 0.5) / arr.length) * wPx;
                  return (
                    <line
                      key={i}
                      x1={x - 3}
                      y1={-tPx * 0.35}
                      x2={x + 3}
                      y2={tPx * 0.35}
                      stroke={isSelected ? '#2563EB' : '#94A3B8'}
                      strokeWidth={1.3}
                    />
                  );
                })}
              </>
            )}

            {variant === 'casement_2' && (
              <>
                <line x1={-wPx / 2} y1={0} x2={wPx / 2} y2={0} stroke={winInner} strokeWidth={1.5} />
                <line x1={0} y1={-tPx / 2} x2={0} y2={tPx / 2} stroke={winStroke} strokeWidth={1.6} />
                <line x1={-wPx / 2} y1={flip * tPx / 2} x2={-wPx * 0.15} y2={flip * (tPx / 2 + Math.min(12, wPx * 0.18))} stroke={winStroke} strokeWidth={1.2} strokeDasharray="3 2" />
                <line x1={wPx / 2} y1={flip * tPx / 2} x2={wPx * 0.15} y2={flip * (tPx / 2 + Math.min(12, wPx * 0.18))} stroke={winStroke} strokeWidth={1.2} strokeDasharray="3 2" />
              </>
            )}
          </>
        )}
      </g>
    );
  };

  const renderStructure2D = (st: StructureElement, isGhost = false) => {
    const center = worldToScreen(st.position);
    const wPx = st.width * scale;
    const dPx = st.depth * scale;
    const deg = (st.rotation * 180) / Math.PI;
    const isSelected = !isGhost && selection?.type === 'structure' && selection.id === st.id;
    const isDemolish = st.phase === 'demolish';

    const baseFill =
      st.type === 'column'
        ? sunlightMode
          ? '#334155'
          : '#64748B'
        : st.type === 'beam'
          ? '#F59E0B'
          : '#0EA5E9';
    const fill = isGhost ? '#38BDF8' : isDemolish ? '#F43F5E' : baseFill;
    const stroke = isGhost
      ? '#38BDF8'
      : isSelected
        ? '#2563EB'
        : isDemolish
          ? '#F43F5E'
          : st.type === 'beam'
            ? '#F59E0B'
            : st.type === 'shaft'
              ? '#0EA5E9'
              : sunlightMode
                ? '#0F172A'
                : '#E2E8F0';

    return (
      <g
        key={isGhost ? 'structure-ghost' : st.id}
        transform={`translate(${center.x}, ${center.y}) rotate(${deg})`}
        pointerEvents={isGhost ? 'none' : isSelectInteractive ? 'auto' : 'none'}
        onPointerDown={(e) => {
          if (isGhost || !isSelectInteractive || e.button !== 0) return;
          e.stopPropagation();
          setSelection({ type: 'structure', id: st.id });
          dragHistoryPushedRef.current = false;
          const world = screenToWorld(e.clientX, e.clientY);
          setDraggingStructure({
            id: st.id,
            offsetX: world.x - st.position.x,
            offsetY: world.y - st.position.y,
          });
        }}
        onClick={(e) => {
          if (isGhost || !isSelectInteractive) return;
          e.stopPropagation();
          setSelection({ type: 'structure', id: st.id });
          if (window.innerWidth < 1024) setMobileSheetOpen(true);
        }}
        className={!isGhost && isSelectInteractive ? 'cursor-move' : ''}
      >
        {st.shape === 'round' ? (
          <>
            <ellipse
              cx={0}
              cy={0}
              rx={wPx / 2}
              ry={dPx / 2}
              fill={fill}
              fillOpacity={isGhost ? 0.35 : 0.85}
              stroke={stroke}
              strokeWidth={isSelected ? 2.5 : 1.8}
              strokeDasharray={isGhost || isDemolish ? '5 3' : undefined}
            />
            <line x1={-wPx * 0.32} y1={-dPx * 0.32} x2={wPx * 0.32} y2={dPx * 0.32} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={1.2} pointerEvents="none" />
            <line x1={wPx * 0.32} y1={-dPx * 0.32} x2={-wPx * 0.32} y2={dPx * 0.32} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={1.2} pointerEvents="none" />
          </>
        ) : (
          <>
            <rect
              x={-wPx / 2}
              y={-dPx / 2}
              width={wPx}
              height={dPx}
              fill={fill}
              fillOpacity={
                isGhost
                  ? 0.3
                  : st.type === 'beam'
                    ? 0.14
                    : st.type === 'shaft'
                      ? 0.24
                      : 0.82
              }
              stroke={stroke}
              strokeWidth={isSelected ? 2.5 : st.type === 'beam' ? 1.8 : 2}
              strokeDasharray={
                isGhost || isDemolish || st.type === 'beam' ? '6 4' : undefined
              }
            />
            {st.type === 'shaft' && (
              <g pointerEvents="none">
                <line x1={-wPx / 2} y1={-dPx / 2} x2={wPx / 2} y2={dPx / 2} stroke={stroke} strokeWidth={1.5} />
                <line x1={wPx / 2} y1={-dPx / 2} x2={-wPx / 2} y2={dPx / 2} stroke={stroke} strokeWidth={1.5} />
              </g>
            )}
            {st.type === 'beam' && (
              <line
                x1={-wPx / 2}
                y1={0}
                x2={wPx / 2}
                y2={0}
                stroke={stroke}
                strokeOpacity={0.65}
                strokeWidth={1.2}
                strokeDasharray="3 3"
                pointerEvents="none"
              />
            )}
            {st.type === 'column' && (
              <g pointerEvents="none">
                <line x1={-wPx / 2} y1={-dPx / 2} x2={wPx / 2} y2={dPx / 2} stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={1} />
                <line x1={wPx / 2} y1={-dPx / 2} x2={-wPx / 2} y2={dPx / 2} stroke="#FFFFFF" strokeOpacity={0.45} strokeWidth={1} />
              </g>
            )}
          </>
        )}

        {(wPx > 26 || dPx > 26) && (
          <text
            x={0}
            y={3}
            textAnchor="middle"
            className="font-mono text-[9px] font-bold pointer-events-none"
            fill={st.type === 'beam' ? '#F59E0B' : st.type === 'shaft' ? '#38BDF8' : '#FFFFFF'}
          >
            {st.type === 'beam'
              ? `Dầm +${st.elevationOffset.toFixed(1)}m`
              : st.type === 'shaft'
                ? 'GEN'
                : st.name.slice(0, 6)}
          </text>
        )}
      </g>
    );
  };

  const renderFurniture2D = (item: FurnitureElement, isGhost = false) => {
    const center = worldToScreen(item.position);
    const wPx = item.width * scale;
    const dPx = item.depth * scale;
    const deg = (item.rotation * 180) / Math.PI;
    const isSelected = !isGhost && selection?.type === 'furniture' && selection.id === item.id;
    const isDemolish = item.phase === 'demolish';
    const strokeColor = isGhost
      ? '#8B5CF6'
      : isSelected
        ? '#2563EB'
        : isDemolish
          ? '#F43F5E'
          : sunlightMode
            ? '#334155'
            : '#CBD5E1';
    const fillColor = isGhost ? '#8B5CF6' : isDemolish ? '#F43F5E' : item.color;

    return (
      <g
        key={isGhost ? 'furniture-ghost' : item.id}
        transform={`translate(${center.x}, ${center.y}) rotate(${deg})`}
        pointerEvents={isGhost ? 'none' : isSelectInteractive ? 'auto' : 'none'}
        onPointerDown={(e) => {
          if (isGhost || !isSelectInteractive || e.button !== 0) return;
          e.stopPropagation();
          setSelection({ type: 'furniture', id: item.id });
          dragHistoryPushedRef.current = false;
          const world = screenToWorld(e.clientX, e.clientY);
          setDraggingFurniture({
            id: item.id,
            offsetX: world.x - item.position.x,
            offsetY: world.y - item.position.y,
          });
        }}
        onClick={(e) => {
          if (isGhost || activeTool !== 'select') return;
          e.stopPropagation();
          setSelection({ type: 'furniture', id: item.id });
          if (window.innerWidth < 1024) setMobileSheetOpen(true);
        }}
        className={!isGhost && activeTool === 'select' ? 'cursor-move' : ''}
      >
        <rect
          x={-wPx / 2}
          y={-dPx / 2}
          width={wPx}
          height={dPx}
          rx={Math.min(6, Math.min(wPx, dPx) * 0.12)}
          fill={fillColor}
          fillOpacity={isGhost ? 0.28 : isDemolish ? 0.25 : 0.42}
          stroke={strokeColor}
          strokeWidth={isSelected ? 2.5 : 1.6}
          strokeDasharray={isGhost || isDemolish ? '5 3' : undefined}
        />

        {/* Architectural plan details per preset */}
        {(item.presetId === 'sofa_3' || item.presetId === 'sofa_l') && (
          <rect
            x={-wPx / 2 + 2}
            y={-dPx / 2 + 2}
            width={Math.max(4, wPx - 4)}
            height={Math.max(4, dPx * 0.26)}
            rx={2}
            fill={fillColor}
            fillOpacity={0.75}
            pointerEvents="none"
          />
        )}

        {(item.presetId === 'bed_queen' || item.presetId === 'bed_single') && (
          <>
            <rect
              x={-wPx * 0.4}
              y={-dPx / 2 + 4}
              width={item.presetId === 'bed_queen' ? wPx * 0.36 : wPx * 0.8}
              height={Math.max(5, dPx * 0.16)}
              rx={2}
              fill="#F8FAFC"
              fillOpacity={0.85}
              pointerEvents="none"
            />
            {item.presetId === 'bed_queen' && (
              <rect
                x={wPx * 0.04}
                y={-dPx / 2 + 4}
                width={wPx * 0.36}
                height={Math.max(5, dPx * 0.16)}
                rx={2}
                fill="#F8FAFC"
                fillOpacity={0.85}
                pointerEvents="none"
              />
            )}
            <line
              x1={-wPx / 2 + 2}
              y1={-dPx * 0.1}
              x2={wPx / 2 - 2}
              y2={-dPx * 0.1}
              stroke="#F8FAFC"
              strokeOpacity={0.6}
              strokeWidth={1.2}
              pointerEvents="none"
            />
          </>
        )}

        {item.presetId === 'stair_straight' && (
          <g pointerEvents="none">
            {Array.from({ length: 8 }).map((_, idx) => {
              const ly = -dPx / 2 + (dPx / 9) * (idx + 1);
              return (
                <line
                  key={idx}
                  x1={-wPx / 2}
                  y1={ly}
                  x2={wPx / 2}
                  y2={ly}
                  stroke={strokeColor}
                  strokeOpacity={0.75}
                  strokeWidth={1}
                />
              );
            })}
            <line x1={0} y1={-dPx * 0.35} x2={0} y2={dPx * 0.35} stroke="#38BDF8" strokeWidth={1.6} />
            <path d={`M -5 ${dPx * 0.25} L 0 ${dPx * 0.36} L 5 ${dPx * 0.25}`} fill="none" stroke="#38BDF8" strokeWidth={1.6} />
          </g>
        )}

        {item.presetId === 'kitchen_counter' && (
          <g pointerEvents="none">
            <rect
              x={-wPx * 0.38}
              y={-dPx * 0.3}
              width={wPx * 0.24}
              height={dPx * 0.6}
              rx={2}
              fill="#64748B"
              fillOpacity={0.7}
            />
            <circle cx={wPx * 0.22} cy={-dPx * 0.14} r={Math.max(2, dPx * 0.1)} fill="#1E293B" />
            <circle cx={wPx * 0.34} cy={-dPx * 0.14} r={Math.max(2, dPx * 0.1)} fill="#1E293B" />
            <circle cx={wPx * 0.22} cy={dPx * 0.14} r={Math.max(2, dPx * 0.1)} fill="#1E293B" />
            <circle cx={wPx * 0.34} cy={dPx * 0.14} r={Math.max(2, dPx * 0.1)} fill="#1E293B" />
          </g>
        )}

        {(item.presetId === 'server_rack_42u' || item.presetId === 'server_rack_27u') && (
          <g pointerEvents="none">
            {/* Internal server U-slot lines */}
            <rect
              x={-wPx / 2 + 2}
              y={-dPx / 2 + 2}
              width={Math.max(4, wPx - 4)}
              height={Math.max(4, dPx - 4)}
              fill="none"
              stroke={strokeColor}
              strokeOpacity={0.45}
              strokeWidth={1}
            />
            {/* Front (+Y) and Rear (-Y) door swing clearance arcs matching technical Server Room plans */}
            <path
              d={`M ${-wPx / 2} ${dPx / 2} A ${wPx} ${wPx} 0 0 0 ${wPx / 2} ${dPx / 2 + wPx * 0.72} L ${wPx / 2} ${dPx / 2}`}
              fill={fillColor}
              fillOpacity={0.12}
              stroke={fillColor}
              strokeOpacity={0.78}
              strokeWidth={1.3}
              strokeDasharray="4 2.5"
            />
            <path
              d={`M ${-wPx / 2} ${-dPx / 2} A ${wPx} ${wPx} 0 0 1 ${wPx / 2} ${-dPx / 2 - wPx * 0.72} L ${wPx / 2} ${-dPx / 2}`}
              fill={fillColor}
              fillOpacity={0.1}
              stroke={fillColor}
              strokeOpacity={0.65}
              strokeWidth={1.2}
              strokeDasharray="4 2.5"
            />
          </g>
        )}

        {item.presetId === 'electrical_panel' && (
          <g pointerEvents="none">
            <path
              d={`M 0 ${-dPx * 0.25} L ${-wPx * 0.14} ${dPx * 0.04} L ${wPx * 0.04} ${dPx * 0.04} L ${-wPx * 0.04} ${dPx * 0.26}`}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}

        {item.presetId === 'ac_server' && (
          <g pointerEvents="none">
            <line
              x1={-wPx * 0.3}
              y1={-dPx * 0.35}
              x2={-wPx * 0.3}
              y2={dPx * 0.35}
              stroke="#38BDF8"
              strokeWidth={1.5}
              strokeDasharray="3 2"
            />
          </g>
        )}

        {item.presetId === 'vertical_cable_ladder' && (
          <g pointerEvents="none">
            {[-0.3, 0, 0.3].map((f) => (
              <line
                key={f}
                x1={wPx * f}
                y1={-dPx / 2}
                x2={wPx * f}
                y2={dPx / 2}
                stroke="#F8FAFC"
                strokeWidth={1.2}
                strokeOpacity={0.85}
              />
            ))}
            <rect
              x={-wPx * 0.45}
              y={-dPx * 0.25}
              width={wPx * 0.9}
              height={dPx * 0.5}
              fill="#EF4444"
              fillOpacity={0.45}
            />
          </g>
        )}

        {item.presetId === 'battery_cabinet' && (
          <g pointerEvents="none">
            <line x1={-wPx * 0.25} y1={-dPx * 0.14} x2={wPx * 0.25} y2={-dPx * 0.14} stroke="#FDE047" strokeWidth={1.8} />
            <line x1={-wPx * 0.14} y1={dPx * 0.14} x2={wPx * 0.14} y2={dPx * 0.14} stroke="#FDE047" strokeWidth={2.4} />
          </g>
        )}

        {item.presetId === 'floor_grommet' && (
          <g pointerEvents="none">
            <line x1={-wPx * 0.35} y1={0} x2={wPx * 0.35} y2={0} stroke="#CBD5E1" strokeWidth={2} strokeDasharray="2 2" />
          </g>
        )}

        {item.presetId === 'plc_fire_panel' && (
          <g pointerEvents="none">
            <circle cx={0} cy={0} r={Math.max(2.5, Math.min(wPx, dPx) * 0.2)} fill="#EF4444" stroke="#FFFFFF" strokeWidth={1} />
          </g>
        )}

        {item.presetId === 'custom_model' && (
          <g pointerEvents="none">
            <line
              x1={-wPx / 2 + 3}
              y1={-dPx / 2 + 3}
              x2={wPx / 2 - 3}
              y2={dPx / 2 - 3}
              stroke={strokeColor}
              strokeOpacity={0.35}
              strokeWidth={1}
            />
            <line
              x1={wPx / 2 - 3}
              y1={-dPx / 2 + 3}
              x2={-wPx / 2 + 3}
              y2={dPx / 2 - 3}
              stroke={strokeColor}
              strokeOpacity={0.35}
              strokeWidth={1}
            />
          </g>
        )}

        {/* Direction indicator notch on front (+Y) */}
        <line
          x1={-Math.min(8, wPx * 0.2)}
          y1={dPx / 2}
          x2={Math.min(8, wPx * 0.2)}
          y2={dPx / 2}
          stroke={isSelected ? '#60A5FA' : '#38BDF8'}
          strokeWidth={2.5}
          pointerEvents="none"
        />

        {wPx > 36 && dPx > 22 && (
          <text
            x={0}
            y={3}
            textAnchor="middle"
            className="font-sans text-[9px] font-semibold pointer-events-none"
            fill={sunlightMode ? '#0F172A' : '#F8FAFC'}
          >
            {item.name.slice(0, 14)}
          </text>
        )}
      </g>
    );
  };

  return (
    <div
      className={`@container relative w-full h-full bg-surface-canvas overflow-hidden select-none ${
        dragOverFurniturePreset ? 'ring-2 ring-inset ring-violet-500/80' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Top-Left Status Badge */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="max-w-full px-2.5 py-1 rounded-xl bg-surface-panel/92 backdrop-blur-md border border-surface-border text-[11px] font-semibold text-ink-primary shadow-sm flex items-center gap-1.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-brand-500 shrink-0" />
          <span className="shrink-0">2D • {floor.name.replace(/\s*\(.*?\)/, '')}</span>
          <span className="text-ink-muted font-normal shrink-0">•</span>
          <span className="text-ink-secondary font-normal truncate">
            {activeTool === 'wall'
              ? drawStart
                ? 'Chạm điểm tiếp theo để nối tường (Esc để dừng)'
                : 'Chạm điểm bắt đầu để vẽ tường'
              : activeTool === 'room'
                ? roomStart
                  ? 'Chạm góc đối diện để tạo phòng 4 tường'
                  : 'Chạm góc thứ nhất để vẽ phòng chữ nhật'
                : activeTool === 'measure'
                  ? 'Chạm 2 điểm bất kỳ để đo khoảng cách thực'
                  : activeTool === 'pan'
                    ? 'Kéo mặt bằng để di chuyển góc nhìn'
                    : activeTool === 'door'
                      ? 'Chạm vào tường để đặt Cửa đi'
                      : activeTool === 'window'
                        ? 'Chạm vào tường để đặt Cửa sổ'
                        : activeTool === 'pin'
                          ? 'Chạm vị trí bất kỳ để gắn Ghim hiện trường'
                          : activeTool === 'furniture'
                            ? 'Chạm sàn để đặt Nội thất • Nhấn Space để xoay 90°'
                            : activeTool === 'structure'
                              ? 'Chạm mặt bằng để đặt Cột / Dầm / Hộp kỹ thuật • Space xoay 90°'
                              : activeTool === 'ceiling'
                                ? 'Chạm vào phòng để gắn trần, hoặc bấm tạo Trần/Mái tổng tầng'
                                : activeTool === 'raised_floor'
                                  ? raisedFloorDrawMode === 'rect'
                                    ? rfRectStart
                                      ? 'Chạm góc đối diện để dựng vùng Sàn nâng'
                                      : 'Chạm góc 1 → góc 2 để vẽ Sàn nâng chữ nhật'
                                    : raisedFloorDrawMode === 'polygon'
                                      ? rfPolyPoints.length >= 3
                                        ? 'Chạm về điểm đầu hoặc Enter để khép vùng Sàn nâng đa giác'
                                        : 'Chạm từng góc để vẽ Sàn nâng đa giác (chừa khu cửa / tủ điện)'
                                      : 'Chạm trực tiếp vào phòng kín để phủ Sàn nâng cả phòng'
                                  : activeTool === 'cable_tray'
                                  ? trayPoints.length > 0
                                    ? 'Chạm tiếp các góc máng cáp • Enter hoặc bấm "Xong tuyến" để kết thúc'
                                    : 'Chạm điểm bắt đầu để đi tuyến Máng lưới ELV / Máng điện 3D'
                                  : 'Chạm đối tượng để chỉnh • Kéo nội thất/kết cấu/đầu tường'}
          </span>
        </div>

        {/* Inline Quick Picker for Door Variants */}
        {activeTool === 'door' && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg p-0.5 shadow-sm max-w-full overflow-x-auto no-scrollbar">
            {DOOR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setActiveDoorVariant(preset.id)}
                title={`${preset.name} (${preset.defaultWidth}m × ${preset.defaultHeight}m) — ${preset.description}`}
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

        {/* Inline Quick Picker for Window Variants */}
        {activeTool === 'window' && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg p-0.5 shadow-sm max-w-full overflow-x-auto no-scrollbar">
            {WINDOW_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setActiveWindowVariant(preset.id)}
                title={`${preset.name} (${preset.defaultWidth}m × ${preset.defaultHeight}m) — ${preset.description}`}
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

        {/* Inline Quick Wall Height Picker for Multi-Height Rooms / Warehouses */}
        {(activeTool === 'wall' || activeTool === 'room') && (
          <div className="pointer-events-auto flex items-center gap-1 bg-surface-panel/95 backdrop-blur-sm border border-surface-border rounded-lg px-1.5 py-0.5 shadow-sm max-w-full overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-semibold text-ink-muted shrink-0">Cao tường:</span>
            <button
              type="button"
              onClick={() => setDefaultDrawWallHeight(null)}
              title={`Mặc định theo tầng (${floor.defaultCeilingHeight.toFixed(1)}m)`}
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
                title={`Vẽ tường / phòng kín cao ${h.toFixed(1)}m`}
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

        {/* Inline Exact Dimensions Builder (e.g. 50m x 30m Warehouse) when Room Tool is active */}
        {activeTool === 'room' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const wM = parseFloat(quickRoomW);
              const dM = parseFloat(quickRoomD);
              if (!Number.isFinite(wM) || !Number.isFinite(dM) || wM < 0.5 || dM < 0.5 || wM > 300 || dM > 300) {
                showToast('Kích thước hợp lệ từ 0.5m đến 300m.');
                return;
              }
              const ok = addRectangularRoom(
                { x: roundToMm(-wM / 2), y: roundToMm(-dM / 2) },
                { x: roundToMm(wM / 2), y: roundToMm(dM / 2) }
              );
              if (ok) {
                fitCameraNow();
                showToast(`Đã tạo mặt bằng ${wM}m × ${dM}m (${(wM * dM).toLocaleString('vi-VN')} m²).`);
              }
            }}
            className="pointer-events-auto flex items-center gap-1.5 bg-surface-panel/95 backdrop-blur-sm border border-brand-500/40 rounded-lg px-2 py-1 shadow-sm"
          >
            <span className="text-[10px] font-semibold text-ink-muted whitespace-nowrap">Tạo nhanh:</span>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="300"
              value={quickRoomW}
              onChange={(e) => setQuickRoomW(e.target.value)}
              aria-label="Chiều dài (m)"
              title="Chiều dài (mét)"
              className="w-14 h-6 px-1.5 rounded bg-surface-elevated border border-surface-border text-[11px] font-mono text-ink-primary text-right"
            />
            <span className="text-[10px] text-ink-muted">×</span>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="300"
              value={quickRoomD}
              onChange={(e) => setQuickRoomD(e.target.value)}
              aria-label="Chiều rộng (m)"
              title="Chiều rộng (mét)"
              className="w-14 h-6 px-1.5 rounded bg-surface-elevated border border-surface-border text-[11px] font-mono text-ink-primary text-right"
            />
            <span className="text-[10px] text-ink-muted">m</span>
            <button
              type="submit"
              className="h-6 px-2 rounded bg-brand-600 hover:bg-brand-500 text-white text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
            >
              Tạo khung
            </button>
          </form>
        )}

        {/* Inline Quick Picker & 1-Click Ceiling Creator */}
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

        {/* Inline Quick Picker for Structural Elements (Column / Beam / Shaft) */}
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
                title="Đổi tiết diện cột Vuông / Tròn"
              >
                {activeStructureShape === 'round' ? '◯ Tròn' : '▢ Vuông'}
              </button>
            )}
          </div>
        )}

        {activeTool === 'raised_floor' && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-xl bg-surface-panel/96 backdrop-blur-md border border-sky-500/45 shadow-md">
            <div className="flex items-center gap-0.5 bg-surface-elevated p-0.5 rounded-lg border border-surface-border">
              {(
                [
                  { id: 'rect', label: 'Chữ nhật' },
                  { id: 'polygon', label: 'Đa giác (Khuyết góc)' },
                  { id: 'room', label: 'Phủ cả phòng' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRaisedFloorDrawMode(m.id)}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    raisedFloorDrawMode === m.id
                      ? 'bg-sky-600 text-white'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 border-l border-surface-border pl-1.5">
              <span className="text-[10px] text-ink-muted font-semibold">Cos:</span>
              {[0.15, 0.2, 0.3, 0.45].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setActiveRaisedFloorHeight(h)}
                  className={`h-6 px-1.5 rounded-md text-[10px] font-mono font-semibold cursor-pointer ${
                    Math.abs(activeRaisedFloorHeight - h) < 0.01
                      ? 'bg-brand-600 text-white'
                      : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  +{Math.round(h * 1000)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 border-l border-surface-border pl-1.5">
              {[0.6, 0.5].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setActiveRaisedFloorTileSize(sz)}
                  className={`h-6 px-1.5 rounded-md text-[10px] font-mono font-semibold cursor-pointer ${
                    Math.abs(activeRaisedFloorTileSize - sz) < 0.01
                      ? 'bg-emerald-600 text-white'
                      : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {Math.round(sz * 1000)}×{Math.round(sz * 1000)}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-1 border-l border-surface-border pl-1.5 text-[10.5px] font-semibold text-sky-400 cursor-pointer">
              <input
                type="checkbox"
                checked={activeRaisedFloorTranslucent}
                onChange={(e) => setActiveRaisedFloorTranslucent(e.target.checked)}
                className="w-3.5 h-3.5 accent-sky-500 rounded"
              />
              <span>Xuyên thấu 3D</span>
            </label>

            {raisedFloorDrawMode === 'polygon' && rfPolyPoints.length >= 3 && (
              <button
                type="button"
                onClick={() => {
                  addRaisedFloorPolygon(rfPolyPoints);
                  setRfPolyPoints([]);
                }}
                className="h-6 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3 h-3" /> Khép vùng ({polygonArea(rfPolyPoints).toFixed(2)} m²)
              </button>
            )}
            {(rfRectStart || rfPolyPoints.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setRfRectStart(null);
                  setRfPolyPoints([]);
                }}
                className="h-6 px-1.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-[10px] font-semibold cursor-pointer"
              >
                Hủy
              </button>
            )}
          </div>
        )}

        {activeTool === 'cable_tray' && (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-xl bg-surface-panel/95 backdrop-blur-md border border-emerald-500/45 shadow-md">
            <CableTrayPresetPicker
              presets={cableTrayPresets}
              activeType={activeCableTrayType}
              onSelect={(type) => setActiveCableTrayType(type, true)}
            />
            <CableTrayTypeManager />
            {trayPoints.length >= 2 && (
              <button
                type="button"
                onClick={() => {
                  addCableTray(trayPoints);
                  setTrayPoints([]);
                }}
                className="h-6 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer ml-1"
              >
                <Check className="w-3 h-3" /> Xong tuyến ({cableTrayLengthMeters({ points: trayPoints }).toFixed(2)}m)
              </button>
            )}
            {trayPoints.length > 0 && (
              <button
                type="button"
                onClick={() => setTrayPoints([])}
                className="h-6 px-1.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-[10px] font-semibold cursor-pointer"
              >
                Hủy
              </button>
            )}
          </div>
        )}

        {selection?.type === 'cable_tray' && activeTool === 'select' && (
          <button
            type="button"
            onClick={() =>
              setPlacingTrayDropForId((prev) => (prev === selection.id ? null : selection.id))
            }
            className={`pointer-events-auto px-2.5 py-1 rounded-lg text-[11px] font-semibold shadow-sm flex items-center gap-1 cursor-pointer ${
              placingTrayDropForId
                ? 'bg-amber-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            {placingTrayDropForId
              ? 'Chạm vị trí tủ để đặt đầu rẽ xuống...'
              : '+ Thêm điểm rẽ xuống tủ (Drop)'}
          </button>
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

        {activeTool === 'wall' && drawStart && (
          <button
            type="button"
            onClick={() => setDrawStart(null)}
            className="pointer-events-auto px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold shadow-sm flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Xong nét vẽ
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
      </div>

      {/* Interactive SVG Drafting Canvas */}
      <svg
        ref={svgRef}
        className={`w-full h-full touch-none ${
          underlayCalibrating
            ? 'cursor-crosshair'
            : isPanning
              ? 'cursor-grabbing'
              : activeTool === 'pan'
                ? 'cursor-grab'
                : activeTool === 'wall' ||
                    activeTool === 'room' ||
                    activeTool === 'measure' ||
                    activeTool === 'pin' ||
                    activeTool === 'furniture' ||
                    activeTool === 'structure' ||
                    activeTool === 'cable_tray' ||
                    Boolean(placingTrayDropForId)
                  ? 'cursor-crosshair'
                  : activeTool === 'door' || activeTool === 'window'
                    ? openingPreview?.canFit
                      ? 'cursor-pointer'
                      : 'cursor-crosshair'
                    : 'cursor-default'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Background click capture */}
        <rect
          data-canvas-bg="true"
          x={0}
          y={0}
          width={viewSize.width}
          height={viewSize.height}
          fill="transparent"
        />

        {/* Blueprint Floorplan Image Underlay (behind grid & walls for easy tracing) */}
        {floor.underlay && floor.underlay.visible && underlayImageUrl && (() => {
          const ul = floor.underlay;
          const center = worldToScreen({ x: ul.offsetX, y: ul.offsetY });
          const wPx = ul.widthMeters * scale;
          const hPx = ul.heightMeters * scale;
          const deg = (ul.rotation * 180) / Math.PI;
          const canDragUnderlay = !ul.locked && isSelectInteractive && !underlayCalibrating;
          return (
            <g
              transform={`translate(${center.x}, ${center.y}) rotate(${deg})`}
              pointerEvents={canDragUnderlay ? 'auto' : 'none'}
              className={canDragUnderlay ? 'cursor-move' : ''}
              onPointerDown={(e) => {
                if (!canDragUnderlay || e.button !== 0) return;
                e.stopPropagation();
                dragHistoryPushedRef.current = false;
                const world = screenToWorld(e.clientX, e.clientY);
                setDraggingUnderlay({
                  offsetX: world.x - ul.offsetX,
                  offsetY: world.y - ul.offsetY,
                });
              }}
            >
              <image
                href={underlayImageUrl}
                x={-wPx / 2}
                y={-hPx / 2}
                width={wPx}
                height={hPx}
                opacity={ul.opacity}
                preserveAspectRatio="none"
              />
              {!ul.locked && (
                <rect
                  x={-wPx / 2}
                  y={-hPx / 2}
                  width={wPx}
                  height={hPx}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
              )}
            </g>
          );
        })()}

        {/* Metric Grid */}
        <g pointerEvents="none">
          {gridLines.verticals.map((v, i) => {
            const sx = worldToScreen({ x: v.x, y: 0 }).x;
            return (
              <line
                key={`vx-${i}`}
                x1={sx}
                y1={0}
                x2={sx}
                y2={viewSize.height}
                stroke={v.major ? 'var(--kubo-grid-major)' : 'var(--kubo-grid-minor)'}
                strokeWidth={v.major ? 1 : 0.75}
              />
            );
          })}
          {gridLines.horizontals.map((h, i) => {
            const sy = worldToScreen({ x: 0, y: h.y }).y;
            return (
              <line
                key={`hy-${i}`}
                x1={0}
                y1={sy}
                x2={viewSize.width}
                y2={sy}
                stroke={h.major ? 'var(--kubo-grid-major)' : 'var(--kubo-grid-minor)'}
                strokeWidth={h.major ? 1 : 0.75}
              />
            );
          })}
        </g>

        {/* Architectural Underlay (Ghost Walls of Below Floor for Multi-Floor Alignment) */}
        {belowFloor && (
          <g pointerEvents="none" opacity={0.3}>
            {belowFloor.walls.map((w) => {
              const s1 = worldToScreen(w.start);
              const s2 = worldToScreen(w.end);
              return (
                <line
                  key={`below-${w.id}`}
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke="#94A3B8"
                  strokeWidth={Math.max(4, w.thickness * scale)}
                  strokeDasharray="6 4"
                />
              );
            })}
          </g>
        )}

        {/* Detected Rooms Fill + Area Labels */}
        <g>
          {floor.rooms.map((room) => {
            const pts = room.polygon
              .map((p) => {
                const s = worldToScreen(p);
                return `${s.x},${s.y}`;
              })
              .join(' ');
            const centroid = worldToScreen(polygonCentroid(room.polygon));
            const area = polygonArea(room.polygon);
            const isSelected = selection?.type === 'room' && selection.id === room.id;
            const fillHex = materialColorMap.get(room.floorMaterialId) ?? '#94A3B8';

            return (
              <g
                key={room.id}
                onClick={(e) => {
                  if (activeTool === 'ceiling') {
                    e.stopPropagation();
                    applyCeilingToRoom(room.id);
                    return;
                  }
                  if (activeTool === 'raised_floor' && raisedFloorDrawMode === 'room') {
                    e.stopPropagation();
                    addRaisedFloorFromRoom(room.id);
                    return;
                  }
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  setSelection({ type: 'room', id: room.id });
                  if (window.innerWidth < 1024) setMobileSheetOpen(true);
                }}
                className={
                  activeTool === 'select' ||
                  activeTool === 'ceiling' ||
                  (activeTool === 'raised_floor' && raisedFloorDrawMode === 'room')
                    ? 'cursor-pointer'
                    : ''
                }
              >
                <polygon
                  points={pts}
                  fill={fillHex}
                  fillOpacity={isSelected ? 0.38 : sunlightMode ? 0.24 : 0.16}
                  stroke={isSelected ? '#2563EB' : 'none'}
                  strokeWidth={2}
                />
                {/* Modular 600x600mm Raised Technical Floor Grid inside room polygon */}
                {(room.raisedFloorHeight ?? 0) > 0.01 && (() => {
                  const tilePitch = Math.max(0.3, room.raisedFloorTileSize ?? 0.6);
                  const clipId = `rf-clip-${room.id}`;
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
                  const lines: React.ReactNode[] = [];
                  for (let gx = Math.ceil(minX / tilePitch) * tilePitch; gx < maxX; gx += tilePitch) {
                    const a = worldToScreen({ x: gx, y: minY });
                    const b = worldToScreen({ x: gx, y: maxY });
                    lines.push(
                      <line key={`rfv-${gx.toFixed(2)}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#38BDF8" strokeOpacity={sunlightMode ? 0.45 : 0.28} strokeWidth={1} />
                    );
                  }
                  for (let gy = Math.ceil(minY / tilePitch) * tilePitch; gy < maxY; gy += tilePitch) {
                    const a = worldToScreen({ x: minX, y: gy });
                    const b = worldToScreen({ x: maxX, y: gy });
                    lines.push(
                      <line key={`rfh-${gy.toFixed(2)}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#38BDF8" strokeOpacity={sunlightMode ? 0.45 : 0.28} strokeWidth={1} />
                    );
                  }
                  return (
                    <g pointerEvents="none">
                      <defs>
                        <clipPath id={clipId}>
                          <polygon points={pts} />
                        </clipPath>
                      </defs>
                      <g clipPath={`url(#${clipId})`}>{lines}</g>
                    </g>
                  );
                })()}
                <text
                  x={centroid.x}
                  y={centroid.y - 6}
                  textAnchor="middle"
                  className="font-sans text-[12px] font-semibold pointer-events-none"
                  fill={sunlightMode ? '#0F172A' : '#E2E8F0'}
                >
                  {room.name}
                </text>
                <text
                  x={centroid.x}
                  y={centroid.y + 11}
                  textAnchor="middle"
                  className="font-mono text-[11px] font-semibold pointer-events-none"
                  fill={sunlightMode ? '#1D4ED8' : '#60A5FA'}
                >
                  {area.toFixed(2)} m²
                  {(room.raisedFloorHeight ?? 0) > 0.01
                    ? ` • Sàn +${Math.round((room.raisedFloorHeight ?? 0) * 1000)}`
                    : ''}
                </text>
                {room.ceilingType && room.ceilingType !== 'none' && (
                  <text
                    x={centroid.x}
                    y={centroid.y + 24}
                    textAnchor="middle"
                    className="font-sans text-[9.5px] font-medium pointer-events-none"
                    fill={sunlightMode ? '#475569' : '#94A3B8'}
                  >
                    Trần {(room.ceilingHeight ?? floor.defaultCeilingHeight).toFixed(1)}m • {getCeilingPreset(room.ceilingType).shortName}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* User-Drawn Modular Raised Technical Floor Zones (Sàn nâng kỹ thuật 600×600) */}
        <g>
          {visibleRaisedFloors.map((rf) => {
            if (rf.polygon.length < 3) return null;
            const pts = rf.polygon
              .map((p) => {
                const s = worldToScreen(p);
                return `${s.x},${s.y}`;
              })
              .join(' ');
            const isSelected = selection?.type === 'raised_floor' && selection.id === rf.id;
            const isDemolish = rf.phase === 'demolish';
            const tilePitch = Math.max(0.3, rf.tileSize || 0.6);
            const clipId = `drawn-rf-clip-${rf.id}`;
            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (const p of rf.polygon) {
              if (p.x < minX) minX = p.x;
              if (p.x > maxX) maxX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.y > maxY) maxY = p.y;
            }
            const gridNodes: React.ReactNode[] = [];
            for (let gx = Math.ceil(minX / tilePitch) * tilePitch; gx < maxX; gx += tilePitch) {
              const a = worldToScreen({ x: gx, y: minY });
              const b = worldToScreen({ x: gx, y: maxY });
              gridNodes.push(
                <line
                  key={`drfv-${gx.toFixed(2)}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isSelected ? '#2563EB' : isDemolish ? '#F43F5E' : '#38BDF8'}
                  strokeOpacity={sunlightMode ? 0.58 : 0.4}
                  strokeWidth={1.1}
                />
              );
            }
            for (let gy = Math.ceil(minY / tilePitch) * tilePitch; gy < maxY; gy += tilePitch) {
              const a = worldToScreen({ x: minX, y: gy });
              const b = worldToScreen({ x: maxX, y: gy });
              gridNodes.push(
                <line
                  key={`drfh-${gy.toFixed(2)}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isSelected ? '#2563EB' : isDemolish ? '#F43F5E' : '#38BDF8'}
                  strokeOpacity={sunlightMode ? 0.58 : 0.4}
                  strokeWidth={1.1}
                />
              );
            }
            const area = polygonArea(rf.polygon);
            const tiles = Math.ceil((area / (tilePitch * tilePitch)) * 1.05);
            const cent = worldToScreen(polygonCentroid(rf.polygon));
            return (
              <g
                key={rf.id}
                onClick={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  setSelection({ type: 'raised_floor', id: rf.id });
                  if (window.innerWidth < 1024) setMobileSheetOpen(true);
                }}
                className={activeTool === 'select' ? 'cursor-pointer' : ''}
              >
                <defs>
                  <clipPath id={clipId}>
                    <polygon points={pts} />
                  </clipPath>
                </defs>
                <polygon
                  points={pts}
                  fill={isDemolish ? '#F43F5E' : '#38BDF8'}
                  fillOpacity={isSelected ? 0.34 : sunlightMode ? 0.22 : 0.16}
                  stroke={isSelected ? '#2563EB' : isDemolish ? '#F43F5E' : '#0284C7'}
                  strokeWidth={isSelected ? 2.6 : 1.8}
                  strokeDasharray={isDemolish ? '6 4' : undefined}
                />
                <g clipPath={`url(#${clipId})`} pointerEvents="none">
                  {gridNodes}
                </g>
                <g transform={`translate(${cent.x}, ${cent.y + 24})`} pointerEvents="none">
                  <rect
                    x={-68}
                    y={-9}
                    width={136}
                    height={18}
                    rx={6}
                    fill={isSelected ? '#1D4ED8' : '#0369A1'}
                    fillOpacity={0.86}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    className="font-mono text-[9.5px] font-bold"
                  >
                    Sàn +{Math.round(rf.height * 1000)} • {area.toFixed(1)}m² ({tiles} tấm)
                  </text>
                </g>
              </g>
            );
          })}
        </g>

        {/* Architectural Walls */}
        <g>
          {visibleWalls.map((wall) => {
            const s1 = worldToScreen(wall.start);
            const s2 = worldToScreen(wall.end);
            const len = wallLength(wall);
            const isSelected = selection?.type === 'wall' && selection.id === wall.id;
            const strokePx = Math.max(6, wall.thickness * scale);

            const wallStroke = isSelected
              ? '#2563EB'
              : wall.phase === 'new'
                ? '#10B981'
                : wall.phase === 'demolish'
                  ? '#F43F5E'
                  : sunlightMode
                    ? '#1E293B'
                    : '#CBD5E1';

            const midX = (s1.x + s2.x) / 2;
            const midY = (s1.y + s2.y) / 2;
            const angle = wallAngle(wall);
            const nx = -Math.sin(angle) * (strokePx / 2 + 14);
            const ny = Math.cos(angle) * (strokePx / 2 + 14);

            return (
              <g key={wall.id}>
                {/* Thick architectural wall segment */}
                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke={wallStroke}
                  strokeWidth={strokePx}
                  strokeLinecap="square"
                  strokeDasharray={wall.phase === 'demolish' ? '6 4' : undefined}
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelection({ type: 'wall', id: wall.id });
                    if (window.innerWidth < 1024) setMobileSheetOpen(true);
                  }}
                  className={activeTool === 'select' ? 'cursor-pointer' : ''}
                />
                {/* Centerline subtle accent */}
                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke={sunlightMode ? '#FFFFFF' : '#0F172A'}
                  strokeOpacity={0.35}
                  strokeWidth={1}
                  pointerEvents="none"
                />
                {/* Dimension Pill */}
                {len > 0.4 && (
                  <g transform={`translate(${midX + nx}, ${midY + ny})`} pointerEvents="none">
                    <rect
                      x={-28}
                      y={-10}
                      width={56}
                      height={20}
                      rx={5}
                      fill={sunlightMode ? '#F8FAFC' : '#1E293B'}
                      stroke={isSelected ? '#2563EB' : 'var(--kubo-border)'}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={4}
                      textAnchor="middle"
                      className="font-mono text-[10px] font-semibold"
                      fill={sunlightMode ? '#0F172A' : '#F8FAFC'}
                    >
                      {formatDimension(len, project.displayUnit)}
                    </text>
                  </g>
                )}

                {/* Draggable Endpoint Handles when Wall is Selected */}
                {isSelected && activeTool === 'select' && (
                  <>
                    <circle
                      cx={s1.x}
                      cy={s1.y}
                      r={7}
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragHistoryPushedRef.current = false;
                        setDraggingHandle({ wallId: wall.id, endpoint: 'start' });
                      }}
                    />
                    <circle
                      cx={s2.x}
                      cy={s2.y}
                      r={7}
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragHistoryPushedRef.current = false;
                        setDraggingHandle({ wallId: wall.id, endpoint: 'end' });
                      }}
                    />
                  </>
                )}
              </g>
            );
          })}
        </g>

        {/* Doors & Windows */}
        <g>{visibleOpenings.map(renderOpeningSymbol)}</g>

        {/* Structural Elements (Columns, Beams, Technical Shafts) */}
        <g>{visibleStructures.map((st) => renderStructure2D(st, false))}</g>

        {/* Live Structure Placement Ghost Preview */}
        {activeTool === 'structure' && cursorWorld && (() => {
          const ghostSt: StructureElement = {
            id: 'ghost-str',
            type: activeStructureType,
            shape: activeStructureType === 'column' ? activeStructureShape : 'rect',
            name: activeStructureType === 'column' ? 'Cột' : activeStructureType === 'beam' ? 'Dầm' : 'GEN',
            position: cursorWorld,
            width: activeStructureType === 'beam' ? 3.0 : activeStructureType === 'shaft' ? 0.65 : 0.3,
            depth: activeStructureType === 'beam' ? 0.22 : activeStructureType === 'shaft' ? 0.45 : 0.3,
            height: activeStructureType === 'beam' ? 0.4 : floor.defaultCeilingHeight,
            elevationOffset: activeStructureType === 'beam' ? Math.max(0.5, floor.defaultCeilingHeight - 0.4) : 0,
            rotation: structurePlaceRotation,
            phase: 'existing',
          };
          return renderStructure2D(ghostSt, true);
        })()}

        {/* Furniture Elements (2D Plan Symbols, Draggable in Select Mode) */}
        <g>{visibleFurniture.map((item) => renderFurniture2D(item, false))}</g>

        {/* Live Furniture / Custom 3D Model Placement & Drag-Over Ghost Preview */}
        {(activeTool === 'furniture' || dragOverFurniturePreset || dragOverCustomModelId) && cursorWorld && (() => {
          const targetCustomId =
            dragOverCustomModelId ??
            (activeFurniturePresetId === 'custom_model' ? activeCustomModelId : null);
          const customAsset = targetCustomId
            ? (project.customModels ?? []).find((m) => m.id === targetCustomId)
            : undefined;

          if (customAsset) {
            const ghostItem: FurnitureElement = {
              id: 'ghost-custom',
              presetId: 'custom_model',
              customModelId: customAsset.id,
              name: customAsset.name,
              category: customAsset.category,
              position: cursorWorld,
              width: customAsset.width,
              depth: customAsset.depth,
              height: customAsset.height,
              rotation: furniturePlaceRotation,
              color: customAsset.defaultColor,
              unitPrice: customAsset.defaultPrice,
              phase: 'new',
            };
            return renderFurniture2D(ghostItem, true);
          }

          const preset = getFurniturePreset(
            dragOverFurniturePreset && dragOverFurniturePreset !== 'custom_model'
              ? dragOverFurniturePreset
              : activeFurniturePresetId
          );
          const ghostItem: FurnitureElement = {
            id: 'ghost',
            presetId: preset.presetId,
            name: preset.shortName,
            category: preset.category,
            position: cursorWorld,
            width: preset.width,
            depth: preset.depth,
            height: preset.height,
            rotation: furniturePlaceRotation,
            color: preset.defaultColor,
            unitPrice: preset.defaultPrice,
            phase: 'new',
          };
          return renderFurniture2D(ghostItem, true);
        })()}

        {/* Hover Preview for Opening Placement */}
        {(activeTool === 'door' || activeTool === 'window') && openingPreview && (
          <g pointerEvents="none">
            {(() => {
              const p = worldToScreen(openingPreview.clampedPoint);
              const deg = (wallAngle(openingPreview.wall) * 180) / Math.PI;
              const wPx = openingPreview.defaultWidth * scale;
              const tPx = Math.max(10, openingPreview.wall.thickness * scale + 6);
              const stroke = !openingPreview.canFit
                ? '#F43F5E'
                : activeTool === 'door'
                  ? '#F59E0B'
                  : '#0EA5E9';
              const fill = !openingPreview.canFit
                ? 'rgba(244,63,94,0.28)'
                : activeTool === 'door'
                  ? 'rgba(245,158,11,0.32)'
                  : 'rgba(14,165,233,0.32)';
              return (
                <g transform={`translate(${p.x}, ${p.y}) rotate(${deg})`}>
                  <rect
                    x={-wPx / 2}
                    y={-tPx / 2}
                    width={wPx}
                    height={tPx}
                    rx={3}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                  <circle cx={0} cy={0} r={4} fill={stroke} />
                </g>
              );
            })()}
          </g>
        )}

        {/* Indoor 3D MEP / ELV Cable Trays (scaled real width + drop-down terminal nodes) */}
        <g>
          {visibleCableTrays.map((tray) => {
            if (tray.points.length < 2) return null;
            const isSelected = selection?.type === 'cable_tray' && selection.id === tray.id;
            const screenPts = tray.points.map(worldToScreen);
            const polyStr = screenPts.map((p) => `${p.x},${p.y}`).join(' ');
            const bandPx = Math.max(8, tray.width * scale);
            const trayColor = isSelected ? '#2563EB' : tray.color;
            const isMesh =
              tray.isMesh ?? getCableTrayPreset(tray.type, cableTrayPresets).isMesh;
            const straightJoints = getCableTrayStraightJoints(tray);
            const firstSegMid = {
              x: (screenPts[0].x + screenPts[1].x) / 2,
              y: (screenPts[0].y + screenPts[1].y) / 2,
            };
            const firstSegDeg =
              (Math.atan2(screenPts[1].y - screenPts[0].y, screenPts[1].x - screenPts[0].x) * 180) /
              Math.PI;
            const readableDeg =
              firstSegDeg > 90 || firstSegDeg < -90 ? firstSegDeg + 180 : firstSegDeg;

            return (
              <g
                key={tray.id}
                pointerEvents={isSelectInteractive ? 'auto' : 'none'}
                className={isSelectInteractive ? 'cursor-pointer' : ''}
                onClick={(e) => {
                  if (!isSelectInteractive) return;
                  e.stopPropagation();
                  setSelection({ type: 'cable_tray', id: tray.id });
                  if (window.innerWidth < 1024) setMobileSheetOpen(true);
                }}
              >
                {/* Wide translucent tray band */}
                <polyline
                  points={polyStr}
                  fill="none"
                  stroke={trayColor}
                  strokeWidth={bandPx}
                  strokeOpacity={isSelected ? 0.55 : 0.34}
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                />
                {/* Crisp inner dashed centerline */}
                <polyline
                  points={polyStr}
                  fill="none"
                  stroke={trayColor}
                  strokeWidth={isSelected ? 2.6 : 1.8}
                  strokeDasharray={isMesh ? '5 3' : undefined}
                  strokeLinejoin="miter"
                />
                {straightJoints.map((joint, index) => {
                  const p = worldToScreen({ x: joint.point.x, y: joint.point.y });
                  const tangentPoint = worldToScreen({
                    x: joint.point.x + joint.tangent.x,
                    y: joint.point.y + joint.tangent.y,
                  });
                  const angle =
                    (Math.atan2(tangentPoint.y - p.y, tangentPoint.x - p.x) * 180) / Math.PI;
                  return (
                    <g
                      key={`${tray.id}-straight-joint-${index}`}
                      transform={`translate(${p.x}, ${p.y}) rotate(${angle})`}
                      pointerEvents="none"
                    >
                      <title>Nối thẳng máng (đoạn {CABLE_TRAY_SECTION_LENGTH_METERS} m)</title>
                      <line
                        x1={0}
                        y1={-bandPx / 2}
                        x2={0}
                        y2={bandPx / 2}
                        stroke="#F8FAFC"
                        strokeWidth={Math.max(2, Math.min(5, bandPx * 0.25))}
                      />
                    </g>
                  );
                })}
                {/* Vertical drop-down terminal squares (matching green/red boxes on Drawing 1!) */}
                {(tray.drops ?? []).map((drop) => {
                  const dp = worldToScreen(drop.position);
                  const sz = Math.max(9, Math.min(18, bandPx * 0.9));
                  return (
                    <rect
                      key={drop.id}
                      x={dp.x - sz / 2}
                      y={dp.y - sz / 2}
                      width={sz}
                      height={sz}
                      rx={2}
                      fill={trayColor}
                      stroke="#FFFFFF"
                      strokeWidth={1.6}
                    />
                  );
                })}
                {/* Tray label along longest segment only if visually long enough to avoid overlap */}
                {Math.hypot(screenPts[1].x - screenPts[0].x, screenPts[1].y - screenPts[0].y) > 105 && (
                  <g
                    transform={`translate(${firstSegMid.x}, ${firstSegMid.y}) rotate(${readableDeg})`}
                    pointerEvents="none"
                  >
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      className="font-mono text-[9px] font-bold"
                      fill={sunlightMode ? '#0F172A' : '#FFFFFF'}
                    >
                      {tray.name.slice(0, 22)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* Live Cable Tray Polyline Preview */}
        {activeTool === 'cable_tray' && trayPoints.length > 0 && cursorWorld && (() => {
          const preset = getCableTrayPreset(activeCableTrayType, cableTrayPresets);
          const allPts = [...trayPoints, cursorWorld];
          const screenPts = allPts.map(worldToScreen);
          const polyStr = screenPts.map((p) => `${p.x},${p.y}`).join(' ');
          const bandPx = Math.max(8, preset.width * scale);
          const totalLen = cableTrayLengthMeters({ points: allPts });
          const lastScreen = screenPts[screenPts.length - 1];
          return (
            <g pointerEvents="none">
              <polyline
                points={polyStr}
                fill="none"
                stroke={preset.defaultColor}
                strokeWidth={bandPx}
                strokeOpacity={0.35}
                strokeLinecap="square"
              />
              <polyline
                points={polyStr}
                fill="none"
                stroke={preset.defaultColor}
                strokeWidth={2.2}
                strokeDasharray="6 4"
              />
              <g transform={`translate(${lastScreen.x}, ${lastScreen.y - 20})`}>
                <rect x={-44} y={-11} width={88} height={22} rx={6} fill={preset.defaultColor} />
                <text x={0} y={4} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[10px] font-bold">
                  {totalLen.toFixed(2)} m
                </text>
              </g>
            </g>
          );
        })()}

        {/* TCVN 9250:2012 Clearance & Turning Circle Overlay (BV-05) */}
        {showTcvn9250Overlay && tcvnReports.length > 0 && (() => {
          const rackMap = new Map(visibleFurniture.map((f) => [f.id, f]));
          // Pick representative racks to label cleanly (min front, min rear, any failing, plus first rack)
          const minFrontId = tcvnReports.reduce((a, b) => (b.frontClearanceM < a.frontClearanceM ? b : a)).rackId;
          const minRearId = tcvnReports.reduce((a, b) => (b.rearClearanceM < a.rearClearanceM ? b : a)).rackId;
          const midReport = tcvnReports[Math.floor(tcvnReports.length / 2)];
          const midRack = midReport ? rackMap.get(midReport.rackId) : null;

          return (
            <g pointerEvents="none">
              {tcvnReports.map((rep, idx) => {
                const rack = rackMap.get(rep.rackId);
                if (!rack) return null;
                const { x: fx, y: fy } = rep.frontDir;
                const halfD = rack.depth / 2;
                const fStart = worldToScreen({ x: rack.position.x + fx * halfD, y: rack.position.y + fy * halfD });
                const fEnd = worldToScreen({
                  x: rack.position.x + fx * (halfD + rep.frontClearanceM),
                  y: rack.position.y + fy * (halfD + rep.frontClearanceM),
                });
                const rStart = worldToScreen({ x: rack.position.x - fx * halfD, y: rack.position.y - fy * halfD });
                const rEnd = worldToScreen({
                  x: rack.position.x - fx * (halfD + rep.rearClearanceM),
                  y: rack.position.y - fy * (halfD + rep.rearClearanceM),
                });
                const showFrontBadge = idx === 0 || rep.rackId === minFrontId || !rep.frontPass;
                const showRearBadge = idx === 0 || rep.rackId === minRearId || !rep.rearPass;
                const fColor = rep.frontPass ? '#10B981' : '#EF4444';
                const rColor = rep.rearPass ? '#10B981' : '#EF4444';

                return (
                  <g key={`tcvn-${rep.rackId}`}>
                    <line
                      x1={fStart.x}
                      y1={fStart.y}
                      x2={fEnd.x}
                      y2={fEnd.y}
                      stroke={fColor}
                      strokeWidth={showFrontBadge ? 1.8 : 1}
                      strokeOpacity={showFrontBadge ? 0.9 : 0.35}
                      strokeDasharray="4 3"
                    />
                    <line
                      x1={rStart.x}
                      y1={rStart.y}
                      x2={rEnd.x}
                      y2={rEnd.y}
                      stroke={rColor}
                      strokeWidth={showRearBadge ? 1.8 : 1}
                      strokeOpacity={showRearBadge ? 0.9 : 0.35}
                      strokeDasharray="4 3"
                    />
                    {showFrontBadge && (
                      <g transform={`translate(${(fStart.x + fEnd.x) / 2}, ${(fStart.y + fEnd.y) / 2})`}>
                        <rect x={-34} y={-9} width={68} height={18} rx={5} fill={fColor} fillOpacity={0.94} />
                        <text x={0} y={3.5} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[9px] font-bold">
                          Trước {Math.round(rep.frontClearanceM * 1000)} {rep.frontPass ? '✓' : '!'}
                        </text>
                      </g>
                    )}
                    {showRearBadge && (
                      <g transform={`translate(${(rStart.x + rEnd.x) / 2}, ${(rStart.y + rEnd.y) / 2})`}>
                        <rect x={-32} y={-9} width={64} height={18} rx={5} fill={rColor} fillOpacity={0.94} />
                        <text x={0} y={3.5} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[9px] font-bold">
                          Sau {Math.round(rep.rearClearanceM * 1000)} {rep.rearPass ? '✓' : '!'}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Transport Turning Circle (Ø = sqrt(W² + D²) ≈ 1166 mm) in front aisle per BV-05 */}
              {midReport && midRack && (() => {
                const radiusM = midReport.turningDiameterM / 2;
                const centerDist = midRack.depth / 2 + Math.max(radiusM, midReport.frontClearanceM / 2);
                const tc = worldToScreen({
                  x: midRack.position.x + midReport.frontDir.x * centerDist,
                  y: midRack.position.y + midReport.frontDir.y * centerDist,
                });
                const rPx = radiusM * scale;
                return (
                  <g transform={`translate(${tc.x}, ${tc.y})`}>
                    <circle
                      r={rPx}
                      fill="#EF4444"
                      fillOpacity={0.08}
                      stroke="#EF4444"
                      strokeWidth={1.8}
                      strokeDasharray="6 4"
                    />
                    <line x1={-rPx} y1={0} x2={rPx} y2={0} stroke="#EF4444" strokeWidth={1} strokeOpacity={0.55} />
                    <rect x={-48} y={-10} width={96} height={20} rx={6} fill="#991B1B" fillOpacity={0.92} />
                    <text x={0} y={3.5} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[9px] font-bold">
                      Xoay tủ Ø{(midReport.turningDiameterM * 1000).toFixed(0)}mm
                    </text>
                  </g>
                );
              })()}
            </g>
          );
        })()}

        {/* Site Pins */}
        <g>
          {floor.pins.map((pin) => {
            const p = worldToScreen({ x: pin.position.x, y: pin.position.y });
            const color = PIN_COLOR_MAP[pin.category];
            const isSelected = selection?.type === 'pin' && selection.id === pin.id;
            return (
              <g
                key={pin.id}
                transform={`translate(${p.x}, ${p.y})`}
                pointerEvents={isSelectInteractive ? 'auto' : 'none'}
                onClick={(e) => {
                  if (!isSelectInteractive) return;
                  e.stopPropagation();
                  setSelection({ type: 'pin', id: pin.id });
                  if (window.innerWidth < 1024) setMobileSheetOpen(true);
                }}
                className={isSelectInteractive ? 'cursor-pointer' : ''}
              >
                {pin.severity !== 'info' && (
                  <circle r={15} fill={color} fillOpacity={0.22} />
                )}
                <circle
                  r={isSelected ? 10 : 8}
                  fill={color}
                  stroke="#FFFFFF"
                  strokeWidth={2.2}
                />
                <circle r={2.5} fill="#FFFFFF" />
                {(pin.photos?.length ?? 0) > 0 && (
                  <g transform="translate(10, -10)" pointerEvents="none">
                    <rect x={-9} y={-7} width={18} height={14} rx={7} fill="#10B981" stroke="#FFFFFF" strokeWidth={1.2} />
                    <text x={0} y={3.5} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[8px] font-bold">
                      {pin.photos!.length}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* Live Pin Placement Preview */}
        {activeTool === 'pin' && cursorWorld && (
          <g pointerEvents="none">
            {(() => {
              const c = worldToScreen(cursorWorld);
              return (
                <g transform={`translate(${c.x}, ${c.y})`}>
                  <circle r={13} fill="rgba(139, 92, 246, 0.2)" stroke="#8B5CF6" strokeWidth={1.5} strokeDasharray="3 3" />
                  <circle r={6} fill="#8B5CF6" fillOpacity={0.85} stroke="#FFFFFF" strokeWidth={1.8} />
                </g>
              );
            })()}
          </g>
        )}

        {/* Live Drawn Raised Floor Preview (Rectangle or Polygon) */}
        {activeTool === 'raised_floor' && cursorWorld && (
          <g pointerEvents="none">
            {raisedFloorDrawMode === 'rect' && rfRectStart && (() => {
              const s1 = worldToScreen(rfRectStart);
              const s2 = worldToScreen(cursorWorld);
              const rx = Math.min(s1.x, s2.x);
              const ry = Math.min(s1.y, s2.y);
              const rw = Math.abs(s2.x - s1.x);
              const rh = Math.abs(s2.y - s1.y);
              const wM = Math.abs(cursorWorld.x - rfRectStart.x);
              const hM = Math.abs(cursorWorld.y - rfRectStart.y);
              const area = wM * hM;
              const tiles = Math.ceil((area / (activeRaisedFloorTileSize * activeRaisedFloorTileSize)) * 1.05);
              return (
                <>
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill="rgba(56, 189, 248, 0.22)"
                    stroke="#0284C7"
                    strokeWidth={2.2}
                    strokeDasharray="6 4"
                  />
                  <g transform={`translate(${rx + rw / 2}, ${ry + rh / 2})`}>
                    <rect x={-76} y={-20} width={152} height={40} rx={8} fill="#0C4A6E" stroke="#38BDF8" strokeWidth={1.5} />
                    <text x={0} y={-3} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[10.5px] font-bold">
                      {formatDimension(wM, project.displayUnit)} × {formatDimension(hM, project.displayUnit)}
                    </text>
                    <text x={0} y={13} textAnchor="middle" fill="#7DD3FC" className="font-mono text-[9.5px] font-semibold">
                      Sàn +{Math.round(activeRaisedFloorHeight * 1000)} • {area.toFixed(2)}m² ({tiles} tấm)
                    </text>
                  </g>
                </>
              );
            })()}

            {raisedFloorDrawMode === 'polygon' && rfPolyPoints.length > 0 && (() => {
              const previewPts = [...rfPolyPoints, cursorWorld];
              const screenPts = previewPts.map(worldToScreen);
              const polyStr = screenPts.map((p) => `${p.x},${p.y}`).join(' ');
              const firstS = screenPts[0];
              const closeReady =
                rfPolyPoints.length >= 3 && distance2D(rfPolyPoints[0], cursorWorld) < 0.28;
              return (
                <>
                  {previewPts.length >= 3 && (
                    <polygon
                      points={polyStr}
                      fill="rgba(56, 189, 248, 0.2)"
                      stroke="none"
                    />
                  )}
                  <polyline
                    points={polyStr}
                    fill="none"
                    stroke="#0284C7"
                    strokeWidth={2.4}
                    strokeDasharray="6 4"
                  />
                  {rfPolyPoints.map((pt, idx) => {
                    const s = worldToScreen(pt);
                    return (
                      <circle
                        key={`rfp-${idx}`}
                        cx={s.x}
                        cy={s.y}
                        r={idx === 0 && closeReady ? 8 : 5}
                        fill={idx === 0 ? '#10B981' : '#38BDF8'}
                        stroke="#FFFFFF"
                        strokeWidth={1.8}
                      />
                    );
                  })}
                  {closeReady && (
                    <g transform={`translate(${firstS.x}, ${firstS.y - 18})`}>
                      <rect x={-48} y={-10} width={96} height={20} rx={6} fill="#059669" />
                      <text x={0} y={3.5} textAnchor="middle" fill="#FFFFFF" className="font-sans text-[9.5px] font-bold">
                        Chạm để khép vùng
                      </text>
                    </g>
                  )}
                </>
              );
            })()}

            {(() => {
              const c = worldToScreen(cursorWorld);
              return (
                <g transform={`translate(${c.x}, ${c.y})`}>
                  <circle r={7} fill="none" stroke="#38BDF8" strokeWidth={2} />
                  <circle r={2.5} fill="#38BDF8" />
                </g>
              );
            })()}
          </g>
        )}

        {/* Live Wall / Room / Measure Rubber-Band Preview */}
        {(activeTool === 'wall' || activeTool === 'room' || activeTool === 'measure') && cursorWorld && (
          <g pointerEvents="none">
            {activeTool === 'wall' && drawStart && (() => {
              const s1 = worldToScreen(drawStart);
              const s2 = worldToScreen(cursorWorld);
              const len = distance2D(drawStart, cursorWorld);
              const midX = (s1.x + s2.x) / 2;
              const midY = (s1.y + s2.y) / 2;
              return (
                <>
                  <line
                    x1={s1.x}
                    y1={s1.y}
                    x2={s2.x}
                    y2={s2.y}
                    stroke="#3B82F6"
                    strokeWidth={Math.max(6, defaultWallThickness * scale)}
                    strokeOpacity={0.55}
                    strokeDasharray="6 4"
                  />
                  <g transform={`translate(${midX}, ${midY - 18})`}>
                    <rect x={-34} y={-11} width={68} height={22} rx={6} fill="#2563EB" />
                    <text x={0} y={4} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                      {formatDimension(len, project.displayUnit)}
                    </text>
                  </g>
                </>
              );
            })()}

            {activeTool === 'room' && roomStart && (() => {
              const s1 = worldToScreen(roomStart);
              const s2 = worldToScreen(cursorWorld);
              const rx = Math.min(s1.x, s2.x);
              const ry = Math.min(s1.y, s2.y);
              const rw = Math.abs(s2.x - s1.x);
              const rh = Math.abs(s2.y - s1.y);
              const wM = Math.abs(cursorWorld.x - roomStart.x);
              const hM = Math.abs(cursorWorld.y - roomStart.y);
              return (
                <>
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill="rgba(37, 99, 235, 0.14)"
                    stroke="#3B82F6"
                    strokeWidth={Math.max(5, defaultWallThickness * scale)}
                    strokeDasharray="6 4"
                  />
                  <g transform={`translate(${rx + rw / 2}, ${ry + rh / 2})`}>
                    <rect x={-64} y={-18} width={128} height={36} rx={8} fill="#1E293B" stroke="#3B82F6" strokeWidth={1.5} />
                    <text x={0} y={-2} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                      {formatDimension(wM, project.displayUnit)} × {formatDimension(hM, project.displayUnit)}
                    </text>
                    <text x={0} y={13} textAnchor="middle" fill="#34D399" className="font-mono text-[10px] font-semibold">
                      {(wM * hM).toFixed(2)} m²
                    </text>
                  </g>
                </>
              );
            })()}

            {/* Magnetic Snap Crosshair */}
            {(() => {
              const c = worldToScreen(cursorWorld);
              const snapColor =
                snapKind === 'endpoint' ? '#10B981' : snapKind === 'wall' ? '#F59E0B' : '#3B82F6';
              return (
                <g transform={`translate(${c.x}, ${c.y})`}>
                  <circle r={7} fill="none" stroke={snapColor} strokeWidth={2} />
                  <circle r={2.5} fill={snapColor} />
                </g>
              );
            })()}
          </g>
        )}

        {/* Active Distance Measurement Tape */}
        {measurePts && (() => {
          const endPt = measurePts.end ?? cursorWorld;
          if (!endPt) return null;
          const s1 = worldToScreen(measurePts.start);
          const s2 = worldToScreen(endPt);
          const dist = distance2D(measurePts.start, endPt);
          const midX = (s1.x + s2.x) / 2;
          const midY = (s1.y + s2.y) / 2;
          return (
            <g pointerEvents="none">
              <line
                x1={s1.x}
                y1={s1.y}
                x2={s2.x}
                y2={s2.y}
                stroke="#F59E0B"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
              <circle cx={s1.x} cy={s1.y} r={5} fill="#F59E0B" stroke="#FFFFFF" strokeWidth={1.5} />
              <circle cx={s2.x} cy={s2.y} r={5} fill="#F59E0B" stroke="#FFFFFF" strokeWidth={1.5} />
              <g transform={`translate(${midX}, ${midY - 18})`}>
                <rect x={-42} y={-12} width={84} height={24} rx={6} fill="#D97706" />
                <text x={0} y={4} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                  {formatDimension(dist, project.displayUnit)}
                </text>
              </g>
            </g>
          );
        })()}
        {/* 2-Point Blueprint Underlay Scale Calibration Line */}
        {underlayCalibrating && calPts && (() => {
          const endPt = calPts.end ?? cursorWorld;
          if (!endPt) return null;
          const s1 = worldToScreen(calPts.start);
          const s2 = worldToScreen(endPt);
          const dist = distance2D(calPts.start, endPt);
          const midX = (s1.x + s2.x) / 2;
          const midY = (s1.y + s2.y) / 2;
          return (
            <g pointerEvents="none">
              <line x1={s1.x} y1={s1.y} x2={s2.x} y2={s2.y} stroke="#06B6D4" strokeWidth={3} strokeDasharray="6 3" />
              <circle cx={s1.x} cy={s1.y} r={6} fill="#06B6D4" stroke="#FFFFFF" strokeWidth={2} />
              <circle cx={s2.x} cy={s2.y} r={6} fill="#06B6D4" stroke="#FFFFFF" strokeWidth={2} />
              <g transform={`translate(${midX}, ${midY - 18})`}>
                <rect x={-48} y={-12} width={96} height={24} rx={6} fill="#0891B2" />
                <text x={0} y={4} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                  Đang đo: {dist.toFixed(2)} m
                </text>
              </g>
            </g>
          );
        })()}
      </svg>

      {/* Inline 2-Point Calibration Confirmation Card */}
      {underlayCalibrating && calPts?.end && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 w-76 max-w-[calc(100vw-24px)] rounded-2xl border border-cyan-500/60 bg-surface-panel/96 backdrop-blur-md shadow-kubo-float p-3.5 space-y-2.5 kubo-pop-in">
          <div className="text-xs font-bold text-ink-primary">
            Nhập kích thước thực tế của đoạn vừa đo
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step={0.1}
              min={0.1}
              value={calRealLengthInput}
              onChange={(e) => setCalRealLengthInput(e.target.value)}
              className="flex-1 h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-sm font-mono font-bold text-ink-primary focus:outline-none focus:border-cyan-500"
            />
            <span className="text-xs font-mono font-semibold text-ink-secondary">m</span>
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCalPts(null);
                setUnderlayCalibrating(false);
              }}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                const realM = parseFloat(calRealLengthInput);
                const measuredM = distance2D(calPts.start, calPts.end!);
                if (!Number.isNaN(realM) && realM > 0.05) {
                  calibrateFloorUnderlayScale(measuredM, realM);
                  setCalPts(null);
                }
              }}
              className="h-8 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold cursor-pointer"
            >
              Áp dụng tỷ lệ chuẩn
            </button>
          </div>
        </div>
      )}

      {/* Bottom Floating Drafting Controls HUD (uses CSS container queries so narrow Split panes never clip) */}
      <div className="absolute bottom-3 md:bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 px-2 py-1.5 rounded-2xl bg-surface-panel/94 backdrop-blur-md border border-surface-border shadow-kubo-float max-w-[calc(100%-24px)] overflow-x-auto no-scrollbar whitespace-nowrap">
        {(activeTool === 'wall' || activeTool === 'room') && (
          <>
            <div className="hidden @min-[540px]:flex items-center gap-1 pr-1.5 border-r border-surface-border shrink-0">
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
          </>
        )}

        <button
          type="button"
          onClick={toggleOrthoSnap}
          title="Khóa góc vuông 90° / 45° (Ortho)"
          className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            orthoSnap ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <Compass className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden @min-[420px]:inline">90°</span>
        </button>

        <button
          type="button"
          onClick={toggleGridSnap}
          title="Bắt điểm đầu tường & lưới 10cm"
          className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            gridSnap ? 'bg-emerald-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <Magnet className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden @min-[420px]:inline">Bắt điểm</span>
        </button>

        {(hasServerRacks || showTcvn9250Overlay) && (
          <button
            type="button"
            onClick={toggleTcvn9250Overlay}
            title="Kiểm tra hành lang thao tác phòng máy chủ TCVN 9250:2012 (Trước ≥ 1000mm, Sau ≥ 600mm, Vòng xoay Ø1166mm)"
            className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              showTcvn9250Overlay
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-rose-400 hover:bg-rose-500/15 border border-rose-500/35'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>TCVN 9250</span>
          </button>
        )}

        <div className="w-px h-5 bg-surface-border mx-0.5 shrink-0" />

        <button
          type="button"
          onClick={() => setScale((s) => Math.max(3, s * 0.8))}
          title="Thu nhỏ"
          className="h-8 w-8 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated flex items-center justify-center shrink-0 cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="hidden @min-[420px]:inline text-[11px] font-mono text-ink-muted w-10 text-center shrink-0">
          {Math.round((scale / 58) * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(180, s * 1.18))}
          title="Phóng to"
          className="h-8 w-8 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated flex items-center justify-center shrink-0 cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={fitToView}
          title="Căn giữa toàn bộ mặt bằng"
          className="h-8 w-8 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        {(drawStart || roomStart || rfRectStart || rfPolyPoints.length > 0 || measurePts) && (
          <button
            type="button"
            onClick={() => {
              setDrawStart(null);
              setRoomStart(null);
              setRfRectStart(null);
              setRfPolyPoints([]);
              setMeasurePts(null);
            }}
            title="Hủy thao tác hiện tại (Esc)"
            className="h-8 px-2 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white flex items-center gap-1 text-xs font-semibold cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Empty State Onboarding Guide with Quick Actions (auto-hides on any placed item, drawing, or tool action) */}
      {!onboardingDismissed &&
        floor.walls.length === 0 &&
        (floor.furniture?.length ?? 0) === 0 &&
        (floor.structures?.length ?? 0) === 0 &&
        !floor.underlay &&
        floor.pins.length === 0 &&
        floor.rooms.length === 0 &&
        (floor.raisedFloors?.length ?? 0) === 0 &&
        !drawStart &&
        !roomStart &&
        !rfRectStart &&
        rfPolyPoints.length === 0 &&
        !measurePts &&
        !dragOverFurniturePreset &&
        !dragOverCustomModelId &&
        activeTool !== 'room' &&
        activeTool !== 'raised_floor' &&
        activeTool !== 'structure' &&
        activeTool !== 'furniture' &&
        activeTool !== 'pin' &&
        activeTool !== 'measure' && (
        <div className="absolute inset-x-0 top-12 bottom-16 flex items-center justify-center pointer-events-none p-4">
          <div className="relative pointer-events-auto max-w-sm w-full rounded-2xl border border-surface-border bg-surface-panel/95 backdrop-blur-md p-5 text-center shadow-kubo-float space-y-4 kubo-pop-in">
            <button
              type="button"
              onClick={() => setOnboardingDismissed(true)}
              title="Đóng hướng dẫn để bắt đầu vẽ ngay"
              className="absolute top-3 right-3 p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div>
              <Crosshair className="w-8 h-8 text-brand-500 mx-auto mb-2" />
              <h3 className="text-sm font-bold text-ink-primary mb-1">Dự án mới sẵn sàng khảo sát</h3>
              <p className="text-xs text-ink-muted leading-relaxed">
                Chạm trực tiếp vào lưới xung quanh để vẽ tường 2D, hoặc chọn nhanh một thao tác khởi tạo bên dưới:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  setActiveTool('room');
                }}
                className="h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
              >
                <Square className="w-4 h-4" />
                Vẽ phòng chữ nhật
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  setFloorplanImportModalOpen(true);
                }}
                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
              >
                <MapIcon className="w-4 h-4" />
                Import Ảnh / CAD
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  setScanModalOpen(true);
                }}
                className="h-8 px-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <ScanLine className="w-3.5 h-3.5" />
                Quét 3D
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  setProjectModalMode('open');
                }}
                className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                Mở dự án
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  setLaserPanelOpen(true);
                }}
                className="h-8 px-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                Nhập số
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
