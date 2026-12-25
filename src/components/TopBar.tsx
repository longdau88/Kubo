import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Box,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudUpload,
  Columns2,
  Download,
  FileCode2,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  LayoutDashboard,
  LayoutGrid,
  LogIn,
  Map as MapIcon,
  Moon,
  Package,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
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
    setCompanyOpsModalOpen,
    setEngineeringModalOpen,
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
      setCompanyOpsModalOpen: s.setCompanyOpsModalOpen,
      setEngineeringModalOpen: s.setEngineeringModalOpen,
      rightPanelOpen: s.rightPanelOpen,
      toggleRightPanel: s.toggleRightPanel,
      setMobileSheetOpen: s.setMobileSheetOpen,
      setRightTab: s.setRightTab,
      showToast: s.showToast,
    }))
  );

  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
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
    { mode: '2d', label: '2D', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { mode: 'split', label: '2D / 3D', icon: <Columns2 className="w-3.5 h-3.5" />, hideMobile: true },
    { mode: '3d', label: '3D', icon: <Box className="w-3.5 h-3.5" /> },
  ];

  const saveStatusTooltip = isDirty
    ? localAutoSavedAt
      ? `Đã tự lưu nháp trên máy lúc ${new Date(localAutoSavedAt).toLocaleTimeString('vi-VN')}`
      : 'Có thay đổi chưa lưu'
    : lastSavedAt
      ? activeCloudBinding
        ? 'Đã đồng bộ Cloud'
        : 'Đã lưu trên máy'
      : 'Dự án mới';

  return (
    <header className="h-14 shrink-0 border-b border-surface-border kubo-glass px-3 lg:px-4 flex items-center justify-between gap-2 z-40 select-none">
      {/* LEFT ZONE: Brand & File Menu + Project Title + Save / Undo-Redo */}
      <div className="flex items-center gap-2 min-w-0">
        {/* Brand + Clean File Menu */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setSettingsMenuOpen(false);
              setFileMenuOpen((v) => !v);
            }}
            className="h-9 px-2 rounded-xl hover:bg-surface-elevated active:scale-[0.98] flex items-center gap-2 cursor-pointer transition-all"
            title="Menu Tệp (Tạo mới, Mở, Import, Xuất hồ sơ)"
          >
            <KuboLogo className="w-7 h-7 shrink-0" />
            <span className="font-bold text-sm tracking-tight text-ink-primary hidden sm:inline">
              KUBO
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />
          </button>

          {fileMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setFileMenuOpen(false);
                }}
              />
              <div className="absolute left-0 mt-2 w-[min(308px,calc(100vw-24px))] max-h-[calc(100dvh-76px)] overflow-y-auto rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-2 z-50 space-y-1 kubo-pop-in">
                {/* Mobile quick project title */}
                <div className="md:hidden px-2 pt-1 pb-2 border-b border-surface-border space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Tên công trình
                  </div>
                  <input
                    type="text"
                    value={project.name}
                    onChange={(e) => updateProjectMeta({ name: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg bg-surface-elevated border border-surface-border focus:border-brand-500 text-xs font-semibold text-ink-primary focus:outline-none"
                  />
                </div>

                <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Dự án
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setProjectModalMode('new');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer transition-colors"
                >
                  <FilePlus2 className="w-4 h-4 text-brand-400" />
                  <span>Tạo dự án mới</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setProjectModalMode('open');
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <FolderOpen className="w-4 h-4 text-amber-400" />
                    <span>Mở dự án / .kubo.json</span>
                  </span>
                  {savedProjects.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-surface-elevated text-ink-secondary font-mono text-[10px] font-semibold">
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
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Save className="w-4 h-4 text-emerald-400" />
                    <span>Lưu dự án</span>
                  </span>
                  <kbd className="text-[10px] font-mono text-ink-muted">Ctrl+S</kbd>
                </button>

                <div className="h-px bg-surface-border my-1.5" />
                <div className="px-2.5 pt-0.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Nhập bản vẽ &amp; Mô hình
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setFloorplanImportModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <MapIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <div>Import Mặt bằng (PDF / Ảnh / DWG / DXF)</div>
                    <div className="text-[10px] text-ink-muted">Tự dựng tường &amp; phòng 2D/3D</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    enterSiteMasterplan();
                    setSiteUnderlayModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <MapIcon className="w-4 h-4 text-sky-400 shrink-0" />
                  <div>
                    <div>Import Tổng mặt bằng Khu vực</div>
                    <div className="text-[10px] text-ink-muted">Ảnh nền, AutoCAD .DWG / .DXF</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setImportModelModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <Upload className="w-4 h-4 text-violet-400 shrink-0" />
                  <div>
                    <div>Import Mô hình 3D / Ảnh AI 3D</div>
                    <div className="text-[10px] text-ink-muted">.GLB, .OBJ, .DXF hoặc ảnh sản phẩm</div>
                  </div>
                </button>

                <div className="h-px bg-surface-border my-1.5" />
                <div className="px-2.5 pt-0.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Xuất hồ sơ &amp; Quản trị
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setEngineeringModalOpen(true, 'dossier');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <Wrench className="w-4 h-4 text-sky-400 shrink-0" />
                  <div>
                    <div>Bộ Hồ sơ PDF, OpenBIM &amp; 3D (.GLB/.USDZ)</div>
                    <div className="text-[10px] text-ink-muted">Mặt bằng, mặt cắt, BOQ, SLD, Rack &amp; CO/CQ</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setMaterialTakeoffModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <Package className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Bảng Vật tư Thi công (BOM / Excel)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setEnterpriseModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <Briefcase className="w-4 h-4 text-brand-400 shrink-0" />
                  <span>Quản trị Triển khai (Rack, IP, ODF, Gantt)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFileMenuOpen(false);
                    setCompanyOpsModalOpen(true, 'dossiers');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-ink-primary hover:bg-surface-elevated cursor-pointer text-left transition-colors"
                >
                  <FileCheck2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <div>Hồ sơ 40+ mẫu, ANAT, Camera LAN &amp; Báo cáo</div>
                    <div className="text-[10px] text-ink-muted">Biên bản Word, TC_13, MyToolCamera, Hàn quang</div>
                  </div>
                </button>

                <div className="grid grid-cols-2 gap-1.5 pt-1.5 px-1">
                  <button
                    type="button"
                    onClick={handleExportDXF}
                    className="h-8 px-2 rounded-lg bg-surface-elevated hover:bg-brand-600 hover:text-white text-[11px] font-medium text-ink-secondary flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>DXF Tầng</span>
                  </button>
                  {project.site ? (
                    <button
                      type="button"
                      onClick={() => {
                        const dxf = exportSiteMasterplanToDXF(project, project.site!, phaseFilter);
                        triggerDownload(dxf, `${slug}-site-masterplan.dxf`, 'application/dxf');
                        setFileMenuOpen(false);
                        showToast('Đã xuất Tổng mặt bằng AutoCAD .DXF.');
                      }}
                      className="h-8 px-2 rounded-lg bg-surface-elevated hover:bg-brand-600 hover:text-white text-[11px] font-medium text-ink-secondary flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>DXF Khu</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleExportCSV}
                      className="h-8 px-2 rounded-lg bg-surface-elevated hover:bg-brand-600 hover:text-white text-[11px] font-medium text-ink-secondary flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>BOQ .CSV</span>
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
                    className="h-8 px-2 rounded-lg bg-surface-elevated hover:bg-emerald-600 hover:text-white text-[11px] font-medium text-ink-secondary flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>OpenBIM .IFC</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJSON}
                    className="h-8 px-2 rounded-lg bg-surface-elevated hover:bg-amber-600 hover:text-white text-[11px] font-medium text-ink-secondary flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>.kubo.json</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Inline Editable Project Name + Subtle Status Dot */}
        <div className="hidden md:flex items-center gap-1.5 min-w-0">
          <div className="relative flex items-center min-w-0">
            <input
              type="text"
              value={project.name}
              onChange={(e) => updateProjectMeta({ name: e.target.value })}
              aria-label="Tên dự án"
              title="Nhấn để đổi tên dự án"
              className="w-36 lg:w-44 xl:w-56 h-8 px-2.5 rounded-lg bg-transparent hover:bg-surface-elevated focus:bg-surface-elevated border border-transparent focus:border-brand-500 text-xs font-semibold text-ink-primary truncate focus:outline-none transition-colors"
            />
          </div>
          <span
            title={saveStatusTooltip}
            className={`w-2 h-2 rounded-full shrink-0 ${
              isDirty ? 'bg-amber-400' : lastSavedAt ? 'bg-emerald-400' : 'bg-ink-muted/40'
            }`}
          />
        </div>

        <div className="hidden sm:block h-4 w-px bg-surface-border mx-0.5" />

        {/* Calm Save + Undo/Redo Cluster */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => saveCurrentProject()}
            title="Lưu dự án (Ctrl+S)"
            className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
              isDirty
                ? 'bg-brand-600 hover:bg-brand-500 text-white shadow-xs'
                : 'bg-surface-elevated hover:bg-surface-elevated/80 border border-surface-border text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Lưu</span>
          </button>

          {canQuickCloudSync && (
            <button
              type="button"
              disabled={cloudSyncing}
              onClick={() => void handleQuickCloudSync()}
              title={
                activeCloudBinding
                  ? `Đồng bộ thay đổi lên Cloud (v${activeCloudBinding.version + 1})`
                  : 'Đẩy dự án lên Cloud'
              }
              className="hidden lg:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <CloudUpload className="w-3.5 h-3.5" />
              <span>{cloudSyncing ? 'Đang đẩy...' : 'Đồng bộ'}</span>
            </button>
          )}

          <div className="hidden sm:flex items-center rounded-lg border border-surface-border bg-surface-elevated/70 p-0.5">
            <button
              type="button"
              onClick={undo}
              disabled={past.length === 0}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary hover:text-ink-primary hover:bg-surface-panel disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={future.length === 0}
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
              className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary hover:text-ink-primary hover:bg-surface-panel disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* CENTER ZONE: Clean Segmented 2D / 2D-3D / 3D Switcher */}
      <div className="flex items-center bg-surface-elevated p-1 rounded-xl border border-surface-border shrink-0">
        {viewOptions.map((opt) => {
          const active = viewMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setViewMode(opt.mode)}
              className={`${opt.hideMobile ? 'hidden lg:flex' : 'flex'} items-center gap-1.5 px-2.5 sm:px-3.5 h-7 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-brand-600 text-white shadow-xs'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* RIGHT ZONE: Calm 3-Button Hub (Command Hub Ctrl+K, BOQ Panel, Account & Settings) */}
      <div className="flex items-center gap-1.5 shrink-0">
        <LivePresenceBadge />

        {/* Unified Command Hub Launcher (replaces 6+ cluttered toolbar icons!) */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('kubo:open-command-hub'))}
          title="Mở Trung tâm Công cụ (AI Copilot, Phân tích 3D, Quản trị, Tem QR, Hồ sơ PDF) — Ctrl+K"
          className="h-8 px-2.5 sm:px-3 rounded-xl border border-surface-border bg-surface-elevated/80 hover:bg-surface-elevated hover:border-brand-500/50 text-xs font-medium text-ink-primary flex items-center gap-2 cursor-pointer transition-all active:scale-[0.98]"
        >
          <Search className="w-3.5 h-3.5 text-brand-400 shrink-0" />
          <span className="hidden sm:inline">Công cụ</span>
          <kbd className="hidden xl:inline-flex px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border text-[10px] font-mono text-ink-muted">
            Ctrl+K
          </kbd>
        </button>

        {/* Desktop BOQ / Inspector Toggle */}
        <button
          type="button"
          onClick={toggleRightPanel}
          title={rightPanelOpen ? 'Ẩn bảng Dự toán & Thuộc tính' : 'Mở bảng Dự toán & Thuộc tính'}
          className={`hidden lg:flex h-8 px-2.5 rounded-xl border items-center gap-1.5 text-xs font-semibold cursor-pointer transition-all active:scale-[0.98] ${
            rightPanelOpen
              ? 'border-brand-500/40 bg-brand-600/15 text-brand-400'
              : 'border-surface-border bg-surface-elevated/80 text-ink-secondary hover:text-ink-primary'
          }`}
        >
          {rightPanelOpen ? (
            <PanelRightClose className="w-3.5 h-3.5" />
          ) : (
            <PanelRightOpen className="w-3.5 h-3.5" />
          )}
          <span className="hidden xl:inline">Dự toán</span>
        </button>

        {/* Mobile BOQ Drawer Trigger */}
        <button
          type="button"
          onClick={() => {
            setRightTab('boq');
            setMobileSheetOpen(true);
          }}
          className="lg:hidden h-8 px-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-all"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>BOQ</span>
        </button>

        {/* Account & Preferences Popover (cleanly consolidates User, Theme, Unit, Admin & Cloud Tracking) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setFileMenuOpen(false);
              setSettingsMenuOpen((v) => !v);
            }}
            title="Tài khoản, Giao diện & Cài đặt"
            className="h-8 px-2 rounded-xl border border-surface-border bg-surface-elevated/80 hover:bg-surface-elevated hover:border-brand-500/40 text-xs font-medium text-ink-primary flex items-center gap-1.5 cursor-pointer transition-all"
          >
            {user ? (
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                {user.fullName.charAt(0).toUpperCase()}
              </span>
            ) : (
              <SlidersHorizontal className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <span className="hidden md:inline max-w-[84px] truncate text-ink-secondary">
              {user ? user.fullName.split(' ').slice(-1)[0] : 'Cài đặt'}
            </span>
          </button>

          {settingsMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSettingsMenuOpen(false);
                }}
              />
              <div className="absolute right-0 mt-2 w-72 rounded-2xl border border-surface-border bg-surface-panel shadow-kubo-float p-3 z-50 space-y-3 kubo-pop-in">
                {/* Account Card */}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsMenuOpen(false);
                    setAuthModalOpen(true);
                  }}
                  className="w-full p-2.5 rounded-xl bg-surface-elevated/70 hover:bg-surface-elevated border border-surface-border flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                >
                  <div className="w-9 h-9 rounded-full bg-brand-600/20 text-brand-400 flex items-center justify-center shrink-0">
                    {user ? <UserIcon className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-ink-primary truncate">
                      {user ? user.fullName : 'Đăng nhập Kubo Cloud'}
                    </div>
                    <div className="text-[11px] text-ink-muted truncate">
                      {user ? user.email : 'Lưu trữ đám mây & cộng tác nhóm'}
                    </div>
                  </div>
                </button>

                {/* Theme & Unit Clean Toggles */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-ink-secondary font-medium">Giao diện</span>
                    <div className="flex items-center p-0.5 rounded-lg bg-surface-elevated border border-surface-border">
                      <button
                        type="button"
                        onClick={() => {
                          if (sunlightMode) toggleSunlightMode();
                        }}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                          !sunlightMode ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                        }`}
                      >
                        <Moon className="w-3 h-3" />
                        <span>Tối</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!sunlightMode) toggleSunlightMode();
                        }}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                          sunlightMode ? 'bg-amber-500 text-white' : 'text-ink-secondary'
                        }`}
                      >
                        <Sun className="w-3 h-3" />
                        <span>Sáng</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-ink-secondary font-medium">Đơn vị đo</span>
                    <div className="flex items-center p-0.5 rounded-lg bg-surface-elevated border border-surface-border">
                      <button
                        type="button"
                        onClick={() => setDisplayUnit('m')}
                        className={`h-7 px-3 rounded-md text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                          project.displayUnit === 'm' ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                        }`}
                      >
                        mét (m)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisplayUnit('mm')}
                        className={`h-7 px-3 rounded-md text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                          project.displayUnit === 'mm' ? 'bg-brand-600 text-white' : 'text-ink-secondary'
                        }`}
                      >
                        mm
                      </button>
                    </div>
                  </div>
                </div>

                {/* Contextual Cloud & Admin Shortcuts */}
                {(activeCloudBinding || isAdmin) && (
                  <div className="pt-2 border-t border-surface-border space-y-1">
                    {activeCloudBinding && (
                      <>
                        <div className="px-2 py-1 text-[11px] text-ink-muted flex items-center gap-1.5">
                          <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                          <span>
                            Cloud v{activeCloudBinding.version} · {activeCloudBinding.myRole}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsMenuOpen(false);
                            openTrackingModal({
                              projectId: activeCloudBinding.cloudId,
                              projectName: activeCloudBinding.projectName,
                              myRole: activeCloudBinding.myRole,
                              initialTab: 'progress',
                            });
                          }}
                          className="w-full h-9 px-2.5 rounded-xl hover:bg-surface-elevated text-xs font-medium text-ink-primary flex items-center gap-2 cursor-pointer transition-colors"
                        >
                          <TrendingUp className="w-4 h-4 text-emerald-400" />
                          <span>Bản vẽ &amp; Tiến độ Thi công</span>
                        </button>
                      </>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsMenuOpen(false);
                          setAdminModalOpen(true);
                        }}
                        className="w-full h-9 px-2.5 rounded-xl hover:bg-surface-elevated text-xs font-medium text-amber-400 flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <LayoutDashboard className="w-4 h-4" />
                        <span>Bảng Quản trị Admin &amp; Đơn giá</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-surface-border flex items-center justify-between gap-2 text-[11px] text-ink-muted px-1">
                  <span className="flex items-center gap-1 min-w-0 truncate" title={saveStatusTooltip}>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{saveStatusTooltip}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('kubo:open-command-hub'));
                    }}
                    className="text-brand-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Tất cả</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
