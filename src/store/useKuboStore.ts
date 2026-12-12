import { create } from 'zustand';
import {
  createEmptyProject,
  createSampleApartmentProject,
  type CaptureSource,
  type CustomModelAsset,
  type DisplayUnit,
  type FloorLevel,
  type FurnitureElement,
  type FurniturePresetId,
  type KuboProject,
  type OpeningElement,
  type OpeningType,
  type PhaseFilter,
  type PinCategory,
  type Point2D,
  type Point3D,
  type RoomSpace,
  type SitePin,
  type WallElement,
  type WallPhase,
} from '../core/schema/kuboSchema';
import {
  detectClosedRooms,
  roundToMm,
  wallAngle,
  wallLength,
} from '../core/geometry/geometryEngine';
import { getFurniturePreset } from '../core/furniture/furnitureCatalog';
import {
  ensureCustomModelLoaded,
  evictCachedCustomModel,
} from '../core/models/customModelLoader';
import { deleteModelBinary } from '../core/models/customModelStorage';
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
  | 'furniture';
export type ViewMode = 'split' | '2d' | '3d';
export type RightPanelTab = 'boq' | 'inspector';
export type BoqScope = 'active_floor' | 'all_floors';

export type SelectionTarget =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'room'; id: string }
  | { type: 'pin'; id: string }
  | { type: 'furniture'; id: string }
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
    };
  });
}

function normalizeLoadedProject(project: KuboProject): KuboProject {
  const customModels = Array.isArray(project.customModels) ? project.customModels : [];
  for (const asset of customModels) {
    void ensureCustomModelLoaded(asset);
  }
  return {
    ...project,
    customModels,
    floors: recalculateElevations(
      project.floors.map((f) => ({
        ...f,
        furniture: Array.isArray(f.furniture) ? f.furniture : [],
      }))
    ),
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

function persistSavedProjects(entries: SavedProjectEntry[]): void {
  try {
    localStorage.setItem(SAVED_PROJECTS_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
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
  return JSON.parse(JSON.stringify(project)) as KuboProject;
}

function updateFloorAt(
  project: KuboProject,
  floorIndex: number,
  updater: (floor: FloorLevel) => FloorLevel
): KuboProject {
  const safeIdx = Math.max(0, Math.min(project.floors.length - 1, floorIndex));
  const floors = project.floors.map((f, idx) =>
    idx === safeIdx ? updater({ ...f, furniture: f.furniture ?? [] }) : f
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
  activeFurniturePresetId: FurniturePresetId;
  activeCustomModelId: string | null;
  furniturePlaceRotation: number;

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
  laserPanelOpen: boolean;
  scanModalOpen: boolean;
  projectModalMode: 'new' | 'open' | null;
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
  setLaserPanelOpen: (open: boolean) => void;
  setScanModalOpen: (open: boolean) => void;
  setProjectModalMode: (mode: 'new' | 'open' | null) => void;
  setMobileSheetOpen: (open: boolean) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Multi-Floor actions
  setActiveFloorIndex: (index: number) => void;
  addFloor: (options?: { name?: string; copyWallsFromActive?: boolean; ceilingHeight?: number }) => void;
  updateFloorMeta: (index: number, patch: Partial<Pick<FloorLevel, 'name' | 'defaultCeilingHeight'>>) => void;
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

  addOpening: (wallId: string, type: OpeningType, offsetFromStart: number) => OpeningElement | null;
  updateOpening: (id: string, patch: Partial<OpeningElement>) => void;
  deleteOpening: (id: string) => void;

  updateRoom: (id: string, patch: Partial<Pick<RoomSpace, 'name' | 'floorMaterialId'>>) => void;

  addPin: (position: Point3D, category?: PinCategory) => SitePin;
  updatePin: (id: string, patch: Partial<SitePin>) => void;
  deletePin: (id: string) => void;

  updateMaterialPrice: (materialId: string, unitPrice: number) => void;

  undo: () => void;
  redo: () => void;
  loadSampleProject: () => void;
  importProjectJson: (rawJson: string) => { ok: boolean; error?: string };
}

export const useKuboStore = create<KuboStoreState>((set, get) => {
  const pushHistory = () => {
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
    activeFurniturePresetId: 'sofa_3',
    activeCustomModelId: null,
    furniturePlaceRotation: 0,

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
    laserPanelOpen: false,
    scanModalOpen: false,
    projectModalMode: null,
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
    setLaserPanelOpen: (open) => set({ laserPanelOpen: open }),
    setScanModalOpen: (open) => set({ scanModalOpen: open }),
    setProjectModalMode: (mode) => set({ projectModalMode: mode }),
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
      const hist = pushHistory();
      const updatedFloors = project.floors.map((f, idx) => {
        if (idx !== index) return f;
        const nextCeiling =
          patch.defaultCeilingHeight !== undefined
            ? Math.max(1.8, Math.min(8.0, patch.defaultCeilingHeight))
            : f.defaultCeilingHeight;
        return {
          ...f,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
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
      evictCachedCustomModel(modelId);
      void deleteModelBinary(modelId);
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
      const hist = options?.skipHistory ? {} : pushHistory();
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
      set({
        ...hist,
        project: normalized,
        isDirty: true,
        selection: result.walls[0] ? { type: 'wall', id: result.walls[0].id } : null,
        activeTool: 'select',
        rightTab: 'boq',
        scanModalOpen: false,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(`Đã dựng mặt bằng từ quét 3D (${result.walls.length} tường, ${result.rooms.length} phòng)`);
    },

    setDisplayUnit: (unit) => {
      const next = { ...get().project, displayUnit: unit, updatedAt: new Date().toISOString() };
      set({ project: next, isDirty: true });
    },

    updateProjectMeta: (patch) => {
      const hist = pushHistory();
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
      persistSavedProjects(nextList);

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
      const { phase } = resolvePhaseForNewElement();
      const newWall: WallElement = {
        id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        start: { x: roundToMm(start.x), y: roundToMm(start.y) },
        end: { x: roundToMm(end.x), y: roundToMm(end.y) },
        thickness,
        height: floor.defaultCeilingHeight,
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
      const h = floor.defaultCeilingHeight;
      const { phase } = resolvePhaseForNewElement();
      const ts = Date.now();

      const rectWalls: WallElement[] = [
        { id: `w-r-${ts}-1`, start: { x: minX, y: minY }, end: { x: maxX, y: minY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-2`, start: { x: maxX, y: minY }, end: { x: maxX, y: maxY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-3`, start: { x: maxX, y: maxY }, end: { x: minX, y: maxY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-4`, start: { x: minX, y: maxY }, end: { x: minX, y: minY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
      ];

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => {
        const walls = [...fl.walls, ...rectWalls];
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, rooms };
      });

      const activeAfter = getActiveFloor(next, get().activeFloorIndex);
      const newestRoom = activeAfter.rooms[activeAfter.rooms.length - 1];
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: newestRoom ? { type: 'room', id: newestRoom.id } : null,
      });
      triggerToast(
        `Đã dựng phòng ${(maxX - minX).toFixed(2)}m × ${(maxY - minY).toFixed(2)}m`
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
      const hist = options?.skipHistory ? {} : pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => {
        const walls = fl.walls.map((w) => (w.id === id ? { ...w, ...patch } : w));
        const updatedWall = walls.find((w) => w.id === id);
        const openings = updatedWall
          ? fl.openings.map((op) => {
              if (op.wallId !== id) return op;
              const len = wallLength(updatedWall);
              const maxOffset = Math.max(op.width / 2 + 0.05, len - op.width / 2 - 0.05);
              return {
                ...op,
                offsetFromStart: roundToMm(
                  Math.max(op.width / 2 + 0.05, Math.min(maxOffset, op.offsetFromStart))
                ),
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

    addOpening: (wallId, type, offsetFromStart) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const wall = floor.walls.find((w) => w.id === wallId);
      if (!wall) return null;

      const len = wallLength(wall);
      const width = type === 'door' ? 0.9 : 1.4;
      if (len < width + 0.15) return null;

      const clampedOffset = roundToMm(
        Math.max(width / 2 + 0.08, Math.min(len - width / 2 - 0.08, offsetFromStart))
      );

      const hist = pushHistory();
      const count = floor.openings.filter((o) => o.type === type).length + 1;
      const newOpening: OpeningElement = {
        id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        wallId,
        type,
        offsetFromStart: clampedOffset,
        width,
        height: type === 'door' ? 2.15 : 1.4,
        sillHeight: type === 'door' ? 0 : 0.9,
        label: type === 'door' ? `Cửa đi D${count}` : `Cửa sổ W${count}`,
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
      const hist = pushHistory();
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
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        rooms: fl.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
      set({ ...hist, project: next, isDirty: true });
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
      const hist = pushHistory();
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
      const previous = past[past.length - 1];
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
      const next = future[0];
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
        const normalized = normalizeLoadedProject(parsed);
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
