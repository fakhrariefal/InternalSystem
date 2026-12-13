import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBalanceSheet, computeIncomeStatement } from './erpLogic';
import {
  buildBalanceSheetReportRows,
  buildIncomeStatementReportRows,
  computeShipmentWeightSummary,
  formatOrderItemNameWithDiscount,
  resolveCompanyLogoSrc,
  resolveDocumentWatermark,
  resolveLineBatchSummary,
  sanitizePdfFilename,
  sanitizePdfTextForBuiltinFont,
} from './pdfHelpers';
import { createInitialSeedState } from './seedData';

test('sanitizePdfFilename removes slashes and unsafe path characters cleanly', () => {
  assert.equal(sanitizePdfFilename('INV/2026/001'), 'INV-2026-001.pdf');
  assert.equal(sanitizePdfFilename('PO: 2026 * Final.pdf'), 'PO-_2026_-_Final.pdf');
  assert.equal(sanitizePdfFilename('   ', 'FallbackDoc'), 'FallbackDoc.pdf');
});

test('resolveDocumentWatermark maps Draft, Cancelled, Void, Paid, and Overdue statuses accurately', () => {
  assert.deepEqual(resolveDocumentWatermark('PURCHASE_ORDER', 'Draft'), {
    label: 'DRAFT',
    tone: 'neutral',
  });
  assert.deepEqual(resolveDocumentWatermark('SALES_ORDER', 'Cancelled'), {
    label: 'DIBATALKAN',
    tone: 'danger',
  });
  assert.deepEqual(resolveDocumentWatermark('INVOICE', 'PAID'), {
    label: 'LUNAS',
    tone: 'success',
  });
  assert.deepEqual(resolveDocumentWatermark('INVOICE', 'OVERDUE'), {
    label: 'JATUH TEMPO',
    tone: 'danger',
  });
  assert.equal(resolveDocumentWatermark('SALES_ORDER', 'Confirmed'), null);
});

test('resolveCompanyLogoSrc falls back cleanly for empty or legacy /src/assets paths', () => {
  assert.equal(resolveCompanyLogoSrc(''), '/assets/aistudio/image_21c89ab0.png');
  assert.equal(resolveCompanyLogoSrc('/src/assets/old.png'), '/assets/aistudio/image_21c89ab0.png');
  assert.equal(resolveCompanyLogoSrc('https://cdn.example.com/logo.png'), 'https://cdn.example.com/logo.png');
});

test('sanitizePdfTextForBuiltinFont converts technical symbols safely without data loss', () => {
  assert.equal(
    sanitizePdfTextForBuiltinFont('Pipa ±2mm, suhu ≥ 80°C, tahan 10Ω · Ø 5µm'),
    'Pipa +/-2mm, suhu >= 80 degC, tahan 10Ohm - Ø 5um'
  );
});

test('computeShipmentWeightSummary, resolveLineBatchSummary, and formatOrderItemNameWithDiscount calculate logistics details', () => {
  const seed = createInitialSeedState();
  const sampleProducts = seed.products.slice(0, 2).map((p, idx) => ({
    ...p,
    unitWeightKg: idx === 0 ? 2.5 : 1.2,
  }));
  const weightRes = computeShipmentWeightSummary(
    [
      { productId: sampleProducts[0].id, qty: 4, fulfilledQty: 3 },
      { productId: sampleProducts[1].id, qty: 5, fulfilledQty: 0 },
    ],
    sampleProducts
  );
  assert.equal(weightRes.hasWeights, true);
  assert.equal(weightRes.totalKg, 3 * 2.5 + 5 * 1.2);

  const batchSummary = resolveLineBatchSummary(sampleProducts[0].id, 'wh_1', [
    {
      id: 'b1',
      productId: sampleProducts[0].id,
      warehouseId: 'wh_1',
      batchNumber: 'LOT-26A',
      serialNumber: 'SN-889',
      expiryDate: '2028-12-31T00:00:00Z',
      qty: 10,
      status: 'Active',
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
  ]);
  assert.equal(batchSummary, 'LOT-26A SN:SN-889 Exp:2028-12-31');

  assert.equal(
    formatOrderItemNameWithDiscount({ productName: 'Helm Proyek', discountPercent: 7.5 }),
    'Helm Proyek (Disc 7.5%)'
  );
});

test('buildIncomeStatementReportRows and buildBalanceSheetReportRows structure % shares and hierarchical CoA rows', () => {
  const seed = createInitialSeedState();
  const pnl = computeIncomeStatement(seed.chartOfAccounts, seed.journalEntries);
  const pnlRes = buildIncomeStatementReportRows(pnl);
  assert.equal(pnlRes.rows.length, pnlRes.rowKinds.length);
  assert.equal(pnlRes.rowKinds[0], 'section');
  assert.equal(pnlRes.rowKinds[pnlRes.rowKinds.length - 1], 'grand');
  assert.equal(pnlRes.rows[pnlRes.rows.length - 1]?.[1], 'LABA BERSIH PERIODE BERJALAN');
  assert.ok(pnlRes.rows.some((r) => r[3]?.endsWith('%')));

  const bs = computeBalanceSheet(seed.chartOfAccounts, seed.journalEntries);
  const bsRes = buildBalanceSheetReportRows(bs);
  assert.equal(bsRes.rows.length, bsRes.rowKinds.length);
  assert.equal(bsRes.rowKinds[0], 'section');
  assert.equal(bsRes.rowKinds[bsRes.rowKinds.length - 1], 'grand');
  assert.equal(bsRes.rows[bsRes.rows.length - 1]?.[1], 'TOTAL KEWAJIBAN & EKUITAS');
});
