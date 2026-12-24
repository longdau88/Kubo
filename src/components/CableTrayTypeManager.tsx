import React, { useState } from 'react';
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

export const CableTrayTypeManager: React.FC = () => {
  const addCustomCableTrayType = useKuboStore((state) => state.addCustomCableTrayType);
  const setActiveCableTrayType = useKuboStore((state) => state.setActiveCableTrayType);
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [error, setError] = useState('');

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

    const type = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const width = widthMm / 1000;
    const height = heightMm / 1000;
    const definition = {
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

    if (!addCustomCableTrayType(definition)) return;
    setActiveCableTrayType(type, false);
    setForm(INITIAL_FORM);
    setError('');
    setIsOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError('');
          setIsOpen(true);
        }}
        className="h-6 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold whitespace-nowrap cursor-pointer"
      >
        + Thêm loại
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="cable-tray-type-title"
            onSubmit={saveType}
            className="w-full max-w-md space-y-3 rounded-2xl border border-surface-border bg-surface-panel p-4 text-ink-primary shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="cable-tray-type-title" className="text-sm font-bold">
                  Thêm chủng loại máng
                </h2>
                <p className="mt-1 text-[11px] text-ink-muted">
                  Loại mới được lưu vào dự án và danh mục trên thiết bị.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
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
                  onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))}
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
                  onChange={(event) => setForm((value) => ({ ...value, color: event.target.value }))}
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

            {error && <p role="alert" className="text-xs font-semibold text-rose-500">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="h-9 rounded-lg px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-elevated cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                Lưu và chọn
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
