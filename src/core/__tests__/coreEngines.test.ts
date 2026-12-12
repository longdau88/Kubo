import { describe, expect, it } from 'vitest';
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
  detectModelFormat,
  parseCustomModelBuffer,
  registerParsedCustomModel,
} from '../models/customModelLoader';
import {
  extractFloorplanFromDxf,
  parseDxfText,
  selectDefaultItemLayers,
} from '../models/dxfImporter';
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
});
