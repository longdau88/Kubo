import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  createSampleApartmentProject,
  createSampleCompoundProject,
} from '../schema/kuboSchema';
import { analyzeSiteCctvCoverage, computeIecPpmZones } from '../analysis/cctvFovEngine';
import { detectFloorClashes } from '../analysis/clashDetectionEngine';
import {
  analyzeTopologyAndBudgets,
  generateElectricalSldSvg,
  generateNetworkTopologySvg,
} from '../analysis/topologyBudgetEngine';
import { compareProjectsVisualDiff, exportBoqDeltaToCsv } from '../analysis/visualDiffEngine';
import { computeOrthogonalCableTrayRoute } from '../analysis/autoRouteEngine';
import { processCopilotPrompt, runPreHandoverAudit } from '../analysis/copilotEngine';
import { exportProjectToIFC } from '../export/ifcExporter';
import { exportSiteMasterplanToDXF } from '../export/siteDxfExporter';
import {
  buildBrandedPdfDossierHtml,
  generateElevationSectionSvg,
  generateFloorPlan2DSvg,
} from '../export/brandedPdfDossier';
import {
  buildBatchLabelPrintHtml,
  buildQrMatrix,
  collectQrLabelsForProject,
  parseKuboQrPayload,
  renderQrSvg,
} from '../field/qrLabelEngine';
import { parseVietnameseFieldVoiceNote } from '../field/voiceNoteEngine';
import { createBchhElectricalSystem } from '../mep/powerPanelEngine';

describe('Kubo Advanced Engineering & Operations Suite', () => {
  it('analyzes CCTV FOV raycasting, blind spots, and IEC 62676-4 PPM zones', () => {
    const proj = createSampleCompoundProject();
    const site = proj.site!;
    // Add an outdoor bullet camera directly facing a warehouse zone to guarantee occlusion
    site.devices.push({
      id: 'cam-test-occ',
      type: 'bullet_camera',
      code: 'CAM-OCC',
      name: 'Camera Test Occlusion',
      position: { x: -38, y: 42 },
      elevationOffset: 3.5,
      rotation: 0, // pointing +X right into zone-k15
      fovDeg: 80,
      fovRange: 30,
      unitPrice: 14500000,
      phase: 'new',
    });

    const report = analyzeSiteCctvCoverage(site, 36);
    expect(report.totalCameraCount).toBeGreaterThan(0);
    const cam = report.cameras.find((c) => c.deviceId === 'cam-test-occ')!;
    expect(cam).toBeDefined();
    expect(cam.idealAreaM2).toBeGreaterThan(cam.visibleAreaM2);
    expect(cam.blindSpotPercent).toBeGreaterThan(0);
    expect(cam.blindSpotWedges.length).toBeGreaterThan(0);

    const ppm = computeIecPpmZones(70, 30, 2688);
    expect(ppm.identificationMaxM).toBeLessThan(ppm.recognitionMaxM);
    expect(ppm.recognitionMaxM).toBeLessThan(ppm.observationMaxM);
    expect(ppm.observationMaxM).toBeLessThanOrEqual(ppm.detectionMaxM);
  });

  it('detects 3D clashes between cable trays and beams/doors/ceilings with auto-fix elevation', () => {
    const proj = createEmptyProject();
    const floor = proj.floors[0];
    floor.defaultCeilingHeight = 3.0;
    floor.structures = [
      {
        id: 'beam-1',
        type: 'beam',
        shape: 'rect',
        name: 'Dầm chính D1',
        position: { x: 2.5, y: 1.0 },
        width: 0.4,
        depth: 2.0,
        height: 0.5,
        elevationOffset: 2.3, // bottom at 2.3m, top at 2.8m
        rotation: 0,
        phase: 'existing',
      },
    ];
    floor.cableTrays = [
      {
        id: 'tray-1',
        type: 'elv_mesh',
        name: 'Máng lưới ELV chính',
        points: [
          { x: 0, y: 1.0 },
          { x: 5, y: 1.0 },
        ],
        width: 0.2,
        height: 0.1,
        elevation: 2.45, // collides with beam-1 (2.3..2.8)
        color: '#0EA5E9',
        unitPricePerMeter: 350000,
        phase: 'new',
      },
    ];

    const report = detectFloorClashes(floor, 0);
    expect(report.criticalCount).toBe(1);
    expect(report.clashes[0].category).toBe('tray_vs_structure');
    expect(report.clashes[0].recommendedElevationM).toBeLessThan(2.3);
  });

  it('computes PoE budgets, optical loss dB, UTP > 90m warnings, and generates SLD + Topology SVGs', () => {
    const proj = createSampleCompoundProject();
    proj.site!.routes.push({
      id: 'route-utp-long',
      type: 'cat6_utp',
      code: 'CAT6-LONG',
      name: 'Cáp mạng quá dài',
      points: [
        { x: 0, y: 0 },
        { x: 115, y: 0 },
      ],
      cableCount: 1,
      slackPercent: 10,
      unitPricePerMeter: 18000,
      phase: 'new',
    });

    const topo = analyzeTopologyAndBudgets(proj);
    expect(topo.totalPoeWatts).toBeGreaterThan(0);
    expect(topo.opticalLinks.length).toBeGreaterThan(0);
    expect(topo.utpExceededCount).toBeGreaterThanOrEqual(1);

    const sld = generateElectricalSldSvg(proj.name, createBchhElectricalSystem());
    expect(sld).toContain('<svg');
    expect(sld).toContain('UPS #1');
    const netSvg = generateNetworkTopologySvg(proj);
    expect(netSvg).toContain('<svg');
    expect(netSvg).toContain('CORE LAYER');
  });

  it('computes visual diff & BOQ Delta (Variation Order) between two project versions', () => {
    const base = createSampleApartmentProject();
    const target = structuredClone(base);
    target.floors[0].walls.push({
      id: 'wall-added-1',
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
      thickness: 0.11,
      height: 2.8,
      phase: 'new',
      materialId: base.materials[0].id,
      captureSource: 'manual',
    });

    const diff = compareProjectsVisualDiff(base, target, 'Hiện trạng', 'Thiết kế mới');
    expect(diff.addedCount).toBe(1);
    expect(diff.deltaGrandTotalVnd).toBeGreaterThan(0);
    const csv = exportBoqDeltaToCsv(diff);
    expect(csv).toContain('VARIATION ORDER');
  });

  it('auto-routes an orthogonal 90-degree A* cable tray around a structural column', () => {
    const proj = createEmptyProject();
    const floor = proj.floors[0];
    floor.structures = [
      {
        id: 'col-block',
        type: 'column',
        shape: 'rect',
        name: 'Cột giữa',
        position: { x: 3.0, y: 0.0 },
        width: 0.8,
        depth: 0.8,
        height: 3.0,
        elevationOffset: 0,
        rotation: 0,
        phase: 'existing',
      },
    ];
    const route = computeOrthogonalCableTrayRoute(floor, { x: 0, y: 0 }, { x: 6, y: 0 }, 0.4);
    expect(route.avoidedObstacles).toBe(true);
    expect(route.points.length).toBeGreaterThanOrEqual(4); // must detour around column at (3,0)
    expect(route.totalLengthMeters).toBeGreaterThan(6.0);
  });

  it('runs AI Pre-Handover Audit and processes Vietnamese Copilot commands', () => {
    const proj = createSampleCompoundProject();
    // Create duplicate IP to verify audit catches it
    proj.site!.devices[0].deployment = { ipAddress: '192.168.10.50', installStatus: 'fault' };
    proj.site!.devices[1].deployment = { ipAddress: '192.168.10.50', installStatus: 'installed' };

    const audit = runPreHandoverAudit(proj);
    expect(audit.readinessScore).toBeLessThan(100);
    expect(audit.findings.some((f) => f.id === 'audit-dup-ip')).toBe(true);
    expect(audit.findings.some((f) => f.id === 'audit-fault-dev')).toBe(true);

    const createCmd = processCopilotPrompt(
      proj,
      'Tạo phòng máy chủ 8x5m có sàn nâng 300mm và 6 tủ rack'
    );
    expect(createCmd.suggestedAction?.type).toBe('create_server_room');
    if (createCmd.suggestedAction?.type === 'create_server_room') {
      expect(createCmd.suggestedAction.widthM).toBe(8);
      expect(createCmd.suggestedAction.depthM).toBe(5);
      expect(createCmd.suggestedAction.rackCount).toBe(6);
      expect(createCmd.suggestedAction.raisedFloorM).toBe(0.3);
    }

    const costReply = processCopilotPrompt(proj, 'Tổng chi phí dự toán là bao nhiêu?');
    expect(costReply.answer).toContain('đ');
  });

  it('exports valid OpenBIM IFC4, Site Masterplan DXF, and Branded PDF Dossier HTML', () => {
    const proj = createSampleCompoundProject();
    const ifc = exportProjectToIFC(proj);
    expect(ifc).toContain('ISO-10303-21;');
    expect(ifc).toContain("FILE_SCHEMA(('IFC4'));");
    expect(ifc).toContain('IFCWALLSTANDARDCASE');
    expect(ifc).toContain('END-ISO-10303-21;');

    const siteDxf = exportSiteMasterplanToDXF(proj, proj.site!, 'all');
    expect(siteDxf).toContain('KUBO_SITE_ZONES');
    expect(siteDxf).toContain('KUBO_SITE_CAMERAS');
    expect(siteDxf).toContain('KUBO_SITE_FIBER');
    expect(siteDxf).toContain('EOF');

    expect(generateFloorPlan2DSvg(proj.floors[0])).toContain('<svg');
    expect(generateElevationSectionSvg(proj)).toContain('MẶT CẮT ĐỨNG');
    const html = buildBrandedPdfDossierHtml(proj, 0, {
      companyName: 'KUBO TECH',
      companySubtitle: 'BIM-lite',
      documentCode: 'HS-2026-01',
      preparedBy: 'Kỹ sư A',
      approvedBy: 'Chủ đầu tư B',
      include2DPlan: true,
      includeElevation: true,
      include3DSnapshot: false,
      includeBoq: true,
      includeRackAndCocq: true,
      includeSld: true,
    });
    expect(html).toContain('KUBO TECH');
    expect(html).toContain('TỔNG CỘNG DỰ TOÁN');
  });

  it('generates QR code matrices, batch labels, and parses QR & Vietnamese field voice notes', () => {
    const proj = createSampleCompoundProject();
    const labels = collectQrLabelsForProject(proj);
    expect(labels.length).toBeGreaterThan(0);

    const matrix = buildQrMatrix(labels[0].qrPayload);
    expect(matrix.length).toBe(21);
    const svg = renderQrSvg(labels[0].qrPayload, 64);
    expect(svg).toContain('<svg');
    expect(svg).toContain('data-qr-payload');

    const parsed = parseKuboQrPayload(labels[0].qrPayload);
    expect(parsed.kind).toBe('asset');
    expect(parsed.code).toBe(labels[0].code);

    const printHtml = buildBatchLabelPrintHtml(proj.name, labels.slice(0, 3), 'thermal_50x30');
    expect(printHtml).toContain('50mm 30mm');

    const voice = parseVietnameseFieldVoiceNote(
      'Cột C5 lắp camera thân trụ ngoài trời cao 4.5 mét, bị tán cây che khuất cần cắt tỉa'
    );
    expect(voice.category).toBe('defect');
    expect(voice.severity).toBe('warning');
    expect(voice.detectedHeightMeters).toBe(4.5);
    expect(voice.detectedZoneOrPole).toBe('Cột C5');
    expect(voice.title).toContain('4.5');
  });
});
