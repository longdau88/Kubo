import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  ClipboardPaste,
  Cpu,
  Crop,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileUp,
  FolderPlus,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Unlock,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import { FURNITURE_CATEGORIES } from '../core/furniture/furnitureCatalog';
import { polygonCentroid, roundToMm, wallAngle, wallLength } from '../core/geometry/geometryEngine';
import {
  detectModelFormat,
  disposeObject3DDeep,
  parseCustomModelBuffer,
  registerParsedCustomModel,
  renderModelThumbnail,
  type ParsedCustomModel,
} from '../core/models/customModelLoader';
import {
  extractFloorplanFromDxf,
  isLikelyFloorplanDxf,
  parseDxfText,
  selectDefaultFloorplanLayers,
  selectDefaultItemLayers,
  type DxfFloorplanResult,
  type DxfItemOrientation,
  type ParsedDxfDocument,
} from '../core/models/dxfImporter';
import { saveModelBinary } from '../core/models/customModelStorage';
import {
  detectDrawingViewRegions,
  tightenCropRectToInk,
  type DetectedDrawingView,
} from '../core/models/imageTo3DBuilder';
import {
  AI_3D_PROVIDERS,
  analyzeDatasheetWithGemini,
  buildParametricGroupFromGeminiParts,
  exportObjectToGlbBuffer,
  extractImageRegionDataUrl,
  generateGlbWithAutoFallback,
  getApiKeyForProvider,
  loadAiKeys,
  refineGeminiCadWithVisualFeedback,
  renderCritiqueSnapshotDataUrl,
  saveAiKeys,
  type Ai3dGenerationProgress,
  type Ai3dProviderSelection,
  type GeminiDatasheetAnalysis,
  type SavedAiKeys,
} from '../core/ai/ai3dClient';
import type {
  CustomModelAsset,
  CustomModelFormat,
  FurnitureCategory,
  ImageTo3DConfig,
  ImageTo3DMode,
  NormalizedCropRect,
} from '../core/schema/kuboSchema';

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
    applyImportedFloorplan,
    setActiveTool,
    setActiveCustomModel,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      importModelModalOpen: s.importModelModalOpen,
      setImportModelModalOpen: s.setImportModelModalOpen,
      addCustomModelToLibrary: s.addCustomModelToLibrary,
      addCustomModelInstance: s.addCustomModelInstance,
      applyImportedFloorplan: s.applyImportedFloorplan,
      setActiveTool: s.setActiveTool,
      setActiveCustomModel: s.setActiveCustomModel,
    }))
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const cropImgBoxRef = useRef<HTMLDivElement>(null);

  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<CustomModelFormat | null>(null);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [parsed, setParsed] = useState<ParsedCustomModel | null>(null);
  const [sourceImageUrl, setSourceImageUrl] = useState<string | null>(null);

  // Image-to-3D (Datasheet / Product Photo) states
  const [image3DMode, setImage3DMode] = useState<ImageTo3DMode>('lathe');
  const [frontCrop, setFrontCrop] = useState<NormalizedCropRect>({ x: 0.32, y: 0.41, w: 0.2, h: 0.14 });
  const [sideCrop, setSideCrop] = useState<NormalizedCropRect>({ x: 0.32, y: 0.41, w: 0.2, h: 0.14 });
  const [topCrop, setTopCrop] = useState<NormalizedCropRect>({ x: 0.56, y: 0.05, w: 0.13, h: 0.28 });
  const [aiCrop, setAiCrop] = useState<NormalizedCropRect>({ x: 0.77, y: 0.08, w: 0.18, h: 0.3 });
  const [useAiCrop, setUseAiCrop] = useState(true);
  const [useTopCrop, setUseTopCrop] = useState(false);
  const [latheAxis, setLatheAxis] = useState<'horizontal' | 'vertical'>('horizontal');
  const [activeCropTarget, setActiveCropTarget] = useState<'ai' | 'front' | 'side' | 'top'>('front');
  const [cropDragStart, setCropDragStart] = useState<{ x: number; y: number } | null>(null);
  const [detectedViews, setDetectedViews] = useState<DetectedDrawingView[]>([]);
  const cropDragRef = useRef<{
    mode: 'draw' | 'move' | 'nw' | 'ne' | 'sw' | 'se';
    target: 'ai' | 'front' | 'side' | 'top';
    startPt: { x: number; y: number };
    origRect: NormalizedCropRect;
  } | null>(null);
  const [imageThreshold, setImageThreshold] = useState(90);
  const [imageApplyTexture, setImageApplyTexture] = useState(false);
  const [imageExtrudeOrientation, setImageExtrudeOrientation] = useState<'elevation' | 'plan'>('elevation');
  const [dimInputUnit, setDimInputUnit] = useState<'m' | 'mm'>('m');

  // AI Studio (Gemini Vision + AI Image-to-3D .GLB) states
  const [aiKeys, setAiKeys] = useState<SavedAiKeys>(() => loadAiKeys());
  const [showApiSettings, setShowApiSettings] = useState(false);
  const [showKeySecrets, setShowKeySecrets] = useState(false);
  const [isAnalyzingGemini, setIsAnalyzingGemini] = useState(false);
  const [isRefiningGemini, setIsRefiningGemini] = useState(false);
  const [geminiRefineHint, setGeminiRefineHint] = useState('');
  const [geminiRefineCount, setGeminiRefineCount] = useState(0);
  const [geminiResult, setGeminiResult] = useState<GeminiDatasheetAnalysis | null>(null);
  const [isGeneratingAiGlb, setIsGeneratingAiGlb] = useState(false);
  const [aiProgress, setAiProgress] = useState<Ai3dGenerationProgress | null>(null);
  const [aiGeneratedBadge, setAiGeneratedBadge] = useState<string | null>(null);
  const [originalImageBackup, setOriginalImageBackup] = useState<{
    buffer: ArrayBuffer;
    fileName: string;
  } | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const pendingCalibratedSizeRef = useRef<{ width: number; depth: number; height: number } | null>(null);
  const previewRigRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    contentGroup: THREE.Group;
  } | null>(null);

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

  const sessionNonceRef = useRef(0);
  const geminiAbortRef = useRef<AbortController | null>(null);
  const prevParsedRef = useRef<ParsedCustomModel | null>(null);
  const committedParsedRef = useRef<ParsedCustomModel | null>(null);

  const resetForm = () => {
    sessionNonceRef.current += 1;
    geminiAbortRef.current?.abort();
    geminiAbortRef.current = null;
    if (prevParsedRef.current && prevParsedRef.current !== committedParsedRef.current) {
      disposeObject3DDeep(prevParsedRef.current.prototype);
    }
    prevParsedRef.current = null;
    committedParsedRef.current = null;
    setFileName('');
    setFormat(null);
    setBuffer(null);
    setParsed(null);
    if (sourceImageUrl) {
      URL.revokeObjectURL(sourceImageUrl);
      setSourceImageUrl(null);
    }
    setImage3DMode('lathe');
    setFrontCrop({ x: 0.32, y: 0.41, w: 0.2, h: 0.14 });
    setSideCrop({ x: 0.32, y: 0.41, w: 0.2, h: 0.14 });
    setTopCrop({ x: 0.56, y: 0.05, w: 0.13, h: 0.28 });
    setAiCrop({ x: 0.77, y: 0.08, w: 0.18, h: 0.3 });
    setUseAiCrop(true);
    setUseTopCrop(false);
    setLatheAxis('horizontal');
    setActiveCropTarget('front');
    setCropDragStart(null);
    setDetectedViews([]);
    cropDragRef.current = null;
    setImageThreshold(90);
    setImageApplyTexture(false);
    setImageExtrudeOrientation('elevation');
    setDimInputUnit('m');
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    pendingCalibratedSizeRef.current = null;
    setIsAnalyzingGemini(false);
    setIsRefiningGemini(false);
    setGeminiRefineHint('');
    setGeminiRefineCount(0);
    setGeminiResult(null);
    setIsGeneratingAiGlb(false);
    setAiProgress(null);
    setAiGeneratedBadge(null);
    setOriginalImageBackup(null);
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

  // Re-parse Asset 3D geometry whenever buffer, format, unitMode, defaultColor, extrudeHeight, DXF, or Image-to-3D options change
  useEffect(() => {
    if (!buffer || !format) return;
    if (format === 'dxf' && dxfMode === 'floorplan') return;
    if (format === 'image' && cropDragStart) return; // wait until crop drag finishes for smooth cropping

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    const imageConfig: ImageTo3DConfig = {
      mode: image3DMode,
      frontCrop,
      sideCrop: image3DMode === 'dual_view' ? sideCrop : undefined,
      topCrop: image3DMode === 'dual_view' && useTopCrop ? topCrop : undefined,
      latheAxis,
      threshold: imageThreshold,
      applyTexture: imageApplyTexture,
      extrudeOrientation: imageExtrudeOrientation,
    };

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
        : undefined,
      format === 'image' ? { config: imageConfig } : undefined
    )
      .then((res) => {
        if (cancelled) {
          disposeObject3DDeep(res.prototype);
          return;
        }
        if (
          prevParsedRef.current &&
          prevParsedRef.current !== res &&
          prevParsedRef.current !== committedParsedRef.current
        ) {
          disposeObject3DDeep(prevParsedRef.current.prototype);
        }
        prevParsedRef.current = res;
        setParsed(res);
        if (pendingCalibratedSizeRef.current) {
          const calibrated = pendingCalibratedSizeRef.current;
          pendingCalibratedSizeRef.current = null;
          setWidth(roundToMm(calibrated.width));
          setDepth(roundToMm(calibrated.depth));
          setHeight(roundToMm(calibrated.height));
        } else {
          setWidth(res.naturalSize.width);
          setDepth(res.naturalSize.depth);
          setHeight(res.naturalSize.height);
        }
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
  }, [
    buffer,
    format,
    dxfMode,
    unitMode,
    defaultColor,
    extrudeHeight,
    dxfOrientation,
    dxfSolidFill,
    selectedDxfLayers,
    image3DMode,
    frontCrop,
    sideCrop,
    topCrop,
    useTopCrop,
    latheAxis,
    cropDragStart,
    imageThreshold,
    imageApplyTexture,
    imageExtrudeOrientation,
  ]);

  const hasBufferLoaded = Boolean(buffer);

  // Initialize ONE persistent WebGLRenderer for the modal preview session (prevents WebGL context exhaustion)
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!importModelModalOpen || !hasBufferLoaded || !container) return;

    const w = Math.max(240, container.clientWidth);
    const h = Math.max(220, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.02, 250);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envTarget.texture;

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

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);

    previewRigRef.current = { scene, camera, renderer, controls, contentGroup };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            const rw = Math.max(240, container.clientWidth);
            const rh = Math.max(220, container.clientHeight);
            camera.aspect = rw / rh;
            camera.updateProjectionMatrix();
            renderer.setSize(rw, rh);
          })
        : null;
    ro?.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      while (contentGroup.children.length > 0) {
        const child = contentGroup.children[0];
        contentGroup.remove(child);
        disposeObject3DDeep(child);
      }
      controls.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      previewRigRef.current = null;
      container.innerHTML = '';
    };
  }, [importModelModalOpen, hasBufferLoaded]);

  // Swap preview geometry cleanly inside the single persistent WebGL scene (zero new WebGL contexts!)
  useEffect(() => {
    const rig = previewRigRef.current;
    if (!importModelModalOpen || !rig) return;

    const { contentGroup, camera, controls } = rig;
    while (contentGroup.children.length > 0) {
      const child = contentGroup.children[0];
      contentGroup.remove(child);
      disposeObject3DDeep(child);
    }

    const isFloorplanPreview = format === 'dxf' && dxfMode === 'floorplan';
    if (!isFloorplanPreview && !parsed) return;
    if (isFloorplanPreview && (!dxfFloorplan || dxfFloorplan.walls.length === 0)) {
      return;
    }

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

      contentGroup.add(planGroup);
      const box = new THREE.Box3().setFromObject(planGroup);
      const size = new THREE.Vector3();
      box.getSize(size);
      span = Math.max(4, Math.hypot(size.x, size.z) * 0.9);
      targetY = planCeilingHeight * 0.4;
    } else if (parsed) {
      const modelClone = parsed.prototype.clone(true);
      modelClone.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          node.userData = {
            ...node.userData,
            __sharedPrototypeGeometry: true,
            __sharedPrototypeTextures: true,
          };
        }
      });
      const sx = width / Math.max(0.05, parsed.naturalSize.width);
      const sy = height / Math.max(0.05, parsed.naturalSize.height);
      const sz = depth / Math.max(0.05, parsed.naturalSize.depth);
      modelClone.scale.set(sx, sy, sz);
      contentGroup.add(modelClone);
      span = Math.max(0.6, Math.hypot(width, depth, height));
      targetY = height * 0.45;
    }

    const gridSize = Math.max(2, Math.ceil(span * 2.2));
    const grid = new THREE.GridHelper(gridSize, Math.min(28, gridSize * 2), 0x6366f1, 0x334155);
    grid.position.y = -0.005;
    contentGroup.add(grid);

    controls.target.set(0, targetY, 0);
    camera.position.set(span * 1.15, targetY + span * 0.85, span * 1.25);
    controls.update();
  }, [importModelModalOpen, hasBufferLoaded, parsed, format, dxfMode, dxfFloorplan, width, depth, height, planCeilingHeight]);

  const handleFileRef = useRef<(file: File) => Promise<void>>(async () => {});

  // Listen for Ctrl+V / Cmd+V screenshot or copied image paste while modal is open
  useEffect(() => {
    if (!importModelModalOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      let imageFile: File | null = null;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const blob = item.getAsFile();
            if (blob) {
              const ext = item.type.includes('jpeg') ? 'jpg' : item.type.includes('webp') ? 'webp' : 'png';
              const rawName = blob.name && blob.name !== 'image.png' ? blob.name : `anh-dan-${Date.now().toString().slice(-4)}.${ext}`;
              imageFile = new File([blob], rawName, { type: blob.type || `image/${ext}` });
              break;
            }
          }
        }
      }
      if (!imageFile && e.clipboardData?.files?.length) {
        const first = e.clipboardData.files[0];
        if (first) imageFile = first;
      }
      if (imageFile) {
        e.preventDefault();
        void handleFileRef.current(imageFile);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [importModelModalOpen]);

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
        'Định dạng không hỗ trợ. Vui lòng chọn ảnh bản vẽ (.PNG, .JPG, .WEBP), AutoCAD .DXF, Vector .SVG hoặc Mô hình 3D (.GLB, .GLTF, .OBJ, .STL, .FBX).'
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

      sessionNonceRef.current += 1;
      const fileSession = sessionNonceRef.current;
      geminiAbortRef.current?.abort();
      geminiAbortRef.current = null;
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;

      if (sourceImageUrl) {
        URL.revokeObjectURL(sourceImageUrl);
        setSourceImageUrl(null);
      }

      if (detected === 'image') {
        const blobUrl = URL.createObjectURL(file);
        setSourceImageUrl(blobUrl);
        setOriginalImageBackup({ buffer: arrayBuf, fileName: file.name });
        setGeminiResult(null);
        setAiGeneratedBadge(null);
        setAiProgress(null);
        setImage3DMode('lathe');
        setDetectedViews([]);
        setFrontCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
        setSideCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
        setTopCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
        setAiCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
        setUseAiCrop(true);
        setUseTopCrop(false);
        setLatheAxis('horizontal');
        setActiveCropTarget('ai');
        setImageThreshold(90);
        setImageApplyTexture(false);
        setDefaultColor('#E2E8F0');
        setDimInputUnit('mm');
        setDxfDoc(null);
        setDxfMode('asset');

        // Auto-detect all drawing views on the sheet (<25ms) so crop boxes hug real shapes cleanly!
        void detectDrawingViewRegions(blobUrl)
          .then((auto) => {
            if (fileSession !== sessionNonceRef.current) return;
            setDetectedViews(auto.views);
            setAiCrop(auto.recommendedAiCrop);
            setFrontCrop(auto.recommendedPrimaryCrop);
            setSideCrop(auto.recommendedSideCrop);
          })
          .catch(() => {
            // keep full-image safe fallback
          });
      } else if (detected === 'dxf') {
        setOriginalImageBackup(null);
        setGeminiResult(null);
        setAiGeneratedBadge(null);
        const text = new TextDecoder().decode(arrayBuf);
        const doc = parseDxfText(text);
        setDxfDoc(doc);
        const likelyPlan = isLikelyFloorplanDxf(doc);
        setDxfMode(likelyPlan ? 'floorplan' : 'asset');
        setDxfOrientation('plan');
        setDxfSolidFill(true);
        setSelectedDxfLayers(
          likelyPlan ? selectDefaultFloorplanLayers(doc.layers) : selectDefaultItemLayers(doc.layers)
        );
      } else {
        setOriginalImageBackup(null);
        setGeminiResult(null);
        setAiGeneratedBadge(null);
        setDxfDoc(null);
        setDxfMode('asset');
        setSelectedDxfLayers([]);
      }
    } catch {
      setError('Không thể đọc tệp từ máy.');
    }
  };
  handleFileRef.current = handleFile;

  const handlePasteFromClipboardButton = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setError(null);
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setError('Trình duyệt không hỗ trợ đọc Clipboard bằng nút — hãy nhấn trực tiếp phím Ctrl + V để dán ảnh.');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      for (const clipItem of clipItems) {
        const imgType = clipItem.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await clipItem.getType(imgType);
          const ext = imgType.includes('jpeg') ? 'jpg' : imgType.includes('webp') ? 'webp' : 'png';
          const file = new File([blob], `anh-dan-${Date.now().toString().slice(-4)}.${ext}`, { type: imgType });
          await handleFile(file);
          return;
        }
      }
      setError('Clipboard hiện không có ảnh. Hãy chụp màn hình (Win + Shift + S) hoặc Copy ảnh rồi nhấn Ctrl + V.');
    } catch {
      setError('Hãy nhấn trực tiếp phím Ctrl + V trên bàn phím để dán ảnh từ Clipboard.');
    }
  };

  const getNormalizedCropPt = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const el = cropImgBoxRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const updateAiKeys = (patch: Partial<SavedAiKeys>) => {
    setAiKeys((prev) => {
      const next: SavedAiKeys = {
        ...prev,
        ...patch,
        providerKeys: {
          ...prev.providerKeys,
          ...(patch.providerKeys ?? {}),
        },
      };
      saveAiKeys(next);
      return next;
    });
  };

  const isAutoProvider = aiKeys.provider === 'auto';
  const activeProviderMeta =
    aiKeys.provider === 'auto'
      ? AI_3D_PROVIDERS[0]
      : AI_3D_PROVIDERS.find((p) => p.id === aiKeys.provider) ?? AI_3D_PROVIDERS[0];
  const activeProviderKey =
    aiKeys.provider === 'auto' ? '' : getApiKeyForProvider(aiKeys, aiKeys.provider);

  const handleAnalyzeWithGemini = async () => {
    if (!sourceImageUrl) return;
    if (!aiKeys.geminiKey.trim()) {
      setShowApiSettings(true);
      setError('Vui lòng nhập Gemini API Key (miễn phí từ Google AI Studio) ở khung Cài đặt API Key bên dưới.');
      return;
    }
    const reqSession = sessionNonceRef.current;
    geminiAbortRef.current?.abort();
    const controller = new AbortController();
    geminiAbortRef.current = controller;
    setError(null);
    setIsAnalyzingGemini(true);
    try {
      const fullDataUrl = await extractImageRegionDataUrl(sourceImageUrl, undefined, {
        maxDim: 1500,
        paddingRatio: 0,
        mimeType: 'image/jpeg',
      });
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;
      const result = await analyzeDatasheetWithGemini(fullDataUrl, aiKeys.geminiKey, controller.signal);
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;
      setGeminiResult(result);
      setName(result.name);
      setCategory(result.category);
      setDimInputUnit('mm');
      const wM = roundToMm(result.widthMm / 1000);
      const dM = roundToMm(result.depthMm / 1000);
      const hM = roundToMm(result.heightMm / 1000);
      pendingCalibratedSizeRef.current = { width: wM, depth: dM, height: hM };
      setWidth(wM);
      setDepth(dM);
      setHeight(hM);
      setDefaultColor(result.defaultColor);
      setDefaultPrice(result.defaultPriceVnd);
      if (result.perspectiveCrop) {
        const tightened = await tightenCropRectToInk(sourceImageUrl, result.perspectiveCrop).catch(
          () => result.perspectiveCrop!
        );
        if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;
        setAiCrop(tightened);
        setUseAiCrop(true);
        setActiveCropTarget('ai');
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        reqSession !== sessionNonceRef.current ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Không thể phân tích ảnh bằng Gemini Vision.');
    } finally {
      if (geminiAbortRef.current === controller) {
        geminiAbortRef.current = null;
      }
      if (reqSession === sessionNonceRef.current) {
        setIsAnalyzingGemini(false);
      }
    }
  };

  const handleBuildGeminiCadGlb = async () => {
    if (!geminiResult || geminiResult.cadParts.length === 0) return;
    const reqSession = sessionNonceRef.current;
    setError(null);
    setIsGeneratingAiGlb(true);
    setAiProgress({
      phase: 'generating',
      progress: 65,
      message: `Đang lắp ghép ${geminiResult.cadParts.length} chi tiết CAD cơ khí sang file .GLB...`,
    });
    let group: THREE.Group | null = null;
    try {
      const targetW = Math.max(0.05, width);
      const targetD = Math.max(0.05, depth);
      const targetH = Math.max(0.05, height);
      group = buildParametricGroupFromGeminiParts(geminiResult.cadParts, {
        width: targetW,
        depth: targetD,
        height: targetH,
      });
      const glbBuffer = await exportObjectToGlbBuffer(group);
      if (reqSession !== sessionNonceRef.current) return;
      pendingCalibratedSizeRef.current = { width: targetW, depth: targetD, height: targetH };
      const slug = (name.trim() || geminiResult.name || 'model-ai')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'model-ai';
      setFileName(`${slug}-gemini-cad.glb`);
      setFormat('glb');
      setUnitMode('m');
      setBuffer(glbBuffer);
      setAiGeneratedBadge(`Gemini CAD Assembly (${geminiResult.cadParts.length} chi tiết → .GLB)`);
      setGeminiRefineCount(0);
      setAiProgress(null);
    } catch (err) {
      if (reqSession !== sessionNonceRef.current) return;
      setError(err instanceof Error ? err.message : 'Không thể xuất mô hình CAD lắp ghép sang .GLB.');
      setAiProgress(null);
    } finally {
      if (group) disposeObject3DDeep(group);
      if (reqSession === sessionNonceRef.current) {
        setIsGeneratingAiGlb(false);
      }
    }
  };

  const handleRefineGeminiCad = async () => {
    if (!geminiResult || !sourceImageUrl || !parsed) return;
    if (!aiKeys.geminiKey.trim()) {
      setShowApiSettings(true);
      setError('Vui lòng nhập Gemini API Key để AI tự soi và tinh chỉnh mô hình.');
      return;
    }
    const reqSession = sessionNonceRef.current;
    geminiAbortRef.current?.abort();
    const controller = new AbortController();
    geminiAbortRef.current = controller;
    setError(null);
    setIsRefiningGemini(true);
    let group: THREE.Group | null = null;
    try {
      const targetW = Math.max(0.05, width);
      const targetD = Math.max(0.05, depth);
      const targetH = Math.max(0.05, height);

      // Capture a clean 2-angle (3/4 Iso + Side Profile) render of the current 3D model
      const critiqueModel = parsed.prototype.clone(true);
      critiqueModel.scale.set(
        targetW / Math.max(0.05, parsed.naturalSize.width),
        targetH / Math.max(0.05, parsed.naturalSize.height),
        targetD / Math.max(0.05, parsed.naturalSize.depth)
      );
      const snapshotDataUrl = renderCritiqueSnapshotDataUrl(critiqueModel);
      const originalDataUrl = await extractImageRegionDataUrl(sourceImageUrl, undefined, {
        maxDim: 1400,
        paddingRatio: 0,
        mimeType: 'image/jpeg',
      });
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;

      const refined = await refineGeminiCadWithVisualFeedback({
        originalImageDataUrl: originalDataUrl,
        previewSnapshotDataUrl: snapshotDataUrl,
        currentAnalysis: geminiResult,
        geminiApiKey: aiKeys.geminiKey,
        userHint: geminiRefineHint.trim() || undefined,
        signal: controller.signal,
      });
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;

      setGeminiResult(refined);
      group = buildParametricGroupFromGeminiParts(refined.cadParts, {
        width: targetW,
        depth: targetD,
        height: targetH,
      });
      const glbBuffer = await exportObjectToGlbBuffer(group);
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;
      pendingCalibratedSizeRef.current = { width: targetW, depth: targetD, height: targetH };
      const nextCount = geminiRefineCount + 1;
      setGeminiRefineCount(nextCount);
      setBuffer(glbBuffer);
      setAiGeneratedBadge(
        `Gemini CAD v${nextCount + 1} (${refined.cadParts.length} chi tiết → .GLB)`
      );
      setGeminiRefineHint('');
    } catch (err) {
      if (
        controller.signal.aborted ||
        reqSession !== sessionNonceRef.current ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Không thể tinh chỉnh mô hình bằng Gemini.');
    } finally {
      if (group) disposeObject3DDeep(group);
      if (geminiAbortRef.current === controller) {
        geminiAbortRef.current = null;
      }
      if (reqSession === sessionNonceRef.current) {
        setIsRefiningGemini(false);
      }
    }
  };

  const handleGenerateAiGlb = async () => {
    if (!sourceImageUrl) return;
    if (!isAutoProvider && activeProviderMeta.requiresKey && !activeProviderKey.trim()) {
      setShowApiSettings(true);
      setError(
        `Vui lòng nhập API Key cho ${activeProviderMeta.shortLabel} ở khung Cài đặt API Key (hoặc chọn "✨ Tự động — Auto (Hết token tự chuyển)").`
      );
      return;
    }

    const reqSession = sessionNonceRef.current;
    setError(null);
    setIsGeneratingAiGlb(true);
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    try {
      const croppedDataUrl = await extractImageRegionDataUrl(
        sourceImageUrl,
        useAiCrop ? aiCrop : undefined,
        { maxDim: 1024, paddingRatio: 0.1, mimeType: 'image/png' }
      );
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;

      const { buffer: glbBuffer, usedProvider } = await generateGlbWithAutoFallback({
        selection: aiKeys.provider,
        keys: aiKeys,
        imageDataUrl: croppedDataUrl,
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted && reqSession === sessionNonceRef.current) {
            setAiProgress(p);
          }
        },
      });
      if (controller.signal.aborted || reqSession !== sessionNonceRef.current) return;

      const usedMeta = AI_3D_PROVIDERS.find((p) => p.id === usedProvider);
      const targetW = Math.max(0.05, width);
      const targetD = Math.max(0.05, depth);
      const targetH = Math.max(0.05, height);
      pendingCalibratedSizeRef.current = { width: targetW, depth: targetD, height: targetH };

      const slug = (name.trim() || 'model-ai-3d')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'model-ai-3d';
      setFileName(`${slug}-${usedProvider}.glb`);
      setFormat('glb');
      setUnitMode('auto');
      setBuffer(glbBuffer);
      setAiGeneratedBadge(
        isAutoProvider
          ? `Auto → ${usedMeta?.shortLabel ?? usedProvider} → .GLB chuẩn kích thước`
          : `AI ${usedMeta?.shortLabel ?? usedProvider} → .GLB chuẩn kích thước`
      );
      setAiProgress(null);
    } catch (err) {
      if (
        controller.signal.aborted ||
        reqSession !== sessionNonceRef.current ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setAiProgress(null);
      setError(err instanceof Error ? err.message : 'Lỗi khi sinh mô hình 3D bằng AI.');
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
      }
      if (reqSession === sessionNonceRef.current) {
        setIsGeneratingAiGlb(false);
      }
    }
  };

  const handleCancelAiGlb = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setIsGeneratingAiGlb(false);
    setAiProgress(null);
  };

  const handleRevertToOriginalImage = () => {
    if (!originalImageBackup) return;
    pendingCalibratedSizeRef.current = { width, depth, height };
    setFileName(originalImageBackup.fileName);
    setFormat('image');
    setBuffer(originalImageBackup.buffer.slice(0));
    setAiGeneratedBadge(null);
    setError(null);
  };

  const getCropRectForTarget = (target: 'ai' | 'front' | 'side' | 'top'): NormalizedCropRect => {
    if (target === 'ai') return aiCrop;
    if (target === 'side') return sideCrop;
    if (target === 'top') return topCrop;
    return frontCrop;
  };

  const setCropRectForTarget = (
    target: 'ai' | 'front' | 'side' | 'top',
    rect: NormalizedCropRect
  ) => {
    if (target === 'ai') {
      setUseAiCrop(true);
      setAiCrop(rect);
    } else if (target === 'side') {
      setSideCrop(rect);
    } else if (target === 'top') {
      setUseTopCrop(true);
      setTopCrop(rect);
    } else {
      setFrontCrop(rect);
    }
  };

  const handleTightenActiveCrop = async () => {
    if (!sourceImageUrl) return;
    const current = getCropRectForTarget(activeCropTarget);
    try {
      const tight = await tightenCropRectToInk(sourceImageUrl, current);
      setCropRectForTarget(activeCropTarget, tight);
    } catch {
      // ignore
    }
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedCropPt(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const target: 'ai' | 'front' | 'side' | 'top' =
      activeCropTarget === 'ai'
        ? 'ai'
        : image3DMode === 'dual_view' && activeCropTarget === 'side'
          ? 'side'
          : image3DMode === 'dual_view' && activeCropTarget === 'top'
            ? 'top'
            : 'front';

    const cur = getCropRectForTarget(target);
    const cornerHit = 0.028;
    const nearL = Math.abs(pt.x - cur.x) <= cornerHit;
    const nearR = Math.abs(pt.x - (cur.x + cur.w)) <= cornerHit;
    const nearT = Math.abs(pt.y - cur.y) <= cornerHit;
    const nearB = Math.abs(pt.y - (cur.y + cur.h)) <= cornerHit;
    const inside =
      pt.x >= cur.x && pt.x <= cur.x + cur.w && pt.y >= cur.y && pt.y <= cur.y + cur.h;

    let mode: 'draw' | 'move' | 'nw' | 'ne' | 'sw' | 'se' = 'draw';
    if (nearL && nearT) mode = 'nw';
    else if (nearR && nearT) mode = 'ne';
    else if (nearL && nearB) mode = 'sw';
    else if (nearR && nearB) mode = 'se';
    else if (inside) mode = 'move';

    cropDragRef.current = {
      mode,
      target,
      startPt: pt,
      origRect: { ...cur },
    };

    if (target !== 'ai') {
      setCropDragStart(pt);
    }

    if (mode === 'draw') {
      const tiny: NormalizedCropRect = { x: pt.x, y: pt.y, w: 0.02, h: 0.02 };
      setCropRectForTarget(target, tiny);
    }
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const pt = getNormalizedCropPt(e.clientX, e.clientY);
    if (!pt) return;

    const { mode, target, startPt, origRect } = drag;
    const minSize = 0.03;
    let next: NormalizedCropRect;

    if (mode === 'draw') {
      next = {
        x: Math.min(startPt.x, pt.x),
        y: Math.min(startPt.y, pt.y),
        w: Math.max(minSize, Math.abs(pt.x - startPt.x)),
        h: Math.max(minSize, Math.abs(pt.y - startPt.y)),
      };
    } else if (mode === 'move') {
      const dx = pt.x - startPt.x;
      const dy = pt.y - startPt.y;
      next = {
        x: Math.max(0, Math.min(1 - origRect.w, origRect.x + dx)),
        y: Math.max(0, Math.min(1 - origRect.h, origRect.y + dy)),
        w: origRect.w,
        h: origRect.h,
      };
    } else {
      let x1 = origRect.x;
      let y1 = origRect.y;
      let x2 = origRect.x + origRect.w;
      let y2 = origRect.y + origRect.h;
      if (mode === 'nw' || mode === 'sw') x1 = Math.min(x2 - minSize, Math.max(0, pt.x));
      if (mode === 'ne' || mode === 'se') x2 = Math.max(x1 + minSize, Math.min(1, pt.x));
      if (mode === 'nw' || mode === 'ne') y1 = Math.min(y2 - minSize, Math.max(0, pt.y));
      if (mode === 'sw' || mode === 'se') y2 = Math.max(y1 + minSize, Math.min(1, pt.y));
      next = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }

    setCropRectForTarget(target, next);
  };

  const handleCropPointerUp = () => {
    cropDragRef.current = null;
    if (!cropDragStart) return;
    setCropDragStart(null);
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
      committedParsedRef.current = parsed;
      const thumbnailDataUrl = renderModelThumbnail(parsed);

      const image3DConfig: ImageTo3DConfig | undefined =
        format === 'image'
          ? {
              mode: image3DMode,
              frontCrop,
              sideCrop: image3DMode === 'dual_view' ? sideCrop : undefined,
              topCrop: image3DMode === 'dual_view' && useTopCrop ? topCrop : undefined,
              latheAxis,
              threshold: imageThreshold,
              applyTexture: imageApplyTexture,
              extrudeOrientation: imageExtrudeOrientation,
            }
          : undefined;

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
        image3DConfig,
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
    applyImportedFloorplan({
      walls: dxfFloorplan.walls,
      openings: dxfFloorplan.openings,
      rooms: dxfFloorplan.rooms,
      structures: dxfFloorplan.structures,
      label: name.trim() || undefined,
      targetMode: 'replace',
    });
  };

  const isCad2DExtrudable = format === 'dxf' || format === 'svg';

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-5 select-none kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setImportModelModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-3xl max-h-[94dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Mobile Grab Handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-surface-border" />
        </div>
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center shrink-0">
              <FileCode2 className="w-5 h-5 text-violet-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Import Ảnh bản vẽ / AutoCAD (.DXF) / Mô hình 3D vào Dự án
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Hỗ trợ Ảnh datasheet (.PNG/.JPG), AutoCAD .DXF, Vector .SVG và 3D (.GLB, .GLTF, .OBJ, .STL, .FBX)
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
            accept=".dxf,.svg,.glb,.gltf,.obj,.stl,.fbx,.png,.jpg,.jpeg,.webp,.dwg"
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
                  Kéo thả, nhấn chọn tệp hoặc bấm <kbd className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-xs text-emerald-400">Ctrl + V</kbd> để dán ảnh chụp màn hình
                </div>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Chụp nhanh bản vẽ datasheet (<code>Win + Shift + S</code>) hoặc Copy ảnh rồi nhấn <strong>Ctrl + V</strong> ngay tại đây để khoanh Mặt trước + Mặt cạnh dựng khối 3D chuẩn kích thước mm.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={(e) => void handlePasteFromClipboardButton(e)}
                  className="h-8 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Dán ảnh từ Clipboard (Ctrl + V)</span>
                </button>
              </div>
              <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
                <span className="px-2.5 py-0.5 rounded-md bg-emerald-600/20 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-400">
                  .PNG / .JPG (Ảnh bản vẽ)
                </span>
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
              {/* Banner when viewing an AI-generated .GLB created from a datasheet/photo */}
              {format === 'glb' && aiGeneratedBadge && originalImageBackup && (
                <div className="p-3 rounded-xl border border-violet-500/40 bg-violet-500/10 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-violet-300 truncate">{aiGeneratedBadge}</div>
                        <div className="text-[11px] text-ink-muted">
                          Đã hiệu chuẩn kích thước thực {Math.round(width * 1000)} × {Math.round(depth * 1000)} × {Math.round(height * 1000)} mm.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isRefiningGemini}
                      onClick={handleRevertToOriginalImage}
                      className="h-7 px-2.5 rounded-lg border border-violet-500/40 bg-surface-panel hover:bg-surface-elevated text-[11px] font-semibold text-violet-300 flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Quay lại ảnh gốc</span>
                    </button>
                  </div>

                  {geminiResult && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-violet-500/25">
                      <input
                        type="text"
                        value={geminiRefineHint}
                        disabled={isRefiningGemini}
                        onChange={(e) => setGeminiRefineHint(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleRefineGeminiCad();
                          }
                        }}
                        placeholder="Góp ý nhanh (tùy chọn): vd 'mái che ôm sát thân hơn, làm rõ viền ống kính'..."
                        className="flex-1 min-w-48 h-8 px-2.5 rounded-lg border border-violet-500/35 bg-surface-panel text-xs text-ink-primary focus:outline-none focus:border-violet-400"
                      />
                      <button
                        type="button"
                        disabled={isRefiningGemini}
                        onClick={() => void handleRefineGeminiCad()}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                      >
                        {isRefiningGemini ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isRefiningGemini
                            ? 'AI đang soi & tinh chỉnh...'
                            : 'AI Tự soi bản vẽ & Tinh chỉnh chuẩn hơn'}
                        </span>
                      </button>
                    </div>
                  )}

                  {error && (
                    <div className="rounded-lg border border-rose-500/45 bg-rose-500/15 px-2.5 py-2 flex items-start gap-2 text-[11px] text-rose-300 leading-relaxed">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                      <span>{error}</span>
                    </div>
                  )}
                </div>
              )}

              {/* AI Studio Card: Gemini Vision Datasheet Reader + AI Image-to-3D .GLB Generator */}
              {format === 'image' && sourceImageUrl && (
                <div className="space-y-2.5 p-3 rounded-xl border border-violet-500/40 bg-gradient-to-br from-violet-600/12 via-surface-elevated/50 to-indigo-600/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-violet-400" />
                      <span className="text-xs font-bold text-violet-300">
                        AI Studio: Đọc bản vẽ (Gemini) & Sinh file 3D .GLB chi tiết cao
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowApiSettings((v) => !v)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                        showApiSettings
                          ? 'bg-violet-600 text-white border-violet-500'
                          : 'bg-surface-panel text-ink-secondary hover:text-ink-primary border-surface-border'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Cài đặt API Key</span>
                      {(aiKeys.geminiKey.trim() || activeProviderKey.trim()) && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      )}
                    </button>
                  </div>

                  {/* Step A + Step B Action Bar */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
                    <button
                      type="button"
                      disabled={isAnalyzingGemini || isGeneratingAiGlb}
                      onClick={() => void handleAnalyzeWithGemini()}
                      className="lg:col-span-4 h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
                    >
                      {isAnalyzingGemini ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ScanSearch className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isAnalyzingGemini ? 'Gemini đang đọc bản vẽ...' : '1. AI Đọc tên & kích thước mm'}
                      </span>
                    </button>

                    <div className="lg:col-span-4">
                      <select
                        value={aiKeys.provider}
                        disabled={isGeneratingAiGlb}
                        onChange={(e) =>
                          updateAiKeys({ provider: e.target.value as Ai3dProviderSelection })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-violet-500/40 bg-surface-panel text-xs font-semibold text-ink-primary"
                      >
                        <option value="auto">✨ Tự động (Auto — Hết quota/token tự chuyển)</option>
                        {AI_3D_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!isGeneratingAiGlb ? (
                      <button
                        type="button"
                        disabled={isAnalyzingGemini}
                        onClick={() => void handleGenerateAiGlb()}
                        className="lg:col-span-4 h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>2. AI Sinh mô hình 3D (.GLB)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCancelAiGlb}
                        className="lg:col-span-4 h-9 px-3 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Hủy tạo .GLB</span>
                      </button>
                    )}
                  </div>

                  {/* Inline AI Error Alert (immediately visible without scrolling) */}
                  {error && (
                    <div className="rounded-lg border border-rose-500/45 bg-rose-500/15 px-2.5 py-2 flex items-start gap-2 text-[11px] text-rose-300 leading-relaxed">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Live AI Progress Bar */}
                  {aiProgress && (
                    <div className="p-2.5 rounded-lg bg-slate-950/70 border border-violet-500/35 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-violet-300 font-semibold flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                          {aiProgress.message}
                        </span>
                        <span className="font-mono font-bold text-violet-300">{aiProgress.progress}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-400 transition-all duration-300"
                          style={{ width: `${aiProgress.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Gemini Analysis Summary + 1-click Parametric CAD Assembly -> .GLB */}
                  {geminiResult && (
                    <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            Gemini đã đọc: {geminiResult.name} ({geminiResult.widthMm} × {geminiResult.depthMm} × {geminiResult.heightMm} mm)
                          </span>
                        </div>
                        <p className="text-[11px] text-emerald-200/85 leading-relaxed">
                          {geminiResult.summary}
                        </p>
                      </div>
                      {geminiResult.cadParts.length > 0 && (
                        <button
                          type="button"
                          disabled={isGeneratingAiGlb}
                          onClick={() => void handleBuildGeminiCadGlb()}
                          className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                          title="Dựng mô hình cơ khí nhiều chi tiết trực tiếp từ Gemini mà không cần thêm key 3D"
                        >
                          <Cpu className="w-3.5 h-3.5" />
                          <span>Dựng khối CAD lắp ghép ({geminiResult.cadParts.length} chi tiết → .GLB)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Collapsible API Key Settings (saved locally in browser localStorage only) */}
                  {showApiSettings && (
                    <div className="p-3 rounded-lg border border-surface-border bg-surface-panel/90 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-ink-primary">
                          API Key cá nhân (chỉ lưu cục bộ trên trình duyệt của bạn)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowKeySecrets((v) => !v)}
                          className="text-[10px] font-semibold text-ink-muted hover:text-ink-primary flex items-center gap-1 cursor-pointer"
                        >
                          {showKeySecrets ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          <span>{showKeySecrets ? 'Ẩn key' : 'Hiện key'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-semibold text-ink-secondary">
                              Gemini API Key (Đọc tên/kích thước + CAD lắp ghép)
                            </label>
                            <a
                              href="https://aistudio.google.com/apikey"
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] text-indigo-400 hover:underline flex items-center gap-0.5"
                            >
                              Lấy miễn phí <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          </div>
                          <input
                            type={showKeySecrets ? 'text' : 'password'}
                            value={aiKeys.geminiKey}
                            onChange={(e) => updateAiKeys({ geminiKey: e.target.value })}
                            placeholder="AIzaSy..."
                            className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                          />
                        </div>

                        {isAutoProvider ? (
                          <>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between">
                                <label className="text-[10px] font-semibold text-ink-secondary">
                                  Hugging Face Token (Tùy chọn — tăng quota Hunyuan3D Free)
                                </label>
                                <a
                                  href="https://huggingface.co/settings/tokens"
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] text-violet-400 hover:underline flex items-center gap-0.5"
                                >
                                  Lấy miễn phí <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              </div>
                              <input
                                type={showKeySecrets ? 'text' : 'password'}
                                value={aiKeys.providerKeys.hf_hunyuan_shape}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateAiKeys({
                                    providerKeys: {
                                      ...aiKeys.providerKeys,
                                      hf_hunyuan_shape: val,
                                      hf_hunyuan2_shape: val,
                                      hf_hunyuan_textured: val,
                                    },
                                  });
                                }}
                                placeholder="Để trống vẫn chạy (hoặc hf_...)"
                                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between">
                                <label className="text-[10px] font-semibold text-ink-secondary">
                                  Tripo3D API Key (Dự phòng tự động)
                                </label>
                                <a
                                  href="https://platform.tripo3d.ai/api-keys"
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] text-violet-400 hover:underline flex items-center gap-0.5"
                                >
                                  Lấy key <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              </div>
                              <input
                                type={showKeySecrets ? 'text' : 'password'}
                                value={aiKeys.providerKeys.tripo}
                                onChange={(e) =>
                                  updateAiKeys({
                                    providerKeys: { ...aiKeys.providerKeys, tripo: e.target.value },
                                  })
                                }
                                placeholder="tsk_... (tùy chọn)"
                                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between">
                                <label className="text-[10px] font-semibold text-ink-secondary">
                                  Fal.ai API Key (Dự phòng tự động — Hunyuan/TRELLIS)
                                </label>
                                <a
                                  href="https://fal.ai/dashboard/keys"
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] text-violet-400 hover:underline flex items-center gap-0.5"
                                >
                                  Lấy key <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              </div>
                              <input
                                type={showKeySecrets ? 'text' : 'password'}
                                value={aiKeys.providerKeys.fal_hunyuan}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateAiKeys({
                                    providerKeys: {
                                      ...aiKeys.providerKeys,
                                      fal_hunyuan: val,
                                      fal_trellis: val,
                                    },
                                  });
                                }}
                                placeholder="fal_... (tùy chọn)"
                                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                              />
                            </div>

                            <div className="space-y-1 sm:col-span-2">
                              <div className="flex items-center justify-between">
                                <label className="text-[10px] font-semibold text-ink-secondary">
                                  Meshy API Key (Dự phòng tự động)
                                </label>
                                <a
                                  href="https://www.meshy.ai/settings/api"
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] text-violet-400 hover:underline flex items-center gap-0.5"
                                >
                                  Lấy key <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              </div>
                              <input
                                type={showKeySecrets ? 'text' : 'password'}
                                value={aiKeys.providerKeys.meshy}
                                onChange={(e) =>
                                  updateAiKeys({
                                    providerKeys: { ...aiKeys.providerKeys, meshy: e.target.value },
                                  })
                                }
                                placeholder="msy_... (tùy chọn)"
                                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                              />
                            </div>
                          </>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[10px] font-semibold text-ink-secondary">
                                {activeProviderMeta.shortLabel}{' '}
                                {activeProviderMeta.requiresKey ? 'API Key' : 'Token (Tùy chọn)'}
                              </label>
                              <a
                                href={activeProviderMeta.keyUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] text-violet-400 hover:underline flex items-center gap-0.5"
                              >
                                Lấy key <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            </div>
                            <input
                              type={showKeySecrets ? 'text' : 'password'}
                              value={activeProviderKey}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (aiKeys.provider === 'fal_hunyuan' || aiKeys.provider === 'fal_trellis') {
                                  updateAiKeys({
                                    providerKeys: {
                                      ...aiKeys.providerKeys,
                                      fal_hunyuan: val,
                                      fal_trellis: val,
                                    },
                                  });
                                } else if (
                                  aiKeys.provider === 'hf_hunyuan_shape' ||
                                  aiKeys.provider === 'hf_hunyuan2_shape' ||
                                  aiKeys.provider === 'hf_hunyuan_textured'
                                ) {
                                  updateAiKeys({
                                    providerKeys: {
                                      ...aiKeys.providerKeys,
                                      hf_hunyuan_shape: val,
                                      hf_hunyuan2_shape: val,
                                      hf_hunyuan_textured: val,
                                    },
                                  });
                                } else if (aiKeys.provider !== 'auto') {
                                  updateAiKeys({
                                    providerKeys: {
                                      ...aiKeys.providerKeys,
                                      [aiKeys.provider]: val,
                                    },
                                  });
                                }
                              }}
                              placeholder={activeProviderMeta.keyPlaceholder}
                              className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                            />
                          </div>
                        )}
                      </div>
                      <p className="text-[10px] text-ink-muted leading-relaxed">
                        Mẹo đạt độ chi tiết đẹp nhất: Hãy bấm nút <strong>Khoanh vùng AI 3D (Tím)</strong> bên dưới để khoanh đúng <strong>hình phối cảnh 3D</strong> (vd: góc phải trên của bản vẽ camera) hoặc dùng ảnh chụp thực tế sản phẩm trước khi bấm <strong>AI Sinh mô hình 3D (.GLB)</strong>.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Image-to-3D Mode Switcher & Interactive Cropper (for Datasheet / Product Photos) */}
              {format === 'image' && sourceImageUrl && (
                <div className="space-y-2.5 p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4" />
                      Khoanh vùng ảnh & Dựng nhanh Offline
                    </span>
                    <div className="flex flex-wrap items-center gap-1 bg-surface-panel p-0.5 rounded-lg border border-surface-border">
                      {(
                        [
                          { id: 'lathe', label: 'Tròn xoay 360° (Camera/Đèn)' },
                          { id: 'dual_view', label: 'Giao cắt 2–3 hình chiếu' },
                          { id: 'extrude', label: 'Đùn khối viền' },
                          { id: 'card', label: 'Ảnh 3D tách nền' },
                        ] as Array<{ id: ImageTo3DMode; label: string }>
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setImage3DMode(m.id);
                            if (m.id === 'dual_view' && detectedViews.length >= 2) {
                              setFrontCrop(detectedViews[0].rect);
                              setSideCrop(detectedViews[1].rect);
                            }
                          }}
                          className={`h-7 px-2 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                            image3DMode === m.id
                              ? 'bg-emerald-600 text-white'
                              : 'text-ink-secondary hover:text-ink-primary'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Interactive Crop Target Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setUseAiCrop(true);
                          setActiveCropTarget('ai');
                        }}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                          activeCropTarget === 'ai'
                            ? 'bg-violet-600 text-white border-violet-500'
                            : 'bg-violet-500/12 text-violet-300 border-violet-500/40 hover:bg-violet-500/20'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Khoanh góc 3D cho AI (Tím)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveCropTarget('front')}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                          activeCropTarget === 'front'
                            ? 'bg-brand-600 text-white border-brand-500'
                            : 'bg-surface-panel text-ink-secondary border-surface-border'
                        }`}
                      >
                        <Crop className="w-3.5 h-3.5" />
                        <span>
                          {image3DMode === 'dual_view'
                            ? '1. Mặt trước'
                            : image3DMode === 'lathe'
                              ? 'Khoanh Mặt cạnh (Offline)'
                              : 'Khoanh vật phẩm (Offline)'}
                        </span>
                      </button>

                      {image3DMode === 'dual_view' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setActiveCropTarget('side')}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                              activeCropTarget === 'side'
                                ? 'bg-emerald-600 text-white border-emerald-500'
                                : 'bg-surface-panel text-ink-secondary border-surface-border'
                            }`}
                          >
                            <Crop className="w-3.5 h-3.5" />
                            <span>2. Mặt cạnh</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setUseTopCrop(true);
                              setActiveCropTarget('top');
                            }}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                              activeCropTarget === 'top' && useTopCrop
                                ? 'bg-amber-600 text-white border-amber-500'
                                : useTopCrop
                                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                                  : 'bg-surface-panel text-ink-secondary border-surface-border'
                            }`}
                          >
                            <Crop className="w-3.5 h-3.5" />
                            <span>3. Mặt bằng {useTopCrop ? '✓' : '(tùy chọn)'}</span>
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {image3DMode === 'dual_view' && useTopCrop && (
                        <button
                          type="button"
                          onClick={() => {
                            setUseTopCrop(false);
                            if (activeCropTarget === 'top') setActiveCropTarget('front');
                          }}
                          className="text-[10px] font-semibold text-amber-400 hover:underline cursor-pointer"
                        >
                          Bỏ Mặt bằng
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTightenActiveCrop()}
                        className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                        title="Tự động thu gọn khung cắt ôm sát đúng đường nét vật thể bên trong"
                      >
                        Ôm sát nét vẽ
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeCropTarget === 'ai') {
                            setAiCrop({ x: 0.03, y: 0.03, w: 0.94, h: 0.94 });
                          } else if (activeCropTarget === 'top') {
                            setTopCrop({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
                          } else if (activeCropTarget === 'side') {
                            setSideCrop({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
                          } else {
                            setFrontCrop({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
                          }
                        }}
                        className="text-[10px] font-semibold text-ink-muted hover:text-ink-primary underline cursor-pointer"
                      >
                        Toàn ảnh
                      </button>
                    </div>
                  </div>

                  {/* Quick-Snap Auto-Detected Views Strip */}
                  {detectedViews.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="text-ink-muted font-semibold shrink-0">
                        Chọn nhanh hình ({detectedViews.length}):
                      </span>
                      {detectedViews.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setCropRectForTarget(activeCropTarget, v.rect)}
                          className="px-2 py-0.5 rounded-md bg-surface-panel hover:bg-violet-600 hover:text-white border border-surface-border text-ink-secondary font-semibold cursor-pointer transition-colors"
                        >
                          {v.label}
                        </button>
                      ))}
                      <span className="text-[10px] text-ink-muted ml-auto hidden sm:inline">
                        Kéo bên trong để di chuyển • Kéo 4 góc để co giãn
                      </span>
                    </div>
                  )}

                  {/* Interactive Image Canvas with Draggable + Resizable Crop Boxes */}
                  <div className="flex justify-center bg-slate-950 rounded-xl border border-surface-border p-2 overflow-hidden">
                    <div
                      ref={cropImgBoxRef}
                      onPointerDown={handleCropPointerDown}
                      onPointerMove={handleCropPointerMove}
                      onPointerUp={handleCropPointerUp}
                      onPointerCancel={handleCropPointerUp}
                      className="relative inline-block max-h-72 cursor-crosshair touch-none select-none"
                    >
                      <img
                        src={sourceImageUrl}
                        alt={fileName}
                        draggable={false}
                        className="max-h-72 w-auto block rounded pointer-events-none"
                      />

                      {/* Subtle guide outlines of auto-detected views */}
                      {detectedViews.map((v) => (
                        <div
                          key={v.id}
                          style={{
                            left: `${v.rect.x * 100}%`,
                            top: `${v.rect.y * 100}%`,
                            width: `${v.rect.w * 100}%`,
                            height: `${v.rect.h * 100}%`,
                          }}
                          className="absolute border border-dashed border-slate-400/55 pointer-events-none"
                        >
                          <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-slate-900/75 text-[8px] font-bold text-slate-200">
                            {v.label}
                          </span>
                        </div>
                      ))}

                      {/* AI 3D Perspective View Crop Box (Violet) */}
                      {useAiCrop && (
                        <div
                          style={{
                            left: `${aiCrop.x * 100}%`,
                            top: `${aiCrop.y * 100}%`,
                            width: `${aiCrop.w * 100}%`,
                            height: `${aiCrop.h * 100}%`,
                          }}
                          className={`absolute border-2 border-violet-500 bg-violet-500/18 pointer-events-none ${
                            activeCropTarget === 'ai'
                              ? 'ring-2 ring-violet-400/70'
                              : 'border-dashed opacity-45'
                          }`}
                        >
                          <span className="absolute -top-4 left-0 px-1 rounded bg-violet-600 text-[9px] font-bold text-white whitespace-nowrap">
                            AI 3D (.GLB)
                          </span>
                          {activeCropTarget === 'ai' && (
                            <>
                              <span className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-violet-600 shadow" />
                              <span className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-violet-600 shadow" />
                              <span className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-violet-600 shadow" />
                              <span className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-violet-600 shadow" />
                            </>
                          )}
                        </div>
                      )}

                      {/* Front / Primary Offline Crop Box (Blue — shown prominently when editing Offline mode) */}
                      {activeCropTarget !== 'ai' && (
                        <div
                          style={{
                            left: `${frontCrop.x * 100}%`,
                            top: `${frontCrop.y * 100}%`,
                            width: `${frontCrop.w * 100}%`,
                            height: `${frontCrop.h * 100}%`,
                          }}
                          className={`absolute border-2 border-brand-500 bg-brand-500/18 pointer-events-none ${
                            activeCropTarget === 'front' ? 'ring-2 ring-brand-400/70' : 'opacity-65'
                          }`}
                        >
                          <span className="absolute -top-4 left-0 px-1 rounded bg-brand-600 text-[9px] font-bold text-white whitespace-nowrap">
                            {image3DMode === 'dual_view' ? 'Mặt trước' : 'Vùng cắt'}
                          </span>
                          {activeCropTarget === 'front' && (
                            <>
                              <span className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-brand-600 shadow" />
                              <span className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-brand-600 shadow" />
                              <span className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-brand-600 shadow" />
                              <span className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-brand-600 shadow" />
                            </>
                          )}
                        </div>
                      )}

                      {/* Side Crop Box (Emerald, dual_view only) */}
                      {activeCropTarget !== 'ai' && image3DMode === 'dual_view' && (
                        <div
                          style={{
                            left: `${sideCrop.x * 100}%`,
                            top: `${sideCrop.y * 100}%`,
                            width: `${sideCrop.w * 100}%`,
                            height: `${sideCrop.h * 100}%`,
                          }}
                          className={`absolute border-2 border-emerald-500 bg-emerald-500/18 pointer-events-none ${
                            activeCropTarget === 'side' ? 'ring-2 ring-emerald-400/70' : 'opacity-65'
                          }`}
                        >
                          <span className="absolute -top-4 left-0 px-1 rounded bg-emerald-600 text-[9px] font-bold text-white whitespace-nowrap">
                            Mặt cạnh
                          </span>
                          {activeCropTarget === 'side' && (
                            <>
                              <span className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-emerald-600 shadow" />
                              <span className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-emerald-600 shadow" />
                              <span className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-emerald-600 shadow" />
                              <span className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-emerald-600 shadow" />
                            </>
                          )}
                        </div>
                      )}

                      {/* Optional Top Crop Box (Amber, dual_view only) */}
                      {activeCropTarget !== 'ai' && image3DMode === 'dual_view' && useTopCrop && (
                        <div
                          style={{
                            left: `${topCrop.x * 100}%`,
                            top: `${topCrop.y * 100}%`,
                            width: `${topCrop.w * 100}%`,
                            height: `${topCrop.h * 100}%`,
                          }}
                          className={`absolute border-2 border-amber-500 bg-amber-500/18 pointer-events-none ${
                            activeCropTarget === 'top' ? 'ring-2 ring-amber-400/70' : 'opacity-65'
                          }`}
                        >
                          <span className="absolute -top-4 left-0 px-1 rounded bg-amber-600 text-[9px] font-bold text-white whitespace-nowrap">
                            Mặt bằng
                          </span>
                          {activeCropTarget === 'top' && (
                            <>
                              <span className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-amber-600 shadow" />
                              <span className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-amber-600 shadow" />
                              <span className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-amber-600 shadow" />
                              <span className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-white border-2 border-amber-600 shadow" />
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Controls + Live Silhouette Mask Verification Thumbnails */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center pt-0.5">
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-ink-secondary">Lọc nét đậm / bỏ nét mờ</span>
                        <span className="font-mono font-bold text-ink-primary">{imageThreshold}</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={160}
                        step={5}
                        value={imageThreshold}
                        onChange={(e) => setImageThreshold(Number(e.target.value))}
                        className="w-full accent-emerald-600 cursor-pointer"
                      />
                    </div>

                    {image3DMode === 'lathe' && (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-ink-muted shrink-0">Trục xoay:</span>
                        <select
                          value={latheAxis}
                          onChange={(e) => setLatheAxis(e.target.value as 'horizontal' | 'vertical')}
                          className="flex-1 h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-semibold text-ink-primary"
                        >
                          <option value="horizontal">Nằm ngang (Camera)</option>
                          <option value="vertical">Đứng thẳng (Đèn/Trụ)</option>
                        </select>
                      </div>
                    )}

                    {image3DMode === 'extrude' && (
                      <select
                        value={imageExtrudeOrientation}
                        onChange={(e) =>
                          setImageExtrudeOrientation(e.target.value as 'elevation' | 'plan')
                        }
                        className="h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-semibold text-ink-primary"
                      >
                        <option value="elevation">Mặt đứng (Dựng đứng)</option>
                        <option value="plan">Mặt bằng (Nằm sàn)</option>
                      </select>
                    )}

                    {image3DMode !== 'card' && (
                      <label className="flex items-center gap-1.5 text-[11px] text-ink-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={imageApplyTexture}
                          onChange={(e) => setImageApplyTexture(e.target.checked)}
                          className="w-3.5 h-3.5 accent-emerald-600 rounded"
                        />
                        <span>Áp nét ảnh (Tri-planar)</span>
                      </label>
                    )}
                  </div>

                  {/* Live Silhouette Mask Verification Strip */}
                  {parsed?.maskPreviews && (
                    <div className="flex items-center gap-2 pt-1.5 border-t border-emerald-500/20">
                      <span className="text-[10px] text-ink-muted shrink-0">Hình tách nền:</span>
                      {parsed.maskPreviews.front && (
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-brand-500/40">
                          <img src={parsed.maskPreviews.front} alt="Front mask" className="h-8 w-auto rounded-xs" />
                          <span className="text-[9px] text-brand-400 font-semibold">
                            {image3DMode === 'dual_view' ? 'Trước' : 'Chính'}
                          </span>
                        </div>
                      )}
                      {parsed.maskPreviews.side && (
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-emerald-500/40">
                          <img src={parsed.maskPreviews.side} alt="Side mask" className="h-8 w-auto rounded-xs" />
                          <span className="text-[9px] text-emerald-400 font-semibold">Cạnh</span>
                        </div>
                      )}
                      {parsed.maskPreviews.top && (
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-amber-500/40">
                          <img src={parsed.maskPreviews.top} alt="Top mask" className="h-8 w-auto rounded-xs" />
                          <span className="text-[9px] text-amber-400 font-semibold">Bằng</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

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

                    {/* Calibrated Dimensions (W x D x H) with Aspect Ratio Lock + mm/m Quick Switch */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-ink-secondary">
                          Kích thước thực ({dimInputUnit})
                        </label>
                        <div className="flex items-center gap-1">
                          <div className="flex items-center bg-surface-elevated border border-surface-border rounded-md p-0.5">
                            {(['mm', 'm'] as const).map((u) => (
                              <button
                                key={u}
                                type="button"
                                onClick={() => setDimInputUnit(u)}
                                className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold cursor-pointer ${
                                  dimInputUnit === u
                                    ? 'bg-brand-600 text-white'
                                    : 'text-ink-muted hover:text-ink-primary'
                                }`}
                              >
                                {u}
                              </button>
                            ))}
                          </div>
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
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { axis: 'width', label: `Rộng X (${dimInputUnit})`, val: width },
                            { axis: 'depth', label: `Sâu Y (${dimInputUnit})`, val: depth },
                            { axis: 'height', label: `Cao Z (${dimInputUnit})`, val: height },
                          ] as const
                        ).map(({ axis, label, val }) => (
                          <div key={axis}>
                            <span className="block text-[10px] text-ink-muted mb-0.5">{label}</span>
                            <input
                              type="number"
                              step={dimInputUnit === 'mm' ? 10 : 0.05}
                              min={dimInputUnit === 'mm' ? 20 : 0.02}
                              value={dimInputUnit === 'mm' ? Math.round(val * 1000) : val}
                              onChange={(e) => {
                                const rawNum = Number(e.target.value);
                                if (Number.isNaN(rawNum) || rawNum <= 0) return;
                                handleDimensionChange(
                                  axis,
                                  dimInputUnit === 'mm' ? rawNum / 1000 : rawNum
                                );
                              }}
                              className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                            />
                          </div>
                        ))}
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
