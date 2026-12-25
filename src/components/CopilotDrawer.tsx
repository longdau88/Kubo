import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Route,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import {
  processCopilotPrompt,
  runPreHandoverAudit,
  type CopilotAction,
} from '../core/analysis/copilotEngine';
import { computeOrthogonalCableTrayRoute } from '../core/analysis/autoRouteEngine';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  highlights?: string[];
  action?: CopilotAction;
}

export const CopilotDrawer: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    copilotOpen,
    setCopilotOpen,
    setEngineeringModalOpen,
    addRectangularRoom,
    addRaisedFloorRect,
    addFurniture,
    addCableTray,
    updateCableTray,
    updateFloorMeta,
    fitCameraNow,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      copilotOpen: s.copilotOpen,
      setCopilotOpen: s.setCopilotOpen,
      setEngineeringModalOpen: s.setEngineeringModalOpen,
      addRectangularRoom: s.addRectangularRoom,
      addRaisedFloorRect: s.addRaisedFloorRect,
      addFurniture: s.addFurniture,
      addCableTray: s.addCableTray,
      updateCableTray: s.updateCableTray,
      updateFloorMeta: s.updateFloorMeta,
      fitCameraNow: s.fitCameraNow,
      showToast: s.showToast,
    }))
  );

  const [tab, setTab] = useState<'chat' | 'audit' | 'autoroute'>('audit');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Xin chào! Tôi là Kubo AI Copilot. Tôi có thể kiểm toán nghiệm thu toàn dự án, định tuyến máng cáp 90° tự động, tra cứu dự toán hoặc dựng nhanh phòng máy chủ bằng lệnh tiếng Việt.',
    },
  ]);

  const floor = getActiveFloor(project, activeFloorIndex);
  const equipmentList = useMemo(() => floor.furniture ?? [], [floor.furniture]);
  const [routeStartId, setRouteStartId] = useState<string>('');
  const [routeEndId, setRouteEndId] = useState<string>('');
  const [routeElevation, setRouteElevation] = useState<number>(2.4);

  const auditReport = useMemo(() => runPreHandoverAudit(project), [project]);

  if (!copilotOpen) return null;

  const executeCopilotAction = (action: CopilotAction) => {
    if (action.type === 'run_audit') {
      setTab('audit');
      return;
    }
    if (action.type === 'open_engineering') {
      setCopilotOpen(false);
      setEngineeringModalOpen(true, action.tab);
      return;
    }
    if (action.type === 'auto_route_tray') {
      setTab('autoroute');
      return;
    }
    if (action.type === 'create_server_room') {
      const { widthM, depthM, rackCount, raisedFloorM } = action;
      const ox = 0;
      const oy = 0;
      addRectangularRoom({ x: ox, y: oy }, { x: ox + widthM, y: oy + depthM });
      if (raisedFloorM > 0) {
        addRaisedFloorRect({ x: ox + 0.1, y: oy + 0.1 }, { x: ox + widthM - 0.1, y: oy + depthM - 0.1 });
      }
      const spacing = Math.max(0.9, (widthM - 1.4) / Math.max(1, rackCount));
      for (let i = 0; i < rackCount; i++) {
        addFurniture(
          'server_rack_42u',
          { x: ox + 0.9 + i * spacing, y: oy + depthM * 0.45 },
          0
        );
      }
      fitCameraNow();
      showToast(
        `Copilot đã dựng Phòng Máy Chủ ${widthM}×${depthM}m kèm ${rackCount} tủ Rack 42U!`
      );
      return;
    }
    if (action.type === 'create_warehouse') {
      const { widthM, depthM, heightM, withRoof } = action;
      updateFloorMeta(activeFloorIndex, {
        defaultCeilingHeight: heightM,
        ceilingType: withRoof ? 'pitched_metal' : 'none',
      });
      addRectangularRoom(
        { x: -widthM / 2, y: -depthM / 2 },
        { x: widthM / 2, y: depthM / 2 }
      );
      fitCameraNow();
      showToast(
        `Copilot đã dựng mặt bằng ${widthM}m × ${depthM}m (cao ${heightM}m, ${(widthM * depthM).toLocaleString('vi-VN')} m²)!`
      );
    }
  };

  const handleSendPrompt = (rawText?: string) => {
    const prompt = (rawText ?? input).trim();
    if (!prompt) return;
    const reply = processCopilotPrompt(project, prompt);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: prompt },
      {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        text: reply.answer,
        highlights: reply.highlights,
        action: reply.suggestedAction,
      },
    ]);
    if (!rawText) setInput('');
  };

  const handleRunAutoRoute = () => {
    const startItem = equipmentList.find((f) => f.id === routeStartId) ?? equipmentList[0];
    const endItem =
      equipmentList.find((f) => f.id === routeEndId) ?? equipmentList[equipmentList.length - 1];
    if (!startItem || !endItem || startItem.id === endItem.id) {
      showToast('Cần ít nhất 2 thiết bị/tủ khác nhau trên tầng hiện tại để định tuyến máng cáp.');
      return;
    }
    const route = computeOrthogonalCableTrayRoute(floor, startItem.position, endItem.position, 0.35);
    const created = addCableTray(route.points, 'elv_mesh');
    if (created) {
      updateCableTray(created.id, {
        elevation: routeElevation,
        name: `Máng cáp A* (${startItem.name} → ${endItem.name})`,
      });
    }
    showToast(
      `Đã tự động định tuyến máng cáp 90° dài ${route.totalLengthMeters.toFixed(2)}m (${route.bendCount} góc cua)!`
    );
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-surface-panel border-l border-surface-border shadow-2xl flex flex-col text-ink-primary">
      {/* Header */}
      <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between bg-gradient-to-r from-brand-600/15 to-violet-600/15">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow">
            <Bot className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <span>Kubo AI Copilot</span>
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            </h2>
            <p className="text-[10.5px] text-ink-muted">Kiểm toán nghiệm thu · Auto-Route A* · Lệnh thiết kế</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCopilotOpen(false)}
          className="w-8 h-8 rounded-lg hover:bg-surface-elevated flex items-center justify-center text-ink-muted hover:text-ink-primary cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switch */}
      <div className="p-2 border-b border-surface-border grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'audit' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Kiểm toán ({auditReport.readinessScore}%)</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('autoroute')}
          className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'autoroute' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <Route className="w-3.5 h-3.5" />
          <span>Auto-Route</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('chat')}
          className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
            tab === 'chat' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          <span>Trợ lý Lệnh</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {tab === 'audit' && (
          <>
            <div className="p-4 rounded-2xl border border-surface-border bg-surface-elevated/60 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10.5px] uppercase font-bold text-ink-muted">
                  Điểm Sẵn sàng Nghiệm thu (Pre-Handover)
                </div>
                <div className="text-sm font-bold mt-0.5">{auditReport.statusLabel}</div>
                <div className="text-[11px] text-ink-muted mt-1">
                  Đạt {auditReport.passedChecksCount}/{auditReport.totalChecksCount} tiêu chí ·{' '}
                  <span className="text-rose-400 font-semibold">{auditReport.criticalCount} lỗi nặng</span> ·{' '}
                  <span className="text-amber-400 font-semibold">{auditReport.warningCount} cảnh báo</span>
                </div>
              </div>
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center font-mono text-xl font-black border-2 shrink-0 ${
                  auditReport.readinessScore >= 90
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400'
                    : auditReport.readinessScore >= 70
                      ? 'bg-amber-500/15 border-amber-500 text-amber-400'
                      : 'bg-rose-500/15 border-rose-500 text-rose-400'
                }`}
              >
                {auditReport.readinessScore}
              </div>
            </div>

            {auditReport.findings.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>Tuyệt vời! Toàn bộ dự án không có tồn đọng nghiêm trọng nào trước bàn giao.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {auditReport.findings.map((f) => (
                  <div
                    key={f.id}
                    className={`p-3 rounded-xl border text-xs space-y-1 ${
                      f.severity === 'critical'
                        ? 'bg-rose-500/10 border-rose-500/40'
                        : 'bg-amber-500/10 border-amber-500/40'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          f.severity === 'critical' ? 'text-rose-400' : 'text-amber-400'
                        }`}
                      />
                      <span>{f.title}</span>
                    </div>
                    <p className="text-[11px] text-ink-secondary">{f.detail}</p>
                    <p className="text-[10.5px] text-brand-400 font-medium">→ {f.actionHint}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'autoroute' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-surface-elevated/60 border border-surface-border text-xs space-y-1">
              <div className="font-bold text-brand-400">Định tuyến Máng cáp Tự động (Thuật toán A* 90°)</div>
              <p className="text-ink-muted">
                Tự động tìm đường đi máng cáp vuông góc ngắn nhất trên tầng <strong>{floor.name}</strong>, tự né cột kết cấu và giảm thiểu góc cua.
              </p>
            </div>

            {equipmentList.length < 2 ? (
              <div className="p-4 rounded-xl border border-dashed border-surface-border text-xs text-ink-muted text-center">
                Tầng hiện tại cần ít nhất 2 tủ thiết bị / nội thất (VD: Tủ Rack, UPS, Tủ điện) để chạy định tuyến tự động.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <label className="block space-y-1">
                  <span className="font-semibold text-ink-secondary">Điểm xuất phát (Nguồn / Tủ chính)</span>
                  <select
                    value={routeStartId || equipmentList[0]?.id}
                    onChange={(e) => setRouteStartId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-surface-elevated border border-surface-border"
                  >
                    {equipmentList.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.name} ({eq.position.x.toFixed(1)}m, {eq.position.y.toFixed(1)}m)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-ink-secondary">Điểm đích (Tủ Rack / Thiết bị nhận)</span>
                  <select
                    value={routeEndId || equipmentList[equipmentList.length - 1]?.id}
                    onChange={(e) => setRouteEndId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-surface-elevated border border-surface-border"
                  >
                    {equipmentList.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.name} ({eq.position.x.toFixed(1)}m, {eq.position.y.toFixed(1)}m)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-ink-secondary">Cao độ lắp đặt máng cáp (m)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    max={8}
                    value={routeElevation}
                    onChange={(e) => setRouteElevation(Number(e.target.value) || 2.4)}
                    className="w-full h-9 px-2.5 rounded-lg bg-surface-elevated border border-surface-border font-mono"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleRunAutoRoute}
                  className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Route className="w-4 h-4" />
                  <span>Chạy A* &amp; Vẽ Máng cáp lên 2D/3D</span>
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'chat' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {[
                'Tạo nhà kho dài 50m rộng 30m cao 6.5m',
                'Tổng chi phí dự án',
                'Kiểm tra nghiệm thu',
                'Tạo phòng máy chủ 6x4m có sàn nâng 300mm và 4 tủ rack',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSendPrompt(q)}
                  className="px-2 py-1 rounded-lg bg-surface-elevated hover:bg-brand-600/20 border border-surface-border text-[10.5px] text-ink-secondary hover:text-brand-400 cursor-pointer transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>

            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-3 rounded-xl text-xs space-y-1.5 ${
                  m.role === 'user'
                    ? 'bg-brand-600 text-white ml-8'
                    : 'bg-surface-elevated border border-surface-border mr-4'
                }`}
              >
                <div>{m.text}</div>
                {m.highlights && m.highlights.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] opacity-90">
                    {m.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}
                {m.action && m.action.type !== 'none' && (
                  <button
                    type="button"
                    onClick={() => executeCopilotAction(m.action!)}
                    className="mt-1 h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Thực thi ngay
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Chat input footer */}
      {tab === 'chat' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendPrompt();
          }}
          className="p-3 border-t border-surface-border flex gap-1.5"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Nhập câu hỏi hoặc lệnh thiết kế..."
            className="flex-1 h-9 px-3 rounded-xl bg-surface-elevated border border-surface-border text-xs focus:outline-none focus:border-brand-500"
          />
          <button
            type="submit"
            className="h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white flex items-center justify-center cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      )}
    </div>
  );
};
