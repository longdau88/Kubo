import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertCircle,
  Clock,
  Download,
  FilePlus2,
  FolderOpen,
  Home,
  Layers,
  Save,
  Server,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useKuboStore, type SavedProjectEntry } from '../store/useKuboStore';
import { hydrateProjectForExport } from '../core/export/projectExporter';

function formatSavedTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function downloadJsonFile(entry: SavedProjectEntry) {
  const slug =
    entry.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-project';
  const portable = await hydrateProjectForExport(entry.project);
  const blob = new Blob([JSON.stringify(portable, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.kubo.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ProjectManagerModal: React.FC = () => {
  const {
    projectName,
    projectId,
    savedProjects,
    isDirty,
    projectModalMode,
    setProjectModalMode,
    createBlankProject,
    saveCurrentProject,
    openSavedProject,
    deleteSavedProject,
    importProjectJson,
    loadSampleProject,
    loadSampleCompoundProject,
    loadBchhServerRoomProject,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      projectName: s.project.name,
      projectId: s.project.id,
      savedProjects: s.savedProjects,
      isDirty: s.isDirty,
      projectModalMode: s.projectModalMode,
      setProjectModalMode: s.setProjectModalMode,
      createBlankProject: s.createBlankProject,
      saveCurrentProject: s.saveCurrentProject,
      openSavedProject: s.openSavedProject,
      deleteSavedProject: s.deleteSavedProject,
      importProjectJson: s.importProjectJson,
      loadSampleProject: s.loadSampleProject,
      loadSampleCompoundProject: s.loadSampleCompoundProject,
      loadBchhServerRoomProject: s.loadBchhServerRoomProject,
      showToast: s.showToast,
    }))
  );

  const [newName, setNewName] = useState('Công trình khảo sát mới');
  const [newClient, setNewClient] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newCeiling, setNewCeiling] = useState('2.8');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Only initialize the New Project form when opening or switching to 'new' mode
  // (NOT when savedProjects.length changes after clicking "Lưu trước"!)
  useEffect(() => {
    if (projectModalMode === 'new') {
      const count = useKuboStore.getState().savedProjects.length;
      setNewName(`Công trình khảo sát #${count + 1}`);
      setNewClient('');
      setNewAddress('');
      setNewCeiling('2.8');
    }
    setImportError(null);
  }, [projectModalMode]);

  if (!projectModalMode) return null;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createBlankProject({
      name: newName,
      clientName: newClient || 'Khách hàng mới',
      address: newAddress || 'Chưa cập nhật địa chỉ',
      ceilingHeight: parseFloat(newCeiling) || 2.8,
    });
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importProjectJson(String(reader.result ?? ''));
      if (!res.ok && res.error) {
        setImportError(res.error);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-6 kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setProjectModalMode(null);
      }}
    >
      <div className="w-full sm:max-w-2xl max-h-[92dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel text-ink-primary shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Mobile Grab Handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-surface-border" />
        </div>
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-surface-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setProjectModalMode('new')}
              className={`h-9 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all whitespace-nowrap ${
                projectModalMode === 'new'
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>Tạo mới</span>
            </button>
            <button
              type="button"
              onClick={() => setProjectModalMode('open')}
              className={`h-9 px-2.5 sm:px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all whitespace-nowrap ${
                projectModalMode === 'open'
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-surface-elevated text-ink-secondary border-surface-border hover:text-ink-primary'
              }`}
            >
              <FolderOpen className="w-4 h-4 shrink-0" />
              <span>Dự án đã lưu</span>
              <span
                className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  projectModalMode === 'open'
                    ? 'bg-white/20 text-white'
                    : 'bg-brand-500/15 text-brand-500'
                }`}
              >
                {savedProjects.length}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setProjectModalMode(null)}
            className="h-9 w-9 rounded-xl bg-surface-elevated border border-surface-border flex items-center justify-center text-ink-secondary hover:text-ink-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unsaved Changes Banner */}
        {isDirty && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-500 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Dự án hiện tại <strong>"{projectName}"</strong> có thay đổi chưa lưu.
              </span>
            </div>
            <button
              type="button"
              onClick={() => saveCurrentProject()}
              className="h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Lưu trước
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {projectModalMode === 'new' ? (
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-ink-secondary">Tên công trình / Dự án *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="VD: Căn hộ 2PN tòa S2, Nhà phố Q7..."
                  className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chủ đầu tư</label>
                  <input
                    type="text"
                    value={newClient}
                    onChange={(e) => setNewClient(e.target.value)}
                    placeholder="VD: Anh Minh Quân"
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">Chiều cao trần mặc định (m)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="2.0"
                    max="6.0"
                    value={newCeiling}
                    onChange={(e) => setNewCeiling(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-sm font-mono font-semibold text-ink-primary focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-ink-secondary">Địa chỉ công trình</label>
                <input
                  type="text"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  placeholder="VD: TP. Thủ Đức, TP.HCM"
                  className="w-full h-10 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs text-ink-primary focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProjectModalMode(null)}
                  className="h-10 px-4 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold flex items-center gap-2 shadow-md cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  Tạo dự án mới trống
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Local Saved Projects List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                    Dự án đã lưu trên thiết bị ({savedProjects.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-3 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-xs font-semibold text-ink-primary flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-brand-500" />
                    Mở file .kubo.json...
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.kubo.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>

                {importError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-500">
                    {importError}
                  </div>
                )}

                {savedProjects.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-surface-border p-8 text-center space-y-2">
                    <FolderOpen className="w-8 h-8 text-ink-muted mx-auto opacity-60" />
                    <div className="text-sm font-semibold text-ink-primary">Chưa có dự án nào được lưu</div>
                    <p className="text-xs text-ink-muted max-w-sm mx-auto">
                      Sau khi vẽ tường hoặc quét 3D, bấm nút <strong>Lưu</strong> (hoặc <code className="font-mono">Ctrl+S</code>) trên thanh công cụ để lưu dự án vào danh sách này.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {savedProjects.map((entry) => {
                      const isCurrent = entry.id === projectId;
                      return (
                        <div
                          key={entry.id}
                          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isCurrent
                              ? 'border-brand-500 bg-brand-500/8'
                              : 'border-surface-border bg-surface-elevated/60 hover:border-brand-500/50'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-ink-primary truncate">
                                {entry.name}
                              </span>
                              {isCurrent && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-500 shrink-0">
                                  Đang mở
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                              <span className="flex items-center gap-1">
                                <Layers className="w-3 h-3 text-brand-500" />
                                {entry.wallCount} tường • {entry.roomCount} phòng ({entry.totalFloorArea} m²)
                              </span>
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatSavedTime(entry.savedAt)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openSavedProject(entry.id)}
                              className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Mở
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void downloadJsonFile(entry).catch(() =>
                                  showToast('Không thể xuất bản sao .kubo.json.')
                                );
                              }}
                              title="Tải bản sao .kubo.json"
                              className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel hover:border-brand-500 text-ink-secondary hover:text-ink-primary flex items-center justify-center cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteSavedProject(entry.id)}
                              title="Xóa khỏi danh sách đã lưu"
                              className="h-8 w-8 rounded-lg border border-surface-border bg-surface-panel hover:bg-rose-500 hover:border-rose-500 text-ink-secondary hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Project Workspace Templates */}
              <div className="pt-3 border-t border-surface-border space-y-2.5">
                <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/8 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                      <Server className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-ink-primary">
                        Phòng Máy Chủ Sở Chỉ Huy — BCHH (Gói MS-01)
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Đúng kích thước BV-01..07 (3.35×5.48m), sàn nâng +300, 7 Rack, 2×UPS 20kVA, máng cáp âm sàn & TĐ.PP V4
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => loadBchhServerRoomProject('pa1')}
                      className="h-8 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      Mở PA1
                    </button>
                    <button
                      type="button"
                      onClick={() => loadBchhServerRoomProject('pa2')}
                      className="h-8 px-2.5 rounded-lg border border-amber-500/50 bg-amber-500/15 hover:bg-amber-600 hover:text-white text-amber-400 text-xs font-bold cursor-pointer transition-colors"
                    >
                      Mở PA2
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-brand-500/12 text-brand-500 flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink-primary">
                        Mẫu Tổng mặt bằng Phân khu Kho (K61)
                      </div>
                      <div className="text-[11px] text-ink-muted truncate">
                        8 nhà kho/chỉ huy, tuyến cáp quang, hố ga, camera & cảm biến ELV
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={loadSampleCompoundProject}
                    className="h-8 px-3 rounded-lg border border-brand-500/40 bg-brand-500/10 hover:bg-brand-600 hover:text-white text-brand-400 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                  >
                    Mở Phân khu
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                      <Home className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink-primary">Mẫu Căn hộ 2PN nội thất</div>
                      <div className="text-[11px] text-ink-muted truncate">
                        Căn hộ 54 m², đầy đủ tường, cửa, nội thất 3D & ghim hiện trường
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={loadSampleProject}
                    className="h-8 px-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 hover:text-white text-emerald-500 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                  >
                    Mở mẫu 2PN
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
