import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Armchair,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bluetooth,
  Building2,
  Cable,
  Columns3,
  Cpu,
  DoorOpen,
  Fence,
  Grid2x2,
  Grid3x3,
  Hand,
  ImagePlus,
  Layers,
  LayoutGrid,
  MapPin,
  Mic,
  MousePointer2,
  PenTool,
  Route,
  Ruler,
  ScanLine,
  Square,
  X,
} from 'lucide-react';
import { useKuboStore, type EditorTool } from '../store/useKuboStore';

interface ToolDef {
  id: EditorTool;
  label: string;
  short: string;
  shortcut: string;
  icon: React.ReactNode;
}

const TOOL_GROUPS: Array<{ name: string; items: ToolDef[] }> = [
  {
    name: 'Điều hướng',
    items: [
      { id: 'select', label: 'Chọn & Chỉnh sửa', short: 'Chọn', shortcut: 'V', icon: <MousePointer2 className="w-4 h-4" /> },
      { id: 'pan', label: 'Di chuyển mặt bằng', short: 'Kéo', shortcut: 'H', icon: <Hand className="w-4 h-4" /> },
    ],
  },
  {
    name: 'Dựng hình',
    items: [
      { id: 'wall', label: 'Vẽ tường liên tiếp', short: 'Tường', shortcut: 'W', icon: <PenTool className="w-4 h-4" /> },
      { id: 'room', label: 'Vẽ phòng chữ nhật (4 tường)', short: 'Phòng', shortcut: 'R', icon: <Square className="w-4 h-4" /> },
      { id: 'door', label: 'Đặt Cửa đi lên tường', short: 'Cửa đi', shortcut: 'D', icon: <DoorOpen className="w-4 h-4" /> },
      { id: 'window', label: 'Đặt Cửa sổ lên tường', short: 'Cửa sổ', shortcut: 'N', icon: <Grid2x2 className="w-4 h-4" /> },
      { id: 'ceiling', label: 'Tạo Trần 3D / Mái kho cho phòng & cả tầng', short: 'Trần', shortcut: 'C', icon: <Layers className="w-4 h-4" /> },
      { id: 'raised_floor', label: 'Vẽ Sàn nâng kỹ thuật 600×600 (Chữ nhật / Đa giác / Phủ phòng)', short: 'Sàn nâng', shortcut: 'G', icon: <Grid3x3 className="w-4 h-4" /> },
      { id: 'structure', label: 'Đặt Cột / Dầm / Hộp kỹ thuật', short: 'Kết cấu', shortcut: 'S', icon: <Columns3 className="w-4 h-4" /> },
      { id: 'cable_tray', label: 'Vẽ Máng lưới ELV / Máng điện 3D trong phòng', short: 'Máng cáp', shortcut: 'T', icon: <Cable className="w-4 h-4" /> },
      { id: 'furniture', label: 'Thư viện Thiết bị Server / MEP & Nội thất 3D', short: 'Thiết bị', shortcut: 'F', icon: <Armchair className="w-4 h-4" /> },
    ],
  },
  {
    name: 'Khảo sát',
    items: [
      { id: 'measure', label: 'Thước đo khoảng cách 2 điểm', short: 'Đo', shortcut: 'M', icon: <Ruler className="w-4 h-4" /> },
      { id: 'pin', label: 'Ghim hiện trường (MEP / Lỗi)', short: 'Ghim', shortcut: 'P', icon: <MapPin className="w-4 h-4" /> },
    ],
  },
];

const SITE_TOOL_GROUPS: Array<{ name: string; items: ToolDef[] }> = [
  {
    name: 'Điều hướng',
    items: [
      { id: 'select', label: 'Chọn & Chỉnh sửa trên Tổng mặt bằng', short: 'Chọn', shortcut: 'V', icon: <MousePointer2 className="w-4 h-4" /> },
      { id: 'pan', label: 'Di chuyển Tổng mặt bằng', short: 'Kéo', shortcut: 'H', icon: <Hand className="w-4 h-4" /> },
    ],
  },
  {
    name: 'Phân khu & ELV',
    items: [
      { id: 'site_zone', label: 'Vẽ Hạng mục / Tòa nhà / Nhà kho (Chữ nhật hoặc Đa giác)', short: 'Nhà/Kho', shortcut: 'B', icon: <Building2 className="w-4 h-4" /> },
      { id: 'site_road', label: 'Vẽ Đường nội bộ / Lối xe chạy', short: 'Đường', shortcut: 'R', icon: <Route className="w-4 h-4" /> },
      { id: 'site_fence', label: 'Vẽ Tường rào / Ranh giới khu đất', short: 'Ranh giới', shortcut: 'F', icon: <Fence className="w-4 h-4" /> },
      { id: 'site_device', label: 'Đặt Thiết bị ELV (Camera / Tủ Rack / Cảm biến / Hố ga)', short: 'Thiết bị', shortcut: 'E', icon: <Cpu className="w-4 h-4" /> },
      { id: 'site_cable', label: 'Vẽ Tuyến cáp quang / CAT6 / Điều khiển tự tính mét', short: 'Tuyến cáp', shortcut: 'L', icon: <Cable className="w-4 h-4" /> },
    ],
  },
  {
    name: 'Khảo sát',
    items: [
      { id: 'measure', label: 'Thước đo khoảng cách 2 điểm (m)', short: 'Đo', shortcut: 'M', icon: <Ruler className="w-4 h-4" /> },
      { id: 'pin', label: 'Ghim hiện trường khu vực', short: 'Ghim', shortcut: 'P', icon: <MapPin className="w-4 h-4" /> },
    ],
  },
];

const FLAT_MOBILE_TOOLS: ToolDef[] = TOOL_GROUPS.flatMap((g) => g.items);
const PRIMARY_MOBILE_TOOL_IDS: EditorTool[] = ['select', 'wall', 'room', 'furniture'];
const PRIMARY_MOBILE_TOOLS: ToolDef[] = PRIMARY_MOBILE_TOOL_IDS.map(
  (id) => FLAT_MOBILE_TOOLS.find((t) => t.id === id)!
);

export const ToolPalette: React.FC = () => {
  const {
    workspaceScope,
    activeTool,
    setActiveTool,
    furniturePanelOpen,
    setFurniturePanelOpen,
    siteInfraPanelOpen,
    setSiteInfraPanelOpen,
    setSiteUnderlayModalOpen,
    laserPanelOpen,
    setLaserPanelOpen,
    setScanModalOpen,
    setVoiceModalOpen,
    addWallByLaser,
    displayUnit,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      workspaceScope: s.workspaceScope,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      furniturePanelOpen: s.furniturePanelOpen,
      setFurniturePanelOpen: s.setFurniturePanelOpen,
      siteInfraPanelOpen: s.siteInfraPanelOpen,
      setSiteInfraPanelOpen: s.setSiteInfraPanelOpen,
      setSiteUnderlayModalOpen: s.setSiteUnderlayModalOpen,
      laserPanelOpen: s.laserPanelOpen,
      setLaserPanelOpen: s.setLaserPanelOpen,
      setScanModalOpen: s.setScanModalOpen,
      setVoiceModalOpen: s.setVoiceModalOpen,
      addWallByLaser: s.addWallByLaser,
      displayUnit: s.project.displayUnit,
      showToast: s.showToast,
    }))
  );

  const isSiteMode = workspaceScope === 'site';
  const activeToolGroups = isSiteMode ? SITE_TOOL_GROUPS : TOOL_GROUPS;

  const handleSelectTool = (toolId: EditorTool) => {
    if (toolId === 'furniture') {
      const nextOpen = activeTool === 'furniture' ? !furniturePanelOpen : true;
      setFurniturePanelOpen(nextOpen);
      setActiveTool('furniture');
      return;
    }
    if (toolId === 'site_device' || toolId === 'site_cable') {
      const nextOpen = activeTool === toolId ? !siteInfraPanelOpen : true;
      setSiteInfraPanelOpen(nextOpen);
      setActiveTool(toolId);
      return;
    }
    setActiveTool(toolId);
  };

  const [wallLengthInput, setWallLengthInput] = useState(displayUnit === 'mm' ? '4000' : '4.0');
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const prevUnitRef = useRef(displayUnit);

  useEffect(() => {
    if (prevUnitRef.current === displayUnit) return;
    const prevUnit = prevUnitRef.current;
    prevUnitRef.current = displayUnit;
    setWallLengthInput((prev) => {
      const n = parseFloat(prev);
      if (!Number.isFinite(n) || n <= 0) {
        return displayUnit === 'mm' ? '4000' : '4.0';
      }
      if (prevUnit === 'm' && displayUnit === 'mm') {
        return String(Math.round(n * 1000));
      }
      if (prevUnit === 'mm' && displayUnit === 'm') {
        return String(Number((n / 1000).toFixed(3)));
      }
      return prev;
    });
  }, [displayUnit]);

  const handleAddWallByDirection = (dir: 'N' | 'E' | 'S' | 'W') => {
    const raw = parseFloat(wallLengthInput);
    if (!Number.isFinite(raw) || raw <= 0) return;
    const meters = displayUnit === 'mm' ? raw / 1000 : raw;
    if (meters < 0.2 || meters > 100) {
      showToast(
        displayUnit === 'mm'
          ? 'Chiều dài tường hợp lệ từ 200 mm đến 100000 mm.'
          : 'Chiều dài tường hợp lệ từ 0.2 m đến 100 m.'
      );
      return;
    }
    addWallByLaser(dir, meters);
  };

  const activeSecondaryTool = FLAT_MOBILE_TOOLS.find(
    (t) => t.id === activeTool && !PRIMARY_MOBILE_TOOL_IDS.includes(t.id)
  );

  return (
    <>
      {/* Desktop & Tablet Left Vertical Studio Tool Rail */}
      <aside className="hidden md:flex flex-col border-r border-surface-border bg-surface-panel/95 z-20 select-none w-[74px] shrink-0 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-2 px-1.5 flex flex-col items-center gap-1">
          {activeToolGroups.map((group, gIdx) => (
            <React.Fragment key={group.name}>
              {gIdx > 0 && <div className="w-7 h-px bg-surface-border my-1.5 shrink-0" />}
              <div className="flex flex-col items-center gap-0.5 w-full">
                {group.items.map((tool) => {
                  const active = activeTool === tool.id;
                  const isLibOpen =
                    (tool.id === 'furniture' && furniturePanelOpen) ||
                    ((tool.id === 'site_device' || tool.id === 'site_cable') &&
                      siteInfraPanelOpen &&
                      active);
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => handleSelectTool(tool.id)}
                      title={`${tool.label} (${tool.shortcut})`}
                      className={`w-14 h-11 rounded-xl flex flex-col items-center justify-center gap-1 shrink-0 transition-all duration-150 active:scale-95 cursor-pointer ${
                        active || isLibOpen
                          ? 'bg-brand-600 text-white shadow-sm'
                          : 'text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary'
                      }`}
                    >
                      {tool.icon}
                      <span className="text-[10px] font-medium leading-none">{tool.short}</span>
                    </button>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>

        {/* Pinned Bottom Dock: Calm Quick Field Capture */}
        <div className="shrink-0 flex flex-col items-center gap-1 w-full py-2 px-1.5 border-t border-surface-border bg-surface-panel">
          {isSiteMode ? (
            <>
              <button
                type="button"
                onClick={() => setSiteUnderlayModalOpen(true)}
                title="Nạp nền Tổng mặt bằng khu vực (.PNG / .JPG / AutoCAD .DWG / .DXF)"
                className="w-14 h-11 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-95 cursor-pointer text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated"
              >
                <ImagePlus className="w-4 h-4 text-emerald-400" />
                <span className="text-[10px] font-medium leading-none">Nền Khu</span>
              </button>
              <button
                type="button"
                onClick={() => setVoiceModalOpen(true)}
                title="Ghi chú Giọng nói AI Hiện trường (Voice-to-Pin)"
                className="w-14 h-11 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-95 cursor-pointer text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated"
              >
                <Mic className="w-4 h-4 text-rose-400" />
                <span className="text-[10px] font-medium leading-none">Giọng nói</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setScanModalOpen(true)}
                title="Quét Camera 3D / Nhập file LiDAR RoomPlan (.json)"
                className="w-14 h-10 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-95 cursor-pointer text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated"
              >
                <ScanLine className="w-4 h-4 text-emerald-400" />
                <span className="text-[10px] font-medium leading-none">Quét 3D</span>
              </button>

              <button
                type="button"
                onClick={() => setLaserPanelOpen(!laserPanelOpen)}
                title="Nhập kích thước từng cạnh tường (Hỗ trợ thước Laser)"
                className={`w-14 h-10 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-95 cursor-pointer ${
                  laserPanelOpen
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated'
                }`}
              >
                <Bluetooth className={`w-4 h-4 ${laserPanelOpen ? 'text-white' : 'text-amber-400'}`} />
                <span className="text-[10px] font-medium leading-none">Nhập số</span>
              </button>

              <button
                type="button"
                onClick={() => setVoiceModalOpen(true)}
                title="Ghi chú Giọng nói AI Hiện trường (Voice-to-Pin)"
                className="w-14 h-10 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 active:scale-95 cursor-pointer text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated"
              >
                <Mic className="w-4 h-4 text-rose-400" />
                <span className="text-[10px] font-medium leading-none">Giọng nói</span>
              </button>
            </>
          )}
        </div>
      </aside>

      {/* Mobile Fixed 6-Slot Bottom Dock (100% fits 320px–767px with ZERO cut-off buttons + "Thêm" opens all 12 tools) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 min-h-16 pb-safe border-t border-surface-border bg-surface-panel/96 backdrop-blur-md shadow-[0_-4px_20px_rgba(2,6,23,0.28)] px-1.5 py-1.5 grid grid-cols-6 gap-1 z-30 select-none">
        {PRIMARY_MOBILE_TOOLS.map((tool) => {
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                handleSelectTool(tool.id);
              }}
              className={`min-h-[48px] px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-95 cursor-pointer ${
                active || (tool.id === 'furniture' && furniturePanelOpen)
                  ? tool.id === 'furniture'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'bg-brand-600 text-white shadow-sm'
                  : 'text-ink-secondary active:bg-surface-elevated'
              }`}
            >
              {tool.icon}
              <span className="text-[10px] font-medium leading-none truncate max-w-full">
                {tool.short}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setMobileToolsOpen(false);
            setScanModalOpen(true);
          }}
          className="min-h-[48px] px-0.5 rounded-xl flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all cursor-pointer text-emerald-500 bg-emerald-500/12 border border-emerald-500/25"
        >
          <ScanLine className="w-4 h-4" />
          <span className="text-[9.5px] sm:text-[10px] font-semibold leading-none whitespace-nowrap">Quét 3D</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileToolsOpen((v) => !v)}
          className={`relative min-h-[48px] px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all cursor-pointer border ${
            mobileToolsOpen || activeSecondaryTool || laserPanelOpen
              ? 'bg-brand-600 text-white border-brand-500 shadow-sm'
              : 'text-ink-secondary bg-surface-elevated/70 border-surface-border'
          }`}
        >
          {activeSecondaryTool ? activeSecondaryTool.icon : <LayoutGrid className="w-4 h-4" />}
          <span className="text-[10px] font-semibold leading-none truncate max-w-full">
            {activeSecondaryTool ? activeSecondaryTool.short : 'Công cụ'}
          </span>
        </button>
      </nav>

      {/* Mobile Full 12-Tool Grid Sheet (all CAD tools + Laser input cleanly organized with zero cutoff) */}
      {mobileToolsOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-xs kubo-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileToolsOpen(false);
          }}
        >
          <div className="w-full max-h-[85dvh] overflow-y-auto rounded-t-3xl border-t border-surface-border bg-surface-panel pb-safe shadow-kubo-float p-4 space-y-3.5 kubo-slide-up">
            <div className="flex justify-center -mt-1.5">
              <div className="w-10 h-1 rounded-full bg-surface-border" />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                <LayoutGrid className="w-4 h-4 text-brand-500" />
                Tất cả công cụ khảo sát & vẽ CAD
              </span>
              <button
                type="button"
                onClick={() => setMobileToolsOpen(false)}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {FLAT_MOBILE_TOOLS.map((tool) => {
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      handleSelectTool(tool.id);
                      setMobileToolsOpen(false);
                    }}
                    className={`min-h-[58px] p-2 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all active:scale-95 cursor-pointer ${
                      active
                        ? tool.id === 'furniture'
                          ? 'bg-violet-600 text-white border-violet-500 shadow-sm'
                          : 'bg-brand-600 text-white border-brand-500 shadow-sm'
                        : 'bg-surface-elevated/80 border-surface-border text-ink-primary hover:border-brand-500/60'
                    }`}
                  >
                    {tool.icon}
                    <span className="text-[11px] font-semibold leading-tight text-center">
                      {tool.short}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  setScanModalOpen(true);
                }}
                className="min-h-[58px] p-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 text-emerald-400 flex flex-col items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span className="text-[11px] font-semibold leading-tight text-center">Quét 3D</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  setLaserPanelOpen(!laserPanelOpen);
                }}
                className={`min-h-[58px] p-2 rounded-xl border flex flex-col items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer ${
                  laserPanelOpen
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'border-amber-500/35 bg-amber-500/12 text-amber-400'
                }`}
              >
                <Bluetooth className="w-4 h-4" />
                <span className="text-[11px] font-semibold leading-tight text-center">Nhập số</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Directional Precision Wall Length Input Popover (Manual / Laser Meter readout) */}
      {laserPanelOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 z-30 bg-black/35"
            onClick={() => setLaserPanelOpen(false)}
          />
          <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:left-3 md:left-[84px] md:bottom-4 sm:w-80 rounded-2xl border border-amber-500/40 bg-surface-panel/98 backdrop-blur-md shadow-kubo-float p-4 z-40 kubo-slide-up md:kubo-pop-in">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
              <Bluetooth className="w-4 h-4 text-amber-500" />
              Nhập kích thước tường theo hướng
            </span>
            <button
              type="button"
              onClick={() => setLaserPanelOpen(false)}
              className="p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[11px] text-ink-muted mb-3 leading-relaxed">
            Nhập chiều dài đo từ thước mét / thước Laser rồi chọn hướng để dựng nối tiếp đoạn tường chuẩn từng milimet.
          </p>

          <div className="flex items-center gap-2 mb-3">
            <input
              type="number"
              step={displayUnit === 'mm' ? '100' : '0.1'}
              min={displayUnit === 'mm' ? '200' : '0.2'}
              value={wallLengthInput}
              onChange={(e) => setWallLengthInput(e.target.value)}
              className="flex-1 h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary focus:outline-none focus:border-amber-500"
            />
            <span className="text-xs font-mono font-semibold text-ink-secondary w-8">
              {displayUnit}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div />
            <button
              type="button"
              onClick={() => handleAddWallByDirection('N')}
              className="h-9 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ArrowUp className="w-4 h-4" /> Lên
            </button>
            <div />
            <button
              type="button"
              onClick={() => handleAddWallByDirection('W')}
              className="h-9 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> Trái
            </button>
            <div className="h-9 rounded-lg border border-dashed border-surface-border flex items-center justify-center text-[10px] font-mono text-ink-muted">
              Dựng
            </div>
            <button
              type="button"
              onClick={() => handleAddWallByDirection('E')}
              className="h-9 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              Phải <ArrowRight className="w-4 h-4" />
            </button>
            <div />
            <button
              type="button"
              onClick={() => handleAddWallByDirection('S')}
              className="h-9 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ArrowDown className="w-4 h-4" /> Xuống
            </button>
            <div />
          </div>
          </div>
        </>
      )}
    </>
  );
};
