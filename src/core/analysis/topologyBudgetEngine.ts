import type {
  ElectricalSystemData,
  InfraDeviceType,
  KuboProject,
} from '../schema/kuboSchema';
import { polylineLength } from '../site/siteInfraCatalog';
import { roundToMm } from '../geometry/geometryEngine';
import { analyzeElectricalSystem } from '../mep/powerPanelEngine';

export interface PoeSwitchBudgetRow {
  switchName: string;
  location: string;
  connectedCount: number;
  usedWatts: number;
  budgetWatts: number;
  utilizationPercent: number;
  status: 'ok' | 'warning' | 'overload';
}

export interface OpticalLossRow {
  id: string;
  name: string;
  lengthMeters: number;
  connectorPairs: number;
  spliceCount: number;
  fiberLossDb: number;
  connectorLossDb: number;
  spliceLossDb: number;
  safetyMarginDb: number;
  totalLossDb: number;
  transceiverBudgetDb: number;
  status: 'ok' | 'warning' | 'exceeded';
}

export interface UtpDistanceRow {
  id: string;
  code: string;
  name: string;
  lengthMeters: number;
  slackLengthMeters: number;
  status: 'ok' | 'warning' | 'exceeded';
  note: string;
}

export interface TopologyBudgetReport {
  poeSwitches: PoeSwitchBudgetRow[];
  totalPoeWatts: number;
  opticalLinks: OpticalLossRow[];
  utpChecks: UtpDistanceRow[];
  utpExceededCount: number;
  opticalWarningCount: number;
  poeOverloadCount: number;
}

const POE_WATTS_BY_DEVICE: Partial<Record<InfraDeviceType, number>> = {
  dome_camera: 7.5,
  bullet_camera: 12.9,
  anpr_camera: 22.0,
  camera_pole_5m: 15.0,
  camera_pole_10m: 25.5,
  rfid_reader: 15.4,
  temp_humidity_sensor: 3.5,
  gas_sensor: 4.5,
};

function escXml(s: string | undefined | null): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function analyzeTopologyAndBudgets(project: KuboProject): TopologyBudgetReport {
  const site = project.site;
  const enterprise = project.enterprise;

  // 1. PoE Switch Budget per Rack/Zone
  const poeMap = new Map<
    string,
    { switchName: string; location: string; count: number; watts: number; budget: number }
  >();

  const rackSwitches = (enterprise?.rackLayouts ?? []).flatMap((r) =>
    r.slots
      .filter((s) => s.category === 'switch')
      .map((s) => ({
        key: s.hostname || r.name,
        switchName: s.hostname || s.deviceName,
        location: r.location || r.name,
        budget: /48/i.test(s.deviceName + s.model) ? 740 : 370,
      }))
  );

  if (rackSwitches.length > 0) {
    for (const sw of rackSwitches) {
      poeMap.set(sw.key, {
        switchName: sw.switchName,
        location: sw.location,
        count: 0,
        watts: 0,
        budget: sw.budget,
      });
    }
  }

  const zonesById = new Map((site?.zones ?? []).map((z) => [z.id, z]));
  const siteDevices = (site?.devices ?? []).filter((d) => d.phase !== 'demolish');
  const defaultSwitchKey = rackSwitches[0]?.key ?? 'SW-POE-CORE';

  for (const dev of siteDevices) {
    const w = POE_WATTS_BY_DEVICE[dev.type];
    if (!w) continue;
    const zone = dev.zoneId ? zonesById.get(dev.zoneId) : undefined;
    const key = zone ? `SW-${zone.code}` : defaultSwitchKey;
    const existing = poeMap.get(key) ?? {
      switchName: zone ? `Switch PoE ${zone.code}` : 'Switch PoE Trung tâm',
      location: zone ? `${zone.code} - ${zone.name}` : 'Phòng máy chủ',
      count: 0,
      watts: 0,
      budget: zone ? 370 : 740,
    };
    existing.count += 1;
    existing.watts = roundToMm(existing.watts + w);
    poeMap.set(key, existing);
  }

  const poeSwitches: PoeSwitchBudgetRow[] = Array.from(poeMap.values()).map((row) => {
    const util = row.budget > 0 ? Math.round((row.watts / row.budget) * 1000) / 10 : 0;
    const status = util > 100 ? 'overload' : util >= 80 ? 'warning' : 'ok';
    return {
      switchName: row.switchName,
      location: row.location,
      connectedCount: row.count,
      usedWatts: row.watts,
      budgetWatts: row.budget,
      utilizationPercent: util,
      status,
    };
  });

  // 2. Optical Loss Budget (Singlemode 1310nm: 0.35 dB/km, 0.5 dB/connector pair, 0.1 dB/splice, 3.0 dB margin, 12 dB SFP 10km budget)
  const opticalLinks: OpticalLossRow[] = [];
  const fiberRoutes = (site?.routes ?? []).filter(
    (r) => r.type === 'fiber_optic' && r.phase !== 'demolish'
  );
  for (const route of fiberRoutes) {
    const rawLen = polylineLength(route.points);
    const len = roundToMm(rawLen * (1 + route.slackPercent / 100));
    const connectorPairs = 2; // 2 ODF patch ends
    const spliceCount = 2 + Math.floor(len / 500);
    const fiberLossDb = Math.round((len / 1000) * 0.35 * 100) / 100;
    const connectorLossDb = Math.round(connectorPairs * 0.5 * 100) / 100;
    const spliceLossDb = Math.round(spliceCount * 0.1 * 100) / 100;
    const safetyMarginDb = 3.0;
    const totalLossDb =
      Math.round((fiberLossDb + connectorLossDb + spliceLossDb + safetyMarginDb) * 100) / 100;
    const transceiverBudgetDb = 12.0; // Standard 1000BASE-LX / 10GBASE-LR
    opticalLinks.push({
      id: route.id,
      name: `${route.code} — ${route.name}`,
      lengthMeters: len,
      connectorPairs,
      spliceCount,
      fiberLossDb,
      connectorLossDb,
      spliceLossDb,
      safetyMarginDb,
      totalLossDb,
      transceiverBudgetDb,
      status:
        totalLossDb > transceiverBudgetDb
          ? 'exceeded'
          : totalLossDb > transceiverBudgetDb * 0.8
            ? 'warning'
            : 'ok',
    });
  }

  for (const seg of enterprise?.fiberSegments ?? []) {
    const len = Math.max(seg.deliveredMeters, seg.designMeters);
    if (len <= 0) continue;
    const connectorPairs = 2;
    const spliceCount = 2 + Math.floor(len / 400);
    const fiberLossDb = Math.round((len / 1000) * 0.35 * 100) / 100;
    const connectorLossDb = 1.0;
    const spliceLossDb = Math.round(spliceCount * 0.1 * 100) / 100;
    const safetyMarginDb = 3.0;
    const totalLossDb =
      Math.round((fiberLossDb + connectorLossDb + spliceLossDb + safetyMarginDb) * 100) / 100;
    const transceiverBudgetDb = 12.0;
    opticalLinks.push({
      id: seg.id,
      name: `${seg.siteLabel} — ${seg.segmentName} (${seg.fiberType})`,
      lengthMeters: roundToMm(len),
      connectorPairs,
      spliceCount,
      fiberLossDb,
      connectorLossDb,
      spliceLossDb,
      safetyMarginDb,
      totalLossDb,
      transceiverBudgetDb,
      status:
        totalLossDb > transceiverBudgetDb
          ? 'exceeded'
          : totalLossDb > transceiverBudgetDb * 0.8
            ? 'warning'
            : 'ok',
    });
  }

  // 3. UTP / Copper Distance Validation (TIA/EIA-568: 90m permanent link, 100m channel)
  const utpChecks: UtpDistanceRow[] = [];
  for (const route of site?.routes ?? []) {
    if (route.phase === 'demolish') continue;
    if (route.type !== 'cat6_utp' && route.type !== 'control_cable') continue;
    const rawLen = roundToMm(polylineLength(route.points));
    const slackLen = roundToMm(rawLen * (1 + route.slackPercent / 100));
    const status = slackLen > 100 ? 'exceeded' : slackLen > 90 ? 'warning' : 'ok';
    utpChecks.push({
      id: route.id,
      code: route.code,
      name: route.name,
      lengthMeters: rawLen,
      slackLengthMeters: slackLen,
      status,
      note:
        status === 'exceeded'
          ? 'Vượt chuẩn 100m TIA-568! Cần chuyển sang cáp quang hoặc đặt Switch trung gian.'
          : status === 'warning'
            ? 'Vượt giới hạn 90m Permanent Link (đã tính dự phòng). Nên kiểm tra lại tuyến.'
            : 'Đạt chuẩn TIA-568 (≤ 90m).',
    });
  }

  return {
    poeSwitches,
    totalPoeWatts: roundToMm(poeSwitches.reduce((s, r) => s + r.usedWatts, 0)),
    opticalLinks,
    utpChecks,
    utpExceededCount: utpChecks.filter((u) => u.status !== 'ok').length,
    opticalWarningCount: opticalLinks.filter((o) => o.status !== 'ok').length,
    poeOverloadCount: poeSwitches.filter((p) => p.status !== 'ok').length,
  };
}

/**
 * Generates an Auto Single-Line Electrical Diagram (SLD) SVG directly from ElectricalSystemData.
 */
export function generateElectricalSldSvg(
  projectName: string,
  electrical: ElectricalSystemData
): string {
  const report = analyzeElectricalSystem(electrical);
  const mainsCircuits = electrical.circuits.filter((c) => c.busGroup === 'mains');
  const upsCircuits = electrical.circuits.filter((c) => c.busGroup === 'ups_load');
  const maxCols = Math.max(4, mainsCircuits.length, upsCircuits.length);
  const width = Math.max(960, maxCols * 156 + 140);
  const height = 650;

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background:#0B1220;font-family:Inter,Arial,sans-serif">`
  );

  // Header title block
  const totalLoadKw = report.totalUpsKw + report.totalMainsOnlyKw;
  lines.push(`<rect x="16" y="14" width="${width - 32}" height="52" rx="10" fill="#111C31" stroke="#334155"/>`);
  lines.push(
    `<text x="32" y="38" fill="#F8FAFC" font-size="15" font-weight="700">SƠ ĐỒ NGUYÊN LÝ TỦ ĐIỆN PHÂN PHỐI (SLD) — ${escXml(electrical.panelCode)}</text>`
  );
  lines.push(
    `<text x="32" y="56" fill="#94A3B8" font-size="11">${escXml(projectName)} · Tổng tải: ${totalLoadKw.toFixed(2)} kW · Tải UPS: ${report.totalUpsKw.toFixed(2)} kW (${report.singleUpsLoadPercent.toFixed(1)}% / 1 UPS ${electrical.upsUnitKva}kVA) · Pha max: ${report.maxPhaseUpsPercent.toFixed(1)}%</text>`
  );

  // Main feeder -> Stabilizer -> Busbar
  const centerX = Math.round(width / 2);
  lines.push(`<rect x="${centerX - 110}" y="84" width="220" height="44" rx="8" fill="#1E293B" stroke="#F59E0B" stroke-width="2"/>`);
  lines.push(`<text x="${centerX}" y="104" text-anchor="middle" fill="#FCD34D" font-size="12" font-weight="700">NGUỒN LƯỚI 3P-380V</text>`);
  lines.push(`<text x="${centerX}" y="120" text-anchor="middle" fill="#CBD5E1" font-size="10">MCCB Tổng ${electrical.mainBreakerAmps}A · ${escXml(electrical.panelDimensionsMm)}</text>`);
  lines.push(`<line x1="${centerX}" y1="128" x2="${centerX}" y2="162" stroke="#F59E0B" stroke-width="3"/>`);

  // Mains Busbar
  const mainsLeft = 60;
  const mainsRight = width - 60;
  lines.push(`<line x1="${mainsLeft}" y1="162" x2="${mainsRight}" y2="162" stroke="#F59E0B" stroke-width="5"/>`);
  lines.push(`<text x="${mainsLeft}" y="154" fill="#FBBF24" font-size="11" font-weight="700">THANH CÁI LƯỚI (MAINS BUS 3P+N+PE)</text>`);

  // Mains branch circuits
  const mSpacing = (mainsRight - mainsLeft) / Math.max(1, mainsCircuits.length);
  mainsCircuits.forEach((c, idx) => {
    const x = Math.round(mainsLeft + mSpacing * (idx + 0.5));
    const shortBreaker = c.breakerSpec.length > 17 ? `${c.breakerSpec.slice(0, 16)}…` : c.breakerSpec;
    lines.push(`<line x1="${x}" y1="162" x2="${x}" y2="210" stroke="#94A3B8" stroke-width="2"/>`);
    lines.push(`<rect x="${x - 62}" y="210" width="124" height="74" rx="6" fill="#17233B" stroke="#475569"/>`);
    lines.push(`<text x="${x}" y="228" text-anchor="middle" fill="#F8FAFC" font-size="11" font-weight="700">${escXml(c.breakerCode)} (${c.phase})</text>`);
    lines.push(`<text x="${x}" y="244" text-anchor="middle" fill="#FBBF24" font-size="9.5">${escXml(shortBreaker)}</text>`);
    lines.push(`<text x="${x}" y="259" text-anchor="middle" fill="#94A3B8" font-size="9.5">${escXml(c.toLabel.slice(0, 18))}</text>`);
    lines.push(`<text x="${x}" y="274" text-anchor="middle" fill="#38BDF8" font-size="9.5">${c.powerKw.toFixed(2)}kW · ${c.lengthMeters}m</text>`);
  });

  // Parallel UPS 1+1 Block (routed cleanly around the left edge of Mains circuits so no line crosses a breaker box!)
  lines.push(`<path d="M ${mainsLeft} 162 L 30 162 L 30 300 L ${centerX} 300 L ${centerX} 316" fill="none" stroke="#A855F7" stroke-width="2.5" stroke-dasharray="6,3"/>`);
  lines.push(`<rect x="${centerX - 180}" y="316" width="160" height="48" rx="8" fill="#2E1065" stroke="#A855F7" stroke-width="2"/>`);
  lines.push(`<text x="${centerX - 100}" y="337" text-anchor="middle" fill="#E9D5FF" font-size="11" font-weight="700">UPS #1 (${electrical.upsUnitKva} kVA)</text>`);
  lines.push(`<text x="${centerX - 100}" y="354" text-anchor="middle" fill="#C084FC" font-size="9.5">Online Double Conversion</text>`);

  lines.push(`<rect x="${centerX + 20}" y="316" width="160" height="48" rx="8" fill="#2E1065" stroke="#A855F7" stroke-width="2"/>`);
  lines.push(`<text x="${centerX + 100}" y="337" text-anchor="middle" fill="#E9D5FF" font-size="11" font-weight="700">UPS #2 (${electrical.upsUnitKva} kVA)</text>`);
  lines.push(`<text x="${centerX + 100}" y="354" text-anchor="middle" fill="#C084FC" font-size="9.5">Dự phòng song song N+1</text>`);

  lines.push(`<line x1="${centerX - 100}" y1="364" x2="${centerX - 100}" y2="394" stroke="#10B981" stroke-width="3"/>`);
  lines.push(`<line x1="${centerX + 100}" y1="364" x2="${centerX + 100}" y2="394" stroke="#10B981" stroke-width="3"/>`);

  // UPS Busbar
  lines.push(`<line x1="${mainsLeft}" y1="394" x2="${mainsRight}" y2="394" stroke="#10B981" stroke-width="5"/>`);
  lines.push(`<text x="${mainsLeft}" y="386" fill="#34D399" font-size="11" font-weight="700">THANH CÁI SAU UPS 1+1 (CRITICAL IT BUS · ${report.totalUpsKw.toFixed(2)} kW)</text>`);

  const uSpacing = (mainsRight - mainsLeft) / Math.max(1, upsCircuits.length);
  upsCircuits.forEach((c, idx) => {
    const x = Math.round(mainsLeft + uSpacing * (idx + 0.5));
    const strokeColor = c.fireResistant ? '#EF4444' : '#10B981';
    const shortBreaker = c.breakerSpec.length > 17 ? `${c.breakerSpec.slice(0, 16)}…` : c.breakerSpec;
    lines.push(`<line x1="${x}" y1="394" x2="${x}" y2="444" stroke="${strokeColor}" stroke-width="2"/>`);
    lines.push(`<rect x="${x - 62}" y="444" width="124" height="82" rx="6" fill="#0F2922" stroke="${strokeColor}"/>`);
    lines.push(`<text x="${x}" y="462" text-anchor="middle" fill="#F8FAFC" font-size="11" font-weight="700">${escXml(c.breakerCode)} (${c.phase})</text>`);
    lines.push(`<text x="${x}" y="478" text-anchor="middle" fill="#6EE7B7" font-size="9.5">${escXml(shortBreaker)}</text>`);
    lines.push(`<text x="${x}" y="493" text-anchor="middle" fill="#CBD5E1" font-size="9.5">${escXml(c.toLabel.slice(0, 18))}</text>`);
    lines.push(`<text x="${x}" y="508" text-anchor="middle" fill="#38BDF8" font-size="9.5">${c.powerKw.toFixed(2)}kW · ${escXml(c.cableSpec.slice(0, 14))}</text>`);
    lines.push(`<text x="${x}" y="520" text-anchor="middle" fill="#94A3B8" font-size="9">${c.lengthMeters}m</text>`);
  });

  // Grounding bar
  lines.push(`<rect x="${mainsLeft}" y="566" width="${mainsRight - mainsLeft}" height="44" rx="8" fill="#0C1B2E" stroke="#0EA5E9"/>`);
  lines.push(
    `<text x="${centerX}" y="586" text-anchor="middle" fill="#38BDF8" font-size="11" font-weight="700">HỆ THỐNG TIẾP ĐỊA AN TOÀN (PE ≤ 4Ω) &amp; ĐẲNG THẾ SÀN NÂNG</text>`
  );
  lines.push(
    `<text x="${centerX}" y="602" text-anchor="middle" fill="#94A3B8" font-size="10">Cáp chính Cu/XLPE · Tổng chiều dài cáp: ${report.totalCableRawM.toFixed(1)} m · Xuất tự động bởi KUBO Studio</text>`
  );

  lines.push(`</svg>`);
  return lines.join('\n');
}

/**
 * Generates an Auto Network & Optical Topology SVG directly from Racks, Zones, ODF & Site Devices.
 */
export function generateNetworkTopologySvg(project: KuboProject): string {
  const site = project.site;
  const zones = (site?.zones ?? []).filter((z) => z.phase !== 'demolish');
  const devices = (site?.devices ?? []).filter((d) => d.phase !== 'demolish');
  const colCount = Math.max(3, Math.min(8, zones.length || 3));
  const width = Math.max(920, colCount * 170 + 100);
  const height = 560;
  const cx = Math.round(width / 2);

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="background:#0B1220;font-family:Inter,Arial,sans-serif">`
  );

  lines.push(`<rect x="16" y="14" width="${width - 32}" height="50" rx="10" fill="#111C31" stroke="#334155"/>`);
  lines.push(`<text x="32" y="37" fill="#F8FAFC" font-size="15" font-weight="700">SƠ ĐỒ TOPOLOGY MẠNG TRUYỀN DẪN QUANG &amp; ELV — ${escXml(project.name)}</text>`);
  lines.push(`<text x="32" y="54" fill="#94A3B8" font-size="11">${zones.length} phân khu · ${devices.length} thiết bị hiện trường · ${(site?.routes ?? []).length} tuyến cáp truyền dẫn</text>`);

  // Core layer (Server Room / Core Switch / ODF)
  lines.push(`<rect x="${cx - 185}" y="86" width="370" height="72" rx="10" fill="#172554" stroke="#38BDF8" stroke-width="2"/>`);
  lines.push(`<text x="${cx}" y="110" text-anchor="middle" fill="#F8FAFC" font-size="13" font-weight="700">PHÒNG MÁY CHỦ TRUNG TÂM (CORE LAYER)</text>`);
  lines.push(`<text x="${cx}" y="129" text-anchor="middle" fill="#7DD3FC" font-size="10.5">Core Switch 10G SFP+ · ODF 96FO · NVR 128CH · UPS 1+1</text>`);
  lines.push(`<text x="${cx}" y="146" text-anchor="middle" fill="#94A3B8" font-size="9.5">VLANs: ${(project.enterprise?.vlanPlans ?? []).map((v) => `VLAN ${v.vlanId}`).join(', ') || 'Mặc định'}</text>`);

  // Distribution / Zone nodes
  const targetZones =
    zones.length > 0
      ? zones.slice(0, 8)
      : [
          { id: 'default-1', code: 'KHU-A', name: 'Phân khu 1' },
          { id: 'default-2', code: 'KHU-B', name: 'Phân khu 2' },
          { id: 'default-3', code: 'KHU-C', name: 'Phân khu 3' },
        ];

  const leftPad = 60;
  const usableW = width - leftPad * 2;
  const stepX = usableW / targetZones.length;

  targetZones.forEach((zone, idx) => {
    const zx = Math.round(leftPad + stepX * (idx + 0.5));
    const zoneDevs = devices.filter((d) => d.zoneId === zone.id);
    const camCount = zoneDevs.filter((d) => d.type.includes('camera')).length;
    const sensorCount = zoneDevs.filter((d) => d.type.includes('sensor') || d.type.includes('rfid')).length;

    // Fiber link from core to zone
    lines.push(`<path d="M ${cx} 158 C ${cx} 210, ${zx} 200, ${zx} 254" fill="none" stroke="#F59E0B" stroke-width="2.5"/>`);
    lines.push(`<text x="${Math.round((cx + zx) / 2)}" y="212" text-anchor="middle" fill="#FBBF24" font-size="9">FO SM</text>`);

    // Zone Rack / Access Switch
    lines.push(`<rect x="${zx - 72}" y="254" width="144" height="72" rx="8" fill="#1E293B" stroke="#0EA5E9" stroke-width="1.5"/>`);
    lines.push(`<text x="${zx}" y="276" text-anchor="middle" fill="#F8FAFC" font-size="11.5" font-weight="700">${escXml(zone.code)}</text>`);
    lines.push(`<text x="${zx}" y="292" text-anchor="middle" fill="#94A3B8" font-size="9.5">${escXml(zone.name.slice(0, 20))}</text>`);
    lines.push(`<text x="${zx}" y="311" text-anchor="middle" fill="#38BDF8" font-size="9.5">Rack PoE + ODF nhánh</text>`);

    // Edge endpoints
    lines.push(`<line x1="${zx}" y1="326" x2="${zx}" y2="386" stroke="#10B981" stroke-width="2" stroke-dasharray="4,3"/>`);
    lines.push(`<rect x="${zx - 68}" y="386" width="136" height="86" rx="8" fill="#0F2922" stroke="#10B981"/>`);
    lines.push(`<text x="${zx}" y="408" text-anchor="middle" fill="#A7F3D0" font-size="10.5" font-weight="700">THIẾT BỊ BIÊN (${zoneDevs.length})</text>`);
    lines.push(`<text x="${zx}" y="428" text-anchor="middle" fill="#CBD5E1" font-size="10">Camera IP: ${camCount}</text>`);
    lines.push(`<text x="${zx}" y="445" text-anchor="middle" fill="#CBD5E1" font-size="10">Cảm biến / RFID: ${sensorCount}</text>`);
    lines.push(`<text x="${zx}" y="462" text-anchor="middle" fill="#6EE7B7" font-size="9">CAT6 PoE / RS485</text>`);
  });

  // Legend
  lines.push(`<rect x="24" y="502" width="${width - 48}" height="38" rx="8" fill="#111C31" stroke="#334155"/>`);
  lines.push(`<line x1="42" y1="521" x2="72" y2="521" stroke="#F59E0B" stroke-width="3"/>`);
  lines.push(`<text x="80" y="525" fill="#CBD5E1" font-size="10.5">Cáp quang Singlemode (Trục chính &amp; Nhánh)</text>`);
  lines.push(`<line x1="340" y1="521" x2="370" y2="521" stroke="#10B981" stroke-width="2" stroke-dasharray="4,3"/>`);
  lines.push(`<text x="378" y="525" fill="#CBD5E1" font-size="10.5">Cáp đồng CAT6 PoE / Tín hiệu điều khiển (≤ 90m)</text>`);

  lines.push(`</svg>`);
  return lines.join('\n');
}
