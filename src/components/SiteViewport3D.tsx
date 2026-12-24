import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { useShallow } from 'zustand/react/shallow';
import { Maximize2, Compass, Move, RotateCw } from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import {
  buildInfraDevice3DMesh,
  getCableRouteSpec,
  getInfraDeviceSpec,
} from '../core/site/siteInfraCatalog';
import { analyzeSiteCctvCoverage } from '../core/analysis/cctvFovEngine';
import { registerActive3DViewport } from '../core/export/scene3DExporter';
import { ViewportTourBar } from './ViewportTourBar';
import { polygonCentroid, roundToMm } from '../core/geometry/geometryEngine';
import {
  getCachedMediaDataUrl,
  loadMediaDataUrl,
  subscribeMediaUpdated,
} from '../core/models/mediaStorage';
import {
  getCachedCustomModel,
  ensureCustomModelLoaded,
  subscribeCustomModelLoaded,
} from '../core/models/customModelLoader';
import type { SiteMasterplan } from '../core/schema/kuboSchema';

function createBuildingLabelTexture(code: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(12, 12, 232, 72, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 128, 38);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(subtitle, 128, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData = { kuboCachedTexture: true };
  return tex;
}

/**
 * Safely disposes all owned WebGL geometries, materials, and textures under `root`
 * while preserving shared custom-model prototypes and cached textures so VRAM never leaks.
 */
function disposeSiteObject3D(root: THREE.Object3D): void {
  if (root.userData?.kuboSharedPrototype) return;
  for (const child of root.children) {
    disposeSiteObject3D(child);
  }
  const meshLike = root as THREE.Mesh & THREE.LineSegments & THREE.Sprite;
  if (meshLike.geometry && typeof meshLike.geometry.dispose === 'function') {
    meshLike.geometry.dispose();
  }
  const mat = meshLike.material;
  if (mat) {
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      const mWithMap = m as THREE.MeshBasicMaterial & { map?: THREE.Texture | null };
      if (mWithMap.map && !mWithMap.map.userData?.kuboCachedTexture) {
        mWithMap.map.dispose();
      }
      if (typeof m.dispose === 'function') m.dispose();
    }
  }
}

function clearSiteGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[group.children.length - 1];
    group.remove(child);
    disposeSiteObject3D(child);
  }
}

export const SiteViewport3D: React.FC = () => {
  const {
    project,
    phaseFilter,
    selection,
    setSelection,
    sunlightMode,
    cameraFitNonce,
    openZoneBuildingDetail,
    showBlindSpotOverlay,
    toggleBlindSpotOverlay,
    cameraPovDeviceId,
    setCameraPovDeviceId,
    cameraFocusRequest,
  } = useKuboStore(
    useShallow((s) => ({
      project: s.project,
      phaseFilter: s.phaseFilter,
      selection: s.selection,
      setSelection: s.setSelection,
      sunlightMode: s.sunlightMode,
      cameraFitNonce: s.cameraFitNonce,
      openZoneBuildingDetail: s.openZoneBuildingDetail,
      showBlindSpotOverlay: s.showBlindSpotOverlay,
      toggleBlindSpotOverlay: s.toggleBlindSpotOverlay,
      cameraPovDeviceId: s.cameraPovDeviceId,
      setCameraPovDeviceId: s.setCameraPovDeviceId,
      cameraFocusRequest: s.cameraFocusRequest,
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
  const rigRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    worldGroup: THREE.Group;
    transformControls: TransformControls;
    transformHelper: THREE.Object3D;
  } | null>(null);
  const underlayTexCacheRef = useRef<{ key: string; texture: THREE.Texture } | null>(null);
  const labelTexCacheRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const transformDragRef = useRef<{
    id: string;
    object: THREE.Object3D;
    position: { x: number; y: number };
    rotation: number;
  } | null>(null);
  const transformCameraSnapshotRef = useRef<{
    position: THREE.Vector3;
    target: THREE.Vector3;
    enableDamping: boolean;
  } | null>(null);
  const transformPointerCapturedRef = useRef(false);
  const [mediaNonce, setMediaNonce] = useState(0);
  const [modelNonce, setModelNonce] = useState(0);
  const [deviceTransformMode, setDeviceTransformMode] = useState<'translate' | 'rotate'>('translate');

  useEffect(() => subscribeMediaUpdated(() => setMediaNonce((n) => n + 1)), []);
  useEffect(() => subscribeCustomModelLoaded(() => setModelNonce((n) => n + 1)), []);

  // Single persistent WebGL context for 3D Campus Masterplan
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const w = Math.max(200, container.clientWidth);
    const h = Math.max(200, container.clientHeight);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(sunlightMode ? 0xe2e8f0 : 0x0b1220);

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.5, 4500);
    camera.position.set(110, 125, 130);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 8;
    controls.maxDistance = 1600;

    const transformControls = new TransformControls(camera, renderer.domElement);
    const transformHelper = transformControls.getHelper();
    scene.add(transformHelper);
    transformControls.enabled = false;

    const suspendOrbitForTransform = () => {
      if (!transformCameraSnapshotRef.current) {
        transformCameraSnapshotRef.current = {
          position: camera.position.clone(),
          target: controls.target.clone(),
          enableDamping: controls.enableDamping,
        };
      }
      controls.enabled = false;
    };
    const restoreTransformCamera = () => {
      const snapshot = transformCameraSnapshotRef.current;
      transformCameraSnapshotRef.current = null;
      if (snapshot) {
        camera.position.copy(snapshot.position);
        controls.target.copy(snapshot.target);
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = snapshot.enableDamping;
      }
      controls.enabled = true;
    };
    const finishDeviceTransform = () => {
      restoreTransformCamera();
      transformPointerCapturedRef.current = false;

      const drag = transformDragRef.current;
      transformDragRef.current = null;
      if (!drag) return;

      const position = {
        x: roundToMm(drag.object.position.x),
        y: roundToMm(drag.object.position.z),
      };
      const yaw = new THREE.Euler().setFromQuaternion(drag.object.quaternion, 'YXZ').y;
      const rotation = THREE.MathUtils.euclideanModulo(Math.PI / 2 - yaw, Math.PI * 2);
      const rotationDelta = Math.atan2(
        Math.sin(rotation - drag.rotation),
        Math.cos(rotation - drag.rotation)
      );
      if (
        Math.abs(position.x - drag.position.x) > 0.001 ||
        Math.abs(position.y - drag.position.y) > 0.001 ||
        Math.abs(rotationDelta) > 0.001
      ) {
        useKuboStore.getState().updateSiteDevice(drag.id, { position, rotation });
      }
    };
    transformControls.addEventListener('dragging-changed', (event) => {
      if (!event.value) {
        finishDeviceTransform();
        return;
      }

      suspendOrbitForTransform();
      const object = transformControls.object;
      const id = object?.userData?.kuboSiteId;
      if (object?.userData?.kuboSiteType !== 'site_device' || typeof id !== 'string') return;
      const device = useKuboStore
        .getState()
        .project.site?.devices.find((entry) => entry.id === id);
      if (!device) return;
      transformDragRef.current = {
        id,
        object,
        position: { ...device.position },
        rotation: device.rotation,
      };
    });

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.15);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.35);
    sun.position.set(120, 220, 140);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -220;
    sun.shadow.camera.right = 220;
    sun.shadow.camera.top = 220;
    sun.shadow.camera.bottom = -220;
    sun.shadow.camera.far = 800;
    scene.add(sun);

    const grid = new THREE.GridHelper(600, 60, 0x3b82f6, 0x334155);
    grid.position.y = -0.02;
    scene.add(grid);

    const worldGroup = new THREE.Group();
    scene.add(worldGroup);

    rigRef.current = {
      scene,
      camera,
      renderer,
      controls,
      worldGroup,
      transformControls,
      transformHelper,
    };

    const ro = new ResizeObserver(() => {
      const rw = Math.max(200, container.clientWidth);
      const rh = Math.max(200, container.clientHeight);
      camera.aspect = rw / rh;
      camera.updateProjectionMatrix();
      renderer.setSize(rw, rh);
    });
    ro.observe(container);

    // Click to select, double-click a building in 3D to drill inside!
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onTransformPointerDownCapture = (e: PointerEvent) => {
      if (e.button !== 0 || !transformControls.enabled) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(pointer, camera);
      if (raycaster.intersectObject(transformHelper, true).length === 0) return;

      transformPointerCapturedRef.current = true;
      pointerStartedOnTransform = true;
      suspendOrbitForTransform();
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture may not be available in every browser.
      }
    };
    let downX = 0;
    let downY = 0;
    let pointerStartedOnTransform = false;

    const findSiteHit = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(worldGroup.children, true);
      for (const h of hits) {
        let cur: THREE.Object3D | null = h.object;
        while (cur) {
          if (cur.userData?.kuboSiteType && cur.userData?.kuboSiteId) {
            return {
              type: cur.userData.kuboSiteType as 'site_zone' | 'site_device' | 'site_cable' | 'site_path',
              id: cur.userData.kuboSiteId as string,
            };
          }
          cur = cur.parent;
        }
      }
      return null;
    };

    const onDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      const wasTransformClick = pointerStartedOnTransform || transformPointerCapturedRef.current;
      pointerStartedOnTransform = false;
      if (wasTransformClick) return;
      if (e.button !== 0 || Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const hit = findSiteHit(e.clientX, e.clientY);
      setSelection(hit);
    };
    const onDblClick = (e: MouseEvent) => {
      const hit = findSiteHit(e.clientX, e.clientY);
      if (hit?.type === 'site_zone') {
        openZoneBuildingDetail(hit.id);
      }
    };
    const onWindowPointerUp = () => {
      if (transformPointerCapturedRef.current && !transformControls.dragging) {
        transformPointerCapturedRef.current = false;
        restoreTransformCamera();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onTransformPointerDownCapture, { capture: true });
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('dblclick', onDblClick);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      renderer.render(scene, camera);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      // Skip GPU work when hidden (e.g. 2D-only mode or background browser tab)
      if (document.hidden || container.offsetParent === null) return;
      if (!transformControls.dragging) controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onTransformPointerDownCapture, { capture: true });
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('dblclick', onDblClick);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      clearSiteGroup(worldGroup);
      if (underlayTexCacheRef.current) {
        underlayTexCacheRef.current.texture.dispose();
        underlayTexCacheRef.current = null;
      }
      labelTexCacheRef.current.forEach((tex) => tex.dispose());
      labelTexCacheRef.current.clear();
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach((m) => m.dispose());
      } else {
        grid.material.dispose();
      }
      transformControls.detach();
      transformControls.dispose();
      scene.remove(transformHelper);
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      rigRef.current = null;
      container.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (rigRef.current) {
      rigRef.current.scene.background = new THREE.Color(sunlightMode ? 0xe2e8f0 : 0x0b1220);
    }
  }, [sunlightMode]);

  // Rebuild 3D Site Masterplan meshes cleanly when site data changes (with full GPU disposal & texture caching!)
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const { worldGroup } = rig;
    rig.transformControls.detach();
    clearSiteGroup(worldGroup);

    const matchPhase = (p: string) => (phaseFilter === 'all' ? true : p === phaseFilter);

    // 1. Site Underlay Image on 3D Ground Plane (cached GPU texture — zero reload flicker on click!)
    if (site.underlay && site.underlay.visible && site.underlay.showIn3D) {
      const src = site.underlay.dataUrl || getCachedMediaDataUrl(site.underlay.id);
      if (src) {
        const cacheKey = `${site.underlay.id}:${src.length}:${src.slice(0, 48)}`;
        let tex: THREE.Texture;
        if (underlayTexCacheRef.current?.key === cacheKey) {
          tex = underlayTexCacheRef.current.texture;
        } else {
          if (underlayTexCacheRef.current) {
            underlayTexCacheRef.current.texture.dispose();
          }
          tex = new THREE.TextureLoader().load(src);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.userData = { kuboCachedTexture: true };
          underlayTexCacheRef.current = { key: cacheKey, texture: tex };
        }
        const plane = new THREE.Mesh(
          new THREE.PlaneGeometry(site.underlay.widthMeters, site.underlay.heightMeters),
          new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            opacity: Math.min(0.95, site.underlay.opacity + 0.15),
          })
        );
        plane.rotation.x = -Math.PI / 2;
        plane.rotation.z = -site.underlay.rotation;
        plane.position.set(site.underlay.offsetX, 0.02, site.underlay.offsetY);
        worldGroup.add(plane);
      } else {
        void loadMediaDataUrl(site.underlay.id);
      }
    }

    // 2. Site AutoCAD DXF Vector Lines on 3D Ground
    if (site.dxfLines && site.dxfLines.length > 0) {
      const positions = new Float32Array(site.dxfLines.length * 6);
      for (let i = 0; i < site.dxfLines.length; i++) {
        const s = site.dxfLines[i];
        const o = i * 6;
        positions[o] = s.x1;
        positions[o + 1] = 0.06;
        positions[o + 2] = s.y1;
        positions[o + 3] = s.x2;
        positions[o + 4] = 0.06;
        positions[o + 5] = s.y2;
      }
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const lineSegs = new THREE.LineSegments(
        lineGeo,
        new THREE.LineBasicMaterial({
          color: sunlightMode ? 0x475569 : 0x94a3b8,
          transparent: true,
          opacity: 0.65,
        })
      );
      worldGroup.add(lineSegs);
    }

    // 2b. Manual Site Roads & Perimeter Boundary Fences in 3D
    for (const sp of site.paths ?? []) {
      if (!matchPhase(sp.phase) || sp.points.length < 2) continue;
      const isSelected = selection?.type === 'site_path' && selection.id === sp.id;
      const pathGroup = new THREE.Group();
      pathGroup.userData = { kuboSiteType: 'site_path', kuboSiteId: sp.id };
      const segCount = sp.closed ? sp.points.length : sp.points.length - 1;

      if (sp.type === 'road') {
        const roadMat = new THREE.MeshStandardMaterial({
          color: isSelected ? 0x3b82f6 : 0x334155,
          roughness: 0.9,
          metalness: 0.05,
        });
        const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
        const roadH = Math.max(0.05, sp.height);

        for (let i = 0; i < segCount; i++) {
          const a = sp.points[i];
          const b = sp.points[(i + 1) % sp.points.length];
          const dx = b.x - a.x;
          const dz = b.y - a.y;
          const len = Math.hypot(dx, dz);
          if (len < 0.2) continue;
          const ang = Math.atan2(dz, dx);

          const segMesh = new THREE.Mesh(new THREE.BoxGeometry(len, roadH, sp.width), roadMat);
          segMesh.position.set((a.x + b.x) / 2, roadH / 2 + 0.01, (a.y + b.y) / 2);
          segMesh.rotation.y = -ang;
          segMesh.receiveShadow = true;
          pathGroup.add(segMesh);

          // Dashed yellow centerline markings
          const dashCount = Math.floor(len / 5);
          for (let d = 0; d < dashCount; d++) {
            const t = (d + 0.5) / Math.max(1, dashCount);
            const dash = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.015, 0.18), stripeMat);
            dash.position.set(a.x + dx * t, roadH + 0.02, a.y + dz * t);
            dash.rotation.y = -ang;
            pathGroup.add(dash);
          }
        }
        // Smooth round corner joints
        for (const p of sp.points) {
          const joint = new THREE.Mesh(
            new THREE.CylinderGeometry(sp.width / 2, sp.width / 2, roadH, 16),
            roadMat
          );
          joint.position.set(p.x, roadH / 2 + 0.01, p.y);
          joint.receiveShadow = true;
          pathGroup.add(joint);
        }
      } else {
        // Perimeter Fence / Concrete Wall + Pillars
        const wallMat = new THREE.MeshStandardMaterial({
          color: isSelected ? 0x3b82f6 : 0x94a3b8,
          roughness: 0.78,
          metalness: 0.1,
        });
        const pillarMat = new THREE.MeshStandardMaterial({
          color: isSelected ? 0x60a5fa : 0x64748b,
          roughness: 0.7,
        });
        const h = Math.max(0.6, sp.height);
        const thick = Math.max(0.25, sp.width);

        for (let i = 0; i < segCount; i++) {
          const a = sp.points[i];
          const b = sp.points[(i + 1) % sp.points.length];
          const dx = b.x - a.x;
          const dz = b.y - a.y;
          const len = Math.hypot(dx, dz);
          if (len < 0.2) continue;
          const ang = Math.atan2(dz, dx);

          const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(len, h, thick), wallMat);
          wallMesh.position.set((a.x + b.x) / 2, h / 2, (a.y + b.y) / 2);
          wallMesh.rotation.y = -ang;
          wallMesh.castShadow = true;
          wallMesh.receiveShadow = true;
          pathGroup.add(wallMesh);

          const pillarCount = Math.max(1, Math.floor(len / 12));
          for (let k = 0; k <= pillarCount; k++) {
            const t = k / pillarCount;
            const pillar = new THREE.Mesh(
              new THREE.BoxGeometry(thick * 2.1, h + 0.3, thick * 2.1),
              pillarMat
            );
            pillar.position.set(a.x + dx * t, (h + 0.3) / 2, a.y + dz * t);
            pillar.castShadow = true;
            pathGroup.add(pillar);
          }
        }
      }

      worldGroup.add(pathGroup);
    }

    // 3. Extruded 3D Building / Warehouse Massings
    for (const zone of site.zones) {
      if (!matchPhase(zone.phase) || zone.polygon.length < 3) continue;
      const isSelected = selection?.type === 'site_zone' && selection.id === zone.id;
      const shape = new THREE.Shape();
      // Shape XY maps to XZ with -Y -> +Z when rotated -PI/2 around X
      shape.moveTo(zone.polygon[0].x, -zone.polygon[0].y);
      for (let i = 1; i < zone.polygon.length; i++) {
        shape.lineTo(zone.polygon[i].x, -zone.polygon[i].y);
      }
      shape.closePath();

      const h = Math.max(0.3, zone.heightMeters);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);

      const zoneGroup = new THREE.Group();
      zoneGroup.userData = { kuboSiteType: 'site_zone', kuboSiteId: zone.id };

      const mat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x2563eb : new THREE.Color(zone.color),
        roughness: 0.65,
        metalness: 0.15,
        transparent: true,
        opacity: isSelected ? 0.92 : 0.78,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      zoneGroup.add(mesh);

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 20),
        new THREE.LineBasicMaterial({ color: isSelected ? 0x93c5fd : 0xe2e8f0 })
      );
      zoneGroup.add(edges);

      const cent = polygonCentroid(zone.polygon);
      const subLbl = `${zone.plannedAreaM2.toFixed(0)} m²`;
      const lblKey = `${zone.code}|${subLbl}`;
      let labelTex = labelTexCacheRef.current.get(lblKey);
      if (!labelTex) {
        if (labelTexCacheRef.current.size > 160) {
          labelTexCacheRef.current.forEach((t) => t.dispose());
          labelTexCacheRef.current.clear();
        }
        labelTex = createBuildingLabelTexture(zone.code, subLbl);
        labelTexCacheRef.current.set(lblKey, labelTex);
      }
      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false })
      );
      label.scale.set(12, 4.5, 1);
      label.position.set(cent.x, h + 3.2, cent.y);
      zoneGroup.add(label);

      worldGroup.add(zoneGroup);
    }

    // 4. 3D Glowing Cable / Conduit Routes
    for (const route of site.routes) {
      if (!matchPhase(route.phase) || route.points.length < 2) continue;
      const spec = getCableRouteSpec(route.type);
      const isSelected = selection?.type === 'site_cable' && selection.id === route.id;
      const routeGroup = new THREE.Group();
      routeGroup.userData = { kuboSiteType: 'site_cable', kuboSiteId: route.id };

      const radius = isSelected ? 0.55 : route.type === 'fiber_optic' ? 0.42 : 0.28;
      const mat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x60a5fa : new THREE.Color(spec.color),
        emissive: isSelected ? 0x2563eb : new THREE.Color(spec.color),
        emissiveIntensity: isSelected ? 0.65 : 0.28,
        roughness: 0.35,
      });

      for (let i = 1; i < route.points.length; i++) {
        const a = new THREE.Vector3(route.points[i - 1].x, 0.35, route.points[i - 1].y);
        const b = new THREE.Vector3(route.points[i].x, 0.35, route.points[i].y);
        const segLen = a.distanceTo(b);
        if (segLen < 0.05) continue;
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, segLen, 10), mat);
        cyl.position.copy(a).add(b).multiplyScalar(0.5);
        cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        routeGroup.add(cyl);
      }

      worldGroup.add(routeGroup);
    }

    // 5. 3D ELV Devices (supports linked Custom .GLB models like imported AXIS cameras!)
    for (const dev of site.devices) {
      if (!matchPhase(dev.phase)) continue;
      const isSelected = selection?.type === 'site_device' && selection.id === dev.id;

      if (dev.customModelId) {
        const cached = getCachedCustomModel(dev.customModelId);
        if (cached) {
          const holder = new THREE.Group();
          const clone = cached.prototype.clone(true);
          clone.userData = { ...clone.userData, kuboSharedPrototype: true };
          // Scale custom model nicely so it is visible on campus scale (at least 1.6m visual icon)
          const maxAxis = Math.max(
            0.1,
            cached.naturalSize.width,
            cached.naturalSize.depth,
            cached.naturalSize.height
          );
          const visScale = maxAxis < 1.2 ? 1.8 / maxAxis : 1;
          clone.scale.setScalar(visScale);
          clone.position.y = Math.max(0.2, dev.elevationOffset);
          holder.add(clone);
          holder.position.set(dev.position.x, 0, dev.position.y);
          holder.rotation.y = Math.PI / 2 - dev.rotation;
          holder.userData = { kuboSiteType: 'site_device', kuboSiteId: dev.id };
          worldGroup.add(holder);
          continue;
        } else {
          const asset = (project.customModels ?? []).find((m) => m.id === dev.customModelId);
          if (asset) void ensureCustomModelLoaded(asset);
        }
      }

      const mesh = buildInfraDevice3DMesh(dev, { isSelected });
      worldGroup.add(mesh);
    }

    // 6. Raycasted 3D CCTV Coverage & Blind-Spot Overlay (when toggled on)
    if (showBlindSpotOverlay) {
      const report = analyzeSiteCctvCoverage(site, 36);
      const visMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const blindMat = new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const makeGroundPoly = (pts: Array<{ x: number; y: number }>, mat: THREE.Material, yElev: number) => {
        if (pts.length < 3) return null;
        const shape = new THREE.Shape();
        shape.moveTo(pts[0].x, -pts[0].y);
        for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, -pts[i].y);
        shape.closePath();
        const geom = new THREE.ShapeGeometry(shape);
        geom.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.y = yElev;
        return mesh;
      };
      for (const cam of report.cameras) {
        const visMesh = makeGroundPoly(cam.visiblePolygon, visMat, 0.22);
        if (visMesh) worldGroup.add(visMesh);
        for (const w of cam.blindSpotWedges) {
          const blindMesh = makeGroundPoly(w.polygon, blindMat, 0.26);
          if (blindMesh) worldGroup.add(blindMesh);
        }
      }
    }
  }, [site, project.customModels, phaseFilter, selection, sunlightMode, mediaNonce, modelNonce, showBlindSpotOverlay]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const transformControls = rig.transformControls;
    if (selection?.type !== 'site_device') {
      transformControls.detach();
      transformControls.enabled = false;
      return;
    }

    let target: THREE.Object3D | null = null;
    rig.worldGroup.traverse((object) => {
      if (
        object.userData?.kuboSiteType === 'site_device' &&
        object.userData?.kuboSiteId === selection.id
      ) {
        target = object;
      }
    });
    if (!target) {
      transformControls.detach();
      transformControls.enabled = false;
      return;
    }

    transformControls.attach(target);
    transformControls.setMode(deviceTransformMode);
    transformControls.setSpace(deviceTransformMode === 'rotate' ? 'local' : 'world');
    transformControls.setSize(4);
    transformControls.showX = deviceTransformMode === 'translate';
    transformControls.showY = deviceTransformMode === 'rotate';
    transformControls.showZ = deviceTransformMode === 'translate';
    transformControls.enabled = true;
  }, [
    deviceTransformMode,
    mediaNonce,
    modelNonce,
    phaseFilter,
    project.customModels,
    selection,
    site,
    sunlightMode,
  ]);

  const fitCamera3D = () => {
    const rig = rigRef.current;
    if (!rig) return;
    const box = new THREE.Box3().setFromObject(rig.worldGroup);
    if (box.isEmpty()) {
      rig.controls.target.set(0, 0, 0);
      rig.camera.position.set(95, 110, 115);
      rig.controls.update();
      return;
    }
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const span = Math.max(40, Math.hypot(size.x, size.z) * 0.72);
    rig.controls.target.set(center.x, 0, center.z);
    rig.camera.position.set(center.x + span * 0.75, span * 0.85, center.z + span * 0.85);
    rig.controls.update();
  };

  useEffect(() => {
    fitCamera3D();
  }, [cameraFitNonce]);

  // Register live 3D scene for .GLB / .USDZ / Branded PDF snapshot export
  useEffect(() => {
    registerActive3DViewport('site', {
      getWorldGroup: () => rigRef.current?.worldGroup ?? null,
      captureSnapshotDataUrl: () => {
        const rig = rigRef.current;
        if (!rig) return null;
        rig.renderer.render(rig.scene, rig.camera);
        try {
          return rig.renderer.domElement.toDataURL('image/png');
        } catch {
          return null;
        }
      },
    });
    return () => registerActive3DViewport('site', null);
  }, []);

  // Respond to cameraFocusRequest (Bookmarks / Comments)
  useEffect(() => {
    if (!cameraFocusRequest || cameraFocusRequest.scope !== 'site') return;
    const rig = rigRef.current;
    if (!rig) return;
    rig.camera.position.set(
      cameraFocusRequest.position.x,
      cameraFocusRequest.position.z,
      cameraFocusRequest.position.y
    );
    rig.controls.target.set(
      cameraFocusRequest.target.x,
      cameraFocusRequest.target.z,
      cameraFocusRequest.target.y
    );
    if (cameraFocusRequest.fov) {
      rig.camera.fov = cameraFocusRequest.fov;
      rig.camera.updateProjectionMatrix();
    }
    rig.controls.update();
  }, [cameraFocusRequest]);

  // Camera POV Mode ("Xem qua ống kính Camera CCTV")
  const povCameraDevice = useMemo(
    () => (cameraPovDeviceId ? site.devices.find((d) => d.id === cameraPovDeviceId) ?? null : null),
    [cameraPovDeviceId, site.devices]
  );

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    if (!povCameraDevice) {
      if (rig.camera.fov !== 48) {
        rig.camera.fov = 48;
        rig.camera.updateProjectionMatrix();
      }
      return;
    }
    const spec = getInfraDeviceSpec(povCameraDevice.type);
    const fov = Math.max(40, Math.min(115, povCameraDevice.fovDeg ?? spec.defaultFovDeg ?? 75));
    const range = povCameraDevice.fovRange ?? spec.defaultFovRange ?? 24;
    const eyeY = Math.max(1.8, povCameraDevice.elevationOffset);
    const lookDist = Math.max(8, range * 0.65);
    const tx = povCameraDevice.position.x + Math.cos(povCameraDevice.rotation) * lookDist;
    const tz = povCameraDevice.position.y + Math.sin(povCameraDevice.rotation) * lookDist;

    rig.camera.fov = fov;
    rig.camera.updateProjectionMatrix();
    rig.camera.position.set(povCameraDevice.position.x, eyeY, povCameraDevice.position.y);
    rig.controls.target.set(tx, Math.max(0.4, eyeY * 0.25), tz);
    rig.controls.update();
  }, [povCameraDevice]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950 select-none">
      <div ref={containerRef} className="w-full h-full" />

      {povCameraDevice && (
        <div className="absolute inset-0 pointer-events-none border-4 border-emerald-500/70 z-20">
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-xl bg-slate-950/85 border border-emerald-500/60 text-emerald-300 text-xs font-mono flex items-center gap-3 pointer-events-auto shadow-xl">
            <span className="inline-block w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            <span>REC · CCTV POV: {povCameraDevice.code} ({povCameraDevice.name})</span>
            {povCameraDevice.deployment?.ipAddress && (
              <span className="text-sky-300">{povCameraDevice.deployment.ipAddress}</span>
            )}
            <button
              type="button"
              onClick={() => {
                setCameraPovDeviceId(null);
                fitCamera3D();
              }}
              className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-sans font-bold cursor-pointer"
            >
              Thoát POV
            </button>
          </div>
        </div>
      )}

      <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-surface-panel/90 border border-surface-border backdrop-blur-md text-[11px] font-semibold text-ink-primary flex items-center gap-1.5 pointer-events-none">
        <span className="w-2 h-2 rounded-full bg-brand-500" />
        <span>3D Tổng mặt bằng khu vực</span>
        <span className="text-ink-muted hidden sm:inline">• Nhấp đúp nhà kho để mở bên trong</span>
      </div>

      {selection?.type === 'site_device' && (
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-lg bg-surface-panel/95 border border-surface-border p-1 shadow-lg">
          <button
            type="button"
            aria-pressed={deviceTransformMode === 'translate'}
            onClick={() => setDeviceTransformMode('translate')}
            title="Kéo gizmo để di chuyển thiết bị"
            className={`h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              deviceTransformMode === 'translate'
                ? 'bg-brand-600 text-white'
                : 'text-ink-secondary hover:bg-surface-elevated'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            Di chuyển
          </button>
          <button
            type="button"
            aria-pressed={deviceTransformMode === 'rotate'}
            onClick={() => setDeviceTransformMode('rotate')}
            title="Kéo vòng gizmo để xoay thiết bị"
            className={`h-7 px-2 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              deviceTransformMode === 'rotate'
                ? 'bg-brand-600 text-white'
                : 'text-ink-secondary hover:bg-surface-elevated'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            Xoay
          </button>
        </div>
      )}

      <div className="absolute bottom-2.5 right-2.5 flex flex-wrap items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={toggleBlindSpotOverlay}
          title="Bật/tắt mô phỏng vùng phủ & điểm mù Camera 3D"
          className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-md ${
            showBlindSpotOverlay
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-surface-panel/90 border-surface-border text-ink-primary hover:border-brand-500'
          }`}
        >
          <span>Điểm mù CCTV</span>
        </button>
        <ViewportTourBar
          scope="site"
          getCameraState={() => {
            const rig = rigRef.current;
            if (!rig) return null;
            return {
              position: { x: rig.camera.position.x, y: rig.camera.position.z, z: rig.camera.position.y },
              target: { x: rig.controls.target.x, y: rig.controls.target.z, z: rig.controls.target.y },
              fov: rig.camera.fov,
            };
          }}
          getCanvasElement={() => rigRef.current?.renderer.domElement ?? null}
          getExportRoot={() => rigRef.current?.worldGroup ?? null}
          onFlyTo={(pos, target, fov) => {
            const rig = rigRef.current;
            if (!rig) return;
            rig.camera.position.set(pos.x, pos.z, pos.y);
            rig.controls.target.set(target.x, target.z, target.y);
            if (fov) {
              rig.camera.fov = fov;
              rig.camera.updateProjectionMatrix();
            }
            rig.controls.update();
          }}
        />
        <button
          type="button"
          onClick={() => {
            const rig = rigRef.current;
            if (!rig) return;
            const target = rig.controls.target.clone();
            const dist = Math.max(80, rig.camera.position.distanceTo(target));
            rig.camera.position.set(target.x, dist, target.z + 0.1);
            rig.controls.update();
          }}
          className="h-8 px-2.5 rounded-lg bg-surface-panel/90 border border-surface-border text-[11px] font-semibold text-ink-primary hover:border-brand-500 flex items-center gap-1 cursor-pointer backdrop-blur-md"
        >
          <Compass className="w-3.5 h-3.5 text-brand-400" />
          <span>Nhìn từ trên</span>
        </button>
        <button
          type="button"
          onClick={fitCamera3D}
          className="h-8 px-2.5 rounded-lg bg-surface-panel/90 border border-surface-border text-[11px] font-semibold text-ink-primary hover:border-brand-500 flex items-center gap-1 cursor-pointer backdrop-blur-md"
        >
          <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Toàn khu</span>
        </button>
      </div>
    </div>
  );
};
