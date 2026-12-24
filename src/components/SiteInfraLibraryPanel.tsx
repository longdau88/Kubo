import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Cable, Cpu, RotateCw, Search, X } from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  CABLE_ROUTE_CATALOG,
  INFRA_DEVICE_CATALOG,
} from '../core/site/siteInfraCatalog';
import { formatVND } from '../core/boq/boqEngine';

export const SiteInfraLibraryPanel: React.FC = () => {
  const {
    workspaceScope,
    siteInfraPanelOpen,
    setSiteInfraPanelOpen,
    activeTool,
    activeSiteDeviceType,
    activeSiteCableType,
    siteDeviceRotation,
    setActiveSiteDeviceType,
    setActiveSiteCableType,
    rotateSiteDevicePlacement,
  } = useKuboStore(
    useShallow((s) => ({
      workspaceScope: s.workspaceScope,
      siteInfraPanelOpen: s.siteInfraPanelOpen,
      setSiteInfraPanelOpen: s.setSiteInfraPanelOpen,
      activeTool: s.activeTool,
      activeSiteDeviceType: s.activeSiteDeviceType,
      activeSiteCableType: s.activeSiteCableType,
      siteDeviceRotation: s.siteDeviceRotation,
      setActiveSiteDeviceType: s.setActiveSiteDeviceType,
      setActiveSiteCableType: s.setActiveSiteCableType,
      rotateSiteDevicePlacement: s.rotateSiteDevicePlacement,
    }))
  );

  const [tab, setTab] = useState<'devices' | 'cables'>(
    activeTool === 'site_cable' ? 'cables' : 'devices'
  );
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (activeTool === 'site_cable') setTab('cables');
    else if (activeTool === 'site_device') setTab('devices');
  }, [activeTool]);

  if (workspaceScope !== 'site' || !siteInfraPanelOpen) return null;

  const q = query.trim().toLowerCase();
  const filteredDevices = INFRA_DEVICE_CATALOG.filter(
    (d) =>
      !q ||
      d.name.toLowerCase().includes(q) ||
      d.shortName.toLowerCase().includes(q) ||
      d.description.toLowerCase().includes(q)
  );
  const filteredCables = CABLE_ROUTE_CATALOG.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.shortName.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q)
  );

  const rotDeg = Math.round(((siteDeviceRotation * 180) / Math.PI + 360) % 360);

  return (
    <aside className="w-72 shrink-0 border-r border-surface-border bg-surface-panel flex flex-col h-full z-20 select-none">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-surface-border flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Cpu className="w-4 h-4 text-brand-500 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-ink-primary truncate">
              Thư viện Hạ tầng ELV & Cáp
            </h2>
            <p className="text-[10px] text-ink-muted truncate">
              Chuẩn ký hiệu bản vẽ truyền dẫn khu vực
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSiteInfraPanelOpen(false)}
          className="p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs: Thiết bị ELV vs Tuyến cáp */}
      <div className="p-2 border-b border-surface-border space-y-2">
        <div className="grid grid-cols-2 gap-1 bg-surface-elevated p-0.5 rounded-lg border border-surface-border">
          <button
            type="button"
            onClick={() => {
              setTab('devices');
              setActiveSiteDeviceType(activeSiteDeviceType, true);
            }}
            className={`h-7 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'devices'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Thiết bị ({INFRA_DEVICE_CATALOG.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('cables');
              setActiveSiteCableType(activeSiteCableType, true);
            }}
            className={`h-7 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
              tab === 'cables'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Cable className="w-3.5 h-3.5" />
            <span>Tuyến cáp ({CABLE_ROUTE_CATALOG.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm camera, tủ rack, cáp quang..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary focus:outline-none focus:border-brand-500"
            />
          </div>
          {tab === 'devices' && (
            <button
              type="button"
              onClick={rotateSiteDevicePlacement}
              title="Xoay hướng đặt Camera/Thiết bị (Space)"
              className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-[11px] font-mono font-bold text-ink-primary flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RotateCw className="w-3 h-3 text-brand-400" />
              <span>{rotDeg}°</span>
            </button>
          )}
        </div>
      </div>

      {/* Catalog List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {tab === 'devices'
          ? filteredDevices.map((d) => {
              const active = activeTool === 'site_device' && activeSiteDeviceType === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setActiveSiteDeviceType(d.id, true)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer space-y-1 ${
                    active
                      ? 'border-brand-500 bg-brand-600/15 shadow-xs'
                      : 'border-surface-border bg-surface-elevated/50 hover:border-brand-500/50 hover:bg-surface-elevated'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/40"
                        style={{ backgroundColor: d.color }}
                      />
                      <span className="text-xs font-bold text-ink-primary truncate">{d.name}</span>
                    </div>
                    <span className="text-[10px] font-mono font-bold text-emerald-400 shrink-0">
                      {formatVND(d.defaultPriceVnd)}
                    </span>
                  </div>
                  <p className="text-[10px] text-ink-muted leading-snug">{d.description}</p>
                </button>
              );
            })
          : filteredCables.map((c) => {
              const active = activeTool === 'site_cable' && activeSiteCableType === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveSiteCableType(c.id, true)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                    active
                      ? 'border-brand-500 bg-brand-600/15 shadow-xs'
                      : 'border-surface-border bg-surface-elevated/50 hover:border-brand-500/50 hover:bg-surface-elevated'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-6 h-1 rounded-full shrink-0"
                        style={{
                          backgroundColor: c.color,
                          borderTop: c.dash ? `2px dashed ${c.color}` : undefined,
                        }}
                      />
                      <span className="text-xs font-bold text-ink-primary truncate">{c.name}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-ink-muted">Dự phòng +{c.defaultSlackPercent}%</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {formatVND(c.defaultPricePerMeter)}/m
                    </span>
                  </div>
                  <p className="text-[10px] text-ink-muted leading-snug">{c.description}</p>
                </button>
              );
            })}
      </div>

      {/* Hint Footer */}
      <div className="p-2.5 border-t border-surface-border bg-surface-elevated/40 text-[10px] text-ink-muted leading-relaxed">
        {tab === 'devices'
          ? 'Chọn thiết bị rồi chạm lên Tổng mặt bằng 2D để đặt. Nhấn Space để xoay góc Camera.'
          : 'Chạm từng điểm để kéo tuyến cáp (tự bắt điểm vào Hố ga & Tủ Rack). Nhấp đúp hoặc nhấn Enter để hoàn tất.'}
      </div>
    </aside>
  );
};
