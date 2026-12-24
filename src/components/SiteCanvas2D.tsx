import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Building2,
  Check,
  Compass,
  Eye,
  EyeOff,
  Hammer,
  ImagePlus,
  List,
  Magnet,
  Maximize2,
  Pentagon,
  RotateCw,
  Ruler,
  Sparkles,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import { analyzeSiteCctvCoverage } from '../core/analysis/cctvFovEngine';
import {
  CABLE_ROUTE_CATALOG,
  INFRA_DEVICE_CATALOG,
  SITE_BUILDING_GROUPS,
  getCableRouteSpec,
  getInfraDeviceSpec,
  pointInPolygon,
  polylineLength,
} from '../core/site/siteInfraCatalog';
import {
  distance2D,
  polygonArea,
  polygonCentroid,
  roundToMm,
} from '../core/geometry/geometryEngine';
import {
  getCachedMediaDataUrl,
  loadMediaDataUrl,
  subscribeMediaUpdated,
} from '../core/models/mediaStorage';
import type {
  InfraDeviceType,
  Point2D,
  SiteMasterplan,
} from '../core/schema/kuboSchema';

function distToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return distance2D(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return distance2D(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function drawCadDeviceSymbol(
  ctx: CanvasRenderingContext2D,
  type: InfraDeviceType,
  cx: number,
  cy: number,
  r: number,
  rotation: number,
  selected: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);

  if (selected) {
    ctx.beginPath();
    ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(59, 130, 246, 0.25)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#3B82F6';
    ctx.stroke();
  }

  if (type === 'manhole') {
    const s = r * 1.15;
    ctx.fillStyle = '#CFFAFE';
    ctx.strokeStyle = '#0891B2';
    ctx.lineWidth = 2;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s * 0.62, -s * 0.62, s * 1.24, s * 1.24);
    ctx.beginPath();
    ctx.moveTo(-s * 0.62, 0);
    ctx.lineTo(s * 0.62, 0);
    ctx.moveTo(0, -s * 0.62);
    ctx.lineTo(0, s * 0.62);
    ctx.stroke();
  } else if (type === 'network_rack') {
    const s = r * 1.1;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.fillStyle = '#2563EB';
    ctx.fillRect(-s * 0.55, -s * 0.45, s * 1.1, s * 0.28);
    ctx.fillRect(-s * 0.55, s * 0.1, s * 1.1, s * 0.28);
  } else if (type === 'env_cabinet') {
    const s = r * 1.1;
    ctx.fillStyle = '#E0F2FE';
    ctx.strokeStyle = '#0369A1';
    ctx.lineWidth = 2;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.beginPath();
    ctx.moveTo(-s, -s);
    ctx.lineTo(s, s);
    ctx.moveTo(s, -s);
    ctx.lineTo(-s, s);
    ctx.stroke();
  } else if (type === 'central_cabinet') {
    const w = r * 1.45;
    const h = r * 0.95;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
    ctx.fillRect(-w, -h, w * 2, h * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-w, -h, w * 2, h);
    ctx.strokeRect(-w, -h, w * 2, h * 2);
  } else if (type === 'bullet_camera') {
    ctx.rotate(rotation);
    ctx.fillStyle = '#FEE2E2';
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 2;
    ctx.fillRect(-r * 1.1, -r * 0.65, r * 1.65, r * 1.3);
    ctx.strokeRect(-r * 1.1, -r * 0.65, r * 1.65, r * 1.3);
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.moveTo(r * 0.55, -r * 0.4);
    ctx.lineTo(r * 1.25, -r * 0.72);
    ctx.lineTo(r * 1.25, r * 0.72);
    ctx.lineTo(r * 0.55, r * 0.4);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'dome_camera') {
    ctx.rotate(rotation);
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = '#E0F2FE';
    ctx.fill();
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(r * 0.32, 0, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = '#0284C7';
    ctx.fill();
  } else if (type === 'temp_humidity_sensor') {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = '#D1FAE5';
    ctx.fill();
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
    }
    ctx.stroke();
  } else if (type === 'gas_sensor') {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF3C7';
    ctx.fill();
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.2);
    ctx.quadraticCurveTo(0, -r * 0.65, r * 0.55, -r * 0.2);
    ctx.moveTo(-r * 0.55, r * 0.28);
    ctx.quadraticCurveTo(0, -r * 0.15, r * 0.55, r * 0.28);
    ctx.stroke();
  } else if (type === 'rfid_reader') {
    const s = r * 1.0;
    ctx.fillStyle = '#EDE9FE';
    ctx.strokeStyle = '#7C3AED';
    ctx.lineWidth = 2;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeRect(-s, -s, s * 2, s * 2);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2);
    ctx.fillStyle = '#7C3AED';
    ctx.fill();
  } else if (type === 'rfid_antenna') {
    ctx.strokeStyle = '#9333EA';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = '#9333EA';
    ctx.fill();
  }

  ctx.restore();
}

export const SiteCanvas2D: React.FC = () => {
  const {
    project,
    phaseFilter,
    activeTool,
    setActiveTool,
    selection,
    setSelection,
    sunlightMode,
    orthoSnap,
    toggleOrthoSnap,
    gridSnap,
    toggleGridSnap,
    activeSiteDeviceType,
    activeSiteCableType,
    activeSiteZoneGroup,
    setActiveSiteZoneGroup,
    activeSiteZoneDrawMode,
    setActiveSiteZoneDrawMode,
    siteDeviceRotation,
    rotateSiteDevicePlacement,
    siteUnderlayCalibrating,
    setSiteUnderlayCalibrating,
    calibrateSiteUnderlayScale,
    setSiteUnderlayModalOpen,
    siteShowFov,
    toggleSiteShowFov,
    showBlindSpotOverlay,
    siteShowLegend,
    toggleSiteShowLegend,
    addSiteZoneRect,
    addSiteZonePolygon,
    moveSiteZone,
    addSiteDevice,
    updateSiteDevice,
    addSiteCableRoute,
    moveSiteCableVertex,
    addSitePath,
    createBlankManualSite,
    addSitePin,
    openZoneBuildingDetail,
    loadSampleCompoundProject,
    pushHistorySnapshot,
    cameraFitNonce,
    showToast,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      phaseFilter: s.phaseFilter,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      selection: s.selection,
      setSelection: s.setSelection,
      sunlightMode: s.sunlightMode,
      orthoSnap: s.orthoSnap,
      toggleOrthoSnap: s.toggleOrthoSnap,
      gridSnap: s.gridSnap,
      toggleGridSnap: s.toggleGridSnap,
      activeSiteDeviceType: s.activeSiteDeviceType,
      activeSiteCableType: s.activeSiteCableType,
      activeSiteZoneGroup: s.activeSiteZoneGroup,
      setActiveSiteZoneGroup: s.setActiveSiteZoneGroup,
      activeSiteZoneDrawMode: s.activeSiteZoneDrawMode,
      setActiveSiteZoneDrawMode: s.setActiveSiteZoneDrawMode,
      siteDeviceRotation: s.siteDeviceRotation,
      rotateSiteDevicePlacement: s.rotateSiteDevicePlacement,
      siteUnderlayCalibrating: s.siteUnderlayCalibrating,
      setSiteUnderlayCalibrating: s.setSiteUnderlayCalibrating,
      calibrateSiteUnderlayScale: s.calibrateSiteUnderlayScale,
      setSiteUnderlayModalOpen: s.setSiteUnderlayModalOpen,
      siteShowFov: s.siteShowFov,
      toggleSiteShowFov: s.toggleSiteShowFov,
      showBlindSpotOverlay: s.showBlindSpotOverlay,
      siteShowLegend: s.siteShowLegend,
      toggleSiteShowLegend: s.toggleSiteShowLegend,
      addSiteZoneRect: s.addSiteZoneRect,
      addSiteZonePolygon: s.addSiteZonePolygon,
      moveSiteZone: s.moveSiteZone,
      addSiteDevice: s.addSiteDevice,
      updateSiteDevice: s.updateSiteDevice,
      addSiteCableRoute: s.addSiteCableRoute,
      moveSiteCableVertex: s.moveSiteCableVertex,
      addSitePath: s.addSitePath,
      createBlankManualSite: s.createBlankManualSite,
      addSitePin: s.addSitePin,
      openZoneBuildingDetail: s.openZoneBuildingDetail,
      loadSampleCompoundProject: s.loadSampleCompoundProject,
      pushHistorySnapshot: s.pushHistorySnapshot,
      cameraFitNonce: s.cameraFitNonce,
      showToast: s.showToast,
    }))
  );

  const site: SiteMasterplan = useMemo(
    () =>
      project.site ?? {
        enabled: true,
        title: project.name,
        zones: [],
        devices: [],
        routes: [],
        pins: [],
      },
    [project.site, project.name]
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });
  const canvasSizeRef = useRef(canvasSize);
  canvasSizeRef.current = canvasSize;
  // Default scale 4.5 px/m fits ~180m across an 800px viewport cleanly
  const [view, setView] = useState({ panX: 0, panY: 0, scale: 4.5 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const scrX = e.clientX - rect.left;
      const scrY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.16 : 0.86;
      const { width, height } = canvasSizeRef.current;
      setView((v) => {
        const beforeX = (scrX - width / 2 - v.panX) / v.scale;
        const beforeY = (scrY - height / 2 - v.panY) / v.scale;
        const nextScale = Math.max(0.6, Math.min(140, v.scale * factor));
        const nextPanX = scrX - width / 2 - beforeX * nextScale;
        const nextPanY = scrY - height / 2 - beforeY * nextScale;
        return { scale: nextScale, panX: nextPanX, panY: nextPanY };
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // Underlay image loader
  const [underlayImg, setUnderlayImg] = useState<HTMLImageElement | null>(null);
  const [mediaNonce, setMediaNonce] = useState(0);

  // Interactive tool states
  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [snapLabel, setSnapLabel] = useState<string | null>(null);
  const [zoneDragStart, setZoneDragStart] = useState<Point2D | null>(null);
  const [zonePolyDraft, setZonePolyDraft] = useState<Point2D[]>([]);
  const [cableDraftPoints, setCableDraftPoints] = useState<Point2D[]>([]);
  const [pathDraftPoints, setPathDraftPoints] = useState<Point2D[]>([]);
  const [roadWidthDraft, setRoadWidthDraft] = useState<number>(6);
  const [measurePts, setMeasurePts] = useState<{ a: Point2D; b?: Point2D } | null>(null);
  const [calPts, setCalPts] = useState<{ a: Point2D; b?: Point2D } | null>(null);
  const [calRealDistInput, setCalRealDistInput] = useState('50');
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  // Clear in-progress drafts whenever active tool changes or Escape is pressed
  useEffect(() => {
    setZoneDragStart(null);
    setZonePolyDraft([]);
    setCableDraftPoints([]);
    setPathDraftPoints([]);
  }, [activeTool, activeSiteZoneDrawMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setZoneDragStart(null);
      setZonePolyDraft([]);
      setCableDraftPoints([]);
      setPathDraftPoints([]);
      setMeasurePts(null);
      setCalPts(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const panDragRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(
    null
  );
  const itemDragRef = useRef<
    | { kind: 'device'; id: string; startWorld: Point2D; origPos: Point2D }
    | { kind: 'zone'; id: string; lastWorld: Point2D }
    | { kind: 'cable_vertex'; id: string; vertexIdx: number }
    | null
  >(null);

  useEffect(() => subscribeMediaUpdated(() => setMediaNonce((n) => n + 1)), []);

  // Load site underlay image whenever ID or media cache changes
  const underlayId = site.underlay?.id;
  const underlayInline = site.underlay?.dataUrl;
  useEffect(() => {
    if (!underlayId) {
      setUnderlayImg(null);
      return;
    }
    let cancelled = false;
    const resolveSrc = async () => {
      const src =
        underlayInline || getCachedMediaDataUrl(underlayId) || (await loadMediaDataUrl(underlayId));
      if (!src || cancelled) {
        if (!cancelled) setUnderlayImg(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        if (!cancelled) setUnderlayImg(img);
      };
      img.src = src;
    };
    void resolveSrc();
    return () => {
      cancelled = true;
    };
  }, [underlayId, underlayInline, mediaNonce]);

  // Clear drafts on tool switch
  useEffect(() => {
    setZoneDragStart(null);
    setCableDraftPoints([]);
    setMeasurePts(null);
  }, [activeTool]);

  useEffect(() => {
    if (!siteUnderlayCalibrating) {
      setCalPts(null);
    }
  }, [siteUnderlayCalibrating]);

  // Keyboard shortcuts specific to active cable drawing (Enter finishes, Escape cancels)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && activeTool === 'site_cable' && cableDraftPoints.length >= 2) {
        e.preventDefault();
        addSiteCableRoute(activeSiteCableType, cableDraftPoints);
        setCableDraftPoints([]);
      } else if (e.key === 'Escape') {
        if (cableDraftPoints.length > 0) {
          setCableDraftPoints([]);
        } else if (zoneDragStart) {
          setZoneDragStart(null);
        } else if (siteUnderlayCalibrating) {
          setSiteUnderlayCalibrating(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTool,
    cableDraftPoints,
    activeSiteCableType,
    addSiteCableRoute,
    zoneDragStart,
    siteUnderlayCalibrating,
    setSiteUnderlayCalibrating,
  ]);

  // ResizeObserver for crisp HiDPI canvas
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setCanvasSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitToSite = () => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    if (site.underlay && site.underlay.visible) {
      const hw = site.underlay.widthMeters / 2;
      const hh = site.underlay.heightMeters / 2;
      minX = Math.min(minX, site.underlay.offsetX - hw);
      maxX = Math.max(maxX, site.underlay.offsetX + hw);
      minY = Math.min(minY, site.underlay.offsetY - hh);
      maxY = Math.max(maxY, site.underlay.offsetY + hh);
    }
    for (const seg of site.dxfLines ?? []) {
      minX = Math.min(minX, seg.x1, seg.x2);
      maxX = Math.max(maxX, seg.x1, seg.x2);
      minY = Math.min(minY, seg.y1, seg.y2);
      maxY = Math.max(maxY, seg.y1, seg.y2);
    }
    for (const z of site.zones) {
      for (const p of z.polygon) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
    }
    for (const d of site.devices) {
      minX = Math.min(minX, d.position.x - 3);
      maxX = Math.max(maxX, d.position.x + 3);
      minY = Math.min(minY, d.position.y - 3);
      maxY = Math.max(maxY, d.position.y + 3);
    }
    for (const r of site.routes) {
      for (const p of r.points) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
    }
    for (const sp of site.paths ?? []) {
      for (const p of sp.points) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
    }

    if (!Number.isFinite(minX)) {
      setView({ panX: 0, panY: 0, scale: 4.5 });
      return;
    }

    const spanX = Math.max(20, maxX - minX);
    const spanY = Math.max(20, maxY - minY);
    const scaleX = (canvasSize.width * 0.84) / spanX;
    const scaleY = (canvasSize.height * 0.84) / spanY;
    const nextScale = Math.max(0.8, Math.min(80, Math.min(scaleX, scaleY)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setView({
      scale: nextScale,
      panX: -cx * nextScale,
      panY: -cy * nextScale,
    });
  };

  useEffect(() => {
    fitToSite();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraFitNonce]);

  const worldToScreen = (pt: Point2D): Point2D => ({
    x: canvasSize.width / 2 + view.panX + pt.x * view.scale,
    y: canvasSize.height / 2 + view.panY + pt.y * view.scale,
  });

  const screenToWorld = (sx: number, sy: number): Point2D => ({
    x: (sx - canvasSize.width / 2 - view.panX) / view.scale,
    y: (sy - canvasSize.height / 2 - view.panY) / view.scale,
  });

  const getPointerScreen = (e: React.PointerEvent | React.MouseEvent): Point2D => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const snapSitePoint = (raw: Point2D, anchor?: Point2D): { pt: Point2D; label: string | null } => {
    let pt = { ...raw };
    let label: string | null = null;
    const snapRadiusMeters = Math.max(0.8, 16 / view.scale);

    // 1. Magnetic snap to Manholes, Cabinets & existing Cable Route vertices
    if (gridSnap) {
      let bestDist = snapRadiusMeters;
      for (const dev of site.devices) {
        const d = distance2D(raw, dev.position);
        if (d < bestDist) {
          bestDist = d;
          pt = { ...dev.position };
          label = `Bắt điểm ${dev.code}`;
        }
      }
      for (const r of site.routes) {
        for (const v of r.points) {
          const d = distance2D(raw, v);
          if (d < bestDist) {
            bestDist = d;
            pt = { ...v };
            label = `Bắt nút tuyến ${r.code}`;
          }
        }
      }
    }

    // 2. Ortho 90° lock relative to previous point
    if (!label && orthoSnap && anchor) {
      const dx = pt.x - anchor.x;
      const dy = pt.y - anchor.y;
      if (Math.abs(dx) >= Math.abs(dy)) {
        pt = { x: pt.x, y: anchor.y };
      } else {
        pt = { x: anchor.x, y: pt.y };
      }
    }

    // 3. Adaptive meter grid snap
    if (!label && gridSnap) {
      const step = view.scale < 3 ? 1.0 : view.scale < 12 ? 0.5 : 0.25;
      pt = {
        x: Math.round(pt.x / step) * step,
        y: Math.round(pt.y / step) * step,
      };
    }

    return { pt: { x: roundToMm(pt.x), y: roundToMm(pt.y) }, label };
  };

  const matchPhase = (phase: string) =>
    phaseFilter === 'all' ? true : phase === phaseFilter;

  const visibleZones = useMemo(
    () => site.zones.filter((z) => matchPhase(z.phase)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site.zones, phaseFilter]
  );
  const visibleDevices = useMemo(
    () => site.devices.filter((d) => matchPhase(d.phase)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site.devices, phaseFilter]
  );
  const visibleRoutes = useMemo(
    () => site.routes.filter((r) => matchPhase(r.phase)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site.routes, phaseFilter]
  );
  const visiblePaths = useMemo(
    () => (site.paths ?? []).filter((p) => matchPhase(p.phase)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [site.paths, phaseFilter]
  );

  // Hit-testing helper for Select mode
  const hitTestSite = (
    worldPt: Point2D
  ):
    | { type: 'cable_vertex'; id: string; vertexIdx: number }
    | { type: 'site_device'; id: string }
    | { type: 'site_cable'; id: string }
    | { type: 'site_path'; id: string }
    | { type: 'pin'; id: string }
    | { type: 'site_zone'; id: string }
    | null => {
    const pxTolMeters = Math.max(0.6, 13 / view.scale);

    // 1. Selected cable vertex handles first
    if (selection?.type === 'site_cable') {
      const selRoute = visibleRoutes.find((r) => r.id === selection.id);
      if (selRoute) {
        for (let i = 0; i < selRoute.points.length; i++) {
          if (distance2D(worldPt, selRoute.points[i]) <= pxTolMeters * 1.15) {
            return { type: 'cable_vertex', id: selRoute.id, vertexIdx: i };
          }
        }
      }
    }

    // 2. ELV Devices
    for (let i = visibleDevices.length - 1; i >= 0; i--) {
      if (distance2D(worldPt, visibleDevices[i].position) <= pxTolMeters * 1.2) {
        return { type: 'site_device', id: visibleDevices[i].id };
      }
    }

    // 3. Site Pins
    for (let i = site.pins.length - 1; i >= 0; i--) {
      const pin = site.pins[i];
      if (distance2D(worldPt, { x: pin.position.x, y: pin.position.y }) <= pxTolMeters * 1.1) {
        return { type: 'pin', id: pin.id };
      }
    }

    // 4. Cable Routes
    for (let i = visibleRoutes.length - 1; i >= 0; i--) {
      const r = visibleRoutes[i];
      for (let j = 1; j < r.points.length; j++) {
        if (distToSegment(worldPt, r.points[j - 1], r.points[j]) <= pxTolMeters * 0.9) {
          return { type: 'site_cable', id: r.id };
        }
      }
    }

    // 5. Building / Warehouse Zones
    for (let i = visibleZones.length - 1; i >= 0; i--) {
      if (pointInPolygon(worldPt, visibleZones[i].polygon)) {
        return { type: 'site_zone', id: visibleZones[i].id };
      }
    }

    // 6. Manual Site Roads & Perimeter Fences
    for (let i = visiblePaths.length - 1; i >= 0; i--) {
      const sp = visiblePaths[i];
      const tol = sp.type === 'road' ? Math.max(pxTolMeters, sp.width * 0.55) : pxTolMeters * 1.1;
      const segCount = sp.closed ? sp.points.length : sp.points.length - 1;
      for (let j = 0; j < segCount; j++) {
        const a = sp.points[j];
        const b = sp.points[(j + 1) % sp.points.length];
        if (distToSegment(worldPt, a, b) <= tol) {
          return { type: 'site_path', id: sp.id };
        }
      }
    }

    return null;
  };

  // Main 2D Canvas render loop (only resizes backing bitmap when canvasSize/dpr changes!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.floor(canvasSize.width * dpr));
    const targetH = Math.max(1, Math.floor(canvasSize.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = canvasSize.width;
    const h = canvasSize.height;
    ctx.fillStyle = sunlightMode ? '#F8FAFC' : '#0B1220';
    ctx.fillRect(0, 0, w, h);

    // 1. Adaptive metric grid (1m / 5m / 10m / 25m / 50m)
    const minorStep =
      view.scale < 2.2 ? 25 : view.scale < 6 ? 10 : view.scale < 18 ? 5 : 1;
    const majorStep = minorStep * 5;
    const topLeftW = screenToWorld(0, 0);
    const botRightW = screenToWorld(w, h);
    const startX = Math.floor(topLeftW.x / minorStep) * minorStep;
    const endX = Math.ceil(botRightW.x / minorStep) * minorStep;
    const startY = Math.floor(topLeftW.y / minorStep) * minorStep;
    const endY = Math.ceil(botRightW.y / minorStep) * minorStep;

    ctx.lineWidth = 1;
    for (let gx = startX; gx <= endX; gx += minorStep) {
      const sx = w / 2 + view.panX + gx * view.scale;
      const isMajor = Math.abs(gx % majorStep) < 1e-4;
      ctx.strokeStyle = sunlightMode
        ? isMajor
          ? 'rgba(148, 163, 184, 0.35)'
          : 'rgba(203, 213, 225, 0.25)'
        : isMajor
          ? 'rgba(148, 163, 184, 0.16)'
          : 'rgba(71, 85, 105, 0.11)';
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    for (let gy = startY; gy <= endY; gy += minorStep) {
      const sy = h / 2 + view.panY + gy * view.scale;
      const isMajor = Math.abs(gy % majorStep) < 1e-4;
      ctx.strokeStyle = sunlightMode
        ? isMajor
          ? 'rgba(148, 163, 184, 0.35)'
          : 'rgba(203, 213, 225, 0.25)'
        : isMajor
          ? 'rgba(148, 163, 184, 0.16)'
          : 'rgba(71, 85, 105, 0.11)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }

    // 2. Large Site Blueprint Image Underlay
    if (site.underlay && site.underlay.visible && underlayImg) {
      ctx.save();
      const center = worldToScreen({ x: site.underlay.offsetX, y: site.underlay.offsetY });
      ctx.translate(center.x, center.y);
      ctx.rotate(site.underlay.rotation);
      ctx.globalAlpha = site.underlay.opacity;
      const drawW = site.underlay.widthMeters * view.scale;
      const drawH = site.underlay.heightMeters * view.scale;
      ctx.drawImage(underlayImg, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    // 3. Large AutoCAD DXF Vector Background
    if (site.dxfLines && site.dxfLines.length > 0) {
      ctx.save();
      ctx.strokeStyle = sunlightMode ? 'rgba(51, 65, 85, 0.55)' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const seg of site.dxfLines) {
        const p1 = worldToScreen({ x: seg.x1, y: seg.y1 });
        const p2 = worldToScreen({ x: seg.x2, y: seg.y2 });
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3b. Manual Site Roads & Perimeter Fences
    for (const sp of visiblePaths) {
      if (sp.points.length < 2) continue;
      const isSelected = selection?.type === 'site_path' && selection.id === sp.id;
      const pts = sp.points.map(worldToScreen);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (sp.closed) ctx.closePath();

      if (sp.type === 'road') {
        const pxW = Math.max(6, sp.width * view.scale);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = pxW + 2;
        ctx.strokeStyle = isSelected ? '#3B82F6' : '#CBD5E1';
        ctx.stroke();
        ctx.lineWidth = pxW;
        ctx.strokeStyle = sunlightMode ? '#64748B' : '#334155';
        ctx.stroke();
        ctx.lineWidth = Math.max(1.2, pxW * 0.08);
        ctx.strokeStyle = '#FBBF24';
        ctx.setLineDash([8, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';
        ctx.lineWidth = isSelected ? 4 : 2.6;
        ctx.strokeStyle = isSelected ? '#3B82F6' : sunlightMode ? '#334155' : '#94A3B8';
        ctx.stroke();
        ctx.fillStyle = isSelected ? '#60A5FA' : '#E2E8F0';
        for (const p of pts) {
          ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
        }
      }
      ctx.restore();
    }

    // 4. Site Building / Warehouse Zones
    for (const zone of visibleZones) {
      if (zone.polygon.length < 3) continue;
      const isSelected = selection?.type === 'site_zone' && selection.id === zone.id;
      const pts = zone.polygon.map(worldToScreen);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();

      ctx.fillStyle = isSelected ? 'rgba(37, 99, 235, 0.28)' : `${zone.color}30`;
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.6 : 1.6;
      ctx.strokeStyle = isSelected ? '#3B82F6' : zone.color;
      ctx.stroke();

      // Building Code Pill + Area tag at centroid
      const cent = worldToScreen(polygonCentroid(zone.polygon));
      const badgeText = `${zone.code}`;
      ctx.font = 'bold 11px Inter, sans-serif';
      const tw = ctx.measureText(badgeText).width;
      const pillW = Math.max(30, tw + 12);
      const pillH = 19;

      ctx.fillStyle = isSelected ? '#2563EB' : sunlightMode ? '#0F172A' : '#1E293B';
      ctx.strokeStyle = isSelected ? '#93C5FD' : zone.color;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(cent.x - pillW / 2, cent.y - pillH / 2 - 4, pillW, pillH, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, cent.x, cent.y - 4);

      if (view.scale >= 2.2) {
        const subText = `${zone.plannedAreaM2.toFixed(0)} m²${zone.floorCount > 1 ? ` • ${zone.floorCount}T` : ''}`;
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = sunlightMode ? '#334155' : '#CBD5E1';
        ctx.fillText(subText, cent.x, cent.y + 13);
      }
      ctx.restore();
    }

    // 5. Cable Routes (Fiber Optic / Control / CAT6 / Power / HDPE)
    for (const route of visibleRoutes) {
      if (route.points.length < 2) continue;
      const spec = getCableRouteSpec(route.type);
      const isSelected = selection?.type === 'site_cable' && selection.id === route.id;
      const pts = route.points.map(worldToScreen);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (isSelected) {
        ctx.lineWidth = spec.strokeWidth + 4.5;
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
        ctx.stroke();
      }
      ctx.lineWidth = spec.strokeWidth;
      ctx.strokeStyle = spec.color;
      if (spec.dash) ctx.setLineDash(spec.dash);
      ctx.stroke();
      ctx.setLineDash([]);

      // Per-segment length labels when zoomed in or selected
      for (let i = 1; i < route.points.length; i++) {
        const segLen = distance2D(route.points[i - 1], route.points[i]);
        const p1 = pts[i - 1];
        const p2 = pts[i];
        const screenLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if ((isSelected || screenLen >= 58) && segLen >= 1) {
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          const lbl = `${segLen.toFixed(1)}m`;
          ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
          const lw = ctx.measureText(lbl).width + 8;
          ctx.fillStyle = sunlightMode ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.88)';
          ctx.strokeStyle = spec.color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(mx - lw / 2, my - 8, lw, 16, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = sunlightMode ? '#0F172A' : '#E2E8F0';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, mx, my);
        }
      }

      // Draggable vertex handles when selected
      if (isSelected) {
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#2563EB';
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 6. Camera FOV Cones (or Raycasted Visible + Blind-Spot Polygons when Blind-Spot Overlay is active)
    if (showBlindSpotOverlay) {
      const fovReport = analyzeSiteCctvCoverage(site, 36);
      for (const cam of fovReport.cameras) {
        if (cam.visiblePolygon.length >= 3) {
          ctx.save();
          ctx.beginPath();
          const p0 = worldToScreen(cam.visiblePolygon[0]);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < cam.visiblePolygon.length; i++) {
            const pi = worldToScreen(cam.visiblePolygon[i]);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
          ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
          ctx.lineWidth = 1.2;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        for (const w of cam.blindSpotWedges) {
          if (w.polygon.length < 3) continue;
          ctx.save();
          ctx.beginPath();
          const w0 = worldToScreen(w.polygon[0]);
          ctx.moveTo(w0.x, w0.y);
          for (let i = 1; i < w.polygon.length; i++) {
            const wi = worldToScreen(w.polygon[i]);
            ctx.lineTo(wi.x, wi.y);
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(244, 63, 94, 0.30)';
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
          ctx.lineWidth = 1;
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    } else if (siteShowFov) {
      for (const dev of visibleDevices) {
        if (dev.type !== 'bullet_camera' && dev.type !== 'dome_camera') continue;
        const spec = getInfraDeviceSpec(dev.type);
        const range = (dev.fovRange ?? spec.defaultFovRange ?? 24) * view.scale;
        const halfFov = (((dev.fovDeg ?? spec.defaultFovDeg ?? 70) * Math.PI) / 180) * 0.5;
        const pos = worldToScreen(dev.position);
        const isSel = selection?.type === 'site_device' && selection.id === dev.id;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        ctx.arc(pos.x, pos.y, range, dev.rotation - halfFov, dev.rotation + halfFov);
        ctx.closePath();
        ctx.fillStyle =
          dev.type === 'bullet_camera'
            ? isSel
              ? 'rgba(220, 38, 38, 0.26)'
              : 'rgba(220, 38, 38, 0.12)'
            : isSel
              ? 'rgba(14, 165, 233, 0.26)'
              : 'rgba(14, 165, 233, 0.12)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle =
          dev.type === 'bullet_camera' ? 'rgba(220,38,38,0.4)' : 'rgba(14,165,233,0.4)';
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. ELV Infrastructure Devices
    const devRadius = Math.max(6, Math.min(11, 5.5 + view.scale * 0.28));
    for (const dev of visibleDevices) {
      const pos = worldToScreen(dev.position);
      const isSelected = selection?.type === 'site_device' && selection.id === dev.id;
      drawCadDeviceSymbol(ctx, dev.type, pos.x, pos.y, devRadius, dev.rotation, isSelected);
      if (isSelected || view.scale >= 5.5) {
        ctx.save();
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = sunlightMode ? '#0F172A' : '#F8FAFC';
        ctx.fillText(dev.code, pos.x, pos.y + devRadius + 10);
        ctx.restore();
      }
    }

    // 8. Site Field Pins
    for (const pin of site.pins) {
      const pos = worldToScreen({ x: pin.position.x, y: pin.position.y });
      const isSel = selection?.type === 'pin' && selection.id === pin.id;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, isSel ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = '#F59E0B';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isSel ? '#FFFFFF' : '#78350F';
      ctx.stroke();
      ctx.restore();
    }

    // 9. Active Tool Live Previews
    if (activeTool === 'site_zone' && activeSiteZoneDrawMode === 'rect' && zoneDragStart && cursorWorld) {
      const p1 = worldToScreen(zoneDragStart);
      const p2 = worldToScreen(cursorWorld);
      const rx = Math.min(p1.x, p2.x);
      const ry = Math.min(p1.y, p2.y);
      const rw = Math.abs(p2.x - p1.x);
      const rh = Math.abs(p2.y - p1.y);
      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      const wm = Math.abs(cursorWorld.x - zoneDragStart.x);
      const dm = Math.abs(cursorWorld.y - zoneDragStart.y);
      const lbl = `${wm.toFixed(1)}m × ${dm.toFixed(1)}m (${(wm * dm).toFixed(0)} m²)`;
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, rx + rw / 2, ry - 10);
      ctx.restore();
    }

    if (activeTool === 'site_zone' && activeSiteZoneDrawMode === 'polygon' && zonePolyDraft.length > 0) {
      const previewPts = cursorWorld ? [...zonePolyDraft, cursorWorld] : zonePolyDraft;
      const scrPts = previewPts.map(worldToScreen);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(scrPts[0].x, scrPts[0].y);
      for (let i = 1; i < scrPts.length; i++) ctx.lineTo(scrPts[i].x, scrPts[i].y);
      if (scrPts.length >= 3) ctx.closePath();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const sp of scrPts) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ECFDF5';
        ctx.fill();
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (previewPts.length >= 3) {
        const estArea = polygonArea(previewPts);
        const c = worldToScreen(polygonCentroid(previewPts));
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#34D399';
        ctx.textAlign = 'center';
        ctx.fillText(`DT: ${estArea.toFixed(1)} m²`, c.x, c.y);
      }
      ctx.restore();
    }

    if ((activeTool === 'site_road' || activeTool === 'site_fence') && pathDraftPoints.length > 0) {
      const previewPts = cursorWorld ? [...pathDraftPoints, cursorWorld] : pathDraftPoints;
      const scrPts = previewPts.map(worldToScreen);
      const isRoad = activeTool === 'site_road';
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(scrPts[0].x, scrPts[0].y);
      for (let i = 1; i < scrPts.length; i++) ctx.lineTo(scrPts[i].x, scrPts[i].y);
      ctx.lineWidth = isRoad ? Math.max(6, roadWidthDraft * view.scale) : 3;
      ctx.strokeStyle = isRoad ? 'rgba(71, 85, 105, 0.72)' : '#F59E0B';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      if (isRoad) {
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#FBBF24';
        ctx.setLineDash([7, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const sp of scrPts) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = isRoad ? '#38BDF8' : '#F59E0B';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const totalM = polylineLength(previewPts);
      const last = scrPts[scrPts.length - 1];
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = isRoad ? '#FDE68A' : '#FBBF24';
      ctx.textAlign = 'left';
      ctx.fillText(
        isRoad ? `Đường rộng ${roadWidthDraft}m • Dài ${totalM.toFixed(1)}m` : `Tường rào: ${totalM.toFixed(1)}m`,
        last.x + 12,
        last.y - 10
      );
      ctx.restore();
    }

    if (activeTool === 'site_cable' && cableDraftPoints.length > 0) {
      const spec = getCableRouteSpec(activeSiteCableType);
      const previewPts = cursorWorld ? [...cableDraftPoints, cursorWorld] : cableDraftPoints;
      const scrPts = previewPts.map(worldToScreen);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(scrPts[0].x, scrPts[0].y);
      for (let i = 1; i < scrPts.length; i++) ctx.lineTo(scrPts[i].x, scrPts[i].y);
      ctx.lineWidth = spec.strokeWidth + 0.5;
      ctx.strokeStyle = spec.color;
      ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const sp of scrPts) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = spec.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const totalM = polylineLength(previewPts);
      const last = scrPts[scrPts.length - 1];
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#38BDF8';
      ctx.textAlign = 'left';
      ctx.fillText(`Tổng tuyến: ${totalM.toFixed(1)} m`, last.x + 12, last.y - 10);
      ctx.restore();
    }

    if (activeTool === 'site_device' && cursorWorld) {
      const pos = worldToScreen(cursorWorld);
      ctx.save();
      ctx.globalAlpha = 0.85;
      drawCadDeviceSymbol(ctx, activeSiteDeviceType, pos.x, pos.y, devRadius + 1, siteDeviceRotation, true);
      ctx.restore();
    }

    if (activeTool === 'measure' && measurePts) {
      const p1 = worldToScreen(measurePts.a);
      const p2 = worldToScreen(measurePts.b ?? cursorWorld ?? measurePts.a);
      const distM = distance2D(measurePts.a, measurePts.b ?? cursorWorld ?? measurePts.a);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      const txt = `${distM.toFixed(2)} m`;
      const tw = ctx.measureText(txt).width + 12;
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.roundRect(midX - tw / 2, midY - 10, tw, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, midX, midY);
      ctx.restore();
    }

    if (siteUnderlayCalibrating && calPts) {
      const p1 = worldToScreen(calPts.a);
      const p2 = worldToScreen(calPts.b ?? cursorWorld ?? calPts.a);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 3;
      ctx.stroke();
      for (const sp of [p1, p2]) {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#10B981';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }
  });

  // Pointer handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const scr = getPointerScreen(e);
    const rawWorld = screenToWorld(scr.x, scr.y);

    // Middle-click or Pan tool
    if (e.button === 1 || activeTool === 'pan') {
      e.currentTarget.setPointerCapture(e.pointerId);
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origPanX: view.panX,
        origPanY: view.panY,
      };
      return;
    }

    if (e.button !== 0) return;

    // 2-Point Site Scale Calibration
    if (siteUnderlayCalibrating) {
      if (!calPts || calPts.b) {
        setCalPts({ a: rawWorld });
      } else {
        setCalPts({ a: calPts.a, b: rawWorld });
      }
      return;
    }

    if (activeTool === 'measure') {
      if (!measurePts || measurePts.b) setMeasurePts({ a: rawWorld });
      else setMeasurePts({ a: measurePts.a, b: rawWorld });
      return;
    }

    if (activeTool === 'pin') {
      addSitePin({ x: rawWorld.x, y: rawWorld.y, z: 1.5 });
      return;
    }

    if (activeTool === 'site_zone') {
      if (activeSiteZoneDrawMode === 'polygon') {
        const prevAnchor = zonePolyDraft[zonePolyDraft.length - 1];
        const { pt } = snapSitePoint(rawWorld, prevAnchor);
        if (zonePolyDraft.length >= 3 && distance2D(pt, zonePolyDraft[0]) <= Math.max(1.2, 16 / view.scale)) {
          addSiteZonePolygon(zonePolyDraft, { group: activeSiteZoneGroup });
          setZonePolyDraft([]);
          return;
        }
        setZonePolyDraft((prev) => [...prev, pt]);
        return;
      }
      const { pt } = snapSitePoint(rawWorld);
      e.currentTarget.setPointerCapture(e.pointerId);
      setZoneDragStart(pt);
      return;
    }

    if (activeTool === 'site_road' || activeTool === 'site_fence') {
      const prevAnchor = pathDraftPoints[pathDraftPoints.length - 1];
      const { pt } = snapSitePoint(rawWorld, prevAnchor);
      if (
        activeTool === 'site_fence' &&
        pathDraftPoints.length >= 3 &&
        distance2D(pt, pathDraftPoints[0]) <= Math.max(1.4, 18 / view.scale)
      ) {
        addSitePath('fence', pathDraftPoints, { closed: true });
        setPathDraftPoints([]);
        return;
      }
      setPathDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (activeTool === 'site_device') {
      const { pt } = snapSitePoint(rawWorld);
      addSiteDevice(activeSiteDeviceType, pt, siteDeviceRotation);
      return;
    }

    if (activeTool === 'site_cable') {
      const prevAnchor = cableDraftPoints[cableDraftPoints.length - 1];
      const { pt } = snapSitePoint(rawWorld, prevAnchor);
      setCableDraftPoints((prev) => [...prev, pt]);
      return;
    }

    // Select & Drag
    const hit = hitTestSite(rawWorld);
    if (!hit) {
      setSelection(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origPanX: view.panX,
        origPanY: view.panY,
      };
      return;
    }

    if (hit.type === 'cable_vertex') {
      pushHistorySnapshot();
      e.currentTarget.setPointerCapture(e.pointerId);
      itemDragRef.current = { kind: 'cable_vertex', id: hit.id, vertexIdx: hit.vertexIdx };
      return;
    }

    setSelection({ type: hit.type, id: hit.id });

    if (hit.type === 'site_device') {
      const dev = visibleDevices.find((d) => d.id === hit.id);
      if (dev) {
        pushHistorySnapshot();
        e.currentTarget.setPointerCapture(e.pointerId);
        itemDragRef.current = {
          kind: 'device',
          id: dev.id,
          startWorld: rawWorld,
          origPos: { ...dev.position },
        };
      }
    } else if (hit.type === 'site_zone') {
      pushHistorySnapshot();
      e.currentTarget.setPointerCapture(e.pointerId);
      itemDragRef.current = { kind: 'zone', id: hit.id, lastWorld: rawWorld };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const scr = getPointerScreen(e);
    const rawWorld = screenToWorld(scr.x, scr.y);

    const panDrag = panDragRef.current;
    if (panDrag) {
      const nextPanX = panDrag.origPanX + (e.clientX - panDrag.startX);
      const nextPanY = panDrag.origPanY + (e.clientY - panDrag.startY);
      setView((v) => ({
        ...v,
        panX: nextPanX,
        panY: nextPanY,
      }));
      return;
    }

    const drag = itemDragRef.current;
    if (drag) {
      if (drag.kind === 'device') {
        const dx = rawWorld.x - drag.startWorld.x;
        const dy = rawWorld.y - drag.startWorld.y;
        updateSiteDevice(
          drag.id,
          { position: { x: roundToMm(drag.origPos.x + dx), y: roundToMm(drag.origPos.y + dy) } },
          { skipHistory: true }
        );
      } else if (drag.kind === 'zone') {
        const dx = rawWorld.x - drag.lastWorld.x;
        const dy = rawWorld.y - drag.lastWorld.y;
        drag.lastWorld = rawWorld;
        moveSiteZone(drag.id, dx, dy, { skipHistory: true });
      } else if (drag.kind === 'cable_vertex') {
        const { pt } = snapSitePoint(rawWorld);
        moveSiteCableVertex(drag.id, drag.vertexIdx, pt, { skipHistory: true });
      }
      return;
    }

    const anchor =
      activeTool === 'site_cable'
        ? cableDraftPoints[cableDraftPoints.length - 1]
        : activeTool === 'site_road' || activeTool === 'site_fence'
          ? pathDraftPoints[pathDraftPoints.length - 1]
          : activeTool === 'site_zone'
            ? activeSiteZoneDrawMode === 'polygon'
              ? zonePolyDraft[zonePolyDraft.length - 1]
              : zoneDragStart ?? undefined
            : undefined;
    const { pt, label } = snapSitePoint(rawWorld, anchor);
    setCursorWorld(pt);
    setSnapLabel(label);
  };

  const handlePointerUp = () => {
    if (zoneDragStart && cursorWorld) {
      addSiteZoneRect(zoneDragStart, cursorWorld, { group: activeSiteZoneGroup });
      setZoneDragStart(null);
    }
    panDragRef.current = null;
    itemDragRef.current = null;
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeTool === 'site_zone' && activeSiteZoneDrawMode === 'polygon' && zonePolyDraft.length >= 3) {
      addSiteZonePolygon(zonePolyDraft, { group: activeSiteZoneGroup });
      setZonePolyDraft([]);
      return;
    }
    if (activeTool === 'site_road' && pathDraftPoints.length >= 2) {
      addSitePath('road', pathDraftPoints, { width: roadWidthDraft, closed: false });
      setPathDraftPoints([]);
      return;
    }
    if (activeTool === 'site_fence' && pathDraftPoints.length >= 2) {
      addSitePath('fence', pathDraftPoints, { closed: pathDraftPoints.length >= 3 });
      setPathDraftPoints([]);
      return;
    }
    if (activeTool === 'site_cable' && cableDraftPoints.length >= 2) {
      addSiteCableRoute(activeSiteCableType, cableDraftPoints);
      setCableDraftPoints([]);
      return;
    }
    if (activeTool === 'select') {
      const scr = getPointerScreen(e);
      const rawWorld = screenToWorld(scr.x, scr.y);
      const hit = hitTestSite(rawWorld);
      if (hit?.type === 'site_zone') {
        openZoneBuildingDetail(hit.id);
      }
    }
  };

  // Compute clean graphic scale bar length (e.g. 5m, 10m, 25m, 50m, 100m)
  const scaleBarMeters = useMemo(() => {
    const targetMeters = 110 / Math.max(0.5, view.scale);
    const niceSteps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
    return niceSteps.find((s) => s >= targetMeters) ?? 500;
  }, [view.scale]);
  const scaleBarPx = Math.round(scaleBarMeters * view.scale);

  const isSiteEmpty =
    !site.underlay &&
    (site.dxfLines?.length ?? 0) === 0 &&
    site.zones.length === 0 &&
    (site.paths?.length ?? 0) === 0 &&
    site.devices.length === 0 &&
    site.routes.length === 0;

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden bg-surface-canvas select-none"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          if (zonePolyDraft.length >= 3) {
            addSiteZonePolygon(zonePolyDraft, { group: activeSiteZoneGroup });
            setZonePolyDraft([]);
          } else if (zonePolyDraft.length > 0) {
            setZonePolyDraft([]);
          } else if (pathDraftPoints.length >= 2) {
            if (activeTool === 'site_road') {
              addSitePath('road', pathDraftPoints, { width: roadWidthDraft, closed: false });
            } else if (activeTool === 'site_fence') {
              addSitePath('fence', pathDraftPoints, { closed: pathDraftPoints.length >= 3 });
            }
            setPathDraftPoints([]);
          } else if (pathDraftPoints.length > 0) {
            setPathDraftPoints([]);
          } else if (cableDraftPoints.length >= 2) {
            addSiteCableRoute(activeSiteCableType, cableDraftPoints);
            setCableDraftPoints([]);
          } else if (cableDraftPoints.length > 0) {
            setCableDraftPoints([]);
          }
        }}
        className={`w-full h-full block touch-none ${
          activeTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : activeTool === 'select'
              ? 'cursor-default'
              : 'cursor-crosshair'
        }`}
      />

      {/* Top-Left Contextual Status & Quick Controls */}
      <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          <div className="px-2.5 py-1 rounded-lg bg-surface-panel/92 border border-surface-border backdrop-blur-md text-[11px] font-semibold text-ink-primary flex items-center gap-1.5 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>2D Tổng mặt bằng</span>
            <span className="text-ink-muted">•</span>
            <span className="font-mono text-[10px] text-ink-secondary">
              {site.zones.length} hạng mục • {site.devices.length} thiết bị • {site.routes.length} tuyến cáp
            </span>
          </div>

          {activeTool === 'site_zone' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-surface-panel/95 border border-brand-500/40 shadow-sm">
                <button
                  type="button"
                  onClick={() => setActiveSiteZoneDrawMode('rect')}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-bold flex items-center gap-1 cursor-pointer ${
                    activeSiteZoneDrawMode === 'rect'
                      ? 'bg-brand-600 text-white'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Square className="w-3 h-3" />
                  <span>Chữ nhật</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSiteZoneDrawMode('polygon')}
                  className={`h-6 px-2 rounded-md text-[10.5px] font-bold flex items-center gap-1 cursor-pointer ${
                    activeSiteZoneDrawMode === 'polygon'
                      ? 'bg-emerald-600 text-white'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Pentagon className="w-3 h-3" />
                  <span>Đa giác tự do</span>
                </button>
              </div>
              <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-panel/95 border border-brand-500/40 shadow-sm">
                <span className="text-[10px] font-semibold text-ink-muted">Nhóm:</span>
                <select
                  value={activeSiteZoneGroup}
                  onChange={(e) => setActiveSiteZoneGroup(e.target.value as typeof activeSiteZoneGroup)}
                  className="bg-transparent text-[11px] font-bold text-brand-400 focus:outline-none cursor-pointer"
                >
                  {SITE_BUILDING_GROUPS.map((g) => (
                    <option key={g.id} value={g.id} className="bg-surface-panel text-ink-primary">
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              {activeSiteZoneDrawMode === 'polygon' && zonePolyDraft.length > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold shadow-sm">
                  <span>{zonePolyDraft.length} góc</span>
                  {zonePolyDraft.length >= 3 && (
                    <button
                      type="button"
                      onClick={() => {
                        addSiteZonePolygon(zonePolyDraft, { group: activeSiteZoneGroup });
                        setZonePolyDraft([]);
                      }}
                      className="px-2 py-0.5 rounded bg-white text-emerald-700 hover:bg-emerald-50 cursor-pointer flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" /> Dựng khối
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setZonePolyDraft([])}
                    className="px-1.5 py-0.5 rounded bg-emerald-800 hover:bg-emerald-900 cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTool === 'site_road' && (
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-panel/95 border border-amber-500/40 shadow-sm">
                <span className="text-[10px] font-semibold text-ink-muted">Rộng đường:</span>
                <select
                  value={roadWidthDraft}
                  onChange={(e) => setRoadWidthDraft(Number(e.target.value))}
                  className="bg-transparent text-[11px] font-mono font-bold text-amber-400 focus:outline-none cursor-pointer"
                >
                  {[4, 6, 8, 10, 12].map((w) => (
                    <option key={w} value={w} className="bg-surface-panel text-ink-primary">
                      {w} m
                    </option>
                  ))}
                </select>
              </div>
              {pathDraftPoints.length > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold shadow-sm">
                  <span>{pathDraftPoints.length} điểm</span>
                  {pathDraftPoints.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        addSitePath('road', pathDraftPoints, { width: roadWidthDraft, closed: false });
                        setPathDraftPoints([]);
                      }}
                      className="px-2 py-0.5 rounded bg-white text-amber-800 cursor-pointer flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" /> Xong
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPathDraftPoints([])}
                    className="px-1.5 py-0.5 rounded bg-amber-800 cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTool === 'site_fence' && (
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-1 rounded-lg bg-surface-panel/95 border border-slate-500/40 text-[10.5px] font-semibold text-ink-secondary shadow-sm">
                Chạm từng góc để vẽ tường rào / ranh giới khu
              </span>
              {pathDraftPoints.length > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-bold shadow-sm">
                  <span>{pathDraftPoints.length} góc</span>
                  {pathDraftPoints.length >= 3 && (
                    <button
                      type="button"
                      onClick={() => {
                        addSitePath('fence', pathDraftPoints, { closed: true });
                        setPathDraftPoints([]);
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 cursor-pointer flex items-center gap-1"
                    >
                      <Check className="w-3 h-3" /> Khép kín
                    </button>
                  )}
                  {pathDraftPoints.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        addSitePath('fence', pathDraftPoints, { closed: false });
                        setPathDraftPoints([]);
                      }}
                      className="px-2 py-0.5 rounded bg-white text-slate-900 cursor-pointer"
                    >
                      Hở
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPathDraftPoints([])}
                    className="px-1.5 py-0.5 rounded bg-slate-900 cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTool === 'site_device' && (
            <button
              type="button"
              onClick={rotateSiteDevicePlacement}
              className="h-7 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shadow-sm"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>
                Xoay 45° ({Math.round(((siteDeviceRotation * 180) / Math.PI + 360) % 360)}°)
              </span>
            </button>
          )}

          {activeTool === 'site_cable' && cableDraftPoints.length > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-bold shadow-sm">
              <span>{cableDraftPoints.length} điểm</span>
              {cableDraftPoints.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    addSiteCableRoute(activeSiteCableType, cableDraftPoints);
                    setCableDraftPoints([]);
                  }}
                  className="px-2 py-0.5 rounded bg-white text-brand-700 hover:bg-brand-50 cursor-pointer flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> Xong
                </button>
              )}
              <button
                type="button"
                onClick={() => setCableDraftPoints([])}
                className="px-1.5 py-0.5 rounded bg-brand-800 hover:bg-brand-900 cursor-pointer"
              >
                Hủy
              </button>
            </div>
          )}

          {snapLabel && (
            <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold shadow">
              {snapLabel}
            </span>
          )}
        </div>

        {/* Top-Right North Arrow & Quick Overlays */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleSiteShowFov}
            title="Bật/tắt vùng quét Camera (FOV)"
            className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-md ${
              siteShowFov
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                : 'bg-surface-panel/90 border-surface-border text-ink-muted'
            }`}
          >
            {siteShowFov ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Vùng Cam</span>
          </button>
          <button
            type="button"
            onClick={toggleSiteShowLegend}
            title="Hiện/ẩn Bảng chú giải ký hiệu"
            className={`h-7 px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-md ${
              siteShowLegend
                ? 'bg-brand-600/15 border-brand-500/40 text-brand-400'
                : 'bg-surface-panel/90 border-surface-border text-ink-muted'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Ghi chú</span>
          </button>
          <div className="w-7 h-7 rounded-lg bg-surface-panel/90 border border-surface-border flex items-center justify-center text-[10px] font-bold text-ink-primary" title="Hướng Bắc (B)">
            <Compass className="w-3.5 h-3.5 text-brand-400" />
          </div>
        </div>
      </div>

      {/* 2-Point Scale Bar Calibration Floating Pill */}
      {siteUnderlayCalibrating && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 px-3.5 py-2.5 rounded-xl bg-emerald-950/95 border border-emerald-500/60 shadow-xl flex flex-wrap items-center gap-2 text-xs text-white backdrop-blur-md">
          <Ruler className="w-4 h-4 text-emerald-400 shrink-0" />
          {!calPts ? (
            <span>Bước 1/2: Chạm điểm đầu thanh tỷ lệ (vd: mốc 0m trên bản vẽ)</span>
          ) : !calPts.b ? (
            <span>Bước 2/2: Chạm điểm cuối thanh tỷ lệ (vd: mốc 50m trên bản vẽ)</span>
          ) : (
            <>
              <span>Khoảng cách thực (mét):</span>
              <input
                type="number"
                min={1}
                max={2000}
                step={1}
                value={calRealDistInput}
                onChange={(e) => setCalRealDistInput(e.target.value)}
                className="w-20 h-7 px-2 rounded bg-slate-900 border border-emerald-400 text-xs font-mono font-bold text-white"
              />
              <button
                type="button"
                onClick={() => {
                  const realM = parseFloat(calRealDistInput);
                  if (!Number.isFinite(realM) || realM <= 0) {
                    showToast('Nhập số mét thực tế hợp lệ (> 0)');
                    return;
                  }
                  const measured = distance2D(calPts.a, calPts.b!);
                  calibrateSiteUnderlayScale(measured, realM);
                  setCalPts(null);
                }}
                className="h-7 px-2.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer"
              >
                Áp dụng
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setSiteUnderlayCalibrating(false);
              setCalPts(null);
            }}
            className="p-1 rounded hover:bg-white/15 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Floating CAD Legend (GHI CHÚ) Card matching K61 style */}
      {siteShowLegend && (
        <div className="hidden xl:block absolute top-12 right-2.5 w-56 rounded-xl bg-surface-panel/92 border border-surface-border backdrop-blur-md p-2.5 shadow-lg pointer-events-auto space-y-1.5 max-h-[60%] overflow-y-auto">
          <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted flex items-center justify-between">
            <span>Ghi chú ký hiệu</span>
            <button
              type="button"
              onClick={toggleSiteShowLegend}
              className="text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-1">
            {INFRA_DEVICE_CATALOG.map((d) => (
              <div key={d.id} className="flex items-center gap-1.5 text-[10px] text-ink-secondary">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0 border border-white/30"
                  style={{ backgroundColor: d.color }}
                />
                <span className="truncate">{d.name}</span>
              </div>
            ))}
          </div>
          <div className="h-px bg-surface-border my-1" />
          <div className="space-y-1">
            {CABLE_ROUTE_CATALOG.slice(0, 3).map((c) => (
              <div key={c.id} className="flex items-center gap-1.5 text-[10px] text-ink-secondary">
                <span
                  className="w-4 h-0.5 shrink-0 rounded-full"
                  style={{ backgroundColor: c.color }}
                />
                <span className="truncate">{c.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Onboarding Empty State for Site Masterplan */}
      {isSiteEmpty && !onboardingDismissed && (
        <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto relative max-w-md w-full rounded-2xl border border-brand-500/40 bg-surface-panel/95 backdrop-blur-md shadow-2xl p-5 space-y-3.5 text-center">
            <button
              type="button"
              onClick={() => setOnboardingDismissed(true)}
              className="absolute top-3 right-3 p-1 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="w-12 h-12 mx-auto rounded-2xl bg-brand-600/15 border border-brand-500/35 flex items-center justify-center">
              <Building2 className="w-6 h-6 text-brand-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink-primary">
                Tổng mặt bằng Khu vực & Hạ tầng truyền dẫn
              </h3>
              <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                Quản lý nhiều nhà kho/hạng mục trên cùng mặt bằng lớn (100m–1000m), vẽ tuyến cáp quang/CAT6 tự tính mét, đặt camera/tủ rack/hố ga và bấm đúp vào từng nhà kho để thiết kế 2D/3D chi tiết bên trong.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSiteUnderlayModalOpen(true)}
                className="h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Tải Ảnh / .DWG / .DXF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  createBlankManualSite({ width: 120, depth: 80 });
                }}
                className="h-9 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Hammer className="w-4 h-4" />
                <span>Tự xây dựng thủ công</span>
              </button>
            </div>
            <div className="flex items-center justify-center gap-3 pt-0.5">
              <button
                type="button"
                onClick={loadSampleCompoundProject}
                className="text-[11px] font-semibold text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Mở Phân khu mẫu K61</span>
              </button>
              <span className="text-ink-muted text-[10px]">•</span>
              <button
                type="button"
                onClick={() => {
                  setOnboardingDismissed(true);
                  setActiveTool('site_zone');
                }}
                className="text-[11px] font-semibold text-brand-400 hover:underline cursor-pointer"
              >
                Vẽ tự do trên lưới trống →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Bar: Graphic Scale Bar (left) + Zoom & Snap HUD (center) */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-end justify-between gap-2 pointer-events-none">
        {/* Graphic Scale Bar (like 0 — 25m — 50m on K61 drawing) */}
        <div className="pointer-events-auto px-2.5 py-1.5 rounded-lg bg-surface-panel/90 border border-surface-border backdrop-blur-md">
          <div className="flex items-center justify-between text-[9px] font-mono font-bold text-ink-secondary mb-0.5">
            <span>0</span>
            <span>{scaleBarMeters / 2}m</span>
            <span>{scaleBarMeters}m</span>
          </div>
          <div
            style={{ width: `${Math.max(48, Math.min(180, scaleBarPx))}px` }}
            className="h-1.5 flex rounded-xs overflow-hidden border border-ink-secondary/60"
          >
            <div className="w-1/2 bg-ink-primary" />
            <div className="w-1/2 bg-transparent" />
          </div>
        </div>

        {/* Zoom / Ortho / Snap Controls */}
        <div className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-xl bg-surface-panel/92 border border-surface-border backdrop-blur-md shadow-sm">
          <button
            type="button"
            onClick={toggleOrthoSnap}
            className={`h-7 px-2 rounded-lg text-[11px] font-semibold cursor-pointer ${
              orthoSnap ? 'bg-brand-600 text-white' : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            90°
          </button>
          <button
            type="button"
            onClick={toggleGridSnap}
            className={`h-7 px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              gridSnap ? 'bg-emerald-600 text-white' : 'text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Bắt điểm</span>
          </button>
          <div className="w-px h-4 bg-surface-border mx-0.5" />
          <button
            type="button"
            onClick={() => setView((v) => ({ ...v, scale: Math.max(0.6, v.scale * 0.78) }))}
            className="h-7 w-7 rounded-lg flex items-center justify-center text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setView((v) => ({ ...v, scale: Math.min(140, v.scale * 1.28) }))}
            className="h-7 w-7 rounded-lg flex items-center justify-center text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToSite}
            title="Thu gọn toàn bộ Tổng mặt bằng"
            className="h-7 w-7 rounded-lg flex items-center justify-center text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
