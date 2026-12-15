import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from './seedData';
import {
  buildFinanceDashboardSummary,
  buildSalesDashboardSummary,
  buildWarehouseDashboardSummary,
} from './roleDashboardModel';

test('buildWarehouseDashboardSummary computes today receipts/deliveries and ready queues', () => {
  const seed = createInitialSeedState();
  const refDate = new Date('2026-12-15T09:00:00Z');
  const modified = {
    ...seed,
    goodsReceipts: [
      {
        ...seed.goodsReceipts[0],
        id: 'gr_today',
        receiptDate: '2026-12-15',
        items: [{ ...seed.goodsReceipts[0].items[0], receivedQty: 25 }],
      },
    ],
    deliveryOrders: [
      {
        ...seed.deliveryOrders[0],
        id: 'do_today',
        deliveryDate: '2026-12-15',
        items: [{ ...seed.deliveryOrders[0].items[0], deliveredQty: 12 }],
      },
    ],
  };

  const summary = buildWarehouseDashboardSummary(modified, refDate);
  assert.equal(summary.todayStr, '2026-12-15');
  assert.equal(summary.todayReceipts.length, 1);
  assert.equal(summary.todayReceiptQty, 25);
  assert.equal(summary.todayDeliveries.length, 1);
  assert.equal(summary.todayDeliveryQty, 12);
});

test('buildFinanceDashboardSummary separates overdue and due-soon invoices accurately', () => {
  const seed = createInitialSeedState();
  const refDate = new Date('2026-12-15T09:00:00Z');
  const modified = {
    ...seed,
    invoices: [
      {
        ...seed.invoices[0],
        id: 'inv_od_ar',
        ledgerType: 'AR' as const,
        currency: 'IDR' as const,
        balanceDue: 10_000_000,
        status: 'OVERDUE' as const,
        dueDate: '2026-12-10',
      },
      {
        ...seed.invoices[0],
        id: 'inv_soon_ap',
        ledgerType: 'AP' as const,
        currency: 'IDR' as const,
        balanceDue: 4_500_000,
        status: 'UNPAID' as const,
        dueDate: '2026-12-18',
      },
    ],
  };

  const summary = buildFinanceDashboardSummary(modified, refDate, 7);
  assert.equal(summary.overdueInvoices.length, 1);
  assert.equal(summary.overdueArIdr, 10_000_000);
  assert.equal(summary.dueSoonInvoices.length, 1);
  assert.equal(summary.dueSoonApIdr, 4_500_000);
});

test('buildSalesDashboardSummary computes SO pipeline stages and prioritizes active quotations', () => {
  const seed = createInitialSeedState();
  const summary = buildSalesDashboardSummary(seed);
  assert.equal(summary.stages.length, 4);
  assert.ok(summary.totalPipelineIdr >= 0);
  assert.equal(
    summary.activeQuotations.every((q) => ['Draft', 'Sent', 'Accepted'].includes(q.status)),
    true
  );
});
