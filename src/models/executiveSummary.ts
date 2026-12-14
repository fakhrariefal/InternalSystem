import type {
  AgingBucket,
  BalanceSheetSummary,
  IncomeStatementSummary,
  MonthlyPerformanceSummary,
} from './erpLogic';

export type ExecutivePeriodPreset = 'all' | 'month' | '3m' | '6m' | 'ytd';

export interface ExecutiveContributionItem {
  id: string;
  name: string;
  count: number;
  amountIdr: number;
  sharePercent: number;
}

export interface ExecutiveSummaryResult {
  companyId: string;
  generatedAt: string;
  period: {
    startDate: string | null;
    endDate: string | null;
  };
  incomeStatement: IncomeStatementSummary;
  balanceSheet: BalanceSheetSummary;
  cashAndBankIdr: number;
  totalStockValueIdr: number;
  totalArIdr: number;
  totalApIdr: number;
  netWorkingCapitalIdr: number;
  arAging: Record<AgingBucket, number>;
  apAging: Record<AgingBucket, number>;
  outstandingPo: {
    count: number;
    totalIdr: number;
    overdueCount: number;
  };
  outstandingSo: {
    count: number;
    totalIdr: number;
  };
  overdueInvoices: {
    count: number;
    totalIdr: number;
  };
  monthlyPerformance: MonthlyPerformanceSummary;
  contributions: {
    topCustomers: ExecutiveContributionItem[];
    topSuppliers: ExecutiveContributionItem[];
    stockByCategory: ExecutiveContributionItem[];
  };
  alerts: {
    lowStockCount: number;
    outOfStockCount: number;
    pendingApprovalsCount: number;
  };
}

export interface DatabaseResetChallenge {
  companyId: string;
  challengeToken: string;
  expiresAt: string;
  requiredPhrase: 'KOSONGKAN';
  source: 'supabase_rpc' | 'preview';
}

export const MAX_TREND_PERCENT_CAP = 999;

export function formatTrendPercentDisplay(
  trend: { percent: number | null; direction: 'up' | 'down' | 'flat' },
  maxCap: number = MAX_TREND_PERCENT_CAP
): { text: string; isNa: boolean; clamped: boolean } {
  if (trend.percent === null || !Number.isFinite(trend.percent)) {
    return { text: 'n/a', isNa: true, clamped: false };
  }
  const safeCap = Math.max(10, Math.floor(Math.abs(maxCap)));
  if (trend.percent >= safeCap) {
    return { text: `+>${safeCap}%`, isNa: false, clamped: true };
  }
  if (trend.percent <= -safeCap) {
    return { text: `<-${safeCap}%`, isNa: false, clamped: true };
  }
  const rounded = Math.round(trend.percent * 10) / 10;
  return {
    text: `${rounded > 0 ? '+' : ''}${rounded}%`,
    isNa: false,
    clamped: false,
  };
}

export function resolveExecutivePeriodDateRange(
  preset: ExecutivePeriodPreset,
  now: Date = new Date()
): { startDate: string | null; endDate: string | null; label: string } {
  const endDate = now.toISOString().slice(0, 10);
  if (preset === 'all') {
    return { startDate: null, endDate: null, label: 'Semua Periode' };
  }
  if (preset === 'month') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return {
      startDate: start.toISOString().slice(0, 10),
      endDate,
      label: 'Bulan Berjalan',
    };
  }
  if (preset === 'ytd') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    return {
      startDate: start.toISOString().slice(0, 10),
      endDate,
      label: `YTD ${now.getUTCFullYear()}`,
    };
  }
  const monthsBack = preset === '6m' ? 5 : 2;
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate,
    label: preset === '6m' ? '6 Bulan Terakhir' : '3 Bulan Terakhir',
  };
}

function toNum(v: unknown, fallback: number = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toStr(v: unknown, fallback: string = ''): string {
  return typeof v === 'string' ? v : v == null ? fallback : String(v);
}

function parseAgingMap(raw: unknown): Record<AgingBucket, number> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    'Belum Jatuh Tempo': toNum(obj['Belum Jatuh Tempo'], 0),
    '1-30 Hari': toNum(obj['1-30 Hari'], 0),
    '31-60 Hari': toNum(obj['31-60 Hari'], 0),
    '61-90 Hari': toNum(obj['61-90 Hari'], 0),
    '> 90 Hari': toNum(obj['> 90 Hari'], 0),
  };
}

function parseContributions(raw: unknown): ExecutiveContributionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      id: toStr(r.id),
      name: toStr(r.name),
      count: toNum(r.count, 0),
      amountIdr: toNum(r.amountIdr, 0),
      sharePercent: toNum(r.sharePercent, 0),
    };
  });
}

export function parseExecutiveSummaryRpcResult(raw: unknown): ExecutiveSummaryResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw as Record<string, unknown>;
  const inc = (root.incomeStatement && typeof root.incomeStatement === 'object'
    ? root.incomeStatement
    : {}) as Record<string, unknown>;
  const bs = (root.balanceSheet && typeof root.balanceSheet === 'object'
    ? root.balanceSheet
    : {}) as Record<string, unknown>;
  const mp = (root.monthlyPerformance && typeof root.monthlyPerformance === 'object'
    ? root.monthlyPerformance
    : {}) as Record<string, unknown>;
  const contrib = (root.contributions && typeof root.contributions === 'object'
    ? root.contributions
    : {}) as Record<string, unknown>;
  const alerts = (root.alerts && typeof root.alerts === 'object'
    ? root.alerts
    : {}) as Record<string, unknown>;
  const outPo = (root.outstandingPo && typeof root.outstandingPo === 'object'
    ? root.outstandingPo
    : {}) as Record<string, unknown>;
  const outSo = (root.outstandingSo && typeof root.outstandingSo === 'object'
    ? root.outstandingSo
    : {}) as Record<string, unknown>;
  const overdueInv = (root.overdueInvoices && typeof root.overdueInvoices === 'object'
    ? root.overdueInvoices
    : {}) as Record<string, unknown>;
  const period = (root.period && typeof root.period === 'object'
    ? root.period
    : {}) as Record<string, unknown>;

  const parseStatementLines = (arr: unknown) =>
    Array.isArray(arr)
      ? arr.map((x) => {
          const line = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
          return {
            accountId: toStr(line.accountId),
            code: toStr(line.code),
            name: toStr(line.name),
            category: toStr(line.category) as 'Aset' | 'Kewajiban' | 'Ekuitas' | 'Pendapatan' | 'Beban',
            amountIdr: toNum(line.amountIdr, 0),
          };
        })
      : [];

  return {
    companyId: toStr(root.companyId),
    generatedAt: toStr(root.generatedAt, new Date().toISOString()),
    period: {
      startDate: period.startDate ? toStr(period.startDate) : null,
      endDate: period.endDate ? toStr(period.endDate) : null,
    },
    incomeStatement: {
      revenues: parseStatementLines(inc.revenues),
      cogs: parseStatementLines(inc.cogs),
      expenses: parseStatementLines(inc.expenses),
      totalRevenueIdr: toNum(inc.totalRevenueIdr, 0),
      totalCogsIdr: toNum(inc.totalCogsIdr, 0),
      grossProfitIdr: toNum(inc.grossProfitIdr, 0),
      totalExpensesIdr: toNum(inc.totalExpensesIdr, 0),
      netIncomeIdr: toNum(inc.netIncomeIdr, 0),
    },
    balanceSheet: {
      assets: parseStatementLines(bs.assets),
      liabilities: parseStatementLines(bs.liabilities),
      equities: parseStatementLines(bs.equities),
      currentPeriodEarningsIdr: toNum(bs.currentPeriodEarningsIdr, 0),
      totalAssetsIdr: toNum(bs.totalAssetsIdr, 0),
      totalLiabilitiesIdr: toNum(bs.totalLiabilitiesIdr, 0),
      totalEquityIdr: toNum(bs.totalEquityIdr, 0),
      isBalanced: bs.isBalanced === true,
    },
    cashAndBankIdr: toNum(root.cashAndBankIdr, 0),
    totalStockValueIdr: toNum(root.totalStockValueIdr, 0),
    totalArIdr: toNum(root.totalArIdr, 0),
    totalApIdr: toNum(root.totalApIdr, 0),
    netWorkingCapitalIdr: toNum(root.netWorkingCapitalIdr, 0),
    arAging: parseAgingMap(root.arAging),
    apAging: parseAgingMap(root.apAging),
    outstandingPo: {
      count: toNum(outPo.count, 0),
      totalIdr: toNum(outPo.totalIdr, 0),
      overdueCount: toNum(outPo.overdueCount, 0),
    },
    outstandingSo: {
      count: toNum(outSo.count, 0),
      totalIdr: toNum(outSo.totalIdr, 0),
    },
    overdueInvoices: {
      count: toNum(overdueInv.count, 0),
      totalIdr: toNum(overdueInv.totalIdr, 0),
    },
    monthlyPerformance: {
      months: Array.isArray(mp.months)
        ? mp.months.map((m) => {
            const mr = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
            return {
              monthKey: toStr(mr.monthKey),
              monthLabel: toStr(mr.monthLabel, toStr(mr.monthKey)),
              revenueIdr: toNum(mr.revenueIdr, 0),
              cogsIdr: toNum(mr.cogsIdr, 0),
              grossProfitIdr: toNum(mr.grossProfitIdr, 0),
              grossMarginPercent: toNum(mr.grossMarginPercent, 0),
              operatingExpensesIdr: toNum(mr.operatingExpensesIdr, 0),
              netIncomeIdr: toNum(mr.netIncomeIdr, 0),
              netMarginPercent: toNum(mr.netMarginPercent, 0),
              poCount: toNum(mr.poCount, 0),
              poTotalIdr: toNum(mr.poTotalIdr, 0),
              soCount: toNum(mr.soCount, 0),
              soTotalIdr: toNum(mr.soTotalIdr, 0),
            };
          })
        : [],
      totalRevenueIdr: toNum(mp.totalRevenueIdr, 0),
      totalCogsIdr: toNum(mp.totalCogsIdr, 0),
      totalGrossProfitIdr: toNum(mp.totalGrossProfitIdr, 0),
      totalOperatingExpensesIdr: toNum(mp.totalOperatingExpensesIdr, 0),
      totalNetIncomeIdr: toNum(mp.totalNetIncomeIdr, 0),
      totalPoIdr: toNum(mp.totalPoIdr, 0),
      totalSoIdr: toNum(mp.totalSoIdr, 0),
    },
    contributions: {
      topCustomers: parseContributions(contrib.topCustomers),
      topSuppliers: parseContributions(contrib.topSuppliers),
      stockByCategory: parseContributions(contrib.stockByCategory),
    },
    alerts: {
      lowStockCount: toNum(alerts.lowStockCount, 0),
      outOfStockCount: toNum(alerts.outOfStockCount, 0),
      pendingApprovalsCount: toNum(alerts.pendingApprovalsCount, 0),
    },
  };
}
