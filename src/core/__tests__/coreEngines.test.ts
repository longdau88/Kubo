import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createSampleApartmentProject } from '../schema/kuboSchema';
import {
  computeSnappedPoint,
  computeWallSolidBoxes,
  detectClosedRooms,
  distance3D,
  findNearestWallForOpening,
  formatDimension,
  polygonArea,
} from '../geometry/geometryEngine';
import { calculateFloorBOQ, calculateFloorsBOQ, exportBOQToCSV } from '../boq/boqEngine';
import { exportFloorToDXF } from '../export/dxfExporter';
import { FURNITURE_CATALOG, getFurniturePreset } from '../furniture/furnitureCatalog';
import {
  CEILING_PRESETS,
  DOOR_PRESETS,
  WINDOW_PRESETS,
} from '../architecture/architecturalCatalog';
import {
  buildCeilingAssembly3D,
  buildFloorRoof3DGroup,
  buildOpening3DGroup,
  computeRoomNestingDepth,
} from '../architecture/openingAndCeiling3DBuilder';
import {
  detectModelFormat,
  parseCustomModelBuffer,
  registerParsedCustomModel,
} from '../models/customModelLoader';
import {
  extractFloorplanFromDxf,
  isLikelyFloorplanDxf,
  parseDxfText,
  selectDefaultFloorplanLayers,
  selectDefaultItemLayers,
} from '../models/dxfImporter';
import {
  buildFloorplanFromGeminiAnalysis,
  extractFloorplanFromImageRGBA,
} from '../models/floorplanImageExtractor';
import { normalizeGeminiFloorplanAnalysis } from '../ai/ai3dProxyHandler';
import {
  buildLathe3DGeometryFromMask,
  buildSingleViewExtrudeGeometryFromMask,
  buildVisualHullGeometryFromMasks,
  detectDrawingViewRegionsFromRGBA,
  extractSilhouetteMaskFromRGBA,
  tightenCropRectToInkFromRGBA,
} from '../models/imageTo3DBuilder';
import {
  arrayBufferToDataUrl,
  dataUrlToArrayBuffer,
  loadModelBinary,
  saveModelBinary,
} from '../models/customModelStorage';
import { useKuboStore } from '../../store/useKuboStore';
import {
  normalizeRoomScan,
  parseUploadedScanJson,
  type RawRoomScanPayload,
} from '../scan/roomScanNormalizer';
import {
  appendCornerToArSession,
  buildRawScanPayloadFromArSession,
  createInitialArSession,
  raycastPoseToFloorPlane,
  raycastPoseToScannedWall,
  sampleVideoEdgesTo3DPoints,
  type ArCameraPose,
} from '../scan/liveCameraArEngine';
import {
  isAllowedFalQueueUrl,
  isAllowedGlbHost,
  normalizeGeminiAnalysis,
  rankGeminiVisionModels,
} from '../ai/ai3dProxyHandler';
import {
  buildAutoProviderChain,
  buildParametricGroupFromGeminiParts,
  isQuotaOrTokenExhaustedError,
} from '../ai/ai3dClient';

describe('Kubo BIM-lite Core Engines', () => {
  it('auto-detects all 3 closed rooms including T-junction partitions with exact floor areas', () => {
    const sample = createSampleApartmentProject();
    const floor = sample.floors[0];
    const detected = detectClosedRooms(floor.walls, []);

    expect(detected.length).toBe(3);
    const areas = detected.map((r) => Number(polygonArea(r.polygon).toFixed(2))).sort((a, b) => a - b);
    // 9m x 6m = 54 m2 split into:
    // WC: 3.7 x 2.2 = 8.14 m2
    // Bedroom: 3.7 x 3.8 = 14.06 m2
    // Living+Kitchen: 5.3 x 6.0 = 31.80 m2
    expect(areas).toEqual([8.14, 14.06, 31.8]);
  });

  it('splits a wall cleanly around doors and windows for true 3D cutouts', () => {
    const sample = createSampleApartmentProject();
    const northWall = sample.floors[0].walls.find((w) => w.id === 'w-north')!;
    const northOpenings = sample.floors[0].openings.filter((o) => o.wallId === 'w-north');

    const boxes = computeWallSolidBoxes(northWall, northOpenings);
    // 2 windows on 9m wall => left segment + sill1 + head1 + mid segment + sill2 + head2 + right segment = 7 boxes
    expect(boxes.length).toBe(7);
  });

  it('calculates exact BOQ with automatic door/window opening deductions', () => {
    const sample = createSampleApartmentProject();
    const floor = sample.floors[0];
    const boq = calculateFloorBOQ(floor, sample.materials);

    expect(boq.totalFloorArea).toBeCloseTo(54.0, 2);
    expect(boq.doorCount).toBe(3);
    expect(boq.windowCount).toBe(2);
    expect(boq.openingDeductionOneFace).toBeGreaterThan(10);
    // Net paint area (2 faces) must equal 2 * (grossOneFace - openingDeductionOneFace)
    expect(boq.netPaintArea).toBeCloseTo(
      (boq.grossWallAreaOneFace - boq.openingDeductionOneFace) * 2,
      1
    );
    expect(boq.grandTotal).toBeGreaterThan(0);

    const csv = exportBOQToCSV(sample, boq);
    expect(csv).toContain('TỔNG DỰ TOÁN SƠ BỘ');
    expect(csv).toContain('HM-01');
  });

  it('exports valid AutoCAD R12 DXF with Kubo layers', () => {
    const sample = createSampleApartmentProject();
    const dxf = exportFloorToDXF(sample, sample.floors[0]);

    expect(dxf).toContain('SECTION');
    expect(dxf).toContain('KUBO_WALL_EXISTING');
    expect(dxf).toContain('KUBO_DOORS');
    expect(dxf).toContain('KUBO_WINDOWS');
    expect(dxf).toContain('KUBO_PINS');
    expect(dxf).toContain('EOF');
  });

  it('normalizes noisy tilted LiDAR L-shaped scan into watertight 90-deg walls, openings & closed room', () => {
    const lRoomFixture: RawRoomScanPayload = {
      source: 'ios_roomplan',
      capturedAt: new Date().toISOString(),
      defaultCeilingHeight: 2.85,
      walls: [
        { start: { x: -3.28, y: -2.62 }, end: { x: 3.12, y: -2.14 }, height: 2.85, thickness: 0.18 },
        { start: { x: 3.21, y: -2.02 }, end: { x: 2.94, y: 1.04 }, height: 2.85, thickness: 0.18 },
        { start: { x: 2.83, y: 1.13 }, end: { x: 0.35, y: 0.94 }, height: 2.85, thickness: 0.15 },
        { start: { x: 0.26, y: 1.04 }, end: { x: 0.1, y: 3.02 }, height: 2.85, thickness: 0.15 },
        { start: { x: 0.01, y: 3.11 }, end: { x: -3.65, y: 2.82 }, height: 2.85, thickness: 0.18 },
        { start: { x: -3.72, y: 2.71 }, end: { x: -3.35, y: -2.5 }, height: 2.85, thickness: 0.18 },
      ],
      openings: [
        { type: 'window', center: { x: -0.2, y: -2.38 }, width: 2.2, height: 1.5, sillHeight: 0.85 },
        { type: 'window', center: { x: 3.08, y: -0.5 }, width: 1.4, height: 1.4, sillHeight: 0.9 },
        { type: 'door', center: { x: -1.8, y: 2.95 }, width: 0.95, height: 2.2, sillHeight: 0 },
      ],
    };
    const result = normalizeRoomScan(lRoomFixture);

    expect(result.walls.length).toBe(6);
    expect(result.openings.length).toBe(3);
    expect(result.rooms.length).toBe(1);
    expect(result.stats.rectifiedWallCount).toBe(6);
    expect(result.stats.closedCornerClusters).toBe(6);
    expect(polygonArea(result.rooms[0].polygon)).toBeGreaterThan(25);
  });

  it('normalizes ARCore 4-corner polygon scan and parses native Apple CapturedRoom 4x4 transform JSON', () => {
    const arCoreFixture: RawRoomScanPayload = {
      source: 'android_arcore',
      capturedAt: new Date().toISOString(),
      defaultCeilingHeight: 2.75,
      walls: [],
      polygonCorners: [
        { x: -2.18, y: -1.94 },
        { x: 2.24, y: -1.82 },
        { x: 2.14, y: 1.96 },
        { x: -2.28, y: 1.85 },
      ],
      openings: [
        { type: 'door', center: { x: -1.2, y: 1.9 }, width: 0.85, height: 2.1, sillHeight: 0 },
        { type: 'window', center: { x: 0.1, y: -1.88 }, width: 1.8, height: 1.5, sillHeight: 0.85 },
      ],
    };
    const arRes = normalizeRoomScan(arCoreFixture);
    expect(arRes.walls.length).toBe(4);
    expect(arRes.rooms.length).toBe(1);
    expect(arRes.openings.length).toBe(2);

    // Simulated Apple RoomPlan CapturedRoom JSON with 4x4 column-major transform matrices
    const appleJson = JSON.stringify({
      walls: [
        { identifier: 'w1', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.4, -2, 1], dimensions: [4, 2.8, 0.15] },
        { identifier: 'w2', transform: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 2, 1.4, 0, 1], dimensions: [4, 2.8, 0.15] },
        { identifier: 'w3', transform: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 1.4, 2, 1], dimensions: [4, 2.8, 0.15] },
        { identifier: 'w4', transform: [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, -2, 1.4, 0, 1], dimensions: [4, 2.8, 0.15] },
      ],
      doors: [
        { identifier: 'd1', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.05, 2, 1], dimensions: [0.9, 2.1, 0.1] },
      ],
    });

    const parsed = parseUploadedScanJson(appleJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const normalized = normalizeRoomScan(parsed.payload);
      expect(normalized.walls.length).toBe(4);
      expect(normalized.openings.length).toBe(1);
      expect(normalized.rooms.length).toBe(1);
      expect(polygonArea(normalized.rooms[0].polygon)).toBeCloseTo(16.0, 1);
    }
  });

  it('supports shared 2D/3D snapping, opening clamping, and 3D measurement formatting', () => {
    const sample = createSampleApartmentProject();
    const walls = sample.floors[0].walls;

    // Endpoint snap near (-4.5, -3.0)
    const snappedEnd = computeSnappedPoint({ x: -4.42, y: -2.93 }, walls, {
      orthoSnap: true,
      gridSnap: true,
    });
    expect(snappedEnd.kind).toBe('endpoint');
    expect(snappedEnd.point).toEqual({ x: -4.5, y: -3 });

    // Opening target snap & clamping on north wall (length 9m)
    const doorTarget = findNearestWallForOpening({ x: -4.4, y: -2.9 }, walls, 'door', 0.55, 'w-north');
    expect(doorTarget).not.toBeNull();
    expect(doorTarget?.canFit).toBe(true);
    expect(doorTarget?.clampedOffset).toBeCloseTo(0.53, 2); // 0.9/2 + 0.08

    // Short wall cannot fit a 1.4m window
    const shortWall = [{ ...walls[0], id: 'w-short', start: { x: 0, y: 0 }, end: { x: 1.0, y: 0 } }];
    const winTarget = findNearestWallForOpening({ x: 0.5, y: 0.05 }, shortWall, 'window', 0.55);
    expect(winTarget?.canFit).toBe(false);

    // 3D distance & dimension formatting
    expect(distance3D({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBeCloseTo(5, 5);
    expect(formatDimension(2.85, 'm')).toBe('2.85 m');
    expect(formatDimension(2.85, 'mm')).toBe('2850 mm');
  });

  it('supports Phase Filter in BOQ & DXF including demolition takeoff and KUBO_FURNITURE layer', () => {
    const sample = createSampleApartmentProject();
    const floor = sample.floors[0];
    // Mark one partition wall as demolish
    floor.walls = floor.walls.map((w) => (w.id === 'w-part-horiz' ? { ...w, phase: 'demolish' } : w));

    const demolishBoq = calculateFloorBOQ(floor, sample.materials, 'demolish');
    expect(demolishBoq.demolishWallArea).toBeCloseTo(3.7 * 2.8, 1);
    expect(demolishBoq.lineItems.some((item) => item.category === 'wall_demolish')).toBe(true);
    expect(demolishBoq.totalFloorArea).toBe(0);

    const newOnlyBoq = calculateFloorBOQ(floor, sample.materials, 'new');
    expect(newOnlyBoq.demolishWallArea).toBe(0);
    expect(newOnlyBoq.furnitureCount).toBe(4); // 4 'new' furniture items in sample apartment

    const dxfAll = exportFloorToDXF(sample, floor, 'all');
    expect(dxfAll).toContain('KUBO_WALL_DEMOLISH');
    expect(dxfAll).toContain('KUBO_FURNITURE');

    const dxfDemolish = exportFloorToDXF(sample, floor, 'demolish');
    expect(dxfDemolish).toContain('KUBO_WALL_DEMOLISH');
    expect(dxfDemolish).not.toContain('KUBO_WALL_NEW');
  });

  it('supports Multi-Floor creation, elevation stacking, Furniture CRUD, and multi-floor BOQ', () => {
    expect(FURNITURE_CATALOG.length).toBeGreaterThanOrEqual(15);
    expect(getFurniturePreset('sofa_3').width).toBe(2.2);

    const store = useKuboStore.getState();
    store.loadSampleProject();
    expect(useKuboStore.getState().project.floors.length).toBe(1);

    // Add Floor 2 copying walls from Floor 1
    useKuboStore.getState().addFloor({ copyWallsFromActive: true, ceilingHeight: 3.0 });
    let state = useKuboStore.getState();
    expect(state.project.floors.length).toBe(2);
    expect(state.activeFloorIndex).toBe(1);
    expect(state.project.floors[1].elevation).toBeCloseTo(2.8, 2);
    expect(state.project.floors[1].walls.length).toBe(state.project.floors[0].walls.length);

    // Place a furniture item on Floor 2 and rotate it
    const placed = state.addFurniture('stair_straight', { x: 1.5, y: 0.5 });
    state = useKuboStore.getState();
    expect(state.project.floors[1].furniture?.length).toBe(1);
    expect(placed.height).toBeCloseTo(3.0, 2); // matches Floor 2 ceiling height

    state.rotateFurniture(placed.id, Math.PI / 2);
    expect(useKuboStore.getState().project.floors[1].furniture?.[0].rotation).toBeCloseTo(Math.PI / 2, 4);

    // Multi-floor BOQ combines both floors' areas
    const multiBoq = calculateFloorsBOQ(useKuboStore.getState().project.floors, state.project.materials, 'all');
    expect(multiBoq.totalFloorArea).toBeCloseTo(108.0, 1);
    expect(multiBoq.furnitureCount).toBe(6); // 5 on Floor 1 + 1 on Floor 2

    // Updating Floor 1 ceiling height automatically shifts Floor 2 elevation
    useKuboStore.getState().updateFloorMeta(0, { defaultCeilingHeight: 3.2 });
    expect(useKuboStore.getState().project.floors[1].elevation).toBeCloseTo(3.2, 2);

    // Deleting Floor 2 returns cleanly to Floor 1
    useKuboStore.getState().deleteFloor(1);
    expect(useKuboStore.getState().project.floors.length).toBe(1);
    expect(useKuboStore.getState().activeFloorIndex).toBe(0);
  });

  it('imports and normalizes custom 3D models (.OBJ in mm) into the project library and places instances', async () => {
    expect(detectModelFormat('chandelier.GLB')).toBe('glb');
    expect(detectModelFormat('chair.obj')).toBe('obj');
    expect(detectModelFormat('cabinet.stl')).toBe('stl');
    expect(detectModelFormat('table.fbx')).toBe('fbx');
    expect(detectModelFormat('notes.pdf')).toBeNull();

    // Minimal OBJ cube: 1200mm (X) x 750mm (Y height) x 600mm (Z depth) shifted off-origin
    const objText = [
      'v 100 50 200',
      'v 1300 50 200',
      'v 1300 800 200',
      'v 100 800 200',
      'v 100 50 800',
      'v 1300 50 800',
      'v 1300 800 800',
      'v 100 800 800',
      'f 1 2 3 4',
      'f 5 6 7 8',
      'f 1 2 6 5',
      'f 3 4 8 7',
    ].join('\n');
    const encoded = new TextEncoder().encode(objText);
    const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);

    const parsed = await parseCustomModelBuffer(buffer, 'obj', 'auto', '#64748B');
    expect(parsed.detectedUnit).toBe('mm');
    expect(parsed.naturalSize.width).toBeCloseTo(1.2, 2);
    expect(parsed.naturalSize.height).toBeCloseTo(0.75, 2);
    expect(parsed.naturalSize.depth).toBeCloseTo(0.6, 2);

    // Binary storage & base64 dataUrl round-trip
    await saveModelBinary('model-test-1', buffer);
    const loadedBuf = await loadModelBinary('model-test-1');
    expect(loadedBuf?.byteLength).toBe(buffer.byteLength);
    const dataUrl = arrayBufferToDataUrl(buffer);
    const decoded = dataUrlToArrayBuffer(dataUrl);
    expect(decoded?.byteLength).toBe(buffer.byteLength);

    // Add to Project Library & place into space
    registerParsedCustomModel('model-test-1', parsed);
    useKuboStore.getState().createBlankProject();
    useKuboStore.getState().addCustomModelToLibrary({
      id: 'model-test-1',
      name: 'Bàn đảo bếp Custom',
      fileName: 'kitchen-island.obj',
      format: 'obj',
      category: 'kitchen',
      width: parsed.naturalSize.width,
      depth: parsed.naturalSize.depth,
      height: parsed.naturalSize.height,
      defaultColor: '#64748B',
      defaultPrice: 12000000,
      fileSizeBytes: buffer.byteLength,
      sourceUnit: 'mm',
      createdAt: new Date().toISOString(),
    });

    const placed = useKuboStore.getState().addCustomModelInstance('model-test-1', { x: 2.0, y: 1.5 });
    expect(placed).not.toBeNull();
    expect(placed?.presetId).toBe('custom_model');
    expect(placed?.customModelId).toBe('model-test-1');

    // Adjust elevation offset & position
    useKuboStore.getState().updateFurniture(placed!.id, { elevationOffset: 0.9, rotation: Math.PI / 4 });
    const updatedItem = useKuboStore.getState().project.floors[0].furniture?.[0];
    expect(updatedItem?.elevationOffset).toBe(0.9);
    expect(updatedItem?.rotation).toBeCloseTo(Math.PI / 4, 4);

    // Removing from Project Library cleans up both asset & placed instances
    useKuboStore.getState().removeCustomModelFromLibrary('model-test-1');
    expect(useKuboStore.getState().project.customModels?.length).toBe(0);
    expect(useKuboStore.getState().project.floors[0].furniture?.length).toBe(0);
  });

  it('imports AutoCAD .DXF drawings both as extruded 3D library items and as 3D architectural floorplans', async () => {
    expect(detectModelFormat('reception-desk.DXF')).toBe('dxf');
    expect(detectModelFormat('cnc-screen.svg')).toBe('svg');

    // 1. AutoCAD DXF 2D closed block in millimeters ($INSUNITS = 4): 2400mm x 800mm counter
    const counterDxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '4',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LWPOLYLINE', '8', 'FURNITURE', '70', '1',
      '10', '0', '20', '0',
      '10', '2400', '20', '0',
      '10', '2400', '20', '800',
      '10', '0', '20', '800',
      '0', 'ENDSEC',
      '0', 'EOF',
    ].join('\n');
    const encDxf = new TextEncoder().encode(counterDxf);
    const dxfBuf = encDxf.buffer.slice(encDxf.byteOffset, encDxf.byteOffset + encDxf.byteLength);

    const parsedAsset = await parseCustomModelBuffer(dxfBuf, 'dxf', 'auto', '#92400E', 1.1);
    expect(parsedAsset.detectedUnit).toBe('mm');
    expect(parsedAsset.naturalSize.width).toBeCloseTo(2.4, 2);
    expect(parsedAsset.naturalSize.depth).toBeCloseTo(0.8, 2);
    expect(parsedAsset.naturalSize.height).toBeCloseTo(1.1, 2);

    // 2. AutoCAD DXF Architectural Floorplan round-trip (double-line walls -> single parametric walls + rooms)
    const sample = createSampleApartmentProject();
    const exportedDxf = exportFloorToDXF(sample, sample.floors[0]);
    const parsedFloorDxf = parseDxfText(exportedDxf);
    const wallLayers = new Set(parsedFloorDxf.layers.filter((l) => l.includes('WALL')));
    const floorplan = extractFloorplanFromDxf(parsedFloorDxf, {
      unitOverride: 'm',
      selectedLayers: wallLayers,
      mergeDoubleWalls: true,
      wallHeight: 2.8,
    });
    expect(floorplan.walls.length).toBe(6);
    expect(floorplan.rooms.length).toBe(3);
    const totalArea = floorplan.rooms.reduce((acc, r) => acc + polygonArea(r.polygon), 0);
    expect(totalArea).toBeCloseTo(54.0, 0);

    // 3. Apply imported DXF floorplan to active floor in store
    useKuboStore.getState().createBlankProject();
    useKuboStore.getState().applyImportedDxfFloorplan(floorplan.walls, floorplan.rooms, 'Mặt bằng CAD');
    const activeFl = useKuboStore.getState().project.floors[0];
    expect(activeFl.walls.length).toBe(6);
    expect(activeFl.rooms.length).toBe(3);
  });

  it('imports AutoCAD item drawings (separate LINEs, ELLIPSE, bulge arcs) in upright Front Elevation & Plan modes while filtering DIM layers', async () => {
    // AutoCAD wardrobe front elevation drawn with 4 separate LINEs (1800mm W x 2400mm H) + oval mirror ELLIPSE + DIM line
    const wardrobeDxf = [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '4',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LINE', '8', 'TU_AO', '10', '0', '20', '0', '11', '1800', '21', '0',
      '0', 'LINE', '8', 'TU_AO', '10', '1800', '20', '0', '11', '1800', '21', '2400',
      '0', 'LINE', '8', 'TU_AO', '10', '1800', '20', '2400', '11', '0', '21', '2400',
      '0', 'LINE', '8', 'TU_AO', '10', '0', '20', '2400', '11', '0', '21', '0',
      '0', 'ELLIPSE', '8', 'TU_AO', '10', '900', '20', '1200', '11', '250', '21', '0', '40', '0.6', '41', '0', '42', '6.28318',
      '0', 'LINE', '8', 'DIM', '10', '-500', '20', '-300', '11', '2500', '21', '-300',
      '0', 'ENDSEC',
      '0', 'EOF',
    ].join('\n');

    const parsedDoc = parseDxfText(wardrobeDxf);
    expect(parsedDoc.layers).toEqual(['DIM', 'TU_AO']);
    const defaultLayers = selectDefaultItemLayers(parsedDoc.layers);
    expect(defaultLayers).toEqual(['TU_AO']); // DIM auto-excluded

    const enc = new TextEncoder().encode(wardrobeDxf);
    const buf = enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength);

    // Front Elevation mode: stands upright 1.8m wide x 2.4m tall x 0.6m deep
    const upright = await parseCustomModelBuffer(buf, 'dxf', 'auto', '#92400E', 0.6, {
      orientation: 'elevation',
      selectedLayers: defaultLayers,
      solidFill: true,
    });
    expect(upright.naturalSize.width).toBeCloseTo(1.8, 2);
    expect(upright.naturalSize.height).toBeCloseTo(2.4, 2);
    expect(upright.naturalSize.depth).toBeCloseTo(0.6, 2);

    // Top Plan mode: lies flat 1.8m wide x 2.4m deep x 0.85m tall
    const flat = await parseCustomModelBuffer(buf, 'dxf', 'auto', '#92400E', 0.85, {
      orientation: 'plan',
      selectedLayers: defaultLayers,
      solidFill: true,
    });
    expect(flat.naturalSize.width).toBeCloseTo(1.8, 2);
    expect(flat.naturalSize.depth).toBeCloseTo(2.4, 2);
    expect(flat.naturalSize.height).toBeCloseTo(0.85, 2);
  });

  it('supports Field Survey Suite: Columns/Beams/Shafts, Blueprint Underlay 2-point scale calibration, and Pin Photos', () => {
    useKuboStore.getState().createBlankProject();

    // 1. Add Column, Overhead Beam, and Technical Shaft
    const col = useKuboStore.getState().addStructure('column', { x: 0, y: 0 }, { shape: 'round' });
    const beam = useKuboStore.getState().addStructure('beam', { x: 1.5, y: 0 });
    const shaft = useKuboStore.getState().addStructure('shaft', { x: -1.5, y: 1.0 });

    expect(col.shape).toBe('round');
    expect(col.elevationOffset).toBe(0);
    expect(beam.elevationOffset).toBeCloseTo(2.4, 2); // 2.8m ceiling - 0.4m beam height
    expect(shaft.type).toBe('shaft');

    const floor = useKuboStore.getState().project.floors[0];
    const boq = calculateFloorBOQ(floor, useKuboStore.getState().project.materials, 'all');
    expect(boq.structureCount).toBe(3);
    expect(boq.structureVolume).toBeGreaterThan(0.5);

    const dxf = exportFloorToDXF(useKuboStore.getState().project, floor, 'all');
    expect(dxf).toContain('KUBO_COLUMNS');
    expect(dxf).toContain('KUBO_BEAMS');
    expect(dxf).toContain('KUBO_SHAFTS');

    // 2. Blueprint Underlay insertion & 2-point real-world scale calibration
    useKuboStore.getState().setFloorUnderlay({
      id: 'ul-test-1',
      name: 'mat-bang-cndt.png',
      widthMeters: 10,
      heightMeters: 5,
      aspectRatio: 2,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      opacity: 0.5,
      visible: true,
      locked: true,
      showIn3D: true,
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    // Measured 2.5m on uncalibrated image, actual wall is 5.0m -> 2x scale -> 20m x 10m
    useKuboStore.getState().calibrateFloorUnderlayScale(2.5, 5.0);
    const calibrated = useKuboStore.getState().project.floors[0].underlay;
    expect(calibrated?.widthMeters).toBeCloseTo(20, 2);
    expect(calibrated?.heightMeters).toBeCloseTo(10, 2);

    // 3. Attach, caption & delete site photos on a 3D Pin
    const pin = useKuboStore.getState().addPin({ x: 1.2, y: 0.8, z: 1.45 }, 'defect');
    const photo = useKuboStore.getState().addPinPhoto(pin.id, {
      caption: 'Vết thấm góc hộp gen',
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
    });
    expect(photo).not.toBeNull();
    useKuboStore.getState().updatePinPhotoCaption(pin.id, photo!.id, 'Vết thấm tầng trên');
    const updatedPin = useKuboStore.getState().project.floors[0].pins.find((p) => p.id === pin.id);
    expect(updatedPin?.photos?.length).toBe(1);
    expect(updatedPin?.photos?.[0].caption).toBe('Vết thấm tầng trên');

    useKuboStore.getState().deletePinPhoto(pin.id, photo!.id);
    expect(useKuboStore.getState().project.floors[0].pins[0].photos?.length).toBe(0);

    // Cleanup underlay
    useKuboStore.getState().removeFloorUnderlay();
    expect(useKuboStore.getState().project.floors[0].underlay).toBeNull();
  });

  it('reconstructs smooth 3D Visual Hull & Extruded items from black-on-white technical datasheet silhouettes (AXIS camera style)', () => {
    expect(detectModelFormat('axis-p1488-datasheet.jpg')).toBe('image');
    expect(detectModelFormat('product.PNG')).toBe('image');
    expect(detectModelFormat('chair.webp')).toBe('image');

    // Helper: create a 32x32 white RGBA image and draw a hollow black outline shape
    const makeWhiteRgba = (size: number) => {
      const buf = new Uint8ClampedArray(size * size * 4);
      buf.fill(255);
      return buf;
    };
    const setBlack = (buf: Uint8ClampedArray, size: number, x: number, y: number) => {
      if (x < 0 || x >= size || y < 0 || y >= size) return;
      const o = (y * size + x) * 4;
      buf[o] = 10;
      buf[o + 1] = 10;
      buf[o + 2] = 10;
    };

    // 1. Front view: hollow black circle outline (white interior, like AXIS front lens Ø134mm)
    const size = 32;
    const frontRgba = makeWhiteRgba(size);
    for (let a = 0; a < 360; a += 2) {
      const rad = (a * Math.PI) / 180;
      const x = Math.round(16 + Math.cos(rad) * 10);
      const y = Math.round(16 + Math.sin(rad) * 10);
      setBlack(frontRgba, size, x, y);
      setBlack(frontRgba, size, x + 1, y);
    }
    const frontMask = extractSilhouetteMaskFromRGBA(frontRgba, size, size, 36);
    // Exterior corner must be 0 (air), center inside white circle must be 1 (solid body!)
    expect(frontMask.data[0]).toBe(0);
    expect(frontMask.data[16 * size + 16]).toBe(1);

    // 2. Side view: hollow black rectangle outline (like AXIS bullet side 287mm) + floating stray dimension text above!
    const sideRgba = makeWhiteRgba(size);
    for (let x = 4; x <= 27; x++) {
      setBlack(sideRgba, size, x, 10);
      setBlack(sideRgba, size, x, 24);
    }
    for (let y = 10; y <= 24; y++) {
      setBlack(sideRgba, size, 4, y);
      setBlack(sideRgba, size, 27, y);
    }
    // Stray floating dimension text pixels at top (y=2..4) must be stripped automatically!
    setBlack(sideRgba, size, 12, 3);
    setBlack(sideRgba, size, 13, 3);
    setBlack(sideRgba, size, 16, 3);

    const sideMask = extractSilhouetteMaskFromRGBA(sideRgba, size, size, 90);
    expect(sideMask.data[0]).toBe(0);
    expect(sideMask.data[3 * size + 12]).toBe(0); // floating text stripped!
    expect(sideMask.data[17 * size + 15]).toBe(1); // solid body preserved!
    expect(sideMask.bounds.minY).toBeGreaterThanOrEqual(8); // bounds not polluted by y=3 text!

    // 3. Lathe 360° revolved 3D bullet camera (exact AXIS P1488-LE dimensions 134 x 287 x 134 mm)
    const latheGeo = buildLathe3DGeometryFromMask(
      sideMask,
      { width: 0.134, depth: 0.287, height: 0.134 },
      'horizontal',
      32
    );
    latheGeo.computeBoundingBox();
    expect(latheGeo.boundingBox!.max.x - latheGeo.boundingBox!.min.x).toBeCloseTo(0.134, 2);
    expect(latheGeo.boundingBox!.max.z - latheGeo.boundingBox!.min.z).toBeCloseTo(0.287, 2);
    expect(latheGeo.boundingBox!.max.y - latheGeo.boundingBox!.min.y).toBeCloseTo(0.134, 2);
    expect(latheGeo.boundingBox!.min.y).toBeCloseTo(0, 2);

    // 4. Visual Hull 3D intersection with exact AXIS P1488-LE dimensions (134 x 287 x 134 mm)
    const hullGeo = buildVisualHullGeometryFromMasks(
      frontMask,
      sideMask,
      { width: 0.134, depth: 0.287, height: 0.134 },
      24
    );
    hullGeo.computeBoundingBox();
    const bb = hullGeo.boundingBox!;
    expect(hullGeo.attributes.position.count).toBeGreaterThan(100);
    expect(bb.max.x - bb.min.x).toBeCloseTo(0.134, 2);
    expect(bb.max.z - bb.min.z).toBeCloseTo(0.287, 2);
    expect(bb.max.y - bb.min.y).toBeCloseTo(0.134, 2);
    expect(bb.min.y).toBeCloseTo(0, 2);

    // 4. Single-view Extrude mode (plan orientation)
    const extrudeGeo = buildSingleViewExtrudeGeometryFromMask(
      frontMask,
      { width: 0.5, depth: 0.5, height: 0.2 },
      'plan',
      20
    );
    extrudeGeo.computeBoundingBox();
    expect(extrudeGeo.boundingBox!.max.y - extrudeGeo.boundingBox!.min.y).toBeCloseTo(0.2, 2);

    // 5. Auto-detect multiple drawing views on a datasheet (ignoring bottom logo strip) & tighten crop
    const sheetW = 120;
    const sheetH = 80;
    const sheetRgba = new Uint8ClampedArray(sheetW * sheetH * 4).fill(255);
    const drawBlackBox = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const o = (y * sheetW + x) * 4;
          sheetRgba[o] = 15;
          sheetRgba[o + 1] = 15;
          sheetRgba[o + 2] = 15;
          sheetRgba[o + 3] = 255;
        }
      }
    };
    drawBlackBox(18, 28, 44, 52); // Left orthographic view
    drawBlackBox(88, 10, 110, 34); // Top-right 3D isometric view
    drawBlackBox(2, 74, 18, 78); // Bottom-left tiny logo (must be ignored!)

    const detected = detectDrawingViewRegionsFromRGBA(sheetRgba, sheetW, sheetH);
    expect(detected.views.length).toBe(2);
    // Recommended AI crop should automatically pick the top-right 3D isometric view!
    expect(detected.recommendedAiCrop.x).toBeGreaterThan(0.65);
    expect(detected.recommendedAiCrop.y).toBeLessThan(0.25);
    expect(detected.recommendedPrimaryCrop.x).toBeLessThan(0.25);

    // Tightening a loose rough box around the left view snaps cleanly around x=18..44, y=28..52
    const tight = tightenCropRectToInkFromRGBA(sheetRgba, sheetW, sheetH, {
      x: 0.05,
      y: 0.2,
      w: 0.45,
      h: 0.55,
    });
    expect(tight.x).toBeGreaterThan(0.1);
    expect(tight.x + tight.w).toBeLessThan(0.45);
    expect(tight.y).toBeGreaterThan(0.25);
    expect(tight.y + tight.h).toBeLessThan(0.75);
  });

  it('validates AI 3D proxy SSRF allowlists, normalizes Gemini datasheet JSON, and builds dimension-calibrated CAD assemblies', () => {
    // 1. SSRF allowlist checks for GLB download & Fal queue polling
    expect(isAllowedGlbHost('https://tencent-hunyuan3d-2-1.hf.space/file=/tmp/gradio/abc/white_mesh.glb')).toBe(true);
    expect(isAllowedGlbHost('https://v3.fal.media/files/monkey/camera.glb')).toBe(true);
    expect(isAllowedGlbHost('https://assets.meshy.ai/tasks/123/model.glb')).toBe(true);
    expect(isAllowedGlbHost('https://tripo-data.rg1.data.tripo3d.com/out/model.glb')).toBe(true);
    expect(isAllowedGlbHost('http://v3.fal.media/files/model.glb')).toBe(false); // HTTP blocked
    expect(isAllowedGlbHost('https://localhost:8080/secret.glb')).toBe(false); // localhost blocked
    expect(isAllowedGlbHost('https://169.254.169.254/latest/meta-data')).toBe(false); // IP blocked
    expect(isAllowedGlbHost('https://evil.example.com/model.glb')).toBe(false); // unknown host blocked
    expect(isAllowedGlbHost('https://user:pass@v3.fal.media/model.glb')).toBe(false); // credentials blocked

    expect(isAllowedFalQueueUrl('https://queue.fal.run/fal-ai/hunyuan3d/requests/abc/status')).toBe(true);
    expect(isAllowedFalQueueUrl('https://evil.com/fal-ai/status')).toBe(false);

    // 1b. Dynamic Gemini model ranking skips deprecated 2.0 & non-vision models and prefers newest flash
    const ranked = rankGeminiVisionModels([
      'models/gemini-2.0-flash',
      'models/gemini-2.5-flash-tts',
      'models/gemini-2.5-flash',
      'models/gemini-3.0-flash',
      'models/gemini-2.5-pro',
      'models/gemma-3-27b-it',
    ]);
    expect(ranked[0]).toBe('gemini-3.0-flash');
    expect(ranked).toContain('gemini-2.5-flash');
    expect(ranked).not.toContain('gemini-2.0-flash');
    expect(ranked).not.toContain('gemini-2.5-flash-tts');

    // 2. Gemini datasheet normalization
    const analysis = normalizeGeminiAnalysis({
      name: 'AXIS P1488-LE Bullet Camera',
      category: 'office',
      widthMm: 134,
      depthMm: 287,
      heightMm: 134,
      defaultPriceVnd: 18500000,
      defaultColor: '#E2E8F0',
      summary: 'Camera thân trụ AXIS P1488-LE kích thước Ø134 × 287 mm.',
      perspectiveCrop: { x: 0.78, y: 0.08, w: 0.16, h: 0.28 },
      cadParts: [
        {
          label: 'Mounting Flange',
          shape: 'cylinder',
          axis: 'z',
          xMm: 0,
          yMm: 67,
          zMm: -124,
          wMm: 134,
          hMm: 134,
          dMm: 38,
          color: '#E2E8F0',
        },
        {
          label: 'Bracket Neck',
          shape: 'frustum',
          axis: 'z',
          topRatio: 0.78,
          xMm: 0,
          yMm: 67,
          zMm: -65,
          wMm: 46,
          hMm: 46,
          dMm: 82,
          color: '#CBD5E1',
        },
        {
          label: 'Camera Barrel',
          shape: 'frustum',
          axis: 'z',
          topRatio: 1.12,
          xMm: 0,
          yMm: 67,
          zMm: 50,
          wMm: 96,
          hMm: 96,
          dMm: 151,
          color: '#F1F5F9',
        },
        {
          label: 'Curved Sunshield Visor',
          shape: 'half_cylinder',
          axis: 'z',
          xMm: 0,
          yMm: 100,
          zMm: 62,
          wMm: 102,
          hMm: 42,
          dMm: 162,
          color: '#F8FAFC',
        },
        {
          label: 'Optical Lens',
          shape: 'cylinder',
          axis: 'z',
          xMm: 0,
          yMm: 67,
          zMm: 127,
          wMm: 72,
          hMm: 72,
          dMm: 8,
          color: '#0F172A',
          roughness: 0.1,
          metalness: 0.85,
        },
      ],
    });

    expect(analysis.name).toBe('AXIS P1488-LE Bullet Camera');
    expect(analysis.widthMm).toBe(134);
    expect(analysis.depthMm).toBe(287);
    expect(analysis.cadParts.length).toBe(5);
    expect(analysis.perspectiveCrop?.x).toBeCloseTo(0.78, 2);

    // 3. Parametric CAD group normalized to exact AXIS P1488-LE real-world meters (0.134 x 0.287 x 0.134)
    const group = buildParametricGroupFromGeminiParts(analysis.cadParts, {
      width: 0.134,
      depth: 0.287,
      height: 0.134,
    });
    const box = new THREE.Box3().setFromObject(group);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    expect(size.x).toBeCloseTo(0.134, 2);
    expect(size.z).toBeCloseTo(0.287, 2);
    expect(size.y).toBeCloseTo(0.134, 2);
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(center.x).toBeCloseTo(0, 2);
    expect(center.z).toBeCloseTo(0, 2);

    // 4. Auto provider failover chain skips exhausted providers & includes keyed fallbacks
    expect(isQuotaOrTokenExhaustedError('User is locked. Reason: Exhausted balance.')).toBe(true);
    expect(isQuotaOrTokenExhaustedError('HTTP 429 rate limit exceeded')).toBe(true);
    expect(isQuotaOrTokenExhaustedError('Invalid image format')).toBe(false);

    const autoChain = buildAutoProviderChain(
      {
        geminiKey: '',
        provider: 'auto',
        providerKeys: {
          hf_hunyuan_shape: '',
          hf_hunyuan2_shape: '',
          hf_hunyuan_textured: '',
          fal_hunyuan: 'fal_test_key',
          fal_trellis: 'fal_test_key',
          tripo: 'tsk_test_key',
          meshy: '',
        },
      },
      new Set(['hf_hunyuan_shape', 'fal_hunyuan'])
    );
    // Exhausted hf_hunyuan_shape & fal_hunyuan must be skipped in favor of healthy backups!
    expect(autoChain[0]).toBe('hf_hunyuan2_shape');
    expect(autoChain).toContain('tripo');
    expect(autoChain).toContain('fal_trellis');
    expect(autoChain).not.toContain('hf_hunyuan_shape');
    expect(autoChain).not.toContain('fal_hunyuan');
    expect(autoChain).not.toContain('meshy'); // no key provided
  });

  it('extracts parametric walls and closed rooms from raster floorplan images (light & dark backgrounds) and Gemini floorplan JSON', () => {
    // 1. Light background 240x160 image with 2-room rectangle drawn in thick dark walls (6px)
    const w = 240;
    const h = 160;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 250;
      rgba[i * 4 + 1] = 250;
      rgba[i * 4 + 2] = 250;
      rgba[i * 4 + 3] = 255;
    }
    const paintRect = (x0: number, y0: number, x1: number, y1: number, r = 15, g = 15, b = 15) => {
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
          const idx = (y * w + x) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
        }
      }
    };
    // Outer rectangle: x=[30..210], y=[25..135] + interior divider at x=120
    paintRect(30, 25, 210, 31);
    paintRect(30, 129, 210, 135);
    paintRect(30, 25, 36, 135);
    paintRect(204, 25, 210, 135);
    paintRect(117, 25, 123, 135);

    const imgRes = extractFloorplanFromImageRGBA(rgba, w, h, {
      style: 'auto',
      targetWidthMeters: 12.0,
      wallHeight: 2.8,
    });
    expect(imgRes.invertedBackground).toBe(false);
    expect(imgRes.walls.length).toBeGreaterThanOrEqual(5);
    expect(imgRes.rooms.length).toBe(2);
    const totalRoomArea = imgRes.rooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0);
    expect(totalRoomArea).toBeGreaterThan(35);
    expect(totalRoomArea).toBeLessThan(60);

    // 2. Dark AutoCAD screenshot background with bright white walls
    const darkRgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      darkRgba[i * 4] = 20;
      darkRgba[i * 4 + 1] = 24;
      darkRgba[i * 4 + 2] = 32;
      darkRgba[i * 4 + 3] = 255;
    }
    const paintDarkWall = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
          const idx = (y * w + x) * 4;
          darkRgba[idx] = 245;
          darkRgba[idx + 1] = 245;
          darkRgba[idx + 2] = 245;
        }
      }
    };
    paintDarkWall(30, 30, 210, 35);
    paintDarkWall(30, 125, 210, 130);
    paintDarkWall(30, 30, 35, 130);
    paintDarkWall(205, 30, 210, 130);

    const darkRes = extractFloorplanFromImageRGBA(darkRgba, w, h, {
      style: 'filled',
      targetWidthMeters: 10.0,
    });
    expect(darkRes.invertedBackground).toBe(true);
    expect(darkRes.walls.length).toBeGreaterThanOrEqual(4);
    expect(darkRes.rooms.length).toBe(1);

    // 3. Gemini Vision floorplan JSON normalization + conversion to named rooms & wall openings
    const geminiPlan = normalizeGeminiFloorplanAnalysis({
      widthMeters: 10,
      summary: 'Mặt bằng 2 phòng.',
      walls: [
        { x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.1, thicknessM: 0.2 },
        { x1: 0.9, y1: 0.1, x2: 0.9, y2: 0.9, thicknessM: 0.2 },
        { x1: 0.9, y1: 0.9, x2: 0.1, y2: 0.9, thicknessM: 0.2 },
        { x1: 0.1, y1: 0.9, x2: 0.1, y2: 0.1, thicknessM: 0.2 },
        { x1: 0.5, y1: 0.1, x2: 0.5, y2: 0.9, thicknessM: 0.11 },
      ],
      openings: [
        { type: 'door', x: 0.5, y: 0.5, widthM: 0.9 },
        { type: 'window', x: 0.3, y: 0.1, widthM: 1.5 },
      ],
      roomLabels: [
        { name: 'Phòng khách', x: 0.3, y: 0.5 },
        { name: 'Phòng ngủ', x: 0.7, y: 0.5 },
      ],
    });
    const builtGemini = buildFloorplanFromGeminiAnalysis(geminiPlan, 1.0, {
      targetWidthMeters: 10,
      wallHeight: 3.0,
    });
    expect(builtGemini.walls.length).toBe(5);
    expect(builtGemini.rooms.length).toBe(2);
    expect(builtGemini.rooms.map((r) => r.name).sort()).toEqual(['Phòng khách', 'Phòng ngủ']);
    expect(builtGemini.openings.length).toBe(2);
  });

  it('extracts openings (90-deg door arcs & layers), columns, and merges/creates floors via applyImportedFloorplan', () => {
    const sample = createSampleApartmentProject();
    const exportedDxf = exportFloorToDXF(sample, sample.floors[0]);
    const parsedDoc = parseDxfText(exportedDxf);

    expect(isLikelyFloorplanDxf(parsedDoc)).toBe(true);
    const archLayers = selectDefaultFloorplanLayers(parsedDoc.layers);
    expect(archLayers).not.toContain('KUBO_DIM');
    expect(archLayers).not.toContain('KUBO_FURNITURE');

    const extractedAll = extractFloorplanFromDxf(parsedDoc, {
      unitOverride: 'auto',
      selectedLayers: new Set(archLayers),
      mergeDoubleWalls: true,
      extractOpeningsAndStructures: true,
    });
    expect(extractedAll.walls.length).toBe(6);
    expect(extractedAll.rooms.length).toBe(3);
    expect(extractedAll.openings.length).toBeGreaterThanOrEqual(sample.floors[0].openings.length);

    // Also verify 90-degree AutoCAD ARC door-swing detection
    const arcDxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LINE', '8', 'A-WALL', '10', '0', '20', '0', '11', '6', '21', '0',
      '0', 'LINE', '8', 'A-WALL', '10', '6', '20', '0', '11', '6', '21', '4',
      '0', 'LINE', '8', 'A-WALL', '10', '6', '20', '4', '11', '0', '21', '4',
      '0', 'LINE', '8', 'A-WALL', '10', '0', '20', '4', '11', '0', '21', '0',
      // 90-deg door arc hinged at (2, 0), radius 0.9m, start 0 deg -> end 90 deg
      '0', 'ARC', '8', 'A-DOOR', '10', '2', '20', '0', '40', '0.9', '50', '0', '51', '90',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');
    const arcDoc = parseDxfText(arcDxf);
    const arcExtracted = extractFloorplanFromDxf(arcDoc, { unitOverride: 'm' });
    expect(arcExtracted.walls.length).toBe(4);
    expect(arcExtracted.openings.length).toBe(1);
    expect(arcExtracted.openings[0].type).toBe('door');
    expect(arcExtracted.openings[0].width).toBeCloseTo(0.9, 2);

    // Test store applyImportedFloorplan: replace + new_floor
    useKuboStore.getState().createBlankProject();
    useKuboStore.getState().applyImportedFloorplan({
      walls: arcExtracted.walls,
      openings: arcExtracted.openings,
      rooms: arcExtracted.rooms,
      label: 'Tầng 1 CAD',
      targetMode: 'replace',
    });
    expect(useKuboStore.getState().project.floors.length).toBe(1);
    expect(useKuboStore.getState().project.floors[0].walls.length).toBe(4);
    expect(useKuboStore.getState().project.floors[0].openings.length).toBe(1);

    useKuboStore.getState().applyImportedFloorplan({
      walls: extractedAll.walls,
      openings: extractedAll.openings,
      rooms: extractedAll.rooms,
      label: 'Tầng 2 Import',
      targetMode: 'new_floor',
    });
    expect(useKuboStore.getState().project.floors.length).toBe(2);
    expect(useKuboStore.getState().activeFloorIndex).toBe(1);
    expect(useKuboStore.getState().project.floors[1].walls.length).toBe(6);
  });

  it('handles real-world floorplan image challenges (colored floors + doorway gaps) and split-face AutoCAD DXF walls + TEXT room names', () => {
    // 1. Brochure-style floorplan image: warm wooden floor fill (#D4A373) + black walls + 0.9m doorway gap in divider wall
    const w = 240;
    const h = 160;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 252;
      rgba[i * 4 + 1] = 252;
      rgba[i * 4 + 2] = 252;
      rgba[i * 4 + 3] = 255;
    }
    const fillBox = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
          const idx = (y * w + x) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
        }
      }
    };
    // Colored wood floor inside apartment (should NOT become walls!)
    fillBox(35, 30, 205, 130, 208, 162, 114);
    // Dark structural walls (outer rectangle + interior divider with a 18px (~0.9m) doorway gap at y=68..86)
    fillBox(30, 25, 210, 31, 20, 20, 20);
    fillBox(30, 129, 210, 135, 20, 20, 20);
    fillBox(30, 25, 36, 135, 20, 20, 20);
    fillBox(204, 25, 210, 135, 20, 20, 20);
    fillBox(117, 25, 123, 66, 20, 20, 20);
    fillBox(117, 86, 123, 135, 20, 20, 20);

    const brochureRes = extractFloorplanFromImageRGBA(rgba, w, h, {
      style: 'filled',
      ignoreColoredFills: true,
      detectDoorGaps: true,
      targetWidthMeters: 12.0,
      wallHeight: 2.8,
    });
    expect(brochureRes.rooms.length).toBe(2);
    expect(brochureRes.openings.length).toBeGreaterThanOrEqual(1);
    expect(brochureRes.openings[0].type).toBe('door');

    // 2. Gemini 0..1000 integer grounding scale auto-normalization
    const geminiInt = normalizeGeminiFloorplanAnalysis({
      widthMeters: 10,
      walls: [
        { x1: 100, y1: 100, x2: 900, y2: 100, thicknessM: 0.2 },
        { x1: 900, y1: 100, x2: 900, y2: 700, thicknessM: 0.2 },
      ],
      openings: [{ type: 'door', x: 500, y: 100, widthM: 0.9 }],
      roomLabels: [{ name: 'Phòng khách', x: 500, y: 400 }],
    });
    expect(geminiInt.walls[0].x1).toBeCloseTo(0.1, 3);
    expect(geminiInt.walls[0].x2).toBeCloseTo(0.9, 3);
    expect(geminiInt.openings[0].x).toBeCloseTo(0.5, 3);

    // 3. Real-world AutoCAD DXF: 10m continuous outer wall + 2 split inner wall faces (200mm thick)
    //    + interior T-junction partition with a 0.9m doorway gap containing a 90-deg ARC + TEXT/MTEXT room labels!
    const realCadDxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      // North exterior wall: continuous 10m outer face at y=6.0, split inner faces at y=5.8 (left 0.2..4.9, right 5.1..9.8)
      '0', 'LINE', '8', 'A-WALL', '10', '0', '20', '6.0', '11', '10.0', '21', '6.0',
      '0', 'LINE', '8', 'A-WALL', '10', '0.2', '20', '5.8', '11', '4.9', '21', '5.8',
      '0', 'LINE', '8', 'A-WALL', '10', '5.1', '20', '5.8', '11', '9.8', '21', '5.8',
      // South exterior wall: continuous 10m outer face at y=0.0, split inner faces at y=0.2
      '0', 'LINE', '8', 'A-WALL', '10', '0', '20', '0.0', '11', '10.0', '21', '0.0',
      '0', 'LINE', '8', 'A-WALL', '10', '0.2', '20', '0.2', '11', '4.9', '21', '0.2',
      '0', 'LINE', '8', 'A-WALL', '10', '5.1', '20', '0.2', '11', '9.8', '21', '0.2',
      // West exterior wall (200mm thick)
      '0', 'LINE', '8', 'A-WALL', '10', '0.0', '20', '0.0', '11', '0.0', '21', '6.0',
      '0', 'LINE', '8', 'A-WALL', '10', '0.2', '20', '0.2', '11', '0.2', '21', '5.8',
      // East exterior wall (200mm thick)
      '0', 'LINE', '8', 'A-WALL', '10', '10.0', '20', '0.0', '11', '10.0', '21', '6.0',
      '0', 'LINE', '8', 'A-WALL', '10', '9.8', '20', '0.2', '11', '9.8', '21', '5.8',
      // Interior partition at x=5.0 (200mm thick: x=4.9 & x=5.1) with 0.9m doorway gap at y=2.5..3.4!
      '0', 'LINE', '8', 'A-WALL', '10', '4.9', '20', '0.2', '11', '4.9', '21', '2.5',
      '0', 'LINE', '8', 'A-WALL', '10', '5.1', '20', '0.2', '11', '5.1', '21', '2.5',
      '0', 'LINE', '8', 'A-WALL', '10', '4.9', '20', '3.4', '11', '4.9', '21', '5.8',
      '0', 'LINE', '8', 'A-WALL', '10', '5.1', '20', '3.4', '11', '5.1', '21', '5.8',
      // 90-deg door swing ARC inside the 0.9m partition gap (center at (5.0, 2.5), radius 0.9)
      '0', 'ARC', '8', 'A-DOOR', '10', '5.0', '20', '2.5', '40', '0.9', '50', '0', '51', '90',
      // Room labels via TEXT and MTEXT
      '0', 'TEXT', '8', 'A-TEXT', '10', '2.5', '20', '3.0', '40', '0.25', '1', 'PHONG KHACH',
      '0', 'MTEXT', '8', 'A-TEXT', '10', '7.5', '20', '3.0', '40', '0.25', '1', '{\\fArial|b1;PHONG NGU 1}',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const realDoc = parseDxfText(realCadDxf);
    expect(realDoc.texts.length).toBe(2);
    expect(realDoc.texts[1].text).toBe('PHONG NGU 1');

    const realExtracted = extractFloorplanFromDxf(realDoc, {
      unitOverride: 'm',
      mergeDoubleWalls: true,
      extractOpeningsAndStructures: true,
    });
    expect(realExtracted.rooms.length).toBe(2);
    expect(realExtracted.rooms.map((r) => r.name).sort()).toEqual(['PHONG KHACH', 'PHONG NGU 1']);
    expect(realExtracted.openings.length).toBe(1);
    expect(realExtracted.openings[0].type).toBe('door');
    expect(realExtracted.openings[0].width).toBeCloseTo(0.9, 1);
  });

  it('builds all 7 door variants, 6 window variants, 6 ceiling assemblies, and supports low-ceiling enclosed rooms inside a tall warehouse', () => {
    // 1. Every door & window variant produces valid non-empty 3D geometry
    for (const preset of DOOR_PRESETS) {
      const grp = buildOpening3DGroup(
        {
          id: `test-d-${preset.id}`,
          wallId: 'w-test',
          type: preset.id === 'arch' ? 'arch' : 'door',
          variant: preset.id,
          offsetFromStart: 2.5,
          width: preset.defaultWidth,
          height: preset.defaultHeight,
          sillHeight: 0,
        },
        0.2,
        { isActiveFloor: true }
      );
      const bb = new THREE.Box3().setFromObject(grp);
      expect(bb.isEmpty()).toBe(false);
    }

    for (const preset of WINDOW_PRESETS) {
      const grp = buildOpening3DGroup(
        {
          id: `test-w-${preset.id}`,
          wallId: 'w-test',
          type: 'window',
          variant: preset.id,
          offsetFromStart: 2.5,
          width: preset.defaultWidth,
          height: preset.defaultHeight,
          sillHeight: preset.defaultSillHeight,
        },
        0.2,
        { isActiveFloor: true }
      );
      const bb = new THREE.Box3().setFromObject(grp);
      expect(bb.isEmpty()).toBe(false);
    }

    // 2. Every non-empty ceiling type produces valid 3D geometry at target elevation
    const testPoly = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 4 },
      { x: 0, y: 4 },
    ];
    for (const cp of CEILING_PRESETS) {
      if (cp.id === 'none') continue;
      const ceilGrp = buildCeilingAssembly3D(testPoly, cp.id, 3.2, { opacity: 1 });
      expect(ceilGrp).not.toBeNull();
      const bb = new THREE.Box3().setFromObject(ceilGrp!);
      expect(bb.isEmpty()).toBe(false);
      expect(bb.max.y).toBeGreaterThanOrEqual(3.2);
    }

    // 3. Warehouse (16m × 10m, 6.5m tall walls + pitched_metal roof) with enclosed 4m × 3m office (2.8m walls & ceiling)
    const store = useKuboStore.getState();
    store.createBlankProject({ name: 'Nhà kho A1', ceilingHeight: 6.5 });
    useKuboStore.getState().updateFloorMeta(0, { ceilingType: 'pitched_metal' });
    useKuboStore.getState().setDefaultDrawWallHeight(null);

    // Draw 16m × 10m warehouse outer shell (6.5m tall)
    expect(useKuboStore.getState().addRectangularRoom({ x: 0, y: 0 }, { x: 16, y: 10 })).toBe(true);

    // Place a 3.0m × 3.2m industrial roller door & a high warehouse louver window on the 16m outer wall
    const warehouseFloor1 = useKuboStore.getState().project.floors[0];
    const outerWall = warehouseFloor1.walls[0];
    expect(outerWall.height).toBeCloseTo(6.5, 2);

    const roller = useKuboStore.getState().addOpening(outerWall.id, 'door', 8.0, { variant: 'roller' });
    expect(roller).not.toBeNull();
    expect(roller!.variant).toBe('roller');
    expect(roller!.width).toBeCloseTo(3.0, 2);
    expect(roller!.height).toBeCloseTo(3.2, 2);

    const louver = useKuboStore.getState().addOpening(outerWall.id, 'window', 3.0, { variant: 'louver' });
    expect(louver).not.toBeNull();
    expect(louver!.variant).toBe('louver');

    // Draw an interior 4m × 3m enclosed office room at lower height (2.8m) inside the 6.5m warehouse
    useKuboStore.getState().setDefaultDrawWallHeight(2.8);
    expect(useKuboStore.getState().addRectangularRoom({ x: 2, y: 2 }, { x: 6, y: 5 })).toBe(true);

    const floorAfter = useKuboStore.getState().project.floors[0];
    expect(floorAfter.rooms.length).toBe(2);

    const warehouseRoomIdx = floorAfter.rooms.findIndex((r) => polygonArea(r.polygon) > 100);
    const officeRoomIdx = floorAfter.rooms.findIndex((r) => polygonArea(r.polygon) < 20);
    expect(warehouseRoomIdx).toBeGreaterThanOrEqual(0);
    expect(officeRoomIdx).toBeGreaterThanOrEqual(0);

    // Interior office is nested inside the warehouse (depth 1 vs 0) and auto-assigned 2.8m flat gypsum ceiling
    expect(computeRoomNestingDepth(warehouseRoomIdx, floorAfter.rooms)).toBe(0);
    expect(computeRoomNestingDepth(officeRoomIdx, floorAfter.rooms)).toBe(1);
    const officeRoom = floorAfter.rooms[officeRoomIdx];
    expect(officeRoom.ceilingType).toBe('flat_gypsum');
    expect(officeRoom.ceilingHeight).toBeCloseTo(2.8, 2);

    // Sync interior office walls to 3.0m -> only the 4 office walls change; 6.5m outer warehouse walls remain intact!
    const syncedCount = useKuboStore.getState().syncRoomWallsHeight(officeRoom.id, 3.0);
    expect(syncedCount).toBe(4);
    const floorSynced = useKuboStore.getState().project.floors[0];
    const tallWalls = floorSynced.walls.filter((w) => Math.abs(w.height - 6.5) < 0.05);
    const lowWalls = floorSynced.walls.filter((w) => Math.abs(w.height - 3.0) < 0.05);
    expect(tallWalls.length).toBe(4);
    expect(lowWalls.length).toBe(4);

    // Overarching warehouse roof 3D builds cleanly
    const roofGrp = buildFloorRoof3DGroup(floorSynced, { opacity: 0.25 });
    expect(roofGrp).not.toBeNull();
    expect(new THREE.Box3().setFromObject(roofGrp!).isEmpty()).toBe(false);

    // BOQ totals ceiling area = 160m² warehouse pitched roof + 12m² enclosed office ceiling = 172m²
    const boq = calculateFloorBOQ(floorSynced, useKuboStore.getState().project.materials);
    expect(boq.totalCeilingArea).toBeCloseTo(172, 1);
    expect(boq.lineItems.some((item) => item.id === 'boq-ceiling')).toBe(true);

    // Reset defaultDrawWallHeight cleanly
    useKuboStore.getState().setDefaultDrawWallHeight(null);
  });

  it('raycasts live AR camera poses to floor & scanned walls, samples video edges, and transfers closed room into 3D studio', () => {
    const pose: ArCameraPose = {
      x: 0,
      y: 1.5,
      z: 0,
      yawRad: 0, // Looking North (-Z)
      pitchRad: -Math.PI / 6, // 30 deg downward -> hits floor at d = 1.5 / tan(30°) = 2.598m
      rollRad: 0,
      fovDeg: 62,
    };

    // 1. Exact floor-plane raycast math
    const floorHit = raycastPoseToFloorPlane(pose, 16 / 10);
    expect(floorHit.hit).toBe(true);
    expect(floorHit.point).not.toBeNull();
    expect(floorHit.point!.x).toBeCloseTo(0, 2);
    expect(floorHit.point!.y).toBeCloseTo(-2.598, 1);
    expect(floorHit.distanceM).toBeCloseTo(2.598, 1);

    // Looking above horizon returns hit: false with 'look_down' guidance
    const skyHit = raycastPoseToFloorPlane({ ...pose, pitchRad: 0.2 }, 16 / 10);
    expect(skyHit.hit).toBe(false);
    expect(skyHit.reason).toBe('look_down');

    // 2. Build a 4-wall room live by sweeping corners, snapping magnetically on the 4th corner to close the loop
    let arSession = createInitialArSession();
    const corners = [
      { x: -2.0, y: -3.0 },
      { x: 2.0, y: -3.0 },
      { x: 2.0, y: 1.0 },
      { x: -2.0, y: 1.0 },
    ];
    for (const c of corners) {
      arSession = appendCornerToArSession(arSession, c, { ceilingHeight: 3.0 }).next;
    }
    // Aiming near Corner #1 snaps magnetically and closes the room loop!
    const snapClose = raycastPoseToFloorPlane(
      { ...pose, x: -2.0, z: -0.4, yawRad: 0, pitchRad: -Math.atan2(1.5, 2.55) },
      16 / 10,
      {
        chainStart: arSession.chainStart,
        chainSegmentCount: arSession.chainSegmentCount,
        snapToleranceM: 0.45,
      }
    );
    expect(snapClose.hit).toBe(true);
    expect(snapClose.closesLoop).toBe(true);
    const closedRes = appendCornerToArSession(arSession, snapClose.point!, {
      ceilingHeight: 3.0,
      closesLoop: snapClose.closesLoop,
    });
    arSession = closedRes.next;
    expect(closedRes.closedRoom).toBe(true);
    expect(arSession.walls.length).toBe(4);
    expect(arSession.activeAnchor).toBeNull();

    // 3. Aim at the North scanned wall (y = -3.0) to place a 3D Door in AR
    const wallHit = raycastPoseToScannedWall(
      { ...pose, x: 0, y: 1.5, z: 0, yawRad: 0, pitchRad: -0.05 },
      16 / 10,
      arSession.walls
    );
    expect(wallHit).not.toBeNull();
    expect(wallHit!.wall.id).toBe(arSession.walls[0].id);
    expect(wallHit!.offsetFromStart).toBeCloseTo(2.0, 1);

    const arOpenings = [
      {
        id: 'ar-op-door-1',
        wallId: wallHit!.wall.id,
        type: 'door' as const,
        offsetFromStart: wallHit!.offsetFromStart,
        width: 0.9,
        height: 2.15,
        sillHeight: 0,
      },
    ];

    // 4. Sample live camera RGBA frame structural edges into 3D LiDAR-like scan points
    const vw = 64;
    const vh = 40;
    const frame = new Uint8ClampedArray(vw * vh * 4).fill(230);
    // Draw a crisp dark vertical wall edge down the center of the camera frame
    for (let y = 4; y < vh - 4; y++) {
      for (let x = 28; x <= 34; x++) {
        const idx = (y * vw + x) * 4;
        frame[idx] = 20;
        frame[idx + 1] = 20;
        frame[idx + 2] = 20;
      }
    }
    const cloudPts = sampleVideoEdgesTo3DPoints(frame, vw, vh, { ...pose, pitchRad: -0.1 }, arSession.walls);
    expect(cloudPts.length).toBeGreaterThan(5);
    expect(cloudPts.some((p) => p.confidence === 1.0)).toBe(true);

    // 5. Convert AR scan session -> normalize -> transfer into Kubo 3D studio store
    const payload = buildRawScanPayloadFromArSession(arSession.walls, arOpenings, 3.0);
    expect(payload).not.toBeNull();
    const norm = normalizeRoomScan(payload!);
    expect(norm.walls.length).toBe(4);
    expect(norm.rooms.length).toBe(1);
    expect(norm.openings.length).toBe(1);
    expect(polygonArea(norm.rooms[0].polygon)).toBeCloseTo(16.0, 1);

    useKuboStore.getState().setViewMode('2d');
    useKuboStore.getState().applyNormalizedScan(norm, payload!.label);
    const stateAfter = useKuboStore.getState();
    expect(stateAfter.project.floors[0].walls.length).toBe(4);
    expect(stateAfter.project.floors[0].rooms.length).toBe(1);
    expect(stateAfter.project.floors[0].openings.length).toBe(1);
    expect(stateAfter.viewMode).not.toBe('2d'); // Automatically reveals 3D space!
  });
});
