import React from 'react';
import { Bot, Building2, Globe2, Map as MapIcon, Square, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useKuboStore } from '../store/useKuboStore';

interface QuickStartCardProps {
  onDismiss: () => void;
}

export const QuickStartCard: React.FC<QuickStartCardProps> = ({ onDismiss }) => {
  const {
    setFloorplanImportModalOpen,
    createBlankProject,
    loadSampleProject,
    loadSampleCompoundProject,
    setCopilotOpen,
  } = useKuboStore(
    useShallow((s) => ({
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      createBlankProject: s.createBlankProject,
      loadSampleProject: s.loadSampleProject,
      loadSampleCompoundProject: s.loadSampleCompoundProject,
      setCopilotOpen: s.setCopilotOpen,
    }))
  );

  return (
    <div className="pointer-events-auto w-[min(460px,calc(100vw-32px))] rounded-2xl border border-surface-border kubo-glass shadow-kubo-float p-5 space-y-4 kubo-pop-in">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-400">
            Bắt đầu nhanh với KUBO
          </div>
          <h3 className="text-base font-bold text-ink-primary mt-0.5">
            Bạn muốn bắt đầu công trình theo cách nào?
          </h3>
          <p className="text-xs text-ink-muted mt-1 leading-relaxed">
            Chọn một bước khởi đầu bên dưới hoặc vẽ trực tiếp ngay trên lưới mặt bằng.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          title="Ẩn hướng dẫn"
          className="w-7 h-7 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer shrink-0 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            createBlankProject({
              name: 'Nhà kho 50×30m',
              ceilingHeight: 6.5,
              initialWidthM: 50,
              initialDepthM: 30,
              ceilingType: 'pitched_metal',
            });
            onDismiss();
          }}
          className="p-3 rounded-xl border border-surface-border bg-surface-elevated/60 hover:bg-surface-elevated hover:border-brand-500/50 text-left flex items-start gap-2.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-brand-500/15 text-brand-400 flex items-center justify-center shrink-0">
            <Square className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-ink-primary">Tạo nhanh Kho 50×30m</div>
            <div className="text-[11px] text-ink-muted mt-0.5">1.500 m², cao 6.5m kèm mái tôn 3D</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setFloorplanImportModalOpen(true);
            onDismiss();
          }}
          className="p-3 rounded-xl border border-surface-border bg-surface-elevated/60 hover:bg-surface-elevated hover:border-emerald-500/50 text-left flex items-start gap-2.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
            <MapIcon className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-ink-primary">Import PDF / Ảnh / CAD</div>
            <div className="text-[11px] text-ink-muted mt-0.5">Tự động dựng tường từ bản vẽ có sẵn</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            loadSampleProject();
            onDismiss();
          }}
          className="p-3 rounded-xl border border-surface-border bg-surface-elevated/60 hover:bg-surface-elevated hover:border-sky-500/50 text-left flex items-start gap-2.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-ink-primary">Mở mẫu Căn hộ 2D/3D</div>
            <div className="text-[11px] text-ink-muted mt-0.5">Xem thử mô hình, cửa &amp; bảng BOQ</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            loadSampleCompoundProject();
            onDismiss();
          }}
          className="p-3 rounded-xl border border-surface-border bg-surface-elevated/60 hover:bg-surface-elevated hover:border-amber-500/50 text-left flex items-start gap-2.5 transition-all active:scale-[0.98] cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Globe2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-ink-primary">Mở mẫu Khu Kho ELV</div>
            <div className="text-[11px] text-ink-muted mt-0.5">Tổng mặt bằng, Camera CCTV &amp; Quang</div>
          </div>
        </button>
      </div>

      <button
        type="button"
        onClick={() => {
          setCopilotOpen(true);
          onDismiss();
        }}
        className="w-full h-9 rounded-xl bg-violet-600/15 hover:bg-violet-600 text-violet-400 hover:text-white border border-violet-500/35 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
      >
        <Bot className="w-4 h-4" />
        <span>Hoặc dùng AI Copilot dựng nhanh bằng tiếng Việt</span>
      </button>
    </div>
  );
};
