import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Box,
  Building2,
  ClipboardPaste,
  Eye,
  EyeOff,
  FileCode2,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  RotateCcw,
  Ruler,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  compressImageFile,
  getCachedMediaDataUrl,
  loadMediaDataUrl,
  subscribeMediaUpdated,
} from '../core/models/mediaStorage';
import { roundToMm } from '../core/geometry/geometryEngine';
import {
  buildSiteEntitiesFromGeminiAnalysis,
  extractSitePlanFromCadDoc,
  renderCadDocToDataUrl,
  selectDefaultSiteBuildingLayers,
  vectorizeSitePlanFromDataUrl,
  type SiteVectorizeResult,
} from '../core/site/sitePlanVectorizer';
import {
  analyzeSitePlanWithGemini,
  loadAiKeys,
  saveAiKeys,
} from '../core/ai/ai3dClient';
import type { ParsedDxfDocument } from '../core/models/dxfImporter';
import { parseCadFileToDxfDoc } from '../core/models/dwgImporter';

export const SiteUnderlayModal: React.FC = () => {
  const {
    project,
    siteUnderlayModalOpen,
    setSiteUnderlayModalOpen,
    siteUnderlayCalibrating,
    setSiteUnderlayCalibrating,
    setSiteUnderlay,
    updateSiteUnderlay,
    removeSiteUnderlay,
    clearSiteDxfBackground,
    applyReconstructedSitePlan,
    viewMode,
    setViewMode,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      siteUnderlayModalOpen: s.siteUnderlayModalOpen,
      setSiteUnderlayModalOpen: s.setSiteUnderlayModalOpen,
      siteUnderlayCalibrating: s.siteUnderlayCalibrating,
      setSiteUnderlayCalibrating: s.setSiteUnderlayCalibrating,
      setSiteUnderlay: s.setSiteUnderlay,
      updateSiteUnderlay: s.updateSiteUnderlay,
      removeSiteUnderlay: s.removeSiteUnderlay,
      clearSiteDxfBackground: s.clearSiteDxfBackground,
      applyReconstructedSitePlan: s.applyReconstructedSitePlan,
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      showToast: s.showToast,
    }))
  );

  const imgInputRef = useRef<HTMLInputElement>(null);
  const dxfInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'image' | 'dxf'>('image');
  const [isLoading, setIsLoading] = useState(false);

  // Unified Auto-trace / Reconstruction options (shared identically by Image AND AutoCAD .DWG/.DXF!)
  const [extractBuildings, setExtractBuildings] = useState(true);
  const [extractBlueCables, setExtractBlueCables] = useState(true);
  const [extractRedDevices, setExtractRedDevices] = useState(true);
  const [extractVectorSketch, setExtractVectorSketch] = useState(true);
  const [excludeRightLegend, setExcludeRightLegend] = useState(true);
  const [manualRightLimitPct, setManualRightLimitPct] = useState<number | null>(null);
  const [lineSensitivity, setLineSensitivity] = useState(6);
  const [afterTraceUnderlay, setAfterTraceUnderlay] = useState<'keep_dim' | 'hide'>('keep_dim');
  const [applyMode, setApplyMode] = useState<'replace' | 'merge'>('replace');
  const [excludedZoneCodes, setExcludedZoneCodes] = useState<string[]>([]);
  const [imageTracePreview, setImageTracePreview] = useState<SiteVectorizeResult | null>(null);
  const [isTracing, setIsTracing] = useState(false);

  // Optional Gemini AI Vision boost for reading building codes (K1, K2...) & legend
  const [showAiKeyBox, setShowAiKeyBox] = useState(false);
  const [geminiKey, setGeminiKey] = useState(() => loadAiKeys().geminiKey);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Native CAD (.DWG / .DXF) staging state (lives alongside underlay for full Image-parity + CAD controls)
  const [dxfDoc, setDxfDoc] = useState<ParsedDxfDocument | null>(null);
  const [dxfUnit, setDxfUnit] = useState<'auto' | 'm' | 'cm' | 'mm'>('auto');
  const [dxfDetectedUnit, setDxfDetectedUnit] = useState<'m' | 'cm' | 'mm'>('m');
  const [selectedLayers, setSelectedLayers] = useState<string[]>([]);
  const [dxfWarehouseHeight, setDxfWarehouseHeight] = useState(7.0);
  const [dxfMinAreaM2, setDxfMinAreaM2] = useState(15);
  const [isDragging, setIsDragging] = useState(false);

  const handleImagePickRef = useRef<(file: File) => Promise<void>>(async () => {});

  const site = project.site;
  const underlay = site?.underlay ?? null;
  const dxfLineCount = site?.dxfLines?.length ?? 0;
  const isCadActive = Boolean(dxfDoc && underlay);
  const existingSiteCount =
    (site?.zones.length ?? 0) + (site?.routes.length ?? 0) + (site?.devices.length ?? 0);

  useEffect(() => {
    if (!siteUnderlayModalOpen) return;
    setApplyMode(existingSiteCount > 0 ? 'merge' : 'replace');
  }, [siteUnderlayModalOpen, existingSiteCount]);

  // Resolve underlay Data URL (inline or hydrated from mediaStorage memory/IndexedDB, live-updating on CAD layer changes)
  const [resolvedImgUrl, setResolvedImgUrl] = useState<string | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);
  useEffect(() => subscribeMediaUpdated(() => setMediaVersion((v) => v + 1)), []);

  useEffect(() => {
    if (!siteUnderlayModalOpen || !underlay) {
      setResolvedImgUrl(null);
      return;
    }
    const direct = underlay.dataUrl ?? getCachedMediaDataUrl(underlay.id);
    if (direct) {
      setResolvedImgUrl(direct);
      return;
    }
    let cancelled = false;
    void loadMediaDataUrl(underlay.id).then((loaded) => {
      if (!cancelled) setResolvedImgUrl(loaded ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [siteUnderlayModalOpen, underlay, mediaVersion]);

  // Raster image reconstruction preview (runs when active underlay is a raster image, not a live CAD doc)
  useEffect(() => {
    if (!siteUnderlayModalOpen || !underlay || !resolvedImgUrl || dxfDoc) {
      setImageTracePreview(null);
      return;
    }
    let cancelled = false;
    setIsTracing(true);
    const timer = setTimeout(() => {
      const customCrop =
        manualRightLimitPct !== null
          ? { x: 0, y: 0.06, w: manualRightLimitPct / 100, h: 0.92 }
          : undefined;
      void vectorizeSitePlanFromDataUrl(resolvedImgUrl, {
        widthMeters: underlay.widthMeters,
        heightMeters: underlay.heightMeters,
        offsetX: underlay.offsetX,
        offsetY: underlay.offsetY,
        rotation: underlay.rotation,
        mapCropRect: customCrop,
        lineSensitivity,
        extractBuildings,
        extractBlueCables,
        extractRedDevices,
        extractVectorSketch,
        excludeRightLegend,
      })
        .then((res) => {
          if (!cancelled) setImageTracePreview(res);
        })
        .catch(() => {
          if (!cancelled) setImageTracePreview(null);
        })
        .finally(() => {
          if (!cancelled) setIsTracing(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    siteUnderlayModalOpen,
    dxfDoc,
    underlay?.id,
    underlay?.widthMeters,
    underlay?.heightMeters,
    underlay?.offsetX,
    underlay?.offsetY,
    underlay?.rotation,
    resolvedImgUrl,
    extractBuildings,
    extractBlueCables,
    extractRedDevices,
    extractVectorSketch,
    excludeRightLegend,
    manualRightLimitPct,
    lineSensitivity,
  ]);

  // Native CAD (.DWG / .DXF) vector + color reconstruction preview (aligned with calibrated underlay!)
  const cadTracePreview = useMemo<SiteVectorizeResult | null>(() => {
    if (!dxfDoc || !underlay) return null;
    const layerSet = selectedLayers.length > 0 ? new Set(selectedLayers) : undefined;
    return extractSitePlanFromCadDoc(dxfDoc, {
      unitOverride: dxfUnit,
      selectedLayers: layerSet,
      extractBuildings,
      extractBlueCables,
      extractRedDevices,
      extractVectorSketch,
      excludeRightLegend,
      rightLimitRatio: manualRightLimitPct !== null ? manualRightLimitPct / 100 : undefined,
      minBuildingAreaM2: dxfMinAreaM2,
      defaultWarehouseHeight: dxfWarehouseHeight,
      underlayTransform: {
        widthMeters: underlay.widthMeters,
        heightMeters: underlay.heightMeters,
        offsetX: underlay.offsetX,
        offsetY: underlay.offsetY,
        rotation: underlay.rotation,
      },
    });
  }, [
    dxfDoc,
    dxfUnit,
    selectedLayers,
    extractBuildings,
    extractBlueCables,
    extractRedDevices,
    extractVectorSketch,
    excludeRightLegend,
    manualRightLimitPct,
    dxfMinAreaM2,
    dxfWarehouseHeight,
    underlay?.widthMeters,
    underlay?.heightMeters,
    underlay?.offsetX,
    underlay?.offsetY,
    underlay?.rotation,
  ]);

  // Unified active preview result (CAD vector engine if CAD loaded, else Image vectorizer!)
  const tracePreview = isCadActive ? cadTracePreview : imageTracePreview;

  const activeZones = useMemo(() => {
    if (!tracePreview) return [];
    const excluded = new Set(excludedZoneCodes);
    return tracePreview.zones.filter((z) => !excluded.has(z.code));
  }, [tracePreview, excludedZoneCodes]);

  // Support Ctrl+V / Cmd+V screenshot or copied image paste while modal is open
  useEffect(() => {
    if (!siteUnderlayModalOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      let imageFile: File | null = null;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const blob = item.getAsFile();
            if (blob) {
              const ext = item.type.includes('jpeg') ? 'jpg' : item.type.includes('webp') ? 'webp' : 'png';
              const rawName =
                blob.name && blob.name !== 'image.png'
                  ? blob.name
                  : `tong-mat-bang-dan-${Date.now().toString().slice(-4)}.${ext}`;
              imageFile = new File([blob], rawName, { type: blob.type || `image/${ext}` });
              break;
            }
          }
        }
      }
      if (!imageFile && e.clipboardData?.files?.length) {
        const first = e.clipboardData.files[0];
        if (first?.type.startsWith('image/')) imageFile = first;
      }
      if (imageFile) {
        e.preventDefault();
        setTab('image');
        void handleImagePickRef.current(imageFile);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [siteUnderlayModalOpen]);

  if (!siteUnderlayModalOpen) return null;

  const syncCadUnderlayImage = (
    doc: ParsedDxfDocument,
    fileName: string,
    unit: 'auto' | 'm' | 'cm' | 'mm',
    layers: string[],
    preserveExistingTransform = false
  ) => {
    const layerSet = layers.length > 0 ? new Set(layers) : undefined;
    const rendered = renderCadDocToDataUrl(doc, {
      unitOverride: unit,
      selectedLayers: layerSet,
      maxEdge: 2200,
    });
    setDxfDetectedUnit(rendered.detectedUnit);
    if (!rendered.dataUrl) return;

    if (preserveExistingTransform && underlay) {
      updateSiteUnderlay({
        dataUrl: rendered.dataUrl,
        aspectRatio: rendered.aspectRatio,
      });
    } else {
      setSiteUnderlay({
        id: `site-underlay-cad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        widthMeters: Math.max(5, Math.min(3000, rendered.widthMeters)),
        heightMeters: Math.max(5, Math.min(3000, rendered.heightMeters)),
        aspectRatio: rendered.aspectRatio,
        offsetX: underlay?.offsetX ?? 0,
        offsetY: underlay?.offsetY ?? 0,
        rotation: underlay?.rotation ?? 0,
        opacity: underlay?.opacity ?? 0.65,
        visible: true,
        locked: true,
        showIn3D: true,
        dataUrl: rendered.dataUrl,
      });
    }
  };

  const handleImagePick = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      showToast('Vui lòng chọn tệp ảnh (.PNG, .JPG, .WEBP)');
      return;
    }
    setIsLoading(true);
    setAiError(null);
    setManualRightLimitPct(null);
    setExcludedZoneCodes([]);
    setDxfDoc(null);
    setTab('image');
    try {
      const res = await compressImageFile(file, { maxEdge: 2600, quality: 0.88, preferPng: true });
      const defaultWidth = 250;
      const defaultHeight = roundToMm(defaultWidth / Math.max(0.1, res.aspectRatio));
      setSiteUnderlay({
        id: `site-underlay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        widthMeters: defaultWidth,
        heightMeters: defaultHeight,
        aspectRatio: res.aspectRatio,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        opacity: 0.65,
        visible: true,
        locked: true,
        showIn3D: true,
        dataUrl: res.dataUrl,
      });
    } catch {
      showToast('Không thể đọc ảnh tổng mặt bằng.');
    } finally {
      setIsLoading(false);
    }
  };
  handleImagePickRef.current = handleImagePick;

  const handleDxfPick = async (file: File) => {
    setIsLoading(true);
    setAiError(null);
    setManualRightLimitPct(null);
    setExcludedZoneCodes([]);
    try {
      const doc = await parseCadFileToDxfDoc(file);
      if (doc.segments.length === 0 && doc.polygons.length === 0) {
        showToast('Bản vẽ CAD không chứa nét hình học 2D nào (LINE / LWPOLYLINE / ARC).');
        return;
      }
      setDxfDoc(doc);
      setTab('dxf');
      setSelectedLayers(doc.layers);
      setDxfUnit('auto');
      syncCadUnderlayImage(doc, file.name, 'auto', doc.layers, false);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Không thể đọc tệp AutoCAD .DWG / .DXF này.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCadUnitChange = (newUnit: 'auto' | 'm' | 'cm' | 'mm') => {
    setDxfUnit(newUnit);
    setExcludedZoneCodes([]);
    if (dxfDoc && underlay) {
      syncCadUnderlayImage(dxfDoc, underlay.name, newUnit, selectedLayers, false);
    }
  };

  const handleCadLayersChange = (nextLayers: string[]) => {
    setSelectedLayers(nextLayers);
    setExcludedZoneCodes([]);
    if (dxfDoc && underlay && nextLayers.length > 0) {
      syncCadUnderlayImage(dxfDoc, underlay.name, dxfUnit, nextLayers, true);
    }
  };

  const handleRemoveUnderlay = () => {
    setDxfDoc(null);
    setExcludedZoneCodes([]);
    removeSiteUnderlay();
  };

  const handlePasteFromClipboardButton = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      showToast('Hãy nhấn trực tiếp phím Ctrl + V để dán ảnh từ Clipboard.');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      for (const clipItem of clipItems) {
        const imgType = clipItem.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await clipItem.getType(imgType);
          const ext = imgType.includes('jpeg') ? 'jpg' : imgType.includes('webp') ? 'webp' : 'png';
          const file = new File([blob], `tong-mat-bang-dan-${Date.now().toString().slice(-4)}.${ext}`, {
            type: imgType,
          });
          await handleImagePick(file);
          return;
        }
      }
      showToast('Clipboard chưa có ảnh. Hãy chụp màn hình (Win + Shift + S) hoặc Copy ảnh rồi bấm Ctrl + V.');
    } catch {
      showToast('Hãy nhấn trực tiếp phím Ctrl + V trên bàn phím để dán ảnh.');
    }
  };

  const handleApplyOfflineTrace = () => {
    if (!tracePreview || !underlay) return;
    if (
      activeZones.length === 0 &&
      tracePreview.routes.length === 0 &&
      tracePreview.devices.length === 0 &&
      tracePreview.dxfLines.length === 0
    ) {
      showToast('Chưa tách được đối tượng nào — hãy bật thêm tùy chọn phác dựng hoặc thử AI Gemini.');
      return;
    }
    applyReconstructedSitePlan({
      zones: activeZones,
      routes: tracePreview.routes,
      devices: tracePreview.devices,
      dxfLines: extractVectorSketch ? tracePreview.dxfLines : undefined,
      dxfFileName: extractVectorSketch ? `${isCadActive ? '' : 'phac-hoa-'}${underlay.name}` : undefined,
      mode: applyMode,
      underlayMode: afterTraceUnderlay,
    });
  };

  const handleRunAiSiteTrace = async () => {
    if (!underlay || !resolvedImgUrl) return;
    const cleanKey = geminiKey.trim();
    if (!cleanKey) {
      setShowAiKeyBox(true);
      setAiError('Nhập Gemini API Key (miễn phí tại aistudio.google.com) để AI đọc tên K1, K2... từ bản vẽ.');
      return;
    }
    const existingKeys = loadAiKeys();
    saveAiKeys({ ...existingKeys, geminiKey: cleanKey });
    setAiError(null);
    setIsAiRunning(true);
    try {
      const aiRes = await analyzeSitePlanWithGemini(resolvedImgUrl, cleanKey);
      const built = buildSiteEntitiesFromGeminiAnalysis(aiRes, underlay);
      // Combine AI-named buildings/routes/devices with crisp vector road/fence sketch lines!
      applyReconstructedSitePlan({
        zones: built.zones.length > 0 ? built.zones : activeZones,
        routes: built.routes.length > 0 ? built.routes : tracePreview?.routes ?? [],
        devices: built.devices.length > 0 ? built.devices : tracePreview?.devices ?? [],
        dxfLines: extractVectorSketch ? tracePreview?.dxfLines : undefined,
        dxfFileName: extractVectorSketch ? `ai-phac-hoa-${underlay.name}` : undefined,
        mode: applyMode,
        underlayMode: afterTraceUnderlay,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi kết nối AI Gemini.');
    } finally {
      setIsAiRunning(false);
    }
  };

  const totalDetectedCount =
    activeZones.length +
    (tracePreview?.stats.routeCount ?? 0) +
    (tracePreview?.stats.deviceCount ?? 0) +
    (tracePreview?.stats.vectorLineCount ?? 0);

  // Show the unified workspace whenever the current tab has an active underlay loaded
  const showUnifiedWorkspace = Boolean(
    underlay && ((tab === 'dxf' && isCadActive) || (tab === 'image' && !isCadActive))
  );

  const renderUnifiedWorkspace = () => {
    if (!underlay) return null;
    const excludedSet = new Set(excludedZoneCodes);

    return (
      <div className="space-y-3">
        {/* Active File Card (identical for Image and AutoCAD .DWG/.DXF) */}
        <div className="p-2.5 rounded-xl border border-surface-border bg-surface-elevated/60 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-ink-primary truncate flex items-center gap-1.5">
              {isCadActive && (
                <span className="px-1.5 py-0.5 rounded bg-violet-600/25 border border-violet-500/40 text-[9.5px] font-mono text-violet-300 shrink-0">
                  CAD
                </span>
              )}
              <span className="truncate">{underlay.name}</span>
            </div>
            <div className="text-[11px] font-mono text-emerald-400">
              {underlay.widthMeters.toFixed(1)} m × {underlay.heightMeters.toFixed(1)} m
              {isCadActive ? ` • Đơn vị: ${dxfDetectedUnit}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => updateSiteUnderlay({ visible: !underlay.visible })}
              title={underlay.visible ? 'Ẩn nền bản vẽ' : 'Hiện nền bản vẽ'}
              className="h-7 w-7 rounded-lg border border-surface-border bg-surface-panel flex items-center justify-center text-ink-primary cursor-pointer"
            >
              {underlay.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => imgInputRef.current?.click()}
              className="h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-semibold text-brand-400 hover:border-brand-500 cursor-pointer"
            >
              Đổi ảnh
            </button>
            <button
              type="button"
              onClick={() => dxfInputRef.current?.click()}
              className="h-7 px-2 rounded-lg border border-violet-500/40 bg-violet-500/10 text-[11px] font-semibold text-violet-300 hover:bg-violet-600 hover:text-white cursor-pointer"
            >
              Nạp CAD
            </button>
            <button
              type="button"
              onClick={handleRemoveUnderlay}
              title="Xóa bản vẽ nền"
              className="h-7 w-7 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* CAD-ONLY BONUS CONTROLS: Unit Selector & Layer Filter Chips */}
        {isCadActive && dxfDoc && (
          <div className="p-2.5 rounded-xl border border-violet-500/35 bg-violet-500/8 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-ink-secondary">Đơn vị CAD</label>
                <select
                  value={dxfUnit}
                  onChange={(e) => handleCadUnitChange(e.target.value as 'auto' | 'm' | 'cm' | 'mm')}
                  className="h-7 px-2 rounded-lg border border-surface-border bg-surface-panel text-[11px] font-semibold text-ink-primary"
                >
                  <option value="auto">Tự động ({dxfDetectedUnit})</option>
                  <option value="m">Mét (m)</option>
                  <option value="cm">Centimet (cm)</option>
                  <option value="mm">Milimet (mm)</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-semibold text-ink-secondary flex items-center gap-1">
                  <Layers className="w-3 h-3 text-violet-400" />
                  Layer ({selectedLayers.length}/{dxfDoc.layers.length})
                </span>
                <button
                  type="button"
                  onClick={() => handleCadLayersChange(selectDefaultSiteBuildingLayers(dxfDoc.layers))}
                  className="text-[10px] font-semibold text-emerald-400 hover:underline cursor-pointer"
                >
                  Chỉ layer nhà/kho
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleCadLayersChange(
                      selectedLayers.length === dxfDoc.layers.length ? [] : [...dxfDoc.layers]
                    )
                  }
                  className="text-[10px] font-semibold text-violet-400 hover:underline cursor-pointer"
                >
                  {selectedLayers.length === dxfDoc.layers.length ? 'Bỏ hết' : 'Chọn hết'}
                </button>
              </div>
            </div>
            <div className="max-h-20 overflow-y-auto p-1.5 rounded-lg border border-surface-border bg-surface-panel/70 flex flex-wrap gap-1">
              {dxfDoc.layers.map((layer) => {
                const active = selectedLayers.includes(layer);
                return (
                  <button
                    key={layer}
                    type="button"
                    onClick={() =>
                      handleCadLayersChange(
                        selectedLayers.includes(layer)
                          ? selectedLayers.filter((l) => l !== layer)
                          : [...selectedLayers, layer]
                      )
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer ${
                      active
                        ? 'bg-violet-600 text-white border-violet-500'
                        : 'bg-surface-elevated text-ink-muted border-surface-border'
                    }`}
                  >
                    {layer}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* PRIMARY FEATURE: Auto-Reconstruct Drawing into Real 2D & 3D Project Model */}
        <div className="rounded-xl border border-emerald-500/45 bg-emerald-500/8 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
              <Wand2 className="w-4 h-4" />
              <span>Phác dựng bản vẽ thành mô hình 2D & 3D</span>
            </div>
            <div className="flex items-center gap-2">
              {excludedZoneCodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExcludedZoneCodes([])}
                  className="text-[10px] font-semibold text-amber-400 hover:underline cursor-pointer"
                >
                  Khôi phục {excludedZoneCodes.length} khối đã bỏ
                </button>
              )}
              {isTracing && (
                <span className="text-[10px] font-mono text-ink-muted flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> Đang quét...
                </span>
              )}
            </div>
          </div>

          {/* Live Visual Verification Preview Overlaid Directly on the Drawing */}
          {resolvedImgUrl && (
            <div className="relative w-full rounded-xl overflow-hidden border border-surface-border bg-slate-950 flex justify-center">
              <div className="relative inline-block max-w-full">
                <img
                  src={resolvedImgUrl}
                  alt="Xem trước vùng phác dựng"
                  className="max-h-56 w-auto max-w-full block select-none"
                />
                {tracePreview && (
                  <svg
                    viewBox="0 0 1000 1000"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full"
                  >
                    {/* Shaded excluded Legend / Title areas */}
                    {tracePreview.previewOverlays.activeMapRect.x +
                      tracePreview.previewOverlays.activeMapRect.w <
                      0.99 && (
                      <rect
                        x={
                          (tracePreview.previewOverlays.activeMapRect.x +
                            tracePreview.previewOverlays.activeMapRect.w) *
                          1000
                        }
                        y={0}
                        width={
                          (1 -
                            (tracePreview.previewOverlays.activeMapRect.x +
                              tracePreview.previewOverlays.activeMapRect.w)) *
                          1000
                        }
                        height={1000}
                        fill="rgba(15, 23, 42, 0.72)"
                        style={{ pointerEvents: 'none' }}
                      />
                    )}
                    {tracePreview.previewOverlays.activeMapRect.y > 0.01 && (
                      <rect
                        x={0}
                        y={0}
                        width={1000}
                        height={tracePreview.previewOverlays.activeMapRect.y * 1000}
                        fill="rgba(15, 23, 42, 0.55)"
                        style={{ pointerEvents: 'none' }}
                      />
                    )}

                    {/* Active Map Crop Frame */}
                    <rect
                      x={tracePreview.previewOverlays.activeMapRect.x * 1000}
                      y={tracePreview.previewOverlays.activeMapRect.y * 1000}
                      width={tracePreview.previewOverlays.activeMapRect.w * 1000}
                      height={tracePreview.previewOverlays.activeMapRect.h * 1000}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth={3}
                      strokeDasharray="10 6"
                      style={{ pointerEvents: 'none' }}
                    />

                    {/* Detected 3D Building / Warehouse Polygons (clickable to toggle exclude/restore) */}
                    {tracePreview.previewOverlays.buildingPolys.map((b, i) => {
                      const isExcluded = excludedSet.has(b.code);
                      return (
                        <polygon
                          key={`pb-${b.code}-${i}`}
                          points={b.points.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')}
                          fill={isExcluded ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.34)'}
                          stroke={isExcluded ? '#F59E0B' : '#34D399'}
                          strokeWidth={2.5}
                          strokeDasharray={isExcluded ? '6 4' : undefined}
                          className="cursor-pointer"
                          onClick={() =>
                            setExcludedZoneCodes((prev) =>
                              prev.includes(b.code)
                                ? prev.filter((c) => c !== b.code)
                                : [...prev, b.code]
                            )
                          }
                        >
                          <title>{`${b.code} — Nhấp để ${isExcluded ? 'bật lại' : 'bỏ qua khối này'}`}</title>
                        </polygon>
                      );
                    })}

                    {/* Detected Blue Cable Routes */}
                    {tracePreview.previewOverlays.routeLines.map((line, i) => (
                      <polyline
                        key={`pr-${i}`}
                        points={line.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')}
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth={3}
                        style={{ pointerEvents: 'none' }}
                      />
                    ))}

                    {/* Detected Camera FOV Cones (exact direction, angle & range!) */}
                    {(tracePreview.previewOverlays.deviceFovs ?? []).map((fov, i) => {
                      const cx = fov.x * 1000;
                      const cy = fov.y * 1000;
                      const rx = fov.rangeNormX * 1000;
                      const ry = fov.rangeNormY * 1000;
                      const halfRad = ((fov.fovDeg * Math.PI) / 180) * 0.5;
                      const a1 = fov.rotation - halfRad;
                      const a2 = fov.rotation + halfRad;
                      const pts: string[] = [`${cx},${cy}`];
                      const steps = 8;
                      for (let k = 0; k <= steps; k++) {
                        const a = a1 + ((a2 - a1) * k) / steps;
                        pts.push(`${cx + Math.cos(a) * rx},${cy + Math.sin(a) * ry}`);
                      }
                      return (
                        <polygon
                          key={`pfov-${i}`}
                          points={pts.join(' ')}
                          fill="rgba(244, 63, 94, 0.22)"
                          stroke="#FB7185"
                          strokeWidth={1.6}
                          style={{ pointerEvents: 'none' }}
                        />
                      );
                    })}

                    {/* Detected Red Device Markers */}
                    {tracePreview.previewOverlays.devicePoints.map((pt, i) => (
                      <circle
                        key={`pd-${i}`}
                        cx={pt.x * 1000}
                        cy={pt.y * 1000}
                        r={5}
                        fill="#F43F5E"
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                        style={{ pointerEvents: 'none' }}
                      />
                    ))}
                  </svg>
                )}
              </div>
              <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[9.5px] px-2 py-0.5 rounded-md bg-slate-950/82 text-slate-200 pointer-events-none">
                <span className="text-emerald-300 font-semibold">
                  Khối xanh: Nhà 3D (nhấp để ẩn/hiện) • Vùng tối: Đã loại bảng chú thích
                </span>
                <span className="font-mono text-sky-300">
                  Cắt phải: {Math.round((tracePreview?.stats.legendCutoffRatioX ?? 1) * 100)}%
                </span>
              </div>
            </div>
          )}

          {/* Precision Tuning Sliders: Legend Right Cutoff + Sensitivity / CAD Height */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-ink-secondary font-semibold">
                  Ranh giới cắt bảng chú thích phải
                </span>
                <span className="font-mono font-bold text-emerald-400">
                  {manualRightLimitPct !== null
                    ? `${manualRightLimitPct}%`
                    : `Tự động (${Math.round((tracePreview?.stats.legendCutoffRatioX ?? 1) * 100)}%)`}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="range"
                  min={45}
                  max={100}
                  step={1}
                  value={
                    manualRightLimitPct ??
                    Math.round((tracePreview?.stats.legendCutoffRatioX ?? 1) * 100)
                  }
                  onChange={(e) => setManualRightLimitPct(Number(e.target.value))}
                  className="flex-1 accent-emerald-500 cursor-pointer"
                />
                {manualRightLimitPct !== null && (
                  <button
                    type="button"
                    onClick={() => setManualRightLimitPct(null)}
                    className="text-[10px] text-brand-400 hover:underline cursor-pointer shrink-0"
                  >
                    Auto
                  </button>
                )}
              </div>
            </div>

            {isCadActive ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-secondary font-semibold">Cao nhà kho 3D</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {dxfWarehouseHeight.toFixed(1)}m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={16}
                    step={0.5}
                    value={dxfWarehouseHeight}
                    onChange={(e) => setDxfWarehouseHeight(Number(e.target.value))}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-secondary font-semibold">DT tối thiểu</span>
                    <span className="font-mono font-bold text-brand-400">{dxfMinAreaM2}m²</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={150}
                    step={5}
                    value={dxfMinAreaM2}
                    onChange={(e) => setDxfMinAreaM2(Number(e.target.value))}
                    className="w-full accent-brand-500 cursor-pointer"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-ink-secondary font-semibold">
                    Độ nhạy nét nhà kho mờ (CAD xám)
                  </span>
                  <span className="font-mono font-bold text-brand-400">{lineSensitivity}/10</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={lineSensitivity}
                  onChange={(e) => setLineSensitivity(Number(e.target.value))}
                  className="w-full accent-brand-500 cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Live Detection Counters */}
          {tracePreview && (
            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div className="rounded-lg bg-surface-panel/90 border border-surface-border p-1.5">
                <div className="text-sm font-mono font-bold text-brand-400">
                  {activeZones.length}
                </div>
                <div className="text-[9.5px] text-ink-muted">Nhà / Kho 3D</div>
              </div>
              <div className="rounded-lg bg-surface-panel/90 border border-surface-border p-1.5">
                <div className="text-sm font-mono font-bold text-sky-400">
                  {tracePreview.stats.routeCount}
                </div>
                <div className="text-[9.5px] text-ink-muted">Tuyến cáp xanh</div>
              </div>
              <div className="rounded-lg bg-surface-panel/90 border border-surface-border p-1.5">
                <div className="text-sm font-mono font-bold text-rose-400">
                  {tracePreview.stats.deviceCount}
                </div>
                <div className="text-[9.5px] text-ink-muted">Thiết bị đỏ</div>
              </div>
              <div className="rounded-lg bg-surface-panel/90 border border-surface-border p-1.5">
                <div className="text-sm font-mono font-bold text-emerald-400">
                  {tracePreview.stats.vectorLineCount}
                </div>
                <div className="text-[9.5px] text-ink-muted">Nét phác CAD</div>
              </div>
            </div>
          )}

          {/* Layer Extraction Toggles */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
            <label className="flex items-center gap-1.5 text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={extractBuildings}
                onChange={(e) => setExtractBuildings(e.target.checked)}
                className="accent-emerald-500 w-3.5 h-3.5"
              />
              <span>Dựng khối nhà / kho 3D</span>
            </label>
            <label className="flex items-center gap-1.5 text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={extractBlueCables}
                onChange={(e) => setExtractBlueCables(e.target.checked)}
                className="accent-emerald-500 w-3.5 h-3.5"
              />
              <span>Tách tuyến cáp màu xanh</span>
            </label>
            <label className="flex items-center gap-1.5 text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={extractRedDevices}
                onChange={(e) => setExtractRedDevices(e.target.checked)}
                className="accent-emerald-500 w-3.5 h-3.5"
              />
              <span>Tách ký hiệu thiết bị đỏ</span>
            </label>
            <label className="flex items-center gap-1.5 text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={extractVectorSketch}
                onChange={(e) => setExtractVectorSketch(e.target.checked)}
                className="accent-emerald-500 w-3.5 h-3.5"
              />
              <span>Phác đường & ranh giới CAD</span>
            </label>
            <label className="flex items-center gap-1.5 text-ink-secondary cursor-pointer col-span-2">
              <input
                type="checkbox"
                checked={excludeRightLegend}
                onChange={(e) => setExcludeRightLegend(e.target.checked)}
                className="accent-brand-500 w-3.5 h-3.5"
              />
              <span>
                Tự bỏ qua khung bảng ghi chú bên phải
                {tracePreview && tracePreview.stats.legendCutoffRatioX < 0.99
                  ? ` (đã cắt tại ${Math.round(tracePreview.stats.legendCutoffRatioX * 100)}%)`
                  : ''}
              </span>
            </label>
          </div>

          {/* Merge vs Replace existing Site Masterplan */}
          {existingSiteCount > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-emerald-500/20">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-ink-secondary">
                  Tổng mặt bằng cũ ({site?.zones.length ?? 0} nhà, {site?.routes.length ?? 0} cáp,{' '}
                  {site?.devices.length ?? 0} TB):
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setApplyMode('merge')}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer ${
                      applyMode === 'merge'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-surface-panel text-ink-secondary border border-surface-border'
                    }`}
                  >
                    Cập nhật / Gộp thêm
                  </button>
                  <button
                    type="button"
                    onClick={() => setApplyMode('replace')}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer ${
                      applyMode === 'replace'
                        ? 'bg-rose-600 text-white'
                        : 'bg-surface-panel text-ink-secondary border border-surface-border'
                    }`}
                  >
                    Thay thế toàn bộ
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-ink-muted">
                {applyMode === 'merge'
                  ? 'Giữ nguyên dữ liệu Tổng mặt bằng cũ và các tầng chi tiết bên trong nhà trùng mã; chỉ bổ sung/cập nhật đối tượng mới.'
                  : 'Xóa toàn bộ khối nhà, tuyến cáp và thiết bị cũ trên Tổng mặt bằng để dựng lại từ file mới.'}
              </p>
            </div>
          )}

          {/* Underlay Handling After Reconstruction */}
          <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-emerald-500/20">
            <span className="text-ink-secondary">Sau khi phác xong:</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAfterTraceUnderlay('keep_dim')}
                className={`h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer ${
                  afterTraceUnderlay === 'keep_dim'
                    ? 'bg-brand-600 text-white'
                    : 'bg-surface-panel text-ink-secondary border border-surface-border'
                }`}
              >
                Mờ nền 25% (ẩn 3D)
              </button>
              <button
                type="button"
                onClick={() => setAfterTraceUnderlay('hide')}
                className={`h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer ${
                  afterTraceUnderlay === 'hide'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-surface-panel text-ink-secondary border border-surface-border'
                }`}
              >
                Ẩn hẳn nền gốc
              </button>
            </div>
          </div>

          {/* Action Buttons: Offline Instant + Gemini AI Vision */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isTracing || totalDetectedCount === 0}
              onClick={handleApplyOfflineTrace}
              className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>Phác dựng ngay vào 2D & 3D</span>
            </button>
            <button
              type="button"
              disabled={isAiRunning}
              onClick={() => void handleRunAiSiteTrace()}
              className="h-9 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm transition-colors"
            >
              {isAiRunning ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" />
              )}
              <span>{isAiRunning ? 'AI đang đọc bản vẽ...' : 'AI Gemini đọc tên K1, K2...'}</span>
            </button>
          </div>

          {/* Compact Optional Gemini API Key Box */}
          {(showAiKeyBox || aiError) && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <input
                  type="password"
                  placeholder="Dán Gemini API Key (AIza...)..."
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  className="flex-1 h-8 px-2.5 rounded-lg border border-surface-border bg-surface-panel text-xs font-mono text-ink-primary focus:outline-none focus:border-violet-500"
                />
              </div>
              {aiError && <div className="text-[11px] text-rose-400">{aiError}</div>}
            </div>
          )}
        </div>

        {/* 2-Point Scale Bar Calibration CTA */}
        <button
          type="button"
          onClick={() => {
            if (viewMode === '3d') setViewMode('2d');
            setSiteUnderlayCalibrating(!siteUnderlayCalibrating);
            setSiteUnderlayModalOpen(false);
            showToast('Chạm 2 đầu thanh tỷ lệ trên bản vẽ 2D (vd: mốc 0m → 50m)');
          }}
          className="w-full h-8 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 text-emerald-400 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Ruler className="w-3.5 h-3.5" />
          <span>Hiệu chuẩn thanh tỷ lệ bằng 2 điểm trên 2D (vd: 0 — 50m)</span>
        </button>

        {/* Opacity + Scale + Rotation + Show in 3D + Reset Center */}
        <div className="space-y-2.5 pt-1">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-ink-secondary">Độ rõ nền bản vẽ</span>
              <span className="font-mono font-bold text-ink-primary">
                {Math.round(underlay.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={underlay.opacity}
              onChange={(e) =>
                updateSiteUnderlay({ opacity: Number(e.target.value) }, { skipHistory: true })
              }
              className="w-full accent-brand-600 cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-ink-secondary">
                Bề rộng khu vực thực (m)
              </label>
              <input
                type="number"
                min={10}
                max={3000}
                step={5}
                value={underlay.widthMeters}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isFinite(v) || v < 5) return;
                  const w = Math.min(3000, v);
                  updateSiteUnderlay({
                    widthMeters: roundToMm(w),
                    heightMeters: roundToMm(w / Math.max(0.1, underlay.aspectRatio)),
                  });
                }}
                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-ink-secondary">Xoay hướng Bắc (°)</label>
              <input
                type="number"
                min={-180}
                max={180}
                step={1}
                value={Math.round((underlay.rotation * 180) / Math.PI)}
                onChange={(e) => {
                  const deg = parseFloat(e.target.value);
                  if (!Number.isFinite(deg)) return;
                  updateSiteUnderlay({ rotation: (deg * Math.PI) / 180 });
                }}
                className="w-full h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated text-xs font-mono font-bold text-ink-primary"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-surface-border">
            <label className="flex items-center gap-1.5 text-xs text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                checked={underlay.showIn3D}
                onChange={(e) => updateSiteUnderlay({ showIn3D: e.target.checked })}
                className="w-3.5 h-3.5 accent-brand-600 rounded"
              />
              <Box className="w-3.5 h-3.5 text-emerald-500" />
              <span>Trải nền lên 3D</span>
            </label>

            <button
              type="button"
              onClick={() => updateSiteUnderlay({ offsetX: 0, offsetY: 0, rotation: 0 })}
              className="h-7 px-2 rounded-lg border border-surface-border bg-surface-elevated text-[11px] font-semibold text-ink-secondary flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Về tâm
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSiteUnderlayModalOpen(false);
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-surface-border bg-surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-surface-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Wand2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ink-primary truncate">
                Nạp & Phác dựng Tổng mặt bằng Khu vực (Ảnh / AutoCAD .DWG / .DXF)
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                Tự động phác dựng khối nhà 3D, tuyến cáp xanh, thiết bị và nét bản vẽ vector vào dự án
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSiteUnderlayModalOpen(false)}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-surface-elevated border border-surface-border">
            <button
              type="button"
              onClick={() => setTab('image')}
              className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'image' ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Ảnh Tổng mặt bằng (.PNG/.JPG)</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('dxf')}
              className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'dxf' ? 'bg-violet-600 text-white' : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Bản vẽ AutoCAD (.DWG / .DXF)</span>
            </button>
          </div>
        </div>

        <input
          ref={imgInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImagePick(f);
            e.target.value = '';
          }}
        />
        <input
          ref={dxfInputRef}
          type="file"
          accept=".dxf,.dwg"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleDxfPick(f);
            e.target.value = '';
          }}
        />

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-3">
          {showUnifiedWorkspace ? (
            renderUnifiedWorkspace()
          ) : tab === 'image' ? (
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
                if (f) void handleImagePick(f);
              }}
              onClick={() => !isLoading && imgInputRef.current?.click()}
              className={`w-full rounded-xl border-2 border-dashed p-7 text-center space-y-2.5 cursor-pointer transition-all ${
                isDragging
                  ? 'border-brand-500 bg-brand-500/15'
                  : 'border-surface-border hover:border-brand-500 bg-surface-elevated/50 hover:bg-brand-500/8'
              }`}
            >
              {isLoading ? (
                <Loader2 className="w-7 h-7 text-brand-500 mx-auto animate-spin" />
              ) : (
                <Upload className="w-7 h-7 text-brand-500 mx-auto" />
              )}
              <div className="text-xs font-bold text-ink-primary">
                {isLoading ? (
                  'Đang xử lý ảnh độ phân giải cao...'
                ) : (
                  <>
                    Kéo thả, chọn tệp hoặc nhấn{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-surface-panel border border-surface-border font-mono text-[11px] text-emerald-400">
                      Ctrl + V
                    </kbd>{' '}
                    dán ảnh Tổng mặt bằng
                  </>
                )}
              </div>
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Chụp bản vẽ toàn khu (<code>Win + Shift + S</code>) hoặc tải ảnh lên — Kubo sẽ{' '}
                <strong>tự động phác dựng khối nhà 3D, tuyến cáp, thiết bị & nét bản vẽ vector</strong> vào dự án.
              </p>
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={(e) => void handlePasteFromClipboardButton(e)}
                  className="h-8 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Dán ảnh từ Clipboard (Ctrl + V)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {dxfLineCount > 0 && (
                <div className="p-2.5 rounded-xl border border-violet-500/40 bg-violet-500/10 flex items-center justify-between gap-2">
                  <div className="text-xs text-violet-300">
                    Đang hiển thị nét vector: <strong>{site?.dxfFileName ?? 'AutoCAD'}</strong> ({dxfLineCount} nét)
                  </div>
                  <button
                    type="button"
                    onClick={clearSiteDxfBackground}
                    className="h-7 px-2 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500 hover:text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Gỡ nét
                  </button>
                </div>
              )}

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
                  if (f) void handleDxfPick(f);
                }}
                onClick={() => {
                  if (!isLoading) dxfInputRef.current?.click();
                }}
                className={`w-full rounded-xl border-2 border-dashed p-8 text-center space-y-2 cursor-pointer transition-all ${
                  isDragging
                    ? 'border-violet-500 bg-violet-500/15'
                    : 'border-surface-border hover:border-violet-500 bg-surface-elevated/50 hover:bg-violet-500/8'
                }`}
              >
                {isLoading ? (
                  <Loader2 className="w-7 h-7 text-violet-400 mx-auto animate-spin" />
                ) : (
                  <FileCode2 className="w-7 h-7 text-violet-400 mx-auto" />
                )}
                <div className="text-xs font-bold text-ink-primary">
                  {isLoading
                    ? 'Đang giải mã bản vẽ AutoCAD (.DWG / .DXF)...'
                    : 'Kéo thả hoặc chọn bản vẽ Tổng mặt bằng AutoCAD (.DWG / .DXF)'}
                </div>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  Hỗ trợ nạp trực tiếp file <strong>.DWG</strong> &amp; <strong>.DXF</strong> (khổ lớn 100m–2000m) — sau khi chọn file có đầy đủ mọi tính năng như ảnh: <strong>tự tách khối nhà 3D, tuyến cáp, thiết bị, hiệu chuẩn 2 điểm, xoay hướng Bắc, AI Gemini &amp; lọc Layer</strong>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
