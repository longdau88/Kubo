import { describe, expect, it } from 'vitest';
import * as XLSX from '@e965/xlsx';
import { createSampleApartmentProject } from '../schema/kuboSchema';
import {
  buildMaterialTakeoffPrintHtml,
  calculateMaterialTakeoff,
  exportMaterialTakeoffToCSV,
  exportMaterialTakeoffToExcelXml,
  exportMaterialTakeoffToJSON,
  exportMaterialTakeoffToXlsx,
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

  it('exports a real XLSX workbook containing only the provided material items', () => {
    const project = createSampleApartmentProject();
    const fullSummary = calculateMaterialTakeoff(project);
    const selectedItem = fullSummary.items[0];
    const selectedSummary = {
      ...fullSummary,
      items: [selectedItem],
      totalEstimatedCost: selectedItem.totalPrice,
    };

    const workbookBytes = exportMaterialTakeoffToXlsx(selectedSummary);
    const workbook = XLSX.read(workbookBytes, { type: 'array' });
    expect(workbook.SheetNames).toEqual(['Vat_Tu_Thi_Cong', 'Du_Toan_BOQ']);

    const rows = XLSX.utils.sheet_to_json<Array<string | number>>(
      workbook.Sheets.Vat_Tu_Thi_Cong!,
      { header: 1 }
    );
    expect(rows[5]).toContain(selectedItem.name);
    expect(rows.filter((row) => row.includes(selectedItem.name))).toHaveLength(1);
    expect(rows.at(-1)).toContain(selectedItem.totalPrice);
  });

  it('keeps cable-tray straight joints as pieces and counts tray runs in 3m sticks consistently', () => {
    const project = createSampleApartmentProject();
    project.floors[0].cableTrays = [
      {
        id: 'tray-long',
        type: 'power_trunk',
        typeName: 'Máng cáp động lực',
        name: 'Máng cáp động lực #1',
        points: [
          { x: 0, y: 0 },
          { x: 6.5, y: 0 },
        ],
        width: 0.2,
        height: 0.1,
        elevation: 2.4,
        color: '#F59E0B',
        unitPricePerMeter: 200000,
        phase: 'new',
      },
    ];

    const summary = calculateMaterialTakeoff(project, { wastePercent: 5 });
    const trayRun = summary.items.find(
      (item) => item.group === 'mep_tray' && item.unit === 'cây (3m)'
    );
    const straightJoints = summary.items.find(
      (item) => item.group === 'mep_tray' && item.name.startsWith('Nối thẳng')
    );

    expect(trayRun).toBeDefined();
    expect(trayRun!.netQuantity).toBeCloseTo(6.5 / 3, 2);
    expect(trayRun!.orderQuantity).toBeGreaterThanOrEqual(trayRun!.netQuantity);
    expect(trayRun!.unitPrice).toBe(600000);

    expect(straightJoints).toBeDefined();
    expect(straightJoints!.unit).toBe('cái');
    expect(straightJoints!.netQuantity).toBe(2);
    expect(straightJoints!.orderQuantity).toBe(2);
  });
});
