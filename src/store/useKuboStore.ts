import { create } from 'zustand';
import {
  DEFAULT_MATERIALS,
  createEmptyProject,
  createSampleApartmentProject,
  type BlueprintUnderlay,
  type CaptureSource,
  type CeilingType,
  type CeilingViewMode,
  type CustomModelAsset,
  type DisplayUnit,
  type DoorVariant,
  type FloorLevel,
  type FurnitureElement,
  type FurniturePresetId,
  type KuboProject,
  type OpeningElement,
  type OpeningType,
  type OpeningVariant,
  type PhaseFilter,
  type PinCategory,
  type PinPhoto,
  type Point2D,
  type Point3D,
  type RoomSpace,
  type SitePin,
  type StructureElement,
  type StructureShape,
  type StructureType,
  type WallElement,
  type WallPhase,
  type WindowVariant,
} from '../core/schema/kuboSchema';
import {
  detectClosedRooms,
  distance2D,
  polygonCentroid,
  roundToMm,
  wallAngle,
  wallLength,
} from '../core/geometry/geometryEngine';
import { getDoorPreset, getWindowPreset } from '../core/architecture/architecturalCatalog';
import { getFurniturePreset } from '../core/furniture/furnitureCatalog';
import {
  ensureCustomModelLoaded,
  evictCachedCustomModel,
} from '../core/models/customModelLoader';
import { deleteModelBinary } from '../core/models/customModelStorage';
import {
  deleteMediaDataUrl,
  loadMediaDataUrl,
  saveMediaDataUrl,
} from '../core/models/mediaStorage';
import type { NormalizedScanResult } from '../core/scan/roomScanNormalizer';

export type EditorTool =
  | 'select'
  | 'pan'
  | 'wall'
  | 'room'
  | 'door'
  | 'window'
  | 'measure'
  | 'pin'
  | 'furniture'
  | 'structure'
  | 'ceiling';
export type ViewMode = 'split' | '2d' | '3d';
export type RightPanelTab = 'boq' | 'inspector';
export type BoqScope = 'active_floor' | 'all_floors';

export type SelectionTarget =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'room'; id: string }
  | { type: 'pin'; id: string }
  | { type: 'furniture'; id: string }
  | { type: 'structure'; id: string }
  | null;

export interface SavedProjectEntry {
  id: string;
  name: string;
  clientName: string;
  address: string;
  wallCount: number;
  roomCount: number;
  totalFloorArea: number;
  savedAt: string;
  project: KuboProject;
}

const SAVED_PROJECTS_KEY = 'kubo_saved_projects_v1';

export function getActiveFloor(project: KuboProject, activeFloorIndex: number): FloorLevel {
  const safeIdx = Math.max(0, Math.min(project.floors.length - 1, activeFloorIndex));
  const floor = project.floors[safeIdx] ?? project.floors[0];
  return {
    ...floor,
    furniture: floor.furniture ?? [],
    structures: floor.structures ?? [],
    underlay: floor.underlay ?? null,
  };
}

function recalculateElevations(floors: FloorLevel[]): FloorLevel[] {
  let elev = 0;
  return floors.map((f, idx) => {
    const nextElevation = idx === 0 ? 0 : roundToMm(elev);
    elev = nextElevation + f.defaultCeilingHeight;
    return {
      ...f,
      elevation: nextElevation,
      furniture: f.furniture ?? [],
      structures: f.structures ?? [],
      underlay: f.underlay ?? null,
    };
  });
}

function sanitizeImageDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);base64,/i.test(trimmed)
    ? trimmed
    : undefined;
}

function sanitizeImportedProject(parsed: KuboProject): KuboProject {
  const safeMaterials =
    Array.isArray(parsed.materials) && parsed.materials.length > 0
      ? parsed.materials
      : DEFAULT_MATERIALS.map((m) => ({ ...m }));
  const safeCustomModels = Array.isArray(parsed.customModels)
    ? parsed.customModels.map((asset) => ({
        ...asset,
        thumbnailDataUrl: sanitizeImageDataUrl(asset.thumbnailDataUrl),
      }))
    : [];
  const safeFloors: FloorLevel[] = parsed.floors.map((fl, idx) => {
    const ceiling = Number(fl?.defaultCeilingHeight);
    const safeCeiling = Number.isFinite(ceiling) && ceiling >= 1.5 && ceiling <= 20 ? ceiling : 2.8;
    const rawUnderlay = fl?.underlay;
    const safeUnderlay = rawUnderlay
      ? {
          ...rawUnderlay,
          dataUrl: sanitizeImageDataUrl(rawUnderlay.dataUrl),
        }
      : null;
    const safePins: SitePin[] = Array.isArray(fl?.pins)
      ? fl.pins.map((pin) => ({
          ...pin,
          photos: Array.isArray(pin.photos)
            ? pin.photos.map((ph) => ({
                ...ph,
                dataUrl: sanitizeImageDataUrl(ph.dataUrl) ?? '',
              }))
            : undefined,
        }))
      : [];
    return {
      id: typeof fl?.id === 'string' && fl.id.trim() ? fl.id : `floor-${idx + 1}`,
      name: typeof fl?.name === 'string' && fl.name.trim() ? fl.name : `Tầng ${idx + 1}`,
      elevation: Number.isFinite(Number(fl?.elevation)) ? Number(fl.elevation) : 0,
      defaultCeilingHeight: safeCeiling,
      ...(fl?.ceilingType ? { ceilingType: fl.ceilingType } : {}),
      ...(fl?.ceilingColor ? { ceilingColor: fl.ceilingColor } : {}),
      walls: Array.isArray(fl?.walls) ? fl.walls : [],
      openings: Array.isArray(fl?.openings) ? fl.openings : [],
      rooms: Array.isArray(fl?.rooms) ? fl.rooms : [],
      pins: safePins,
      furniture: Array.isArray(fl?.furniture) ? fl.furniture : [],
      structures: Array.isArray(fl?.structures) ? fl.structures : [],
      underlay: safeUnderlay,
    };
  });

  return {
    ...parsed,
    id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id : `kubo-${Date.now()}`,
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'Dự án nhập từ JSON',
    address: typeof parsed.address === 'string' ? parsed.address : '',
    clientName: typeof parsed.clientName === 'string' ? parsed.clientName : '',
    displayUnit: parsed.displayUnit === 'mm' ? 'mm' : 'm',
    currency: typeof parsed.currency === 'string' && parsed.currency.trim() ? parsed.currency : 'VND',
    materials: safeMaterials,
    customModels: safeCustomModels,
    floors: safeFloors,
  };
}

function normalizeLoadedProject(project: KuboProject): KuboProject {
  const customModels = Array.isArray(project.customModels) ? project.customModels : [];
  for (const asset of customModels) {
    void ensureCustomModelLoaded(asset);
  }
  const floors = project.floors.map((f) => {
    if (f.underlay) {
      if (f.underlay.dataUrl) {
        void saveMediaDataUrl(f.underlay.id, f.underlay.dataUrl);
      } else {
        void loadMediaDataUrl(f.underlay.id);
      }
    }
    const pins = Array.isArray(f.pins) ? f.pins : [];
    for (const pin of pins) {
      for (const ph of pin.photos ?? []) {
        if (ph.dataUrl) {
          void saveMediaDataUrl(ph.id, ph.dataUrl);
        } else {
          void loadMediaDataUrl(ph.id);
        }
      }
    }
    return {
      ...f,
      walls: Array.isArray(f.walls) ? f.walls : [],
      openings: Array.isArray(f.openings) ? f.openings : [],
      rooms: Array.isArray(f.rooms) ? f.rooms : [],
      pins,
      furniture: Array.isArray(f.furniture) ? f.furniture : [],
      structures: Array.isArray(f.structures) ? f.structures : [],
      underlay: f.underlay ?? null,
    };
  });
  return {
    ...project,
    customModels,
    floors: recalculateElevations(floors),
  };
}

function loadSavedProjects(): SavedProjectEntry[] {
  try {
    const raw = localStorage.getItem(SAVED_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedProjectEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedProjects(entries: SavedProjectEntry[]): boolean {
  try {
    localStorage.setItem(SAVED_PROJECTS_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

function isCustomModelReferenced(
  modelId: string,
  projects: KuboProject[],
  savedEntries: SavedProjectEntry[]
): boolean {
  for (const proj of projects) {
    if ((proj.customModels ?? []).some((m) => m.id === modelId)) return true;
  }
  for (const entry of savedEntries) {
    if ((entry.project.customModels ?? []).some((m) => m.id === modelId)) return true;
  }
  return false;
}

function isMediaIdReferenced(
  mediaId: string,
  projects: KuboProject[],
  savedEntries: SavedProjectEntry[]
): boolean {
  const checkProject = (proj: KuboProject): boolean => {
    for (const fl of proj.floors) {
      if (fl.underlay?.id === mediaId) return true;
      for (const pin of fl.pins ?? []) {
        if ((pin.photos ?? []).some((ph) => ph.id === mediaId)) return true;
      }
    }
    return false;
  };
  for (const proj of projects) {
    if (checkProject(proj)) return true;
  }
  for (const entry of savedEntries) {
    if (checkProject(entry.project)) return true;
  }
  return false;
}

function computeTotalFloorArea(project: KuboProject): number {
  let total = 0;
  for (const floor of project.floors) {
    for (const r of floor.rooms) {
      if (r.polygon.length < 3) continue;
      let sum = 0;
      for (let i = 0; i < r.polygon.length; i++) {
        const p1 = r.polygon[i];
        const p2 = r.polygon[(i + 1) % r.polygon.length];
        sum += p1.x * p2.y - p2.x * p1.y;
      }
      total += Math.abs(sum) / 2;
    }
  }
  return Math.round(total * 100) / 100;
}

function cloneProject(project: KuboProject): KuboProject {
  if (typeof structuredClone === 'function') {
    return structuredClone(project);
  }
  return JSON.parse(JSON.stringify(project)) as KuboProject;
}

function updateFloorAt(
  project: KuboProject,
  floorIndex: number,
  updater: (floor: FloorLevel) => FloorLevel
): KuboProject {
  const safeIdx = Math.max(0, Math.min(project.floors.length - 1, floorIndex));
  const floors = project.floors.map((f, idx) =>
    idx === safeIdx
      ? updater({
          ...f,
          furniture: f.furniture ?? [],
          structures: f.structures ?? [],
          underlay: f.underlay ?? null,
        })
      : f
  );
  return {
    ...project,
    floors,
    updatedAt: new Date().toISOString(),
  };
}

interface KuboStoreState {
  project: KuboProject;
  activeFloorIndex: number;
  showAllFloors3D: boolean;
  showBelowFloorGhost2D: boolean;
  boqScope: BoqScope;
  phaseFilter: PhaseFilter;
  defaultDrawPhase: WallPhase;
  furniturePanelOpen: boolean;
  importModelModalOpen: boolean;
  floorplanImportModalOpen: boolean;
  floorplanImportFromUnderlay: boolean;
  activeFurniturePresetId: FurniturePresetId;
  activeCustomModelId: string | null;
  furniturePlaceRotation: number;

  // Field Survey Suite: Structures (Column/Beam/Shaft) + Blueprint Underlay
  activeStructureType: StructureType;
  activeStructureShape: StructureShape;
  structurePlaceRotation: number;
  underlayPanelOpen: boolean;
  underlayCalibrating: boolean;

  savedProjects: SavedProjectEntry[];
  isDirty: boolean;
  toastMessage: string | null;
  activeTool: EditorTool;
  viewMode: ViewMode;
  rightTab: RightPanelTab;
  selection: SelectionTarget;
  sunlightMode: boolean;
  orthoSnap: boolean;
  gridSnap: boolean;
  defaultWallThickness: number;
  defaultDrawWallHeight: number | null;
  activeDoorVariant: DoorVariant;
  activeWindowVariant: WindowVariant;
  activeCeilingType: CeilingType;
  activeCeilingHeight: number | null;
  ceilingViewMode: CeilingViewMode;
  walkMode3D: boolean;
  laserPanelOpen: boolean;
  scanModalOpen: boolean;
  projectModalMode: 'new' | 'open' | null;
  rightPanelOpen: boolean;
  mobileSheetOpen: boolean;
  past: KuboProject[];
  future: KuboProject[];
  lastSavedAt: string | null;
  cameraFitNonce: number;

  pushHistorySnapshot: () => void;

  setActiveTool: (tool: EditorTool) => void;
  setViewMode: (mode: ViewMode) => void;
  setRightTab: (tab: RightPanelTab) => void;
  setSelection: (sel: SelectionTarget) => void;
  toggleSunlightMode: () => void;
  toggleOrthoSnap: () => void;
  toggleGridSnap: () => void;
  setDefaultWallThickness: (thicknessM: number) => void;
  setDefaultDrawWallHeight: (heightM: number | null) => void;
  setActiveDoorVariant: (variant: DoorVariant) => void;
  setActiveWindowVariant: (variant: WindowVariant) => void;
  setActiveCeilingType: (type: CeilingType) => void;
  setActiveCeilingHeight: (heightM: number | null) => void;
  setCeilingViewMode: (mode: CeilingViewMode) => void;
  setWalkMode3D: (active: boolean) => void;
  applyCeilingToRoom: (roomId: string, ceilingType?: CeilingType, heightM?: number | null, syncWalls?: boolean) => void;
  applyCeilingToAllRooms: (ceilingType?: CeilingType, heightM?: number | null) => void;
  applyFloorRoofCeiling: (ceilingType: CeilingType, heightM?: number) => void;
  setLaserPanelOpen: (open: boolean) => void;
  setScanModalOpen: (open: boolean) => void;
  setProjectModalMode: (mode: 'new' | 'open' | null) => void;
  setRightPanelOpen: (open: boolean) => void;
  toggleRightPanel: () => void;
  setMobileSheetOpen: (open: boolean) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Multi-Floor actions
  setActiveFloorIndex: (index: number) => void;
  addFloor: (options?: { name?: string; copyWallsFromActive?: boolean; ceilingHeight?: number }) => void;
  updateFloorMeta: (
    index: number,
    patch: Partial<Pick<FloorLevel, 'name' | 'defaultCeilingHeight' | 'ceilingType' | 'ceilingColor'>>
  ) => void;
  deleteFloor: (index: number) => void;
  toggleShowAllFloors3D: () => void;
  toggleShowBelowFloorGhost2D: () => void;
  setBoqScope: (scope: BoqScope) => void;

  // Phase Filter & Draw Phase actions
  setPhaseFilter: (filter: PhaseFilter) => void;
  setDefaultDrawPhase: (phase: WallPhase) => void;

  // Furniture Library & Custom 3D Models CRUD actions
  setFurniturePanelOpen: (open: boolean) => void;
  setImportModelModalOpen: (open: boolean) => void;
  setFloorplanImportModalOpen: (open: boolean, options?: { fromUnderlay?: boolean }) => void;
  setActiveFurniturePreset: (presetId: FurniturePresetId, activateTool?: boolean) => void;
  setActiveCustomModel: (modelId: string, activateTool?: boolean) => void;
  rotateFurniturePlacement: () => void;
  addCustomModelToLibrary: (asset: CustomModelAsset) => void;
  removeCustomModelFromLibrary: (modelId: string) => void;
  addCustomModelInstance: (modelId: string, position: Point2D, rotation?: number) => FurnitureElement | null;
  addFurniture: (presetId: FurniturePresetId, position: Point2D, rotation?: number) => FurnitureElement;
  updateFurniture: (id: string, patch: Partial<FurnitureElement>, options?: { skipHistory?: boolean }) => void;
  rotateFurniture: (id: string, deltaRad?: number) => void;
  duplicateFurniture: (id: string) => FurnitureElement | null;
  deleteFurniture: (id: string) => void;

  applyNormalizedScan: (result: NormalizedScanResult, scanLabel?: string) => void;
  applyImportedFloorplan: (payload: {
    walls: WallElement[];
    openings?: OpeningElement[];
    rooms: RoomSpace[];
    structures?: StructureElement[];
    underlay?: BlueprintUnderlay | null;
    label?: string;
    targetMode?: 'replace' | 'merge' | 'new_floor';
  }) => void;
  applyImportedDxfFloorplan: (walls: WallElement[], rooms: RoomSpace[], label?: string) => void;

  setDisplayUnit: (unit: DisplayUnit) => void;
  updateProjectMeta: (patch: Partial<Pick<KuboProject, 'name' | 'address' | 'clientName'>>) => void;

  saveCurrentProject: (customName?: string) => SavedProjectEntry;
  openSavedProject: (projectId: string) => void;
  deleteSavedProject: (projectId: string) => void;
  createBlankProject: (meta?: { name?: string; clientName?: string; address?: string; ceilingHeight?: number }) => void;

  addWall: (start: Point2D, end: Point2D, captureSource?: CaptureSource) => WallElement | null;
  addRectangularRoom: (a: Point2D, b: Point2D) => boolean;
  addWallByLaser: (direction: 'N' | 'E' | 'S' | 'W', lengthMeters: number) => WallElement | null;
  updateWall: (id: string, patch: Partial<WallElement>, options?: { skipHistory?: boolean }) => void;
  setWallLengthExact: (id: string, lengthMeters: number) => void;
  deleteWall: (id: string) => void;

  addOpening: (
    wallId: string,
    type: OpeningType,
    offsetFromStart: number,
    opts?: { variant?: OpeningVariant }
  ) => OpeningElement | null;
  updateOpening: (id: string, patch: Partial<OpeningElement>) => void;
  deleteOpening: (id: string) => void;

  updateRoom: (
    id: string,
    patch: Partial<Pick<RoomSpace, 'name' | 'floorMaterialId' | 'ceilingType' | 'ceilingHeight' | 'ceilingColor'>>
  ) => void;
  syncRoomWallsHeight: (roomId: string, heightMeters: number) => number;

  addPin: (position: Point3D, category?: PinCategory) => SitePin;
  updatePin: (id: string, patch: Partial<SitePin>) => void;
  deletePin: (id: string) => void;
  addPinPhoto: (pinId: string, photo: Omit<PinPhoto, 'id' | 'capturedAt'>) => PinPhoto | null;
  updatePinPhotoCaption: (pinId: string, photoId: string, caption: string) => void;
  deletePinPhoto: (pinId: string, photoId: string) => void;

  // Structural elements (Columns, Beams, Technical Shafts)
  setActiveStructureType: (type: StructureType, activateTool?: boolean) => void;
  setActiveStructureShape: (shape: StructureShape) => void;
  rotateStructurePlacement: () => void;
  addStructure: (
    type: StructureType,
    position: Point2D,
    opts?: { shape?: StructureShape; rotation?: number }
  ) => StructureElement;
  updateStructure: (id: string, patch: Partial<StructureElement>, options?: { skipHistory?: boolean }) => void;
  rotateStructure: (id: string, deltaRad?: number) => void;
  duplicateStructure: (id: string) => StructureElement | null;
  deleteStructure: (id: string) => void;

  // Blueprint Underlay (per active floor)
  setUnderlayPanelOpen: (open: boolean) => void;
  setUnderlayCalibrating: (active: boolean) => void;
  setFloorUnderlay: (underlay: BlueprintUnderlay | null) => void;
  updateFloorUnderlay: (patch: Partial<BlueprintUnderlay>, options?: { skipHistory?: boolean }) => void;
  calibrateFloorUnderlayScale: (measuredDistMeters: number, realDistMeters: number) => void;
  removeFloorUnderlay: () => void;

  updateMaterialPrice: (materialId: string, unitPrice: number) => void;

  undo: () => void;
  redo: () => void;
  loadSampleProject: () => void;
  importProjectJson: (rawJson: string) => { ok: boolean; error?: string };
}

export const useKuboStore = create<KuboStoreState>((set, get) => {
  let lastHistoryCoalesceKey: string | null = null;
  let lastHistoryCoalesceAt = 0;
  const HISTORY_COALESCE_MS = 800;

  const resetHistoryCoalesce = () => {
    lastHistoryCoalesceKey = null;
    lastHistoryCoalesceAt = 0;
  };

  const pushHistory = (coalesceKey?: string) => {
    const now = Date.now();
    if (
      coalesceKey &&
      lastHistoryCoalesceKey === coalesceKey &&
      now - lastHistoryCoalesceAt < HISTORY_COALESCE_MS &&
      get().past.length > 0
    ) {
      lastHistoryCoalesceAt = now;
      return {};
    }
    lastHistoryCoalesceKey = coalesceKey ?? null;
    lastHistoryCoalesceAt = now;
    const { project, past } = get();
    const nextPast = [...past.slice(-29), cloneProject(project)];
    return { past: nextPast, future: [] as KuboProject[] };
  };

  const initial = createEmptyProject();
  const initialSaved = loadSavedProjects();
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const triggerToast = (msg: string) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: msg });
    toastTimer = setTimeout(() => set({ toastMessage: null }), 3000);
  };

  const resolvePhaseForNewElement = (): { phase: WallPhase; nextFilter: PhaseFilter } => {
    const { phaseFilter, defaultDrawPhase } = get();
    if (phaseFilter !== 'all' && phaseFilter !== defaultDrawPhase) {
      return { phase: phaseFilter, nextFilter: phaseFilter };
    }
    return { phase: defaultDrawPhase, nextFilter: phaseFilter };
  };

  return {
    project: initial,
    activeFloorIndex: 0,
    showAllFloors3D: true,
    showBelowFloorGhost2D: true,
    boqScope: 'active_floor',
    phaseFilter: 'all',
    defaultDrawPhase: 'new',
    furniturePanelOpen: false,
    importModelModalOpen: false,
    floorplanImportModalOpen: false,
    floorplanImportFromUnderlay: false,
    activeFurniturePresetId: 'sofa_3',
    activeCustomModelId: null,
    furniturePlaceRotation: 0,
    activeStructureType: 'column',
    activeStructureShape: 'rect',
    structurePlaceRotation: 0,
    underlayPanelOpen: false,
    underlayCalibrating: false,

    savedProjects: initialSaved,
    isDirty: false,
    toastMessage: null,
    activeTool: 'wall',
    viewMode: typeof window !== 'undefined' && window.innerWidth < 900 ? '2d' : 'split',
    rightTab: 'boq',
    selection: null,
    sunlightMode: false,
    orthoSnap: true,
    gridSnap: true,
    defaultWallThickness: 0.15,
    defaultDrawWallHeight: null,
    activeDoorVariant: 'single',
    activeWindowVariant: 'casement_2',
    activeCeilingType: 'flat_gypsum',
    activeCeilingHeight: null,
    ceilingViewMode: 'xray',
    walkMode3D: false,
    laserPanelOpen: false,
    scanModalOpen: false,
    projectModalMode: null,
    rightPanelOpen: true,
    mobileSheetOpen: false,
    past: [],
    future: [],
    lastSavedAt: null,
    cameraFitNonce: 0,

    pushHistorySnapshot: () => {
      const hist = pushHistory();
      set(hist);
    },

    setActiveTool: (tool) => set({ activeTool: tool }),
    setViewMode: (mode) => set({ viewMode: mode }),
    setRightTab: (tab) => set({ rightTab: tab }),
    setSelection: (sel) =>
      set((state) => ({
        selection: sel,
        rightTab: sel ? 'inspector' : state.rightTab,
      })),
    toggleSunlightMode: () => set((s) => ({ sunlightMode: !s.sunlightMode })),
    toggleOrthoSnap: () => set((s) => ({ orthoSnap: !s.orthoSnap })),
    toggleGridSnap: () => set((s) => ({ gridSnap: !s.gridSnap })),
    setDefaultWallThickness: (thicknessM) => set({ defaultWallThickness: thicknessM }),
    setDefaultDrawWallHeight: (heightM) =>
      set({
        defaultDrawWallHeight:
          heightM === null ? null : roundToMm(Math.max(1.0, Math.min(15.0, heightM))),
      }),
    setActiveDoorVariant: (variant) => set({ activeDoorVariant: variant }),
    setActiveWindowVariant: (variant) => set({ activeWindowVariant: variant }),
    setActiveCeilingType: (type) => set({ activeCeilingType: type }),
    setActiveCeilingHeight: (heightM) =>
      set({
        activeCeilingHeight:
          heightM === null ? null : roundToMm(Math.max(1.8, Math.min(15.0, heightM))),
      }),
    setCeilingViewMode: (mode) => set({ ceilingViewMode: mode }),
    setWalkMode3D: (active) => set({ walkMode3D: active }),

    applyCeilingToRoom: (roomId, ceilingType, heightM, syncWalls = false) => {
      const state = get();
      const floor = getActiveFloor(state.project, state.activeFloorIndex);
      const room = floor.rooms.find((r) => r.id === roomId);
      if (!room) return;
      const nextType = ceilingType ?? state.activeCeilingType;
      const resolvedH =
        heightM !== undefined
          ? heightM ?? floor.defaultCeilingHeight
          : state.activeCeilingHeight ?? floor.defaultCeilingHeight;
      const safeH = roundToMm(Math.max(1.8, Math.min(15.0, resolvedH)));

      if (syncWalls && nextType !== 'none') {
        state.updateRoom(roomId, { ceilingType: nextType, ceilingHeight: safeH });
        state.syncRoomWallsHeight(roomId, safeH);
      } else {
        state.updateRoom(roomId, { ceilingType: nextType, ceilingHeight: safeH });
        triggerToast(
          nextType === 'none'
            ? `Đã gỡ trần của "${room.name}"`
            : `Đã tạo trần cho "${room.name}" (cao ${safeH.toFixed(1)}m)`
        );
      }
      set((s) => ({
        selection: { type: 'room', id: roomId },
        rightTab: 'inspector',
        ceilingViewMode: s.ceilingViewMode === 'hidden' ? 'show_all' : s.ceilingViewMode,
      }));
    },

    applyCeilingToAllRooms: (ceilingType, heightM) => {
      const state = get();
      const floor = getActiveFloor(state.project, state.activeFloorIndex);
      if (floor.rooms.length === 0) {
        triggerToast('Chưa có phòng kín nào — hãy vẽ phòng hoặc chọn "Tạo trần/mái tổng tầng"');
        return;
      }
      const nextType = ceilingType ?? state.activeCeilingType;
      const resolvedH =
        heightM !== undefined
          ? heightM ?? floor.defaultCeilingHeight
          : state.activeCeilingHeight ?? floor.defaultCeilingHeight;
      const safeH = roundToMm(Math.max(1.8, Math.min(15.0, resolvedH)));

      const hist = pushHistory();
      const next = updateFloorAt(state.project, state.activeFloorIndex, (fl) => ({
        ...fl,
        rooms: fl.rooms.map((r) => ({
          ...r,
          ceilingType: nextType,
          ceilingHeight: safeH,
        })),
      }));
      set((s) => ({
        ...hist,
        project: next,
        isDirty: true,
        ceilingViewMode: s.ceilingViewMode === 'hidden' ? 'show_all' : s.ceilingViewMode,
      }));
      triggerToast(
        nextType === 'none'
          ? `Đã gỡ trần tất cả ${floor.rooms.length} phòng`
          : `Đã tạo trần cho tất cả ${floor.rooms.length} phòng (cao ${safeH.toFixed(1)}m)`
      );
    },

    applyFloorRoofCeiling: (ceilingType, heightM) => {
      const state = get();
      const floor = getActiveFloor(state.project, state.activeFloorIndex);
      if (floor.walls.length < 3 && ceilingType !== 'none') {
        triggerToast('Cần ít nhất 3 đoạn tường để dựng trần / mái tổng tầng');
        return;
      }
      const patch: Partial<Pick<FloorLevel, 'ceilingType' | 'defaultCeilingHeight'>> = {
        ceilingType,
      };
      if (heightM !== undefined && Number.isFinite(heightM)) {
        patch.defaultCeilingHeight = roundToMm(Math.max(1.8, Math.min(15.0, heightM)));
      }
      state.updateFloorMeta(state.activeFloorIndex, patch);
      set((s) => ({
        ceilingViewMode:
          ceilingType === 'none'
            ? s.ceilingViewMode
            : s.ceilingViewMode === 'hidden' || s.ceilingViewMode === 'rooms_only'
              ? 'xray'
              : s.ceilingViewMode,
      }));
      triggerToast(
        ceilingType === 'none'
          ? `Đã tắt trần/mái tổng của ${floor.name}`
          : `Đã tạo trần/mái tổng cho ${floor.name} ở cao độ ${(patch.defaultCeilingHeight ?? floor.defaultCeilingHeight).toFixed(1)}m`
      );
    },
    setLaserPanelOpen: (open) => set({ laserPanelOpen: open }),
    setScanModalOpen: (open) => set({ scanModalOpen: open }),
    setProjectModalMode: (mode) => set({ projectModalMode: mode }),
    setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
    toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
    setMobileSheetOpen: (open) => set({ mobileSheetOpen: open }),
    showToast: triggerToast,
    clearToast: () => set({ toastMessage: null }),

    // --- MULTI-FLOOR ACTIONS ---
    setActiveFloorIndex: (index) => {
      const maxIdx = get().project.floors.length - 1;
      const safeIdx = Math.max(0, Math.min(maxIdx, index));
      set({ activeFloorIndex: safeIdx, selection: null });
    },

    addFloor: (options) => {
      const hist = pushHistory();
      const { project, activeFloorIndex } = get();
      const sourceFloor = getActiveFloor(project, activeFloorIndex);
      const nextFloorNum = project.floors.length + 1;
      const ceilingHeight = options?.ceilingHeight ?? sourceFloor.defaultCeilingHeight ?? 2.8;
      const ts = Date.now();

      let copiedWalls: WallElement[] = [];
      let copiedRooms: RoomSpace[] = [];
      if (options?.copyWallsFromActive) {
        copiedWalls = sourceFloor.walls.map((w, idx) => ({
          ...w,
          id: `w-f${nextFloorNum}-${ts}-${idx}`,
          start: { ...w.start },
          end: { ...w.end },
          height: ceilingHeight,
        }));
        copiedRooms = detectClosedRooms(copiedWalls, []);
      }

      const newFloor: FloorLevel = {
        id: `floor-${ts}-${nextFloorNum}`,
        name: options?.name?.trim() || `Tầng ${nextFloorNum}`,
        elevation: 0,
        defaultCeilingHeight: ceilingHeight,
        walls: copiedWalls,
        openings: [],
        rooms: copiedRooms,
        pins: [],
        furniture: [],
      };

      const nextFloors = recalculateElevations([...project.floors, newFloor]);
      const nextProject: KuboProject = {
        ...project,
        floors: nextFloors,
        updatedAt: new Date().toISOString(),
      };
      const newIdx = nextFloors.length - 1;
      set({
        ...hist,
        project: nextProject,
        activeFloorIndex: newIdx,
        isDirty: true,
        selection: null,
      });
      triggerToast(
        options?.copyWallsFromActive
          ? `Đã thêm ${newFloor.name} (Cos +${nextFloors[newIdx].elevation.toFixed(2)}m) kèm khung tường`
          : `Đã thêm ${newFloor.name} (Cos +${nextFloors[newIdx].elevation.toFixed(2)}m)`
      );
    },

    updateFloorMeta: (index, patch) => {
      const { project } = get();
      if (index < 0 || index >= project.floors.length) return;
      const hist = pushHistory(`floor-meta:${index}`);
      const updatedFloors = project.floors.map((f, idx) => {
        if (idx !== index) return f;
        const nextCeiling =
          patch.defaultCeilingHeight !== undefined
            ? Math.max(1.8, Math.min(15.0, patch.defaultCeilingHeight))
            : f.defaultCeilingHeight;
        return {
          ...f,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.ceilingType !== undefined ? { ceilingType: patch.ceilingType as CeilingType } : {}),
          ...(patch.ceilingColor !== undefined ? { ceilingColor: patch.ceilingColor } : {}),
          defaultCeilingHeight: nextCeiling,
        };
      });
      const nextProject: KuboProject = {
        ...project,
        floors: recalculateElevations(updatedFloors),
        updatedAt: new Date().toISOString(),
      };
      set({ ...hist, project: nextProject, isDirty: true });
    },

    deleteFloor: (index) => {
      const { project, activeFloorIndex } = get();
      if (project.floors.length <= 1) {
        triggerToast('Công trình cần có ít nhất 1 tầng');
        return;
      }
      if (index < 0 || index >= project.floors.length) return;
      const removedName = project.floors[index].name;
      const hist = pushHistory();
      const remaining = recalculateElevations(project.floors.filter((_, i) => i !== index));
      const nextIdx = Math.max(0, Math.min(remaining.length - 1, activeFloorIndex >= index ? activeFloorIndex - 1 : activeFloorIndex));
      set({
        ...hist,
        project: {
          ...project,
          floors: remaining,
          updatedAt: new Date().toISOString(),
        },
        activeFloorIndex: nextIdx,
        selection: null,
        isDirty: true,
      });
      triggerToast(`Đã xóa ${removedName}`);
    },

    toggleShowAllFloors3D: () => set((s) => ({ showAllFloors3D: !s.showAllFloors3D })),
    toggleShowBelowFloorGhost2D: () => set((s) => ({ showBelowFloorGhost2D: !s.showBelowFloorGhost2D })),
    setBoqScope: (scope) => set({ boqScope: scope }),

    // --- PHASE FILTER ACTIONS ---
    setPhaseFilter: (filter) =>
      set((s) => ({
        phaseFilter: filter,
        // Sync defaultDrawPhase when picking a specific phase so newly drawn elements match
        defaultDrawPhase: filter === 'all' ? s.defaultDrawPhase : filter,
      })),
    setDefaultDrawPhase: (phase) => set({ defaultDrawPhase: phase }),

    // --- FURNITURE LIBRARY & CUSTOM 3D MODELS CRUD ACTIONS ---
    setFurniturePanelOpen: (open) => set({ furniturePanelOpen: open }),
    setImportModelModalOpen: (open) => set({ importModelModalOpen: open }),
    setFloorplanImportModalOpen: (open, options) =>
      set({
        floorplanImportModalOpen: open,
        floorplanImportFromUnderlay: open ? Boolean(options?.fromUnderlay) : false,
      }),
    setActiveFurniturePreset: (presetId, activateTool = true) =>
      set((s) => ({
        activeFurniturePresetId: presetId,
        activeCustomModelId: presetId === 'custom_model' ? s.activeCustomModelId : null,
        activeTool: activateTool ? 'furniture' : s.activeTool,
      })),
    setActiveCustomModel: (modelId, activateTool = true) =>
      set((s) => ({
        activeFurniturePresetId: 'custom_model',
        activeCustomModelId: modelId,
        activeTool: activateTool ? 'furniture' : s.activeTool,
      })),
    rotateFurniturePlacement: () =>
      set((s) => ({
        furniturePlaceRotation: (s.furniturePlaceRotation + Math.PI / 2) % (Math.PI * 2),
      })),

    addCustomModelToLibrary: (asset) => {
      const hist = pushHistory();
      const curr = get().project;
      const existing = curr.customModels ?? [];
      const next: KuboProject = {
        ...curr,
        customModels: [asset, ...existing.filter((m) => m.id !== asset.id)],
        updatedAt: new Date().toISOString(),
      };
      set({
        ...hist,
        project: next,
        isDirty: true,
        furniturePanelOpen: true,
        activeFurniturePresetId: 'custom_model',
        activeCustomModelId: asset.id,
      });
      triggerToast(`Đã thêm "${asset.name}" vào Thư viện dự án`);
    },

    removeCustomModelFromLibrary: (modelId) => {
      const curr = get().project;
      const target = (curr.customModels ?? []).find((m) => m.id === modelId);
      if (!target) return;
      const hist = pushHistory();
      const next: KuboProject = {
        ...curr,
        customModels: (curr.customModels ?? []).filter((m) => m.id !== modelId),
        floors: curr.floors.map((fl) => ({
          ...fl,
          furniture: (fl.furniture ?? []).filter((f) => f.customModelId !== modelId),
        })),
        updatedAt: new Date().toISOString(),
      };
      // Only purge IndexedDB binary & cache if no Undo snapshot or saved project still references it
      const nextPast = hist.past ?? get().past;
      if (!isCustomModelReferenced(modelId, [next, ...nextPast], get().savedProjects)) {
        evictCachedCustomModel(modelId);
        void deleteModelBinary(modelId);
      }
      set((s) => ({
        ...hist,
        project: next,
        isDirty: true,
        selection: s.selection?.type === 'furniture' ? null : s.selection,
        activeCustomModelId: s.activeCustomModelId === modelId ? null : s.activeCustomModelId,
      }));
      triggerToast(`Đã xóa "${target.name}" khỏi Thư viện dự án`);
    },

    addCustomModelInstance: (modelId, position, rotation) => {
      const asset = (get().project.customModels ?? []).find((m) => m.id === modelId);
      if (!asset) return null;

      const hist = pushHistory();
      const { phase } = resolvePhaseForNewElement();
      const newItem: FurnitureElement = {
        id: `furn-3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        presetId: 'custom_model',
        customModelId: asset.id,
        name: asset.name,
        category: asset.category,
        position: { x: roundToMm(position.x), y: roundToMm(position.y) },
        elevationOffset: 0,
        width: asset.width,
        depth: asset.depth,
        height: asset.height,
        rotation: rotation ?? get().furniturePlaceRotation,
        color: asset.defaultColor,
        unitPrice: asset.defaultPrice,
        phase,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        furniture: [...(fl.furniture ?? []), newItem],
      }));

      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'furniture', id: newItem.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã đặt mô hình 3D "${asset.name}"`);
      return newItem;
    },

    addFurniture: (presetId, position, rotation) => {
      const hist = pushHistory();
      const preset = getFurniturePreset(presetId);
      const { phase } = resolvePhaseForNewElement();
      const activeFloor = getActiveFloor(get().project, get().activeFloorIndex);
      const itemHeight =
        presetId === 'stair_straight' ? activeFloor.defaultCeilingHeight : preset.height;

      const newItem: FurnitureElement = {
        id: `furn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        presetId: preset.presetId,
        name: preset.name,
        category: preset.category,
        position: { x: roundToMm(position.x), y: roundToMm(position.y) },
        width: preset.width,
        depth: preset.depth,
        height: itemHeight,
        rotation: rotation ?? get().furniturePlaceRotation,
        color: preset.defaultColor,
        unitPrice: preset.defaultPrice,
        phase,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        furniture: [...(fl.furniture ?? []), newItem],
      }));

      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'furniture', id: newItem.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã đặt ${preset.shortName}`);
      return newItem;
    },

    updateFurniture: (id, patch, options) => {
      const hist = options?.skipHistory ? {} : pushHistory(`furniture:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        furniture: (fl.furniture ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    rotateFurniture: (id, deltaRad = Math.PI / 2) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const item = (floor.furniture ?? []).find((f) => f.id === id);
      if (!item) return;
      const nextRot = ((item.rotation + deltaRad) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      get().updateFurniture(id, { rotation: nextRot });
    },

    duplicateFurniture: (id) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const item = (floor.furniture ?? []).find((f) => f.id === id);
      if (!item) return null;
      const hist = pushHistory();
      const copy: FurnitureElement = {
        ...item,
        id: `furn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        position: {
          x: roundToMm(item.position.x + 0.4),
          y: roundToMm(item.position.y + 0.4),
        },
      };
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        furniture: [...(fl.furniture ?? []), copy],
      }));
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'furniture', id: copy.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã nhân bản ${item.name}`);
      return copy;
    },

    deleteFurniture: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        furniture: (fl.furniture ?? []).filter((f) => f.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    applyNormalizedScan: (result, scanLabel) => {
      const hist = pushHistory();
      const currName = get().project.name;
      const shouldUseScanLabel =
        Boolean(scanLabel) &&
        (currName === 'Công trình khảo sát mới' || currName.startsWith('Công trình khảo sát #'));
      const next = updateFloorAt(
        {
          ...get().project,
          name: shouldUseScanLabel && scanLabel ? scanLabel : currName,
        },
        get().activeFloorIndex,
        (fl) => ({
          ...fl,
          defaultCeilingHeight: result.walls[0]?.height ?? fl.defaultCeilingHeight,
          walls: result.walls,
          openings: result.openings,
          rooms: result.rooms,
          pins: [],
          furniture: fl.furniture ?? [],
        })
      );
      const normalized = { ...next, floors: recalculateElevations(next.floors) };
      const currView = get().viewMode;
      const nextViewMode: ViewMode =
        currView === '2d'
          ? typeof window !== 'undefined' && window.innerWidth < 900
            ? '3d'
            : 'split'
          : currView;
      set({
        ...hist,
        project: normalized,
        isDirty: true,
        selection: result.walls[0] ? { type: 'wall', id: result.walls[0].id } : null,
        activeTool: 'select',
        viewMode: nextViewMode,
        rightTab: 'boq',
        scanModalOpen: false,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(
        `Đã chuyển mô hình quét vào 3D (${result.walls.length} tường, ${result.rooms.length} phòng${
          result.openings.length > 0 ? `, ${result.openings.length} cửa` : ''
        })`
      );
    },

    applyImportedFloorplan: (payload) => {
      const {
        walls,
        openings = [],
        rooms,
        structures = [],
        underlay,
        label,
        targetMode = 'replace',
      } = payload;
      if (walls.length === 0) return;

      const hist = pushHistory();
      const currProject = get().project;
      const currName = currProject.name;
      const shouldRename =
        Boolean(label) &&
        (currName === 'Công trình khảo sát mới' || currName.startsWith('Công trình khảo sát #'));

      if (underlay?.dataUrl) {
        void saveMediaDataUrl(underlay.id, underlay.dataUrl);
      }

      const ceilingH = walls[0]?.height ?? 2.8;
      let nextProject: KuboProject = {
        ...currProject,
        name: shouldRename && label ? label : currName,
      };
      let nextFloorIndex = get().activeFloorIndex;

      if (targetMode === 'new_floor') {
        const idx = currProject.floors.length;
        const prevTop = currProject.floors[idx - 1];
        const nextElev = prevTop ? roundToMm(prevTop.elevation + prevTop.defaultCeilingHeight) : 0;
        const newFloor: FloorLevel = {
          id: `floor-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: label?.trim() || `Tầng ${idx + 1}`,
          elevation: nextElev,
          defaultCeilingHeight: ceilingH,
          walls,
          openings,
          rooms,
          pins: [],
          furniture: [],
          structures,
          underlay: underlay ?? null,
        };
        nextProject = {
          ...nextProject,
          floors: recalculateElevations([...currProject.floors, newFloor]),
          updatedAt: new Date().toISOString(),
        };
        nextFloorIndex = nextProject.floors.length - 1;
      } else if (targetMode === 'merge') {
        nextProject = updateFloorAt(nextProject, nextFloorIndex, (fl) => {
          const mergedWalls = [...fl.walls, ...walls];
          const mergedOpenings = [...fl.openings, ...openings];
          const mergedStructures = [...(fl.structures ?? []), ...structures];
          const mergedRooms = detectClosedRooms(mergedWalls, fl.rooms);
          return {
            ...fl,
            walls: mergedWalls,
            openings: mergedOpenings,
            rooms: mergedRooms,
            structures: mergedStructures,
            underlay: underlay !== undefined ? underlay : fl.underlay ?? null,
          };
        });
        nextProject = {
          ...nextProject,
          floors: recalculateElevations(nextProject.floors),
          updatedAt: new Date().toISOString(),
        };
      } else {
        nextProject = updateFloorAt(nextProject, nextFloorIndex, (fl) => ({
          ...fl,
          defaultCeilingHeight: ceilingH,
          walls,
          openings,
          rooms,
          structures: structures.length > 0 ? structures : [],
          underlay: underlay !== undefined ? underlay : fl.underlay ?? null,
        }));
        nextProject = {
          ...nextProject,
          floors: recalculateElevations(nextProject.floors),
          updatedAt: new Date().toISOString(),
        };
      }

      set({
        ...hist,
        project: nextProject,
        activeFloorIndex: nextFloorIndex,
        isDirty: true,
        selection: walls[0] ? { type: 'wall', id: walls[0].id } : null,
        activeTool: 'select',
        rightTab: 'boq',
        importModelModalOpen: false,
        floorplanImportModalOpen: false,
        floorplanImportFromUnderlay: false,
        underlayPanelOpen: false,
        cameraFitNonce: get().cameraFitNonce + 1,
      });

      const opSuffix = openings.length > 0 ? `, ${openings.length} cửa` : '';
      const strSuffix = structures.length > 0 ? `, ${structures.length} cột/kết cấu` : '';
      triggerToast(`Đã dựng mặt bằng (${walls.length} tường, ${rooms.length} phòng${opSuffix}${strSuffix})`);
    },

    applyImportedDxfFloorplan: (walls, rooms, label) => {
      get().applyImportedFloorplan({
        walls,
        rooms,
        label,
        targetMode: 'replace',
      });
    },

    setDisplayUnit: (unit) => {
      const next = { ...get().project, displayUnit: unit, updatedAt: new Date().toISOString() };
      set({ project: next, isDirty: true });
    },

    updateProjectMeta: (patch) => {
      const hist = pushHistory('project:meta');
      const next = { ...get().project, ...patch, updatedAt: new Date().toISOString() };
      set({ ...hist, project: next, isDirty: true });
    },

    saveCurrentProject: (customName) => {
      const now = new Date().toISOString();
      const curr = get().project;
      const updatedProject: KuboProject = {
        ...curr,
        name: customName?.trim() ? customName.trim() : curr.name,
        updatedAt: now,
      };
      const totalWalls = updatedProject.floors.reduce((acc, f) => acc + f.walls.length, 0);
      const totalRooms = updatedProject.floors.reduce((acc, f) => acc + f.rooms.length, 0);
      const projectForStorage = cloneProject(updatedProject);
      if (projectForStorage.customModels) {
        // Keep binary files in IndexedDB rather than bloating localStorage
        projectForStorage.customModels = projectForStorage.customModels.map(({ dataUrl: _omit, ...rest }) => rest);
      }
      projectForStorage.floors = projectForStorage.floors.map((fl) => {
        if (fl.underlay?.dataUrl) {
          void saveMediaDataUrl(fl.underlay.id, fl.underlay.dataUrl);
        }
        const strippedPins = fl.pins.map((pin) => {
          if (!pin.photos || pin.photos.length === 0) return pin;
          return {
            ...pin,
            photos: pin.photos.map((ph) => {
              if (ph.dataUrl) {
                void saveMediaDataUrl(ph.id, ph.dataUrl);
              }
              // Keep photo blobs in IndexedDB to prevent localStorage QuotaExceededError
              return { ...ph, dataUrl: '' };
            }),
          };
        });
        return {
          ...fl,
          pins: strippedPins,
          underlay: fl.underlay ? (({ dataUrl: _uOmit, ...uRest }) => uRest)(fl.underlay) : null,
        };
      });

      const entry: SavedProjectEntry = {
        id: updatedProject.id,
        name: updatedProject.name,
        clientName: updatedProject.clientName,
        address: updatedProject.address,
        wallCount: totalWalls,
        roomCount: totalRooms,
        totalFloorArea: computeTotalFloorArea(updatedProject),
        savedAt: now,
        project: projectForStorage,
      };

      const existing = get().savedProjects.filter((p) => p.id !== entry.id);
      const nextList = [entry, ...existing];
      const persisted = persistSavedProjects(nextList);

      if (!persisted) {
        set({ project: updatedProject });
        triggerToast(
          'Bộ nhớ trình duyệt đã đầy — không thể lưu cục bộ! Hãy xuất file .kubo.json hoặc xóa bớt dự án cũ.'
        );
        return entry;
      }

      set({
        project: updatedProject,
        savedProjects: nextList,
        isDirty: false,
        lastSavedAt: now,
      });
      triggerToast(`Đã lưu dự án "${updatedProject.name}"`);
      return entry;
    },

    openSavedProject: (projectId) => {
      const found = get().savedProjects.find((p) => p.id === projectId);
      if (!found) return;
      resetHistoryCoalesce();
      const loaded = normalizeLoadedProject(cloneProject(found.project));
      set({
        project: loaded,
        activeFloorIndex: 0,
        phaseFilter: 'all',
        isDirty: false,
        lastSavedAt: found.savedAt,
        past: [],
        future: [],
        selection: null,
        activeTool: loaded.floors[0]?.walls.length ? 'select' : 'wall',
        projectModalMode: null,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(`Đã mở dự án "${loaded.name}"`);
    },

    deleteSavedProject: (projectId) => {
      const nextList = get().savedProjects.filter((p) => p.id !== projectId);
      persistSavedProjects(nextList);
      set({ savedProjects: nextList });
      triggerToast('Đã xóa dự án khỏi danh sách đã lưu');
    },

    addWall: (start, end, captureSource = 'manual') => {
      const len = Math.hypot(end.x - start.x, end.y - start.y);
      if (len < 0.15) return null;

      const hist = pushHistory();
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const thickness = get().defaultWallThickness;
      const wallHeight = get().defaultDrawWallHeight ?? floor.defaultCeilingHeight;
      const { phase } = resolvePhaseForNewElement();
      const newWall: WallElement = {
        id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        start: { x: roundToMm(start.x), y: roundToMm(start.y) },
        end: { x: roundToMm(end.x), y: roundToMm(end.y) },
        thickness,
        height: wallHeight,
        phase,
        materialId: 'mat-paint-white',
        captureSource,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => {
        const walls = [...fl.walls, newWall];
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, rooms };
      });

      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'wall', id: newWall.id },
      });
      return newWall;
    },

    addRectangularRoom: (a, b) => {
      const minX = roundToMm(Math.min(a.x, b.x));
      const maxX = roundToMm(Math.max(a.x, b.x));
      const minY = roundToMm(Math.min(a.y, b.y));
      const maxY = roundToMm(Math.max(a.y, b.y));
      if (maxX - minX < 0.4 || maxY - minY < 0.4) return false;

      const hist = pushHistory();
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const thickness = get().defaultWallThickness;
      const h = get().defaultDrawWallHeight ?? floor.defaultCeilingHeight;
      const isLowEnclosedRoom = h < floor.defaultCeilingHeight - 0.2;
      const rectCenter: Point2D = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      const { phase } = resolvePhaseForNewElement();
      const ts = Date.now();

      const rectWalls: WallElement[] = [
        { id: `w-r-${ts}-1`, start: { x: minX, y: minY }, end: { x: maxX, y: minY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-2`, start: { x: maxX, y: minY }, end: { x: maxX, y: maxY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-3`, start: { x: maxX, y: maxY }, end: { x: minX, y: maxY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-4`, start: { x: minX, y: maxY }, end: { x: minX, y: minY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
      ];

      let matchedRoomId: string | null = null;
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => {
        const walls = [...fl.walls, ...rectWalls];
        let rooms = detectClosedRooms(walls, fl.rooms);
        // Find the newly drawn rectangular room by centroid proximity
        let bestIdx = -1;
        let bestDist = 0.25;
        rooms.forEach((r, idx) => {
          const d = distance2D(polygonCentroid(r.polygon), rectCenter);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0) {
          matchedRoomId = rooms[bestIdx].id;
          if (isLowEnclosedRoom && (!rooms[bestIdx].ceilingType || rooms[bestIdx].ceilingType === 'none')) {
            rooms = rooms.map((r, idx) =>
              idx === bestIdx
                ? { ...r, ceilingType: 'flat_gypsum' as CeilingType, ceilingHeight: h }
                : r
            );
          }
        }
        return { ...fl, walls, rooms };
      });

      const activeAfter = getActiveFloor(next, get().activeFloorIndex);
      const targetRoom =
        (matchedRoomId ? activeAfter.rooms.find((r) => r.id === matchedRoomId) : null) ??
        activeAfter.rooms[activeAfter.rooms.length - 1];
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: targetRoom ? { type: 'room', id: targetRoom.id } : null,
      });
      triggerToast(
        isLowEnclosedRoom
          ? `Đã dựng phòng kín ${(maxX - minX).toFixed(2)}m × ${(maxY - minY).toFixed(2)}m (Trần thấp ${h.toFixed(1)}m)`
          : `Đã dựng phòng ${(maxX - minX).toFixed(2)}m × ${(maxY - minY).toFixed(2)}m`
      );
      return true;
    },

    addWallByLaser: (direction, lengthMeters) => {
      if (lengthMeters < 0.2 || lengthMeters > 100) return null;
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const sel = get().selection;
      let origin: Point2D = { x: 0, y: 0 };

      if (sel?.type === 'wall') {
        const w = floor.walls.find((x) => x.id === sel.id);
        if (w) origin = { ...w.end };
      } else if (floor.walls.length > 0) {
        origin = { ...floor.walls[floor.walls.length - 1].end };
      }

      const deltaMap: Record<'N' | 'E' | 'S' | 'W', Point2D> = {
        N: { x: 0, y: -lengthMeters },
        S: { x: 0, y: lengthMeters },
        E: { x: lengthMeters, y: 0 },
        W: { x: -lengthMeters, y: 0 },
      };
      const delta = deltaMap[direction];
      const end = { x: roundToMm(origin.x + delta.x), y: roundToMm(origin.y + delta.y) };
      return get().addWall(origin, end, 'laser_ble');
    },

    updateWall: (id, patch, options) => {
      const hist = options?.skipHistory ? {} : pushHistory(`wall:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => {
        const walls = fl.walls.map((w) => (w.id === id ? { ...w, ...patch } : w));
        const updatedWall = walls.find((w) => w.id === id);
        const openings = updatedWall
          ? fl.openings.map((op) => {
              if (op.wallId !== id) return op;
              const len = wallLength(updatedWall);
              const minOffset = op.width / 2 + 0.05;
              const maxOffset = len - op.width / 2 - 0.05;
              const clampedOffset =
                minOffset <= maxOffset
                  ? Math.max(minOffset, Math.min(maxOffset, op.offsetFromStart))
                  : len / 2;
              return {
                ...op,
                offsetFromStart: roundToMm(clampedOffset),
              };
            })
          : fl.openings;
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, openings, rooms };
      });
      set({ ...hist, project: next, isDirty: true });
    },

    setWallLengthExact: (id, lengthMeters) => {
      if (lengthMeters < 0.2 || lengthMeters > 100) return;
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const wall = floor.walls.find((w) => w.id === id);
      if (!wall) return;
      const angle = wallAngle(wall);
      const newEnd: Point2D = {
        x: roundToMm(wall.start.x + Math.cos(angle) * lengthMeters),
        y: roundToMm(wall.start.y + Math.sin(angle) * lengthMeters),
      };
      get().updateWall(id, { end: newEnd });
    },

    deleteWall: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => {
        const walls = fl.walls.filter((w) => w.id !== id);
        const openings = fl.openings.filter((o) => o.wallId !== id);
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, openings, rooms };
      });
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    addOpening: (wallId, type, offsetFromStart, opts) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const wall = floor.walls.find((w) => w.id === wallId);
      if (!wall) return null;

      const isDoorLike = type === 'door' || type === 'arch';
      const variant: OpeningVariant = opts?.variant
        ? opts.variant
        : isDoorLike
        ? type === 'arch'
          ? 'arch'
          : get().activeDoorVariant
        : get().activeWindowVariant;
      const preset = isDoorLike
        ? getDoorPreset(variant as DoorVariant)
        : getWindowPreset(variant as WindowVariant);

      const len = wallLength(wall);
      const width = preset.defaultWidth;
      if (len < width + 0.15) return null;

      const clampedOffset = roundToMm(
        Math.max(width / 2 + 0.08, Math.min(len - width / 2 - 0.08, offsetFromStart))
      );
      const presetSill = 'defaultSillHeight' in preset ? preset.defaultSillHeight : 0;
      const sillHeight = roundToMm(
        Math.min(presetSill, Math.max(0, wall.height - 0.5))
      );
      const height = roundToMm(
        Math.max(0.4, Math.min(preset.defaultHeight, wall.height - sillHeight - 0.05))
      );

      const hist = pushHistory();
      const openingType: OpeningType = variant === 'arch' ? 'arch' : type;
      const count =
        floor.openings.filter((o) => (isDoorLike ? o.type === 'door' || o.type === 'arch' : o.type === 'window'))
          .length + 1;
      const label =
        variant === 'single'
          ? `Cửa đi D${count}`
          : variant === 'casement_2'
          ? `Cửa sổ W${count}`
          : `${preset.shortName} ${isDoorLike ? 'D' : 'W'}${count}`;

      const newOpening: OpeningElement = {
        id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        wallId,
        type: openingType,
        variant,
        offsetFromStart: clampedOffset,
        width,
        height,
        sillHeight,
        label,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        openings: [...fl.openings, newOpening],
      }));

      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'opening', id: newOpening.id },
        rightTab: 'inspector',
      });
      return newOpening;
    },

    updateOpening: (id, patch) => {
      const hist = pushHistory(`opening:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        openings: fl.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    deleteOpening: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        openings: fl.openings.filter((o) => o.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    updateRoom: (id, patch) => {
      const hist = pushHistory(`room:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        rooms: fl.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    syncRoomWallsHeight: (roomId, heightMeters) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const room = floor.rooms.find((r) => r.id === roomId);
      if (!room || room.polygon.length < 3) return 0;

      const safeH = roundToMm(Math.max(1.0, Math.min(15.0, heightMeters)));
      const distPointToPolyBoundary = (pt: Point2D, poly: Point2D[]): number => {
        let minD = Infinity;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % poly.length];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const lenSq = dx * dx + dy * dy;
          const t =
            lenSq < 1e-8
              ? 0
              : Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
          const px = a.x + t * dx;
          const py = a.y + t * dy;
          const d = Math.hypot(pt.x - px, pt.y - py);
          if (d < minD) minD = d;
        }
        return minD;
      };

      const matchingWallIds = new Set<string>();
      for (const w of floor.walls) {
        const dStart = distPointToPolyBoundary(w.start, room.polygon);
        const dEnd = distPointToPolyBoundary(w.end, room.polygon);
        const mid: Point2D = { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 };
        const dMid = distPointToPolyBoundary(mid, room.polygon);
        if (dStart <= 0.15 && dEnd <= 0.15 && dMid <= 0.15) {
          matchingWallIds.add(w.id);
        }
      }

      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        walls: fl.walls.map((w) => (matchingWallIds.has(w.id) ? { ...w, height: safeH } : w)),
        rooms: fl.rooms.map((r) =>
          r.id === roomId
            ? {
                ...r,
                ceilingHeight: safeH,
                ceilingType: r.ceilingType && r.ceilingType !== 'none' ? r.ceilingType : 'flat_gypsum',
              }
            : r
        ),
      }));
      set({ ...hist, project: next, isDirty: true });
      triggerToast(
        matchingWallIds.size > 0
          ? `Đã đồng bộ ${matchingWallIds.size} đoạn tường quanh "${room.name}" & trần về ${safeH.toFixed(2)}m`
          : `Đã cập nhật cao độ trần "${room.name}" = ${safeH.toFixed(2)}m`
      );
      return matchingWallIds.size;
    },

    addPin: (position, category = 'note') => {
      const hist = pushHistory();
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const pin: SitePin = {
        id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        position: {
          x: roundToMm(position.x),
          y: roundToMm(position.y),
          z: roundToMm(position.z),
        },
        category,
        severity: category === 'defect' ? 'warning' : 'info',
        title: `Ghi chú hiện trường #${floor.pins.length + 1}`,
        description: 'Nhấn để mô tả chi tiết cao độ, thiết bị MEP hoặc hiện trạng kỹ thuật.',
        createdAt: new Date().toISOString(),
      };
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        pins: [...fl.pins, pin],
      }));
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'pin', id: pin.id },
        rightTab: 'inspector',
      });
      return pin;
    },

    updatePin: (id, patch) => {
      const hist = pushHistory(`pin:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        pins: fl.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    deletePin: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        pins: fl.pins.filter((p) => p.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    addPinPhoto: (pinId, photo) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const pin = floor.pins.find((p) => p.id === pinId);
      if (!pin) return null;
      const hist = pushHistory();
      const newPhoto: PinPhoto = {
        id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        caption: photo.caption || `Ảnh hiện trường #${(pin.photos?.length ?? 0) + 1}`,
        dataUrl: photo.dataUrl,
        capturedAt: new Date().toISOString(),
      };
      if (newPhoto.dataUrl) {
        void saveMediaDataUrl(newPhoto.id, newPhoto.dataUrl);
      }
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        pins: fl.pins.map((p) =>
          p.id === pinId
            ? {
                ...p,
                category: p.category === 'note' ? 'photo' : p.category,
                photos: [...(p.photos ?? []), newPhoto],
              }
            : p
        ),
      }));
      set({ ...hist, project: next, isDirty: true });
      triggerToast('Đã đính kèm ảnh chụp vào Ghim 3D');
      return newPhoto;
    },

    updatePinPhotoCaption: (pinId, photoId, caption) => {
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        pins: fl.pins.map((p) =>
          p.id === pinId
            ? {
                ...p,
                photos: (p.photos ?? []).map((ph) =>
                  ph.id === photoId ? { ...ph, caption } : ph
                ),
              }
            : p
        ),
      }));
      set({ project: next, isDirty: true });
    },

    deletePinPhoto: (pinId, photoId) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        pins: fl.pins.map((p) =>
          p.id === pinId
            ? { ...p, photos: (p.photos ?? []).filter((ph) => ph.id !== photoId) }
            : p
        ),
      }));
      set({ ...hist, project: next, isDirty: true });
      triggerToast('Đã xóa ảnh khỏi Ghim 3D');
    },

    // --- STRUCTURAL ELEMENTS (COLUMNS, BEAMS, TECHNICAL SHAFTS) ---
    setActiveStructureType: (type, activateTool = true) =>
      set((s) => ({
        activeStructureType: type,
        activeTool: activateTool ? 'structure' : s.activeTool,
      })),
    setActiveStructureShape: (shape) => set({ activeStructureShape: shape }),
    rotateStructurePlacement: () =>
      set((s) => ({
        structurePlaceRotation: (s.structurePlaceRotation + Math.PI / 2) % (Math.PI * 2),
      })),

    addStructure: (type, position, opts) => {
      const hist = pushHistory();
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const ceilingH = floor.defaultCeilingHeight;
      const existingCount = (floor.structures ?? []).filter((s) => s.type === type).length + 1;
      const shape = type === 'column' ? (opts?.shape ?? get().activeStructureShape) : 'rect';
      const rotation = opts?.rotation ?? get().structurePlaceRotation;

      const defaults: Record<
        StructureType,
        { name: string; width: number; depth: number; height: number; elevationOffset: number; note: string }
      > = {
        column: {
          name: `Cột C${existingCount}`,
          width: 0.3,
          depth: 0.3,
          height: ceilingH,
          elevationOffset: 0,
          note: shape === 'round' ? 'Cột BTCT tròn D300' : 'Cột BTCT 300×300mm',
        },
        beam: {
          name: `Dầm D${existingCount}`,
          width: 3.0,
          depth: 0.22,
          height: 0.4,
          elevationOffset: roundToMm(Math.max(0.5, ceilingH - 0.4)),
          note: `Dầm BTCT 220×400mm • Cao độ đáy +${Math.max(0.5, ceilingH - 0.4).toFixed(2)}m`,
        },
        shaft: {
          name: `Hộp kỹ thuật G${existingCount}`,
          width: 0.65,
          depth: 0.45,
          height: ceilingH,
          elevationOffset: 0,
          note: 'Hộp gen cấp/thoát nước & thông gió trục đứng',
        },
      };

      const d = defaults[type];
      const { phaseFilter } = get();
      const phase: WallPhase = phaseFilter === 'all' ? 'existing' : phaseFilter;

      const elem: StructureElement = {
        id: `str-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        shape,
        name: d.name,
        position: { x: roundToMm(position.x), y: roundToMm(position.y) },
        width: d.width,
        depth: d.depth,
        height: d.height,
        elevationOffset: d.elevationOffset,
        rotation,
        phase,
        note: d.note,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        structures: [...(fl.structures ?? []), elem],
      }));

      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'structure', id: elem.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã đặt ${elem.name}`);
      return elem;
    },

    updateStructure: (id, patch, options) => {
      const hist = options?.skipHistory ? {} : pushHistory(`structure:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        structures: (fl.structures ?? []).map((st) => (st.id === id ? { ...st, ...patch } : st)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    rotateStructure: (id, deltaRad = Math.PI / 2) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const st = (floor.structures ?? []).find((x) => x.id === id);
      if (!st) return;
      const nextRot = ((st.rotation + deltaRad) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      get().updateStructure(id, { rotation: nextRot });
    },

    duplicateStructure: (id) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const st = (floor.structures ?? []).find((x) => x.id === id);
      if (!st) return null;
      const hist = pushHistory();
      const copy: StructureElement = {
        ...st,
        id: `str-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${st.name} (bản sao)`,
        position: { x: roundToMm(st.position.x + 0.5), y: roundToMm(st.position.y + 0.5) },
      };
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        structures: [...(fl.structures ?? []), copy],
      }));
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'structure', id: copy.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã nhân bản ${st.name}`);
      return copy;
    },

    deleteStructure: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        structures: (fl.structures ?? []).filter((st) => st.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    // --- BLUEPRINT UNDERLAY (PER ACTIVE FLOOR) ---
    setUnderlayPanelOpen: (open) =>
      set((s) => ({
        underlayPanelOpen: open,
        underlayCalibrating: open ? s.underlayCalibrating : false,
      })),
    setUnderlayCalibrating: (active) => set({ underlayCalibrating: active }),

    setFloorUnderlay: (underlay) => {
      const hist = pushHistory();
      if (underlay?.dataUrl) {
        void saveMediaDataUrl(underlay.id, underlay.dataUrl);
      }
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        underlay,
      }));
      set({ ...hist, project: next, isDirty: true, underlayCalibrating: false });
      if (underlay) {
        triggerToast(`Đã chèn ảnh nền "${underlay.name}"`);
      }
    },

    updateFloorUnderlay: (patch, options) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      if (!floor.underlay) return;
      const hist = options?.skipHistory ? {} : pushHistory(`underlay:${floor.underlay.id}`);
      const updated: BlueprintUnderlay = { ...floor.underlay, ...patch };
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        underlay: updated,
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    calibrateFloorUnderlayScale: (measuredDistMeters, realDistMeters) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      if (!floor.underlay || measuredDistMeters < 0.05 || realDistMeters < 0.05) return;
      const factor = realDistMeters / measuredDistMeters;
      const nextW = roundToMm(Math.max(1, Math.min(200, floor.underlay.widthMeters * factor)));
      const nextH = roundToMm(nextW / Math.max(0.1, floor.underlay.aspectRatio));
      get().updateFloorUnderlay({ widthMeters: nextW, heightMeters: nextH });
      set({ underlayCalibrating: false });
      triggerToast(`Đã hiệu chuẩn ảnh nền theo kích thước thực ${realDistMeters.toFixed(2)}m (Rộng ${nextW.toFixed(2)}m)`);
    },

    removeFloorUnderlay: () => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      if (!floor.underlay) return;
      const oldId = floor.underlay.id;
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        underlay: null,
      }));
      // Preserve media in IndexedDB while still referenced by Undo history or saved projects
      const nextPast = hist.past ?? get().past;
      if (!isMediaIdReferenced(oldId, [next, ...nextPast], get().savedProjects)) {
        void deleteMediaDataUrl(oldId);
      }
      set({ ...hist, project: next, isDirty: true, underlayCalibrating: false });
      triggerToast('Đã gỡ ảnh mặt bằng nền');
    },

    updateMaterialPrice: (materialId, unitPrice) => {
      const safePrice = Math.max(0, Math.round(unitPrice));
      const next: KuboProject = {
        ...get().project,
        materials: get().project.materials.map((m) =>
          m.id === materialId ? { ...m, unitPrice: safePrice } : m
        ),
        updatedAt: new Date().toISOString(),
      };
      set({ project: next, isDirty: true });
    },

    undo: () => {
      const { past, project, future, activeFloorIndex } = get();
      if (past.length === 0) return;
      resetHistoryCoalesce();
      const previous = normalizeLoadedProject(past[past.length - 1]);
      set({
        project: previous,
        activeFloorIndex: Math.max(0, Math.min(previous.floors.length - 1, activeFloorIndex)),
        isDirty: true,
        past: past.slice(0, -1),
        future: [cloneProject(project), ...future.slice(0, 29)],
        selection: null,
      });
    },

    redo: () => {
      const { past, project, future, activeFloorIndex } = get();
      if (future.length === 0) return;
      resetHistoryCoalesce();
      const next = normalizeLoadedProject(future[0]);
      set({
        project: next,
        activeFloorIndex: Math.max(0, Math.min(next.floors.length - 1, activeFloorIndex)),
        isDirty: true,
        past: [...past.slice(-29), cloneProject(project)],
        future: future.slice(1),
        selection: null,
      });
    },

    loadSampleProject: () => {
      resetHistoryCoalesce();
      const sample = normalizeLoadedProject(createSampleApartmentProject());
      set({
        project: sample,
        activeFloorIndex: 0,
        phaseFilter: 'all',
        isDirty: true,
        lastSavedAt: null,
        past: [],
        future: [],
        selection: null,
        activeTool: 'select',
        projectModalMode: null,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast('Đã mở dự án mẫu Căn hộ 2PN');
    },

    createBlankProject: (meta) => {
      resetHistoryCoalesce();
      const blank = createEmptyProject();
      if (meta?.name?.trim()) blank.name = meta.name.trim();
      if (meta?.clientName !== undefined) blank.clientName = meta.clientName.trim();
      if (meta?.address !== undefined) blank.address = meta.address.trim();
      if (meta?.ceilingHeight && meta.ceilingHeight >= 1.8) {
        blank.floors[0].defaultCeilingHeight = meta.ceilingHeight;
      }
      set({
        project: blank,
        activeFloorIndex: 0,
        phaseFilter: 'all',
        isDirty: false,
        lastSavedAt: null,
        past: [],
        future: [],
        selection: null,
        activeTool: 'wall',
        projectModalMode: null,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(`Đã tạo dự án mới "${blank.name}"`);
    },

    importProjectJson: (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson) as KuboProject;
        if (!parsed || parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.floors) || parsed.floors.length === 0) {
          return { ok: false, error: 'File không đúng chuẩn Kubo BIM-lite Schema v1.0.0' };
        }
        resetHistoryCoalesce();
        const normalized = normalizeLoadedProject(sanitizeImportedProject(parsed));
        set({
          project: normalized,
          activeFloorIndex: 0,
          phaseFilter: 'all',
          isDirty: false,
          lastSavedAt: normalized.updatedAt ?? new Date().toISOString(),
          past: [],
          future: [],
          selection: null,
          activeTool: normalized.floors[0]?.walls.length ? 'select' : 'wall',
          projectModalMode: null,
          cameraFitNonce: get().cameraFitNonce + 1,
        });
        triggerToast(`Đã mở file dự án "${normalized.name}"`);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Không thể đọc dữ liệu JSON.' };
      }
    },
  };
});
