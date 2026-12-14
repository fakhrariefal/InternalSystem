import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateLandedCostProportionally,
  applyDeliveryOrderStockDelta,
  applyGrpoStockDelta,
  applyLandedCostToLayers,
  buildAutoJournalPreviewForApInvoice,
  buildAutoJournalPreviewForArInvoice,
  buildAutoJournalPreviewForDo,
  buildAutoJournalPreviewForGrpo,
  buildAutoJournalPreviewForLandedCost,
  buildExecutiveContributions,
  buildProductStockCard,
  buildReminderDrafts,
  buildSixMonthChartSeries,
  calculateOrderTotals,
  calculateTotalStockValueIdr,
  canDeleteDocumentSafely,
  canTransitionPoStatus,
  canTransitionPostingPeriodStatus,
  canTransitionSapDocumentStatus,
  canTransitionSoStatus,
  checkSoStockAvailability,
  computeBalanceSheet,
  computeBalancedIdrSplit,
  computeBatchAlerts,
  computeBudgetVsActual,
  computeChangedFieldsDiff,
  computeCustomerOverdueArIdr,
  computeDoInvoiceableLines,
  computeGrpoInvoiceableLines,
  computeIncomeStatement,
  computeInvoiceStatus,
  computeLedgerStatement,
  computeMonthlyPerformance,
  computeOpenPoReceiptItems,
  computeOpenSoDeliveryItems,
  computeProductValuationSummary,
  computeThreeWayMatchStatus,
  computeTrialBalance,
  computeVatReconciliation,
  computeWarehouseReservedByProduct,
  consumeInventoryCostLayers,
  convertToIdr,
  createCostLayerFromGrpoItem,
  evaluatePurchaseOrderApprovalNeeds,
  evaluateSalesOrderApprovalNeeds,
  findSeededDummyMasterTargets,
  findSeededDummyOrderTargets,
  formatCompactIdr,
  formatFieldLevelAuditEntries,
  formatMonthKeyLabel,
  formatSupabaseAuthErrorMessage,
  getAgingBucket,
  getCashBankAccounts,
  getEffectiveTaxRatePercent,
  isCashBankAccount,
  isCompanyPkp,
  isDateInClosedPeriod,
  isEmailRegistered,
  isLowStockProduct,
  isSafeDocumentUrl,
  isServiceOrderItem,
  isValidEmailFormat,
  normalizeSupplierCategories,
  normalizeUserEmail,
  pickCashBankAccountId,
  recalculateProductMovingAvgCostIdr,
  requiresDirectorApproval,
  resolveBuyerTermDays,
  resolveEffectiveUnitPrice,
  resolveGlAccountMapping,
  resolvePeriodDateRange,
  resolveSupplierTermDays,
  sanitizeAuthProfileFields,
  splitOrderSubtotalByService,
  summarizeAgingReport,
  validateApInvoiceThreeWayMatch,
  validateArInvoiceThreeWayMatch,
  validateBalancedJournalLines,
  validateBlueprintId,
  validateBuyerForSalesOrder,
  validateDeliveryOrderPosting,
  validateDocumentReturnPosting,
  validateGrpoPosting,
  validatePostingPeriodRange,
  validateSupplierForPayment,
  validateSupplierForPurchaseOrder,
} from './erpLogic';
import {
  canAccessModule,
  canDecideApproval,
  getRoleMaxDiscountPercent,
  hasPermission,
  normalizeUserRole,
  ROLE_MAX_DISCOUNT_PERCENT,
} from './rbac';
import { createEmptyErpState, createInitialSeedState } from './seedData';
import { remapSeedStateForCompany } from './seedRemapper';
import type {
  AccountingPeriod,
  ApInvoice,
  ApprovalRule,
  ArInvoice,
  AuditLog,
  Customer,
  DeliveryOrder,
  DocumentReturn,
  GoodsReceipt,
  InventoryCostLayer,
  LandedCost,
  PurchaseOrder,
  SalesOrder,
  Supplier,
} from './types';

test('Currency conversion IDR/USD works accurately', () => {
  assert.equal(convertToIdr(100, 'USD', 16200), 1620000);
  assert.equal(convertToIdr(550000, 'IDR', 16200), 550000);
});

test('Order totals calculation with PPN 11%', () => {
  const totals = calculateOrderTotals(
    [
      { qty: 10, unitPrice: 100000 },
      { qty: 2, unitPrice: 250000 },
    ],
    11
  );
  assert.equal(totals.subtotal, 1500000);
  assert.equal(totals.taxAmount, 165000);
  assert.equal(totals.totalAmount, 1665000);
});

test('PO and SO state machine transitions enforce valid workflows', () => {
  assert.equal(canTransitionPoStatus('Draft', 'Submitted'), true);
  assert.equal(canTransitionPoStatus('Draft', 'Approved by Manager'), false);
  assert.equal(canTransitionPoStatus('Submitted', 'Approved by Manager'), true);
  assert.equal(canTransitionPoStatus('Closed', 'Draft'), false);

  assert.equal(canTransitionSoStatus('Draft', 'Confirmed'), true);
  assert.equal(canTransitionSoStatus('Confirmed', 'Partially Delivered'), true);
  assert.equal(canTransitionSoStatus('Closed', 'Invoiced'), false);
});

test('Invoice partial payment & overdue status calculation', () => {
  const futureDate = '2027-01-15T00:00:00.000Z';
  const pastDate = '2026-01-15T00:00:00.000Z';
  const refNow = new Date('2026-11-22T00:00:00.000Z');

  assert.deepEqual(computeInvoiceStatus(1000000, 400000, futureDate, refNow), {
    balanceDue: 600000,
    status: 'PARTIAL',
  });
  assert.deepEqual(computeInvoiceStatus(1000000, 1000000, futureDate, refNow), {
    balanceDue: 0,
    status: 'PAID',
  });
  assert.deepEqual(computeInvoiceStatus(1000000, 200000, pastDate, refNow), {
    balanceDue: 800000,
    status: 'OVERDUE',
  });
});

test('Aging bucket categorization and report summary', () => {
  const refNow = new Date('2026-11-22T00:00:00.000Z');
  assert.equal(getAgingBucket('2026-12-01T00:00:00.000Z', refNow), 'Belum Jatuh Tempo');
  assert.equal(getAgingBucket('2026-11-10T00:00:00.000Z', refNow), '1-30 Hari');
  assert.equal(getAgingBucket('2026-10-05T00:00:00.000Z', refNow), '31-60 Hari');
  assert.equal(getAgingBucket('2026-07-01T00:00:00.000Z', refNow), '> 90 Hari');
});

test('RBAC matrix enforces strict 8-role permissions and Angel Investor dashboard-only isolation', () => {
  assert.equal(hasPermission('Direktur', 'master:users'), true);
  assert.equal(normalizeUserRole('Super Admin'), 'Direktur');
  assert.equal(normalizeUserRole('Anggel Investor'), 'Angel Investor');
  assert.equal(hasPermission('Super Admin', 'master:users'), true);
  assert.equal(hasPermission('Manager', 'po:approve'), true);
  assert.equal(hasPermission('Purchasing', 'po:approve'), false);
  assert.equal(hasPermission('Purchasing', 'po:create'), true);
  assert.equal(hasPermission('Warehouse', 'inventory:write'), true);
  assert.equal(hasPermission('Sales', 'so:create'), true);
  assert.equal(hasPermission('Finance', 'accounting:write'), true);
  assert.equal(hasPermission('Viewer', 'po:create'), false);
  assert.equal(hasPermission('Viewer', 'accounting:write'), false);
  assert.equal(hasPermission('Angel Investor', 'po:create'), false);
  assert.equal(hasPermission('Angel Investor', 'master:write'), false);
  assert.equal(hasPermission('Angel Investor', 'accounting:write'), false);
  assert.equal(canAccessModule('Angel Investor', 'dashboard'), true);
  assert.equal(canAccessModule('Angel Investor', 'master'), false);
  assert.equal(canAccessModule('Angel Investor', 'purchasing'), false);
  assert.equal(canAccessModule('Angel Investor', 'inventory'), false);
  assert.equal(canAccessModule('Angel Investor', 'sales'), false);
  assert.equal(canAccessModule('Angel Investor', 'accounting'), false);
  assert.equal(canAccessModule('Angel Investor', 'reports'), false);
  assert.equal(canAccessModule('Angel Investor', 'system'), false);
});

test('Blueprint ID validation blocks path traversal & invalid characters', () => {
  assert.equal(validateBlueprintId('sup_01-jkt'), true);
  assert.equal(validateBlueprintId('../etc/passwd'), false);
  assert.equal(validateBlueprintId(''), false);
});

test('Seed data integrity meets minimum enterprise requirements', () => {
  const seed = createInitialSeedState();
  assert.equal(seed.suppliers.length >= 5, true);
  assert.equal(seed.customers.length >= 8, true);
  assert.equal(seed.products.length >= 25, true);
  assert.equal(seed.warehouses.length >= 3, true);
  assert.equal(seed.purchaseOrders.length >= 5, true);
  assert.equal(seed.salesOrders.length >= 5, true);
  assert.equal(calculateTotalStockValueIdr(seed.products, 16200) > 0, true);
  assert.equal(seed.products.some(isLowStockProduct), true);

  const chart = buildSixMonthChartSeries(seed.purchaseOrders, seed.salesOrders, 16200, new Date('2026-11-22T00:00:00.000Z'));
  assert.equal(chart.length, 6);

  const aging = summarizeAgingReport(seed.invoices, 'AR', 16200, new Date('2026-11-22T00:00:00.000Z'));
  assert.equal(Object.values(aging).some((v) => v > 0), true);

  const check = checkSoStockAvailability(seed.salesOrders[0].items, seed.salesOrders[0].warehouseId, seed.products);
  assert.equal(typeof check.sufficient, 'boolean');
});

test('User email normalization, format validation, and duplicate checks work cleanly', () => {
  assert.equal(normalizeUserEmail('  Staff.Baru@DomestiqHub.com '), 'staff.baru@domestiqhub.com');
  assert.equal(isValidEmailFormat('staff@domestiqhub.com'), true);
  assert.equal(isValidEmailFormat('invalid-email'), false);

  const users = [
    { uid: 'u1', email: 'fakhrariefal@domestiqhub.com' },
    { uid: 'u2', email: 'purchasing@domestiqhub.com' },
  ];
  assert.equal(isEmailRegistered(users, 'FAKHRARIEFAL@domestiqhub.com'), true);
  assert.equal(isEmailRegistered(users, 'fakhrariefal@domestiqhub.com', 'u1'), false);
  assert.equal(isEmailRegistered(users, 'baru@domestiqhub.com'), false);
});

test('Empty ERP state starts clean without hardcoded dummy users or products', () => {
  const empty = createEmptyErpState();
  assert.equal(empty.users.length, 0);
  assert.equal(empty.products.length, 0);
  assert.equal(empty.suppliers.length, 0);
  assert.equal(empty.customers.length, 0);
  assert.equal(empty.purchaseOrders.length, 0);
  assert.equal(empty.salesOrders.length, 0);
});

test('findSeededDummyMasterTargets only selects seeded dummy IDs and preserves custom master records', () => {
  const seed = createInitialSeedState();
  const customState = {
    products: [seed.products[0], { id: 'prd_custom_99' }],
    suppliers: [seed.suppliers[0], { id: 'sup_custom_99' }],
    customers: [{ id: 'cus_custom_99' }],
    warehouses: [seed.warehouses[0]],
    categories: [seed.categories[0]],
    uoms: [seed.uoms[0]],
  };
  const targets = findSeededDummyMasterTargets(customState, seed);
  assert.deepEqual(targets.productIds, [seed.products[0].id]);
  assert.deepEqual(targets.supplierIds, [seed.suppliers[0].id]);
  assert.deepEqual(targets.customerIds, []);
  assert.equal(targets.totalCount, 5);
});

test('findSeededDummyOrderTargets only selects seeded dummy PO/SO IDs and preserves custom orders', () => {
  const seed = createInitialSeedState();
  const targets = findSeededDummyOrderTargets(
    {
      purchaseOrders: [seed.purchaseOrders[0], { id: 'po_custom_1' }],
      salesOrders: [seed.salesOrders[0], seed.salesOrders[1], { id: 'so_custom_1' }],
    },
    seed
  );
  assert.deepEqual(targets.poIds, [seed.purchaseOrders[0].id]);
  assert.deepEqual(targets.soIds, [seed.salesOrders[0].id, seed.salesOrders[1].id]);
  assert.equal(targets.totalCount, 3);
});

test('Double-entry journal validation rejects unbalanced lines and accepts balanced entries', () => {
  assert.equal(validateBalancedJournalLines([]).valid, false);
  assert.equal(
    validateBalancedJournalLines([
      { accountId: 'coa_1101', debitIdr: 500000, creditIdr: 0 },
      { accountId: 'coa_6104', debitIdr: 0, creditIdr: 400000 },
    ]).valid,
    false
  );
  assert.equal(
    validateBalancedJournalLines([
      { accountId: 'coa_1101', debitIdr: -100, creditIdr: 0 },
      { accountId: 'coa_6104', debitIdr: 0, creditIdr: 100 },
    ]).valid,
    false
  );
  const ok = validateBalancedJournalLines([
    { accountId: 'coa_6101', debitIdr: 1200000, creditIdr: 0 },
    { accountId: 'coa_6102', debitIdr: 300000, creditIdr: 0 },
    { accountId: 'coa_1102', debitIdr: 0, creditIdr: 1500000 },
  ]);
  assert.equal(ok.valid, true);
  assert.equal(ok.totalDebitIdr, 1500000);
  assert.equal(ok.differenceIdr, 0);
});

test('General Ledger (Buku Besar) computes running balance & period opening balance accurately', () => {
  const seed = createInitialSeedState();
  const bankMandiri = seed.chartOfAccounts.find((a) => a.id === 'coa_1102')!;
  const fullStmt = computeLedgerStatement(bankMandiri, seed.journalEntries);
  assert.equal(fullStmt.closingBalanceIdr, 430075500);

  // Starting from 2026-09-01 should roll prior transactions into openingBalanceIdr
  // Prior to 2026-09-01: +420,000,000 (Jun 1) - 44,400,000 (Jul 20) + 46,675,500 (Aug 12) = 422,275,500
  const periodStmt = computeLedgerStatement(bankMandiri, seed.journalEntries, '2026-09-01', '2026-12-31');
  assert.equal(periodStmt.openingBalanceIdr, 422275500);
  assert.equal(periodStmt.closingBalanceIdr, 430075500);
});

test('Seeded Trial Balance, Income Statement, Balance Sheet & AP/AR ledger reconcile 100%', () => {
  const seed = createInitialSeedState();
  const tb = computeTrialBalance(seed.chartOfAccounts, seed.journalEntries);
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.totalEndingDebitIdr, tb.totalEndingCreditIdr);

  const pnl = computeIncomeStatement(seed.chartOfAccounts, seed.journalEntries);
  assert.equal(pnl.totalRevenueIdr, 122705000);
  assert.equal(pnl.totalCogsIdr, 96545000);
  assert.equal(pnl.grossProfitIdr, 26160000);
  assert.equal(pnl.totalExpensesIdr, 18550000);
  assert.equal(pnl.netIncomeIdr, 7610000);

  const bs = computeBalanceSheet(seed.chartOfAccounts, seed.journalEntries);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.totalAssetsIdr, bs.totalLiabilitiesIdr + bs.totalEquityIdr);

  // AR & AP account balances in Buku Besar match unpaid AR/AP invoices exact to the Rupiah
  const arRow = tb.rows.find((r) => r.account.id === 'coa_1201')!;
  const apRow = tb.rows.find((r) => r.account.id === 'coa_2101')!;
  const unpaidArIdr = seed.invoices
    .filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0)
    .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || 16200), 0);
  const unpaidApIdr = seed.invoices
    .filter((i) => i.ledgerType === 'AP' && i.balanceDue > 0)
    .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || 16200), 0);

  assert.equal(arRow.closingBalanceIdr, unpaidArIdr);
  assert.equal(apRow.closingBalanceIdr, unpaidApIdr);
  assert.equal(pickCashBankAccountId('Kas Tunai'), 'coa_1101');
  assert.equal(pickCashBankAccountId('Transfer BCA'), 'coa_1103');
  assert.equal(pickCashBankAccountId('Transfer Bank Mandiri'), 'coa_1102');

  const empty = createEmptyErpState();
  assert.equal(empty.chartOfAccounts.length, 0);
  assert.equal(empty.journalEntries.length, 0);
});

test('Monthly performance report reconciles with Income Statement and order volumes', () => {
  const seed = createInitialSeedState();
  const monthly = computeMonthlyPerformance(
    seed.chartOfAccounts,
    seed.journalEntries,
    seed.purchaseOrders,
    seed.salesOrders,
    seed.settings.defaultExchangeRateUsdIdr
  );
  const pnl = computeIncomeStatement(seed.chartOfAccounts, seed.journalEntries);

  assert.ok(monthly.months.length >= 6);
  assert.equal(monthly.totalRevenueIdr, pnl.totalRevenueIdr);
  assert.equal(monthly.totalCogsIdr, pnl.totalCogsIdr);
  assert.equal(monthly.totalGrossProfitIdr, pnl.grossProfitIdr);
  assert.equal(monthly.totalOperatingExpensesIdr, pnl.totalExpensesIdr);
  assert.equal(monthly.totalNetIncomeIdr, pnl.netIncomeIdr);
  assert.ok(monthly.months.some((m) => m.monthKey === '2026-11' && m.monthLabel === 'Nov 2026'));
});

test('Bilingual formatting and executive contributions compute accurately', () => {
  const seed = createInitialSeedState();
  assert.equal(formatCompactIdr(1_500_000_000, 'id'), 'Rp 1.50 M');
  assert.equal(formatCompactIdr(1_500_000_000, 'en'), 'Rp 1.50 B');
  assert.equal(formatCompactIdr(25_000_000, 'id'), 'Rp 25.0 Jt');
  assert.equal(formatCompactIdr(25_000_000, 'en'), 'Rp 25.0 M');
  assert.equal(formatMonthKeyLabel('2026-05', 'id'), 'Mei 2026');
  assert.equal(formatMonthKeyLabel('2026-05', 'en'), 'May 2026');

  const range = resolvePeriodDateRange('month', new Date(2026, 10, 23));
  assert.equal(range.startDate, '2026-11-01');
  assert.equal(range.endDate, '2026-11-23');

  const contrib = buildExecutiveContributions({
    purchaseOrders: seed.purchaseOrders,
    salesOrders: seed.salesOrders,
    products: seed.products,
    usdToIdrRate: seed.settings.defaultExchangeRateUsdIdr,
  });
  assert.ok(contrib.topCustomers.length > 0);
  assert.ok(contrib.topSuppliers.length > 0);
  assert.ok(contrib.stockByCategory.length > 0);
  assert.ok(contrib.topCustomers[0].amountIdr >= contrib.topCustomers[contrib.topCustomers.length - 1].amountIdr);
});

test('Cash/Bank accounts sync dynamically with Chart of Accounts (Buku Besar)', () => {
  const seed = createInitialSeedState();
  const customBank = {
    ...seed.chartOfAccounts[1],
    id: 'coa_custom_bri',
    code: '1104',
    name: 'Bank BRI Giro',
    active: true,
  };
  const customCashOutside11 = {
    ...seed.chartOfAccounts[0],
    id: 'coa_custom_cash',
    code: '1010',
    name: 'Kas Besar Direksi',
    active: true,
  };
  const coaList = [...seed.chartOfAccounts, customBank, customCashOutside11];
  const cashBanks = getCashBankAccounts(coaList);
  assert.ok(cashBanks.some((a) => a.id === 'coa_custom_bri' && a.code === '1104'));
  assert.ok(cashBanks.some((a) => a.id === 'coa_custom_cash' && a.code === '1010'));
  assert.ok(!cashBanks.some((a) => a.code === '1201'));
  assert.equal(isCashBankAccount(seed.chartOfAccounts.find((a) => a.code === '1201')!), false);
  assert.equal(pickCashBankAccountId('Transfer Bank · 1104 Bank BRI Giro', coaList), 'coa_custom_bri');
});

test('3-tier RBAC separates Purchasing supplier registration, Sales buyer registration, Admin approval, and Warehouse read-only', () => {
  assert.equal(hasPermission('Direktur', 'partner:approve'), true);
  assert.equal(hasPermission('Manager', 'partner:approve'), false);
  assert.equal(hasPermission('Purchasing', 'supplier:write'), true);
  assert.equal(hasPermission('Purchasing', 'buyer:write'), false);
  assert.equal(hasPermission('Purchasing', 'partner:approve'), false);

  assert.equal(hasPermission('Sales', 'buyer:write'), true);
  assert.equal(hasPermission('Sales', 'supplier:write'), false);
  assert.equal(hasPermission('Sales', 'partner:approve'), false);

  assert.equal(hasPermission('Warehouse', 'supplier:write'), false);
  assert.equal(hasPermission('Warehouse', 'buyer:write'), false);
  assert.equal(hasPermission('Warehouse', 'partner:approve'), false);
});

test('Supplier verification & payment rules block unverified TOP, large tx > 10M, and Blacklisted', () => {
  assert.equal(resolveSupplierTermDays('CBD', 30), 0);
  assert.equal(resolveSupplierTermDays('COD', 14), 0);
  assert.equal(resolveSupplierTermDays('TOP', 45), 45);

  const baseSup: Supplier = {
    id: 'sup_t1',
    code: 'SUP-T1',
    name: 'PT Uji Vendor',
    vendorCategory: 'Safety/MRO',
    paymentScheme: 'CBD',
    paymentTermDays: 0,
    defaultCurrency: 'IDR',
    verificationStatus: 'Pending',
    active: true,
    createdBy: 'usr_p',
    createdAt: '2026-11-24T00:00:00.000Z',
    updatedAt: '2026-11-24T00:00:00.000Z',
  };

  // Pending CBD <= 10M allowed; > 10M blocked
  assert.equal(validateSupplierForPurchaseOrder({ supplier: baseSup, totalAmountIdr: 5_000_000 }).allowed, true);
  assert.equal(validateSupplierForPurchaseOrder({ supplier: baseSup, totalAmountIdr: 12_000_000 }).allowed, false);

  // Pending TOP blocked even for small amount
  const pendingTop: Supplier = { ...baseSup, paymentScheme: 'TOP', paymentTermDays: 30 };
  assert.equal(validateSupplierForPurchaseOrder({ supplier: pendingTop, totalAmountIdr: 1_000_000 }).allowed, false);

  // Verified TOP allowed
  const verifiedTop: Supplier = { ...pendingTop, verificationStatus: 'Verified' };
  assert.equal(validateSupplierForPurchaseOrder({ supplier: verifiedTop, totalAmountIdr: 50_000_000 }).allowed, true);

  // Blacklisted blocked always
  const blacklisted: Supplier = { ...verifiedTop, verificationStatus: 'Blacklisted' };
  assert.equal(validateSupplierForPurchaseOrder({ supplier: blacklisted, totalAmountIdr: 500_000 }).allowed, false);

  // Payment rules
  assert.equal(validateSupplierForPayment({ supplier: baseSup, payAmountIdr: 8_000_000 }).allowed, true);
  assert.equal(validateSupplierForPayment({ supplier: baseSup, payAmountIdr: 15_000_000 }).allowed, false);
  assert.equal(validateSupplierForPayment({ supplier: verifiedTop, payAmountIdr: 50_000_000 }).allowed, true);
  assert.equal(validateSupplierForPayment({ supplier: blacklisted, payAmountIdr: 100_000 }).allowed, false);
});

test('Buyer TOP scheme requires Admin approval and Credit Limit enforcement', () => {
  assert.equal(resolveBuyerTermDays('CBD'), 0);
  assert.equal(resolveBuyerTermDays('TOP 14 Hari'), 14);
  assert.equal(resolveBuyerTermDays('TOP 30 Hari'), 30);

  const baseBuyer: Customer = {
    id: 'cus_t1',
    code: 'CUS-T1',
    name: 'PT Uji Klien',
    paymentScheme: 'CBD',
    creditLimit: 0,
    paymentTermDays: 0,
    verificationStatus: 'Pending',
    active: true,
    createdBy: 'usr_s',
    createdAt: '2026-11-24T00:00:00.000Z',
    updatedAt: '2026-11-24T00:00:00.000Z',
  };

  // Pending CBD <= 10M allowed; > 10M blocked
  assert.equal(
    validateBuyerForSalesOrder({ customer: baseBuyer, newOrderAmountIdr: 6_000_000, openArIdr: 0 }).allowed,
    true
  );
  assert.equal(
    validateBuyerForSalesOrder({ customer: baseBuyer, newOrderAmountIdr: 15_000_000, openArIdr: 0 }).allowed,
    false
  );

  // TOP Pending blocked until Admin Approves & sets Credit Limit
  const pendingTopBuyer: Customer = { ...baseBuyer, paymentScheme: 'TOP 30 Hari', paymentTermDays: 30 };
  assert.equal(
    validateBuyerForSalesOrder({ customer: pendingTopBuyer, newOrderAmountIdr: 1_000_000, openArIdr: 0 }).allowed,
    false
  );

  // Verified TOP with Credit Limit 50M
  const approvedTopBuyer: Customer = {
    ...pendingTopBuyer,
    verificationStatus: 'Verified',
    creditLimit: 50_000_000,
  };
  assert.equal(
    validateBuyerForSalesOrder({
      customer: approvedTopBuyer,
      newOrderAmountIdr: 20_000_000,
      openArIdr: 25_000_000,
    }).allowed,
    true
  );
  // Exceeding Credit Limit (25M AR + 30M SO > 50M Limit) rejected
  assert.equal(
    validateBuyerForSalesOrder({
      customer: approvedTopBuyer,
      newOrderAmountIdr: 30_000_000,
      openArIdr: 25_000_000,
    }).allowed,
    false
  );

  // Blacklisted rejected
  const blacklistedBuyer: Customer = { ...approvedTopBuyer, verificationStatus: 'Blacklisted' };
  assert.equal(
    validateBuyerForSalesOrder({
      customer: blacklistedBuyer,
      newOrderAmountIdr: 100_000,
      openArIdr: 0,
    }).allowed,
    false
  );
});

test('isSafeDocumentUrl accepts safe PDF/image data URLs and HTTPS links while rejecting unsafe URIs', () => {
  assert.equal(isSafeDocumentUrl('https://storage.googleapis.com/bucket/doc.pdf'), true);
  assert.equal(isSafeDocumentUrl('data:application/pdf;base64,JVBERi0xLjQ='), true);
  assert.equal(isSafeDocumentUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isSafeDocumentUrl('javascript:alert(1)'), false);
  assert.equal(isSafeDocumentUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeDocumentUrl(''), false);
});

test('Contract pricing resolves customer tier price when qty and validity match', () => {
  const seed = createInitialSeedState();
  const cus01 = seed.customers.find((c) => c.id === 'cus_01')!;
  const helm = seed.products.find((p) => p.id === 'prd_01')!;

  // Below minQty (50) uses standard sellPrice (135,000)
  const belowMin = resolveEffectiveUnitPrice(cus01, helm, 10, 'IDR', 16200, '2026-11-22');
  assert.equal(belowMin.isContractPrice, false);
  assert.equal(belowMin.unitPrice, 135000);

  // At/above minQty (50) uses contract price (128,000)
  const atMin = resolveEffectiveUnitPrice(cus01, helm, 60, 'IDR', 16200, '2026-11-22');
  assert.equal(atMin.isContractPrice, true);
  assert.equal(atMin.unitPrice, 128000);

  // Past validity date falls back to catalog price
  const expired = resolveEffectiveUnitPrice(cus01, helm, 60, 'IDR', 16200, '2028-01-01');
  assert.equal(expired.isContractPrice, false);
  assert.equal(expired.unitPrice, 135000);
});

test('Approval matrix flags POs above manager limit for Direktur approval', () => {
  assert.equal(requiresDirectorApproval(20_000_000, 25_000_000), false);
  assert.equal(requiresDirectorApproval(25_000_000, 25_000_000), false);
  assert.equal(requiresDirectorApproval(41_625_000, 25_000_000), true);
  assert.equal(hasPermission('Direktur', 'director:approve'), true);
  assert.equal(hasPermission('Manager', 'director:approve'), false);
  assert.equal(hasPermission('Purchasing', 'rfq:write'), true);
  assert.equal(hasPermission('Sales', 'quotation:write'), true);
  assert.equal(hasPermission('Finance', 'period:close'), true);
  assert.equal(hasPermission('Angel Investor', 'director:approve'), false);
  assert.equal(hasPermission('Angel Investor', 'period:close'), false);
});

test('3-Way Matching accurately classifies MATCHED, PARTIAL_GR, VARIANCE, and NO_INVOICE', () => {
  const seed = createInitialSeedState();
  const po02 = seed.purchaseOrders.find((p) => p.id === 'po_02')!;
  const po03 = seed.purchaseOrders.find((p) => p.id === 'po_03')!;
  const po04 = seed.purchaseOrders.find((p) => p.id === 'po_04')!;

  assert.equal(computeThreeWayMatchStatus(po02, seed.invoices, 16200).status, 'MATCHED');
  assert.equal(computeThreeWayMatchStatus(po03, seed.invoices, 16200).status, 'PARTIAL_GR');
  assert.equal(computeThreeWayMatchStatus(po04, seed.invoices, 16200).status, 'NO_INVOICE');

  // Inject variance invoice
  const mismatchInvoices = seed.invoices.map((inv) =>
    inv.id === 'inv_ap_02' ? { ...inv, totalAmount: inv.totalAmount + 500000 } : inv
  );
  const varResult = computeThreeWayMatchStatus(po02, mismatchInvoices, 16200);
  assert.equal(varResult.status, 'VARIANCE');
  assert.equal(varResult.varianceIdr, 500000);
});

test('PPN reconciliation (PKP) computes PPN Keluaran, PPN Masukan, returns, and net balance', () => {
  const seed = createInitialSeedState();
  const allVat = computeVatReconciliation(seed.invoices, seed.goodsReturns, 16200, 'ALL');
  // Seeded goodsReturns are Pending so they should not offset yet
  assert.equal(allVat.salesReturnVatIdr, 0);
  assert.equal(allVat.purchaseReturnVatIdr, 0);
  assert.ok(allVat.netPpnKeluaranIdr > 0);
  assert.ok(allVat.netPpnMasukanIdr > 0);

  // Completed sales return reduces PPN Keluaran
  const completedReturns = seed.goodsReturns.map((r) =>
    r.id === 'ret_02' ? { ...r, status: 'Completed' as const } : r
  );
  const afterReturnVat = computeVatReconciliation(seed.invoices, completedReturns, 16200, 'ALL');
  assert.equal(afterReturnVat.salesReturnVatIdr, 206250);
  assert.equal(afterReturnVat.netPpnKeluaranIdr, allVat.netPpnKeluaranIdr - 206250);
});

test('Period closing lock blocks locked month and allows open month', () => {
  const seed = createInitialSeedState();
  assert.equal(isDateInClosedPeriod('2026-06-15', seed.periodClosings).locked, true);
  assert.equal(isDateInClosedPeriod('2026-11-22', seed.periodClosings).locked, false);
});

test('Budget vs Actual compares monthly revenue/COGS/OpEx against actual GL performance', () => {
  const seed = createInitialSeedState();
  const monthly = computeMonthlyPerformance(
    seed.chartOfAccounts,
    seed.journalEntries,
    seed.purchaseOrders,
    seed.salesOrders,
    seed.settings.defaultExchangeRateUsdIdr
  );
  const bva = computeBudgetVsActual(seed.budgets, monthly, 'id');
  assert.equal(bva.length, 3);
  const sep = bva.find((r) => r.periodKey === '2026-09')!;
  assert.equal(sep.targetRevenueIdr, 55000000);
  assert.equal(sep.actualRevenueIdr, 50775000);
  assert.ok(sep.revenueAttainmentPercent > 90 && sep.revenueAttainmentPercent < 95);
});

test('Batch expiry alerts & Smart reminder drafts detect expired batches, overdue AR, pending PO, and low stock', () => {
  const seed = createInitialSeedState();
  const refDate = new Date('2026-11-22T08:00:00.000Z');
  const batchAlerts = computeBatchAlerts(seed.inventoryBatches, refDate, 60);
  assert.equal(batchAlerts.expired.length, 1);
  assert.equal(batchAlerts.expiringSoon.length, 1);
  assert.equal(batchAlerts.warrantyExpiringSoon.length, 1);

  const drafts = buildReminderDrafts({
    invoices: seed.invoices,
    purchaseOrders: seed.purchaseOrders,
    products: seed.products,
    batches: seed.inventoryBatches,
    customers: seed.customers,
    suppliers: seed.suppliers,
    lang: 'id',
    companyName: seed.settings.companyName,
    referenceDate: refDate,
  });
  assert.ok(drafts.some((d) => d.category === 'AR_OVERDUE' && Boolean(d.whatsappUrl)));
  assert.ok(drafts.some((d) => d.category === 'PO_APPROVAL'));
  assert.ok(drafts.some((d) => d.category === 'LOW_STOCK'));
  assert.ok(drafts.some((d) => d.category === 'BATCH_EXPIRY'));
});

test('Auth profile field sanitization clamps long names/URLs and normalizes email', () => {
  const longName = 'A'.repeat(160);
  const longPhoto = `https://example.com/${'x'.repeat(600)}`;
  const sanitized = sanitizeAuthProfileFields({
    email: '  Fakhra.Riefal@DomestiqHub.com ',
    displayName: longName,
    photoURL: longPhoto,
  });
  assert.equal(sanitized.emailLower, 'fakhra.riefal@domestiqhub.com');
  assert.equal(sanitized.displayName.length, 120);
  assert.equal(sanitized.photoURL, '');

  const fallback = sanitizeAuthProfileFields({
    email: 'investor@domestiqhub.com',
    displayName: '   ',
    photoURL: 'https://example.com/avatar.png',
  });
  assert.equal(fallback.displayName, 'investor');
  assert.equal(fallback.photoURL, 'https://example.com/avatar.png');
});

test('Supabase auth error formatter translates credentials, confirmation, and RLS errors into clear Indonesian messages', () => {
  assert.match(
    formatSupabaseAuthErrorMessage(new Error('Invalid login credentials')),
    /Email atau kata sandi salah/
  );
  assert.match(
    formatSupabaseAuthErrorMessage(new Error('Email not confirmed')),
    /belum dikonfirmasi/
  );
  assert.match(
    formatSupabaseAuthErrorMessage(new Error('new row violates row-level security policy')),
    /Row Level Security/
  );
  assert.match(
    formatSupabaseAuthErrorMessage(
      new Error("[profiles.select] Could not find the table 'public.profiles' in the schema cache")
    ),
    /SQL Editor/
  );
});

test('Empty database reset state starts completely clean across all operational and accounting collections', () => {
  const empty = createEmptyErpState();
  assert.equal(empty.suppliers.length, 0);
  assert.equal(empty.customers.length, 0);
  assert.equal(empty.warehouses.length, 0);
  assert.equal(empty.categories.length, 0);
  assert.equal(empty.uoms.length, 0);
  assert.equal(empty.products.length, 0);
  assert.equal(empty.purchaseOrders.length, 0);
  assert.equal(empty.salesOrders.length, 0);
  assert.equal(empty.salesQuotations.length, 0);
  assert.equal(empty.vendorRfqs.length, 0);
  assert.equal(empty.goodsReturns.length, 0);
  assert.equal(empty.inventoryBatches.length, 0);
  assert.equal(empty.periodClosings.length, 0);
  assert.equal(empty.budgets.length, 0);
  assert.equal(empty.stockMovements.length, 0);
  assert.equal(empty.invoices.length, 0);
  assert.equal(empty.chartOfAccounts.length, 0);
  assert.equal(empty.journalEntries.length, 0);
  assert.equal(empty.auditLogs.length, 0);
  assert.equal(empty.notifications.length, 0);

  const emptyMonthly = computeMonthlyPerformance([], [], [], [], empty.settings.defaultExchangeRateUsdIdr);
  assert.equal(emptyMonthly.months.length, 0);
  assert.equal(computeBudgetVsActual(empty.budgets, emptyMonthly, 'id').length, 0);
  const emptyVat = computeVatReconciliation(empty.invoices, empty.goodsReturns, 16200, 'ALL');
  assert.equal(emptyVat.netVatPayableIdr, 0);
});

test('Only Direktur holds master:users destructive delete & database reset privileges', () => {
  assert.equal(hasPermission('Direktur', 'master:users'), true);
  assert.equal(hasPermission('Manager', 'master:users'), false);
  assert.equal(hasPermission('Finance', 'master:users'), false);
  assert.equal(hasPermission('Purchasing', 'master:users'), false);
  assert.equal(hasPermission('Sales', 'master:users'), false);
  assert.equal(hasPermission('Warehouse', 'master:users'), false);
  assert.equal(hasPermission('Viewer', 'master:users'), false);
  assert.equal(hasPermission('Angel Investor', 'master:users'), false);
});

test('Company PKP status controls effective tax rate and VAT reconciliation totals', () => {
  const empty = createEmptyErpState();
  assert.equal(isCompanyPkp(empty.settings), false);
  assert.equal(getEffectiveTaxRatePercent(empty.settings), 0);

  const pkpSettings = { ...empty.settings, isPkp: true, taxRatePercent: 11 };
  assert.equal(isCompanyPkp(pkpSettings), true);
  assert.equal(getEffectiveTaxRatePercent(pkpSettings), 11);

  const nonPkpOrderTotals = calculateOrderTotals(
    [{ qty: 2, unitPrice: 500000 }],
    getEffectiveTaxRatePercent(empty.settings)
  );
  assert.equal(nonPkpOrderTotals.subtotal, 1000000);
  assert.equal(nonPkpOrderTotals.taxAmount, 0);
  assert.equal(nonPkpOrderTotals.totalAmount, 1000000);

  const seed = createInitialSeedState();
  const vatNonPkp = computeVatReconciliation(seed.invoices, [], 16200, 'ALL', {
    isPkp: false,
    taxRatePercent: 0,
  });
  assert.equal(vatNonPkp.netPpnKeluaranIdr, 0);
  assert.equal(vatNonPkp.netPpnMasukanIdr, 0);
  assert.equal(vatNonPkp.netVatPayableIdr, 0);
  assert.equal(vatNonPkp.statusLabel, 'Nihil');
});

test('Supplier categories normalize cleanly by trimming, deduplicating, and falling back to defaults', () => {
  const defaults = normalizeSupplierCategories([]);
  assert.ok(defaults.length > 0);
  const custom = normalizeSupplierCategories([
    '  Logistik & Ekspedisi ',
    'ATK & Packaging',
    'Logistik & Ekspedisi',
    '',
  ]);
  assert.deepEqual(custom, ['Logistik & Ekspedisi', 'ATK & Packaging']);
});

test('Service / Non-Stok items are excluded from stock valuation, low stock, stock availability, and split separately for Expense posting', () => {
  const seed = createInitialSeedState();
  const serviceProd = {
    ...seed.products[0],
    id: 'prod_ongkir',
    sku: 'SRV-ONGKIR',
    name: 'Biaya Pengiriman Ekspedisi',
    isService: true,
    buyPrice: 250000,
    sellPrice: 300000,
    minStock: 10,
    maxStock: 100,
    warehouseStocks: { [seed.warehouses[0].id]: 0 },
  };
  const products = [seed.products[0], serviceProd];

  assert.equal(isLowStockProduct(serviceProd), false);
  const valWithoutSvc = calculateTotalStockValueIdr([seed.products[0]], 16200);
  const valWithSvc = calculateTotalStockValueIdr(products, 16200);
  assert.equal(valWithSvc, valWithoutSvc);

  const stockCheck = checkSoStockAvailability(
    [{ productId: serviceProd.id, qty: 3, fulfilledQty: 0 }],
    seed.warehouses[0].id,
    products
  );
  assert.equal(stockCheck.sufficient, true);
  assert.equal(stockCheck.shortages.length, 0);

  const adHocOngkir = {
    productId: 'svc_ongkir',
    sku: 'SRV-ONGKIR',
    productName: 'Ongkos Kirim',
    uomCode: 'Trip',
    qty: 1,
    fulfilledQty: 0,
    unitPrice: 150000,
    lineTotal: 150000,
    isService: true,
  };
  const stockLine = {
    productId: seed.products[0].id,
    sku: seed.products[0].sku,
    productName: seed.products[0].name,
    uomCode: seed.products[0].uomCode,
    qty: 2,
    fulfilledQty: 0,
    unitPrice: 100000,
    lineTotal: 200000,
  };
  assert.equal(isServiceOrderItem(adHocOngkir, products), true);
  assert.equal(isServiceOrderItem(stockLine, products), false);

  const split = splitOrderSubtotalByService([stockLine, adHocOngkir], products);
  assert.equal(split.stockSubtotal, 200000);
  assert.equal(split.serviceSubtotal, 150000);
  assert.equal(split.stockSubtotal + split.serviceSubtotal, 350000);

  const contrib = buildExecutiveContributions({
    purchaseOrders: [],
    salesOrders: [],
    products: [serviceProd],
    usdToIdrRate: 16200,
  });
  assert.equal(contrib.stockByCategory.length, 0);
});

test('Multiple manual service rows (SRV-MANUAL) stay non-stock, sum cleanly, and split for Beban Operasional', () => {
  const seed = createInitialSeedState();
  const stockProd = seed.products[0];

  const svcAngkut = {
    productId: 'svc_1764140000001_ab12',
    sku: 'SRV-MANUAL',
    productName: 'Jasa Angkut Gudang',
    uomCode: 'JASA',
    qty: 1,
    fulfilledQty: 0,
    unitPrice: 175000,
    lineTotal: 175000,
    isService: true,
  };
  const svcPacking = {
    productId: 'svc_1764140000002_cd34',
    sku: 'SRV-MANUAL',
    productName: 'Biaya Packing Kayu',
    uomCode: 'JASA',
    qty: 2,
    fulfilledQty: 0,
    unitPrice: 50000,
    lineTotal: 100000,
    isService: true,
  };
  const stockLine = {
    productId: stockProd.id,
    sku: stockProd.sku,
    productName: stockProd.name,
    uomCode: stockProd.uomCode,
    qty: 3,
    fulfilledQty: 0,
    unitPrice: 100000,
    lineTotal: 300000,
    isService: false,
  };

  assert.equal(isServiceOrderItem(svcAngkut, seed.products), true);
  assert.equal(isServiceOrderItem(svcPacking, seed.products), true);
  assert.equal(isServiceOrderItem(stockLine, seed.products), false);

  const avail = checkSoStockAvailability(
    [stockLine, svcAngkut, svcPacking],
    seed.warehouses[0].id,
    seed.products
  );
  assert.equal(avail.shortages.some((s) => s.productId.startsWith('svc_')), false);

  const split = splitOrderSubtotalByService([stockLine, svcAngkut, svcPacking], seed.products);
  assert.equal(split.stockSubtotal, 300000);
  assert.equal(split.serviceSubtotal, 275000);

  const nonPkpTotals = calculateOrderTotals([stockLine, svcAngkut, svcPacking], 0);
  assert.equal(nonPkpTotals.subtotal, 575000);
  assert.equal(nonPkpTotals.taxAmount, 0);
  assert.equal(nonPkpTotals.totalAmount, 575000);

  const pkpTotals = calculateOrderTotals([stockLine, svcAngkut, svcPacking], 11);
  assert.equal(pkpTotals.subtotal, 575000);
  assert.equal(pkpTotals.taxAmount, 63250);
  assert.equal(pkpTotals.totalAmount, 638250);
});

test('Warehouse-scoped SO stock availability subtracts open SO reservations in same warehouse and aggregates duplicate lines', () => {
  const seed = createInitialSeedState();
  const prod = seed.products.find((p) => !p.isService)!;
  const whA = seed.warehouses[0].id;
  const whB = seed.warehouses[1].id;

  const customProducts = seed.products.map((p) =>
    p.id === prod.id
      ? {
          ...p,
          warehouseStocks: {
            ...p.warehouseStocks,
            [whA]: 10,
            [whB]: 20,
          },
        }
      : p
  );

  const openSoWhA = {
    ...seed.salesOrders[0],
    id: 'so_wh_a_1',
    warehouseId: whA,
    status: 'Confirmed' as const,
    items: [
      {
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 7,
        fulfilledQty: 1,
        unitPrice: prod.sellPrice,
        lineTotal: 7 * prod.sellPrice,
      },
    ],
  };

  const openSoWhB = {
    ...seed.salesOrders[0],
    id: 'so_wh_b_1',
    warehouseId: whB,
    status: 'Confirmed' as const,
    items: [
      {
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 5,
        fulfilledQty: 0,
        unitPrice: prod.sellPrice,
        lineTotal: 5 * prod.sellPrice,
      },
    ],
  };

  const reservedWhA = computeWarehouseReservedByProduct([openSoWhA, openSoWhB], whA, customProducts);
  assert.equal(reservedWhA[prod.id], 6);

  // Exclude self when confirming an existing SO in whA
  const reservedExcludeSelf = computeWarehouseReservedByProduct(
    [openSoWhA, openSoWhB],
    whA,
    customProducts,
    openSoWhA.id
  );
  assert.equal(reservedExcludeSelf[prod.id] ?? 0, 0);

  // Available in whA = 10 - 6 = 4; two duplicate lines asking 3 + 2 = 5 must fail!
  const dupCheck = checkSoStockAvailability(
    [
      { productId: prod.id, qty: 3, fulfilledQty: 0 },
      { productId: prod.id, qty: 2, fulfilledQty: 0 },
    ],
    whA,
    customProducts,
    reservedWhA
  );
  assert.equal(dupCheck.sufficient, false);
  assert.equal(dupCheck.shortages.length, 1);
  assert.equal(dupCheck.shortages[0].available, 4);
  assert.equal(dupCheck.shortages[0].needed, 5);

  // Asking total 4 succeeds
  const okCheck = checkSoStockAvailability(
    [
      { productId: prod.id, qty: 2, fulfilledQty: 0 },
      { productId: prod.id, qty: 2, fulfilledQty: 0 },
    ],
    whA,
    customProducts,
    reservedWhA
  );
  assert.equal(okCheck.sufficient, true);
});

test('computeBalancedIdrSplit prevents 1-IDR USD FX rounding imbalances across subtotal, tax, stock, and service lines', () => {
  // Choose fractional USD amounts that would round inconsistently if converted independently
  const rate = 16233;
  const stockUsd = 10.12;
  const svcUsd = 5.13;
  const subtotalUsd = 15.25;
  const taxUsd = 1.6775; // subtotal * 11%
  const totalUsd = 16.9275;
  assert.equal(Math.round((subtotalUsd + taxUsd) * 10000) / 10000, totalUsd);

  const res = computeBalancedIdrSplit(subtotalUsd, totalUsd, 'USD', rate, stockUsd, svcUsd);
  assert.equal(res.subtotalIdr + res.taxIdr, res.totalIdr);
  assert.equal(res.stockSubtotalIdr + res.serviceSubtotalIdr, res.subtotalIdr);
  assert.ok(res.taxIdr > 0);
  assert.ok(res.stockSubtotalIdr > 0);
  assert.ok(res.serviceSubtotalIdr > 0);

  // Zero tax / single component edge case
  const noTaxRes = computeBalancedIdrSplit(100.49, 100.49, 'USD', 16201, 0, 100.49);
  assert.equal(noTaxRes.taxIdr, 0);
  assert.equal(noTaxRes.stockSubtotalIdr, 0);
  assert.equal(noTaxRes.serviceSubtotalIdr, noTaxRes.totalIdr);
  assert.equal(noTaxRes.subtotalIdr, noTaxRes.totalIdr);
});

test('SAP Document Flow: GRPO partial receipt, stock delta, over-receipt guard, and A/P 3-Way Matching', () => {
  const seed = createInitialSeedState();
  const whId = seed.warehouses[0].id;
  const prod = seed.products.find((p) => !p.isService)!;
  const initialWhQty = Number(prod.warehouseStocks[whId] || 0);

  // Extended SAP status transitions
  assert.equal(canTransitionPoStatus('Draft', 'Open'), true);
  assert.equal(canTransitionSoStatus('Draft', 'Open'), true);
  assert.equal(canTransitionSoStatus('Confirmed', 'Cancelled'), true);
  assert.equal(canTransitionSapDocumentStatus('Draft', 'Open'), true);
  assert.equal(canTransitionSapDocumentStatus('Open', 'Closed'), true);
  assert.equal(canTransitionSapDocumentStatus('Closed', 'Open'), false);

  const po: PurchaseOrder = {
    id: 'po_sap_1',
    poNumber: 'PO-SAP-001',
    supplierId: seed.suppliers[0].id,
    supplierName: seed.suppliers[0].name,
    warehouseId: whId,
    warehouseName: seed.warehouses[0].name,
    currency: 'IDR',
    exchangeRate: 16250,
    status: 'Open',
    items: [
      {
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 10,
        fulfilledQty: 0,
        unitPrice: 100000,
        lineTotal: 1000000,
      },
    ],
    subtotal: 1000000,
    taxAmount: 110000,
    totalAmount: 1110000,
    createdBy: 'usr_1',
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
  };

  // Creating PO keeps stock unchanged; posting GRPO 1 (partial 6 pcs) adds +6 to warehouse
  const grpo1: GoodsReceipt = {
    id: 'grpo_1',
    grpoNumber: 'GRPO-001',
    purchaseOrderId: po.id,
    purchaseOrderNumber: po.poNumber,
    supplierId: po.supplierId,
    supplierName: po.supplierName || '',
    warehouseId: whId,
    warehouseName: po.warehouseName || '',
    receiptDate: '2026-12-04',
    currency: 'IDR',
    exchangeRate: 16250,
    status: 'Draft',
    isPosted: false,
    items: [
      {
        id: 'gri_1',
        goodsReceiptId: 'grpo_1',
        purchaseOrderId: po.id,
        poItemIndex: 0,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        orderedQty: 10,
        receivedQty: 6,
        invoicedQty: 0,
        returnedQty: 0,
        unitPrice: 100000,
        lineTotal: 600000,
      },
    ],
    subtotal: 600000,
    taxAmount: 66000,
    totalAmount: 666000,
    createdBy: 'usr_wh',
    createdAt: '2026-12-04T01:00:00.000Z',
    updatedAt: '2026-12-04T01:00:00.000Z',
  };

  assert.equal(validateGrpoPosting({ po, grpo: grpo1, existingReceipts: [] }).valid, true);
  const postedGrpo1: GoodsReceipt = { ...grpo1, isPosted: true, status: 'Open' };
  const productsAfterGrpo1 = applyGrpoStockDelta(seed.products, postedGrpo1);
  assert.equal(
    productsAfterGrpo1.find((p) => p.id === prod.id)!.warehouseStocks[whId],
    initialWhQty + 6
  );

  // Remaining open PO qty must be 4
  const openPoAfterGrpo1 = computeOpenPoReceiptItems(po, [postedGrpo1]);
  assert.equal(openPoAfterGrpo1[0].remainingOpenQty, 4);

  // Over-receipt (asking 5 when only 4 open) must fail
  const overGrpo: GoodsReceipt = {
    ...grpo1,
    id: 'grpo_over',
    grpoNumber: 'GRPO-OVER',
    items: [{ ...grpo1.items[0], id: 'gri_over', goodsReceiptId: 'grpo_over', receivedQty: 5 }],
  };
  assert.equal(
    validateGrpoPosting({ po, grpo: overGrpo, existingReceipts: [postedGrpo1] }).valid,
    false
  );

  // 3-Way Matching A/P Invoice: billing 7 when only 6 received -> BLOCKED
  const overApInv: ApInvoice = {
    id: 'ap_over',
    invoiceNumber: 'AP-OVER',
    purchaseOrderId: po.id,
    purchaseOrderNumber: po.poNumber,
    goodsReceiptId: postedGrpo1.id,
    sourceGrpoIds: [postedGrpo1.id],
    supplierId: po.supplierId,
    supplierName: po.supplierName || '',
    currency: 'IDR',
    exchangeRate: 16250,
    status: 'Draft',
    threeWayMatchStatus: 'PENDING',
    priceLocked: true,
    items: [
      {
        goodsReceiptItemId: 'gri_1',
        goodsReceiptId: postedGrpo1.id,
        purchaseOrderId: po.id,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 7,
        unitPrice: 100000,
        lineTotal: 700000,
      },
    ],
    subtotal: 700000,
    taxAmount: 77000,
    creditMemoAmount: 0,
    debitMemoAmount: 0,
    totalAmount: 777000,
    paidAmount: 0,
    balanceDue: 777000,
    issueDate: '2026-12-04',
    dueDate: '2027-01-03',
    createdBy: 'usr_fin',
    createdAt: '2026-12-04T02:00:00.000Z',
    updatedAt: '2026-12-04T02:00:00.000Z',
  };
  const overRes = validateApInvoiceThreeWayMatch({
    po,
    grpos: [postedGrpo1],
    invoice: overApInv,
  });
  assert.equal(overRes.valid, false);
  assert.equal(overRes.matchStatus, 'VARIANCE_BLOCKED');

  // Price mismatch (120,000 vs locked 100,000) -> BLOCKED
  const priceMismatchInv: ApInvoice = {
    ...overApInv,
    id: 'ap_price',
    items: [{ ...overApInv.items[0], qty: 6, unitPrice: 120000, lineTotal: 720000 }],
    subtotal: 720000,
  };
  assert.equal(
    validateApInvoiceThreeWayMatch({ po, grpos: [postedGrpo1], invoice: priceMismatchInv }).valid,
    false
  );

  // Valid partial invoice for 4 pcs -> PARTIAL_GR, leaves 2 pcs invoiceable
  const validPartialAp: ApInvoice = {
    ...overApInv,
    id: 'ap_part1',
    items: [{ ...overApInv.items[0], qty: 4, unitPrice: 100000, lineTotal: 400000 }],
    subtotal: 400000,
    taxAmount: 44000,
    totalAmount: 444000,
    balanceDue: 444000,
  };
  const partRes = validateApInvoiceThreeWayMatch({
    po,
    grpos: [postedGrpo1],
    invoice: validPartialAp,
  });
  assert.equal(partRes.valid, true);
  assert.equal(partRes.matchStatus, 'PARTIAL_GR');

  const postedAp1: ApInvoice = { ...validPartialAp, status: 'Open' };
  const remainingInvLines = computeGrpoInvoiceableLines([postedGrpo1], [postedAp1]);
  assert.equal(remainingInvLines[0].remainingInvoiceableQty, 2);
});

test('SAP Document Flow: DO partial delivery, stock insufficiency check, A/R 3-Way Matching & Returns', () => {
  const seed = createInitialSeedState();
  const whId = seed.warehouses[0].id;
  const prod = seed.products.find((p) => !p.isService)!;
  const customProducts = seed.products.map((p) =>
    p.id === prod.id ? { ...p, warehouseStocks: { ...p.warehouseStocks, [whId]: 8 } } : p
  );

  const so: SalesOrder = {
    id: 'so_sap_1',
    soNumber: 'SO-SAP-001',
    customerId: seed.customers[0].id,
    customerName: seed.customers[0].name,
    warehouseId: whId,
    warehouseName: seed.warehouses[0].name,
    currency: 'IDR',
    status: 'Open',
    items: [
      {
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 10,
        fulfilledQty: 0,
        unitPrice: 150000,
        lineTotal: 1500000,
      },
    ],
    subtotal: 1500000,
    taxAmount: 165000,
    totalAmount: 1665000,
    createdBy: 'usr_sales',
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
  };

  // Trying to ship 9 when warehouse only has 8 -> rejected
  const shortDo: DeliveryOrder = {
    id: 'do_short',
    doNumber: 'DO-SHORT',
    salesOrderId: so.id,
    salesOrderNumber: so.soNumber,
    customerId: so.customerId,
    customerName: so.customerName || '',
    warehouseId: whId,
    warehouseName: so.warehouseName || '',
    deliveryDate: '2026-12-04',
    currency: 'IDR',
    exchangeRate: 16250,
    status: 'Draft',
    isPosted: false,
    items: [
      {
        id: 'doi_short',
        deliveryOrderId: 'do_short',
        salesOrderId: so.id,
        soItemIndex: 0,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        orderedQty: 10,
        deliveredQty: 9,
        invoicedQty: 0,
        returnedQty: 0,
        unitPrice: 150000,
        lineTotal: 1350000,
      },
    ],
    subtotal: 1350000,
    taxAmount: 148500,
    totalAmount: 1498500,
    createdBy: 'usr_wh',
    createdAt: '2026-12-04T01:00:00.000Z',
    updatedAt: '2026-12-04T01:00:00.000Z',
  };
  assert.equal(
    validateDeliveryOrderPosting({
      so,
      deliveryOrder: shortDo,
      existingDeliveries: [],
      products: customProducts,
    }).valid,
    false
  );

  // Valid partial DO for 5 pcs -> deducts stock 8 -> 3
  const do1: DeliveryOrder = {
    ...shortDo,
    id: 'do_1',
    doNumber: 'DO-001',
    items: [{ ...shortDo.items[0], id: 'doi_1', deliveryOrderId: 'do_1', deliveredQty: 5, lineTotal: 750000 }],
    subtotal: 750000,
    taxAmount: 82500,
    totalAmount: 832500,
  };
  assert.equal(
    validateDeliveryOrderPosting({
      so,
      deliveryOrder: do1,
      existingDeliveries: [],
      products: customProducts,
    }).valid,
    true
  );

  const postedDo1: DeliveryOrder = { ...do1, isPosted: true, status: 'Open' };
  const productsAfterDo1 = applyDeliveryOrderStockDelta(customProducts, postedDo1);
  assert.equal(productsAfterDo1.find((p) => p.id === prod.id)!.warehouseStocks[whId], 3);
  assert.equal(computeOpenSoDeliveryItems(so, [postedDo1])[0].remainingOpenQty, 5);

  // A/R 3-Way Match: valid for 5 pcs at locked 150,000, blocked for 6 pcs
  const validAr: ArInvoice = {
    id: 'ar_1',
    invoiceNumber: 'AR-001',
    salesOrderId: so.id,
    salesOrderNumber: so.soNumber,
    deliveryOrderId: postedDo1.id,
    sourceDoIds: [postedDo1.id],
    customerId: so.customerId,
    customerName: so.customerName || '',
    currency: 'IDR',
    exchangeRate: 16250,
    status: 'Draft',
    threeWayMatchStatus: 'PENDING',
    priceLocked: true,
    items: [
      {
        deliveryOrderItemId: 'doi_1',
        deliveryOrderId: postedDo1.id,
        salesOrderId: so.id,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 5,
        unitPrice: 150000,
        lineTotal: 750000,
      },
    ],
    subtotal: 750000,
    taxAmount: 82500,
    creditMemoAmount: 0,
    debitMemoAmount: 0,
    totalAmount: 832500,
    paidAmount: 0,
    balanceDue: 832500,
    issueDate: '2026-12-04',
    dueDate: '2027-01-03',
    createdBy: 'usr_fin',
    createdAt: '2026-12-04T02:00:00.000Z',
    updatedAt: '2026-12-04T02:00:00.000Z',
  };

  const arRes = validateArInvoiceThreeWayMatch({
    so,
    deliveries: [postedDo1],
    invoice: validAr,
  });
  assert.equal(arRes.valid, true);
  assert.equal(arRes.matchStatus, 'PARTIAL_DO');
  assert.equal(computeDoInvoiceableLines([postedDo1])[0].remainingInvoiceableQty, 5);

  const overAr: ArInvoice = {
    ...validAr,
    items: [{ ...validAr.items[0], qty: 6, lineTotal: 900000 }],
    subtotal: 900000,
  };
  assert.equal(
    validateArInvoiceThreeWayMatch({ so, deliveries: [postedDo1], invoice: overAr }).valid,
    false
  );

  // Document Return validation: returning 2 pcs from unbilled DO works; returning 6 pcs fails
  const salesRetOk: DocumentReturn = {
    id: 'dret_1',
    returnNumber: 'SRET-001',
    returnType: 'SALES_RETURN',
    flowSide: 'SALES',
    status: 'Draft',
    isPosted: false,
    affectsStock: true,
    deliveryOrderId: postedDo1.id,
    counterpartyName: so.customerName || '',
    warehouseId: whId,
    currency: 'IDR',
    exchangeRate: 16250,
    returnDate: '2026-12-04',
    items: [
      {
        id: 'dreti_1',
        documentReturnId: 'dret_1',
        deliveryOrderItemId: 'doi_1',
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        qty: 2,
        unitPrice: 150000,
        lineTotal: 300000,
      },
    ],
    subtotal: 300000,
    taxAmount: 33000,
    totalAmount: 333000,
    reason: 'Kemasan penyok saat diterima',
    createdBy: 'usr_wh',
    createdAt: '2026-12-04T03:00:00.000Z',
    updatedAt: '2026-12-04T03:00:00.000Z',
  };
  assert.equal(
    validateDocumentReturnPosting({
      docReturn: salesRetOk,
      deliveryOrders: [postedDo1],
      products: productsAfterDo1,
    }).valid,
    true
  );

  const salesRetTooMany: DocumentReturn = {
    ...salesRetOk,
    items: [{ ...salesRetOk.items[0], qty: 6 }],
  };
  assert.equal(
    validateDocumentReturnPosting({
      docReturn: salesRetTooMany,
      deliveryOrders: [postedDo1],
      products: productsAfterDo1,
    }).valid,
    false
  );
});

test('SAP Migration SQL defines all 8 tables, RLS policies, and atomic RPCs safely', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261204000001_sap_document_flow.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  const expectedTables = [
    'goods_receipts',
    'goods_receipt_items',
    'delivery_orders',
    'delivery_order_items',
    'ap_invoices',
    'ar_invoices',
    'document_returns',
    'document_return_items',
  ];
  for (const tbl of expectedTables) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`));
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`));
  }

  const expectedRpcs = [
    'rpc_post_goods_receipt',
    'rpc_post_delivery_order',
    'rpc_post_ap_invoice',
    'rpc_post_ar_invoice',
    'rpc_post_document_return',
  ];
  for (const rpc of expectedRpcs) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${rpc}\\(`));
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${rpc}.*TO authenticated`));
  }
});

test('SAP Posting Periods enforce date lock checks, non-overlapping ranges, and permanent Closed immutability', () => {
  assert.equal(canTransitionPostingPeriodStatus('Open', 'Locked'), true);
  assert.equal(canTransitionPostingPeriodStatus('Locked', 'Open'), true);
  assert.equal(canTransitionPostingPeriodStatus('Locked', 'Closed'), true);
  assert.equal(canTransitionPostingPeriodStatus('Closed', 'Open'), false);
  assert.equal(canTransitionPostingPeriodStatus('Closed', 'Locked'), false);
  assert.equal(canTransitionPostingPeriodStatus('Closed', 'Closed'), true);

  const periods: AccountingPeriod[] = [
    {
      id: 'per_closed',
      periodCode: '2026-06',
      periodName: 'Juni 2026',
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      status: 'Closed',
      createdAt: '2026-06-01T00:00:00.000Z',
      updatedAt: '2026-07-01T00:00:00.000Z',
    },
    {
      id: 'per_locked',
      periodCode: '2026-10',
      periodName: 'Oktober 2026',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      status: 'Locked',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'per_open',
      periodCode: '2026-12',
      periodName: 'Desember 2026',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'Open',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const closedHit = isDateInClosedPeriod('2026-06-15', [], periods);
  assert.equal(closedHit.locked, true);
  assert.equal(closedHit.status, 'Closed');
  assert.equal(closedHit.periodKey, '2026-06');

  const lockedHit = isDateInClosedPeriod('2026-10-20', [], periods);
  assert.equal(lockedHit.locked, true);
  assert.equal(lockedHit.status, 'Locked');

  const openHit = isDateInClosedPeriod('2026-12-10', [], periods);
  assert.equal(openHit.locked, false);

  const overlapCheck = validatePostingPeriodRange({
    periodCode: '2026-12-B',
    startDate: '2026-12-15',
    endDate: '2027-01-15',
    existingPeriods: periods,
  });
  assert.equal(overlapCheck.valid, false);

  const validRange = validatePostingPeriodRange({
    periodCode: '2027-01',
    startDate: '2027-01-01',
    endDate: '2027-01-31',
    existingPeriods: periods,
  });
  assert.equal(validRange.valid, true);
});

test('SAP Automated Event-Driven Journal Previews balance Debit = Credit across GRPO, GRNI clearing, Forex diff, DO, and A/R Invoice', () => {
  const seed = createInitialSeedState();
  const gl = resolveGlAccountMapping(seed.chartOfAccounts, seed.glAccountDeterminations);
  assert.equal(gl.grni.accountCode, '2102');
  assert.equal(gl.realizedFxGain.accountCode, '7101');
  assert.equal(gl.realizedFxLoss.accountCode, '7201');

  const prod = seed.products[0];
  const grpo: GoodsReceipt = {
    id: 'gr_fx_1',
    grpoNumber: 'GRPO-FX-001',
    purchaseOrderId: 'po_fx_1',
    purchaseOrderNumber: 'PO-FX-001',
    supplierId: seed.suppliers[0].id,
    supplierName: seed.suppliers[0].name,
    warehouseId: seed.warehouses[0].id,
    warehouseName: seed.warehouses[0].name,
    currency: 'USD',
    exchangeRate: 16000,
    receiptDate: '2026-12-03',
    status: 'Open',
    isPosted: true,
    items: [
      {
        id: 'gri_fx_1',
        goodsReceiptId: 'gr_fx_1',
        purchaseOrderId: 'po_fx_1',
        poItemIndex: 0,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        isService: false,
        orderedQty: 10,
        receivedQty: 10,
        invoicedQty: 0,
        returnedQty: 0,
        unitPrice: 100,
        lineTotal: 1000,
      },
    ],
    subtotal: 1000,
    taxAmount: 110,
    totalAmount: 1110,
    createdBy: 'usr_wh',
    createdAt: '2026-12-03T01:00:00.000Z',
    updatedAt: '2026-12-03T01:00:00.000Z',
  };

  // GRPO: Dr 1301 Inventory 16,000,000 / Cr 2102 GRNI 16,000,000
  const grpoLines = buildAutoJournalPreviewForGrpo({
    grpo,
    chartOfAccounts: seed.chartOfAccounts,
    determination: seed.glAccountDeterminations,
  });
  const grpoCheck = validateBalancedJournalLines(grpoLines);
  assert.equal(grpoCheck.valid, true);
  assert.equal(grpoCheck.totalDebitIdr, 16000000);
  assert.equal(grpoLines[0].accountCode, '1301');
  assert.equal(grpoLines[1].accountCode, '2102');

  // AP Invoice with higher USD rate (16,200) + PPN 11% -> clears GRNI 16,000,000, PPN 1,782,000, Realized FX Loss 200,000, Cr A/P 17,982,000
  const apInv: ApInvoice = {
    id: 'ap_fx_1',
    invoiceNumber: 'AP-FX-001',
    purchaseOrderId: 'po_fx_1',
    purchaseOrderNumber: 'PO-FX-001',
    goodsReceiptId: grpo.id,
    sourceGrpoIds: [grpo.id],
    supplierId: seed.suppliers[0].id,
    supplierName: seed.suppliers[0].name,
    currency: 'USD',
    exchangeRate: 16200,
    issueDate: '2026-12-05',
    dueDate: '2027-01-04',
    status: 'Open',
    threeWayMatchStatus: 'MATCHED',
    priceLocked: true,
    items: [
      {
        goodsReceiptItemId: 'gri_fx_1',
        goodsReceiptId: grpo.id,
        purchaseOrderId: 'po_fx_1',
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        isService: false,
        qty: 10,
        unitPrice: 100,
        lineTotal: 1000,
      },
    ],
    subtotal: 1000,
    taxAmount: 110,
    creditMemoAmount: 0,
    debitMemoAmount: 0,
    totalAmount: 1110,
    paidAmount: 0,
    balanceDue: 1110,
    createdBy: 'usr_fin',
    createdAt: '2026-12-05T01:00:00.000Z',
    updatedAt: '2026-12-05T01:00:00.000Z',
  };

  const apLines = buildAutoJournalPreviewForApInvoice({
    apInvoice: apInv,
    goodsReceipts: [grpo],
    chartOfAccounts: seed.chartOfAccounts,
    determination: seed.glAccountDeterminations,
  });
  const apCheck = validateBalancedJournalLines(apLines);
  assert.equal(apCheck.valid, true);
  assert.equal(apCheck.totalDebitIdr, 17982000);
  assert.equal(apCheck.totalCreditIdr, 17982000);
  assert.ok(apLines.some((l) => l.accountCode === '2102' && l.debitIdr === 16000000));
  assert.ok(apLines.some((l) => l.accountCode === '7201' && l.debitIdr === 200000));

  // DO: Dr 5101 COGS / Cr 1301 Inventory
  const deliveryOrder: DeliveryOrder = {
    id: 'do_gl_1',
    doNumber: 'DO-GL-001',
    salesOrderId: 'so_1',
    salesOrderNumber: 'SO-001',
    customerId: seed.customers[0].id,
    customerName: seed.customers[0].name,
    warehouseId: seed.warehouses[0].id,
    warehouseName: seed.warehouses[0].name,
    currency: 'IDR',
    exchangeRate: 16250,
    deliveryDate: '2026-12-06',
    status: 'Open',
    isPosted: true,
    items: [
      {
        id: 'doi_gl_1',
        deliveryOrderId: 'do_gl_1',
        salesOrderId: 'so_1',
        soItemIndex: 0,
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        isService: false,
        orderedQty: 5,
        deliveredQty: 5,
        invoicedQty: 0,
        returnedQty: 0,
        unitPrice: prod.sellPrice,
        lineTotal: prod.sellPrice * 5,
      },
    ],
    subtotal: prod.sellPrice * 5,
    taxAmount: 0,
    totalAmount: prod.sellPrice * 5,
    createdBy: 'usr_wh',
    createdAt: '2026-12-06T01:00:00.000Z',
    updatedAt: '2026-12-06T01:00:00.000Z',
  };
  const doLines = buildAutoJournalPreviewForDo({
    deliveryOrder,
    products: seed.products,
    chartOfAccounts: seed.chartOfAccounts,
    determination: seed.glAccountDeterminations,
  });
  const doCheck = validateBalancedJournalLines(doLines);
  assert.equal(doCheck.valid, true);
  assert.equal(doLines[0].accountCode, '5101');
  assert.equal(doLines[1].accountCode, '1301');

  // AR Invoice: Dr 1201 AR / Cr 4101 Revenue + Cr 2201 PPN Keluaran
  const arInv: ArInvoice = {
    id: 'ar_gl_1',
    invoiceNumber: 'AR-GL-001',
    salesOrderId: 'so_1',
    salesOrderNumber: 'SO-001',
    deliveryOrderId: deliveryOrder.id,
    sourceDoIds: [deliveryOrder.id],
    customerId: seed.customers[0].id,
    customerName: seed.customers[0].name,
    currency: 'IDR',
    exchangeRate: 16250,
    issueDate: '2026-12-07',
    dueDate: '2027-01-06',
    status: 'Open',
    threeWayMatchStatus: 'MATCHED',
    priceLocked: true,
    items: [
      {
        deliveryOrderItemId: 'doi_gl_1',
        deliveryOrderId: deliveryOrder.id,
        salesOrderId: 'so_1',
        productId: prod.id,
        sku: prod.sku,
        productName: prod.name,
        uomCode: prod.uomCode,
        isService: false,
        qty: 5,
        unitPrice: 1000000,
        lineTotal: 5000000,
      },
    ],
    subtotal: 5000000,
    taxAmount: 550000,
    creditMemoAmount: 0,
    debitMemoAmount: 0,
    totalAmount: 5550000,
    paidAmount: 0,
    balanceDue: 5550000,
    createdBy: 'usr_fin',
    createdAt: '2026-12-07T01:00:00.000Z',
    updatedAt: '2026-12-07T01:00:00.000Z',
  };
  const arLines = buildAutoJournalPreviewForArInvoice({
    arInvoice: arInv,
    chartOfAccounts: seed.chartOfAccounts,
    determination: seed.glAccountDeterminations,
  });
  const arCheck = validateBalancedJournalLines(arLines);
  assert.equal(arCheck.valid, true);
  assert.equal(arCheck.totalDebitIdr, 5550000);
  assert.equal(arLines[0].accountCode, '1201');
  assert.equal(arLines[1].accountCode, '4101');
  assert.equal(arLines[2].accountCode, '2201');
});

test('Tahap 2 Migration SQL defines accounting_periods, gl_account_determinations, period triggers, and event-driven posting RPCs', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261204000002_automated_accounting_periods.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  for (const tbl of ['accounting_periods', 'gl_account_determinations', 'journal_entry_lines']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`));
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`));
  }

  for (const fn of [
    'fn_guard_accounting_periods',
    'fn_assert_open_posting_period',
    'fn_enforce_open_posting_period',
    'fn_create_auto_journal_entry',
    'rpc_post_goods_receipt',
    'rpc_post_delivery_order',
    'rpc_post_ap_invoice',
    'rpc_post_ar_invoice',
    'rpc_post_document_return',
    'rpc_record_invoice_payment_atomic',
    'rpc_post_sap_invoice_payment',
    'rpc_manage_posting_period',
    'rpc_upsert_gl_account_determination',
  ]) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`));
  }

  for (const tbl of [
    'journal_entries',
    'journal_entry_lines',
    'goods_receipts',
    'delivery_orders',
    'ap_invoices',
    'ar_invoices',
    'document_returns',
    'invoices',
    'invoice_payments',
    'stock_movements',
  ]) {
    assert.match(sql, new RegExp(`ON public\\.${tbl}\\b`));
  }

  assert.match(sql, /'2102'/);
  assert.match(sql, /'7101'/);
  assert.match(sql, /'7201'/);
});

// ============================================================================
// TAHAP 3 TESTS: INVENTORY VALUATION (FIFO / MOVING AVG) & LANDED COST
// ============================================================================

test('Tahap 3 allocateLandedCostProportionally distributes VALUE, WEIGHT, and QTY with exact rounding reconciliation', () => {
  const items = [
    {
      goodsReceiptItemId: 'gri_a',
      productId: 'prd_a',
      sku: 'SKU-A',
      productName: 'Mesin Bor Impor',
      warehouseId: 'wh_jkt_01',
      qty: 10,
      baseUnitCostIdr: 3000000, // baseValue = 30,000,000
      unitWeightKg: 2.5, // weight = 25 Kg
    },
    {
      goodsReceiptItemId: 'gri_b',
      productId: 'prd_b',
      sku: 'SKU-B',
      productName: 'Bearing Industrial',
      warehouseId: 'wh_jkt_01',
      qty: 50,
      baseUnitCostIdr: 200000, // baseValue = 10,000,000
      unitWeightKg: 1.5, // weight = 75 Kg
    },
    {
      goodsReceiptItemId: 'gri_svc',
      productId: 'prd_svc',
      sku: 'SRV-001',
      productName: 'Jasa Pengurusan PIB',
      qty: 1,
      baseUnitCostIdr: 500000,
      isService: true,
    },
  ];

  // 1) VALUE method: 30M vs 10M (75% / 25%) on Rp 6,000,000 (service excluded)
  const byValue = allocateLandedCostProportionally({
    landedCostId: 'lc_val',
    items,
    totalLandedCostIdr: 6000000,
    method: 'VALUE',
  });
  assert.equal(byValue.allocations.length, 2);
  assert.equal(byValue.totalAllocatedIdr, 6000000);
  assert.equal(byValue.allocations[0].allocatedCostIdr, 4500000);
  assert.equal(byValue.allocations[0].allocatedUnitCostIdr, 450000);
  assert.equal(byValue.allocations[0].newUnitCostIdr, 3450000);
  assert.equal(byValue.allocations[1].allocatedCostIdr, 1500000);

  // 2) WEIGHT method: 25 Kg vs 75 Kg (25% / 75%) on Rp 6,000,000
  const byWeight = allocateLandedCostProportionally({
    landedCostId: 'lc_wgt',
    items,
    totalLandedCostIdr: 6000000,
    method: 'WEIGHT',
  });
  assert.equal(byWeight.totalAllocatedIdr, 6000000);
  assert.equal(byWeight.allocations[0].allocatedCostIdr, 1500000);
  assert.equal(byWeight.allocations[1].allocatedCostIdr, 4500000);

  // 3) QTY method with odd Rupiah total -> exact sum reconciliation
  const byQty = allocateLandedCostProportionally({
    landedCostId: 'lc_qty',
    items,
    totalLandedCostIdr: 1000001,
    method: 'QTY',
  });
  assert.equal(byQty.totalAllocatedIdr, 1000001);
  const sum = byQty.allocations.reduce((s, a) => s + a.allocatedCostIdr, 0);
  assert.equal(Math.round(sum * 100) / 100, 1000001);
});

test('Tahap 3 consumeInventoryCostLayers supports FIFO oldest-first vs Moving Average per warehouse', () => {
  const baseLayers: InventoryCostLayer[] = [
    {
      id: 'lay_1',
      productId: 'prd_x',
      productSku: 'SKU-X',
      productName: 'Barang X',
      warehouseId: 'wh_1',
      goodsReceiptId: 'gr_1',
      goodsReceiptItemId: 'gri_1',
      sourceType: 'GRPO',
      sourceDocumentNumber: 'GRPO-01',
      layerDate: '2026-10-01',
      valuationMethod: 'FIFO',
      initialQty: 5,
      remainingQty: 5,
      baseUnitCostIdr: 100000,
      landedUnitCostIdr: 0,
      unitCostIdr: 100000,
      totalCostIdr: 500000,
      batchNumber: 'BATCH-OCT',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
    },
    {
      id: 'lay_2',
      productId: 'prd_x',
      productSku: 'SKU-X',
      productName: 'Barang X',
      warehouseId: 'wh_1',
      goodsReceiptId: 'gr_2',
      goodsReceiptItemId: 'gri_2',
      sourceType: 'GRPO',
      sourceDocumentNumber: 'GRPO-02',
      layerDate: '2026-11-01',
      valuationMethod: 'FIFO',
      initialQty: 5,
      remainingQty: 5,
      baseUnitCostIdr: 200000,
      landedUnitCostIdr: 0,
      unitCostIdr: 200000,
      totalCostIdr: 1000000,
      batchNumber: 'BATCH-NOV',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
    {
      id: 'lay_other_wh',
      productId: 'prd_x',
      productSku: 'SKU-X',
      productName: 'Barang X',
      warehouseId: 'wh_2',
      sourceType: 'GRPO',
      sourceDocumentNumber: 'GRPO-WH2',
      layerDate: '2026-09-01',
      valuationMethod: 'FIFO',
      initialQty: 10,
      remainingQty: 10,
      baseUnitCostIdr: 50000,
      landedUnitCostIdr: 0,
      unitCostIdr: 50000,
      totalCostIdr: 500000,
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
  ];

  // FIFO consumes 5 from lay_1 (100k) + 2 from lay_2 (200k) = 900k total, wh_2 untouched
  const fifoRes = consumeInventoryCostLayers({
    layers: baseLayers,
    productId: 'prd_x',
    warehouseId: 'wh_1',
    qty: 7,
    valuationMethod: 'FIFO',
    fallbackUnitCostIdr: 150000,
  });
  assert.equal(fifoRes.totalCogsIdr, 900000);
  assert.equal(fifoRes.resolvedBatchNumber, 'BATCH-OCT');
  assert.equal(fifoRes.updatedLayers.find((l) => l.id === 'lay_1')?.remainingQty, 0);
  assert.equal(fifoRes.updatedLayers.find((l) => l.id === 'lay_2')?.remainingQty, 3);
  assert.equal(fifoRes.updatedLayers.find((l) => l.id === 'lay_other_wh')?.remainingQty, 10);

  // Moving Average averages active wh_1 layers: (5*100k + 5*200k) / 10 = 150k/unit -> 7 * 150k = 1,050,000
  const avgRes = consumeInventoryCostLayers({
    layers: baseLayers,
    productId: 'prd_x',
    warehouseId: 'wh_1',
    qty: 7,
    valuationMethod: 'MOVING_AVERAGE',
    fallbackUnitCostIdr: 100000,
  });
  assert.equal(avgRes.unitCogsIdr, 150000);
  assert.equal(avgRes.totalCogsIdr, 1050000);
});

test('Tahap 3 applyLandedCostToLayers splits inventory capitalization vs sold COGS adjustment and generates balanced GL journal', () => {
  const seed = createInitialSeedState();
  const layers: InventoryCostLayer[] = [
    {
      id: 'lay_lc_1',
      productId: 'prd_15',
      productSku: 'TLS-DRL-015',
      productName: 'Mesin Bor',
      warehouseId: 'wh_jkt_01',
      goodsReceiptId: 'grpo_test',
      goodsReceiptItemId: 'gri_test_1',
      sourceType: 'GRPO',
      sourceDocumentNumber: 'GRPO-TEST',
      layerDate: '2026-12-01',
      valuationMethod: 'FIFO',
      initialQty: 10,
      remainingQty: 6, // 6 still in warehouse, 4 already issued/sold
      baseUnitCostIdr: 2000000,
      landedUnitCostIdr: 0,
      unitCostIdr: 2000000,
      totalCostIdr: 12000000,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const { allocations } = allocateLandedCostProportionally({
    landedCostId: 'lc_test',
    totalLandedCostIdr: 1000000,
    method: 'VALUE',
    items: [
      {
        goodsReceiptItemId: 'gri_test_1',
        productId: 'prd_15',
        sku: 'TLS-DRL-015',
        productName: 'Mesin Bor',
        warehouseId: 'wh_jkt_01',
        qty: 10,
        baseUnitCostIdr: 2000000,
      },
    ],
  });

  const applied = applyLandedCostToLayers({
    layers,
    allocations,
    goodsReceiptId: 'grpo_test',
    landedCostNumber: 'LC-TEST-01',
  });
  assert.equal(applied.inventoryCapitalizedIdr, 600000);
  assert.equal(applied.cogsAdjustedIdr, 400000);
  const updated = applied.updatedLayers[0];
  assert.equal(updated.landedUnitCostIdr, 100000);
  assert.equal(updated.unitCostIdr, 2100000);
  assert.equal(updated.totalCostIdr, 12600000);

  const lcDoc: LandedCost = {
    id: 'lc_test',
    landedCostNumber: 'LC-TEST-01',
    goodsReceiptId: 'grpo_test',
    goodsReceiptNumber: 'GRPO-TEST',
    vendorName: 'PT Cargo Laut',
    postingDate: '2026-12-02',
    allocationMethod: 'VALUE',
    creditAccountType: 'AP',
    currency: 'IDR',
    exchangeRate: 16200,
    customsDutyIdr: 600000,
    oceanFreightIdr: 400000,
    insuranceIdr: 0,
    otherChargesIdr: 0,
    totalLandedCostIdr: 1000000,
    charges: [],
    allocations,
    status: 'Posted',
    isPosted: true,
    createdBy: 'usr_fin',
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  };

  const journal = buildAutoJournalPreviewForLandedCost({
    landedCost: lcDoc,
    inventoryCapitalizedIdr: applied.inventoryCapitalizedIdr,
    cogsAdjustedIdr: applied.cogsAdjustedIdr,
    chartOfAccounts: seed.chartOfAccounts,
    determination: seed.glAccountDeterminations,
  });
  const check = validateBalancedJournalLines(journal);
  assert.equal(check.valid, true);
  assert.equal(check.totalDebitIdr, 1000000);
  assert.equal(check.totalCreditIdr, 1000000);
  assert.ok(journal.some((l) => l.accountCode === '1301' && l.debitIdr === 600000));
  assert.ok(journal.some((l) => l.accountCode === '5101' && l.debitIdr === 400000));
  assert.ok(journal.some((l) => l.accountCode === '2101' && l.creditIdr === 1000000));
});

test('Tahap 3 buildProductStockCard builds chronological Stock Card including Landed Cost uplift and Seed Integrity passes', () => {
  const seed = createInitialSeedState();
  const bor = seed.products.find((p) => p.id === 'prd_15');
  assert.ok(bor);

  const card = buildProductStockCard({
    product: bor,
    warehouseId: 'wh_jkt_01',
    movements: seed.stockMovements,
    costLayers: seed.inventoryCostLayers,
    landedCosts: seed.landedCosts,
    warehouses: seed.warehouses,
    usdToIdrRate: seed.settings.defaultExchangeRateUsdIdr,
  });
  assert.ok(card.rows.length >= 1);
  assert.equal(card.closingQty, bor.warehouseStocks['wh_jkt_01']);

  const summaries = computeProductValuationSummary({
    products: seed.products,
    costLayers: seed.inventoryCostLayers,
    usdToIdrRate: seed.settings.defaultExchangeRateUsdIdr,
  });
  assert.ok(summaries.some((s) => s.productId === 'prd_06' && s.totalLandedCostIdr > 0));

  const singleLayer = createCostLayerFromGrpoItem({
    id: 'cl_tmp',
    product: bor,
    warehouseId: 'wh_jkt_01',
    sourceDocumentNumber: 'GRPO-X',
    layerDate: '2026-12-03',
    qty: 4,
    baseUnitCostIdr: 3100000,
  });
  const newAvg = recalculateProductMovingAvgCostIdr({
    product: bor,
    costLayers: [...seed.inventoryCostLayers, singleLayer],
    usdToIdrRate: seed.settings.defaultExchangeRateUsdIdr,
    warehouseId: 'wh_jkt_01',
  });
  assert.ok(newAvg > 2880000);

  // Verify seed + remapper UUID integrity for Tahap 3 arrays
  assert.ok(seed.goodsReceipts.length >= 2);
  assert.ok(seed.inventoryCostLayers.length >= 7);
  assert.ok(seed.landedCosts.length >= 1);
  const remapped = remapSeedStateForCompany(
    seed,
    '11111111-1111-4111-8111-111111111111',
    'usr_admin_01'
  );
  assert.equal(remapped.goodsReceipts.length, seed.goodsReceipts.length);
  assert.equal(remapped.inventoryCostLayers.length, seed.inventoryCostLayers.length);
  assert.equal(remapped.landedCosts.length, seed.landedCosts.length);
  const lc0 = remapped.landedCosts[0];
  assert.ok(remapped.goodsReceipts.some((g) => g.id === lc0.goodsReceiptId));
  assert.equal(createEmptyErpState().landedCosts.length, 0);
});

test('Tahap 3 Migration SQL defines inventory_cost_layers, landed_costs, landed_cost_allocations, COGS functions, and rpc_post_landed_cost', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261204000003_inventory_valuation_landed_cost.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  for (const tbl of ['inventory_cost_layers', 'landed_costs', 'landed_cost_allocations']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`));
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`));
  }

  for (const fn of [
    'fn_recalculate_inventory_valuation',
    'fn_consume_inventory_layers_for_do',
    'rpc_post_goods_receipt',
    'rpc_post_landed_cost',
    'rpc_post_delivery_order',
  ]) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`));
  }

  assert.match(sql, /trg_enforce_open_posting_period_landed_costs/);
  assert.match(sql, /'VALUE'.*'WEIGHT'.*'QTY'/s);
  assert.match(sql, /valuation_method/);
  assert.match(sql, /unit_weight_kg/);
});

// =========================================================================
// TAHAP 4: INTERNAL CONTROL, FIELD-LEVEL AUDIT TRAIL & APPROVAL WORKFLOW
// =========================================================================

test('Tahap 4 RBAC discount caps and hierarchical approval permissions behave accurately', () => {
  assert.equal(ROLE_MAX_DISCOUNT_PERCENT.Sales, 5);
  assert.equal(getRoleMaxDiscountPercent('Sales'), 5);
  assert.equal(getRoleMaxDiscountPercent('Purchasing'), 5);
  assert.equal(getRoleMaxDiscountPercent('Manager'), 15);
  assert.equal(getRoleMaxDiscountPercent('Direktur'), 100);
  assert.equal(getRoleMaxDiscountPercent('Viewer'), 0);

  // Custom override map via ApprovalRule
  assert.equal(getRoleMaxDiscountPercent('Sales', { Sales: 8 }), 8);

  // Hierarchical decision authority
  assert.equal(canDecideApproval('Manager', 'Manager'), true);
  assert.equal(canDecideApproval('Manager', 'Direktur'), false);
  assert.equal(canDecideApproval('Direktur', 'Manager'), true);
  assert.equal(canDecideApproval('Direktur', 'Direktur'), true);
  assert.equal(canDecideApproval('Sales', 'Manager'), false);
  assert.equal(hasPermission('Manager', 'approval:review'), true);
  assert.equal(hasPermission('Direktur', 'approval:rules'), true);
  assert.equal(hasPermission('Manager', 'approval:rules'), false);
});

test('Tahap 4 computeCustomerOverdueArIdr & evaluateSalesOrderApprovalNeeds trigger Manager/Direktur approvals and block Blacklisted buyers', () => {
  const seed = createInitialSeedState();
  const baseCustomer: Customer = {
    ...seed.customers[0],
    id: 'cust_test_apr',
    name: 'PT Uji Approval',
    verificationStatus: 'Verified',
    paymentScheme: 'TOP 30 Hari',
    paymentTermDays: 30,
    creditLimit: 50_000_000,
  };

  const overdueInv = {
    ...seed.invoices[0],
    id: 'inv_od_test',
    ledgerType: 'AR' as const,
    counterpartyId: 'cust_test_apr',
    balanceDue: 12_000_000,
    currency: 'IDR' as const,
    exchangeRate: 16250,
    status: 'UNPAID' as const,
    dueDate: '2026-10-01',
  };
  const overdueAmount = computeCustomerOverdueArIdr({
    invoices: [overdueInv],
    customerId: 'cust_test_apr',
    referenceDateIso: '2026-12-04',
  });
  assert.equal(overdueAmount, 12_000_000);

  // 1. Discount > 5% (Sales cap) -> requires Manager approval
  const discEval = evaluateSalesOrderApprovalNeeds({
    customer: baseCustomer,
    newOrderAmountIdr: 10_000_000,
    openArIdr: 0,
    overdueArIdr: 0,
    maxDiscountPercent: 8,
    actorRole: 'Sales',
    rules: seed.approvalRules,
  });
  assert.equal(discEval.blocked, false);
  assert.equal(discEval.needsApproval, true);
  assert.equal(discEval.requiredApproverRole, 'Manager');
  assert.ok(discEval.triggerReasons.includes('DISCOUNT_LIMIT_EXCEEDED'));

  // 2. Massive Discount > 15% -> escalates to Direktur
  const hugeDiscEval = evaluateSalesOrderApprovalNeeds({
    customer: baseCustomer,
    newOrderAmountIdr: 10_000_000,
    openArIdr: 0,
    overdueArIdr: 0,
    maxDiscountPercent: 20,
    actorRole: 'Sales',
    rules: seed.approvalRules,
  });
  assert.equal(hugeDiscEval.needsApproval, true);
  assert.equal(hugeDiscEval.requiredApproverRole, 'Direktur');

  // 3. Overdue AR triggers Manager
  const overdueEval = evaluateSalesOrderApprovalNeeds({
    customer: baseCustomer,
    newOrderAmountIdr: 10_000_000,
    openArIdr: 12_000_000,
    overdueArIdr: overdueAmount,
    maxDiscountPercent: 0,
    actorRole: 'Sales',
    rules: seed.approvalRules,
  });
  assert.equal(overdueEval.needsApproval, true);
  assert.ok(overdueEval.triggerReasons.includes('OVERDUE_RECEIVABLE'));

  // 4. Credit Limit exceeded -> Direktur
  const clEval = evaluateSalesOrderApprovalNeeds({
    customer: baseCustomer,
    newOrderAmountIdr: 45_000_000,
    openArIdr: 15_000_000,
    overdueArIdr: 0,
    maxDiscountPercent: 0,
    actorRole: 'Sales',
    rules: seed.approvalRules,
  });
  assert.equal(clEval.needsApproval, true);
  assert.equal(clEval.requiredApproverRole, 'Direktur');
  assert.ok(clEval.triggerReasons.includes('CREDIT_LIMIT_EXCEEDED'));

  // 5. Blacklisted customer -> blocked hard
  const blockedEval = evaluateSalesOrderApprovalNeeds({
    customer: { ...baseCustomer, verificationStatus: 'Blacklisted' },
    newOrderAmountIdr: 1_000_000,
    openArIdr: 0,
    overdueArIdr: 0,
    actorRole: 'Sales',
  });
  assert.equal(blockedEval.blocked, true);
  assert.equal(blockedEval.needsApproval, false);
});

test('Tahap 4 evaluatePurchaseOrderApprovalNeeds escalates PO > threshold to Direktur', () => {
  const customRules: ApprovalRule[] = [
    {
      id: 'rule_po',
      ruleCode: 'RULE-PO-TEST',
      ruleName: 'PO High Value',
      documentType: 'PURCHASE_ORDER',
      triggerType: 'PO_AMOUNT_THRESHOLD',
      thresholdAmountIdr: 10_000_000,
      maxDiscountPercent: 0,
      escalationAmountIdr: 50_000_000,
      requiredApproverRole: 'Manager',
      active: true,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const underLimit = evaluatePurchaseOrderApprovalNeeds({
    poTotalIdr: 30_000_000,
    managerLimitIdr: 25_000_000,
    rules: customRules,
  });
  assert.equal(underLimit.requiredApproverRole, 'Manager');

  const overLimit = evaluatePurchaseOrderApprovalNeeds({
    poTotalIdr: 75_000_000,
    managerLimitIdr: 25_000_000,
    rules: customRules,
  });
  assert.equal(overLimit.requiredApproverRole, 'Direktur');
});

test('Tahap 4 computeChangedFieldsDiff, formatFieldLevelAuditEntries & canDeleteDocumentSafely enforce internal control', () => {
  const diff = computeChangedFieldsDiff(
    { sellPrice: 2800000, creditLimit: 50000000, updatedAt: '2026-12-01T00:00:00Z' },
    { sellPrice: 3150000, creditLimit: 50000000, updatedAt: '2026-12-04T00:00:00Z' }
  );
  assert.deepEqual(Object.keys(diff), ['sellPrice']);
  assert.equal(diff.sellPrice.old_value, 2800000);
  assert.equal(diff.sellPrice.new_value, 3150000);

  const logs: AuditLog[] = [
    {
      id: 'aud_1',
      actorId: 'usr_dir',
      actorEmail: 'direktur@domestiq.id',
      actorRole: 'Direktur',
      action: 'UPDATE',
      module: 'Master Produk',
      tableName: 'products',
      recordId: 'prd_15',
      targetId: 'prd_15',
      targetLabel: 'TLS-DRL-015',
      details: 'Perubahan harga jual',
      changedFields: diff,
      createdAt: '2026-12-04T02:00:00Z',
    },
    {
      id: 'aud_legacy',
      actorId: 'usr_mgr',
      actorEmail: 'manager@domestiq.id',
      actorRole: 'Manager',
      action: 'UPDATE',
      module: 'Master Produk',
      targetId: 'prd_15',
      details: 'Update legacy ||DIFF:[{"field":"minStock","before":5,"after":12}]',
      createdAt: '2026-12-03T01:00:00Z',
    },
  ];
  const timeline = formatFieldLevelAuditEntries(logs, ['prd_15', 'TLS-DRL-015']);
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].id, 'aud_1');
  assert.equal(timeline[0].diffs[0].field, 'sellPrice');
  assert.equal(timeline[1].diffs[0].field, 'minStock');
  assert.equal(timeline[1].diffs[0].newValue, '12');

  // Delete protection checks
  assert.equal(canDeleteDocumentSafely({ docLabel: 'PO-01', status: 'Draft' }).allowed, true);
  assert.equal(canDeleteDocumentSafely({ docLabel: 'PO-02', status: 'Cancelled' }).allowed, true);
  assert.equal(canDeleteDocumentSafely({ docLabel: 'PO-03', status: 'Closed' }).allowed, false);
  assert.equal(canDeleteDocumentSafely({ docLabel: 'GRPO-01', status: 'Posted', isPosted: true }).allowed, false);
  assert.equal(canDeleteDocumentSafely({ docLabel: 'INV-01', status: 'PARTIAL', paidAmount: 500000 }).allowed, false);
  assert.equal(canDeleteDocumentSafely({ docLabel: 'SO-01', status: 'Confirmed', fulfilledQtyTotal: 3 }).allowed, false);
});

test('Tahap 4 Seed & Remapper integrity preserves approvalRules, approvalRequests & structured auditLogs', () => {
  const seed = createInitialSeedState();
  assert.ok(seed.approvalRules.length >= 4);
  assert.ok(seed.approvalRequests.length >= 2);
  assert.ok(seed.auditLogs.some((a) => Boolean(a.changedFields && Object.keys(a.changedFields).length > 0)));

  const remapped = remapSeedStateForCompany(
    seed,
    '22222222-2222-4222-8222-222222222222',
    'usr_admin_01'
  );
  assert.equal(remapped.approvalRules.length, seed.approvalRules.length);
  assert.equal(remapped.approvalRequests.length, seed.approvalRequests.length);
  for (const req of remapped.approvalRequests) {
    assert.ok(validateBlueprintId(req.id));
    if (req.documentType === 'PURCHASE_ORDER') {
      assert.ok(remapped.purchaseOrders.some((p) => p.id === req.documentId));
    } else if (req.documentType === 'SALES_ORDER') {
      assert.ok(remapped.salesOrders.some((s) => s.id === req.documentId));
    }
  }
  assert.equal(createEmptyErpState().approvalRules.length, 0);
  assert.equal(createEmptyErpState().approvalRequests.length, 0);
});

test('Tahap 4 Migration SQL defines audit_logs, triggers, DELETE protection, approval_rules, approval_requests, and RPCs', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261204000004_audit_trail_and_approvals.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.match(sql, /ALTER TABLE public\.audit_logs\b/);
  for (const tbl of ['approval_rules', 'approval_requests']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`));
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`));
  }

  for (const fn of [
    'fn_capture_field_level_audit',
    'fn_prevent_delete_field_audit_logs',
    'fn_prevent_delete_posted_or_closed_document',
    'rpc_evaluate_sales_order_approval',
    'rpc_process_approval_decision',
  ]) {
    assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`));
  }

  assert.match(sql, /changed_fields\s+JSONB/);
  assert.match(sql, /old_value/);
  assert.match(sql, /new_value/);
  assert.match(sql, /trg_prevent_mutate_field_audit_logs/);
  assert.match(sql, /trg_field_audit_%I/);
  assert.match(sql, /'products'/);
  assert.match(sql, /'customers'/);
  assert.match(sql, /'purchase_orders'/);
  assert.match(sql, /'sales_orders'/);
  assert.match(sql, /'journal_entries'/);
});
