import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  FileUp,
  FolderPlus,
  Lock,
  Sparkles,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { FURNITURE_CATEGORIES } from '../core/furniture/furnitureCatalog';
import { polygonCentroid, roundToMm } from '../core/geometry/geometryEngine';
import {
  detectModelFormat,
  parseCustomModelBuffer,
  registerParsedCustomModel,
  renderModelThumbnail,
  type ParsedCustomModel,
} from '../core/models/customModelLoader';
import { saveModelBinary } from '../core/models/customModelStorage';
import type { CustomModelAsset, CustomModelFormat, FurnitureCategory } from '../core/schema/kuboSchema';

const COLOR_OPTIONS = [
  '#94A3B8',
  '#CBD5E1',
  '#64748B',
  '#92400E',
  '#A16207',
  '#0F766E',
  '#1D4ED8',
  '#F8FAFC',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ImportModelModal: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    importModelModalOpen,
    setImportModelModalOpen,
    addCustomModelToLibrary,
    addCustomModelInstance,
    setActiveTool,
    setActiveCustomModel,
  } = useKuboStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<CustomModelFormat | null>(null);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [parsed, setParsed] = useState<ParsedCustomModel | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<FurnitureCategory>('living');
  const [unitMode, setUnitMode] = useState<'auto' | 'm' | 'cm' | 'mm'>('auto');
  const [width, setWidth] = useState(1.0);
  const [depth, setDepth] = useState(1.0);
  const [height, setHeight] = useState(1.0);
  const [lockAspect, setLockAspect] = useState(true);
  const [defaultColor, setDefaultColor] = useState('#94A3B8');
  const [defaultPrice, setDefaultPrice] = useState(5000000);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const resetForm = () => {
    setFileName('');
    setFormat(null);
    setBuffer(null);
    setParsed(null);
    setName('');
    setCategory('living');
    setUnitMode('auto');
    setWidth(1.0);
    setDepth(1.0);
    setHeight(1.0);
    setLockAspect(true);
    setDefaultColor('#94A3B8');
    setDefaultPrice(5000000);
    setError(null);
  };

  useEffect(() => {
    if (!importModelModalOpen) {
      resetForm();
    }
  }, [importModelModalOpen]);

  // Re-parse whenever buffer, format, unitMode, or defaultColor changes
  useEffect(() => {
    if (!buffer || !format) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    parseCustomModelBuffer(buffer.slice(0), format, unitMode, defaultColor)
      .then((res) => {
        if (cancelled) return;
        setParsed(res);
        setWidth(res.naturalSize.width);
        setDepth(res.naturalSize.depth);
        setHeight(res.naturalSize.height);
        setIsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setParsed(null);
        setError(err instanceof Error ? err.message : 'Không thể đọc mô hình 3D này.');
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buffer, format, unitMode, defaultColor]);

  // Render live interactive 3D preview inside modal
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!importModelModalOpen || !container || !parsed) return;

    const w = Math.max(240, container.clientWidth);
    const h = Math.max(220, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.02, 200);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.6;

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.15);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfffbeb, 1.35);
    dir.position.set(5, 9, 6);
    scene.add(dir);
    const fill = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fill.position.set(-5, 4, -5);
    scene.add(fill);

    const modelClone = parsed.prototype.clone(true);
    const sx = width / Math.max(0.05, parsed.naturalSize.width);
    const sy = height / Math.max(0.05, parsed.naturalSize.height);
    const sz = depth / Math.max(0.05, parsed.naturalSize.depth);
    modelClone.scale.set(sx, sy, sz);
    scene.add(modelClone);

    const span = Math.max(0.6, Math.hypot(width, depth, height));
    const gridSize = Math.max(2, Math.ceil(span * 2.5));
    const grid = new THREE.GridHelper(gridSize, Math.min(24, gridSize * 2), 0x6366f1, 0x334155);
    grid.position.y = -0.005;
    scene.add(grid);

    controls.target.set(0, height * 0.45, 0);
    camera.position.set(span * 1.15, height * 0.75 + span * 0.7, span * 1.25);
    controls.update();

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      controls.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [importModelModalOpen, parsed, width, depth, height]);

  if (!importModelModalOpen) return null;

  const handleFile = async (file: File) => {
    setError(null);
    const detected = detectModelFormat(file.name);
    if (!detected) {
      setError('Định dạng không hỗ trợ. Vui lòng chọn file .GLB, .GLTF, .OBJ, .STL hoặc .FBX.');
      return;
    }
    if (file.size > 40 * 1024 * 1024) {
      setError('File quá lớn (> 40MB). Nên tối ưu lưới trước khi import để giữ mượt 60 FPS.');
      return;
    }
    try {
      const arrayBuf = await file.arrayBuffer();
      const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setFileName(file.name);
      setName(baseName || 'Vật phẩm 3D');
      setFormat(detected);
      setUnitMode('auto');
      setBuffer(arrayBuf);
    } catch {
      setError('Không thể đọc tệp từ máy.');
    }
  };

  const handleDimensionChange = (axis: 'width' | 'depth' | 'height', nextVal: number) => {
    const safe = Math.max(0.05, Math.min(30, nextVal));
    if (!lockAspect) {
      if (axis === 'width') setWidth(roundToMm(safe));
      if (axis === 'depth') setDepth(roundToMm(safe));
      if (axis === 'height') setHeight(roundToMm(safe));
      return;
    }
    const base = axis === 'width' ? width : axis === 'depth' ? depth : height;
    const ratio = base > 0.01 ? safe / base : 1;
    setWidth(roundToMm(Math.max(0.05, width * ratio)));
    setDepth(roundToMm(Math.max(0.05, depth * ratio)));
    setHeight(roundToMm(Math.max(0.05, height * ratio)));
  };

  const handleCommit = async (placeImmediately: boolean) => {
    if (!parsed || !buffer || !format) return;
    setIsSaving(true);
    try {
      const modelId = `model-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await saveModelBinary(modelId, buffer);
      registerParsedCustomModel(modelId, parsed);
      const thumbnailDataUrl = renderModelThumbnail(parsed);

      const asset: CustomModelAsset = {
        id: modelId,
        name: name.trim() || fileName.replace(/\.[^.]+$/, '') || 'Vật phẩm 3D',
        fileName,
        format,
        category,
        width: roundToMm(width),
        depth: roundToMm(depth),
        height: roundToMm(height),
        defaultColor,
        defaultPrice: Math.max(0, Math.round(defaultPrice)),
        fileSizeBytes: buffer.byteLength,
        sourceUnit: parsed.detectedUnit,
        thumbnailDataUrl,
        createdAt: new Date().toISOString(),
      };

      addCustomModelToLibrary(asset);

      if (placeImmediately) {
        const floor = getActiveFloor(project, activeFloorIndex);
        const center =
          floor.rooms.length > 0
            ? polygonCentroid(floor.rooms[0].polygon)
            : { x: 0, y: 0 };
        addCustomModelInstance(asset.id, center);
        setActiveTool('select');
      } else {
        setActiveCustomModel(asset.id, true);
      }

      setImportModelModalOpen(false);
    } catch {
      setError('Đã xảy ra lỗi khi lưu mô hình vào Thư viện dự án.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5 select-none">
      <div className="w-full max-w-3xl max-h-[92vh] rounded-2xl border border-surface-border bg-surface-panel shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center shrink-0">
              <Box className="w-5 h-5 text-violet-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Import Mô hình Vật phẩm 3D vào Thư viện Dự án
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Hỗ trợ .GLB, .GLTF, .OBJ, .STL, .FBX (xuất từ SketchUp, Blender, 3ds Max, SolidWorks, AutoCAD)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setImportModelModalOpen(false)}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".glb,.gltf,.obj,.stl,.fbx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />

          {!buffer ? (
            /* Step 1: Dropzone */
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-10 text-center cursor-pointer transition-all space-y-3 ${
                isDraggingFile
                  ? 'border-violet-500 bg-violet-500/10'
                  : 'border-surface-border bg-surface-elevated/40 hover:border-violet-500/70 hover:bg-surface-elevated/70'
              }`}
            >
              <div className="w-14 h-14 mx-auto rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center">
                <Upload className="w-7 h-7 text-violet-500" />
              </div>
              <div>
                <div className="text-sm font-bold text-ink-primary">
                  Kéo thả file mô hình 3D vào đây hoặc nhấn để chọn tệp
                </div>
                <p className="text-xs text-ink-muted mt-1">
                  Tự động chuẩn hóa đơn vị bản vẽ (m / cm / mm), đặt đúng mặt sàn và tạo ảnh thu nhỏ 3D
                </p>
              </div>
              <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
                {['.GLB', '.GLTF', '.OBJ', '.STL', '.FBX'].map((ext) => (
                  <span
                    key={ext}
                    className="px-2 py-0.5 rounded-md bg-surface-panel border border-surface-border text-[10px] font-mono font-bold text-violet-400"
                  >
                    {ext}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            /* Step 2: Live 3D Preview + Calibration Form */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left: Live Interactive 3D Preview */}
              <div className="flex flex-col gap-2">
                <div className="relative h-64 md:h-72 rounded-xl border border-surface-border bg-slate-950 overflow-hidden">
                  <div ref={previewContainerRef} className="w-full h-full" />

                  {isLoading && (
                    <div className="absolute inset-0 bg-slate-950/75 flex items-center justify-center text-xs font-semibold text-white">
                      Đang phân tích hình học 3D...
                    </div>
                  )}

                  {parsed && (
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/85 border border-slate-700 text-[10px] font-mono font-semibold text-emerald-400">
                        {width.toFixed(2)} × {depth.toFixed(2)} × {height.toFixed(2)} m
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/85 border border-slate-700 text-[10px] font-mono text-slate-300 uppercase">
                        {format} • {formatBytes(buffer.byteLength)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-ink-muted truncate" title={fileName}>
                    Tệp: <strong className="text-ink-primary">{fileName}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg border border-surface-border bg-surface-elevated hover:border-violet-500 text-[11px] font-semibold text-ink-primary flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <FileUp className="w-3.5 h-3.5 text-violet-500" />
                    Chọn file khác
                  </button>
                </div>
              </div>

              {/* Right: Metadata & Scale Calibration */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-ink-secondary">Tên vật phẩm 3D</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Đèn chùm phòng khách, Bồn tắm đá..."
                    className="w-full h-9 px-3 rounded-lg border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-primary focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-secondary">Nhóm không gian</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as FurnitureCategory)}
                      className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      {FURNITURE_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-secondary">Đơn vị gốc file 3D</label>
                    <select
                      value={unitMode}
                      onChange={(e) => setUnitMode(e.target.value as 'auto' | 'm' | 'cm' | 'mm')}
                      className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="auto">
                        Tự động ({parsed?.detectedUnit ?? 'm'})
                      </option>
                      <option value="m">Mét (m)</option>
                      <option value="cm">Centimet (cm)</option>
                      <option value="mm">Milimet (mm)</option>
                    </select>
                  </div>
                </div>

                {/* Calibrated Dimensions (W x D x H) with Aspect Ratio Lock */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-ink-secondary">
                      Kích thước trong dự án (m)
                    </label>
                    <button
                      type="button"
                      onClick={() => setLockAspect((v) => !v)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold flex items-center gap-1 cursor-pointer border ${
                        lockAspect
                          ? 'bg-violet-500/15 border-violet-500/40 text-violet-400'
                          : 'bg-surface-elevated border-surface-border text-ink-muted'
                      }`}
                    >
                      {lockAspect ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      <span>{lockAspect ? 'Khóa tỷ lệ' : 'Tự do'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <span className="block text-[10px] text-ink-muted mb-0.5">Rộng (X)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        value={width}
                        onChange={(e) => handleDimensionChange('width', Number(e.target.value) || 0.5)}
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-ink-muted mb-0.5">Sâu (Y)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        value={depth}
                        onChange={(e) => handleDimensionChange('depth', Number(e.target.value) || 0.5)}
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] text-ink-muted mb-0.5">Cao (Z)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        value={height}
                        onChange={(e) => handleDimensionChange('height', Number(e.target.value) || 0.5)}
                        className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* Color (for untextured OBJ/STL) + Estimated Price */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-secondary">
                      Màu mặc định (OBJ/STL)
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {COLOR_OPTIONS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setDefaultColor(hex)}
                          style={{ backgroundColor: hex }}
                          className={`w-6 h-6 rounded-md border-2 cursor-pointer ${
                            defaultColor === hex
                              ? 'border-white ring-2 ring-violet-500'
                              : 'border-surface-border'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-secondary">Đơn giá dự toán (VNĐ)</label>
                    <input
                      type="number"
                      step={500000}
                      min={0}
                      value={defaultPrice}
                      onChange={(e) => setDefaultPrice(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-emerald-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/12 p-3 flex items-center gap-2 text-xs text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-surface-border bg-surface-elevated/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <span>Sau khi thêm, kéo-thả trực tiếp từ Thư viện vào 2D hoặc 3D để bố trí & chỉnh sửa</span>
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setImportModelModalOpen(false)}
              className="h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!parsed || isLoading || isSaving}
              onClick={() => void handleCommit(false)}
              className="h-9 px-3.5 rounded-xl border border-violet-500/50 bg-violet-500/15 hover:bg-violet-600 text-violet-300 hover:text-white disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Lưu vào Thư viện</span>
            </button>
            <button
              type="button"
              disabled={!parsed || isLoading || isSaving}
              onClick={() => void handleCommit(true)}
              className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Lưu & Đặt ngay vào dự án</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
