export type DisplayUnit = 'm' | 'mm';

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export type WallPhase = 'existing' | 'demolish' | 'new';
export type CaptureSource = 'manual' | 'laser_ble' | 'lidar_ar';

export interface WallElement {
  id: string;
  start: Point2D;
  end: Point2D;
  thickness: number; // meters, e.g. 0.11 or 0.22
  height: number; // meters, e.g. 2.8
  phase: WallPhase;
  materialId: string;
  captureSource: CaptureSource;
}

export type OpeningType = 'door' | 'window' | 'arch';

export interface OpeningElement {
  id: string;
  wallId: string;
  type: OpeningType;
  offsetFromStart: number; // distance from wall.start to center of opening (meters)
  width: number; // meters
  height: number; // meters
  sillHeight: number; // meters (0 for doors, e.g. 0.9 for windows)
  label?: string;
}

export interface RoomSpace {
  id: string;
  name: string;
  polygon: Point2D[];
  floorMaterialId: string;
  autoDetected?: boolean;
}

export type PinCategory = 'mep_electric' | 'mep_plumbing' | 'defect' | 'note' | 'photo';
export type PinSeverity = 'info' | 'warning' | 'critical';

export interface SitePin {
  id: string;
  position: Point3D;
  category: PinCategory;
  severity: PinSeverity;
  title: string;
  description: string;
  createdAt: string;
}

export type MaterialCategory =
  | 'wall_paint'
  | 'wall_masonry'
  | 'floor_finish'
  | 'door'
  | 'window'
  | 'skirting';

export interface MaterialItem {
  id: string;
  name: string;
  category: MaterialCategory;
  color: string;
  unit: 'm2' | 'm3' | 'm' | 'bộ';
  unitPrice: number; // VND
}

export interface FloorLevel {
  id: string;
  name: string;
  elevation: number;
  defaultCeilingHeight: number;
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  pins: SitePin[];
}

export interface KuboProject {
  schemaVersion: '1.0.0';
  id: string;
  name: string;
  address: string;
  clientName: string;
  displayUnit: DisplayUnit;
  currency: string;
  floors: FloorLevel[];
  materials: MaterialItem[];
  createdAt: string;
  updatedAt: string;
}

export interface BOQLineItem {
  id: string;
  code: string;
  name: string;
  category: MaterialCategory;
  quantity: number;
  unit: 'm2' | 'm3' | 'm' | 'bộ';
  unitPrice: number;
  totalPrice: number;
  formulaNote: string;
}

export interface BOQSummary {
  totalWallLength: number;
  grossWallAreaOneFace: number;
  grossWallAreaTwoFaces: number;
  openingDeductionOneFace: number;
  netPaintArea: number;
  wallMasonryVolume: number;
  totalFloorArea: number;
  totalSkirtingLength: number;
  doorCount: number;
  windowCount: number;
  roomCount: number;
  pinCount: number;
  lineItems: BOQLineItem[];
  grandTotal: number;
}

export const DEFAULT_MATERIALS: MaterialItem[] = [
  {
    id: 'mat-paint-white',
    name: 'Sơn nước nội thất 2 lớp (Trắng sứ)',
    category: 'wall_paint',
    color: '#E2E8F0',
    unit: 'm2',
    unitPrice: 65000,
  },
  {
    id: 'mat-paint-warm',
    name: 'Sơn hiệu ứng xi măng / Kem ấm',
    category: 'wall_paint',
    color: '#D6D3D1',
    unit: 'm2',
    unitPrice: 120000,
  },
  {
    id: 'mat-masonry-brick',
    name: 'Xây trát tường gạch ống (110/220mm)',
    category: 'wall_masonry',
    color: '#CBD5E1',
    unit: 'm3',
    unitPrice: 1850000,
  },
  {
    id: 'mat-floor-wood',
    name: 'Sàn gỗ công nghiệp chống ẩm 12mm',
    category: 'floor_finish',
    color: '#C29B6F',
    unit: 'm2',
    unitPrice: 380000,
  },
  {
    id: 'mat-floor-tile',
    name: 'Gạch Porcelain 600x600 chống trượt',
    category: 'floor_finish',
    color: '#94A3B8',
    unit: 'm2',
    unitPrice: 320000,
  },
  {
    id: 'mat-door-std',
    name: 'Cửa đi gỗ công nghiệp / Composite',
    category: 'door',
    color: '#92400E',
    unit: 'bộ',
    unitPrice: 4200000,
  },
  {
    id: 'mat-window-alu',
    name: 'Cửa sổ nhôm Xingfa kính cường lực',
    category: 'window',
    color: '#38BDF8',
    unit: 'm2',
    unitPrice: 2150000,
  },
  {
    id: 'mat-skirting-std',
    name: 'Len chân tường nhựa giả gỗ / gạch',
    category: 'skirting',
    color: '#78350F',
    unit: 'm',
    unitPrice: 75000,
  },
];

export function createSampleApartmentProject(): KuboProject {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0.0',
    id: 'proj-kubo-demo-01',
    name: 'Căn hộ 2PN — Khảo sát hiện trạng',
    address: 'Tháp S2, Vinhomes Grand Park, TP. Thủ Đức',
    clientName: 'Anh Minh Quân',
    displayUnit: 'm',
    currency: 'VND',
    createdAt: now,
    updatedAt: now,
    materials: DEFAULT_MATERIALS.map((m) => ({ ...m })),
    floors: [
      {
        id: 'floor-1',
        name: 'Mặt bằng Căn hộ (Cos +0.00)',
        elevation: 0,
        defaultCeilingHeight: 2.8,
        walls: [
          // Outer shell: 9.0m x 6.0m centered around (0,0) -> x in [-4.5, 4.5], y in [-3.0, 3.0]
          {
            id: 'w-north',
            start: { x: -4.5, y: -3.0 },
            end: { x: 4.5, y: -3.0 },
            thickness: 0.2,
            height: 2.8,
            phase: 'existing',
            materialId: 'mat-paint-white',
            captureSource: 'laser_ble',
          },
          {
            id: 'w-east',
            start: { x: 4.5, y: -3.0 },
            end: { x: 4.5, y: 3.0 },
            thickness: 0.2,
            height: 2.8,
            phase: 'existing',
            materialId: 'mat-paint-white',
            captureSource: 'laser_ble',
          },
          {
            id: 'w-south',
            start: { x: 4.5, y: 3.0 },
            end: { x: -4.5, y: 3.0 },
            thickness: 0.2,
            height: 2.8,
            phase: 'existing',
            materialId: 'mat-paint-white',
            captureSource: 'laser_ble',
          },
          {
            id: 'w-west',
            start: { x: -4.5, y: 3.0 },
            end: { x: -4.5, y: -3.0 },
            thickness: 0.2,
            height: 2.8,
            phase: 'existing',
            materialId: 'mat-paint-white',
            captureSource: 'laser_ble',
          },
          // Interior partition: separates Living+Kitchen (left: -4.5 to 0.8) from Bedroom + WC (right: 0.8 to 4.5)
          {
            id: 'w-part-vert',
            start: { x: 0.8, y: -3.0 },
            end: { x: 0.8, y: 3.0 },
            thickness: 0.11,
            height: 2.8,
            phase: 'new',
            materialId: 'mat-paint-warm',
            captureSource: 'manual',
          },
          // Interior partition: separates Bedroom (top-right: y -3.0 to 0.8) and WC (bottom-right: y 0.8 to 3.0)
          {
            id: 'w-part-horiz',
            start: { x: 0.8, y: 0.8 },
            end: { x: 4.5, y: 0.8 },
            thickness: 0.11,
            height: 2.8,
            phase: 'existing',
            materialId: 'mat-paint-white',
            captureSource: 'laser_ble',
          },
        ],
        openings: [
          {
            id: 'op-main-door',
            wallId: 'w-south',
            type: 'door',
            offsetFromStart: 7.4, // near bottom-left entry
            width: 1.0,
            height: 2.2,
            sillHeight: 0,
            label: 'Cửa chính D1',
          },
          {
            id: 'op-living-win',
            wallId: 'w-north',
            type: 'window',
            offsetFromStart: 2.6,
            width: 2.4,
            height: 1.6,
            sillHeight: 0.8,
            label: 'Cửa sổ Ban công W1',
          },
          {
            id: 'op-bed-win',
            wallId: 'w-north',
            type: 'window',
            offsetFromStart: 7.1,
            width: 1.6,
            height: 1.5,
            sillHeight: 0.9,
            label: 'Cửa sổ Phòng ngủ W2',
          },
          {
            id: 'op-bed-door',
            wallId: 'w-part-vert',
            type: 'door',
            offsetFromStart: 2.4,
            width: 0.9,
            height: 2.15,
            sillHeight: 0,
            label: 'Cửa Phòng ngủ D2',
          },
          {
            id: 'op-wc-door',
            wallId: 'w-part-vert',
            type: 'door',
            offsetFromStart: 4.9,
            width: 0.75,
            height: 2.1,
            sillHeight: 0,
            label: 'Cửa WC D3',
          },
        ],
        rooms: [
          {
            id: 'room-living',
            name: 'Phòng khách & Bếp',
            polygon: [
              { x: -4.5, y: -3.0 },
              { x: 0.8, y: -3.0 },
              { x: 0.8, y: 3.0 },
              { x: -4.5, y: 3.0 },
            ],
            floorMaterialId: 'mat-floor-wood',
            autoDetected: true,
          },
          {
            id: 'room-bedroom',
            name: 'Phòng ngủ Master',
            polygon: [
              { x: 0.8, y: -3.0 },
              { x: 4.5, y: -3.0 },
              { x: 4.5, y: 0.8 },
              { x: 0.8, y: 0.8 },
            ],
            floorMaterialId: 'mat-floor-wood',
            autoDetected: true,
          },
          {
            id: 'room-wc',
            name: 'Phòng WC',
            polygon: [
              { x: 0.8, y: 0.8 },
              { x: 4.5, y: 0.8 },
              { x: 4.5, y: 3.0 },
              { x: 0.8, y: 3.0 },
            ],
            floorMaterialId: 'mat-floor-tile',
            autoDetected: true,
          },
        ],
        pins: [
          {
            id: 'pin-mep-1',
            position: { x: -4.3, y: 1.8, z: 1.5 },
            category: 'mep_electric',
            severity: 'info',
            title: 'Tủ điện tổng & dây chờ mạng',
            description: 'Cao độ đáy tủ +1.45m, cần đi thêm 2 line điều hòa ra phòng khách.',
            createdAt: now,
          },
          {
            id: 'pin-defect-1',
            position: { x: 4.3, y: 2.6, z: 2.4 },
            category: 'defect',
            severity: 'warning',
            title: 'Vết thấm nhẹ góc hộp kỹ thuật WC',
            description: 'Nghi rò rỉ ống thoát sàn tầng trên. Cần chống thấm lại trước khi đóng trần thạch cao.',
            createdAt: now,
          },
          {
            id: 'pin-plumb-1',
            position: { x: -3.8, y: -2.7, z: 0.6 },
            category: 'mep_plumbing',
            severity: 'info',
            title: 'Đầu chờ cấp/thoát nước chậu rửa bếp',
            description: 'Ống thoát D60 cách góc tường trái 0.7m, cao độ +0.55m.',
            createdAt: now,
          },
        ],
      },
    ],
  };
}

export function createEmptyProject(): KuboProject {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0.0',
    id: `proj-kubo-${Date.now()}`,
    name: 'Công trình khảo sát mới',
    address: 'Chưa cập nhật địa chỉ',
    clientName: 'Khách hàng mới',
    displayUnit: 'm',
    currency: 'VND',
    createdAt: now,
    updatedAt: now,
    materials: DEFAULT_MATERIALS.map((m) => ({ ...m })),
    floors: [
      {
        id: 'floor-1',
        name: 'Tầng 1 (Cos +0.00)',
        elevation: 0,
        defaultCeilingHeight: 2.8,
        walls: [],
        openings: [],
        rooms: [],
        pins: [],
      },
    ],
  };
}
