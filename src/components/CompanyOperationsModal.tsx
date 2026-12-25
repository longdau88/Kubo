import React, { useEffect, useMemo } from 'react';
import {
  Briefcase,
  Cable,
  Camera,
  ClipboardList,
  FileCheck2,
  FolderKanban,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useKuboStore } from '../store/useKuboStore';
import { createDefaultEnterpriseData } from '../core/enterprise/enterpriseEngine';
import { createEmptySiteMasterplan, type InfraDeviceElement } from '../core/schema/kuboSchema';
import {
  AnatAndTechnicalBidTab,
  DossiersAndHandoverTab,
} from './operations/DossiersAndBidTabs';
import {
  CameraLanAndMyToolTab,
  FiberSpliceAndTrenchTab,
  FieldReportsAndVehiclesTab,
} from './operations/CameraAndFieldTabs';

export const CompanyOperationsModal: React.FC = () => {
  const {
    project,
    companyOpsModalOpen,
    companyOpsActiveTab,
    setCompanyOpsModalOpen,
    setEnterpriseModalOpen,
    updateEnterpriseData,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      companyOpsModalOpen: s.companyOpsModalOpen,
      companyOpsActiveTab: s.companyOpsActiveTab,
      setCompanyOpsModalOpen: s.setCompanyOpsModalOpen,
      setEnterpriseModalOpen: s.setEnterpriseModalOpen,
      updateEnterpriseData: s.updateEnterpriseData,
      showToast: s.showToast,
    }))
  );

  const enterprise = useMemo(
    () => project.enterprise ?? createDefaultEnterpriseData(project),
    [project]
  );

  useEffect(() => {
    if (!companyOpsModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompanyOpsModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [companyOpsModalOpen, setCompanyOpsModalOpen]);

  if (!companyOpsModalOpen) return null;

  const tabs = [
    { id: 'dossiers', label: 'Hồ sơ Pháp lý & Bàn giao (40+ mẫu)', icon: FileCheck2 },
    { id: 'anat_bid', label: 'Giám định ANAT & Thầu (TC_13)', icon: ShieldCheck },
    { id: 'camera_lan', label: 'Camera LAN & MyToolCamera', icon: Camera },
    { id: 'fiber_trench', label: 'Hàn quang (TIA-598) & Tuyến cáp', icon: Cable },
    { id: 'field_reports', label: 'Chấm công, Báo cáo Tuần & Xe ANPR', icon: ClipboardList },
  ] as const;

  const handleImportMapDevicesToSite = (devices: InfraDeviceElement[]) => {
    useKuboStore.setState((state) => {
      const currentSite = state.project.site ?? createEmptySiteMasterplan(state.project.name);
      return {
        project: {
          ...state.project,
          site: {
            ...currentSite,
            enabled: true,
            devices: [...currentSite.devices, ...devices],
          },
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCompanyOpsModalOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Trung tâm Hồ sơ & Vận hành Doanh nghiệp"
        className="w-full max-w-6xl h-[92dvh] rounded-2xl border border-surface-border bg-surface-panel text-ink-primary shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex flex-wrap items-center justify-between gap-2 bg-surface-elevated/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <FolderKanban className="w-4.5 h-4.5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Trung tâm Hồ sơ Pháp lý, Bàn giao & Vận hành Công trình Toàn diện
              </h2>
              <div className="text-[11px] text-ink-muted truncate">
                {enterprise.contractorName} · Đơn vị: <b className="text-brand-400">{enterprise.siteUnitCode}</b> · HĐ: {enterprise.contractCode}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCompanyOpsModalOpen(false);
                setEnterpriseModalOpen(true);
              }}
              className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel hover:bg-surface-elevated text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Briefcase className="w-3.5 h-3.5 text-brand-400" />
              <span>Quản trị Thiết bị / Rack / Gantt</span>
            </button>
            <button
              type="button"
              onClick={() => setCompanyOpsModalOpen(false)}
              aria-label="Đóng"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-ink-muted hover:bg-surface-elevated cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Clean 5-Tab Bar */}
        <div className="px-3 py-2 border-b border-surface-border flex items-center gap-1 overflow-x-auto no-scrollbar bg-surface-canvas/50">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = companyOpsActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCompanyOpsModalOpen(true, tab.id)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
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
          {companyOpsActiveTab === 'dossiers' && (
            <DossiersAndHandoverTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              showToast={showToast}
            />
          )}
          {companyOpsActiveTab === 'anat_bid' && (
            <AnatAndTechnicalBidTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              showToast={showToast}
            />
          )}
          {companyOpsActiveTab === 'camera_lan' && (
            <CameraLanAndMyToolTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              onImportMapDevicesToSite={handleImportMapDevicesToSite}
              showToast={showToast}
            />
          )}
          {companyOpsActiveTab === 'fiber_trench' && (
            <FiberSpliceAndTrenchTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              showToast={showToast}
            />
          )}
          {companyOpsActiveTab === 'field_reports' && (
            <FieldReportsAndVehiclesTab
              project={project}
              enterprise={enterprise}
              onUpdateEnterprise={updateEnterpriseData}
              showToast={showToast}
            />
          )}
        </div>
      </div>
    </div>
  );
};
