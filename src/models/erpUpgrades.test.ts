import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from './seedData';
import {
  buildEfakturCsvExport,
  buildGlobalSearchResults,
  computeAuditDiffEntries,
  computePph23Summary,
  computeStockReservationMap,
  computeTrendDeltaPercent,
  computeWarehouseStockReservationMap,
  filterByPeriodPreset,
  formatAuditDiffDetails,
  getProductStockBreakdown,
  matchBankTransactionsToInvoices,
  paginateItems,
  parseAuditDiffDetails,
  parseBankStatementCsv,
  parseMasterImportCsv,
} from './erpUpgrades';

test('Global Quick Search respects RBAC and matches PO, SO, Invoice, SKU, and Supplier', () => {
  const seed = createInitialSeedState();
  const po = seed.purchaseOrders[0];
  const sku = seed.products[0].sku;

  const dirResults = buildGlobalSearchResults(seed, po.poNumber, 'Direktur');
  assert.ok(dirResults.some((r) => r.entityType === 'purchase_order' && r.title === po.poNumber));

  // Angel Investor only has Dashboard access, while Direktur sees all modules
  const inv = seed.invoices[0];
  const dirInv = buildGlobalSearchResults(seed, inv.invoiceNumber, 'Direktur');
  const angelInv = buildGlobalSearchResults(seed, inv.invoiceNumber, 'Angel Investor');
  assert.ok(dirInv.some((r) => r.entityType === 'invoice'));
  assert.equal(angelInv.length, 0);

  const skuResults = buildGlobalSearchResults(seed, sku, 'Warehouse');
  assert.ok(skuResults.some((r) => r.entityType === 'product'));
});

test('Stock reservation calculates reserved qty from Confirmed/Partially Delivered SOs and deducts from available stock', () => {
  const seed = createInitialSeedState();
  const stockProduct = seed.products.find((p) => !p.isService)!;
  const baseBreakdown = getProductStockBreakdown(stockProduct.id, seed);

  const extraSo = {
    ...seed.salesOrders[0],
    id: 'so_reserved_test',
    soNumber: 'SO-2026-9999',
    status: 'Confirmed' as const,
    items: [
      {
        productId: stockProduct.id,
        sku: stockProduct.sku,
        productName: stockProduct.name,
        uomCode: stockProduct.uomCode,
        qty: 5,
        fulfilledQty: 2,
        unitPrice: stockProduct.sellPrice,
        lineTotal: 5 * stockProduct.sellPrice,
      },
    ],
  };

  const reservedMap = computeStockReservationMap([extraSo], seed.products);
  assert.equal(reservedMap[stockProduct.id], 3);

  const afterBreakdown = getProductStockBreakdown(stockProduct.id, {
    products: seed.products,
    salesOrders: [extraSo],
  });
  assert.equal(afterBreakdown.onHand, baseBreakdown.onHand);
  assert.equal(afterBreakdown.reserved, 3);
  assert.equal(afterBreakdown.available, Math.max(0, baseBreakdown.onHand - 3));
});

test('Pagination, period filter, and trend delta helpers compute accurate bounds', () => {
  const list = Array.from({ length: 63 }, (_, i) => i + 1);
  const page2 = paginateItems(list, 2, 25);
  assert.equal(page2.totalPages, 3);
  assert.equal(page2.currentPage, 2);
  assert.equal(page2.items.length, 25);
  assert.equal(page2.startIndex, 25);
  assert.equal(page2.endIndex, 50);

  const pageOverflow = paginateItems(list, 99, 25);
  assert.equal(pageOverflow.currentPage, 3);
  assert.equal(pageOverflow.items.length, 13);

  const now = new Date('2026-11-29T10:00:00Z');
  assert.equal(filterByPeriodPreset('2026-11-15', 'month', now), true);
  assert.equal(filterByPeriodPreset('2026-06-01', '30d', now), false);
  assert.equal(filterByPeriodPreset('2026-09-15', '90d', now), true);

  assert.deepEqual(computeTrendDeltaPercent(120, 100), { percent: 20, direction: 'up' });
  assert.deepEqual(computeTrendDeltaPercent(80, 100), { percent: -20, direction: 'down' });
  assert.deepEqual(computeTrendDeltaPercent(500000, 0), { percent: null, direction: 'up' });
  assert.deepEqual(computeTrendDeltaPercent(0, 0), { percent: null, direction: 'flat' });
  assert.deepEqual(computeTrendDeltaPercent(100, Number.NaN), { percent: null, direction: 'up' });
  assert.deepEqual(computeTrendDeltaPercent(50000, 10), { percent: 999, direction: 'up' });
  assert.deepEqual(computeTrendDeltaPercent(-50000, 10), { percent: -999, direction: 'down' });
});

test('Bank statement CSV parser and auto-matcher match AR and AP invoices accurately', () => {
  const seed = createInitialSeedState();
  const openAr = seed.invoices.find((i) => i.ledgerType === 'AR' && i.status !== 'PAID' && i.balanceDue > 0)!;
  const openAp = seed.invoices.find((i) => i.ledgerType === 'AP' && i.status !== 'PAID' && i.balanceDue > 0)!;

  const csv = [
    'Tanggal,Keterangan,Mutasi,Nominal',
    `2026-11-28,TRSF E-BANKING ${openAr.invoiceNumber},CR,${openAr.balanceDue}`,
    `2026-11-28,PEMBAYARAN VENDOR,DB,${openAp.balanceDue}`,
    '2026-11-28,BIAYA ADMIN BANK,DB,6500',
  ].join('\n');

  const bankRows = parseBankStatementCsv(csv);
  assert.equal(bankRows.length, 3);
  assert.equal(bankRows[0].referenceHint, openAr.invoiceNumber);

  const matches = matchBankTransactionsToInvoices(bankRows, seed.invoices);
  assert.equal(matches[0].matchConfidence, 'exact_ref');
  assert.equal(matches[0].matchedInvoice?.id, openAr.id);
  assert.equal(matches[1].matchConfidence, 'exact_amount');
  assert.equal(matches[1].matchedInvoice?.id, openAp.id);
  assert.equal(matches[2].matchConfidence, 'unmatched');
});

test('e-Faktur export, PPh 23 summary, Audit diffs, and CSV master import work cleanly', () => {
  const seed = createInitialSeedState();
  const efaktur = buildEfakturCsvExport(seed.invoices, seed.customers, seed.suppliers, {
    ...seed.settings,
    isPkp: true,
    taxRatePercent: 11,
  });
  assert.equal(efaktur.rows.length, seed.invoices.length);
  assert.equal(efaktur.headers[0], 'Jenis_Faktur');

  const pph = computePph23Summary(seed.purchaseOrders, seed.salesOrders, seed.products);
  assert.ok(pph.estimatedPph23PayableIdr >= 0);

  const diffs = computeAuditDiffEntries(
    { role: 'Viewer', active: true },
    { role: 'Manager', active: true },
    { role: 'Role', active: 'Status Aktif' }
  );
  assert.equal(diffs.length, 1);
  assert.deepEqual(diffs[0], { field: 'Role', before: 'Viewer', after: 'Manager' });
  const encoded = formatAuditDiffDetails('Role user diperbarui', diffs);
  const parsed = parseAuditDiffDetails(encoded);
  assert.equal(parsed.summary, 'Role user diperbarui');
  assert.equal(parsed.diffs[0].after, 'Manager');

  const csvProducts = [
    'SKU,Nama,Kategori,UOM,Harga Beli,Harga Jual,Min Stok',
    'SKU-NEW-1,Kabel NYM 2x1.5,Electrical,ROLL,450000,540000,10',
    ',Baris Invalid Tanpa SKU,Umum,PCS,100,200,5',
  ].join('\n');
  const imported = parseMasterImportCsv(csvProducts, 'products');
  assert.equal(imported.products.length, 1);
  assert.equal(imported.errors.length, 1);
  assert.equal(imported.products[0].sku, 'SKU-NEW-1');
});

test('Warehouse-scoped stock breakdown separates reservations per warehouse and supports excluding an SO', () => {
  const seed = createInitialSeedState();
  const prod = seed.products.find((p) => !p.isService)!;
  const wh1 = seed.warehouses[0].id;
  const wh2 = seed.warehouses[1].id;

  const soWh1 = {
    ...seed.salesOrders[0],
    id: 'so_w1',
    warehouseId: wh1,
    status: 'Partially Delivered' as const,
    items: [
      {
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 8,
        fulfilledQty: 3,
        unitPrice: prod.sellPrice,
        lineTotal: 8 * prod.sellPrice,
      },
    ],
  };

  const soWh2 = {
    ...seed.salesOrders[0],
    id: 'so_w2',
    warehouseId: wh2,
    status: 'Confirmed' as const,
    items: [
      {
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 4,
        fulfilledQty: 0,
        unitPrice: prod.sellPrice,
        lineTotal: 4 * prod.sellPrice,
      },
    ],
  };

  const whMap = computeWarehouseStockReservationMap([soWh1, soWh2], seed.products);
  assert.equal(whMap[`${wh1}::${prod.id}`], 5);
  assert.equal(whMap[`${wh2}::${prod.id}`], 4);

  const bd1 = getProductStockBreakdown(
    prod.id,
    { products: seed.products, salesOrders: [soWh1, soWh2] },
    wh1
  );
  assert.equal(bd1.onHand, prod.warehouseStocks[wh1] ?? 0);
  assert.equal(bd1.reserved, 5);
  assert.equal(bd1.available, Math.max(0, (prod.warehouseStocks[wh1] ?? 0) - 5));

  const bd1Excluded = getProductStockBreakdown(
    prod.id,
    { products: seed.products, salesOrders: [soWh1, soWh2] },
    wh1,
    soWh1.id
  );
  assert.equal(bd1Excluded.reserved, 0);
});

