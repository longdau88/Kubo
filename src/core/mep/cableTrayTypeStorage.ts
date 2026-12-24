import type { CableTrayTypeDefinition } from '../schema/kuboSchema';

const DEVICE_CABLE_TRAY_TYPES_KEY = 'kubo-device-cable-tray-types-v1';

function isCableTrayTypeDefinition(value: unknown): value is CableTrayTypeDefinition {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<CableTrayTypeDefinition>;
  return (
    typeof item.type === 'string' &&
    item.type.startsWith('custom-') &&
    typeof item.name === 'string' &&
    typeof item.shortName === 'string' &&
    typeof item.specLabel === 'string' &&
    typeof item.width === 'number' &&
    Number.isFinite(item.width) &&
    item.width > 0 &&
    typeof item.height === 'number' &&
    Number.isFinite(item.height) &&
    item.height > 0 &&
    typeof item.defaultElevation === 'number' &&
    Number.isFinite(item.defaultElevation) &&
    item.defaultElevation >= 0 &&
    typeof item.defaultColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(item.defaultColor) &&
    typeof item.defaultUnitPrice === 'number' &&
    Number.isFinite(item.defaultUnitPrice) &&
    item.defaultUnitPrice >= 0 &&
    typeof item.isMesh === 'boolean' &&
    typeof item.description === 'string'
  );
}

export function loadDeviceCableTrayTypes(): CableTrayTypeDefinition[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(DEVICE_CABLE_TRAY_TYPES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error('Stored cable-tray catalog must be an array.');
    }
    if (!parsed.every(isCableTrayTypeDefinition)) {
      throw new Error('Stored cable-tray catalog contains invalid entries.');
    }
    return parsed;
  } catch (error) {
    console.error('Could not load the device cable-tray catalog.', error);
    return [];
  }
}

export function saveDeviceCableTrayTypes(types: CableTrayTypeDefinition[]): void {
  if (typeof localStorage === 'undefined') {
    throw new Error('Device storage is unavailable.');
  }
  localStorage.setItem(DEVICE_CABLE_TRAY_TYPES_KEY, JSON.stringify(types));
}
