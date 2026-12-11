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
  const { viewMode, sunlightMode, toastMessage, undo, redo, saveCurrentProject } = useKuboStore();

  useEffect(() => {
    document.documentElement.classList.toggle('sunlight-mode', sunlightMode);
  }, [sunlightMode]);

  // Global keyboard shortcuts: Ctrl+S (Save), Ctrl+Z (Undo), Ctrl+Y (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentProject();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          redo();
        } else {
          e.preventDefault();
          undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, saveCurrentProject]);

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

      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-surface-panel/95 border border-emerald-500/40 shadow-2xl flex items-center gap-2 text-xs font-semibold text-ink-primary backdrop-blur-md">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default App;
