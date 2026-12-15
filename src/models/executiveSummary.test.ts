import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createInitialSeedState } from './seedData';
import {
  buildExecutiveContributions,
  calculateTotalStockValueIdr,
  computeBalanceSheet,
  computeIncomeStatement,
  computeMonthlyPerformance,
  computeTrialBalance,
  convertToIdr,
  isCashBankAccount,
  summarizeAgingReport,
} from './erpLogic';
import {
  formatTrendPercentDisplay,
  parseExecutiveSummaryRpcResult,
  resolveExecutivePeriodDateRange,
} from './executiveSummary';

test('Seed executive financial parity matches expected revenue, GP, expenses, net income, cash & stock valuation', () => {
  const seed = createInitialSeedState();
  const rate = seed.settings.defaultExchangeRateUsdIdr;

  const inc = computeIncomeStatement(seed.chartOfAccounts, seed.journalEntries);
  assert.equal(inc.totalRevenueIdr, 122_705_000);
  assert.equal(inc.totalCogsIdr, 96_545_000);
  assert.equal(inc.grossProfitIdr, 26_160_000);
  assert.equal(inc.totalExpensesIdr, 18_550_000);
  assert.equal(inc.netIncomeIdr, 7_610_000);

  const bs = computeBalanceSheet(seed.chartOfAccounts, seed.journalEntries);
  assert.equal(bs.isBalanced, true);
  assert.ok(bs.totalAssetsIdr > 0);

  const tb = computeTrialBalance(seed.chartOfAccounts, seed.journalEntries);
  const cashAndBankIdr = tb.rows
    .filter((r) => isCashBankAccount(r.account))
    .reduce((s, r) => s + r.closingBalanceIdr, 0);
  assert.ok(cashAndBankIdr > 0);

  const stockValuationIdr = calculateTotalStockValueIdr(seed.products, rate);
  assert.ok(stockValuationIdr > 0);

  const arAging = summarizeAgingReport(seed.invoices, 'AR', rate);
  const apAging = summarizeAgingReport(seed.invoices, 'AP', rate);
  const openArTotal = seed.invoices
    .filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0)
    .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0);
  const openApTotal = seed.invoices
    .filter((i) => i.ledgerType === 'AP' && i.balanceDue > 0)
    .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0);

  assert.equal(
    Math.round(Object.values(arAging).reduce((s, v) => s + v, 0)),
    Math.round(openArTotal)
  );
  assert.equal(
    Math.round(Object.values(apAging).reduce((s, v) => s + v, 0)),
    Math.round(openApTotal)
  );

  const mp = computeMonthlyPerformance(
    seed.chartOfAccounts,
    seed.journalEntries,
    seed.purchaseOrders,
    seed.salesOrders,
    rate
  );
  assert.equal(mp.totalRevenueIdr, inc.totalRevenueIdr);
  assert.equal(mp.totalNetIncomeIdr, inc.netIncomeIdr);

  const contrib = buildExecutiveContributions({
    purchaseOrders: seed.purchaseOrders,
    salesOrders: seed.salesOrders,
    products: seed.products,
    usdToIdrRate: rate,
  });
  assert.ok(contrib.topCustomers.length > 0);
  assert.ok(contrib.topSuppliers.length > 0);
  assert.ok(contrib.stockByCategory.length > 0);
});

test('formatTrendPercentDisplay handles n/a and caps extreme positive/negative percentages', () => {
  assert.deepEqual(
    formatTrendPercentDisplay({ percent: null, direction: 'flat' }),
    { text: 'n/a', isNa: true, clamped: false }
  );
  assert.deepEqual(
    formatTrendPercentDisplay({ percent: Number.NaN, direction: 'up' }),
    { text: 'n/a', isNa: true, clamped: false }
  );
  assert.deepEqual(
    formatTrendPercentDisplay({ percent: 24.5, direction: 'up' }),
    { text: '+24.5%', isNa: false, clamped: false }
  );
  assert.deepEqual(
    formatTrendPercentDisplay({ percent: -12.4, direction: 'down' }),
    { text: '-12.4%', isNa: false, clamped: false }
  );
  assert.deepEqual(
    formatTrendPercentDisplay({ percent: 5400, direction: 'up' }),
    { text: '+>999%', isNa: false, clamped: true }
  );
  assert.deepEqual(
    formatTrendPercentDisplay({ percent: -2500, direction: 'down' }),
    { text: '<-999%', isNa: false, clamped: true }
  );
});

test('resolveExecutivePeriodDateRange maps all presets deterministically', () => {
  const ref = new Date('2026-12-14T10:00:00Z');
  assert.deepEqual(resolveExecutivePeriodDateRange('all', ref), {
    startDate: null,
    endDate: null,
    label: 'Semua Periode',
  });
  assert.deepEqual(resolveExecutivePeriodDateRange('month', ref), {
    startDate: '2026-12-01',
    endDate: '2026-12-14',
    label: 'Bulan Berjalan',
  });
  assert.deepEqual(resolveExecutivePeriodDateRange('3m', ref), {
    startDate: '2026-10-01',
    endDate: '2026-12-14',
    label: '3 Bulan Terakhir',
  });
  assert.deepEqual(resolveExecutivePeriodDateRange('6m', ref), {
    startDate: '2026-07-01',
    endDate: '2026-12-14',
    label: '6 Bulan Terakhir',
  });
  assert.deepEqual(resolveExecutivePeriodDateRange('ytd', ref), {
    startDate: '2026-01-01',
    endDate: '2026-12-14',
    label: 'YTD 2026',
  });
});

test('parseExecutiveSummaryRpcResult parses RPC JSON payload and fills safe defaults', () => {
  assert.equal(parseExecutiveSummaryRpcResult(null), null);
  const parsed = parseExecutiveSummaryRpcResult({
    companyId: 'comp-1',
    period: { startDate: '2026-01-01', endDate: '2026-12-31' },
    incomeStatement: {
      revenues: [{ accountId: 'a1', code: '4101', name: 'Penjualan', category: 'Pendapatan', amountIdr: 122705000 }],
      cogs: [],
      expenses: [],
      totalRevenueIdr: 122705000,
      totalCogsIdr: 96545000,
      grossProfitIdr: 26160000,
      totalExpensesIdr: 18550000,
      netIncomeIdr: 7610000,
    },
    balanceSheet: {
      isBalanced: true,
      totalAssetsIdr: 500000000,
      totalLiabilitiesIdr: 100000000,
      totalEquityIdr: 400000000,
    },
    cashAndBankIdr: 250000000,
    totalStockValueIdr: 80000000,
    totalArIdr: 45000000,
    totalApIdr: 20000000,
    netWorkingCapitalIdr: 355000000,
    arAging: { 'Belum Jatuh Tempo': 30000000, '1-30 Hari': 15000000 },
    apAging: { 'Belum Jatuh Tempo': 20000000 },
    outstandingPo: { count: 3, totalIdr: 42000000, overdueCount: 1 },
    outstandingSo: { count: 2, totalIdr: 68000000 },
    overdueInvoices: { count: 1, totalIdr: 15000000 },
    monthlyPerformance: {
      months: [
        {
          monthKey: '2026-12',
          monthLabel: 'Des 2026',
          revenueIdr: 122705000,
          cogsIdr: 96545000,
          grossProfitIdr: 26160000,
          grossMarginPercent: 21.3,
          operatingExpensesIdr: 18550000,
          netIncomeIdr: 7610000,
          netMarginPercent: 6.2,
          poCount: 4,
          poTotalIdr: 50000000,
          soCount: 5,
          soTotalIdr: 122705000,
        },
      ],
      totalRevenueIdr: 122705000,
      totalCogsIdr: 96545000,
      totalGrossProfitIdr: 26160000,
      totalOperatingExpensesIdr: 18550000,
      totalNetIncomeIdr: 7610000,
      totalPoIdr: 50000000,
      totalSoIdr: 122705000,
    },
    alerts: { lowStockCount: 2, outOfStockCount: 1, pendingApprovalsCount: 1 },
  });

  assert.ok(parsed);
  assert.equal(parsed.companyId, 'comp-1');
  assert.equal(parsed.incomeStatement.netIncomeIdr, 7610000);
  assert.equal(parsed.balanceSheet.isBalanced, true);
  assert.equal(parsed.arAging['> 90 Hari'], 0);
  assert.equal(parsed.outstandingPo.overdueCount, 1);
  assert.equal(parsed.monthlyPerformance.months.length, 1);
  assert.equal(parsed.alerts.lowStockCount, 2);
});

test('Split 20261217 migrations define aggregate views, executive RPC, reset-aware triggers, and two-step atomic reset RPC', () => {
  const readMig = (name: string) =>
    fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations', name), 'utf8');

  const viewsSql = readMig('20261217000001_executive_views.sql');
  assert.match(viewsSql, /CREATE OR REPLACE VIEW public\.v_executive_inventory_valuation\b/);
  assert.match(viewsSql, /CREATE OR REPLACE VIEW public\.v_executive_invoice_aging\b/);

  const rpcSql = readMig('20261217000002_executive_rpc.sql');
  assert.match(rpcSql, /CREATE OR REPLACE FUNCTION public\.rpc_get_executive_summary\b/);
  assert.doesNotMatch(rpcSql, /\bv_monthly_totals\b/);

  const trigSql = readMig('20261217000003_immutable_triggers.sql');
  assert.match(trigSql, /domestiq\.authorized_director_reset/);
  assert.match(trigSql, /COALESCE\(NULLIF\(v_new_json, '\{\}'::jsonb\), v_old_json/);

  const resetSql = readMig('20261217000004_atomic_reset.sql');
  assert.match(resetSql, /CREATE TABLE IF NOT EXISTS public\.company_reset_challenges\b/);
  assert.match(resetSql, /CREATE OR REPLACE FUNCTION public\.rpc_request_database_reset\b/);
  assert.match(resetSql, /CREATE OR REPLACE FUNCTION public\.rpc_reset_company_database_atomic\b/);
  assert.match(resetSql, /IF NOT FOUND OR v_challenge\.id IS NULL THEN/);
  assert.doesNotMatch(resetSql, /\$1/);
  assert.match(resetSql.trimEnd(), /\$fn\$;$/);

  const resetGrantsSql = readMig('20261217000005_atomic_reset_grants.sql');
  assert.match(resetGrantsSql, /DO \$grants\$/);
  assert.match(resetGrantsSql, /GRANT EXECUTE ON FUNCTION public\.rpc_reset_company_database_atomic\(UUID, TEXT, UUID\) TO authenticated/);
  assert.match(resetGrantsSql, /pg_notify\('pgrst', 'reload schema'\)/);
});
