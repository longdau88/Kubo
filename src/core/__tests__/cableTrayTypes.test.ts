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
});
