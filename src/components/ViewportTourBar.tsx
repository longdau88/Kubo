import React, { useRef, useState } from 'react';
import { Bookmark, ChevronDown, Download, Trash2, Video, VideoOff } from 'lucide-react';
import type * as THREE from 'three';
import { useKuboStore } from '../store/useKuboStore';
import { exportObject3DToGlb, exportObject3DToUsdz } from '../core/export/scene3DExporter';

interface ViewportTourBarProps {
  scope: 'building' | 'site';
  getCameraState: () => {
    position: { x: number; y: number; z: number };
    target: { x: number; y: number; z: number };
    fov: number;
  } | null;
  getCanvasElement: () => HTMLCanvasElement | null;
  getExportRoot: () => THREE.Object3D | null;
  onFlyTo: (pos: { x: number; y: number; z: number }, target: { x: number; y: number; z: number }, fov?: number) => void;
}

export const ViewportTourBar: React.FC<ViewportTourBarProps> = ({
  scope,
  getCameraState,
  getCanvasElement,
  getExportRoot,
  onFlyTo,
}) => {
  const project = useKuboStore((s) => s.project);
  const activeFloorIndex = useKuboStore((s) => s.activeFloorIndex);
  const addCameraBookmark = useKuboStore((s) => s.addCameraBookmark);
  const deleteCameraBookmark = useKuboStore((s) => s.deleteCameraBookmark);
  const showToast = useKuboStore((s) => s.showToast);

  const [menuOpen, setMenuOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [recording, setRecording] = useState(false);
  const [exporting, setExporting] = useState<'glb' | 'usdz' | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const bookmarks = (project.cameraBookmarks ?? []).filter((b) => b.scope === scope);
  const slug =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'kubo-3d';

  const handleSaveBookmark = () => {
    const cam = getCameraState();
    if (!cam) return;
    const canvas = getCanvasElement();
    let thumb: string | undefined;
    try {
      thumb = canvas ? canvas.toDataURL('image/jpeg', 0.45) : undefined;
    } catch {
      thumb = undefined;
    }
    const label = newName.trim() || `Góc nhìn #${bookmarks.length + 1}`;
    addCameraBookmark({
      name: label,
      scope,
      floorIndex: activeFloorIndex,
      position: cam.position,
      target: cam.target,
      fov: cam.fov,
      thumbnailDataUrl: thumb,
    });
    setNewName('');
  };

  const handleToggleRecord = () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    const canvas = getCanvasElement();
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      showToast('Trình duyệt hiện tại không hỗ trợ quay video Canvas.');
      return;
    }
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${slug}-${scope}-tour.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast('Đã xuất video Tour 3D (.webm) thành công.');
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      showToast('Đang quay Video Tour 3D... Hãy xoay/di chuyển camera rồi bấm Dừng.');
    } catch {
      showToast('Không thể khởi tạo trình quay Video 3D.');
    }
  };

  const handleExport3D = async (format: 'glb' | 'usdz') => {
    const root = getExportRoot();
    if (!root) {
      showToast('Chưa sẵn sàng mô hình 3D để xuất.');
      return;
    }
    setExporting(format);
    try {
      if (format === 'glb') {
        await exportObject3DToGlb(root, `${slug}-${scope}.glb`);
        showToast('Đã xuất mô hình 3D chuẩn .GLB thành công.');
      } else {
        await exportObject3DToUsdz(root, `${slug}-${scope}.usdz`);
        showToast('Đã xuất mô hình Apple AR Quick Look (.USDZ) thành công.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : `Lỗi khi xuất file .${format}`);
    } finally {
      setExporting(null);
      setMenuOpen(false);
    }
  };

  return (
    <div className="relative flex items-center gap-1">
      <button
        type="button"
        onClick={handleToggleRecord}
        title={recording ? 'Dừng quay và tải Video Tour 3D (.webm)' : 'Quay Video Tour 3D (.webm)'}
        className={`h-8 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
          recording
            ? 'bg-rose-600 text-white border-rose-500 animate-pulse'
            : 'bg-surface-panel/90 border-surface-border text-ink-primary hover:border-brand-500'
        }`}
      >
        {recording ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5 text-rose-400" />}
        <span className="hidden sm:inline">{recording ? 'Dừng quay' : 'Quay Video'}</span>
      </button>

      <div className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title="Góc nhìn 3D đã lưu & Xuất mô hình .GLB/.USDZ"
          className="h-8 px-2 rounded-lg bg-surface-panel/90 border border-surface-border text-[11px] font-semibold text-ink-primary hover:border-brand-500 flex items-center gap-1 cursor-pointer"
        >
          <Bookmark className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden sm:inline">Góc nhìn ({bookmarks.length})</span>
          <ChevronDown className="w-3 h-3 text-ink-muted" />
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
            <div className="absolute bottom-10 right-0 w-72 rounded-xl border border-surface-border bg-surface-panel shadow-2xl p-2.5 z-40 space-y-2.5 text-ink-primary">
              <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                Lưu góc nhìn 3D (Presentation)
              </div>
              <div className="flex gap-1.5">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="VD: Phòng máy chủ, Cổng chính..."
                  className="flex-1 h-8 px-2 rounded-lg bg-surface-elevated border border-surface-border text-xs focus:outline-none focus:border-brand-500"
                />
                <button
                  type="button"
                  onClick={handleSaveBookmark}
                  className="h-8 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Lưu
                </button>
              </div>

              {bookmarks.length > 0 ? (
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {bookmarks.map((bm) => (
                    <div
                      key={bm.id}
                      className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-surface-elevated/70 hover:bg-surface-elevated border border-surface-border/60"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onFlyTo(bm.position, bm.target, bm.fov);
                          setMenuOpen(false);
                        }}
                        className="flex-1 text-left text-xs font-semibold truncate cursor-pointer hover:text-brand-400"
                      >
                        {bm.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCameraBookmark(bm.id)}
                        className="p-1 text-ink-muted hover:text-rose-400 cursor-pointer"
                        title="Xóa góc nhìn"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-ink-muted">
                  Chưa có góc nhìn nào. Di chuyển 3D đến góc đẹp rồi bấm Lưu.
                </div>
              )}

              <div className="pt-2 border-t border-surface-border space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  Xuất mô hình 3D trực tiếp
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={exporting !== null}
                    onClick={() => void handleExport3D('glb')}
                    className="h-8 px-2 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-600 text-sky-400 hover:text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exporting === 'glb' ? 'Đang xuất...' : 'Xuất .GLB'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={exporting !== null}
                    onClick={() => void handleExport3D('usdz')}
                    className="h-8 px-2 rounded-lg border border-violet-500/40 bg-violet-500/10 hover:bg-violet-600 text-violet-400 hover:text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exporting === 'usdz' ? 'Đang xuất...' : 'AR .USDZ'}</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
