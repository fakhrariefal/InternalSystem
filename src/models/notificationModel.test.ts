import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPoCreatedNotification,
  buildPoTransitionNotification,
  buildSoTransitionNotification,
  evaluateStockAlertNotifications,
  removeProductStockAlertNotifications,
} from './notificationModel';
import { isLowStockProduct } from './erpLogic';
import type { AppNotification, Product } from './types';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prd_test',
    sku: 'TEST-SKU-001',
    name: 'Helm Safety Proyek',
    categoryId: 'cat_1',
    categoryName: 'Safety',
    uomCode: 'PCS',
    description: '',
    buyPrice: 100000,
    sellPrice: 135000,
    currency: 'IDR',
    minStock: 10,
    maxStock: 100,
    trackSerialOrExpiry: false,
    isService: false,
    warehouseStocks: { wh_1: 15, wh_2: 5 },
    active: true,
    createdBy: 'usr_1',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

let seq = 0;
const testMakeId = (prefix = 'ntf') => `${prefix}_test_${++seq}`;

test('buildPoCreatedNotification notifies approvers when Submitted and Purchasing/Managers when Draft', () => {
  const draftNotif = buildPoCreatedNotification({
    id: 'n1',
    poNumber: 'PO-2026-0100',
    supplierName: 'PT Sumber Jaya',
    totalAmountIdr: 12000000,
    status: 'Draft',
    requiredApproverRole: 'Manager',
    actorName: 'Budi Purchasing',
    sourceLabel: 'MRP Wizard',
    createdAt: '2026-12-05T01:00:00.000Z',
  });
  assert.equal(draftNotif.linkModule, 'purchasing');
  assert.deepEqual(draftNotif.targetRoles, ['Purchasing', 'Manager', 'Direktur']);
  assert.match(draftNotif.message, /MRP Wizard/);

  const dirNotif = buildPoCreatedNotification({
    id: 'n2',
    poNumber: 'PO-2026-0101',
    supplierName: 'PT Schneider',
    totalAmountIdr: 55000000,
    status: 'Submitted',
    requiredApproverRole: 'Direktur',
    actorName: 'Budi Purchasing',
    createdAt: '2026-12-05T01:00:00.000Z',
  });
  assert.equal(dirNotif.severity, 'warning');
  assert.equal(dirNotif.linkModule, 'system');
  assert.deepEqual(dirNotif.targetRoles, ['Direktur']);
});

test('buildPoTransitionNotification covers Submitted, Approved, Ordered, Received, Closed, Cancelled', () => {
  const submitted = buildPoTransitionNotification({
    id: 'n_sub',
    poNumber: 'PO-2026-0102',
    supplierName: 'PT Vendor A',
    warehouseName: 'Gudang Pusat',
    totalAmountIdr: 18000000,
    nextStatus: 'Submitted',
    requiredApproverRole: 'Manager',
    actorName: 'Budi',
    actorRole: 'Purchasing',
    createdAt: '2026-12-05T01:00:00.000Z',
  });
  assert.ok(submitted);
  assert.deepEqual(submitted.targetRoles, ['Manager', 'Direktur']);
  assert.equal(submitted.linkModule, 'system');

  const approved = buildPoTransitionNotification({
    id: 'n_app',
    poNumber: 'PO-2026-0102',
    supplierName: 'PT Vendor A',
    warehouseName: 'Gudang Pusat',
    totalAmountIdr: 18000000,
    nextStatus: 'Approved by Manager',
    requiredApproverRole: 'Manager',
    actorName: 'Sari Manager',
    actorRole: 'Manager',
    createdAt: '2026-12-05T01:05:00.000Z',
  });
  assert.ok(approved);
  assert.ok(approved.targetRoles?.includes('Purchasing'));
  assert.ok(approved.targetRoles?.includes('Warehouse'));

  const ordered = buildPoTransitionNotification({
    id: 'n_ord',
    poNumber: 'PO-2026-0102',
    supplierName: 'PT Vendor A',
    warehouseName: 'Gudang Pusat',
    totalAmountIdr: 18000000,
    nextStatus: 'Ordered',
    requiredApproverRole: 'Manager',
    actorName: 'Budi',
    actorRole: 'Purchasing',
    createdAt: '2026-12-05T01:10:00.000Z',
  });
  assert.ok(ordered);
  assert.ok(ordered.targetRoles?.includes('Warehouse'));
  assert.match(ordered.message, /GRPO/);

  const received = buildPoTransitionNotification({
    id: 'n_rec',
    poNumber: 'PO-2026-0102',
    supplierName: 'PT Vendor A',
    warehouseName: 'Gudang Pusat',
    totalAmountIdr: 18000000,
    nextStatus: 'Fully Received',
    requiredApproverRole: 'Manager',
    actorName: 'Andi Warehouse',
    actorRole: 'Warehouse',
    apInvoiceNumber: 'INV-AP-1234',
    createdAt: '2026-12-05T01:15:00.000Z',
  });
  assert.ok(received);
  assert.ok(received.targetRoles?.includes('Finance'));
  assert.match(received.message, /INV-AP-1234/);

  const cancelled = buildPoTransitionNotification({
    id: 'n_can',
    poNumber: 'PO-2026-0102',
    supplierName: 'PT Vendor A',
    warehouseName: 'Gudang Pusat',
    totalAmountIdr: 18000000,
    nextStatus: 'Cancelled',
    requiredApproverRole: 'Manager',
    actorName: 'Budi',
    actorRole: 'Purchasing',
    note: 'Ganti vendor',
    createdAt: '2026-12-05T01:20:00.000Z',
  });
  assert.ok(cancelled);
  assert.equal(cancelled.severity, 'warning');
  assert.match(cancelled.message, /Ganti vendor/);
});

test('buildSoTransitionNotification notifies Warehouse on Confirmed and Finance on Invoiced', () => {
  const conf = buildSoTransitionNotification({
    id: 'so_1',
    soNumber: 'SO-2026-0200',
    customerName: 'PT Pembeli',
    warehouseName: 'Gudang Sunter',
    nextStatus: 'Confirmed',
    actorName: 'Rina Sales',
    createdAt: '2026-12-05T01:00:00.000Z',
  });
  assert.ok(conf);
  assert.ok(conf.targetRoles?.includes('Warehouse'));

  const inv = buildSoTransitionNotification({
    id: 'so_2',
    soNumber: 'SO-2026-0200',
    customerName: 'PT Pembeli',
    warehouseName: 'Gudang Sunter',
    nextStatus: 'Invoiced',
    actorName: 'Dina Finance',
    invoiceNumber: 'INV-AR-999',
    createdAt: '2026-12-05T01:05:00.000Z',
  });
  assert.ok(inv);
  assert.ok(inv.targetRoles?.includes('Finance'));
  assert.equal(inv.linkModule, 'accounting');
});

test('evaluateStockAlertNotifications detects low stock, escalates to out-of-stock, and deduplicates repeats', () => {
  const before = makeProduct({ warehouseStocks: { wh_1: 15, wh_2: 0 }, minStock: 10 });
  const lowAfter = makeProduct({ warehouseStocks: { wh_1: 8, wh_2: 0 }, minStock: 10 });

  const lowAlerts = evaluateStockAlertNotifications({
    subjects: [{ beforeProduct: before, afterProduct: lowAfter, warehouseId: 'wh_1', warehouseName: 'Gudang Sunter' }],
    existingNotifications: [],
    makeId: testMakeId,
    nowIso: '2026-12-05T02:00:00.000Z',
  });
  assert.equal(lowAlerts.length, 1);
  assert.equal(lowAlerts[0].severity, 'warning');
  assert.match(lowAlerts[0].title, /Stok Menipis/);
  assert.ok(lowAlerts[0].targetRoles?.includes('Purchasing'));
  assert.ok(lowAlerts[0].targetRoles?.includes('Warehouse'));

  // Unchanged save should not duplicate existing unread low-stock alert
  const duplicateAlerts = evaluateStockAlertNotifications({
    subjects: [{ beforeProduct: lowAfter, afterProduct: lowAfter }],
    existingNotifications: lowAlerts,
    makeId: testMakeId,
    nowIso: '2026-12-05T02:01:00.000Z',
  });
  assert.equal(duplicateAlerts.length, 0);

  // Depleting to zero MUST escalate to critical Stok Habis (0) even with unread low-stock alert
  const zeroAfter = makeProduct({ warehouseStocks: { wh_1: 0, wh_2: 0 }, minStock: 10 });
  const zeroAlerts = evaluateStockAlertNotifications({
    subjects: [{ beforeProduct: lowAfter, afterProduct: zeroAfter, warehouseId: 'wh_1', warehouseName: 'Gudang Sunter' }],
    existingNotifications: lowAlerts,
    makeId: testMakeId,
    nowIso: '2026-12-05T02:02:00.000Z',
  });
  assert.equal(zeroAlerts.length, 1);
  assert.equal(zeroAlerts[0].severity, 'critical');
  assert.match(zeroAlerts[0].title, /Stok Habis \(0\)/);

  // Repeating zero notification while unread should be deduplicated
  const repeatZero = evaluateStockAlertNotifications({
    subjects: [{ beforeProduct: lowAfter, afterProduct: zeroAfter, warehouseId: 'wh_1', warehouseName: 'Gudang Sunter' }],
    existingNotifications: [...lowAlerts, ...zeroAlerts],
    makeId: testMakeId,
    nowIso: '2026-12-05T02:03:00.000Z',
  });
  assert.equal(repeatZero.length, 0);
});

test('evaluateStockAlertNotifications alerts when a single warehouse empties and ignores service items', () => {
  const before = makeProduct({ warehouseStocks: { wh_1: 5, wh_2: 20 }, minStock: 10 });
  const after = makeProduct({ warehouseStocks: { wh_1: 0, wh_2: 20 }, minStock: 10 });
  const existing: AppNotification[] = [];

  const whAlerts = evaluateStockAlertNotifications({
    subjects: [
      { beforeProduct: before, afterProduct: after, warehouseId: 'wh_1', warehouseName: 'Gudang Barat' },
      {
        beforeProduct: makeProduct({ id: 'srv', isService: true, warehouseStocks: {} }),
        afterProduct: makeProduct({ id: 'srv', isService: true, warehouseStocks: {} }),
      },
    ],
    existingNotifications: existing,
    makeId: testMakeId,
    nowIso: '2026-12-05T02:10:00.000Z',
  });
  assert.equal(whAlerts.length, 1);
  assert.match(whAlerts[0].title, /Stok Gudang Habis \(Gudang Barat\)/);
  assert.equal(whAlerts[0].severity, 'warning');

  const lowAndWhEmpty = evaluateStockAlertNotifications({
    subjects: [
      {
        beforeProduct: makeProduct({ warehouseStocks: { wh_1: 5, wh_2: 6 }, minStock: 10 }),
        afterProduct: makeProduct({ warehouseStocks: { wh_1: 0, wh_2: 6 }, minStock: 10 }),
        warehouseId: 'wh_1',
        warehouseName: 'Gudang Sunter',
      },
    ],
    existingNotifications: [],
    makeId: testMakeId,
    nowIso: '2026-12-05T02:15:00.000Z',
  });
  assert.equal(lowAndWhEmpty.length, 2);
  assert.ok(lowAndWhEmpty.some((n) => n.title.startsWith('Stok Menipis:')));
  assert.ok(lowAndWhEmpty.some((n) => n.title.startsWith('Stok Gudang Habis (Gudang Sunter):')));
});

test('isLowStockProduct and evaluateStockAlertNotifications ignore NON_STOCK indent physical products', () => {
  const indentZero = makeProduct({
    id: 'prd_indent',
    sku: 'IND-VALVE-99',
    name: 'Valve Khusus Indent',
    isService: false,
    stockPolicy: 'NON_STOCK',
    leadTimeDays: 14,
    minStock: 10,
    warehouseStocks: { wh_1: 0, wh_2: 0 },
  });
  const stockedZero = makeProduct({
    id: 'prd_stocked',
    sku: 'STK-VALVE-01',
    name: 'Valve Wajib Stok',
    isService: false,
    stockPolicy: 'STOCKED',
    minStock: 10,
    warehouseStocks: { wh_1: 0, wh_2: 0 },
  });

  assert.equal(isLowStockProduct(indentZero), false);
  assert.equal(isLowStockProduct(stockedZero), true);

  const alerts = evaluateStockAlertNotifications({
    subjects: [
      {
        beforeProduct: makeProduct({
          id: 'prd_indent',
          sku: 'IND-VALVE-99',
          name: 'Valve Khusus Indent',
          stockPolicy: 'NON_STOCK',
          warehouseStocks: { wh_1: 2, wh_2: 0 },
        }),
        afterProduct: indentZero,
        warehouseId: 'wh_1',
        warehouseName: 'Gudang Utama',
      },
    ],
    existingNotifications: [],
    makeId: testMakeId,
    nowIso: '2026-12-07T03:00:00.000Z',
  });
  assert.equal(alerts.length, 0);
});

test('removeProductStockAlertNotifications clears shortened seed alerts, SKU alerts, and keeps unrelated alerts', () => {
  const notifications: AppNotification[] = [
    {
      id: 'ntf_01',
      title: 'Stok Kritis: Lampu LED Highbay Philips 150W',
      message: 'Total stok tersisa 10 UNIT (di bawah batas minimum 12 UNIT).',
      severity: 'critical',
      readBy: [],
      createdAt: '2026-12-07T00:00:00.000Z',
    },
    {
      id: 'ntf_02',
      title: 'PO Menunggu Persetujuan Manager',
      message: 'PO-2026-0089 menunggu approval.',
      severity: 'warning',
      readBy: [],
      createdAt: '2026-12-07T00:00:00.000Z',
    },
    {
      id: 'ntf_03',
      title: 'Stok Menipis: Produk Lain',
      message: 'Total stok SKU OTHER-001 tersisa 2 PCS.',
      severity: 'warning',
      readBy: [],
      createdAt: '2026-12-07T00:00:00.000Z',
    },
  ];

  const cleaned = removeProductStockAlertNotifications(notifications, {
    sku: 'ELK-LED-008',
    name: 'Lampu LED Highbay Philips 150W IP65',
  });
  assert.deepEqual(
    cleaned.map((n) => n.id),
    ['ntf_02', 'ntf_03']
  );
});
