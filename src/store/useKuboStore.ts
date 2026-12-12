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

export type EditorTool =
  | 'select'
  | 'pan'
  | 'wall'
  | 'room'
  | 'door'
  | 'window'
  | 'measure'
  | 'pin';
export type ViewMode = 'split' | '2d' | '3d';
export type RightPanelTab = 'boq' | 'inspector';

export type SelectionTarget =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'room'; id: string }
  | { type: 'pin'; id: string }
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
  const floor = project.floors[0];
  if (!floor) return 0;
  let total = 0;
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
  return Math.round(total * 100) / 100;
}

function cloneProject(project: KuboProject): KuboProject {
  return JSON.parse(JSON.stringify(project)) as KuboProject;
}

function updateActiveFloor(
  project: KuboProject,
  updater: (floor: FloorLevel) => FloorLevel
): KuboProject {
  const floors = project.floors.map((f, idx) => (idx === 0 ? updater(f) : f));
  return {
    ...project,
    floors,
    updatedAt: new Date().toISOString(),
  };
}

interface KuboStoreState {
  project: KuboProject;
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

  return {
    project: initial,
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

    applyNormalizedScan: (result, scanLabel) => {
      const hist = pushHistory();
      const currName = get().project.name;
      const shouldUseScanLabel =
        Boolean(scanLabel) &&
        (currName === 'Công trình khảo sát mới' || currName.startsWith('Công trình khảo sát #'));
      const next = updateActiveFloor(
        {
          ...get().project,
          name: shouldUseScanLabel && scanLabel ? scanLabel : currName,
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
        isDirty: true,
        selection: result.walls[0] ? { type: 'wall', id: result.walls[0].id } : null,
        activeTool: 'select',
        rightTab: 'boq',
        scanModalOpen: false,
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
      const floor = updatedProject.floors[0];
      const entry: SavedProjectEntry = {
        id: updatedProject.id,
        name: updatedProject.name,
        clientName: updatedProject.clientName,
        address: updatedProject.address,
        wallCount: floor?.walls.length ?? 0,
        roomCount: floor?.rooms.length ?? 0,
        totalFloorArea: computeTotalFloorArea(updatedProject),
        savedAt: now,
        project: cloneProject(updatedProject),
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
      const loaded = cloneProject(found.project);
      set({
        project: loaded,
        isDirty: false,
        lastSavedAt: found.savedAt,
        past: [],
        future: [],
        selection: null,
        activeTool: loaded.floors[0]?.walls.length ? 'select' : 'wall',
        projectModalMode: null,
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
      const floor = get().project.floors[0];
      const thickness = get().defaultWallThickness;
      const newWall: WallElement = {
        id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        start: { x: roundToMm(start.x), y: roundToMm(start.y) },
        end: { x: roundToMm(end.x), y: roundToMm(end.y) },
        thickness,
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
      const floor = get().project.floors[0];
      const thickness = get().defaultWallThickness;
      const h = floor.defaultCeilingHeight;
      const ts = Date.now();

      const rectWalls: WallElement[] = [
        { id: `w-r-${ts}-1`, start: { x: minX, y: minY }, end: { x: maxX, y: minY }, thickness, height: h, phase: 'new', materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-2`, start: { x: maxX, y: minY }, end: { x: maxX, y: maxY }, thickness, height: h, phase: 'new', materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-3`, start: { x: maxX, y: maxY }, end: { x: minX, y: maxY }, thickness, height: h, phase: 'new', materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${ts}-4`, start: { x: minX, y: maxY }, end: { x: minX, y: minY }, thickness, height: h, phase: 'new', materialId: 'mat-paint-white', captureSource: 'manual' },
      ];

      const next = updateActiveFloor(get().project, (fl) => {
        const walls = [...fl.walls, ...rectWalls];
        const rooms = detectClosedRooms(walls, fl.rooms);
        return { ...fl, walls, rooms };
      });

      const newestRoom = next.floors[0].rooms[next.floors[0].rooms.length - 1];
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
      set({ ...hist, project: next, isDirty: true });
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
      set({ ...hist, project: next, isDirty: true, selection: null });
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
        isDirty: true,
        selection: { type: 'opening', id: newOpening.id },
        rightTab: 'inspector',
      });
      return newOpening;
    },

    updateOpening: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        openings: fl.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    deleteOpening: (id) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        openings: fl.openings.filter((o) => o.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    updateRoom: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        rooms: fl.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }));
      set({ ...hist, project: next, isDirty: true });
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
        isDirty: true,
        selection: { type: 'pin', id: pin.id },
        rightTab: 'inspector',
      });
      return pin;
    },

    updatePin: (id, patch) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
        ...fl,
        pins: fl.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    deletePin: (id) => {
      const hist = pushHistory();
      const next = updateActiveFloor(get().project, (fl) => ({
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
      const { past, project, future } = get();
      if (past.length === 0) return;
      const previous = past[past.length - 1];
      set({
        project: previous,
        isDirty: true,
        past: past.slice(0, -1),
        future: [cloneProject(project), ...future.slice(0, 29)],
        selection: null,
      });
    },

    redo: () => {
      const { past, project, future } = get();
      if (future.length === 0) return;
      const next = future[0];
      set({
        project: next,
        isDirty: true,
        past: [...past.slice(-29), cloneProject(project)],
        future: future.slice(1),
        selection: null,
      });
    },

    loadSampleProject: () => {
      const sample = createSampleApartmentProject();
      set({
        project: sample,
        isDirty: true,
        lastSavedAt: null,
        past: [],
        future: [],
        selection: null,
        activeTool: 'select',
        projectModalMode: null,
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
        isDirty: false,
        lastSavedAt: null,
        past: [],
        future: [],
        selection: null,
        activeTool: 'wall',
        projectModalMode: null,
      });
      triggerToast(`Đã tạo dự án mới "${blank.name}"`);
    },

    importProjectJson: (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson) as KuboProject;
        if (!parsed || parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.floors) || parsed.floors.length === 0) {
          return { ok: false, error: 'File không đúng chuẩn Kubo BIM-lite Schema v1.0.0' };
        }
        set({
          project: parsed,
          isDirty: false,
          lastSavedAt: parsed.updatedAt ?? new Date().toISOString(),
          past: [],
          future: [],
          selection: null,
          activeTool: parsed.floors[0]?.walls.length ? 'select' : 'wall',
          projectModalMode: null,
        });
        triggerToast(`Đã mở file dự án "${parsed.name}"`);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Không thể đọc dữ liệu JSON.' };
      }
    },
  };
});
