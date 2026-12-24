import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  createEmptyProject,
  createSampleApartmentProject,
  type CustomModelAsset,
  type WallElement,
} from '../schema/kuboSchema';
import {
  computeSnappedPoint,
  detectClosedRooms,
  polygonArea,
  polygonCentroid,
} from '../geometry/geometryEngine';
import { calculateFloorBOQ, exportBOQToCSV } from '../boq/boqEngine';
import { exportFloorToDXF } from '../export/dxfExporter';
import { hydrateProjectForExport } from '../export/projectExporter';
import { extractFloorplanFromDxf, parseDxfText } from '../models/dxfImporter';
import {
  detectDrawingViewRegionsFromRGBA,
  extractSilhouetteMaskFromRGBA,
  tightenCropRectToInkFromRGBA,
} from '../models/imageTo3DBuilder';
import { normalizeRoomScan, parseUploadedScanJson } from '../scan/roomScanNormalizer';
import { handleAi3dProxyRequest } from '../ai/ai3dProxyHandler';
import { analyzeDatasheetWithGemini, isValidGlbBinary, loadAiKeys } from '../ai/ai3dClient';
import {
  buildCustomModel3DGroup,
  disposeObject3DDeep,
  evictCachedCustomModel,
  registerParsedCustomModel,
} from '../models/customModelLoader';
import { loadModelBinary, saveModelBinary } from '../models/customModelStorage';
import { getCachedMediaDataUrl, saveMediaDataUrl } from '../models/mediaStorage';
import { flushWorkspaceSessionNow, useKuboStore } from '../../store/useKuboStore';

function makeWall(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  phase: WallElement['phase'] = 'existing',
  materialId = 'mat-paint-white'
): WallElement {
  return {
    id,
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness: 0.15,
    height: 2.8,
    phase,
    materialId,
    captureSource: 'manual',
  };
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Regression Tests for Critical & High Fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detectClosedRooms handles stub/dead-end interior partition walls, X-crossings, and near-corner T-junctions', () => {
    // 1. 6m x 4m room with a dead-end interior stub wall attached to the north wall
    const wallsWithStub: WallElement[] = [
      makeWall('w1', 0, 0, 6, 0),
      makeWall('w2', 6, 0, 6, 4),
      makeWall('w3', 6, 4, 0, 4),
      makeWall('w4', 0, 4, 0, 0),
      makeWall('w-stub', 3, 0, 3, 2), // open-ended shower/kitchen divider
    ];
    const stubRooms = detectClosedRooms(wallsWithStub, []);
    expect(stubRooms.length).toBe(1);
    expect(polygonArea(stubRooms[0].polygon)).toBeCloseTo(24.0, 2);

    // 2. 10m x 8m perimeter split by two X-crossing interior walls into 4 rooms of 20 m2 each
    const xCrossingWalls: WallElement[] = [
      makeWall('o1', 0, 0, 10, 0),
      makeWall('o2', 10, 0, 10, 8),
      makeWall('o3', 10, 8, 0, 8),
      makeWall('o4', 0, 8, 0, 0),
      makeWall('x1', 5, 0, 5, 8),
      makeWall('x2', 0, 4, 10, 4),
    ];
    const crossRooms = detectClosedRooms(xCrossingWalls, []);
    expect(crossRooms.length).toBe(4);
    const crossAreas = crossRooms.map((r) => Number(polygonArea(r.polygon).toFixed(2)));
    expect(crossAreas).toEqual([20, 20, 20, 20]);

    // 3. Long 20m wall with a T-junction 12cm (t = 0.006 < 0.01, still > 3cm EPS) from corner
    const longWalls: WallElement[] = [
      makeWall('l1', 0, 0, 20, 0),
      makeWall('l2', 20, 0, 20, 5),
      makeWall('l3', 20, 5, 0, 5),
      makeWall('l4', 0, 5, 0, 0),
      makeWall('l-part', 0.12, 0, 0.12, 5),
    ];
    const longRooms = detectClosedRooms(longWalls, []);
    expect(longRooms.length).toBe(2);
    const totalArea = longRooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0);
    expect(totalArea).toBeCloseTo(100.0, 1);
  });

  it('fixes BOQ demolition opening deductions, demolished furniture billing, non-paint material pricing, and CSV formula injection', () => {
    const project = createSampleApartmentProject();
    project.name = '=HYPERLINK("https://evil.example","Click")\nRow2 "Quote"';
    const floor = project.floors[0];

    // Add a demolished wall (4m x 2.8m = 11.2 m2) with a 0.9m x 2.15m door (1.935 m2)
    const demoWall = makeWall('w-demo-door', 0, 10, 4, 10, 'demolish');
    // Add a new wall assigned a non-paint material ('mat-masonry-brick' priced per m3)
    const badMatWall = makeWall('w-bad-mat', 0, 12, 3, 12, 'new', 'mat-masonry-brick');
    // Add a tiny wall whose opening exceeds its gross area to test netPaintArea clamping
    const overOpenWall = makeWall('w-over-open', 0, 14, 1, 14, 'new');

    floor.walls = [demoWall, badMatWall, overOpenWall];
    floor.rooms = [];
    floor.openings = [
      {
        id: 'op-demo',
        wallId: 'w-demo-door',
        type: 'door',
        offsetFromStart: 2,
        width: 0.9,
        height: 2.15,
        sillHeight: 0,
        label: 'D-Demo',
      },
      {
        id: 'op-over',
        wallId: 'w-over-open',
        type: 'window',
        offsetFromStart: 0.5,
        width: 2.0,
        height: 2.0,
        sillHeight: 0.5,
        label: 'W-Over',
      },
    ];
    floor.furniture = [
      {
        id: 'f-demo',
        presetId: 'sofa_3',
        name: 'Sofa cũ phá dỡ',
        category: 'living',
        position: { x: 0, y: 0 },
        width: 2.2,
        depth: 0.9,
        height: 0.85,
        rotation: 0,
        color: '#64748B',
        unitPrice: 14500000,
        phase: 'demolish',
      },
    ];

    // 1. Demolish scope: deducts opening on demolished wall & does NOT bill demolished sofa as purchase cost
    const demoBoq = calculateFloorBOQ(floor, project.materials, 'demolish');
    expect(demoBoq.demolishWallArea).toBeCloseTo(4 * 2.8 - 0.9 * 2.15, 2);
    expect(demoBoq.furnitureCount).toBe(0);
    expect(demoBoq.furnitureTotal).toBe(0);
    expect(demoBoq.lineItems.some((i) => i.category === 'furniture')).toBe(false);

    // 2. New scope: non-paint wall material falls back to paint unitPrice (65,000 not 1,850,000),
    //    and netPaintArea equals sum of billed wall_paint line items despite over-opened wall
    const newBoq = calculateFloorBOQ(floor, project.materials, 'new');
    const paintItems = newBoq.lineItems.filter((i) => i.category === 'wall_paint');
    const billedPaintQty = paintItems.reduce((s, i) => s + i.quantity, 0);
    expect(paintItems.length).toBe(1);
    expect(paintItems[0].unitPrice).toBe(65000);
    expect(newBoq.netPaintArea).toBeCloseTo(billedPaintQty, 2);
    expect(newBoq.netPaintArea).toBeCloseTo(3 * 2.8 * 2, 2);

    // 3. CSV export neutralizes leading '=' formula trigger, strips newlines, and escapes quotes
    const csv = exportBOQToCSV(project, newBoq);
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.example"",""Click"") Row2 ""Quote"""`);
    expect(csv).not.toContain('"=HYPERLINK');
  });

  it('parses ASCII DXF files starting with UTF-8 BOM and leading blank lines', () => {
    const dxfWithBom = [
      '\uFEFF',
      '',
      '0',
      'SECTION',
      '2',
      'ENTITIES',
      '0',
      'LINE',
      '8',
      'WALL',
      '10',
      '0',
      '20',
      '0',
      '11',
      '5',
      '21',
      '0',
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ].join('\n');

    const doc = parseDxfText(dxfWithBom);
    expect(doc.segments.length).toBe(1);
    expect(doc.segments[0].end.x).toBe(5);
  });

  it('detects white foreground objects on transparent PNG alpha masks and clamps tightenCropRectToInkFromRGBA safely', () => {
    const w = 64;
    const h = 64;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Transparent background (alpha=0) with a pure white opaque square in center (alpha=255)
    for (let y = 16; y < 48; y++) {
      for (let x = 16; x < 48; x++) {
        const o = (y * w + x) * 4;
        rgba[o] = 255;
        rgba[o + 1] = 255;
        rgba[o + 2] = 255;
        rgba[o + 3] = 255;
      }
    }

    const mask = extractSilhouetteMaskFromRGBA(rgba, w, h, 90);
    expect(mask.bounds.minX).toBe(16);
    expect(mask.bounds.maxX).toBe(47);

    const detected = detectDrawingViewRegionsFromRGBA(rgba, w, h);
    expect(detected.views.length).toBeGreaterThanOrEqual(1);

    // Edge crop near right/bottom border must not throw RangeError
    const tight = tightenCropRectToInkFromRGBA(rgba, w, h, { x: 0.999, y: 0.999, w: 0.01, h: 0.01 });
    expect(Number.isFinite(tight.x)).toBe(true);
    expect(Number.isFinite(tight.w)).toBe(true);
  });

  it('validates malformed scan JSON, avoids NaN ceiling heights, and normalizes Apple RoomPlan axes', () => {
    // Malformed walls object must fail cleanly instead of crashing normalizeRoomScan
    const invalid = parseUploadedScanJson(JSON.stringify({ walls: [null, {}], defaultCeilingHeight: 'oops' }));
    expect(invalid.ok).toBe(false);

    // Valid walls with bad defaultCeilingHeight fall back to 2.8m (never NaN)
    const fallbackH = parseUploadedScanJson(
      JSON.stringify({
        defaultCeilingHeight: 'not-a-number',
        walls: [
          { start: { x: 0, y: 0 }, end: { x: 4, y: 0 } },
          { start: { x: 4, y: 0 }, end: { x: 4, y: 3 } },
          { start: { x: 4, y: 3 }, end: { x: 0, y: 3 } },
          { start: { x: 0, y: 3 }, end: { x: 0, y: 0 } },
        ],
      })
    );
    expect(fallbackH.ok).toBe(true);
    if (fallbackH.ok) {
      expect(fallbackH.payload.defaultCeilingHeight).toBe(2.8);
      const norm = normalizeRoomScan(fallbackH.payload);
      expect(norm.walls.every((w) => Number.isFinite(w.height) && w.height === 2.8)).toBe(true);
    }

    // Scaled Apple RoomPlan transform axis (t[0]=2) must be unit-normalized so wall length remains dim[0]=4m
    const appleScaled = parseUploadedScanJson(
      JSON.stringify({
        walls: [
          { identifier: 'w1', transform: [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.4, 0, 1], dimensions: [4, 2.8, 0.15] },
        ],
      })
    );
    expect(appleScaled.ok).toBe(true);
    if (appleScaled.ok) {
      const w = appleScaled.payload.walls[0];
      expect(Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y)).toBeCloseTo(4.0, 3);
    }
  });

  it('blocks SSRF redirects in fetch_glb, returns 403 on disallowed poll URLs, and handles malformed Gemini JSON gracefully', async () => {
    // 1. Redirect from allowed cloud host to internal AWS metadata IP must be blocked (HTTP 403)
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const blockedRes = await handleAi3dProxyRequest({
      action: 'fetch_glb',
      modelUrl: 'https://fal.media/files/model.glb',
    });
    expect(blockedRes.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. Redirect to another allowlisted HTTPS host succeeds
    const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    const okFetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://storage.googleapis.com/kubo-bucket/model.glb' },
        })
      )
      .mockResolvedValueOnce(new Response(glbBytes, { status: 200 }));
    vi.stubGlobal('fetch', okFetchMock);

    const allowedRes = await handleAi3dProxyRequest({
      action: 'fetch_glb',
      modelUrl: 'https://fal.media/files/model.glb',
    });
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.kind).toBe('binary');

    // 3. Disallowed Fal.ai poll URL returns HTTP 403 (not HTTP 500)
    const badPollRes = await handleAi3dProxyRequest({
      action: 'poll_3d',
      provider: 'fal_hunyuan',
      apiKey: 'k',
      taskId: 't1',
      statusUrl: 'https://evil.example/status',
      responseUrl: 'https://evil.example/result',
    });
    expect(badPollRes.status).toBe(403);

    // 4. Malformed JSON with braces from Gemini returns 502 instead of throwing uncaught SyntaxError (500)
    const geminiMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/models?pageSize=')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{ invalid json }' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    vi.stubGlobal('fetch', geminiMock);

    const gemRes = await handleAi3dProxyRequest({
      action: 'gemini_analyze',
      apiKey: 'test-key',
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(gemRes.status).toBe(502);
  });

  it('preserves fal_trellis/hf_hunyuan2 keys in loadAiKeys and falls back to direct Gemini on Firefox/Safari network errors', async () => {
    localStorage.setItem(
      'kubo_ai_3d_keys_v1',
      JSON.stringify({
        geminiKey: 'g-key',
        provider: 'fal_trellis',
        providerKeys: {
          hf_hunyuan_shape: '',
          hf_hunyuan2_shape: 'hf_token_123',
          hf_hunyuan_textured: '',
          fal_hunyuan: '',
          fal_trellis: 'fal_key_456',
          tripo: '',
          meshy: '',
        },
      })
    );
    const loaded = loadAiKeys();
    expect(loaded.providerKeys.fal_trellis).toBe('fal_key_456');
    expect(loaded.providerKeys.fal_hunyuan).toBe('fal_key_456');
    expect(loaded.providerKeys.hf_hunyuan2_shape).toBe('hf_token_123');
    expect(loaded.providerKeys.hf_hunyuan_shape).toBe('hf_token_123');

    // Firefox throws TypeError("NetworkError when attempting to fetch resource.") on unreachable /api/ai-3d
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/ai-3d') {
        return Promise.reject(new TypeError('NetworkError when attempting to fetch resource.'));
      }
      if (url.includes('/models?pageSize=')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        name: 'Test Device',
                        category: 'office',
                        widthMm: 120,
                        depthMm: 200,
                        heightMm: 100,
                        defaultPriceVnd: 1000000,
                        defaultColor: '#E2E8F0',
                        summary: 'OK',
                        cadParts: [],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const analysis = await analyzeDatasheetWithGemini('data:image/png;base64,iVBORw0KGgo=', 'g-key');
    expect(analysis.name).toBe('Test Device');
  });

  it('protects shared custom model prototype BufferGeometry during instance disposal and disposes on cache eviction', () => {
    const proto = new THREE.Group();
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const geoDisposeSpy = vi.spyOn(sharedGeo, 'dispose');
    proto.add(new THREE.Mesh(sharedGeo, sharedMat));

    const modelId = 'test-shared-proto-model';
    registerParsedCustomModel(modelId, {
      prototype: proto,
      naturalSize: { width: 1, depth: 1, height: 1 },
      detectedUnit: 'm',
      hasEmbeddedMaterial: false,
    });

    const instanceGroup = buildCustomModel3DGroup(
      {
        id: 'furn-inst-1',
        presetId: 'custom_model',
        customModelId: modelId,
        name: 'Custom Box',
        category: 'living',
        position: { x: 0, y: 0 },
        width: 1,
        depth: 1,
        height: 1,
        rotation: 0,
        color: '#94A3B8',
        unitPrice: 100000,
        phase: 'new',
      },
      undefined
    );

    // Disposing a placed instance/ghost must NOT dispose the cached prototype's shared geometry
    disposeObject3DDeep(instanceGroup);
    expect(geoDisposeSpy).not.toHaveBeenCalled();

    // Evicting the cached prototype MUST dispose its GPU geometry
    evictCachedCustomModel(modelId);
    expect(geoDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves IndexedDB media/binaries across Undo, offloads pin photos on save, reports QuotaExceededError, and coalesces rapid typing into 1 Undo step', async () => {
    const store = useKuboStore.getState();
    store.createBlankProject({ name: 'Undo & Persistence Test' });

    // 1. Custom model & Underlay survive delete + Undo
    const modelId = 'model-undo-keep';
    const rawBuf = new Uint8Array([1, 2, 3, 4]).buffer;
    await saveModelBinary(modelId, rawBuf);
    const asset: CustomModelAsset = {
      id: modelId,
      name: 'Undoable Chair',
      fileName: 'chair.glb',
      format: 'glb',
      category: 'living',
      width: 0.6,
      depth: 0.6,
      height: 0.8,
      defaultColor: '#94A3B8',
      defaultPrice: 1000000,
      fileSizeBytes: 4,
      sourceUnit: 'm',
      createdAt: new Date().toISOString(),
    };
    useKuboStore.getState().addCustomModelToLibrary(asset);
    useKuboStore.getState().removeCustomModelFromLibrary(modelId);
    expect(useKuboStore.getState().project.customModels?.length).toBe(0);
    // Binary must still exist while model is in Undo stack
    expect(await loadModelBinary(modelId)).not.toBeNull();
    useKuboStore.getState().undo();
    expect(useKuboStore.getState().project.customModels?.some((m) => m.id === modelId)).toBe(true);

    const ulId = 'underlay-undo-keep';
    await saveMediaDataUrl(ulId, 'data:image/png;base64,AAAA');
    useKuboStore.getState().setFloorUnderlay({
      id: ulId,
      name: 'plan.png',
      dataUrl: 'data:image/png;base64,AAAA',
      aspectRatio: 1,
      widthMeters: 10,
      heightMeters: 10,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      opacity: 0.5,
      visible: true,
      locked: false,
      showIn3D: false,
    });
    useKuboStore.getState().removeFloorUnderlay();
    expect(getCachedMediaDataUrl(ulId)).toBe('data:image/png;base64,AAAA');
    useKuboStore.getState().undo();
    expect(useKuboStore.getState().project.floors[0].underlay?.id).toBe(ulId);

    // 2. Rapid typing coalesces into 1 Undo snapshot instead of burning the 30-step stack
    const pin = useKuboStore.getState().addPin({ x: 1, y: 1, z: 1.5 });
    const pastBeforeTyping = useKuboStore.getState().past.length;
    for (let i = 1; i <= 15; i++) {
      useKuboStore.getState().updatePin(pin.id, { title: `Note ${'a'.repeat(i)}` });
    }
    expect(useKuboStore.getState().past.length).toBe(pastBeforeTyping + 1);

    // 3. Pin photos are stripped from localStorage and stored in mediaStorage
    const photo = useKuboStore.getState().addPinPhoto(pin.id, {
      caption: 'Site photo',
      dataUrl: 'data:image/jpeg;base64,BBBBBBBB',
    });
    expect(photo).not.toBeNull();
    useKuboStore.getState().saveCurrentProject();
    const rawSaved = localStorage.getItem('kubo_saved_projects_v1') ?? '';
    expect(rawSaved).not.toContain('BBBBBBBB');
    expect(getCachedMediaDataUrl(photo!.id)).toBe('data:image/jpeg;base64,BBBBBBBB');
    expect(useKuboStore.getState().isDirty).toBe(false);

    // 4. QuotaExceededError on saveCurrentProject keeps isDirty=true and surfaces warning toast
    const quotaStorage = createMemoryStorage();
    vi.spyOn(quotaStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    vi.stubGlobal('localStorage', quotaStorage);

    useKuboStore.getState().updateProjectMeta({ name: 'Unsaved Quota Test' });
    expect(useKuboStore.getState().isDirty).toBe(true);
    useKuboStore.getState().saveCurrentProject();
    expect(useKuboStore.getState().isDirty).toBe(true);
    expect(useKuboStore.getState().toastMessage).toContain('đầy');

    // Cleanup blank project state
    useKuboStore.setState({ project: createEmptyProject(), past: [], future: [], isDirty: false });
  });

  it('writes $INSUNITS in DXF export so large meter floorplans round-trip accurately with auto unit detection', () => {
    const project = createEmptyProject();
    project.displayUnit = 'm';
    const fl = project.floors[0];
    // 36m x 20m warehouse (>25m span that previously misdetected as cm without $INSUNITS)
    fl.walls = [
      makeWall('w1', 0, 0, 36, 0),
      makeWall('w2', 36, 0, 36, 20),
      makeWall('w3', 36, 20, 0, 20),
      makeWall('w4', 0, 20, 0, 0),
    ];
    fl.rooms = detectClosedRooms(fl.walls, []);

    const dxfM = exportFloorToDXF(project, fl, 'all');
    expect(dxfM).toContain('$INSUNITS\n70\n6');
    expect(dxfM).toContain('KUBO_ROOMS');

    const parsed = parseDxfText(dxfM);
    expect(parsed.insUnits).toBe('m');
    const extracted = extractFloorplanFromDxf(parsed, { unitOverride: 'auto' });
    expect(extracted.detectedUnit).toBe('m');
    expect(extracted.rooms.length).toBe(1);
    expect(polygonArea(extracted.rooms[0].polygon)).toBeCloseTo(720, 0);

    // Demolish-only DXF export omits KUBO_ROOMS
    const dxfDemo = exportFloorToDXF(project, fl, 'demolish');
    expect(dxfDemo).not.toContain('KUBO_ROOMS');

    // mm unit exports $INSUNITS = 4
    project.displayUnit = 'mm';
    const dxfMm = exportFloorToDXF(project, fl, 'all');
    expect(dxfMm).toContain('$INSUNITS\n70\n4');
  });

  it('computes true area-weighted polygonCentroid invariant to collinear T-junction vertices', () => {
    // 10m x 4m rectangle with 5 extra collinear vertices clustered along the left edge (x=0)
    const polyWithClusteredVerts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 0, y: 4 },
      { x: 0, y: 3.5 },
      { x: 0, y: 3.0 },
      { x: 0, y: 2.5 },
      { x: 0, y: 2.0 },
      { x: 0, y: 1.0 },
    ];
    const c = polygonCentroid(polyWithClusteredVerts);
    expect(c.x).toBeCloseTo(5.0, 3);
    expect(c.y).toBeCloseTo(2.0, 3);
  });

  it('hydrates custom models, underlays, and pin photos on portable JSON export and sanitizes untrusted URLs on import', async () => {
    const project = createEmptyProject();
    const modelId = 'export-model-1';
    const ulId = 'export-underlay-1';
    const photoId = 'export-photo-1';
    await saveModelBinary(modelId, new Uint8Array([0x67, 0x6c, 0x54, 0x46]).buffer);
    await saveMediaDataUrl(ulId, 'data:image/png;base64,UUUU');
    await saveMediaDataUrl(photoId, 'data:image/jpeg;base64,PPPP');

    project.customModels = [
      {
        id: modelId,
        name: 'Export Box',
        fileName: 'box.glb',
        format: 'glb',
        category: 'living',
        width: 1,
        depth: 1,
        height: 1,
        defaultColor: '#94A3B8',
        defaultPrice: 100000,
        fileSizeBytes: 4,
        sourceUnit: 'm',
        createdAt: new Date().toISOString(),
      },
    ];
    project.floors[0].underlay = {
      id: ulId,
      name: 'plan.png',
      widthMeters: 10,
      heightMeters: 10,
      aspectRatio: 1,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      opacity: 0.5,
      visible: true,
      locked: false,
      showIn3D: false,
    };
    project.floors[0].pins = [
      {
        id: 'pin-exp-1',
        position: { x: 1, y: 1, z: 1.5 },
        category: 'photo',
        severity: 'info',
        title: 'Pin 1',
        description: '',
        createdAt: new Date().toISOString(),
        photos: [
          {
            id: photoId,
            caption: 'Site',
            dataUrl: '',
            capturedAt: new Date().toISOString(),
          },
        ],
      },
    ];

    const portable = await hydrateProjectForExport(project);
    expect(portable.customModels?.[0].dataUrl).toContain('data:application/octet-stream;base64,');
    expect(portable.floors[0].underlay?.dataUrl).toBe('data:image/png;base64,UUUU');
    expect(portable.floors[0].pins[0].photos?.[0].dataUrl).toBe('data:image/jpeg;base64,PPPP');

    // Importing JSON with external https:// tracking URLs & missing materials must sanitize safely
    const maliciousJson = JSON.stringify({
      schemaVersion: '1.0.0',
      id: 'mal-1',
      name: 'Untrusted Import',
      displayUnit: 'm',
      customModels: [
        {
          id: 'cm-1',
          name: 'M',
          fileName: 'm.glb',
          format: 'glb',
          category: 'living',
          width: 1,
          depth: 1,
          height: 1,
          defaultColor: '#fff',
          defaultPrice: 0,
          fileSizeBytes: 10,
          sourceUnit: 'm',
          thumbnailDataUrl: 'https://tracker.evil/pixel.png',
          createdAt: new Date().toISOString(),
        },
      ],
      floors: [
        {
          id: 'f1',
          name: 'Tầng 1',
          elevation: 0,
          defaultCeilingHeight: 2.8,
          underlay: {
            id: 'ul-mal',
            name: 'track.png',
            dataUrl: 'https://tracker.evil/underlay.png',
            widthMeters: 10,
            heightMeters: 10,
            aspectRatio: 1,
            offsetX: 0,
            offsetY: 0,
            rotation: 0,
            opacity: 0.5,
            visible: true,
            locked: false,
            showIn3D: false,
          },
          pins: [
            {
              id: 'p1',
              position: { x: 0, y: 0, z: 1.5 },
              category: 'photo',
              severity: 'info',
              title: 'P',
              description: '',
              createdAt: new Date().toISOString(),
              photos: [
                {
                  id: 'ph-mal',
                  caption: 'bad',
                  dataUrl: 'https://tracker.evil/photo.jpg',
                  capturedAt: new Date().toISOString(),
                },
                {
                  id: 'ph-ok',
                  caption: 'ok',
                  dataUrl: 'data:image/png;base64,AAAA',
                  capturedAt: new Date().toISOString(),
                },
              ],
            },
          ],
        },
      ],
    });

    const importRes = useKuboStore.getState().importProjectJson(maliciousJson);
    expect(importRes.ok).toBe(true);
    const imported = useKuboStore.getState().project;
    expect(imported.materials.length).toBeGreaterThan(0);
    expect(imported.customModels?.[0].thumbnailDataUrl).toBeUndefined();
    expect(imported.floors[0].underlay?.dataUrl).toBeUndefined();
    expect(imported.floors[0].pins[0].photos?.[0].dataUrl).toBe('');
    expect(imported.floors[0].pins[0].photos?.[1].dataUrl).toBe('data:image/png;base64,AAAA');
    expect(Array.isArray(imported.floors[0].walls)).toBe(true);

    useKuboStore.setState({ project: createEmptyProject(), past: [], future: [], isDirty: false });
  });

  it('validates binary glTF magic header and preserves wall endpoint snap when gridSnap is off', () => {
    // Valid binary glTF 2.0 header ("glTF" + version 2 + length 12)
    const validGlb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]).buffer;
    expect(isValidGlbBinary(validGlb)).toBe(true);

    // HTML SPA fallback / error response must fail validation even if > 64 bytes
    const htmlPayload = new TextEncoder().encode('<!doctype html><html><body>502 Bad Gateway</body></html>'.repeat(3)).buffer;
    expect(isValidGlbBinary(htmlPayload)).toBe(false);

    // Wall endpoint snap still works when gridSnap is disabled
    const walls = [makeWall('w1', 0, 0, 5, 0)];
    const snapped = computeSnappedPoint({ x: 4.92, y: 0.08 }, walls, {
      orthoSnap: false,
      gridSnap: false,
    });
    expect(snapped.kind).toBe('endpoint');
    expect(snapped.point).toEqual({ x: 5, y: 0 });
  });

  it('persists active workspace project & screen view state for F5 reload without bloated inline photos', () => {
    vi.stubGlobal('localStorage', createMemoryStorage());

    useKuboStore.getState().loadBchhServerRoomProject('pa2');
    useKuboStore.getState().setViewMode('3d');
    useKuboStore.getState().setRightTab('inspector');
    useKuboStore.getState().setElectricalModalOpen(true);

    const saved = flushWorkspaceSessionNow();
    expect(saved).toBe(true);

    const raw = localStorage.getItem('kubo_workspace_session_v1');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!);
    expect(parsed.version).toBe(1);
    expect(parsed.project.name).toContain('BCHH');
    expect(parsed.viewMode).toBe('3d');
    expect(parsed.rightTab).toBe('inspector');
    expect(parsed.electricalModalOpen).toBe(true);
    expect(parsed.project.floors[0].walls.length).toBeGreaterThan(0);
    expect(parsed.project.floors[0].raisedFloors?.length ?? 0).toBeGreaterThan(0);

    // Clean up for subsequent tests
    localStorage.removeItem('kubo_workspace_session_v1');
    useKuboStore.setState({
      project: createEmptyProject(),
      viewMode: 'split',
      rightTab: 'boq',
      electricalModalOpen: false,
      past: [],
      future: [],
      isDirty: false,
    });
  });
});
