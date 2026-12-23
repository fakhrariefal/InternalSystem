import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNextDoNumber,
  buildSortedPickingSlip,
  computeRemainingDeliveryItems,
  formatBinCode,
} from './wmsPro';

test('formatBinCode and buildNextDoNumber format codes cleanly', () => {
  assert.equal(formatBinCode({ zone: 'a', aisle: '2', rack: '1', bin: 'b3' }), 'A-02-01-B3');
  assert.equal(buildNextDoNumber(['SJ-2026-0001', 'SJ-2026-0005'], 2026), 'SJ-2026-0006');
});

test('computeRemainingDeliveryItems deducts prior partial shipments accurately', () => {
  const so = {
    id: 'so1',
    soNumber: 'SO-2026-001',
    customerId: 'c1',
    customerName: 'PT A',
    warehouseId: 'wh1',
    warehouseName: 'Gudang Utama',
    status: 'Confirmed' as const,
    currency: 'IDR' as const,
    items: [
      {
        productId: 'p1',
        sku: 'SKU-1',
        productName: 'Barang 1',
        uomCode: 'PCS',
        qty: 100,
        fulfilledQty: 0,
        unitPrice: 10000,
        lineTotal: 1000000,
      },
    ],
    subtotal: 1000000,
    taxAmount: 110000,
    totalAmount: 1110000,
    dueDate: '2026-12-30',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  };

  const rem = computeRemainingDeliveryItems(so, [
    {
      id: 'do1',
      doNumber: 'SJ-2026-0001',
      salesOrderId: 'so1',
      soNumber: 'SO-2026-001',
      customerName: 'PT A',
      shipDate: '2026-12-10',
      courierName: 'Armada Internal',
      freightBearer: 'FRANCO',
      freightCostIdr: 0,
      status: 'DELIVERED',
      items: [{ productId: 'p1', sku: 'SKU-1', name: 'Barang 1', uomCode: 'PCS', orderedQty: 100, shippedQty: 40 }],
      createdAt: '',
    },
  ]);

  assert.equal(rem[0].alreadyShippedQty, 40);
  assert.equal(rem[0].remainingQty, 60);
});

test('buildSortedPickingSlip sorts lines by bin coordinate', () => {
  const so = {
    id: 'so1',
    soNumber: 'SO-1',
    customerId: 'c1',
    customerName: 'PT A',
    warehouseId: 'wh1',
    warehouseName: 'Main',
    status: 'Confirmed' as const,
    currency: 'IDR' as const,
    items: [
      { productId: 'p2', sku: 'S2', productName: 'B', uomCode: 'PCS', qty: 5, fulfilledQty: 0, unitPrice: 1000, lineTotal: 5000 },
      { productId: 'p1', sku: 'S1', productName: 'A', uomCode: 'PCS', qty: 3, fulfilledQty: 0, unitPrice: 1000, lineTotal: 3000 },
    ],
    subtotal: 8000,
    taxAmount: 0,
    totalAmount: 8000,
    dueDate: '2026-12-30',
    createdBy: 'u1',
    createdAt: '',
    updatedAt: '',
  };
  const slip = buildSortedPickingSlip(so, [
    { id: 'b2', warehouseId: 'wh1', productId: 'p2', sku: 'S2', productName: 'B', zone: 'B', aisle: '01', rack: '01', bin: 'B1', updatedAt: '' },
    { id: 'b1', warehouseId: 'wh1', productId: 'p1', sku: 'S1', productName: 'A', zone: 'A', aisle: '01', rack: '01', bin: 'B1', updatedAt: '' },
  ]);
  assert.equal(slip[0].sku, 'S1');
  assert.equal(slip[1].sku, 'S2');
});
