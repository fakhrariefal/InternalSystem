import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from './seedData';
import { buildActionCenterItems, summarizeActionCenterItems } from './actionCenterModel';

test('buildActionCenterItems scopes approvals, overdue POs, and overdue invoices by RBAC role', () => {
  const seed = createInitialSeedState();
  const refDate = new Date('2026-12-15T10:00:00Z');

  const modified = {
    ...seed,
    purchaseOrders: [
      ...seed.purchaseOrders.map((p) => ({
        ...p,
        status: 'Approved by Manager' as const,
        expectedDate: '2026-12-28',
      })),
      {
        ...seed.purchaseOrders[0],
        id: 'po_overdue_test',
        poNumber: 'PO-OD-001',
        status: 'Approved by Manager' as const,
        expectedDate: '2026-12-01',
      },
    ],
    invoices: [
      {
        ...seed.invoices[0],
        id: 'inv_ar_od',
        invoiceNumber: 'INV-AR-OD',
        ledgerType: 'AR' as const,
        balanceDue: 15_000_000,
        status: 'OVERDUE' as const,
        dueDate: '2026-11-20',
      },
      {
        ...seed.invoices[0],
        id: 'inv_ap_od',
        invoiceNumber: 'INV-AP-OD',
        ledgerType: 'AP' as const,
        balanceDue: 8_000_000,
        status: 'OVERDUE' as const,
        dueDate: '2026-12-05',
      },
    ],
    approvalRequests: [
      {
        id: 'apr_mgr',
        companyId: 'cmp_1',
        requestNumber: 'APR-MGR',
        documentType: 'PURCHASE_ORDER' as const,
        documentId: 'po_sub_mgr',
        documentNumber: 'PO-MGR-01',
        counterpartyName: 'PT Vendor A',
        currency: 'IDR' as const,
        documentAmount: 45_000_000,
        documentAmountIdr: 45_000_000,
        triggerReasons: ['PO_AMOUNT_THRESHOLD' as const],
        triggerSummary: 'Limit manager',
        maxDiscountPercent: 0,
        customerCreditLimitIdr: 0,
        customerOpenArIdr: 0,
        customerOverdueArIdr: 0,
        requiredApproverRole: 'Manager' as const,
        status: 'Pending' as const,
        requestedBy: 'usr_pur',
        requestedByName: 'Budi',
        requestedByRole: 'Purchasing',
        requestedAt: '2026-12-10T00:00:00Z',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'apr_dir',
        companyId: 'cmp_1',
        requestNumber: 'APR-DIR',
        documentType: 'SALES_ORDER' as const,
        documentId: 'so_sub_dir',
        documentNumber: 'SO-DIR-01',
        counterpartyName: 'PT Buyer B',
        currency: 'IDR' as const,
        documentAmount: 120_000_000,
        documentAmountIdr: 120_000_000,
        triggerReasons: ['CREDIT_LIMIT_EXCEEDED' as const],
        triggerSummary: 'Melebihi credit limit',
        maxDiscountPercent: 0,
        customerCreditLimitIdr: 50_000_000,
        customerOpenArIdr: 30_000_000,
        customerOverdueArIdr: 0,
        requiredApproverRole: 'Direktur' as const,
        status: 'Pending' as const,
        requestedBy: 'usr_sls',
        requestedByName: 'Sari',
        requestedByRole: 'Sales',
        requestedAt: '2026-12-11T00:00:00Z',
        createdAt: '2026-12-11T00:00:00Z',
        updatedAt: '2026-12-11T00:00:00Z',
      },
    ],
  };

  // Direktur sees all: 2 approvals + 1 overdue PO + 2 overdue invoices
  const dirItems = buildActionCenterItems(modified, 'Direktur', refDate);
  const dirSum = summarizeActionCenterItems(dirItems);
  assert.equal(dirSum.approvals, 2);
  assert.equal(dirSum.overduePos, 1);
  assert.equal(dirSum.overdueInvoices, 2);
  assert.equal(dirSum.total, 5);

  // Manager sees only Manager approval + overdue PO + overdue invoices (not Direktur approval)
  const mgrItems = buildActionCenterItems(modified, 'Manager', refDate);
  const mgrSum = summarizeActionCenterItems(mgrItems);
  assert.equal(mgrSum.approvals, 1);
  assert.equal(mgrItems.some((i) => i.documentNumber === 'SO-DIR-01'), false);

  // Warehouse sees overdue PO with canReceivePo = true, no approvals or invoices
  const whItems = buildActionCenterItems(modified, 'Warehouse', refDate);
  assert.equal(whItems.length, 1);
  assert.equal(whItems[0].kind, 'overdue_po');
  assert.equal(whItems[0].canReceivePo, true);

  // Finance sees only overdue invoices (both AP & AR) with canRecordPayment = true
  const finItems = buildActionCenterItems(modified, 'Finance', refDate);
  assert.equal(finItems.length, 2);
  assert.equal(finItems.every((i) => i.kind === 'overdue_invoice' && i.canRecordPayment), true);

  // Sales sees only overdue AR invoice with canRecordPayment = false
  const salesItems = buildActionCenterItems(modified, 'Sales', refDate);
  assert.equal(salesItems.length, 1);
  assert.equal(salesItems[0].documentNumber, 'INV-AR-OD');
  assert.equal(salesItems[0].canRecordPayment, false);

  // Angel Investor cannot access action_center -> []
  assert.deepEqual(buildActionCenterItems(modified, 'Angel Investor', refDate), []);
});
