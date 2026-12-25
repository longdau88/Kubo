import React, { useMemo } from 'react';
import {
  Briefcase,
  Cable,
  CalendarRange,
  ClipboardCheck,
  Cpu,
  FileCheck2,
  FolderKanban,
  Layers,
  RefreshCw,
  Server,
  Wrench,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useKuboStore } from '../store/useKuboStore';
import { createDefaultEnterpriseData } from '../core/enterprise/enterpriseEngine';
import { AssetsAndVlanTab, RackElevationTab } from './enterprise/AssetsAndRackTabs';
import { FiberAndOdfTab, InspectionAndCoCqTab } from './enterprise/FiberAndInspectionTabs';
import {
  FieldLogsAndHandoverTab,
  GanttAndPersonnelTab,
  MultiSiteProgramTab,
  ToolsInventoryTab,
} from './enterprise/ExecutionAndHandoverTabs';

export const EnterpriseSuiteModal: React.FC = () => {
  const {
    project,
    savedProjects,
    enterpriseModalOpen,
    enterpriseActiveTab,
    setEnterpriseModalOpen,
    setCompanyOpsModalOpen,
    updateEnterpriseData,
    syncEnterpriseFromCanvas,
    applyImportedAssets,
    transferSiteTool,
    updateSiteDevice,
    updateFurniture,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      savedProjects: s.savedProjects,
      enterpriseModalOpen: s.enterpriseModalOpen,
      enterpriseActiveTab: s.enterpriseActiveTab,
      setEnterpriseModalOpen: s.setEnterpriseModalOpen,
      setCompanyOpsModalOpen: s.setCompanyOpsModalOpen,
      updateEnterpriseData: s.updateEnterpriseData,
      syncEnterpriseFromCanvas: s.syncEnterpriseFromCanvas,
      applyImportedAssets: s.applyImportedAssets,
      transferSiteTool: s.transferSiteTool,
      updateSiteDevice: s.updateSiteDevice,
      updateFurniture: s.updateFurniture,
      showToast: s.showToast,
    }))
  );

  const enterprise = useMemo(
    () => project.enterprise ?? createDefaultEnterpriseData(project),
    [project]
  );

  if (!enterpriseModalOpen) return null;

  const tabs = [
    { id: 'assets', label: 'Thiết bị & IP', icon: Cpu },
    { id: 'rack', label: 'Tủ Rack 42U', icon: Server },
    { id: 'fiber_odf', label: 'Cáp quang & ODF', icon: Cable },
    { id: 'inspection', label: 'Kiểm định CO/CQ', icon: ClipboardCheck },
    { id: 'gantt', label: 'Tiến độ & Nhân sự', icon: CalendarRange },
    { id: 'tools', label: 'Kho Dụng cụ', icon: Wrench },
    { id: 'handover', label: 'Nhật ký & Bàn giao', icon: FileCheck2 },
    { id: 'multisite', label: 'Đa địa điểm', icon: Layers },
  ] as const;

  const handleUpdateDeviceDeployment = (
    source: 'site' | 'floor',
    id: string,
    patch: Record<string, unknown>
  ) => {
    if (source === 'site') {
      const existing = project.site?.devices.find((d) => d.id === id);
      if (!existing) return;
      updateSiteDevice(id, {
        deployment: { ...existing.deployment, ...patch },
      });
    } else {
      const floor = project.floors.find((fl) => (fl.furniture ?? []).some((f) => f.id === id));
      const existing = floor?.furniture?.find((f) => f.id === id);
      if (!existing) return;
      updateFurniture(id, {
        deployment: { ...existing.deployment, ...patch },
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setEnterpriseModalOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quản trị Triển khai & Hồ sơ Dự án"
        className="w-full max-w-6xl h-[92dvh] rounded-2xl border border-surface-border bg-surface-panel text-ink-primary shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex flex-wrap items-center justify-between gap-2 bg-surface-elevated/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-600/20 border border-brand-500/40 flex items-center justify-center shrink-0">
              <Briefcase className="w-4.5 h-4.5 text-brand-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Quản trị Triển khai, Kiểm định & Bàn giao Dự án
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted mt-0.5">
                <input
                  value={enterprise.siteUnitCode}
                  onChange={(e) =>
                    updateEnterpriseData((prev) => ({ ...prev, siteUnitCode: e.target.value }))
                  }
                  title="Mã đơn vị / Kho"
                  className="w-24 h-5 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[10.5px] font-bold text-brand-400"
                />
                <input
                  value={enterprise.contractCode}
                  onChange={(e) =>
                    updateEnterpriseData((prev) => ({ ...prev, contractCode: e.target.value }))
                  }
                  title="Số hợp đồng / Gói thầu"
                  className="w-28 h-5 px-1.5 rounded border border-surface-border bg-surface-panel font-mono text-[10.5px]"
                />
                <span className="truncate hidden md:inline">{enterprise.contractorName}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEnterpriseModalOpen(false);
                setCompanyOpsModalOpen(true, 'dossiers');
              }}
              className="h-8 px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span>Hồ sơ 40+ mẫu & Camera LAN</span>
            </button>
            <button
              type="button"
              onClick={syncEnterpriseFromCanvas}
              className="h-8 px-2.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-600 text-sky-400 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Đồng bộ từ 2D/3D</span>
            </button>
            <button
              type="button"
              onClick={() => setEnterpriseModalOpen(false)}
              aria-label="Đóng"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-ink-muted hover:bg-surface-elevated cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Module Tabs */}
        <div className="px-3 py-2 border-b border-surface-border flex items-center gap-1 overflow-x-auto no-scrollbar bg-surface-canvas/50">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = enterpriseActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEnterpriseModalOpen(true, tab.id)}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {enterpriseActiveTab === 'assets' && (
            <AssetsAndVlanTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              onImportAssets={applyImportedAssets}
              onUpdateDeviceDeployment={handleUpdateDeviceDeployment}
              showToast={showToast}
            />
          )}
          {enterpriseActiveTab === 'rack' && (
            <RackElevationTab enterprise={enterprise} onUpdateEnterprise={updateEnterpriseData} />
          )}
          {enterpriseActiveTab === 'fiber_odf' && (
            <FiberAndOdfTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
            />
          )}
          {enterpriseActiveTab === 'inspection' && (
            <InspectionAndCoCqTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
            />
          )}
          {enterpriseActiveTab === 'gantt' && (
            <GanttAndPersonnelTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
            />
          )}
          {enterpriseActiveTab === 'tools' && (
            <ToolsInventoryTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              onTransferTool={transferSiteTool}
            />
          )}
          {enterpriseActiveTab === 'handover' && (
            <FieldLogsAndHandoverTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              showToast={showToast}
            />
          )}
          {enterpriseActiveTab === 'multisite' && (
            <MultiSiteProgramTab currentProject={project} savedProjects={savedProjects} />
          )}
        </div>
      </div>
    </div>
  );
};
