import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import type { CableTrayPreset } from '../core/mep/cableTrayCatalog';
import type { CableTrayType } from '../core/schema/kuboSchema';

type PresetGroupTab = 'base' | 'standard' | 'elv_mesh' | 'custom';

interface CableTrayPresetPickerProps {
  presets: CableTrayPreset[];
  activeType: CableTrayType;
  onSelect: (type: CableTrayType) => void;
}

function classifyPreset(preset: CableTrayPreset): PresetGroupTab {
  if (preset.type.startsWith('custom-')) return 'custom';
  if (preset.type.startsWith('elv_mesh_')) return 'elv_mesh';
  if (
    preset.type.startsWith('signal_tray_') ||
    preset.type.startsWith('branch_tray_') ||
    preset.type.startsWith('main_tray_') ||
    preset.type.startsWith('heavy_tray_')
  ) {
    return 'standard';
  }
  return 'base';
}

export const CableTrayPresetPicker: React.FC<CableTrayPresetPickerProps> = ({
  presets,
  activeType,
  onSelect,
}) => {
  const activePreset = useMemo(
    () => presets.find((p) => p.type === activeType) ?? presets[0],
    [presets, activeType]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<PresetGroupTab>(() =>
    activePreset ? classifyPreset(activePreset) : 'base'
  );
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; width: number }>({
    top: 64,
    left: 16,
    width: 360,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const grouped = useMemo(() => {
    const groups: Record<PresetGroupTab, CableTrayPreset[]> = {
      base: [],
      standard: [],
      elv_mesh: [],
      custom: [],
    };
    for (const preset of presets) {
      groups[classifyPreset(preset)].push(preset);
    }
    return groups;
  }, [presets]);

  const filteredPresets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return presets.filter((p) =>
        `${p.name} ${p.shortName} ${p.specLabel} ${p.heightRangeMm ?? ''} ${p.thicknessRangeMm ?? ''} ${p.description}`
          .toLowerCase()
          .includes(q)
      );
    }
    return grouped[tab];
  }, [grouped, presets, query, tab]);

  const updatePopoverPosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const width = Math.min(390, Math.max(280, window.innerWidth - 24));
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 340));
    setPopoverPos({ top, left, width });
  };

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePopoverPosition);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePopoverPosition);
    };
  }, [open]);

  const handleToggle = () => {
    if (!open && activePreset) {
      setTab(classifyPreset(activePreset));
      setQuery('');
      updatePopoverPosition();
    }
    setOpen((prev) => !prev);
  };

  const tabs: Array<{ id: PresetGroupTab; label: string; count: number }> = [
    { id: 'base', label: 'Cơ bản', count: grouped.base.length },
    { id: 'standard', label: 'Máng chuẩn', count: grouped.standard.length },
    { id: 'elv_mesh', label: 'Lưới ELV', count: grouped.elv_mesh.length },
    { id: 'custom', label: 'Tùy chỉnh', count: grouped.custom.length },
  ];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        title={activePreset?.description}
        className="h-6 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
      >
        <span
          className="w-2 h-2 rounded-full shrink-0 border border-white/60"
          style={{ backgroundColor: activePreset?.defaultColor ?? '#10B981' }}
        />
        <span className="max-w-[140px] truncate">{activePreset?.shortName ?? 'Máng cáp'}</span>
        <span className="font-mono opacity-90">{activePreset?.specLabel}</span>
        <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Chọn chủng loại và kích thước máng cáp"
            style={{
              position: 'fixed',
              top: popoverPos.top,
              left: popoverPos.left,
              width: popoverPos.width,
            }}
            className="z-[110] rounded-2xl border border-surface-border bg-surface-panel/98 backdrop-blur-md shadow-2xl p-2.5 space-y-2 text-ink-primary"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  autoFocus
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm kích thước, loại (vd: 200, lưới, 50×50)..."
                  className="w-full h-7 pl-7 pr-6 rounded-lg border border-surface-border bg-surface-elevated text-[11px] text-ink-primary placeholder:text-ink-muted"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Xóa tìm kiếm"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Đóng danh mục máng"
                className="h-7 w-7 rounded-lg flex items-center justify-center text-ink-muted hover:bg-surface-elevated cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {!query.trim() && (
              <div className="grid grid-cols-4 gap-1">
                {tabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`h-7 px-1.5 rounded-lg text-[10px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      tab === item.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="text-[9px] opacity-75">({item.count})</span>
                  </button>
                ))}
              </div>
            )}

            <div className="max-h-60 overflow-y-auto pr-0.5 space-y-1">
              {filteredPresets.length === 0 ? (
                <div className="py-6 text-center text-[11px] text-ink-muted">
                  {tab === 'custom' && !query.trim()
                    ? 'Chưa có loại máng tùy chỉnh. Nhấn "+ Thêm loại" để tạo mới.'
                    : 'Không tìm thấy kích thước máng phù hợp.'}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1">
                  {filteredPresets.map((preset) => {
                    const isSelected = preset.type === activeType;
                    return (
                      <button
                        key={preset.type}
                        type="button"
                        title={[
                          preset.description,
                          preset.heightRangeMm ? `Chiều cao H: ${preset.heightRangeMm} mm` : '',
                          preset.thicknessRangeMm ? `Độ dày: ${preset.thicknessRangeMm} mm` : '',
                          preset.defaultUnitPrice === 0 ? 'Chưa có đơn giá' : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                        onClick={() => {
                          onSelect(preset.type);
                          setOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600/15 border-emerald-500 text-ink-primary'
                            : 'bg-surface-elevated border-surface-border hover:border-emerald-500/60 text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: preset.defaultColor }}
                          />
                          <span className="text-[10.5px] font-bold truncate">{preset.shortName}</span>
                          <span className="ml-auto font-mono text-[10px] font-semibold text-emerald-500 shrink-0">
                            {preset.specLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[9.5px] text-ink-muted truncate">
                          {preset.thicknessRangeMm
                            ? `t ${preset.thicknessRangeMm} mm`
                            : preset.heightRangeMm
                              ? `H ${preset.heightRangeMm} mm`
                              : preset.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
