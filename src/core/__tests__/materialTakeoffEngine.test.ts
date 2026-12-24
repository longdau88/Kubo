import { describe, expect, it } from 'vitest';
import { createSampleApartmentProject } from '../schema/kuboSchema';
import {
  buildMaterialTakeoffPrintHtml,
  calculateMaterialTakeoff,
  exportMaterialTakeoffToCSV,
  exportMaterialTakeoffToExcelXml,
  exportMaterialTakeoffToJSON,
} from '../boq/materialTakeoffEngine';

describe('Material Takeoff (BOM) & Export Engine', () => {
  it('computes purchasable construction materials with wastage and positive cost', () => {
    const project = createSampleApartmentProject();
    const summary5 = calculateMaterialTakeoff(project, { wastePercent: 5 });
    const summary15 = calculateMaterialTakeoff(project, { wastePercent: 15 });

    expect(summary5.items.length).toBeGreaterThan(3);
    expect(summary5.groupTotals.length).toBeGreaterThan(1);
    expect(summary5.totalEstimatedCost).toBeGreaterThan(0);
    expect(summary15.totalEstimatedCost).toBeGreaterThanOrEqual(summary5.totalEstimatedCost);

    for (const item of summary5.items) {
      expect(item.orderQuantity).toBeGreaterThanOrEqual(item.netQuantity);
      expect(item.totalPrice).toBe(Math.round(item.orderQuantity * item.unitPrice));
    }
  });

  it('exports valid CSV, multi-sheet Excel XML, JSON, and printable HTML reports', () => {
    const project = createSampleApartmentProject();
    const summary = calculateMaterialTakeoff(project, { wastePercent: 8 });

    const csv = exportMaterialTakeoffToCSV(summary);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Mã vật tư');
    expect(csv).toContain('TỔNG CỘNG VẬT TƯ DỰ KIẾN');

    const xls = exportMaterialTakeoffToExcelXml(summary);
    expect(xls).toContain('<?mso-application progid="Excel.Sheet"?>');
    expect(xls).toContain('ss:Name="Vat_Tu_Thi_Cong"');
    expect(xls).toContain('ss:Name="Du_Toan_BOQ"');

    const json = exportMaterialTakeoffToJSON(summary);
    const parsed = JSON.parse(json) as { items: unknown[]; totalEstimatedCost: number };
    expect(parsed.items.length).toBe(summary.items.length);
    expect(parsed.totalEstimatedCost).toBe(summary.totalEstimatedCost);

    const html = buildMaterialTakeoffPrintHtml(summary);
    expect(html).toContain('BẢNG THỐNG KÊ KHỐI LƯỢNG VẬT TƯ THI CÔNG');
    expect(html).toContain('Người lập bảng');
  });
});
