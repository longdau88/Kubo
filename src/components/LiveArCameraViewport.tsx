import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Camera,
  Compass,
  Move,
  ScanLine,
  Sparkles,
  VideoOff,
} from 'lucide-react';
import {
  computeWallSolidBoxes,
  detectClosedRooms,
  distance2D,
  polygonArea,
  roundToMm,
  wallAngle,
  wallLength,
} from '../core/geometry/geometryEngine';
import {
  raycastPoseToFloorPlane,
  raycastPoseToScannedWall,
  sampleVideoEdgesTo3DPoints,
  type ArCameraPose,
  type ArFloorHitResult,
  type ArScannedOpening,
  type ArScannedWall,
  type ArWallHitResult,
} from '../core/scan/liveCameraArEngine';
import { disposeObject3DDeep } from '../core/models/customModelLoader';
import type { OpeningElement, Point2D, WallElement } from '../core/schema/kuboSchema';

export type ArScanActionMode = 'corner' | 'door' | 'window';

export interface LiveArCameraViewportProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraActive: boolean;
  cameraError: string | null;
  onStartCamera: () => void;

  pose: ArCameraPose;
  onPoseChange: (updater: (prev: ArCameraPose) => ArCameraPose) => void;
  gyroActive: boolean;

  mode: ArScanActionMode;
  walls: ArScannedWall[];
  openings: ArScannedOpening[];
  activeAnchor: Point2D | null;
  chainStart: Point2D | null;
  chainSegmentCount: number;
  ceilingHeight: number;
  orthoSnap: boolean;
  pointCloudEnabled: boolean;
  pointCloudResetNonce: number;

  onLiveAimUpdate?: (info: {
    floorHit: ArFloorHitResult;
    wallHit: ArWallHitResult | null;
    scannedPointCount: number;
  }) => void;
  onTapFloorPoint: (hit: ArFloorHitResult) => void;
  onTapWallOpening: (hit: ArWallHitResult, type: 'door' | 'window') => void;
}

const MAX_CLOUD_POINTS = 2400;

function clearThreeGroup(group: THREE.Group | null): void {
  if (!group) return;
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject3DDeep(child);
  }
}

export const LiveArCameraViewport: React.FC<LiveArCameraViewportProps> = ({
  videoRef,
  cameraActive,
  cameraError,
  onStartCamera,
  pose,
  onPoseChange,
  gyroActive,
  mode,
  walls,
  openings,
  activeAnchor,
  chainStart,
  chainSegmentCount,
  ceilingHeight,
  orthoSnap,
  pointCloudEnabled,
  pointCloudResetNonce,
  onLiveAimUpdate,
  onTapFloorPoint,
  onTapWallOpening,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const reticleBadgeRef = useRef<HTMLDivElement>(null);
  const segBadgeRef = useRef<HTMLDivElement>(null);

  // Three.js scene refs
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const cloudPointsRef = useRef<THREE.Points | null>(null);
  const cloudCursorRef = useRef(0);
  const cloudCountRef = useRef(0);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Live reactive HUD readouts (throttled lightly inside animation loop)
  const [liveBadgeText, setLiveBadgeText] = useState<{
    reticle: string;
    reticleSub?: string;
    reticleTone: 'cyan' | 'emerald' | 'amber' | 'rose';
    segmentLen: string | null;
    hintText: string | null;
  }>({
    reticle: '',
    reticleTone: 'cyan',
    segmentLen: null,
    hintText: null,
  });

  // Track latest props inside refs for 60fps loop without recreating WebGL context
  const propsRef = useRef({
    pose,
    mode,
    walls,
    openings,
    activeAnchor,
    chainStart,
    chainSegmentCount,
    ceilingHeight,
    orthoSnap,
    pointCloudEnabled,
    cameraActive,
    gyroActive,
    onLiveAimUpdate,
    onTapFloorPoint,
    onTapWallOpening,
    onPoseChange,
  });
  propsRef.current = {
    pose,
    mode,
    walls,
    openings,
    activeAnchor,
    chainStart,
    chainSegmentCount,
    ceilingHeight,
    orthoSnap,
    pointCloudEnabled,
    cameraActive,
    gyroActive,
    onLiveAimUpdate,
    onTapFloorPoint,
    onTapWallOpening,
    onPoseChange,
  };

  // Collect all unique wall corners for magnetic snapping
  const existingCorners = useMemo(() => {
    const pts: Point2D[] = [];
    for (const w of walls) {
      pts.push(w.start, w.end);
    }
    if (activeAnchor) pts.push(activeAnchor);
    return pts;
  }, [walls, activeAnchor]);
  const existingCornersRef = useRef(existingCorners);
  existingCornersRef.current = existingCorners;

  // Detect live closed rooms from scanned walls for glowing AR floor slabs & minimap area
  const detectedRooms = useMemo(() => {
    const wallElems: WallElement[] = walls.map((w) => ({
      id: w.id,
      start: w.start,
      end: w.end,
      thickness: w.thickness,
      height: w.height,
      phase: 'existing',
      materialId: 'mat-paint-white',
      captureSource: 'lidar_ar',
    }));
    return detectClosedRooms(wallElems, []);
  }, [walls]);

  const totalLiveArea = useMemo(
    () => detectedRooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0),
    [detectedRooms]
  );

  // Reset point cloud buffer when requested
  useEffect(() => {
    cloudCursorRef.current = 0;
    cloudCountRef.current = 0;
    const pts = cloudPointsRef.current;
    if (pts) {
      pts.geometry.setDrawRange(0, 0);
    }
  }, [pointCloudResetNonce]);

  // Initialize transparent Three.js AR WebGL overlay once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);

    const camera = new THREE.PerspectiveCamera(propsRef.current.pose.fovDeg, w / h, 0.05, 100);
    camera.rotation.order = 'YXZ';
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Soft AR lighting
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.15);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(6, 12, 8);
    scene.add(dir);

    // Subtle spatial floor grid locked to y = 0 (AR ground plane reference)
    const floorGrid = new THREE.GridHelper(28, 28, 0x10b981, 0x38bdf8);
    floorGrid.position.y = 0.002;
    const gridMats = Array.isArray(floorGrid.material) ? floorGrid.material : [floorGrid.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.24;
      m.depthWrite = false;
    });
    scene.add(floorGrid);

    // Group 1: Solidified scanned 3D walls, doors, windows, and closed room floor slabs
    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    // Group 2: Live per-frame reticle + rubber-band wall + opening hover ghost
    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    dynamicGroupRef.current = dynamicGroup;

    // Persistent floor reticle meshes inside dynamicGroup (repositioned every frame with 0 GC alloc)
    const reticleGroup = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.19, 32),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.015;
    reticleGroup.add(outerRing);

    const innerDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.055, 20),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    innerDot.rotation.x = -Math.PI / 2;
    innerDot.position.y = 0.018;
    reticleGroup.add(innerDot);

    const guidePole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 2.8, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
    );
    guidePole.position.y = 1.4;
    reticleGroup.add(guidePole);
    reticleGroup.visible = false;
    dynamicGroup.add(reticleGroup);

    // Persistent rubber-band preview wall group
    const rubberGroup = new THREE.Group();
    const rubberMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 0.14),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.34,
        roughness: 0.3,
        depthWrite: false,
      })
    );
    rubberGroup.add(rubberMesh);
    const rubberWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 0.14)),
      new THREE.LineBasicMaterial({ color: 0x7dd3fc })
    );
    rubberGroup.add(rubberWire);
    rubberGroup.visible = false;
    dynamicGroup.add(rubberGroup);

    // Persistent door/window wall-aim preview box
    const openingGhostGroup = new THREE.Group();
    const openingGhostMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 0.22),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    openingGhostGroup.add(openingGhostMesh);
    const openingGhostWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 0.22)),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    openingGhostGroup.add(openingGhostWire);
    openingGhostGroup.visible = false;
    dynamicGroup.add(openingGhostGroup);

    // Group 3: Shimmering live LiDAR-style Point Cloud from video structural edges
    const cloudGeo = new THREE.BufferGeometry();
    const cloudPos = new Float32Array(MAX_CLOUD_POINTS * 3);
    const cloudCol = new Float32Array(MAX_CLOUD_POINTS * 3);
    cloudGeo.setAttribute('position', new THREE.BufferAttribute(cloudPos, 3));
    cloudGeo.setAttribute('color', new THREE.BufferAttribute(cloudCol, 3));
    cloudGeo.setDrawRange(0, 0);
    const cloudMat = new THREE.PointsMaterial({
      size: 0.065,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      sizeAttenuation: true,
      depthWrite: false,
    });
    const cloudPoints = new THREE.Points(cloudGeo, cloudMat);
    cloudPoints.frustumCulled = false;
    scene.add(cloudPoints);
    cloudPointsRef.current = cloudPoints;

    // Offscreen canvas for lightweight live video edge sampling
    const offCanvas = document.createElement('canvas');
    offCanvas.width = 120;
    offCanvas.height = 75;
    offscreenCanvasRef.current = offCanvas;
    const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height);
        }
      }
    });
    ro.observe(host);

    const projVec = new THREE.Vector3();
    let lastUiSyncMs = 0;
    let lastEdgeSampleMs = 0;
    let rafId = 0;

    const animate = (nowMs: number) => {
      rafId = requestAnimationFrame(animate);
      const st = propsRef.current;

      // Sync Three.js camera with live AR pose
      camera.fov = st.pose.fovDeg;
      camera.position.set(st.pose.x, st.pose.y, st.pose.z);
      camera.rotation.set(st.pose.pitchRad, st.pose.yawRad, st.pose.rollRad);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();

      // Keep floor grid smoothly recentered around user's integer meter step
      floorGrid.position.x = Math.round(st.pose.x);
      floorGrid.position.z = Math.round(st.pose.z);

      // Compute center-reticle hit on floor & scanned walls
      const floorHit = raycastPoseToFloorPlane(st.pose, camera.aspect, {
        ndcX: 0,
        ndcY: 0,
        existingCorners: existingCornersRef.current,
        chainStart: st.chainStart,
        chainSegmentCount: st.chainSegmentCount,
        activeAnchor: st.activeAnchor,
        orthoSnap: st.orthoSnap,
      });
      const wallHit =
        st.mode === 'door' || st.mode === 'window'
          ? raycastPoseToScannedWall(st.pose, camera.aspect, st.walls, 0, 0)
          : null;

      // Animate reticle & rubber-band wall inside camera frame
      let reticleWorld: THREE.Vector3 | null = null;
      let segWorld: THREE.Vector3 | null = null;
      let nextSegText: string | null = null;

      if (st.mode === 'corner') {
        openingGhostGroup.visible = false;
        if (floorHit.hit && floorHit.point) {
          reticleGroup.visible = true;
          reticleGroup.position.set(floorHit.point.x, 0, floorHit.point.y);
          const pulse = 1 + Math.sin(nowMs * 0.008) * 0.1;
          outerRing.scale.set(pulse, pulse, 1);

          const colorHex = floorHit.closesLoop
            ? 0x10b981
            : floorHit.snappedCorner
              ? 0xf59e0b
              : 0x38bdf8;
          (outerRing.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
          (innerDot.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
          (guidePole.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
          guidePole.scale.y = st.ceilingHeight / 2.8;
          guidePole.position.y = st.ceilingHeight / 2;

          reticleWorld = new THREE.Vector3(floorHit.point.x, 0.25, floorHit.point.y);

          // Rubber-band 3D wall stretching live from activeAnchor -> floor reticle!
          if (st.activeAnchor) {
            const len = distance2D(st.activeAnchor, floorHit.point);
            if (len >= 0.15) {
              rubberGroup.visible = true;
              const angle = Math.atan2(
                floorHit.point.y - st.activeAnchor.y,
                floorHit.point.x - st.activeAnchor.x
              );
              const midX = (st.activeAnchor.x + floorHit.point.x) / 2;
              const midZ = (st.activeAnchor.y + floorHit.point.y) / 2;
              rubberGroup.position.set(midX, st.ceilingHeight / 2, midZ);
              rubberGroup.rotation.y = -angle;
              rubberMesh.scale.set(len, st.ceilingHeight, 1);
              rubberWire.scale.set(len, st.ceilingHeight, 1);
              (rubberMesh.material as THREE.MeshStandardMaterial).color.setHex(
                floorHit.closesLoop ? 0x10b981 : 0x38bdf8
              );
              (rubberWire.material as THREE.LineBasicMaterial).color.setHex(
                floorHit.closesLoop ? 0x6ee7b7 : 0x7dd3fc
              );
              segWorld = new THREE.Vector3(midX, Math.min(st.ceilingHeight * 0.65, 1.8), midZ);
              nextSegText = `${len.toFixed(2)} m`;
            } else {
              rubberGroup.visible = false;
            }
          } else {
            rubberGroup.visible = false;
          }
        } else {
          reticleGroup.visible = false;
          rubberGroup.visible = false;
        }
      } else {
        // Door / Window placement mode aiming at already-scanned 3D walls
        reticleGroup.visible = false;
        rubberGroup.visible = false;
        if (wallHit) {
          const isDoor = st.mode === 'door';
          const opW = isDoor ? 0.9 : 1.4;
          const opH = isDoor ? Math.min(2.15, wallHit.wall.height - 0.1) : Math.min(1.3, wallHit.wall.height - 0.95);
          const sillH = isDoor ? 0 : 0.9;
          const wLen = wallLength(wallHit.wall);
          const clampedOff = Math.max(opW / 2 + 0.08, Math.min(wLen - opW / 2 - 0.08, wallHit.offsetFromStart));
          const ang = wallAngle(wallHit.wall);
          const cx = wallHit.wall.start.x + Math.cos(ang) * clampedOff;
          const cz = wallHit.wall.start.y + Math.sin(ang) * clampedOff;

          openingGhostGroup.visible = true;
          openingGhostGroup.position.set(cx, sillH + opH / 2, cz);
          openingGhostGroup.rotation.y = -ang;
          openingGhostMesh.scale.set(opW, opH, 1);
          openingGhostWire.scale.set(opW, opH, 1);
          (openingGhostMesh.material as THREE.MeshStandardMaterial).color.setHex(
            isDoor ? 0xf59e0b : 0x0ea5e9
          );
          reticleWorld = new THREE.Vector3(cx, sillH + opH + 0.2, cz);
        } else {
          openingGhostGroup.visible = false;
        }
      }

      // Live optical edge sampling into 3D LiDAR-style Point Cloud when camera is active
      cloudPoints.visible = st.pointCloudEnabled;
      if (
        st.pointCloudEnabled &&
        st.cameraActive &&
        offCtx &&
        videoRef.current &&
        videoRef.current.readyState >= 2 &&
        nowMs - lastEdgeSampleMs > 180
      ) {
        lastEdgeSampleMs = nowMs;
        try {
          offCtx.drawImage(videoRef.current, 0, 0, offCanvas.width, offCanvas.height);
          const imgData = offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height);
          const sampled = sampleVideoEdgesTo3DPoints(
            imgData.data,
            offCanvas.width,
            offCanvas.height,
            st.pose,
            st.walls,
            { maxPoints: 55, edgeThreshold: 44, defaultWallDepthM: 3.4 }
          );
          if (sampled.length > 0) {
            const posAttr = cloudGeo.getAttribute('position') as THREE.BufferAttribute;
            const colAttr = cloudGeo.getAttribute('color') as THREE.BufferAttribute;
            for (const p of sampled) {
              const slot = cloudCursorRef.current % MAX_CLOUD_POINTS;
              cloudCursorRef.current = slot + 1;
              cloudCountRef.current = Math.min(MAX_CLOUD_POINTS, cloudCountRef.current + 1);
              posAttr.setXYZ(slot, p.x, p.y, p.z);
              // Emerald on verified scanned walls/floor, cyan on depth-estimated room edges
              if (p.confidence >= 0.9) {
                colAttr.setXYZ(slot, 0.2, 0.95, 0.65);
              } else if (p.confidence >= 0.7) {
                colAttr.setXYZ(slot, 0.22, 0.8, 0.98);
              } else {
                colAttr.setXYZ(slot, 0.45, 0.75, 0.95);
              }
            }
            posAttr.needsUpdate = true;
            colAttr.needsUpdate = true;
            cloudGeo.setDrawRange(0, cloudCountRef.current);
          }
        } catch {
          // Ignore transient video frame capture errors
        }
      }

      renderer.render(scene, camera);

      // Project floating HTML labels smoothly at 60fps
      const hostW = host.clientWidth;
      const hostH = host.clientHeight;
      if (reticleBadgeRef.current) {
        if (reticleWorld) {
          projVec.copy(reticleWorld).project(camera);
          if (projVec.z >= -1 && projVec.z <= 1) {
            const sx = (projVec.x * 0.5 + 0.5) * hostW;
            const sy = (-projVec.y * 0.5 + 0.5) * hostH;
            reticleBadgeRef.current.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -135%)`;
            reticleBadgeRef.current.style.opacity = '1';
          } else {
            reticleBadgeRef.current.style.opacity = '0';
          }
        } else {
          reticleBadgeRef.current.style.opacity = '0';
        }
      }

      if (segBadgeRef.current) {
        if (segWorld && nextSegText) {
          projVec.copy(segWorld).project(camera);
          if (projVec.z >= -1 && projVec.z <= 1) {
            const sx = (projVec.x * 0.5 + 0.5) * hostW;
            const sy = (-projVec.y * 0.5 + 0.5) * hostH;
            segBadgeRef.current.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
            segBadgeRef.current.style.opacity = '1';
          } else {
            segBadgeRef.current.style.opacity = '0';
          }
        } else {
          segBadgeRef.current.style.opacity = '0';
        }
      }

      // Sync lightweight React HUD readout ~12 times/sec
      if (nowMs - lastUiSyncMs > 80) {
        lastUiSyncMs = nowMs;
        st.onLiveAimUpdate?.({
          floorHit,
          wallHit,
          scannedPointCount: cloudCountRef.current,
        });

        if (st.mode === 'corner') {
          if (floorHit.hit && floorHit.point) {
            setLiveBadgeText({
              reticle: floorHit.closesLoop
                ? 'Khép kín phòng ✓'
                : floorHit.snappedCorner
                  ? 'Bắt dính góc tường'
                  : `${floorHit.distanceM.toFixed(2)} m`,
              reticleSub: st.activeAnchor ? `Tường dài ${nextSegText ?? ''}` : 'Chạm để đặt góc #1',
              reticleTone: floorHit.closesLoop
                ? 'emerald'
                : floorHit.snappedCorner
                  ? 'amber'
                  : 'cyan',
              segmentLen: nextSegText,
              hintText: null,
            });
          } else {
            setLiveBadgeText({
              reticle: '',
              reticleTone: 'rose',
              segmentLen: null,
              hintText:
                floorHit.reason === 'too_far'
                  ? 'Điểm sàn quá xa (>22m) — hãy cúi camera gần chân tường hơn'
                  : 'Hãy hướng nhẹ camera xuống sàn / chân tường để hiện điểm quét 3D',
            });
          }
        } else {
          if (wallHit) {
            setLiveBadgeText({
              reticle: st.mode === 'door' ? 'Đặt Cửa đi lên tường' : 'Đặt Cửa sổ lên tường',
              reticleSub: `Cách góc ${wallHit.offsetFromStart.toFixed(2)} m`,
              reticleTone: st.mode === 'door' ? 'amber' : 'cyan',
              segmentLen: null,
              hintText: null,
            });
          } else {
            setLiveBadgeText({
              reticle: '',
              reticleTone: 'rose',
              segmentLen: null,
              hintText:
                st.walls.length === 0
                  ? 'Cần quét ít nhất 1 bức tường trước khi đặt cửa'
                  : 'Xoay camera hướng thẳng vào bức tường 3D vừa dựng để đặt cửa',
            });
          }
        }
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      clearThreeGroup(modelGroup);
      clearThreeGroup(dynamicGroup);
      cloudGeo.dispose();
      cloudMat.dispose();
      floorGrid.geometry.dispose();
      gridMats.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [videoRef]);

  // Rebuild solidified 3D walls, doors, windows, corner pillars, and room floor slabs inside camera frame
  useEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;
    clearThreeGroup(group);

    // 1. Glowing emerald floor slabs for closed rooms
    for (const room of detectedRooms) {
      if (room.polygon.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(room.polygon[0].x, -room.polygon[0].y);
      for (let i = 1; i < room.polygon.length; i++) {
        shape.lineTo(room.polygon[i].x, -room.polygon[i].y);
      }
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.01;
      group.add(mesh);
    }

    // 2. Scanned 3D holographic walls with real opening cutouts
    const wallFillMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.28,
      roughness: 0.35,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wallEdgeMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
    const baseboardMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
    const cornerMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });

    const renderedCorners = new Set<string>();
    const addCornerPole = (pt: Point2D, h: number) => {
      const key = `${Math.round(pt.x * 20)}:${Math.round(pt.y * 20)}`;
      if (renderedCorners.has(key)) return;
      renderedCorners.add(key);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, h, 10), cornerMat);
      pole.position.set(pt.x, h / 2, pt.y);
      group.add(pole);

      const base = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.1, 18), cornerMat);
      base.rotation.x = -Math.PI / 2;
      base.position.set(pt.x, 0.02, pt.y);
      group.add(base);
    };

    for (const w of walls) {
      const len = wallLength(w);
      if (len < 0.1) continue;
      addCornerPole(w.start, w.height);
      addCornerPole(w.end, w.height);

      const wallOps: OpeningElement[] = openings
        .filter((o) => o.wallId === w.id)
        .map((o) => ({
          id: o.id,
          wallId: o.wallId,
          type: o.type,
          offsetFromStart: o.offsetFromStart,
          width: o.width,
          height: o.height,
          sillHeight: o.sillHeight,
        }));

      const wallElem: WallElement = {
        id: w.id,
        start: w.start,
        end: w.end,
        thickness: w.thickness,
        height: w.height,
        phase: 'existing',
        materialId: 'mat-paint-white',
        captureSource: 'lidar_ar',
      };
      const boxes = computeWallSolidBoxes(wallElem, wallOps);
      const ang = wallAngle(w);

      const wg = new THREE.Group();
      wg.position.set(w.start.x, 0, w.start.y);
      wg.rotation.y = -ang;

      for (const box of boxes) {
        const segW = box.xEnd - box.xStart;
        const segH = box.yTop - box.yBottom;
        if (segW < 0.01 || segH < 0.01) continue;
        const geo = new THREE.BoxGeometry(segW, segH, w.thickness);
        const mesh = new THREE.Mesh(geo, wallFillMat);
        mesh.position.set(box.xStart + segW / 2, box.yBottom + segH / 2, 0);
        wg.add(mesh);

        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), wallEdgeMat);
        edges.position.copy(mesh.position);
        wg.add(edges);
      }

      // Neon emerald floor baseboard laser strip
      const baseStrip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.035, w.thickness + 0.02), baseboardMat);
      baseStrip.position.set(len / 2, 0.018, 0);
      wg.add(baseStrip);

      // Embedded 3D Doors & Windows
      for (const op of wallOps) {
        const isDoor = op.type === 'door';
        const opGeo = new THREE.BoxGeometry(op.width, op.height, w.thickness + 0.05);
        const opMat = new THREE.MeshStandardMaterial({
          color: isDoor ? 0xf59e0b : 0x38bdf8,
          transparent: true,
          opacity: isDoor ? 0.45 : 0.36,
          depthWrite: false,
        });
        const opMesh = new THREE.Mesh(opGeo, opMat);
        opMesh.position.set(op.offsetFromStart, op.sillHeight + op.height / 2, 0);
        wg.add(opMesh);

        const opWire = new THREE.LineSegments(
          new THREE.EdgesGeometry(opGeo),
          new THREE.LineBasicMaterial({ color: isDoor ? 0xfde68a : 0xe0f2fe })
        );
        opWire.position.copy(opMesh.position);
        wg.add(opWire);
      }

      group.add(wg);
    }

    // Active starting anchor pillar when first corner is placed
    if (activeAnchor) {
      addCornerPole(activeAnchor, ceilingHeight);
    }
  }, [walls, openings, detectedRooms, activeAnchor, ceilingHeight]);

  // Pointer drag to look around (desktop / manual override) + direct tap to place corner/door/window
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: number;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.moved += Math.hypot(dx, dy);

    // Allow manual look pan/tilt whenever gyro is off (or user intentionally drags)
    if (!gyroActive && drag.moved > 3) {
      onPoseChange((prev) => ({
        ...prev,
        yawRad: prev.yawRad + dx * 0.0055,
        pitchRad: Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.35, prev.pitchRad + dy * 0.0045)),
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;

    // Clean tap directly inside the camera viewfinder -> place corner or door/window right at tapped spot!
    if (drag.moved < 8) {
      const host = canvasHostRef.current;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const aspect = rect.width / rect.height;

      if (mode === 'corner') {
        const hit = raycastPoseToFloorPlane(pose, aspect, {
          ndcX,
          ndcY,
          existingCorners,
          chainStart,
          chainSegmentCount,
          activeAnchor,
          orthoSnap,
        });
        if (hit.hit) {
          onTapFloorPoint(hit);
        }
      } else {
        const wallHit = raycastPoseToScannedWall(pose, aspect, walls, ndcX, ndcY);
        if (wallHit) {
          onTapWallOpening(wallHit, mode);
        }
      }
    }
  };

  // Step-walk helper (WASD / Arrow keys / mini pad) to walk around the scanned room
  const stepWalk = useCallback(
    (forwardM: number, rightM: number) => {
      onPoseChange((prev) => {
        // Forward direction in XZ from yawRad (Three.js camera looks down -Z at yaw=0)
        const fx = -Math.sin(prev.yawRad);
        const fz = -Math.cos(prev.yawRad);
        const rx = Math.cos(prev.yawRad);
        const rz = -Math.sin(prev.yawRad);
        return {
          ...prev,
          x: roundToMm(prev.x + fx * forwardM + rx * rightM),
          z: roundToMm(prev.z + fz * forwardM + rz * rightM),
        };
      });
    },
    [onPoseChange]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') {
        stepWalk(0.45, 0);
      } else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') {
        stepWalk(-0.45, 0);
      } else if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') {
        stepWalk(0, -0.45);
      } else if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') {
        stepWalk(0, 0.45);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepWalk]);

  // Compute compact PiP 2D Radar Mini-Map viewBox bounds
  const radarBounds = useMemo(() => {
    let minX = pose.x - 4.5;
    let maxX = pose.x + 4.5;
    let minY = pose.z - 4.5;
    let maxY = pose.z + 4.5;
    for (const w of walls) {
      minX = Math.min(minX, w.start.x - 1.2, w.end.x - 1.2);
      maxX = Math.max(maxX, w.start.x + 1.2, w.end.x + 1.2);
      minY = Math.min(minY, w.start.y - 1.2, w.end.y - 1.2);
      maxY = Math.max(maxY, w.start.y + 1.2, w.end.y + 1.2);
    }
    if (activeAnchor) {
      minX = Math.min(minX, activeAnchor.x - 1.2);
      maxX = Math.max(maxX, activeAnchor.x + 1.2);
      minY = Math.min(minY, activeAnchor.y - 1.2);
      maxY = Math.max(maxY, activeAnchor.y + 1.2);
    }
    const span = Math.max(maxX - minX, maxY - minY, 8);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return {
      minX: cx - span / 2,
      minY: cy - span / 2,
      size: span,
    };
  }, [pose.x, pose.z, walls, activeAnchor]);

  // Camera radar cone SVG polygon (points in world XZ)
  const radarConePoints = useMemo(() => {
    const halfFov = ((pose.fovDeg * 0.5) * Math.PI) / 180;
    const fx = -Math.sin(pose.yawRad);
    const fz = -Math.cos(pose.yawRad);
    const baseAng = Math.atan2(fz, fx);
    const coneLen = radarBounds.size * 0.24;
    const p1x = pose.x + Math.cos(baseAng - halfFov) * coneLen;
    const p1y = pose.z + Math.sin(baseAng - halfFov) * coneLen;
    const p2x = pose.x + Math.cos(baseAng + halfFov) * coneLen;
    const p2y = pose.z + Math.sin(baseAng + halfFov) * coneLen;
    return `${pose.x},${pose.z} ${p1x},${p1y} ${p2x},${p2y}`;
  }, [pose.x, pose.z, pose.yawRad, pose.fovDeg, radarBounds.size]);

  const headingDeg = Math.round((((-pose.yawRad * 180) / Math.PI) % 360 + 360) % 360);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-[380px] sm:min-h-[460px] rounded-2xl overflow-hidden border border-surface-border bg-slate-950 select-none touch-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
    >
      {/* Layer 1: Live WebRTC Camera Video */}
      <video
        ref={videoRef}
        playsInline
        muted
        className={`absolute inset-0 w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
      />

      {/* Fallback AR Studio backdrop gradient when camera is off (still fully interactive!) */}
      {!cameraActive && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 35%, rgba(14, 165, 233, 0.16), rgba(15, 23, 42, 0.96) 72%)',
          }}
        />
      )}

      {/* Layer 2: Transparent 60fps Three.js AR 3D Model Overlay */}
      <div
        ref={canvasHostRef}
        className="absolute inset-0 w-full h-full cursor-crosshair"
      />

      {/* Layer 3: Center Scanner Aim Crosshair */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          className={`relative w-10 h-10 rounded-full border-2 transition-colors ${
            liveBadgeText.reticleTone === 'emerald'
              ? 'border-emerald-400 shadow-[0_0_16px_rgba(16,185,129,0.7)]'
              : liveBadgeText.reticleTone === 'amber'
                ? 'border-amber-400 shadow-[0_0_14px_rgba(245,158,11,0.6)]'
                : liveBadgeText.reticleTone === 'rose'
                  ? 'border-rose-400/60'
                  : 'border-sky-400/80 shadow-[0_0_12px_rgba(56,189,248,0.5)]'
          }`}
        >
          <div className="absolute top-1/2 left-1.5 right-1.5 h-px bg-white/75" />
          <div className="absolute left-1/2 top-1.5 bottom-1.5 w-px bg-white/75" />
        </div>
      </div>

      {/* 3D-Projected Floating Reticle Badge */}
      <div
        ref={reticleBadgeRef}
        style={{ opacity: 0 }}
        className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
      >
        {liveBadgeText.reticle && (
          <div
            className={`px-2.5 py-1 rounded-lg shadow-lg border text-center whitespace-nowrap backdrop-blur-md ${
              liveBadgeText.reticleTone === 'emerald'
                ? 'bg-emerald-600/92 border-emerald-300 text-white'
                : liveBadgeText.reticleTone === 'amber'
                  ? 'bg-amber-600/92 border-amber-300 text-white'
                  : 'bg-slate-900/88 border-sky-400/70 text-sky-100'
            }`}
          >
            <div className="font-mono text-[11px] font-bold leading-tight">
              {liveBadgeText.reticle}
            </div>
            {liveBadgeText.reticleSub && (
              <div className="text-[9.5px] font-medium opacity-90 leading-tight mt-0.5">
                {liveBadgeText.reticleSub}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3D-Projected Active Stretching Wall Length Badge */}
      <div
        ref={segBadgeRef}
        style={{ opacity: 0 }}
        className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
      >
        {liveBadgeText.segmentLen && (
          <div className="px-2 py-0.5 rounded-md bg-brand-600/92 border border-sky-300/80 text-white font-mono text-[11px] font-bold shadow-lg whitespace-nowrap">
            {liveBadgeText.segmentLen}
          </div>
        )}
      </div>

      {/* Top-Left Live AR Telemetry & Camera Prompt */}
      <div className="absolute top-3 left-3 z-20 flex flex-col items-start gap-1.5 pointer-events-none max-w-[64%]">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-950/78 backdrop-blur-md border border-white/15 text-[11px] text-white shadow-sm">
          <span
            className={`w-2 h-2 rounded-full ${
              cameraActive ? 'bg-emerald-400 animate-pulse' : 'bg-sky-400'
            }`}
          />
          <span className="font-semibold">
            {cameraActive ? 'AR Camera Live' : 'Khung ngắm AR 3D'}
          </span>
          <span className="text-slate-400">•</span>
          <span className="font-mono text-sky-300 flex items-center gap-1">
            <Compass className="w-3 h-3" /> {headingDeg}°
          </span>
          {gyroActive && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9.5px]">
              GYRO
            </span>
          )}
        </div>

        {!cameraActive && (
          <div className="pointer-events-auto flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-900/88 backdrop-blur-md border border-emerald-500/40 shadow-lg">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStartCamera();
              }}
              className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {cameraError ? <VideoOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
              <span>{cameraError ? 'Thử bật lại Camera' : 'Bật Camera thật'}</span>
            </button>
            <span className="text-[10px] text-slate-300 hidden sm:inline">
              {cameraError
                ? 'Đang chạy chế độ AR giả lập (kéo chuột để xoay)'
                : 'Hoặc kéo khung hình để quét thử 3D ngay'}
            </span>
          </div>
        )}
      </div>

      {/* Top-Right Picture-in-Picture Live 2D Radar Mini-Map */}
      <div className="absolute top-3 right-3 z-20 w-28 h-28 sm:w-36 sm:h-36 rounded-2xl bg-slate-950/82 backdrop-blur-md border border-white/15 p-1.5 shadow-xl pointer-events-none flex flex-col">
        <div className="flex items-center justify-between text-[9px] font-mono text-slate-300 px-1 mb-0.5">
          <span className="flex items-center gap-1 text-emerald-400 font-bold">
            <ScanLine className="w-2.5 h-2.5" /> LIVE
          </span>
          <span>
            {walls.length}T • {totalLiveArea > 0 ? `${totalLiveArea.toFixed(1)}m²` : `${openings.length}C`}
          </span>
        </div>
        <svg
          viewBox={`${radarBounds.minX} ${radarBounds.minY} ${radarBounds.size} ${radarBounds.size}`}
          className="flex-1 w-full h-full rounded-lg bg-slate-900/80"
        >
          {/* Closed room polygons */}
          {detectedRooms.map((r) => (
            <polygon
              key={r.id}
              points={r.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="#10B981"
              fillOpacity={0.28}
            />
          ))}

          {/* Camera FOV radar cone */}
          <polygon points={radarConePoints} fill="#38BDF8" fillOpacity={0.22} />

          {/* Scanned walls */}
          {walls.map((w) => (
            <line
              key={w.id}
              x1={w.start.x}
              y1={w.start.y}
              x2={w.end.x}
              y2={w.end.y}
              stroke="#38BDF8"
              strokeWidth={radarBounds.size * 0.025}
              strokeLinecap="round"
            />
          ))}

          {/* Active anchor dot */}
          {activeAnchor && (
            <circle
              cx={activeAnchor.x}
              cy={activeAnchor.y}
              r={radarBounds.size * 0.028}
              fill="#10B981"
            />
          )}

          {/* User camera position dot */}
          <circle
            cx={pose.x}
            cy={pose.z}
            r={radarBounds.size * 0.032}
            fill="#F59E0B"
            stroke="#FFFFFF"
            strokeWidth={radarBounds.size * 0.01}
          />
        </svg>
      </div>

      {/* Bottom-Left Compact Step Pad (useful when scanning large rooms / desktop mode) */}
      {!gyroActive && (
        <div
          className="absolute bottom-3 left-3 z-20 hidden sm:flex items-center gap-1 px-2 py-1 rounded-xl bg-slate-950/75 backdrop-blur-md border border-white/15 text-[10px] text-slate-300"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Move className="w-3 h-3 text-sky-400 mr-0.5" />
          <button
            type="button"
            onClick={() => stepWalk(0.6, 0)}
            className="h-6 px-1.5 rounded bg-white/10 hover:bg-white/20 text-white font-mono cursor-pointer"
            title="Bước tới (W)"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => stepWalk(-0.6, 0)}
            className="h-6 px-1.5 rounded bg-white/10 hover:bg-white/20 text-white font-mono cursor-pointer"
            title="Bước lùi (S)"
          >
            ↓
          </button>
          <button
            type="button"
            onClick={() => stepWalk(0, -0.6)}
            className="h-6 px-1.5 rounded bg-white/10 hover:bg-white/20 text-white font-mono cursor-pointer"
            title="Bước trái (A)"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => stepWalk(0, 0.6)}
            className="h-6 px-1.5 rounded bg-white/10 hover:bg-white/20 text-white font-mono cursor-pointer"
            title="Bước phải (D)"
          >
            →
          </button>
          <span className="text-[9.5px] text-slate-400 pl-1">Kéo để xoay • Chạm sàn để chấm góc</span>
        </div>
      )}

      {/* Center-Bottom Guidance Toast when camera aims above horizon */}
      {liveBadgeText.hintText && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-amber-400/50 text-amber-200 text-[11px] font-medium shadow-lg whitespace-nowrap max-w-[92%] truncate flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>{liveBadgeText.hintText}</span>
        </div>
      )}
    </div>
  );
};
