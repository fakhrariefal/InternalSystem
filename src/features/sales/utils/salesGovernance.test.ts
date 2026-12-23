import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computePaidBasisSalesCommissions,
  evaluateCustomerCreditLock,
  evaluateDiscountApprovalMatrix,
} from './salesGovernance';

test('evaluateCustomerCreditLock blocks orders exceeding credit limit or with overdue AR', () => {
  const res = evaluateCustomerCreditLock({
    customer: {
      id: 'c1',
      code: 'CUS-001',
      name: 'PT Test',
      contactPerson: 'Budi',
      phone: '0812',
      email: 'a@b.id',
      paymentScheme: 'TOP 30 Hari',
      creditLimit: 50000000,
      paymentTermDays: 30,
      active: true,
      createdBy: 'u1',
      createdAt: '',
      updatedAt: '',
    },
    invoices: [
      {
        id: 'inv1',
        invoiceNumber: 'INV-1',
        ledgerType: 'AR',
        counterpartyId: 'c1',
        counterpartyName: 'PT Test',
        referenceOrderId: 'so1',
        referenceOrderNumber: 'SO-1',
        currency: 'IDR',
        exchangeRate: 1,
        totalAmount: 30000000,
        paidAmount: 0,
        balanceDue: 30000000,
        status: 'UNPAID',
        issueDate: '2026-10-01',
        dueDate: '2026-11-01',
        payments: [],
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    newOrderValueIdr: 25000000,
    exchangeRateUsdIdr: 16250,
    asOfDate: '2026-12-22',
  });
  assert.equal(res.exceedsLimit, true);
  assert.equal(res.hasOverdueLock, true);
  assert.equal(res.blocked, true);
});

test('evaluateDiscountApprovalMatrix enforces tiered role limits', () => {
  assert.equal(evaluateDiscountApprovalMatrix('Sales', 5).requiresApproval, false);
  assert.equal(evaluateDiscountApprovalMatrix('Sales', 8).approverRole, 'Sales Manager');
  assert.equal(evaluateDiscountApprovalMatrix('Sales', 15).approverRole, 'Direktur');
  assert.equal(evaluateDiscountApprovalMatrix('Direktur', 40).requiresApproval, false);
});

test('computePaidBasisSalesCommissions counts only PAID AR invoices', () => {
  const rows = computePaidBasisSalesCommissions({
    quotas: [
      { id: 'q1', userId: 'u1', userName: 'Rina', periodKey: '2026-12', targetRevenueIdr: 100000000, commissionRatePercent: 2.5 },
    ],
    salesOrders: [
      {
        id: 'so1',
        soNumber: 'SO-1',
        customerId: 'c1',
        customerName: 'PT A',
        warehouseId: 'wh1',
        warehouseName: 'Main',
        status: 'Invoiced',
        currency: 'IDR',
        items: [],
        subtotal: 40000000,
        taxAmount: 0,
        totalAmount: 40000000,
        dueDate: '2026-12-30',
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    invoices: [
      {
        id: 'inv1',
        invoiceNumber: 'INV-1',
        ledgerType: 'AR',
        counterpartyId: 'c1',
        counterpartyName: 'PT A',
        referenceOrderId: 'so1',
        referenceOrderNumber: 'SO-1',
        currency: 'IDR',
        exchangeRate: 1,
        totalAmount: 40000000,
        paidAmount: 40000000,
        balanceDue: 0,
        status: 'PAID',
        issueDate: '2026-12-10',
        dueDate: '2026-12-30',
        payments: [],
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'inv2',
        invoiceNumber: 'INV-2',
        ledgerType: 'AR',
        counterpartyId: 'c1',
        counterpartyName: 'PT A',
        referenceOrderId: 'so1',
        referenceOrderNumber: 'SO-1',
        currency: 'IDR',
        exchangeRate: 1,
        totalAmount: 20000000,
        paidAmount: 0,
        balanceDue: 20000000,
        status: 'UNPAID',
        issueDate: '2026-12-12',
        dueDate: '2026-12-30',
        payments: [],
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    exchangeRateUsdIdr: 16250,
  });

  assert.equal(rows[0].paidRevenueIdr, 40000000);
  assert.equal(rows[0].commissionEarnedIdr, 1000000);
  assert.equal(rows[0].achievementPct, 40);
});
