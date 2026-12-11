import { create } from 'zustand';
import {
  createEmptyProject,
  createSampleApartmentProject,
  type CaptureSource,
  type DisplayUnit,
  type FloorLevel,
  type KuboProject,
  type OpeningElement,
  type OpeningType,
  type PinCategory,
  type Point2D,
  type Point3D,
  type RoomSpace,
  type SitePin,
  type WallElement,
} from '../core/schema/kuboSchema';
import {
  detectClosedRooms,
  roundToMm,
  wallAngle,
  wallLength,
} from '../core/geometry/geometryEngine';
import type { NormalizedScanResult } from '../core/scan/roomScanNormalizer';

export type EditorTool = 'select' | 'wall' | 'door' | 'window' | 'pin';
export type ViewMode = 'split' | '2d' | '3d';
export type RightPanelTab = 'boq' | 'inspector';

export type SelectionTarget =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'room'; id: string }
  | { type: 'pin'; id: string }
  | null;

const STORAGE_KEY = 'kubo_studio_project_v1';

function loadInitialProject(): KuboProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as KuboProject;
      if (parsed && parsed.schemaVersion === '1.0.0' && Array.isArray(parsed.floors) && parsed.floors.length > 0) {
        return parsed;
      }
    }
  } catch {
    // fallback to sample project
  }
  return createSampleApartmentProject();
}

function persistProject(project: KuboProject): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
  } catch {
    // ignore quota errors in private browsing
  }
}

function cloneProject(project: KuboProject): KuboProject {
  return JSON.parse(JSON.stringify(project)) as KuboProject;
}

function updateActiveFloor(
  project: KuboProject,
  updater: (floor: FloorLevel) => FloorLevel
): KuboProject {
  const floors = project.floors.map((f, idx) => (idx === 0 ? updater(f) : f));
  const next: KuboProject = {
    ...project,
    floors,
    updatedAt: new Date().toISOString(),
  };
  persistProject(next);
  return next;
}

interface KuboStoreState {
  project: KuboProject;
  activeTool: EditorTool;
  viewMode: ViewMode;
  rightTab: RightPanelTab;
  selection: SelectionTarget;
  sunlightMode: boolean;
  orthoSnap: boolean;
  gridSnap: boolean;
  laserPanelOpen: boolean;
  scanModalOpen: boolean;
  mobileSheetOpen: boolean;
  past: KuboProject[];
  future: KuboProject[];
  lastSavedAt: string;

  setActiveTool: (tool: EditorTool) => void;
  setViewMode: (mode: ViewMode) => void;
  setRightTab: (tab: RightPanelTab) => void;
  setSelection: (sel: SelectionTarget) => void;
  toggleSunlightMode: () => void;
  toggleOrthoSnap: () => void;
  toggleGridSnap: () => void;
  setLaserPanelOpen: (open: boolean) => void;
  setScanModalOpen: (open: boolean) => void;
  setMobileSheetOpen: (open: boolean) => void;
  applyNormalizedScan: (result: NormalizedScanResult, scanLabel?: string) => void;

  setDisplayUnit: (unit: DisplayUnit) => void;
  updateProjectMeta: (patch: Partial<Pick<KuboProject, 'name' | 'address' | 'clientName'>>) => void;

  addWall: (start: Point2D, end: Point2D, captureSource?: CaptureSource) => WallElement | null;
  addWallByLaser: (direction: 'N' | 'E' | 'S' | 'W', lengthMeters: number) => WallElement | null;
  updateWall: (id: string, patch: Partial<WallElement>) => void;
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
  createBlankProject: () => void;
  importProjectJson: (rawJson: string) => { ok: boolean; error?: string };
}

export const useKuboStore = create<KuboStoreState>((set, get) => {
  const pushHistory = () => {
    const { project, past } = get();
    const nextPast = [...past.slice(-29), cloneProject(project)];
    return { past: nextPast, future: [] as KuboProject[] };
  };

  const initial = loadInitialProject();

  return {
    project: initial,
    activeTool: 'select',
    viewMode: typeof window !== 'undefined' && window.innerWidth < 900 ? '2d' : 'split',
    rightTab: 'boq',
    selection: null,
    sunlightMode: false,
    orthoSnap: true,
    gridSnap: true,
    laserPanelOpen: false,
    scanModalOpen: false,
    mobileSheetOpen: false,
    past: [],
    future: [],
    lastSavedAt: initial.updatedAt,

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
    setLaserPanelOpen: (open) => set({ laserPanelOpen: open }),
    setScanModalOpen: (open) => set({ scanModalOpen: open }),
    setMobileSheetOpen: (open) => set({ mobileSheetOpen: open }),

    applyNormalizedScan: (result, scanLabel) => {
      const hist = pushHistory();
      const next = updateActiveFloor(
        {
          ...get().project,
          name: scanLabel ? `${scanLabel}` : get().project.name,
        },
        (fl) => ({
          ...fl,
          defaultCeilingHeight: result.walls[0]?.height ?? fl.defaultCeilingHeight,
          walls: result.walls,
          openings: result.openings,
          rooms: result.rooms,
          pins: [],
        })
      );
      set({
        ...hist,
        project: next,
        selection: result.walls[0] ? { type: 'wall', id: result.walls[0].id } : null,
        activeTool: 'select',
        rightTab: 'boq',
        scanModalOpen: false,
        lastSavedAt: next.updatedAt,
      });
    },

    setDisplayUnit: (unit) => {
      const next = { ...get().project, displayUnit: unit, updatedAt: new Date().toISOString() };
      persistProject(next);
      set({ project: next, lastSavedAt: next.updatedAt });
    },

    updateProjectMeta: (patch) => {
      const hist = pushHistory();
      const next = { ...get().project, ...patch, updatedAt: new Date().toISOString() };
      persistProject(next);
      set({ ...hist, project: next, lastSavedAt: next.updatedAt });
    },

    addWall: (start, end, captureSource = 'manual') => {
      const len = Math.hypot(end.x - start.x, end.y - start.y);
      if (len < 0.15) return null;

      const hist = pushHistory();
      const floor = get().project.floors[0];
      const newWall: WallElement = {
        id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        start: { x: roundToMm(start.x), y: roundToMm(start.y) },
        end: { x: roundToMm(end.x), y: roundToMm(end.y) },
        thickness: 0.15,
        height: floor.defaultCeilingHeight,
        phase: 'new',
        materialId: 'mat-paint-white',
        captureSource,
      };

      const next = updateActiveFloor(get().project, (fl) => {
        const walls = [...fl.walls, newWall];
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, rooms };
      });

      set({
        ...hist,
        project: next,
        selection: { type: 'wall', id: newWall.id },
        lastSavedAt: next.updatedAt,
      });
      return newWall;
    },

    addWallByLaser: (direction, lengthMeters) => {
      if (lengthMeters < 0.2 || lengthMeters > 100) return null;
      const floor = get().project.floors[0];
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

    updateWall: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => {
        const walls = fl.walls.map((w) => (w.id === id ? { ...w, ...patch } : w));
        // Clamp hosted openings inside updated wall length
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
      set({ ...hist, project: next, lastSavedAt: next.updatedAt });
    },

    setWallLengthExact: (id, lengthMeters) => {
      if (lengthMeters < 0.2 || lengthMeters > 100) return;
      const floor = get().project.floors[0];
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
      const next = updateActiveFloor(get().project, (fl) => {
        const walls = fl.walls.filter((w) => w.id !== id);
        const openings = fl.openings.filter((o) => o.wallId !== id);
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, openings, rooms };
      });
      set({ ...hist, project: next, selection: null, lastSavedAt: next.updatedAt });
    },

    addOpening: (wallId, type, offsetFromStart) => {
      const floor = get().project.floors[0];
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

      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        openings: [...fl.openings, newOpening],
      }));

      set({
        ...hist,
        project: next,
        selection: { type: 'opening', id: newOpening.id },
        rightTab: 'inspector',
        lastSavedAt: next.updatedAt,
      });
      return newOpening;
    },

    updateOpening: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        openings: fl.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)),
      }));
      set({ ...hist, project: next, lastSavedAt: next.updatedAt });
    },

    deleteOpening: (id) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        openings: fl.openings.filter((o) => o.id !== id),
      }));
      set({ ...hist, project: next, selection: null, lastSavedAt: next.updatedAt });
    },

    updateRoom: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        rooms: fl.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
      set({ ...hist, project: next, lastSavedAt: next.updatedAt });
    },

    addPin: (position, category = 'note') => {
      const hist = pushHistory();
      const floor = get().project.floors[0];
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
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        pins: [...fl.pins, pin],
      }));
      set({
        ...hist,
        project: next,
        selection: { type: 'pin', id: pin.id },
        rightTab: 'inspector',
        lastSavedAt: next.updatedAt,
      });
      return pin;
    },

    updatePin: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        pins: fl.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      set({ ...hist, project: next, lastSavedAt: next.updatedAt });
    },

    deletePin: (id) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        pins: fl.pins.filter((p) => p.id !== id),
      }));
      set({ ...hist, project: next, selection: null, lastSavedAt: next.updatedAt });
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
      persistProject(next);
      set({ project: next, lastSavedAt: next.updatedAt });
    },

    undo: () => {
      const { past, project, future } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      persistProject(previous);
      set({
        project: previous,
        past: past.slice(0, -1),
        future: [cloneProject(project), ...future.slice(0, 29)],
        selection: null,
        lastSavedAt: previous.updatedAt,
      });
    },

    redo: () => {
      const { past, project, future } = get();
      if (future.length === 0) return;
      const next = future[0];
      persistProject(next);
      set({
        project: next,
        past: [...past.slice(-29), cloneProject(project)],
        future: future.slice(1),
        selection: null,
        lastSavedAt: next.updatedAt,
      });
    },

    loadSampleProject: () => {
      const hist = pushHistory();
      const sample = createSampleApartmentProject();
      persistProject(sample);
      set({ ...hist, project: sample, selection: null, lastSavedAt: sample.updatedAt });
    },

    createBlankProject: () => {
      const hist = pushHistory();
      const blank = createEmptyProject();
      persistProject(blank);
      set({
        ...hist,
        project: blank,
        selection: null,
        activeTool: 'wall',
        lastSavedAt: blank.updatedAt,
      });
    },

    importProjectJson: (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson) as KuboProject;
        if (!parsed || parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.floors) || parsed.floors.length === 0) {
          return { ok: false, error: 'File không đúng chuẩn Kubo BIM-lite Schema v1.0.0' };
        }
        const hist = pushHistory();
        persistProject(parsed);
        set({ ...hist, project: parsed, selection: null, lastSavedAt: new Date().toISOString() });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Không thể đọc dữ liệu JSON.' };
      }
    },
  };
});
