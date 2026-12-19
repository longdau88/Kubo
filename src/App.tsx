import React, { Suspense, lazy, useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { TopBar } from './components/TopBar';
import { DesignBar } from './components/DesignBar';
import { ToolPalette } from './components/ToolPalette';
import { FurnitureLibraryPanel } from './components/FurnitureLibraryPanel';
import { SiteInfraLibraryPanel } from './components/SiteInfraLibraryPanel';
import { Canvas2D } from './components/Canvas2D';
import { Viewport3D } from './components/Viewport3D';
import { SiteCanvas2D } from './components/SiteCanvas2D';
import { SiteViewport3D } from './components/SiteViewport3D';
import { InspectorBOQPanel } from './components/InspectorBOQPanel';
import { SiteInspectorBOQPanel } from './components/SiteInspectorBOQPanel';
import { useKuboStore } from './store/useKuboStore';

const SiteUnderlayModal = lazy(() =>
  import('./components/SiteUnderlayModal').then((m) => ({ default: m.SiteUnderlayModal }))
);

const CameraScanModal = lazy(() =>
  import('./components/CameraScanModal').then((m) => ({ default: m.CameraScanModal }))
);
const ProjectManagerModal = lazy(() =>
  import('./components/ProjectManagerModal').then((m) => ({ default: m.ProjectManagerModal }))
);
const ImportModelModal = lazy(() =>
  import('./components/ImportModelModal').then((m) => ({ default: m.ImportModelModal }))
);
const BlueprintUnderlayPanel = lazy(() =>
  import('./components/BlueprintUnderlayPanel').then((m) => ({ default: m.BlueprintUnderlayPanel }))
);
const FloorplanImportModal = lazy(() =>
  import('./components/FloorplanImportModal').then((m) => ({ default: m.FloorplanImportModal }))
);

export const App: React.FC = () => {
  const {
    workspaceScope,
    viewMode,
    sunlightMode,
    toastMessage,
    scanModalOpen,
    projectModalMode,
    importModelModalOpen,
    floorplanImportModalOpen,
    underlayPanelOpen,
    siteUnderlayModalOpen,
    undo,
    redo,
    saveCurrentProject,
    setActiveTool,
  } = useKuboStore(
    useShallow((s) => ({
      workspaceScope: s.workspaceScope,
      viewMode: s.viewMode,
      sunlightMode: s.sunlightMode,
      toastMessage: s.toastMessage,
      scanModalOpen: s.scanModalOpen,
      projectModalMode: s.projectModalMode,
      importModelModalOpen: s.importModelModalOpen,
      floorplanImportModalOpen: s.floorplanImportModalOpen,
      underlayPanelOpen: s.underlayPanelOpen,
      siteUnderlayModalOpen: s.siteUnderlayModalOpen,
      undo: s.undo,
      redo: s.redo,
      saveCurrentProject: s.saveCurrentProject,
      setActiveTool: s.setActiveTool,
    }))
  );

  useEffect(() => {
    document.documentElement.classList.toggle('sunlight-mode', sunlightMode);
  }, [sunlightMode]);

  // Global CAD keyboard shortcuts: Ctrl+S, Ctrl+Z, Ctrl+Y, and single-key tools (V/H/W/R/D/N/M/P)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentProject();
        return;
      }

      // Let text inputs keep native Undo/Redo and block canvas shortcuts while typing
      if (isEditable) {
        return;
      }

      // Block canvas shortcuts whenever a modal or dialog/lightbox is open
      const modalState = useKuboStore.getState();
      const hasOpenModal =
        modalState.scanModalOpen ||
        Boolean(modalState.projectModalMode) ||
        modalState.importModelModalOpen ||
        modalState.floorplanImportModalOpen ||
        Boolean(document.querySelector('[role="dialog"]'));
      if (hasOpenModal) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          redo();
        } else {
          e.preventDefault();
          undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === 'Escape' && modalState.walkMode3D) {
        modalState.setWalkMode3D(false);
        return;
      }

      if (modalState.walkMode3D) {
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const state = useKuboStore.getState();
        if (state.selection) {
          e.preventDefault();
          if (state.workspaceScope === 'site') {
            if (state.selection.type === 'site_zone') state.deleteSiteZone(state.selection.id);
            else if (state.selection.type === 'site_device') state.deleteSiteDevice(state.selection.id);
            else if (state.selection.type === 'site_cable') state.deleteSiteCableRoute(state.selection.id);
            else if (state.selection.type === 'site_path') state.deleteSitePath(state.selection.id);
            else if (state.selection.type === 'pin') state.deleteSitePin(state.selection.id);
          } else {
            if (state.selection.type === 'wall') state.deleteWall(state.selection.id);
            else if (state.selection.type === 'opening') state.deleteOpening(state.selection.id);
            else if (state.selection.type === 'pin') state.deletePin(state.selection.id);
            else if (state.selection.type === 'furniture') state.deleteFurniture(state.selection.id);
            else if (state.selection.type === 'structure') state.deleteStructure(state.selection.id);
          }
        }
        return;
      }

      if (e.key === ' ') {
        const state = useKuboStore.getState();
        if (state.workspaceScope === 'site') {
          if (state.activeTool === 'site_device') {
            e.preventDefault();
            state.rotateSiteDevicePlacement();
            return;
          }
          if (state.selection?.type === 'site_device') {
            e.preventDefault();
            state.rotateSiteDevice(state.selection.id, Math.PI / 4);
            return;
          }
          if (state.selection?.type === 'site_zone') {
            e.preventDefault();
            state.rotateSiteZone(state.selection.id, Math.PI / 12);
            return;
          }
        }
        if (state.activeTool === 'furniture') {
          e.preventDefault();
          state.rotateFurniturePlacement();
          return;
        }
        if (state.activeTool === 'structure') {
          e.preventDefault();
          state.rotateStructurePlacement();
          return;
        }
        if (state.selection?.type === 'furniture') {
          e.preventDefault();
          state.rotateFurniture(state.selection.id, Math.PI / 2);
          return;
        }
        if (state.selection?.type === 'structure') {
          e.preventDefault();
          state.rotateStructure(state.selection.id, Math.PI / 2);
          return;
        }
      }

      if (e.key.toLowerCase() === 'f') {
        const state = useKuboStore.getState();
        const nextOpen = state.activeTool === 'furniture' ? !state.furniturePanelOpen : true;
        state.setFurniturePanelOpen(nextOpen);
        state.setActiveTool('furniture');
        return;
      }

      const stateNow = useKuboStore.getState();
      if (stateNow.workspaceScope === 'site') {
        const siteKeyMap: Record<string, Parameters<typeof setActiveTool>[0]> = {
          v: 'select',
          h: 'pan',
          b: 'site_zone',
          r: 'site_road',
          f: 'site_fence',
          e: 'site_device',
          l: 'site_cable',
          m: 'measure',
          p: 'pin',
        };
        const siteTool = siteKeyMap[e.key.toLowerCase()];
        if (siteTool) {
          if (siteTool === 'site_device' || siteTool === 'site_cable') {
            stateNow.setSiteInfraPanelOpen(true);
          }
          setActiveTool(siteTool);
        }
        return;
      }

      const keyMap: Record<string, Parameters<typeof setActiveTool>[0]> = {
        v: 'select',
        h: 'pan',
        w: 'wall',
        r: 'room',
        d: 'door',
        n: 'window',
        c: 'ceiling',
        s: 'structure',
        m: 'measure',
        p: 'pin',
      };
      const tool = keyMap[e.key.toLowerCase()];
      if (tool) {
        setActiveTool(tool);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, saveCurrentProject, setActiveTool]);

  return (
    <div
      className={`h-dvh w-screen flex flex-col overflow-hidden bg-surface-canvas text-ink-primary ${
        sunlightMode ? 'sunlight-mode' : ''
      }`}
    >
      <TopBar />
      <DesignBar />

      <div className="flex-1 flex min-h-0 overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <ToolPalette />
        {workspaceScope === 'site' ? <SiteInfraLibraryPanel /> : <FurnitureLibraryPanel />}

        {/* Central Adaptive Workspace (keep 2D & 3D mounted across view switches to preserve camera & WebGL context) */}
        <main className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
          <div
            className={`w-full h-full grid ${
              viewMode === 'split'
                ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-surface-border'
                : 'grid-cols-1'
            }`}
          >
            <div className={`min-w-0 min-h-0 h-full ${viewMode === '3d' ? 'hidden' : ''}`}>
              {workspaceScope === 'site' ? <SiteCanvas2D /> : <Canvas2D />}
            </div>
            <div className={`min-w-0 min-h-0 h-full ${viewMode === '2d' ? 'hidden' : ''}`}>
              {workspaceScope === 'site' ? <SiteViewport3D /> : <Viewport3D />}
            </div>
          </div>
        </main>

        {workspaceScope === 'site' ? <SiteInspectorBOQPanel /> : <InspectorBOQPanel />}
      </div>

      <Suspense fallback={null}>
        {scanModalOpen && <CameraScanModal />}
        {projectModalMode && <ProjectManagerModal />}
        {importModelModalOpen && <ImportModelModal />}
        {floorplanImportModalOpen && <FloorplanImportModal />}
        {underlayPanelOpen && <BlueprintUnderlayPanel />}
        {siteUnderlayModalOpen && <SiteUnderlayModal />}
      </Suspense>

      {/* Toast Feedback (top-center below TopBar so it never overlaps 2D/3D bottom HUDs) */}
      {toastMessage && (
        <div className="fixed top-[104px] sm:top-16 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] px-4 py-2 rounded-full bg-surface-panel/95 border border-emerald-500/40 shadow-kubo-float flex items-center gap-2 text-xs font-semibold text-ink-primary backdrop-blur-md kubo-pop-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default App;
