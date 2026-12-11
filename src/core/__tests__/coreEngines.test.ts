import { describe, expect, it } from 'vitest';
import { createSampleApartmentProject } from '../schema/kuboSchema';
import {
  computeWallSolidBoxes,
  detectClosedRooms,
  polygonArea,
} from '../geometry/geometryEngine';
import { calculateFloorBOQ, exportBOQToCSV } from '../boq/boqEngine';
import { exportFloorToDXF } from '../export/dxfExporter';
import {
  normalizeRoomScan,
  parseUploadedScanJson,
  SAMPLE_RAW_SCANS,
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
    const lRoomSample = SAMPLE_RAW_SCANS[0].payload;
    const result = normalizeRoomScan(lRoomSample);

    expect(result.walls.length).toBe(6);
    expect(result.openings.length).toBe(3); // 1 door + 2 windows re-projected onto rectified walls
    expect(result.rooms.length).toBe(1); // watertight L-shaped room detected!
    expect(result.stats.rectifiedWallCount).toBe(6);
    expect(result.stats.closedCornerClusters).toBe(6);
    expect(polygonArea(result.rooms[0].polygon)).toBeGreaterThan(25);
  });

  it('normalizes ARCore 4-corner polygon scan and parses native Apple CapturedRoom 4x4 transform JSON', () => {
    const arCoreSample = SAMPLE_RAW_SCANS[2].payload;
    const arRes = normalizeRoomScan(arCoreSample);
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
});
