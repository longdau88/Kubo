import { create } from 'zustand';
import {
  DEFAULT_MATERIALS,
  createEmptyBuildingFloors,
  createEmptyProject,
  createEmptySiteMasterplan,
  createSampleApartmentProject,
  createSampleCompoundProject,
  type BlueprintUnderlay,
  type CameraBookmark,
  type CableRouteElement,
  type CableRouteType,
  type CableTrayDrop,
  type CableTrayElement,
  type CableTrayType,
  type CableTrayTypeDefinition,
  type CaptureSource,
  type CeilingType,
  type CeilingViewMode,
  type ClientApprovalRecord,
  type ClientPortalComment,
  type CommissioningCheckItem,
  type ConstructionStepItem,
  type CustomModelAsset,
  type DisplayUnit,
  type DoorVariant,
  type ElectricalCircuitItem,
  type ElectricalSystemData,
  type EnterpriseOperationsData,
  type FloorLevel,
  type FurnitureElement,
  type FurniturePresetId,
  type InfraDeviceElement,
  type InfraDeviceType,
  type KuboProject,
  type OpeningElement,
  type OpeningType,
  type OpeningVariant,
  type OrgPricebookEntry,
  type PhaseFilter,
  type PinCategory,
  type PinPhoto,
  type Point2D,
  type Point3D,
  type ProjectIssueItem,
  type RaisedFloorZone,
  type RoomSpace,
  type SiteBuildingGroup,
  type SiteDxfSegment,
  type SiteMasterplan,
  type SitePathElement,
  type SitePathType,
  type SitePin,
  type SiteZoneBuilding,
  type StructureElement,
  type StructureShape,
  type StructureType,
  type WallElement,
  type WallPhase,
  type WindowVariant,
} from '../core/schema/kuboSchema';
import {
  createDefaultEnterpriseData,
  syncEnterpriseFromProject,
  transferToolBetweenCrews,
  type ImportedAssetPatch,
} from '../core/enterprise/enterpriseEngine';
import {
  detectClosedRooms,
  distance2D,
  polygonArea,
  polygonCentroid,
  roundToMm,
  wallAngle,
  wallLength,
} from '../core/geometry/geometryEngine';
import {
  SITE_BUILDING_GROUPS,
  findContainingZoneId,
  getCableRouteSpec,
  getInfraDeviceSpec,
  polygonBoundingSize,
} from '../core/site/siteInfraCatalog';
import { getDoorPreset, getWindowPreset } from '../core/architecture/architecturalCatalog';
import { getFurniturePreset } from '../core/furniture/furnitureCatalog';
import { cableTrayLengthMeters, getCableTrayPreset } from '../core/mep/cableTrayCatalog';
import {
  loadDeviceCableTrayTypes,
  saveDeviceCableTrayTypes,
} from '../core/mep/cableTrayTypeStorage';
import {
  createBchhCommandServerRoomProject,
  createBchhElectricalSystem,
} from '../core/mep/powerPanelEngine';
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
  | 'ceiling'
  | 'raised_floor'
  | 'cable_tray'
  | 'site_zone'
  | 'site_device'
  | 'site_cable'
  | 'site_road'
  | 'site_fence';
export type WorkspaceScope = 'building' | 'site';
export type ViewMode = 'split' | '2d' | '3d';
export type RightPanelTab = 'boq' | 'inspector' | 'zones';
export type BoqScope = 'active_floor' | 'all_floors';
export type EngineeringTab = 'fov' | 'clash' | 'topology' | 'diff' | 'qr' | 'dossier';

export interface CameraFocusRequest {
  nonce: number;
  scope: 'building' | 'site';
  position: Point3D;
  target: Point3D;
  fov?: number;
}

export type SelectionTarget =
  | { type: 'wall'; id: string }
  | { type: 'opening'; id: string }
  | { type: 'room'; id: string }
  | { type: 'pin'; id: string }
  | { type: 'furniture'; id: string }
  | { type: 'structure'; id: string }
  | { type: 'cable_tray'; id: string }
  | { type: 'raised_floor'; id: string }
  | { type: 'site_zone'; id: string }
  | { type: 'site_device'; id: string }
  | { type: 'site_cable'; id: string }
  | { type: 'site_path'; id: string }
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
const ACTIVE_WORKSPACE_SESSION_KEY = 'kubo_workspace_session_v1';

export interface PersistedWorkspaceSession {
  version: 1;
  project: KuboProject;
  activeFloorIndex: number;
  workspaceScope: WorkspaceScope;
  activeZoneId: string | null;
  viewMode: ViewMode;
  rightTab: RightPanelTab;
  rightPanelOpen: boolean;
  boqScope: BoqScope;
  phaseFilter: PhaseFilter;
  defaultDrawPhase: WallPhase;
  activeTool: EditorTool;
  sunlightMode: boolean;
  ceilingViewMode: CeilingViewMode;
  showAllFloors3D: boolean;
  showBelowFloorGhost2D: boolean;
  showTcvn9250Overlay: boolean;
  orthoSnap: boolean;
  gridSnap: boolean;
  electricalModalOpen: boolean;
  projectModalMode: 'new' | 'open' | null;
  underlayPanelOpen: boolean;
  furniturePanelOpen: boolean;
  siteInfraPanelOpen: boolean;
  isDirty: boolean;
  lastSavedAt: string | null;
  localAutoSavedAt?: string | null;
  savedAt: string;
}

export function getActiveFloor(project: KuboProject, activeFloorIndex: number): FloorLevel {
  const safeIdx = Math.max(0, Math.min(project.floors.length - 1, activeFloorIndex));
  const floor = project.floors[safeIdx] ?? project.floors[0];
  return {
    ...floor,
    furniture: floor.furniture ?? [],
    structures: floor.structures ?? [],
    cableTrays: floor.cableTrays ?? [],
    raisedFloors: floor.raisedFloors ?? [],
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
      cableTrays: f.cableTrays ?? [],
      raisedFloors: f.raisedFloors ?? [],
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
      cableTrays: Array.isArray(fl?.cableTrays) ? fl.cableTrays : [],
      raisedFloors: Array.isArray(fl?.raisedFloors) ? fl.raisedFloors : [],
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
      cableTrays: Array.isArray(f.cableTrays) ? f.cableTrays : [],
      raisedFloors: Array.isArray(f.raisedFloors) ? f.raisedFloors : [],
      underlay: f.underlay ?? null,
    };
  });
  let normalizedSite = project.site;
  if (normalizedSite) {
    if (normalizedSite.underlay) {
      if (normalizedSite.underlay.dataUrl) {
        void saveMediaDataUrl(normalizedSite.underlay.id, normalizedSite.underlay.dataUrl);
      } else {
        void loadMediaDataUrl(normalizedSite.underlay.id);
      }
    }
    const sitePins = Array.isArray(normalizedSite.pins) ? normalizedSite.pins : [];
    for (const pin of sitePins) {
      for (const ph of pin.photos ?? []) {
        if (ph.dataUrl) void saveMediaDataUrl(ph.id, ph.dataUrl);
        else void loadMediaDataUrl(ph.id);
      }
    }
    normalizedSite = {
      ...normalizedSite,
      zones: Array.isArray(normalizedSite.zones)
        ? normalizedSite.zones.map((z) => ({
            ...z,
            floors:
              Array.isArray(z.floors) && z.floors.length > 0
                ? recalculateElevations(z.floors)
                : createEmptyBuildingFloors(z.code, z.name, z.floorCount, z.heightMeters),
          }))
        : [],
      devices: Array.isArray(normalizedSite.devices) ? normalizedSite.devices : [],
      routes: Array.isArray(normalizedSite.routes) ? normalizedSite.routes : [],
      dxfLines: Array.isArray(normalizedSite.dxfLines) ? normalizedSite.dxfLines : [],
      pins: sitePins,
      underlay: normalizedSite.underlay ?? null,
    };
  }
  return {
    ...project,
    customModels,
    floors: recalculateElevations(floors),
    site: normalizedSite,
  };
}

function stripProjectForLocalStorage(project: KuboProject): KuboProject {
  const projectForStorage = cloneProject(project);
  if (projectForStorage.customModels) {
    // Keep binary files in IndexedDB rather than bloating localStorage
    projectForStorage.customModels = projectForStorage.customModels.map(
      ({ dataUrl: _omit, ...rest }) => rest
    );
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
  if (projectForStorage.site) {
    if (projectForStorage.site.underlay?.dataUrl) {
      void saveMediaDataUrl(
        projectForStorage.site.underlay.id,
        projectForStorage.site.underlay.dataUrl
      );
      const { dataUrl: _sOmit, ...siteUnderlayRest } = projectForStorage.site.underlay;
      projectForStorage.site.underlay = siteUnderlayRest;
    }
    projectForStorage.site.pins = (projectForStorage.site.pins ?? []).map((pin) => {
      if (!pin.photos || pin.photos.length === 0) return pin;
      return {
        ...pin,
        photos: pin.photos.map((ph) => {
          if (ph.dataUrl) void saveMediaDataUrl(ph.id, ph.dataUrl);
          return { ...ph, dataUrl: '' };
        }),
      };
    });
  }
  return projectForStorage;
}

function loadWorkspaceSession(): PersistedWorkspaceSession | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ACTIVE_WORKSPACE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceSession>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      !parsed.project ||
      !Array.isArray(parsed.project.floors) ||
      parsed.project.floors.length === 0
    ) {
      return null;
    }
    const normalized = normalizeLoadedProject(sanitizeImportedProject(parsed.project));
    const safeFloorIndex = Math.max(
      0,
      Math.min(
        normalized.floors.length - 1,
        typeof parsed.activeFloorIndex === 'number' && Number.isFinite(parsed.activeFloorIndex)
          ? Math.floor(parsed.activeFloorIndex)
          : 0
      )
    );
    const safeScope: WorkspaceScope =
      parsed.workspaceScope === 'site' && normalized.site?.enabled ? 'site' : 'building';
    const safeZoneId =
      typeof parsed.activeZoneId === 'string' &&
      normalized.site?.zones.some((z) => z.id === parsed.activeZoneId)
        ? parsed.activeZoneId
        : null;
    const defaultViewMode: ViewMode =
      typeof window !== 'undefined' && window.innerWidth < 900 ? '2d' : 'split';
    const safeViewMode: ViewMode =
      parsed.viewMode === '2d' || parsed.viewMode === '3d' || parsed.viewMode === 'split'
        ? parsed.viewMode
        : defaultViewMode;
    const safeRightTab: RightPanelTab =
      parsed.rightTab === 'boq' || parsed.rightTab === 'inspector' || parsed.rightTab === 'zones'
        ? parsed.rightTab
        : 'boq';
    const safeBoqScope: BoqScope =
      parsed.boqScope === 'all_floors' ? 'all_floors' : 'active_floor';
    const safePhaseFilter: PhaseFilter =
      parsed.phaseFilter === 'existing' ||
      parsed.phaseFilter === 'new' ||
      parsed.phaseFilter === 'demolish'
        ? parsed.phaseFilter
        : 'all';
    const safeDefaultDrawPhase: WallPhase =
      parsed.defaultDrawPhase === 'existing' || parsed.defaultDrawPhase === 'demolish'
        ? parsed.defaultDrawPhase
        : 'new';
    const safeCeilingViewMode: CeilingViewMode =
      parsed.ceilingViewMode === 'show_all' || parsed.ceilingViewMode === 'hidden'
        ? parsed.ceilingViewMode
        : 'xray';
    const safeProjectModalMode: 'new' | 'open' | null =
      parsed.projectModalMode === 'new' || parsed.projectModalMode === 'open'
        ? parsed.projectModalMode
        : null;

    return {
      version: 1,
      project: normalized,
      activeFloorIndex: safeFloorIndex,
      workspaceScope: safeScope,
      activeZoneId: safeZoneId,
      viewMode: safeViewMode,
      rightTab: safeRightTab,
      rightPanelOpen: false,
      boqScope: safeBoqScope,
      phaseFilter: safePhaseFilter,
      defaultDrawPhase: safeDefaultDrawPhase,
      activeTool: typeof parsed.activeTool === 'string' ? (parsed.activeTool as EditorTool) : 'select',
      sunlightMode: Boolean(parsed.sunlightMode),
      ceilingViewMode: safeCeilingViewMode,
      showAllFloors3D: typeof parsed.showAllFloors3D === 'boolean' ? parsed.showAllFloors3D : true,
      showBelowFloorGhost2D:
        typeof parsed.showBelowFloorGhost2D === 'boolean' ? parsed.showBelowFloorGhost2D : true,
      showTcvn9250Overlay: Boolean(parsed.showTcvn9250Overlay),
      orthoSnap: typeof parsed.orthoSnap === 'boolean' ? parsed.orthoSnap : true,
      gridSnap: typeof parsed.gridSnap === 'boolean' ? parsed.gridSnap : true,
      electricalModalOpen: Boolean(parsed.electricalModalOpen),
      projectModalMode: safeProjectModalMode,
      underlayPanelOpen: Boolean(parsed.underlayPanelOpen),
      furniturePanelOpen: Boolean(parsed.furniturePanelOpen),
      siteInfraPanelOpen: Boolean(parsed.siteInfraPanelOpen),
      isDirty: Boolean(parsed.isDirty),
      lastSavedAt: typeof parsed.lastSavedAt === 'string' ? parsed.lastSavedAt : null,
      localAutoSavedAt:
        typeof parsed.localAutoSavedAt === 'string' ? parsed.localAutoSavedAt : null,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function buildWorkspaceSessionPayload(state: KuboStoreState): PersistedWorkspaceSession {
  const syncedCurr: KuboProject =
    state.activeZoneId && state.project.site
      ? {
          ...state.project,
          site: {
            ...state.project.site,
            zones: state.project.site.zones.map((z) =>
              z.id === state.activeZoneId
                ? {
                    ...z,
                    floors: cloneProject(state.project).floors,
                    floorCount: state.project.floors.length,
                  }
                : z
            ),
          },
        }
      : state.project;

  return {
    version: 1,
    project: stripProjectForLocalStorage(syncedCurr),
    activeFloorIndex: state.activeFloorIndex,
    workspaceScope: state.workspaceScope,
    activeZoneId: state.activeZoneId,
    viewMode: state.viewMode,
    rightTab: state.rightTab,
    rightPanelOpen: false,
    boqScope: state.boqScope,
    phaseFilter: state.phaseFilter,
    defaultDrawPhase: state.defaultDrawPhase,
    activeTool: state.activeTool,
    sunlightMode: state.sunlightMode,
    ceilingViewMode: state.ceilingViewMode,
    showAllFloors3D: state.showAllFloors3D,
    showBelowFloorGhost2D: state.showBelowFloorGhost2D,
    showTcvn9250Overlay: state.showTcvn9250Overlay,
    orthoSnap: state.orthoSnap,
    gridSnap: state.gridSnap,
    electricalModalOpen: state.electricalModalOpen,
    projectModalMode: state.projectModalMode,
    underlayPanelOpen: state.underlayPanelOpen,
    furniturePanelOpen: state.furniturePanelOpen,
    siteInfraPanelOpen: state.siteInfraPanelOpen,
    isDirty: state.isDirty,
    lastSavedAt: state.lastSavedAt,
    localAutoSavedAt: state.localAutoSavedAt,
    savedAt: new Date().toISOString(),
  };
}

function persistWorkspaceSession(state: KuboStoreState): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const payload = buildWorkspaceSessionPayload(state);
    try {
      localStorage.setItem(ACTIVE_WORKSPACE_SESSION_KEY, JSON.stringify(payload));
      return true;
    } catch {
      // If huge DXF line cache exceeds localStorage quota, retry without dxfLines so project + UI state still restore
      if (payload.project.site?.dxfLines && payload.project.site.dxfLines.length > 0) {
        payload.project.site = { ...payload.project.site, dxfLines: [] };
        localStorage.setItem(ACTIVE_WORKSPACE_SESSION_KEY, JSON.stringify(payload));
        return true;
      }
      return false;
    }
  } catch {
    return false;
  }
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

function cloneValue<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Fast project snapshot cloner for Undo/Redo history:
 * Preserves immutable `site.dxfLines` array reference (avoiding copying 16,000+ CAD segments on every click)
 * and keeps inline base64 `dataUrl` out of history snapshots (images live in `mediaStorage`).
 */
function cloneProject(project: KuboProject): KuboProject {
  const immutableDxfLines = project.site?.dxfLines;
  const slimInput: KuboProject =
    project.site && immutableDxfLines && immutableDxfLines.length > 0
      ? {
          ...project,
          site: { ...project.site, dxfLines: undefined },
        }
      : project;
  const cloned = cloneValue(slimInput);
  if (cloned.site && immutableDxfLines && immutableDxfLines.length > 0) {
    cloned.site.dxfLines = immutableDxfLines;
  }
  return cloned;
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
          cableTrays: f.cableTrays ?? [],
          raisedFloors: f.raisedFloors ?? [],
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

  // Compound / Campus Site Masterplan & ELV Infrastructure Mode
  workspaceScope: WorkspaceScope;
  activeZoneId: string | null;
  activeSiteDeviceType: InfraDeviceType;
  activeSiteCableType: CableRouteType;
  activeSiteZoneGroup: SiteBuildingGroup;
  activeSiteZoneDrawMode: 'rect' | 'polygon';
  siteDeviceRotation: number;
  siteInfraPanelOpen: boolean;
  siteUnderlayModalOpen: boolean;
  siteUnderlayCalibrating: boolean;
  siteShowFov: boolean;
  siteShowLegend: boolean;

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
  raisedFloorDrawMode: 'rect' | 'polygon' | 'room';
  activeRaisedFloorHeight: number;
  activeRaisedFloorTileSize: number;
  activeRaisedFloorTranslucent: boolean;
  walkMode3D: boolean;
  laserPanelOpen: boolean;
  scanModalOpen: boolean;
  electricalModalOpen: boolean;
  materialTakeoffModalOpen: boolean;
  enterpriseModalOpen: boolean;
  enterpriseActiveTab:
    | 'assets'
    | 'rack'
    | 'fiber_odf'
    | 'inspection'
    | 'gantt'
    | 'tools'
    | 'handover'
    | 'multisite';
  companyOpsModalOpen: boolean;
  companyOpsActiveTab:
    | 'dossiers'
    | 'anat_bid'
    | 'camera_lan'
    | 'fiber_trench'
    | 'field_reports';
  engineeringModalOpen: boolean;
  engineeringActiveTab: EngineeringTab;
  copilotOpen: boolean;
  voiceModalOpen: boolean;
  showBlindSpotOverlay: boolean;
  showClashOverlay: boolean;
  cameraPovDeviceId: string | null;
  cameraFocusRequest: CameraFocusRequest | null;
  showTcvn9250Overlay: boolean;
  projectModalMode: 'new' | 'open' | null;
  rightPanelOpen: boolean;
  mobileSheetOpen: boolean;
  past: KuboProject[];
  future: KuboProject[];
  lastSavedAt: string | null;
  localAutoSavedAt: string | null;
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
  setRaisedFloorDrawMode: (mode: 'rect' | 'polygon' | 'room') => void;
  setActiveRaisedFloorHeight: (heightM: number) => void;
  setActiveRaisedFloorTileSize: (sizeM: number) => void;
  setActiveRaisedFloorTranslucent: (translucent: boolean) => void;
  addRaisedFloorRect: (a: Point2D, b: Point2D) => RaisedFloorZone | null;
  addRaisedFloorPolygon: (polygon: Point2D[]) => RaisedFloorZone | null;
  addRaisedFloorFromRoom: (roomId: string) => RaisedFloorZone | null;
  updateRaisedFloor: (id: string, patch: Partial<RaisedFloorZone>, options?: { skipHistory?: boolean }) => void;
  deleteRaisedFloor: (id: string) => void;
  setLaserPanelOpen: (open: boolean) => void;
  setScanModalOpen: (open: boolean) => void;
  setElectricalModalOpen: (open: boolean) => void;
  setMaterialTakeoffModalOpen: (open: boolean) => void;
  setEnterpriseModalOpen: (
    open: boolean,
    tab?:
      | 'assets'
      | 'rack'
      | 'fiber_odf'
      | 'inspection'
      | 'gantt'
      | 'tools'
      | 'handover'
      | 'multisite'
  ) => void;
  setCompanyOpsModalOpen: (
    open: boolean,
    tab?:
      | 'dossiers'
      | 'anat_bid'
      | 'camera_lan'
      | 'fiber_trench'
      | 'field_reports'
  ) => void;
  setEngineeringModalOpen: (open: boolean, tab?: EngineeringTab) => void;
  setCopilotOpen: (open: boolean) => void;
  setVoiceModalOpen: (open: boolean) => void;
  toggleBlindSpotOverlay: () => void;
  toggleClashOverlay: () => void;
  setCameraPovDeviceId: (deviceId: string | null) => void;
  requestCameraFocus: (req: Omit<CameraFocusRequest, 'nonce'>) => void;
  addCameraBookmark: (bookmark: Omit<CameraBookmark, 'id' | 'createdAt'>) => CameraBookmark;
  deleteCameraBookmark: (id: string) => void;
  addClientComment: (comment: Omit<ClientPortalComment, 'id' | 'createdAt' | 'status'>) => ClientPortalComment;
  toggleClientCommentStatus: (id: string) => void;
  deleteClientComment: (id: string) => void;
  setClientApproval: (approval: Omit<ClientApprovalRecord, 'decidedAt'>) => void;
  applyOrgPricebook: (entries: OrgPricebookEntry[]) => number;
  ensureEnterpriseData: () => EnterpriseOperationsData;
  updateEnterpriseData: (
    updater: (prev: EnterpriseOperationsData) => EnterpriseOperationsData
  ) => void;
  syncEnterpriseFromCanvas: () => void;
  applyImportedAssets: (patches: ImportedAssetPatch[]) => number;
  transferSiteTool: (payload: {
    itemId: string;
    quantity: number;
    toCrew: string;
    receiver: string;
    note?: string;
  }) => boolean;
  toggleTcvn9250Overlay: () => void;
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
    cableTrays?: CableTrayElement[];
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
  createBlankProject: (meta?: {
    name?: string;
    clientName?: string;
    address?: string;
    ceilingHeight?: number;
    initialWidthM?: number;
    initialDepthM?: number;
    ceilingType?: CeilingType;
  }) => void;
  fitCameraNow: () => void;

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
    patch: Partial<
      Pick<
        RoomSpace,
        | 'name'
        | 'polygon'
        | 'floorMaterialId'
        | 'ceilingType'
        | 'ceilingHeight'
        | 'ceilingColor'
        | 'raisedFloorHeight'
        | 'raisedFloorTileSize'
      >
    >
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

  // Indoor 3D MEP / ELV Cable Trays
  activeCableTrayType: CableTrayType;
  deviceCableTrayTypes: CableTrayTypeDefinition[];
  setActiveCableTrayType: (type: CableTrayType, activateTool?: boolean) => void;
  addCustomCableTrayType: (definition: CableTrayTypeDefinition) => boolean;
  updateCustomCableTrayType: (definition: CableTrayTypeDefinition) => boolean;
  deleteCustomCableTrayType: (type: CableTrayType) => boolean;
  addCableTray: (points: Point2D[], type?: CableTrayType) => CableTrayElement | null;
  addCableTray3D: (points: Point3D[], type?: CableTrayType) => CableTrayElement | null;
  updateCableTray: (id: string, patch: Partial<CableTrayElement>, options?: { skipHistory?: boolean }) => void;
  addCableTrayDrop: (trayId: string, position: Point2D, targetElevation?: number) => CableTrayDrop | null;
  deleteCableTrayDrop: (trayId: string, dropId: string) => void;
  deleteCableTray: (id: string) => void;

  // Electrical Distribution Panel (TĐ.PP), Parallel UPS 1+1, Cable Schedule & Commissioning Tracker
  ensureElectricalSystem: () => void;
  updateElectricalConfig: (
    patch: Partial<
      Pick<
        ElectricalSystemData,
        | 'panelCode'
        | 'panelDimensionsMm'
        | 'mainBreakerAmps'
        | 'upsUnitKva'
        | 'upsUnitKw'
        | 'upsCount'
        | 'upsMaxLoadPercent'
        | 'coolingUnitKw'
        | 'coolingActiveCount'
      >
    >
  ) => void;
  addElectricalCircuit: (circuit: Omit<ElectricalCircuitItem, 'id'>) => void;
  updateElectricalCircuit: (id: string, patch: Partial<ElectricalCircuitItem>) => void;
  deleteElectricalCircuit: (id: string) => void;
  updateConstructionStep: (id: string, patch: Partial<ConstructionStepItem>) => void;
  updateCommissioningCheck: (id: string, patch: Partial<CommissioningCheckItem>) => void;
  addProjectIssue: (issue: Omit<ProjectIssueItem, 'id' | 'index'>) => void;
  updateProjectIssue: (id: string, patch: Partial<ProjectIssueItem>) => void;
  deleteProjectIssue: (id: string) => void;
  loadBchhServerRoomProject: (variant?: 'pa1' | 'pa2') => void;

  // Blueprint Underlay (per active floor)
  setUnderlayPanelOpen: (open: boolean) => void;
  setUnderlayCalibrating: (active: boolean) => void;
  setFloorUnderlay: (underlay: BlueprintUnderlay | null) => void;
  updateFloorUnderlay: (patch: Partial<BlueprintUnderlay>, options?: { skipHistory?: boolean }) => void;
  calibrateFloorUnderlayScale: (measuredDistMeters: number, realDistMeters: number) => void;
  removeFloorUnderlay: () => void;

  updateMaterialPrice: (materialId: string, unitPrice: number) => void;

  // Site Masterplan (Tổng mặt bằng khu vực ↔ Chi tiết từng Nhà kho/Hạng mục)
  enterSiteMasterplan: () => void;
  exitSiteMasterplan: () => void;
  openZoneBuildingDetail: (zoneId: string) => void;
  loadSampleCompoundProject: () => void;
  updateSiteMeta: (patch: Partial<Pick<SiteMasterplan, 'title' | 'scaleLabel'>>) => void;
  setActiveSiteDeviceType: (type: InfraDeviceType, activateTool?: boolean) => void;
  setActiveSiteCableType: (type: CableRouteType, activateTool?: boolean) => void;
  setActiveSiteZoneGroup: (group: SiteBuildingGroup) => void;
  setActiveSiteZoneDrawMode: (mode: 'rect' | 'polygon') => void;
  rotateSiteDevicePlacement: () => void;
  setSiteInfraPanelOpen: (open: boolean) => void;
  setSiteUnderlayModalOpen: (open: boolean) => void;
  setSiteUnderlayCalibrating: (active: boolean) => void;
  toggleSiteShowFov: () => void;
  toggleSiteShowLegend: () => void;

  setSiteUnderlay: (underlay: BlueprintUnderlay | null) => void;
  updateSiteUnderlay: (patch: Partial<BlueprintUnderlay>, options?: { skipHistory?: boolean }) => void;
  calibrateSiteUnderlayScale: (measuredDistMeters: number, realDistMeters: number) => void;
  removeSiteUnderlay: () => void;
  setSiteDxfBackground: (segments: SiteDxfSegment[], fileName: string) => void;
  clearSiteDxfBackground: () => void;
  applyReconstructedSitePlan: (payload: {
    zones: SiteZoneBuilding[];
    routes?: CableRouteElement[];
    devices?: InfraDeviceElement[];
    dxfLines?: SiteDxfSegment[];
    dxfFileName?: string;
    mode?: 'replace' | 'merge';
    underlayMode?: 'keep_dim' | 'hide' | 'unchanged';
  }) => void;

  addSiteZoneRect: (a: Point2D, b: Point2D, opts?: { code?: string; name?: string; group?: SiteBuildingGroup }) => SiteZoneBuilding | null;
  addSiteZonePolygon: (polygon: Point2D[], opts?: { code?: string; name?: string; group?: SiteBuildingGroup }) => SiteZoneBuilding | null;
  addSiteZoneByDimensions: (opts: {
    code?: string;
    name?: string;
    group?: SiteBuildingGroup;
    width: number;
    depth: number;
    height?: number;
    floorCount?: number;
    x?: number;
    y?: number;
  }) => SiteZoneBuilding | null;
  duplicateSiteZone: (id: string) => SiteZoneBuilding | null;
  rotateSiteZone: (id: string, deltaRad?: number) => void;
  resizeSiteZone: (id: string, width: number, depth: number) => void;
  updateSiteZone: (id: string, patch: Partial<SiteZoneBuilding>, options?: { skipHistory?: boolean }) => void;
  moveSiteZone: (id: string, dx: number, dy: number, options?: { skipHistory?: boolean }) => void;
  deleteSiteZone: (id: string) => void;

  addSitePath: (
    type: SitePathType,
    points: Point2D[],
    opts?: { width?: number; height?: number; closed?: boolean; name?: string }
  ) => SitePathElement | null;
  updateSitePath: (id: string, patch: Partial<SitePathElement>, options?: { skipHistory?: boolean }) => void;
  deleteSitePath: (id: string) => void;
  createBlankManualSite: (opts?: { width?: number; depth?: number }) => void;

  addSiteDevice: (type: InfraDeviceType, position: Point2D, rotation?: number) => InfraDeviceElement;
  updateSiteDevice: (id: string, patch: Partial<InfraDeviceElement>, options?: { skipHistory?: boolean }) => void;
  rotateSiteDevice: (id: string, deltaRad?: number) => void;
  deleteSiteDevice: (id: string) => void;

  addSiteCableRoute: (type: CableRouteType, points: Point2D[]) => CableRouteElement | null;
  updateSiteCableRoute: (id: string, patch: Partial<CableRouteElement>, options?: { skipHistory?: boolean }) => void;
  moveSiteCableVertex: (id: string, vertexIndex: number, pos: Point2D, options?: { skipHistory?: boolean }) => void;
  deleteSiteCableRoute: (id: string) => void;

  addSitePin: (position: Point3D, category?: PinCategory) => SitePin;
  updateSitePin: (id: string, patch: Partial<SitePin>) => void;
  deleteSitePin: (id: string) => void;

  undo: () => void;
  redo: () => void;
  loadSampleProject: () => void;
  importProjectJson: (
    rawJson: string,
    options?: { keepDirty?: boolean; localAutoSavedAt?: string | null; silent?: boolean }
  ) => { ok: boolean; error?: string };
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

  const restoredSession = loadWorkspaceSession();
  const initial = restoredSession?.project ?? createEmptyProject();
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
    activeFloorIndex: restoredSession?.activeFloorIndex ?? 0,
    showAllFloors3D: restoredSession?.showAllFloors3D ?? true,
    showBelowFloorGhost2D: restoredSession?.showBelowFloorGhost2D ?? true,
    boqScope: restoredSession?.boqScope ?? 'active_floor',
    phaseFilter: restoredSession?.phaseFilter ?? 'all',
    defaultDrawPhase: restoredSession?.defaultDrawPhase ?? 'new',
    furniturePanelOpen: restoredSession?.furniturePanelOpen ?? false,
    importModelModalOpen: false,
    floorplanImportModalOpen: false,
    floorplanImportFromUnderlay: false,
    activeFurniturePresetId: 'sofa_3',
    activeCustomModelId: null,
    furniturePlaceRotation: 0,
    activeStructureType: 'column',
    activeStructureShape: 'rect',
    activeCableTrayType: 'elv_mesh',
    deviceCableTrayTypes: loadDeviceCableTrayTypes(),
    raisedFloorDrawMode: 'rect',
    activeRaisedFloorHeight: 0.3,
    activeRaisedFloorTileSize: 0.6,
    activeRaisedFloorTranslucent: false,
    structurePlaceRotation: 0,
    underlayPanelOpen: restoredSession?.underlayPanelOpen ?? false,
    underlayCalibrating: false,

    workspaceScope: restoredSession?.workspaceScope ?? 'building',
    activeZoneId: restoredSession?.activeZoneId ?? null,
    activeSiteDeviceType: 'bullet_camera',
    activeSiteCableType: 'fiber_optic',
    activeSiteZoneGroup: 'warehouse',
    activeSiteZoneDrawMode: 'rect',
    siteDeviceRotation: 0,
    siteInfraPanelOpen: restoredSession?.siteInfraPanelOpen ?? false,
    siteUnderlayModalOpen: false,
    siteUnderlayCalibrating: false,
    siteShowFov: true,
    siteShowLegend: true,

    savedProjects: initialSaved,
    isDirty: restoredSession?.isDirty ?? false,
    toastMessage: null,
    activeTool: restoredSession?.activeTool ?? 'wall',
    viewMode:
      restoredSession?.viewMode ??
      (typeof window !== 'undefined' && window.innerWidth < 900 ? '2d' : 'split'),
    rightTab: restoredSession?.rightTab ?? 'boq',
    selection: null,
    sunlightMode: restoredSession?.sunlightMode ?? false,
    orthoSnap: restoredSession?.orthoSnap ?? true,
    gridSnap: restoredSession?.gridSnap ?? true,
    defaultWallThickness: 0.15,
    defaultDrawWallHeight: null,
    activeDoorVariant: 'single',
    activeWindowVariant: 'casement_2',
    activeCeilingType: 'flat_gypsum',
    activeCeilingHeight: null,
    ceilingViewMode: restoredSession?.ceilingViewMode ?? 'xray',
    walkMode3D: false,
    laserPanelOpen: false,
    scanModalOpen: false,
    electricalModalOpen: restoredSession?.electricalModalOpen ?? false,
    materialTakeoffModalOpen: false,
    enterpriseModalOpen: false,
    enterpriseActiveTab: 'assets',
    companyOpsModalOpen: false,
    companyOpsActiveTab: 'dossiers',
    engineeringModalOpen: false,
    engineeringActiveTab: 'fov',
    copilotOpen: false,
    voiceModalOpen: false,
    showBlindSpotOverlay: false,
    showClashOverlay: false,
    cameraPovDeviceId: null,
    cameraFocusRequest: null,
    showTcvn9250Overlay: restoredSession?.showTcvn9250Overlay ?? false,
    projectModalMode: restoredSession?.projectModalMode ?? null,
    rightPanelOpen: false,
    mobileSheetOpen: false,
    past: [],
    future: [],
    lastSavedAt: restoredSession?.lastSavedAt ?? null,
    localAutoSavedAt: restoredSession?.localAutoSavedAt ?? null,
    cameraFitNonce: restoredSession ? 1 : 0,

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
    setElectricalModalOpen: (open) => {
      if (open && !get().project.electrical) {
        get().ensureElectricalSystem();
      }
      set({ electricalModalOpen: open });
    },
    setMaterialTakeoffModalOpen: (open) => set({ materialTakeoffModalOpen: open }),
    setEnterpriseModalOpen: (open, tab) =>
      set((s) => {
        if (!open) return { enterpriseModalOpen: false };
        const ensured = s.project.enterprise ?? createDefaultEnterpriseData(s.project);
        const synced = syncEnterpriseFromProject(s.project, ensured);
        return {
          enterpriseModalOpen: true,
          enterpriseActiveTab: tab ?? s.enterpriseActiveTab,
          project: s.project.enterprise
            ? { ...s.project, enterprise: synced }
            : { ...s.project, enterprise: synced },
        };
      }),

    setCompanyOpsModalOpen: (open, tab) =>
      set((s) => {
        if (!open) return { companyOpsModalOpen: false };
        const ensured = s.project.enterprise ?? createDefaultEnterpriseData(s.project);
        const synced = syncEnterpriseFromProject(s.project, ensured);
        return {
          companyOpsModalOpen: true,
          companyOpsActiveTab: tab ?? s.companyOpsActiveTab,
          project: { ...s.project, enterprise: synced },
        };
      }),

    setEngineeringModalOpen: (open, tab) =>
      set((s) => ({
        engineeringModalOpen: open,
        engineeringActiveTab: tab ?? s.engineeringActiveTab,
      })),

    setCopilotOpen: (open) => set({ copilotOpen: open }),
    setVoiceModalOpen: (open) => set({ voiceModalOpen: open }),
    toggleBlindSpotOverlay: () => set((s) => ({ showBlindSpotOverlay: !s.showBlindSpotOverlay })),
    toggleClashOverlay: () => set((s) => ({ showClashOverlay: !s.showClashOverlay })),
    setCameraPovDeviceId: (deviceId) =>
      set((s) => ({
        cameraPovDeviceId: deviceId,
        workspaceScope: deviceId ? 'site' : s.workspaceScope,
        viewMode: deviceId && s.viewMode === '2d' ? '3d' : s.viewMode,
      })),
    requestCameraFocus: (req) =>
      set((s) => ({
        cameraFocusRequest: { ...req, nonce: Date.now() + Math.random() },
        workspaceScope: req.scope,
        viewMode: s.viewMode === '2d' ? 'split' : s.viewMode,
      })),

    addCameraBookmark: (bookmark) => {
      const state = get();
      const created: CameraBookmark = {
        ...bookmark,
        id: `cam-bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      const existing = state.project.cameraBookmarks ?? [];
      set({
        project: {
          ...state.project,
          cameraBookmarks: [created, ...existing],
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(`Đã lưu góc nhìn 3D: "${created.name}"`);
      return created;
    },

    deleteCameraBookmark: (id) => {
      const state = get();
      set({
        project: {
          ...state.project,
          cameraBookmarks: (state.project.cameraBookmarks ?? []).filter((b) => b.id !== id),
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    addClientComment: (comment) => {
      const state = get();
      const created: ClientPortalComment = {
        ...comment,
        id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      set({
        project: {
          ...state.project,
          portalComments: [created, ...(state.project.portalComments ?? [])],
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      return created;
    },

    toggleClientCommentStatus: (id) => {
      const state = get();
      set({
        project: {
          ...state.project,
          portalComments: (state.project.portalComments ?? []).map((c) =>
            c.id === id ? { ...c, status: c.status === 'open' ? 'resolved' : 'open' } : c
          ),
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteClientComment: (id) => {
      const state = get();
      set({
        project: {
          ...state.project,
          portalComments: (state.project.portalComments ?? []).filter((c) => c.id !== id),
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    setClientApproval: (approval) => {
      const state = get();
      set({
        project: {
          ...state.project,
          clientApproval: { ...approval, decidedAt: new Date().toISOString() },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(
        approval.status === 'approved'
          ? 'Đã ghi nhận xác nhận phê duyệt phương án.'
          : 'Đã ghi nhận yêu cầu chỉnh sửa từ Chủ đầu tư.'
      );
    },

    applyOrgPricebook: (entries) => {
      const state = get();
      if (!entries.length) return 0;
      const hist = pushHistory();
      let updatedCount = 0;

      const matMap = new Map<string, number>();
      const siteDevMap = new Map<string, number>();
      const siteCableMap = new Map<string, number>();
      const furnMap = new Map<string, number>();
      const trayMap = new Map<string, number>();

      for (const e of entries) {
        if (!Number.isFinite(e.unitPrice) || e.unitPrice < 0) continue;
        if (e.targetType === 'material') matMap.set(e.targetKey, e.unitPrice);
        else if (e.targetType === 'site_device') siteDevMap.set(e.targetKey, e.unitPrice);
        else if (e.targetType === 'site_cable') siteCableMap.set(e.targetKey, e.unitPrice);
        else if (e.targetType === 'furniture') furnMap.set(e.targetKey, e.unitPrice);
        else if (e.targetType === 'cable_tray') trayMap.set(e.targetKey, e.unitPrice);
      }

      const nextMaterials = state.project.materials.map((m) => {
        const nextPrice = matMap.get(m.id);
        if (nextPrice !== undefined && nextPrice !== m.unitPrice) {
          updatedCount += 1;
          return { ...m, unitPrice: nextPrice };
        }
        return m;
      });

      const nextFloors = state.project.floors.map((fl) => ({
        ...fl,
        furniture: (fl.furniture ?? []).map((f) => {
          const nextPrice = furnMap.get(f.presetId);
          if (nextPrice !== undefined && nextPrice !== f.unitPrice) {
            updatedCount += 1;
            return { ...f, unitPrice: nextPrice };
          }
          return f;
        }),
        cableTrays: (fl.cableTrays ?? []).map((t) => {
          const nextPrice = trayMap.get(t.type);
          if (nextPrice !== undefined && nextPrice !== t.unitPricePerMeter) {
            updatedCount += 1;
            return { ...t, unitPricePerMeter: nextPrice };
          }
          return t;
        }),
      }));

      const nextSite = state.project.site
        ? {
            ...state.project.site,
            devices: state.project.site.devices.map((d) => {
              const nextPrice = siteDevMap.get(d.type);
              if (nextPrice !== undefined && nextPrice !== d.unitPrice) {
                updatedCount += 1;
                return { ...d, unitPrice: nextPrice };
              }
              return d;
            }),
            routes: state.project.site.routes.map((r) => {
              const nextPrice = siteCableMap.get(r.type);
              if (nextPrice !== undefined && nextPrice !== r.unitPricePerMeter) {
                updatedCount += 1;
                return { ...r, unitPricePerMeter: nextPrice };
              }
              return r;
            }),
          }
        : undefined;

      set({
        ...hist,
        project: {
          ...state.project,
          materials: nextMaterials,
          floors: nextFloors,
          site: nextSite,
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(`Đã đồng bộ ${updatedCount} đơn giá chuẩn từ Bảng giá Tổ chức.`);
      return updatedCount;
    },

    ensureEnterpriseData: () => {
      const current = get().project;
      if (current.enterprise) return current.enterprise;
      const created = createDefaultEnterpriseData(current);
      set({
        project: {
          ...current,
          enterprise: created,
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      return created;
    },

    updateEnterpriseData: (updater) => {
      const state = get();
      const base = state.project.enterprise ?? createDefaultEnterpriseData(state.project);
      const next = updater(base);
      const hist = pushHistory();
      set({
        ...hist,
        project: {
          ...state.project,
          enterprise: next,
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    syncEnterpriseFromCanvas: () => {
      const state = get();
      const base = state.project.enterprise ?? createDefaultEnterpriseData(state.project);
      const synced = syncEnterpriseFromProject(state.project, base);
      set({
        project: {
          ...state.project,
          enterprise: synced,
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast('Đã đồng bộ tuyến cáp quang, camera & nhãn ODF từ bản vẽ 2D/3D.');
    },

    applyImportedAssets: (patches) => {
      if (patches.length === 0) return 0;
      const state = get();
      const proj = state.project;
      const hist = pushHistory();
      let updatedCount = 0;

      const matchPatch = (
        existingCode: string,
        existingName: string,
        existingDep: { serialNumber?: string; macAddress?: string; ipAddress?: string; poleCode?: string } | undefined,
        pool: ImportedAssetPatch[]
      ): ImportedAssetPatch | undefined => {
        const idx = pool.findIndex((p) => {
          if (p.serialNumber && existingDep?.serialNumber && p.serialNumber === existingDep.serialNumber) return true;
          if (p.macAddress && existingDep?.macAddress && p.macAddress.toLowerCase() === existingDep.macAddress.toLowerCase()) return true;
          if (p.ipAddress && existingDep?.ipAddress && p.ipAddress === existingDep.ipAddress) return true;
          if (p.code && existingCode && p.code.toLowerCase() === existingCode.toLowerCase()) return true;
          if (p.poleCode && existingDep?.poleCode && p.poleCode === existingDep.poleCode) return true;
          if (p.name && existingName && p.name.toLowerCase() === existingName.toLowerCase()) return true;
          return false;
        });
        if (idx >= 0) return pool.splice(idx, 1)[0];
        return undefined;
      };

      const remaining = [...patches];
      const nextSite = proj.site
        ? {
            ...proj.site,
            devices: proj.site.devices.map((dev) => {
              const matched = matchPatch(dev.code, dev.name, dev.deployment, remaining);
              if (!matched) return dev;
              updatedCount += 1;
              return {
                ...dev,
                deployment: {
                  ...dev.deployment,
                  ...(matched.code ? { assetCode: matched.code } : {}),
                  ...(matched.manufacturer ? { manufacturer: matched.manufacturer } : {}),
                  ...(matched.model ? { model: matched.model } : {}),
                  ...(matched.serialNumber ? { serialNumber: matched.serialNumber } : {}),
                  ...(matched.macAddress ? { macAddress: matched.macAddress } : {}),
                  ...(matched.ipAddress ? { ipAddress: matched.ipAddress } : {}),
                  ...(matched.poleCode ? { poleCode: matched.poleCode } : {}),
                  ...(matched.locationLabel ? { locationLabel: matched.locationLabel } : {}),
                  ...(matched.installStatus ? { installStatus: matched.installStatus } : {}),
                  ...(matched.installedAt ? { installedAt: matched.installedAt } : {}),
                },
              };
            }),
          }
        : undefined;

      const nextFloors = proj.floors.map((fl) => ({
        ...fl,
        furniture: (fl.furniture ?? []).map((furn) => {
          const matched = matchPatch(furn.deployment?.assetCode ?? '', furn.name, furn.deployment, remaining);
          if (!matched) return furn;
          updatedCount += 1;
          return {
            ...furn,
            deployment: {
              ...furn.deployment,
              ...(matched.code ? { assetCode: matched.code } : {}),
              ...(matched.manufacturer ? { manufacturer: matched.manufacturer } : {}),
              ...(matched.model ? { model: matched.model } : {}),
              ...(matched.serialNumber ? { serialNumber: matched.serialNumber } : {}),
              ...(matched.macAddress ? { macAddress: matched.macAddress } : {}),
              ...(matched.ipAddress ? { ipAddress: matched.ipAddress } : {}),
              ...(matched.locationLabel ? { locationLabel: matched.locationLabel } : {}),
              ...(matched.installStatus ? { installStatus: matched.installStatus } : {}),
              ...(matched.installedAt ? { installedAt: matched.installedAt } : {}),
            },
          };
        }),
      }));

      // Any unmatched imported devices with IP/Pole/Name are appended to site devices so nothing is lost
      if (remaining.length > 0 && nextSite) {
        const baseCount = nextSite.devices.length;
        for (let i = 0; i < remaining.length; i++) {
          const p = remaining[i];
          const label = `${p.name ?? ''} ${p.model ?? ''}`.toLowerCase();
          const type: InfraDeviceType = label.includes('anpr') || label.includes('biển số')
            ? 'anpr_camera'
            : label.includes('barie')
              ? 'barrier_gate'
              : label.includes('switch') || label.includes('rack') || label.includes('đầu ghi') || label.includes('nvr')
                ? 'network_rack'
                : label.includes('solar') || label.includes('mặt trời')
                  ? 'solar_array'
                  : label.includes('nhiệt') || label.includes('ẩm')
                    ? 'temp_humidity_sensor'
                    : label.includes('khí') || label.includes('gas')
                      ? 'gas_sensor'
                      : label.includes('dome') || label.includes('bán cầu')
                        ? 'dome_camera'
                        : 'bullet_camera';
          nextSite.devices.push({
            id: `dev-imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
            type,
            code: p.code || `TB-${String(baseCount + i + 1).padStart(2, '0')}`,
            name: p.name || p.model || `Thiết bị #${baseCount + i + 1}`,
            position: { x: (i % 10) * 6, y: Math.floor(i / 10) * 6 },
            elevationOffset: 3.5,
            rotation: 0,
            unitPrice: 0,
            phase: 'new',
            deployment: {
              assetCode: p.code,
              manufacturer: p.manufacturer,
              model: p.model,
              serialNumber: p.serialNumber,
              macAddress: p.macAddress,
              ipAddress: p.ipAddress,
              poleCode: p.poleCode,
              locationLabel: p.locationLabel,
              installStatus: p.installStatus ?? 'in_stock',
              installedAt: p.installedAt,
            },
          });
          updatedCount += 1;
        }
      }

      const nextProject: KuboProject = {
        ...proj,
        floors: nextFloors,
        ...(nextSite ? { site: nextSite } : {}),
        updatedAt: new Date().toISOString(),
      };
      const syncedEnt = syncEnterpriseFromProject(
        nextProject,
        nextProject.enterprise ?? createDefaultEnterpriseData(nextProject)
      );
      set({
        ...hist,
        project: { ...nextProject, enterprise: syncedEnt },
        isDirty: true,
      });
      triggerToast(`Đã đồng bộ ${updatedCount} thiết bị từ file dữ liệu.`);
      return updatedCount;
    },

    transferSiteTool: (payload) => {
      const state = get();
      const base = state.project.enterprise ?? createDefaultEnterpriseData(state.project);
      const res = transferToolBetweenCrews(base.toolInventory, base.toolTransfers, payload);
      if (!res.ok) {
        triggerToast(res.error || 'Không thể luân chuyển dụng cụ.');
        return false;
      }
      const hist = pushHistory();
      set({
        ...hist,
        project: {
          ...state.project,
          enterprise: {
            ...base,
            toolInventory: res.inventory,
            toolTransfers: res.transfers,
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(`Đã lập phiếu luân chuyển sang ${payload.toCrew}.`);
      return true;
    },
    toggleTcvn9250Overlay: () => set((s) => ({ showTcvn9250Overlay: !s.showTcvn9250Overlay })),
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
      // Lift floor-mounted equipment onto raised floor slab (drawn RaisedFloorZone or room.raisedFloorHeight)
      const raisedFloorH = (() => {
        if (presetId === 'raised_floor_step' || preset.defaultElevationOffset !== undefined) return 0;
        const pointInPoly = (poly: Point2D[]) => {
          let inside = false;
          for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const xi = poly[i].x;
            const yi = poly[i].y;
            const xj = poly[j].x;
            const yj = poly[j].y;
            if (
              yi > position.y !== yj > position.y &&
              position.x < ((xj - xi) * (position.y - yi)) / (yj - yi + 1e-9) + xi
            ) {
              inside = !inside;
            }
          }
          return inside;
        };
        for (const rf of activeFloor.raisedFloors ?? []) {
          if (rf.phase === 'demolish' || rf.height <= 0.01 || rf.polygon.length < 3) continue;
          if (pointInPoly(rf.polygon)) return rf.height;
        }
        for (const r of activeFloor.rooms) {
          if ((r.raisedFloorHeight ?? 0) <= 0.01 || r.polygon.length < 3) continue;
          if (pointInPoly(r.polygon)) return r.raisedFloorHeight ?? 0;
        }
        return 0;
      })();
      const elevationOffset =
        preset.defaultElevationOffset !== undefined
          ? Math.min(activeFloor.defaultCeilingHeight - itemHeight - 0.05, preset.defaultElevationOffset)
          : raisedFloorH;

      const newItem: FurnitureElement = {
        id: `furn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        presetId: preset.presetId,
        name: preset.name,
        category: preset.category,
        position: { x: roundToMm(position.x), y: roundToMm(position.y) },
        elevationOffset: roundToMm(Math.max(0, elevationOffset)),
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
        cableTrays = [],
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
          cableTrays,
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
          const mergedTrays = [...(fl.cableTrays ?? []), ...cableTrays];
          const mergedRooms = detectClosedRooms(mergedWalls, fl.rooms);
          return {
            ...fl,
            walls: mergedWalls,
            openings: mergedOpenings,
            rooms: mergedRooms,
            structures: mergedStructures,
            cableTrays: mergedTrays,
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
          cableTrays: cableTrays.length > 0 ? cableTrays : [],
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
      const traySuffix = cableTrays.length > 0 ? `, ${cableTrays.length} tuyến máng cáp` : '';
      triggerToast(`Đã dựng mặt bằng (${walls.length} tường, ${rooms.length} phòng${opSuffix}${strSuffix}${traySuffix})`);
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
      const syncedZoneId = get().activeZoneId;
      const syncedCurr: KuboProject =
        syncedZoneId && curr.site
          ? {
              ...curr,
              site: {
                ...curr.site,
                zones: curr.site.zones.map((z) =>
                  z.id === syncedZoneId
                    ? { ...z, floors: cloneProject(curr).floors, floorCount: curr.floors.length }
                    : z
                ),
              },
            }
          : curr;
      const updatedProject: KuboProject = {
        ...syncedCurr,
        name: customName?.trim() ? customName.trim() : syncedCurr.name,
        updatedAt: now,
      };
      const totalWalls = updatedProject.floors.reduce((acc, f) => acc + f.walls.length, 0);
      const totalRooms = updatedProject.floors.reduce((acc, f) => acc + f.rooms.length, 0);
      const projectForStorage = stripProjectForLocalStorage(updatedProject);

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
        localAutoSavedAt: now,
      });
      triggerToast(`Đã lưu dự án "${updatedProject.name}"`);
      return entry;
    },

    openSavedProject: (projectId) => {
      const found = get().savedProjects.find((p) => p.id === projectId);
      if (!found) return;
      flushWorkspaceSessionNow();
      resetHistoryCoalesce();
      const loaded = normalizeLoadedProject(cloneProject(found.project));
      set({
        project: loaded,
        workspaceScope: loaded.site?.enabled ? 'site' : 'building',
        activeZoneId: null,
        activeFloorIndex: 0,
        phaseFilter: 'all',
        isDirty: false,
        lastSavedAt: found.savedAt,
        localAutoSavedAt: found.savedAt,
        past: [],
        future: [],
        selection: null,
        activeTool: loaded.site?.enabled
          ? 'select'
          : loaded.floors[0]?.walls.length
            ? 'select'
            : 'wall',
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
      const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const rectWalls: WallElement[] = [
        { id: `w-r-${uid}-1`, start: { x: minX, y: minY }, end: { x: maxX, y: minY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${uid}-2`, start: { x: maxX, y: minY }, end: { x: maxX, y: maxY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${uid}-3`, start: { x: maxX, y: maxY }, end: { x: minX, y: maxY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
        { id: `w-r-${uid}-4`, start: { x: minX, y: maxY }, end: { x: minX, y: minY }, thickness, height: h, phase, materialId: 'mat-paint-white', captureSource: 'manual' },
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

    // --- INDOOR 3D MEP / ELV CABLE TRAYS ---
    setActiveCableTrayType: (type, activateTool = true) =>
      set((s) => ({
        activeCableTrayType: type,
        activeTool: activateTool ? 'cable_tray' : s.activeTool,
      })),

    addCustomCableTrayType: (definition) => {
      const state = get();
      const existingProjectTypes = state.project.customCableTrayTypes ?? [];
      if (
        !definition.type.startsWith('custom-') ||
        existingProjectTypes.some((item) => item.type === definition.type) ||
        state.deviceCableTrayTypes.some((item) => item.type === definition.type)
      ) {
        triggerToast('Mã chủng loại máng không hợp lệ hoặc đã tồn tại.');
        return false;
      }

      const nextDeviceTypes = [...state.deviceCableTrayTypes, definition];
      try {
        saveDeviceCableTrayTypes(nextDeviceTypes);
      } catch (error) {
        console.error('Could not save the device cable-tray catalog.', error);
        triggerToast('Không lưu được danh mục máng trên thiết bị.');
        return false;
      }

      const hist = pushHistory();
      set({
        ...hist,
        deviceCableTrayTypes: nextDeviceTypes,
        project: {
          ...state.project,
          customCableTrayTypes: [...existingProjectTypes, definition],
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(`Đã thêm ${definition.name} vào danh mục dự án và thiết bị.`);
      return true;
    },

    updateCustomCableTrayType: (definition) => {
      const state = get();
      if (!definition.type.startsWith('custom-')) {
        triggerToast('Mã chủng loại máng tùy chỉnh không hợp lệ.');
        return false;
      }
      const nextDeviceTypes = state.deviceCableTrayTypes.some((item) => item.type === definition.type)
        ? state.deviceCableTrayTypes.map((item) => (item.type === definition.type ? definition : item))
        : [...state.deviceCableTrayTypes, definition];
      try {
        saveDeviceCableTrayTypes(nextDeviceTypes);
      } catch (error) {
        console.error('Could not update the device cable-tray catalog.', error);
        triggerToast('Không cập nhật được danh mục máng trên thiết bị.');
        return false;
      }

      const existingProjectTypes = state.project.customCableTrayTypes ?? [];
      const nextProjectTypes = existingProjectTypes.some((item) => item.type === definition.type)
        ? existingProjectTypes.map((item) => (item.type === definition.type ? definition : item))
        : [...existingProjectTypes, definition];

      const hist = pushHistory();
      set({
        ...hist,
        deviceCableTrayTypes: nextDeviceTypes,
        project: {
          ...state.project,
          customCableTrayTypes: nextProjectTypes,
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(`Đã cập nhật ${definition.name}.`);
      return true;
    },

    deleteCustomCableTrayType: (type) => {
      if (!type.startsWith('custom-')) return false;
      const state = get();
      const nextDeviceTypes = state.deviceCableTrayTypes.filter((item) => item.type !== type);
      try {
        saveDeviceCableTrayTypes(nextDeviceTypes);
      } catch (error) {
        console.error('Could not delete from the device cable-tray catalog.', error);
        triggerToast('Không xóa được chủng loại máng trên thiết bị.');
        return false;
      }

      const existingProjectTypes = state.project.customCableTrayTypes ?? [];
      const nextProjectTypes = existingProjectTypes.filter((item) => item.type !== type);
      const hist = pushHistory();
      set({
        ...hist,
        deviceCableTrayTypes: nextDeviceTypes,
        activeCableTrayType: state.activeCableTrayType === type ? 'elv_mesh' : state.activeCableTrayType,
        project: {
          ...state.project,
          customCableTrayTypes: nextProjectTypes,
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast('Đã xóa chủng loại máng tùy chỉnh.');
      return true;
    },

    addCableTray: (points, type) => {
      if (points.length < 2) return null;
      const trayType = type ?? get().activeCableTrayType;
      const current = get();
      const preset = getCableTrayPreset(trayType, [
        ...(current.project.customCableTrayTypes ?? []),
        ...current.deviceCableTrayTypes,
      ]);
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const { phase } = resolvePhaseForNewElement();
      const cleanPts = points.map((p) => ({ x: roundToMm(p.x), y: roundToMm(p.y) }));
      const len = cableTrayLengthMeters({ points: cleanPts });
      if (len < 0.15) return null;

      const hist = pushHistory();
      const count = (floor.cableTrays ?? []).filter((t) => t.type === trayType).length + 1;
      const defaultElev =
        trayType === 'underfloor_duct'
          ? preset.defaultElevation
          : roundToMm(Math.min(Math.max(1.8, floor.defaultCeilingHeight - 0.35), preset.defaultElevation));

      const newTray: CableTrayElement = {
        id: `tray-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: trayType,
        typeName: preset.name,
        isMesh: preset.isMesh,
        heightRangeMm: preset.heightRangeMm,
        thicknessRangeMm: preset.thicknessRangeMm,
        name: `${preset.name} #${count}`,
        points: cleanPts,
        width: preset.width,
        height: preset.height,
        elevation: defaultElev,
        color: preset.defaultColor,
        unitPricePerMeter: preset.defaultUnitPrice,
        drops: [],
        phase,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        cableTrays: [...(fl.cableTrays ?? []), newTray],
      }));

      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'cable_tray', id: newTray.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã vẽ ${preset.shortName} (${len.toFixed(2)} m, cao độ +${defaultElev.toFixed(2)}m)`);
      return newTray;
    },

    addCableTray3D: (points, type) => {
      if (points.length < 2) return null;
      const trayType = type ?? get().activeCableTrayType;
      const current = get();
      const preset = getCableTrayPreset(trayType, [
        ...(current.project.customCableTrayTypes ?? []),
        ...current.deviceCableTrayTypes,
      ]);
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const { phase } = resolvePhaseForNewElement();
      const cleanPoints = points.map((point) => ({
        x: roundToMm(point.x),
        y: roundToMm(point.y),
        z: roundToMm(Math.max(0.02, point.z)),
      }));
      const planPoints = cleanPoints.map(({ x, y }) => ({ x, y }));
      const len = cableTrayLengthMeters({ points: planPoints, points3D: cleanPoints });
      if (len < 0.15) return null;

      const hist = pushHistory();
      const count = (floor.cableTrays ?? []).filter((tray) => tray.type === trayType).length + 1;
      const newTray: CableTrayElement = {
        id: `tray-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: trayType,
        typeName: preset.name,
        isMesh: preset.isMesh,
        heightRangeMm: preset.heightRangeMm,
        thicknessRangeMm: preset.thicknessRangeMm,
        name: `${preset.name} #${count}`,
        points: planPoints,
        points3D: cleanPoints,
        width: preset.width,
        height: preset.height,
        elevation: cleanPoints[0].z,
        color: preset.defaultColor,
        unitPricePerMeter: preset.defaultUnitPrice,
        drops: [],
        phase,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        cableTrays: [...(fl.cableTrays ?? []), newTray],
      }));
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'cable_tray', id: newTray.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã vẽ ${preset.shortName} tuyến 3D (${len.toFixed(2)} m)`);
      return newTray;
    },

    updateCableTray: (id, patch, options) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const tray = (floor.cableTrays ?? []).find((item) => item.id === id);
      const resolvedPatch: Partial<CableTrayElement> = { ...patch };
      const currentPoints3D = tray?.points3D;
      if (currentPoints3D && patch.points3D === undefined) {
        const elevationDelta =
          patch.elevation === undefined ? 0 : patch.elevation - tray.elevation;
        if (patch.points) {
          resolvedPatch.points3D =
            patch.points.length === currentPoints3D.length
              ? patch.points.map((point, index) => ({
                  ...point,
                  z: roundToMm(currentPoints3D[index].z + elevationDelta),
                }))
              : undefined;
        } else if (patch.elevation !== undefined) {
          resolvedPatch.points3D = currentPoints3D.map((point) => ({
            ...point,
            z: roundToMm(Math.max(0.02, point.z + elevationDelta)),
          }));
        }
      }
      const hist = options?.skipHistory ? {} : pushHistory(`tray:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        cableTrays: (fl.cableTrays ?? []).map((t) =>
          t.id === id ? { ...t, ...resolvedPatch } : t
        ),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    addCableTrayDrop: (trayId, position, targetElevation = 2.05) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const tray = (floor.cableTrays ?? []).find((t) => t.id === trayId);
      if (!tray) return null;
      const hist = pushHistory();
      const drop: CableTrayDrop = {
        id: `drop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        position: { x: roundToMm(position.x), y: roundToMm(position.y) },
        targetElevation: roundToMm(Math.max(0.05, targetElevation)),
        label: `Xuống tủ #${(tray.drops?.length ?? 0) + 1}`,
      };
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        cableTrays: (fl.cableTrays ?? []).map((t) =>
          t.id === trayId ? { ...t, drops: [...(t.drops ?? []), drop] } : t
        ),
      }));
      set({ ...hist, project: next, isDirty: true });
      triggerToast(`Đã thêm điểm rẽ xuống tủ vào ${tray.name}`);
      return drop;
    },

    deleteCableTrayDrop: (trayId, dropId) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        cableTrays: (fl.cableTrays ?? []).map((t) =>
          t.id === trayId
            ? { ...t, drops: (t.drops ?? []).filter((d) => d.id !== dropId) }
            : t
        ),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    deleteCableTray: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        cableTrays: (fl.cableTrays ?? []).filter((t) => t.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
    },

    // --- DRAWN RAISED TECHNICAL FLOOR ZONES (SÀN NÂNG KỸ THUẬT) ---
    setRaisedFloorDrawMode: (mode) => set({ raisedFloorDrawMode: mode }),
    setActiveRaisedFloorHeight: (heightM) =>
      set({ activeRaisedFloorHeight: roundToMm(Math.max(0.05, Math.min(1.2, heightM))) }),
    setActiveRaisedFloorTileSize: (sizeM) =>
      set({ activeRaisedFloorTileSize: roundToMm(Math.max(0.3, Math.min(1.2, sizeM))) }),
    setActiveRaisedFloorTranslucent: (translucent) =>
      set({ activeRaisedFloorTranslucent: translucent }),

    addRaisedFloorPolygon: (polygon) => {
      if (polygon.length < 3) return null;
      const cleanPoly = polygon.map((p) => ({ x: roundToMm(p.x), y: roundToMm(p.y) }));
      const area = polygonArea(cleanPoly);
      if (area < 0.25) return null;

      const hist = pushHistory();
      const { phase } = resolvePhaseForNewElement();
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const height = get().activeRaisedFloorHeight;
      const tileSize = get().activeRaisedFloorTileSize;
      const translucentDeck = get().activeRaisedFloorTranslucent;
      const raisedMat = get().project.materials.find((m) => m.category === 'raised_floor');
      const count = (floor.raisedFloors ?? []).length + 1;

      const zone: RaisedFloorZone = {
        id: `rf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `Sàn nâng #${count} (+${Math.round(height * 1000)}mm)`,
        polygon: cleanPoly,
        height,
        tileSize,
        color: '#DBEAFE',
        unitPricePerM2: raisedMat?.unitPrice ?? 1450000,
        translucentDeck,
        phase,
      };

      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        raisedFloors: [...(fl.raisedFloors ?? []), zone],
      }));
      const tileCount = Math.ceil((area / (tileSize * tileSize)) * 1.05);
      set({
        ...hist,
        project: next,
        isDirty: true,
        selection: { type: 'raised_floor', id: zone.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã dựng ${zone.name} (${area.toFixed(2)} m² ≈ ${tileCount} tấm)`);
      return zone;
    },

    addRaisedFloorRect: (a, b) => {
      const minX = roundToMm(Math.min(a.x, b.x));
      const maxX = roundToMm(Math.max(a.x, b.x));
      const minY = roundToMm(Math.min(a.y, b.y));
      const maxY = roundToMm(Math.max(a.y, b.y));
      if (maxX - minX < 0.4 || maxY - minY < 0.4) return null;
      return get().addRaisedFloorPolygon([
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ]);
    },

    addRaisedFloorFromRoom: (roomId) => {
      const floor = getActiveFloor(get().project, get().activeFloorIndex);
      const room = floor.rooms.find((r) => r.id === roomId);
      if (!room || room.polygon.length < 3) return null;
      return get().addRaisedFloorPolygon(room.polygon);
    },

    updateRaisedFloor: (id, patch, options) => {
      const hist = options?.skipHistory ? {} : pushHistory(`rf:${id}`);
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        raisedFloors: (fl.raisedFloors ?? []).map((rf) => (rf.id === id ? { ...rf, ...patch } : rf)),
      }));
      set({ ...hist, project: next, isDirty: true });
    },

    deleteRaisedFloor: (id) => {
      const hist = pushHistory();
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        raisedFloors: (fl.raisedFloors ?? []).filter((rf) => rf.id !== id),
      }));
      set({ ...hist, project: next, isDirty: true, selection: null });
      triggerToast('Đã xóa vùng sàn nâng');
    },

    // --- ELECTRICAL PANEL (TĐ.PP), PARALLEL UPS 1+1, COMMISSIONING & ISSUES ---
    ensureElectricalSystem: () => {
      if (get().project.electrical) return;
      const next: KuboProject = {
        ...get().project,
        electrical: createBchhElectricalSystem(),
        updatedAt: new Date().toISOString(),
      };
      set({ project: next });
    },

    updateElectricalConfig: (patch) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      const next: KuboProject = {
        ...get().project,
        electrical: { ...curr, ...patch },
        updatedAt: new Date().toISOString(),
      };
      set({ project: next, isDirty: true });
    },

    addElectricalCircuit: (circuit) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      const item: ElectricalCircuitItem = {
        ...circuit,
        id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      };
      set({
        project: {
          ...get().project,
          electrical: { ...curr, circuits: [...curr.circuits, item] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast(`Đã thêm lộ ${item.breakerCode} (${item.cableCode})`);
    },

    updateElectricalCircuit: (id, patch) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      set({
        project: {
          ...get().project,
          electrical: {
            ...curr,
            circuits: curr.circuits.map((c) => (c.id === id ? { ...c, ...patch } : c)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteElectricalCircuit: (id) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      set({
        project: {
          ...get().project,
          electrical: {
            ...curr,
            circuits: curr.circuits.filter((c) => c.id !== id),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    updateConstructionStep: (id, patch) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      set({
        project: {
          ...get().project,
          electrical: {
            ...curr,
            steps: curr.steps.map((st) =>
              st.id === id
                ? {
                    ...st,
                    ...patch,
                    completedAt: patch.status === 'done' ? new Date().toISOString() : st.completedAt,
                  }
                : st
            ),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    updateCommissioningCheck: (id, patch) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      set({
        project: {
          ...get().project,
          electrical: {
            ...curr,
            checks: curr.checks.map((ch) => (ch.id === id ? { ...ch, ...patch } : ch)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    addProjectIssue: (issue) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      const nextItem: ProjectIssueItem = {
        ...issue,
        id: `iss-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        index: curr.issues.length + 1,
      };
      set({
        project: {
          ...get().project,
          electrical: { ...curr, issues: [...curr.issues, nextItem] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast('Đã ghi nhận vấn đề cần xác nhận');
    },

    updateProjectIssue: (id, patch) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      set({
        project: {
          ...get().project,
          electrical: {
            ...curr,
            issues: curr.issues.map((it) => (it.id === id ? { ...it, ...patch } : it)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteProjectIssue: (id) => {
      const curr = get().project.electrical ?? createBchhElectricalSystem();
      set({
        project: {
          ...get().project,
          electrical: {
            ...curr,
            issues: curr.issues
              .filter((it) => it.id !== id)
              .map((it, idx) => ({ ...it, index: idx + 1 })),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    loadBchhServerRoomProject: (variant = 'pa1') => {
      resetHistoryCoalesce();
      const proj = normalizeLoadedProject(createBchhCommandServerRoomProject(variant));
      set({
        project: proj,
        workspaceScope: 'building',
        activeZoneId: null,
        activeFloorIndex: 0,
        isDirty: true,
        lastSavedAt: null,
        past: [],
        future: [],
        selection: null,
        activeTool: 'select',
        projectModalMode: null,
        showTcvn9250Overlay: true,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(
        `Đã nạp hồ sơ Phòng Máy Chủ Sở Chỉ Huy (${variant === 'pa1' ? 'Phương án 1' : 'Phương án 2'} • Sàn nâng +300 • TĐ.PP V4)`
      );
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
      let storedUnderlay = underlay;
      if (underlay?.dataUrl) {
        void saveMediaDataUrl(underlay.id, underlay.dataUrl);
        // Strip inline multi-MB base64 from Zustand/Undo snapshots (served O(1) from mediaStorage)
        storedUnderlay = { ...underlay, dataUrl: undefined };
      }
      const next = updateFloorAt(get().project, get().activeFloorIndex, (fl) => ({
        ...fl,
        underlay: storedUnderlay,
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
      let nextPatch = patch;
      if (patch.dataUrl) {
        void saveMediaDataUrl(floor.underlay.id, patch.dataUrl);
        nextPatch = { ...patch, dataUrl: undefined };
      }
      const updated: BlueprintUnderlay = { ...floor.underlay, ...nextPatch };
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
        workspaceScope: 'building',
        activeZoneId: null,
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

    loadSampleCompoundProject: () => {
      resetHistoryCoalesce();
      const sample = normalizeLoadedProject(createSampleCompoundProject());
      set({
        project: sample,
        workspaceScope: 'site',
        activeZoneId: null,
        activeFloorIndex: 0,
        phaseFilter: 'all',
        isDirty: true,
        lastSavedAt: null,
        past: [],
        future: [],
        selection: null,
        activeTool: 'select',
        rightTab: 'zones',
        siteInfraPanelOpen: false,
        projectModalMode: null,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast('Đã mở dự án mẫu Tổng mặt bằng Phân khu Kho Thông minh');
    },

    exitSiteMasterplan: () => {
      set({
        workspaceScope: 'building',
        selection: null,
        activeTool: 'select',
        cameraFitNonce: get().cameraFitNonce + 1,
      });
    },

    enterSiteMasterplan: () => {
      const { project, activeZoneId } = get();
      const ensureSite = project.site ?? createEmptySiteMasterplan(project.name);
      let nextZones = ensureSite.zones;
      if (activeZoneId) {
        nextZones = ensureSite.zones.map((z) =>
          z.id === activeZoneId
            ? {
                ...z,
                floors: cloneValue(project.floors),
                floorCount: project.floors.length,
              }
            : z
        );
      }
      const nextProject: KuboProject = {
        ...project,
        site: {
          ...ensureSite,
          enabled: true,
          zones: nextZones,
        },
        updatedAt: new Date().toISOString(),
      };
      set({
        project: nextProject,
        workspaceScope: 'site',
        activeZoneId: null,
        selection: null,
        activeTool: 'select',
        furniturePanelOpen: false,
        underlayPanelOpen: false,
        rightTab: nextZones.length > 0 ? 'zones' : 'boq',
        cameraFitNonce: get().cameraFitNonce + 1,
      });
    },

    openZoneBuildingDetail: (zoneId) => {
      const { project, activeZoneId } = get();
      const site = project.site;
      if (!site) return;
      const target = site.zones.find((z) => z.id === zoneId);
      if (!target) return;

      let updatedZones = site.zones;
      if (activeZoneId && activeZoneId !== zoneId) {
        updatedZones = updatedZones.map((z) =>
          z.id === activeZoneId
            ? { ...z, floors: cloneValue(project.floors), floorCount: project.floors.length }
            : z
        );
      }

      const bb = polygonBoundingSize(target.polygon);
      const targetFloors =
        target.floors && target.floors.length > 0
          ? recalculateElevations(cloneValue(target.floors))
          : createEmptyBuildingFloors(
              target.code,
              target.name,
              target.floorCount,
              target.group === 'warehouse' ? target.heightMeters : 3.2,
              bb.width >= 2 && bb.depth >= 2 ? { width: bb.width, depth: bb.depth } : undefined,
              target.group === 'warehouse'
            );

      const nextProject: KuboProject = {
        ...project,
        floors: targetFloors,
        site: {
          ...site,
          zones: updatedZones.map((z) => (z.id === zoneId ? { ...z, floors: targetFloors } : z)),
        },
        updatedAt: new Date().toISOString(),
      };

      set({
        project: nextProject,
        workspaceScope: 'building',
        activeZoneId: zoneId,
        activeFloorIndex: 0,
        selection: null,
        activeTool: 'select',
        siteInfraPanelOpen: false,
        siteUnderlayModalOpen: false,
        siteUnderlayCalibrating: false,
        rightTab: 'boq',
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(`Đang mở chi tiết 2D/3D hạng mục ${target.code} — ${target.name}`);
    },

    updateSiteMeta: (patch) => {
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      set({
        project: {
          ...project,
          site: { ...site, ...patch },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    setActiveSiteDeviceType: (type, activateTool = true) =>
      set((s) => ({
        activeSiteDeviceType: type,
        activeTool: activateTool ? 'site_device' : s.activeTool,
        siteInfraPanelOpen: true,
      })),

    setActiveSiteCableType: (type, activateTool = true) =>
      set((s) => ({
        activeSiteCableType: type,
        activeTool: activateTool ? 'site_cable' : s.activeTool,
        siteInfraPanelOpen: true,
      })),

    setActiveSiteZoneGroup: (group) => set({ activeSiteZoneGroup: group }),
    setActiveSiteZoneDrawMode: (mode) => set({ activeSiteZoneDrawMode: mode, activeTool: 'site_zone' }),

    rotateSiteDevicePlacement: () =>
      set((s) => ({
        siteDeviceRotation: (s.siteDeviceRotation + Math.PI / 4) % (Math.PI * 2),
      })),

    setSiteInfraPanelOpen: (open) => set({ siteInfraPanelOpen: open }),
    setSiteUnderlayModalOpen: (open) => set({ siteUnderlayModalOpen: open }),
    setSiteUnderlayCalibrating: (active) =>
      set((s) => ({
        siteUnderlayCalibrating: active,
        activeTool: active ? 'select' : s.activeTool,
      })),
    toggleSiteShowFov: () => set((s) => ({ siteShowFov: !s.siteShowFov })),
    toggleSiteShowLegend: () => set((s) => ({ siteShowLegend: !s.siteShowLegend })),

    setSiteUnderlay: (underlay) => {
      const hist = pushHistory();
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      let storedUnderlay = underlay;
      if (underlay?.dataUrl) {
        void saveMediaDataUrl(underlay.id, underlay.dataUrl);
        // Keep Zustand & Undo history light by storing the base64 in mediaStorage (O(1) memory + IndexedDB)
        storedUnderlay = { ...underlay, dataUrl: undefined };
      }
      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, enabled: true, underlay: storedUnderlay },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        siteUnderlayCalibrating: false,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      if (underlay) {
        triggerToast(`Đã nạp bản vẽ Tổng mặt bằng "${underlay.name}"`);
      }
    },

    updateSiteUnderlay: (patch, options) => {
      const { project } = get();
      const site = project.site;
      if (!site?.underlay) return;
      const hist = options?.skipHistory ? {} : pushHistory('site-underlay');
      let nextPatch = patch;
      if (patch.dataUrl) {
        void saveMediaDataUrl(site.underlay.id, patch.dataUrl);
        nextPatch = { ...patch, dataUrl: undefined };
      }
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            underlay: { ...site.underlay, ...nextPatch },
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    calibrateSiteUnderlayScale: (measuredDistMeters, realDistMeters) => {
      const { project } = get();
      const ul = project.site?.underlay;
      if (!ul || measuredDistMeters < 0.05 || realDistMeters < 0.5) return;
      const ratio = realDistMeters / measuredDistMeters;
      const nextW = roundToMm(Math.max(5, Math.min(3000, ul.widthMeters * ratio)));
      const nextH = roundToMm(nextW / Math.max(0.1, ul.aspectRatio));
      const hist = pushHistory();
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...project.site!,
            underlay: { ...ul, widthMeters: nextW, heightMeters: nextH },
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        siteUnderlayCalibrating: false,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(
        `Đã hiệu chuẩn tỷ lệ Tổng mặt bằng: ${nextW.toFixed(1)}m × ${nextH.toFixed(1)}m`
      );
    },

    removeSiteUnderlay: () => {
      const { project } = get();
      const site = project.site;
      if (!site?.underlay) return;
      const hist = pushHistory();
      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, underlay: null },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        siteUnderlayCalibrating: false,
      });
      triggerToast('Đã gỡ ảnh nền Tổng mặt bằng');
    },

    setSiteDxfBackground: (segments, fileName) => {
      const hist = pushHistory();
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            enabled: true,
            dxfLines: segments,
            dxfFileName: fileName,
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        cameraFitNonce: get().cameraFitNonce + 1,
      });
      triggerToast(`Đã nạp nền AutoCAD DXF "${fileName}" (${segments.length} nét vector)`);
    },

    clearSiteDxfBackground: () => {
      const { project } = get();
      if (!project.site) return;
      const hist = pushHistory();
      set({
        ...hist,
        project: {
          ...project,
          site: { ...project.site, dxfLines: [], dxfFileName: undefined },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
      triggerToast('Đã gỡ lớp nền AutoCAD DXF');
    },

    applyReconstructedSitePlan: (payload) => {
      const {
        zones,
        routes = [],
        devices = [],
        dxfLines,
        dxfFileName,
        mode = 'replace',
        underlayMode = 'keep_dim',
      } = payload;
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const hist = pushHistory();

      const nextZones =
        mode === 'merge'
          ? (() => {
              const merged = [...site.zones];
              const byCode = new Map<string, number>();
              merged.forEach((z, idx) => {
                const key = z.code.trim().toUpperCase();
                if (key) byCode.set(key, idx);
              });
              for (const incoming of zones) {
                const key = incoming.code.trim().toUpperCase();
                const existingIdx = key ? byCode.get(key) : undefined;
                if (existingIdx !== undefined) {
                  const prev = merged[existingIdx];
                  const preserveFloors = prev.floors && prev.floors.length > 0;
                  merged[existingIdx] = {
                    ...incoming,
                    id: prev.id,
                    floors: preserveFloors ? prev.floors : incoming.floors,
                    floorCount: preserveFloors ? Math.max(prev.floorCount, prev.floors.length) : incoming.floorCount,
                  };
                } else {
                  if (key) byCode.set(key, merged.length);
                  merged.push(incoming);
                }
              }
              return merged;
            })()
          : zones;
      const nextRoutes = mode === 'merge' ? [...site.routes, ...routes] : routes;
      const nextDevices = mode === 'merge' ? [...site.devices, ...devices] : devices;
      const nextDxfLines =
        dxfLines !== undefined
          ? mode === 'merge'
            ? [...(site.dxfLines ?? []), ...dxfLines]
            : dxfLines
          : site.dxfLines;

      let nextUnderlay = site.underlay ?? null;
      if (nextUnderlay) {
        if (underlayMode === 'hide') {
          nextUnderlay = { ...nextUnderlay, visible: false, showIn3D: false };
        } else if (underlayMode === 'keep_dim') {
          nextUnderlay = { ...nextUnderlay, visible: true, opacity: 0.25, showIn3D: false };
        }
      }

      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            enabled: true,
            zones: nextZones,
            routes: nextRoutes,
            devices: nextDevices,
            dxfLines: nextDxfLines,
            dxfFileName: dxfFileName ?? site.dxfFileName,
            underlay: nextUnderlay,
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: nextZones[0] ? { type: 'site_zone', id: nextZones[0].id } : null,
        activeTool: 'select',
        siteUnderlayModalOpen: false,
        cameraFitNonce: get().cameraFitNonce + 1,
      });

      const parts: string[] = [];
      if (zones.length > 0) parts.push(`${zones.length} nhà/kho 3D`);
      if (routes.length > 0) parts.push(`${routes.length} tuyến cáp`);
      if (devices.length > 0) parts.push(`${devices.length} thiết bị`);
      if (dxfLines && dxfLines.length > 0) parts.push(`${dxfLines.length} nét phác vector`);
      triggerToast(
        parts.length > 0
          ? `${mode === 'merge' ? 'Đã gộp / cập nhật' : 'Đã phác dựng'} Tổng mặt bằng: ${parts.join(', ')}`
          : 'Đã cập nhật Tổng mặt bằng'
      );
    },

    addSiteZoneRect: (a, b, opts) => {
      const w = Math.abs(b.x - a.x);
      const d = Math.abs(b.y - a.y);
      if (w < 1.5 || d < 1.5) return null;
      const minX = roundToMm(Math.min(a.x, b.x));
      const maxX = roundToMm(Math.max(a.x, b.x));
      const minY = roundToMm(Math.min(a.y, b.y));
      const maxY = roundToMm(Math.max(a.y, b.y));
      return get().addSiteZonePolygon(
        [
          { x: minX, y: minY },
          { x: maxX, y: minY },
          { x: maxX, y: maxY },
          { x: minX, y: maxY },
        ],
        opts
      );
    },

    addSiteZonePolygon: (polygon, opts) => {
      if (polygon.length < 3) return null;
      const area = polygonArea(polygon);
      if (area < 2) return null;
      const hist = pushHistory();
      const { project, activeSiteZoneGroup } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const group = opts?.group ?? activeSiteZoneGroup;
      const groupMeta =
        SITE_BUILDING_GROUPS.find((g) => g.id === group) ?? SITE_BUILDING_GROUPS[0];
      const nextNum = site.zones.length + 1;
      const defaultPrefix = group === 'warehouse' ? 'K' : group === 'residential' ? 'S' : 'HM';
      const code = opts?.code?.trim() || `${defaultPrefix}${nextNum}`;
      const name =
        opts?.name?.trim() ||
        (group === 'warehouse'
          ? `Nhà kho ${code}`
          : group === 'residential'
            ? `Nhà điều hành ${code}`
            : `Hạng mục ${code}`);
      const bb = polygonBoundingSize(polygon);
      const { phase } = resolvePhaseForNewElement();

      const newZone: SiteZoneBuilding = {
        id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        code,
        name,
        group,
        floorCount: 1,
        plannedAreaM2: Math.round(area * 10) / 10,
        heightMeters: groupMeta.defaultHeight,
        polygon: polygon.map((p) => ({ x: roundToMm(p.x), y: roundToMm(p.y) })),
        color: groupMeta.defaultColor,
        phase,
        note: '',
        floors: createEmptyBuildingFloors(
          code,
          name,
          1,
          groupMeta.defaultHeight >= 2.2 ? groupMeta.defaultHeight : 3.2,
          { width: bb.width, depth: bb.depth },
          group === 'warehouse'
        ),
      };

      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, enabled: true, zones: [...site.zones, newZone] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: { type: 'site_zone', id: newZone.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã tạo hạng mục ${newZone.code} (${newZone.plannedAreaM2} m²)`);
      return newZone;
    },

    addSiteZoneByDimensions: (opts) => {
      const w = Math.max(2, Math.min(400, opts.width || 24));
      const d = Math.max(2, Math.min(400, opts.depth || 14));
      const { project, activeSiteZoneGroup } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const existingCount = site.zones.length;
      const col = existingCount % 3;
      const row = Math.floor(existingCount / 3);
      const cx = typeof opts.x === 'number' ? opts.x : (col - 1) * (w + 8);
      const cy = typeof opts.y === 'number' ? opts.y : row * (d + 8) - 10;

      const hw = w * 0.5;
      const hd = d * 0.5;
      const poly: Point2D[] = [
        { x: roundToMm(cx - hw), y: roundToMm(cy - hd) },
        { x: roundToMm(cx + hw), y: roundToMm(cy - hd) },
        { x: roundToMm(cx + hw), y: roundToMm(cy + hd) },
        { x: roundToMm(cx - hw), y: roundToMm(cy + hd) },
      ];
      const group = opts.group ?? activeSiteZoneGroup;
      const created = get().addSiteZonePolygon(poly, {
        code: opts.code,
        name: opts.name,
        group,
      });
      if (!created) return null;
      const fl = Math.max(1, Math.min(20, Math.round(opts.floorCount ?? 1)));
      const h = typeof opts.height === 'number' && opts.height >= 1.5 ? opts.height : created.heightMeters;
      if (fl !== created.floorCount || h !== created.heightMeters) {
        const fp = polygonArea(created.polygon);
        get().updateSiteZone(
          created.id,
          {
            floorCount: fl,
            heightMeters: h,
            plannedAreaM2: Math.round(fp * fl * 10) / 10,
          },
          { skipHistory: true }
        );
      }
      return get().project.site?.zones.find((z) => z.id === created.id) ?? created;
    },

    duplicateSiteZone: (id) => {
      const { project } = get();
      const site = project.site;
      if (!site) return null;
      const orig = site.zones.find((z) => z.id === id);
      if (!orig) return null;
      const bb = polygonBoundingSize(orig.polygon);
      const shiftX = Math.max(4, Math.min(18, bb.width + 4));
      const shiftedPoly = orig.polygon.map((p) => ({
        x: roundToMm(p.x + shiftX),
        y: roundToMm(p.y),
      }));
      const prefix = orig.code.replace(/\d+$/, '') || (orig.group === 'warehouse' ? 'K' : 'HM');
      const usedCodes = new Set(site.zones.map((z) => z.code.toUpperCase()));
      let n = site.zones.length + 1;
      while (usedCodes.has(`${prefix}${n}`.toUpperCase())) n++;
      const newCode = `${prefix}${n}`;
      const newName = orig.name.includes(orig.code)
        ? orig.name.replace(orig.code, newCode)
        : `${orig.name} (${newCode})`;

      const hist = pushHistory();
      const copyZone: SiteZoneBuilding = {
        ...orig,
        id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        code: newCode,
        name: newName,
        polygon: shiftedPoly,
        floors: createEmptyBuildingFloors(
          newCode,
          newName,
          orig.floorCount,
          orig.heightMeters >= 2.2 ? orig.heightMeters : 3.2,
          { width: bb.width, depth: bb.depth },
          orig.group === 'warehouse'
        ),
      };
      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, zones: [...site.zones, copyZone] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: { type: 'site_zone', id: copyZone.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã nhân bản ${orig.code} → ${newCode}`);
      return copyZone;
    },

    rotateSiteZone: (id, deltaRad = Math.PI / 12) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const zone = site.zones.find((z) => z.id === id);
      if (!zone || zone.polygon.length < 3) return;
      const ctr = polygonCentroid(zone.polygon);
      const cos = Math.cos(deltaRad);
      const sin = Math.sin(deltaRad);
      const rotated = zone.polygon.map((p) => {
        const dx = p.x - ctr.x;
        const dy = p.y - ctr.y;
        return {
          x: roundToMm(ctr.x + dx * cos - dy * sin),
          y: roundToMm(ctr.y + dx * sin + dy * cos),
        };
      });
      get().updateSiteZone(id, { polygon: rotated });
    },

    resizeSiteZone: (id, width, depth) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const zone = site.zones.find((z) => z.id === id);
      if (!zone || zone.polygon.length < 3) return;
      const w = Math.max(2, Math.min(400, width));
      const d = Math.max(2, Math.min(400, depth));
      const ctr = polygonCentroid(zone.polygon);
      const angle = Math.atan2(
        zone.polygon[1].y - zone.polygon[0].y,
        zone.polygon[1].x - zone.polygon[0].x
      );
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const hw = w * 0.5;
      const hd = d * 0.5;
      const localCorners: Point2D[] = [
        { x: -hw, y: -hd },
        { x: hw, y: -hd },
        { x: hw, y: hd },
        { x: -hw, y: hd },
      ];
      const nextPoly = localCorners.map((p) => ({
        x: roundToMm(ctr.x + p.x * cos - p.y * sin),
        y: roundToMm(ctr.y + p.x * sin + p.y * cos),
      }));
      const area = Math.round(polygonArea(nextPoly) * zone.floorCount * 10) / 10;
      get().updateSiteZone(id, { polygon: nextPoly, plannedAreaM2: area });
    },

    addSitePath: (type, points, opts) => {
      if (points.length < 2) return null;
      const cleaned = points.map((p) => ({ x: roundToMm(p.x), y: roundToMm(p.y) }));
      const hist = pushHistory();
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const existingPaths = site.paths ?? [];
      const sameCount = existingPaths.filter((p) => p.type === type).length + 1;
      const { phase } = resolvePhaseForNewElement();
      const isRoad = type === 'road';
      const newPath: SitePathElement = {
        id: `site-path-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        name:
          opts?.name?.trim() ||
          (isRoad ? `Đường nội bộ ${sameCount}` : `Tường rào / Ranh giới ${sameCount}`),
        points: cleaned,
        width: opts?.width ?? (isRoad ? 6.0 : 0.35),
        height: opts?.height ?? (isRoad ? 0.06 : 2.5),
        closed: opts?.closed ?? (!isRoad && cleaned.length >= 3),
        color: isRoad ? '#475569' : '#94A3B8',
        phase,
      };
      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, enabled: true, paths: [...existingPaths, newPath] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: { type: 'site_path', id: newPath.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã tạo ${newPath.name}`);
      return newPath;
    },

    updateSitePath: (id, patch, options) => {
      const { project } = get();
      const site = project.site;
      if (!site?.paths) return;
      const hist = options?.skipHistory ? {} : pushHistory(`site-path-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            paths: site.paths.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteSitePath: (id) => {
      const { project } = get();
      const site = project.site;
      if (!site?.paths) return;
      const hist = pushHistory();
      set((s) => ({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            paths: site.paths!.filter((p) => p.id !== id),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: s.selection?.type === 'site_path' && s.selection.id === id ? null : s.selection,
      }));
    },

    createBlankManualSite: (opts) => {
      const w = Math.max(40, Math.min(1000, opts?.width ?? 120));
      const d = Math.max(30, Math.min(1000, opts?.depth ?? 80));
      const hw = w * 0.5;
      const hd = d * 0.5;
      const hist = pushHistory();
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const ts = Date.now();
      const fence: SitePathElement = {
        id: `site-path-fence-${ts}`,
        type: 'fence',
        name: `Ranh giới khu (${w}m × ${d}m)`,
        points: [
          { x: -hw, y: -hd },
          { x: hw, y: -hd },
          { x: hw, y: hd },
          { x: -hw, y: hd },
        ],
        width: 0.35,
        height: 2.5,
        closed: true,
        color: '#94A3B8',
        phase: 'existing',
      };
      const mainRoad: SitePathElement = {
        id: `site-path-road-${ts}`,
        type: 'road',
        name: 'Đường trục chính nội bộ',
        points: [
          { x: 0, y: hd },
          { x: 0, y: -hd + 10 },
        ],
        width: 7.0,
        height: 0.06,
        closed: false,
        color: '#475569',
        phase: 'existing',
      };
      set((s) => ({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            enabled: true,
            paths: [...(site.paths ?? []), fence, mainRoad],
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        activeTool: 'site_zone',
        cameraFitNonce: s.cameraFitNonce + 1,
      }));
      triggerToast(`Đã dựng sẵn ranh giới ${w}m × ${d}m & đường trục — kéo vẽ hoặc thêm nhà/kho ngay!`);
    },

    updateSiteZone: (id, patch, options) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = options?.skipHistory ? {} : pushHistory(`site-zone-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            zones: site.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    moveSiteZone: (id, dx, dy, options) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = options?.skipHistory ? {} : pushHistory(`site-zone-move-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            zones: site.zones.map((z) =>
              z.id === id
                ? {
                    ...z,
                    polygon: z.polygon.map((p) => ({
                      x: roundToMm(p.x + dx),
                      y: roundToMm(p.y + dy),
                    })),
                  }
                : z
            ),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteSiteZone: (id) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = pushHistory();
      set((s) => ({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            zones: site.zones.filter((z) => z.id !== id),
            devices: site.devices.map((d) => (d.zoneId === id ? { ...d, zoneId: undefined } : d)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: s.selection?.type === 'site_zone' && s.selection.id === id ? null : s.selection,
      }));
      triggerToast('Đã xóa hạng mục công trình khỏi tổng mặt bằng');
    },

    addSiteDevice: (type, position, rotation) => {
      const hist = pushHistory();
      const { project, siteDeviceRotation } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const spec = getInfraDeviceSpec(type);
      const sameCount = site.devices.filter((d) => d.type === type).length + 1;
      const code = `${spec.codePrefix}-${String(sameCount).padStart(2, '0')}`;
      const pos = { x: roundToMm(position.x), y: roundToMm(position.y) };
      const zoneId = findContainingZoneId(pos, site.zones);
      const { phase } = resolvePhaseForNewElement();

      const dev: InfraDeviceElement = {
        id: `dev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        code,
        name: spec.name,
        position: pos,
        elevationOffset: spec.defaultElevation,
        rotation: rotation ?? siteDeviceRotation,
        fovDeg: spec.hasFov ? spec.defaultFovDeg : undefined,
        fovRange: spec.hasFov ? spec.defaultFovRange : undefined,
        zoneId,
        unitPrice: spec.defaultPriceVnd,
        phase,
      };

      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, enabled: true, devices: [...site.devices, dev] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: { type: 'site_device', id: dev.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã đặt ${spec.shortName} (${code})`);
      return dev;
    },

    updateSiteDevice: (id, patch, options) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = options?.skipHistory ? {} : pushHistory(`site-dev-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            devices: site.devices.map((d) => {
              if (d.id !== id) return d;
              const nextPos = patch.position ?? d.position;
              const autoZone =
                patch.position && patch.zoneId === undefined
                  ? findContainingZoneId(nextPos, site.zones)
                  : patch.zoneId ?? d.zoneId;
              return { ...d, ...patch, zoneId: autoZone };
            }),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    rotateSiteDevice: (id, deltaRad = Math.PI / 4) => {
      const dev = get().project.site?.devices.find((d) => d.id === id);
      if (!dev) return;
      get().updateSiteDevice(id, {
        rotation: (dev.rotation + deltaRad + Math.PI * 2) % (Math.PI * 2),
      });
    },

    deleteSiteDevice: (id) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = pushHistory();
      set((s) => ({
        ...hist,
        project: {
          ...project,
          site: { ...site, devices: site.devices.filter((d) => d.id !== id) },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: s.selection?.type === 'site_device' && s.selection.id === id ? null : s.selection,
      }));
      triggerToast('Đã xóa thiết bị hạ tầng');
    },

    addSiteCableRoute: (type, points) => {
      if (points.length < 2) return null;
      const cleaned = points.map((p) => ({ x: roundToMm(p.x), y: roundToMm(p.y) }));
      let len = 0;
      for (let i = 1; i < cleaned.length; i++) len += distance2D(cleaned[i - 1], cleaned[i]);
      if (len < 0.3) return null;

      const hist = pushHistory();
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const spec = getCableRouteSpec(type);
      const sameCount = site.routes.filter((r) => r.type === type).length + 1;
      const code = `${spec.codePrefix}-${String(sameCount).padStart(2, '0')}`;
      const { phase } = resolvePhaseForNewElement();

      const route: CableRouteElement = {
        id: `route-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        code,
        name: `${spec.shortName} ${code}`,
        points: cleaned,
        cableCount: 1,
        slackPercent: spec.defaultSlackPercent,
        unitPricePerMeter: spec.defaultPricePerMeter,
        phase,
      };

      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, enabled: true, routes: [...site.routes, route] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: { type: 'site_cable', id: route.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã vẽ tuyến ${spec.shortName} (${len.toFixed(1)} m)`);
      return route;
    },

    updateSiteCableRoute: (id, patch, options) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = options?.skipHistory ? {} : pushHistory(`site-cable-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            routes: site.routes.map((r) => (r.id === id ? { ...r, ...patch } : r)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    moveSiteCableVertex: (id, vertexIndex, pos, options) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = options?.skipHistory ? {} : pushHistory(`site-cable-v-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            routes: site.routes.map((r) => {
              if (r.id !== id || vertexIndex < 0 || vertexIndex >= r.points.length) return r;
              const pts = r.points.map((p, idx) =>
                idx === vertexIndex ? { x: roundToMm(pos.x), y: roundToMm(pos.y) } : p
              );
              return { ...r, points: pts };
            }),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteSiteCableRoute: (id) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = pushHistory();
      set((s) => ({
        ...hist,
        project: {
          ...project,
          site: { ...site, routes: site.routes.filter((r) => r.id !== id) },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: s.selection?.type === 'site_cable' && s.selection.id === id ? null : s.selection,
      }));
      triggerToast('Đã xóa tuyến cáp hạ tầng');
    },

    addSitePin: (position, category = 'note') => {
      const hist = pushHistory();
      const { project } = get();
      const site = project.site ?? createEmptySiteMasterplan(project.name);
      const pin: SitePin = {
        id: `spin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        position: {
          x: roundToMm(position.x),
          y: roundToMm(position.y),
          z: roundToMm(position.z),
        },
        category,
        severity: 'info',
        title: `Ghim khu vực #${site.pins.length + 1}`,
        description: '',
        photos: [],
        createdAt: new Date().toISOString(),
      };
      set({
        ...hist,
        project: {
          ...project,
          site: { ...site, enabled: true, pins: [...site.pins, pin] },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: { type: 'pin', id: pin.id },
        rightTab: 'inspector',
      });
      triggerToast(`Đã đặt ${pin.title}`);
      return pin;
    },

    updateSitePin: (id, patch) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = pushHistory(`site-pin-${id}`);
      set({
        ...hist,
        project: {
          ...project,
          site: {
            ...site,
            pins: site.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
      });
    },

    deleteSitePin: (id) => {
      const { project } = get();
      const site = project.site;
      if (!site) return;
      const hist = pushHistory();
      set((s) => ({
        ...hist,
        project: {
          ...project,
          site: { ...site, pins: site.pins.filter((p) => p.id !== id) },
          updatedAt: new Date().toISOString(),
        },
        isDirty: true,
        selection: s.selection?.type === 'pin' && s.selection.id === id ? null : s.selection,
      }));
      triggerToast('Đã xóa ghim khu vực');
    },

    fitCameraNow: () => set((s) => ({ cameraFitNonce: s.cameraFitNonce + 1 })),

    createBlankProject: (meta) => {
      resetHistoryCoalesce();
      const blank = createEmptyProject();
      if (meta?.name?.trim()) blank.name = meta.name.trim();
      if (meta?.clientName !== undefined) blank.clientName = meta.clientName.trim();
      if (meta?.address !== undefined) blank.address = meta.address.trim();
      if (meta?.ceilingHeight && meta.ceilingHeight >= 1.8) {
        blank.floors[0].defaultCeilingHeight = Math.min(20, meta.ceilingHeight);
      }
      if (meta?.ceilingType) {
        blank.floors[0].ceilingType = meta.ceilingType;
      }
      const initW = meta?.initialWidthM;
      const initD = meta?.initialDepthM;
      if (initW && initD && initW >= 1 && initD >= 1) {
        const wM = roundToMm(Math.min(300, initW));
        const dM = roundToMm(Math.min(300, initD));
        const hM = blank.floors[0].defaultCeilingHeight;
        const thickness = wM >= 15 || dM >= 15 ? 0.22 : 0.15;
        const matId = blank.materials[0]?.id ?? 'mat-paint-white';
        const hx = roundToMm(wM / 2);
        const hy = roundToMm(dM / 2);
        const p1 = { x: -hx, y: -hy };
        const p2 = { x: hx, y: -hy };
        const p3 = { x: hx, y: hy };
        const p4 = { x: -hx, y: hy };
        const baseId = Date.now();
        blank.floors[0].walls = [
          { id: `w-${baseId}-1`, start: p1, end: p2, thickness, height: hM, phase: 'new', materialId: matId, captureSource: 'manual' },
          { id: `w-${baseId}-2`, start: p2, end: p3, thickness, height: hM, phase: 'new', materialId: matId, captureSource: 'manual' },
          { id: `w-${baseId}-3`, start: p3, end: p4, thickness, height: hM, phase: 'new', materialId: matId, captureSource: 'manual' },
          { id: `w-${baseId}-4`, start: p4, end: p1, thickness, height: hM, phase: 'new', materialId: matId, captureSource: 'manual' },
        ];
        blank.floors[0].rooms = detectClosedRooms(blank.floors[0].walls, []);
      }
      set({
        project: blank,
        workspaceScope: 'building',
        activeZoneId: null,
        activeFloorIndex: 0,
        phaseFilter: 'all',
        isDirty: Boolean(initW && initD),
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

    importProjectJson: (rawJson, options) => {
      try {
        const parsed = JSON.parse(rawJson) as KuboProject;
        if (!parsed || parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.floors) || parsed.floors.length === 0) {
          return { ok: false, error: 'File không đúng chuẩn Kubo BIM-lite Schema v1.0.0' };
        }
        resetHistoryCoalesce();
        const normalized = normalizeLoadedProject(sanitizeImportedProject(parsed));
        set({
          project: normalized,
          workspaceScope: normalized.site?.enabled ? 'site' : 'building',
          activeZoneId: null,
          activeFloorIndex: 0,
          phaseFilter: 'all',
          isDirty: Boolean(options?.keepDirty),
          lastSavedAt: normalized.updatedAt ?? new Date().toISOString(),
          localAutoSavedAt: options?.localAutoSavedAt ?? null,
          past: [],
          future: [],
          selection: null,
          activeTool: normalized.site?.enabled
            ? 'select'
            : normalized.floors[0]?.walls.length
              ? 'select'
              : 'wall',
          projectModalMode: null,
          cameraFitNonce: get().cameraFitNonce + 1,
        });
        if (!options?.silent) {
          triggerToast(`Đã mở file dự án "${normalized.name}"`);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Không thể đọc dữ liệu JSON.' };
      }
    },
  };
});

// Auto-persist active workspace, local savedProjects, and Cloud drafts so F5/crashes never lose edits
let workspacePersistTimer: ReturnType<typeof setTimeout> | null = null;
let workspacePersistPending = false;
let cloudDraftAutoSaveHook: ((projectForStorage: KuboProject, savedAt: string) => boolean) | null =
  null;

export function setCloudDraftAutoSaveHook(
  fn: ((projectForStorage: KuboProject, savedAt: string) => boolean) | null
): void {
  cloudDraftAutoSaveHook = fn;
}

function autoSaveDirtyProjectToDevice(state: KuboStoreState): boolean {
  if (!state.isDirty) return false;
  const now = new Date().toISOString();
  const syncedZoneId = state.activeZoneId;
  const syncedCurr: KuboProject =
    syncedZoneId && state.project.site
      ? {
          ...state.project,
          updatedAt: now,
          site: {
            ...state.project.site,
            zones: state.project.site.zones.map((z) =>
              z.id === syncedZoneId
                ? {
                    ...z,
                    floors: cloneProject(state.project).floors,
                    floorCount: state.project.floors.length,
                  }
                : z
            ),
          },
        }
      : { ...state.project, updatedAt: now };

  const projectForStorage = stripProjectForLocalStorage(syncedCurr);

  // If the current workspace is bound to a Cloud project, save a per-project Cloud draft locally
  const handledAsCloudDraft = cloudDraftAutoSaveHook?.(projectForStorage, now) ?? false;
  if (handledAsCloudDraft) {
    useKuboStore.setState({ localAutoSavedAt: now });
    return true;
  }

  // Otherwise, automatically update this project inside the device's savedProjects list
  const totalWalls = syncedCurr.floors.reduce((acc, f) => acc + f.walls.length, 0);
  const totalRooms = syncedCurr.floors.reduce((acc, f) => acc + f.rooms.length, 0);
  const entry: SavedProjectEntry = {
    id: syncedCurr.id,
    name: syncedCurr.name,
    clientName: syncedCurr.clientName,
    address: syncedCurr.address,
    wallCount: totalWalls,
    roomCount: totalRooms,
    totalFloorArea: computeTotalFloorArea(syncedCurr),
    savedAt: now,
    project: projectForStorage,
  };
  const existing = state.savedProjects.filter((p) => p.id !== entry.id);
  const nextList = [entry, ...existing];
  const persisted = persistSavedProjects(nextList);
  if (persisted) {
    useKuboStore.setState({ savedProjects: nextList, localAutoSavedAt: now });
  }
  return persisted;
}

export function flushWorkspaceSessionNow(): boolean {
  if (workspacePersistTimer) {
    clearTimeout(workspacePersistTimer);
    workspacePersistTimer = null;
  }
  workspacePersistPending = false;
  const currentState = useKuboStore.getState();
  if (currentState.isDirty) {
    autoSaveDirtyProjectToDevice(currentState);
  }
  return persistWorkspaceSession(useKuboStore.getState());
}

if (typeof window !== 'undefined') {
  useKuboStore.subscribe((state, prev) => {
    const changed =
      state.project !== prev.project ||
      state.activeFloorIndex !== prev.activeFloorIndex ||
      state.workspaceScope !== prev.workspaceScope ||
      state.activeZoneId !== prev.activeZoneId ||
      state.viewMode !== prev.viewMode ||
      state.rightTab !== prev.rightTab ||
      state.rightPanelOpen !== prev.rightPanelOpen ||
      state.boqScope !== prev.boqScope ||
      state.phaseFilter !== prev.phaseFilter ||
      state.defaultDrawPhase !== prev.defaultDrawPhase ||
      state.activeTool !== prev.activeTool ||
      state.sunlightMode !== prev.sunlightMode ||
      state.ceilingViewMode !== prev.ceilingViewMode ||
      state.showAllFloors3D !== prev.showAllFloors3D ||
      state.showBelowFloorGhost2D !== prev.showBelowFloorGhost2D ||
      state.showTcvn9250Overlay !== prev.showTcvn9250Overlay ||
      state.orthoSnap !== prev.orthoSnap ||
      state.gridSnap !== prev.gridSnap ||
      state.electricalModalOpen !== prev.electricalModalOpen ||
      state.projectModalMode !== prev.projectModalMode ||
      state.underlayPanelOpen !== prev.underlayPanelOpen ||
      state.furniturePanelOpen !== prev.furniturePanelOpen ||
      state.siteInfraPanelOpen !== prev.siteInfraPanelOpen ||
      state.isDirty !== prev.isDirty ||
      state.lastSavedAt !== prev.lastSavedAt;
    if (!changed) return;

    workspacePersistPending = true;
    if (workspacePersistTimer) clearTimeout(workspacePersistTimer);
    workspacePersistTimer = setTimeout(() => {
      workspacePersistTimer = null;
      workspacePersistPending = false;
      const latest = useKuboStore.getState();
      if (latest.isDirty) {
        autoSaveDirtyProjectToDevice(latest);
      }
      persistWorkspaceSession(useKuboStore.getState());
    }, 250);
  });

  const flushIfPending = () => {
    if (workspacePersistPending || useKuboStore.getState().isDirty) {
      flushWorkspaceSessionNow();
    }
  };
  window.addEventListener('beforeunload', flushIfPending);
  window.addEventListener('pagehide', flushIfPending);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushIfPending();
    }
  });
}
