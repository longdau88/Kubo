import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bluetooth,
  DoorOpen,
  Grid2x2,
  MapPin,
  MousePointer2,
  PenTool,
  Radio,
  ScanLine,
  X,
} from 'lucide-react';
import { useKuboStore, type EditorTool } from '../store/useKuboStore';

const TOOLS: Array<{ id: EditorTool; label: string; short: string; icon: React.ReactNode; hint: string }> = [
  {
    id: 'select',
    label: 'Chọn / Kéo chỉnh',
    short: 'Chọn',
    icon: <MousePointer2 className="w-5 h-5" />,
    hint: 'Chạm tường, cửa, phòng hoặc kéo đầu tường',
  },
  {
    id: 'wall',
    label: 'Vẽ tường 2D → 3D',
    short: 'Tường',
    icon: <PenTool className="w-5 h-5" />,
    hint: 'Chạm điểm đầu & cuối để dựng tường liên tiếp',
  },
  {
    id: 'door',
    label: 'Đặt Cửa đi',
    short: 'Cửa đi',
    icon: <DoorOpen className="w-5 h-5" />,
    hint: 'Chạm vào tường để khoét ô cửa đi 3D',
  },
  {
    id: 'window',
    label: 'Đặt Cửa sổ',
    short: 'Cửa sổ',
    icon: <Grid2x2 className="w-5 h-5" />,
    hint: 'Chạm vào tường để khoét ô cửa sổ 3D',
  },
  {
    id: 'pin',
    label: 'Ghim hiện trường',
    short: 'Ghim 3D',
    icon: <MapPin className="w-5 h-5" />,
    hint: 'Gắn ghi chú MEP, vết thấm hoặc vị trí ổ điện',
  },
];

export const ToolPalette: React.FC = () => {
  const {
    activeTool,
    setActiveTool,
    laserPanelOpen,
    setLaserPanelOpen,
    setScanModalOpen,
    addWallByLaser,
    project,
  } = useKuboStore();

  const [laserLength, setLaserLength] = useState('3.6');

  const handleShoot = (dir: 'N' | 'E' | 'S' | 'W') => {
    const raw = parseFloat(laserLength);
    if (Number.isNaN(raw) || raw <= 0) return;
    const meters = project.displayUnit === 'mm' ? raw / 1000 : raw;
    addWallByLaser(dir, meters);
  };

  return (
    <>
      {/* Desktop & Tablet Left Vertical CAD Palette */}
      <aside className="hidden md:flex flex-col items-center gap-2 p-2 border-r border-surface-border bg-surface-panel z-20 select-none w-[72px] shrink-0">
        {TOOLS.map((tool) => {
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveTool(tool.id)}
              title={`${tool.label} — ${tool.hint}`}
              className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                active
                  ? 'bg-brand-600 text-white shadow-md ring-2 ring-brand-500/40'
                  : 'text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary'
              }`}
            >
              {tool.icon}
              <span className="text-[10px] font-medium leading-none">{tool.short}</span>
            </button>
          );
        })}

        <div className="w-8 h-px bg-surface-border my-1" />

        {/* Camera 3D Scan (Apple RoomPlan / ARCore / Web Fallback) */}
        <button
          type="button"
          onClick={() => setScanModalOpen(true)}
          title="Quét Camera dựng nhanh 3D (LiDAR RoomPlan / ARCore / Web)"
          className="w-14 h-14 rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer text-emerald-500 bg-emerald-500/12 hover:bg-emerald-500 hover:text-white border border-emerald-500/25"
        >
          <ScanLine className="w-5 h-5" />
          <span className="text-[10px] font-semibold leading-none">Quét 3D</span>
        </button>

        {/* Simulated Bluetooth Laser Meter */}
        <button
          type="button"
          onClick={() => setLaserPanelOpen(!laserPanelOpen)}
          title="Thước đo Laser Bluetooth (Mô phỏng nhập số đo nhanh)"
          className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
            laserPanelOpen
              ? 'bg-amber-500 text-white shadow-md'
              : 'text-amber-500 bg-amber-500/10 hover:bg-amber-500/20'
          }`}
        >
          <Bluetooth className="w-5 h-5" />
          <span className="text-[10px] font-semibold leading-none">Laser</span>
        </button>
      </aside>

      {/* Mobile Touch-Friendly Bottom Dock (>= 44x44px touch targets) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 h-16 border-t border-surface-border bg-surface-panel/95 backdrop-blur-md px-2 flex items-center justify-around z-30 select-none">
        {TOOLS.map((tool) => {
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveTool(tool.id)}
              className={`min-w-[48px] min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                active
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-ink-secondary active:bg-surface-elevated'
              }`}
            >
              {tool.icon}
              <span className="text-[10px] font-medium">{tool.short}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setScanModalOpen(true)}
          className="min-w-[48px] min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer text-emerald-500 bg-emerald-500/12"
        >
          <ScanLine className="w-5 h-5" />
          <span className="text-[10px] font-semibold">Quét 3D</span>
        </button>
        <button
          type="button"
          onClick={() => setLaserPanelOpen(!laserPanelOpen)}
          className={`min-w-[48px] min-h-[48px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
            laserPanelOpen ? 'bg-amber-500 text-white' : 'text-amber-500 bg-amber-500/10'
          }`}
        >
          <Bluetooth className="w-5 h-5" />
          <span className="text-[10px] font-semibold">Laser</span>
        </button>
      </nav>

      {/* Floating Bluetooth Laser Meter Simulator Popover */}
      {laserPanelOpen && (
        <div className="fixed bottom-20 left-3 md:left-[84px] md:bottom-6 w-72 rounded-2xl border border-amber-500/40 bg-surface-panel shadow-2xl p-4 z-40">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-xs font-bold text-ink-primary flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-amber-500" />
                Thước Laser BLE (Mô phỏng)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLaserPanelOpen(false)}
              className="p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[11px] text-ink-muted mb-3 leading-relaxed">
            Nhập chiều dài đo từ máy Laser (Bosch / Leica) rồi chọn hướng để bắn đoạn tường nối tiếp chuẩn từng mm.
          </p>

          <div className="flex items-center gap-2 mb-3">
            <input
              type="number"
              step={project.displayUnit === 'mm' ? '100' : '0.1'}
              min="0.2"
              value={laserLength}
              onChange={(e) => setLaserLength(e.target.value)}
              className="flex-1 h-10 px-3 rounded-lg border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary focus:outline-none focus:border-amber-500"
            />
            <span className="text-xs font-mono font-semibold text-ink-secondary w-8">
              {project.displayUnit}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div />
            <button
              type="button"
              onClick={() => handleShoot('N')}
              className="h-10 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ArrowUp className="w-4 h-4" /> Lên
            </button>
            <div />
            <button
              type="button"
              onClick={() => handleShoot('W')}
              className="h-10 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" /> Trái
            </button>
            <div className="h-10 rounded-lg border border-dashed border-surface-border flex items-center justify-center text-[10px] font-mono text-ink-muted">
              Bắn
            </div>
            <button
              type="button"
              onClick={() => handleShoot('E')}
              className="h-10 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              Phải <ArrowRight className="w-4 h-4" />
            </button>
            <div />
            <button
              type="button"
              onClick={() => handleShoot('S')}
              className="h-10 rounded-lg bg-surface-elevated hover:bg-amber-500 hover:text-white border border-surface-border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors"
            >
              <ArrowDown className="w-4 h-4" /> Xuống
            </button>
            <div />
          </div>
        </div>
      )}
    </>
  );
};
