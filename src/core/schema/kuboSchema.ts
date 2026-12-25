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

export type FurnitureCategory =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'bathroom'
  | 'office'
  | 'mep_server';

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
  | 'server_rack_42u'
  | 'server_rack_27u'
  | 'ups_cabinet'
  | 'battery_cabinet'
  | 'electrical_panel'
  | 'lioa_stabilizer'
  | 'ac_server'
  | 'vertical_cable_ladder'
  | 'plc_fire_panel'
  | 'floor_grommet'
  | 'raised_floor_step'
  | 'tdk_control_panel'
  | 'env_sensor_hts401'
  | 'gas_sensor_prosense'
  | 'fire_panel_yunyang'
  | 'solar_inverter'
  | 'video_wall_65'
  | 'ptz_keyboard'
  | 'nvr_128ch'
  | 'network_rack_10u'
  | 'custom_model';

export type DeviceInstallStatus =
  | 'in_stock'
  | 'delivered'
  | 'installed'
  | 'tested'
  | 'commissioned'
  | 'fault';

export interface DeviceDeploymentInfo {
  assetCode?: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  macAddress?: string;
  ipAddress?: string;
  vlanId?: number;
  poleCode?: string;
  odfNumber?: number;
  odfPort?: number;
  cameraRole?: 'TT' | 'CD' | 'TC' | 'ANPR' | 'DOME' | 'OTHER';
  installStatus?: DeviceInstallStatus;
  installedAt?: string;
  groundingResistanceOhm?: number;
  locationLabel?: string;
  categoryItem?: string;
  note?: string;
}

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
  /** Optional field deployment metadata (Serial, MAC, IP, status, model) */
  deployment?: DeviceDeploymentInfo;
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
  /** Optional raised technical floor height above structural slab (meters, e.g. 0.15 for +150mm server room floor) */
  raisedFloorHeight?: number;
  /** Modular raised floor tile pitch in meters (default 0.60 for 600x600mm tiles) */
  raisedFloorTileSize?: number;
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

export type CableTrayType =
  | 'elv_mesh'
  | 'power_trunk'
  | 'heavy_tray'
  | 'underfloor_duct'
  | 'ups_branch_duct'
  | (string & {});

export interface CableTrayTypeDefinition {
  type: CableTrayType;
  name: string;
  shortName: string;
  specLabel: string;
  width: number;
  height: number;
  heightRangeMm?: string;
  thicknessRangeMm?: string;
  defaultElevation: number;
  defaultColor: string;
  defaultUnitPrice: number;
  isMesh: boolean;
  description: string;
}

export interface CableTrayDrop {
  id: string;
  position: Point2D;
  /** Target height Z (meters) the vertical drop reaches down to (e.g. 2.05m top of 42U rack, or 0.15m floor) */
  targetElevation: number;
  label?: string;
}

export interface CableTrayElement {
  id: string;
  type: CableTrayType;
  name: string;
  /** Ordered 2D centerline vertices on the floor plan (meters) */
  points: Point2D[];
  /** Optional 3D centerline vertices; x/y are plan coordinates and z is height above the slab */
  points3D?: Point3D[];
  /** Plan heading in degrees; also orients the cross-section of vertical 3D runs */
  planRotationDegrees?: number;
  /** Tray width in meters (e.g. 0.20 for 200x100 ELV mesh, 0.10 for 100x100 power trunking) */
  width: number;
  /** Display name of custom tray types, snapshotted for BOQ and imports */
  typeName?: string;
  /** Mesh construction flag for custom tray types */
  isMesh?: boolean;
  /** Construction thickness range from the selected type, in mm */
  thicknessRangeMm?: string;
  /** Tray side wall depth in meters (e.g. 0.10 for 100mm height) */
  height: number;
  /** Construction height range from the selected type, in mm */
  heightRangeMm?: string;
  /** Mounting elevation Z above structural floor slab (m) — e.g. 2.35m overhead, or 0.06m under raised floor */
  elevation: number;
  color: string;
  unitPricePerMeter: number;
  /** Optional vertical drop-down stubs into racks / panels / UPS */
  drops?: CableTrayDrop[];
  phase: WallPhase;
  note?: string;
}

export interface RaisedFloorZone {
  id: string;
  name: string;
  /** Closed 2D polygon vertices (meters) — supports Rectangle or custom L/notched polygon */
  polygon: Point2D[];
  /** Finished top elevation above structural floor slab (m): e.g. 0.15, 0.20, 0.30, 0.45 */
  height: number;
  /** Modular tile pitch (m): 0.60 (600x600mm) or 0.50 */
  tileSize: number;
  /** Surface finish tint color */
  color: string;
  /** Unit price per m² (VND) */
  unitPricePerM2: number;
  /** Semi-transparent 3D deck to inspect steel pedestals & underfloor cable trays */
  translucentDeck?: boolean;
  phase: WallPhase;
  note?: string;
}

export type MaterialCategory =
  | 'wall_paint'
  | 'wall_masonry'
  | 'wall_demolish'
  | 'floor_finish'
  | 'raised_floor'
  | 'ceiling'
  | 'door'
  | 'window'
  | 'skirting'
  | 'cable_tray'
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
  cableTrays?: CableTrayElement[];
  raisedFloors?: RaisedFloorZone[];
  underlay?: BlueprintUnderlay | null;
}

export type SiteBuildingGroup =
  | 'warehouse'
  | 'residential'
  | 'technical'
  | 'utility'
  | 'outdoor';

export interface SiteZoneBuilding {
  id: string;
  /** Short building code e.g. K12, K15, S3 */
  code: string;
  /** Display name e.g. Kho K15, Nhà chỉ huy */
  name: string;
  group: SiteBuildingGroup;
  floorCount: number;
  /** Planned total floor area (m²); defaults to footprint area × floorCount */
  plannedAreaM2: number;
  /** Exterior massing height on 3D site masterplan (meters) */
  heightMeters: number;
  /** Footprint polygon on the site masterplan (meters) */
  polygon: Point2D[];
  color: string;
  phase: WallPhase;
  note?: string;
  /** Dedicated interior multi-floor 2D/3D model when drilling into this building/warehouse */
  floors: FloorLevel[];
}

export type InfraDeviceType =
  | 'network_rack'
  | 'env_cabinet'
  | 'central_cabinet'
  | 'dome_camera'
  | 'bullet_camera'
  | 'camera_pole_5m'
  | 'camera_pole_10m'
  | 'anpr_camera'
  | 'barrier_gate'
  | 'guard_booth'
  | 'temp_humidity_sensor'
  | 'gas_sensor'
  | 'rfid_reader'
  | 'rfid_antenna'
  | 'manhole'
  | 'grounding_pit'
  | 'solar_array';

export interface InfraDeviceElement {
  id: string;
  type: InfraDeviceType;
  code: string;
  name: string;
  position: Point2D;
  /** Mounting elevation above ground (m) — e.g. 0m manhole/rack, 4.5m outdoor bullet camera */
  elevationOffset: number;
  /** Heading rotation in radians (shows camera FOV direction on 2D & 3D) */
  rotation: number;
  /** Optional camera field-of-view horizontal angle (degrees) */
  fovDeg?: number;
  /** Optional camera detection/view range (meters) */
  fovRange?: number;
  /** Optional parent building/warehouse zone id */
  zoneId?: string;
  /** Optional link to an imported custom 3D model (.GLB/.OBJ/etc.) in project.customModels */
  customModelId?: string;
  unitPrice: number;
  phase: WallPhase;
  note?: string;
  /** Optional field deployment metadata (Serial, MAC, IP, ODF port, status) */
  deployment?: DeviceDeploymentInfo;
}

export type CableRouteType =
  | 'fiber_optic'
  | 'control_cable'
  | 'cat6_utp'
  | 'power_cable'
  | 'conduit_hdpe';

export interface CableRouteElement {
  id: string;
  type: CableRouteType;
  code: string;
  name: string;
  /** Ordered polyline vertices on the site masterplan (meters) */
  points: Point2D[];
  /** Number of parallel cables running along this route */
  cableCount: number;
  /** Extra slack/service-loop allowance percentage (e.g. 10 = +10%) */
  slackPercent: number;
  unitPricePerMeter: number;
  phase: WallPhase;
  note?: string;
}

export type SitePathType = 'road' | 'fence';

export interface SitePathElement {
  id: string;
  type: SitePathType;
  name: string;
  points: Point2D[];
  /** Road width (e.g. 6m) or Fence thickness (e.g. 0.35m) */
  width: number;
  /** Fence wall height (e.g. 2.5m) or Road height (0.05m) */
  height: number;
  /** Whether the path closes back to the first vertex (common for site perimeter fences) */
  closed?: boolean;
  color: string;
  phase: WallPhase;
  note?: string;
}

export interface SiteDxfSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: string;
}

export interface SiteMasterplan {
  enabled: boolean;
  title: string;
  scaleLabel?: string;
  underlay?: BlueprintUnderlay | null;
  dxfLines?: SiteDxfSegment[];
  dxfFileName?: string;
  zones: SiteZoneBuilding[];
  devices: InfraDeviceElement[];
  routes: CableRouteElement[];
  /** Manual internal roads & site perimeter boundary fences */
  paths?: SitePathElement[];
  pins: SitePin[];
}

export type ElectricalPhase = 'L1' | 'L2' | 'L3' | '3P';
export type CircuitBusGroup = 'mains' | 'ups_feeder' | 'ups_load' | 'grounding';

export interface ElectricalCircuitItem {
  id: string;
  /** Circuit breaker symbol e.g. QF0, QF1, ĐH1, Q01 */
  breakerCode: string;
  /** Cable route code e.g. W01, W11, C-Q01, C-ĐH1 */
  cableCode: string;
  /** Source -> Destination */
  fromLabel: string;
  toLabel: string;
  busGroup: CircuitBusGroup;
  phase: ElectricalPhase;
  /** Rated / calculated load power in kW (0 for feeders/spares) */
  powerKw: number;
  /** Power factor (default 0.95 for IT/UPS loads, 0.90 for AC/mains) */
  powerFactor: number;
  /** Breaker specification e.g. iK60N 2P C16 */
  breakerSpec: string;
  /** Breaker rated current In (A) */
  breakerAmps: number;
  /** Cable type & cross-section e.g. Cu/PVC/PVC 3x4 */
  cableSpec: string;
  /** Measured / design cable length in meters */
  lengthMeters: number;
  /** Reserve / slack percentage (default 5%) */
  reservePercent: number;
  /** Fire-resistant cable flag (red label e.g. FR 3x2.5 for fire alarm) */
  fireResistant?: boolean;
  note?: string;
}

export interface ConstructionStepItem {
  id: string;
  code: string; // B1..B14
  title: string;
  description: string;
  holdPoint: string;
  status: 'pending' | 'in_progress' | 'done';
  completedAt?: string;
}

export interface CommissioningCheckItem {
  id: string;
  index: number;
  item: string;
  method: string;
  criteria: string;
  measuredValue: string;
  result: 'pending' | 'pass' | 'fail';
}

export interface ProjectIssueItem {
  id: string;
  index: number;
  title: string;
  proposal: string;
  owner: string;
  status: 'open' | 'confirmed' | 'resolved';
}

export interface ElectricalSystemData {
  panelCode: string; // TĐ. PP (PMC-TD)
  panelDimensionsMm: string; // 1600x700x400 + đế 100
  mainBreakerAmps: number; // 100A
  upsUnitKva: number; // 20 kVA
  upsUnitKw: number; // 20 kW
  upsCount: number; // 2 (1+1 parallel)
  upsMaxLoadPercent: number; // 80%
  coolingUnitKw: number; // 5.28 kW (18,000 BTU)
  coolingActiveCount: number; // 3 active (+1 standby N+1)
  circuits: ElectricalCircuitItem[];
  steps: ConstructionStepItem[];
  checks: CommissioningCheckItem[];
  issues: ProjectIssueItem[];
}

export interface VlanPlanRow {
  id: string;
  unitCode: string;
  purpose: string;
  vlanId: number;
  subnetCidr: string;
  gateway: string;
  note?: string;
}

export interface RackSlotItem {
  id: string;
  uStart: number; // 1..totalU (from bottom)
  uHeight: number; // 1..12
  hostname: string;
  deviceName: string;
  model?: string;
  serial?: string;
  ip?: string;
  category: 'odf' | 'switch' | 'nvr' | 'server' | 'ups' | 'pdu' | 'patch' | 'other';
}

export interface RackElevationPlan {
  id: string;
  name: string;
  location: string;
  totalU: 10 | 27 | 32 | 42;
  linkedDeviceId?: string;
  slots: RackSlotItem[];
}

export interface FiberSegmentRecord {
  id: string;
  siteLabel: string;
  segmentName: string;
  fiberType: '96FO' | '48FO' | '24FO' | '12FO' | '8FO' | '4FO';
  designMeters: number;
  deliveredMeters: number;
  usedCores: number;
  totalCores: number;
  linkedRouteId?: string;
  note?: string;
}

export interface OdfLabelRecord {
  id: string;
  label: string;
  poleCode: string;
  cameraRole: 'TT' | 'CD' | 'TC' | 'ANPR' | 'DOME' | 'OTHER';
  ipLastOctet: string;
  fullIp: string;
  odfNumber: number;
  portNumber: number;
  cameraName: string;
  cameraTypeLabel: string;
  linkedDeviceId?: string;
  note?: string;
}

export interface InspectionSubComponent {
  id: string;
  name: string;
  model: string;
  manufacturer: string;
  origin: string;
  unit: string;
  actualQty: number;
  coNumber: string;
  coDate: string;
  cqStatus: 'ok' | 'missing' | 'pending';
}

export interface InspectionEquipmentRecord {
  id: string;
  contractItem: string; // e.g. 1.6, 3.2, 3.3, 3.4
  sectionTitle: string;
  equipmentName: string;
  model: string;
  manufacturer: string;
  origin: string;
  unit: string;
  contractQty: number;
  actualQty: number;
  allocation: string;
  coNumber: string;
  coDate: string;
  cqStatus: 'ok' | 'missing' | 'pending';
  catalogStatus: 'ok' | 'missing';
  serialsText: string;
  testSheetCode: string;
  status: 'passed' | 'incomplete' | 'pending';
  subComponents: InspectionSubComponent[];
  note?: string;
}

export interface InspectionCommentRecord {
  id: string;
  source: string; // e.g. BTL86 / Chủ đầu tư / TVGS
  refCode: string;
  comment: string;
  resolution: string;
  owner: string;
  dueDate: string;
  status: 'open' | 'in_progress' | 'resolved';
}

export interface GanttTaskRecord {
  id: string;
  phaseGroup: string;
  name: string;
  crewLocation: string;
  startWeek: number;
  endWeek: number;
  workers: number;
  progressPercent: number;
  isMilestone?: boolean;
  note?: string;
}

export interface SitePersonnelRecord {
  id: string;
  fullName: string;
  role: string;
  crewLocation: string;
  idCardNumber: string;
  phone: string;
  vehiclePlate?: string;
  passExpiryDate?: string;
  safetyTrained: boolean;
  status: 'active' | 'pending' | 'expired';
  /** Optional extended identity fields for Giấy giới thiệu / Bản cam kết / Xác nhận nhân thân */
  birthDate?: string;
  hometown?: string;
  idIssueDate?: string;
  idIssuePlace?: string;
  commitmentSigned?: boolean;
}

export interface FieldPhotoLogRecord {
  id: string;
  dateIso: string; // YYYY-MM-DD
  weekLabel: string;
  crewLocation: string;
  workCategory: string;
  poleOrZone: string;
  caption: string;
  dataUrl: string;
  createdAt: string;
}

export interface ToolInventoryItem {
  id: string;
  category: 'Máy móc & Thiết bị' | 'Dụng cụ cầm tay' | 'Vật tư phụ & Bảo hộ';
  name: string;
  spec: string;
  quantity: number;
  unit: string;
  condition: 'normal' | 'missing_parts' | 'check_needed' | 'broken';
  crewLocation: string;
  note?: string;
}

export interface ToolTransferRecord {
  id: string;
  dateIso: string;
  itemName: string;
  quantity: number;
  unit: string;
  fromCrew: string;
  toCrew: string;
  receiver: string;
  note?: string;
}

export interface SoftwareLicenseRecord {
  id: string;
  productName: string;
  sku: string;
  channelCount: number;
  licenseKey: string;
  activatedAt?: string;
  expiresAt?: string;
  unitLocation: string;
  note?: string;
}

export interface KeyHandoverRecord {
  id: string;
  cabinetCode: string;
  location: string;
  keyCount: number;
  handedOverTo: string;
  handedOverAt?: string;
  status: 'pending' | 'handed_over';
}

export interface SystemCredentialRecord {
  id: string;
  systemName: string; // DigiCam, HikCentral, NVR, Switch, PLC
  ipOrUrl: string;
  username: string;
  password: string;
  roleNote: string;
}

export interface VehiclePassRecord {
  id: string;
  plateNumber: string;
  ownerName: string;
  unitDepartment: string;
  vehicleType: 'Ô tô' | 'Xe máy' | 'Xe chuyên dụng';
  cardCode: string;
  status: 'active' | 'revoked';
  /** Optional monthly pass metadata matching DanhSachVeThang / SPM */
  passType?: 'Vé tháng' | 'Nội bộ đơn vị' | 'Xe nhà thầu' | 'Khách';
  expiryDate?: string;
  note?: string;
}

export type AcceptanceDocPhase =
  | 'khoi_cong'
  | 'vat_lieu'
  | 'nghiem_thu_cv'
  | 'chay_thu_ban_giao'
  | 'nhat_ky_hoan_cong'
  | 'dao_tao_hdvh'
  | 'nhan_su_an_ninh';

export interface AcceptanceDocumentRecord {
  id: string;
  code: string; // e.g. '01', '02', ..., '42', 'NS-01'
  phase: AcceptanceDocPhase;
  title: string;
  docNumber: string;
  signDate: string; // YYYY-MM-DD or dd/MM/yyyy
  signTime?: string; // e.g. 8h00-10h00
  copiesCount: number;
  investorSigner: string;
  designSigner: string;
  supervisorSigner: string;
  contractorSigner: string;
  status: 'pending' | 'drafted' | 'signed' | 'handed_over';
  templateKey: string;
  note?: string;
}

export interface FiberSpliceRecord {
  id: string;
  rootOdf: string; // e.g. PHÒNG SERVER ODF 96-1
  rootCoreIndex: number; // 1..96
  branchOdf: string; // e.g. ODF 24-1 C04
  branchCoreIndex: number;
  poleCode: string; // e.g. C01
  cameraCode: string; // e.g. VT01-C01
  fiberCount: number; // e.g. 1 or 2 cores spliced
  tubeColorIndex: number; // 1..12 TIA-598
  coreColorIndex: number; // 1..12 TIA-598
  spliceLossDb?: number;
  status: 'planned' | 'spliced' | 'tested_otdr';
  note?: string;
}

export interface CableTrenchRecord {
  id: string;
  siteLabel: string;
  routeSegment: string; // e.g. C01 -> C02 -> Hố ga H1
  conduitType: 'Ống HDPE D40/30' | 'Ống HDPE D50/40' | 'Ống HDPE D65/50' | 'Ống thép IMC' | 'Đi nổi cột/tường';
  trenchType: 'Đào đất rãnh cáp' | 'Cắt bê tông' | 'Khoan qua đường' | 'Đi trên máng/cột';
  designMeters: number;
  actualMeters: number;
  manholeCount: number;
  poleCount: number;
  status: 'planned' | 'excavated' | 'conduit_laid' | 'restored';
  note?: string;
}

export interface AttendanceRecord {
  id: string;
  dateIso: string; // YYYY-MM-DD
  personnelName: string;
  crewLocation: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  workUnits: number; // 1.0, 0.5, 1.5
  overtimeHours: number;
  confirmedBy?: string;
  note?: string;
}

export interface WeeklyReportRecord {
  id: string;
  reportType: 'daily' | 'weekly';
  title: string;
  periodLabel: string; // e.g. Tuần 18 (03/10 - 09/10/2026)
  dateIso: string;
  crewLocation: string;
  authorName: string;
  completedWork: string;
  issuesAndProposals: string;
  nextPlan: string;
  workerCount: number;
  progressPercent: number;
}

export interface CameraProvisioningRecord {
  id: string;
  index: number;
  deviceType: string;
  brand: string;
  currentIp: string;
  newIp?: string;
  subnetMask: string;
  gateway: string;
  httpPort: number;
  sdkPort: number;
  macAddress: string;
  serialNumber: string;
  firmwareVersion?: string;
  poleCode?: string;
  osdName: string;
  newOsdName?: string;
  rtspMain?: string;
  rtspSub?: string;
  relativeX?: number; // Map_Localticon JSON coordinate
  relativeY?: number; // Map_Localticon JSON coordinate
  trackingEnabled?: boolean;
  motionEnabled?: boolean;
  onvifEnabled?: boolean;
  status: 'discovered' | 'planned' | 'applied' | 'verified';
  linkedSiteDeviceId?: string;
  note?: string;
}

export interface TechnicalSpecComplianceRecord {
  id: string;
  itemCode: string; // e.g. 1.1, 1.6, 3.2
  equipmentName: string;
  requiredSpec: string;
  offeredModel: string;
  offeredSpec: string;
  manufacturerOrigin: string;
  catalogRef: string;
  warrantyMonths: number;
  compliance: 'pass' | 'equivalent' | 'pending' | 'deviation';
  note?: string;
}

export interface EnterpriseOperationsData {
  programName: string;
  contractCode: string;
  contractorName: string;
  siteUnitCode: string;
  totalWeeks: number;
  contractStartDate: string;
  vlanPlans: VlanPlanRow[];
  rackLayouts: RackElevationPlan[];
  fiberSegments: FiberSegmentRecord[];
  odfLabels: OdfLabelRecord[];
  inspectionItems: InspectionEquipmentRecord[];
  inspectionComments: InspectionCommentRecord[];
  ganttTasks: GanttTaskRecord[];
  personnel: SitePersonnelRecord[];
  fieldLogs: FieldPhotoLogRecord[];
  toolInventory: ToolInventoryItem[];
  toolTransfers: ToolTransferRecord[];
  licenses: SoftwareLicenseRecord[];
  keyHandovers: KeyHandoverRecord[];
  systemCredentials: SystemCredentialRecord[];
  vehiclePasses: VehiclePassRecord[];
  /** Extended full-company operational datasets */
  investorName?: string;
  packageName?: string;
  supervisorOrgName?: string;
  designOrgName?: string;
  acceptanceDocs?: AcceptanceDocumentRecord[];
  fiberSplices?: FiberSpliceRecord[];
  cableTrenches?: CableTrenchRecord[];
  attendanceLogs?: AttendanceRecord[];
  weeklyReports?: WeeklyReportRecord[];
  cameraProvisioning?: CameraProvisioningRecord[];
  technicalSpecs?: TechnicalSpecComplianceRecord[];
}

export interface CameraBookmark {
  id: string;
  name: string;
  scope: 'building' | 'site';
  floorIndex: number;
  position: Point3D;
  target: Point3D;
  fov: number;
  thumbnailDataUrl?: string;
  createdAt: string;
}

export interface ClientPortalComment {
  id: string;
  authorName: string;
  authorRole: 'client' | 'supervisor' | 'contractor';
  scope: 'building' | 'site';
  floorIndex: number;
  position?: Point3D;
  text: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface ClientApprovalRecord {
  status: 'pending' | 'approved' | 'changes_requested';
  reviewerName: string;
  reviewerOrg?: string;
  note: string;
  decidedAt: string;
}

export interface OrgPricebookEntry {
  id: string;
  code: string;
  name: string;
  targetType: 'material' | 'site_device' | 'site_cable' | 'furniture' | 'cable_tray';
  targetKey: string;
  unit: string;
  unitPrice: number;
  region: string;
  note?: string;
  updatedAt: string;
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
  /** Custom cable-tray type definitions for this project */
  customCableTrayTypes?: CableTrayTypeDefinition[];
  /** Optional compound / campus-scale site masterplan with multi-building drill-down & ELV infrastructure */
  site?: SiteMasterplan;
  /** Optional Electrical Distribution Panel (TĐ.PP), Parallel UPS 1+1, Cable Schedule & Commissioning tracker */
  electrical?: ElectricalSystemData;
  /** Optional Enterprise Lifecycle Operations (Assets/IP, Rack 42U, Fiber/ODF, ANAT CO/CQ, Gantt, Tools, Handover) */
  enterprise?: EnterpriseOperationsData;
  /** Saved 3D camera presentation bookmarks */
  cameraBookmarks?: CameraBookmark[];
  /** Client / Supervisor portal comments & approval state */
  portalComments?: ClientPortalComment[];
  clientApproval?: ClientApprovalRecord;
  createdAt: string;
  updatedAt: string;
}

export interface BOQLineItem {
  id: string;
  code: string;
  name: string;
  category: MaterialCategory;
  quantity: number;
  unit: 'm2' | 'm3' | 'm' | 'bộ' | 'cái';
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
  raisedFloorArea: number;
  raisedFloorTileCount: number;
  cableTrayLength: number;
  cableTrayTotal: number;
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
    id: 'mat-floor-raised',
    name: 'Sàn nâng kỹ thuật 600×600 (Chân đế +150mm)',
    category: 'raised_floor',
    color: '#CBD5E1',
    unit: 'm2',
    unitPrice: 1250000,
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
    customCableTrayTypes: [],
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

export function createEmptySiteMasterplan(title = 'Tổng mặt bằng khu vực & Hạ tầng truyền dẫn'): SiteMasterplan {
  return {
    enabled: true,
    title,
    scaleLabel: '1:1 MÉT',
    underlay: null,
    dxfLines: [],
    zones: [],
    devices: [],
    routes: [],
    pins: [],
  };
}

export function createEmptyBuildingFloors(
  buildingCode: string,
  buildingName: string,
  floorCount = 1,
  ceilingHeight = 5.5,
  footprint?: { width: number; depth: number },
  isWarehouse = true
): FloorLevel[] {
  const safeFloors = Math.max(1, Math.min(20, Math.round(floorCount)));
  const levels: FloorLevel[] = [];
  for (let i = 0; i < safeFloors; i++) {
    const walls: WallElement[] = [];
    const rooms: RoomSpace[] = [];
    if (footprint && footprint.width >= 2 && footprint.depth >= 2) {
      const hw = Math.round((footprint.width / 2) * 100) / 100;
      const hd = Math.round((footprint.depth / 2) * 100) / 100;
      const p1 = { x: -hw, y: -hd };
      const p2 = { x: hw, y: -hd };
      const p3 = { x: hw, y: hd };
      const p4 = { x: -hw, y: hd };
      const thick = isWarehouse ? 0.22 : 0.15;
      const pairs: Array<[Point2D, Point2D]> = [
        [p1, p2],
        [p2, p3],
        [p3, p4],
        [p4, p1],
      ];
      pairs.forEach(([start, end], wIdx) => {
        walls.push({
          id: `w-${buildingCode}-${i + 1}-${wIdx + 1}`,
          start,
          end,
          thickness: thick,
          height: ceilingHeight,
          phase: 'existing',
          materialId: 'mat-paint-white',
          captureSource: 'manual',
        });
      });
      rooms.push({
        id: `room-${buildingCode}-${i + 1}-main`,
        name: safeFloors === 1 ? buildingName : `${buildingName} - Tầng ${i + 1}`,
        polygon: [p1, p2, p3, p4],
        floorMaterialId: isWarehouse ? 'mat-floor-tile' : 'mat-floor-wood',
        autoDetected: true,
      });
    }

    levels.push({
      id: `floor-${buildingCode}-${i + 1}`,
      name: `Tầng ${i + 1} (Cos +${(i * ceilingHeight).toFixed(2)})`,
      elevation: Math.round(i * ceilingHeight * 1000) / 1000,
      defaultCeilingHeight: ceilingHeight,
      ceilingType: isWarehouse && i === safeFloors - 1 ? 'pitched_metal' : 'none',
      walls,
      openings: [],
      rooms,
      pins: [],
      furniture: [],
      structures: [],
      underlay: null,
    });
  }
  return levels;
}

export function createSampleCompoundSiteMasterplan(): SiteMasterplan {
  const makeRect = (cx: number, cy: number, w: number, h: number): Point2D[] => [
    { x: cx - w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy + h / 2 },
    { x: cx - w / 2, y: cy + h / 2 },
  ];

  const zoneSpecs: Array<{
    id: string;
    code: string;
    name: string;
    group: SiteBuildingGroup;
    cx: number;
    cy: number;
    w: number;
    d: number;
    floors: number;
    h: number;
    color: string;
    note: string;
  }> = [
    {
      id: 'zone-s3',
      code: 'S3',
      name: 'Nhà chỉ huy & Trung tâm điều hành',
      group: 'residential',
      cx: -6,
      cy: -76,
      w: 24,
      d: 18,
      floors: 2,
      h: 7.2,
      color: '#3B82F6',
      note: 'Tủ trung tâm hệ thống kho thông minh',
    },
    {
      id: 'zone-k12',
      code: 'K12',
      name: 'Kho K12',
      group: 'warehouse',
      cx: -6,
      cy: -44,
      w: 40,
      d: 20,
      floors: 1,
      h: 6.5,
      color: '#64748B',
      note: 'Khí tài vận chuyển',
    },
    {
      id: 'zone-k13',
      code: 'K13',
      name: 'Kho K13',
      group: 'warehouse',
      cx: -6,
      cy: -14,
      w: 44,
      d: 20,
      floors: 1,
      h: 6.5,
      color: '#64748B',
      note: 'Khí tài vận chuyển',
    },
    {
      id: 'zone-k14',
      code: 'K14',
      name: 'Kho K14',
      group: 'warehouse',
      cx: -6,
      cy: 16,
      w: 46,
      d: 20,
      floors: 1,
      h: 6.5,
      color: '#64748B',
      note: 'Khí tài vận chuyển',
    },
    {
      id: 'zone-k15',
      code: 'K15',
      name: 'Kho K15',
      group: 'warehouse',
      cx: -4,
      cy: 48,
      w: 52,
      d: 26,
      floors: 1,
      h: 7.0,
      color: '#0EA5E9',
      note: 'Khí tài trinh sát',
    },
    {
      id: 'zone-k24',
      code: 'K24',
      name: 'Kho K24',
      group: 'warehouse',
      cx: -64,
      cy: 48,
      w: 46,
      d: 24,
      floors: 1,
      h: 7.0,
      color: '#0EA5E9',
      note: 'Khí tài trinh sát',
    },
    {
      id: 'zone-k25',
      code: 'K25',
      name: 'Kho K25',
      group: 'warehouse',
      cx: -64,
      cy: 12,
      w: 46,
      d: 22,
      floors: 1,
      h: 6.5,
      color: '#8B5CF6',
      note: 'Khí tài đề phòng',
    },
    {
      id: 'zone-k9',
      code: 'K9',
      name: 'Kho K9',
      group: 'warehouse',
      cx: 48,
      cy: -44,
      w: 36,
      d: 20,
      floors: 1,
      h: 6.5,
      color: '#64748B',
      note: 'Khí tài vận chuyển',
    },
  ];

  const zones: SiteZoneBuilding[] = zoneSpecs.map((z) => ({
    id: z.id,
    code: z.code,
    name: z.name,
    group: z.group,
    floorCount: z.floors,
    plannedAreaM2: Math.round(z.w * z.d * z.floors),
    heightMeters: z.h,
    polygon: makeRect(z.cx, z.cy, z.w, z.d),
    color: z.color,
    phase: 'existing',
    note: z.note,
    floors: createEmptyBuildingFloors(
      z.code,
      z.name,
      z.floors,
      z.group === 'warehouse' ? z.h : 3.2,
      { width: z.w, depth: z.d },
      z.group === 'warehouse'
    ),
  }));

  const devices: InfraDeviceElement[] = [
    {
      id: 'dev-central-s3',
      type: 'central_cabinet',
      code: 'TT-S3',
      name: 'Tủ trung tâm hệ thống kho thông minh',
      position: { x: -6, y: -74 },
      elevationOffset: 0,
      rotation: 0,
      zoneId: 'zone-s3',
      unitPrice: 48000000,
      phase: 'new',
    },
    {
      id: 'dev-mh-1',
      type: 'manhole',
      code: 'HG-01',
      name: 'Hố ga kéo cáp 01 (Ngã 3 K12)',
      position: { x: -34, y: -56 },
      elevationOffset: 0,
      rotation: 0,
      unitPrice: 6500000,
      phase: 'new',
    },
    {
      id: 'dev-mh-2',
      type: 'manhole',
      code: 'HG-02',
      name: 'Hố ga kéo cáp 02 (Giữa K13-K25)',
      position: { x: -34, y: -14 },
      elevationOffset: 0,
      rotation: 0,
      unitPrice: 6500000,
      phase: 'new',
    },
    {
      id: 'dev-mh-3',
      type: 'manhole',
      code: 'HG-03',
      name: 'Hố ga kéo cáp 03 (Giữa K14-K25)',
      position: { x: -34, y: 16 },
      elevationOffset: 0,
      rotation: 0,
      unitPrice: 6500000,
      phase: 'new',
    },
    {
      id: 'dev-mh-4',
      type: 'manhole',
      code: 'HG-04',
      name: 'Hố ga kéo cáp 04 (Giữa K15-K24)',
      position: { x: -34, y: 48 },
      elevationOffset: 0,
      rotation: 0,
      unitPrice: 6500000,
      phase: 'new',
    },
    {
      id: 'dev-rack-k12',
      type: 'network_rack',
      code: 'RACK-K12',
      name: 'Tủ Rack mạng Kho K12',
      position: { x: -24, y: -44 },
      elevationOffset: 0,
      rotation: 0,
      zoneId: 'zone-k12',
      unitPrice: 12500000,
      phase: 'new',
    },
    {
      id: 'dev-rack-k15',
      type: 'network_rack',
      code: 'RACK-K15',
      name: 'Tủ Rack mạng Kho K15',
      position: { x: -27, y: 48 },
      elevationOffset: 0,
      rotation: 0,
      zoneId: 'zone-k15',
      unitPrice: 12500000,
      phase: 'new',
    },
    {
      id: 'dev-rack-k24',
      type: 'network_rack',
      code: 'RACK-K24',
      name: 'Tủ Rack mạng Kho K24',
      position: { x: -43, y: 48 },
      elevationOffset: 0,
      rotation: 0,
      zoneId: 'zone-k24',
      unitPrice: 12500000,
      phase: 'new',
    },
    {
      id: 'dev-cam-1',
      type: 'bullet_camera',
      code: 'CAM-01',
      name: 'Camera ngoài trời góc K12',
      position: { x: -26, y: -34 },
      elevationOffset: 4.5,
      rotation: Math.PI * 0.75,
      fovDeg: 70,
      fovRange: 26,
      zoneId: 'zone-k12',
      unitPrice: 14500000,
      phase: 'new',
    },
    {
      id: 'dev-cam-2',
      type: 'bullet_camera',
      code: 'CAM-02',
      name: 'Camera ngoài trời góc K15',
      position: { x: 22, y: 35 },
      elevationOffset: 4.5,
      rotation: -Math.PI * 0.25,
      fovDeg: 70,
      fovRange: 28,
      zoneId: 'zone-k15',
      unitPrice: 14500000,
      phase: 'new',
    },
    {
      id: 'dev-cam-3',
      type: 'bullet_camera',
      code: 'CAM-03',
      name: 'Camera ngoài trời góc K24',
      position: { x: -87, y: 60 },
      elevationOffset: 4.5,
      rotation: Math.PI * 0.25,
      fovDeg: 70,
      fovRange: 28,
      zoneId: 'zone-k24',
      unitPrice: 14500000,
      phase: 'new',
    },
    {
      id: 'dev-sensor-k15',
      type: 'temp_humidity_sensor',
      code: 'CB-ND-K15',
      name: 'Cảm biến nhiệt độ, độ ẩm K15',
      position: { x: -4, y: 48 },
      elevationOffset: 2.8,
      rotation: 0,
      zoneId: 'zone-k15',
      unitPrice: 3800000,
      phase: 'new',
    },
    {
      id: 'dev-rfid-k15',
      type: 'rfid_reader',
      code: 'RFID-K15',
      name: 'Đầu đọc RFID cửa kho K15',
      position: { x: -30, y: 42 },
      elevationOffset: 2.4,
      rotation: 0,
      zoneId: 'zone-k15',
      unitPrice: 18500000,
      phase: 'new',
    },
  ];

  const routes: CableRouteElement[] = [
    {
      id: 'route-fo-trunk',
      type: 'fiber_optic',
      code: 'FO-TRUNK',
      name: 'Tuyến cáp quang trục chính S3 → K12 → K15',
      points: [
        { x: -6, y: -74 },
        { x: -6, y: -56 },
        { x: -34, y: -56 },
        { x: -34, y: -14 },
        { x: -34, y: 16 },
        { x: -34, y: 48 },
      ],
      cableCount: 1,
      slackPercent: 10,
      unitPricePerMeter: 45000,
      phase: 'new',
      note: 'Cáp quang Singlemode 12FO luồn ống HDPE',
    },
    {
      id: 'route-fo-k9',
      type: 'fiber_optic',
      code: 'FO-K9',
      name: 'Nhánh cáp quang S3 → Kho K9',
      points: [
        { x: -6, y: -56 },
        { x: 48, y: -56 },
        { x: 48, y: -44 },
      ],
      cableCount: 1,
      slackPercent: 10,
      unitPricePerMeter: 45000,
      phase: 'new',
    },
    {
      id: 'route-fo-k15-k24',
      type: 'fiber_optic',
      code: 'FO-K15-K24',
      name: 'Nhánh cáp quang Hố ga 04 → K15 & K24',
      points: [
        { x: -43, y: 48 },
        { x: -34, y: 48 },
        { x: -27, y: 48 },
      ],
      cableCount: 1,
      slackPercent: 10,
      unitPricePerMeter: 45000,
      phase: 'new',
    },
    {
      id: 'route-cat6-k15',
      type: 'cat6_utp',
      code: 'CAT6-K15',
      name: 'Tuyến cáp mạng CAT6 nhánh Kho K15',
      points: [
        { x: -27, y: 48 },
        { x: -4, y: 48 },
        { x: 22, y: 35 },
      ],
      cableCount: 2,
      slackPercent: 8,
      unitPricePerMeter: 18000,
      phase: 'new',
    },
  ];

  return {
    enabled: true,
    title: 'MẶT BẰNG TRUYỀN DẪN DỮ LIỆU — PHÂN KHU KHO MẪU',
    scaleLabel: '1:1 MÉT',
    underlay: null,
    dxfLines: [],
    zones,
    devices,
    routes,
    pins: [],
  };
}

export function createSampleCompoundProject(): KuboProject {
  const now = new Date().toISOString();
  const site = createSampleCompoundSiteMasterplan();
  const firstZone = site.zones[0];
  return {
    schemaVersion: '1.0.0',
    id: `proj-kubo-site-${Date.now()}`,
    name: 'Phân khu Kho Thông minh — Tổng mặt bằng & ELV',
    address: 'Phân khu K61 — Khảo sát hạ tầng truyền dẫn',
    clientName: 'Ban Quản lý Dự án',
    displayUnit: 'm',
    currency: 'VND',
    createdAt: now,
    updatedAt: now,
    materials: DEFAULT_MATERIALS.map((m) => ({ ...m })),
    floors: firstZone.floors.map((f) => ({ ...f })),
    site,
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
