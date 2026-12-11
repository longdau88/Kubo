import React, { useEffect } from 'react';
import { TopBar } from './components/TopBar';
import { ToolPalette } from './components/ToolPalette';
import { Canvas2D } from './components/Canvas2D';
import { Viewport3D } from './components/Viewport3D';
import { InspectorBOQPanel } from './components/InspectorBOQPanel';
import { CameraScanModal } from './components/CameraScanModal';
import { useKuboStore } from './store/useKuboStore';

export const App: React.FC = () => {
  const { viewMode, sunlightMode, undo, redo } = useKuboStore();

  useEffect(() => {
    document.documentElement.classList.toggle('sunlight-mode', sunlightMode);
  }, [sunlightMode]);

  // Keyboard shortcuts for Undo / Redo (Ctrl+Z / Ctrl+Y)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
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
  }, [undo, redo]);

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
    </div>
  );
};

export default App;
