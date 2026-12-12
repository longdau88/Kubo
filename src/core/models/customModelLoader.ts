import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { CustomModelAsset, CustomModelFormat, FurnitureElement } from '../schema/kuboSchema';
import { roundToMm } from '../geometry/geometryEngine';
import { dataUrlToArrayBuffer, loadModelBinary, saveModelBinary } from './customModelStorage';

export interface ParsedCustomModel {
  prototype: THREE.Group;
  naturalSize: { width: number; depth: number; height: number };
  detectedUnit: 'm' | 'cm' | 'mm';
  hasEmbeddedMaterial: boolean;
}

const modelCache = new Map<string, ParsedCustomModel>();
const loadingInFlight = new Map<string, Promise<ParsedCustomModel | null>>();
const loadListeners = new Set<() => void>();

export function subscribeCustomModelLoaded(listener: () => void): () => void {
  loadListeners.add(listener);
  return () => {
    loadListeners.delete(listener);
  };
}

function notifyModelLoaded(): void {
  loadListeners.forEach((fn) => fn());
}

export function detectModelFormat(fileName: string): CustomModelFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.glb')) return 'glb';
  if (lower.endsWith('.gltf')) return 'gltf';
  if (lower.endsWith('.obj')) return 'obj';
  if (lower.endsWith('.stl')) return 'stl';
  if (lower.endsWith('.fbx')) return 'fbx';
  return null;
}

export function detectBestUnitFromRawSize(rawSize: THREE.Vector3): 'm' | 'cm' | 'mm' {
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
  if (maxDim > 45) return 'mm';
  if (maxDim > 6.5) return 'cm';
  return 'm';
}

export function unitToScaleFactor(unit: 'm' | 'cm' | 'mm'): number {
  if (unit === 'mm') return 0.001;
  if (unit === 'cm') return 0.01;
  return 1;
}

/**
 * Parses an ArrayBuffer of a 3D model (.glb, .gltf, .obj, .stl, .fbx),
 * centers it on XZ, aligns its bottom flush to Y = 0, and scales to meters.
 */
export async function parseCustomModelBuffer(
  buffer: ArrayBuffer,
  format: CustomModelFormat,
  unitOverride: 'auto' | 'm' | 'cm' | 'mm' = 'auto',
  defaultColor = '#94A3B8'
): Promise<ParsedCustomModel> {
  let rawObject: THREE.Object3D;
  let hasEmbeddedMaterial = false;

  if (format === 'glb' || format === 'gltf') {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (res) => resolve(res),
        (err) => reject(err instanceof Error ? err : new Error('Không thể đọc file GLB/GLTF'))
      );
    });
    rawObject = gltf.scene;
    hasEmbeddedMaterial = true;
  } else if (format === 'obj') {
    const loader = new OBJLoader();
    const text = new TextDecoder().decode(buffer);
    rawObject = loader.parse(text);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(defaultColor),
      roughness: 0.65,
      metalness: 0.1,
    });
    rawObject.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        if (!mesh.geometry.attributes.normal) {
          mesh.geometry.computeVertexNormals();
        }
        mesh.material = mat;
      }
    });
  } else if (format === 'stl') {
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    if (!geometry.attributes.normal) {
      geometry.computeVertexNormals();
    }
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(defaultColor),
      roughness: 0.55,
      metalness: 0.15,
    });
    rawObject = new THREE.Mesh(geometry, mat);
  } else if (format === 'fbx') {
    const loader = new FBXLoader();
    rawObject = loader.parse(buffer, '');
    hasEmbeddedMaterial = true;
  } else {
    throw new Error(`Định dạng không được hỗ trợ: ${format}`);
  }

  // Compute raw bounding box to detect unit and normalize pivot to bottom-center
  rawObject.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(rawObject);
  if (rawBox.isEmpty()) {
    throw new Error('File 3D không chứa hình học (mesh) hợp lệ.');
  }

  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const detectedUnit = unitOverride === 'auto' ? detectBestUnitFromRawSize(rawSize) : unitOverride;
  const scaleFactor = unitToScaleFactor(detectedUnit);

  const prototype = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(rawObject);

  // Shift so XZ center is (0, 0) and bottom (min.y) sits exactly on Y = 0
  rawObject.position.set(
    rawObject.position.x - rawCenter.x,
    rawObject.position.y - rawBox.min.y,
    rawObject.position.z - rawCenter.z
  );
  inner.scale.setScalar(scaleFactor);
  prototype.add(inner);

  prototype.updateMatrixWorld(true);
  const normBox = new THREE.Box3().setFromObject(prototype);
  const normSize = new THREE.Vector3();
  normBox.getSize(normSize);

  // Clamp tiny degenerate axes safely
  const width = Math.max(0.05, roundToMm(normSize.x));
  const height = Math.max(0.05, roundToMm(normSize.y));
  const depth = Math.max(0.05, roundToMm(normSize.z));

  return {
    prototype,
    naturalSize: { width, depth, height },
    detectedUnit,
    hasEmbeddedMaterial,
  };
}

export function registerParsedCustomModel(modelId: string, parsed: ParsedCustomModel): void {
  modelCache.set(modelId, parsed);
  notifyModelLoaded();
}

export function getCachedCustomModel(modelId: string): ParsedCustomModel | null {
  return modelCache.get(modelId) ?? null;
}

export function evictCachedCustomModel(modelId: string): void {
  modelCache.delete(modelId);
}

/**
 * Ensures a CustomModelAsset from the project library is hydrated into the 3D cache
 * (loading from IndexedDB or embedded dataUrl if needed).
 */
export async function ensureCustomModelLoaded(asset: CustomModelAsset): Promise<ParsedCustomModel | null> {
  const existing = modelCache.get(asset.id);
  if (existing) return existing;

  const inflight = loadingInFlight.get(asset.id);
  if (inflight) return inflight;

  const task = (async (): Promise<ParsedCustomModel | null> => {
    try {
      let buffer = await loadModelBinary(asset.id);
      if (!buffer && asset.dataUrl) {
        buffer = dataUrlToArrayBuffer(asset.dataUrl);
        if (buffer) {
          await saveModelBinary(asset.id, buffer);
        }
      }
      if (!buffer) return null;

      const parsed = await parseCustomModelBuffer(
        buffer,
        asset.format,
        asset.sourceUnit,
        asset.defaultColor
      );
      modelCache.set(asset.id, parsed);
      notifyModelLoaded();
      return parsed;
    } catch {
      return null;
    } finally {
      loadingInFlight.delete(asset.id);
    }
  })();

  loadingInFlight.set(asset.id, task);
  return task;
}

/**
 * Renders a small crisp PNG Data URL thumbnail of a parsed 3D model using a temporary WebGL canvas.
 * Gracefully returns undefined in headless / non-WebGL environments.
 */
export function renderModelThumbnail(parsed: ParsedCustomModel): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const width = 180;
    const height = 135;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.15);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfffbeb, 1.4);
    dir.position.set(4, 7, 5);
    scene.add(dir);

    const clone = parsed.prototype.clone(true);
    scene.add(clone);

    const { width: mw, depth: md, height: mh } = parsed.naturalSize;
    const radius = Math.max(0.25, Math.hypot(mw, md, mh) * 0.65);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.02, 200);
    camera.position.set(radius * 1.5, mh * 0.6 + radius * 0.95, radius * 1.6);
    camera.lookAt(0, mh * 0.45, 0);

    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    renderer.dispose();
    return dataUrl;
  } catch {
    return undefined;
  }
}

/**
 * Builds a placed 3D THREE.Group for a custom imported model FurnitureElement,
 * fitting its current parametric width/depth/height, elevationOffset, rotation, phase & selection.
 */
export function buildCustomModel3DGroup(
  item: FurnitureElement,
  asset: CustomModelAsset | undefined,
  options: { isSelected?: boolean; isGhost?: boolean; opacityOverride?: number } = {}
): THREE.Group {
  const { isSelected = false, isGhost = false, opacityOverride } = options;
  const isDemolish = item.phase === 'demolish';
  const group = new THREE.Group();

  const cached = item.customModelId ? modelCache.get(item.customModelId) : null;

  if (cached) {
    const clone = cached.prototype.clone(true);
    const sx = item.width / Math.max(0.05, cached.naturalSize.width);
    const sy = item.height / Math.max(0.05, cached.naturalSize.height);
    const sz = item.depth / Math.max(0.05, cached.naturalSize.depth);
    clone.scale.set(sx, sy, sz);

    const effectiveOpacity =
      opacityOverride !== undefined
        ? opacityOverride
        : isGhost
          ? 0.52
          : isDemolish
            ? 0.45
            : 1;

    clone.traverse((node) => {
      if (!(node as THREE.Mesh).isMesh) return;
      const mesh = node as THREE.Mesh;
      mesh.castShadow = !isGhost && effectiveOpacity > 0.6;
      mesh.receiveShadow = !isGhost && effectiveOpacity > 0.6;

      const cloneMat = (orig: THREE.Material): THREE.Material => {
        const m = orig.clone();
        const std = m as THREE.MeshStandardMaterial;
        if (!cached.hasEmbeddedMaterial && std.color) {
          std.color = new THREE.Color(item.color);
        }
        if (isDemolish && std.color) {
          std.color = new THREE.Color(0xf43f5e);
        }
        if (isSelected && std.emissive) {
          std.emissive = new THREE.Color(0x2563eb);
          std.emissiveIntensity = 0.25;
        }
        if (effectiveOpacity < 0.99) {
          m.transparent = true;
          m.opacity = Math.min(m.opacity ?? 1, effectiveOpacity);
        }
        return m;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(cloneMat);
      } else if (mesh.material) {
        mesh.material = cloneMat(mesh.material);
      }
    });

    group.add(clone);
  } else {
    // Trigger background hydration if we have the asset metadata
    if (asset) {
      void ensureCustomModelLoaded(asset);
    }

    // Crisp fallback proxy box while loading or if binary was missing
    const geo = new THREE.BoxGeometry(item.width, item.height, item.depth);
    const mat = new THREE.MeshStandardMaterial({
      color: isSelected ? 0x3b82f6 : isDemolish ? 0xf43f5e : new THREE.Color(item.color),
      transparent: true,
      opacity: opacityOverride !== undefined ? Math.min(0.45, opacityOverride) : 0.45,
      roughness: 0.5,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = item.height / 2;
    group.add(mesh);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0xa855f7 })
    );
    edges.position.y = item.height / 2;
    group.add(edges);
  }

  if (isSelected) {
    const pad = 0.08;
    const outlineGeo = new THREE.EdgesGeometry(
      new THREE.BoxGeometry(item.width + pad, Math.max(0.15, item.height + 0.05), item.depth + pad)
    );
    const outlineMat = new THREE.LineBasicMaterial({ color: 0x3b82f6 });
    const outline = new THREE.LineSegments(outlineGeo, outlineMat);
    outline.position.y = Math.max(0.15, item.height + 0.05) / 2;
    group.add(outline);
  }

  group.position.set(item.position.x, item.elevationOffset ?? 0, item.position.y);
  group.rotation.y = -item.rotation;
  group.userData = { kuboType: 'furniture', kuboId: item.id };
  return group;
}
