import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  Compass,
  Crosshair,
  FolderOpen,
  Magnet,
  Maximize2,
  ScanLine,
  Square,
  ZoomIn,
  ZoomOut,
  Check,
  X,
} from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  applyOrthoSnap,
  distance2D,
  polygonArea,
  polygonCentroid,
  projectPointOntoWall,
  snapPoint,
  wallAngle,
  wallLength,
} from '../core/geometry/geometryEngine';
import type { OpeningElement, Point2D, SitePin, WallElement } from '../core/schema/kuboSchema';

const PIN_COLOR_MAP: Record<SitePin['category'], string> = {
  mep_electric: '#F59E0B',
  mep_plumbing: '#0EA5E9',
  defect: '#F43F5E',
  note: '#8B5CF6',
  photo: '#10B981',
};

function formatDim(meters: number, unit: 'm' | 'mm'): string {
  return unit === 'mm' ? `${Math.round(meters * 1000)} mm` : `${meters.toFixed(2)} m`;
}

export const Canvas2D: React.FC = () => {
  const {
    project,
    activeTool,
    setActiveTool,
    selection,
    setSelection,
    orthoSnap,
    toggleOrthoSnap,
    gridSnap,
    toggleGridSnap,
    defaultWallThickness,
    setDefaultWallThickness,
    sunlightMode,
    addWall,
    addRectangularRoom,
    updateWall,
    addOpening,
    addPin,
    setMobileSheetOpen,
    setScanModalOpen,
    setProjectModalMode,
    setLaserPanelOpen,
  } = useKuboStore();

  const floor = project.floors[0];
  const svgRef = useRef<SVGSVGElement>(null);

  // Camera state: pan (meters) and scale (pixels per meter)
  const [scale, setScale] = useState(58);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [viewSize, setViewSize] = useState({ width: 800, height: 600 });

  // Interactive drafting states
  const [drawStart, setDrawStart] = useState<Point2D | null>(null);
  const [roomStart, setRoomStart] = useState<Point2D | null>(null);
  const [measurePts, setMeasurePts] = useState<{ start: Point2D; end: Point2D | null } | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [snapKind, setSnapKind] = useState<'endpoint' | 'wall' | 'grid'>('grid');

  // Panning state
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef<{ clientX: number; clientY: number; startPan: Point2D } | null>(null);

  // Dragging wall endpoint in Select mode
  const [draggingHandle, setDraggingHandle] = useState<{
    wallId: string;
    endpoint: 'start' | 'end';
  } | null>(null);

  // Hover preview for Door/Window placement
  const [openingPreview, setOpeningPreview] = useState<{
    wall: WallElement;
    offset: number;
    projected: Point2D;
  } | null>(null);

  // Track SVG container size cleanly and auto-fit on initial measure
  const hasAutoFitRef = useRef(false);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setViewSize({ width, height });
          if (!hasAutoFitRef.current && floor.walls.length > 0) {
            hasAutoFitRef.current = true;
            let minX = Infinity;
            let maxX = -Infinity;
            let minY = Infinity;
            let maxY = -Infinity;
            for (const w of floor.walls) {
              minX = Math.min(minX, w.start.x, w.end.x);
              maxX = Math.max(maxX, w.start.x, w.end.x);
              minY = Math.min(minY, w.start.y, w.end.y);
              maxY = Math.max(maxY, w.start.y, w.end.y);
            }
            const spanX = Math.max(2, maxX - minX + 3.2);
            const spanY = Math.max(2, maxY - minY + 3.2);
            const nextScale = Math.max(22, Math.min(95, Math.min(width / spanX, height / spanY)));
            setScale(nextScale);
            setPan({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
          }
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [floor.walls]);

  // Auto-fit 2D view cleanly whenever a newly scanned or loaded floor replaces the walls
  const firstWallId = floor.walls[0]?.id ?? '';
  useEffect(() => {
    if (!firstWallId || viewSize.width <= 0 || viewSize.height <= 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of floor.walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    const spanX = Math.max(2, maxX - minX + 3.2);
    const spanY = Math.max(2, maxY - minY + 3.2);
    const nextScale = Math.max(22, Math.min(95, Math.min(viewSize.width / spanX, viewSize.height / spanY)));
    setScale(nextScale);
    setPan({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstWallId]);

  // Cancel active drafting chains on Escape or tool change
  useEffect(() => {
    setDrawStart(null);
    setRoomStart(null);
    setMeasurePts(null);
    setOpeningPreview(null);
  }, [activeTool]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawStart(null);
        setRoomStart(null);
        setMeasurePts(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const worldToScreen = (p: Point2D): Point2D => ({
    x: viewSize.width / 2 + (p.x + pan.x) * scale,
    y: viewSize.height / 2 + (p.y + pan.y) * scale,
  });

  const screenToWorld = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - viewSize.width / 2) / scale - pan.x,
      y: (sy - viewSize.height / 2) / scale - pan.y,
    };
  };

  const fitToView = () => {
    if (floor.walls.length === 0) {
      setPan({ x: 0, y: 0 });
      setScale(58);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const w of floor.walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    const spanX = Math.max(2, maxX - minX + 2.5);
    const spanY = Math.max(2, maxY - minY + 2.5);
    const nextScale = Math.max(24, Math.min(110, Math.min(viewSize.width / spanX, viewSize.height / spanY)));
    setScale(nextScale);
    setPan({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 });
  };

  const computeSnappedWorld = (raw: Point2D, anchor?: Point2D | null): { point: Point2D; kind: 'endpoint' | 'wall' | 'grid' } => {
    const base = anchor ? applyOrthoSnap(anchor, raw, orthoSnap) : raw;
    if (!gridSnap) return { point: base, kind: 'grid' };
    const res = snapPoint(base, floor.walls, 0.1, 0.28);
    // Re-apply ortho if only grid-snapped while drawing
    if (anchor && res.snappedTo === 'grid') {
      return { point: applyOrthoSnap(anchor, res.point, orthoSnap), kind: 'grid' };
    }
    return { point: res.point, kind: res.snappedTo };
  };

  const findNearestWallForOpening = (worldPt: Point2D) => {
    let best: { wall: WallElement; offset: number; projected: Point2D; dist: number } | null = null;
    for (const w of floor.walls) {
      const proj = projectPointOntoWall(worldPt, w);
      if (proj && proj.distance < 0.55) {
        if (!best || proj.distance < best.dist) {
          best = { wall: w, offset: proj.offsetFromStart, projected: proj.projected, dist: proj.distance };
        }
      }
    }
    return best;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setScale((prev) => Math.max(20, Math.min(180, prev * factor)));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Dedicated Pan tool OR middle mouse OR Shift+click => pan canvas anywhere
    if (activeTool === 'pan' || e.button === 1 || (e.button === 0 && e.shiftKey)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panOriginRef.current = { clientX: e.clientX, clientY: e.clientY, startPan: pan };
      return;
    }

    // Right click cancels active drawing chain
    if (e.button === 2) {
      setDrawStart(null);
      setRoomStart(null);
      setMeasurePts(null);
      return;
    }

    const raw = screenToWorld(e.clientX, e.clientY);

    if (activeTool === 'wall') {
      const { point } = computeSnappedWorld(raw, drawStart);
      if (!drawStart) {
        setDrawStart(point);
      } else {
        const created = addWall(drawStart, point, 'manual');
        if (created) {
          setDrawStart(created.end);
        }
      }
      return;
    }

    if (activeTool === 'room') {
      const { point } = computeSnappedWorld(raw, null);
      if (!roomStart) {
        setRoomStart(point);
      } else {
        addRectangularRoom(roomStart, point);
        setRoomStart(null);
      }
      return;
    }

    if (activeTool === 'measure') {
      const { point } = computeSnappedWorld(raw, measurePts && !measurePts.end ? measurePts.start : null);
      if (!measurePts || measurePts.end) {
        setMeasurePts({ start: point, end: null });
      } else {
        setMeasurePts({ start: measurePts.start, end: point });
      }
      return;
    }

    if (activeTool === 'door' || activeTool === 'window') {
      const target = findNearestWallForOpening(raw);
      if (target) {
        addOpening(target.wall.id, activeTool, target.offset);
      }
      return;
    }

    if (activeTool === 'pin') {
      const { point } = computeSnappedWorld(raw, null);
      addPin({ x: point.x, y: point.y, z: 1.5 }, 'note');
      return;
    }

    // In select mode: clicking empty canvas initiates pan
    if (activeTool === 'select' && (e.target as SVGElement).dataset?.canvasBg === 'true') {
      setSelection(null);
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panOriginRef.current = { clientX: e.clientX, clientY: e.clientY, startPan: pan };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning && panOriginRef.current) {
      const dx = (e.clientX - panOriginRef.current.clientX) / scale;
      const dy = (e.clientY - panOriginRef.current.clientY) / scale;
      setPan({
        x: panOriginRef.current.startPan.x + dx,
        y: panOriginRef.current.startPan.y + dy,
      });
      return;
    }

    const raw = screenToWorld(e.clientX, e.clientY);

    if (draggingHandle) {
      const otherWalls = floor.walls.filter((w) => w.id !== draggingHandle.wallId);
      const wall = floor.walls.find((w) => w.id === draggingHandle.wallId);
      const anchor = wall
        ? draggingHandle.endpoint === 'start'
          ? wall.end
          : wall.start
        : null;
      const orthoRaw = anchor ? applyOrthoSnap(anchor, raw, orthoSnap) : raw;
      const snapped = snapPoint(orthoRaw, otherWalls, 0.1, 0.25);
      updateWall(draggingHandle.wallId, {
        [draggingHandle.endpoint]: snapped.point,
      });
      return;
    }

    if (activeTool === 'wall' || activeTool === 'room' || activeTool === 'measure') {
      const anchor =
        activeTool === 'wall'
          ? drawStart
          : activeTool === 'measure' && measurePts && !measurePts.end
            ? measurePts.start
            : null;
      const { point, kind } = computeSnappedWorld(raw, anchor);
      setCursorWorld(point);
      setSnapKind(kind);
    } else if (activeTool === 'door' || activeTool === 'window') {
      const best = findNearestWallForOpening(raw);
      setOpeningPreview(best ? { wall: best.wall, offset: best.offset, projected: best.projected } : null);
    } else {
      setCursorWorld(raw);
    }
  };

  const handlePointerUp = () => {
    setIsPanning(false);
    panOriginRef.current = null;
    setDraggingHandle(null);
  };

  // Compute grid lines visible in viewport
  const gridLines = useMemo(() => {
    const halfW = viewSize.width / 2 / scale;
    const halfH = viewSize.height / 2 / scale;
    const minX = Math.floor(-pan.x - halfW) - 1;
    const maxX = Math.ceil(-pan.x + halfW) + 1;
    const minY = Math.floor(-pan.y - halfH) - 1;
    const maxY = Math.ceil(-pan.y + halfH) + 1;

    const verticals: Array<{ x: number; major: boolean }> = [];
    for (let x = minX; x <= maxX; x += 0.5) {
      verticals.push({ x, major: Math.abs(x - Math.round(x)) < 0.01 });
    }
    const horizontals: Array<{ y: number; major: boolean }> = [];
    for (let y = minY; y <= maxY; y += 0.5) {
      horizontals.push({ y, major: Math.abs(y - Math.round(y)) < 0.01 });
    }
    return { verticals, horizontals };
  }, [viewSize, scale, pan]);

  const materialColorMap = useMemo(
    () => new Map(project.materials.map((m) => [m.id, m.color])),
    [project.materials]
  );

  const renderOpeningSymbol = (op: OpeningElement) => {
    const wall = floor.walls.find((w) => w.id === op.wallId);
    if (!wall) return null;
    const angle = wallAngle(wall);
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const cx = wall.start.x + ux * op.offsetFromStart;
    const cy = wall.start.y + uy * op.offsetFromStart;
    const screenC = worldToScreen({ x: cx, y: cy });
    const wPx = op.width * scale;
    const tPx = Math.max(8, wall.thickness * scale + 2);
    const deg = (angle * 180) / Math.PI;
    const isSelected = selection?.type === 'opening' && selection.id === op.id;

    return (
      <g
        key={op.id}
        transform={`translate(${screenC.x}, ${screenC.y}) rotate(${deg})`}
        onClick={(e) => {
          e.stopPropagation();
          setSelection({ type: 'opening', id: op.id });
          if (window.innerWidth < 1024) setMobileSheetOpen(true);
        }}
        className="cursor-pointer"
      >
        {/* Mask wall behind opening */}
        <rect
          x={-wPx / 2}
          y={-tPx / 2}
          width={wPx}
          height={tPx}
          fill={sunlightMode ? '#FFFFFF' : '#0F172A'}
        />
        {op.type === 'door' ? (
          <>
            {/* Door frame jambs */}
            <line x1={-wPx / 2} y1={-tPx / 2} x2={-wPx / 2} y2={tPx / 2} stroke="#D97706" strokeWidth={2.5} />
            <line x1={wPx / 2} y1={-tPx / 2} x2={wPx / 2} y2={tPx / 2} stroke="#D97706" strokeWidth={2.5} />
            {/* Door swing arc */}
            <path
              d={`M ${-wPx / 2} 0 L ${-wPx / 2} ${wPx * 0.85} A ${wPx * 0.85} ${wPx * 0.85} 0 0 0 ${wPx / 2} 0`}
              fill={isSelected ? 'rgba(245, 158, 11, 0.2)' : 'rgba(245, 158, 11, 0.08)'}
              stroke={isSelected ? '#2563EB' : '#F59E0B'}
              strokeWidth={isSelected ? 2.5 : 1.5}
              strokeDasharray="4 3"
            />
            {/* Door leaf */}
            <line
              x1={-wPx / 2}
              y1={0}
              x2={-wPx / 2}
              y2={wPx * 0.85}
              stroke={isSelected ? '#2563EB' : '#D97706'}
              strokeWidth={3}
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            {/* Window double-pane symbol */}
            <rect
              x={-wPx / 2}
              y={-tPx / 2}
              width={wPx}
              height={tPx}
              fill={isSelected ? 'rgba(56, 189, 248, 0.45)' : 'rgba(56, 189, 248, 0.25)'}
              stroke={isSelected ? '#2563EB' : '#0EA5E9'}
              strokeWidth={isSelected ? 2.5 : 1.8}
            />
            <line
              x1={-wPx / 2}
              y1={0}
              x2={wPx / 2}
              y2={0}
              stroke={isSelected ? '#2563EB' : '#38BDF8'}
              strokeWidth={1.5}
            />
          </>
        )}
      </g>
    );
  };

  return (
    <div className="relative w-full h-full bg-surface-canvas overflow-hidden select-none">
      {/* Top-Left Status Badge */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="px-2.5 py-1 rounded-lg bg-surface-panel/90 backdrop-blur-sm border border-surface-border text-[11px] font-semibold text-ink-primary shadow-sm flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-brand-500" />
          Mặt bằng 2D
          <span className="text-ink-muted font-normal">•</span>
          <span className="text-ink-secondary font-normal">
            {activeTool === 'wall'
              ? drawStart
                ? 'Chạm điểm tiếp theo để nối tường (Esc để dừng)'
                : 'Chạm điểm bắt đầu để vẽ tường'
              : activeTool === 'room'
                ? roomStart
                  ? 'Chạm góc đối diện để tạo phòng 4 tường'
                  : 'Chạm góc thứ nhất để vẽ phòng chữ nhật'
                : activeTool === 'measure'
                  ? 'Chạm 2 điểm bất kỳ để đo khoảng cách thực'
                  : activeTool === 'pan'
                    ? 'Kéo mặt bằng để di chuyển góc nhìn'
                    : activeTool === 'door'
                      ? 'Chạm vào tường để đặt Cửa đi'
                      : activeTool === 'window'
                        ? 'Chạm vào tường để đặt Cửa sổ'
                        : activeTool === 'pin'
                          ? 'Chạm vị trí bất kỳ để gắn Ghim hiện trường'
                          : 'Chạm đối tượng để chỉnh • Kéo nền để di chuyển'}
          </span>
        </div>

        {activeTool === 'wall' && drawStart && (
          <button
            type="button"
            onClick={() => setDrawStart(null)}
            className="pointer-events-auto px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold shadow-sm flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> Xong nét vẽ
          </button>
        )}
      </div>

      {/* Interactive SVG Drafting Canvas */}
      <svg
        ref={svgRef}
        className={`w-full h-full touch-none ${
          isPanning
            ? 'cursor-grabbing'
            : activeTool === 'pan'
              ? 'cursor-grab'
              : activeTool === 'wall' || activeTool === 'room' || activeTool === 'measure' || activeTool === 'pin'
                ? 'cursor-crosshair'
                : 'cursor-default'
        }`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Background click capture */}
        <rect
          data-canvas-bg="true"
          x={0}
          y={0}
          width={viewSize.width}
          height={viewSize.height}
          fill="transparent"
        />

        {/* Metric Grid */}
        <g pointerEvents="none">
          {gridLines.verticals.map((v, i) => {
            const sx = worldToScreen({ x: v.x, y: 0 }).x;
            return (
              <line
                key={`vx-${i}`}
                x1={sx}
                y1={0}
                x2={sx}
                y2={viewSize.height}
                stroke={v.major ? 'var(--kubo-grid-major)' : 'var(--kubo-grid-minor)'}
                strokeWidth={v.major ? 1 : 0.75}
              />
            );
          })}
          {gridLines.horizontals.map((h, i) => {
            const sy = worldToScreen({ x: 0, y: h.y }).y;
            return (
              <line
                key={`hy-${i}`}
                x1={0}
                y1={sy}
                x2={viewSize.width}
                y2={sy}
                stroke={h.major ? 'var(--kubo-grid-major)' : 'var(--kubo-grid-minor)'}
                strokeWidth={h.major ? 1 : 0.75}
              />
            );
          })}
        </g>

        {/* Detected Rooms Fill + Area Labels */}
        <g>
          {floor.rooms.map((room) => {
            const pts = room.polygon
              .map((p) => {
                const s = worldToScreen(p);
                return `${s.x},${s.y}`;
              })
              .join(' ');
            const centroid = worldToScreen(polygonCentroid(room.polygon));
            const area = polygonArea(room.polygon);
            const isSelected = selection?.type === 'room' && selection.id === room.id;
            const fillHex = materialColorMap.get(room.floorMaterialId) ?? '#94A3B8';

            return (
              <g
                key={room.id}
                onClick={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  setSelection({ type: 'room', id: room.id });
                  if (window.innerWidth < 1024) setMobileSheetOpen(true);
                }}
                className={activeTool === 'select' ? 'cursor-pointer' : ''}
              >
                <polygon
                  points={pts}
                  fill={fillHex}
                  fillOpacity={isSelected ? 0.38 : sunlightMode ? 0.24 : 0.16}
                  stroke={isSelected ? '#2563EB' : 'none'}
                  strokeWidth={2}
                />
                <text
                  x={centroid.x}
                  y={centroid.y - 6}
                  textAnchor="middle"
                  className="font-sans text-[12px] font-semibold pointer-events-none"
                  fill={sunlightMode ? '#0F172A' : '#E2E8F0'}
                >
                  {room.name}
                </text>
                <text
                  x={centroid.x}
                  y={centroid.y + 11}
                  textAnchor="middle"
                  className="font-mono text-[11px] font-semibold pointer-events-none"
                  fill={sunlightMode ? '#1D4ED8' : '#60A5FA'}
                >
                  {area.toFixed(2)} m²
                </text>
              </g>
            );
          })}
        </g>

        {/* Architectural Walls */}
        <g>
          {floor.walls.map((wall) => {
            const s1 = worldToScreen(wall.start);
            const s2 = worldToScreen(wall.end);
            const len = wallLength(wall);
            const isSelected = selection?.type === 'wall' && selection.id === wall.id;
            const strokePx = Math.max(6, wall.thickness * scale);

            const wallStroke = isSelected
              ? '#2563EB'
              : wall.phase === 'new'
                ? '#10B981'
                : wall.phase === 'demolish'
                  ? '#F43F5E'
                  : sunlightMode
                    ? '#1E293B'
                    : '#CBD5E1';

            const midX = (s1.x + s2.x) / 2;
            const midY = (s1.y + s2.y) / 2;
            const angle = wallAngle(wall);
            const nx = -Math.sin(angle) * (strokePx / 2 + 14);
            const ny = Math.cos(angle) * (strokePx / 2 + 14);

            return (
              <g key={wall.id}>
                {/* Thick architectural wall segment */}
                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke={wallStroke}
                  strokeWidth={strokePx}
                  strokeLinecap="square"
                  strokeDasharray={wall.phase === 'demolish' ? '6 4' : undefined}
                  onClick={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    setSelection({ type: 'wall', id: wall.id });
                    if (window.innerWidth < 1024) setMobileSheetOpen(true);
                  }}
                  className={activeTool === 'select' ? 'cursor-pointer' : ''}
                />
                {/* Centerline subtle accent */}
                <line
                  x1={s1.x}
                  y1={s1.y}
                  x2={s2.x}
                  y2={s2.y}
                  stroke={sunlightMode ? '#FFFFFF' : '#0F172A'}
                  strokeOpacity={0.35}
                  strokeWidth={1}
                  pointerEvents="none"
                />
                {/* Dimension Pill */}
                {len > 0.4 && (
                  <g transform={`translate(${midX + nx}, ${midY + ny})`} pointerEvents="none">
                    <rect
                      x={-28}
                      y={-10}
                      width={56}
                      height={20}
                      rx={5}
                      fill={sunlightMode ? '#F8FAFC' : '#1E293B'}
                      stroke={isSelected ? '#2563EB' : 'var(--kubo-border)'}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={4}
                      textAnchor="middle"
                      className="font-mono text-[10px] font-semibold"
                      fill={sunlightMode ? '#0F172A' : '#F8FAFC'}
                    >
                      {formatDim(len, project.displayUnit)}
                    </text>
                  </g>
                )}

                {/* Draggable Endpoint Handles when Wall is Selected */}
                {isSelected && activeTool === 'select' && (
                  <>
                    <circle
                      cx={s1.x}
                      cy={s1.y}
                      r={7}
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDraggingHandle({ wallId: wall.id, endpoint: 'start' });
                      }}
                    />
                    <circle
                      cx={s2.x}
                      cy={s2.y}
                      r={7}
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      className="cursor-move"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDraggingHandle({ wallId: wall.id, endpoint: 'end' });
                      }}
                    />
                  </>
                )}
              </g>
            );
          })}
        </g>

        {/* Doors & Windows */}
        <g>{floor.openings.map(renderOpeningSymbol)}</g>

        {/* Hover Preview for Opening Placement */}
        {(activeTool === 'door' || activeTool === 'window') && openingPreview && (
          <g pointerEvents="none">
            {(() => {
              const p = worldToScreen(openingPreview.projected);
              return (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={10}
                  fill={activeTool === 'door' ? 'rgba(245,158,11,0.35)' : 'rgba(14,165,233,0.35)'}
                  stroke={activeTool === 'door' ? '#F59E0B' : '#0EA5E9'}
                  strokeWidth={2}
                />
              );
            })()}
          </g>
        )}

        {/* Site Pins */}
        <g>
          {floor.pins.map((pin) => {
            const p = worldToScreen({ x: pin.position.x, y: pin.position.y });
            const color = PIN_COLOR_MAP[pin.category];
            const isSelected = selection?.type === 'pin' && selection.id === pin.id;
            return (
              <g
                key={pin.id}
                transform={`translate(${p.x}, ${p.y})`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelection({ type: 'pin', id: pin.id });
                  if (window.innerWidth < 1024) setMobileSheetOpen(true);
                }}
                className="cursor-pointer"
              >
                {pin.severity !== 'info' && (
                  <circle r={15} fill={color} fillOpacity={0.22} />
                )}
                <circle
                  r={isSelected ? 10 : 8}
                  fill={color}
                  stroke="#FFFFFF"
                  strokeWidth={2.2}
                />
                <circle r={2.5} fill="#FFFFFF" />
              </g>
            );
          })}
        </g>

        {/* Live Wall / Room / Measure Rubber-Band Preview */}
        {(activeTool === 'wall' || activeTool === 'room' || activeTool === 'measure') && cursorWorld && (
          <g pointerEvents="none">
            {activeTool === 'wall' && drawStart && (() => {
              const s1 = worldToScreen(drawStart);
              const s2 = worldToScreen(cursorWorld);
              const len = distance2D(drawStart, cursorWorld);
              const midX = (s1.x + s2.x) / 2;
              const midY = (s1.y + s2.y) / 2;
              return (
                <>
                  <line
                    x1={s1.x}
                    y1={s1.y}
                    x2={s2.x}
                    y2={s2.y}
                    stroke="#3B82F6"
                    strokeWidth={Math.max(6, defaultWallThickness * scale)}
                    strokeOpacity={0.55}
                    strokeDasharray="6 4"
                  />
                  <g transform={`translate(${midX}, ${midY - 18})`}>
                    <rect x={-34} y={-11} width={68} height={22} rx={6} fill="#2563EB" />
                    <text x={0} y={4} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                      {formatDim(len, project.displayUnit)}
                    </text>
                  </g>
                </>
              );
            })()}

            {activeTool === 'room' && roomStart && (() => {
              const s1 = worldToScreen(roomStart);
              const s2 = worldToScreen(cursorWorld);
              const rx = Math.min(s1.x, s2.x);
              const ry = Math.min(s1.y, s2.y);
              const rw = Math.abs(s2.x - s1.x);
              const rh = Math.abs(s2.y - s1.y);
              const wM = Math.abs(cursorWorld.x - roomStart.x);
              const hM = Math.abs(cursorWorld.y - roomStart.y);
              return (
                <>
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill="rgba(37, 99, 235, 0.14)"
                    stroke="#3B82F6"
                    strokeWidth={Math.max(5, defaultWallThickness * scale)}
                    strokeDasharray="6 4"
                  />
                  <g transform={`translate(${rx + rw / 2}, ${ry + rh / 2})`}>
                    <rect x={-64} y={-18} width={128} height={36} rx={8} fill="#1E293B" stroke="#3B82F6" strokeWidth={1.5} />
                    <text x={0} y={-2} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                      {formatDim(wM, project.displayUnit)} × {formatDim(hM, project.displayUnit)}
                    </text>
                    <text x={0} y={13} textAnchor="middle" fill="#34D399" className="font-mono text-[10px] font-semibold">
                      {(wM * hM).toFixed(2)} m²
                    </text>
                  </g>
                </>
              );
            })()}

            {/* Magnetic Snap Crosshair */}
            {(() => {
              const c = worldToScreen(cursorWorld);
              const snapColor =
                snapKind === 'endpoint' ? '#10B981' : snapKind === 'wall' ? '#F59E0B' : '#3B82F6';
              return (
                <g transform={`translate(${c.x}, ${c.y})`}>
                  <circle r={7} fill="none" stroke={snapColor} strokeWidth={2} />
                  <circle r={2.5} fill={snapColor} />
                </g>
              );
            })()}
          </g>
        )}

        {/* Active Distance Measurement Tape */}
        {measurePts && (() => {
          const endPt = measurePts.end ?? cursorWorld;
          if (!endPt) return null;
          const s1 = worldToScreen(measurePts.start);
          const s2 = worldToScreen(endPt);
          const dist = distance2D(measurePts.start, endPt);
          const midX = (s1.x + s2.x) / 2;
          const midY = (s1.y + s2.y) / 2;
          return (
            <g pointerEvents="none">
              <line
                x1={s1.x}
                y1={s1.y}
                x2={s2.x}
                y2={s2.y}
                stroke="#F59E0B"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
              <circle cx={s1.x} cy={s1.y} r={5} fill="#F59E0B" stroke="#FFFFFF" strokeWidth={1.5} />
              <circle cx={s2.x} cy={s2.y} r={5} fill="#F59E0B" stroke="#FFFFFF" strokeWidth={1.5} />
              <g transform={`translate(${midX}, ${midY - 18})`}>
                <rect x={-42} y={-12} width={84} height={24} rx={6} fill="#D97706" />
                <text x={0} y={4} textAnchor="middle" fill="#FFFFFF" className="font-mono text-[11px] font-bold">
                  {formatDim(dist, project.displayUnit)}
                </text>
              </g>
            </g>
          );
        })()}
      </svg>

      {/* Bottom Floating Drafting Controls HUD */}
      <div className="absolute bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 px-2 py-1.5 rounded-2xl bg-surface-panel/92 backdrop-blur-md border border-surface-border shadow-lg max-w-[96%] whitespace-nowrap">
        {(activeTool === 'wall' || activeTool === 'room') && (
          <>
            <div className="hidden xl:flex items-center gap-1 pr-1.5 border-r border-surface-border shrink-0">
              <span className="text-[10px] text-ink-muted px-0.5">Dày:</span>
              {[0.11, 0.15, 0.22].map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => setDefaultWallThickness(th)}
                  className={`h-7 px-1.5 rounded-lg text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                    Math.abs(defaultWallThickness - th) < 0.01
                      ? 'bg-brand-600 text-white'
                      : 'text-ink-secondary hover:bg-surface-elevated'
                  }`}
                >
                  {Math.round(th * 1000)}
                </button>
              ))}
            </div>
          </>
        )}

        <button
          type="button"
          onClick={toggleOrthoSnap}
          title="Khóa góc vuông 90° / 45° (Ortho)"
          className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            orthoSnap ? 'bg-brand-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <Compass className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">90°</span>
        </button>

        <button
          type="button"
          onClick={toggleGridSnap}
          title="Bắt điểm đầu tường & lưới 10cm"
          className={`h-8 px-2 rounded-xl text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            gridSnap ? 'bg-emerald-600 text-white' : 'text-ink-secondary hover:bg-surface-elevated'
          }`}
        >
          <Magnet className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Bắt điểm</span>
        </button>

        <div className="w-px h-5 bg-surface-border mx-0.5" />

        <button
          type="button"
          onClick={() => setScale((s) => Math.max(20, s * 0.85))}
          title="Thu nhỏ"
          className="h-8 w-8 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated flex items-center justify-center cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="hidden sm:inline text-[11px] font-mono text-ink-muted w-10 text-center">
          {Math.round((scale / 58) * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(180, s * 1.18))}
          title="Phóng to"
          className="h-8 w-8 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated flex items-center justify-center cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={fitToView}
          title="Căn giữa toàn bộ mặt bằng"
          className="h-8 w-8 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-surface-elevated flex items-center justify-center cursor-pointer"
        >
          <Maximize2 className="w-4 h-4" />
        </button>

        {(drawStart || roomStart || measurePts) && (
          <button
            type="button"
            onClick={() => {
              setDrawStart(null);
              setRoomStart(null);
              setMeasurePts(null);
            }}
            title="Hủy thao tác hiện tại (Esc)"
            className="h-8 px-2 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white flex items-center gap-1 text-xs font-semibold cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Empty State Onboarding Guide with Quick Actions */}
      {floor.walls.length === 0 && !drawStart && !roomStart && (
        <div className="absolute inset-x-0 top-12 bottom-20 flex items-center justify-center pointer-events-none p-4">
          <div className="pointer-events-auto max-w-sm w-full rounded-2xl border border-surface-border bg-surface-panel/92 backdrop-blur-md p-5 text-center shadow-2xl space-y-4">
            <div>
              <Crosshair className="w-8 h-8 text-brand-500 mx-auto mb-2" />
              <h3 className="text-sm font-bold text-ink-primary mb-1">Dự án mới sẵn sàng khảo sát</h3>
              <p className="text-xs text-ink-muted leading-relaxed">
                Chạm trực tiếp vào lưới xung quanh để vẽ tường 2D, hoặc chọn nhanh một thao tác khởi tạo bên dưới:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setActiveTool('room')}
                className="h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
              >
                <Square className="w-4 h-4" />
                Vẽ phòng chữ nhật
              </button>
              <button
                type="button"
                onClick={() => setScanModalOpen(true)}
                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition-colors"
              >
                <ScanLine className="w-4 h-4" />
                Quét Camera 3D
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProjectModalMode('open')}
                className="h-8 px-2.5 rounded-lg border border-surface-border bg-surface-elevated hover:border-brand-500 text-ink-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                Mở dự án đã lưu
              </button>
              <button
                type="button"
                onClick={() => setLaserPanelOpen(true)}
                className="h-8 px-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                Nhập kích thước
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
