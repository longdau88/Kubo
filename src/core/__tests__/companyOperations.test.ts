import { describe, expect, it } from 'vitest';
import { createSampleCompoundProject } from '../schema/kuboSchema';
import { createDefaultEnterpriseData } from '../enterprise/enterpriseEngine';
import {
  buildAnatInspectionHtml,
  buildCompanyDossierHtml,
  buildTechnicalBidHtml,
  buildWeeklyReportHtml,
  createDefaultAcceptanceDocs,
} from '../operations/dossierGeneratorEngine';
import {
  convertMapLocalticonToSiteDevices,
  detectCameraConflicts,
  exportMyToolCameraJson,
  exportSadpCsv,
  exportSiteDevicesToMapLocalticon,
  generateRtspUrls,
  parseMapLocalticonJson,
  parseMyToolCameraJson,
  parseSadpCsv,
  planBatchCameraIps,
  planBatchCameraOsd,
} from '../operations/cameraProvisioningEngine';
import {
  createDefaultCableTrenches,
  createDefaultFiberSplices,
  createDefaultTechnicalSpecs,
  getTia598Color,
  getTia598TubeAndCore,
  parseVehiclePassesFromSheetRows,
  summarizeAttendanceByPerson,
  summarizeCableTrenches,
  summarizeFiberSplices,
} from '../operations/fieldOperationsEngine';

describe('Company Operations — 40+ Dossiers, ANAT, TC_13 & Weekly Reports', () => {
  const project = createSampleCompoundProject();
  const enterprise = {
    ...createDefaultEnterpriseData(project),
    siteUnitCode: 'X265',
    contractCode: '25/CQK/2026',
    technicalSpecs: createDefaultTechnicalSpecs(),
  };

  it('generates full 40-item standard construction, handover, O&M & personnel dossier registry', () => {
    const docs = createDefaultAcceptanceDocs(enterprise);
    expect(docs.length).toBeGreaterThanOrEqual(40);
    const phases = new Set(docs.map((d) => d.phase));
    expect(phases.size).toBe(7);
    expect(docs.some((d) => d.code === '01')).toBe(true);
    expect(docs.some((d) => d.code === '34')).toBe(true);
    expect(docs.some((d) => d.code === '42')).toBe(true);
    expect(docs.some((d) => d.code === 'NS-03')).toBe(true);
  });

  it('renders Word/PDF HTML for Key Handover, Equipment Handover, Barie O&M, and Personal CCCD Commitment', () => {
    const docs = createDefaultAcceptanceDocs(enterprise);
    const keyDoc = docs.find((d) => d.templateKey === 'bb_ban_giao_chia_khoa')!;
    const keyHtml = buildCompanyDossierHtml(keyDoc, project, enterprise);
    expect(keyHtml).toContain('BIÊN BẢN BÀN GIAO CHÌA KHÓA');
    expect(keyHtml).toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');

    const barieDoc = docs.find((d) => d.templateKey === 'hdvh_xe_botgac_barie')!;
    const barieHtml = buildCompanyDossierHtml(barieDoc, project, enterprise);
    expect(barieHtml).toContain('XỬ LÝ AN TOÀN KHI BARIE MẤT ĐIỆN');

    const commitDoc = docs.find((d) => d.templateKey === 'ban_cam_ket_ca_nhan')!;
    const commitHtml = buildCompanyDossierHtml(commitDoc, project, enterprise);
    expect(commitHtml).toContain('Ảnh CCCD Mặt trước');

    const boqDoc = docs.find((d) => d.templateKey === 'bb_khoi_luong_hoan_thanh')!;
    const boqHtml = buildCompanyDossierHtml(boqDoc, project, enterprise);
    expect(boqHtml).toContain('TỔNG CỘNG GIÁ TRỊ HOÀN THÀNH');
  });

  it('renders ANAT BTL86 inspection documents and TC_13 technical bid documents', () => {
    const tocHtml = buildAnatInspectionHtml('toc', project, enterprise);
    expect(tocHtml).toContain('In 2 mặt');
    const sheetHtml = buildAnatInspectionHtml('test_sheet', project, enterprise);
    expect(sheetHtml).toContain('PHIẾU KIỂM TRA GIÁM ĐỊNH THIẾT BỊ');
    const serialHtml = buildAnatInspectionHtml('serial_list', project, enterprise);
    expect(serialHtml).toContain('DANH SÁCH SỐ SERIAL');
    const explHtml = buildAnatInspectionHtml('explanation_comments', project, enterprise);
    expect(explHtml).toContain('GIẢI TRÌNH KỸ THUẬT');

    const tc13Spec = buildTechnicalBidHtml('tc13_2_specs', project, enterprise);
    expect(tc13Spec).toContain('TC_13-2');
    expect(tc13Spec).toContain('HTS401');
    const tc13Warranty = buildTechnicalBidHtml('tc13_8_warranty', project, enterprise);
    expect(tc13Warranty).toContain('TC_13-8');
  });

  it('renders Weekly Progress Report HTML with embedded field photo metadata', () => {
    const html = buildWeeklyReportHtml(
      {
        id: 'rep-1',
        reportType: 'weekly',
        title: 'Báo cáo tuần 18 K899',
        periodLabel: 'Tuần 18 (03/10 - 09/10/2026)',
        dateIso: '2026-10-09',
        crewLocation: 'K899',
        authorName: 'Nguyễn Văn A',
        completedWork: 'Hoàn thành dựng cột C01-C10',
        issuesAndProposals: 'Thời tiết mưa nhẹ buổi chiều',
        nextPlan: 'Hàn cáp quang ODF 96FO',
        workerCount: 8,
        progressPercent: 72,
      },
      project,
      enterprise
    );
    expect(html).toContain('BÁO CÁO TIẾN ĐỘ THI CÔNG TUẦN');
    expect(html).toContain('Hoàn thành dựng cột C01-C10');
  });
});

describe('Company Operations — Camera LAN, SADP CSV, MyToolCamera & Map_Localticon', () => {
  const sampleSadpCsv = [
    'Index,Device Type,Status,Verify Status,Port,Enhanced SDK Service Port,IPv4 Address,Software Version,IPv4 Gateway,HTTP Port,Device Serial Number,Subnet Mask,MAC Address',
    '001,DG-GK7C426-T(14F1)(P3),Active,Unverified,8000,8443,192.168.1.14,V5.8.2,192.168.1.1,80,SN0001,255.255.255.0,cc-13-f3-00-00-01',
    '002,DG-GK7C446-T(T5),Active,Unverified,8000,8443,192.168.1.24,V5.8.7,192.168.1.1,80,SN0002,255.255.255.0,cc-13-f3-00-00-02',
  ].join('\n');

  it('parses & round-trips SADP CSV and MyToolCamera JSON cleanly', () => {
    const cams = parseSadpCsv(sampleSadpCsv);
    expect(cams).toHaveLength(2);
    expect(cams[0].brand).toBe('DigiCam');
    expect(cams[0].currentIp).toBe('192.168.1.14');
    expect(cams[0].rtspMain).toContain('rtsp://admin@192.168.1.14:554/Streaming/Channels/101');

    const exportedCsv = exportSadpCsv(cams);
    expect(exportedCsv).toContain('DG-GK7C426-T(14F1)(P3)');

    const mtcJson = exportMyToolCameraJson(cams, 'X265 Test');
    const reParsed = parseMyToolCameraJson(mtcJson);
    expect(reParsed).toHaveLength(2);
    expect(reParsed[1].serialNumber).toBe('SN0002');
  });

  it('plans batch IPs (sequential & keep_last_octet), batch OSD, and detects conflicts', () => {
    const cams = parseSadpCsv(sampleSadpCsv);
    const keepLast = planBatchCameraIps(cams, {
      mode: 'keep_last_octet',
      basePrefix3: '192.168.22',
      startHost: 10,
      subnetMask: '255.255.255.0',
      gateway: '192.168.22.254',
    });
    expect(keepLast[0].newIp).toBe('192.168.22.14');
    expect(keepLast[1].newIp).toBe('192.168.22.24');

    const osdPlanned = planBatchCameraOsd(keepLast, 'X265');
    expect(osdPlanned[0].newOsdName).toBe('X265-C14-14');

    const withDup = [...osdPlanned, { ...osdPlanned[0], id: 'dup' }];
    const report = detectCameraConflicts(withDup);
    expect(report.duplicateNewIps.has('192.168.22.14')).toBe(true);
    expect(report.duplicateMacs.has('cc-13-f3-00-00-01')).toBe(true);

    const dahuaRtsp = generateRtspUrls('192.168.10.5', 'Dahua', 'admin', 'pass');
    expect(dahuaRtsp.main).toContain('/cam/realmonitor?channel=1&subtype=0');
  });

  it('syncs DigiCam Map_Localticon JSON to Site 2D/3D devices and exports back', () => {
    const rawMap = JSON.stringify([
      { ControlId: '192.168.1.12', RelativeX: 296.15, RelativeY: 570.47, name: 'C12' },
      { ControlId: '192.168.1.100', RelativeX: 159.39, RelativeY: 592.31, name: 'P. Máy chủ' },
    ]);
    const entries = parseMapLocalticonJson(rawMap);
    expect(entries).toHaveLength(2);
    const { devices, cameraRows } = convertMapLocalticonToSiteDevices(entries);
    expect(devices).toHaveLength(2);
    expect(devices[0].type).toBe('bullet_camera');
    expect(devices[1].type).toBe('central_cabinet');
    expect(cameraRows).toHaveLength(2);

    const proj = createSampleCompoundProject();
    const exportedMap = exportSiteDevicesToMapLocalticon(proj);
    expect(exportedMap.length).toBe(proj.site!.devices.length);
  });
});

describe('Company Operations — TIA-598 Fiber Splicing, Trenches, Attendance & Vehicle Passes', () => {
  it('computes TIA-598 12-color fiber tube & core mapping and summarizes splices & trenches', () => {
    expect(getTia598Color(1).nameVi).toBe('Xanh dương');
    expect(getTia598Color(12).nameVi).toBe('Xanh ngọc');
    const fiber15 = getTia598TubeAndCore(15);
    expect(fiber15.tube.index).toBe(2); // Orange tube
    expect(fiber15.core.index).toBe(3); // Green core

    const spliceStats = summarizeFiberSplices(createDefaultFiberSplices());
    expect(spliceStats.totalSplicedCores).toBe(6);
    expect(spliceStats.testedCount).toBe(1);

    const trenchStats = summarizeCableTrenches(createDefaultCableTrenches('K899'));
    expect(trenchStats.totalDesignMeters).toBe(249);
    expect(trenchStats.totalActualMeters).toBe(256);
    expect(trenchStats.totalManholes).toBe(4);
  });

  it('aggregates site attendance and parses real-world vehicle plate Excel rows', () => {
    const summary = summarizeAttendanceByPerson([
      {
        id: 'a1',
        dateIso: '2026-10-01',
        personnelName: 'Nguyễn Văn A',
        crewLocation: 'K899',
        startTime: '07:30',
        endTime: '17:00',
        workUnits: 1,
        overtimeHours: 2,
      },
      {
        id: 'a2',
        dateIso: '2026-10-02',
        personnelName: 'Nguyễn Văn A',
        crewLocation: 'K899',
        startTime: '07:30',
        endTime: '12:00',
        workUnits: 0.5,
        overtimeHours: 0,
      },
    ]);
    expect(summary).toHaveLength(1);
    expect(summary[0].totalWorkUnits).toBe(1.5);
    expect(summary[0].totalOvertimeHours).toBe(2);

    const parsedPlates = parseVehiclePassesFromSheetRows([
      ['DANH SÁCH BIỂN SỐ XE Ô TÔ CÁ NHÂN'],
      ['TT', 'HỌ VÀ TÊN', '', 'BIỂN SỐ XE', '', 'GHI CHÚ'],
      ['Ban HC-KT'],
      ['1', 'Nguyễn Văn Bình', '', '37K 01339', '', ''],
      ['2', 'Trần Văn Cường', '', '29A-456.78', '', ''],
    ]);
    expect(parsedPlates).toHaveLength(2);
    expect(parsedPlates[0].plateNumber).toBe('37K 01339');
    expect(parsedPlates[0].unitDepartment).toBe('Ban HC-KT');
    expect(parsedPlates[1].plateNumber).toBe('29A-456.78');
  });
});
