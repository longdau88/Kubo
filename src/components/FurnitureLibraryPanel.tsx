import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Armchair,
  Box,
  GripVertical,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  FURNITURE_CATALOG,
  FURNITURE_CATEGORIES,
  type FurnitureCatalogItem,
} from '../core/furniture/furnitureCatalog';
import type { FurnitureCategory } from '../core/schema/kuboSchema';
import { formatVND } from '../core/boq/boqEngine';

export const FURNITURE_DRAG_MIME = 'application/x-kubo-furniture';
export const CUSTOM_MODEL_DRAG_MIME = 'application/x-kubo-custom-model';

function renderFurnitureMiniGlyph(item: FurnitureCatalogItem): React.ReactNode {
  const c = item.defaultColor;
  switch (item.presetId) {
    case 'sofa_3':
    case 'sofa_l':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="3" y="4" width="34" height="6" rx="2" fill={c} opacity="0.85" />
          <rect x="3" y="10" width="34" height="12" rx="2" fill={c} opacity="0.55" stroke={c} strokeWidth="1.5" />
          {item.presetId === 'sofa_l' && (
            <rect x="24" y="18" width="13" height="8" rx="1.5" fill={c} opacity="0.65" stroke={c} strokeWidth="1.2" />
          )}
        </svg>
      );
    case 'bed_queen':
    case 'bed_single':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="6" y="3" width="28" height="22" rx="2.5" fill={c} opacity="0.45" stroke={c} strokeWidth="1.5" />
          <rect x="9" y="5" width={item.presetId === 'bed_queen' ? 10 : 22} height="5" rx="1.5" fill="#F8FAFC" />
          {item.presetId === 'bed_queen' && <rect x="21" y="5" width="10" height="5" rx="1.5" fill="#F8FAFC" />}
          <line x1="6" y1="13" x2="34" y2="13" stroke="#F8FAFC" strokeWidth="1.5" opacity="0.7" />
        </svg>
      );
    case 'kitchen_counter':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="2" y="7" width="36" height="14" rx="2" fill={c} opacity="0.4" stroke={c} strokeWidth="1.5" />
          <rect x="6" y="10" width="10" height="8" rx="1" fill="#64748B" />
          <circle cx="28" cy="12" r="2.2" fill="#334155" />
          <circle cx="33" cy="12" r="2.2" fill="#334155" />
          <circle cx="28" cy="16.5" r="2.2" fill="#334155" />
          <circle cx="33" cy="16.5" r="2.2" fill="#334155" />
        </svg>
      );
    case 'dining_table':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="7" y="8" width="26" height="12" rx="2" fill={c} opacity="0.75" />
          {[11, 20, 29].map((cx) => (
            <React.Fragment key={cx}>
              <rect x={cx - 2.5} y="3" width="5" height="3.5" rx="1" fill={c} opacity="0.45" />
              <rect x={cx - 2.5} y="21.5" width="5" height="3.5" rx="1" fill={c} opacity="0.45" />
            </React.Fragment>
          ))}
        </svg>
      );
    case 'stair_straight':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="5" y="4" width="30" height="20" rx="1.5" fill={c} opacity="0.25" stroke={c} strokeWidth="1.5" />
          {[10, 15, 20, 25, 30].map((x) => (
            <line key={x} x1={x} y1="4" x2={x} y2="24" stroke={c} strokeWidth="1.3" />
          ))}
          <path d="M9 14 H31 M27 10 L31 14 L27 18" fill="none" stroke="#38BDF8" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'server_rack_42u':
    case 'server_rack_27u':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="11" y="3" width="18" height="22" rx="2" fill={c} opacity="0.35" stroke={c} strokeWidth="1.6" />
          {[7, 11, 15, 19].map((y) => (
            <line key={y} x1="14" y1={y} x2="26" y2={y} stroke="#F8FAFC" strokeWidth="1.2" opacity="0.75" />
          ))}
          <circle cx="25" cy="7" r="1.3" fill="#10B981" />
          <circle cx="25" cy="11" r="1.3" fill="#38BDF8" />
        </svg>
      );
    case 'ups_cabinet':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="13" y="3" width="14" height="22" rx="2" fill={c} opacity="0.4" stroke={c} strokeWidth="1.6" />
          <rect x="16" y="6" width="8" height="4" rx="1" fill="#38BDF8" />
          <path d="M21 13 L18 18 H21 L19 22" fill="none" stroke="#FDE047" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'electrical_panel':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="9" y="4" width="22" height="20" rx="2" fill={c} opacity="0.38" stroke={c} strokeWidth="1.6" />
          <circle cx="15" cy="8.5" r="1.5" fill="#EF4444" />
          <circle cx="20" cy="8.5" r="1.5" fill="#F59E0B" />
          <circle cx="25" cy="8.5" r="1.5" fill="#10B981" />
          <path d="M21 13 L17.5 18 H21 L19 22" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'ac_server':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="4" y="7" width="32" height="12" rx="2.5" fill={c} opacity="0.35" stroke={c} strokeWidth="1.5" />
          <line x1="8" y1="15" x2="32" y2="15" stroke="#F8FAFC" strokeWidth="1.6" />
          <path d="M12 21 L10 25 M20 21 L20 25 M28 21 L30 25" stroke="#38BDF8" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'raised_floor_step':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="5" y="7" width="30" height="14" rx="2" fill={c} opacity="0.4" stroke={c} strokeWidth="1.6" />
          <line x1="5" y1="11" x2="35" y2="11" stroke="#F8FAFC" strokeWidth="1.2" opacity="0.7" />
          <text x="20" y="18.5" textAnchor="middle" fill="#F8FAFC" fontSize="6.5" fontWeight="bold">+150</text>
        </svg>
      );
    case 'battery_cabinet':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="10" y="4" width="20" height="20" rx="2" fill={c} opacity="0.35" stroke={c} strokeWidth="1.6" />
          <line x1="14" y1="11" x2="26" y2="11" stroke="#FDE047" strokeWidth="1.8" />
          <line x1="17" y1="16" x2="23" y2="16" stroke="#FDE047" strokeWidth="2.4" />
        </svg>
      );
    case 'lioa_stabilizer':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="11" y="4" width="18" height="20" rx="2" fill={c} opacity="0.38" stroke={c} strokeWidth="1.6" />
          <circle cx="17" cy="10" r="2.2" fill="#F8FAFC" />
          <circle cx="23" cy="10" r="2.2" fill="#F8FAFC" />
          <rect x="14" y="16" width="12" height="4" rx="1" fill="#1E293B" />
        </svg>
      );
    case 'vertical_cable_ladder':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <line x1="13" y1="3" x2="13" y2="25" stroke={c} strokeWidth="2.2" />
          <line x1="27" y1="3" x2="27" y2="25" stroke={c} strokeWidth="2.2" />
          {[7, 12, 17, 22].map((y) => (
            <line key={y} x1="13" y1={y} x2="27" y2={y} stroke="#F8FAFC" strokeWidth="1.4" opacity="0.8" />
          ))}
          <rect x="10" y="10" width="20" height="4" fill="#EF4444" opacity="0.55" />
        </svg>
      );
    case 'plc_fire_panel':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="9" y="5" width="22" height="18" rx="2" fill={c} opacity="0.35" stroke={c} strokeWidth="1.6" />
          <circle cx="16" cy="14" r="2.5" fill="#EF4444" />
          <rect x="21" y="10" width="7" height="8" rx="1" fill="#38BDF8" opacity="0.8" />
        </svg>
      );
    case 'floor_grommet':
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="8" y="8" width="24" height="12" rx="2" fill={c} opacity="0.4" stroke={c} strokeWidth="1.5" />
          <line x1="11" y1="14" x2="29" y2="14" stroke="#F8FAFC" strokeWidth="2" strokeDasharray="2 2" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 40 28" className="w-9 h-7">
          <rect x="7" y="5" width="26" height="18" rx="3" fill={c} opacity="0.5" stroke={c} strokeWidth="1.5" />
          <circle cx="20" cy="14" r="3.5" fill="#F8FAFC" opacity="0.7" />
        </svg>
      );
  }
}

export const FurnitureLibraryPanel: React.FC = () => {
  const {
    customModels: rawCustomModels,
    furniturePanelOpen,
    setFurniturePanelOpen,
    setImportModelModalOpen,
    activeTool,
    activeFurniturePresetId,
    activeCustomModelId,
    setActiveFurniturePreset,
    setActiveCustomModel,
    removeCustomModelFromLibrary,
    furniturePlaceRotation,
    rotateFurniturePlacement,
  } = useKuboStore(
    useShallow((s) => ({
      customModels: s.project.customModels,
      furniturePanelOpen: s.furniturePanelOpen,
      setFurniturePanelOpen: s.setFurniturePanelOpen,
      setImportModelModalOpen: s.setImportModelModalOpen,
      activeTool: s.activeTool,
      activeFurniturePresetId: s.activeFurniturePresetId,
      activeCustomModelId: s.activeCustomModelId,
      setActiveFurniturePreset: s.setActiveFurniturePreset,
      setActiveCustomModel: s.setActiveCustomModel,
      removeCustomModelFromLibrary: s.removeCustomModelFromLibrary,
      furniturePlaceRotation: s.furniturePlaceRotation,
      rotateFurniturePlacement: s.rotateFurniturePlacement,
    }))
  );

  const [category, setCategory] = useState<'all' | 'custom' | FurnitureCategory>('all');
  const [query, setQuery] = useState('');

  const customModels = rawCustomModels ?? [];

  const filteredCustomModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customModels.filter((asset) => {
      if (category !== 'all' && category !== 'custom' && asset.category !== category) return false;
      if (!q) return true;
      return asset.name.toLowerCase().includes(q) || asset.fileName.toLowerCase().includes(q);
    });
  }, [customModels, category, query]);

  const filteredBuiltInItems = useMemo(() => {
    if (category === 'custom') return [];
    const q = query.trim().toLowerCase();
    return FURNITURE_CATALOG.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.shortName.toLowerCase().includes(q);
    });
  }, [category, query]);

  if (!furniturePanelOpen) return null;

  const rotDeg = Math.round(((furniturePlaceRotation * 180) / Math.PI) % 360);

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-end bg-black/50 backdrop-blur-xs md:static md:inset-auto md:z-20 md:bg-transparent md:backdrop-blur-none md:flex md:h-full md:shrink-0 kubo-fade-in md:animate-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) setFurniturePanelOpen(false);
      }}
    >
      <aside className="w-full h-[74dvh] pb-safe md:pb-0 md:h-full md:w-[292px] xl:w-[308px] shrink-0 rounded-t-3xl md:rounded-none border-t md:border-t-0 md:border-r border-surface-border bg-surface-panel shadow-kubo-float md:shadow-none flex flex-col overflow-hidden select-none kubo-slide-up md:animate-none">
        {/* Mobile Bottom-Sheet Grab Handle */}
        <div className="md:hidden flex justify-center pt-2 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-surface-border" />
        </div>
        {/* Header */}
      <div className="px-3 py-2.5 border-b border-surface-border flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Armchair className="w-4 h-4 text-violet-500 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-ink-primary truncate">Thiết bị Server/MEP & Nội thất 3D</h3>
            <p className="text-[10px] text-ink-muted truncate">Tủ Rack 42U, UPS, ĐH, Nội thất hoặc Import 3D</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setFurniturePanelOpen(false)}
          className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          title="Đóng thư viện nội thất"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Prominent Import AutoCAD / 3D Model Button */}
      <div className="px-2.5 pt-2.5 pb-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setImportModelModalOpen(true)}
          className="w-full h-9 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-brand-600 hover:from-violet-700 hover:to-brand-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-all"
        >
          <Upload className="w-3.5 h-3.5 shrink-0" />
          <span>Import Ảnh 3D / AutoCAD (.DWG / .DXF) / .GLB</span>
        </button>
      </div>

      {/* Search + Placement Rotation Control */}
      <div className="p-2.5 pt-1 border-b border-surface-border space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm Rack 42U, UPS, ĐH, sofa..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-violet-500"
            />
          </div>
          <button
            type="button"
            onClick={rotateFurniturePlacement}
            title="Xoay hướng đặt nội thất 90° (Phím Space)"
            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-violet-500 text-xs font-mono font-semibold text-ink-primary flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5 text-violet-500" />
            <span>{rotDeg}°</span>
          </button>
        </div>

        {/* Category Pills including "Dự án (Custom 3D)" */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              category === 'all'
                ? 'bg-violet-600 text-white'
                : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
            }`}
          >
            Tất cả ({FURNITURE_CATALOG.length + customModels.length})
          </button>
          <button
            type="button"
            onClick={() => setCategory('custom')}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors flex items-center gap-1 ${
              category === 'custom'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-500/12 text-emerald-500 hover:bg-emerald-500/20'
            }`}
          >
            <Box className="w-3 h-3" />
            <span>Thư viện dự án ({customModels.length})</span>
          </button>
          {FURNITURE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`px-2 py-1 rounded-md text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                category === cat.id
                  ? 'bg-violet-600 text-white'
                  : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Library Content */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {/* Section 1: Project Custom Imported 3D Models */}
        {(filteredCustomModels.length > 0 || category === 'custom') && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1">
                <Box className="w-3 h-3" />
                Mô hình 3D của dự án ({filteredCustomModels.length})
              </span>
            </div>

            {filteredCustomModels.length === 0 ? (
              <div className="rounded-xl border border-dashed border-surface-border p-4 text-center space-y-2">
                <Box className="w-6 h-6 text-ink-muted mx-auto" />
                <div className="text-[11px] text-ink-muted leading-relaxed">
                  Chưa có mô hình 3D / AutoCAD nào được import vào dự án này. Nhấn <strong>Import AutoCAD (.DWG / .DXF) / 3D</strong> ở trên để thêm file <code>.DWG / .DXF / .GLB / .OBJ / .STL / .FBX / .SVG</code>.
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 gap-2">
                {filteredCustomModels.map((asset) => {
                  const isSelectedAsset =
                    activeTool === 'furniture' &&
                    activeFurniturePresetId === 'custom_model' &&
                    activeCustomModelId === asset.id;
                  return (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(CUSTOM_MODEL_DRAG_MIME, asset.id);
                        e.dataTransfer.setData('text/plain', `custom:${asset.id}`);
                        e.dataTransfer.effectAllowed = 'copy';
                        setActiveCustomModel(asset.id, false);
                      }}
                      onClick={() => setActiveCustomModel(asset.id, true)}
                      title={`Kéo-thả hoặc nhấn để đặt mô hình 3D "${asset.name}" (${asset.width}×${asset.depth}×${asset.height}m)`}
                      className={`group relative rounded-xl border p-2 flex flex-col gap-1.5 cursor-grab active:cursor-grabbing transition-all ${
                        isSelectedAsset
                          ? 'border-emerald-500 bg-emerald-500/12 ring-1 ring-emerald-500/40'
                          : 'border-emerald-500/30 bg-surface-elevated/80 hover:border-emerald-500'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCustomModelFromLibrary(asset.id);
                        }}
                        title="Xóa khỏi Thư viện dự án"
                        className="absolute top-1.5 right-1.5 p-1 rounded-md bg-surface-panel/85 text-ink-muted hover:bg-rose-600 hover:text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>

                      <div className="h-14 rounded-lg bg-slate-900/80 border border-surface-border/70 flex items-center justify-center overflow-hidden relative">
                        {asset.thumbnailDataUrl ? (
                          <img
                            src={asset.thumbnailDataUrl}
                            alt={asset.name}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        ) : (
                          <Box className="w-6 h-6 text-emerald-400" />
                        )}
                        <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded bg-black/70 text-[8px] font-mono font-bold uppercase text-emerald-300">
                          {asset.format}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-ink-primary truncate leading-tight">
                          {asset.name}
                        </div>
                        <div className="text-[10px] font-mono text-ink-muted mt-0.5">
                          {asset.width.toFixed(2)}×{asset.depth.toFixed(2)}×{asset.height.toFixed(2)}m
                        </div>
                        <div className="text-[10px] font-mono text-emerald-500 font-semibold mt-0.5">
                          {formatVND(asset.defaultPrice)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 2: Built-in Parametric 3D Furniture Catalog */}
        {filteredBuiltInItems.length > 0 && (
          <div className="space-y-2">
            {filteredCustomModels.length > 0 && (
              <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                Thư viện có sẵn ({filteredBuiltInItems.length})
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {filteredBuiltInItems.map((item) => {
                const isSelectedPreset =
                  activeTool === 'furniture' && activeFurniturePresetId === item.presetId;
                return (
                  <div
                    key={item.presetId}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(FURNITURE_DRAG_MIME, item.presetId);
                      e.dataTransfer.setData('text/plain', item.presetId);
                      e.dataTransfer.effectAllowed = 'copy';
                      setActiveFurniturePreset(item.presetId, false);
                    }}
                    onClick={() => setActiveFurniturePreset(item.presetId, true)}
                    title={`Kéo-thả hoặc nhấn để đặt ${item.name} (${item.summary}) vào 2D/3D`}
                    className={`group rounded-xl border p-2 flex flex-col gap-1.5 cursor-grab active:cursor-grabbing transition-all ${
                      isSelectedPreset
                        ? 'border-violet-500 bg-violet-500/12 ring-1 ring-violet-500/40'
                        : 'border-surface-border bg-surface-elevated/70 hover:border-violet-500/60 hover:bg-surface-elevated'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-8 rounded-lg bg-surface-panel/80 border border-surface-border/70 flex items-center justify-center">
                        {renderFurnitureMiniGlyph(item)}
                      </div>
                      <GripVertical className="w-3.5 h-3.5 text-ink-muted opacity-50 group-hover:opacity-100" />
                    </div>

                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-ink-primary truncate leading-tight">
                        {item.shortName}
                      </div>
                      <div className="text-[10px] font-mono text-ink-muted mt-0.5">{item.summary}</div>
                      <div className="text-[10px] font-mono text-emerald-500 font-semibold mt-0.5">
                        {formatVND(item.defaultPrice)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer Tip */}
      <div className="px-3 py-2 border-t border-surface-border bg-surface-elevated/50 text-[10px] text-ink-muted flex items-center gap-1.5 shrink-0">
        <Sparkles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
        <span>Kéo thả vào 2D/3D hoặc chọn món rồi chạm sàn để đặt. Space để xoay 90°.</span>
      </div>
    </aside>
    </div>
  );
};
