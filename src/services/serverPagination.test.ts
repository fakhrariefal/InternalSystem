import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildServerCollectionPlan,
  calculatePaginationRange,
  resolvePeriodDateCutoffIso,
  sanitizePostgrestSearchTerm,
  type ServerPaginatedCollectionKey,
} from './supabaseService';

test('sanitizePostgrestSearchTerm strips PostgREST filter-breaking characters and trims', () => {
  assert.equal(sanitizePostgrestSearchTerm('  INV_2026%,()"\'\\  001  '), 'INV_2026 001');
  assert.equal(sanitizePostgrestSearchTerm(''), '');
  assert.equal(sanitizePostgrestSearchTerm(undefined), '');
  assert.equal(sanitizePostgrestSearchTerm('a'.repeat(150)).length, 100);
});

test('calculatePaginationRange computes inclusive PostgREST range and clamps overflow pages', () => {
  const first = calculatePaginationRange(1, 25, 120);
  assert.deepEqual(first, { page: 1, pageSize: 25, from: 0, to: 24, totalPages: 5 });

  const clamped = calculatePaginationRange(99, 25, 120);
  assert.deepEqual(clamped, { page: 5, pageSize: 25, from: 100, to: 124, totalPages: 5 });

  const boundedSize = calculatePaginationRange(2, 999, 500);
  assert.deepEqual(boundedSize, { page: 2, pageSize: 200, from: 200, to: 399, totalPages: 3 });
});

test('resolvePeriodDateCutoffIso resolves month, 30d, 90d, and all presets deterministically', () => {
  const fixedNow = new Date('2026-06-15T12:00:00.000Z');
  assert.equal(resolvePeriodDateCutoffIso('all', fixedNow), null);
  assert.equal(resolvePeriodDateCutoffIso('month', fixedNow), '2026-06-01T00:00:00.000Z');
  assert.equal(resolvePeriodDateCutoffIso('30d', fixedNow), '2026-05-16T12:00:00.000Z');
  assert.equal(resolvePeriodDateCutoffIso('90d', fixedNow), '2026-03-17T12:00:00.000Z');
});

test('buildServerCollectionPlan enforces allowed sort fields and constructs OR ilike search clauses', () => {
  const plan = buildServerCollectionPlan({
    collection: 'purchaseOrders',
    page: 2,
    pageSize: 50,
    search: 'PO-2026,drop()',
    status: 'Approved by Manager',
    warehouseId: 'wh_1',
    sortField: 'malicious_sql_column',
    sortAsc: true,
    periodPreset: '30d',
  });

  assert.equal(plan.table, 'purchase_orders');
  assert.equal(plan.from, 50);
  assert.equal(plan.to, 99);
  assert.equal(plan.sortField, 'created_at');
  assert.equal(plan.sortAsc, true);
  assert.deepEqual(plan.statusFilter, { column: 'status', value: 'Approved by Manager' });
  assert.deepEqual(plan.warehouseFilter, { column: 'warehouse_id', value: 'wh_1' });
  assert.equal(
    plan.orSearchClause,
    'po_number.ilike.%PO-2026 drop%,supplier_name.ilike.%PO-2026 drop%,warehouse_name.ilike.%PO-2026 drop%,notes.ilike.%PO-2026 drop%'
  );
  assert.ok(plan.periodCutoffIso);
});

test('buildServerCollectionPlan supports all 17 high-volume master and transactional collections', () => {
  const expectedKeys: ServerPaginatedCollectionKey[] = [
    'products',
    'suppliers',
    'customers',
    'purchaseOrders',
    'salesOrders',
    'salesQuotations',
    'vendorRfqs',
    'goodsReturns',
    'inventoryBatches',
    'stockMovements',
    'invoices',
    'journalEntries',
    'auditLogs',
    'goodsReceipts',
    'deliveryOrders',
    'landedCosts',
    'approvalRequests',
  ];

  for (const key of expectedKeys) {
    const plan = buildServerCollectionPlan({ collection: key });
    assert.ok(plan.descriptor, `Missing descriptor for ${key}`);
    assert.ok(
      plan.descriptor.allowedSortFields.includes(plan.descriptor.defaultSortField),
      `${key} defaultSortField must be allowed`
    );
    assert.ok(plan.descriptor.searchColumns.length > 0, `${key} should define searchable columns`);
  }
});
