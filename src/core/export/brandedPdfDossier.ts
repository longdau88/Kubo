import type { FloorLevel, KuboProject } from '../schema/kuboSchema';
import { calculateFloorsBOQ } from '../boq/boqEngine';
import { calculateSiteBOQ } from '../site/siteInfraCatalog';
import { generateElectricalSldSvg } from '../analysis/topologyBudgetEngine';
import { runPreHandoverAudit } from '../analysis/copilotEngine';

export interface BrandedDossierOptions {
  companyName: string;
  companySubtitle: string;
  documentCode: string;
  preparedBy: string;
  approvedBy: string;
  include2DPlan: boolean;
  includeElevation: boolean;
  include3DSnapshot: boolean;
  includeBoq: boolean;
  includeRackAndCocq: boolean;
  includeSld: boolean;
  snapshot3DDataUrl?: string | null;
}

function esc(s: string | undefined | null): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatVnd(n: number): string {
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

/**
 * Generates an architectural 2D Floor Plan SVG with dimensions for PDF printing.
 */
export function generateFloorPlan2DSvg(floor: FloorLevel): string {
  const pts: Array<{ x: number; y: number }> = [];
  for (const w of floor.walls) {
    pts.push(w.start, w.end);
  }
  for (const f of floor.furniture ?? []) {
    pts.push(f.position);
  }
  if (pts.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 220" width="100%" height="200"><rect width="600" height="220" fill="#F8FAFC" stroke="#CBD5E1"/><text x="300" y="115" text-anchor="middle" fill="#64748B" font-size="13">Chưa có tường mặt bằng trên ${esc(floor.name)}</text></svg>`;
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const pad = 1.4;
  minX -= pad;
  maxX += pad;
  minY -= pad;
  maxY += pad;
  const spanX = Math.max(2, maxX - minX);
  const spanY = Math.max(2, maxY - minY);
  const svgW = 760;
  const svgH = Math.max(280, Math.min(440, Math.round((spanY / spanX) * svgW)));
  const scale = Math.min((svgW - 40) / spanX, (svgH - 40) / spanY);
  const ox = (svgW - spanX * scale) / 2 - minX * scale;
  const oy = (svgH - spanY * scale) / 2 - minY * scale;
  const tx = (x: number) => (ox + x * scale).toFixed(1);
  const ty = (y: number) => (oy + y * scale).toFixed(1);

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:6px">`
  );

  // Rooms
  for (const r of floor.rooms) {
    if (r.polygon.length < 3) continue;
    const d = r.polygon.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ');
    out.push(`<polygon points="${d}" fill="#F1F5F9" stroke="none"/>`);
  }

  // Cable trays
  for (const t of floor.cableTrays ?? []) {
    if (t.points.length < 2) continue;
    const d = t.points.map((p) => `${tx(p.x)},${ty(p.y)}`).join(' ');
    out.push(`<polyline points="${d}" fill="none" stroke="#0284C7" stroke-width="2.5" stroke-dasharray="6,3"/>`);
  }

  // Furniture / Racks
  for (const f of floor.furniture ?? []) {
    const fw = Math.max(4, f.width * scale);
    const fd = Math.max(4, f.depth * scale);
    const deg = (f.rotation * 180) / Math.PI;
    out.push(
      `<g transform="translate(${tx(f.position.x)},${ty(f.position.y)}) rotate(${deg.toFixed(1)})"><rect x="${(-fw / 2).toFixed(1)}" y="${(-fd / 2).toFixed(1)}" width="${fw.toFixed(1)}" height="${fd.toFixed(1)}" fill="#E2E8F0" stroke="#475569" stroke-width="1"/></g>`
    );
  }

  // Walls + dimensions
  for (const w of floor.walls) {
    const stroke = w.phase === 'demolish' ? '#E11D48' : w.phase === 'new' ? '#0F172A' : '#334155';
    const sw = Math.max(2.5, w.thickness * scale);
    out.push(
      `<line x1="${tx(w.start.x)}" y1="${ty(w.start.y)}" x2="${tx(w.end.x)}" y2="${ty(w.end.y)}" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" stroke-linecap="square"/>`
    );
    const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
    if (len >= 0.8) {
      const mx = (w.start.x + w.end.x) / 2;
      const my = (w.start.y + w.end.y) / 2;
      out.push(
        `<text x="${tx(mx)}" y="${(Number(ty(my)) - 5).toFixed(1)}" text-anchor="middle" fill="#0369A1" font-size="9" font-family="monospace" font-weight="700">${len.toFixed(2)}m</text>`
      );
    }
  }

  out.push(`</svg>`);
  return out.join('\n');
}

/**
 * Generates an automatic Architectural Elevation / Section View (Mặt cắt đứng) across all floors.
 */
export function generateElevationSectionSvg(project: KuboProject): string {
  const totalHeight = Math.max(
    3,
    project.floors.reduce((s, f) => s + f.defaultCeilingHeight, 0)
  );
  let minX = Infinity;
  let maxX = -Infinity;
  for (const fl of project.floors) {
    for (const w of fl.walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 10;
  }
  const spanX = Math.max(4, maxX - minX);
  const svgW = 760;
  const svgH = 260;
  const padL = 70;
  const padR = 40;
  const padT = 26;
  const padB = 34;
  const scaleX = (svgW - padL - padR) / spanX;
  const scaleZ = (svgH - padT - padB) / (totalHeight + 0.6);
  const mapX = (x: number) => (padL + (x - minX) * scaleX).toFixed(1);
  const mapZ = (z: number) => (svgH - padB - z * scaleZ).toFixed(1);

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" style="background:#FFFFFF;border:1px solid #CBD5E1;border-radius:6px;font-family:Inter,Arial,sans-serif">`
  );
  // Ground line
  out.push(`<line x1="20" y1="${mapZ(0)}" x2="${svgW - 20}" y2="${mapZ(0)}" stroke="#0F172A" stroke-width="2"/>`);

  for (const fl of project.floors) {
    const z0 = fl.elevation;
    const z1 = fl.elevation + fl.defaultCeilingHeight;
    // Floor slab line + elevation tag
    out.push(`<line x1="${padL}" y1="${mapZ(z0)}" x2="${svgW - padR}" y2="${mapZ(z0)}" stroke="#64748B" stroke-width="1.5" stroke-dasharray="5,3"/>`);
    out.push(`<text x="14" y="${Number(mapZ(z0)) + 3}" fill="#0F172A" font-size="9.5" font-weight="700">+${z0.toFixed(2)}m</text>`);
    out.push(`<text x="${svgW - padR + 4}" y="${Number(mapZ((z0 + z1) / 2))}" fill="#475569" font-size="9">${esc(fl.name.slice(0, 10))}</text>`);

    // Walls projected in elevation
    for (const w of fl.walls) {
      const x1 = Number(mapX(Math.min(w.start.x, w.end.x)));
      const x2 = Number(mapX(Math.max(w.start.x, w.end.x)));
      const yTop = Number(mapZ(z0 + w.height));
      const yBot = Number(mapZ(z0));
      out.push(
        `<rect x="${x1.toFixed(1)}" y="${yTop.toFixed(1)}" width="${Math.max(2, x2 - x1).toFixed(1)}" height="${Math.max(2, yBot - yTop).toFixed(1)}" fill="#F8FAFC" fill-opacity="0.55" stroke="#334155" stroke-width="1.2"/>`
      );
    }

    // Cable tray elevation line
    for (const t of fl.cableTrays ?? []) {
      const yTray = mapZ(z0 + t.elevation);
      out.push(`<line x1="${padL + 10}" y1="${yTray}" x2="${svgW - padR - 10}" y2="${yTray}" stroke="#0284C7" stroke-width="2" stroke-dasharray="4,2"/>`);
    }

    // Top ceiling line
    out.push(`<line x1="${padL}" y1="${mapZ(z1)}" x2="${svgW - padR}" y2="${mapZ(z1)}" stroke="#0F172A" stroke-width="1.5"/>`);
  }
  out.push(`<text x="14" y="${Number(mapZ(totalHeight)) + 3}" fill="#0284C7" font-size="9.5" font-weight="700">+${totalHeight.toFixed(2)}m</text>`);
  out.push(`<text x="${svgW / 2}" y="${svgH - 8}" text-anchor="middle" fill="#64748B" font-size="10">MẶT CẮT ĐỨNG TỰ ĐỘNG (A-A) · Bề rộng công trình: ${spanX.toFixed(2)} m · Tổng chiều cao: ${totalHeight.toFixed(2)} m</text>`);
  out.push(`</svg>`);
  return out.join('\n');
}

/**
 * Builds a complete, branded print-to-PDF HTML Technical Dossier ready for window.print().
 */
export function buildBrandedPdfDossierHtml(
  project: KuboProject,
  activeFloorIndex: number,
  options: BrandedDossierOptions
): string {
  const floor = project.floors[activeFloorIndex] ?? project.floors[0];
  const bldBoq = calculateFloorsBOQ(project.floors, project.materials, 'all');
  const siteBoq = project.site ? calculateSiteBOQ(project.site, 'all') : null;
  const grandTotal = bldBoq.grandTotal + (siteBoq?.grandTotalVnd ?? 0);
  const audit = runPreHandoverAudit(project);
  const today = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());

  const boqRows = [
    ...bldBoq.lineItems.map((i) => ({
      code: i.code,
      name: i.name,
      unit: i.unit,
      qty: i.quantity,
      unitPrice: i.unitPrice,
      total: i.totalPrice,
    })),
    ...(siteBoq?.deviceRows ?? []).map((i) => ({
      code: i.type.toUpperCase(),
      name: i.name,
      unit: 'bộ',
      qty: i.quantity,
      unitPrice: i.unitPrice,
      total: i.totalPrice,
    })),
    ...(siteBoq?.cableRows ?? []).map((i) => ({
      code: i.type.toUpperCase(),
      name: i.name,
      unit: 'm',
      qty: i.billableLengthMeters,
      unitPrice: i.unitPricePerMeter,
      total: i.totalPrice,
    })),
  ];

  const rackRows = (project.enterprise?.rackLayouts ?? []).flatMap((rack) =>
    rack.slots.map((s) => ({
      rackName: rack.name,
      uRange: `U${s.uStart}–U${s.uStart + s.uHeight - 1}`,
      hostname: s.hostname,
      deviceName: s.deviceName,
      model: s.model,
      ip: s.ip || '—',
    }))
  );

  const cocqRows = project.enterprise?.inspectionItems ?? [];

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8"/>
<title>Hồ sơ Kỹ thuật & Dự toán — ${esc(project.name)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0F172A; margin: 0; padding: 18px; background: #FFF; font-size: 11.5px; line-height: 1.45; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0284C7; padding-bottom: 12px; margin-bottom: 16px; }
  .brand h1 { margin: 0; font-size: 18px; color: #0369A1; letter-spacing: 0.3px; }
  .brand p { margin: 3px 0 0; color: #475569; font-size: 11px; }
  .doc-meta { text-align: right; font-size: 11px; color: #334155; }
  .doc-meta strong { color: #0F172A; }
  .title-box { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 12px 16px; margin-bottom: 16px; }
  .title-box h2 { margin: 0 0 6px; font-size: 16px; color: #0F172A; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; font-size: 11px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi { border: 1px solid #CBD5E1; border-radius: 8px; padding: 10px; background: #FFF; }
  .kpi .lbl { font-size: 10px; color: #64748B; text-transform: uppercase; font-weight: 700; }
  .kpi .val { font-size: 15px; font-weight: 800; color: #0369A1; margin-top: 3px; }
  h3 { font-size: 13px; color: #0369A1; border-left: 4px solid #0284C7; padding-left: 8px; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10.5px; }
  th, td { border: 1px solid #CBD5E1; padding: 5px 7px; text-align: left; }
  th { background: #F1F5F9; font-weight: 700; color: #1E293B; }
  .num { text-align: right; font-family: Consolas, monospace; }
  .total-row { background: #E0F2FE; font-weight: 800; }
  .snap-img { width: 100%; max-height: 320px; object-fit: contain; border: 1px solid #CBD5E1; border-radius: 6px; background: #0F172A; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 28px; page-break-inside: avoid; }
  .sig-box { border: 1px dashed #94A3B8; border-radius: 8px; padding: 12px; text-align: center; min-height: 100px; }
  .sig-box .role { font-weight: 700; font-size: 11.5px; margin-bottom: 4px; }
  .sig-box .name { margin-top: 52px; font-weight: 700; }
  .page-break { page-break-before: always; }
  @media print { .no-print { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:14px;display:flex;justify-content:flex-end;gap:8px">
    <button onclick="window.print()" style="background:#0284C7;color:#FFF;border:none;padding:8px 16px;border-radius:6px;font-weight:700;cursor:pointer">In / Lưu thành PDF</button>
  </div>
  <div class="header">
    <div class="brand">
      <h1>${esc(options.companyName)}</h1>
      <p>${esc(options.companySubtitle)}</p>
    </div>
    <div class="doc-meta">
      <div>Mã hồ sơ: <strong>${esc(options.documentCode)}</strong></div>
      <div>Ngày lập: <strong>${today}</strong></div>
      <div>Điểm sẵn sàng nghiệm thu: <strong>${audit.readinessScore}/100</strong></div>
    </div>
  </div>

  <div class="title-box">
    <h2>HỒ SƠ KHẢO SÁT 3D, DỰ TOÁN (BOQ) &amp; KỸ THUẬT TRIỂN KHAI</h2>
    <div class="meta-grid">
      <div><strong>Công trình:</strong> ${esc(project.name)}</div>
      <div><strong>Chủ đầu tư:</strong> ${esc(project.clientName)}</div>
      <div><strong>Địa chỉ:</strong> ${esc(project.address)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="lbl">Tổng dự toán</div><div class="val">${formatVnd(grandTotal)}</div></div>
    <div class="kpi"><div class="lbl">Diện tích sàn</div><div class="val">${bldBoq.totalFloorArea.toFixed(1)} m²</div></div>
    <div class="kpi"><div class="lbl">Số tầng / Phân khu</div><div class="val">${project.floors.length} tầng · ${project.site?.zones.length ?? 0} khu</div></div>
    <div class="kpi"><div class="lbl">Thiết bị ELV / MEP</div><div class="val">${(project.site?.devices.length ?? 0) + bldBoq.furnitureCount} thiết bị</div></div>
  </div>

  ${
    options.include2DPlan && floor
      ? `<h3>1. Mặt bằng 2D hiện trạng / thiết kế (${esc(floor.name)})</h3>${generateFloorPlan2DSvg(floor)}`
      : ''
  }

  ${
    options.includeElevation
      ? `<h3>2. Mặt cắt đứng tự động toàn công trình</h3>${generateElevationSectionSvg(project)}`
      : ''
  }

  ${
    options.include3DSnapshot && options.snapshot3DDataUrl
      ? `<h3>3. Phối cảnh Mô hình 3D trực quan</h3><img class="snap-img" src="${options.snapshot3DDataUrl}" alt="3D Snapshot"/>`
      : ''
  }

  ${
    options.includeBoq
      ? `<div class="page-break"></div>
      <h3>4. Bảng Bóc tách Khối lượng &amp; Dự toán (BOQ)</h3>
      <table>
        <thead><tr><th>Mã</th><th>Hạng mục / Vật tư</th><th>ĐVT</th><th class="num">Khối lượng</th><th class="num">Đơn giá</th><th class="num">Thành tiền (VNĐ)</th></tr></thead>
        <tbody>
          ${boqRows
            .map(
              (r) =>
                `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.unit)}</td><td class="num">${r.qty.toFixed(2)}</td><td class="num">${r.unitPrice.toLocaleString('vi-VN')}</td><td class="num">${Math.round(r.total).toLocaleString('vi-VN')}</td></tr>`
            )
            .join('')}
          <tr class="total-row"><td colspan="5">TỔNG CỘNG DỰ TOÁN</td><td class="num">${formatVnd(grandTotal)}</td></tr>
        </tbody>
      </table>`
      : ''
  }

  ${
    options.includeSld && project.electrical
      ? `<h3>5. Sơ đồ nguyên lý Tủ điện (SLD)</h3>${generateElectricalSldSvg(project.name, project.electrical)}`
      : ''
  }

  ${
    options.includeRackAndCocq && (rackRows.length > 0 || cocqRows.length > 0)
      ? `<h3>6. Bố trí Tủ Rack &amp; Kiểm định CO/CQ</h3>
      ${
        rackRows.length > 0
          ? `<table><thead><tr><th>Tủ Rack</th><th>Vị trí U</th><th>Hostname</th><th>Thiết bị</th><th>Model</th><th>IP</th></tr></thead><tbody>${rackRows
              .map(
                (r) =>
                  `<tr><td>${esc(r.rackName)}</td><td>${esc(r.uRange)}</td><td>${esc(r.hostname)}</td><td>${esc(r.deviceName)}</td><td>${esc(r.model)}</td><td>${esc(r.ip)}</td></tr>`
              )
              .join('')}</tbody></table>`
          : ''
      }
      ${
        cocqRows.length > 0
          ? `<table style="margin-top:10px"><thead><tr><th>Mục HĐ</th><th>Tên thiết bị</th><th>Model / Hãng</th><th class="num">SL</th><th>Số CO</th><th>CQ</th></tr></thead><tbody>${cocqRows
              .map(
                (c) =>
                  `<tr><td>${esc(c.contractItem)}</td><td>${esc(c.equipmentName)}</td><td>${esc(c.model)}</td><td class="num">${c.actualQty}/${c.contractQty}</td><td>${esc(c.coNumber || '—')}</td><td>${c.cqStatus === 'ok' ? 'Đạt' : 'Thiếu'}</td></tr>`
              )
              .join('')}</tbody></table>`
          : ''
      }`
      : ''
  }

  <div class="signatures">
    <div class="sig-box">
      <div class="role">ĐẠI DIỆN ĐƠN VỊ KHẢO SÁT / NHÀ THẦU</div>
      <div>(Ký, ghi rõ họ tên và đóng dấu)</div>
      <div class="name">${esc(options.preparedBy)}</div>
    </div>
    <div class="sig-box">
      <div class="role">ĐẠI DIỆN CHỦ ĐẦU TƯ / TƯ VẤN GIÁM SÁT</div>
      <div>(Xác nhận khối lượng &amp; phương án kỹ thuật)</div>
      <div class="name">${esc(options.approvedBy)}</div>
    </div>
  </div>
</body>
</html>`;
}
