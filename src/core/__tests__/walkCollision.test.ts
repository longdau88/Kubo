import { describe, expect, it } from 'vitest';
import type { FloorLevel } from '../schema/kuboSchema';
import {
  findWalkSpawnPoint,
  getWalkSurfaceElevation,
  isWalkPositionBlocked,
} from '../geometry/walkCollision';

function makeFloor(): FloorLevel {
  return {
    id: 'floor-test',
    name: 'Test floor',
    elevation: 0,
    defaultCeilingHeight: 3,
    walls: [],
    openings: [],
    rooms: [],
    pins: [],
  };
}

describe('walk collision', () => {
  it('allows selecting an outdoor spawn point when no rooms exist', () => {
    const floor = makeFloor();
    const spawn = findWalkSpawnPoint(floor, 0, { x: 30, y: -18 }, new Set());

    expect(spawn).toEqual({ x: 30, z: -18, floorY: 0 });
  });

  it('keeps the walker out of furniture and low cable trays', () => {
    const floor = makeFloor();
    floor.furniture = [
      {
        id: 'cabinet',
        presetId: 'server_rack_42u',
        name: 'Cabinet',
        category: 'mep_server',
        position: { x: 0, y: 0 },
        width: 0.8,
        depth: 0.8,
        height: 2,
        rotation: 0,
        color: '#333333',
        unitPrice: 0,
        phase: 'existing',
      },
    ];

    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(true);

    floor.furniture = [];
    floor.cableTrays = [
      {
        id: 'low-tray',
        type: 'underfloor_duct',
        name: 'Low tray',
        points: [{ x: -1, y: 0 }, { x: 1, y: 0 }],
        width: 0.2,
        height: 0.1,
        elevation: 1.5,
        color: '#f59e0b',
        unitPricePerMeter: 0,
        phase: 'existing',
      },
    ];
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(true);

    floor.cableTrays[0].elevation = 2.2;
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(false);
    expect(isWalkPositionBlocked(floor, 3.2, 0, 0, 3.2, new Set())).toBe(false);
  });

  it('only lets the walker pass through a door when it is open', () => {
    const floor = makeFloor();
    floor.walls = [
      {
        id: 'wall',
        start: { x: -2, y: 0 },
        end: { x: 2, y: 0 },
        thickness: 0.15,
        height: 2.8,
        phase: 'existing',
        materialId: 'mat-paint-white',
        captureSource: 'manual',
      },
    ];
    floor.openings = [
      {
        id: 'door',
        wallId: 'wall',
        type: 'door',
        variant: 'single',
        offsetFromStart: 2,
        width: 0.9,
        height: 2.1,
        sillHeight: 0,
      },
    ];

    expect(isWalkPositionBlocked(floor, 0, 0, 0.1, 0, new Set())).toBe(true);
    expect(isWalkPositionBlocked(floor, 0, 0, 0.1, 0, new Set(['door']))).toBe(false);
  });

  it('allows stepping up and down onto raised floors within the configured maximum', () => {
    const floor = makeFloor();
    floor.raisedFloors = [
      {
        id: 'raised-zone',
        name: 'Raised floor',
        polygon: [
          { x: -1, y: -1 },
          { x: 1, y: -1 },
          { x: 1, y: 1 },
          { x: -1, y: 1 },
        ],
        height: 0.45,
        tileSize: 0.6,
        color: '#999999',
        unitPricePerM2: 0,
        phase: 'existing',
      },
    ];

    expect(getWalkSurfaceElevation(floor, 0, 0, 0)).toBeCloseTo(0.45);
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(false);
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0.45, new Set())).toBe(false);

    floor.raisedFloors[0].height = 1.2;
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(false);
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 1.2, new Set())).toBe(false);
    expect(isWalkPositionBlocked(floor, 0, 2, 0, 1.2, new Set())).toBe(false);

    floor.raisedFloors[0].height = 1.21;
    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(true);
  });

  it('checks obstacles against the raised surface when stepping onto it', () => {
    const floor = makeFloor();
    floor.raisedFloors = [
      {
        id: 'raised-zone',
        name: 'Raised floor',
        polygon: [
          { x: -1, y: -1 },
          { x: 1, y: -1 },
          { x: 1, y: 1 },
          { x: -1, y: 1 },
        ],
        height: 0.45,
        tileSize: 0.6,
        color: '#999999',
        unitPricePerM2: 0,
        phase: 'existing',
      },
    ];
    floor.cableTrays = [
      {
        id: 'underfloor-tray',
        type: 'underfloor_duct',
        name: 'Underfloor tray',
        points: [{ x: -1, y: 0 }, { x: 1, y: 0 }],
        width: 0.2,
        height: 0.1,
        elevation: 0.05,
        color: '#f59e0b',
        unitPricePerMeter: 0,
        phase: 'existing',
      },
    ];

    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(false);
  });

  it('blocks walking through a downward vertical cable-tray riser', () => {
    const floor = makeFloor();
    floor.cableTrays = [
      {
        id: 'down-riser',
        type: 'power_trunk',
        name: 'Downward riser',
        points: [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ],
        points3D: [
          { x: 0, y: 0, z: 2.4 },
          { x: 0, y: 0, z: 0.1 },
        ],
        width: 0.2,
        height: 0.1,
        elevation: 2.4,
        color: '#ef4444',
        unitPricePerMeter: 0,
        phase: 'new',
      },
    ];

    expect(isWalkPositionBlocked(floor, 0, 0, 0, 0, new Set())).toBe(true);
    expect(isWalkPositionBlocked(floor, 0, 1.5, 0, 0, new Set())).toBe(false);
  });
});
