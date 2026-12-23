import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from './seedData';
import {
  computeAccountingAttention,
  getMobilePrimaryTabsForRole,
  getModuleBadges,
  getQuickCreateActions,
  getSubTabBadges,
  getSubTabLabel,
  MODULE_SUB_MENUS,
  NAV_GROUPS,
  resolvePrimarySubTab,
} from './navigationModel';

test('NAV_GROUPS covers all 12 ERP modules uniquely in logical work sections', () => {
  const allModules = NAV_GROUPS.flatMap((g) => g.modules);
  assert.equal(allModules.length, 12);
  assert.equal(new Set(allModules).size, 12);
  assert.deepEqual(
    NAV_GROUPS.map((g) => g.id),
    ['overview', 'operations', 'catalog_master', 'finance_governance']
  );
});

test('MODULE_SUB_MENUS keeps primary tabs concise (max 5) and resolves legacy child keys', () => {
  for (const [, items] of Object.entries(MODULE_SUB_MENUS)) {
    assert.ok(items && items.length <= 5, 'Every module should have at most 5 primary sub-menus');
  }
  assert.equal(resolvePrimarySubTab('inventory', 'batches'), 'stock');
  assert.equal(resolvePrimarySubTab('inventory', 'gr'), 'io');
  assert.equal(resolvePrimarySubTab('inventory', 'gi'), 'io');
  assert.equal(resolvePrimarySubTab('inventory', 'transfer'), 'ops');
  assert.equal(resolvePrimarySubTab('inventory', 'opname'), 'ops');
  assert.equal(resolvePrimarySubTab('inventory', 'landed-cost'), 'valuation');
  assert.equal(resolvePrimarySubTab('accounting', 'aging'), 'invoices');
  assert.equal(resolvePrimarySubTab('accounting', 'coa'), 'statements');
  assert.equal(resolvePrimarySubTab('master', 'suppliers'), 'partners');
  assert.equal(resolvePrimarySubTab('master', 'customers'), 'partners');
  assert.equal(resolvePrimarySubTab('reports', 'vat_reconciliation'), 'finance');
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

test('computeAccountingAttention and getModuleBadges surface unpaid/overdue AP & AR invoices', () => {
  const seed = createInitialSeedState();
  const baseInv = seed.invoices[0];
  const refDate = new Date('2026-12-21T00:00:00Z');

  const testInvoices = [
    {
      ...baseInv,
      id: 'inv_ap_unpaid',
      ledgerType: 'AP' as const,
      status: 'UNPAID' as const,
      totalAmount: 10000000,
      paidAmount: 0,
      balanceDue: 10000000,
      dueDate: '2026-12-30',
    },
    {
      ...baseInv,
      id: 'inv_ap_overdue',
      ledgerType: 'AP' as const,
      status: 'PARTIAL' as const,
      totalAmount: 5000000,
      paidAmount: 1000000,
      balanceDue: 4000000,
      dueDate: '2026-12-10',
    },
    {
      ...baseInv,
      id: 'inv_ap_paid',
      ledgerType: 'AP' as const,
      status: 'PAID' as const,
      totalAmount: 3000000,
      paidAmount: 3000000,
      balanceDue: 0,
      dueDate: '2026-12-01',
    },
  ];

  const attn = computeAccountingAttention(testInvoices, refDate);
  assert.equal(attn.unpaidApCount, 2);
  assert.equal(attn.overdueApCount, 1);
  assert.equal(attn.totalOpenCount, 2);
  assert.equal(attn.totalOverdueCount, 1);

  const dirBadges = getModuleBadges({ ...seed, invoices: testInvoices }, 'Direktur', refDate);
  assert.equal(dirBadges.accounting?.count, 2);
  assert.equal(dirBadges.accounting?.tone, 'danger');
  assert.match(dirBadges.accounting?.tooltipId || '', /2 hutang.*1 terlambat/);

  const warningOnly = [testInvoices[0], testInvoices[2]];
  const warnBadges = getModuleBadges({ ...seed, invoices: warningOnly }, 'Finance', refDate);
  assert.equal(warnBadges.accounting?.count, 1);
  assert.equal(warnBadges.accounting?.tone, 'warning');

  const subBadges = getSubTabBadges({ ...seed, invoices: warningOnly }, 'Finance', 3, refDate);
  assert.equal(subBadges.accounting?.invoices?.count, 1);
  assert.equal(subBadges.accounting?.invoices?.tone, 'warning');

  // Angel Investor cannot access accounting so should not receive accounting badge
  const investorBadges = getModuleBadges({ ...seed, invoices: testInvoices }, 'Angel Investor', refDate);
  assert.equal(investorBadges.accounting, undefined);
});

test('getModuleBadges computes actionable counts for POs, SOs, quotations, low stock, and approvals', () => {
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
    salesQuotations: [],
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
  assert.equal(getSubTabLabel('reports', 'vat_reconciliation', 'id'), 'Rekonsiliasi PPN');
  assert.equal(getSubTabLabel('unknown' as never, 'x', 'id'), null);
});
