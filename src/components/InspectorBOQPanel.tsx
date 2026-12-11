import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Calculator,
  Droplets,
  Info,
  Layers,
  MapPin,
  SlidersHorizontal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import { calculateFloorBOQ, formatVND } from '../core/boq/boqEngine';
import { polygonArea, polygonPerimeter, wallLength } from '../core/geometry/geometryEngine';
import type { PinCategory, PinSeverity, WallPhase } from '../core/schema/kuboSchema';

export const InspectorBOQPanel: React.FC = () => {
  const {
    project,
    rightTab,
    setRightTab,
    selection,
    setSelection,
    mobileSheetOpen,
    setMobileSheetOpen,
    updateProjectMeta,
    updateWall,
    setWallLengthExact,
    deleteWall,
    updateOpening,
    deleteOpening,
    updateRoom,
    updatePin,
    deletePin,
    updateMaterialPrice,
  } = useKuboStore();

  const floor = project.floors[0];
  const boq = useMemo(() => calculateFloorBOQ(floor, project.materials), [floor, project.materials]);

  const selectedWall =
    selection?.type === 'wall' ? floor.walls.find((w) => w.id === selection.id) : undefined;
  const selectedOpening =
    selection?.type === 'opening' ? floor.openings.find((o) => o.id === selection.id) : undefined;
  const selectedRoom =
    selection?.type === 'room' ? floor.rooms.find((r) => r.id === selection.id) : undefined;
  const selectedPin =
    selection?.type === 'pin' ? floor.pins.find((p) => p.id === selection.id) : undefined;

  const wallMaterials = project.materials.filter((m) => m.category === 'wall_paint');
  const floorMaterials = project.materials.filter((m) => m.category === 'floor_finish');

  const panelContent = (
    <div className="flex flex-col h-full bg-surface-panel text-ink-primary">
      {/* Header Tabs */}
      <div className="p-2 border-b border-surface-border flex items-center justify-between gap-2 shrink-0">
        <div className="flex-1 grid grid-cols-2 gap-1 bg-surface-elevated p-1 rounded-xl border border-surface-border">
          <button
            type="button"
            onClick={() => setRightTab('boq')}
            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              rightTab === 'boq'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Bóc tách (BOQ)</span>
          </button>
          <button
            type="button"
            onClick={() => setRightTab('inspector')}
            className={`h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              rightTab === 'inspector'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Thuộc tính</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileSheetOpen(false)}
          className="lg:hidden h-9 w-9 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {rightTab === 'boq' ? (
          <>
            {/* Grand Total Hero Card */}
            <div className="rounded-2xl bg-gradient-to-br from-brand-600 to-brand-700 p-4 text-white shadow-md">
              <div className="text-[11px] font-medium text-brand-100 uppercase tracking-wider">
                Dự toán hoàn thiện sơ bộ
              </div>
              <div className="text-2xl font-bold font-mono tracking-tight mt-1">
                {formatVND(boq.grandTotal)}
              </div>
              <div className="mt-2 pt-2 border-t border-white/15 flex items-center justify-between text-[11px] text-brand-100">
                <span>Tự động cập nhật từ mô hình 3D</span>
                <span className="font-mono font-semibold">{boq.lineItems.length} hạng mục</span>
              </div>
            </div>

            {/* 4 Key Architectural Takeoff KPIs */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Tổng diện tích sàn</div>
                <div className="text-lg font-bold font-mono text-ink-primary mt-0.5">
                  {boq.totalFloorArea.toFixed(2)} <span className="text-xs font-normal text-ink-muted">m²</span>
                </div>
                <div className="text-[10px] text-emerald-500 mt-0.5">{boq.roomCount} phòng kín</div>
              </div>

              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Sơn tường 2 mặt (thực)</div>
                <div className="text-lg font-bold font-mono text-ink-primary mt-0.5">
                  {boq.netPaintArea.toFixed(2)} <span className="text-xs font-normal text-ink-muted">m²</span>
                </div>
                <div className="text-[10px] text-brand-500 mt-0.5">
                  Đã trừ {boq.openingDeductionOneFace.toFixed(1)} m² cửa
                </div>
              </div>

              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Khối xây tường</div>
                <div className="text-base font-bold font-mono text-ink-primary mt-0.5">
                  {boq.wallMasonryVolume.toFixed(2)} <span className="text-xs font-normal text-ink-muted">m³</span>
                </div>
                <div className="text-[10px] text-ink-muted mt-0.5">Tổng dài {boq.totalWallLength.toFixed(1)} m</div>
              </div>

              <div className="rounded-xl border border-surface-border bg-surface-elevated p-3">
                <div className="text-[11px] text-ink-muted">Cửa đi / Cửa sổ</div>
                <div className="text-base font-bold font-mono text-ink-primary mt-0.5">
                  {boq.doorCount} <span className="text-xs font-normal text-ink-muted">đi</span> / {boq.windowCount}{' '}
                  <span className="text-xs font-normal text-ink-muted">sổ</span>
                </div>
                <div className="text-[10px] text-ink-muted mt-0.5">Len tường {boq.totalSkirtingLength.toFixed(1)} m</div>
              </div>
            </div>

            {/* Detailed Editable BOQ Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                  Bảng bóc tách & Đơn giá (VNĐ)
                </h3>
                <span className="text-[10px] text-ink-muted">Sửa đơn giá trực tiếp</span>
              </div>

              {boq.lineItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-surface-border p-4 text-center text-xs text-ink-muted">
                  Chưa có đối tượng tường hoặc phòng nào để bóc tách.
                </div>
              ) : (
                <div className="space-y-2">
                  {boq.lineItems.map((item) => {
                    const matchedMat =
                      project.materials.find((m) => item.id.endsWith(m.id)) ??
                      project.materials.find((m) => m.category === item.category);
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-surface-border bg-surface-elevated/70 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="shrink-0 whitespace-nowrap text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-500">
                                {item.code}
                              </span>
                              <span className="text-xs font-semibold text-ink-primary truncate">
                                {item.name}
                              </span>
                            </div>
                            <div className="text-[10px] text-ink-muted mt-1">{item.formulaNote}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold font-mono text-emerald-500">
                              {formatVND(item.totalPrice)}
                            </div>
                            <div className="text-[11px] font-mono text-ink-secondary">
                              {item.quantity} {item.unit}
                            </div>
                          </div>
                        </div>

                        {matchedMat && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-surface-border/60">
                            <label className="text-[10px] text-ink-muted">Đơn giá/{item.unit}:</label>
                            <input
                              type="number"
                              step={5000}
                              min={0}
                              value={matchedMat.unitPrice}
                              onChange={(e) =>
                                updateMaterialPrice(matchedMat.id, Number(e.target.value) || 0)
                              }
                              className="w-28 h-7 px-2 rounded-md border border-surface-border bg-surface-panel text-right text-xs font-mono font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Room Breakdown List */}
            {floor.rooms.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-brand-500" />
                  Danh sách phòng nhận diện tự động ({floor.rooms.length})
                </h3>
                <div className="space-y-1.5">
                  {floor.rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => setSelection({ type: 'room', id: room.id })}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-surface-border bg-surface-elevated/60 hover:border-brand-500 transition-colors text-left cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-semibold text-ink-primary">{room.name}</div>
                        <div className="text-[10px] text-ink-muted">
                          Chu vi {polygonPerimeter(room.polygon).toFixed(2)} m
                        </div>
                      </div>
                      <span className="text-xs font-mono font-bold text-brand-500">
                        {polygonArea(room.polygon).toFixed(2)} m²
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          /* INSPECTOR TAB */
          <div className="space-y-4">
            {selectedWall ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-brand-500 uppercase">Đối tượng IfcWall</div>
                    <h3 className="text-sm font-bold text-ink-primary">Thông số Tường</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteWall(selectedWall.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                {/* Exact Length Input (Syncs 2D & 3D immediately) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    Chiều dài chính xác ({project.displayUnit})
                  </label>
                  <input
                    type="number"
                    step={project.displayUnit === 'mm' ? 50 : 0.05}
                    min={0.2}
                    key={`${selectedWall.id}-${wallLength(selectedWall).toFixed(3)}-${project.displayUnit}`}
                    defaultValue={
                      project.displayUnit === 'mm'
                        ? Math.round(wallLength(selectedWall) * 1000)
                        : Number(wallLength(selectedWall).toFixed(3))
                    }
                    onBlur={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val) && val > 0) {
                        setWallLengthExact(
                          selectedWall.id,
                          project.displayUnit === 'mm' ? val / 1000 : val
                        );
                      }
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-bold text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                  <div className="text-[10px] text-ink-muted">
                    Nguồn đo: <span className="font-mono">{selectedWall.captureSource}</span> • Nhập số rồi nhấn ra ngoài để khóa kích thước.
                  </div>
                </div>

                {/* Thickness Quick Pills */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Bề dày tường (mm)</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[0.11, 0.2, 0.22].map((th) => (
                      <button
                        key={th}
                        type="button"
                        onClick={() => updateWall(selectedWall.id, { thickness: th })}
                        className={`h-9 rounded-lg text-xs font-mono font-semibold border cursor-pointer ${
                          Math.abs(selectedWall.thickness - th) < 0.01
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {Math.round(th * 1000)} mm
                      </button>
                    ))}
                  </div>
                </div>

                {/* Wall Height */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chiều cao tường (m)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={1.0}
                    max={8.0}
                    value={selectedWall.height}
                    onChange={(e) =>
                      updateWall(selectedWall.id, { height: Math.max(1, Number(e.target.value) || 2.8) })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                  />
                </div>

                {/* Phase: Existing / New / Demolish */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Trạng thái cải tạo</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'existing', label: 'Hiện trạng' },
                        { id: 'new', label: 'Xây mới' },
                        { id: 'demolish', label: 'Đập phá' },
                      ] as Array<{ id: WallPhase; label: string }>
                    ).map((ph) => (
                      <button
                        key={ph.id}
                        type="button"
                        onClick={() => updateWall(selectedWall.id, { phase: ph.id })}
                        className={`h-9 rounded-lg text-xs font-semibold border cursor-pointer ${
                          selectedWall.phase === ph.id
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-surface-elevated text-ink-secondary border-surface-border'
                        }`}
                      >
                        {ph.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Surface Finish Material */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Vật liệu hoàn thiện</label>
                  <select
                    value={selectedWall.materialId}
                    onChange={(e) => updateWall(selectedWall.id, { materialId: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-medium text-ink-primary"
                  >
                    {wallMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({formatVND(m.unitPrice)}/m²)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : selectedOpening ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-amber-500 uppercase">
                      {selectedOpening.type === 'door' ? 'IfcDoor' : 'IfcWindow'}
                    </div>
                    <h3 className="text-sm font-bold text-ink-primary">
                      {selectedOpening.label ?? 'Cửa / Ô mở'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteOpening(selectedOpening.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Ký hiệu cửa</label>
                  <input
                    type="text"
                    value={selectedOpening.label ?? ''}
                    onChange={(e) => updateOpening(selectedOpening.id, { label: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Rộng (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={5}
                      value={selectedOpening.width}
                      onChange={(e) =>
                        updateOpening(selectedOpening.id, { width: Math.max(0.4, Number(e.target.value) || 0.9) })
                      }
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Cao (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={3.5}
                      value={selectedOpening.height}
                      onChange={(e) =>
                        updateOpening(selectedOpening.id, { height: Math.max(0.4, Number(e.target.value) || 2.1) })
                      }
                      className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    Cao độ bậu cửa so với sàn (m)
                  </label>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={2.0}
                    value={selectedOpening.sillHeight}
                    onChange={(e) =>
                      updateOpening(selectedOpening.id, {
                        sillHeight: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary"
                  />
                </div>

                <div className="rounded-xl bg-surface-elevated p-3 text-xs text-ink-secondary">
                  Diện tích ô cửa tự động trừ khi sơn tường:{' '}
                  <strong className="font-mono text-brand-500">
                    {(selectedOpening.width * selectedOpening.height).toFixed(2)} m²
                  </strong>{' '}
                  (×2 mặt = {(selectedOpening.width * selectedOpening.height * 2).toFixed(2)} m²)
                </div>
              </div>
            ) : selectedRoom ? (
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-bold text-emerald-500 uppercase">Không gian IfcSpace</div>
                  <h3 className="text-sm font-bold text-ink-primary">Thông số Phòng</h3>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tên phòng</label>
                  <input
                    type="text"
                    value={selectedRoom.name}
                    onChange={(e) => updateRoom(selectedRoom.id, { name: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Vật liệu lát sàn</label>
                  <select
                    value={selectedRoom.floorMaterialId}
                    onChange={(e) => updateRoom(selectedRoom.id, { floorMaterialId: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-medium text-ink-primary"
                  >
                    {floorMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({formatVND(m.unitPrice)}/m²)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-surface-elevated p-3">
                    <div className="text-[11px] text-ink-muted">Diện tích sàn</div>
                    <div className="text-base font-bold font-mono text-brand-500">
                      {polygonArea(selectedRoom.polygon).toFixed(2)} m²
                    </div>
                  </div>
                  <div className="rounded-xl bg-surface-elevated p-3">
                    <div className="text-[11px] text-ink-muted">Chu vi phòng</div>
                    <div className="text-base font-bold font-mono text-ink-primary">
                      {polygonPerimeter(selectedRoom.polygon).toFixed(2)} m
                    </div>
                  </div>
                </div>
              </div>
            ) : selectedPin ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-rose-500 uppercase">Ghim 3D (IfcAnnotation)</div>
                    <h3 className="text-sm font-bold text-ink-primary">Ghi chú Hiện trường</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => deletePin(selectedPin.id)}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Tiêu đề ghim</label>
                  <input
                    type="text"
                    value={selectedPin.title}
                    onChange={(e) => updatePin(selectedPin.id, { title: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Phân loại</label>
                    <select
                      value={selectedPin.category}
                      onChange={(e) =>
                        updatePin(selectedPin.id, { category: e.target.value as PinCategory })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="mep_electric">MEP — Điện</option>
                      <option value="mep_plumbing">MEP — Nước</option>
                      <option value="defect">Lỗi / Thấm / Nứt</option>
                      <option value="note">Ghi chú chung</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink-secondary">Mức độ</label>
                    <select
                      value={selectedPin.severity}
                      onChange={(e) =>
                        updatePin(selectedPin.id, { severity: e.target.value as PinSeverity })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="info">Thông tin</option>
                      <option value="warning">Cảnh báo</option>
                      <option value="critical">Nghiêm trọng</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Cao độ Z so với sàn (m)</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={4.0}
                    value={selectedPin.position.z}
                    onChange={(e) =>
                      updatePin(selectedPin.id, {
                        position: { ...selectedPin.position, z: Number(e.target.value) || 1.5 },
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Mô tả hiện trạng</label>
                  <textarea
                    rows={4}
                    value={selectedPin.description}
                    onChange={(e) => updatePin(selectedPin.id, { description: e.target.value })}
                    className="w-full p-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary leading-relaxed"
                  />
                </div>
              </div>
            ) : (
              /* Project Metadata & Site Pins Overview */
              <div className="space-y-5">
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                    Thông tin Công trình
                  </h3>
                  <div className="space-y-2">
                    <label className="block text-[11px] text-ink-muted">Tên dự án</label>
                    <input
                      type="text"
                      value={project.name}
                      onChange={(e) => updateProjectMeta({ name: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-[11px] text-ink-muted">Chủ đầu tư</label>
                    <input
                      type="text"
                      value={project.clientName}
                      onChange={(e) => updateProjectMeta({ clientName: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-[11px] text-ink-muted">Địa chỉ hiện trường</label>
                    <input
                      type="text"
                      value={project.address}
                      onChange={(e) => updateProjectMeta({ address: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    />
                  </div>
                </div>

                {/* Site Pins List */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-rose-500" />
                    Ghim hiện trường ({floor.pins.length})
                  </h3>
                  {floor.pins.length === 0 ? (
                    <div className="text-xs text-ink-muted rounded-xl border border-dashed border-surface-border p-3">
                      Chưa có điểm ghim khảo sát. Chọn công cụ Ghim 3D để gắn ghi chú.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {floor.pins.map((pin) => (
                        <button
                          key={pin.id}
                          type="button"
                          onClick={() => setSelection({ type: 'pin', id: pin.id })}
                          className="w-full p-2.5 rounded-xl border border-surface-border bg-surface-elevated/60 hover:border-brand-500 text-left flex items-start gap-2.5 cursor-pointer"
                        >
                          <div className="mt-0.5 shrink-0">
                            {pin.category === 'mep_electric' ? (
                              <Zap className="w-4 h-4 text-amber-500" />
                            ) : pin.category === 'mep_plumbing' ? (
                              <Droplets className="w-4 h-4 text-sky-500" />
                            ) : pin.category === 'defect' ? (
                              <AlertTriangle className="w-4 h-4 text-rose-500" />
                            ) : (
                              <Info className="w-4 h-4 text-violet-500" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink-primary truncate">{pin.title}</div>
                            <div className="text-[11px] text-ink-muted line-clamp-2 mt-0.5">
                              {pin.description}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop / Large Tablet Fixed Right Sidebar */}
      <aside className="hidden lg:block w-[360px] xl:w-[392px] shrink-0 border-l border-surface-border h-full z-20">
        {panelContent}
      </aside>

      {/* Mobile / Small Tablet Slide-up Bottom Sheet */}
      {mobileSheetOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-xs">
          <div className="h-[80vh] rounded-t-3xl overflow-hidden border-t border-surface-border shadow-2xl">
            {panelContent}
          </div>
        </div>
      )}
    </>
  );
};
