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
  Eye,
  EyeOff,
  FileCode2,
  FileUp,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  Ruler,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import {
  computeWallSolidBoxes,
  polygonArea,
  polygonCentroid,
  roundToMm,
  wallAngle,
} from '../core/geometry/geometryEngine';
import {
  extractFloorplanFromDxf,
  parseDxfText,
  selectDefaultFloorplanLayers,
  type DxfFloorplanResult,
  type ParsedDxfDocument,
} from '../core/models/dxfImporter';
import {
  buildFloorplanFromGeminiAnalysis,
  extractFloorplanFromImageUrl,
  type ImageFloorplanOverlayWall,
  type ImageFloorplanStyle,
} from '../core/models/floorplanImageExtractor';
import {
  analyzeFloorplanWithGemini,
  extractImageRegionDataUrl,
  loadAiKeys,
  saveAiKeys,
  type GeminiFloorplanAnalysis,
} from '../core/ai/ai3dClient';
import { getCachedMediaDataUrl, loadMediaDataUrl } from '../core/models/mediaStorage';
import type {
  BlueprintUnderlay,
  OpeningElement,
  Point2D,
  RoomSpace,
  StructureElement,
  WallElement,
  WallPhase,
} from '../core/schema/kuboSchema';

type SourceKind = 'image' | 'dxf';
type ImageMethod = 'offline' | 'gemini';
type PreviewTab = 'source' | '2d' | '3d';
type TargetMode = 'replace' | 'merge' | 'new_floor';

interface FloorplanPreviewData {
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  structures: StructureElement[];
  overlayWalls: ImageFloorplanOverlayWall[];
  detectedUnit?: 'm' | 'cm' | 'mm';
  underlayDraft?: Omit<BlueprintUnderlay, 'id' | 'name'> & { dataUrl: string };
}

export const FloorplanImportModal: React.FC = () => {
  const {
    project,
    activeFloorIndex,
    floorplanImportModalOpen,
    floorplanImportFromUnderlay,
    setFloorplanImportModalOpen,
    applyImportedFloorplan,
    defaultDrawPhase,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      activeFloorIndex: s.activeFloorIndex,
      floorplanImportModalOpen: s.floorplanImportModalOpen,
      floorplanImportFromUnderlay: s.floorplanImportFromUnderlay,
      setFloorplanImportModalOpen: s.setFloorplanImportModalOpen,
      applyImportedFloorplan: s.applyImportedFloorplan,
      defaultDrawPhase: s.defaultDrawPhase,
      showToast: s.showToast,
    }))
  );

  const activeFloor = getActiveFloor(project, activeFloorIndex);
  const existingUnderlay = activeFloor.underlay ?? null;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageBoxRef = useRef<HTMLDivElement>(null);
  const preview3DRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    contentGroup: THREE.Group;
  } | null>(null);

  const [sourceKind, setSourceKind] = useState<SourceKind | null>(null);
  const [fileName, setFileName] = useState('');
  const [floorLabel, setFloorLabel] = useState('');
  const [previewTab, setPreviewTab] = useState<PreviewTab>('source');
  const [targetMode, setTargetMode] = useState<TargetMode>('replace');
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Common architectural parameters
  const [wallHeight, setWallHeight] = useState(activeFloor.defaultCeilingHeight || 2.8);
  const [wallThickness, setWallThickness] = useState(0.15);
  const [drawPhase, setDrawPhase] = useState<WallPhase>(
    defaultDrawPhase === 'new' ? 'existing' : defaultDrawPhase
  );

  // DXF states
  const [dxfDoc, setDxfDoc] = useState<ParsedDxfDocument | null>(null);
  const [dxfUnit, setDxfUnit] = useState<'auto' | 'm' | 'cm' | 'mm'>('auto');
  const [selectedDxfLayers, setSelectedDxfLayers] = useState<string[]>([]);
  const [mergeDoubleWalls, setMergeDoubleWalls] = useState(true);
  const [extractOpeningsAndStructures, setExtractOpeningsAndStructures] = useState(true);

  // Image states
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageIsBlobUrl, setImageIsBlobUrl] = useState(false);
  const [imageAspect, setImageAspect] = useState(1.4);
  const [imageMethod, setImageMethod] = useState<ImageMethod>('offline');
  const [imageStyle, setImageStyle] = useState<ImageFloorplanStyle>('auto');
  const [imageThreshold, setImageThreshold] = useState(85);
  const [imageOrtho, setImageOrtho] = useState(true);
  const [targetWidthMeters, setTargetWidthMeters] = useState(12.0);
  const [keepUnderlay, setKeepUnderlay] = useState(true);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [imageExtractResult, setImageExtractResult] = useState<FloorplanPreviewData | null>(null);

  // 2-Point Scale Calibration on image
  const [calibrating, setCalibrating] = useState(false);
  const [calibPts, setCalibPts] = useState<Point2D[]>([]);
  const [calibInputUnit, setCalibInputUnit] = useState<'m' | 'mm'>(
    project.displayUnit === 'mm' ? 'mm' : 'm'
  );
  const [calibRealInput, setCalibRealInput] = useState(
    project.displayUnit === 'mm' ? '4000' : '4.0'
  );

  // Gemini Vision AI Floorplan states
  const [geminiKey, setGeminiKey] = useState(() => loadAiKeys().geminiKey);
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [showKeySecret, setShowKeySecret] = useState(false);
  const [isAnalyzingGemini, setIsAnalyzingGemini] = useState(false);
  const [geminiAnalysis, setGeminiAnalysis] = useState<GeminiFloorplanAnalysis | null>(null);
  const geminiAbortRef = useRef<AbortController | null>(null);

  const resetState = () => {
    geminiAbortRef.current?.abort();
    geminiAbortRef.current = null;
    if (imageUrl && imageIsBlobUrl) {
      URL.revokeObjectURL(imageUrl);
    }
    setSourceKind(null);
    setFileName('');
    setFloorLabel('');
    setPreviewTab('source');
    setTargetMode('replace');
    setError(null);
    setWallHeight(activeFloor.defaultCeilingHeight || 2.8);
    setWallThickness(0.15);
    setDrawPhase('existing');
    setDxfDoc(null);
    setDxfUnit('auto');
    setSelectedDxfLayers([]);
    setMergeDoubleWalls(true);
    setExtractOpeningsAndStructures(true);
    setImageUrl(null);
    setImageIsBlobUrl(false);
    setImageAspect(1.4);
    setImageMethod('offline');
    setImageStyle('auto');
    setImageThreshold(85);
    setImageOrtho(true);
    setTargetWidthMeters(12.0);
    setKeepUnderlay(true);
    setIsProcessingImage(false);
    setImageExtractResult(null);
    setCalibrating(false);
    setCalibPts([]);
    setGeminiAnalysis(null);
    setIsAnalyzingGemini(false);
  };

  useEffect(() => {
    if (!floorplanImportModalOpen) {
      resetState();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floorplanImportModalOpen]);

  // Auto-load current floor's BlueprintUnderlay if opened directly from BlueprintUnderlayPanel
  useEffect(() => {
    if (!floorplanImportModalOpen || !floorplanImportFromUnderlay || !existingUnderlay) return;
    let cancelled = false;
    const loadUnderlay = async () => {
      const url =
        existingUnderlay.dataUrl ||
        getCachedMediaDataUrl(existingUnderlay.id) ||
        (await loadMediaDataUrl(existingUnderlay.id));
      if (cancelled || !url) return;
      setSourceKind('image');
      setFileName(existingUnderlay.name);
      setFloorLabel(existingUnderlay.name.replace(/\.[^.]+$/, ''));
      setImageUrl(url);
      setImageIsBlobUrl(false);
      setImageAspect(existingUnderlay.aspectRatio || 1.4);
      setTargetWidthMeters(existingUnderlay.widthMeters || 12.0);
      setPreviewTab('source');
    };
    void loadUnderlay();
    return () => {
      cancelled = true;
    };
  }, [floorplanImportModalOpen, floorplanImportFromUnderlay, existingUnderlay]);

  const handleLoadUnderlayButton = async () => {
    if (!existingUnderlay) return;
    const url =
      existingUnderlay.dataUrl ||
      getCachedMediaDataUrl(existingUnderlay.id) ||
      (await loadMediaDataUrl(existingUnderlay.id));
    if (!url) {
      setError('Không tìm thấy dữ liệu ảnh nền của tầng hiện tại.');
      return;
    }
    setError(null);
    setSourceKind('image');
    setFileName(existingUnderlay.name);
    setFloorLabel(existingUnderlay.name.replace(/\.[^.]+$/, ''));
    setImageUrl(url);
    setImageIsBlobUrl(false);
    setImageAspect(existingUnderlay.aspectRatio || 1.4);
    setTargetWidthMeters(existingUnderlay.widthMeters || 12.0);
    setPreviewTab('source');
  };

  const handleFile = async (file: File) => {
    setError(null);
    const lower = file.name.trim().toLowerCase();

    if (lower.endsWith('.dwg')) {
      setError(
        'File .DWG là định dạng nhị phân độc quyền của Autodesk. Trong AutoCAD, hãy chọn Save As → AutoCAD DXF (.dxf) rồi tải lên tại đây để dựng mặt bằng ngay.'
      );
      return;
    }

    if (lower.endsWith('.dxf')) {
      try {
        const text = await file.text();
        const doc = parseDxfText(text);
        if (doc.segments.length === 0 && doc.polygons.length === 0) {
          setError('File DXF không có nét vẽ hình học 2D nào (LINE, LWPOLYLINE, ARC).');
          return;
        }
        if (imageUrl && imageIsBlobUrl) URL.revokeObjectURL(imageUrl);
        setImageUrl(null);
        setImageIsBlobUrl(false);
        setSourceKind('dxf');
        setFileName(file.name);
        setFloorLabel(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
        setDxfDoc(doc);
        setDxfUnit('auto');
        setSelectedDxfLayers(selectDefaultFloorplanLayers(doc.layers));
        setPreviewTab('3d');
      } catch {
        setError('Không thể đọc dữ liệu từ file AutoCAD .DXF này.');
      }
      return;
    }

    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
      if (file.size > 30 * 1024 * 1024) {
        setError('Ảnh quá lớn (> 30MB). Hãy chọn ảnh dưới 30MB.');
        return;
      }
      if (imageUrl && imageIsBlobUrl) URL.revokeObjectURL(imageUrl);
      const blobUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        setImageAspect(Math.max(0.15, (img.naturalWidth || 1) / Math.max(1, img.naturalHeight || 1)));
      };
      img.src = blobUrl;

      setDxfDoc(null);
      setSourceKind('image');
      setFileName(file.name);
      setFloorLabel(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
      setImageUrl(blobUrl);
      setImageIsBlobUrl(true);
      setGeminiAnalysis(null);
      setImageMethod('offline');
      setCalibPts([]);
      setCalibrating(false);
      setPreviewTab('source');
      return;
    }

    setError('Định dạng không hỗ trợ. Vui lòng chọn ảnh mặt bằng (.PNG, .JPG, .WEBP) hoặc file CAD (.DXF).');
  };

  const handleFileRef = useRef(handleFile);
  handleFileRef.current = handleFile;

  // Support Ctrl+V paste screenshot directly inside modal
  useEffect(() => {
    if (!floorplanImportModalOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            const ext = item.type.includes('jpeg') ? 'jpg' : item.type.includes('webp') ? 'webp' : 'png';
            const f = new File([blob], `mat-bang-${Date.now().toString().slice(-4)}.${ext}`, {
              type: blob.type || `image/${ext}`,
            });
            void handleFileRef.current(f);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [floorplanImportModalOpen]);

  const handlePasteClipboard = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setError(null);
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setError('Trình duyệt không hỗ trợ đọc Clipboard bằng nút — hãy nhấn Ctrl + V trực tiếp.');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      for (const item of clipItems) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.includes('jpeg') ? 'jpg' : imgType.includes('webp') ? 'webp' : 'png';
          const f = new File([blob], `mat-bang-${Date.now().toString().slice(-4)}.${ext}`, { type: imgType });
          await handleFile(f);
          return;
        }
      }
      setError('Clipboard hiện không có ảnh. Hãy chụp/Copy ảnh mặt bằng rồi nhấn Ctrl + V.');
    } catch {
      setError('Hãy nhấn trực tiếp phím Ctrl + V trên bàn phím để dán ảnh mặt bằng.');
    }
  };

  // Compute DXF floorplan live
  const dxfResult: DxfFloorplanResult | null = useMemo(() => {
    if (sourceKind !== 'dxf' || !dxfDoc) return null;
    return extractFloorplanFromDxf(dxfDoc, {
      unitOverride: dxfUnit,
      wallHeight,
      defaultWallThickness: wallThickness,
      phase: drawPhase,
      selectedLayers: selectedDxfLayers.length > 0 ? new Set(selectedDxfLayers) : undefined,
      mergeDoubleWalls,
      extractOpeningsAndStructures,
    });
  }, [
    sourceKind,
    dxfDoc,
    dxfUnit,
    wallHeight,
    wallThickness,
    drawPhase,
    selectedDxfLayers,
    mergeDoubleWalls,
    extractOpeningsAndStructures,
  ]);

  // Run Offline Image-to-Floorplan extraction automatically whenever parameters change
  useEffect(() => {
    if (sourceKind !== 'image' || !imageUrl || imageMethod !== 'offline') return;
    let cancelled = false;
    setIsProcessingImage(true);
    setError(null);

    extractFloorplanFromImageUrl(imageUrl, {
      style: imageStyle,
      threshold: imageThreshold,
      targetWidthMeters,
      wallHeight,
      defaultWallThickness: wallThickness,
      phase: drawPhase,
      orthogonalize: imageOrtho,
    })
      .then((res) => {
        if (cancelled) return;
        setImageExtractResult({
          walls: res.walls,
          openings: [],
          rooms: res.rooms,
          structures: [],
          overlayWalls: res.overlayWalls,
          underlayDraft: res.underlayDraft,
        });
        setIsProcessingImage(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setIsProcessingImage(false);
        setError(err instanceof Error ? err.message : 'Không thể phân tích ảnh mặt bằng.');
      });

    return () => {
      cancelled = true;
    };
  }, [
    sourceKind,
    imageUrl,
    imageMethod,
    imageStyle,
    imageThreshold,
    targetWidthMeters,
    wallHeight,
    wallThickness,
    drawPhase,
    imageOrtho,
  ]);

  // Rebuild Gemini floorplan result when width/height/thickness/phase changes
  useEffect(() => {
    if (sourceKind !== 'image' || !imageUrl || imageMethod !== 'gemini' || !geminiAnalysis) return;
    const built = buildFloorplanFromGeminiAnalysis(geminiAnalysis, imageAspect, {
      targetWidthMeters,
      wallHeight,
      defaultWallThickness: wallThickness,
      phase: drawPhase,
    });

    let cancelled = false;
    extractImageRegionDataUrl(imageUrl, undefined, { maxDim: 1600, paddingRatio: 0, mimeType: 'image/png' })
      .then((dataUrl) => {
        if (cancelled) return;
        setImageExtractResult({
          walls: built.walls,
          openings: built.openings,
          rooms: built.rooms,
          structures: [],
          overlayWalls: built.overlayWalls,
          underlayDraft: {
            widthMeters: built.widthMeters,
            heightMeters: built.heightMeters,
            aspectRatio: built.aspectRatio,
            offsetX: built.underlayOffset.x,
            offsetY: built.underlayOffset.y,
            rotation: 0,
            opacity: 0.42,
            visible: true,
            locked: true,
            showIn3D: false,
            dataUrl,
          },
        });
      })
      .catch(() => {
        if (cancelled) return;
        setImageExtractResult({
          walls: built.walls,
          openings: built.openings,
          rooms: built.rooms,
          structures: [],
          overlayWalls: built.overlayWalls,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [sourceKind, imageUrl, imageMethod, geminiAnalysis, imageAspect, targetWidthMeters, wallHeight, wallThickness, drawPhase]);

  const activePreview: FloorplanPreviewData | null = useMemo(() => {
    if (sourceKind === 'dxf' && dxfResult) {
      return {
        walls: dxfResult.walls,
        openings: dxfResult.openings,
        rooms: dxfResult.rooms,
        structures: dxfResult.structures,
        overlayWalls: [],
        detectedUnit: dxfResult.detectedUnit,
      };
    }
    if (sourceKind === 'image' && imageExtractResult) {
      return imageExtractResult;
    }
    return null;
  }, [sourceKind, dxfResult, imageExtractResult]);

  // Persistent 3D WebGL preview when previewTab === '3d'
  useEffect(() => {
    const container = preview3DRef.current;
    if (!floorplanImportModalOpen || !sourceKind || previewTab !== '3d' || !container) return;

    const w = Math.max(240, container.clientWidth);
    const h = Math.max(220, container.clientHeight);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 300);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = new RoomEnvironment();
    const envTarget = pmrem.fromScene(env, 0.04);
    env.dispose();
    scene.environment = envTarget.texture;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.15));
    const dir = new THREE.DirectionalLight(0xfffbeb, 1.3);
    dir.position.set(10, 18, 12);
    scene.add(dir);

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);
    rigRef.current = { scene, camera, renderer, controls, contentGroup };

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
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      controls.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      rigRef.current = null;
      container.innerHTML = '';
    };
  }, [floorplanImportModalOpen, sourceKind, previewTab]);

  // Update 3D preview meshes cleanly
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig || previewTab !== '3d' || !activePreview) return;
    const { contentGroup, camera, controls } = rig;
    while (contentGroup.children.length > 0) {
      contentGroup.remove(contentGroup.children[0]);
    }

    const planGroup = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.78 });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xc29b6f,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const colMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.65 });

    for (const room of activePreview.rooms) {
      if (room.polygon.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(room.polygon[0].x, -room.polygon[0].y);
      for (let i = 1; i < room.polygon.length; i++) {
        shape.lineTo(room.polygon[i].x, -room.polygon[i].y);
      }
      shape.closePath();
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), floorMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.015;
      planGroup.add(mesh);
    }

    for (const wall of activePreview.walls) {
      const ang = wallAngle(wall);
      const wg = new THREE.Group();
      wg.position.set(wall.start.x, 0, wall.start.y);
      wg.rotation.y = -ang;
      const wOpenings = activePreview.openings.filter((o) => o.wallId === wall.id);
      const boxes = computeWallSolidBoxes(wall, wOpenings);
      for (const b of boxes) {
        const bw = Math.max(0.01, b.xEnd - b.xStart);
        const bh = Math.max(0.01, b.yTop - b.yBottom);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, wall.thickness), wallMat);
        mesh.position.set((b.xStart + b.xEnd) / 2, (b.yBottom + b.yTop) / 2, 0);
        wg.add(mesh);
      }
      planGroup.add(wg);
    }

    for (const st of activePreview.structures) {
      const mesh =
        st.shape === 'round'
          ? new THREE.Mesh(
              new THREE.CylinderGeometry(st.width / 2, st.width / 2, st.height, 20),
              colMat
            )
          : new THREE.Mesh(new THREE.BoxGeometry(st.width, st.height, st.depth), colMat);
      mesh.position.set(st.position.x, st.elevationOffset + st.height / 2, st.position.y);
      mesh.rotation.y = -st.rotation;
      planGroup.add(mesh);
    }

    contentGroup.add(planGroup);
    const box = new THREE.Box3().setFromObject(planGroup);
    const size = new THREE.Vector3();
    box.getSize(size);
    const span = Math.max(5, Math.hypot(size.x, size.z) * 0.95);
    const gridSize = Math.max(6, Math.ceil(span * 2));
    const grid = new THREE.GridHelper(gridSize, Math.min(30, gridSize * 2), 0x6366f1, 0x334155);
    contentGroup.add(grid);

    controls.target.set(0, wallHeight * 0.35, 0);
    camera.position.set(span * 0.95, wallHeight * 0.4 + span * 0.85, span * 1.1);
    controls.update();
  }, [activePreview, previewTab, wallHeight]);

  if (!floorplanImportModalOpen) return null;

  const handleRunGeminiFloorplan = async () => {
    if (!imageUrl) return;
    if (!geminiKey.trim()) {
      setShowKeyInput(true);
      setError('Vui lòng nhập Gemini API Key để AI đọc mặt bằng, cửa và tên phòng.');
      return;
    }
    geminiAbortRef.current?.abort();
    const ctrl = new AbortController();
    geminiAbortRef.current = ctrl;
    setError(null);
    setIsAnalyzingGemini(true);
    try {
      const keys = loadAiKeys();
      saveAiKeys({ ...keys, geminiKey: geminiKey.trim() });
      const dataUrl = await extractImageRegionDataUrl(imageUrl, undefined, {
        maxDim: 1600,
        paddingRatio: 0,
        mimeType: 'image/jpeg',
      });
      if (ctrl.signal.aborted) return;
      const res = await analyzeFloorplanWithGemini(dataUrl, geminiKey.trim(), ctrl.signal);
      if (ctrl.signal.aborted) return;
      setGeminiAnalysis(res);
      setImageMethod('gemini');
      if (res.widthMeters >= 2) {
        setTargetWidthMeters(roundToMm(res.widthMeters));
      }
      showToast(`AI đã nhận diện ${res.walls.length} tường & ${res.roomLabels.length} phòng`);
    } catch (err) {
      if (ctrl.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setError(err instanceof Error ? err.message : 'Không thể phân tích ảnh bằng Gemini Vision.');
    } finally {
      if (geminiAbortRef.current === ctrl) geminiAbortRef.current = null;
      setIsAnalyzingGemini(false);
    }
  };

  const handleImageCalibrationClick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!calibrating || !imageBoxRef.current) return;
    const rect = imageBoxRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pt: Point2D = {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
    if (calibPts.length >= 2) {
      setCalibPts([pt]);
    } else {
      setCalibPts((prev) => [...prev, pt]);
    }
  };

  const handleApplyTwoPointScale = () => {
    if (calibPts.length < 2) return;
    const rawVal = parseFloat(calibRealInput);
    if (!Number.isFinite(rawVal) || rawVal <= 0) {
      setError('Vui lòng nhập chiều dài thực hợp lệ (> 0).');
      return;
    }
    const realMeters = calibInputUnit === 'mm' ? rawVal / 1000 : rawVal;
    const dx = calibPts[1].x - calibPts[0].x;
    const dy = (calibPts[1].y - calibPts[0].y) / Math.max(0.1, imageAspect);
    const normSpan = Math.hypot(dx, dy);
    if (normSpan < 0.01) {
      setError('2 điểm hiệu chuẩn quá gần nhau. Hãy chọn 2 điểm xa hơn.');
      return;
    }
    const nextWidthM = roundToMm(Math.max(1.5, Math.min(200, realMeters / normSpan)));
    setTargetWidthMeters(nextWidthM);
    setCalibrating(false);
    setCalibPts([]);
    showToast(`Đã hiệu chuẩn chiều rộng mặt bằng thành ${nextWidthM.toFixed(2)} m`);
  };

  const handleCommitFloorplan = () => {
    if (!activePreview || activePreview.walls.length === 0) {
      setError('Chưa nhận diện được đoạn tường nào. Hãy điều chỉnh độ nhạy tách tường hoặc chọn thêm Layer CAD.');
      return;
    }
    let underlayToApply: BlueprintUnderlay | null | undefined = undefined;
    if (sourceKind === 'image' && keepUnderlay && activePreview.underlayDraft) {
      underlayToApply = {
        id: `underlay-fp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: fileName || 'mat-bang-goc.png',
        ...activePreview.underlayDraft,
      };
    } else if (sourceKind === 'image' && !keepUnderlay) {
      underlayToApply = null;
    }

    applyImportedFloorplan({
      walls: activePreview.walls,
      openings: activePreview.openings,
      rooms: activePreview.rooms,
      structures: activePreview.structures,
      underlay: underlayToApply,
      label: floorLabel.trim() || undefined,
      targetMode,
    });
  };

  const totalAreaM2 = activePreview
    ? activePreview.rooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0)
    : 0;

  // Compute SVG bounding box for crisp 2D preview
  const svg2DBounds = useMemo(() => {
    if (!activePreview || activePreview.walls.length === 0) {
      return { viewBox: '-6 -6 12 12', strokeW: 0.1 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of activePreview.walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    const pad = Math.max(1.2, Math.max(maxX - minX, maxY - minY) * 0.14);
    const vx = minX - pad;
    const vy = minY - pad;
    const vw = Math.max(2, maxX - minX + pad * 2);
    const vh = Math.max(2, maxY - minY + pad * 2);
    return { viewBox: `${vx} ${vy} ${vw} ${vh}`, strokeW: Math.max(0.05, vw * 0.008) };
  }, [activePreview]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-5 select-none kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setFloorplanImportModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-4xl max-h-[94dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-600/15 border border-brand-500/35 flex items-center justify-center shrink-0">
              <MapIcon className="w-5 h-5 text-brand-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Import Bản vẽ Mặt bằng (Ảnh / AutoCAD .DXF) → Dựng Mặt bằng 2D & 3D
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Tự động tách tường, khoanh phòng tính m², nhận diện cửa/cột từ ảnh chụp bản vẽ hoặc file CAD
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFloorplanImportModalOpen(false)}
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
            accept=".dxf,.png,.jpg,.jpeg,.webp,.bmp,.dwg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />

          {!sourceKind ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFile(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all space-y-3 ${
                  isDragging
                    ? 'border-brand-500 bg-brand-500/10'
                    : 'border-surface-border bg-surface-elevated/40 hover:border-brand-500/70 hover:bg-surface-elevated/70'
                }`}
              >
                <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-500/15 border border-brand-500/30 flex items-center justify-center">
                  <Upload className="w-7 h-7 text-brand-500" />
                </div>
                <div>
                  <div className="text-sm font-bold text-ink-primary">
                    Kéo thả file bản vẽ mặt bằng, chọn từ máy hoặc bấm{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-xs text-emerald-400">
                      Ctrl + V
                    </kbd>{' '}
                    để dán ảnh
                  </div>
                  <p className="text-xs text-ink-muted mt-1 leading-relaxed max-w-xl mx-auto">
                    Hỗ trợ mặt bằng dạng <strong>Ảnh (.PNG, .JPG, .WEBP)</strong> — tự động tách nét tường Offline hoặc bằng Gemini AI,
                    và <strong>AutoCAD (.DXF)</strong> — gộp nét đôi tường, cửa, cột và tự nhận diện phòng kín.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={(e) => void handlePasteClipboard(e)}
                    className="h-8 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Dán ảnh từ Clipboard (Ctrl + V)</span>
                  </button>

                  {existingUnderlay && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleLoadUnderlayButton();
                      }}
                      className="h-8 px-3 rounded-lg bg-brand-600/20 hover:bg-brand-600 border border-brand-500/40 text-brand-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Dùng ảnh nền tầng hiện tại ({existingUnderlay.name})</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
                  <span className="px-2.5 py-0.5 rounded-md bg-emerald-600/20 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-400">
                    .PNG / .JPG / .WEBP (Ảnh mặt bằng)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md bg-brand-600/20 border border-brand-500/40 text-[10px] font-mono font-bold text-brand-400">
                    .DXF (Bản vẽ CAD AutoCAD)
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* LEFT: Preview & Interactive Scale Calibration */}
              <div className="lg:col-span-7 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center bg-surface-elevated p-0.5 rounded-xl border border-surface-border">
                    {sourceKind === 'image' && (
                      <button
                        type="button"
                        onClick={() => setPreviewTab('source')}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                          previewTab === 'source'
                            ? 'bg-brand-600 text-white'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Ảnh & Nét tường</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewTab('2d')}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        previewTab === '2d'
                          ? 'bg-brand-600 text-white'
                          : 'text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>Mặt bằng 2D</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('3d')}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                        previewTab === '3d'
                          ? 'bg-brand-600 text-white'
                          : 'text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>Mô hình 3D</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-7 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-[11px] font-semibold text-ink-primary flex items-center gap-1 cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5 text-brand-500" />
                    <span>Đổi file</span>
                  </button>
                </div>

                {/* Preview Canvas Container */}
                <div className="relative h-72 sm:h-88 rounded-xl border border-surface-border bg-slate-950 overflow-hidden flex items-center justify-center">
                  {sourceKind === 'image' && previewTab === 'source' && imageUrl && (
                    <div
                      ref={imageBoxRef}
                      onPointerDown={handleImageCalibrationClick}
                      className={`relative inline-block max-h-full max-w-full select-none ${
                        calibrating ? 'cursor-crosshair' : ''
                      }`}
                    >
                      <img
                        src={imageUrl}
                        alt={fileName}
                        draggable={false}
                        className="max-h-72 sm:max-h-88 w-auto block pointer-events-none"
                      />
                      {/* Detected walls & calibration line SVG overlay */}
                      <svg
                        viewBox="0 0 1000 1000"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                      >
                        {activePreview?.overlayWalls.map((w, i) => (
                          <line
                            key={i}
                            x1={w.x1 * 1000}
                            y1={w.y1 * 1000}
                            x2={w.x2 * 1000}
                            y2={w.y2 * 1000}
                            stroke="#10B981"
                            strokeWidth="6"
                            strokeLinecap="round"
                            strokeOpacity="0.85"
                          />
                        ))}
                        {calibPts.length >= 1 && (
                          <circle
                            cx={calibPts[0].x * 1000}
                            cy={calibPts[0].y * 1000}
                            r="12"
                            fill="#F59E0B"
                            stroke="#FFF"
                            strokeWidth="4"
                          />
                        )}
                        {calibPts.length >= 2 && (
                          <>
                            <line
                              x1={calibPts[0].x * 1000}
                              y1={calibPts[0].y * 1000}
                              x2={calibPts[1].x * 1000}
                              y2={calibPts[1].y * 1000}
                              stroke="#F59E0B"
                              strokeWidth="6"
                              strokeDasharray="16 10"
                            />
                            <circle
                              cx={calibPts[1].x * 1000}
                              cy={calibPts[1].y * 1000}
                              r="12"
                              fill="#F59E0B"
                              stroke="#FFF"
                              strokeWidth="4"
                            />
                          </>
                        )}
                      </svg>
                    </div>
                  )}

                  {previewTab === '2d' && (
                    <svg viewBox={svg2DBounds.viewBox} className="w-full h-full p-3">
                      {activePreview?.rooms.map((room) => {
                        const pts = room.polygon.map((p) => `${p.x},${p.y}`).join(' ');
                        const c = polygonCentroid(room.polygon);
                        const area = polygonArea(room.polygon);
                        return (
                          <g key={room.id}>
                            <polygon points={pts} fill="#10B981" fillOpacity="0.16" stroke="#10B981" strokeWidth={svg2DBounds.strokeW * 0.4} />
                            <text
                              x={c.x}
                              y={c.y}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#E2E8F0"
                              fontSize={svg2DBounds.strokeW * 4.2}
                              fontWeight="600"
                            >
                              {room.name} ({area.toFixed(1)}m²)
                            </text>
                          </g>
                        );
                      })}
                      {activePreview?.walls.map((w) => (
                        <line
                          key={w.id}
                          x1={w.start.x}
                          y1={w.start.y}
                          x2={w.end.x}
                          y2={w.end.y}
                          stroke="#F8FAFC"
                          strokeWidth={Math.max(svg2DBounds.strokeW, w.thickness)}
                          strokeLinecap="square"
                        />
                      ))}
                      {activePreview?.openings.map((op) => {
                        const wall = activePreview.walls.find((w) => w.id === op.wallId);
                        if (!wall) return null;
                        const ang = wallAngle(wall);
                        const cx = wall.start.x + Math.cos(ang) * op.offsetFromStart;
                        const cy = wall.start.y + Math.sin(ang) * op.offsetFromStart;
                        const hx = Math.cos(ang) * (op.width / 2);
                        const hy = Math.sin(ang) * (op.width / 2);
                        return (
                          <line
                            key={op.id}
                            x1={cx - hx}
                            y1={cy - hy}
                            x2={cx + hx}
                            y2={cy + hy}
                            stroke={op.type === 'door' ? '#F59E0B' : '#38BDF8'}
                            strokeWidth={Math.max(svg2DBounds.strokeW * 1.2, wall.thickness * 1.1)}
                          />
                        );
                      })}
                    </svg>
                  )}

                  {previewTab === '3d' && <div ref={preview3DRef} className="w-full h-full" />}

                  {(isProcessingImage || isAnalyzingGemini) && (
                    <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-white">
                      <Loader2 className="w-5 h-5 animate-spin text-brand-400" />
                      <span>
                        {isAnalyzingGemini
                          ? 'Gemini AI đang đọc tường, cửa & tên phòng...'
                          : 'Đang tách nét tường & dựng mặt bằng...'}
                      </span>
                    </div>
                  )}

                  {/* Bottom Stats Overlay */}
                  {activePreview && (
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/90 border border-slate-700 text-[10px] font-mono font-semibold text-emerald-400">
                        {activePreview.walls.length} tường • {activePreview.rooms.length} phòng ({totalAreaM2.toFixed(1)} m²)
                        {activePreview.openings.length > 0 ? ` • ${activePreview.openings.length} cửa` : ''}
                        {activePreview.structures.length > 0 ? ` • ${activePreview.structures.length} cột` : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/90 border border-slate-700 text-[10px] font-mono text-slate-300 uppercase">
                        {sourceKind === 'dxf' ? `DXF • ${activePreview.detectedUnit ?? 'm'}` : `Ảnh • ${targetWidthMeters.toFixed(1)}m`}
                      </span>
                    </div>
                  )}
                </div>

                {/* 2-Point Scale Calibration Popover Bar for Image */}
                {sourceKind === 'image' && calibrating && (
                  <div className="p-2.5 rounded-xl border border-amber-500/45 bg-amber-500/10 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-amber-300">
                        {calibPts.length === 0 && 'Bước 1: Chạm điểm đầu của 1 cạnh tường đã biết kích thước trên ảnh'}
                        {calibPts.length === 1 && 'Bước 2: Chạm điểm cuối của cạnh tường đó'}
                        {calibPts.length >= 2 && 'Bước 3: Nhập chiều dài thực tế của đoạn vừa chọn:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCalibrating(false);
                          setCalibPts([]);
                        }}
                        className="text-[10px] text-ink-muted hover:text-ink-primary underline cursor-pointer"
                      >
                        Hủy đo
                      </button>
                    </div>
                    {calibPts.length >= 2 && (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step={calibInputUnit === 'mm' ? 100 : 0.1}
                          min={calibInputUnit === 'mm' ? 200 : 0.2}
                          value={calibRealInput}
                          onChange={(e) => setCalibRealInput(e.target.value)}
                          className="w-28 h-8 px-2 rounded-lg border border-amber-500/40 bg-surface-panel text-xs font-mono font-bold text-ink-primary"
                        />
                        <select
                          value={calibInputUnit}
                          onChange={(e) => setCalibInputUnit(e.target.value as 'm' | 'mm')}
                          className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                        >
                          <option value="m">m</option>
                          <option value="mm">mm</option>
                        </select>
                        <button
                          type="button"
                          onClick={handleApplyTwoPointScale}
                          className="h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Áp dụng tỷ lệ
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* RIGHT: Settings & Apply Options */}
              <div className="lg:col-span-5 space-y-3">
                {/* Method Switcher (Offline vs Gemini AI) for Image */}
                {sourceKind === 'image' && (
                  <div className="space-y-2 p-2.5 rounded-xl border border-surface-border bg-surface-elevated/50">
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-surface-panel border border-surface-border">
                      <button
                        type="button"
                        onClick={() => setImageMethod('offline')}
                        className={`h-8 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                          imageMethod === 'offline'
                            ? 'bg-emerald-600 text-white'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Tách tường Offline</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (geminiAnalysis) {
                            setImageMethod('gemini');
                          } else {
                            void handleRunGeminiFloorplan();
                          }
                        }}
                        className={`h-8 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                          imageMethod === 'gemini'
                            ? 'bg-violet-600 text-white'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI Gemini Vision</span>
                      </button>
                    </div>

                    {imageMethod === 'offline' ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-ink-secondary">Kiểu nét bản vẽ</label>
                            <select
                              value={imageStyle}
                              onChange={(e) => setImageStyle(e.target.value as ImageFloorplanStyle)}
                              className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
                            >
                              <option value="auto">Tự động nhận biết</option>
                              <option value="filled">Tường tô đậm</option>
                              <option value="double_line">Nét đôi CAD</option>
                              <option value="sketch">Nét mảnh / Phác thảo</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <div className="flex justify-between text-[10px]">
                              <span className="text-ink-secondary font-semibold">Độ nhạy nét</span>
                              <span className="font-mono font-bold text-ink-primary">{imageThreshold}</span>
                            </div>
                            <input
                              type="range"
                              min={25}
                              max={160}
                              step={5}
                              value={imageThreshold}
                              onChange={(e) => setImageThreshold(Number(e.target.value))}
                              className="w-full accent-brand-600 cursor-pointer mt-1.5"
                            />
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-[11px] text-ink-primary cursor-pointer">
                          <input
                            type="checkbox"
                            checked={imageOrtho}
                            onChange={(e) => setImageOrtho(e.target.checked)}
                            className="w-3.5 h-3.5 accent-brand-600 rounded"
                          />
                          <span>Tự động nắn thẳng tường vuông góc 90°</span>
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {geminiAnalysis && (
                          <div className="p-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-[11px] text-emerald-300">
                            {geminiAnalysis.summary}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isAnalyzingGemini}
                            onClick={() => void handleRunGeminiFloorplan()}
                            className="flex-1 h-8 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isAnalyzingGemini ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            <span>{geminiAnalysis ? 'Phân tích lại bằng AI' : 'Chạy Gemini AI đọc mặt bằng'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowKeyInput((v) => !v)}
                            title="Cài đặt Gemini API Key"
                            className="h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-ink-secondary hover:text-ink-primary cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {(showKeyInput || (imageMethod === 'gemini' && !geminiKey.trim())) && (
                      <div className="space-y-1 pt-1 border-t border-surface-border">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-ink-secondary font-semibold">Gemini API Key (lưu cục bộ)</span>
                          <button
                            type="button"
                            onClick={() => setShowKeySecret((v) => !v)}
                            className="text-ink-muted hover:text-ink-primary flex items-center gap-1 cursor-pointer"
                          >
                            {showKeySecret ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            <span>{showKeySecret ? 'Ẩn' : 'Hiện'}</span>
                          </button>
                        </div>
                        <input
                          type={showKeySecret ? 'text' : 'password'}
                          value={geminiKey}
                          onChange={(e) => setGeminiKey(e.target.value)}
                          placeholder="AIzaSy..."
                          className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary"
                        />
                      </div>
                    )}

                    {/* Scale Calibration Controls */}
                    <div className="pt-2 border-t border-surface-border space-y-2">
                      <div className="grid grid-cols-2 gap-2 items-end">
                        <div className="space-y-1">
                          <label className="text-[10px] font-semibold text-ink-secondary">
                            Rộng tổng ảnh (m)
                          </label>
                          <input
                            type="number"
                            step={0.5}
                            min={1.5}
                            max={200}
                            value={targetWidthMeters}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value);
                              if (Number.isFinite(v) && v >= 1) setTargetWidthMeters(roundToMm(v));
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono font-bold text-ink-primary"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewTab('source');
                            setCalibPts([]);
                            setCalibrating((v) => !v);
                          }}
                          className={`h-8 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer border ${
                            calibrating
                              ? 'bg-amber-500 text-white border-amber-400'
                              : 'bg-surface-panel border-surface-border hover:border-amber-500 text-amber-400'
                          }`}
                        >
                          <Ruler className="w-3.5 h-3.5" />
                          <span>{calibrating ? 'Đang đo...' : 'Đo 2 điểm tỷ lệ'}</span>
                        </button>
                      </div>

                      <label className="flex items-center gap-2 text-[11px] text-ink-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={keepUnderlay}
                          onChange={(e) => setKeepUnderlay(e.target.checked)}
                          className="w-3.5 h-3.5 accent-brand-600 rounded"
                        />
                        <span>Giữ ảnh gốc làm lớp nền (Underlay) để đối chiếu</span>
                      </label>
                    </div>
                  </div>
                )}

                {/* DXF Options */}
                {sourceKind === 'dxf' && dxfDoc && (
                  <div className="space-y-2.5 p-2.5 rounded-xl border border-surface-border bg-surface-elevated/50">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-ink-secondary">Đơn vị file CAD</label>
                        <select
                          value={dxfUnit}
                          onChange={(e) => setDxfUnit(e.target.value as 'auto' | 'm' | 'cm' | 'mm')}
                          className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-panel text-xs text-ink-primary"
                        >
                          <option value="auto">Tự động ({dxfResult?.detectedUnit ?? 'mm'})</option>
                          <option value="mm">Milimet (mm)</option>
                          <option value="cm">Centimet (cm)</option>
                          <option value="m">Mét (m)</option>
                        </select>
                      </div>
                      <div className="space-y-1 pt-4">
                        <label className="flex items-center gap-1.5 text-[11px] text-ink-primary cursor-pointer">
                          <input
                            type="checkbox"
                            checked={mergeDoubleWalls}
                            onChange={(e) => setMergeDoubleWalls(e.target.checked)}
                            className="w-3.5 h-3.5 accent-brand-600 rounded"
                          />
                          <span>Gộp nét đôi tường</span>
                        </label>
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-[11px] text-ink-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={extractOpeningsAndStructures}
                        onChange={(e) => setExtractOpeningsAndStructures(e.target.checked)}
                        className="w-3.5 h-3.5 accent-brand-600 rounded"
                      />
                      <span>Tự nhận diện Cửa đi / Cửa sổ (ARC) & Cột kết cấu</span>
                    </label>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-ink-secondary flex items-center gap-1">
                          <Layers className="w-3 h-3 text-brand-500" />
                          Layer CAD ({selectedDxfLayers.length}/{dxfDoc.layers.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDxfLayers(
                              selectedDxfLayers.length === dxfDoc.layers.length
                                ? selectDefaultFloorplanLayers(dxfDoc.layers)
                                : [...dxfDoc.layers]
                            )
                          }
                          className="text-[10px] font-semibold text-brand-500 hover:underline cursor-pointer"
                        >
                          {selectedDxfLayers.length === dxfDoc.layers.length ? 'Chỉ nét kiến trúc' : 'Chọn tất cả'}
                        </button>
                      </div>
                      <div className="max-h-24 overflow-y-auto p-1.5 rounded-lg border border-surface-border bg-surface-panel flex flex-wrap gap-1">
                        {dxfDoc.layers.map((layer) => {
                          const active = selectedDxfLayers.includes(layer);
                          return (
                            <button
                              key={layer}
                              type="button"
                              onClick={() =>
                                setSelectedDxfLayers((prev) =>
                                  prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer]
                                )
                              }
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
                                active
                                  ? 'bg-brand-600 text-white border-brand-500'
                                  : 'bg-surface-elevated text-ink-muted border-surface-border'
                              }`}
                            >
                              {layer}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Common Wall Params */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-ink-secondary">Cao trần (m)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={1.8}
                      max={8}
                      value={wallHeight}
                      onChange={(e) => setWallHeight(Math.max(1.8, Number(e.target.value) || 2.8))}
                      className="w-full h-8 px-2 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-semibold text-ink-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-ink-secondary">Dày tường</label>
                    <select
                      value={wallThickness}
                      onChange={(e) => setWallThickness(Number(e.target.value))}
                      className="w-full h-8 px-1.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono text-ink-primary"
                    >
                      <option value={0.11}>110 mm</option>
                      <option value={0.15}>150 mm</option>
                      <option value={0.2}>200 mm</option>
                      <option value={0.22}>220 mm</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-ink-secondary">Giai đoạn</label>
                    <select
                      value={drawPhase}
                      onChange={(e) => setDrawPhase(e.target.value as WallPhase)}
                      className="w-full h-8 px-1.5 rounded-lg border border-surface-border bg-surface-elevated text-xs text-ink-primary"
                    >
                      <option value="existing">Hiện trạng</option>
                      <option value="new">Xây mới</option>
                      <option value="demolish">Đập phá</option>
                    </select>
                  </div>
                </div>

                {/* Target Floor Action */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-semibold text-ink-secondary">Cách áp dụng vào dự án</label>
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-surface-elevated border border-surface-border">
                    {(
                      [
                        { id: 'replace', label: 'Thay tầng này' },
                        { id: 'merge', label: 'Gộp thêm vào' },
                        { id: 'new_floor', label: 'Tạo tầng mới' },
                      ] as Array<{ id: TargetMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setTargetMode(m.id)}
                        className={`h-7 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer ${
                          targetMode === m.id
                            ? 'bg-brand-600 text-white'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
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

        {/* Footer */}
        <div className="px-4 py-3 border-t border-surface-border bg-surface-elevated/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <FileCode2 className="w-3.5 h-3.5 text-brand-500 shrink-0" />
            <span>
              Sau khi dựng mặt bằng, bạn có thể kéo chỉnh nút tường, đặt thêm cửa hoặc nội thất 3D ngay
            </span>
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setFloorplanImportModalOpen(false)}
              className="h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated text-xs font-semibold text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!activePreview || activePreview.walls.length === 0 || isProcessingImage || isAnalyzingGemini}
              onClick={handleCommitFloorplan}
              className="h-9 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Dựng thành Mặt bằng 2D & 3D</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
