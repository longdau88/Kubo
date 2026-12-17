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
export type PhaseFilter = 'all' | WallPhase;
export type CaptureSource = 'manual' | 'laser_ble' | 'lidar_ar';

export type FurnitureCategory = 'living' | 'bedroom' | 'kitchen' | 'bathroom' | 'office';

export type CustomModelFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'fbx' | 'dxf' | 'svg' | 'image';

export type ImageTo3DMode = 'dual_view' | 'lathe' | 'extrude' | 'card';

export interface NormalizedCropRect {
  /** Normalized 0..1 coordinates on the source image */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageTo3DConfig {
  mode: ImageTo3DMode;
  frontCrop: NormalizedCropRect;
  sideCrop?: NormalizedCropRect;
  topCrop?: NormalizedCropRect;
  /** Axis orientation for Lathe 360° mode ('horizontal' for side-drawn bullet camera, 'vertical' for standing bottle/lamp/camera) */
  latheAxis?: 'horizontal' | 'vertical';
  /** Threshold 20..160 for separating dark object outlines from light-gray dimension lines & white background */
  threshold: number;
  /** Apply original cropped image/linework as tri-planar surface texture on the 3D mesh */
  applyTexture: boolean;
  /** Orientation when mode === 'extrude': upright front elevation or flat top plan */
  extrudeOrientation: 'elevation' | 'plan';
}

export interface CustomModelAsset {
  id: string;
  name: string;
  fileName: string;
  format: CustomModelFormat;
  category: FurnitureCategory;
  width: number;
  depth: number;
  height: number;
  /** Optional 3D extrude height/depth (meters) for 2D CAD (.dxf) / vector (.svg) drawings */
  extrudeHeight?: number;
  /** For 2D AutoCAD .dxf item drawings: 'plan' (flat top view extruded up) or 'elevation' (upright front view extruded in depth) */
  dxfOrientation?: 'plan' | 'elevation';
  /** Optional selected DXF layers kept when building this 3D item */
  dxfLayers?: string[];
  /** Auto-close & solid-fill loops formed by separate DXF LINE segments */
  dxfSolidFill?: boolean;
  /** Reconstruction parameters when format === 'image' (Datasheet / Product photo to 3D) */
  image3DConfig?: ImageTo3DConfig;
  defaultColor: string;
  defaultPrice: number;
  fileSizeBytes: number;
  sourceUnit: 'm' | 'cm' | 'mm';
  /** Optional auto-rendered preview thumbnail (Data URL) */
  thumbnailDataUrl?: string;
  /** Optional embedded Data URL for portable .kubo.json export/import */
  dataUrl?: string;
  createdAt: string;
}

export type FurniturePresetId =
  | 'sofa_3'
  | 'sofa_l'
  | 'coffee_table'
  | 'tv_console'
  | 'bed_queen'
  | 'bed_single'
  | 'wardrobe'
  | 'nightstand'
  | 'kitchen_counter'
  | 'dining_table'
  | 'fridge'
  | 'toilet'
  | 'vanity_sink'
  | 'shower_cabin'
  | 'work_desk'
  | 'bookshelf'
  | 'stair_straight'
  | 'custom_model';

export interface FurnitureElement {
  id: string;
  presetId: FurniturePresetId;
  /** References CustomModelAsset.id when presetId === 'custom_model' */
  customModelId?: string;
  name: string;
  category: FurnitureCategory;
  position: Point2D; // center in floor coordinates (meters)
  /** Vertical elevation offset above active floor slab (meters, default 0) */
  elevationOffset?: number;
  width: number;     // local X size (meters)
  depth: number;     // local Y/Z size (meters)
  height: number;    // vertical height (meters)
  rotation: number;  // radians around vertical axis
  color: string;
  unitPrice: number; // VND per piece
  phase: WallPhase;
}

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

export type DoorVariant =
  | 'single'
  | 'double'
  | 'sliding'
  | 'folding'
  | 'roller'
  | 'glass_pivot'
  | 'arch';

export type WindowVariant =
  | 'casement_2'
  | 'sliding_2'
  | 'fixed'
  | 'awning'
  | 'bay'
  | 'louver';

export type OpeningVariant = DoorVariant | WindowVariant;

export type CeilingType =
  | 'none'
  | 'flat_gypsum'
  | 'recessed_led'
  | 'grid_600'
  | 'wood_slat'
  | 'exposed_truss'
  | 'pitched_metal';

export type CeilingViewMode = 'xray' | 'show_all' | 'rooms_only' | 'hidden';

export interface OpeningElement {
  id: string;
  wallId: string;
  type: OpeningType;
  /** Architectural style variant (e.g. single/double/sliding/roller for doors; casement_2/sliding_2/fixed/awning/bay/louver for windows) */
  variant?: OpeningVariant;
  /** Flip swing/protrusion side relative to wall normal */
  swingFlip?: boolean;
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
  /** Optional room-specific ceiling type in 3D (supports enclosed low-ceiling rooms inside a tall warehouse!) */
  ceilingType?: CeilingType;
  /** Optional room-specific ceiling height from floor slab in meters (e.g. 2.8m inside a 6.5m warehouse) */
  ceilingHeight?: number;
  /** Optional custom ceiling color hex */
  ceilingColor?: string;
}

export type PinCategory = 'mep_electric' | 'mep_plumbing' | 'defect' | 'note' | 'photo';
export type PinSeverity = 'info' | 'warning' | 'critical';

export interface PinPhoto {
  id: string;
  caption: string;
  dataUrl: string;
  capturedAt: string;
}

export interface SitePin {
  id: string;
  position: Point3D;
  category: PinCategory;
  severity: PinSeverity;
  title: string;
  description: string;
  photos?: PinPhoto[];
  createdAt: string;
}

export type StructureType = 'column' | 'beam' | 'shaft';
export type StructureShape = 'rect' | 'round';

export interface StructureElement {
  id: string;
  type: StructureType;
  shape: StructureShape;
  name: string;
  position: Point2D;       // center in floor coordinates (meters)
  width: number;           // local X dimension (meters)
  depth: number;           // local Y/Z dimension (meters)
  height: number;          // vertical height (meters)
  elevationOffset: number; // bottom height from floor slab (m): 0 for column/shaft, ceiling - height for beam
  rotation: number;        // radians
  phase: WallPhase;
  note?: string;
}

export interface BlueprintUnderlay {
  id: string;
  name: string;
  widthMeters: number;
  heightMeters: number;
  aspectRatio: number;
  offsetX: number;
  offsetY: number;
  rotation: number; // radians
  opacity: number;  // 0.1..1
  visible: boolean;
  locked: boolean;
  showIn3D: boolean;
  /** Optional inline Data URL (used for session & portable .kubo.json export) */
  dataUrl?: string;
}

export type MaterialCategory =
  | 'wall_paint'
  | 'wall_masonry'
  | 'wall_demolish'
  | 'floor_finish'
  | 'ceiling'
  | 'door'
  | 'window'
  | 'skirting'
  | 'furniture';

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
  /** Optional overarching roof/ceiling style for the whole floor or warehouse shell */
  ceilingType?: CeilingType;
  /** Optional overarching roof/ceiling tint color */
  ceilingColor?: string;
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  pins: SitePin[];
  furniture?: FurnitureElement[];
  structures?: StructureElement[];
  underlay?: BlueprintUnderlay | null;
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
  /** Custom 3D models imported into this project's library */
  customModels?: CustomModelAsset[];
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
  furnitureCount: number;
  furnitureTotal: number;
  demolishWallArea: number;
  structureCount: number;
  structureVolume: number;
  totalCeilingArea: number;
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
  {
    id: 'mat-ceiling-gypsum',
    name: 'Trần hoàn thiện (Thạch cao / Trần thả / Mái tôn)',
    category: 'ceiling',
    color: '#F1F5F9',
    unit: 'm2',
    unitPrice: 245000,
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
        furniture: [
          {
            id: 'furn-sofa-1',
            presetId: 'sofa_3',
            name: 'Sofa 3 chỗ',
            category: 'living',
            position: { x: -2.2, y: 0.8 },
            width: 2.2,
            depth: 0.9,
            height: 0.82,
            rotation: 0,
            color: '#64748B',
            unitPrice: 14500000,
            phase: 'new',
          },
          {
            id: 'furn-coffee-1',
            presetId: 'coffee_table',
            name: 'Bàn trà gỗ',
            category: 'living',
            position: { x: -2.2, y: -0.3 },
            width: 1.2,
            depth: 0.65,
            height: 0.42,
            rotation: 0,
            color: '#A16207',
            unitPrice: 4200000,
            phase: 'new',
          },
          {
            id: 'furn-kitchen-1',
            presetId: 'kitchen_counter',
            name: 'Hệ tủ bếp & Chậu rửa',
            category: 'kitchen',
            position: { x: -2.9, y: -2.55 },
            width: 2.6,
            depth: 0.65,
            height: 0.88,
            rotation: 0,
            color: '#E2E8F0',
            unitPrice: 28000000,
            phase: 'new',
          },
          {
            id: 'furn-bed-1',
            presetId: 'bed_queen',
            name: 'Giường đôi Queen',
            category: 'bedroom',
            position: { x: 2.8, y: -1.1 },
            width: 1.8,
            depth: 2.1,
            height: 0.95,
            rotation: Math.PI / 2,
            color: '#92400E',
            unitPrice: 12800000,
            phase: 'new',
          },
          {
            id: 'furn-toilet-1',
            presetId: 'toilet',
            name: 'Bồn cầu liền khối',
            category: 'bathroom',
            position: { x: 3.9, y: 1.9 },
            width: 0.42,
            depth: 0.68,
            height: 0.78,
            rotation: -Math.PI / 2,
            color: '#F8FAFC',
            unitPrice: 5400000,
            phase: 'existing',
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
        furniture: [],
        structures: [],
        underlay: null,
      },
    ],
  };
}
