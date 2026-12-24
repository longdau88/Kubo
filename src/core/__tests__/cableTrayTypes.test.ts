import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCableTrayCatalog, getCableTrayPreset } from '../mep/cableTrayCatalog';
import { loadDeviceCableTrayTypes } from '../mep/cableTrayTypeStorage';
import { createEmptyProject, type CableTrayTypeDefinition } from '../schema/kuboSchema';
import { calculateFloorBOQ } from '../boq/boqEngine';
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
});
