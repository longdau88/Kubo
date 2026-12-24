/**
 * Shared, dependency-free AI 3D Proxy Handler
 * Works identically in:
 * - Vercel Serverless Functions (api/ai-3d.ts)
 * - Local Vite Dev Server middleware (vite.config.ts)
 * - Unit tests (Vitest)
 *
 * Security:
 * - Never persists user API keys on the server.
 * - Strictly validates upstream URLs against an HTTPS allowlist to prevent SSRF.
 */

export type Ai3dProvider =
  | 'hf_hunyuan_shape'
  | 'hf_hunyuan2_shape'
  | 'hf_hunyuan_textured'
  | 'fal_hunyuan'
  | 'fal_trellis'
  | 'tripo'
  | 'meshy';

export interface GeminiCadPartSpec {
  label?: string;
  shape: 'box' | 'cylinder' | 'frustum' | 'half_cylinder' | 'cone' | 'sphere' | 'torus';
  /** Principal axis for rotational/extruded parts ('x' | 'y' | 'z'). Default 'y'. */
  axis?: 'x' | 'y' | 'z';
  /** Preferred: real-world millimeter coordinates (X centered at 0, Y up from 0, Z centered at 0, +Z = front) */
  xMm?: number;
  yMm?: number;
  zMm?: number;
  /** Preferred: real-world millimeter dimensions along world X, Y, Z */
  wMm?: number;
  hMm?: number;
  dMm?: number;
  /** For frustum / half_cylinder: ratio of +axis end radius to -axis start radius (e.g. 0.85) */
  topRatio?: number;
  /** Legacy normalized center position in [-0.5..0.5] for X/Z and [0..1] for Y */
  x: number;
  y: number;
  z: number;
  /** Legacy normalized dimensions relative to overall W, H, D */
  w: number;
  h: number;
  d: number;
  /** Optional fine Euler tilt rotation in degrees */
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  color: string;
  roughness?: number;
  metalness?: number;
}

export interface GeminiDatasheetAnalysis {
  name: string;
  category: 'living' | 'bedroom' | 'kitchen' | 'bathroom' | 'office';
  widthMm: number;
  depthMm: number;
  heightMm: number;
  defaultPriceVnd: number;
  defaultColor: string;
  summary: string;
  /** Suggested perspective/3D view crop box on the image (normalized 0..1) if present */
  perspectiveCrop?: { x: number; y: number; w: number; h: number };
  cadParts: GeminiCadPartSpec[];
}

export interface GeminiFloorplanWallSpec {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thicknessM?: number;
}

export interface GeminiFloorplanOpeningSpec {
  type: 'door' | 'window';
  x: number;
  y: number;
  widthM?: number;
}

export interface GeminiFloorplanRoomLabel {
  name: string;
  x: number;
  y: number;
}

export interface GeminiFloorplanAnalysis {
  widthMeters: number;
  summary: string;
  walls: GeminiFloorplanWallSpec[];
  openings: GeminiFloorplanOpeningSpec[];
  roomLabels: GeminiFloorplanRoomLabel[];
}

export interface GeminiSitePlanBuildingSpec {
  code: string;
  name: string;
  group: 'warehouse' | 'residential' | 'technical' | 'utility' | 'outdoor';
  x: number;
  y: number;
  w: number;
  h: number;
  heightMeters?: number;
}

export interface GeminiSitePlanRouteSpec {
  type: 'fiber_optic' | 'control_cable' | 'cat6_utp' | 'power_cable' | 'conduit_hdpe';
  name?: string;
  points: Array<{ x: number; y: number }>;
}

export interface GeminiSitePlanDeviceSpec {
  type:
    | 'network_rack'
    | 'env_cabinet'
    | 'central_cabinet'
    | 'dome_camera'
    | 'bullet_camera'
    | 'temp_humidity_sensor'
    | 'gas_sensor'
    | 'rfid_reader'
    | 'rfid_antenna'
    | 'manhole';
  code?: string;
  name?: string;
  x: number;
  y: number;
}

export interface GeminiSitePlanAnalysis {
  summary: string;
  buildings: GeminiSitePlanBuildingSpec[];
  routes: GeminiSitePlanRouteSpec[];
  devices: GeminiSitePlanDeviceSpec[];
}

export type Ai3dProxyRequest =
  | {
      action: 'gemini_analyze';
      apiKey: string;
      imageDataUrl: string;
    }
  | {
      action: 'gemini_floorplan';
      apiKey: string;
      imageDataUrl: string;
    }
  | {
      action: 'gemini_siteplan';
      apiKey: string;
      imageDataUrl: string;
    }
  | {
      action: 'gemini_refine';
      apiKey: string;
      originalImageDataUrl: string;
      previewSnapshotDataUrl: string;
      currentAnalysis: GeminiDatasheetAnalysis;
      userHint?: string;
    }
  | {
      action: 'start_3d';
      provider: Ai3dProvider;
      apiKey: string;
      imageDataUrl: string;
    }
  | {
      action: 'poll_3d';
      provider: Ai3dProvider;
      apiKey: string;
      taskId: string;
      statusUrl?: string;
      responseUrl?: string;
    }
  | {
      action: 'fetch_glb';
      modelUrl: string;
    };

export type Ai3dProxyResponse =
  | {
      status: number;
      kind: 'json';
      body: Record<string, unknown>;
    }
  | {
      status: number;
      kind: 'binary';
      buffer: ArrayBuffer;
      contentType: string;
    };

const ALLOWED_GLB_HOST_SUFFIXES = [
  'tencent-hunyuan3d-2-1.hf.space',
  'tencent-hunyuan3d-2.hf.space',
  'trellis-community-trellis.hf.space',
  'fal.media',
  'fal.run',
  'tripo3d.ai',
  'tripo3d.com',
  'meshy.ai',
  'storage.googleapis.com',
  'amazonaws.com',
  'cloudfront.net',
  'r2.cloudflarestorage.com',
];

const MAX_GLB_BYTES = 45 * 1024 * 1024;

export function isAllowedGlbHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
      return false;
    }
    return ALLOWED_GLB_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

export function isAllowedFalQueueUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'queue.fal.run' || host.endsWith('.fal.run');
  } catch {
    return false;
  }
}

class ProxyHttpError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

function extractErrorDetail(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail.trim();
  if (Array.isArray(obj.detail) && obj.detail.length > 0) {
    const msgs = obj.detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const loc = Array.isArray(rec.loc) ? rec.loc.join('.') : '';
          const msg = typeof rec.msg === 'string' ? rec.msg : JSON.stringify(rec);
          return loc ? `${loc}: ${msg}` : msg;
        }
        return '';
      })
      .filter(Boolean);
    if (msgs.length > 0) return msgs.join('; ');
  }
  if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  if (obj.error && typeof obj.error === 'object') {
    const errObj = obj.error as Record<string, unknown>;
    if (typeof errObj.message === 'string' && errObj.message.trim()) return errObj.message.trim();
  }
  if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
  return fallback;
}

function sanitizeApiKey(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

export function parseDataUrl(dataUrl: string): { mimeType: string; base64: string; ext: string } | null {
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:')) return null;
  const marker = ';base64,';
  const markerIdx = trimmed.indexOf(marker);
  if (markerIdx < 6) return null;
  const mimeType = trimmed.slice(5, markerIdx).toLowerCase().trim();
  if (!mimeType.startsWith('image/')) return null;
  const base64 = trimmed.slice(markerIdx + marker.length).replace(/\s+/g, '');
  if (!base64) return null;
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg')
    ? 'jpg'
    : mimeType.includes('webp')
      ? 'webp'
      : 'png';
  return { mimeType, base64, ext };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const VALID_CATEGORIES = new Set(['living', 'bedroom', 'kitchen', 'bathroom', 'office']);
const VALID_SHAPES = new Set([
  'box',
  'cylinder',
  'frustum',
  'half_cylinder',
  'cone',
  'sphere',
  'torus',
]);
const VALID_AXES = new Set(['x', 'y', 'z']);

export function normalizeGeminiAnalysis(raw: unknown): GeminiDatasheetAnalysis {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const name =
    typeof obj.name === 'string' && obj.name.trim().length > 0
      ? obj.name.trim().slice(0, 120)
      : 'Thiết bị / Vật phẩm 3D';

  const rawCat = typeof obj.category === 'string' ? obj.category.toLowerCase().trim() : 'office';
  const category = (
    VALID_CATEGORIES.has(rawCat) ? rawCat : 'office'
  ) as GeminiDatasheetAnalysis['category'];

  const clampMm = (v: unknown, fallback: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.round(Math.max(20, Math.min(20000, n)));
  };

  const widthMm = clampMm(obj.widthMm, 200);
  const depthMm = clampMm(obj.depthMm, 300);
  const heightMm = clampMm(obj.heightMm, 200);

  const rawPrice = Number(obj.defaultPriceVnd);
  const defaultPriceVnd =
    Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice) : 3500000;

  const rawColor = typeof obj.defaultColor === 'string' ? obj.defaultColor.trim() : '';
  const defaultColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#E2E8F0';

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim().length > 0
      ? obj.summary.trim().slice(0, 320)
      : `Đã đọc thông số kích thước ${widthMm} × ${depthMm} × ${heightMm} mm từ bản vẽ.`;

  let perspectiveCrop: GeminiDatasheetAnalysis['perspectiveCrop'];
  if (obj.perspectiveCrop && typeof obj.perspectiveCrop === 'object') {
    const c = obj.perspectiveCrop as Record<string, unknown>;
    const x = Number(c.x);
    const y = Number(c.y);
    const w = Number(c.w);
    const h = Number(c.h);
    if (
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(w) &&
      Number.isFinite(h) &&
      w >= 0.05 &&
      h >= 0.05 &&
      x >= 0 &&
      y >= 0 &&
      x + w <= 1.02 &&
      y + h <= 1.02
    ) {
      perspectiveCrop = {
        x: Math.max(0, Math.min(0.95, x)),
        y: Math.max(0, Math.min(0.95, y)),
        w: Math.max(0.05, Math.min(1 - Math.max(0, x), w)),
        h: Math.max(0.05, Math.min(1 - Math.max(0, y), h)),
      };
    }
  }

  const rawParts = Array.isArray(obj.cadParts) ? obj.cadParts : [];
  const cadParts: GeminiCadPartSpec[] = [];
  for (const item of rawParts.slice(0, 32)) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const rawShape = typeof p.shape === 'string' ? p.shape.toLowerCase().trim() : 'box';
    const shape = (VALID_SHAPES.has(rawShape) ? rawShape : 'box') as GeminiCadPartSpec['shape'];
    const rawAxis = typeof p.axis === 'string' ? p.axis.toLowerCase().trim() : '';
    const axis = (VALID_AXES.has(rawAxis) ? rawAxis : undefined) as GeminiCadPartSpec['axis'];
    const num = (v: unknown, def: number, min: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
    };
    const optNum = (v: unknown, min: number, max: number): number | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : undefined;
    };
    const pColor = typeof p.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color.trim())
      ? p.color.trim()
      : defaultColor;

    const xMm = optNum(p.xMm, -25000, 25000);
    const yMm = optNum(p.yMm, -5000, 25000);
    const zMm = optNum(p.zMm, -25000, 25000);
    const wMm = optNum(p.wMm, 2, 25000);
    const hMm = optNum(p.hMm, 2, 25000);
    const dMm = optNum(p.dMm, 2, 25000);
    const topRatio = optNum(p.topRatio, 0.15, 2.5);

    cadParts.push({
      label: typeof p.label === 'string' ? p.label.slice(0, 48) : undefined,
      shape,
      axis,
      xMm,
      yMm,
      zMm,
      wMm,
      hMm,
      dMm,
      topRatio,
      x: num(p.x, 0, -0.6, 0.6),
      y: num(p.y, 0.5, -0.1, 1.1),
      z: num(p.z, 0, -0.6, 0.6),
      w: num(p.w, 0.25, 0.02, 1.2),
      h: num(p.h, 0.25, 0.02, 1.2),
      d: num(p.d, 0.25, 0.02, 1.2),
      rotX: num(p.rotX, 0, -360, 360),
      rotY: num(p.rotY, 0, -360, 360),
      rotZ: num(p.rotZ, 0, -360, 360),
      color: pColor,
      roughness: num(p.roughness, 0.42, 0.05, 1.0),
      metalness: num(p.metalness, 0.18, 0.0, 1.0),
    });
  }

  return {
    name,
    category,
    widthMm,
    depthMm,
    heightMm,
    defaultPriceVnd,
    defaultColor,
    summary,
    perspectiveCrop,
    cadParts,
  };
}

export const GEMINI_DATASHEET_PROMPT = `You are a precision mechanical & BIM CAD engineer reconstructing a 3D product assembly from a technical datasheet, orthographic engineering drawing, or product photo.
Read ALL visible labels, model numbers, and millimeter (mm) dimension callouts accurately (always prefer mm over inches in brackets).

Return ONLY a valid JSON object matching this exact schema:
{
  "name": "Exact product model name from image (e.g. 'AXIS P1488-LE Bullet Camera')",
  "category": "one of: living | bedroom | kitchen | bathroom | office",
  "widthMm": 134,
  "depthMm": 287,
  "heightMm": 134,
  "defaultPriceVnd": 18000000,
  "defaultColor": "#F1F5F9",
  "summary": "Short Vietnamese summary (1-2 sentences) of model name, overall mm dimensions, and structure.",
  "perspectiveCrop": { "x": 0.78, "y": 0.08, "w": 0.18, "h": 0.30 },
  "cadParts": [
    {
      "label": "Mounting Base Main Flange",
      "shape": "cylinder",
      "axis": "z",
      "xMm": 0, "yMm": 67, "zMm": -124,
      "wMm": 134, "hMm": 134, "dMm": 38,
      "color": "#F1F5F9",
      "roughness": 0.35,
      "metalness": 0.15
    }
  ]
}

CRITICAL CAD ENGINEERING RULES (FOLLOW STRICTLY FOR ACCURATE SILHOUETTE):
1. Overall bounding box in millimeters:
   - widthMm = X-axis left-to-right width (facing front of product).
   - depthMm = Z-axis front-to-back length (+Z is front/lens/display, -Z is rear/wall mount).
   - heightMm = Y-axis vertical height (0 mm is bottom resting plane, heightMm is top).
   - Example: a horizontal bullet camera of Ø134 mm and length 287 mm has widthMm=134, depthMm=287, heightMm=134.
2. perspectiveCrop:
   - If the sheet contains an isometric/3D perspective view or product photo, output its tight normalized box {x, y, w, h} in [0..1] with NO dimension text.
3. cadParts (12 to 24 tightly-connected precision mechanical sub-parts in REAL MILLIMETERS):
   - ALWAYS provide xMm, yMm, zMm (center in mm) and wMm, hMm, dMm (exact X, Y, Z dimensions in mm)!
   - Coordinate range: xMm in [-widthMm/2 .. +widthMm/2], yMm in [0 .. heightMm], zMm in [-depthMm/2 .. +depthMm/2].
   - Supported shapes:
     * "box": rectangular housing, bracket arm, screen, slot, base plate.
     * "cylinder": round drum, flange, barrel, ring, screw cap, lens. Set "axis": "x" | "y" | "z" (DO NOT use rotX:90 to orient cylinders — use "axis":"z" for horizontal barrels/flanges/lenses!).
     * "frustum": tapered cylinder/cone-frustum (e.g. tapered camera body, beveled mounting base, conical lamp shade). Set "axis": "x" | "y" | "z" and "topRatio" (radius ratio at +axis end vs -axis start, e.g. 1.15 widens toward +Z front, 0.80 narrows toward +Z).
     * "half_cylinder": sleek curved upper arch / sunshield visor / weather hood wrapping cleanly OVER a horizontal cylinder! Set "axis":"z". IMPORTANT POSITIONING: half_cylinder spans vertically from (yMm - hMm/2) at its lower edges up to (yMm + hMm/2) at its top crown — so to hug cleanly OUTSIDE a cylinder centered at cy with radius R, set wMm = 2*R + 8, hMm = R + 5, and yMm = cy + hMm/2! Never let the inner barrel poke above the visor. Supports "topRatio" (e.g. 1.05 to flare slightly toward +Z front).
     * "cone", "sphere", "torus" (set "axis" for torus rings/bezels).
   - ZERO FLOATING GAPS: Calculate zMm/yMm sequentially so every adjacent part overlaps by 2–4 mm and forms one cohesive solid body!
   - STUDY EVERY VIEW IN THE DRAWING carefully:
     * Match exact relative proportions (e.g., flange thickness, tapered flange step, U-shaped articulated joint/hinge with pivot screw, narrow neck collar, main tapered housing, sleek overhanging curved top sunshield visor, recessed dark-slate bezel ring, metallic inner lens ring, dark optical glass lens, 4 mounting screw caps).
     * COLOR & MATERIAL CONTRAST (avoid pitch-black holes!):
       - Main housing & hood: crisp matte white/off-white (#F1F5F9 / #E2E8F0, roughness 0.35, metalness 0.1)
       - Structural joints, grooves, trim seams: medium silver-gray (#CBD5E1 / #94A3B8, roughness 0.4, metalness 0.25)
       - Recessed bezel / camera face plate: dark charcoal slate (#263244, roughness 0.35, metalness 0.25)
       - Inner lens ring / IR ring / accents: brushed gunmetal (#64748B, roughness 0.25, metalness 0.55)
       - Optical glass window / lens: deep sapphire-charcoal (#162033, roughness 0.08, metalness 0.35 — NEVER #000000!)
       - Fasteners / pivot bolts: dark steel (#334155, roughness 0.3, metalness 0.6).`;

const EXCLUDED_GEMINI_MODEL_TOKENS = [
  'tts',
  'audio',
  'image',
  'embedding',
  'robotics',
  'computer-use',
  'deep-research',
  'veo',
  'imagen',
  'aqa',
  'learnlm',
  'gemma',
  'live',
  'argon',
  'carbon',
  'neon',
  'helium',
  'hydrogen',
];

const STABLE_GA_PREFERRED_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
];

export function rankGeminiVisionModels(modelIds: string[]): string[] {
  const unique = Array.from(
    new Set(
      modelIds
        .map((id) => id.replace(/^models\//, '').trim())
        .filter((id) => {
          const low = id.toLowerCase();
          if (!low.startsWith('gemini-')) return false;
          if (EXCLUDED_GEMINI_MODEL_TOKENS.some((tok) => low.includes(tok))) return false;
          // Avoid retired 1.0 / 1.5 / 2.0 legacy endpoints if newer ones exist
          if (/^gemini-(1\.0|1\.5|2\.0)-/.test(low)) return false;
          return true;
        })
    )
  );

  const scoreModel = (id: string): number => {
    const low = id.toLowerCase();
    const verMatch = /^gemini-(\d+)(?:\.(\d+))?/.exec(low);
    const major = verMatch ? Number(verMatch[1]) : 2;
    const minor = verMatch && verMatch[2] ? Number(verMatch[2]) : 0;
    let score = major * 100 + minor * 10;
    if (low.includes('flash') && !low.includes('lite')) score += 45;
    else if (low.includes('flash-lite')) score += 35;
    else if (low.includes('pro')) score += 20;
    if (!low.includes('preview') && !low.includes('exp') && !/\d{2}-\d{2}/.test(low)) {
      score += 18;
    }
    return score;
  };

  return unique.sort((a, b) => scoreModel(b) - scoreModel(a));
}

async function discoverGeminiVisionModels(cleanKey: string): Promise<string[]> {
  const fallback = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-pro',
    'gemini-3-flash-preview',
  ];
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      {
        headers: { 'x-goog-api-key': cleanKey },
      }
    );
    if (!res.ok) return fallback;
    const json = (await res.json().catch(() => null)) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    } | null;
    const eligible = (json?.models ?? [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => m.name as string);
    const ranked = rankGeminiVisionModels(eligible);
    if (ranked.length > 0) {
      // Keep top 3 newest models + ALWAYS include battle-tested GA 2.5 Flash/Pro fallbacks
      const merged = Array.from(new Set([...ranked.slice(0, 3), ...STABLE_GA_PREFERRED_MODELS]));
      return merged.slice(0, 6);
    }
  } catch {
    // ignore discovery network hiccup and use fallback list
  }
  return fallback;
}

export async function callGeminiDatasheetApi(
  apiKey: string,
  imageDataUrl: string
): Promise<GeminiDatasheetAnalysis> {
  const cleanKey = sanitizeApiKey(apiKey);
  if (!cleanKey) {
    throw new ProxyHttpError('Vui lòng nhập Gemini API Key.', 400);
  }
  const parsedImg = parseDataUrl(imageDataUrl);
  if (!parsedImg) {
    throw new ProxyHttpError('Dữ liệu ảnh không hợp lệ (cần Base64 PNG/JPG/WEBP).', 400);
  }

  const models = await discoverGeminiVisionModels(cleanKey);
  const attemptErrors: string[] = [];
  let lastStatus = 502;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: GEMINI_DATASHEET_PROMPT },
              {
                inlineData: {
                  mimeType: parsedImg.mimeType,
                  data: parsedImg.base64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      }),
    });

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const msg = extractErrorDetail(data, `Gemini API lỗi HTTP ${res.status}`);
      lastStatus = res.status >= 400 && res.status < 600 ? res.status : 502;
      attemptErrors.push(`[${model}] ${msg}`);
      const isDeprecatedOrUnavailable =
        res.status === 404 ||
        res.status === 429 ||
        res.status === 503 ||
        /no longer available|not found|deprecated|not supported/i.test(msg);
      if (isDeprecatedOrUnavailable) {
        continue;
      }
      throw new ProxyHttpError(`[${model}] ${msg}`, lastStatus);
    }

    const candidates = (data?.candidates as Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>) ?? [];
    const rawText = candidates[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim() ?? '';
    if (!rawText) {
      attemptErrors.push(`[${model}] không trả về nội dung phân tích.`);
      continue;
    }

    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          parsedJson = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        } catch {
          attemptErrors.push(`[${model}] trả về JSON không hợp lệ.`);
          continue;
        }
      } else {
        attemptErrors.push(`[${model}] trả về định dạng JSON không hợp lệ.`);
        continue;
      }
    }

    return normalizeGeminiAnalysis(parsedJson);
  }

  throw new ProxyHttpError(
    attemptErrors[0] || 'Không tìm thấy model Gemini khả dụng cho API Key này.',
    lastStatus
  );
}

export function normalizeGeminiFloorplanAnalysis(raw: unknown): GeminiFloorplanAnalysis {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawWidth = Number(obj.widthMeters);
  const widthMeters =
    Number.isFinite(rawWidth) && rawWidth >= 2 && rawWidth <= 120
      ? Math.round(rawWidth * 100) / 100
      : 12;

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim().slice(0, 320)
      : `Đã nhận diện mặt bằng rộng ước lượng ${widthMeters}m.`;

  // Auto-detect whether Gemini returned native [0..1000] integer coordinates or [0..1] floats
  let maxCoord = 0;
  const scanNum = (v: unknown) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > maxCoord) maxCoord = n;
  };
  if (Array.isArray(obj.walls)) {
    for (const item of obj.walls) {
      if (!item || typeof item !== 'object') continue;
      const w = item as Record<string, unknown>;
      scanNum(w.x1);
      scanNum(w.y1);
      scanNum(w.x2);
      scanNum(w.y2);
    }
  }
  if (Array.isArray(obj.openings)) {
    for (const item of obj.openings) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      scanNum(o.x);
      scanNum(o.y);
    }
  }
  const coordDivisor = maxCoord > 1.5 ? 1000 : 1;

  const clamp01 = (v: unknown): number | null => {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(1, n / coordDivisor));
  };

  const walls: GeminiFloorplanWallSpec[] = [];
  if (Array.isArray(obj.walls)) {
    for (const item of obj.walls.slice(0, 140)) {
      if (!item || typeof item !== 'object') continue;
      const w = item as Record<string, unknown>;
      const x1 = clamp01(w.x1);
      const y1 = clamp01(w.y1);
      const x2 = clamp01(w.x2);
      const y2 = clamp01(w.y2);
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      if (Math.hypot(x2 - x1, y2 - y1) < 0.015) continue;
      const t = Number(w.thicknessM);
      walls.push({
        x1,
        y1,
        x2,
        y2,
        thicknessM: Number.isFinite(t) && t >= 0.08 && t <= 0.45 ? Math.round(t * 100) / 100 : 0.15,
      });
    }
  }

  const openings: GeminiFloorplanOpeningSpec[] = [];
  if (Array.isArray(obj.openings)) {
    for (const item of obj.openings.slice(0, 80)) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const x = clamp01(o.x);
      const y = clamp01(o.y);
      if (x === null || y === null) continue;
      const type = String(o.type ?? '').toLowerCase() === 'window' ? 'window' : 'door';
      const widthM = Number(o.widthM);
      openings.push({
        type,
        x,
        y,
        widthM:
          Number.isFinite(widthM) && widthM >= 0.45 && widthM <= 4.5
            ? Math.round(widthM * 100) / 100
            : type === 'door'
              ? 0.9
              : 1.4,
      });
    }
  }

  const roomLabels: GeminiFloorplanRoomLabel[] = [];
  if (Array.isArray(obj.roomLabels)) {
    for (const item of obj.roomLabels.slice(0, 40)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const x = clamp01(r.x);
      const y = clamp01(r.y);
      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 48) : '';
      if (x === null || y === null || !name) continue;
      roomLabels.push({ name, x, y });
    }
  }

  return { widthMeters, summary, walls, openings, roomLabels };
}

const GEMINI_FLOORPLAN_PROMPT = `You are a precision BIM / architectural CAD digitizer converting a 2D floorplan image into watertight parametric wall centerlines, doors/windows, and room labels.
Use INTEGER IMAGE GRID COORDINATES [0..1000] where (0,0) is TOP-LEFT and (1000,1000) is BOTTOM-RIGHT of the image.

Return ONLY valid JSON matching this schema:
{
  "widthMeters": 10.5,
  "summary": "Tóm tắt ngắn tiếng Việt số phòng và kích thước tổng ước lượng từ bản vẽ.",
  "walls": [
    { "x1": 120, "y1": 150, "x2": 880, "y2": 150, "thicknessM": 0.2 }
  ],
  "openings": [
    { "type": "door", "x": 450, "y": 150, "widthM": 0.9 },
    { "type": "window", "x": 650, "y": 150, "widthM": 1.6 }
  ],
  "roomLabels": [
    { "name": "Phòng khách", "x": 350, "y": 420 }
  ]
}

CRITICAL DIGITIZATION RULES:
1. "widthMeters" = total real-world width of the ENTIRE image frame in meters. If dimension callouts exist (e.g. 9000mm, 3600+4200mm, or 8.5m), compute the full image width accurately from the pixel span of those dimensions!
2. Trace CONTINUOUS wall centerlines right THROUGH doors and windows (do NOT break walls at doors/windows — instead keep the wall continuous and add the door/window in "openings"!).
3. Every room MUST be a watertight closed loop: reuse the EXACT same integer corner coordinates (x, y) at L-corners and T-junctions! Keep straight horizontal walls at the exact same y1 === y2 and straight vertical walls at the exact same x1 === x2.
4. Distinguish thick exterior walls (thicknessM: 0.2 or 0.22) from interior partition walls (thicknessM: 0.11 or 0.15).
5. Completely IGNORE furniture (beds, sofas, tables, toilets, sinks, kitchen cabinets), dimension lines, grid axis bubbles, compass roses, legends, and title borders.
6. Preserve room names visible on the plan (or infer clear Vietnamese names: "Phòng khách", "Phòng ngủ 1", "Phòng bếp", "WC", "Ban công", "Hành lang").`;

async function runGeminiVisionJsonRequest(
  cleanKey: string,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
  fallbackError: string
): Promise<unknown> {
  const models = await discoverGeminiVisionModels(cleanKey);
  const attemptErrors: string[] = [];
  let lastStatus = 502;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.12,
          responseMimeType: 'application/json',
        },
      }),
    });

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const msg = extractErrorDetail(data, `Gemini API lỗi HTTP ${res.status}`);
      lastStatus = res.status >= 400 && res.status < 600 ? res.status : 502;
      attemptErrors.push(`[${model}] ${msg}`);
      if (
        res.status === 404 ||
        res.status === 429 ||
        res.status === 503 ||
        /no longer available|not found|deprecated|not supported/i.test(msg)
      ) {
        continue;
      }
      throw new ProxyHttpError(`[${model}] ${msg}`, lastStatus);
    }

    const candidates = (data?.candidates as Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>) ?? [];
    const rawText = candidates[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim() ?? '';
    if (!rawText) {
      attemptErrors.push(`[${model}] không trả về nội dung.`);
      continue;
    }

    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      return JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        } catch {
          attemptErrors.push(`[${model}] trả về JSON không hợp lệ.`);
          continue;
        }
      }
      attemptErrors.push(`[${model}] trả về định dạng JSON không hợp lệ.`);
    }
  }

  throw new ProxyHttpError(attemptErrors[0] || fallbackError, lastStatus);
}

export async function callGeminiFloorplanApi(
  apiKey: string,
  imageDataUrl: string
): Promise<GeminiFloorplanAnalysis> {
  const cleanKey = sanitizeApiKey(apiKey);
  if (!cleanKey) {
    throw new ProxyHttpError('Vui lòng nhập Gemini API Key.', 400);
  }
  const parsedImg = parseDataUrl(imageDataUrl);
  if (!parsedImg) {
    throw new ProxyHttpError('Dữ liệu ảnh không hợp lệ (cần Base64 PNG/JPG/WEBP).', 400);
  }
  const parsedJson = await runGeminiVisionJsonRequest(
    cleanKey,
    [
      { text: GEMINI_FLOORPLAN_PROMPT },
      { inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.base64 } },
    ],
    'Không tìm thấy model Gemini khả dụng để đọc mặt bằng.'
  );
  return normalizeGeminiFloorplanAnalysis(parsedJson);
}

const VALID_SITE_GROUPS = new Set(['warehouse', 'residential', 'technical', 'utility', 'outdoor']);
const VALID_ROUTE_TYPES = new Set([
  'fiber_optic',
  'control_cable',
  'cat6_utp',
  'power_cable',
  'conduit_hdpe',
]);
const VALID_DEVICE_TYPES = new Set([
  'network_rack',
  'env_cabinet',
  'central_cabinet',
  'dome_camera',
  'bullet_camera',
  'temp_humidity_sensor',
  'gas_sensor',
  'rfid_reader',
  'rfid_antenna',
  'manhole',
]);

export function normalizeGeminiSitePlanAnalysis(raw: unknown): GeminiSitePlanAnalysis {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : 'AI Gemini đã phác dựng Tổng mặt bằng khu vực.';

  let maxCoord = 0;
  const scanNum = (v: unknown) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > maxCoord) maxCoord = n;
  };
  if (Array.isArray(obj.buildings)) {
    for (const b of obj.buildings) {
      if (!b || typeof b !== 'object') continue;
      const r = b as Record<string, unknown>;
      scanNum(r.x);
      scanNum(r.y);
      scanNum(r.w);
      scanNum(r.h);
    }
  }
  if (Array.isArray(obj.devices)) {
    for (const d of obj.devices) {
      if (!d || typeof d !== 'object') continue;
      const r = d as Record<string, unknown>;
      scanNum(r.x);
      scanNum(r.y);
    }
  }
  const divisor = maxCoord > 1.5 ? 1000 : 1;
  const c01 = (v: unknown): number | null => {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(1, n / divisor));
  };

  const buildings: GeminiSitePlanBuildingSpec[] = [];
  if (Array.isArray(obj.buildings)) {
    for (const item of obj.buildings.slice(0, 60)) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const x = c01(b.x);
      const y = c01(b.y);
      const w = c01(b.w);
      const h = c01(b.h);
      if (x === null || y === null || w === null || h === null || w < 0.01 || h < 0.01) continue;
      const rawGroup = String(b.group ?? 'warehouse').toLowerCase();
      const group = (VALID_SITE_GROUPS.has(rawGroup)
        ? rawGroup
        : 'warehouse') as GeminiSitePlanBuildingSpec['group'];
      const heightVal = Number(b.heightMeters);
      buildings.push({
        code: typeof b.code === 'string' && b.code.trim() ? b.code.trim().slice(0, 16) : `K${buildings.length + 1}`,
        name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 48) : `Nhà kho K${buildings.length + 1}`,
        group,
        x,
        y,
        w: Math.min(1 - x, w),
        h: Math.min(1 - y, h),
        heightMeters: Number.isFinite(heightVal) && heightVal >= 1.5 && heightVal <= 25 ? heightVal : undefined,
      });
    }
  }

  const routes: GeminiSitePlanRouteSpec[] = [];
  if (Array.isArray(obj.routes)) {
    for (const item of obj.routes.slice(0, 30)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (!Array.isArray(r.points)) continue;
      const pts: Array<{ x: number; y: number }> = [];
      for (const p of r.points.slice(0, 40)) {
        if (!p || typeof p !== 'object') continue;
        const po = p as Record<string, unknown>;
        const x = c01(po.x);
        const y = c01(po.y);
        if (x !== null && y !== null) pts.push({ x, y });
      }
      if (pts.length < 2) continue;
      const rawType = String(r.type ?? 'fiber_optic').toLowerCase();
      const type = (VALID_ROUTE_TYPES.has(rawType)
        ? rawType
        : 'fiber_optic') as GeminiSitePlanRouteSpec['type'];
      routes.push({
        type,
        name: typeof r.name === 'string' ? r.name.trim().slice(0, 48) : undefined,
        points: pts,
      });
    }
  }

  const devices: GeminiSitePlanDeviceSpec[] = [];
  if (Array.isArray(obj.devices)) {
    for (const item of obj.devices.slice(0, 90)) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      const x = c01(d.x);
      const y = c01(d.y);
      if (x === null || y === null) continue;
      const rawType = String(d.type ?? 'bullet_camera').toLowerCase();
      const type = (VALID_DEVICE_TYPES.has(rawType)
        ? rawType
        : 'bullet_camera') as GeminiSitePlanDeviceSpec['type'];
      devices.push({
        type,
        code: typeof d.code === 'string' ? d.code.trim().slice(0, 16) : undefined,
        name: typeof d.name === 'string' ? d.name.trim().slice(0, 48) : undefined,
        x,
        y,
      });
    }
  }

  return { summary, buildings, routes, devices };
}

const GEMINI_SITEPLAN_PROMPT = `You are an expert Vietnamese industrial campus & ELV site masterplan CAD digitizer.
Analyze this site masterplan drawing image and extract ALL buildings/warehouses, cable trunk routes (e.g. blue fiber-optic cables), and ELV/CCTV/rack/manhole devices on the map area.
IMPORTANT: Completely IGNORE the right-side or bottom legend/title table when placing buildings/devices (ONLY read the legend to understand symbol meanings and building names!).
Use INTEGER IMAGE GRID COORDINATES [0..1000] where (0,0) is TOP-LEFT and (1000,1000) is BOTTOM-RIGHT of the ENTIRE image.

Return ONLY valid JSON matching this schema:
{
  "summary": "Tóm tắt ngắn tiếng Việt số nhà kho, tuyến cáp và thiết bị nhận diện được.",
  "buildings": [
    { "code": "K1", "name": "Nhà kho K1", "group": "warehouse", "x": 180, "y": 240, "w": 95, "h": 42, "heightMeters": 6.5 }
  ],
  "routes": [
    { "type": "fiber_optic", "name": "Tuyến cáp quang trục chính", "points": [{ "x": 300, "y": 150 }, { "x": 300, "y": 720 }] }
  ],
  "devices": [
    { "type": "bullet_camera", "code": "CAM-01", "name": "Camera ngoài trời 01", "x": 280, "y": 210 }
  ]
}

Allowed building groups: "warehouse", "residential", "technical", "utility", "outdoor".
Allowed route types: "fiber_optic", "control_cable", "cat6_utp", "power_cable", "conduit_hdpe".
Allowed device types: "network_rack", "env_cabinet", "central_cabinet", "dome_camera", "bullet_camera", "temp_humidity_sensor", "gas_sensor", "rfid_reader", "rfid_antenna", "manhole".
Preserve exact visible Vietnamese building codes/names (K1, K2, Nhà chỉ huy, Trạm biến áp, etc.).`;

export async function callGeminiSitePlanApi(
  apiKey: string,
  imageDataUrl: string
): Promise<GeminiSitePlanAnalysis> {
  const cleanKey = sanitizeApiKey(apiKey);
  if (!cleanKey) {
    throw new ProxyHttpError('Vui lòng nhập Gemini API Key.', 400);
  }
  const parsedImg = parseDataUrl(imageDataUrl);
  if (!parsedImg) {
    throw new ProxyHttpError('Dữ liệu ảnh không hợp lệ (cần Base64 PNG/JPG/WEBP).', 400);
  }
  const parsedJson = await runGeminiVisionJsonRequest(
    cleanKey,
    [
      { text: GEMINI_SITEPLAN_PROMPT },
      { inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.base64 } },
    ],
    'Không tìm thấy model Gemini khả dụng để phân tích Tổng mặt bằng.'
  );
  return normalizeGeminiSitePlanAnalysis(parsedJson);
}

export async function callGeminiRefineCadApi(
  apiKey: string,
  originalImageDataUrl: string,
  previewSnapshotDataUrl: string,
  currentAnalysis: GeminiDatasheetAnalysis,
  userHint?: string
): Promise<GeminiDatasheetAnalysis> {
  const cleanKey = sanitizeApiKey(apiKey);
  if (!cleanKey) {
    throw new ProxyHttpError('Vui lòng nhập Gemini API Key.', 400);
  }
  const origImg = parseDataUrl(originalImageDataUrl);
  const snapImg = parseDataUrl(previewSnapshotDataUrl);
  if (!origImg || !snapImg) {
    throw new ProxyHttpError('Dữ liệu ảnh bản vẽ hoặc ảnh xem trước 3D không hợp lệ.', 400);
  }

  const refinePrompt = `You are a senior mechanical CAD reviewer performing visual self-critique.
Image 1 is the ORIGINAL technical datasheet / engineering drawing.
Image 2 is the CURRENT 3D render built from your previous cadParts JSON.

Compare Image 2 directly against Image 1 and FIX EVERY visual discrepancy:
- Check proportions of every section (mounting base flange, stepped collar, articulated hinge/neck, camera barrel/body, overhanging curved sunshield visor, front lens/bezel).
- If any part pokes through another part (e.g., barrel poking above a curved half_cylinder visor), adjust yMm / wMm / hMm so the hood wraps cleanly OUTSIDE the barrel with 3-5 mm clearance. Remember: for "half_cylinder" with axis:"z", yMm is the vertical midpoint between its bottom edges (yMm - hMm/2) and top crown (yMm + hMm/2)!
- If the front face looks like a flat dark circle, add crisp concentric layered details: outer white bezel rim, dark charcoal recessed faceplate (#263244), brushed gunmetal lens ring (#64748B), glossy dark-blue glass lens (#162033, roughness 0.08, metalness 0.35), and rectangular/round sensor or IR details matching the front view of Image 1.
- Ensure ZERO floating gaps between parts along Z/Y/X and crisp industrial details (beveled steps, mounting screws, cable notch, articulated yoke).
${userHint ? `User feedback: "${userHint}"` : ''}

Current JSON to refine:
${JSON.stringify(currentAnalysis)}

Return ONLY the complete improved JSON object with the exact same schema (name, category, widthMm, depthMm, heightMm, defaultPriceVnd, defaultColor, summary, perspectiveCrop, cadParts with 16 to 26 precision parts in real millimeters xMm/yMm/zMm/wMm/hMm/dMm).`;

  const models = await discoverGeminiVisionModels(cleanKey);
  const attemptErrors: string[] = [];
  let lastStatus = 502;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: refinePrompt },
              {
                inlineData: {
                  mimeType: origImg.mimeType,
                  data: origImg.base64,
                },
              },
              {
                inlineData: {
                  mimeType: snapImg.mimeType,
                  data: snapImg.base64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      }),
    });

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const msg = extractErrorDetail(data, `Gemini API lỗi HTTP ${res.status}`);
      lastStatus = res.status >= 400 && res.status < 600 ? res.status : 502;
      attemptErrors.push(`[${model}] ${msg}`);
      if (
        res.status === 404 ||
        res.status === 429 ||
        res.status === 503 ||
        /no longer available|not found|deprecated|not supported/i.test(msg)
      ) {
        continue;
      }
      throw new ProxyHttpError(`[${model}] ${msg}`, lastStatus);
    }

    const candidates = (data?.candidates as Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>) ?? [];
    const rawText = candidates[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim() ?? '';
    if (!rawText) {
      attemptErrors.push(`[${model}] không trả về kết quả tinh chỉnh.`);
      continue;
    }

    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          parsedJson = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        } catch {
          attemptErrors.push(`[${model}] trả về JSON tinh chỉnh không hợp lệ.`);
          continue;
        }
      } else {
        attemptErrors.push(`[${model}] trả về định dạng JSON tinh chỉnh không hợp lệ.`);
        continue;
      }
    }

    return normalizeGeminiAnalysis(parsedJson);
  }

  throw new ProxyHttpError(
    attemptErrors[0] || 'Không thể tinh chỉnh mô hình bằng Gemini.',
    lastStatus
  );
}

async function runGradioQueueCall(params: {
  baseUrl: string;
  fnIndex: number;
  data: unknown[];
  hfToken?: string;
  timeoutMs?: number;
}): Promise<unknown[]> {
  const { baseUrl, fnIndex, data, hfToken, timeoutMs = 55000 } = params;
  const sessionHash = `kubo${Math.random().toString(36).slice(2, 11)}`;
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  const joinRes = await fetch(`${baseUrl}/queue/join`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({
      data,
      fn_index: fnIndex,
      session_hash: sessionHash,
    }),
  });
  if (!joinRes.ok) {
    const errText = await joinRes.text().catch(() => '');
    throw new ProxyHttpError(
      `Hunyuan3D Space từ chối hàng đợi (HTTP ${joinRes.status}): ${errText.slice(0, 180)}`,
      joinRes.status >= 400 && joinRes.status < 600 ? joinRes.status : 502
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const sseRes = await fetch(
      `${baseUrl}/queue/data?session_hash=${encodeURIComponent(sessionHash)}`,
      {
        headers: authHeaders,
        signal: controller.signal,
      }
    );
    if (!sseRes.ok || !sseRes.body) {
      throw new ProxyHttpError(`Không thể kết nối luồng kết quả Hunyuan3D (HTTP ${sseRes.status}).`, 502);
    }

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        let msg: {
          msg?: string;
          success?: boolean;
          output?: { data?: unknown[]; error?: string | null };
        };
        try {
          msg = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (msg.msg === 'process_completed') {
          if (msg.success && Array.isArray(msg.output?.data)) {
            return msg.output.data;
          }
          const errMsg =
            typeof msg.output?.error === 'string' && msg.output.error.trim()
              ? msg.output.error.trim()
              : 'Hunyuan3D Space báo lỗi khi tạo mô hình 3D (có thể đang quá tải GPU miễn phí).';
          throw new ProxyHttpError(errMsg, 502);
        }
        if (msg.msg === 'queue_full') {
          throw new ProxyHttpError(
            'Hàng đợi GPU miễn phí Hunyuan3D đang đầy. Vui lòng thử lại sau 15–30 giây hoặc chọn nhà cung cấp khác.',
            503
          );
        }
      }
    }

    throw new ProxyHttpError('Luồng xử lý Hunyuan3D kết thúc trước khi trả về file .GLB.', 502);
  } catch (err) {
    if (err instanceof ProxyHttpError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ProxyHttpError(
        'Quá thời gian chờ GPU miễn phí Hunyuan3D. Hãy thử chọn "Hunyuan3D 2.1 — Nhanh (Không texture)" hoặc thử lại sau vài giây.',
        504
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function extractGradioFileUrl(entry: unknown, baseUrl: string): string {
  if (!entry) return '';
  if (typeof entry === 'string') {
    if (entry.startsWith('https://')) return entry;
    if (entry.startsWith('/')) return `${baseUrl}/file=${entry}`;
    return '';
  }
  if (typeof entry === 'object') {
    const obj = entry as Record<string, unknown>;
    if (obj.value) {
      const nested = extractGradioFileUrl(obj.value, baseUrl);
      if (nested) return nested;
    }
    if (typeof obj.url === 'string' && obj.url.startsWith('https://')) {
      return obj.url;
    }
    if (typeof obj.path === 'string' && obj.path.startsWith('/')) {
      return `${baseUrl}/file=${obj.path}`;
    }
  }
  return '';
}

function extractGradioFileValue(entry: unknown): unknown {
  if (entry && typeof entry === 'object' && 'value' in (entry as Record<string, unknown>)) {
    return (entry as Record<string, unknown>).value;
  }
  return entry;
}

async function handleHfHunyuan3D(
  provider: 'hf_hunyuan_shape' | 'hf_hunyuan2_shape' | 'hf_hunyuan_textured',
  apiKey: string,
  imageDataUrl: string
): Promise<Record<string, unknown>> {
  const parsedImg = parseDataUrl(imageDataUrl);
  if (!parsedImg) {
    throw new ProxyHttpError('Ảnh đầu vào không hợp lệ.', 400);
  }

  const hfToken = sanitizeApiKey(apiKey);
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};
  const baseUrl =
    provider === 'hf_hunyuan2_shape'
      ? 'https://tencent-hunyuan3d-2.hf.space'
      : 'https://tencent-hunyuan3d-2-1.hf.space';

  // 1. Upload cropped image to the Gradio Space
  const form = new FormData();
  const bytes = base64ToUint8Array(parsedImg.base64);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: parsedImg.mimeType });
  form.append('files', blob, `kubo-input.${parsedImg.ext}`);

  const upRes = await fetch(`${baseUrl}/upload`, {
    method: 'POST',
    headers: authHeaders,
    body: form,
  });
  if (!upRes.ok) {
    throw new ProxyHttpError(
      `Không thể tải ảnh lên Hunyuan3D Space (HTTP ${upRes.status}).`,
      upRes.status >= 400 && upRes.status < 600 ? upRes.status : 502
    );
  }
  const uploadedPaths = (await upRes.json().catch(() => null)) as string[] | null;
  const uploadedPath = Array.isArray(uploadedPaths) ? uploadedPaths[0] : '';
  if (!uploadedPath) {
    throw new ProxyHttpError('Hunyuan3D Space không trả về đường dẫn ảnh đã tải.', 502);
  }

  // 2. Discover exact fn_index dynamically from /config
  const cfgRes = await fetch(`${baseUrl}/config`, { headers: authHeaders });
  if (!cfgRes.ok) {
    throw new ProxyHttpError('Không thể đọc cấu hình Hunyuan3D Space.', 502);
  }
  const cfg = (await cfgRes.json()) as {
    dependencies?: Array<{ id: number; api_name?: string }>;
  };
  const targetApiName = provider === 'hf_hunyuan_textured' ? 'generation_all' : 'shape_generation';
  const genDep = cfg.dependencies?.find((d) => d.api_name === targetApiName);
  const exportDep = cfg.dependencies?.find((d) => d.api_name === 'on_export_click');
  if (!genDep) {
    throw new ProxyHttpError(`Không tìm thấy endpoint ${targetApiName} trên Hunyuan3D Space.`, 502);
  }

  const fileObj = {
    path: uploadedPath,
    url: `${baseUrl}/file=${uploadedPath}`,
    orig_name: `kubo-input.${parsedImg.ext}`,
    meta: { _type: 'gradio.FileData' },
  };

  // 3. Run shape_generation (~18s) or generation_all (~45s) within Vercel's 60s budget
  const startedAt = Date.now();
  const TOTAL_BUDGET_MS = 52000;
  const wantTexture = provider === 'hf_hunyuan_textured';
  const genOutput = await runGradioQueueCall({
    baseUrl,
    fnIndex: genDep.id,
    hfToken: hfToken || undefined,
    timeoutMs: wantTexture ? 46000 : 40000,
    data: [
      null, // gr.State
      fileObj, // image
      null, // mv_image_front
      null, // mv_image_back
      null, // mv_image_left
      null, // mv_image_right
      20, // steps (fast & sharp)
      5.5, // guidance_scale
      1234, // seed
      224, // octree_resolution
      true, // check_box_rembg
      8000, // num_chunks
      true, // randomize_seed
    ],
  });

  const shapeFileVal = extractGradioFileValue(genOutput[0]);
  const texturedFileVal = wantTexture ? extractGradioFileValue(genOutput[1]) : null;
  let modelUrl = wantTexture
    ? extractGradioFileUrl(genOutput[1], baseUrl) || extractGradioFileUrl(genOutput[0], baseUrl)
    : extractGradioFileUrl(genOutput[0], baseUrl);

  // 4. Optional fast decimation via on_export_click -> lightweight ~1.5-2.5MB GLB if budget allows
  const remainingMs = TOTAL_BUDGET_MS - (Date.now() - startedAt);
  if (exportDep && shapeFileVal && remainingMs > 8000) {
    try {
      const expOut = await runGradioQueueCall({
        baseUrl,
        fnIndex: exportDep.id,
        hfToken: hfToken || undefined,
        timeoutMs: Math.min(14000, remainingMs),
        data: [
          shapeFileVal,
          texturedFileVal,
          'glb',
          true, // reduce_face
          wantTexture, // export_texture
          32000, // target_face_num (crisp detail & smooth 60 FPS in browser)
        ],
      });
      const reducedUrl = extractGradioFileUrl(expOut[1], baseUrl);
      if (reducedUrl) {
        modelUrl = reducedUrl;
      }
    } catch {
      // Keep the raw high-res mesh URL if decimation call fails or times out
    }
  }

  if (!modelUrl) {
    throw new ProxyHttpError('Hunyuan3D 2.1 hoàn tất nhưng không trả về đường dẫn .GLB.', 502);
  }

  return {
    ok: true,
    provider,
    taskId: `hf-${Date.now()}`,
    status: 'succeeded',
    modelUrl,
  };
}

async function handleStart3D(
  provider: Ai3dProvider,
  apiKey: string,
  imageDataUrl: string
): Promise<Record<string, unknown>> {
  if (
    provider === 'hf_hunyuan_shape' ||
    provider === 'hf_hunyuan2_shape' ||
    provider === 'hf_hunyuan_textured'
  ) {
    return handleHfHunyuan3D(provider, apiKey, imageDataUrl);
  }

  const key = sanitizeApiKey(apiKey);
  if (!key) throw new ProxyHttpError('Vui lòng nhập API Key của nhà cung cấp AI 3D.', 400);

  if (provider === 'fal_hunyuan' || provider === 'fal_trellis') {
    const endpoint =
      provider === 'fal_hunyuan'
        ? 'https://queue.fal.run/fal-ai/hunyuan3d/v2'
        : 'https://queue.fal.run/fal-ai/trellis';

    const payload =
      provider === 'fal_hunyuan'
        ? {
            input_image_url: imageDataUrl,
            num_inference_steps: 50,
            guidance_scale: 7.5,
            octree_resolution: 256,
          }
        : {
            image_url: imageDataUrl,
            ss_guidance_strength: 7.5,
            ss_sampling_steps: 12,
            slat_guidance_strength: 3.0,
            slat_sampling_steps: 12,
          };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Key ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const detail = extractErrorDetail(data, `Fal.ai lỗi HTTP ${res.status}`);
      throw new ProxyHttpError(detail, res.status >= 400 && res.status < 600 ? res.status : 502);
    }

    const requestId = String(data?.request_id ?? '');
    const statusUrl = typeof data?.status_url === 'string' ? data.status_url : '';
    const responseUrl = typeof data?.response_url === 'string' ? data.response_url : '';
    if (!requestId || !statusUrl || !responseUrl) {
      throw new ProxyHttpError('Fal.ai không trả về mã tác vụ hợp lệ.', 502);
    }

    return {
      ok: true,
      provider,
      taskId: requestId,
      statusUrl,
      responseUrl,
    };
  }

  if (provider === 'tripo') {
    const parsedImg = parseDataUrl(imageDataUrl);
    if (!parsedImg) throw new ProxyHttpError('Ảnh đầu vào không hợp lệ.', 400);

    const form = new FormData();
    const bytes = base64ToUint8Array(parsedImg.base64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: parsedImg.mimeType });
    form.append('file', blob, `input.${parsedImg.ext}`);

    const upRes = await fetch('https://api.tripo3d.ai/v2/openapi/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
      },
      body: form,
    });
    const upJson = (await upRes.json().catch(() => null)) as {
      data?: { image_token?: string };
      message?: string;
    } | null;
    if (!upRes.ok || !upJson?.data?.image_token) {
      throw new ProxyHttpError(
        extractErrorDetail(upJson, `Tripo3D upload lỗi HTTP ${upRes.status}`),
        upRes.status >= 400 && upRes.status < 600 ? upRes.status : 502
      );
    }

    const taskRes = await fetch('https://api.tripo3d.ai/v2/openapi/task', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'image_to_model',
        model_version: 'v2.5-20250123',
        file: {
          type: parsedImg.ext,
          file_token: upJson.data.image_token,
        },
        texture: true,
        pbr: true,
      }),
    });
    const taskJson = (await taskRes.json().catch(() => null)) as {
      data?: { task_id?: string };
      message?: string;
    } | null;
    if (!taskRes.ok || !taskJson?.data?.task_id) {
      throw new ProxyHttpError(
        extractErrorDetail(taskJson, `Tripo3D tạo tác vụ lỗi HTTP ${taskRes.status}`),
        taskRes.status >= 400 && taskRes.status < 600 ? taskRes.status : 502
      );
    }

    return {
      ok: true,
      provider,
      taskId: taskJson.data.task_id,
    };
  }

  if (provider === 'meshy') {
    const res = await fetch('https://api.meshy.ai/openapi/v1/image-to-3d', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_url: imageDataUrl,
        ai_model: 'meshy-4',
        should_texture: true,
        enable_pbr: true,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      result?: string;
      message?: string;
    } | null;
    if (!res.ok || !data?.result) {
      throw new ProxyHttpError(
        extractErrorDetail(data, `Meshy API lỗi HTTP ${res.status}`),
        res.status >= 400 && res.status < 600 ? res.status : 502
      );
    }

    return {
      ok: true,
      provider,
      taskId: data.result,
    };
  }

  throw new ProxyHttpError(`Nhà cung cấp AI 3D không được hỗ trợ: ${String(provider)}`, 400);
}

async function handlePoll3D(
  provider: Ai3dProvider,
  apiKey: string,
  taskId: string,
  statusUrl?: string,
  responseUrl?: string
): Promise<Record<string, unknown>> {
  const key = sanitizeApiKey(apiKey);

  if (provider === 'fal_hunyuan' || provider === 'fal_trellis') {
    if (!statusUrl || !responseUrl || !isAllowedFalQueueUrl(statusUrl) || !isAllowedFalQueueUrl(responseUrl)) {
      throw new ProxyHttpError('URL trạng thái Fal.ai không hợp lệ.', 403);
    }

    const stRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${key}` },
    });
    const stJson = (await stRes.json().catch(() => null)) as {
      status?: string;
      queue_position?: number;
      error?: string;
    } | null;
    if (!stRes.ok) {
      throw new ProxyHttpError(
        stJson?.error || `Fal.ai status lỗi HTTP ${stRes.status}`,
        stRes.status >= 400 && stRes.status < 600 ? stRes.status : 502
      );
    }

    const st = String(stJson?.status ?? '').toUpperCase();
    if (st === 'IN_QUEUE') {
      return { ok: true, status: 'pending', progress: 15 };
    }
    if (st === 'IN_PROGRESS') {
      return { ok: true, status: 'processing', progress: 55 };
    }
    if (st === 'COMPLETED') {
      const outRes = await fetch(responseUrl, {
        headers: { Authorization: `Key ${key}` },
      });
      const outJson = (await outRes.json().catch(() => null)) as {
        model_mesh?: { url?: string };
        model_glb?: { url?: string };
        mesh?: { url?: string };
        detail?: string;
      } | null;
      if (!outRes.ok) {
        throw new ProxyHttpError(
          outJson?.detail || `Fal.ai lấy kết quả lỗi HTTP ${outRes.status}`,
          outRes.status >= 400 && outRes.status < 600 ? outRes.status : 502
        );
      }
      const modelUrl =
        outJson?.model_mesh?.url || outJson?.model_glb?.url || outJson?.mesh?.url || '';
      if (!modelUrl) {
        throw new ProxyHttpError('Fal.ai hoàn tất nhưng không trả về file .GLB.', 502);
      }
      return { ok: true, status: 'succeeded', progress: 100, modelUrl };
    }

    return {
      ok: true,
      status: 'failed',
      progress: 0,
      error: stJson?.error || `Fal.ai kết thúc với trạng thái ${st || 'FAILED'}`,
    };
  }

  if (provider === 'tripo') {
    const res = await fetch(
      `https://api.tripo3d.ai/v2/openapi/task/${encodeURIComponent(taskId)}`,
      {
        headers: { Authorization: `Bearer ${key}` },
      }
    );
    const json = (await res.json().catch(() => null)) as {
      data?: {
        status?: string;
        progress?: number;
        output?: {
          pbr_model?: string;
          model?: string;
          base_model?: string;
        };
      };
      message?: string;
    } | null;
    if (!res.ok || !json?.data) {
      throw new ProxyHttpError(
        json?.message || `Tripo3D kiểm tra trạng thái lỗi HTTP ${res.status}`,
        res.status >= 400 && res.status < 600 ? res.status : 502
      );
    }

    const st = String(json.data.status ?? '').toLowerCase();
    const progress = Number(json.data.progress ?? 0);
    if (st === 'success') {
      const modelUrl =
        json.data.output?.pbr_model ||
        json.data.output?.model ||
        json.data.output?.base_model ||
        '';
      if (!modelUrl) {
        throw new ProxyHttpError('Tripo3D hoàn tất nhưng không có đường dẫn .GLB.', 502);
      }
      return { ok: true, status: 'succeeded', progress: 100, modelUrl };
    }
    if (st === 'queued') {
      return { ok: true, status: 'pending', progress: Math.max(10, progress) };
    }
    if (st === 'running') {
      return { ok: true, status: 'processing', progress: Math.max(25, Math.min(95, progress)) };
    }
    return {
      ok: true,
      status: 'failed',
      progress: 0,
      error: `Tripo3D báo lỗi trạng thái: ${st}`,
    };
  }

  if (provider === 'meshy') {
    const res = await fetch(
      `https://api.meshy.ai/openapi/v1/image-to-3d/${encodeURIComponent(taskId)}`,
      {
        headers: { Authorization: `Bearer ${key}` },
      }
    );
    const json = (await res.json().catch(() => null)) as {
      status?: string;
      progress?: number;
      model_urls?: { glb?: string };
      task_error?: { message?: string };
      message?: string;
    } | null;
    if (!res.ok) {
      throw new ProxyHttpError(
        json?.message || `Meshy kiểm tra trạng thái lỗi HTTP ${res.status}`,
        res.status >= 400 && res.status < 600 ? res.status : 502
      );
    }

    const st = String(json?.status ?? '').toUpperCase();
    const progress = Number(json?.progress ?? 0);
    if (st === 'SUCCEEDED') {
      const modelUrl = json?.model_urls?.glb || '';
      if (!modelUrl) throw new ProxyHttpError('Meshy hoàn tất nhưng không có file .GLB.', 502);
      return { ok: true, status: 'succeeded', progress: 100, modelUrl };
    }
    if (st === 'PENDING') {
      return { ok: true, status: 'pending', progress: Math.max(10, progress) };
    }
    if (st === 'IN_PROGRESS') {
      return { ok: true, status: 'processing', progress: Math.max(20, Math.min(95, progress)) };
    }
    return {
      ok: true,
      status: 'failed',
      progress: 0,
      error: json?.task_error?.message || `Meshy kết thúc với trạng thái ${st}`,
    };
  }

  throw new ProxyHttpError(`Provider không hỗ trợ: ${String(provider)}`, 400);
}

const MAX_GLB_REDIRECTS = 5;

async function fetchGlbWithSafeRedirects(initialUrl: string): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_GLB_REDIRECTS; hop++) {
    if (!isAllowedGlbHost(currentUrl)) {
      throw new ProxyHttpError(
        'URL tải file .GLB không nằm trong danh sách tên miền cho phép.',
        403
      );
    }
    const res = await fetch(currentUrl, { redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new ProxyHttpError('Máy chủ AI trả về chuyển hướng không hợp lệ.', 502);
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new ProxyHttpError('URL chuyển hướng .GLB không hợp lệ.', 403);
      }
      if (!isAllowedGlbHost(nextUrl)) {
        throw new ProxyHttpError(
          'Chặn chuyển hướng .GLB tới tên miền không nằm trong danh sách cho phép.',
          403
        );
      }
      currentUrl = nextUrl;
      continue;
    }
    return res;
  }
  throw new ProxyHttpError('Quá số lần chuyển hướng tối đa khi tải file .GLB.', 502);
}

export async function handleAi3dProxyRequest(req: Ai3dProxyRequest): Promise<Ai3dProxyResponse> {
  try {
    if (!req || typeof req !== 'object' || !('action' in req)) {
      return { status: 400, kind: 'json', body: { ok: false, error: 'Thiếu trường action.' } };
    }

    if (req.action === 'gemini_analyze') {
      if (!req.apiKey?.trim()) {
        return { status: 400, kind: 'json', body: { ok: false, error: 'Vui lòng nhập Gemini API Key.' } };
      }
      const result = await callGeminiDatasheetApi(req.apiKey, req.imageDataUrl);
      return { status: 200, kind: 'json', body: { ok: true, result } };
    }

    if (req.action === 'gemini_floorplan') {
      if (!req.apiKey?.trim()) {
        return { status: 400, kind: 'json', body: { ok: false, error: 'Vui lòng nhập Gemini API Key.' } };
      }
      const result = await callGeminiFloorplanApi(req.apiKey, req.imageDataUrl);
      return { status: 200, kind: 'json', body: { ok: true, result } };
    }

    if (req.action === 'gemini_siteplan') {
      if (!req.apiKey?.trim()) {
        return { status: 400, kind: 'json', body: { ok: false, error: 'Vui lòng nhập Gemini API Key.' } };
      }
      const result = await callGeminiSitePlanApi(req.apiKey, req.imageDataUrl);
      return { status: 200, kind: 'json', body: { ok: true, result } };
    }

    if (req.action === 'gemini_refine') {
      if (!req.apiKey?.trim()) {
        return { status: 400, kind: 'json', body: { ok: false, error: 'Vui lòng nhập Gemini API Key.' } };
      }
      const result = await callGeminiRefineCadApi(
        req.apiKey,
        req.originalImageDataUrl,
        req.previewSnapshotDataUrl,
        req.currentAnalysis,
        req.userHint
      );
      return { status: 200, kind: 'json', body: { ok: true, result } };
    }

    if (req.action === 'start_3d') {
      const body = await handleStart3D(req.provider, req.apiKey, req.imageDataUrl);
      return { status: 200, kind: 'json', body };
    }

    if (req.action === 'poll_3d') {
      const body = await handlePoll3D(
        req.provider,
        req.apiKey,
        req.taskId,
        req.statusUrl,
        req.responseUrl
      );
      return { status: 200, kind: 'json', body };
    }

    if (req.action === 'fetch_glb') {
      if (!req.modelUrl || !isAllowedGlbHost(req.modelUrl)) {
        return {
          status: 403,
          kind: 'json',
          body: { ok: false, error: 'URL tải file .GLB không nằm trong danh sách tên miền cho phép.' },
        };
      }
      const res = await fetchGlbWithSafeRedirects(req.modelUrl);
      if (!res.ok) {
        return {
          status: 502,
          kind: 'json',
          body: { ok: false, error: `Không thể tải file .GLB từ máy chủ AI (HTTP ${res.status}).` },
        };
      }
      const contentLen = Number(res.headers.get('content-length') ?? '0');
      if (contentLen > MAX_GLB_BYTES) {
        return {
          status: 413,
          kind: 'json',
          body: { ok: false, error: 'File .GLB trả về vượt quá giới hạn 45MB.' },
        };
      }
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength > MAX_GLB_BYTES) {
        return {
          status: 413,
          kind: 'json',
          body: { ok: false, error: 'File .GLB trả về vượt quá giới hạn 45MB.' },
        };
      }
      return {
        status: 200,
        kind: 'binary',
        buffer,
        contentType: 'model/gltf-binary',
      };
    }

    return { status: 400, kind: 'json', body: { ok: false, error: 'Action không hợp lệ.' } };
  } catch (err) {
    const status = err instanceof ProxyHttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Lỗi máy chủ xử lý AI 3D.';
    return { status, kind: 'json', body: { ok: false, error: message } };
  }
}
