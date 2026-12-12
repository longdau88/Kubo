import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  FileCode2,
  FileUp,
  FolderPlus,
  Layers,
  LayoutGrid,
  Lock,
  Sparkles,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { FURNITURE_CATEGORIES } from '../core/furniture/furnitureCatalog';
import { polygonCentroid, roundToMm, wallAngle, wallLength } from '../core/geometry/geometryEngine';
import {
  detectModelFormat,
  parseCustomModelBuffer,
  registerParsedCustomModel,
  renderModelThumbnail,
  type ParsedCustomModel,
} from '../core/models/customModelLoader';
import {
  extractFloorplanFromDxf,
  parseDxfText,
  selectDefaultItemLayers,
  type DxfFloorplanResult,
  type DxfItemOrientation,
  type ParsedDxfDocument,
} from '../core/models/dxfImporter';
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
    applyImportedDxfFloorplan,
    setActiveTool,
    setActiveCustomModel,
  } = useKuboStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<CustomModelFormat | null>(null);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [parsed, setParsed] = useState<ParsedCustomModel | null>(null);

  // AutoCAD DXF-specific states
  const [dxfDoc, setDxfDoc] = useState<ParsedDxfDocument | null>(null);
  const [dxfMode, setDxfMode] = useState<'asset' | 'floorplan'>('asset');
  const [dxfOrientation, setDxfOrientation] = useState<DxfItemOrientation>('plan');
  const [dxfSolidFill, setDxfSolidFill] = useState(true);
  const [selectedDxfLayers, setSelectedDxfLayers] = useState<string[]>([]);
  const [mergeDoubleWalls, setMergeDoubleWalls] = useState(true);
  const [planCeilingHeight, setPlanCeilingHeight] = useState(2.8);
  const [planWallThickness, setPlanWallThickness] = useState(0.15);

  // Asset parameters (for 3D models & extruded CAD/SVG objects)
  const [name, setName] = useState('');
  const [category, setCategory] = useState<FurnitureCategory>('living');
  const [unitMode, setUnitMode] = useState<'auto' | 'm' | 'cm' | 'mm'>('auto');
  const [extrudeHeight, setExtrudeHeight] = useState(0.85);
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
    setDxfDoc(null);
    setDxfMode('asset');
    setDxfOrientation('plan');
    setDxfSolidFill(true);
    setSelectedDxfLayers([]);
    setMergeDoubleWalls(true);
    setPlanCeilingHeight(2.8);
    setPlanWallThickness(0.15);
    setName('');
    setCategory('living');
    setUnitMode('auto');
    setExtrudeHeight(0.85);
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

  // Compute live DXF floorplan extraction when in DXF Floorplan mode
  const dxfFloorplan: DxfFloorplanResult | null = useMemo(() => {
    if (!dxfDoc || format !== 'dxf' || dxfMode !== 'floorplan') return null;
    return extractFloorplanFromDxf(dxfDoc, {
      unitOverride: unitMode,
      wallHeight: planCeilingHeight,
      defaultWallThickness: planWallThickness,
      selectedLayers: selectedDxfLayers.length > 0 ? new Set(selectedDxfLayers) : undefined,
      mergeDoubleWalls,
    });
  }, [dxfDoc, format, dxfMode, unitMode, planCeilingHeight, planWallThickness, selectedDxfLayers, mergeDoubleWalls]);

  // Re-parse Asset 3D geometry whenever buffer, format, unitMode, defaultColor, extrudeHeight, or DXF item options change
  useEffect(() => {
    if (!buffer || !format) return;
    if (format === 'dxf' && dxfMode === 'floorplan') return;

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    parseCustomModelBuffer(
      buffer.slice(0),
      format,
      unitMode,
      defaultColor,
      extrudeHeight,
      format === 'dxf'
        ? {
            orientation: dxfOrientation,
            selectedLayers: selectedDxfLayers,
            solidFill: dxfSolidFill,
          }
        : undefined
    )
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
        setError(err instanceof Error ? err.message : 'Không thể đọc file mô hình / bản vẽ này.');
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buffer, format, dxfMode, unitMode, defaultColor, extrudeHeight, dxfOrientation, dxfSolidFill, selectedDxfLayers]);

  // Render live interactive 3D preview inside modal (works for both Asset mode & DXF Floorplan mode!)
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!importModelModalOpen || !container) return;

    const isFloorplanPreview = format === 'dxf' && dxfMode === 'floorplan';
    if (!isFloorplanPreview && !parsed) return;
    if (isFloorplanPreview && (!dxfFloorplan || dxfFloorplan.walls.length === 0)) {
      container.innerHTML = '';
      return;
    }

    const w = Math.max(240, container.clientWidth);
    const h = Math.max(220, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.02, 250);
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
    controls.autoRotateSpeed = 1.4;

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.15);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfffbeb, 1.35);
    dir.position.set(8, 14, 10);
    scene.add(dir);
    const fill = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fill.position.set(-8, 6, -8);
    scene.add(fill);

    let span = 2.0;
    let targetY = 0.6;

    if (isFloorplanPreview && dxfFloorplan) {
      const planGroup = new THREE.Group();
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 });
      const roomMat = new THREE.MeshStandardMaterial({
        color: 0xc29b6f,
        roughness: 0.75,
        side: THREE.DoubleSide,
      });

      for (const room of dxfFloorplan.rooms) {
        if (room.polygon.length < 3) continue;
        const shape = new THREE.Shape();
        shape.moveTo(room.polygon[0].x, -room.polygon[0].y);
        for (let i = 1; i < room.polygon.length; i++) {
          shape.lineTo(room.polygon[i].x, -room.polygon[i].y);
        }
        shape.closePath();
        const fMesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), roomMat);
        fMesh.rotation.x = -Math.PI / 2;
        fMesh.position.y = 0.015;
        planGroup.add(fMesh);
      }

      for (const wall of dxfFloorplan.walls) {
        const len = wallLength(wall);
        const ang = wallAngle(wall);
        const wg = new THREE.Group();
        wg.position.set(wall.start.x, 0, wall.start.y);
        wg.rotation.y = -ang;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(len, wall.height, wall.thickness),
          wallMat
        );
        mesh.position.set(len / 2, wall.height / 2, 0);
        wg.add(mesh);
        planGroup.add(wg);
      }

      scene.add(planGroup);
      const box = new THREE.Box3().setFromObject(planGroup);
      const size = new THREE.Vector3();
      box.getSize(size);
      span = Math.max(4, Math.hypot(size.x, size.z) * 0.9);
      targetY = planCeilingHeight * 0.4;
    } else if (parsed) {
      const modelClone = parsed.prototype.clone(true);
      const sx = width / Math.max(0.05, parsed.naturalSize.width);
      const sy = height / Math.max(0.05, parsed.naturalSize.height);
      const sz = depth / Math.max(0.05, parsed.naturalSize.depth);
      modelClone.scale.set(sx, sy, sz);
      scene.add(modelClone);
      span = Math.max(0.6, Math.hypot(width, depth, height));
      targetY = height * 0.45;
    }

    const gridSize = Math.max(2, Math.ceil(span * 2.2));
    const grid = new THREE.GridHelper(gridSize, Math.min(28, gridSize * 2), 0x6366f1, 0x334155);
    grid.position.y = -0.005;
    scene.add(grid);

    controls.target.set(0, targetY, 0);
    camera.position.set(span * 1.15, targetY + span * 0.85, span * 1.25);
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
  }, [importModelModalOpen, parsed, format, dxfMode, dxfFloorplan, width, depth, height, planCeilingHeight]);

  if (!importModelModalOpen) return null;

  const handleFile = async (file: File) => {
    setError(null);
    if (file.name.trim().toLowerCase().endsWith('.dwg')) {
      setError(
        'File .DWG là định dạng đóng độc quyền của Autodesk AutoCAD. Trong AutoCAD, hãy chọn Save As → AutoCAD DXF (.dxf) rồi kéo thả file .DXF vào đây để dựng 3D ngay lập tức.'
      );
      return;
    }
    const detected = detectModelFormat(file.name);
    if (!detected) {
      setError(
        'Định dạng không hỗ trợ. Vui lòng chọn file AutoCAD .DXF, Vector .SVG hoặc Mô hình 3D (.GLB, .GLTF, .OBJ, .STL, .FBX).'
      );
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

      if (detected === 'dxf') {
        const text = new TextDecoder().decode(arrayBuf);
        const doc = parseDxfText(text);
        setDxfDoc(doc);
        // Default to Item/Object 3D mode with annotation layers (DIM/TEXT/DEFPOINTS) auto-excluded
        setDxfMode('asset');
        setDxfOrientation('plan');
        setDxfSolidFill(true);
        setSelectedDxfLayers(selectDefaultItemLayers(doc.layers));
      } else {
        setDxfDoc(null);
        setDxfMode('asset');
        setSelectedDxfLayers([]);
      }
    } catch {
      setError('Không thể đọc tệp từ máy.');
    }
  };

  const toggleDxfLayer = (layer: string) => {
    setSelectedDxfLayers((prev) =>
      prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer]
    );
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

  const handleCommitAsset = async (placeImmediately: boolean) => {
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
        extrudeHeight: format === 'dxf' || format === 'svg' ? extrudeHeight : undefined,
        dxfOrientation: format === 'dxf' ? dxfOrientation : undefined,
        dxfLayers: format === 'dxf' ? selectedDxfLayers : undefined,
        dxfSolidFill: format === 'dxf' ? dxfSolidFill : undefined,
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

  const handleCommitDxfFloorplan = () => {
    if (!dxfFloorplan || dxfFloorplan.walls.length === 0) {
      setError('Không tìm thấy đoạn tường nào trong các layer đã chọn. Hãy chọn thêm layer hoặc kiểm tra đơn vị bản vẽ.');
      return;
    }
    applyImportedDxfFloorplan(dxfFloorplan.walls, dxfFloorplan.rooms, name.trim() || undefined);
  };

  const isCad2DExtrudable = format === 'dxf' || format === 'svg';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5 select-none">
      <div className="w-full max-w-3xl max-h-[92vh] rounded-2xl border border-surface-border bg-surface-panel shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center shrink-0">
              <FileCode2 className="w-5 h-5 text-violet-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Import Bản vẽ AutoCAD (.DXF) & Mô hình 3D vào Dự án
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Hỗ trợ AutoCAD .DXF, Vector .SVG và 3D (.GLB, .GLTF, .OBJ, .STL, .FBX)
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
            accept=".dxf,.svg,.glb,.gltf,.obj,.stl,.fbx,.dwg"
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
              className={`rounded-2xl border-2 border-dashed p-9 text-center cursor-pointer transition-all space-y-3 ${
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
                  Kéo thả bản vẽ AutoCAD (.DXF) hoặc file 3D vào đây để chọn tệp
                </div>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Với file <strong>AutoCAD .DXF</strong>, bạn có thể <strong>đùn khối thành Vật phẩm 3D</strong> lưu vào Thư viện dự án hoặc <strong>dựng thẳng Mặt bằng Tường & Phòng 3D</strong>.
                </p>
              </div>
              <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
                <span className="px-2.5 py-0.5 rounded-md bg-brand-600/20 border border-brand-500/40 text-[10px] font-mono font-bold text-brand-400">
                  .DXF (AutoCAD)
                </span>
                {['.GLB', '.GLTF', '.OBJ', '.STL', '.FBX', '.SVG'].map((ext) => (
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
            /* Step 2: Live 3D Preview + Calibration / Floorplan Controls */
            <div className="space-y-3.5">
              {/* AutoCAD DXF Mode Switcher */}
              {format === 'dxf' && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-surface-elevated border border-surface-border">
                  <button
                    type="button"
                    onClick={() => setDxfMode('asset')}
                    className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      dxfMode === 'asset'
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <Box className="w-4 h-4" />
                    <span>Vật phẩm 3D (Thêm vào Thư viện)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDxfMode('floorplan')}
                    className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      dxfMode === 'floorplan'
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                    <span>Dựng Mặt bằng Tường 3D (Floorplan)</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Left: Live Interactive 3D Preview */}
                <div className="flex flex-col gap-2">
                  <div className="relative h-64 md:h-76 rounded-xl border border-surface-border bg-slate-950 overflow-hidden">
                    <div ref={previewContainerRef} className="w-full h-full" />

                    {isLoading && (
                      <div className="absolute inset-0 bg-slate-950/75 flex items-center justify-center text-xs font-semibold text-white">
                        Đang dựng khối 3D từ bản vẽ...
                      </div>
                    )}

                    {format === 'dxf' && dxfMode === 'floorplan' && dxfFloorplan && (
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                        <span className="px-2 py-0.5 rounded-md bg-slate-900/85 border border-slate-700 text-[10px] font-mono font-semibold text-emerald-400">
                          {dxfFloorplan.stats.wallCount} tường • {dxfFloorplan.stats.roomCount} phòng kín
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-900/85 border border-slate-700 text-[10px] font-mono text-slate-300 uppercase">
                          DXF • {dxfFloorplan.detectedUnit}
                        </span>
                      </div>
                    )}

                    {dxfMode === 'asset' && parsed && (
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

                {/* Right: Mode-Specific Configuration */}
                {format === 'dxf' && dxfMode === 'floorplan' && dxfDoc ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-ink-secondary">Đơn vị bản vẽ CAD</label>
                        <select
                          value={unitMode}
                          onChange={(e) => setUnitMode(e.target.value as 'auto' | 'm' | 'cm' | 'mm')}
                          className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                        >
                          <option value="auto">Tự động ({dxfFloorplan?.detectedUnit ?? 'mm'})</option>
                          <option value="mm">Milimet (mm)</option>
                          <option value="cm">Centimet (cm)</option>
                          <option value="m">Mét (m)</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-ink-secondary">Chiều cao tường (m)</label>
                        <input
                          type="number"
                          step={0.1}
                          min={1.8}
                          max={8.0}
                          value={planCeilingHeight}
                          onChange={(e) => setPlanCeilingHeight(Math.max(1.8, Number(e.target.value) || 2.8))}
                          className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 items-center">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-ink-secondary">Bề dày tường (mm)</label>
                        <select
                          value={planWallThickness}
                          onChange={(e) => setPlanWallThickness(Number(e.target.value))}
                          className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                        >
                          <option value={0.11}>110 mm</option>
                          <option value={0.15}>150 mm</option>
                          <option value={0.2}>200 mm</option>
                          <option value={0.22}>220 mm</option>
                        </select>
                      </div>
                      <label className="flex items-center gap-2 pt-4 cursor-pointer text-xs text-ink-primary font-medium">
                        <input
                          type="checkbox"
                          checked={mergeDoubleWalls}
                          onChange={(e) => setMergeDoubleWalls(e.target.checked)}
                          className="w-4 h-4 accent-brand-600 rounded"
                        />
                        <span>Gộp nét đôi tường CAD</span>
                      </label>
                    </div>

                    {/* DXF Layer Filter */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-semibold text-ink-secondary flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5 text-brand-500" />
                          Chọn Layer tường ({selectedDxfLayers.length}/{dxfDoc.layers.length})
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDxfLayers(
                              selectedDxfLayers.length === dxfDoc.layers.length ? [] : [...dxfDoc.layers]
                            )
                          }
                          className="text-[10px] font-semibold text-brand-500 hover:underline cursor-pointer"
                        >
                          {selectedDxfLayers.length === dxfDoc.layers.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                        </button>
                      </div>
                      <div className="max-h-28 overflow-y-auto p-2 rounded-xl border border-surface-border bg-surface-elevated/60 flex flex-wrap gap-1.5">
                        {dxfDoc.layers.map((layer) => {
                          const active = selectedDxfLayers.includes(layer);
                          return (
                            <button
                              key={layer}
                              type="button"
                              onClick={() => toggleDxfLayer(layer)}
                              className={`px-2 py-1 rounded-md text-[10px] font-mono font-semibold border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-brand-600 text-white border-brand-500'
                                  : 'bg-surface-panel text-ink-muted border-surface-border hover:text-ink-primary'
                              }`}
                            >
                              {layer}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-300 leading-relaxed">
                      Hệ thống tự động quy tâm bản vẽ, gộp nét đôi AutoCAD thành tường tham số và nhận diện{' '}
                      <strong>{dxfFloorplan?.stats.roomCount ?? 0} phòng kín</strong> để bóc tách BOQ ngay.
                    </div>
                  </div>
                ) : (
                  /* Asset Calibration Form (GLB/OBJ/STL/FBX + Extruded DXF/SVG) */
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-ink-secondary">Tên vật phẩm 3D</label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="VD: Quầy lễ tân CAD, Vách CNC, Sofa..."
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
                        <label className="text-[11px] font-semibold text-ink-secondary">Đơn vị gốc file</label>
                        <select
                          value={unitMode}
                          onChange={(e) => setUnitMode(e.target.value as 'auto' | 'm' | 'cm' | 'mm')}
                          className="w-full h-9 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                        >
                          <option value="auto">Tự động ({parsed?.detectedUnit ?? 'm'})</option>
                          <option value="m">Mét (m)</option>
                          <option value="cm">Centimet (cm)</option>
                          <option value="mm">Milimet (mm)</option>
                        </select>
                      </div>
                    </div>

                    {/* AutoCAD DXF Item Controls: Orientation (Plan vs Elevation), Extrude depth, Solid Fill, Layer Filter */}
                    {format === 'dxf' && dxfDoc && (
                      <div className="space-y-2 p-2.5 rounded-xl border border-violet-500/30 bg-violet-500/8">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
                            Hướng bản vẽ vật phẩm AutoCAD
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setDxfOrientation('plan');
                                if (extrudeHeight < 0.3) setExtrudeHeight(0.85);
                              }}
                              className={`h-8 px-2 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                dxfOrientation === 'plan'
                                  ? 'bg-violet-600 text-white border-violet-500'
                                  : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
                              }`}
                            >
                              Mặt bằng (Đùn cao)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDxfOrientation('elevation');
                                if (extrudeHeight > 0.7) setExtrudeHeight(0.45);
                              }}
                              className={`h-8 px-2 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                dxfOrientation === 'elevation'
                                  ? 'bg-violet-600 text-white border-violet-500'
                                  : 'bg-surface-panel text-ink-secondary border-surface-border hover:text-ink-primary'
                              }`}
                            >
                              Mặt đứng (Dựng & đùn dày)
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-ink-primary">
                            {dxfOrientation === 'plan' ? 'Chiều cao đùn 3D (m)' : 'Chiều sâu đùn dày (m)'}
                          </span>
                          <input
                            type="number"
                            step={0.05}
                            min={0.05}
                            max={5.0}
                            value={extrudeHeight}
                            onChange={(e) => setExtrudeHeight(Math.max(0.05, Number(e.target.value) || 0.6))}
                            className="w-22 h-7 px-2 rounded-md border border-violet-500/40 bg-surface-panel text-right text-xs font-mono font-bold text-ink-primary"
                          />
                        </div>

                        <label className="flex items-center gap-2 cursor-pointer text-[11px] text-ink-secondary">
                          <input
                            type="checkbox"
                            checked={dxfSolidFill}
                            onChange={(e) => setDxfSolidFill(e.target.checked)}
                            className="w-3.5 h-3.5 accent-violet-600 rounded"
                          />
                          <span>Tự động lấp khối kín từ nét rời (LINE)</span>
                        </label>

                        {dxfDoc.layers.length > 1 && (
                          <div className="space-y-1 pt-1 border-t border-violet-500/20">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-semibold text-ink-secondary flex items-center gap-1">
                                <Layers className="w-3 h-3 text-violet-400" />
                                Layer vật phẩm ({selectedDxfLayers.length}/{dxfDoc.layers.length})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedDxfLayers(
                                    selectedDxfLayers.length === dxfDoc.layers.length
                                      ? selectDefaultItemLayers(dxfDoc.layers)
                                      : [...dxfDoc.layers]
                                  )
                                }
                                className="text-[10px] font-semibold text-violet-400 hover:underline cursor-pointer"
                              >
                                {selectedDxfLayers.length === dxfDoc.layers.length ? 'Ẩn DIM/Text' : 'Chọn hết'}
                              </button>
                            </div>
                            <div className="max-h-20 overflow-y-auto flex flex-wrap gap-1">
                              {dxfDoc.layers.map((layer) => {
                                const active = selectedDxfLayers.includes(layer);
                                return (
                                  <button
                                    key={layer}
                                    type="button"
                                    onClick={() => toggleDxfLayer(layer)}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer transition-colors ${
                                      active
                                        ? 'bg-violet-600 text-white border-violet-500'
                                        : 'bg-surface-panel text-ink-muted border-surface-border hover:text-ink-primary'
                                    }`}
                                  >
                                    {layer}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* SVG 2D Vector 3D Extrude Height */}
                    {format === 'svg' && isCad2DExtrudable && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-violet-500/30 bg-violet-500/10">
                        <div className="text-[11px] font-semibold text-violet-300">
                          Chiều cao đùn khối 3D (m)
                        </div>
                        <input
                          type="number"
                          step={0.1}
                          min={0.05}
                          max={5.0}
                          value={extrudeHeight}
                          onChange={(e) => setExtrudeHeight(Math.max(0.05, Number(e.target.value) || 0.85))}
                          className="w-24 h-7 px-2 rounded-md border border-violet-500/40 bg-surface-panel text-right text-xs font-mono font-bold text-ink-primary"
                        />
                      </div>
                    )}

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

                    {/* Color + Estimated Price */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-ink-secondary">
                          Màu vật liệu (DXF/OBJ/STL)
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
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/12 p-3 flex items-start gap-2 text-xs text-rose-400 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-surface-border bg-surface-elevated/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <span>
              {format === 'dxf' && dxfMode === 'floorplan'
                ? 'Tự động tạo tường 3D & nhận diện phòng trên tầng đang chọn'
                : 'Sau khi lưu, kéo-thả trực tiếp từ Thư viện vào 2D hoặc 3D'}
            </span>
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setImportModelModalOpen(false)}
              className="h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Hủy
            </button>

            {format === 'dxf' && dxfMode === 'floorplan' ? (
              <button
                type="button"
                disabled={!dxfFloorplan || dxfFloorplan.walls.length === 0}
                onClick={handleCommitDxfFloorplan}
                className="h-9 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <LayoutGrid className="w-4 h-4" />
                <span>Dựng Mặt bằng 3D lên Tầng hiện tại</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!parsed || isLoading || isSaving}
                  onClick={() => void handleCommitAsset(false)}
                  className="h-9 px-3.5 rounded-xl border border-violet-500/50 bg-violet-500/15 hover:bg-violet-600 text-violet-300 hover:text-white disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>Lưu vào Thư viện</span>
                </button>
                <button
                  type="button"
                  disabled={!parsed || isLoading || isSaving}
                  onClick={() => void handleCommitAsset(true)}
                  className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Lưu & Đặt ngay vào dự án</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
