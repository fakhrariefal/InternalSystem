import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from './seedData';
import {
  getMobilePrimaryTabsForRole,
  getModuleBadges,
  getQuickCreateActions,
  getSubTabLabel,
  NAV_GROUPS,
} from './navigationModel';

test('NAV_GROUPS covers all 11 ERP modules uniquely in logical work sections', () => {
  const allModules = NAV_GROUPS.flatMap((g) => g.modules);
  assert.equal(allModules.length, 11);
  assert.equal(new Set(allModules).size, 11);
  assert.deepEqual(
    NAV_GROUPS.map((g) => g.id),
    ['overview', 'operations', 'catalog_master', 'finance_governance']
  );
});

test('getMobilePrimaryTabsForRole adapts bottom bar tabs to operational roles', () => {
  assert.deepEqual(getMobilePrimaryTabsForRole('Warehouse'), [
    'dashboard',
    'inventory',
    'purchasing',
    'sales',
  ]);
  assert.deepEqual(getMobilePrimaryTabsForRole('Purchasing'), [
    'dashboard',
    'purchasing',
    'inventory',
    'mrp',
  ]);
  assert.deepEqual(getMobilePrimaryTabsForRole('Finance'), [
    'dashboard',
    'accounting',
    'reports',
    'purchasing',
  ]);
  assert.deepEqual(getMobilePrimaryTabsForRole('Angel Investor'), ['dashboard']);
});

test('getQuickCreateActions filters actions by RBAC permissions', () => {
  const directorKinds = getQuickCreateActions('Direktur').map((a) => a.kind);
  assert.deepEqual(directorKinds, [
    'create_lead',
    'create_so',
    'create_quotation',
    'create_po',
    'create_journal',
    'create_product',
  ]);

  const financeKinds = getQuickCreateActions('Finance').map((a) => a.kind);
  assert.deepEqual(financeKinds, ['create_journal']);

  const viewerKinds = getQuickCreateActions('Viewer');
  assert.deepEqual(viewerKinds, []);
});

test('getModuleBadges computes actionable counts for POs, SOs, low stock, and approvals', () => {
  const seed = createInitialSeedState();
  const modified = {
    ...seed,
    purchaseOrders: [
      ...seed.purchaseOrders.map((p) => ({ ...p, status: 'Approved by Manager' as const })),
      { ...seed.purchaseOrders[0], id: 'po_test_sub', status: 'Submitted' as const },
    ],
    salesOrders: [
      ...seed.salesOrders.map((s) => ({ ...s, status: 'Confirmed' as const })),
      { ...seed.salesOrders[0], id: 'so_test_draft', status: 'Draft' as const },
    ],
    approvalRequests: [
      {
        id: 'apr_1',
        companyId: 'cmp_1',
        requestNumber: 'APR-001',
        documentType: 'PURCHASE_ORDER' as const,
        documentId: 'po_test_sub',
        documentNumber: 'PO-TEST',
        counterpartyName: 'PT Vendor',
        currency: 'IDR' as const,
        documentAmount: 100000000,
        documentAmountIdr: 100000000,
        triggerReasons: ['PO_AMOUNT_THRESHOLD' as const],
        triggerSummary: 'Di atas limit manager',
        maxDiscountPercent: 0,
        customerCreditLimitIdr: 0,
        customerOpenArIdr: 0,
        customerOverdueArIdr: 0,
        requiredApproverRole: 'Direktur' as const,
        status: 'Pending' as const,
        requestedBy: 'usr_1',
        requestedByName: 'Budi',
        requestedByRole: 'Purchasing' as const,
        requestedAt: '2026-12-01T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
  };

  const dirBadges = getModuleBadges(modified, 'Direktur');
  assert.equal(dirBadges.purchasing?.count, 1);
  assert.equal(dirBadges.sales?.count, 1);
  assert.equal(dirBadges.system?.count, 1);

  // Purchasing cannot decide Direktur approvals, so system badge should not fire for them
  const purBadges = getModuleBadges(modified, 'Purchasing');
  assert.equal(purBadges.system, undefined);
  assert.equal(purBadges.purchasing?.count, 1);
});

test('getSubTabLabel returns localized breadcrumb labels cleanly', () => {
  assert.equal(getSubTabLabel('inventory', 'valuation', 'id'), 'Kartu Stok & HPP');
  assert.equal(getSubTabLabel('inventory', 'valuation', 'en'), 'Stock Card & COGS');
  assert.equal(getSubTabLabel('accounting', 'statements', 'id'), 'Neraca & Laporan');
  assert.equal(getSubTabLabel('unknown' as never, 'x', 'id'), null);
});
