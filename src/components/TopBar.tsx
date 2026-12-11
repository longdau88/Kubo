import React, { useState } from 'react';
import {
  Box,
  CheckCircle2,
  Columns2,
  Download,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  LayoutGrid,
  Moon,
  Redo2,
  Save,
  Sun,
  Undo2,
} from 'lucide-react';
import { KuboLogo } from './KuboLogo';
import { useKuboStore, type ViewMode } from '../store/useKuboStore';
import { calculateFloorBOQ, exportBOQToCSV } from '../core/boq/boqEngine';
import { exportFloorToDXF } from '../core/export/dxfExporter';

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const TopBar: React.FC = () => {
  const {
    project,
    savedProjects,
    isDirty,
    lastSavedAt,
    viewMode,
    setViewMode,
    sunlightMode,
    toggleSunlightMode,
    setDisplayUnit,
    undo,
    redo,
    past,
    future,
    saveCurrentProject,
    setProjectModalMode,
    setMobileSheetOpen,
    setRightTab,
  } = useKuboStore();

  const [exportOpen, setExportOpen] = useState(false);

  const floor = project.floors[0];
  const slug =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-project';

  const handleExportDXF = () => {
    const dxf = exportFloorToDXF(project, floor);
    triggerDownload(dxf, `${slug}.dxf`, 'application/dxf');
    setExportOpen(false);
  };

  const handleExportCSV = () => {
    const boq = calculateFloorBOQ(floor, project.materials);
    const csv = exportBOQToCSV(project, boq);
    triggerDownload(csv, `${slug}-du-toan.csv`, 'text/csv;charset=utf-8');
    setExportOpen(false);
  };

  const handleExportJSON = () => {
    triggerDownload(JSON.stringify(project, null, 2), `${slug}.kubo.json`, 'application/json');
    setExportOpen(false);
  };

  const viewOptions: Array<{ mode: ViewMode; label: string; icon: React.ReactNode; hideMobile?: boolean }> = [
    { mode: '2d', label: '2D', icon: <LayoutGrid className="w-4 h-4" /> },
    { mode: 'split', label: '2D/3D', icon: <Columns2 className="w-4 h-4" />, hideMobile: true },
    { mode: '3d', label: '3D', icon: <Box className="w-4 h-4" /> },
  ];

  return (
    <header className="h-14 shrink-0 border-b border-surface-border bg-surface-panel px-2 sm:px-4 flex items-center justify-between gap-2 z-30 select-none">
      {/* Left: Brand, Project Actions (New / Open / Save) & Status */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <KuboLogo className="w-8 h-8" />
          <span className="font-bold text-base tracking-tight text-ink-primary hidden sm:inline">
            KUBO
          </span>
        </div>

        <div className="h-6 w-px bg-surface-border hidden sm:block" />

        {/* Direct Project Lifecycle Buttons: Mới / Mở / Lưu */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setProjectModalMode('new')}
            title="Tạo dự án mới trống"
            className="h-9 px-2 sm:px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FilePlus2 className="w-4 h-4 text-brand-500" />
            <span className="hidden md:inline">Mới</span>
          </button>

          <button
            type="button"
            onClick={() => setProjectModalMode('open')}
            title="Mở dự án đã lưu hoặc file .kubo.json"
            className="h-9 px-2 sm:px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FolderOpen className="w-4 h-4 text-amber-500" />
            <span className="hidden md:inline">Mở</span>
            {savedProjects.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-brand-500/15 text-brand-500 font-mono text-[10px] font-bold leading-none">
                {savedProjects.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => saveCurrentProject()}
            title="Lưu dự án vào máy (Ctrl+S)"
            className={`relative h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              isDirty
                ? 'border-emerald-500 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                : 'border-surface-border bg-surface-elevated hover:border-emerald-500 text-ink-primary'
            }`}
          >
            <Save className="w-4 h-4" />
            <span className="hidden sm:inline">Lưu</span>
            {isDirty && (
              <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
            )}
          </button>
        </div>

        {/* Current Project Name & Save Status */}
        <div className="min-w-0 hidden xl:flex flex-col pl-1">
          <span className="text-xs font-semibold text-ink-primary truncate max-w-[200px]">
            {project.name}
          </span>
          <span className="text-[10px] text-ink-muted flex items-center gap-1">
            {isDirty ? (
              <span className="text-amber-500 font-medium">Chưa lưu thay đổi</span>
            ) : lastSavedAt ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                <span>Đã lưu</span>
              </>
            ) : (
              <span>Dự án mới trống</span>
            )}
            <span>• {floor.walls.length} tường</span>
          </span>
        </div>
      </div>

      {/* Center: 2D / Split / 3D Switcher */}
      <div className="flex items-center bg-surface-elevated p-1 rounded-xl border border-surface-border shadow-xs">
        {viewOptions.map((opt) => (
          <button
            key={opt.mode}
            type="button"
            onClick={() => setViewMode(opt.mode)}
            className={`${opt.hideMobile ? 'hidden lg:flex' : 'flex'} items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              viewMode === opt.mode
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        ))}
      </div>

      {/* Right: Undo/Redo, Unit, Sunlight, Mobile BOQ, Export Menu */}
      <div className="flex items-center gap-1 sm:gap-1.5">
        {/* Undo / Redo */}
        <div className="hidden sm:flex items-center bg-surface-elevated rounded-lg border border-surface-border p-0.5">
          <button
            type="button"
            onClick={undo}
            disabled={past.length === 0}
            title="Hoàn tác (Ctrl+Z)"
            className="p-2 rounded-md text-ink-secondary hover:text-ink-primary disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={future.length === 0}
            title="Làm lại (Ctrl+Y)"
            className="p-2 rounded-md text-ink-secondary hover:text-ink-primary disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>

        {/* Display Unit Toggle (m / mm) */}
        <button
          type="button"
          onClick={() => setDisplayUnit(project.displayUnit === 'm' ? 'mm' : 'm')}
          title="Đổi đơn vị hiển thị mét (m) / milimet (mm)"
          className="h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary hover:border-brand-500 transition-colors cursor-pointer"
        >
          {project.displayUnit}
        </button>

        {/* Sunlight High-Contrast Mode Toggle */}
        <button
          type="button"
          onClick={toggleSunlightMode}
          title={
            sunlightMode
              ? 'Chuyển sang giao diện Studio tối'
              : 'Bật chế độ Ngoài trời tương phản cao (Sunlight Mode)'
          }
          className={`h-9 px-2.5 rounded-lg border flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
            sunlightMode
              ? 'border-amber-500 bg-amber-500/15 text-amber-600'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary'
          }`}
        >
          {sunlightMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span className="hidden xl:inline">{sunlightMode ? 'Ngoài trời' : 'Studio'}</span>
        </button>

        {/* Mobile BOQ Drawer Trigger */}
        <button
          type="button"
          onClick={() => {
            setRightTab('boq');
            setMobileSheetOpen(true);
          }}
          className="lg:hidden h-9 px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1 shadow-sm cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>BOQ</span>
        </button>

        {/* Export Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Xuất</span>
          </button>

          {exportOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setExportOpen(false)} />
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-surface-border bg-surface-panel shadow-2xl p-2 z-50 space-y-1">
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Xuất hồ sơ chuẩn ngành
                </div>
                <button
                  type="button"
                  onClick={handleExportDXF}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <FileCode2 className="w-4 h-4 text-brand-500" />
                  <div>
                    <div>Xuất bản vẽ AutoCAD (.DXF)</div>
                    <div className="text-[10px] text-ink-muted">Đủ lớp tường, cửa, kích thước, ghim</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                  <div>
                    <div>Xuất bảng Dự toán (.CSV / Excel)</div>
                    <div className="text-[10px] text-ink-muted">Kèm công thức bóc tách khối lượng</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <Download className="w-4 h-4 text-amber-500" />
                  <div>
                    <div>Tải file dự án (.kubo.json)</div>
                    <div className="text-[10px] text-ink-muted">Chia sẻ hoặc sao lưu ngoại tuyến</div>
                  </div>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
