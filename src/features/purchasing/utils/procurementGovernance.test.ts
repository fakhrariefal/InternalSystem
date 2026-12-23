import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNextPrNumber,
  computePrEstimatedTotalIdr,
  computeVendorScorecards,
} from './procurementGovernance';

test('computeVendorScorecards scores on-time delivery, quality, and RFQ competitiveness', () => {
  const cards = computeVendorScorecards({
    suppliers: [
      {
        id: 's1',
        code: 'SUP-001',
        name: 'Vendor Unggul',
        contactPerson: 'Ali',
        phone: '0812',
        email: 'v@a.id',
        defaultCurrency: 'IDR',
        paymentScheme: 'TOP',
        paymentTermDays: 30,
        active: true,
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    purchaseOrders: [
      {
        id: 'po1',
        poNumber: 'PO-1',
        supplierId: 's1',
        supplierName: 'Vendor Unggul',
        warehouseId: 'wh1',
        warehouseName: 'Main',
        status: 'Fully Received',
        currency: 'IDR',
        exchangeRate: 1,
        items: [{ productId: 'p1', sku: 'S1', productName: 'Item', uomCode: 'PCS', qty: 100, fulfilledQty: 100, unitPrice: 10000, lineTotal: 1000000 }],
        subtotal: 1000000,
        taxAmount: 110000,
        totalAmount: 1110000,
        expectedDate: '2026-12-20',
        logs: [],
        createdBy: 'u1',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      },
    ],
    goodsReturns: [],
    vendorRfqs: [],
  });
  assert.equal(cards[0].onTimeDeliveryPct, 100);
  assert.equal(cards[0].qualityAcceptancePct, 100);
  assert.equal(cards[0].grade, 'A');
});

test('buildNextPrNumber and computePrEstimatedTotalIdr calculate accurately', () => {
  assert.equal(buildNextPrNumber(['PR-2026-0002'], 2026), 'PR-2026-0003');
  assert.equal(
    computePrEstimatedTotalIdr({
      id: 'pr1',
      prNumber: 'PR-2026-0003',
      requesterName: 'Andi',
      department: 'Gudang',
      warehouseId: 'wh1',
      neededDate: '2026-12-30',
      priority: 'HIGH',
      status: 'PENDING',
      items: [{ sku: 'S1', name: 'Helm', uomCode: 'PCS', qty: 10, estimatedUnitPriceIdr: 50000 }],
      createdAt: '',
      updatedAt: '',
    }),
    500000
  );
});
