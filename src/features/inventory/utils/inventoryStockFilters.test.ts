import test from 'node:test';
import assert from 'node:assert/strict';
import type { Product } from '../../../models/types';
import {
  computeStockQuickCounts,
  extractInventoryFilterOptions,
  filterAndSortStockProducts,
  matchesProductSearchText,
} from './inventoryStockFilters';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prd_1',
    sku: 'PPE-HLM-001',
    name: 'Helm Proyek MSA',
    categoryId: 'cat_1',
    categoryName: 'Alat Pelindung Diri (APD)',
    subCategoryName: 'Pelindung Kepala',
    brand: 'MSA Safety',
    uomCode: 'PCS',
    description: '',
    buyPrice: 100000,
    sellPrice: 135000,
    currency: 'IDR',
    minStock: 20,
    maxStock: 200,
    stockPolicy: 'STOCKED',
    leadTimeDays: 7,
    trackSerialOrExpiry: false,
    isService: false,
    warehouseStocks: { wh_jkt: 50, wh_ckr: 10 },
    active: true,
    createdBy: 'usr_1',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const sampleProducts: Product[] = [
  makeProduct({
    id: 'p_ready_high',
    sku: 'PPE-HLM-001',
    name: 'Helm Proyek MSA',
    categoryName: 'APD',
    brand: 'MSA Safety',
    minStock: 20,
    buyPrice: 100000,
    warehouseStocks: { wh_jkt: 100, wh_ckr: 20 },
  }),
  makeProduct({
    id: 'p_low',
    sku: 'TLS-BRG-018',
    name: 'Bearing SKF 6308',
    categoryName: 'Perkakas',
    brand: 'SKF',
    minStock: 40,
    buyPrice: 200000,
    warehouseStocks: { wh_jkt: 15, wh_ckr: 0 },
  }),
  makeProduct({
    id: 'p_out',
    sku: 'ELK-PNL-099',
    name: 'Panel Box Kosong',
    categoryName: 'Elektrikal',
    brand: 'Schneider Electric',
    minStock: 5,
    buyPrice: 1500000,
    warehouseStocks: { wh_jkt: 0, wh_ckr: 0 },
  }),
  makeProduct({
    id: 'p_indent',
    sku: 'ELK-LED-008',
    name: 'Lampu Highbay Indent',
    categoryName: 'Elektrikal',
    brand: 'Philips',
    minStock: 0,
    stockPolicy: 'NON_STOCK',
    leadTimeDays: 14,
    buyPrice: 1200000,
    warehouseStocks: { wh_jkt: 5, wh_ckr: 0 },
  }),
];

test('matchesProductSearchText matches SKU, name, brand, and sub-category', () => {
  const p = sampleProducts[0];
  assert.equal(matchesProductSearchText(p, 'msa safety'), true);
  assert.equal(matchesProductSearchText(p, 'pelindung kepala'), true);
  assert.equal(matchesProductSearchText(p, 'PPE-HLM'), true);
  assert.equal(matchesProductSearchText(p, 'philips'), false);
});

test('computeStockQuickCounts computes ALL, READY, LOW, OUT, INDENT counts accurately', () => {
  const countsAll = computeStockQuickCounts({
    products: sampleProducts,
    selectedWh: 'ALL',
    reservedMap: { p_indent: 5 }, // ATP becomes 0 when reserved = 5
    warehouseReservedMap: {},
    usdToIdrRate: 16200,
  });

  assert.equal(countsAll.all, 4);
  assert.equal(countsAll.ready, 2); // p_ready_high (120) and p_low (15)
  assert.equal(countsAll.low, 2); // p_low (15 <= 40) and p_out (0 <= 5); p_indent is NON_STOCK so not low!
  assert.equal(countsAll.out, 1); // p_out (0)
  assert.equal(countsAll.indent, 1); // p_indent

  const countsCkr = computeStockQuickCounts({
    products: sampleProducts,
    selectedWh: 'wh_ckr',
    reservedMap: {},
    warehouseReservedMap: {},
    usdToIdrRate: 16200,
  });
  assert.equal(countsCkr.ready, 1); // only p_ready_high has stock in wh_ckr
  assert.equal(countsCkr.out, 3); // 3 items have 0 in wh_ckr
});

test('filterAndSortStockProducts filters by availability, category, brand, warehouse-only, and sorts by ATP/Value/Name', () => {
  const readySorted = filterAndSortStockProducts({
    products: sampleProducts,
    search: '',
    selectedWh: 'ALL',
    onlyInSelectedWh: false,
    availability: 'READY',
    category: 'ALL',
    brand: 'ALL',
    sortBy: 'ATP_DESC',
    reservedMap: { p_ready_high: 20, p_indent: 5 },
    warehouseReservedMap: {},
    usdToIdrRate: 16200,
  });
  assert.deepEqual(
    readySorted.map((p) => p.id),
    ['p_ready_high', 'p_low']
  );

  const ckrOnly = filterAndSortStockProducts({
    products: sampleProducts,
    search: '',
    selectedWh: 'wh_ckr',
    onlyInSelectedWh: true,
    availability: 'ALL',
    category: 'ALL',
    brand: 'ALL',
    sortBy: 'DEFAULT',
    reservedMap: {},
    warehouseReservedMap: {},
    usdToIdrRate: 16200,
  });
  assert.deepEqual(
    ckrOnly.map((p) => p.id),
    ['p_ready_high']
  );

  const byBrand = filterAndSortStockProducts({
    products: sampleProducts,
    search: 'philips',
    selectedWh: 'ALL',
    onlyInSelectedWh: false,
    availability: 'INDENT',
    category: 'Elektrikal',
    brand: 'Philips',
    sortBy: 'NAME_ASC',
    reservedMap: {},
    warehouseReservedMap: {},
    usdToIdrRate: 16200,
  });
  assert.deepEqual(
    byBrand.map((p) => p.id),
    ['p_indent']
  );

  const byValue = filterAndSortStockProducts({
    products: sampleProducts,
    search: '',
    selectedWh: 'ALL',
    onlyInSelectedWh: false,
    availability: 'ALL',
    category: 'ALL',
    brand: 'ALL',
    sortBy: 'VALUE_DESC',
    reservedMap: {},
    warehouseReservedMap: {},
    usdToIdrRate: 16200,
  });
  // p_ready_high: 120 * 100k = 12M; p_indent: 5 * 1.2M = 6M; p_low: 15 * 200k = 3M; p_out: 0
  assert.deepEqual(
    byValue.map((p) => p.id),
    ['p_ready_high', 'p_indent', 'p_low', 'p_out']
  );
});

test('extractInventoryFilterOptions returns deduplicated sorted categories and brands', () => {
  const opts = extractInventoryFilterOptions(sampleProducts);
  assert.deepEqual(opts.categories, ['APD', 'Elektrikal', 'Perkakas']);
  assert.deepEqual(opts.brands, ['MSA Safety', 'Philips', 'Schneider Electric', 'SKF']);
});
