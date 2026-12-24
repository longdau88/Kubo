import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Bot,
  Box,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudUpload,
  Columns2,
  Download,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  LayoutDashboard,
  LayoutGrid,
  LogIn,
  Map as MapIcon,
  MessageSquare,
  Mic,
  Moon,
  Package,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Save,
  Sun,
  TrendingUp,
  Undo2,
  Upload,
  User as UserIcon,
  Wrench,
} from 'lucide-react';
import { KuboLogo } from './KuboLogo';
import { LivePresenceBadge } from './LivePresenceBadge';
import { getActiveFloor, useKuboStore, type ViewMode } from '../store/useKuboStore';
import { useAuthStore } from '../store/useAuthStore';
import { calculateFloorBOQ, calculateFloorsBOQ, exportBOQToCSV } from '../core/boq/boqEngine';
import { exportFloorToDXF } from '../core/export/dxfExporter';
import { exportSiteMasterplanToDXF } from '../core/export/siteDxfExporter';
import { exportProjectToIFC } from '../core/export/ifcExporter';
import { hydrateProjectForExport } from '../core/export/projectExporter';

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const TopBar: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    phaseFilter,
    boqScope,
    savedProjects,
    isDirty,
    lastSavedAt,
    localAutoSavedAt,
    viewMode,
    setViewMode,
    sunlightMode,
    toggleSunlightMode,
    setDisplayUnit,
    updateProjectMeta,
    undo,
    redo,
    past,
    future,
    saveCurrentProject,
    setProjectModalMode,
    setImportModelModalOpen,
    setFloorplanImportModalOpen,
    setSiteUnderlayModalOpen,
    enterSiteMasterplan,
    setMaterialTakeoffModalOpen,
    setEnterpriseModalOpen,
    setEngineeringModalOpen,
    setCopilotOpen,
    setVoiceModalOpen,
    rightPanelOpen,
    toggleRightPanel,
    setMobileSheetOpen,
    setRightTab,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      phaseFilter: s.phaseFilter,
      boqScope: s.boqScope,
      savedProjects: s.savedProjects,
      isDirty: s.isDirty,
      lastSavedAt: s.lastSavedAt,
      localAutoSavedAt: s.localAutoSavedAt,
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      sunlightMode: s.sunlightMode,
      toggleSunlightMode: s.toggleSunlightMode,
      setDisplayUnit: s.setDisplayUnit,
      updateProjectMeta: s.updateProjectMeta,
      undo: s.undo,
      redo: s.redo,
      past: s.past,
      future: s.future,
      saveCurrentProject: s.saveCurrentProject,
      setProjectModalMode: s.setProjectModalMode,
      setImportModelModalOpen: s.setImportModelModalOpen,
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      setSiteUnderlayModalOpen: s.setSiteUnderlayModalOpen,
      enterSiteMasterplan: s.enterSiteMasterplan,
      setMaterialTakeoffModalOpen: s.setMaterialTakeoffModalOpen,
      setEnterpriseModalOpen: s.setEnterpriseModalOpen,
      setEngineeringModalOpen: s.setEngineeringModalOpen,
      setCopilotOpen: s.setCopilotOpen,
      setVoiceModalOpen: s.setVoiceModalOpen,
      rightPanelOpen: s.rightPanelOpen,
      toggleRightPanel: s.toggleRightPanel,
      setMobileSheetOpen: s.setMobileSheetOpen,
      setRightTab: s.setRightTab,
      showToast: s.showToast,
    }))
  );

  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);

  const {
    user,
    activeCloudBinding,
    setAuthModalOpen,
    setAdminModalOpen,
    openTrackingModal,
    saveCurrentProjectToCloud,
  } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      activeCloudBinding: s.activeCloudBinding,
      setAuthModalOpen: s.setAuthModalOpen,
      setAdminModalOpen: s.setAdminModalOpen,
      openTrackingModal: s.openTrackingModal,
      saveCurrentProjectToCloud: s.saveCurrentProjectToCloud,
    }))
  );
  const isAdmin = user?.systemRole === 'org_admin' || user?.systemRole === 'super_admin';
  const canQuickCloudSync =
    Boolean(user) && isDirty && (!activeCloudBinding || activeCloudBinding.myRole !== 'viewer');

  const handleQuickCloudSync = async () => {
    if (cloudSyncing) return;
    setCloudSyncing(true);
    try {
      await saveCurrentProjectToCloud(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể đồng bộ lên Cloud.');
    } finally {
      setCloudSyncing(false);
    }
  };

  const floor = getActiveFloor(project, activeFloorIndex);
  const slug =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-project';

  const handleExportDXF = () => {
    const dxf = exportFloorToDXF(project, floor, phaseFilter);
    triggerDownload(dxf, `${slug}-tang-${activeFloorIndex + 1}.dxf`, 'application/dxf');
    setFileMenuOpen(false);
  };

  const handleExportCSV = () => {
    const boq =
      boqScope === 'all_floors' && project.floors.length > 1
        ? calculateFloorsBOQ(project.floors, project.materials, phaseFilter)
        : calculateFloorBOQ(floor, project.materials, phaseFilter);
    const csv = exportBOQToCSV(project, boq);
    triggerDownload(csv, `${slug}-du-toan.csv`, 'text/csv;charset=utf-8');
    setFileMenuOpen(false);
  };

  const handleExportJSON = async () => {
    try {
      const exportPayload = await hydrateProjectForExport(project);
      triggerDownload(JSON.stringify(exportPayload, null, 2), `${slug}.kubo.json`, 'application/json');
    } catch {
      showToast('Không thể xuất file dự án .kubo.json. Vui lòng thử lại.');
    } finally {
      setFileMenuOpen(false);
    }
  };

  const viewOptions: Array<{ mode: ViewMode; label: string; icon: React.ReactNode; hideMobile?: boolean }> = [
    { mode: '2d', label: '2D', icon: <LayoutGrid className="w-4 h-4" /> },
    { mode: 'split', label: '2D / 3D', icon: <Columns2 className="w-4 h-4" />, hideMobile: true },
    { mode: '3d', label: '3D', icon: <Box className="w-4 h-4" /> },
  ];

  return (
    <header className="h-14 shrink-0 border-b border-surface-border bg-surface-panel/95 backdrop-blur-md px-2 sm:px-3 lg:px-4 flex items-center justify-between gap-1.5 sm:gap-2 z-40 select-none">
      {/* LEFT ZONE: Brand + File Menu + Quick Save + Undo/Redo + Editable Project Name */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0 md:min-w-0 md:shrink">
        {/* Brand + Unified File Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setFileMenuOpen((v) => !v)}
            className="h-9 px-1.5 sm:px-2 rounded-xl hover:bg-surface-elevated active:scale-[0.97] border border-transparent hover:border-surface-border flex items-center gap-1.5 cursor-pointer transition-all duration-150"
            title="Menu Tệp (Tạo mới, Mở, Lưu, Xuất hồ sơ)"
          >
            <KuboLogo className="w-7 h-7 shrink-0" />
            <span className="font-bold text-sm tracking-tight text-ink-primary hidden sm:inline">
              KUBO
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />
          </button>

          {fileMenuOpen && (
            <>
              <div className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent" onClick={() => setFileMenuOpen(false)} />
              <div className="absolute left-0 mt-2 w-[min(296px,calc(100vw-16px))] max-h-[calc(100dvh-72px)] overflow-y-auto rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-2 z-50 space-y-1 kubo-pop-in">
                {/* Inline Project Name + Quick Display Settings for Mobile (<640px) */}
                <div className="md:hidden px-2 pt-1 pb-2 border-b border-surface-border space-y-2">
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      Tên công trình
                    </div>
                    <input
                      type="text"
                      value={project.name}
                      onChange={(e) => updateProjectMeta({ name: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg bg-surface-elevated border border-surface-border focus:border-brand-500 text-xs font-semibold text-ink-primary focus:outline-none"
                    />
                  </div>
                  <div className="sm:hidden grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDisplayUnit(project.displayUnit === 'm' ? 'mm' : 'm')}
                      className="h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Đơn vị:</span>
                      <span className="font-mono text-brand-400">{project.displayUnit}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleSunlightMode}
                      className={`h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        sunlightMode
                          ? 'border-amber-500 bg-amber-500/15 text-amber-600'
                          : 'border-surface-border bg-surface-elevated text-ink-primary'
                      }`}
                    >
                      {sunlightMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                      <span>{sunlightMode ? 'Ngoài trời' : 'Studio'}</span>
                    </button>
                  </div>
                </div>

                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                  Dự án
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setProjectModalMode('new');
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <FilePlus2 className="w-4 h-4 text-brand-500" />
                    Tạo dự án mới trống
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setProjectModalMode('open');
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <FolderOpen className="w-4 h-4 text-amber-500" />
                    Mở dự án đã lưu / .kubo.json
                  </span>
                  {savedProjects.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-brand-500/15 text-brand-500 font-mono text-[10px] font-bold">
                      {savedProjects.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    saveCurrentProject();
                    setFileMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Save className="w-4 h-4 text-emerald-500" />
                    Lưu dự án vào máy
                  </span>
                  <kbd className="text-[10px] font-mono text-ink-muted">Ctrl+S</kbd>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    enterSiteMasterplan();
                    setSiteUnderlayModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <MapIcon className="w-4 h-4 text-sky-500" />
                  <div>
                    <div>Import / Cập nhật Tổng mặt bằng (Ảnh / .DWG / .DXF)</div>
                    <div className="text-[10px] text-ink-muted">Nạp mới, thay thế hoặc gộp cập nhật vào Tổng mặt bằng cũ</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setFloorplanImportModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <MapIcon className="w-4 h-4 text-emerald-500" />
                  <div>
                    <div>Import Mặt bằng (Ảnh / AutoCAD .DWG / .DXF)</div>
                    <div className="text-[10px] text-ink-muted">Tách tường & nhận diện phòng từ ảnh hoặc file CAD</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setImportModelModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <Upload className="w-4 h-4 text-violet-500" />
                  <div>
                    <div>Import Ảnh 3D / AutoCAD (.DWG / .DXF) / .GLB</div>
                    <div className="text-[10px] text-ink-muted">Dựng 3D từ ảnh datasheet, bản vẽ CAD hoặc file 3D</div>
                  </div>
                </button>

                <div className="h-px bg-surface-border my-1" />
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                  Xuất hồ sơ kỹ thuật & Thống kê
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setEnterpriseModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-sky-400 hover:bg-sky-500/12 cursor-pointer text-left"
                >
                  <Briefcase className="w-4 h-4 text-sky-400" />
                  <div>
                    <div>Quản trị Triển khai & Hồ sơ Dự án</div>
                    <div className="text-[10px] text-ink-muted">IP/Serial, Rack 42U, ODF, CO/CQ, Gantt, Dụng cụ & Bàn giao</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setMaterialTakeoffModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-emerald-400 hover:bg-emerald-500/12 cursor-pointer text-left"
                >
                  <Package className="w-4 h-4 text-emerald-400" />
                  <div>
                    <div>Tính toán Khối lượng Vật tư (BOM)</div>
                    <div className="text-[10px] text-ink-muted">Định mức, hao hụt & Xuất Excel / CSV / PDF / JSON</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setEngineeringModalOpen(true, 'fov');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-violet-400 hover:bg-violet-500/12 cursor-pointer text-left"
                >
                  <Wrench className="w-4 h-4 text-violet-400" />
                  <div>
                    <div>Kỹ thuật 3D, Xung đột, QR &amp; Hồ sơ PDF</div>
                    <div className="text-[10px] text-ink-muted">Điểm mù CCTV, Clash 3D, SLD/PoE, Visual Diff, QR &amp; IFC/GLB</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleExportDXF}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <FileCode2 className="w-4 h-4 text-brand-500" />
                  <div>
                    <div>Xuất AutoCAD (.DXF) — Mặt bằng tầng</div>
                    <div className="text-[10px] text-ink-muted">Tường, cửa, kích thước, ghim</div>
                  </div>
                </button>
                {project.site && (
                  <button
                    type="button"
                    onClick={() => {
                      const dxf = exportSiteMasterplanToDXF(project, project.site!, phaseFilter);
                      triggerDownload(dxf, `${slug}-site-masterplan.dxf`, 'application/dxf');
                      setFileMenuOpen(false);
                      showToast('Đã xuất Tổng mặt bằng AutoCAD .DXF.');
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                  >
                    <FileCode2 className="w-4 h-4 text-sky-400" />
                    <div>
                      <div>Xuất AutoCAD (.DXF) — Tổng mặt bằng</div>
                      <div className="text-[10px] text-ink-muted">Tách layer Camera, FOV, Cáp quang, Nhà kho</div>
                    </div>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const ifc = exportProjectToIFC(project);
                    triggerDownload(ifc, `${slug}.ifc`, 'application/x-step');
                    setFileMenuOpen(false);
                    showToast('Đã xuất mô hình OpenBIM (.IFC) thành công.');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <FileCode2 className="w-4 h-4 text-emerald-400" />
                  <div>
                    <div>Xuất OpenBIM (.IFC / Revit / Navisworks)</div>
                    <div className="text-[10px] text-ink-muted">Chuẩn IFC4 đầy đủ Tầng, Tường, Cửa, Kết cấu, Máng cáp</div>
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
                    <div className="text-[10px] text-ink-muted">Khối lượng bóc tách & đơn giá</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleExportJSON}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left"
                >
                  <Download className="w-4 h-4 text-amber-500" />
                  <div>
                    <div>Tải bản sao (.kubo.json)</div>
                    <div className="text-[10px] text-ink-muted">Chia sẻ / sao lưu tệp dự án</div>
                  </div>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="hidden sm:block h-5 w-px bg-surface-border" />

        {/* Quick Save Trigger */}
        <button
          type="button"
          onClick={() => saveCurrentProject()}
          title="Lưu dự án (Ctrl+S)"
          className={`h-9 sm:h-8 px-2.5 rounded-xl sm:rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all duration-150 active:scale-[0.97] ${
            isDirty
              ? 'border-emerald-500 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
              : 'border-surface-border bg-surface-elevated hover:border-emerald-500 text-ink-primary'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Lưu</span>
          {isDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />}
        </button>

        {/* Undo / Redo on Tablet & PC (on mobile <sm, shown cleanly in DesignBar to prevent TopBar crowding) */}
        <div className="hidden sm:flex items-center bg-surface-elevated rounded-lg border border-surface-border p-0.5 shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={past.length === 0}
            title="Hoàn tác (Ctrl+Z)"
            aria-label="Hoàn tác"
            className="h-8 w-8 sm:h-7 sm:w-7 rounded-lg sm:rounded-md flex items-center justify-center text-ink-secondary hover:text-ink-primary active:scale-95 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-all"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={future.length === 0}
            title="Làm lại (Ctrl+Y)"
            aria-label="Làm lại"
            className="h-8 w-8 sm:h-7 sm:w-7 rounded-lg sm:rounded-md flex items-center justify-center text-ink-secondary hover:text-ink-primary active:scale-95 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-all"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Inline Editable Project Name & Save State */}
        <div className="hidden md:flex items-center gap-2 min-w-0 pl-1">
          <input
            type="text"
            value={project.name}
            onChange={(e) => updateProjectMeta({ name: e.target.value })}
            aria-label="Tên dự án"
            title="Nhấn để đổi tên dự án"
            className="w-28 lg:w-36 xl:w-52 h-8 px-2 rounded-lg bg-transparent hover:bg-surface-elevated focus:bg-surface-elevated border border-transparent focus:border-brand-500 text-xs font-semibold text-ink-primary truncate focus:outline-none transition-colors"
          />
          <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-ink-muted shrink-0">
            {isDirty ? (
              localAutoSavedAt ? (
                <span
                  title={`Đã tự động lưu trên thiết bị lúc ${new Date(localAutoSavedAt).toLocaleTimeString('vi-VN')}. ${
                    activeCloudBinding ? 'Bấm Cập nhật Cloud để đồng bộ lên máy chủ.' : ''
                  }`}
                  className="text-amber-400 font-medium"
                >
                  {activeCloudBinding ? 'Lưu nháp máy • Chưa đẩy Cloud' : 'Tự động lưu máy'}
                </span>
              ) : (
                <span className="text-amber-500 font-medium">Đang tự lưu...</span>
              )
            ) : lastSavedAt ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>{activeCloudBinding ? 'Đã đồng bộ Cloud' : 'Đã lưu máy'}</span>
              </>
            ) : (
              <span>Trống</span>
            )}
          </span>
          {canQuickCloudSync && (
            <button
              type="button"
              disabled={cloudSyncing}
              onClick={() => void handleQuickCloudSync()}
              title={
                activeCloudBinding
                  ? `Cập nhật thay đổi lên dự án Cloud (v${activeCloudBinding.version + 1})`
                  : 'Đẩy dự án hiện tại lên Cloud'
              }
              className="hidden lg:inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer shrink-0 transition-colors"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>
                {cloudSyncing
                  ? 'Đang đẩy...'
                  : activeCloudBinding
                    ? 'Cập nhật Cloud'
                    : 'Đẩy Cloud'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* CENTER ZONE: 2D / Split / 3D Switcher */}
      <div className="flex items-center bg-surface-elevated p-0.5 sm:p-1 rounded-xl border border-surface-border shadow-xs shrink-0">
        {viewOptions.map((opt) => (
          <button
            key={opt.mode}
            type="button"
            onClick={() => setViewMode(opt.mode)}
            className={`${opt.hideMobile ? 'hidden lg:flex' : 'flex'} items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 min-h-[32px] rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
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

      {/* RIGHT ZONE: Cloud Account + Unit + Sunlight Mode (sm+) + Desktop Right Panel Toggle + Mobile BOQ */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <LivePresenceBadge />

        <button
          type="button"
          onClick={() => setEngineeringModalOpen(true)}
          title="Phân tích Kỹ thuật 3D: Điểm mù CCTV, Xung đột 3D, SLD/PoE, Visual Diff, Tem QR & Hồ sơ PDF/IFC"
          className="hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-sky-500/45 bg-sky-500/12 hover:bg-sky-600 text-sky-400 hover:text-white text-xs font-semibold cursor-pointer transition-all"
        >
          <Wrench className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden 2xl:inline">Kỹ thuật 3D</span>
        </button>

        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          title="Kubo AI Copilot: Kiểm toán nghiệm thu, Auto-Route A* & Lệnh thiết kế tiếng Việt"
          className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-violet-500/45 bg-violet-500/12 hover:bg-violet-600 text-violet-400 hover:text-white text-xs font-semibold cursor-pointer transition-all"
        >
          <Bot className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden 2xl:inline">Copilot</span>
        </button>

        <button
          type="button"
          onClick={() => setVoiceModalOpen(true)}
          title="Ghi chú Giọng nói AI Hiện trường (Voice-to-Pin & Nhật ký)"
          className="hidden md:inline-flex items-center justify-center h-8 w-8 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-600 text-rose-400 hover:text-white cursor-pointer transition-all"
        >
          <Mic className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('kubo:open-client-portal'))}
          title="Mở Cổng Chủ đầu tư: Tour góc nhìn 3D, Bình luận & Phê duyệt E-Sign"
          className="hidden xl:inline-flex items-center justify-center h-8 w-8 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white cursor-pointer transition-all"
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </button>

        {activeCloudBinding && (
          <>
            <button
              type="button"
              onClick={() =>
                openTrackingModal({
                  projectId: activeCloudBinding.cloudId,
                  projectName: activeCloudBinding.projectName,
                  myRole: activeCloudBinding.myRole,
                  initialTab: 'progress',
                })
              }
              title="Hồ sơ bản vẽ Hiện trạng / Dự tính / Hoàn công & Cập nhật tiến độ thi công"
              className="hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-emerald-500/45 bg-emerald-500/12 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold cursor-pointer transition-all"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Bản vẽ & Tiến độ</span>
            </button>
            <button
              type="button"
              onClick={() => setProjectModalMode('open')}
              title={`Dự án Cloud v${activeCloudBinding.version} — Vai trò: ${activeCloudBinding.myRole}`}
              className={`hidden xl:inline-flex items-center gap-1 h-8 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                activeCloudBinding.myRole === 'viewer'
                  ? 'border-slate-500/40 bg-slate-500/15 text-slate-300'
                  : activeCloudBinding.myRole === 'field_inspector'
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-400'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>
                v{activeCloudBinding.version} •{' '}
                {activeCloudBinding.myRole === 'owner'
                  ? 'Chủ dự án'
                  : activeCloudBinding.myRole === 'editor'
                    ? 'Chỉnh sửa'
                    : activeCloudBinding.myRole === 'field_inspector'
                      ? 'Giám sát'
                      : 'Chỉ xem'}
              </span>
            </button>
          </>
        )}

        {isAdmin && (
          <button
            type="button"
            onClick={() => setAdminModalOpen(true)}
            title="Mở Bảng Quản trị Admin (Nhân sự, Dự án, Audit Logs)"
            className="h-8 px-2.5 rounded-lg border border-amber-500/45 bg-amber-500/12 text-amber-400 hover:bg-amber-600 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Admin</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          title={user ? `Tài khoản: ${user.fullName} (${user.email})` : 'Đăng nhập Kubo Cloud để lưu & phân quyền dự án'}
          className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
            user
              ? 'border-brand-500/45 bg-brand-600/15 text-brand-400 hover:bg-brand-600 hover:text-white'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary hover:border-brand-500'
          }`}
        >
          {user ? <UserIcon className="w-3.5 h-3.5 shrink-0" /> : <LogIn className="w-3.5 h-3.5 shrink-0" />}
          <span className="hidden md:inline max-w-[100px] truncate">
            {user ? user.fullName : 'Đăng nhập'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setDisplayUnit(project.displayUnit === 'm' ? 'mm' : 'm')}
          title="Chuyển đơn vị hiển thị mét (m) / milimet (mm)"
          className="hidden sm:inline-flex items-center justify-center h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary hover:border-brand-500 active:scale-[0.97] transition-all cursor-pointer"
        >
          {project.displayUnit}
        </button>

        <button
          type="button"
          onClick={toggleSunlightMode}
          title={
            sunlightMode
              ? 'Chuyển sang giao diện Studio tối'
              : 'Bật chế độ Ngoài trời tương phản cao (Sunlight Mode)'
          }
          className={`hidden sm:flex h-8 px-2.5 rounded-lg border items-center gap-1.5 text-xs font-medium active:scale-[0.97] transition-all cursor-pointer ${
            sunlightMode
              ? 'border-amber-500 bg-amber-500/15 text-amber-600'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary'
          }`}
        >
          {sunlightMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span className="hidden xl:inline">{sunlightMode ? 'Ngoài trời' : 'Studio'}</span>
        </button>

        {/* Desktop Collapsible BOQ/Inspector Toggle */}
        <button
          type="button"
          onClick={toggleRightPanel}
          title={rightPanelOpen ? 'Thu gọn bảng Dự toán & Thuộc tính' : 'Mở bảng Dự toán & Thuộc tính'}
          className={`hidden lg:flex h-8 px-2.5 rounded-lg border items-center gap-1.5 text-xs font-semibold active:scale-[0.97] transition-all cursor-pointer ${
            rightPanelOpen
              ? 'border-brand-500/40 bg-brand-600/12 text-brand-400 hover:bg-brand-600/20'
              : 'border-surface-border bg-surface-elevated text-ink-secondary hover:text-ink-primary'
          }`}
        >
          {rightPanelOpen ? (
            <PanelRightClose className="w-3.5 h-3.5" />
          ) : (
            <PanelRightOpen className="w-3.5 h-3.5" />
          )}
          <span className="hidden xl:inline">BOQ</span>
        </button>

        {/* Mobile BOQ Drawer Trigger (guaranteed never clipped even on 320px screens) */}
        <button
          type="button"
          onClick={() => {
            setRightTab('boq');
            setMobileSheetOpen(true);
          }}
          className="lg:hidden h-9 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.97] text-white text-xs font-semibold flex items-center gap-1 shadow-sm cursor-pointer transition-all whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
          <span>BOQ</span>
        </button>
      </div>
    </header>
  );
};
