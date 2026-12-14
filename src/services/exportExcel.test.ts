import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildExcelWorkbookBuffer, normalizeExcelSheetName } from './exportService';

test('normalizeExcelSheetName strips forbidden Excel characters and enforces 31-char limit', () => {
  assert.equal(
    normalizeExcelSheetName('Rekap: PPN / [PKP]*?'),
    'Rekap  PPN    PKP'
  );
  const longName = normalizeExcelSheetName('Laporan_Valuasi_Stok_Gudang_Utama_Jakarta_Selatan');
  assert.equal(longName.length, 31);
  assert.equal(normalizeExcelSheetName('   '), 'Sheet');
});

test('buildExcelWorkbookBuffer creates valid XLSX workbook readable by ExcelJS', async () => {
  const buf = await buildExcelWorkbookBuffer('Stock Valuation / Report', [
    { SKU: 'PRD-01', Nama: 'Helm Proyek', Qty: 25, NilaiIDR: 3375000 },
    { SKU: 'PRD-02', Nama: 'Rompi Safety', Qty: 40, NilaiIDR: 2400000 },
  ]);

  const bytes = new Uint8Array(buf);
  // XLSX files are PK-ZIP archives starting with 'PK' (0x50, 0x4B)
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const sheet = wb.worksheets[0];
  assert.ok(sheet);
  assert.equal(sheet.name, 'Stock Valuation   Report');
  assert.equal(sheet.rowCount, 3);
  assert.equal(sheet.getRow(1).getCell(1).value, 'SKU');
  assert.equal(sheet.getRow(2).getCell(2).value, 'Helm Proyek');
  assert.equal(sheet.getRow(3).getCell(3).value, 40);

  const emptyBuf = await buildExcelWorkbookBuffer('Empty', []);
  assert.ok(emptyBuf.byteLength > 0);
});
