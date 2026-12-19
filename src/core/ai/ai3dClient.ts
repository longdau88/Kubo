import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  callGeminiDatasheetApi,
  callGeminiFloorplanApi,
  callGeminiRefineCadApi,
  callGeminiSitePlanApi,
  type Ai3dProvider,
  type GeminiCadPartSpec,
  type GeminiDatasheetAnalysis,
  type GeminiFloorplanAnalysis,
  type GeminiFloorplanOpeningSpec,
  type GeminiFloorplanRoomLabel,
  type GeminiFloorplanWallSpec,
  type GeminiSitePlanAnalysis,
} from './ai3dProxyHandler';
import type { NormalizedCropRect } from '../schema/kuboSchema';

export type {
  Ai3dProvider,
  GeminiCadPartSpec,
  GeminiDatasheetAnalysis,
  GeminiFloorplanAnalysis,
  GeminiFloorplanOpeningSpec,
  GeminiFloorplanRoomLabel,
  GeminiFloorplanWallSpec,
};

export type Ai3dProviderSelection = 'auto' | Ai3dProvider;

export interface AiProviderMeta {
  id: Ai3dProvider;
  label: string;
  shortLabel: string;
  description: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  keyUrl: string;
  keyHint: string;
}

export const AI_3D_PROVIDERS: AiProviderMeta[] = [
  {
    id: 'hf_hunyuan_shape',
    label: 'Hunyuan3D 2.1 — Miễn phí (Không cần Key, ~20s)',
    shortLabel: 'Hunyuan3D 2.1 Free',
    description:
      'Mạng AI 3D chuyên dụng của Tencent (chạy miễn phí trên Hugging Face GPU) — dựng chuẩn hình khối 3D phức tạp cho mọi loại bản vẽ & ảnh sản phẩm.',
    requiresKey: false,
    keyPlaceholder: 'Để trống vẫn chạy (hoặc dán hf_... để tăng hạn mức)',
    keyUrl: 'https://huggingface.co/settings/tokens',
    keyHint: 'Không bắt buộc Key — dán Hugging Face Token miễn phí nếu cần chạy nhiều lượt',
  },
  {
    id: 'hf_hunyuan2_shape',
    label: 'Hunyuan3D 2.0 — Miễn phí dự phòng (Không cần Key, ~20s)',
    shortLabel: 'Hunyuan3D 2.0 Free',
    description:
      'Cụm GPU miễn phí độc lập thứ 2 của Tencent Hunyuan3D — tự động dự phòng khi Hunyuan3D 2.1 quá tải hoặc hết quota miễn phí.',
    requiresKey: false,
    keyPlaceholder: 'Để trống vẫn chạy (hoặc dán hf_... để tăng hạn mức)',
    keyUrl: 'https://huggingface.co/settings/tokens',
    keyHint: 'Dùng chung Hugging Face Token (tùy chọn)',
  },
  {
    id: 'hf_hunyuan_textured',
    label: 'Hunyuan3D 2.1 PBR — Miễn phí (Có màu/vật liệu, ~45s)',
    shortLabel: 'Hunyuan3D 2.1 PBR',
    description:
      'Dựng cả hình khối 3D chi tiết lẫn chất liệu màu PBR từ ảnh chụp hoặc hình phối cảnh 3D (miễn phí, chạy lâu hơn bản nhanh).',
    requiresKey: false,
    keyPlaceholder: 'Để trống vẫn chạy (hoặc dán hf_... để tăng hạn mức)',
    keyUrl: 'https://huggingface.co/settings/tokens',
    keyHint: 'Dùng chung Hugging Face Token (tùy chọn)',
  },
  {
    id: 'fal_hunyuan',
    label: 'Fal.ai — Hunyuan3D 2.0 (Trả phí tốc độ cao)',
    shortLabel: 'Fal Hunyuan3D',
    description: 'Chi tiết cơ khí & nội thất sắc nét, ổn định cao, trả phí theo lượt (~$0.05/model).',
    requiresKey: true,
    keyPlaceholder: 'fal_... hoặc key_id:key_secret',
    keyUrl: 'https://fal.ai/dashboard/keys',
    keyHint: 'Lấy API Key tại fal.ai/dashboard/keys',
  },
  {
    id: 'fal_trellis',
    label: 'Fal.ai — Microsoft TRELLIS',
    shortLabel: 'TRELLIS',
    description: 'Sinh lưới 3D + vật liệu nhanh (~15–25s), rất chuẩn hình khối thiết bị & sản phẩm.',
    requiresKey: true,
    keyPlaceholder: 'fal_... hoặc key_id:key_secret',
    keyUrl: 'https://fal.ai/dashboard/keys',
    keyHint: 'Dùng chung API Key của Fal.ai',
  },
  {
    id: 'tripo',
    label: 'Tripo3D v2.5 (Có credit dùng thử)',
    shortLabel: 'Tripo3D v2.5',
    description:
      'Chất lượng mesh thương mại cao cấp, bề mặt sạch và PBR chuẩn studio (tặng credit miễn phí khi tạo tài khoản).',
    requiresKey: true,
    keyPlaceholder: 'tsk_...',
    keyUrl: 'https://platform.tripo3d.ai/api-keys',
    keyHint: 'Lấy API Key tại platform.tripo3d.ai/api-keys',
  },
  {
    id: 'meshy',
    label: 'Meshy AI v4 (Image-to-3D)',
    shortLabel: 'Meshy v4',
    description: 'Tạo mô hình .GLB có texture PBR từ ảnh góc phối cảnh hoặc ảnh chụp sản phẩm.',
    requiresKey: true,
    keyPlaceholder: 'msy_...',
    keyUrl: 'https://www.meshy.ai/settings/api',
    keyHint: 'Lấy API Key tại meshy.ai/settings/api',
  },
];

export interface SavedAiKeys {
  geminiKey: string;
  provider: Ai3dProviderSelection;
  providerKeys: Record<Ai3dProvider, string>;
}

const STORAGE_KEY = 'kubo_ai_3d_keys_v1';

const DEFAULT_SAVED_KEYS: SavedAiKeys = {
  geminiKey: '',
  provider: 'auto',
  providerKeys: {
    hf_hunyuan_shape: '',
    hf_hunyuan2_shape: '',
    hf_hunyuan_textured: '',
    fal_hunyuan: '',
    fal_trellis: '',
    tripo: '',
    meshy: '',
  },
};

export function loadAiKeys(): SavedAiKeys {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVED_KEYS, providerKeys: { ...DEFAULT_SAVED_KEYS.providerKeys } };
    const parsed = JSON.parse(raw) as Partial<SavedAiKeys>;
    const provider: Ai3dProviderSelection =
      parsed.provider === 'auto' ||
      (parsed.provider && AI_3D_PROVIDERS.some((p) => p.id === parsed.provider))
        ? parsed.provider
        : 'auto';
    const hfShared =
      parsed.providerKeys?.hf_hunyuan_shape ||
      parsed.providerKeys?.hf_hunyuan2_shape ||
      parsed.providerKeys?.hf_hunyuan_textured ||
      '';
    const falShared =
      parsed.providerKeys?.fal_hunyuan || parsed.providerKeys?.fal_trellis || '';
    return {
      geminiKey: typeof parsed.geminiKey === 'string' ? parsed.geminiKey : '',
      provider,
      providerKeys: {
        hf_hunyuan_shape: hfShared,
        hf_hunyuan2_shape: hfShared,
        hf_hunyuan_textured: hfShared,
        fal_hunyuan: falShared,
        fal_trellis: falShared,
        tripo: parsed.providerKeys?.tripo ?? '',
        meshy: parsed.providerKeys?.meshy ?? '',
      },
    };
  } catch {
    return { ...DEFAULT_SAVED_KEYS, providerKeys: { ...DEFAULT_SAVED_KEYS.providerKeys } };
  }
}

export function getApiKeyForProvider(keys: SavedAiKeys, provider: Ai3dProvider): string {
  if (
    provider === 'hf_hunyuan_shape' ||
    provider === 'hf_hunyuan2_shape' ||
    provider === 'hf_hunyuan_textured'
  ) {
    return (
      keys.providerKeys.hf_hunyuan_shape ||
      keys.providerKeys.hf_hunyuan2_shape ||
      keys.providerKeys.hf_hunyuan_textured ||
      ''
    ).trim();
  }
  if (provider === 'fal_hunyuan' || provider === 'fal_trellis') {
    return (keys.providerKeys.fal_hunyuan || keys.providerKeys.fal_trellis || '').trim();
  }
  return (keys.providerKeys[provider] || '').trim();
}

export function saveAiKeys(keys: SavedAiKeys): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // ignore private-mode storage errors
  }
}

/**
 * Render the full image or a cropped region onto a clean white-background PNG/JPEG data URL
 * suitable for Gemini Vision OCR or AI Image-to-3D generation.
 */
export async function extractImageRegionDataUrl(
  imageUrl: string,
  crop?: NormalizedCropRect,
  options?: { maxDim?: number; paddingRatio?: number; mimeType?: 'image/png' | 'image/jpeg' }
): Promise<string> {
  const maxDim = options?.maxDim ?? 1280;
  const paddingRatio = options?.paddingRatio ?? (crop ? 0.08 : 0);
  const mimeType = options?.mimeType ?? 'image/png';

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh nguồn.'));
    el.src = imageUrl;
  });

  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  const sx = crop ? Math.max(0, Math.min(natW - 1, Math.round(crop.x * natW))) : 0;
  const sy = crop ? Math.max(0, Math.min(natH - 1, Math.round(crop.y * natH))) : 0;
  const sw = crop ? Math.max(8, Math.min(natW - sx, Math.round(crop.w * natW))) : natW;
  const sh = crop ? Math.max(8, Math.min(natH - sy, Math.round(crop.h * natH))) : natH;

  const pad = Math.round(Math.max(sw, sh) * paddingRatio);
  const rawW = sw + pad * 2;
  const rawH = sh + pad * 2;
  const scale = Math.min(1, maxDim / Math.max(rawW, rawH));

  const outW = Math.max(64, Math.round(rawW * scale));
  const outH = Math.max(64, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    sx,
    sy,
    sw,
    sh,
    Math.round(pad * scale),
    Math.round(pad * scale),
    Math.round(sw * scale),
    Math.round(sh * scale)
  );

  return canvas.toDataURL(mimeType, mimeType === 'image/jpeg' ? 0.92 : undefined);
}

function isFetchNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return false;
  if (err instanceof TypeError) return true;
  return /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(err.message);
}

/**
 * Analyze a datasheet/drawing image using Gemini Vision via `/api/ai-3d`
 * (with automatic direct browser fallback if running on a static server).
 */
export async function analyzeDatasheetWithGemini(
  imageDataUrl: string,
  geminiApiKey: string,
  signal?: AbortSignal
): Promise<GeminiDatasheetAnalysis> {
  const key = geminiApiKey.trim();
  if (!key) {
    throw new Error('Vui lòng nhập Gemini API Key trước khi phân tích bản vẽ.');
  }

  try {
    const res = await fetch('/api/ai-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        action: 'gemini_analyze',
        apiKey: key,
        imageDataUrl,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        ok?: boolean;
        result?: GeminiDatasheetAnalysis;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.result) {
        throw new Error(json.error || `Lỗi phân tích Gemini (HTTP ${res.status})`);
      }
      return json.result;
    }
  } catch (err) {
    // If proxy endpoint returned an actual API error or request was aborted, propagate it;
    // only fall back to direct browser call when `/api/ai-3d` itself is unreachable/static.
    if (!isFetchNetworkError(err)) {
      throw err;
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return callGeminiDatasheetApi(key, imageDataUrl);
}

/**
 * Analyze a 2D architectural floorplan image with Gemini Vision via `/api/ai-3d`
 * (with direct browser fallback on static deployments).
 */
export async function analyzeFloorplanWithGemini(
  imageDataUrl: string,
  geminiApiKey: string,
  signal?: AbortSignal
): Promise<GeminiFloorplanAnalysis> {
  const key = geminiApiKey.trim();
  if (!key) {
    throw new Error('Vui lòng nhập Gemini API Key trước khi phân tích mặt bằng bằng AI.');
  }

  try {
    const res = await fetch('/api/ai-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        action: 'gemini_floorplan',
        apiKey: key,
        imageDataUrl,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        ok?: boolean;
        result?: GeminiFloorplanAnalysis;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.result) {
        throw new Error(json.error || `Lỗi phân tích mặt bằng Gemini (HTTP ${res.status})`);
      }
      return json.result;
    }
  } catch (err) {
    if (!isFetchNetworkError(err)) {
      throw err;
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return callGeminiFloorplanApi(key, imageDataUrl);
}

/**
 * Analyze a campus / industrial Site Masterplan image with Gemini Vision via `/api/ai-3d`
 * to extract named 3D buildings, cable routes, and ELV/CCTV devices.
 */
export async function analyzeSitePlanWithGemini(
  imageDataUrl: string,
  geminiApiKey: string,
  signal?: AbortSignal
): Promise<GeminiSitePlanAnalysis> {
  const key = geminiApiKey.trim();
  if (!key) {
    throw new Error('Vui lòng nhập Gemini API Key trước khi phác dựng bằng AI.');
  }

  try {
    const res = await fetch('/api/ai-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        action: 'gemini_siteplan',
        apiKey: key,
        imageDataUrl,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        ok?: boolean;
        result?: GeminiSitePlanAnalysis;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.result) {
        throw new Error(json.error || `Lỗi phân tích Tổng mặt bằng Gemini (HTTP ${res.status})`);
      }
      return json.result;
    }
  } catch (err) {
    if (!isFetchNetworkError(err)) {
      throw err;
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return callGeminiSitePlanApi(key, imageDataUrl);
}

function orientGeometryAlongAxis(geo: THREE.BufferGeometry, axis: 'x' | 'y' | 'z'): void {
  if (axis === 'z') {
    // Maps +Y -> +Z (front), -Y -> -Z (rear)
    geo.rotateX(Math.PI / 2);
  } else if (axis === 'x') {
    // Maps +Y -> +X, -Y -> -X
    geo.rotateZ(-Math.PI / 2);
  }
}

function buildCurvedHoodGeometry(
  widthX: number,
  heightY: number,
  lengthZ: number,
  axis: 'x' | 'y' | 'z',
  topRatio = 1
): THREE.BufferGeometry {
  // Build a sleek thick-walled upper arch/visor cross-section centered on its bounding box
  const span = axis === 'x' ? lengthZ : widthX;
  const archH = axis === 'y' ? lengthZ : heightY;
  const extrudeLen = axis === 'z' ? lengthZ : axis === 'x' ? widthX : heightY;

  const rx = Math.max(0.004, span * 0.5);
  const ry = Math.max(0.004, archH);
  const wallT = Math.max(0.0022, Math.min(rx, ry) * 0.085);
  const irx = Math.max(0.001, rx - wallT);
  const iry = Math.max(0.001, ry - wallT);

  const shape = new THREE.Shape();
  const segs = 32;
  // Outer arc from angle -0.06*PI to 1.06*PI for a smooth wrap-around hood, clamped Y >= 0
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = (i / segs) * Math.PI;
    const x = Math.cos(a) * irx;
    const y = Math.sin(a) * iry;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, extrudeLen),
    bevelEnabled: true,
    bevelThickness: Math.min(0.0018, extrudeLen * 0.03),
    bevelSize: Math.min(0.0012, rx * 0.025),
    bevelSegments: 2,
    curveSegments: 28,
  });

  // Center around origin before optional taper along extrusion Z
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const c = new THREE.Vector3();
    geo.boundingBox.getCenter(c);
    geo.translate(-c.x, -c.y, -c.z);
  }

  // Optional smooth taper toward +Z front (e.g. topRatio = 1.08 flares visor slightly forward)
  const safeRatio = Math.max(0.5, Math.min(1.6, topRatio));
  if (Math.abs(safeRatio - 1) > 0.01) {
    const pos = geo.attributes.position;
    const halfLen = Math.max(0.002, extrudeLen * 0.5);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const t = Math.max(0, Math.min(1, (z + halfLen) / (2 * halfLen)));
      const s = 1 + (safeRatio - 1) * t;
      pos.setX(i, pos.getX(i) * s);
      pos.setY(i, pos.getY(i) * s);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  if (axis === 'x') {
    geo.rotateY(Math.PI / 2);
  } else if (axis === 'y') {
    geo.rotateX(-Math.PI / 2);
  }
  return geo;
}

/**
 * Build a clean, floor-aligned, dimension-calibrated Three.js Group
 * from Gemini's parametric mechanical CAD part list.
 * Supports exact-millimeter coordinates (preferred) as well as legacy normalized specs.
 */
export function buildParametricGroupFromGeminiParts(
  parts: GeminiCadPartSpec[],
  targetSizeMeters: { width: number; depth: number; height: number }
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'GeminiParametricCAD';

  const safeW = Math.max(0.05, targetSizeMeters.width);
  const safeD = Math.max(0.05, targetSizeMeters.depth);
  const safeH = Math.max(0.05, targetSizeMeters.height);

  const usableParts: GeminiCadPartSpec[] =
    parts.length > 0
      ? parts
      : [
          {
            label: 'Main Body',
            shape: 'box',
            x: 0,
            y: 0.5,
            z: 0,
            w: 1,
            h: 1,
            d: 1,
            color: '#CBD5E1',
            roughness: 0.45,
            metalness: 0.15,
          },
        ];

  const usesExactMm = usableParts.some(
    (p) => p.wMm !== undefined && p.hMm !== undefined && p.dMm !== undefined
  );

  const assembly = new THREE.Group();
  const degToRad = Math.PI / 180;

  for (const part of usableParts) {
    const hasMm =
      part.wMm !== undefined &&
      part.hMm !== undefined &&
      part.dMm !== undefined &&
      part.xMm !== undefined &&
      part.yMm !== undefined &&
      part.zMm !== undefined;

    const pw = Math.max(0.003, hasMm ? part.wMm! / 1000 : part.w * safeW);
    const ph = Math.max(0.003, hasMm ? part.hMm! / 1000 : part.h * safeH);
    const pd = Math.max(0.003, hasMm ? part.dMm! / 1000 : part.d * safeD);

    const px = hasMm ? part.xMm! / 1000 : part.x * safeW;
    const py = hasMm ? part.yMm! / 1000 : part.y * safeH;
    const pz = hasMm ? part.zMm! / 1000 : part.z * safeD;

    const axis: 'x' | 'y' | 'z' = part.axis ?? 'y';
    // Ignore redundant 90-degree rotX when axis='z' is already applied
    let rotX = part.rotX ?? 0;
    let rotY = part.rotY ?? 0;
    let rotZ = part.rotZ ?? 0;
    if (part.axis === 'z' && Math.abs(Math.abs(rotX) - 90) < 1) {
      rotX = 0;
    } else if (part.axis === 'x' && Math.abs(Math.abs(rotZ) - 90) < 1) {
      rotZ = 0;
    }

    let geo: THREE.BufferGeometry;
    if (part.shape === 'cylinder' || part.shape === 'frustum') {
      const lengthAlongAxis = axis === 'z' ? pd : axis === 'x' ? pw : ph;
      const crossA = axis === 'x' ? pd : pw;
      const crossB = axis === 'y' ? pd : ph;
      const baseR = Math.max(0.002, Math.max(crossA, crossB) * 0.5);
      const ratio = part.shape === 'frustum' ? Math.max(0.15, Math.min(2.5, part.topRatio ?? 0.85)) : 1;
      const rStart = ratio > 1 ? baseR / ratio : baseR;
      const rEnd = ratio > 1 ? baseR : baseR * ratio;

      geo = new THREE.CylinderGeometry(rEnd, rStart, Math.max(0.003, lengthAlongAxis), 40);
      orientGeometryAlongAxis(geo, axis);

      // Apply elliptical cross-section scaling cleanly ONLY perpendicular to the cylinder axis
      if (axis === 'z') {
        if (Math.abs(pw - ph) > 0.002) geo.scale(pw / (2 * baseR), ph / (2 * baseR), 1);
      } else if (axis === 'x') {
        if (Math.abs(ph - pd) > 0.002) geo.scale(1, ph / (2 * baseR), pd / (2 * baseR));
      } else {
        if (Math.abs(pw - pd) > 0.002) geo.scale(pw / (2 * baseR), 1, pd / (2 * baseR));
      }
    } else if (part.shape === 'half_cylinder') {
      geo = buildCurvedHoodGeometry(pw, ph, pd, axis, part.topRatio ?? 1);
    } else if (part.shape === 'cone') {
      const lengthAlongAxis = axis === 'z' ? pd : axis === 'x' ? pw : ph;
      const crossA = axis === 'x' ? pd : pw;
      const crossB = axis === 'y' ? pd : ph;
      const r = Math.max(0.002, Math.max(crossA, crossB) * 0.5);
      geo = new THREE.ConeGeometry(r, Math.max(0.003, lengthAlongAxis), 36);
      orientGeometryAlongAxis(geo, axis);
    } else if (part.shape === 'sphere') {
      geo = new THREE.SphereGeometry(0.5, 28, 20);
      geo.scale(pw, ph, pd);
    } else if (part.shape === 'torus') {
      const crossA = axis === 'x' ? pd : pw;
      const crossB = axis === 'y' ? pd : ph;
      const thickness = axis === 'z' ? pd : axis === 'x' ? pw : ph;
      const outerR = Math.max(0.004, Math.max(crossA, crossB) * 0.5);
      const tubeR = Math.max(0.0015, Math.min(thickness * 0.5, outerR * 0.35));
      const majorR = Math.max(0.002, outerR - tubeR);
      geo = new THREE.TorusGeometry(majorR, tubeR, 18, 40);
      if (axis === 'y') geo.rotateX(Math.PI / 2);
      else if (axis === 'x') geo.rotateY(Math.PI / 2);
    } else {
      geo = new THREE.BoxGeometry(pw, ph, pd);
    }

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(part.color || '#CBD5E1'),
      roughness: part.roughness ?? 0.4,
      metalness: part.metalness ?? 0.16,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = part.label || part.shape;
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rotX * degToRad, rotY * degToRad, rotZ * degToRad);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    assembly.add(mesh);
  }

  // Normalize final assembly so it rests cleanly on Y=0, centered at X=0, Z=0
  assembly.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(assembly);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  if (rawSize.x > 1e-4 && rawSize.y > 1e-4 && rawSize.z > 1e-4) {
    if (usesExactMm) {
      // Preserve true mechanical circular proportions using uniform scaling along dominant axis
      const targetMax = Math.max(safeW, safeH, safeD);
      const rawMax = Math.max(rawSize.x, rawSize.y, rawSize.z);
      const uniformS = targetMax / rawMax;
      assembly.scale.setScalar(uniformS);
      assembly.position.set(
        -rawCenter.x * uniformS,
        -rawBox.min.y * uniformS,
        -rawCenter.z * uniformS
      );
    } else {
      const sx = safeW / rawSize.x;
      const sy = safeH / rawSize.y;
      const sz = safeD / rawSize.z;
      assembly.position.set(-rawCenter.x * sx, -rawBox.min.y * sy, -rawCenter.z * sz);
      assembly.scale.set(sx, sy, sz);
    }
  }

  root.add(assembly);
  root.updateMatrixWorld(true);
  return root;
}

/**
 * Render a crisp 2-angle studio snapshot (3/4 Isometric + Side Profile) of a Three.js Group
 * so Gemini Vision can visually critique & refine its own CAD assembly against the original drawing.
 */
export function renderCritiqueSnapshotDataUrl(object: THREE.Object3D): string {
  if (typeof document === 'undefined') {
    throw new Error('Không thể dựng ảnh xem trước 3D ngoài môi trường trình duyệt.');
  }
  const panelW = 360;
  const panelH = 320;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  let pmrem: THREE.PMREMGenerator | null = null;
  let roomEnv: RoomEnvironment | null = null;
  let envRenderTarget: THREE.WebGLRenderTarget | null = null;

  try {
    renderer.setSize(panelW, panelH);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    pmrem = new THREE.PMREMGenerator(renderer);
    roomEnv = new RoomEnvironment();
    envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    const envTex = envRenderTarget.texture;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);
    scene.environment = envTex;

    const hemi = new THREE.HemisphereLight(0xffffff, 0x64748b, 1.25);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.6);
    rimLight.position.set(-6, 4, -5);
    scene.add(rimLight);

    const clone = object.clone(true);
    scene.add(clone);

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const span = Math.max(0.1, Math.hypot(size.x, size.y, size.z));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = panelW * 2;
    outCanvas.height = panelH;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
    }
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

    const camera = new THREE.PerspectiveCamera(38, panelW / panelH, 0.01, 100);

    // Panel 1: 3/4 Front-Isometric view
    camera.position.set(center.x + span * 1.15, center.y + span * 0.55, center.z + span * 1.15);
    camera.lookAt(center);
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0);

    // Panel 2: Exact Side Profile view (+X looking toward origin)
    camera.position.set(center.x + span * 1.55, center.y + span * 0.06, center.z);
    camera.lookAt(center);
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, panelW, 0);

    // Clean divider & angle labels
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(panelW, 0);
    ctx.lineTo(panelW, panelH);
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('3/4 Front-Iso View', 12, 22);
    ctx.fillText('Side Profile View', panelW + 12, 22);

    return outCanvas.toDataURL('image/jpeg', 0.9);
  } finally {
    roomEnv?.dispose();
    envRenderTarget?.dispose();
    pmrem?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/**
 * Visually critique & refine the Gemini CAD assembly by sending BOTH the original datasheet
 * and a 2-angle render snapshot of the current 3D model back to Gemini Vision.
 */
export async function refineGeminiCadWithVisualFeedback(params: {
  originalImageDataUrl: string;
  previewSnapshotDataUrl: string;
  currentAnalysis: GeminiDatasheetAnalysis;
  geminiApiKey: string;
  userHint?: string;
  signal?: AbortSignal;
}): Promise<GeminiDatasheetAnalysis> {
  const key = params.geminiApiKey.trim();
  if (!key) {
    throw new Error('Vui lòng nhập Gemini API Key để tinh chỉnh mô hình.');
  }

  try {
    const res = await fetch('/api/ai-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        action: 'gemini_refine',
        apiKey: key,
        originalImageDataUrl: params.originalImageDataUrl,
        previewSnapshotDataUrl: params.previewSnapshotDataUrl,
        currentAnalysis: params.currentAnalysis,
        userHint: params.userHint,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        ok?: boolean;
        result?: GeminiDatasheetAnalysis;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.result) {
        throw new Error(json.error || `Lỗi tinh chỉnh Gemini (HTTP ${res.status})`);
      }
      return json.result;
    }
  } catch (err) {
    if (!isFetchNetworkError(err)) {
      throw err;
    }
  }

  if (params.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return callGeminiRefineCadApi(
    key,
    params.originalImageDataUrl,
    params.previewSnapshotDataUrl,
    params.currentAnalysis,
    params.userHint
  );
}

/**
 * Export any Three.js Object3D into a standard binary .GLB ArrayBuffer.
 */
export async function exportObjectToGlbBuffer(object: THREE.Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      object,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          reject(new Error('GLTFExporter không xuất được định dạng nhị phân .GLB.'));
        }
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('Lỗi xuất file .GLB.'));
      },
      { binary: true }
    );
  });
}

export interface Ai3dGenerationProgress {
  phase: 'starting' | 'queued' | 'generating' | 'downloading' | 'done';
  progress: number;
  message: string;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Đã hủy tiến trình tạo mô hình 3D.'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new Error('Đã hủy tiến trình tạo mô hình 3D.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Generate a high-detail .GLB binary from a product/perspective image
 * via `/api/ai-3d` (Fal.ai Hunyuan3D 2.0 / TRELLIS, Tripo3D, or Meshy).
 */
export async function generateGlbWithAiProvider(params: {
  provider: Ai3dProvider;
  apiKey: string;
  imageDataUrl: string;
  onProgress?: (p: Ai3dGenerationProgress) => void;
  signal?: AbortSignal;
}): Promise<ArrayBuffer> {
  const { provider, apiKey, imageDataUrl, onProgress, signal } = params;
  const meta = AI_3D_PROVIDERS.find((p) => p.id === provider);
  const key = apiKey.trim();
  if ((meta?.requiresKey ?? true) && !key) {
    throw new Error('Vui lòng nhập API Key của nhà cung cấp AI 3D đã chọn.');
  }

  const providerName = meta?.shortLabel ?? provider;
  const isDirectSync =
    provider === 'hf_hunyuan_shape' ||
    provider === 'hf_hunyuan2_shape' ||
    provider === 'hf_hunyuan_textured';
  onProgress?.({
    phase: 'starting',
    progress: 10,
    message: isDirectSync
      ? `Đang gửi ảnh lên ${providerName} GPU (miễn phí, khoảng ${provider === 'hf_hunyuan_textured' ? '35–50s' : '15–25s'})...`
      : `Đang gửi ảnh đến ${providerName}...`,
  });

  // Gentle live progress ticker while waiting for direct GPU Space response
  let fakePct = 14;
  const tickTimer = isDirectSync
    ? window.setInterval(() => {
        fakePct = Math.min(86, fakePct + (provider === 'hf_hunyuan_textured' ? 3 : 5));
        onProgress?.({
          phase: 'generating',
          progress: fakePct,
          message:
            fakePct < 35
              ? `${providerName} đang tách nền & phân tích hình khối 3D (${fakePct}%)...`
              : fakePct < 70
                ? `${providerName} đang dựng lưới 3D chi tiết cao trên GPU (${fakePct}%)...`
                : `${providerName} đang tối ưu lưới & xuất file .GLB (${fakePct}%)...`,
        });
      }, 1800)
    : null;

  let startRes: Response;
  try {
    startRes = await fetch('/api/ai-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        action: 'start_3d',
        provider,
        apiKey: key,
        imageDataUrl,
      }),
    });
  } finally {
    if (tickTimer !== null) window.clearInterval(tickTimer);
  }

  const contentType = startRes.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Endpoint /api/ai-3d chưa hoạt động trên máy chủ hiện tại. Hãy chạy bằng "npm run dev" hoặc deploy lên Vercel.'
    );
  }

  const startJson = (await startRes.json()) as {
    ok?: boolean;
    taskId?: string;
    statusUrl?: string;
    responseUrl?: string;
    modelUrl?: string;
    error?: string;
  };
  if (!startRes.ok || !startJson.ok || (!startJson.taskId && !startJson.modelUrl)) {
    throw new Error(startJson.error || `Không thể khởi tạo tác vụ AI 3D (${providerName}).`);
  }

  let modelUrl = startJson.modelUrl || '';

  if (!modelUrl) {
    const taskId = startJson.taskId!;
    const statusUrl = startJson.statusUrl;
    const responseUrl = startJson.responseUrl;
    const maxPolls = 75; // ~3 minutes max

    for (let i = 0; i < maxPolls; i++) {
      await sleepWithAbort(i === 0 ? 1800 : 2500, signal);

      const pollRes = await fetch('/api/ai-3d', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          action: 'poll_3d',
          provider,
          apiKey: key,
          taskId,
          statusUrl,
          responseUrl,
        }),
      });

      const pollJson = (await pollRes.json().catch(() => null)) as {
        ok?: boolean;
        status?: 'pending' | 'processing' | 'succeeded' | 'failed';
        progress?: number;
        modelUrl?: string;
        error?: string;
      } | null;

      if (!pollRes.ok || !pollJson?.ok) {
        throw new Error(pollJson?.error || `Lỗi kiểm tra tiến độ ${providerName}.`);
      }

      if (pollJson.status === 'failed') {
        throw new Error(pollJson.error || `${providerName} không thể dựng mô hình 3D từ ảnh này.`);
      }

      if (pollJson.status === 'succeeded' && pollJson.modelUrl) {
        modelUrl = pollJson.modelUrl;
        break;
      }

      const rawPct = Number(pollJson.progress);
      const safePct = Number.isFinite(rawPct) ? rawPct : 20 + i * 2;
      const pct = Math.max(12, Math.min(92, Math.round(safePct)));
      onProgress?.({
        phase: pollJson.status === 'pending' ? 'queued' : 'generating',
        progress: pct,
        message:
          pollJson.status === 'pending'
            ? `${providerName} đang xếp hàng xử lý (${pct}%)...`
            : `${providerName} đang dựng lưới 3D & vật liệu PBR (${pct}%)...`,
      });
    }
  }

  if (!modelUrl) {
    throw new Error(`Quá thời gian chờ ${providerName} sinh mô hình 3D. Vui lòng thử lại.`);
  }

  onProgress?.({
    phase: 'downloading',
    progress: 95,
    message: 'Đang tải file .GLB chi tiết cao về Kubo...',
  });

  const dlRes = await fetch('/api/ai-3d', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      action: 'fetch_glb',
      modelUrl,
    }),
  });

  if (!dlRes.ok) {
    const errJson = (await dlRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errJson?.error || `Lỗi tải file .GLB (HTTP ${dlRes.status}).`);
  }

  const glbBuffer = await dlRes.arrayBuffer();
  if (!isValidGlbBinary(glbBuffer)) {
    throw new Error('File tải về không đúng định dạng nhị phân .GLB (thiếu header glTF).');
  }

  onProgress?.({
    phase: 'done',
    progress: 100,
    message: 'Đã tạo xong file .GLB chuẩn kích thước!',
  });

  return glbBuffer;
}

/**
 * Validates that an ArrayBuffer begins with the standard binary glTF 2.0 header ("glTF").
 */
export function isValidGlbBinary(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 12) return false;
  const header = new Uint8Array(buffer, 0, 4);
  // ASCII 'g' (0x67), 'l' (0x6C), 'T' (0x54), 'F' (0x46)
  return header[0] === 0x67 && header[1] === 0x6c && header[2] === 0x54 && header[3] === 0x46;
}

const EXHAUSTED_COOLDOWN_MS = 10 * 60 * 1000; // skip exhausted provider for 10 min in Auto mode
const sessionExhaustedUntil = new Map<Ai3dProvider, number>();

export function isQuotaOrTokenExhaustedError(message: string): boolean {
  return /exhausted|balance|insufficient|credit|quota|rate.?limit|429|402|locked|top up|billing|limit exceeded|zerogpu|queue_full|hết hạn mức|đang đầy|quá tải/i.test(
    message
  );
}

/**
 * Builds the ordered failover chain for Auto mode:
 * 1. Free GPU providers first (Hunyuan3D 2.1 -> Hunyuan3D 2.0 backup cluster)
 * 2. Any keyed paid/trial providers the user has configured (Tripo3D -> Fal Hunyuan -> Fal TRELLIS -> Meshy)
 * 3. Free PBR textured fallback last
 * Providers recently detected as quota/balance-exhausted are pushed to the end (or skipped if healthy options exist).
 */
export function buildAutoProviderChain(
  keys: SavedAiKeys,
  exhaustedProviders?: Set<Ai3dProvider>
): Ai3dProvider[] {
  const candidates: Ai3dProvider[] = ['hf_hunyuan_shape', 'hf_hunyuan2_shape'];

  const keyedOrder: Ai3dProvider[] = ['tripo', 'fal_hunyuan', 'fal_trellis', 'meshy'];
  for (const p of keyedOrder) {
    if (getApiKeyForProvider(keys, p).length > 0) {
      candidates.push(p);
    }
  }
  candidates.push('hf_hunyuan_textured');

  const now = Date.now();
  const isExhausted = (p: Ai3dProvider) => {
    if (exhaustedProviders?.has(p)) return true;
    const until = sessionExhaustedUntil.get(p);
    return until !== undefined && until > now;
  };

  const healthy = candidates.filter((p) => !isExhausted(p));
  const coolingDown = candidates.filter((p) => isExhausted(p));
  // Try healthy providers first; if all were on cooldown, retry them so user is never permanently blocked
  return healthy.length > 0 ? healthy : coolingDown;
}

export async function generateGlbWithAutoFallback(params: {
  selection: Ai3dProviderSelection;
  keys: SavedAiKeys;
  imageDataUrl: string;
  onProgress?: (p: Ai3dGenerationProgress) => void;
  signal?: AbortSignal;
}): Promise<{
  buffer: ArrayBuffer;
  usedProvider: Ai3dProvider;
  skippedMessages: string[];
}> {
  const { selection, keys, imageDataUrl, onProgress, signal } = params;

  if (selection !== 'auto') {
    const buffer = await generateGlbWithAiProvider({
      provider: selection,
      apiKey: getApiKeyForProvider(keys, selection),
      imageDataUrl,
      onProgress,
      signal,
    });
    return { buffer, usedProvider: selection, skippedMessages: [] };
  }

  const chain = buildAutoProviderChain(keys);
  const skippedMessages: string[] = [];

  for (let i = 0; i < chain.length; i++) {
    const provider = chain[i];
    const meta = AI_3D_PROVIDERS.find((p) => p.id === provider);
    const label = meta?.shortLabel ?? provider;
    const apiKey = getApiKeyForProvider(keys, provider);

    if (signal?.aborted) {
      throw new Error('Đã hủy tiến trình tạo mô hình 3D.');
    }

    try {
      const buffer = await generateGlbWithAiProvider({
        provider,
        apiKey,
        imageDataUrl,
        signal,
        onProgress: (p) => {
          const prefix = i > 0 ? `[Tự chuyển → ${label}] ` : `[Auto: ${label}] `;
          onProgress?.({ ...p, message: `${prefix}${p.message}` });
        },
      });
      // Success: clear any prior cooldown on this provider
      sessionExhaustedUntil.delete(provider);
      return { buffer, usedProvider: provider, skippedMessages };
    } catch (err) {
      if (signal?.aborted) {
        throw new Error('Đã hủy tiến trình tạo mô hình 3D.');
      }
      const msg = err instanceof Error ? err.message : 'Lỗi không xác định';
      if (isQuotaOrTokenExhaustedError(msg)) {
        sessionExhaustedUntil.set(provider, Date.now() + EXHAUSTED_COOLDOWN_MS);
      }
      skippedMessages.push(`${label}: ${msg}`);

      const nextProvider = chain[i + 1];
      if (nextProvider) {
        const nextLabel =
          AI_3D_PROVIDERS.find((p) => p.id === nextProvider)?.shortLabel ?? nextProvider;
        onProgress?.({
          phase: 'starting',
          progress: 12,
          message: `${label} hết quota/lỗi → tự động chuyển sang ${nextLabel}...`,
        });
      }
    }
  }

  throw new Error(
    `Chế độ Tự động đã thử hết ${chain.length} nguồn AI 3D nhưng đều gặp giới hạn/lỗi:\n• ${skippedMessages.join('\n• ')}`
  );
}
