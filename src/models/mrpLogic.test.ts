import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  calculateMrpRecommendations,
  groupMrpRecommendationsBySupplier,
  shiftIsoDateDays,
} from './erpLogic';
import { createInitialSeedState } from './seedData';
import type { PurchaseOrder, SalesOrder } from './types';

test('shiftIsoDateDays handles positive and negative day offsets across month boundaries', () => {
  assert.equal(shiftIsoDateDays('2026-03-02', -5), '2026-02-25');
  assert.equal(shiftIsoDateDays('2024-02-28', 2), '2024-03-01');
  assert.equal(shiftIsoDateDays('2026-12-30', 5), '2027-01-04');
});

test('calculateMrpRecommendations implements exact SAP formula, MOQ floor, Lead Time, and horizon/warehouse filters', () => {
  const seed = createInitialSeedState();
  const baseProd = seed.products.find((p) => !p.isService)!;
  const supA = seed.suppliers[0];
  const supB = seed.suppliers[1];
  const whMain = seed.warehouses[0];
  const whBranch = seed.warehouses[1];

  const prodShortage = {
    ...baseProd,
    id: 'prd_mrp_short',
    sku: 'MRP-SHORT-01',
    name: 'Valve Pneumatic 2 Inch',
    primarySupplierId: supA.id,
    moq: 15,
    leadTimeDays: 5,
    minStock: 10,
    buyPrice: 200_000,
    currency: 'IDR' as const,
    warehouseStocks: {
      [whMain.id]: 12,
      [whBranch.id]: 50,
    },
  };

  const prodHealthy = {
    ...baseProd,
    id: 'prd_mrp_ok',
    sku: 'MRP-OK-02',
    name: 'Kabel Control 4x1.5',
    primarySupplierId: supB.id,
    moq: 5,
    leadTimeDays: 7,
    minStock: 10,
    buyPrice: 100,
    currency: 'USD' as const,
    warehouseStocks: {
      [whMain.id]: 40,
      [whBranch.id]: 10,
    },
  };

  const purchaseOrders: PurchaseOrder[] = [
    {
      ...seed.purchaseOrders[0],
      id: 'po_mrp_open',
      poNumber: 'PO-2026-9001',
      supplierId: supA.id,
      supplierName: supA.name,
      warehouseId: whMain.id,
      warehouseName: whMain.name,
      status: 'Ordered',
      expectedDate: '2026-12-10',
      items: [
        {
          productId: prodShortage.id,
          sku: prodShortage.sku,
          productName: prodShortage.name,
          uomCode: prodShortage.uomCode,
          qty: 10,
          fulfilledQty: 4, // open PO = 6
          unitPrice: prodShortage.buyPrice,
          lineTotal: 10 * prodShortage.buyPrice,
        },
      ],
    },
    {
      ...seed.purchaseOrders[0],
      id: 'po_mrp_draft',
      poNumber: 'PO-2026-9002',
      supplierId: supA.id,
      supplierName: supA.name,
      warehouseId: whMain.id,
      warehouseName: whMain.name,
      status: 'Draft',
      expectedDate: '2026-12-12',
      items: [
        {
          productId: prodShortage.id,
          sku: prodShortage.sku,
          productName: prodShortage.name,
          uomCode: prodShortage.uomCode,
          qty: 20,
          fulfilledQty: 0,
          unitPrice: prodShortage.buyPrice,
          lineTotal: 20 * prodShortage.buyPrice,
        },
      ],
    },
  ];

  const salesOrders: SalesOrder[] = [
    {
      ...seed.salesOrders[0],
      id: 'so_mrp_open',
      soNumber: 'SO-2026-9001',
      warehouseId: whMain.id,
      warehouseName: whMain.name,
      status: 'Confirmed',
      dueDate: '2026-12-15',
      items: [
        {
          productId: prodShortage.id,
          sku: prodShortage.sku,
          productName: prodShortage.name,
          uomCode: prodShortage.uomCode,
          qty: 20,
          fulfilledQty: 5, // open SO = 15
          unitPrice: prodShortage.sellPrice,
          lineTotal: 20 * prodShortage.sellPrice,
        },
      ],
    },
    {
      ...seed.salesOrders[0],
      id: 'so_mrp_outside_horizon',
      soNumber: 'SO-2026-9002',
      warehouseId: whMain.id,
      warehouseName: whMain.name,
      status: 'Confirmed',
      dueDate: '2027-03-01', // outside horizon
      items: [
        {
          productId: prodHealthy.id,
          sku: prodHealthy.sku,
          productName: prodHealthy.name,
          uomCode: prodHealthy.uomCode,
          qty: 100,
          fulfilledQty: 0,
          unitPrice: prodHealthy.sellPrice,
          lineTotal: 100 * prodHealthy.sellPrice,
        },
      ],
    },
  ];

  // Formula on whMain for prodShortage:
  // On-Hand (12) + Open PO (6) - (Open SO (15) + Safety (10)) = 18 - 25 = -7
  // Net req = 7, MOQ = 15 -> Recommended Order Qty = 15
  // Required Date = 2026-12-15, Lead Time = 5 -> Order Date = 2026-12-10
  const whRecs = calculateMrpRecommendations({
    products: [prodShortage, prodHealthy],
    suppliers: seed.suppliers,
    warehouses: seed.warehouses,
    purchaseOrders,
    salesOrders,
    settings: seed.settings,
    horizonEndDate: '2026-12-31',
    warehouseId: whMain.id,
    includeDraftOrders: false,
    onlyShortage: false,
    todayIso: '2026-12-11',
  });

  assert.equal(whRecs.length, 2);
  const shortRow = whRecs.find((r) => r.productId === prodShortage.id)!;
  assert.equal(shortRow.currentOnHand, 12);
  assert.equal(shortRow.openPoQty, 6);
  assert.equal(shortRow.openSoQty, 15);
  assert.equal(shortRow.minSafetyStock, 10);
  assert.equal(shortRow.projectedAvailableStock, -7);
  assert.equal(shortRow.netRequirementQty, 7);
  assert.equal(shortRow.recommendedOrderQty, 15); // MOQ floor applied
  assert.equal(shortRow.requiredDate, '2026-12-15');
  assert.equal(shortRow.recommendedOrderDate, '2026-12-10');
  assert.equal(shortRow.urgencyStatus, 'URGENT_OVERDUE'); // 2026-12-10 <= 2026-12-11

  const okRow = whRecs.find((r) => r.productId === prodHealthy.id)!;
  assert.equal(okRow.openSoQty, 0); // SO outside horizon excluded
  assert.equal(okRow.projectedAvailableStock, 30); // 40 - 10
  assert.equal(okRow.recommendedOrderQty, 0);
  assert.equal(okRow.urgencyStatus, 'OK');

  // With Draft PO included: Open PO becomes 6 + 20 = 26 -> Projected = (12 + 26) - 25 = +13
  const draftIncluded = calculateMrpRecommendations({
    products: [prodShortage, prodHealthy],
    suppliers: seed.suppliers,
    warehouses: seed.warehouses,
    purchaseOrders,
    salesOrders,
    settings: seed.settings,
    horizonEndDate: '2026-12-31',
    warehouseId: whMain.id,
    includeDraftOrders: true,
    onlyShortage: true,
    todayIso: '2026-12-11',
  });
  assert.equal(draftIncluded.length, 0);

  // Across ALL warehouses: On-Hand is 12 + 50 = 62 -> surplus
  const allWh = calculateMrpRecommendations({
    products: [prodShortage],
    suppliers: seed.suppliers,
    warehouses: seed.warehouses,
    purchaseOrders,
    salesOrders,
    settings: seed.settings,
    horizonEndDate: '2026-12-31',
    warehouseId: 'ALL',
    includeDraftOrders: false,
    onlyShortage: false,
    todayIso: '2026-12-11',
  });
  assert.equal(allWh[0].currentOnHand, 62);
  assert.equal(allWh[0].projectedAvailableStock, 43); // 62 + 6 - 25
});

test('groupMrpRecommendationsBySupplier groups items by supplier, currency, and warehouse with tax calculation', () => {
  const seed = createInitialSeedState();
  const supA = seed.suppliers[0];
  const supB = seed.suppliers[1];
  const wh = seed.warehouses[0];

  const baseProducts = seed.products.filter((p) => !p.isService).slice(0, 3);
  const recs = calculateMrpRecommendations({
    products: baseProducts.map((p, idx) => ({
      ...p,
      isService: false,
      active: true,
      primarySupplierId: idx < 2 ? supA.id : supB.id,
      leadTimeDays: 5,
      moq: 5,
      currency: idx < 2 ? ('IDR' as const) : ('USD' as const),
      buyPrice: idx < 2 ? 100_000 : 50,
      minStock: 100,
      warehouseStocks: { [wh.id]: 10 },
    })),
    suppliers: seed.suppliers,
    warehouses: seed.warehouses,
    purchaseOrders: [],
    salesOrders: [],
    settings: { ...seed.settings, isPkp: true, taxRatePercent: 11, defaultExchangeRateUsdIdr: 16_000 },
    horizonEndDate: '2026-12-31',
    warehouseId: wh.id,
    onlyShortage: true,
    todayIso: '2026-12-05',
  });

  assert.equal(recs.length, 3);

  const groups = groupMrpRecommendationsBySupplier({
    selectedItems: recs.map((rec) => ({
      recommendation: rec,
      orderQty: rec.recommendedOrderQty,
    })),
    suppliers: seed.suppliers,
    warehouses: seed.warehouses,
    settings: { ...seed.settings, isPkp: true, taxRatePercent: 11, defaultExchangeRateUsdIdr: 16_000 },
    targetWarehouseId: wh.id,
  });

  assert.equal(groups.length, 2);
  const idrGroup = groups.find((g) => g.supplierId === supA.id)!;
  assert.equal(idrGroup.items.length, 2);
  assert.equal(idrGroup.currency, 'IDR');
  assert.equal(
    idrGroup.taxAmount,
    Math.round(idrGroup.subtotal * 0.11 * 100) / 100
  );
  assert.equal(
    idrGroup.totalAmount,
    Math.round((idrGroup.subtotal + idrGroup.taxAmount) * 100) / 100
  );

  const usdGroup = groups.find((g) => g.supplierId === supB.id)!;
  assert.equal(usdGroup.currency, 'USD');
  assert.equal(usdGroup.totalAmountIdr, Math.round(usdGroup.totalAmount * 16_000));
});

test('SQL migration 20261204000005_mrp_wizard_planning.sql defines MRP RPCs and schema extensions', () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261204000005_mrp_wizard_planning.sql'),
    'utf8'
  );
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.calculate_mrp_recommendations'));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.rpc_create_mrp_draft_purchase_orders'));
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS lead_time_days'));
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS moq'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.mrp_runs'));
  assert.ok(sql.includes('public.current_company_id()'));
  assert.equal(sql.includes('current_user_company_id'), false);
  assert.equal(sql.includes('MAX(po.supplier_id)'), false);
});

test('calculateMrpRecommendations sets minSafetyStock to 0 for NON_STOCK indent items and uses leadTimeDays on SO demand', () => {
  const seed = createInitialSeedState();
  const baseProd = seed.products.find((p) => !p.isService)!;
  const whMain = seed.warehouses[0];

  const indentNoDemand = {
    ...baseProd,
    id: 'prd_ind_ok',
    sku: 'IND-01',
    name: 'Pompa Indent 14 Hari',
    stockPolicy: 'NON_STOCK' as const,
    leadTimeDays: 14,
    minStock: 25,
    maxStock: 100,
    moq: 1,
    warehouseStocks: { [whMain.id]: 0 },
  };
  const indentWithSo = {
    ...baseProd,
    id: 'prd_ind_so',
    sku: 'IND-02',
    name: 'Motor Indent 10 Hari',
    stockPolicy: 'NON_STOCK' as const,
    leadTimeDays: 10,
    minStock: 25,
    maxStock: 100,
    moq: 1,
    warehouseStocks: { [whMain.id]: 0 },
  };

  const salesOrders: SalesOrder[] = [
    {
      ...seed.salesOrders[0],
      id: 'so_indent_1',
      soNumber: 'SO-2026-9501',
      warehouseId: whMain.id,
      warehouseName: whMain.name,
      status: 'Confirmed',
      dueDate: '2026-12-25',
      items: [
        {
          productId: indentWithSo.id,
          sku: indentWithSo.sku,
          productName: indentWithSo.name,
          uomCode: indentWithSo.uomCode,
          qty: 3,
          fulfilledQty: 0,
          unitPrice: indentWithSo.sellPrice,
          lineTotal: 3 * indentWithSo.sellPrice,
        },
      ],
    },
  ];

  const recs = calculateMrpRecommendations({
    products: [indentNoDemand, indentWithSo],
    suppliers: seed.suppliers,
    warehouses: seed.warehouses,
    purchaseOrders: [],
    salesOrders,
    settings: seed.settings,
    horizonEndDate: '2026-12-31',
    warehouseId: whMain.id,
    onlyShortage: false,
    todayIso: '2026-12-10',
  });

  const noDemandRec = recs.find((r) => r.productId === indentNoDemand.id)!;
  assert.equal(noDemandRec.minSafetyStock, 0);
  assert.equal(noDemandRec.recommendedOrderQty, 0);
  assert.equal(noDemandRec.urgencyStatus, 'OK');
  assert.equal(noDemandRec.leadTimeDays, 14);

  const withSoRec = recs.find((r) => r.productId === indentWithSo.id)!;
  assert.equal(withSoRec.minSafetyStock, 0);
  assert.equal(withSoRec.recommendedOrderQty, 3);
  assert.equal(withSoRec.leadTimeDays, 10);
  assert.equal(withSoRec.recommendedOrderDate, '2026-12-15');
});
