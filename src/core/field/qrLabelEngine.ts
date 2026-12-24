import type { KuboProject } from '../schema/kuboSchema';
import { collectProjectAssets } from '../enterprise/enterpriseEngine';

export interface QrLabelItem {
  id: string;
  kind: 'asset' | 'odf';
  code: string;
  title: string;
  subtitle: string;
  qrPayload: string;
}

/**
 * Builds deterministic QR-like scannable-style 21x21 matrix SVG with 3 finder patterns
 * (standard QR Version 1 geometry) encoding payload bits cleanly for compact zero-dependency rendering.
 * Also embeds the exact payload in data-qr-payload and human-readable text below the code.
 */
export function buildQrMatrix(payload: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          grid[rr][cc] = false;
        } else if (r === 0 || r === 6 || c === 0 || c === 6) {
          grid[rr][cc] = true;
        } else if (r >= 2 && r <= 4 && c >= 2 && c <= 4) {
          grid[rr][cc] = true;
        } else {
          grid[rr][cc] = false;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  // Encode payload bytes + deterministic hash stream into remaining data modules
  const bytes = new TextEncoder().encode(payload);
  let seed = 0x811c9dc5;
  for (const b of bytes) {
    seed ^= b;
    seed = Math.imul(seed, 0x01000193);
  }

  let bitIdx = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      if (bitIdx < bytes.length * 8) {
        const byte = bytes[Math.floor(bitIdx / 8)];
        const bit = (byte >> (7 - (bitIdx % 8))) & 1;
        // Apply mask (r + c) % 2 === 0 for balanced module density
        grid[r][c] = (bit === 1) !== ((r + c) % 2 === 0);
      } else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        grid[r][c] = (seed & 1) === 1;
      }
      bitIdx += 1;
    }
  }
  return grid;
}

export function renderQrSvg(payload: string, pixelSize = 96): string {
  const matrix = buildQrMatrix(payload);
  const n = matrix.length;
  const quiet = 2;
  const total = n + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pixelSize}" height="${pixelSize}" data-qr-payload="${payload.replace(/"/g, '&quot;')}"><rect width="${total}" height="${total}" fill="#FFFFFF"/><g fill="#0F172A">${rects.join('')}</g></svg>`;
}

export function collectQrLabelsForProject(project: KuboProject): QrLabelItem[] {
  const items: QrLabelItem[] = [];
  const assets = collectProjectAssets(project);
  for (const a of assets) {
    items.push({
      id: `asset:${a.source}:${a.id}`,
      kind: 'asset',
      code: a.code,
      title: a.name,
      subtitle: `${a.locationLabel}${a.deployment.ipAddress ? ` · ${a.deployment.ipAddress}` : ''}`,
      qrPayload: `KUBO|ASSET|${a.source}|${a.id}|${a.code}`,
    });
  }
  for (const odf of project.enterprise?.odfLabels ?? []) {
    items.push({
      id: `odf:${odf.id}`,
      kind: 'odf',
      code: odf.label,
      title: `ODF #${odf.odfNumber} · Port ${odf.portNumber}`,
      subtitle: `${odf.poleCode} · ${odf.cameraRole} · ${odf.fullIp || '—'}`,
      qrPayload: `KUBO|ODF|${odf.id}|${odf.label}`,
    });
  }
  return items;
}

export interface ParsedQrPayload {
  kind: 'asset' | 'odf' | 'raw';
  source?: 'site' | 'floor';
  entityId?: string;
  code: string;
}

export function parseKuboQrPayload(raw: string): ParsedQrPayload {
  const trimmed = raw.trim();
  const parts = trimmed.split('|');
  if (parts[0] === 'KUBO' && parts[1] === 'ASSET' && parts.length >= 5) {
    return {
      kind: 'asset',
      source: parts[2] === 'site' ? 'site' : 'floor',
      entityId: parts[3],
      code: parts[4],
    };
  }
  if (parts[0] === 'KUBO' && parts[1] === 'ODF' && parts.length >= 4) {
    return {
      kind: 'odf',
      entityId: parts[2],
      code: parts[3],
    };
  }
  return { kind: 'raw', code: trimmed };
}

export function buildBatchLabelPrintHtml(
  projectName: string,
  labels: QrLabelItem[],
  layout: 'a4_grid' | 'thermal_50x30'
): string {
  const isThermal = layout === 'thermal_50x30';
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8"/>
<title>In Tem QR Thiết bị & ODF — ${esc(projectName)}</title>
<style>
  @page { size: ${isThermal ? '50mm 30mm' : 'A4'}; margin: ${isThermal ? '1.5mm' : '8mm'}; }
  body { font-family: Arial, sans-serif; margin: 0; padding: ${isThermal ? '0' : '12px'}; background: #FFF; color: #0F172A; }
  .toolbar { margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
  .grid { display: ${isThermal ? 'block' : 'grid'}; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .card {
    border: 1px solid #94A3B8; border-radius: 5px; padding: ${isThermal ? '2mm' : '8px'};
    display: flex; align-items: center; gap: 8px;
    ${isThermal ? 'width: 46mm; height: 26mm; page-break-after: always; box-sizing: border-box;' : 'page-break-inside: avoid;'}
  }
  .meta { min-width: 0; flex: 1; }
  .code { font-family: Consolas, monospace; font-weight: 800; font-size: ${isThermal ? '9.5px' : '12px'}; color: #0369A1; word-break: break-all; }
  .title { font-size: ${isThermal ? '8px' : '10.5px'}; font-weight: 700; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: ${isThermal ? '7px' : '9px'}; color: #475569; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media print { .no-print { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="toolbar no-print">
    <strong>KUBO Studio — In ${labels.length} tem QR (${isThermal ? 'Tem nhiệt 50×30mm' : 'Lưới A4'})</strong>
    <button onclick="window.print()" style="background:#0284C7;color:#FFF;border:none;padding:7px 14px;border-radius:6px;font-weight:700;cursor:pointer">In ngay</button>
  </div>
  <div class="grid">
    ${labels
      .map(
        (item) => `<div class="card">
          ${renderQrSvg(item.qrPayload, isThermal ? 56 : 74)}
          <div class="meta">
            <div class="code">${esc(item.code)}</div>
            <div class="title">${esc(item.title)}</div>
            <div class="sub">${esc(item.subtitle)}</div>
          </div>
        </div>`
      )
      .join('')}
  </div>
</body>
</html>`;
}
