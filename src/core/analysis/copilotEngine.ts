import type { KuboProject } from '../schema/kuboSchema';
import {
  collectProjectAssets,
  findDuplicateOdfPorts,
  findDuplicateVlanOrSubnets,
} from '../enterprise/enterpriseEngine';
import { analyzeElectricalSystem } from '../mep/powerPanelEngine';
import { calculateFloorsBOQ } from '../boq/boqEngine';
import { calculateSiteBOQ } from '../site/siteInfraCatalog';
import { detectProjectClashes } from './clashDetectionEngine';
import { analyzeTopologyAndBudgets } from './topologyBudgetEngine';
import { analyzeSiteCctvCoverage } from './cctvFovEngine';

export type AuditSeverity = 'critical' | 'warning' | 'info';

export interface AuditFinding {
  id: string;
  category: 'network' | 'electrical' | 'clash' | 'cctv' | 'inspection' | 'field' | 'schedule';
  severity: AuditSeverity;
  title: string;
  detail: string;
  actionHint: string;
}

export interface PreHandoverAuditReport {
  readinessScore: number; // 0..100
  statusLabel: string;
  criticalCount: number;
  warningCount: number;
  passedChecksCount: number;
  totalChecksCount: number;
  findings: AuditFinding[];
  generatedAt: string;
}

export function runPreHandoverAudit(project: KuboProject): PreHandoverAuditReport {
  const findings: AuditFinding[] = [];
  let totalChecks = 8;
  let passedChecks = 0;

  // 1. Assets: duplicate IPs, missing serials, fault/untested devices
  const assets = collectProjectAssets(project);
  const ipCounts = new Map<string, number>();
  let faultCount = 0;
  let missingSerialCount = 0;
  for (const a of assets) {
    const ip = a.deployment.ipAddress?.trim();
    if (ip) ipCounts.set(ip, (ipCounts.get(ip) ?? 0) + 1);
    if (a.deployment.installStatus === 'fault') faultCount += 1;
    if (!a.deployment.serialNumber?.trim()) missingSerialCount += 1;
  }
  const dupIps = Array.from(ipCounts.entries()).filter(([, c]) => c > 1);
  if (dupIps.length > 0) {
    findings.push({
      id: 'audit-dup-ip',
      category: 'network',
      severity: 'critical',
      title: `Phát hiện ${dupIps.length} địa chỉ IP bị trùng lặp`,
      detail: `IP trùng: ${dupIps.map(([ip]) => ip).join(', ')}`,
      actionHint: 'Mở Quản trị Triển khai → Thiết bị & IP để cấp phát lại IP duy nhất.',
    });
  } else {
    passedChecks += 1;
  }

  if (faultCount > 0) {
    findings.push({
      id: 'audit-fault-dev',
      category: 'field',
      severity: 'critical',
      title: `Còn ${faultCount} thiết bị đang ở trạng thái Lỗi / Tồn đọng`,
      detail: 'Cần khắc phục và chuyển trạng thái sang Đã đo kiểm / Đã nghiệm thu.',
      actionHint: 'Kiểm tra danh sách thiết bị trạng thái Fault trong tab Thiết bị & IP.',
    });
  } else {
    passedChecks += 1;
  }

  if (assets.length > 0 && missingSerialCount > 0) {
    findings.push({
      id: 'audit-missing-serial',
      category: 'inspection',
      severity: 'warning',
      title: `${missingSerialCount}/${assets.length} thiết bị chưa nhập số Serial`,
      detail: 'Hồ sơ bàn giao & bảo hành cần đầy đủ số Serial / MAC cho từng thiết bị.',
      actionHint: 'Dùng tính năng Quét QR/Barcode tại hiện trường hoặc nhập Excel hàng loạt.',
    });
  } else {
    passedChecks += 1;
  }

  // 2. Enterprise VLAN & ODF duplicate checks
  if (project.enterprise) {
    const { duplicateVlans, duplicateSubnets } = findDuplicateVlanOrSubnets(
      project.enterprise.vlanPlans
    );
    const dupOdf = findDuplicateOdfPorts(project.enterprise.odfLabels);
    if (duplicateVlans.size > 0 || duplicateSubnets.size > 0 || dupOdf.size > 0) {
      findings.push({
        id: 'audit-vlan-odf',
        category: 'network',
        severity: 'critical',
        title: 'Xung đột quy hoạch VLAN / Subnet hoặc Port ODF',
        detail: `Trùng VLAN: ${duplicateVlans.size}, Trùng Subnet: ${duplicateSubnets.size}, Trùng Port ODF: ${dupOdf.size}`,
        actionHint: 'Mở tab Thiết bị & IP và Cáp quang & ODF để xử lý xung đột.',
      });
    } else {
      passedChecks += 1;
    }

    // CO/CQ missing
    const missingCocq = project.enterprise.inspectionItems.filter(
      (i) => i.cqStatus !== 'ok' || !i.coNumber.trim()
    );
    if (missingCocq.length > 0) {
      findings.push({
        id: 'audit-cocq',
        category: 'inspection',
        severity: 'warning',
        title: `${missingCocq.length} hạng mục kiểm định chưa đủ CO/CQ`,
        detail: missingCocq.slice(0, 3).map((m) => m.equipmentName).join('; '),
        actionHint: 'Bổ sung số CO và trạng thái CQ tại tab Kiểm định CO/CQ.',
      });
    } else {
      passedChecks += 1;
    }
  } else {
    passedChecks += 2;
  }

  // 3. 3D Clash detection
  const clashReport = detectProjectClashes(project.floors);
  if (clashReport.clashes.length > 0) {
    findings.push({
      id: 'audit-clash',
      category: 'clash',
      severity: clashReport.criticalCount > 0 ? 'critical' : 'warning',
      title: `Phát hiện ${clashReport.clashes.length} xung đột 3D (${clashReport.criticalCount} nghiêm trọng)`,
      detail: clashReport.clashes[0].description,
      actionHint: 'Mở Kỹ thuật 3D → Kiểm tra Xung đột 3D và bấm "Tự động né xung đột".',
    });
  } else {
    passedChecks += 1;
  }

  // 4. Topology: UTP > 90m / PoE / Optical Loss
  const topo = analyzeTopologyAndBudgets(project);
  if (topo.utpExceededCount > 0 || topo.poeOverloadCount > 0 || topo.opticalWarningCount > 0) {
    findings.push({
      id: 'audit-topo',
      category: 'network',
      severity: topo.utpExceededCount > 0 || topo.poeOverloadCount > 0 ? 'critical' : 'warning',
      title: 'Cảnh báo giới hạn đường truyền mạng / PoE / Quang',
      detail: `UTP > 90m: ${topo.utpExceededCount}, PoE quá tải: ${topo.poeOverloadCount}, Suy hao quang cao: ${topo.opticalWarningCount}`,
      actionHint: 'Kiểm tra chi tiết tại Kỹ thuật 3D → Sơ đồ nguyên lý & Quỹ công suất.',
    });
  } else {
    passedChecks += 1;
  }

  // 5. Electrical Panel / UPS / Phase Imbalance
  if (project.electrical) {
    totalChecks += 1;
    const elecReport = analyzeElectricalSystem(project.electrical);
    const failedChecks = project.electrical.checks.filter((c) => c.result === 'fail').length;
    if (
      elecReport.singleUpsLoadPercent > 85 ||
      !elecReport.checks.phaseBalancePass ||
      failedChecks > 0
    ) {
      findings.push({
        id: 'audit-elec',
        category: 'electrical',
        severity: elecReport.singleUpsLoadPercent > 100 || failedChecks > 0 ? 'critical' : 'warning',
        title: 'Cảnh báo tải Tủ điện / UPS / Nghiệm thu điện',
        detail: `Tải 1 UPS: ${elecReport.singleUpsLoadPercent.toFixed(1)}%, Pha max: ${elecReport.maxPhaseUpsPercent.toFixed(1)}%, Mục đo Fail: ${failedChecks}`,
        actionHint: 'Mở Tủ điện & UPS để cân bằng pha và xử lý mục nghiệm thu.',
      });
    } else {
      passedChecks += 1;
    }
  }

  // 6. Critical open SitePins
  const openCriticalPins = [
    ...project.floors.flatMap((f) => f.pins),
    ...(project.site?.pins ?? []),
  ].filter((p) => p.severity === 'critical');
  if (openCriticalPins.length > 0) {
    findings.push({
      id: 'audit-pins',
      category: 'field',
      severity: 'warning',
      title: `Còn ${openCriticalPins.length} điểm ghim hiện trường mức Nghiêm trọng (Critical)`,
      detail: openCriticalPins.slice(0, 3).map((p) => p.title).join('; '),
      actionHint: 'Kiểm tra và xử lý các điểm ghim đỏ trên bản vẽ 2D/3D.',
    });
  } else {
    passedChecks += 1;
  }

  // 7. Site CCTV Blind-spot check
  if (project.site && project.site.devices.some((d) => d.type.includes('camera'))) {
    totalChecks += 1;
    const cctv = analyzeSiteCctvCoverage(project.site, 24);
    if (cctv.highBlindSpotCameraCount > 0) {
      findings.push({
        id: 'audit-cctv',
        category: 'cctv',
        severity: 'warning',
        title: `${cctv.highBlindSpotCameraCount} Camera bị che khuất vùng nhìn ≥ 25%`,
        detail: `Tỷ lệ điểm mù trung bình toàn khu: ${cctv.averageBlindSpotPercent}%`,
        actionHint: 'Mở Kỹ thuật 3D → Phân tích Camera & Điểm mù để điều chỉnh góc lắp.',
      });
    } else {
      passedChecks += 1;
    }
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const penalty = criticalCount * 16 + warningCount * 6;
  const readinessScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const statusLabel =
    readinessScore >= 90
      ? 'Sẵn sàng nghiệm thu bàn giao'
      : readinessScore >= 70
        ? 'Cần hoàn thiện một số điểm tồn đọng'
        : 'Chưa đạt điều kiện nghiệm thu';

  return {
    readinessScore,
    statusLabel,
    criticalCount,
    warningCount,
    passedChecksCount: passedChecks,
    totalChecksCount: totalChecks,
    findings,
    generatedAt: new Date().toISOString(),
  };
}

export type CopilotAction =
  | { type: 'none' }
  | { type: 'run_audit' }
  | { type: 'open_engineering'; tab: 'fov' | 'clash' | 'topology' | 'diff' | 'qr' | 'dossier' }
  | { type: 'create_server_room'; widthM: number; depthM: number; rackCount: number; raisedFloorM: number }
  | { type: 'create_warehouse'; widthM: number; depthM: number; heightM: number; withRoof: boolean }
  | { type: 'auto_route_tray' };

export interface CopilotReply {
  answer: string;
  highlights?: string[];
  suggestedAction?: CopilotAction;
}

function formatVnd(n: number): string {
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

/**
 * Deterministic fast Vietnamese NLP Assistant for Kubo projects.
 */
export function processCopilotPrompt(project: KuboProject, prompt: string): CopilotReply {
  const q = prompt.trim().toLowerCase();
  if (!q) {
    return {
      answer: 'Hãy nhập câu hỏi hoặc yêu cầu thiết kế (VD: "Kiểm tra nghiệm thu", "Tổng chi phí dự án", "Tạo phòng máy chủ 6x4m có 4 tủ rack", "Định tuyến máng cáp").',
    };
  }

  // 1. Create server room command
  if (/(tạo|dựng|vẽ).*(phòng máy chủ|server room|phòng server|phòng kỹ thuật)/.test(q)) {
    const dimMatch = q.match(/(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/);
    const widthM = dimMatch ? Math.max(3, Math.min(100, parseFloat(dimMatch[1].replace(',', '.')))) : 6;
    const depthM = dimMatch ? Math.max(3, Math.min(100, parseFloat(dimMatch[2].replace(',', '.')))) : 4;
    const rackMatch = q.match(/(\d+)\s*(?:tủ\s*)?rack/);
    const rackCount = rackMatch ? Math.max(1, Math.min(24, parseInt(rackMatch[1], 10))) : 4;
    const rfMatch = q.match(/sàn nâng\s*(\d+(?:[.,]\d+)?)\s*(mm|m)?/);
    let raisedFloorM = 0.3;
    if (rfMatch) {
      const val = parseFloat(rfMatch[1].replace(',', '.'));
      raisedFloorM = rfMatch[2] === 'm' && val <= 1.2 ? val : val / 1000;
    }
    return {
      answer: `Đã hiểu! Tôi sẽ dựng nhanh Phòng Máy Chủ kích thước ${widthM}m × ${depthM}m, sàn nâng kỹ thuật ${Math.round(raisedFloorM * 1000)}mm và bố trí sẵn ${rackCount} tủ Rack 42U thẳng hàng.`,
      highlights: [
        `Kích thước phòng: ${widthM}m × ${depthM}m (${(widthM * depthM).toFixed(1)} m²)`,
        `Sàn nâng kỹ thuật: +${Math.round(raisedFloorM * 1000)}mm`,
        `Số lượng tủ Rack 42U: ${rackCount} tủ`,
      ],
      suggestedAction: {
        type: 'create_server_room',
        widthM,
        depthM,
        rackCount,
        raisedFloorM,
      },
    };
  }

  // 1b. Create warehouse / large floorplan command (supports up to 300m x 300m!)
  if (/(tạo|dựng|vẽ).*(nhà kho|kho|xưởng|mặt bằng|phòng)/.test(q)) {
    const xMatch = q.match(/(\d+(?:[.,]\d+)?)\s*(?:m|mét)?\s*[x×*]\s*(\d+(?:[.,]\d+)?)/);
    const lenMatch = q.match(/(?:chiều\s*)?dài\s*(\d+(?:[.,]\d+)?)/);
    const widMatch = q.match(/(?:chiều\s*)?rộng\s*(\d+(?:[.,]\d+)?)/);
    const hMatch = q.match(/(?:chiều\s*)?cao\s*(\d+(?:[.,]\d+)?)/);
    const widthM = xMatch
      ? Math.max(1, Math.min(300, parseFloat(xMatch[1].replace(',', '.'))))
      : lenMatch
        ? Math.max(1, Math.min(300, parseFloat(lenMatch[1].replace(',', '.'))))
        : 50;
    const depthM = xMatch
      ? Math.max(1, Math.min(300, parseFloat(xMatch[2].replace(',', '.'))))
      : widMatch
        ? Math.max(1, Math.min(300, parseFloat(widMatch[1].replace(',', '.'))))
        : 30;
    const isWarehouse = /(kho|xưởng)/.test(q) || widthM >= 15 || depthM >= 15;
    const heightM = hMatch
      ? Math.max(2, Math.min(20, parseFloat(hMatch[1].replace(',', '.'))))
      : isWarehouse
        ? 6.5
        : 3.0;
    return {
      answer: `Đã hiểu! Tôi sẽ dựng ngay mặt bằng ${isWarehouse ? 'Nhà kho' : 'Phòng'} kích thước ${widthM}m × ${depthM}m (${(widthM * depthM).toLocaleString('vi-VN')} m²), cao ${heightM}m${isWarehouse ? ' kèm mái tôn nhà kho' : ''}.`,
      highlights: [
        `Chiều dài × Chiều rộng: ${widthM}m × ${depthM}m`,
        `Diện tích sàn: ${(widthM * depthM).toLocaleString('vi-VN')} m²`,
        `Chiều cao tường/trần: ${heightM}m`,
      ],
      suggestedAction: {
        type: 'create_warehouse',
        widthM,
        depthM,
        heightM,
        withRoof: isWarehouse,
      },
    };
  }

  // 2. Auto route cable tray
  if (/(định tuyến|vẽ tự động|auto.?route|tìm đường).*(máng cáp|tray|cáp)/.test(q)) {
    return {
      answer: 'Tôi có thể chạy thuật toán A* vuông góc (90°) để tự động định tuyến máng cáp tránh cột/dầm từ tủ đầu tiên đến tủ đích trên tầng hiện tại.',
      suggestedAction: { type: 'auto_route_tray' },
    };
  }

  // 3. Pre-handover audit
  if (/(kiểm tra|nghiệm thu|audit|thiếu|lỗi|tồn đọng|xung đột)/.test(q)) {
    const audit = runPreHandoverAudit(project);
    return {
      answer: `Điểm sẵn sàng nghiệm thu hiện tại: ${audit.readinessScore}/100 (${audit.statusLabel}). Phát hiện ${audit.criticalCount} lỗi nghiêm trọng và ${audit.warningCount} cảnh báo.`,
      highlights: audit.findings.slice(0, 5).map((f) => `[${f.severity.toUpperCase()}] ${f.title}`),
      suggestedAction: { type: 'run_audit' },
    };
  }

  // 4. Cost / BOQ query
  if (/(chi phí|dự toán|tổng tiền|boq|giá|ngân sách)/.test(q)) {
    const bld = calculateFloorsBOQ(project.floors, project.materials, 'all');
    const siteBoq = project.site ? calculateSiteBOQ(project.site, 'all') : null;
    const total = bld.grandTotal + (siteBoq?.grandTotalVnd ?? 0);
    return {
      answer: `Tổng dự toán hiện tại của dự án "${project.name}" là ${formatVnd(total)}.`,
      highlights: [
        `Phần Kiến trúc & MEP trong nhà (${project.floors.length} tầng): ${formatVnd(bld.grandTotal)}`,
        `Phần Hạ tầng Tổng mặt bằng (Site ELV): ${formatVnd(siteBoq?.grandTotalVnd ?? 0)}`,
        `Diện tích sàn: ${bld.totalFloorArea.toFixed(1)} m² · Máng cáp: ${bld.cableTrayLength.toFixed(1)} m`,
      ],
    };
  }

  // 5. Camera / Blind-spot query
  if (/(camera|cctv|điểm mù|vùng phủ|fov)/.test(q)) {
    if (!project.site) {
      return { answer: 'Dự án hiện chưa bật Tổng mặt bằng Site Masterplan để phân tích vùng phủ Camera.' };
    }
    const cctv = analyzeSiteCctvCoverage(project.site, 24);
    const untestedCams = project.site.devices.filter(
      (d) =>
        d.type.includes('camera') &&
        d.deployment?.installStatus !== 'tested' &&
        d.deployment?.installStatus !== 'commissioned'
    );
    return {
      answer: `Tổng mặt bằng có ${cctv.totalCameraCount} camera, tổng diện tích vùng nhìn thấy ${cctv.totalVisibleAreaM2.toFixed(1)} m², tỷ lệ điểm mù trung bình ${cctv.averageBlindSpotPercent}%. Có ${untestedCams.length} camera chưa đo kiểm/nghiệm thu.`,
      highlights: cctv.cameras.slice(0, 4).map(
        (c) => `${c.code}: nhìn thấy ${c.visibleAreaM2.toFixed(0)} m², điểm mù ${c.blindSpotPercent}%`
      ),
      suggestedAction: { type: 'open_engineering', tab: 'fov' },
    };
  }

  // 6. Default project summary
  const assets = collectProjectAssets(project);
  const bld = calculateFloorsBOQ(project.floors, project.materials, 'all');
  return {
    answer: `Tổng quan dự án "${project.name}": ${project.floors.length} tầng (${bld.totalFloorArea.toFixed(1)} m² sàn), ${assets.length} thiết bị kỹ thuật được quản lý. Bạn có thể hỏi về chi phí, kiểm tra nghiệm thu, camera/điểm mù, hoặc yêu cầu dựng nhanh phòng máy chủ / định tuyến máng cáp.`,
    highlights: [
      `Tường: ${project.floors.reduce((s, f) => s + f.walls.length, 0)} đoạn · Phòng: ${bld.roomCount}`,
      `Tổng mặt bằng: ${project.site?.zones.length ?? 0} khu/nhà · ${project.site?.devices.length ?? 0} thiết bị ELV`,
    ],
  };
}
