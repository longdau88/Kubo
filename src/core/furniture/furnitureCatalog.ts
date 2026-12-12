import type { FurnitureCategory, FurniturePresetId } from '../schema/kuboSchema';

export interface FurnitureCatalogItem {
  presetId: FurniturePresetId;
  name: string;
  shortName: string;
  category: FurnitureCategory;
  width: number;  // meters
  depth: number;  // meters
  height: number; // meters
  defaultColor: string;
  defaultPrice: number; // VND
  summary: string;
}

export const FURNITURE_CATEGORIES: Array<{ id: FurnitureCategory; label: string }> = [
  { id: 'living', label: 'Phòng khách' },
  { id: 'bedroom', label: 'Phòng ngủ' },
  { id: 'kitchen', label: 'Bếp & Ăn' },
  { id: 'bathroom', label: 'Vệ sinh' },
  { id: 'office', label: 'Làm việc & Thang' },
];

export const FURNITURE_CATALOG: FurnitureCatalogItem[] = [
  // Phòng khách
  {
    presetId: 'sofa_3',
    name: 'Sofa băng 3 chỗ',
    shortName: 'Sofa 3 chỗ',
    category: 'living',
    width: 2.2,
    depth: 0.9,
    height: 0.82,
    defaultColor: '#64748B',
    defaultPrice: 14500000,
    summary: '2.2 × 0.9m',
  },
  {
    presetId: 'sofa_l',
    name: 'Sofa góc chữ L',
    shortName: 'Sofa chữ L',
    category: 'living',
    width: 2.6,
    depth: 1.65,
    height: 0.82,
    defaultColor: '#475569',
    defaultPrice: 22000000,
    summary: '2.6 × 1.65m',
  },
  {
    presetId: 'coffee_table',
    name: 'Bàn trà gỗ',
    shortName: 'Bàn trà',
    category: 'living',
    width: 1.2,
    depth: 0.65,
    height: 0.42,
    defaultColor: '#A16207',
    defaultPrice: 4200000,
    summary: '1.2 × 0.65m',
  },
  {
    presetId: 'tv_console',
    name: 'Kệ Tivi hiện đại',
    shortName: 'Kệ TV',
    category: 'living',
    width: 2.0,
    depth: 0.45,
    height: 0.52,
    defaultColor: '#78350F',
    defaultPrice: 6800000,
    summary: '2.0 × 0.45m',
  },

  // Phòng ngủ
  {
    presetId: 'bed_queen',
    name: 'Giường đôi Queen',
    shortName: 'Giường 1m8',
    category: 'bedroom',
    width: 1.8,
    depth: 2.1,
    height: 0.95,
    defaultColor: '#92400E',
    defaultPrice: 12800000,
    summary: '1.8 × 2.1m',
  },
  {
    presetId: 'bed_single',
    name: 'Giường đơn',
    shortName: 'Giường 1m2',
    category: 'bedroom',
    width: 1.2,
    depth: 2.0,
    height: 0.9,
    defaultColor: '#B45309',
    defaultPrice: 7600000,
    summary: '1.2 × 2.0m',
  },
  {
    presetId: 'wardrobe',
    name: 'Tủ quần áo kịch trần',
    shortName: 'Tủ áo',
    category: 'bedroom',
    width: 1.8,
    depth: 0.6,
    height: 2.2,
    defaultColor: '#CBD5E1',
    defaultPrice: 16500000,
    summary: '1.8 × 0.6m',
  },
  {
    presetId: 'nightstand',
    name: 'Tab đầu giường',
    shortName: 'Tab giường',
    category: 'bedroom',
    width: 0.5,
    depth: 0.45,
    height: 0.5,
    defaultColor: '#92400E',
    defaultPrice: 1850000,
    summary: '0.5 × 0.45m',
  },

  // Bếp & Ăn
  {
    presetId: 'kitchen_counter',
    name: 'Hệ tủ bếp & Chậu rửa',
    shortName: 'Tủ bếp',
    category: 'kitchen',
    width: 2.6,
    depth: 0.65,
    height: 0.88,
    defaultColor: '#E2E8F0',
    defaultPrice: 28000000,
    summary: '2.6 × 0.65m',
  },
  {
    presetId: 'dining_table',
    name: 'Bộ bàn ăn 6 ghế',
    shortName: 'Bàn ăn 6G',
    category: 'kitchen',
    width: 1.8,
    depth: 0.95,
    height: 0.76,
    defaultColor: '#9A3412',
    defaultPrice: 15900000,
    summary: '1.8 × 0.95m',
  },
  {
    presetId: 'fridge',
    name: 'Tủ lạnh Side-by-Side',
    shortName: 'Tủ lạnh',
    category: 'kitchen',
    width: 0.9,
    depth: 0.72,
    height: 1.8,
    defaultColor: '#94A3B8',
    defaultPrice: 18500000,
    summary: '0.9 × 0.72m',
  },

  // Vệ sinh
  {
    presetId: 'toilet',
    name: 'Bồn cầu liền khối',
    shortName: 'Bồn cầu',
    category: 'bathroom',
    width: 0.42,
    depth: 0.68,
    height: 0.78,
    defaultColor: '#F8FAFC',
    defaultPrice: 5400000,
    summary: '0.42 × 0.68m',
  },
  {
    presetId: 'vanity_sink',
    name: 'Tủ Lavabo & Gương',
    shortName: 'Lavabo',
    category: 'bathroom',
    width: 0.85,
    depth: 0.5,
    height: 0.84,
    defaultColor: '#E2E8F0',
    defaultPrice: 6200000,
    summary: '0.85 × 0.5m',
  },
  {
    presetId: 'shower_cabin',
    name: 'Cabin tắm kính cường lực',
    shortName: 'Cabin tắm',
    category: 'bathroom',
    width: 1.0,
    depth: 1.0,
    height: 2.1,
    defaultColor: '#7DD3FC',
    defaultPrice: 8900000,
    summary: '1.0 × 1.0m',
  },

  // Làm việc & Cầu thang
  {
    presetId: 'work_desk',
    name: 'Bàn làm việc & Ghế',
    shortName: 'Bàn LV',
    category: 'office',
    width: 1.4,
    depth: 0.7,
    height: 0.75,
    defaultColor: '#B45309',
    defaultPrice: 5600000,
    summary: '1.4 × 0.7m',
  },
  {
    presetId: 'bookshelf',
    name: 'Kệ sách đứng',
    shortName: 'Kệ sách',
    category: 'office',
    width: 1.2,
    depth: 0.35,
    height: 2.0,
    defaultColor: '#78350F',
    defaultPrice: 4800000,
    summary: '1.2 × 0.35m',
  },
  {
    presetId: 'stair_straight',
    name: 'Cầu thang bộ thẳng',
    shortName: 'Cầu thang',
    category: 'office',
    width: 1.05,
    depth: 3.0,
    height: 2.8,
    defaultColor: '#92400E',
    defaultPrice: 32000000,
    summary: '1.05 × 3.0m',
  },
];

export function getFurniturePreset(presetId: FurniturePresetId): FurnitureCatalogItem {
  return FURNITURE_CATALOG.find((item) => item.presetId === presetId) ?? FURNITURE_CATALOG[0];
}
