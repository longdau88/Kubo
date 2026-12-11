import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Eye, RotateCcw, Box } from 'lucide-react';
import { useKuboStore } from '../store/useKuboStore';
import { computeWallSolidBoxes, wallAngle } from '../core/geometry/geometryEngine';
import type { SitePin } from '../core/schema/kuboSchema';

const PIN_HEX_MAP: Record<SitePin['category'], number> = {
  mep_electric: 0xf59e0b,
  mep_plumbing: 0x0ea5e9,
  defect: 0xf43f5e,
  note: 0x8b5cf6,
  photo: 0x10b981,
};

export const Viewport3D: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { project, selection, setSelection, sunlightMode, setMobileSheetOpen } = useKuboStore();
  const floor = project.floors[0];

  const sceneRef = useRef<THREE.Scene | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);

  // Initialize Three.js WebGL Engine once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      200
    );
    camera.position.set(8.2, 11.5, 11.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 2.5;
    controls.maxDistance = 45;
    controls.target.set(0, 1.0, 0);
    controlsRef.current = controls;

    // Architectural Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.95);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    dirLight.position.set(10, 16, 8);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 45;
    const d = 14;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fillLight.position.set(-10, 8, -8);
    scene.add(fillLight);

    // Subtle ground grid
    const grid = new THREE.GridHelper(32, 32, 0x3b82f6, 0x334155);
    grid.position.y = -0.01;
    scene.add(grid);
    gridRef.current = grid;

    // Ground plane to catch crisp architectural shadows
    const groundGeo = new THREE.PlaneGeometry(60, 60);
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.22 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.008;
    ground.receiveShadow = true;
    scene.add(ground);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    // Raycasting for 3D selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      // Only treat as click if user didn't drag orbit camera
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(modelGroup.children, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.kuboType && obj.userData?.kuboId) {
            setSelection({ type: obj.userData.kuboType, id: obj.userData.kuboId });
            if (window.innerWidth < 1024) setMobileSheetOpen(true);
            return;
          }
          obj = obj.parent;
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for smooth split-view / mobile orientation changes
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
    ro.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [setSelection, setMobileSheetOpen]);

  // Update background color when toggling Sunlight Mode
  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(sunlightMode ? 0xf1f5f9 : 0x0f172a);
    }
    if (gridRef.current) {
      const mat = gridRef.current.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) {
        mat.forEach((m) => ((m as THREE.LineBasicMaterial).opacity = sunlightMode ? 0.3 : 0.45));
      }
    }
  }, [sunlightMode]);

  // Rebuild 3D parametric geometry whenever FloorLevel or selection changes
  useEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;

    // Dispose previous meshes cleanly
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const mesh = node as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
    }

    const matLookup = new Map(project.materials.map((m) => [m.id, m]));

    // 1. Floor Slabs from detected/defined Rooms
    for (const room of floor.rooms) {
      if (room.polygon.length < 3) continue;
      const shape = new THREE.Shape();
      // Map 2D (x, y) to 3D ground (x, -y) before rotating -90deg around X so 3D matches 2D plan orientation!
      shape.moveTo(room.polygon[0].x, -room.polygon[0].y);
      for (let i = 1; i < room.polygon.length; i++) {
        shape.lineTo(room.polygon[i].x, -room.polygon[i].y);
      }
      shape.closePath();

      const floorGeo = new THREE.ShapeGeometry(shape);
      const matDef = matLookup.get(room.floorMaterialId);
      const isSelected = selection?.type === 'room' && selection.id === room.id;

      const floorMat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x3b82f6 : new THREE.Color(matDef?.color ?? '#C29B6F'),
        roughness: room.floorMaterialId.includes('tile') ? 0.35 : 0.72,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });

      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.y = 0.015;
      floorMesh.receiveShadow = true;
      floorMesh.userData = { kuboType: 'room', kuboId: room.id };
      group.add(floorMesh);
    }

    // 2. Walls with real 3D cutouts around Doors & Windows
    for (const wall of floor.walls) {
      const wallOpenings = floor.openings.filter((o) => o.wallId === wall.id);
      const boxes = computeWallSolidBoxes(wall, wallOpenings);
      const angle = wallAngle(wall);
      const isSelected = selection?.type === 'wall' && selection.id === wall.id;
      const matDef = matLookup.get(wall.materialId);

      const wallColor = isSelected
        ? new THREE.Color(0x3b82f6)
        : wall.phase === 'demolish'
          ? new THREE.Color(0xf43f5e)
          : wall.phase === 'new'
            ? new THREE.Color(0xd1fae5)
            : new THREE.Color(matDef?.color ?? '#E2E8F0');

      const wallMat = new THREE.MeshStandardMaterial({
        color: wallColor,
        roughness: 0.85,
        metalness: 0.02,
        transparent: wall.phase === 'demolish',
        opacity: wall.phase === 'demolish' ? 0.45 : 1,
      });

      const wallGroup = new THREE.Group();
      // Position at wall.start on 3D plane (x, 0, y) and rotate by -angle around Y
      wallGroup.position.set(wall.start.x, 0, wall.start.y);
      wallGroup.rotation.y = -angle;
      wallGroup.userData = { kuboType: 'wall', kuboId: wall.id };

      for (const box of boxes) {
        const segW = box.xEnd - box.xStart;
        const segH = box.yTop - box.yBottom;
        if (segW < 0.005 || segH < 0.005) continue;

        const geo = new THREE.BoxGeometry(segW, segH, wall.thickness);
        const mesh = new THREE.Mesh(geo, wallMat);
        mesh.position.set(box.xStart + segW / 2, box.yBottom + segH / 2, 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { kuboType: 'wall', kuboId: wall.id };
        wallGroup.add(mesh);
      }

      // 3. Render 3D Door / Window frames & glass inside the wall cutouts
      for (const op of wallOpenings) {
        const opSelected = selection?.type === 'opening' && selection.id === op.id;
        const opGroup = new THREE.Group();
        opGroup.position.set(op.offsetFromStart, op.sillHeight + op.height / 2, 0);
        opGroup.userData = { kuboType: 'opening', kuboId: op.id };

        const frameThick = 0.05;
        const frameDepth = wall.thickness + 0.03;
        const frameMat = new THREE.MeshStandardMaterial({
          color: opSelected ? 0x2563eb : op.type === 'door' ? 0x78350f : 0x334155,
          roughness: 0.5,
          metalness: op.type === 'window' ? 0.45 : 0.1,
        });

        // Left & Right Jambs
        const jambGeo = new THREE.BoxGeometry(frameThick, op.height, frameDepth);
        const leftJamb = new THREE.Mesh(jambGeo, frameMat);
        leftJamb.position.x = -op.width / 2 + frameThick / 2;
        const rightJamb = new THREE.Mesh(jambGeo, frameMat);
        rightJamb.position.x = op.width / 2 - frameThick / 2;
        opGroup.add(leftJamb, rightJamb);

        // Top Header Frame
        const headGeo = new THREE.BoxGeometry(op.width, frameThick, frameDepth);
        const topHead = new THREE.Mesh(headGeo, frameMat);
        topHead.position.y = op.height / 2 - frameThick / 2;
        opGroup.add(topHead);

        if (op.type === 'door') {
          // Slightly ajar realistic wood door panel
          const panelW = Math.max(0.1, op.width - frameThick * 2);
          const panelH = Math.max(0.1, op.height - frameThick);
          const panelGeo = new THREE.BoxGeometry(panelW, panelH, 0.045);
          const panelMat = new THREE.MeshStandardMaterial({
            color: opSelected ? 0x60a5fa : 0xb45309,
            roughness: 0.6,
          });
          const pivot = new THREE.Group();
          pivot.position.set(-panelW / 2, -frameThick / 2, 0);
          pivot.rotation.y = 0.48; // open ~27 degrees
          const panelMesh = new THREE.Mesh(panelGeo, panelMat);
          panelMesh.position.x = panelW / 2;
          panelMesh.castShadow = true;
          pivot.add(panelMesh);
          opGroup.add(pivot);
        } else {
          // Bottom sill frame + translucent architectural glass pane
          const sillMesh = new THREE.Mesh(headGeo, frameMat);
          sillMesh.position.y = -op.height / 2 + frameThick / 2;
          opGroup.add(sillMesh);

          const glassGeo = new THREE.BoxGeometry(
            Math.max(0.1, op.width - frameThick * 2),
            Math.max(0.1, op.height - frameThick * 2),
            0.02
          );
          const glassMat = new THREE.MeshPhysicalMaterial({
            color: opSelected ? 0x3b82f6 : 0x7dd3fc,
            transparent: true,
            opacity: 0.36,
            roughness: 0.1,
            metalness: 0.1,
          });
          const glassMesh = new THREE.Mesh(glassGeo, glassMat);
          opGroup.add(glassMesh);
        }

        wallGroup.add(opGroup);
      }

      group.add(wallGroup);
    }

    // 4. 3D Site Pins (MEP / Defect / Notes)
    for (const pin of floor.pins) {
      const isSelected = selection?.type === 'pin' && selection.id === pin.id;
      const color = isSelected ? 0x2563eb : PIN_HEX_MAP[pin.category];

      const pinGroup = new THREE.Group();
      pinGroup.position.set(pin.position.x, 0, pin.position.y);
      pinGroup.userData = { kuboType: 'pin', kuboId: pin.id };

      const height = Math.max(0.5, pin.position.z);
      const stemGeo = new THREE.CylinderGeometry(0.02, 0.02, height, 8);
      const stemMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 });
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = height / 2;
      pinGroup.add(stem);

      const headGeo = new THREE.SphereGeometry(isSelected ? 0.18 : 0.14, 16, 16);
      const headMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.4,
        roughness: 0.25,
      });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = height;
      head.castShadow = true;
      pinGroup.add(head);

      group.add(pinGroup);
    }
  }, [floor, project.materials, selection]);

  const setCameraPreset = (preset: 'iso' | 'top' | 'front') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    ctrl.target.set(0, 1.0, 0);
    if (preset === 'iso') {
      cam.position.set(9.5, 9.2, 10.5);
    } else if (preset === 'top') {
      cam.position.set(0, 16, 0.01);
    } else {
      cam.position.set(0, 4.2, 12.5);
    }
    ctrl.update();
  };

  return (
    <div className="relative w-full h-full bg-surface-canvas overflow-hidden select-none">
      {/* Top-Left 3D Status Pill */}
      <div className="absolute top-3 left-3 z-10 pointer-events-none">
        <div className="px-2.5 py-1 rounded-lg bg-surface-panel/90 backdrop-blur-sm border border-surface-border text-[11px] font-semibold text-ink-primary shadow-sm flex items-center gap-1.5">
          <Box className="w-3.5 h-3.5 text-emerald-500" />
          Mô hình 3D Thời gian thực
          <span className="text-ink-muted font-normal hidden sm:inline">• Kéo để xoay • Cuộn để thu phóng</span>
        </div>
      </div>

      {/* Camera Preset Controls */}
      <div className="absolute bottom-20 md:bottom-4 right-3 z-10 flex items-center gap-1.5 p-1.5 rounded-xl bg-surface-panel/90 backdrop-blur-md border border-surface-border shadow-lg">
        <button
          type="button"
          onClick={() => setCameraPreset('iso')}
          className="h-8 px-2.5 rounded-lg text-xs font-semibold text-ink-primary hover:bg-surface-elevated flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-brand-500" />
          <span>Iso</span>
        </button>
        <button
          type="button"
          onClick={() => setCameraPreset('top')}
          className="h-8 px-2.5 rounded-lg text-xs font-semibold text-ink-primary hover:bg-surface-elevated flex items-center gap-1 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-emerald-500" />
          <span>Mặt bằng</span>
        </button>
        <button
          type="button"
          onClick={() => setCameraPreset('front')}
          className="h-8 px-2.5 rounded-lg text-xs font-semibold text-ink-primary hover:bg-surface-elevated cursor-pointer"
        >
          Mặt đứng
        </button>
      </div>

      {/* Three.js Canvas Mount */}
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
    </div>
  );
};
