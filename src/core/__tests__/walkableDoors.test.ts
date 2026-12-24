import { describe, expect, it } from 'vitest';
import type { Object3D } from 'three';
import type { FurnitureElement, OpeningElement } from '../schema/kuboSchema';
import { buildOpening3DGroup } from '../architecture/openingAndCeiling3DBuilder';
import { buildFurniture3DGroup } from '../furniture/furniture3DBuilder';

function makeFurniture(presetId: FurnitureElement['presetId']): FurnitureElement {
  return {
    id: 'cabinet-test',
    presetId,
    name: 'Test cabinet',
    category: 'mep_server',
    position: { x: 0, y: 0 },
    width: 0.6,
    depth: 1,
    height: 2,
    rotation: 0,
    color: '#334155',
    unitPrice: 0,
    phase: 'existing',
  };
}

function findWalkDoors(root: Object3D): Object3D[] {
  const doors: Object3D[] = [];
  root.traverse((object) => {
    if (
      typeof object.userData.walkDoorId === 'string' &&
      typeof object.userData.walkDoorMechanism === 'string'
    ) {
      doors.push(object);
    }
  });
  return doors;
}

describe('walkable doors', () => {
  it('builds two independently identified, initially closed rack doors', () => {
    const rack = buildFurniture3DGroup(makeFurniture('server_rack_42u'), { isActiveFloor: true });
    const doors = findWalkDoors(rack);

    expect(doors.map((door) => door.userData.walkDoorId)).toEqual([
      'furniture:cabinet-test:front',
      'furniture:cabinet-test:rear',
    ]);
    expect(doors.map((door) => door.rotation.y)).toEqual([0, 0]);
  });

  it('builds operable front doors on electrical cabinets', () => {
    const panel = buildFurniture3DGroup(makeFurniture('electrical_panel'), { isActiveFloor: true });
    const doors = findWalkDoors(panel);

    expect(doors.map((door) => door.userData.walkDoorId)).toEqual([
      'furniture:cabinet-test:front',
    ]);
    expect(doors[0].rotation.y).toBe(0);
  });

  it('starts single and double architectural doors closed', () => {
    const opening: OpeningElement = {
      id: 'door-test',
      wallId: 'wall-test',
      type: 'door',
      offsetFromStart: 1,
      width: 0.9,
      height: 2.1,
      sillHeight: 0,
    };

    for (const variant of ['single', 'double'] as const) {
      const group = buildOpening3DGroup(
        { ...opening, id: `door-${variant}`, variant },
        0.12,
        { isActiveFloor: true }
      );
      const doors = findWalkDoors(group);
      expect(doors.length).toBe(variant === 'single' ? 1 : 2);
      expect(doors.every((door) => door.rotation.y === 0)).toBe(true);
    }
  });
});
