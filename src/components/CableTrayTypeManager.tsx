import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { CableTrayTypeDefinition } from '../core/schema/kuboSchema';
import { useKuboStore } from '../store/useKuboStore';

interface CableTrayTypeForm {
  name: string;
  shortName: string;
  widthMm: string;
  heightMm: string;
  elevationMm: string;
  unitPrice: string;
  color: string;
  isMesh: boolean;
}

const INITIAL_FORM: CableTrayTypeForm = {
  name: '',
  shortName: '',
  widthMm: '200',
  heightMm: '100',
  elevationMm: '2400',
  unitPrice: '',
  color: '#10B981',
  isMesh: false,
};

function definitionToForm(def: CableTrayTypeDefinition): CableTrayTypeForm {
  return {
    name: def.name,
    shortName: def.shortName,
    widthMm: String(Math.round(def.width * 1000)),
    heightMm: String(Math.round(def.height * 1000)),
    elevationMm: String(Math.round(def.defaultElevation * 1000)),
    unitPrice: String(def.defaultUnitPrice),
    color: def.defaultColor,
    isMesh: def.isMesh,
  };
}

export const CableTrayTypeManager: React.FC = () => {
  const {
    projectCustomTypes,
    deviceCableTrayTypes,
    addCustomCableTrayType,
    updateCustomCableTrayType,
    deleteCustomCableTrayType,
    setActiveCableTrayType,
  } = useKuboStore(
    useShallow((state) => ({
      projectCustomTypes: state.project.customCableTrayTypes,
      deviceCableTrayTypes: state.deviceCableTrayTypes,
      addCustomCableTrayType: state.addCustomCableTrayType,
      updateCustomCableTrayType: state.updateCustomCableTrayType,
      deleteCustomCableTrayType: state.deleteCustomCableTrayType,
      setActiveCableTrayType: state.setActiveCableTrayType,
    }))
  );

  const customTypes = useMemo(() => {
    const map = new Map<string, CableTrayTypeDefinition>();
    for (const item of projectCustomTypes ?? []) map.set(item.type, item);
    for (const item of deviceCableTrayTypes) map.set(item.type, item);
    return [...map.values()];
  }, [projectCustomTypes, deviceCableTrayTypes]);

  const [isOpen, setIsOpen] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [form, setForm] = useState(INITIAL_FORM);
  const [error, setError] = useState('');

  const resetForm = () => {
    setEditingTypeId(null);
    setForm(INITIAL_FORM);
    setError('');
  };

  const saveType = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = form.name.trim();
    const widthMm = Number(form.widthMm);
    const heightMm = Number(form.heightMm);
    const elevationMm = Number(form.elevationMm);
    const unitPrice = Number(form.unitPrice);
    if (
      !name ||
      !Number.isFinite(widthMm) ||
      widthMm <= 0 ||
      !Number.isFinite(heightMm) ||
      heightMm <= 0 ||
      !Number.isFinite(elevationMm) ||
      elevationMm < 0 ||
      !form.unitPrice.trim() ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0 ||
      !/^#[0-9a-f]{6}$/i.test(form.color)
    ) {
      setError('Nhập tên, kích thước, cao độ, đơn giá và màu hợp lệ.');
      return;
    }

    const type =
      editingTypeId ?? `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const width = widthMm / 1000;
    const height = heightMm / 1000;
    const definition: CableTrayTypeDefinition = {
      type,
      name,
      shortName: form.shortName.trim() || name,
      specLabel: `${widthMm}×${heightMm}`,
      width,
      height,
      defaultElevation: elevationMm / 1000,
      defaultColor: form.color,
      defaultUnitPrice: Math.round(unitPrice),
      isMesh: form.isMesh,
      description: 'Chủng loại máng tùy chỉnh',
    };

    const ok = editingTypeId
      ? updateCustomCableTrayType(definition)
      : addCustomCableTrayType(definition);
    if (!ok) return;
    setActiveCableTrayType(type, false);
    resetForm();
    setIsOpen(false);
  };

  const modal =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                resetForm();
                setIsOpen(false);
              }
            }}
          >
            <form
              role="dialog"
              aria-modal="true"
              aria-labelledby="cable-tray-type-title"
              onSubmit={saveType}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto space-y-3 rounded-2xl border border-surface-border bg-surface-panel p-4 text-ink-primary shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="cable-tray-type-title" className="text-sm font-bold">
                    {editingTypeId ? 'Cập nhật chủng loại máng' : 'Thêm chủng loại máng'}
                  </h2>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Loại mới được lưu vào dự án và danh mục trên thiết bị.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setIsOpen(false);
                  }}
                  aria-label="Đóng"
                  className="h-7 w-7 rounded-lg text-ink-muted hover:bg-surface-elevated cursor-pointer"
                >
                  ×
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="col-span-2 space-y-1 text-[11px] font-semibold">
                  Tên loại
                  <input
                    autoFocus
                    required
                    value={form.name}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, name: event.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-surface-border bg-surface-elevated px-2 text-xs"
                    placeholder="Ví dụ: Máng thang mạ kẽm"
                  />
                </label>
                <label className="col-span-2 space-y-1 text-[11px] font-semibold">
                  Tên ngắn trên nút chọn (không bắt buộc)
                  <input
                    value={form.shortName}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, shortName: event.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-surface-border bg-surface-elevated px-2 text-xs"
                    placeholder="Máng thang"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-semibold">
                  Rộng (mm)
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={form.widthMm}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, widthMm: event.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-surface-border bg-surface-elevated px-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-semibold">
                  Cao (mm)
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={form.heightMm}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, heightMm: event.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-surface-border bg-surface-elevated px-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-semibold">
                  Cao độ mặc định (mm)
                  <input
                    type="number"
                    min="0"
                    step="10"
                    required
                    value={form.elevationMm}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, elevationMm: event.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-surface-border bg-surface-elevated px-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-[11px] font-semibold">
                  Đơn giá (VND/m)
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    required
                    value={form.unitPrice}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, unitPrice: event.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-surface-border bg-surface-elevated px-2 text-xs"
                  />
                </label>
                <label className="flex items-center gap-2 text-[11px] font-semibold">
                  Màu hiển thị
                  <input
                    type="color"
                    value={form.color}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, color: event.target.value }))
                    }
                    className="h-8 w-10 cursor-pointer"
                  />
                </label>
                <label className="col-span-2 flex items-center gap-2 text-[11px] font-semibold">
                  <input
                    type="checkbox"
                    checked={form.isMesh}
                    onChange={(event) =>
                      setForm((value) => ({ ...value, isMesh: event.target.checked }))
                    }
                  />
                  Kết cấu máng lưới
                </label>
              </div>

              {error && (
                <p role="alert" className="text-xs font-semibold text-rose-500">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                {editingTypeId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="h-9 rounded-lg px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-elevated cursor-pointer mr-auto"
                  >
                    Tạo loại mới
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setIsOpen(false);
                  }}
                  className="h-9 rounded-lg px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-elevated cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  {editingTypeId ? 'Cập nhật' : 'Lưu và chọn'}
                </button>
              </div>

              {customTypes.length > 0 && (
                <div className="pt-2 border-t border-surface-border space-y-1.5">
                  <p className="text-[11px] font-semibold text-ink-secondary">
                    Chủng loại tùy chỉnh đã lưu ({customTypes.length})
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                    {customTypes.map((item) => (
                      <div
                        key={item.type}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs ${
                          editingTypeId === item.type
                            ? 'border-emerald-500 bg-emerald-500/10'
                            : 'border-surface-border bg-surface-elevated'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.defaultColor }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold truncate text-[11px]">{item.name}</div>
                          <div className="text-[10px] text-ink-muted font-mono">
                            {item.specLabel} • {item.defaultUnitPrice.toLocaleString('vi-VN')} đ/m
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTypeId(item.type);
                            setForm(definitionToForm(item));
                            setError('');
                          }}
                          title="Chỉnh sửa"
                          className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary hover:bg-surface-panel hover:text-brand-500 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteCustomCableTrayType(item.type);
                            if (editingTypeId === item.type) resetForm();
                          }}
                          title="Xóa chủng loại"
                          className="h-7 w-7 rounded-md flex items-center justify-center text-ink-secondary hover:bg-rose-500/15 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          resetForm();
          setIsOpen(true);
        }}
        className="h-6 px-2 rounded-lg bg-surface-elevated hover:bg-emerald-600 hover:text-white border border-emerald-500/45 text-emerald-500 text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
      >
        + Quản lý loại
      </button>
      {modal}
    </>
  );
};
