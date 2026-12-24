import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CABLE_TRAY_SECTION_LENGTH_METERS,
  cableTrayStraightJointCount,
  getCableTrayCatalog,
  getCableTrayPlanRotationDegrees,
  getCableTrayPreset,
  getCableTrayStraightJoints,
  rotateCableTrayDrops,
  rotateCableTrayPlan,
} from '../mep/cableTrayCatalog';
import * as THREE from 'three';
import { loadDeviceCableTrayTypes } from '../mep/cableTrayTypeStorage';
import { createEmptyProject, type CableTrayTypeDefinition } from '../schema/kuboSchema';
import { calculateFloorBOQ } from '../boq/boqEngine';
import { buildCableTray3DGroup } from '../mep/cableTray3DBuilder';
import { useKuboStore } from '../../store/useKuboStore';

function createMemoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => Array.from(entries.keys())[index] ?? null,
    removeItem: (key) => entries.delete(key),
    setItem: (key, value) => entries.set(key, String(value)),
  };
}

const customType: CableTrayTypeDefinition = {
  type: 'custom-test-tray',
  name: 'Test ladder tray 300×50',
  shortName: 'Test ladder',
  specLabel: '300×50',
  width: 0.3,
  height: 0.05,
  defaultElevation: 2.4,
  defaultColor: '#123456',
  defaultUnitPrice: 325000,
  isMesh: false,
  description: 'Custom cable tray test fixture',
};

describe('custom cable-tray types', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', createMemoryStorage());
    useKuboStore.setState({
      project: createEmptyProject(),
      deviceCableTrayTypes: [],
      activeFloorIndex: 0,
      isDirty: false,
      past: [],
      future: [],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('merges custom types with the built-in catalog', () => {
    const catalog = getCableTrayCatalog([customType]);

    expect(catalog.some((preset) => preset.type === 'elv_mesh')).toBe(true);
    expect(getCableTrayPreset(customType.type, catalog)).toEqual(customType);
  });

  it('rotates a 3D route around its plan center without changing elevation', () => {
    const points = [
      { x: -1, y: 0, z: 2.4 },
      { x: 1, y: 0, z: 1.2 },
    ];
    const rotated = rotateCableTrayPlan(points, 90);

    expect(getCableTrayPlanRotationDegrees(rotated)).toBeCloseTo(90);
    expect(rotated[0].x).toBeCloseTo(0);
    expect(rotated[0].y).toBeCloseTo(-1);
    expect(rotated.map((point) => point.z)).toEqual([2.4, 1.2]);
    expect(Math.hypot(rotated[1].x - rotated[0].x, rotated[1].y - rotated[0].y)).toBeCloseTo(2);
  });

  it('uses the saved angle for a vertical-only route', () => {
    const vertical = [
      { x: 1, y: 2, z: 3 },
      { x: 1, y: 2, z: 0 },
    ];
    expect(getCableTrayPlanRotationDegrees(vertical, 45)).toBe(45);
    expect(rotateCableTrayPlan(vertical, 90, 45)).toEqual(vertical);
  });

  it('rotates the 3D cross-section of a vertical tray', () => {
    const tray = {
      id: 'vertical-tray',
      type: 'power_trunk',
      name: 'Vertical tray',
      points: [{ x: 1, y: 2 }, { x: 1, y: 2 }],
      points3D: [{ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 0 }],
      width: 0.1,
      height: 0.05,
      elevation: 0,
      color: '#EF4444',
      unitPricePerMeter: 0,
      phase: 'new' as const,
    };
    const unrotated = buildCableTray3DGroup(tray, { ceilingHeight: 3 });
    const rotated = buildCableTray3DGroup(
      { ...tray, planRotationDegrees: 90 },
      { ceilingHeight: 3 }
    );

    expect(rotated.children[0].quaternion.angleTo(unrotated.children[0].quaternion)).toBeCloseTo(
      Math.PI / 2
    );
  });

  it('places straight joints every 3 m within each straight run', () => {
    const straightTray = {
      points: [{ x: 0, y: 0 }, { x: 6.5, y: 0 }],
      elevation: 2.4,
    };
    const joints = getCableTrayStraightJoints(straightTray);

    expect(CABLE_TRAY_SECTION_LENGTH_METERS).toBe(3);
    expect(joints.map((joint) => joint.point.x)).toEqual([3, 6]);
    expect(cableTrayStraightJointCount(straightTray)).toBe(2);
    expect(
      cableTrayStraightJointCount({
        points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }],
        elevation: 2.4,
      })
    ).toBe(0);
  });

  it('renders 3D joint bands at the fixed tray segment breaks', () => {
    const tray = {
      id: 'long-tray',
      type: 'power_trunk',
      name: 'Long tray',
      points: [{ x: 0, y: 0 }, { x: 6.5, y: 0 }],
      width: 0.1,
      height: 0.1,
      elevation: 2.25,
      color: '#EF4444',
      unitPricePerMeter: 0,
      phase: 'new' as const,
    };
    const group = buildCableTray3DGroup(tray, { ceilingHeight: 3 });
    const jointGroups: string[] = [];
    group.traverse((object) => {
      if (object.userData.kuboType === 'cable_tray' && object.userData.isStraightJoint) {
        jointGroups.push(object.uuid);
      }
    });

    expect(jointGroups).toHaveLength(2);
  });

  it('rotates cable tray drops around the same plan center and aligns vertical risers with horizontal runs', () => {
    const route = [
      { x: 0, y: 0, z: 2.4 },
      { x: 2, y: 0, z: 2.4 },
    ];
    const drops = [{ id: 'd1', position: { x: 2, y: 0 }, targetElevation: 1.8 }];
    const rotatedDrops = rotateCableTrayDrops(drops, route, 90, 0);
    expect(rotatedDrops[0].position.x).toBeCloseTo(1);
    expect(rotatedDrops[0].position.y).toBeCloseTo(1);

    // At 45deg plan angle, a horizontal segment and a vertical riser must share the same side axis
    const tray = {
      id: 'riser-45',
      type: 'power_trunk',
      name: 'Riser 45',
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ],
      points3D: [
        { x: 0, y: 0, z: 2.4 },
        { x: 1, y: 1, z: 2.4 },
        { x: 1, y: 1, z: 0.2 },
      ],
      planRotationDegrees: 45,
      width: 0.2,
      height: 0.1,
      elevation: 2.4,
      color: '#EF4444',
      unitPricePerMeter: 0,
      phase: 'new' as const,
    };
    const group = buildCableTray3DGroup(tray, { ceilingHeight: 3 });
    const horizSide = new THREE.Vector3(0, 0, 1).applyQuaternion(group.children[0].quaternion);
    const vertSide = new THREE.Vector3(0, 0, 1).applyQuaternion(group.children[1].quaternion);
    expect(Math.abs(horizSide.dot(vertSide))).toBeCloseTo(1, 3);
  });

  it('updates and deletes custom cable-tray types in both project and device storage', () => {
    expect(useKuboStore.getState().addCustomCableTrayType(customType)).toBe(true);
    useKuboStore.getState().setActiveCableTrayType(customType.type, false);

    const updated = { ...customType, name: 'Updated Ladder 400×100', width: 0.4, defaultUnitPrice: 410000 };
    expect(useKuboStore.getState().updateCustomCableTrayType(updated)).toBe(true);
    expect(useKuboStore.getState().project.customCableTrayTypes?.[0].name).toBe('Updated Ladder 400×100');
    expect(loadDeviceCableTrayTypes()[0].defaultUnitPrice).toBe(410000);

    expect(useKuboStore.getState().deleteCustomCableTrayType(customType.type)).toBe(true);
    expect(useKuboStore.getState().project.customCableTrayTypes).toHaveLength(0);
    expect(loadDeviceCableTrayTypes()).toHaveLength(0);
    expect(useKuboStore.getState().activeCableTrayType).toBe('elv_mesh');
  });

  it('includes the eight specified standard sizes with unpriced BOQ entries', () => {
    const catalog = getCableTrayCatalog();
    const addedTypes = catalog.filter((preset) =>
      [
        'signal_tray_50x50',
        'signal_tray_100x50',
        'branch_tray_150x75',
        'branch_tray_200x100',
        'main_tray_300x100',
        'main_tray_400x100',
        'heavy_tray_500x100',
        'heavy_tray_600x150',
      ].includes(preset.type)
    );

    expect(addedTypes).toHaveLength(8);
    expect(addedTypes.map((preset) => preset.specLabel)).toEqual([
      '50×50',
      '100×50',
      '150×75',
      '200×100',
      '300×100',
      '400×100',
      '500×100',
      '600×150',
    ]);
    expect(addedTypes.map((preset) => preset.thicknessRangeMm)).toEqual([
      '0,8–1,2',
      '0,8–1,2',
      '1,0–1,5',
      '1,0–1,5',
      '1,2–1,5',
      '1,2–1,5',
      '1,5–2,0',
      '1,5–2,0',
    ]);
    expect(addedTypes.every((preset) => preset.defaultUnitPrice === 0)).toBe(true);
  });

  it('includes all ELV mesh size groups with mesh geometry and preserved height ranges', () => {
    const elvMeshTypes = getCableTrayCatalog().filter((preset) =>
      preset.type.startsWith('elv_mesh_')
    );

    expect(elvMeshTypes).toHaveLength(23);
    expect(
      elvMeshTypes.filter((preset) => preset.heightRangeMm === '30–35').map((preset) => preset.specLabel)
    ).toEqual(['50×30–35', '100×30–35', '150×30–35', '200×30–35', '300×30–35']);
    expect(
      elvMeshTypes.filter((preset) => preset.heightRangeMm === '50–55').map((preset) => preset.specLabel)
    ).toEqual([
      '50×50–55',
      '100×50–55',
      '150×50–55',
      '200×50–55',
      '250×50–55',
      '300×50–55',
      '400×50–55',
      '450×50–55',
      '500×50–55',
      '600×50–55',
    ]);
    expect(
      elvMeshTypes.filter((preset) => preset.heightRangeMm === '100–105').map((preset) => preset.specLabel)
    ).toEqual([
      '100×100–105',
      '150×100–105',
      '200×100–105',
      '250×100–105',
      '300×100–105',
      '400×100–105',
      '500×100–105',
      '600×100–105',
    ]);
    expect(elvMeshTypes.every((preset) => preset.isMesh && preset.defaultUnitPrice === 0)).toBe(true);
    expect(elvMeshTypes[0].height).toBeCloseTo(0.0325);
  });

  it('saves a new type to the active project and the device catalog', () => {
    expect(useKuboStore.getState().addCustomCableTrayType(customType)).toBe(true);

    const state = useKuboStore.getState();
    expect(state.project.customCableTrayTypes).toContainEqual(customType);
    expect(state.deviceCableTrayTypes).toContainEqual(customType);
    expect(loadDeviceCableTrayTypes()).toContainEqual(customType);
    expect(state.isDirty).toBe(true);
  });

  it('uses the custom definition when creating a 3D tray', () => {
    const state = useKuboStore.getState();
    expect(state.addCustomCableTrayType(customType)).toBe(true);
    state.setActiveCableTrayType(customType.type, false);
    const tray = useKuboStore.getState().addCableTray3D([
      { x: 0, y: 0, z: 2.4 },
      { x: 2, y: 0, z: 2.4 },
    ]);

    expect(tray).toMatchObject({
      type: customType.type,
      typeName: customType.name,
      isMesh: customType.isMesh,
      thicknessRangeMm: customType.thicknessRangeMm,
      width: customType.width,
      height: customType.height,
      color: customType.defaultColor,
      unitPricePerMeter: customType.defaultUnitPrice,
    });
    const project = useKuboStore.getState().project;
    const trayLine = calculateFloorBOQ(project.floors[0], project.materials, 'all').lineItems.find(
      (item) => item.category === 'cable_tray'
    );
    expect(trayLine).toMatchObject({
      name: expect.stringContaining(customType.name),
      unitPrice: customType.defaultUnitPrice,
    });
  });

  it('marks a zero-priced tray as unpriced in the BOQ', () => {
    const state = useKuboStore.getState();
    state.setActiveCableTrayType('signal_tray_50x50', false);
    state.addCableTray([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ]);

    const project = useKuboStore.getState().project;
    const trayLine = calculateFloorBOQ(project.floors[0], project.materials, 'all').lineItems.find(
      (item) => item.category === 'cable_tray'
    );
    expect(trayLine?.formulaNote).toContain('Chưa có đơn giá');
    expect(trayLine?.formulaNote).toContain('Độ dày 0,8–1,2 mm');
  });

  it('saves ELV mesh height range and marks it in BOQ', () => {
    const state = useKuboStore.getState();
    state.setActiveCableTrayType('elv_mesh_150x30_35', false);
    const tray = useKuboStore.getState().addCableTray3D([
      { x: 0, y: 0, z: 2.4 },
      { x: 2, y: 0, z: 2.4 },
    ]);

    expect(tray).toMatchObject({
      isMesh: true,
      width: 0.15,
      height: 0.0325,
      heightRangeMm: '30–35',
      unitPricePerMeter: 0,
    });
    const project = useKuboStore.getState().project;
    const trayLine = calculateFloorBOQ(project.floors[0], project.materials, 'all').lineItems.find(
      (item) => item.category === 'cable_tray'
    );
    expect(trayLine?.formulaNote).toContain('Chiều cao H 30–35 mm');
    expect(trayLine?.formulaNote).toContain('Chưa có đơn giá');
  });

  it('adds unpriced straight joints to the BOQ for long cable-tray routes', () => {
    const state = useKuboStore.getState();
    state.setActiveCableTrayType('power_trunk', false);
    state.addCableTray([
      { x: 0, y: 0 },
      { x: 6.5, y: 0 },
    ]);

    const project = useKuboStore.getState().project;
    const jointLine = calculateFloorBOQ(project.floors[0], project.materials, 'all').lineItems.find(
      (item) => item.id === 'boq-tray-straight-joints-power_trunk'
    );
    expect(jointLine).toMatchObject({
      quantity: 2,
      unit: 'cái',
      unitPrice: 0,
      totalPrice: 0,
    });
    expect(jointLine?.formulaNote).toContain('3 m');
    expect(jointLine?.formulaNote).toContain('Chưa có đơn giá');
  });
});
