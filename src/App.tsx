import React, { useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { ToolPalette } from './components/ToolPalette';
import { Canvas2D } from './components/Canvas2D';
import { Viewport3D } from './components/Viewport3D';
import { InspectorBOQPanel } from './components/InspectorBOQPanel';
import { CameraScanModal } from './components/CameraScanModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { useKuboStore } from './store/useKuboStore';

export const App: React.FC = () => {
  const { viewMode, sunlightMode, toastMessage, undo, redo, saveCurrentProject, setActiveTool } =
    useKuboStore();

  useEffect(() => {
    document.documentElement.classList.toggle('sunlight-mode', sunlightMode);
  }, [sunlightMode]);

  // Global CAD keyboard shortcuts: Ctrl+S, Ctrl+Z, Ctrl+Y, and single-key tools (V/H/W/R/D/N/M/P)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentProject();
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

      // Ignore single-key shortcuts while typing in inputs/textareas/selects
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const keyMap: Record<string, Parameters<typeof setActiveTool>[0]> = {
        v: 'select',
        h: 'pan',
        w: 'wall',
        r: 'room',
        d: 'door',
        n: 'window',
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
      className={`h-screen w-screen flex flex-col overflow-hidden bg-surface-canvas text-ink-primary ${
        sunlightMode ? 'sunlight-mode' : ''
      }`}
    >
      <TopBar />

      <div className="flex-1 flex min-h-0 overflow-hidden pb-16 md:pb-0">
        <ToolPalette />

        {/* Central Adaptive Workspace (2D, Split 2D/3D, or Full 3D) */}
        <main className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
          {viewMode === 'split' ? (
            <div className="w-full h-full grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-surface-border">
              <div className="min-w-0 min-h-0 h-full">
                <Canvas2D />
              </div>
              <div className="min-w-0 min-h-0 h-full">
                <Viewport3D />
              </div>
            </div>
          ) : viewMode === '2d' ? (
            <div className="w-full h-full">
              <Canvas2D />
            </div>
          ) : (
            <div className="w-full h-full">
              <Viewport3D />
            </div>
          )}
        </main>

        <InspectorBOQPanel />
      </div>

      <CameraScanModal />
      <ProjectManagerModal />

      {/* Toast Feedback (top-center below TopBar so it never overlaps 2D/3D bottom HUDs) */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-surface-panel/95 border border-emerald-500/40 shadow-2xl flex items-center gap-2 text-xs font-semibold text-ink-primary backdrop-blur-md whitespace-nowrap">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default App;
