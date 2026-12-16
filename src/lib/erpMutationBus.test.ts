import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  doesMutationAffectCollection,
  emitErpTableMutation,
  pickFresherRecordById,
  reconcileServerItemsWithLocal,
  subscribeErpTableMutation,
} from './erpMutationBus';

describe('erpMutationBus', () => {
  it('delivers emitted tables to subscribers and stops after unsubscribe', () => {
    const received: string[][] = [];
    const unsub = subscribeErpTableMutation((tables) => {
      received.push(Array.from(tables).sort());
    });

    emitErpTableMutation('purchase_orders');
    emitErpTableMutation(['invoices', 'invoice_payments']);
    unsub();
    emitErpTableMutation('products');

    assert.deepEqual(received, [
      ['purchase_orders'],
      ['invoice_payments', 'invoices'],
    ]);
  });

  it('matches watched parent, child, related tables, and wildcard', () => {
    assert.equal(
      doesMutationAffectCollection('purchaseOrders', new Set(['purchase_order_logs'])),
      true
    );
    assert.equal(
      doesMutationAffectCollection('invoices', new Set(['invoice_payments'])),
      true
    );
    assert.equal(
      doesMutationAffectCollection('products', new Set(['stock_movements'])),
      true
    );
    assert.equal(
      doesMutationAffectCollection('suppliers', new Set(['customers'])),
      false
    );
    assert.equal(
      doesMutationAffectCollection('auditLogs', new Set(['*'])),
      true
    );
  });

  it('reconciles strictly newer local optimistic updates without dropping page-2 server rows', () => {
    const serverRows = [
      { id: 'po_1', status: 'Draft', updatedAt: '2026-12-16T01:00:00.000Z' },
      { id: 'po_2', status: 'Ordered', updatedAt: '2026-12-16T02:00:00.000Z' },
      { id: 'po_page2', status: 'Closed', updatedAt: '2026-12-15T00:00:00.000Z' },
    ];
    const localRows = [
      { id: 'po_1', status: 'Submitted', updatedAt: '2026-12-16T01:05:00.000Z' },
      { id: 'po_2', status: 'Draft', updatedAt: '2026-12-16T01:30:00.000Z' },
    ];

    const merged = reconcileServerItemsWithLocal(serverRows, localRows);
    assert.equal(merged.length, 3);
    assert.equal(merged[0].status, 'Submitted');
    assert.equal(merged[1].status, 'Ordered');
    assert.equal(merged[2].id, 'po_page2');
  });

  it('picks fresher record across local state and server-paginated page items', () => {
    const local = [
      { id: 'a', label: 'local-old', updatedAt: '2026-12-16T01:00:00.000Z' },
      { id: 'b', label: 'local-new', updatedAt: '2026-12-16T03:00:00.000Z' },
    ];
    const server = [
      { id: 'a', label: 'server-new', updatedAt: '2026-12-16T02:00:00.000Z' },
      { id: 'b', label: 'server-old', updatedAt: '2026-12-16T02:00:00.000Z' },
      { id: 'c', label: 'server-page2', updatedAt: '2026-12-16T01:00:00.000Z' },
    ];

    assert.equal(pickFresherRecordById('a', local, server)?.label, 'server-new');
    assert.equal(pickFresherRecordById('b', local, server)?.label, 'local-new');
    assert.equal(pickFresherRecordById('c', local, server)?.label, 'server-page2');
    assert.equal(pickFresherRecordById('missing', local, server), undefined);
  });
});
