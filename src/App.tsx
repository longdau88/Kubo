import React, { Suspense, useEffect, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { kuboApi } from './core/api/kuboApiClient';
import { TopBar } from './components/TopBar';
import { DesignBar } from './components/DesignBar';
import { ToolPalette } from './components/ToolPalette';
import { FurnitureLibraryPanel } from './components/FurnitureLibraryPanel';
import { Canvas2D } from './components/Canvas2D';
import { Viewport3D } from './components/Viewport3D';
import { InspectorBOQPanel } from './components/InspectorBOQPanel';
import { KuboErrorBoundary } from './components/KuboErrorBoundary';
import { QuickCommandHub } from './components/QuickCommandHub';
import { QuickStartCard } from './components/QuickStartCard';
import { SystemBroadcastBanner } from './components/SystemBroadcastBanner';
import { lazyWithChunkRecovery } from './core/runtime/chunkRecovery';
import { flushWorkspaceSessionNow, getActiveFloor, useKuboStore } from './store/useKuboStore';
import { useAuthStore } from './store/useAuthStore';

const flushBeforeChunkReload = () => {
  flushWorkspaceSessionNow();
};

// Lazy-load the Site Masterplan suite so initial Building Studio load stays super fast
const SiteInfraLibraryPanel = lazyWithChunkRecovery(
  () => import('./components/SiteInfraLibraryPanel').then((m) => ({ default: m.SiteInfraLibraryPanel })),
  flushBeforeChunkReload
);
const SiteCanvas2D = lazyWithChunkRecovery(
  () => import('./components/SiteCanvas2D').then((m) => ({ default: m.SiteCanvas2D })),
  flushBeforeChunkReload
);
const SiteViewport3D = lazyWithChunkRecovery(
  () => import('./components/SiteViewport3D').then((m) => ({ default: m.SiteViewport3D })),
  flushBeforeChunkReload
);
const SiteInspectorBOQPanel = lazyWithChunkRecovery(
  () => import('./components/SiteInspectorBOQPanel').then((m) => ({ default: m.SiteInspectorBOQPanel })),
  flushBeforeChunkReload
);

const SiteUnderlayModal = lazyWithChunkRecovery(
  () => import('./components/SiteUnderlayModal').then((m) => ({ default: m.SiteUnderlayModal })),
  flushBeforeChunkReload
);

const CameraScanModal = lazyWithChunkRecovery(
  () => import('./components/CameraScanModal').then((m) => ({ default: m.CameraScanModal })),
  flushBeforeChunkReload
);
const ProjectManagerModal = lazyWithChunkRecovery(
  () => import('./components/ProjectManagerModal').then((m) => ({ default: m.ProjectManagerModal })),
  flushBeforeChunkReload
);
const ImportModelModal = lazyWithChunkRecovery(
  () => import('./components/ImportModelModal').then((m) => ({ default: m.ImportModelModal })),
  flushBeforeChunkReload
);
const BlueprintUnderlayPanel = lazyWithChunkRecovery(
  () => import('./components/BlueprintUnderlayPanel').then((m) => ({ default: m.BlueprintUnderlayPanel })),
  flushBeforeChunkReload
);
const FloorplanImportModal = lazyWithChunkRecovery(
  () => import('./components/FloorplanImportModal').then((m) => ({ default: m.FloorplanImportModal })),
  flushBeforeChunkReload
);
const ElectricalPanelModal = lazyWithChunkRecovery(
  () => import('./components/ElectricalPanelModal').then((m) => ({ default: m.ElectricalPanelModal })),
  flushBeforeChunkReload
);
const AuthModal = lazyWithChunkRecovery(
  () => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })),
  flushBeforeChunkReload
);
const AdminConsoleModal = lazyWithChunkRecovery(
  () => import('./components/AdminConsoleModal').then((m) => ({ default: m.AdminConsoleModal })),
  flushBeforeChunkReload
);
const ProjectTrackingModal = lazyWithChunkRecovery(
  () => import('./components/ProjectTrackingModal').then((m) => ({ default: m.ProjectTrackingModal })),
  flushBeforeChunkReload
);
const MaterialTakeoffModal = lazyWithChunkRecovery(
  () => import('./components/MaterialTakeoffModal').then((m) => ({ default: m.MaterialTakeoffModal })),
  flushBeforeChunkReload
);
const EnterpriseSuiteModal = lazyWithChunkRecovery(
  () => import('./components/EnterpriseSuiteModal').then((m) => ({ default: m.EnterpriseSuiteModal })),
  flushBeforeChunkReload
);
const CompanyOperationsModal = lazyWithChunkRecovery(
  () => import('./components/CompanyOperationsModal').then((m) => ({ default: m.CompanyOperationsModal })),
  flushBeforeChunkReload
);
const EngineeringSuiteModal = lazyWithChunkRecovery(
  () => import('./components/EngineeringSuiteModal').then((m) => ({ default: m.EngineeringSuiteModal })),
  flushBeforeChunkReload
);
const CopilotDrawer = lazyWithChunkRecovery(
  () => import('./components/CopilotDrawer').then((m) => ({ default: m.CopilotDrawer })),
  flushBeforeChunkReload
);
const VoiceNoteModal = lazyWithChunkRecovery(
  () => import('./components/VoiceNoteModal').then((m) => ({ default: m.VoiceNoteModal })),
  flushBeforeChunkReload
);
const ClientPortalOverlay = lazyWithChunkRecovery(
  () => import('./components/ClientPortalOverlay').then((m) => ({ default: m.ClientPortalOverlay })),
  flushBeforeChunkReload
);

export const App: React.FC = () => {
  const {
    workspaceScope,
    project,
    activeFloorIndex,
    viewMode,
    sunlightMode,
    toastMessage,
    scanModalOpen,
    projectModalMode,
    importModelModalOpen,
    floorplanImportModalOpen,
    electricalModalOpen,
    materialTakeoffModalOpen,
    enterpriseModalOpen,
    companyOpsModalOpen,
    engineeringModalOpen,
    copilotOpen,
    voiceModalOpen,
    underlayPanelOpen,
    siteUnderlayModalOpen,
    undo,
    redo,
    saveCurrentProject,
    setActiveTool,
    importProjectJson,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      workspaceScope: s.workspaceScope,
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      viewMode: s.viewMode,
      sunlightMode: s.sunlightMode,
      toastMessage: s.toastMessage,
      scanModalOpen: s.scanModalOpen,
      projectModalMode: s.projectModalMode,
      importModelModalOpen: s.importModelModalOpen,
      floorplanImportModalOpen: s.floorplanImportModalOpen,
      electricalModalOpen: s.electricalModalOpen,
      materialTakeoffModalOpen: s.materialTakeoffModalOpen,
      enterpriseModalOpen: s.enterpriseModalOpen,
      companyOpsModalOpen: s.companyOpsModalOpen,
      engineeringModalOpen: s.engineeringModalOpen,
      copilotOpen: s.copilotOpen,
      voiceModalOpen: s.voiceModalOpen,
      underlayPanelOpen: s.underlayPanelOpen,
      siteUnderlayModalOpen: s.siteUnderlayModalOpen,
      undo: s.undo,
      redo: s.redo,
      saveCurrentProject: s.saveCurrentProject,
      setActiveTool: s.setActiveTool,
      importProjectJson: s.importProjectJson,
      showToast: s.showToast,
    }))
  );

  const [portalOpen, setPortalOpen] = useState(false);
  const [commandHubOpen, setCommandHubOpen] = useState(false);
  const [quickStartDismissed, setQuickStartDismissed] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);

  const activeFloor = getActiveFloor(project, activeFloorIndex);
  const showQuickStart =
    !quickStartDismissed &&
    workspaceScope === 'building' &&
    activeFloor.walls.length === 0 &&
    (activeFloor.furniture?.length ?? 0) === 0 &&
    !activeFloor.underlay;

  useEffect(() => {
    const onOpenPortal = () => setPortalOpen((prev) => !prev);
    const onOpenCommandHub = () => setCommandHubOpen(true);
    window.addEventListener('kubo:open-client-portal', onOpenPortal);
    window.addEventListener('kubo:open-command-hub', onOpenCommandHub);
    return () => {
      window.removeEventListener('kubo:open-client-portal', onOpenPortal);
      window.removeEventListener('kubo:open-command-hub', onOpenCommandHub);
    };
  }, []);

  // Auto-open Public Share Link (?share=<token>) into Client Portal Presentation Mode
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('share');
    if (!token) return;
    setShareToken(token);
    setPortalOpen(true);
    void kuboApi
      .resolvePublicShare(token)
      .then((res) => {
        const proj = res.data?.project as { payload?: Record<string, unknown> } | undefined;
        if (proj?.payload) {
          importProjectJson(JSON.stringify(proj.payload), { keepDirty: false, silent: true });
          showToast('Đã mở dự án ở chế độ Cổng Chủ đầu tư (Share Link).');
        }
      })
      .catch(() => {
        showToast('Không thể tải dự án từ Share Link (có thể đã hết hạn hoặc cần mã PIN).');
      });
  }, [importProjectJson, showToast]);

  const { authModalOpen, adminModalOpen, trackingTarget, hydrateSession } = useAuthStore(
    useShallow((s) => ({
      authModalOpen: s.authModalOpen,
      adminModalOpen: s.adminModalOpen,
      trackingTarget: s.trackingTarget,
      hydrateSession: s.hydrateSession,
    }))
  );

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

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

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandHubOpen((v) => !v);
        return;
      }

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
        modalState.electricalModalOpen ||
        modalState.materialTakeoffModalOpen ||
        modalState.enterpriseModalOpen ||
        modalState.companyOpsModalOpen ||
        modalState.engineeringModalOpen ||
        modalState.voiceModalOpen ||
        useAuthStore.getState().authModalOpen ||
        useAuthStore.getState().adminModalOpen ||
        Boolean(useAuthStore.getState().trackingTarget) ||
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

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        const state = useKuboStore.getState();
        if (state.selection) {
          e.preventDefault();
          if (state.workspaceScope === 'site' && state.selection.type === 'site_zone') {
            state.duplicateSiteZone(state.selection.id);
          } else if (state.workspaceScope === 'building') {
            if (state.selection.type === 'furniture') state.duplicateFurniture(state.selection.id);
            else if (state.selection.type === 'structure') state.duplicateStructure(state.selection.id);
          }
        }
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
            else if (state.selection.type === 'cable_tray') state.deleteCableTray(state.selection.id);
            else if (state.selection.type === 'raised_floor') state.deleteRaisedFloor(state.selection.id);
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

      if (e.key.toLowerCase() === 'f') {
        const nextOpen = stateNow.activeTool === 'furniture' ? !stateNow.furniturePanelOpen : true;
        stateNow.setFurniturePanelOpen(nextOpen);
        stateNow.setActiveTool('furniture');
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
        g: 'raised_floor',
        s: 'structure',
        t: 'cable_tray',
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

  const workspaceFallback = (
    <div className="w-full h-full flex items-center justify-center bg-surface-canvas text-ink-muted text-xs gap-2">
      <Loader2 className="w-4 h-4 animate-spin text-brand-500" />
      <span>Đang tải không gian Tổng mặt bằng...</span>
    </div>
  );

  return (
    <KuboErrorBoundary>
      <div
        className={`h-dvh w-screen flex flex-col overflow-hidden bg-surface-canvas text-ink-primary ${
          sunlightMode ? 'sunlight-mode' : ''
        }`}
      >
        <TopBar />
        <SystemBroadcastBanner />
        <DesignBar />

        <div className="flex-1 flex min-h-0 overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          <ToolPalette />
          {workspaceScope === 'site' ? (
            <Suspense fallback={null}>
              <SiteInfraLibraryPanel />
            </Suspense>
          ) : (
            <FurnitureLibraryPanel />
          )}

          {/* Central Adaptive Workspace (keep 2D & 3D mounted across view switches to preserve camera & WebGL context) */}
          <main className="relative flex-1 flex min-w-0 min-h-0 overflow-hidden">
            {showQuickStart && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4">
                <QuickStartCard onDismiss={() => setQuickStartDismissed(true)} />
              </div>
            )}
            <div
              className={`w-full h-full grid ${
                viewMode === 'split'
                  ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-surface-border'
                  : 'grid-cols-1'
              }`}
            >
              <div className={`min-w-0 min-h-0 h-full ${viewMode === '3d' ? 'hidden' : ''}`}>
                <KuboErrorBoundary scopeLabel="Bản vẽ 2D">
                  {workspaceScope === 'site' ? (
                    <Suspense fallback={workspaceFallback}>
                      <SiteCanvas2D />
                    </Suspense>
                  ) : (
                    <Canvas2D />
                  )}
                </KuboErrorBoundary>
              </div>
              <div className={`min-w-0 min-h-0 h-full ${viewMode === '2d' ? 'hidden' : ''}`}>
                <KuboErrorBoundary scopeLabel="Mô hình 3D WebGL">
                  {workspaceScope === 'site' ? (
                    <Suspense fallback={workspaceFallback}>
                      <SiteViewport3D />
                    </Suspense>
                  ) : (
                    <Viewport3D />
                  )}
                </KuboErrorBoundary>
              </div>
            </div>
          </main>

          {workspaceScope === 'site' ? (
            <Suspense fallback={null}>
              <SiteInspectorBOQPanel />
            </Suspense>
          ) : (
            <InspectorBOQPanel />
          )}
        </div>

        <Suspense fallback={null}>
          {scanModalOpen && <CameraScanModal />}
          {projectModalMode && <ProjectManagerModal />}
          {importModelModalOpen && <ImportModelModal />}
          {floorplanImportModalOpen && <FloorplanImportModal />}
          {electricalModalOpen && <ElectricalPanelModal />}
          {materialTakeoffModalOpen && <MaterialTakeoffModal />}
          {enterpriseModalOpen && <EnterpriseSuiteModal />}
          {companyOpsModalOpen && <CompanyOperationsModal />}
          {engineeringModalOpen && <EngineeringSuiteModal />}
          {copilotOpen && <CopilotDrawer />}
          {voiceModalOpen && <VoiceNoteModal />}
          {portalOpen && (
            <ClientPortalOverlay
              open={portalOpen}
              onClose={() => setPortalOpen(false)}
              shareToken={shareToken}
            />
          )}
          {authModalOpen && <AuthModal />}
          {adminModalOpen && <AdminConsoleModal />}
          {trackingTarget && <ProjectTrackingModal />}
          {underlayPanelOpen && <BlueprintUnderlayPanel />}
          {siteUnderlayModalOpen && <SiteUnderlayModal />}
        </Suspense>

        <QuickCommandHub
          open={commandHubOpen}
          onClose={() => setCommandHubOpen(false)}
          onOpenPortal={() => setPortalOpen(true)}
        />

        {/* Toast Feedback (top-center below TopBar so it never overlaps 2D/3D bottom HUDs) */}
        {toastMessage && (
          <div className="fixed top-[104px] sm:top-16 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] px-4 py-2 rounded-full bg-surface-panel/95 border border-emerald-500/40 shadow-kubo-float flex items-center gap-2 text-xs font-semibold text-ink-primary backdrop-blur-md kubo-pop-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="truncate">{toastMessage}</span>
          </div>
        )}
      </div>
    </KuboErrorBoundary>
  );
};

export default App;
