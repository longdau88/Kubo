import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  FileUp,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  PenTool,
  RotateCcw,
  Ruler,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { getActiveFloor, useKuboStore } from '../store/useKuboStore';
import {
  applyOrthoSnap,
  computeWallSolidBoxes,
  detectClosedRooms,
  distance2D,
  polygonArea,
  polygonCentroid,
  roundToMm,
  wallAngle,
} from '../core/geometry/geometryEngine';
import {
  extractFloorplanFromDxf,
  getDxfSheetPreview,
  selectDefaultFloorplanLayers,
  type DxfFloorplanResult,
  type ParsedDxfDocument,
} from '../core/models/dxfImporter';
import { isCadFileName, parseCadFileToDxfDoc } from '../core/models/dwgImporter';
import {
  buildFloorplanFromGeminiAnalysis,
  extractFloorplanFromImageUrl,
  type ImageFloorplanOverlayWall,
  type ImageFloorplanStyle,
} from '../core/models/floorplanImageExtractor';
import { renderPdfFilePageToImage } from '../core/models/pdfDrawingRenderer';
import { disposeObject3DDeep } from '../core/models/customModelLoader';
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
  CableTrayElement,
  NormalizedCropRect,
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
type EditTool = 'none' | 'crop' | 'calibrate' | 'erase' | 'add_wall';

interface FloorplanBaseData {
  walls: WallElement[];
  openings: OpeningElement[];
  rooms: RoomSpace[];
  structures: StructureElement[];
  cableTrays?: CableTrayElement[];
  overlayWalls: ImageFloorplanOverlayWall[];
  widthMeters: number;
  heightMeters: number;
  underlayOffset: Point2D;
  detectedUnit?: 'm' | 'cm' | 'mm';
  underlayDraft?: Omit<BlueprintUnderlay, 'id' | 'name'> & { dataUrl: string };
}

function isFullCrop(rect: NormalizedCropRect | null): boolean {
  if (!rect) return true;
  return rect.x <= 0.01 && rect.y <= 0.01 && rect.w >= 0.98 && rect.h >= 0.98;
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
  const sourceBoxRef = useRef<HTMLDivElement>(null);
  const svg2DRef = useRef<SVGSVGElement>(null);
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
  const [editTool, setEditTool] = useState<EditTool>('none');
  const [isDragging, setIsDragging] = useState(false);
  const [isParsingCad, setIsParsingCad] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Common architectural parameters
  const [wallHeight, setWallHeight] = useState(activeFloor.defaultCeilingHeight || 2.8);
  const [wallThickness, setWallThickness] = useState(0.15);
  const [drawPhase, setDrawPhase] = useState<WallPhase>(
    defaultDrawPhase === 'new' ? 'existing' : defaultDrawPhase
  );

  // Shared ROI Crop box (works on BOTH Image & full DXF Model Space!)
  const [cropRect, setCropRect] = useState<NormalizedCropRect | null>(null);
  const [cropDraft, setCropDraft] = useState<NormalizedCropRect | null>(null);
  const cropDragStartRef = useRef<Point2D | null>(null);

  // Interactive Wall Cleanup & Manual Wall Drawing overrides
  const [removedWallIds, setRemovedWallIds] = useState<string[]>([]);
  const [manualWalls, setManualWalls] = useState<WallElement[]>([]);
  const [addWallStart, setAddWallStart] = useState<Point2D | null>(null);
  const [addWallCursor, setAddWallCursor] = useState<Point2D | null>(null);
  const [hoveredWallId, setHoveredWallId] = useState<string | null>(null);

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
  const [ignoreColoredFills, setIgnoreColoredFills] = useState(true);
  const [detectDoorGaps, setDetectDoorGaps] = useState(true);
  const [detectMepCableTrays, setDetectMepCableTrays] = useState(true);
  const [imageOrtho, setImageOrtho] = useState(true);
  const [targetWidthMeters, setTargetWidthMeters] = useState(12.0);
  const [keepUnderlay, setKeepUnderlay] = useState(true);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [imageBaseData, setImageBaseData] = useState<FloorplanBaseData | null>(null);

  // Multi-page PDF engineering drawing states
  const pdfBufferRef = useRef<ArrayBuffer | null>(null);
  const [pdfPageNumber, setPdfPageNumber] = useState(1);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [isRenderingPdf, setIsRenderingPdf] = useState(false);

  // 2-Point Scale Calibration on image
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

  const clearManualEdits = () => {
    setRemovedWallIds([]);
    setManualWalls([]);
    setAddWallStart(null);
    setAddWallCursor(null);
    setHoveredWallId(null);
  };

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
    setEditTool('none');
    setError(null);
    setWallHeight(activeFloor.defaultCeilingHeight || 2.8);
    setWallThickness(0.15);
    setDrawPhase('existing');
    setCropRect(null);
    setCropDraft(null);
    cropDragStartRef.current = null;
    clearManualEdits();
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
    setIgnoreColoredFills(true);
    setDetectDoorGaps(true);
    setImageOrtho(true);
    setTargetWidthMeters(12.0);
    setKeepUnderlay(true);
    setIsProcessingImage(false);
    setImageBaseData(null);
    pdfBufferRef.current = null;
    setPdfPageNumber(1);
    setPdfPageCount(0);
    setIsRenderingPdf(false);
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
    clearManualEdits();
    setCropRect(null);
    setCropDraft(null);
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

    if (isCadFileName(lower)) {
      setIsParsingCad(true);
      try {
        const doc = await parseCadFileToDxfDoc(file);
        if (doc.segments.length === 0 && doc.polygons.length === 0) {
          setError('File CAD không có nét vẽ hình học 2D nào (LINE, LWPOLYLINE, ARC).');
          return;
        }
        if (imageUrl && imageIsBlobUrl) URL.revokeObjectURL(imageUrl);
        setImageUrl(null);
        setImageIsBlobUrl(false);
        clearManualEdits();
        setCropRect(null);
        setCropDraft(null);
        setEditTool('none');
        setSourceKind('dxf');
        setFileName(file.name);
        setFloorLabel(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
        setDxfDoc(doc);
        setDxfUnit('auto');
        setSelectedDxfLayers(selectDefaultFloorplanLayers(doc.layers));
        setPreviewTab('2d');
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Không thể đọc dữ liệu từ file AutoCAD .DWG / .DXF này.'
        );
      } finally {
        setIsParsingCad(false);
      }
      return;
    }

    if (file.type === 'application/pdf' || /\.pdf$/i.test(lower)) {
      if (file.size > 60 * 1024 * 1024) {
        setError('File PDF quá lớn (> 60MB). Vui lòng chọn file dưới 60MB.');
        return;
      }
      setIsRenderingPdf(true);
      try {
        const buffer = await file.arrayBuffer();
        const rendered = await renderPdfFilePageToImage(buffer, 1, 2200);
        if (imageUrl && imageIsBlobUrl) URL.revokeObjectURL(imageUrl);
        pdfBufferRef.current = buffer;
        setPdfPageNumber(rendered.pageNumber);
        setPdfPageCount(rendered.pageCount);
        setDxfDoc(null);
        clearManualEdits();
        setCropRect(null);
        setCropDraft(null);
        setEditTool('none');
        setSourceKind('image');
        setFileName(file.name);
        setFloorLabel(
          `${file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()} (Tr.${rendered.pageNumber})`
        );
        setImageUrl(rendered.dataUrl);
        setImageIsBlobUrl(false);
        setImageAspect(Math.max(0.15, rendered.aspectRatio));
        setGeminiAnalysis(null);
        setImageMethod('offline');
        setCalibPts([]);
        setPreviewTab('source');
        if (rendered.pageCount > 1) {
          showToast(`Đã nạp bản vẽ PDF (${rendered.pageCount} trang) — có thể đổi trang trực tiếp`);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? `Không thể đọc bản vẽ PDF: ${err.message}`
            : 'Không thể giải mã trang bản vẽ từ file PDF này.'
        );
      } finally {
        setIsRenderingPdf(false);
      }
      return;
    }

    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
      if (file.size > 30 * 1024 * 1024) {
        setError('Ảnh quá lớn (> 30MB). Hãy chọn ảnh dưới 30MB.');
        return;
      }
      if (imageUrl && imageIsBlobUrl) URL.revokeObjectURL(imageUrl);
      pdfBufferRef.current = null;
      setPdfPageNumber(1);
      setPdfPageCount(0);
      const blobUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        setImageAspect(Math.max(0.15, (img.naturalWidth || 1) / Math.max(1, img.naturalHeight || 1)));
      };
      img.src = blobUrl;

      setDxfDoc(null);
      clearManualEdits();
      setCropRect(null);
      setCropDraft(null);
      setEditTool('none');
      setSourceKind('image');
      setFileName(file.name);
      setFloorLabel(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
      setImageUrl(blobUrl);
      setImageIsBlobUrl(true);
      setGeminiAnalysis(null);
      setImageMethod('offline');
      setCalibPts([]);
      setPreviewTab('source');
      return;
    }

    setError('Định dạng không hỗ trợ. Vui lòng chọn bản vẽ PDF (.PDF), ảnh mặt bằng (.PNG, .JPG, .WEBP) hoặc file CAD (.DWG, .DXF).');
  };

  const handleSwitchPdfPage = async (nextPage: number) => {
    const buffer = pdfBufferRef.current;
    if (!buffer || isRenderingPdf) return;
    const clamped = Math.max(1, Math.min(pdfPageCount, nextPage));
    if (clamped === pdfPageNumber) return;
    setIsRenderingPdf(true);
    setError(null);
    try {
      const rendered = await renderPdfFilePageToImage(buffer, clamped, 2200);
      setPdfPageNumber(rendered.pageNumber);
      setImageUrl(rendered.dataUrl);
      setImageAspect(Math.max(0.15, rendered.aspectRatio));
      setFloorLabel(
        `${fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()} (Tr.${rendered.pageNumber})`
      );
      setCropRect(null);
      setCropDraft(null);
      setCalibPts([]);
      setGeminiAnalysis(null);
      clearManualEdits();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể chuyển trang PDF.');
    } finally {
      setIsRenderingPdf(false);
    }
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

  const activeCrop = cropRect && !isFullCrop(cropRect) ? cropRect : undefined;
  const croppedImageAspect = useMemo(() => {
    if (!activeCrop) return imageAspect;
    return Math.max(0.15, (imageAspect * activeCrop.w) / Math.max(0.05, activeCrop.h));
  }, [imageAspect, activeCrop]);

  // Full DXF sheet preview (for visual ROI cropping of multi-drawing Model Space sheets)
  const dxfSheetPreview = useMemo(() => {
    if (sourceKind !== 'dxf' || !dxfDoc) return null;
    return getDxfSheetPreview(
      dxfDoc,
      selectedDxfLayers.length > 0 ? new Set(selectedDxfLayers) : undefined
    );
  }, [sourceKind, dxfDoc, selectedDxfLayers]);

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
      boundsCrop: activeCrop,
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
    activeCrop,
  ]);

  // Run Offline Image-to-Floorplan extraction whenever parameters or crop change
  useEffect(() => {
    if (sourceKind !== 'image' || !imageUrl || imageMethod !== 'offline') return;
    let cancelled = false;
    setIsProcessingImage(true);
    setError(null);

    extractFloorplanFromImageUrl(imageUrl, {
      crop: activeCrop,
      style: imageStyle,
      threshold: imageThreshold,
      ignoreColoredFills,
      detectDoorGaps,
      detectMepCableTrays,
      targetWidthMeters,
      wallHeight,
      defaultWallThickness: wallThickness,
      phase: drawPhase,
      orthogonalize: imageOrtho,
    })
      .then((res) => {
        if (cancelled) return;
        setRemovedWallIds([]);
        setManualWalls([]);
        setImageBaseData({
          walls: res.walls,
          openings: res.openings,
          rooms: res.rooms,
          structures: [],
          cableTrays: res.cableTrays ?? [],
          overlayWalls: res.overlayWalls,
          widthMeters: res.widthMeters,
          heightMeters: res.heightMeters,
          underlayOffset: res.underlayOffset,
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
    activeCrop,
    imageStyle,
    imageThreshold,
    ignoreColoredFills,
    detectDoorGaps,
    detectMepCableTrays,
    targetWidthMeters,
    wallHeight,
    wallThickness,
    drawPhase,
    imageOrtho,
  ]);

  // Rebuild Gemini floorplan result when width/height/thickness/phase/crop changes
  useEffect(() => {
    if (sourceKind !== 'image' || !imageUrl || imageMethod !== 'gemini' || !geminiAnalysis) return;
    const built = buildFloorplanFromGeminiAnalysis(geminiAnalysis, croppedImageAspect, {
      targetWidthMeters,
      wallHeight,
      defaultWallThickness: wallThickness,
      phase: drawPhase,
    });

    let cancelled = false;
    extractImageRegionDataUrl(imageUrl, activeCrop, { maxDim: 1600, paddingRatio: 0, mimeType: 'image/png' })
      .then((dataUrl) => {
        if (cancelled) return;
        setRemovedWallIds([]);
        setManualWalls([]);
        setImageBaseData({
          walls: built.walls,
          openings: built.openings,
          rooms: built.rooms,
          structures: [],
          overlayWalls: built.overlayWalls,
          widthMeters: built.widthMeters,
          heightMeters: built.heightMeters,
          underlayOffset: built.underlayOffset,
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
        setImageBaseData({
          walls: built.walls,
          openings: built.openings,
          rooms: built.rooms,
          structures: [],
          overlayWalls: built.overlayWalls,
          widthMeters: built.widthMeters,
          heightMeters: built.heightMeters,
          underlayOffset: built.underlayOffset,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    sourceKind,
    imageUrl,
    imageMethod,
    geminiAnalysis,
    croppedImageAspect,
    activeCrop,
    targetWidthMeters,
    wallHeight,
    wallThickness,
    drawPhase,
  ]);

  // Reset manual edits when DXF extraction inputs change
  useEffect(() => {
    if (sourceKind === 'dxf') {
      clearManualEdits();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dxfDoc, dxfUnit, selectedDxfLayers, mergeDoubleWalls, extractOpeningsAndStructures, activeCrop]);

  const baseData: FloorplanBaseData | null = useMemo(() => {
    if (sourceKind === 'dxf' && dxfResult) {
      return {
        walls: dxfResult.walls,
        openings: dxfResult.openings,
        rooms: dxfResult.rooms,
        structures: dxfResult.structures,
        overlayWalls: [],
        widthMeters: 12,
        heightMeters: 10,
        underlayOffset: { x: 0, y: 0 },
        detectedUnit: dxfResult.detectedUnit,
      };
    }
    if (sourceKind === 'image' && imageBaseData) {
      return imageBaseData;
    }
    return null;
  }, [sourceKind, dxfResult, imageBaseData]);

  // Apply user's interactive wall deletions & manual wall additions + recompute rooms live!
  const activePreview = useMemo(() => {
    if (!baseData) return null;
    const removedSet = new Set(removedWallIds);
    const hasEdits = removedSet.size > 0 || manualWalls.length > 0;

    const walls = [
      ...baseData.walls.filter((w) => !removedSet.has(w.id)),
      ...manualWalls,
    ];
    const keptWallIds = new Set(walls.map((w) => w.id));
    const openings = baseData.openings.filter((o) => keptWallIds.has(o.wallId));
    const rooms = hasEdits ? detectClosedRooms(walls, baseData.rooms) : baseData.rooms;

    // Build normalized [0..1] overlay coordinates on the FULL image (accounting for cropRect!)
    const cX = activeCrop ? activeCrop.x : 0;
    const cY = activeCrop ? activeCrop.y : 0;
    const cW = activeCrop ? activeCrop.w : 1;
    const cH = activeCrop ? activeCrop.h : 1;

    const toFullImageOverlay = (w: WallElement): ImageFloorplanOverlayWall => {
      // World point p -> crop-local metric = p - underlayOffset -> crop-local [0..1] = (local / size + 0.5)
      const lx1 = (w.start.x - baseData.underlayOffset.x) / Math.max(0.1, baseData.widthMeters) + 0.5;
      const ly1 = (w.start.y - baseData.underlayOffset.y) / Math.max(0.1, baseData.heightMeters) + 0.5;
      const lx2 = (w.end.x - baseData.underlayOffset.x) / Math.max(0.1, baseData.widthMeters) + 0.5;
      const ly2 = (w.end.y - baseData.underlayOffset.y) / Math.max(0.1, baseData.heightMeters) + 0.5;
      return {
        wallId: w.id,
        x1: Math.max(0, Math.min(1, cX + lx1 * cW)),
        y1: Math.max(0, Math.min(1, cY + ly1 * cH)),
        x2: Math.max(0, Math.min(1, cX + lx2 * cW)),
        y2: Math.max(0, Math.min(1, cY + ly2 * cH)),
      };
    };

    const overlayWalls = sourceKind === 'image' ? walls.map(toFullImageOverlay) : [];

    return {
      ...baseData,
      walls,
      openings,
      rooms,
      overlayWalls,
    };
  }, [baseData, removedWallIds, manualWalls, activeCrop, sourceKind]);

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
      rigRef.current = null;
      container.innerHTML = '';
    };
  }, [floorplanImportModalOpen, sourceKind, previewTab]);

  // Update 3D preview meshes cleanly with full disposal
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig || previewTab !== '3d' || !activePreview) return;
    const { contentGroup, camera, controls } = rig;
    while (contentGroup.children.length > 0) {
      const child = contentGroup.children[0];
      contentGroup.remove(child);
      disposeObject3DDeep(child);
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

  // Compute SVG bounding box for crisp 2D preview (must run before conditional return to keep hooks order stable)
  const svg2DBounds = useMemo(() => {
    if (!activePreview || activePreview.walls.length === 0) {
      return { vx: -6, vy: -6, vw: 12, vh: 12, viewBox: '-6 -6 12 12', strokeW: 0.1 };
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
    const pad = Math.max(1.2, Math.max(maxX - minX, maxY - minY) * 0.15);
    const vx = minX - pad;
    const vy = minY - pad;
    const vw = Math.max(2, maxX - minX + pad * 2);
    const vh = Math.max(2, maxY - minY + pad * 2);
    return {
      vx,
      vy,
      vw,
      vh,
      viewBox: `${vx} ${vy} ${vw} ${vh}`,
      strokeW: Math.max(0.05, vw * 0.0085),
    };
  }, [activePreview]);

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
      const dataUrl = await extractImageRegionDataUrl(imageUrl, activeCrop, {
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

  const getNormalizedSourcePt = (e: React.PointerEvent<HTMLDivElement>): Point2D | null => {
    const el = sourceBoxRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const fullNormToWorld = (pt: Point2D): Point2D | null => {
    if (!baseData) return null;
    const cX = activeCrop ? activeCrop.x : 0;
    const cY = activeCrop ? activeCrop.y : 0;
    const cW = activeCrop ? activeCrop.w : 1;
    const cH = activeCrop ? activeCrop.h : 1;
    const lx = (pt.x - cX) / Math.max(0.05, cW);
    const ly = (pt.y - cY) / Math.max(0.05, cH);
    return {
      x: roundToMm((lx - 0.5) * baseData.widthMeters + baseData.underlayOffset.x),
      y: roundToMm((ly - 0.5) * baseData.heightMeters + baseData.underlayOffset.y),
    };
  };

  const snapWorldPtToWalls = (raw: Point2D, anchor: Point2D | null): Point2D => {
    const ortho = anchor ? applyOrthoSnap(anchor, raw, true) : raw;
    if (!activePreview) return ortho;
    let best = ortho;
    let bestDist = 0.25;
    for (const w of activePreview.walls) {
      for (const endPt of [w.start, w.end]) {
        const d = distance2D(ortho, endPt);
        if (d < bestDist) {
          bestDist = d;
          best = { ...endPt };
        }
      }
    }
    return best;
  };

  const commitManualWall = (start: Point2D, end: Point2D) => {
    if (distance2D(start, end) < 0.25) return;
    const nextWall: WallElement = {
      id: `w-manual-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      start: { x: roundToMm(start.x), y: roundToMm(start.y) },
      end: { x: roundToMm(end.x), y: roundToMm(end.y) },
      thickness: wallThickness,
      height: wallHeight,
      phase: drawPhase,
      materialId: 'mat-paint-white',
      captureSource: 'manual',
    };
    setManualWalls((prev) => [...prev, nextWall]);
  };

  const handleEraseWall = (wallId: string) => {
    if (manualWalls.some((w) => w.id === wallId)) {
      setManualWalls((prev) => prev.filter((w) => w.id !== wallId));
    } else {
      setRemovedWallIds((prev) => (prev.includes(wallId) ? prev : [...prev, wallId]));
    }
  };

  const handleSourcePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedSourcePt(e);
    if (!pt) return;

    if (editTool === 'crop') {
      e.currentTarget.setPointerCapture(e.pointerId);
      cropDragStartRef.current = pt;
      setCropDraft({ x: pt.x, y: pt.y, w: 0.02, h: 0.02 });
      return;
    }

    if (editTool === 'calibrate' && sourceKind === 'image') {
      if (calibPts.length >= 2) {
        setCalibPts([pt]);
      } else {
        setCalibPts((prev) => [...prev, pt]);
      }
      return;
    }

    if (editTool === 'add_wall' && sourceKind === 'image') {
      const worldPt = fullNormToWorld(pt);
      if (!worldPt) return;
      const snapped = snapWorldPtToWalls(worldPt, addWallStart);
      if (!addWallStart) {
        setAddWallStart(snapped);
        setAddWallCursor(snapped);
      } else {
        commitManualWall(addWallStart, snapped);
        setAddWallStart(null);
        setAddWallCursor(null);
      }
    }
  };

  const handleSourcePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getNormalizedSourcePt(e);
    if (!pt) return;

    if (editTool === 'crop' && cropDragStartRef.current) {
      const s = cropDragStartRef.current;
      setCropDraft({
        x: Math.min(s.x, pt.x),
        y: Math.min(s.y, pt.y),
        w: Math.max(0.05, Math.abs(pt.x - s.x)),
        h: Math.max(0.05, Math.abs(pt.y - s.y)),
      });
      return;
    }

    if (editTool === 'add_wall' && addWallStart && sourceKind === 'image') {
      const worldPt = fullNormToWorld(pt);
      if (worldPt) {
        setAddWallCursor(snapWorldPtToWalls(worldPt, addWallStart));
      }
    }
  };

  const handleSourcePointerUp = () => {
    if (editTool === 'crop' && cropDragStartRef.current) {
      cropDragStartRef.current = null;
      if (cropDraft && cropDraft.w >= 0.06 && cropDraft.h >= 0.06) {
        setCropRect(cropDraft);
        setEditTool('none');
      }
      setCropDraft(null);
    }
  };

  const svgClientToWorld2D = (e: React.PointerEvent<SVGSVGElement>): Point2D | null => {
    const svg = svg2DRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scaleX = svg2DBounds.vw / rect.width;
    const scaleY = svg2DBounds.vh / rect.height;
    const scale = Math.max(scaleX, scaleY);
    const renderedW = svg2DBounds.vw / scale;
    const renderedH = svg2DBounds.vh / scale;
    const padX = (rect.width - renderedW) / 2;
    const padY = (rect.height - renderedH) / 2;
    return {
      x: roundToMm(svg2DBounds.vx + (e.clientX - rect.left - padX) * scale),
      y: roundToMm(svg2DBounds.vy + (e.clientY - rect.top - padY) * scale),
    };
  };

  const handleSvg2DPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (editTool !== 'add_wall') return;
    const raw = svgClientToWorld2D(e);
    if (!raw) return;
    const snapped = snapWorldPtToWalls(raw, addWallStart);
    if (!addWallStart) {
      setAddWallStart(snapped);
      setAddWallCursor(snapped);
    } else {
      commitManualWall(addWallStart, snapped);
      setAddWallStart(null);
      setAddWallCursor(null);
    }
  };

  const handleSvg2DPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (editTool !== 'add_wall' || !addWallStart) return;
    const raw = svgClientToWorld2D(e);
    if (raw) {
      setAddWallCursor(snapWorldPtToWalls(raw, addWallStart));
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
    // Measure distance in full-image normalized width units, then convert to cropped width
    const dx = calibPts[1].x - calibPts[0].x;
    const dy = (calibPts[1].y - calibPts[0].y) / Math.max(0.1, imageAspect);
    const fullSpanInFullWidth = Math.hypot(dx, dy);
    if (fullSpanInFullWidth < 0.01) {
      setError('2 điểm hiệu chuẩn quá gần nhau. Hãy chọn 2 điểm xa hơn.');
      return;
    }
    const fullImageWidthM = realMeters / fullSpanInFullWidth;
    const cropFractionW = activeCrop ? activeCrop.w : 1;
    const nextWidthM = roundToMm(Math.max(1.5, Math.min(200, fullImageWidthM * cropFractionW)));
    setTargetWidthMeters(nextWidthM);
    setEditTool('none');
    setCalibPts([]);
    showToast(`Đã hiệu chuẩn chiều rộng vùng mặt bằng thành ${nextWidthM.toFixed(2)} m`);
  };

  const handleCommitFloorplan = () => {
    if (!activePreview || activePreview.walls.length === 0) {
      setError('Chưa nhận diện được đoạn tường nào. Hãy điều chỉnh độ nhạy tách tường, khoanh vùng hoặc chọn thêm Layer CAD.');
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
      cableTrays: baseData?.cableTrays ?? [],
      underlay: underlayToApply,
      label: floorLabel.trim() || undefined,
      targetMode,
    });
  };

  const totalAreaM2 = activePreview
    ? activePreview.rooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0)
    : 0;

  // Aspect-accurate SVG coordinate space for source overlay
  const srcViewW = sourceKind === 'dxf' && dxfSheetPreview
    ? Math.round(1000 * dxfSheetPreview.aspectRatio)
    : Math.round(1000 * imageAspect);
  const srcViewH = 1000;
  const displayCrop = cropDraft ?? cropRect;

  const hasWallEdits = removedWallIds.length > 0 || manualWalls.length > 0;

  // Helper to convert world point back to full-image SVG coords for live add-wall ghost on image
  const worldToSourceSvgPt = (p: Point2D): Point2D | null => {
    if (!baseData) return null;
    const cX = activeCrop ? activeCrop.x : 0;
    const cY = activeCrop ? activeCrop.y : 0;
    const cW = activeCrop ? activeCrop.w : 1;
    const cH = activeCrop ? activeCrop.h : 1;
    const lx = (p.x - baseData.underlayOffset.x) / Math.max(0.1, baseData.widthMeters) + 0.5;
    const ly = (p.y - baseData.underlayOffset.y) / Math.max(0.1, baseData.heightMeters) + 0.5;
    return {
      x: (cX + lx * cW) * srcViewW,
      y: (cY + ly * cH) * srcViewH,
    };
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 select-none kubo-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setFloorplanImportModalOpen(false);
      }}
    >
      <div className="w-full sm:max-w-5xl max-h-[94dvh] pb-safe sm:pb-0 rounded-t-3xl sm:rounded-2xl border-t sm:border border-surface-border bg-surface-panel shadow-kubo-float flex flex-col overflow-hidden kubo-slide-up sm:kubo-pop-in">
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-600/15 border border-brand-500/35 flex items-center justify-center shrink-0">
              <MapIcon className="w-5 h-5 text-brand-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Import Bản vẽ Mặt bằng (PDF nhiều trang / Ảnh / AutoCAD .DWG / .DXF) → 2D & 3D
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Khoanh vùng mặt bằng, tự động tách tường & cửa, xóa/thêm tường thừa trực tiếp trước khi dựng 3D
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
            accept=".pdf,.dxf,.dwg,.png,.jpg,.jpeg,.webp,.bmp"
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
                  {isParsingCad || isRenderingPdf ? (
                    <Loader2 className="w-7 h-7 text-brand-500 animate-spin" />
                  ) : (
                    <Upload className="w-7 h-7 text-brand-500" />
                  )}
                </div>
                <div>
                  <div className="text-sm font-bold text-ink-primary">
                    {isParsingCad ? (
                      'Đang giải mã bản vẽ AutoCAD (.DWG / .DXF)...'
                    ) : isRenderingPdf ? (
                      'Đang render trang bản vẽ kỹ thuật PDF độ phân giải cao...'
                    ) : (
                      <>
                        Kéo thả bản vẽ PDF / Ảnh / CAD, chọn từ máy hoặc bấm{' '}
                        <kbd className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-xs text-emerald-400">
                          Ctrl + V
                        </kbd>{' '}
                        để dán ảnh
                      </>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted mt-1 leading-relaxed max-w-xl mx-auto">
                    Hỗ trợ trực tiếp <strong>Bản vẽ PDF nhiều trang (.PDF)</strong> (VD: hồ sơ BV-01..BV-07, chuyển trang ngay trong cửa sổ),{' '}
                    <strong>Ảnh (.PNG, .JPG, .WEBP)</strong> — tự tách tường + máng cáp ELV/Điện âm sàn, và{' '}
                    <strong>AutoCAD (.DWG / .DXF)</strong>.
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
                  <span className="px-2.5 py-0.5 rounded-md bg-rose-600/20 border border-rose-500/40 text-[10px] font-mono font-bold text-rose-400">
                    .PDF (Bản vẽ kỹ thuật nhiều trang)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md bg-emerald-600/20 border border-emerald-500/40 text-[10px] font-mono font-bold text-emerald-400">
                    .PNG / .JPG / .WEBP (Ảnh mặt bằng)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md bg-brand-600/20 border border-brand-500/40 text-[10px] font-mono font-bold text-brand-400">
                    .DWG / .DXF (Bản vẽ CAD AutoCAD)
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* LEFT: Interactive Preview, ROI Crop & Wall Cleanup Editor */}
              <div className="lg:col-span-7 flex flex-col gap-2">
                {/* Preview View Switcher + Quick Interactive Tools */}
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center bg-surface-elevated p-0.5 rounded-xl border border-surface-border">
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
                      <span>{sourceKind === 'dxf' ? 'Bản vẽ CAD gốc' : 'Ảnh & Nét tường'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTab('2d');
                        if (editTool === 'crop' || editTool === 'calibrate') setEditTool('none');
                      }}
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
                      onClick={() => {
                        setPreviewTab('3d');
                        setEditTool('none');
                      }}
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

                {/* Multi-page PDF Page Selector Bar */}
                {pdfPageCount > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-[11px]">
                    <div className="flex items-center gap-1.5 text-rose-300 font-semibold min-w-0">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Hồ sơ PDF: Trang {pdfPageNumber} / {pdfPageCount}</span>
                      {isRenderingPdf && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        disabled={pdfPageNumber <= 1 || isRenderingPdf}
                        onClick={() => void handleSwitchPdfPage(pdfPageNumber - 1)}
                        className="h-6 px-1.5 rounded-md border border-surface-border bg-surface-panel hover:border-rose-400 disabled:opacity-40 text-ink-primary flex items-center cursor-pointer"
                        title="Trang trước"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      {pdfPageCount <= 12 &&
                        Array.from({ length: pdfPageCount }, (_, idx) => idx + 1).map((pg) => (
                          <button
                            key={pg}
                            type="button"
                            disabled={isRenderingPdf}
                            onClick={() => void handleSwitchPdfPage(pg)}
                            className={`h-6 min-w-6 px-1.5 rounded-md font-mono text-[10px] font-bold border cursor-pointer transition-colors ${
                              pg === pdfPageNumber
                                ? 'bg-rose-600 text-white border-rose-500'
                                : 'bg-surface-panel text-ink-secondary border-surface-border hover:border-rose-400'
                            }`}
                          >
                            {pg}
                          </button>
                        ))}
                      <button
                        type="button"
                        disabled={pdfPageNumber >= pdfPageCount || isRenderingPdf}
                        onClick={() => void handleSwitchPdfPage(pdfPageNumber + 1)}
                        className="h-6 px-1.5 rounded-md border border-surface-border bg-surface-panel hover:border-rose-400 disabled:opacity-40 text-ink-primary flex items-center cursor-pointer"
                        title="Trang tiếp"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Interactive Edit Toolbar (Crop / Erase Wall / Add Wall / Reset) */}
                {previewTab !== '3d' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTab('source');
                        setAddWallStart(null);
                        setEditTool((t) => (t === 'crop' ? 'none' : 'crop'));
                      }}
                      className={`h-7 px-2.5 rounded-lg border font-semibold flex items-center gap-1 cursor-pointer ${
                        editTool === 'crop'
                          ? 'bg-violet-600 text-white border-violet-500'
                          : activeCrop
                            ? 'bg-violet-500/15 text-violet-300 border-violet-500/40'
                            : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary border-surface-border'
                      }`}
                      title="Kéo khoanh vùng chứa mặt bằng để loại bỏ khung tên, bảng chú thích hoặc tầng khác"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>{activeCrop ? 'Đã khoanh vùng ✓' : 'Khoanh vùng (Crop)'}</span>
                    </button>

                    {activeCrop && (
                      <button
                        type="button"
                        onClick={() => {
                          setCropRect(null);
                          setCropDraft(null);
                        }}
                        className="h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:text-ink-primary text-ink-muted text-[10px] font-semibold cursor-pointer"
                      >
                        Bỏ khoanh
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (sourceKind === 'dxf' && previewTab === 'source') setPreviewTab('2d');
                        setAddWallStart(null);
                        setEditTool((t) => (t === 'erase' ? 'none' : 'erase'));
                      }}
                      className={`h-7 px-2.5 rounded-lg border font-semibold flex items-center gap-1 cursor-pointer ${
                        editTool === 'erase'
                          ? 'bg-rose-600 text-white border-rose-500'
                          : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary border-surface-border'
                      }`}
                      title="Chạm trực tiếp vào đoạn tường thừa/nhiễu để xóa trước khi dựng"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>Xóa tường thừa</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (sourceKind === 'dxf' && previewTab === 'source') setPreviewTab('2d');
                        setAddWallStart(null);
                        setEditTool((t) => (t === 'add_wall' ? 'none' : 'add_wall'));
                      }}
                      className={`h-7 px-2.5 rounded-lg border font-semibold flex items-center gap-1 cursor-pointer ${
                        editTool === 'add_wall'
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-surface-elevated text-ink-secondary hover:text-ink-primary border-surface-border'
                      }`}
                      title="Chạm 2 điểm để vẽ bổ sung đoạn tường bị thiếu"
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      <span>Vẽ thêm tường</span>
                    </button>

                    {hasWallEdits && (
                      <button
                        type="button"
                        onClick={clearManualEdits}
                        className="h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated hover:border-amber-500 text-amber-400 font-semibold flex items-center gap-1 cursor-pointer ml-auto"
                        title="Khôi phục lại tất cả tường nhận diện ban đầu"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Khôi phục ({removedWallIds.length + manualWalls.length})</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Contextual Hint Banner for Active Tool */}
                {editTool === 'crop' && (
                  <div className="px-2.5 py-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 text-[11px] text-violet-300">
                    Kéo chuột tạo khung hình chữ nhật bao quanh đúng khu vực mặt bằng (loại bỏ khung tên, chữ chú thích, hoặc các tầng khác).
                  </div>
                )}
                {editTool === 'erase' && (
                  <div className="px-2.5 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-[11px] text-rose-300">
                    Chạm trực tiếp vào bất kỳ đoạn tường nào bị nhận diện thừa/nhiễu để xóa. Số phòng & diện tích tự động cập nhật lại.
                  </div>
                )}
                {editTool === 'add_wall' && (
                  <div className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-[11px] text-emerald-300">
                    {addWallStart
                      ? 'Chạm điểm cuối để hoàn tất đoạn tường (tự động khóa góc 90° & bắt điểm góc tường).'
                      : 'Chạm điểm đầu trên bản vẽ để bắt đầu vẽ thêm đoạn tường bị thiếu.'}
                  </div>
                )}

                {/* Preview Canvas Container */}
                <div className="relative h-76 sm:h-92 rounded-xl border border-surface-border bg-slate-950 overflow-hidden flex items-center justify-center">
                  {/* SOURCE TAB: Image or Full DXF Sheet with Crop + Overlay */}
                  {previewTab === 'source' && (
                    <div
                      ref={sourceBoxRef}
                      onPointerDown={handleSourcePointerDown}
                      onPointerMove={handleSourcePointerMove}
                      onPointerUp={handleSourcePointerUp}
                      onPointerCancel={handleSourcePointerUp}
                      className={`relative inline-block max-h-full max-w-full select-none touch-none ${
                        editTool === 'crop' || editTool === 'calibrate' || editTool === 'add_wall'
                          ? 'cursor-crosshair'
                          : ''
                      }`}
                    >
                      {sourceKind === 'image' && imageUrl ? (
                        <img
                          src={imageUrl}
                          alt={fileName}
                          draggable={false}
                          className="max-h-76 sm:max-h-92 w-auto block pointer-events-none"
                        />
                      ) : (
                        <div
                          style={{ aspectRatio: `${dxfSheetPreview?.aspectRatio ?? 1.4}` }}
                          className="h-72 sm:h-88 max-w-full bg-slate-950"
                        />
                      )}

                      <svg
                        viewBox={`0 0 ${srcViewW} ${srcViewH}`}
                        preserveAspectRatio="xMidYMid meet"
                        className="absolute inset-0 w-full h-full"
                      >
                        {/* Raw DXF Sheet Lines */}
                        {sourceKind === 'dxf' &&
                          dxfSheetPreview?.segments.map((seg, i) => (
                            <line
                              key={i}
                              x1={seg.x1 * srcViewW}
                              y1={seg.y1 * srcViewH}
                              x2={seg.x2 * srcViewW}
                              y2={seg.y2 * srcViewH}
                              stroke="#64748B"
                              strokeWidth="2.4"
                              pointerEvents="none"
                            />
                          ))}

                        {/* Detected Walls Overlay on Image (Interactive for Erase!) */}
                        {sourceKind === 'image' &&
                          activePreview?.overlayWalls.map((w) => {
                            const isHover = editTool === 'erase' && hoveredWallId === w.wallId;
                            return (
                              <g key={w.wallId}>
                                <line
                                  x1={w.x1 * srcViewW}
                                  y1={w.y1 * srcViewH}
                                  x2={w.x2 * srcViewW}
                                  y2={w.y2 * srcViewH}
                                  stroke={isHover ? '#F43F5E' : '#10B981'}
                                  strokeWidth={isHover ? 12 : 7}
                                  strokeLinecap="round"
                                  strokeOpacity="0.9"
                                  pointerEvents="none"
                                />
                                {editTool === 'erase' && (
                                  <line
                                    x1={w.x1 * srcViewW}
                                    y1={w.y1 * srcViewH}
                                    x2={w.x2 * srcViewW}
                                    y2={w.y2 * srcViewH}
                                    stroke="transparent"
                                    strokeWidth="28"
                                    className="cursor-pointer"
                                    onPointerEnter={() => setHoveredWallId(w.wallId)}
                                    onPointerLeave={() => setHoveredWallId(null)}
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      handleEraseWall(w.wallId);
                                    }}
                                  />
                                )}
                              </g>
                            );
                          })}

                        {/* Live Manual Add-Wall Preview on Image */}
                        {sourceKind === 'image' &&
                          editTool === 'add_wall' &&
                          addWallStart &&
                          addWallCursor &&
                          (() => {
                            const p1 = worldToSourceSvgPt(addWallStart);
                            const p2 = worldToSourceSvgPt(addWallCursor);
                            if (!p1 || !p2) return null;
                            return (
                              <g pointerEvents="none">
                                <line
                                  x1={p1.x}
                                  y1={p1.y}
                                  x2={p2.x}
                                  y2={p2.y}
                                  stroke="#38BDF8"
                                  strokeWidth="8"
                                  strokeDasharray="16 10"
                                />
                                <circle cx={p1.x} cy={p1.y} r="10" fill="#38BDF8" />
                                <circle cx={p2.x} cy={p2.y} r="10" fill="#38BDF8" />
                              </g>
                            );
                          })()}

                        {/* Active Crop Region Box */}
                        {displayCrop && !isFullCrop(displayCrop) && (
                          <g pointerEvents="none">
                            <rect
                              x={displayCrop.x * srcViewW}
                              y={displayCrop.y * srcViewH}
                              width={displayCrop.w * srcViewW}
                              height={displayCrop.h * srcViewH}
                              fill="#8B5CF6"
                              fillOpacity="0.14"
                              stroke="#A78BFA"
                              strokeWidth="5"
                              strokeDasharray="18 10"
                            />
                          </g>
                        )}

                        {/* 2-Point Calibration Markers (True Circles!) */}
                        {calibPts.length >= 1 && (
                          <circle
                            cx={calibPts[0].x * srcViewW}
                            cy={calibPts[0].y * srcViewH}
                            r="13"
                            fill="#F59E0B"
                            stroke="#FFFFFF"
                            strokeWidth="4"
                            pointerEvents="none"
                          />
                        )}
                        {calibPts.length >= 2 && (
                          <g pointerEvents="none">
                            <line
                              x1={calibPts[0].x * srcViewW}
                              y1={calibPts[0].y * srcViewH}
                              x2={calibPts[1].x * srcViewW}
                              y2={calibPts[1].y * srcViewH}
                              stroke="#F59E0B"
                              strokeWidth="6"
                              strokeDasharray="18 12"
                            />
                            <circle
                              cx={calibPts[1].x * srcViewW}
                              cy={calibPts[1].y * srcViewH}
                              r="13"
                              fill="#F59E0B"
                              stroke="#FFFFFF"
                              strokeWidth="4"
                            />
                          </g>
                        )}
                      </svg>
                    </div>
                  )}

                  {/* 2D PREVIEW TAB (Interactive for Erase Wall & Add Wall!) */}
                  {previewTab === '2d' && (
                    <svg
                      ref={svg2DRef}
                      viewBox={svg2DBounds.viewBox}
                      onPointerDown={handleSvg2DPointerDown}
                      onPointerMove={handleSvg2DPointerMove}
                      className={`w-full h-full p-3 ${editTool === 'add_wall' ? 'cursor-crosshair' : ''}`}
                    >
                      {activePreview?.rooms.map((room) => {
                        const pts = room.polygon.map((p) => `${p.x},${p.y}`).join(' ');
                        const c = polygonCentroid(room.polygon);
                        const area = polygonArea(room.polygon);
                        return (
                          <g key={room.id} pointerEvents="none">
                            <polygon
                              points={pts}
                              fill="#10B981"
                              fillOpacity="0.16"
                              stroke="#10B981"
                              strokeWidth={svg2DBounds.strokeW * 0.4}
                            />
                            <text
                              x={c.x}
                              y={c.y}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#E2E8F0"
                              fontSize={svg2DBounds.strokeW * 3.8}
                              fontWeight="600"
                            >
                              {room.name} ({area.toFixed(1)}m²)
                            </text>
                          </g>
                        );
                      })}

                      {activePreview?.structures.map((st) => (
                        <rect
                          key={st.id}
                          x={st.position.x - st.width / 2}
                          y={st.position.y - st.depth / 2}
                          width={st.width}
                          height={st.depth}
                          rx={st.shape === 'round' ? st.width / 2 : 0}
                          fill="#94A3B8"
                          fillOpacity="0.85"
                          pointerEvents="none"
                        />
                      ))}

                      {activePreview?.walls.map((w) => {
                        const isHover = editTool === 'erase' && hoveredWallId === w.id;
                        return (
                          <g key={w.id}>
                            <line
                              x1={w.start.x}
                              y1={w.start.y}
                              x2={w.end.x}
                              y2={w.end.y}
                              stroke={isHover ? '#F43F5E' : '#F8FAFC'}
                              strokeWidth={Math.max(svg2DBounds.strokeW, w.thickness) * (isHover ? 1.45 : 1)}
                              strokeLinecap="square"
                              pointerEvents="none"
                            />
                            {editTool === 'erase' && (
                              <line
                                x1={w.start.x}
                                y1={w.start.y}
                                x2={w.end.x}
                                y2={w.end.y}
                                stroke="transparent"
                                strokeWidth={Math.max(svg2DBounds.strokeW * 4.5, 0.45)}
                                className="cursor-pointer"
                                onPointerEnter={() => setHoveredWallId(w.id)}
                                onPointerLeave={() => setHoveredWallId(null)}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  handleEraseWall(w.id);
                                }}
                              />
                            )}
                          </g>
                        );
                      })}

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
                            strokeWidth={Math.max(svg2DBounds.strokeW * 1.25, wall.thickness * 1.15)}
                            pointerEvents="none"
                          />
                        );
                      })}

                      {/* Live Manual Add-Wall Preview on 2D */}
                      {editTool === 'add_wall' && addWallStart && addWallCursor && (
                        <g pointerEvents="none">
                          <line
                            x1={addWallStart.x}
                            y1={addWallStart.y}
                            x2={addWallCursor.x}
                            y2={addWallCursor.y}
                            stroke="#38BDF8"
                            strokeWidth={Math.max(svg2DBounds.strokeW, wallThickness)}
                            strokeDasharray={`${svg2DBounds.strokeW * 2} ${svg2DBounds.strokeW * 1.5}`}
                          />
                          <circle cx={addWallStart.x} cy={addWallStart.y} r={svg2DBounds.strokeW * 1.5} fill="#38BDF8" />
                          <circle cx={addWallCursor.x} cy={addWallCursor.y} r={svg2DBounds.strokeW * 1.5} fill="#38BDF8" />
                        </g>
                      )}
                    </svg>
                  )}

                  {previewTab === '3d' && <div ref={preview3DRef} className="w-full h-full" />}

                  {(isProcessingImage || isAnalyzingGemini) && (
                    <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-white">
                      <Loader2 className="w-5 h-5 animate-spin text-brand-400" />
                      <span>
                        {isAnalyzingGemini
                          ? 'Gemini AI đang đọc tường, cửa & tên phòng...'
                          : 'Đang lọc nền, tách tường & khép kín phòng...'}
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
                        {sourceKind === 'dxf'
                          ? `DXF • ${activePreview.detectedUnit ?? 'm'}`
                          : `Ảnh • ${targetWidthMeters.toFixed(1)}m`}
                      </span>
                    </div>
                  )}
                </div>

                {/* 2-Point Scale Calibration Popover Bar for Image */}
                {sourceKind === 'image' && editTool === 'calibrate' && (
                  <div className="p-2.5 rounded-xl border border-amber-500/45 bg-amber-500/10 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-amber-300">
                        {calibPts.length === 0 && 'Bước 1: Chạm điểm đầu của 1 cạnh tường đã biết kích thước trên ảnh'}
                        {calibPts.length === 1 && 'Bước 2: Chạm điểm cuối của cạnh tường đó'}
                        {calibPts.length >= 2 && 'Bước 3: Nhập chiều dài thực tế của đoạn vừa đo:'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditTool('none');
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

                        <div className="space-y-1.5">
                          <label className="flex items-center gap-2 text-[11px] text-ink-primary cursor-pointer">
                            <input
                              type="checkbox"
                              checked={ignoreColoredFills}
                              onChange={(e) => setIgnoreColoredFills(e.target.checked)}
                              className="w-3.5 h-3.5 accent-brand-600 rounded"
                            />
                            <span>Lọc bỏ nền màu sàn & nội thất (ảnh brochure)</span>
                          </label>
                          <label className="flex items-center gap-2 text-[11px] text-ink-primary cursor-pointer">
                            <input
                              type="checkbox"
                              checked={detectDoorGaps}
                              onChange={(e) => setDetectDoorGaps(e.target.checked)}
                              className="w-3.5 h-3.5 accent-brand-600 rounded"
                            />
                            <span>Tự nối khoảng hở cửa & tạo ô cửa khép kín phòng</span>
                          </label>
                          <label className="flex items-center gap-2 text-[11px] text-ink-primary cursor-pointer">
                            <input
                              type="checkbox"
                              checked={imageOrtho}
                              onChange={(e) => setImageOrtho(e.target.checked)}
                              className="w-3.5 h-3.5 accent-brand-600 rounded"
                            />
                            <span>Nắn thẳng tường vuông góc 90° & đồng trục</span>
                          </label>
                          <label className="flex items-center gap-2 text-[11px] text-emerald-400 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={detectMepCableTrays}
                              onChange={(e) => setDetectMepCableTrays(e.target.checked)}
                              className="w-3.5 h-3.5 accent-emerald-600 rounded"
                            />
                            <span>Tự nhận diện Máng lưới ELV (xanh) & Máng điện (đỏ)</span>
                          </label>
                        </div>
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
                            {activeCrop ? 'Rộng vùng khoanh (m)' : 'Rộng tổng ảnh (m)'}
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
                            setEditTool((t) => (t === 'calibrate' ? 'none' : 'calibrate'));
                          }}
                          className={`h-8 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer border ${
                            editTool === 'calibrate'
                              ? 'bg-amber-500 text-white border-amber-400'
                              : 'bg-surface-panel border-surface-border hover:border-amber-500 text-amber-400'
                          }`}
                        >
                          <Ruler className="w-3.5 h-3.5" />
                          <span>{editTool === 'calibrate' ? 'Đang đo...' : 'Đo 2 điểm tỷ lệ'}</span>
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
                      <span>Nối ô cửa (ARC/Door), trích cột & tên phòng (TEXT)</span>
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
              Mẹo: Dùng <strong>Khoanh vùng</strong> để loại bỏ khung tên/chú thích, sau đó dùng <strong>Xóa / Vẽ thêm tường</strong> để hoàn thiện 100% trước khi dựng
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
