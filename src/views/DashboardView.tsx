import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  CreditCard,
  Database,
  FileCheck2,
  Landmark,
  Mail,
  MessageSquare,
  MonitorPlay,
  PackageCheck,
  Plus,
  Printer,
  ShoppingCart,
  Target,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusLabel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { formatAgingBucketLabel, useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import {
  buildExecutiveContributions,
  buildReminderDrafts,
  buildSixMonthChartSeries,
  calculateTotalStockValueIdr,
  computeBalanceSheet,
  computeBudgetVsActual,
  computeIncomeStatement,
  computeMonthlyPerformance,
  computeTrialBalance,
  convertToIdr,
  formatCompactIdr,
  formatCurrency,
  formatMonthKeyLabel,
  getTotalProductStock,
  isCashBankAccount,
  isLowStockProduct,
  isPoOverdue,
  resolvePeriodDateRange,
  summarizeAgingReport,
  type AgingBucket,
  type ExecutivePeriodFilter,
} from '../models/erpLogic';
import {
  formatTrendPercentDisplay,
  type ExecutiveSummaryResult,
} from '../models/executiveSummary';
import {
  buildActionCenterItems,
  summarizeActionCenterItems,
} from '../models/actionCenterModel';
import {
  buildFinanceDashboardSummary,
  buildSalesDashboardSummary,
  buildWarehouseDashboardSummary,
} from '../models/roleDashboardModel';
import { buildExecutiveBoardPrintDoc } from '../models/printDocumentModel';
import { computeTrendDeltaPercent } from '../models/erpUpgrades';
import { canAccessModule, hasPermission } from '../models/rbac';
import type { AppModule } from '../models/types';
import { exportExecutiveBoardPdf } from '../services/exportService';
import { fetchExecutiveSummaryRpc } from '../services/supabaseService';
import { logger } from '../utils/logger';

function KpiSparkline({
  values,
  color = '#1B5E99',
  width = 64,
  height = 24,
}: {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 4) + 2;
      const y = height - 3 - ((v - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function TrendBadge({
  trend,
  label,
}: {
  trend: { percent: number | null; direction: 'up' | 'down' | 'flat' };
  label: string;
}) {
  const display = formatTrendPercentDisplay(trend);
  const isUp = !display.isNa && trend.direction === 'up';
  const isDown = !display.isNa && trend.direction === 'down';
  return (
    <span
      data-testid="trend-badge"
      title={display.clamped ? 'Persentase perubahan dibatasi agar tetap terbaca' : undefined}
      className={cn(
        'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold font-mono tabular-nums whitespace-nowrap shrink-0',
        display.isNa
          ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          : isUp
          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
          : isDown
          ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
      )}
    >
      {isUp && <ArrowUpRight className="h-3 w-3" />}
      {isDown && <ArrowDownRight className="h-3 w-3" />}
      {display.text} {label}
    </span>
  );
}

const AGING_BUCKETS: AgingBucket[] = [
  'Belum Jatuh Tempo',
  '1-30 Hari',
  '31-60 Hari',
  '61-90 Hari',
  '> 90 Hari',
];

export function DashboardView({ erp }: { erp: ErpController }) {
  const { state, currentUser, setActiveModule } = erp;
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const { getModuleTab, setModuleTab, triggerQuickCreate } = useUiPreferences();
  const rate = state.settings.defaultExchangeRateUsdIdr || 16250;

  const dashboardTab = getModuleTab('dashboard', 'overview');
  const setDashboardTab = (tab: string) => setModuleTab('dashboard', tab);
  const [period, setPeriod] = useState<ExecutivePeriodFilter>('all');
  const [meetingMode, setMeetingMode] = useState(false);
  const [chartMode, setChartMode] = useState<'pnl' | 'trade'>('pnl');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [financeTab, setFinanceTab] = useState<'balance' | 'aging'>('balance');
  const [agingLedger, setAgingLedger] = useState<'AR' | 'AP'>('AR');
  const [rankingTab, setRankingTab] = useState<'customers' | 'suppliers' | 'categories'>('customers');
  const [opsTab, setOpsTab] = useState<'alerts' | 'pipeline'>('alerts');
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);
  const [serverSummaryState, setServerSummaryState] = useState<{
    periodKey: string;
    data: ExecutiveSummaryResult;
  } | null>(null);
  const companyId = currentUser?.companyId || state.settings.id || '';

  const isDashboardOnlyRole =
    currentUser?.role === 'Angel Investor' || currentUser?.role === 'Viewer';
  const canOpenModule = (mod: AppModule) => canAccessModule(currentUser?.role, mod);
  const canOpenAccounting = canOpenModule('accounting');
  const canOpenReports = canOpenModule('reports');
  const canOpenInventory = canOpenModule('inventory');
  const canOpenPurchasing = canOpenModule('purchasing');
  const canOpenSales = canOpenModule('sales');
  const canOpenActionCenter = canOpenModule('action_center');
  const showQuickActionsBar =
    !meetingMode &&
    !isDashboardOnlyRole &&
    (canOpenAccounting ||
      canOpenReports ||
      canOpenActionCenter ||
      hasPermission(currentUser?.role, 'po:create') ||
      hasPermission(currentUser?.role, 'so:create'));

  const actionItems = useMemo(
    () => buildActionCenterItems(state, currentUser?.role),
    [state, currentUser?.role]
  );
  const actionSummary = useMemo(
    () => summarizeActionCenterItems(actionItems),
    [actionItems]
  );

  const warehouseFocus = useMemo(
    () => (currentUser?.role === 'Warehouse' ? buildWarehouseDashboardSummary(state) : null),
    [currentUser?.role, state]
  );
  const financeFocus = useMemo(
    () => (currentUser?.role === 'Finance' ? buildFinanceDashboardSummary(state) : null),
    [currentUser?.role, state]
  );
  const salesFocus = useMemo(
    () => (currentUser?.role === 'Sales' ? buildSalesDashboardSummary(state) : null),
    [currentUser?.role, state]
  );

  const dateRange = useMemo(() => resolvePeriodDateRange(period), [period]);
  const summaryPeriodKey = `${companyId}::${dateRange.startDate || ''}::${dateRange.endDate || ''}`;

  useEffect(() => {
    if (erp.authMode !== 'supabase' || !companyId) return;
    let cancelled = false;
    fetchExecutiveSummaryRpc({
      companyId,
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
    })
      .then((res) => {
        if (!cancelled && res) {
          setServerSummaryState({ periodKey: summaryPeriodKey, data: res });
        }
      })
      .catch((err) => {
        logger.warn('[DashboardView] Server executive summary RPC fallback to local compute', err);
      });
    return () => {
      cancelled = true;
    };
  }, [
    companyId,
    dateRange.endDate,
    dateRange.startDate,
    erp.authMode,
    state.invoices.length,
    state.journalEntries.length,
    state.products.length,
    state.purchaseOrders.length,
    state.salesOrders.length,
    summaryPeriodKey,
  ]);

  const serverSummary =
    erp.authMode === 'supabase' && serverSummaryState?.periodKey === summaryPeriodKey
      ? serverSummaryState.data
      : null;

  const periodLabel = useMemo(() => {
    switch (period) {
      case 'month':
        return tr('Bulan Berjalan', 'Current Month');
      case 'quarter':
        return tr('3 Bulan Terakhir', 'Last 3 Months');
      case '6m':
        return tr('6 Bulan Terakhir', 'Last 6 Months');
      default:
        return tr('Semua Periode (YTD / Akumulasi)', 'All Periods (Cumulative)');
    }
  }, [period, tr]);

  const localIncomeStatement = useMemo(
    () =>
      computeIncomeStatement(
        state.chartOfAccounts,
        state.journalEntries,
        dateRange.startDate,
        dateRange.endDate
      ),
    [state.chartOfAccounts, state.journalEntries, dateRange.startDate, dateRange.endDate]
  );
  const incomeStatement = serverSummary ? serverSummary.incomeStatement : localIncomeStatement;

  const localBalanceSheet = useMemo(
    () => computeBalanceSheet(state.chartOfAccounts, state.journalEntries, dateRange.endDate),
    [state.chartOfAccounts, state.journalEntries, dateRange.endDate]
  );
  const balanceSheet = serverSummary ? serverSummary.balanceSheet : localBalanceSheet;

  const trialBalance = useMemo(
    () =>
      computeTrialBalance(
        state.chartOfAccounts,
        state.journalEntries,
        undefined,
        dateRange.endDate
      ),
    [state.chartOfAccounts, state.journalEntries, dateRange.endDate]
  );

  const localMonthlyPerf = useMemo(
    () =>
      computeMonthlyPerformance(
        state.chartOfAccounts,
        state.journalEntries,
        state.purchaseOrders,
        state.salesOrders,
        rate
      ),
    [state.chartOfAccounts, state.journalEntries, state.purchaseOrders, state.salesOrders, rate]
  );
  const monthlyPerf =
    serverSummary && serverSummary.monthlyPerformance.months.length > 0
      ? serverSummary.monthlyPerformance
      : localMonthlyPerf;

  const sixMonthSeries = useMemo(
    () => buildSixMonthChartSeries(state.purchaseOrders, state.salesOrders, rate, new Date(), lang),
    [state.purchaseOrders, state.salesOrders, rate, lang]
  );

  const localCashAndBankIdr = useMemo(
    () =>
      trialBalance.rows
        .filter((r) => isCashBankAccount(r.account))
        .reduce((s, r) => s + r.closingBalanceIdr, 0),
    [trialBalance.rows]
  );
  const cashAndBankIdr = serverSummary ? serverSummary.cashAndBankIdr : localCashAndBankIdr;

  const localTotalStockValueIdr = useMemo(
    () => calculateTotalStockValueIdr(state.products, rate),
    [state.products, rate]
  );
  const totalStockValueIdr = serverSummary
    ? serverSummary.totalStockValueIdr
    : localTotalStockValueIdr;

  const localTotalApIdr = useMemo(
    () =>
      state.invoices
        .filter((i) => i.ledgerType === 'AP' && i.balanceDue > 0)
        .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0),
    [state.invoices, rate]
  );
  const totalApIdr = serverSummary ? serverSummary.totalApIdr : localTotalApIdr;

  const localTotalArIdr = useMemo(
    () =>
      state.invoices
        .filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0)
        .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0),
    [state.invoices, rate]
  );
  const totalArIdr = serverSummary ? serverSummary.totalArIdr : localTotalArIdr;

  const netWorkingCapitalIdr = serverSummary
    ? serverSummary.netWorkingCapitalIdr
    : cashAndBankIdr + totalArIdr + totalStockValueIdr - totalApIdr;

  const grossMarginPct =
    incomeStatement.totalRevenueIdr > 0
      ? (incomeStatement.grossProfitIdr / incomeStatement.totalRevenueIdr) * 100
      : 0;
  const netMarginPct =
    incomeStatement.totalRevenueIdr > 0
      ? (incomeStatement.netIncomeIdr / incomeStatement.totalRevenueIdr) * 100
      : 0;

  const localContributions = useMemo(
    () =>
      buildExecutiveContributions({
        purchaseOrders: state.purchaseOrders,
        salesOrders: state.salesOrders,
        products: state.products,
        usdToIdrRate: rate,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      }),
    [state.purchaseOrders, state.salesOrders, state.products, rate, dateRange]
  );
  const contributions = serverSummary ? serverSummary.contributions : localContributions;

  const localArAging = useMemo(
    () => summarizeAgingReport(state.invoices, 'AR', rate),
    [state.invoices, rate]
  );
  const arAging = serverSummary ? serverSummary.arAging : localArAging;

  const localApAging = useMemo(
    () => summarizeAgingReport(state.invoices, 'AP', rate),
    [state.invoices, rate]
  );
  const apAging = serverSummary ? serverSummary.apAging : localApAging;

  const outstandingPos = useMemo(
    () =>
      state.purchaseOrders.filter(
        (p) => !['Closed', 'Cancelled', 'Fully Received'].includes(p.status)
      ),
    [state.purchaseOrders]
  );
  const localOutstandingPoValueIdr = useMemo(
    () =>
      outstandingPos.reduce(
        (sum, po) => sum + convertToIdr(po.totalAmount, po.currency, po.exchangeRate || rate),
        0
      ),
    [outstandingPos, rate]
  );
  const outstandingPoCount = serverSummary ? serverSummary.outstandingPo.count : outstandingPos.length;
  const outstandingPoValueIdr = serverSummary
    ? serverSummary.outstandingPo.totalIdr
    : localOutstandingPoValueIdr;

  const outstandingSos = useMemo(
    () => state.salesOrders.filter((s) => s.status !== 'Closed'),
    [state.salesOrders]
  );
  const localOutstandingSoValueIdr = useMemo(
    () =>
      outstandingSos.reduce(
        (sum, so) => sum + convertToIdr(so.totalAmount, so.currency, rate),
        0
      ),
    [outstandingSos, rate]
  );
  const outstandingSoCount = serverSummary ? serverSummary.outstandingSo.count : outstandingSos.length;
  const outstandingSoValueIdr = serverSummary
    ? serverSummary.outstandingSo.totalIdr
    : localOutstandingSoValueIdr;

  const lowStockProducts = useMemo(
    () => state.products.filter(isLowStockProduct),
    [state.products]
  );
  const localOutOfStockCount = useMemo(
    () => lowStockProducts.filter((p) => getTotalProductStock(p) <= 0).length,
    [lowStockProducts]
  );
  const lowStockCount = serverSummary ? serverSummary.alerts.lowStockCount : lowStockProducts.length;
  const outOfStockCount = serverSummary ? serverSummary.alerts.outOfStockCount : localOutOfStockCount;

  const overduePos = useMemo(
    () => state.purchaseOrders.filter((p) => isPoOverdue(p)),
    [state.purchaseOrders]
  );
  const overduePoCount = serverSummary ? serverSummary.outstandingPo.overdueCount : overduePos.length;

  const overdueInvoices = useMemo(
    () => state.invoices.filter((i) => i.status === 'OVERDUE'),
    [state.invoices]
  );
  const localOverdueInvoicesTotalIdr = useMemo(
    () =>
      overdueInvoices.reduce(
        (sum, inv) => sum + convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || rate),
        0
      ),
    [overdueInvoices, rate]
  );
  const overdueInvoicesCount = serverSummary
    ? serverSummary.overdueInvoices.count
    : overdueInvoices.length;
  const overdueInvoicesTotalIdr = serverSummary
    ? serverSummary.overdueInvoices.totalIdr
    : localOverdueInvoicesTotalIdr;

  const pendingApprovalItems = useMemo(() => {
    const pendingReqs = (state.approvalRequests || []).filter((r) => r.status === 'Pending');
    const linkedPoIds = new Set(
      pendingReqs.filter((r) => r.documentType === 'PURCHASE_ORDER').map((r) => r.documentId)
    );
    const unlinkedSubmittedPos = state.purchaseOrders.filter(
      (p) => p.status === 'Submitted' && !linkedPoIds.has(p.id)
    );
    return {
      pendingReqs,
      unlinkedSubmittedPos,
      totalCount: pendingReqs.length + unlinkedSubmittedPos.length,
    };
  }, [state.approvalRequests, state.purchaseOrders]);
  const pendingApprovalCount = serverSummary
    ? serverSummary.alerts.pendingApprovalsCount
    : pendingApprovalItems.totalCount;
  const totalAlertCount = lowStockCount + overduePoCount + overdueInvoicesCount;
  const totalAttentionCount = totalAlertCount + pendingApprovalCount;

  const budgetRows = useMemo(
    () => computeBudgetVsActual(state.budgets, monthlyPerf, lang),
    [state.budgets, monthlyPerf, lang]
  );

  const reminderDrafts = useMemo(
    () =>
      isDashboardOnlyRole
        ? []
        : buildReminderDrafts({
            invoices: state.invoices,
            purchaseOrders: state.purchaseOrders,
            products: state.products,
            batches: state.inventoryBatches,
            customers: state.customers,
            suppliers: state.suppliers,
            lang,
            companyName: state.settings.companyName,
          }),
    [
      isDashboardOnlyRole,
      lang,
      state.customers,
      state.inventoryBatches,
      state.invoices,
      state.products,
      state.purchaseOrders,
      state.settings.companyName,
      state.suppliers,
    ]
  );

  const handleCopyDraft = async (id: string, msg: string) => {
    try {
      await navigator.clipboard?.writeText(msg);
      setCopiedDraftId(id);
      toast.success(tr('Draft pesan disalin ke clipboard.', 'Draft copied to clipboard.'));
      setTimeout(() => setCopiedDraftId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      toast.error(tr('Gagal menyalin teks.', 'Failed to copy text.'));
    }
  };

  const chartMonths = useMemo(() => {
    const base = monthlyPerf.months.slice(-6);
    return base.map((m) => ({
      ...m,
      displayLabel: formatMonthKeyLabel(m.monthKey, lang),
    }));
  }, [monthlyPerf.months, lang]);

  useEffect(() => {
    if (chartMonths.length > 0 && !chartMonths.some((m) => m.monthKey === selectedMonthKey)) {
      setSelectedMonthKey(chartMonths[chartMonths.length - 1].monthKey);
    }
  }, [chartMonths, selectedMonthKey]);

  const activeMonthDetail = useMemo(
    () => chartMonths.find((m) => m.monthKey === selectedMonthKey) || chartMonths[chartMonths.length - 1],
    [chartMonths, selectedMonthKey]
  );

  const kpiTrends = useMemo(() => {
    const months = monthlyPerf.months;
    const curr = months[months.length - 1];
    const prev = months[months.length - 2];
    const empty = { percent: null as number | null, direction: 'flat' as const };
    if (!curr || !prev) {
      return { rev: empty, gp: empty, ni: empty, so: empty };
    }
    return {
      rev: computeTrendDeltaPercent(curr.revenueIdr, prev.revenueIdr),
      gp: computeTrendDeltaPercent(curr.grossProfitIdr, prev.grossProfitIdr),
      ni: computeTrendDeltaPercent(curr.netIncomeIdr, prev.netIncomeIdr),
      so: computeTrendDeltaPercent(curr.soTotalIdr, prev.soTotalIdr),
    };
  }, [monthlyPerf.months]);

  const activeTradeDetail = useMemo(() => {
    if (!activeMonthDetail) return sixMonthSeries[sixMonthSeries.length - 1];
    const idx = chartMonths.findIndex((m) => m.monthKey === activeMonthDetail.monthKey);
    return idx >= 0 ? sixMonthSeries[idx] : sixMonthSeries[sixMonthSeries.length - 1];
  }, [activeMonthDetail, chartMonths, sixMonthSeries]);

  const maxPnlVal = Math.max(
    1,
    ...chartMonths.flatMap((m) => [m.revenueIdr, Math.max(0, m.grossProfitIdr), Math.max(0, m.netIncomeIdr)])
  );
  const maxTradeVal = Math.max(
    1,
    ...sixMonthSeries.flatMap((d) => [d.pembelianIdr, d.penjualanIdr])
  );

  const activeRankingList =
    rankingTab === 'customers'
      ? contributions.topCustomers
      : rankingTab === 'suppliers'
      ? contributions.topSuppliers
      : contributions.stockByCategory;

  const activeAgingSummary = agingLedger === 'AR' ? arAging : apAging;
  const activeAgingTotal = Object.values(activeAgingSummary).reduce((s, v) => s + v, 0);

  const poPipelineStats = useMemo(() => {
    const groups = [
      {
        label: tr('Draft & Pengajuan', 'Draft & Submitted'),
        count: state.purchaseOrders.filter((p) => ['Draft', 'Submitted'].includes(p.status)).length,
        tone: 'neutral' as const,
      },
      {
        label: tr('Disetujui & Dipesan', 'Approved & Ordered'),
        count: state.purchaseOrders.filter((p) => ['Approved by Manager', 'Ordered'].includes(p.status)).length,
        tone: 'info' as const,
      },
      {
        label: tr('Diterima Sebagian', 'Partially Received'),
        count: state.purchaseOrders.filter((p) => p.status === 'Partially Received').length,
        tone: 'warning' as const,
      },
      {
        label: tr('Selesai / Ditutup', 'Received / Closed'),
        count: state.purchaseOrders.filter((p) => ['Fully Received', 'Closed'].includes(p.status)).length,
        tone: 'success' as const,
      },
    ];
    return groups;
  }, [state.purchaseOrders, tr]);

  const soPipelineStats = useMemo(() => {
    const groups = [
      {
        label: tr('Draft & Konfirmasi', 'Draft & Confirmed'),
        count: state.salesOrders.filter((s) => ['Draft', 'Confirmed'].includes(s.status)).length,
        tone: 'info' as const,
      },
      {
        label: tr('Pengiriman Parsial', 'Partially Delivered'),
        count: state.salesOrders.filter((s) => s.status === 'Partially Delivered').length,
        tone: 'warning' as const,
      },
      {
        label: tr('Terkirim & Penagihan', 'Delivered & Invoiced'),
        count: state.salesOrders.filter((s) => ['Fully Delivered', 'Invoiced'].includes(s.status)).length,
        tone: 'info' as const,
      },
      {
        label: tr('Lunas / Selesai', 'Closed'),
        count: state.salesOrders.filter((s) => s.status === 'Closed').length,
        tone: 'success' as const,
      },
    ];
    return groups;
  }, [state.salesOrders, tr]);

  const handleOpenBriefingPreview = () => {
    const briefingParams = {
      lang,
      company: state.settings,
      periodLabel,
      revenueIdr: incomeStatement.totalRevenueIdr,
      grossProfitIdr: incomeStatement.grossProfitIdr,
      grossMarginPct,
      netIncomeIdr: incomeStatement.netIncomeIdr,
      netMarginPct,
      totalAssetsIdr: balanceSheet.totalAssetsIdr,
      totalLiabilitiesIdr: balanceSheet.totalLiabilitiesIdr,
      totalEquityIdr: balanceSheet.totalEquityIdr,
      cashAndBankIdr,
      stockValueIdr: totalStockValueIdr,
      totalArIdr,
      totalApIdr,
      netWorkingCapitalIdr,
      monthlyRows: monthlyPerf.months.map((m) => ({
        ...m,
        monthLabel: formatMonthKeyLabel(m.monthKey, lang),
      })),
      topCustomers: contributions.topCustomers,
    };

    openPrintPreview(
      buildExecutiveBoardPrintDoc(briefingParams),
      () => exportExecutiveBoardPdf(briefingParams)
    );
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Executive Header & Boardroom Controls */}
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 tracking-tight">
              {tr('Ringkasan Eksekutif & Pemegang Saham', 'Executive & Shareholder Briefing')}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium text-[#0B1B3A] dark:text-slate-200">{state.settings.companyName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {tr('Kurs Referensi', 'FX Reference')}: 1 USD = {formatCurrency(rate)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{periodLabel}</span>
            </p>
          </div>

          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
            {/* Period Filter Segmented Control */}
            <div
              role="group"
              aria-label={tr('Filter periode laporan', 'Report period filter')}
              className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-1 overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: 'month', idLabel: 'Bulan Ini', enLabel: 'This Month' },
                  { id: 'quarter', idLabel: '3 Bulan', enLabel: 'Quarter' },
                  { id: '6m', idLabel: '6 Bulan', enLabel: '6 Months' },
                  { id: 'all', idLabel: 'Semua', enLabel: 'All Time' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPeriod(item.id)}
                  className={cn(
                    'min-h-[32px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                    period === item.id
                      ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                  )}
                >
                  {lang === 'en' ? item.enLabel : item.idLabel}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant={meetingMode ? 'accent' : 'outline'}
              size="sm"
              onClick={() => setMeetingMode((prev) => !prev)}
              className="whitespace-nowrap shrink-0"
            >
              <MonitorPlay className="h-4 w-4" />
              {meetingMode
                ? tr('Keluar Mode Rapat', 'Exit Meeting Mode')
                : tr('Mode Presentasi', 'Meeting Mode')}
            </Button>

            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleOpenBriefingPreview}
              className="whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" />
              {tr('Cetak Preview', 'Print Preview')}
            </Button>
          </div>
        </div>

        {/* Operational Quick Shortcuts (hidden when in focused Meeting Mode or Dashboard-only role) */}
        {showQuickActionsBar && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
            {(canOpenAccounting || canOpenReports || canOpenActionCenter) && (
              <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <span>{tr('Akses Cepat Operasional:', 'Quick Operational Actions:')}</span>
                {canOpenActionCenter && (
                  <button
                    type="button"
                    data-testid="dashboard-action-center-btn"
                    onClick={() => setActiveModule('action_center')}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap border',
                      actionSummary.total > 0
                        ? 'bg-[#FDF7E3] dark:bg-amber-950/50 border-[#D9AA32]/60 text-[#8F670D] dark:text-[#D9AA32] hover:bg-[#FAF0CD] dark:hover:bg-amber-900/50'
                        : 'bg-white dark:bg-[#10213F] border-slate-200 dark:border-slate-700 text-[#0B1B3A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10'
                    )}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>{tr('Perlu Tindakan Saya', 'My Action Items')}</span>
                    {actionSummary.total > 0 && (
                      <span className="rounded-full bg-[#0B1B3A] dark:bg-[#D9AA32] text-white dark:text-[#0B1B3A] px-1.5 py-0.2 text-[10px] font-bold tabular-nums">
                        {actionSummary.total}
                      </span>
                    )}
                  </button>
                )}
                {canOpenAccounting && (
                  <button
                    type="button"
                    onClick={() => setActiveModule('accounting')}
                    className="font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {tr('Buku Besar & Jurnal', 'General Ledger')}
                  </button>
                )}
                {canOpenAccounting && canOpenReports && <span aria-hidden="true">·</span>}
                {canOpenReports && (
                  <button
                    type="button"
                    onClick={() => setActiveModule('reports')}
                    className="font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {tr('Pusat Laporan', 'Reports Hub')}
                  </button>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
              {hasPermission(currentUser?.role, 'po:create') && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    triggerQuickCreate('create_po');
                    setActiveModule('purchasing');
                  }}
                  className="w-full sm:w-auto"
                >
                  <Plus className="h-4 w-4" />
                  {tr('Buat PO', 'Create PO')}
                </Button>
              )}
              {hasPermission(currentUser?.role, 'so:create') && (
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={() => {
                    triggerQuickCreate('create_so');
                    setActiveModule('sales');
                  }}
                  className="w-full sm:w-auto"
                >
                  <Plus className="h-4 w-4" />
                  {tr('Buat SO', 'Create SO')}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {erp.authMode === 'supabase' &&
        currentUser?.role === 'Direktur' &&
        state.chartOfAccounts.length === 0 &&
        state.warehouses.length === 0 &&
        state.products.length === 0 && (
          <Card className="border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30">
            <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2">
                  <Database className="h-4 w-4 text-[#1B5E99] dark:text-[#D9AA32]" />
                  {tr(
                    'Database Supabase Perusahaan Masih Kosong',
                    'Company Supabase Database Is Empty'
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {tr(
                    'Isi otomatis 16 Daftar Akun (CoA Standar), gudang, satuan, kategori, master partner/produk, serta data awal ERP langsung ke PostgreSQL Supabase Anda.',
                    'Automatically populate 16 standard Chart of Accounts, warehouses, UoMs, categories, master partners/products, and sample ERP data into your Supabase PostgreSQL.'
                  )}
                </p>
              </div>
              <Button
                type="button"
                variant="accent"
                disabled={erp.seedingDatabase}
                onClick={() => void erp.seedInitialData()}
                className="shrink-0"
              >
                <Database className="h-4 w-4" />
                {erp.seedingDatabase
                  ? tr('Mengisi Data...', 'Seeding Database...')
                  : tr('Muat Data Awal & CoA ERP', 'Load Initial ERP Data & CoA')}
              </Button>
            </CardContent>
          </Card>
        )}

      {/* Boardroom Executive Briefing Strip (Expanded in Meeting Mode, Compact Always) */}
      <Card className={cn(meetingMode ? 'bg-[#0B1B3A] text-white border-[#1B5E99]' : 'bg-white dark:bg-[#0D1A33]')}>
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className={meetingMode ? 'text-[#D9AA32]' : 'text-[#1B5E99] dark:text-[#D9AA32]'}>
                  {tr('Sorotan Pimpinan & Rapat Pemegang Saham', 'Board & Shareholder Highlights')}
                </span>
                <span aria-hidden="true" className={meetingMode ? 'text-slate-500' : 'text-slate-300 dark:text-slate-600'}>
                  ·
                </span>
                <span className={meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}>
                  {balanceSheet.isBalanced
                    ? tr('Neraca Seimbang (Terverifikasi)', 'Balance Sheet Reconciled')
                    : tr('Perlu Review Selisih Neraca', 'Balance Sheet Review Needed')}
                </span>
              </div>
              <p className={cn('text-xs sm:text-sm leading-relaxed', meetingMode ? 'text-slate-200' : 'text-slate-700 dark:text-slate-200')}>
                {tr(
                  `Pada periode ${periodLabel.toLowerCase()}, pendapatan usaha tercatat ${formatCurrency(incomeStatement.totalRevenueIdr)} dengan margin kotor ${grossMarginPct.toFixed(1)}% dan laba bersih ${formatCurrency(incomeStatement.netIncomeIdr)}. Posisi kas & bank sebesar ${formatCurrency(cashAndBankIdr)} serta modal kerja bersih ${formatCurrency(netWorkingCapitalIdr)}.`,
                  `For ${periodLabel.toLowerCase()}, operating revenue reached ${formatCurrency(incomeStatement.totalRevenueIdr)} at a ${grossMarginPct.toFixed(1)}% gross margin and ${formatCurrency(incomeStatement.netIncomeIdr)} net income. Cash & bank reserves stand at ${formatCurrency(cashAndBankIdr)} with ${formatCurrency(netWorkingCapitalIdr)} in net working capital.`
                )}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 shrink-0 border-t lg:border-t-0 lg:border-l pt-3 lg:pt-0 lg:pl-5 border-slate-200/30 dark:border-slate-700/70">
              <div>
                <div className={cn('text-[11px]', meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400')}>
                  {tr('Margin Kotor', 'Gross Margin')}
                </div>
                <div className={cn('text-base sm:text-lg font-bold font-mono tabular-nums', meetingMode ? 'text-[#D9AA32]' : 'text-[#0B1B3A] dark:text-[#D9AA32]')}>
                  {grossMarginPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className={cn('text-[11px]', meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400')}>
                  {tr('Margin Bersih', 'Net Margin')}
                </div>
                <div className={cn('text-base sm:text-lg font-bold font-mono tabular-nums', meetingMode ? 'text-white' : 'text-[#0B1B3A] dark:text-slate-100')}>
                  {netMarginPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className={cn('text-[11px]', meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400')}>
                  {tr('Rasio AR / AP', 'AR / AP Ratio')}
                </div>
                <div className={cn('text-base sm:text-lg font-bold font-mono tabular-nums', meetingMode ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-400')}>
                  {totalApIdr > 0 ? `${(totalArIdr / totalApIdr).toFixed(2)}x` : tr('Bebas Hutang', 'Debt-Free')}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* UI-4: Role-Focused Dashboard Highlights (Warehouse / Finance / Sales) */}
      {!meetingMode && warehouseFocus && (
        <section
          aria-label={tr('Fokus Operasional Gudang Hari Ini', "Today's Warehouse Operations")}
          data-testid="role-focus-warehouse"
          className="space-y-3"
        >
          <Card className="border-l-4 border-l-[#1B5E99] dark:border-l-[#D9AA32]">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
              <div className="flex items-center gap-2">
                <PackageCheck className="h-4 w-4 text-[#1B5E99] dark:text-[#D9AA32]" />
                <div>
                  <CardTitle className="text-base">
                    {tr('Fokus Operasional Gudang Hari Ini', "Today's Warehouse Operations")}
                  </CardTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      `Ringkasan penerimaan barang, pengiriman customer & antrean siap proses (${warehouseFocus.todayStr}).`,
                      `Goods receipts, deliveries, and ready-to-process fulfillment queue (${warehouseFocus.todayStr}).`
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  onClick={() => {
                    setModuleTab('inventory', 'gr');
                    setActiveModule('inventory');
                  }}
                >
                  {tr('Terima Barang', 'Receive Goods')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveModule('sales')}
                >
                  {tr('Kirim Order SO', 'Deliver SO')}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Penerimaan Hari Ini (GR)', 'Receipts Today (GR)')}
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {warehouseFocus.todayReceipts.length}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      ({warehouseFocus.todayReceiptQty} unit)
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Pengiriman Hari Ini (DO)', 'Deliveries Today (DO)')}
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {warehouseFocus.todayDeliveries.length}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      ({warehouseFocus.todayDeliveryQty} unit)
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('PO Siap Diterima', 'POs Ready to Receive')}
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-300">
                    {warehouseFocus.readyToReceivePos.length} PO
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('SO Siap Dikirim', 'SOs Ready to Ship')}
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[#8F670D] dark:text-[#D9AA32]">
                    {warehouseFocus.readyToShipSos.length} SO
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    <span className="inline-flex items-center gap-1.5">
                      <PackageCheck className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                      {tr('Antrean Penerimaan PO', 'Inbound PO Receiving Queue')}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {warehouseFocus.readyToReceivePos.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {warehouseFocus.readyToReceivePos.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                        {tr('Tidak ada PO menunggu penerimaan barang.', 'No POs awaiting goods receipt.')}
                      </div>
                    ) : (
                      warehouseFocus.readyToReceivePos.slice(0, 4).map((po) => (
                        <div key={po.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                              {po.poNumber} · {po.supplierName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              ETA: {po.expectedDate || '-'}
                            </div>
                          </div>
                          <StatusLabel status={po.status} tone="info" />
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                      {tr('Antrean Pengiriman SO', 'Outbound SO Delivery Queue')}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {warehouseFocus.readyToShipSos.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {warehouseFocus.readyToShipSos.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                        {tr('Tidak ada SO menunggu pengiriman.', 'No SOs awaiting delivery.')}
                      </div>
                    ) : (
                      warehouseFocus.readyToShipSos.slice(0, 4).map((so) => (
                        <div key={so.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                              {so.soNumber} · {so.customerName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {tr('Kirim', 'Due')}: {so.dueDate || '-'}
                            </div>
                          </div>
                          <StatusLabel status={so.status} tone="warning" />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {!meetingMode && financeFocus && (
        <section
          aria-label={tr('Fokus Invoice Jatuh Tempo Finance', 'Finance Overdue & Maturity Focus')}
          data-testid="role-focus-finance"
          className="space-y-3"
        >
          <Card className="border-l-4 border-l-red-600 dark:border-l-[#D9AA32]">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-red-600 dark:text-[#D9AA32]" />
                <div>
                  <CardTitle className="text-base">
                    {tr('Fokus Invoice Jatuh Tempo & Likuiditas (Finance)', 'Overdue Invoices & Maturity Focus')}
                  </CardTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Prioritas penagihan piutang (AR) dan pelunasan hutang supplier (AP) yang sudah atau akan jatuh tempo ≤ 7 hari.',
                      'Priority AR collections and AP payables currently overdue or maturing within 7 days.'
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  onClick={() => setActiveModule('action_center')}
                >
                  {tr('Tindak Lanjut Cepat', 'Quick Action Center')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setModuleTab('accounting', 'invoices');
                    setActiveModule('accounting');
                  }}
                >
                  {tr('Buka AP/AR', 'Open AP/AR')}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-red-200/80 dark:border-red-800/60 bg-red-50/40 dark:bg-red-950/30 p-3">
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {tr('AR Jatuh Tempo', 'Overdue AR')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                    {formatCompactIdr(financeFocus.overdueArIdr, lang)}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/30 p-3">
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {tr('AP Jatuh Tempo', 'Overdue AP')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {formatCompactIdr(financeFocus.overdueApIdr, lang)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('AR Tempo ≤ 7 Hari', 'AR Due ≤ 7 Days')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-300">
                    {formatCompactIdr(financeFocus.dueSoonArIdr, lang)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('AP Tempo ≤ 7 Hari', 'AP Due ≤ 7 Days')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCompactIdr(financeFocus.dueSoonApIdr, lang)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {tr(
                      `Invoice Sudah Jatuh Tempo (${financeFocus.overdueInvoices.length})`,
                      `Overdue Invoices (${financeFocus.overdueInvoices.length})`
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {financeFocus.overdueInvoices.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                        {tr('Tidak ada invoice jatuh tempo saat ini.', 'No overdue invoices right now.')}
                      </div>
                    ) : (
                      financeFocus.overdueInvoices.slice(0, 4).map((row) => (
                        <div key={row.invoice.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                              {row.invoice.invoiceNumber} ({row.invoice.ledgerType}) · {row.invoice.counterpartyName}
                            </div>
                            <div className="text-[11px] text-red-700 dark:text-red-400">
                              {tr(`Lewat ${row.daysDelta} hari`, `${row.daysDelta}d overdue`)} · {row.dueDateStr || '-'}
                            </div>
                          </div>
                          <span className="font-mono font-bold tabular-nums text-[#0B1B3A] dark:text-slate-100 shrink-0">
                            {formatCompactIdr(row.amountIdr, lang)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {tr(
                      `Akan Jatuh Tempo ≤ 7 Hari (${financeFocus.dueSoonInvoices.length})`,
                      `Due Within 7 Days (${financeFocus.dueSoonInvoices.length})`
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {financeFocus.dueSoonInvoices.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                        {tr('Tidak ada invoice jatuh tempo dalam 7 hari ke depan.', 'No invoices maturing within the next 7 days.')}
                      </div>
                    ) : (
                      financeFocus.dueSoonInvoices.slice(0, 4).map((row) => (
                        <div key={row.invoice.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                              {row.invoice.invoiceNumber} ({row.invoice.ledgerType}) · {row.invoice.counterpartyName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.daysDelta === 0
                                ? tr('Jatuh tempo hari ini', 'Due today')
                                : tr(`${row.daysDelta} hari lagi`, `In ${row.daysDelta}d`)}{' '}
                              · {row.dueDateStr}
                            </div>
                          </div>
                          <span className="font-mono font-bold tabular-nums text-[#1B5E99] dark:text-sky-300 shrink-0">
                            {formatCompactIdr(row.amountIdr, lang)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {!meetingMode && salesFocus && (
        <section
          aria-label={tr('Fokus Pipeline dan Quotation Sales', 'Sales Pipeline & Quotation Focus')}
          data-testid="role-focus-sales"
          className="space-y-3"
        >
          <Card className="border-l-4 border-l-[#D9AA32]">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-[#D9AA32]" />
                <div>
                  <CardTitle className="text-base">
                    {tr('Pipeline Penjualan & Quotation Aktif (Sales)', 'Sales Pipeline & Active Quotations')}
                  </CardTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Nilai pipeline Sales Order berjalan serta penawaran (Quotation) siap konversi.',
                      'Active Sales Order pipeline stages and open customer quotations ready for conversion.'
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  onClick={() => setActiveModule('sales')}
                >
                  {tr('Kelola Penjualan', 'Open Sales')}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Total Pipeline SO Aktif', 'Active SO Pipeline')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCompactIdr(salesFocus.totalPipelineIdr, lang)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {salesFocus.activePipelineCount} {tr('order berjalan', 'active orders')}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Quotation Aktif', 'Active Quotations')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-300">
                    {formatCompactIdr(salesFocus.activeQuotationTotalIdr, lang)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {salesFocus.activeQuotations.length} {tr('penawaran terbuka', 'open quotes')}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Menunggu Approval', 'Pending Approval')}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#8F670D] dark:text-[#D9AA32]">
                    {salesFocus.pendingApprovalSos.length} SO
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Kredit / diskon di atas batas', 'Credit / discount review')}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {tr('Distribusi Tahap Pipeline SO', 'SO Pipeline Stage Breakdown')}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {salesFocus.stages.map((st) => (
                      <div
                        key={st.status}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 text-xs space-y-0.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-300 font-medium">{st.status}</span>
                          <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{st.count}</span>
                        </div>
                        <div className="font-mono text-[11px] text-[#1B5E99] dark:text-sky-300 font-semibold">
                          {formatCompactIdr(st.totalIdr, lang)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {tr(
                      `Quotation Siap Tindak Lanjut (${salesFocus.activeQuotations.length})`,
                      `Open Quotations (${salesFocus.activeQuotations.length})`
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {salesFocus.activeQuotations.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                        {tr('Belum ada quotation terbuka saat ini.', 'No open quotations right now.')}
                      </div>
                    ) : (
                      salesFocus.activeQuotations.slice(0, 4).map((q) => (
                        <div key={q.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                              {q.quotationNumber} · {q.customerName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {tr('Berlaku s/d', 'Valid until')}: {q.validUntil || '-'}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                              {formatCompactIdr(convertToIdr(q.totalAmount, q.currency, rate), lang)}
                            </span>
                            <StatusLabel
                              status={q.status}
                              tone={q.status === 'Accepted' ? 'success' : q.status === 'Sent' ? 'info' : 'neutral'}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* BAGIAN 1 (ATAS): 4 KPI Utama */}
      <section aria-label={tr('KPI Utama', 'Primary KPIs')} data-testid="dashboard-kpi-section" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {tr('1. Kinerja Keuangan Utama', '1. Primary Financial KPIs')}
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{periodLabel}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
          <div
            role={canOpenAccounting ? 'button' : undefined}
            tabIndex={canOpenAccounting ? 0 : undefined}
            onClick={canOpenAccounting ? () => setActiveModule('accounting') : undefined}
            onKeyDown={
              canOpenAccounting
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('accounting');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-4 sm:p-5 transition-colors',
              canOpenAccounting && 'hover:border-[#1B5E99]/50 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr('Pendapatan Usaha', 'Operating Revenue')}
              </span>
              <TrendingUp className="h-4 w-4 text-[#1B5E99] dark:text-sky-400 shrink-0" />
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="text-2xl sm:text-[26px] leading-tight font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums whitespace-nowrap">
                {formatCompactIdr(incomeStatement.totalRevenueIdr, lang)}
              </div>
              <div className="shrink-0">
                <KpiSparkline values={chartMonths.map((m) => m.revenueIdr)} color="#1B5E99" width={64} height={24} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                {formatCurrency(incomeStatement.totalRevenueIdr)}
              </span>
              <TrendBadge trend={kpiTrends.rev} label={tr('MoM', 'MoM')} />
            </div>
          </div>

          <div
            role={canOpenReports ? 'button' : undefined}
            tabIndex={canOpenReports ? 0 : undefined}
            onClick={canOpenReports ? () => setActiveModule('reports') : undefined}
            onKeyDown={
              canOpenReports
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('reports');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-4 sm:p-5 transition-colors',
              canOpenReports && 'hover:border-[#1B5E99]/50 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr('Laba Kotor (Gross Profit)', 'Gross Profit')}
              </span>
              <span className="text-xs font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-400 shrink-0">
                {grossMarginPct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="text-2xl sm:text-[26px] leading-tight font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums whitespace-nowrap">
                {formatCompactIdr(incomeStatement.grossProfitIdr, lang)}
              </div>
              <div className="shrink-0">
                <KpiSparkline values={chartMonths.map((m) => m.grossProfitIdr)} color="#0B1B3A" width={64} height={24} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {tr('HPP', 'COGS')}: {formatCompactIdr(incomeStatement.totalCogsIdr, lang)}
              </span>
              <TrendBadge trend={kpiTrends.gp} label={tr('MoM', 'MoM')} />
            </div>
          </div>

          <div
            role={canOpenAccounting ? 'button' : undefined}
            tabIndex={canOpenAccounting ? 0 : undefined}
            onClick={canOpenAccounting ? () => setActiveModule('accounting') : undefined}
            onKeyDown={
              canOpenAccounting
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('accounting');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-4 sm:p-5 transition-colors',
              canOpenAccounting && 'hover:border-[#1B5E99]/50 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr('Laba Bersih (Net Income)', 'Net Income')}
              </span>
              <span
                className={cn(
                  'text-xs font-bold font-mono tabular-nums shrink-0',
                  incomeStatement.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                )}
              >
                {netMarginPct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div
                className={cn(
                  'text-2xl sm:text-[26px] leading-tight font-bold font-mono tabular-nums whitespace-nowrap',
                  incomeStatement.netIncomeIdr >= 0 ? 'text-emerald-800 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                )}
              >
                {formatCompactIdr(incomeStatement.netIncomeIdr, lang)}
              </div>
              <div className="shrink-0">
                <KpiSparkline
                  values={chartMonths.map((m) => m.netIncomeIdr)}
                  color={incomeStatement.netIncomeIdr >= 0 ? '#047857' : '#B91C1C'}
                  width={64}
                  height={24}
                />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {tr('OpEx', 'OpEx')}: {formatCompactIdr(incomeStatement.totalExpensesIdr, lang)}
              </span>
              <TrendBadge trend={kpiTrends.ni} label={tr('MoM', 'MoM')} />
            </div>
          </div>

          <div
            role={canOpenAccounting ? 'button' : undefined}
            tabIndex={canOpenAccounting ? 0 : undefined}
            onClick={canOpenAccounting ? () => setActiveModule('accounting') : undefined}
            onKeyDown={
              canOpenAccounting
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('accounting');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-4 sm:p-5 transition-colors',
              canOpenAccounting && 'hover:border-[#1B5E99]/50 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tr('Kas, Bank & Modal Kerja', 'Cash & Working Capital')}
              </span>
              <Landmark className="h-4 w-4 text-[#B88918] shrink-0" />
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="text-2xl sm:text-[26px] leading-tight font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums whitespace-nowrap">
                {formatCompactIdr(cashAndBankIdr, lang)}
              </div>
              <div className="shrink-0">
                <KpiSparkline values={chartMonths.map((m) => m.soTotalIdr)} color="#D9AA32" width={64} height={24} />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {tr('Modal Kerja', 'Net WC')}: {formatCompactIdr(netWorkingCapitalIdr, lang)}
              </span>
              <TrendBadge trend={kpiTrends.so} label={tr('SO MoM', 'SO MoM')} />
            </div>
          </div>
        </div>
      </section>

      {/* Focused Workspace Tabs for Executive Analytics, Operations & Follow-Up */}
      <Tabs value={dashboardTab} onValueChange={setDashboardTab}>
        <TabsList>
          <TabsTrigger value="overview">
            {tr('Ringkasan Keuangan', 'Financial Summary')}
          </TabsTrigger>
          <TabsTrigger value="operations">
            {tr('Perhatian & Pipeline', 'Attention & Pipeline')}
            {totalAttentionCount > 0 ? ` (${totalAttentionCount})` : ''}
          </TabsTrigger>
          <TabsTrigger value="analytics">
            {tr('Analitik & Follow-Up', 'Analytics & Follow-Up')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="operations" className="space-y-5 sm:space-y-6">
          {/* Attention Needed */}
          <section aria-label={tr('Perlu Perhatian', 'Attention Needed')} data-testid="dashboard-attention-section" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3A] dark:text-slate-100">
                  {tr('Perlu Perhatian (Attention Needed)', 'Attention Needed')}
                </h3>
                <StatusLabel
                  status={
                    totalAttentionCount > 0
                      ? tr(`${totalAttentionCount} Perlu Tindakan`, `${totalAttentionCount} Action Needed`)
                      : tr('Semua Terkendali', 'All Clear')
                  }
                  tone={
                    outOfStockCount > 0 || overdueInvoices.length > 0
                      ? 'danger'
                      : totalAttentionCount > 0
                        ? 'warning'
                        : 'success'
                  }
                />
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {tr('Stok kritis, PO terlambat, invoice jatuh tempo & approval menunggu', 'Low stock, overdue POs, overdue invoices & pending approvals')}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
              {/* Card 1: Low Stock / Out of Stock */}
              <div
                className={cn(
                  'rounded-xl border bg-white dark:bg-[#0D1A33] p-4 flex flex-col justify-between gap-3 transition-colors',
                  lowStockProducts.length > 0
                    ? outOfStockCount > 0
                      ? 'border-red-200 dark:border-red-800/60 bg-red-50/15 dark:bg-red-950/20'
                      : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/15 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-700'
                )}
              >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tr('Stok Menipis / Habis', 'Low / Out of Stock')}
                </span>
                <StatusLabel
                  status={
                    lowStockProducts.length === 0
                      ? tr('Aman', 'Optimal')
                      : outOfStockCount > 0
                        ? tr(`${outOfStockCount} Habis`, `${outOfStockCount} Out`)
                        : tr('Menipis', 'Low Stock')
                  }
                  tone={lowStockProducts.length === 0 ? 'success' : outOfStockCount > 0 ? 'danger' : 'warning'}
                />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={cn(
                    'text-2xl font-bold font-mono tabular-nums',
                    lowStockProducts.length === 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : outOfStockCount > 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                  )}
                >
                  {lowStockCount}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">SKU</span>
              </div>
              {lowStockProducts.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Seluruh produk berada di atas batas stok minimum.', 'All SKUs are above minimum stock levels.')}
                </p>
              ) : (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {lowStockProducts.slice(0, 2).map((p) => {
                    const qty = getTotalProductStock(p);
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-[#0B1B3A] dark:text-slate-100">{p.name}</span>
                        <span
                          className={cn(
                            'font-mono tabular-nums font-semibold shrink-0',
                            qty <= 0 ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                          )}
                        >
                          {qty} / min {p.minStock}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {canOpenInventory && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveModule('inventory')}
                  className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  {tr('Buka Inventory', 'Open Inventory')} <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {/* Card 2: PO Overdue */}
          <div
            className={cn(
              'rounded-xl border bg-white dark:bg-[#0D1A33] p-4 flex flex-col justify-between gap-3 transition-colors',
              overduePos.length > 0
                ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/15 dark:bg-amber-950/20'
                : 'border-slate-200 dark:border-slate-700'
            )}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tr('PO Terlambat (Overdue)', 'Overdue Purchase Orders')}
                </span>
                <StatusLabel
                  status={overduePos.length > 0 ? tr('Terlambat', 'Overdue') : tr('Tepat Waktu', 'On Time')}
                  tone={overduePos.length > 0 ? 'warning' : 'success'}
                />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={cn(
                    'text-2xl font-bold font-mono tabular-nums',
                    overduePos.length > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                  )}
                >
                  {overduePoCount}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">PO</span>
              </div>
              {overduePos.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Tidak ada PO yang melewati target kirim.', 'No purchase orders past expected delivery date.')}
                </p>
              ) : (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {overduePos.slice(0, 2).map((po) => (
                    <li key={po.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[#0B1B3A] dark:text-slate-100">
                        {po.poNumber} · {po.supplierName}
                      </span>
                      <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold shrink-0">
                        {po.expectedDate}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canOpenPurchasing && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveModule('purchasing')}
                  className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  {tr('Tindak Lanjut PO', 'Follow Up PO')} <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {/* Card 3: Overdue Invoices */}
          <div
            className={cn(
              'rounded-xl border bg-white dark:bg-[#0D1A33] p-4 flex flex-col justify-between gap-3 transition-colors',
              overdueInvoices.length > 0
                ? 'border-red-200 dark:border-red-800/60 bg-red-50/15 dark:bg-red-950/20'
                : 'border-slate-200 dark:border-slate-700'
            )}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tr('Invoice Jatuh Tempo', 'Overdue Invoices')}
                </span>
                <StatusLabel
                  status={overdueInvoices.length > 0 ? tr('Jatuh Tempo', 'Overdue') : tr('Lancar', 'Current')}
                  tone={overdueInvoices.length > 0 ? 'danger' : 'success'}
                />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      'text-2xl font-bold font-mono tabular-nums',
                      overdueInvoices.length > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                    )}
                  >
                    {overdueInvoicesCount}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Invoice</span>
                </div>
                {overdueInvoices.length > 0 && (
                  <span className="text-xs font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                    {formatCompactIdr(overdueInvoicesTotalIdr, lang)}
                  </span>
                )}
              </div>
              {overdueInvoices.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Tidak ada tagihan AR atau AP yang melewati jatuh tempo.', 'No AR or AP invoices are currently overdue.')}
                </p>
              ) : (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {overdueInvoices.slice(0, 2).map((inv) => (
                    <li key={inv.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[#0B1B3A] dark:text-slate-100">
                        {inv.invoiceNumber} ({inv.ledgerType})
                      </span>
                      <span className="font-mono tabular-nums text-red-700 dark:text-red-400 font-semibold shrink-0">
                        {formatCompactIdr(convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || rate), lang)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canOpenAccounting && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveModule('accounting')}
                  className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  {tr('Ke Akunting AR/AP', 'Open AR/AP')} <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {/* Card 4: Pending Approvals */}
          <div
            className={cn(
              'rounded-xl border bg-white dark:bg-[#0D1A33] p-4 flex flex-col justify-between gap-3 transition-colors',
              pendingApprovalItems.totalCount > 0
                ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/15 dark:bg-amber-950/20'
                : 'border-slate-200 dark:border-slate-700'
            )}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tr('Menunggu Approval', 'Pending Approval')}
                </span>
                <StatusLabel
                  status={
                    pendingApprovalItems.totalCount > 0
                      ? tr('Pending Approval', 'Pending Approval')
                      : tr('Selesai', 'Clear')
                  }
                  tone={pendingApprovalItems.totalCount > 0 ? 'warning' : 'success'}
                />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={cn(
                    'text-2xl font-bold font-mono tabular-nums',
                    pendingApprovalItems.totalCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                  )}
                >
                  {pendingApprovalCount}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">{tr('Dokumen', 'Docs')}</span>
              </div>
              {pendingApprovalItems.totalCount === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Semua pengajuan PO/SO telah diproses manajemen.', 'No PO or SO approvals currently pending.')}
                </p>
              ) : (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {pendingApprovalItems.pendingReqs.slice(0, 2).map((req) => (
                    <li key={req.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[#0B1B3A] dark:text-slate-100">
                        {req.documentNumber} · {req.counterpartyName}
                      </span>
                      <span className="text-amber-700 dark:text-amber-400 font-semibold shrink-0">
                        {req.requiredApproverRole}
                      </span>
                    </li>
                  ))}
                  {pendingApprovalItems.pendingReqs.length < 2 &&
                    pendingApprovalItems.unlinkedSubmittedPos
                      .slice(0, 2 - pendingApprovalItems.pendingReqs.length)
                      .map((po) => (
                        <li key={po.id} className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-[#0B1B3A] dark:text-slate-100">
                            {po.poNumber} · {po.supplierName}
                          </span>
                          <span className="text-amber-700 dark:text-amber-400 font-semibold shrink-0">PO Submitted</span>
                        </li>
                      ))}
                </ul>
              )}
            </div>
            {(canOpenModule('system') || canOpenPurchasing) && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setActiveModule(canOpenModule('system') ? 'system' : 'purchasing')
                  }
                  className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  {tr('Buka Approval Center', 'Open Approval Center')} <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
            </div>
          </section>

          {/* Actionable Alerts & Order Pipeline */}
          <Card className="flex flex-col">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle>
                  {opsTab === 'alerts'
                    ? tr(`Peringatan Prioritas (${totalAlertCount})`, `Priority Watchlist (${totalAlertCount})`)
                    : tr('Status Pipeline PO & SO', 'PO & SO Order Pipeline')}
                </CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {opsTab === 'alerts'
                    ? tr('Item operasional yang memerlukan keputusan manajemen', 'Operational items requiring management follow-up')
                    : tr('Distribusi status pengadaan barang dan pemenuhan order customer', 'Procurement and customer fulfillment status distribution')}
                </p>
              </div>
              <div
                role="group"
                aria-label={tr('Tab operasional', 'Operational tab')}
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5 self-start shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setOpsTab('alerts')}
                  className={cn(
                    'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                    opsTab === 'alerts' ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                  )}
                >
                  {tr('Peringatan', 'Alerts')} ({totalAlertCount})
                </button>
                <button
                  type="button"
                  onClick={() => setOpsTab('pipeline')}
                  className={cn(
                    'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                    opsTab === 'pipeline' ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                  )}
                >
                  {tr('Pipeline Order', 'Order Pipeline')}
                </button>
              </div>
            </CardHeader>

            <CardContent className="flex-1 space-y-4 pt-2">
              {opsTab === 'alerts' ? (
                totalAlertCount === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                    <p className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {tr('Operasional Dalam Kondisi Optimal', 'Operations Running Smoothly')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tr(
                        'Tidak ada stok kritis, PO terlambat, atau invoice jatuh tempo saat ini.',
                        'No low-stock SKUs, overdue POs, or overdue invoices at this time.'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {lowStockProducts.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                          <span>{tr(`Stok Kritis (${lowStockProducts.length})`, `Low Stock (${lowStockProducts.length})`)}</span>
                          {canOpenInventory && (
                            <button
                              type="button"
                              onClick={() => setActiveModule('inventory')}
                              className="text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              {tr('Ke Inventory', 'Open Inventory')} <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                          {lowStockProducts.slice(0, 2).map((p) => (
                            <div
                              key={p.id}
                              role={canOpenInventory ? 'button' : undefined}
                              tabIndex={canOpenInventory ? 0 : undefined}
                              onClick={canOpenInventory ? () => setActiveModule('inventory') : undefined}
                              onKeyDown={
                                canOpenInventory
                                  ? (e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setActiveModule('inventory');
                                      }
                                    }
                                  : undefined
                              }
                              className={cn(
                                'w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors',
                                canOpenInventory && 'hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer'
                              )}
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-[#0B1B3A] dark:text-slate-100 truncate">{p.name}</div>
                                <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">{p.sku}</div>
                              </div>
                              <StatusLabel
                                status={`${getTotalProductStock(p)} / min ${p.minStock}`}
                                tone="danger"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {overduePos.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                          <span>{tr(`PO Melewati Target Kirim (${overduePos.length})`, `Overdue POs (${overduePos.length})`)}</span>
                          {canOpenPurchasing && (
                            <button
                              type="button"
                              onClick={() => setActiveModule('purchasing')}
                              className="text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              {tr('Tindak Lanjut', 'Follow Up')} <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                          {overduePos.slice(0, 2).map((po) => (
                            <div
                              key={po.id}
                              role={canOpenPurchasing ? 'button' : undefined}
                              tabIndex={canOpenPurchasing ? 0 : undefined}
                              onClick={canOpenPurchasing ? () => setActiveModule('purchasing') : undefined}
                              onKeyDown={
                                canOpenPurchasing
                                  ? (e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setActiveModule('purchasing');
                                      }
                                    }
                                  : undefined
                              }
                              className={cn(
                                'w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors',
                                canOpenPurchasing && 'hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer'
                              )}
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-[#0B1B3A] dark:text-slate-100 truncate">
                                  {po.poNumber} · {po.supplierName}
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                                  {tr('Target', 'ETA')}: {po.expectedDate}
                                </div>
                              </div>
                              <StatusLabel status={po.status} tone="warning" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {overdueInvoices.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                          <span>{tr(`Invoice Jatuh Tempo (${overdueInvoices.length})`, `Overdue Invoices (${overdueInvoices.length})`)}</span>
                          {canOpenAccounting && (
                            <button
                              type="button"
                              onClick={() => setActiveModule('accounting')}
                              className="text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              {tr('Ke Akunting', 'Open Ledger')} <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                          {overdueInvoices.slice(0, 2).map((inv) => (
                            <div
                              key={inv.id}
                              role={canOpenAccounting ? 'button' : undefined}
                              tabIndex={canOpenAccounting ? 0 : undefined}
                              onClick={canOpenAccounting ? () => setActiveModule('accounting') : undefined}
                              onKeyDown={
                                canOpenAccounting
                                  ? (e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setActiveModule('accounting');
                                      }
                                    }
                                  : undefined
                              }
                              className={cn(
                                'w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors',
                                canOpenAccounting && 'hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer'
                              )}
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-[#0B1B3A] dark:text-slate-100 truncate">
                                  {inv.invoiceNumber} ({inv.ledgerType})
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 truncate text-[11px]">{inv.counterpartyName}</div>
                              </div>
                              <span className="font-mono font-semibold text-red-700 dark:text-red-400 tabular-nums shrink-0">
                                {formatCurrency(inv.balanceDue, inv.currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                      <span>{tr('Pipeline Purchase Order', 'Purchase Order Pipeline')}</span>
                      {canOpenPurchasing ? (
                        <button
                          type="button"
                          onClick={() => setActiveModule('purchasing')}
                          className="text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          {state.purchaseOrders.length} PO
                        </button>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 font-mono">{state.purchaseOrders.length} PO</span>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                      {poPipelineStats.map((g) => (
                        <div key={g.label} className="px-3 py-2 flex items-center justify-between text-xs">
                          <span className="text-slate-600 dark:text-slate-300">{g.label}</span>
                          <StatusLabel status={String(g.count)} tone={g.tone} />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                      <span>{tr('Pipeline Sales Order', 'Sales Order Pipeline')}</span>
                      {canOpenSales ? (
                        <button
                          type="button"
                          onClick={() => setActiveModule('sales')}
                          className="text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          {state.salesOrders.length} SO
                        </button>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 font-mono">{state.salesOrders.length} SO</span>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                      {soPipelineStats.map((g) => (
                        <div key={g.label} className="px-3 py-2 flex items-center justify-between text-xs">
                          <span className="text-slate-600 dark:text-slate-300">{g.label}</span>
                          <StatusLabel status={String(g.count)} tone={g.tone} />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {totalAlertCount > 0 && opsTab === 'pipeline' && (
                <div className="flex items-center justify-between rounded-lg border border-amber-200 dark:border-amber-800/60 bg-[#FDF7E3] dark:bg-amber-950/40 px-3 py-2 text-xs">
                  <span className="flex items-center gap-2 font-medium text-[#8F670D] dark:text-[#D9AA32]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {tr(
                      `Ada ${totalAlertCount} item prioritas perlu perhatian.`,
                      `${totalAlertCount} priority items need attention.`
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpsTab('alerts')}
                    className="font-semibold text-[#0B1B3A] dark:text-slate-100 hover:underline cursor-pointer"
                  >
                    {tr('Tinjau', 'Review')}
                  </button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="overview" className="space-y-5 sm:space-y-6">
          {/* Chart & Laporan */}
          <section aria-label={tr('Chart dan Laporan', 'Charts and Reports')} data-testid="dashboard-charts-section" className="space-y-5 sm:space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {tr('Posisi Keuangan & Tren Bulanan', 'Financial Position & Monthly Trends')}
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {tr('Tren bulanan, neraca, serta umur piutang/hutang', 'Monthly trends, balance sheet & AR/AP aging')}
              </span>
            </div>

        {/* 4 Compact Operational Pulse Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            role={canOpenInventory ? 'button' : undefined}
            tabIndex={canOpenInventory ? 0 : undefined}
            onClick={canOpenInventory ? () => setActiveModule('inventory') : undefined}
            onKeyDown={
              canOpenInventory
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('inventory');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 transition-colors',
              canOpenInventory && 'hover:border-[#1B5E99]/40 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span>{tr('Nilai Persediaan', 'Inventory Value')}</span>
              <Boxes className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums truncate">
              {formatCompactIdr(totalStockValueIdr, lang)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {state.products.length} SKU · {state.warehouses.length} {tr('gudang', 'warehouses')}
            </div>
          </div>

          <div
            role={canOpenPurchasing ? 'button' : undefined}
            tabIndex={canOpenPurchasing ? 0 : undefined}
            onClick={canOpenPurchasing ? () => setActiveModule('purchasing') : undefined}
            onKeyDown={
              canOpenPurchasing
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('purchasing');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 transition-colors',
              canOpenPurchasing && 'hover:border-[#1B5E99]/40 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span>{tr('PO Aktif (Outstanding)', 'Open Purchase Orders')}</span>
              <ShoppingCart className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums">
              {outstandingPoCount} {tr('Dok', 'Docs')}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {formatCompactIdr(outstandingPoValueIdr, lang)}
            </div>
          </div>

          <div
            role={canOpenSales ? 'button' : undefined}
            tabIndex={canOpenSales ? 0 : undefined}
            onClick={canOpenSales ? () => setActiveModule('sales') : undefined}
            onKeyDown={
              canOpenSales
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('sales');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 transition-colors',
              canOpenSales && 'hover:border-[#1B5E99]/40 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span>{tr('SO Aktif (Outstanding)', 'Open Sales Orders')}</span>
              <ClipboardList className="h-3.5 w-3.5 text-[#B88918]" />
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums">
              {outstandingSoCount} {tr('Order', 'Orders')}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {formatCompactIdr(outstandingSoValueIdr, lang)}
            </div>
          </div>

          <div
            role={canOpenAccounting ? 'button' : undefined}
            tabIndex={canOpenAccounting ? 0 : undefined}
            onClick={canOpenAccounting ? () => setActiveModule('accounting') : undefined}
            onKeyDown={
              canOpenAccounting
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveModule('accounting');
                    }
                  }
                : undefined
            }
            className={cn(
              'text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 transition-colors',
              canOpenAccounting && 'hover:border-[#1B5E99]/40 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <span>{tr('Piutang vs Hutang', 'AR vs AP Balance')}</span>
              <CreditCard className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
            </div>
            <div className="mt-1 text-base sm:text-lg font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums truncate">
              {formatCompactIdr(totalArIdr, lang)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {tr('Hutang AP', 'AP Due')}: {formatCompactIdr(totalApIdr, lang)}
            </div>
          </div>
        </div>

        {/* Main Interactive Analytics & Financial Position Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-stretch">
        {/* Interactive Dual-Mode Monthly Performance Chart */}
        <Card className="xl:col-span-7 flex flex-col">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle>
                {chartMode === 'pnl'
                  ? tr('Tren Omzet, Laba Kotor & Laba Bersih', 'Revenue, Gross Profit & Net Income Trend')
                  : tr('Perbandingan Pembelian (PO) vs Penjualan (SO)', 'Procurement (PO) vs Sales (SO) Comparison')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  'Ketuk / klik salah satu bulan untuk melihat rincian angka saat presentasi',
                  'Tap or click any month column to inspect detailed figures during meetings'
                )}
              </p>
            </div>
            <div
              role="group"
              aria-label={tr('Mode grafik', 'Chart mode')}
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5 self-start sm:self-auto shrink-0"
            >
              <button
                type="button"
                onClick={() => setChartMode('pnl')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  chartMode === 'pnl' ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                )}
              >
                {tr('Omzet & Laba', 'Revenue & P&L')}
              </button>
              <button
                type="button"
                onClick={() => setChartMode('trade')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  chartMode === 'trade' ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                )}
              >
                {tr('PO vs SO', 'PO vs SO')}
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between gap-4 pt-2">
            {/* Legend + Interactive Callout Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                {chartMode === 'pnl' ? (
                  <>
                    <span className="flex items-center gap-1.5 font-medium text-[#0B1B3A] dark:text-slate-100">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#1B5E99] inline-block" />
                      {tr('Pendapatan', 'Revenue')}
                    </span>
                    <span className="flex items-center gap-1.5 font-medium text-[#0B1B3A] dark:text-slate-100">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#0B1B3A] inline-block" />
                      {tr('Laba Kotor', 'Gross Profit')}
                    </span>
                    <span className="flex items-center gap-1.5 font-medium text-[#0B1B3A] dark:text-slate-100">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#D9AA32] inline-block" />
                      {tr('Laba Bersih', 'Net Income')}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="flex items-center gap-1.5 font-medium text-[#0B1B3A] dark:text-slate-100">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#1B5E99] inline-block" />
                      {tr('Pembelian (PO)', 'Procurement (PO)')}
                    </span>
                    <span className="flex items-center gap-1.5 font-medium text-[#0B1B3A] dark:text-slate-100">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#D9AA32] inline-block" />
                      {tr('Penjualan (SO)', 'Sales (SO)')}
                    </span>
                  </>
                )}
              </div>

              {chartMode === 'pnl' && activeMonthDetail && (
                <div
                  role="status"
                  aria-live="polite"
                  className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[#BFD9EF] dark:border-sky-800/70 bg-[#EBF3FA] dark:bg-sky-950/60 px-2.5 py-1 text-[11px] font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100"
                >
                  <span className="font-sans font-bold text-[#154C7E] dark:text-sky-300">
                    {activeMonthDetail.displayLabel}:
                  </span>
                  <span>Rev {formatCompactIdr(activeMonthDetail.revenueIdr, lang)}</span>
                  <span className="text-slate-400">·</span>
                  <span>GP {formatCompactIdr(activeMonthDetail.grossProfitIdr, lang)}</span>
                  <span className="text-slate-400">·</span>
                  <span className={activeMonthDetail.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-red-700 dark:text-red-400 font-semibold'}>
                    NI {formatCompactIdr(activeMonthDetail.netIncomeIdr, lang)}
                  </span>
                </div>
              )}

              {chartMode === 'trade' && activeTradeDetail && (
                <div
                  role="status"
                  aria-live="polite"
                  className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[#BFD9EF] dark:border-sky-800/70 bg-[#EBF3FA] dark:bg-sky-950/60 px-2.5 py-1 text-[11px] font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100"
                >
                  <span className="font-sans font-bold text-[#154C7E] dark:text-sky-300">
                    {activeTradeDetail.monthLabel}:
                  </span>
                  <span>PO {formatCompactIdr(activeTradeDetail.pembelianIdr, lang)}</span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-[#8F670D] dark:text-[#D9AA32]">
                    SO {formatCompactIdr(activeTradeDetail.penjualanIdr, lang)}
                  </span>
                </div>
              )}
            </div>

            {/* Chart Viewport */}
            {chartMode === 'pnl' ? (
              chartMonths.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'Belum ada jurnal terposting untuk menampilkan tren laba rugi bulanan.',
                    'No posted journal entries yet to display monthly P&L trends.'
                  )}
                </div>
              ) : (
                <>
                  <div className="relative flex-1 min-h-[200px] sm:min-h-[225px] flex flex-col justify-end">
                    <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-6">
                      {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
                        <div key={ratio} className="flex items-center gap-1.5 sm:gap-2 w-full">
                          <span className="text-[9px] sm:text-[10px] font-mono text-slate-400 w-12 sm:w-16 text-right tabular-nums shrink-0 truncate">
                            {ratio === 0 ? 'Rp 0' : formatCompactIdr(maxPnlVal * ratio, lang)}
                          </span>
                          <div className="flex-1 border-b border-dashed border-slate-200 dark:border-slate-700/80" />
                        </div>
                      ))}
                    </div>

                    <div
                      className="relative pl-14 sm:pl-18 grid gap-1.5 sm:gap-3 items-end h-44 sm:h-52 pb-1 z-10"
                      style={{ gridTemplateColumns: `repeat(${chartMonths.length}, minmax(0, 1fr))` }}
                    >
                      {chartMonths.map((m) => {
                        const isSelected = activeMonthDetail?.monthKey === m.monthKey;
                        const revH = m.revenueIdr > 0 ? Math.max(6, Math.round((m.revenueIdr / maxPnlVal) * 165)) : 4;
                        const gpH = m.grossProfitIdr > 0 ? Math.max(6, Math.round((m.grossProfitIdr / maxPnlVal) * 165)) : 4;
                        const niH = m.netIncomeIdr > 0 ? Math.max(6, Math.round((m.netIncomeIdr / maxPnlVal) * 165)) : 4;
                        return (
                          <button
                            key={m.monthKey}
                            type="button"
                            onClick={() => setSelectedMonthKey(m.monthKey)}
                            onMouseEnter={() => setSelectedMonthKey(m.monthKey)}
                            className={cn(
                              'flex flex-col items-center justify-end h-full rounded-t-lg px-1 pt-2 transition-colors cursor-pointer',
                              isSelected ? 'bg-[#EBF3FA]/80 dark:bg-sky-950/60' : 'hover:bg-slate-100/60 dark:hover:bg-white/10'
                            )}
                            aria-label={`${m.displayLabel}: ${formatCurrency(m.revenueIdr)}`}
                          >
                            <div className="flex items-end gap-0.5 sm:gap-1 justify-center w-full">
                              <div
                                className="w-2.5 sm:w-4 rounded-t bg-[#1B5E99]"
                                style={{ height: `${revH}px` }}
                              />
                              <div
                                className="w-2.5 sm:w-4 rounded-t bg-[#0B1B3A]"
                                style={{ height: `${gpH}px` }}
                              />
                              <div
                                className="w-2.5 sm:w-4 rounded-t bg-[#D9AA32]"
                                style={{ height: `${niH}px` }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div
                    className="pl-14 sm:pl-18 grid gap-1.5 sm:gap-3 pt-2 border-t border-slate-200 dark:border-slate-700 text-center"
                    style={{ gridTemplateColumns: `repeat(${chartMonths.length}, minmax(0, 1fr))` }}
                  >
                    {chartMonths.map((m) => {
                      const isSelected = activeMonthDetail?.monthKey === m.monthKey;
                      return (
                        <button
                          key={m.monthKey}
                          type="button"
                          onClick={() => setSelectedMonthKey(m.monthKey)}
                          className={cn(
                            'space-y-0.5 min-w-0 rounded py-1 cursor-pointer transition-colors',
                            isSelected ? 'text-[#1B5E99] dark:text-sky-400 font-bold' : 'text-[#0B1B3A] dark:text-slate-100'
                          )}
                        >
                          <div className="text-[11px] sm:text-xs font-semibold truncate">
                            {m.displayLabel}
                          </div>
                          <div className="text-[9px] sm:text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                            {formatCompactIdr(m.revenueIdr, lang)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )
            ) : (
              <>
                <div className="relative flex-1 min-h-[200px] sm:min-h-[225px] flex flex-col justify-end">
                  <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-6">
                    {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
                      <div key={ratio} className="flex items-center gap-1.5 sm:gap-2 w-full">
                        <span className="text-[9px] sm:text-[10px] font-mono text-slate-400 w-12 sm:w-16 text-right tabular-nums shrink-0 truncate">
                          {ratio === 0 ? 'Rp 0' : formatCompactIdr(maxTradeVal * ratio, lang)}
                        </span>
                        <div className="flex-1 border-b border-dashed border-slate-200 dark:border-slate-700/80" />
                      </div>
                    ))}
                  </div>

                  <div className="relative pl-14 sm:pl-18 grid grid-cols-6 gap-1 sm:gap-3 items-end h-44 sm:h-52 pb-1 z-10">
                      {sixMonthSeries.map((pt, idx) => {
                      const poHeight = Math.max(4, Math.round((pt.pembelianIdr / maxTradeVal) * 165));
                      const soHeight = Math.max(4, Math.round((pt.penjualanIdr / maxTradeVal) * 165));
                      const correspondingMonth = chartMonths[idx];
                      const isSelected = Boolean(
                        correspondingMonth && activeMonthDetail?.monthKey === correspondingMonth.monthKey
                      );
                      return (
                        <button
                          key={pt.monthLabel}
                          type="button"
                          onClick={() => correspondingMonth && setSelectedMonthKey(correspondingMonth.monthKey)}
                          onMouseEnter={() => correspondingMonth && setSelectedMonthKey(correspondingMonth.monthKey)}
                          className={cn(
                            'flex flex-col items-center gap-2 h-full justify-end rounded-t-lg px-1 cursor-pointer transition-colors',
                            isSelected ? 'bg-[#EBF3FA]/80 dark:bg-sky-950/60' : 'hover:bg-slate-100/60 dark:hover:bg-white/10'
                          )}
                          title={`${pt.monthLabel} — PO: ${formatCurrency(pt.pembelianIdr)} | SO: ${formatCurrency(pt.penjualanIdr)}`}
                        >
                          <div className="flex items-end gap-1 sm:gap-1.5 w-full justify-center">
                            <div
                              className="w-3 sm:w-6 rounded-t bg-[#1B5E99]"
                              style={{ height: `${pt.pembelianIdr > 0 ? poHeight : 4}px` }}
                            />
                            <div
                              className="w-3 sm:w-6 rounded-t bg-[#D9AA32]"
                              style={{ height: `${pt.penjualanIdr > 0 ? soHeight : 4}px` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="pl-14 sm:pl-18 grid grid-cols-6 gap-1 sm:gap-3 pt-2 border-t border-slate-200 dark:border-slate-700 text-center">
                  {sixMonthSeries.map((pt) => (
                    <div key={pt.monthLabel} className="space-y-0.5 min-w-0">
                      <div className="text-[11px] sm:text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                        {pt.monthLabel}
                      </div>
                      <div className="text-[9px] sm:text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                        {formatCompactIdr(pt.penjualanIdr, lang)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Selected Month Drilldown Inspector */}
            {activeMonthDetail && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Fokus Bulan', 'Focused Month')}
                  </div>
                  <div className="font-bold text-[#0B1B3A] dark:text-slate-100">{activeMonthDetail.displayLabel}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr('Omzet', 'Revenue')}</div>
                  <div className="font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-400">
                    {formatCompactIdr(activeMonthDetail.revenueIdr, lang)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Laba Bersih', 'Net Income')} ({activeMonthDetail.netMarginPercent.toFixed(1)}%)
                  </div>
                  <div
                    className={cn(
                      'font-bold font-mono tabular-nums',
                      activeMonthDetail.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                    )}
                  >
                    {formatCompactIdr(activeMonthDetail.netIncomeIdr, lang)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tr('Aktivitas Order', 'Order Activity')}
                  </div>
                  <div className="font-semibold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {activeMonthDetail.poCount} PO · {activeMonthDetail.soCount} SO
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Financial Position & Aging Breakdown */}
        <Card className="xl:col-span-5 flex flex-col">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>
                {financeTab === 'balance'
                  ? tr('Posisi Neraca & Struktur Modal', 'Balance Sheet & Capital Structure')
                  : tr('Analisis Umur Piutang & Hutang', 'AR & AP Aging Breakdown')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {financeTab === 'balance'
                  ? tr('Snapshot Aset, Kewajiban & Ekuitas Pemegang Saham', 'Assets, Liabilities & Shareholder Equity snapshot')
                  : tr('Sebaran jatuh tempo tagihan aktif', 'Maturity distribution of open invoices')}
              </p>
            </div>
            <div
              role="group"
              aria-label={tr('Tab keuangan', 'Finance tab')}
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5 self-start shrink-0"
            >
              <button
                type="button"
                onClick={() => setFinanceTab('balance')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  financeTab === 'balance' ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                )}
              >
                {tr('Neraca', 'Balance Sheet')}
              </button>
              <button
                type="button"
                onClick={() => setFinanceTab('aging')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  financeTab === 'aging' ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                )}
              >
                {tr('Umur AR/AP', 'AR/AP Aging')}
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between gap-4 pt-2">
            {financeTab === 'balance' ? (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {tr('Total Aset', 'Total Assets')}
                    </span>
                    <span className="font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(balanceSheet.totalAssetsIdr)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                    {balanceSheet.totalAssetsIdr > 0 && (
                      <>
                        <div
                          className="h-full bg-[#1B5E99]"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((balanceSheet.totalLiabilitiesIdr / balanceSheet.totalAssetsIdr) * 100)
                            )}%`,
                          }}
                          title={`${tr('Kewajiban', 'Liabilities')}: ${formatCurrency(balanceSheet.totalLiabilitiesIdr)}`}
                        />
                        <div
                          className="h-full bg-[#D9AA32]"
                          style={{
                            width: `${Math.max(
                              0,
                              100 -
                                Math.min(
                                  100,
                                  Math.round((balanceSheet.totalLiabilitiesIdr / balanceSheet.totalAssetsIdr) * 100)
                                )
                            )}%`,
                          }}
                          title={`${tr('Ekuitas', 'Equity')}: ${formatCurrency(balanceSheet.totalEquityIdr)}`}
                        />
                      </>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#1B5E99]" />
                      {tr('Kewajiban', 'Liabilities')}:{' '}
                      <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                        {formatCompactIdr(balanceSheet.totalLiabilitiesIdr, lang)}
                      </strong>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#D9AA32]" />
                      {tr('Ekuitas', 'Equity')}:{' '}
                      <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                        {formatCompactIdr(balanceSheet.totalEquityIdr, lang)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-700 text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">{tr('Kas Kecil & Rekening Bank', 'Cash & Bank Balances')}</span>
                    <span className="font-semibold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(cashAndBankIdr)}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">{tr('Piutang Usaha Aktif (AR)', 'Open Receivables (AR)')}</span>
                    <span className="font-semibold font-mono tabular-nums text-[#1B5E99] dark:text-sky-400">
                      {formatCurrency(totalArIdr)}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">{tr('Valuasi Stok Gudang', 'Warehouse Stock Valuation')}</span>
                    <span className="font-semibold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(totalStockValueIdr)}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">{tr('Hutang Supplier Aktif (AP)', 'Open Payables (AP)')}</span>
                    <span className="font-semibold font-mono tabular-nums text-[#B88918]">
                      {formatCurrency(totalApIdr)}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">{tr('Modal Kerja Bersih', 'Net Working Capital')}</span>
                    <span className="font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(netWorkingCapitalIdr)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <StatusLabel
                    status={
                      balanceSheet.isBalanced
                        ? tr('Neraca Seimbang (A = L + E)', 'Balanced (A = L + E)')
                        : tr('Selisih Neraca Terdeteksi', 'Balance Discrepancy')
                    }
                    tone={balanceSheet.isBalanced ? 'success' : 'warning'}
                  />
                  {canOpenAccounting && (
                    <button
                      type="button"
                      onClick={() => setActiveModule('accounting')}
                      className="font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {tr('Detail Laporan', 'Full Statements')} <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5">
                    <button
                      type="button"
                      onClick={() => setAgingLedger('AR')}
                      className={cn(
                        'px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors',
                        agingLedger === 'AR' ? 'bg-[#1B5E99] text-white' : 'text-slate-600 dark:text-slate-300'
                      )}
                    >
                      {tr('Piutang (AR)', 'Receivables (AR)')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAgingLedger('AP')}
                      className={cn(
                        'px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors',
                        agingLedger === 'AP' ? 'bg-[#1B5E99] text-white' : 'text-slate-600 dark:text-slate-300'
                      )}
                    >
                      {tr('Hutang (AP)', 'Payables (AP)')}
                    </button>
                  </div>
                  <span className="text-xs font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCompactIdr(activeAgingTotal, lang)}
                  </span>
                </div>

                <div className="space-y-3">
                  {AGING_BUCKETS.map((bucket) => {
                    const val = activeAgingSummary[bucket] || 0;
                    const pct = activeAgingTotal > 0 ? Math.round((val / activeAgingTotal) * 100) : 0;
                    const isOverdueBucket = bucket !== 'Belum Jatuh Tempo';
                    return (
                      <div key={bucket} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {formatAgingBucketLabel(bucket, lang)}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(val)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              !isOverdueBucket
                                ? 'bg-[#1B5E99]'
                                : bucket === '> 90 Hari'
                                ? 'bg-red-600'
                                : 'bg-[#D9AA32]'
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {canOpenAccounting && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveModule('accounting')}
                      className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {tr('Kelola Pembayaran Invoice', 'Manage Invoice Payments')} <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
          </section>
        </TabsContent>

        <TabsContent value="analytics" className="space-y-5 sm:space-y-6">
          {/* Top Customers, Top Suppliers & Stock Categories */}
          <Card className="flex flex-col">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>{tr('Kontribusi Mitra & Portofolio Stok', 'Partner Contributions & Stock Mix')}</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr('Konsentrasi omzet pelanggan, supplier & kategori persediaan', 'Revenue concentration, vendor spend & stock categories')}
              </p>
            </div>
            <div
              role="group"
              aria-label={tr('Kategori peringkat', 'Ranking category')}
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5 self-start shrink-0 overflow-x-auto max-w-full"
            >
              {(
                [
                  { id: 'customers', idLabel: 'Customer', enLabel: 'Customers' },
                  { id: 'suppliers', idLabel: 'Supplier', enLabel: 'Suppliers' },
                  { id: 'categories', idLabel: 'Stok', enLabel: 'Stock' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRankingTab(tab.id)}
                  className={cn(
                    'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                    rankingTab === tab.id ? 'bg-[#0B1B3A] text-white' : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
                  )}
                >
                  {lang === 'en' ? tab.enLabel : tab.idLabel}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className="flex-1 space-y-3 pt-2">
            {activeRankingList.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'Belum ada transaksi pada periode yang dipilih.',
                    'No transactions recorded for the selected period.'
                  )}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPeriod('all')}
                >
                  {tr('Tampilkan Semua Periode', 'Show All Periods')}
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[360px] overflow-y-auto pr-1">
                {activeRankingList.map((item, idx) => (
                  <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-400 w-4 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">{item.name}</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          · {item.count}{' '}
                          {rankingTab === 'categories'
                            ? 'SKU'
                            : rankingTab === 'customers'
                            ? 'SO'
                            : 'PO'}
                        </span>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <span className="font-bold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(item.amountIdr, lang)}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1.5">
                          ({item.sharePercent.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          rankingTab === 'customers'
                            ? 'bg-[#D9AA32]'
                            : rankingTab === 'suppliers'
                            ? 'bg-[#1B5E99]'
                            : 'bg-[#0B1B3A]'
                        )}
                        style={{ width: `${Math.max(4, Math.min(100, item.sharePercent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

      {/* Budget vs Actual Executive Tracking (Visible to Directors, Managers, Finance & Angel Investor) */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[#D9AA32] shrink-0" />
            <div>
              <CardTitle>
                {tr('Target & Realisasi Budget Bulanan (Budget vs Actual)', 'Monthly Budget vs Actual Performance')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  'Perbandingan target omzet, pagu HPP/OpEx, dan pencapaian laba bersih terhadap rencana manajemen.',
                  'Comparison of revenue targets, COGS/OpEx caps, and net income attainment vs management plan.'
                )}
              </p>
            </div>
          </div>
          {canOpenAccounting && !meetingMode && (
            <button
              type="button"
              onClick={() => setActiveModule('accounting')}
              className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto"
            >
              {tr('Kelola Budget & Tutup Buku', 'Manage Budget & Close')} <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </CardHeader>
        <CardContent>
          {budgetRows.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {tr(
                'Belum ada target budget bulanan yang ditetapkan.',
                'No monthly budget targets configured yet.'
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {budgetRows.slice(-3).reverse().map((b) => {
                const pct = Math.min(100, Math.max(0, Math.round(b.revenueAttainmentPercent)));
                const onTrack = b.revenueAttainmentPercent >= 85;
                return (
                  <div
                    key={b.periodKey}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F]/80 p-3.5 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">{b.monthLabel}</span>
                      <StatusLabel
                        status={`${b.revenueAttainmentPercent.toFixed(1)}% ${tr('Target', 'Attained')}`}
                        tone={onTrack ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                        <span>{tr('Omzet Aktual / Target', 'Revenue Actual / Target')}</span>
                        <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(b.actualRevenueIdr, lang)} / {formatCompactIdr(b.targetRevenueIdr, lang)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            onTrack ? 'bg-emerald-600' : 'bg-[#D9AA32]'
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-700/80 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">HPP</span>
                        <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(b.actualCogsIdr, lang)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">OpEx</span>
                        <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(b.actualOpexIdr, lang)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 dark:text-slate-400 block">{tr('Laba Bersih', 'Net Inc')}</span>
                        <span
                          className={cn(
                            'font-mono font-bold',
                            b.actualNetIncomeIdr >= b.targetNetIncomeIdr ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                          )}
                        >
                          {formatCompactIdr(b.actualNetIncomeIdr, lang)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Operational Smart Follow-Up & Alert Drafts (Strictly hidden from Angel Investor & Viewer) */}
      {!isDashboardOnlyRole && !meetingMode && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>
                {tr(
                  `Smart Follow-Up & Draft Pengingat Operasional (${reminderDrafts.length})`,
                  `Operational Smart Follow-Up Drafts (${reminderDrafts.length})`
                )}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  'Tindakan cepat WhatsApp / Email untuk penagihan AR jatuh tempo, approval PO, restock, dan batch expired.',
                  'Quick WhatsApp / Email follow-up drafts for overdue AR, pending PO approvals, restocks, and expiring batches.'
                )}
              </p>
            </div>
            {canOpenModule('system') && (
              <button
                type="button"
                onClick={() => setActiveModule('system')}
                className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto"
              >
                {tr('Semua Draft di Sistem', 'All Drafts in System')} <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </CardHeader>
          <CardContent>
            {reminderDrafts.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {tr('Tidak ada item follow-up mendesak saat ini.', 'No urgent follow-up items right now.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {reminderDrafts.slice(0, 4).map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 space-y-2 text-xs flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <StatusLabel
                          status={d.category}
                          tone={
                            d.severity === 'critical'
                              ? 'danger'
                              : d.severity === 'warning'
                              ? 'warning'
                              : 'info'
                          }
                        />
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{d.recipientName}</span>
                      </div>
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{d.subject}</div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">{d.message}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopyDraft(d.id, d.message)}
                      >
                        {copiedDraftId === d.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedDraftId === d.id ? tr('Disalin', 'Copied') : tr('Salin', 'Copy')}
                      </Button>
                      {d.whatsappUrl && (
                        <a
                          href={d.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 min-h-[34px] text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          WhatsApp
                        </a>
                      )}
                      {d.mailtoUrl && (
                        <a
                          href={d.mailtoUrl}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#BFD9EF] dark:border-sky-800/70 bg-[#EBF3FA] dark:bg-sky-950/60 px-2.5 min-h-[34px] text-[11px] font-semibold text-[#154C7E] dark:text-sky-300 hover:bg-[#dcebf7] dark:hover:bg-sky-900/60 transition-colors"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Email
                        </a>
                      )}
                      {canOpenModule(d.targetModule) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setActiveModule(d.targetModule)}
                        >
                          {tr('Buka', 'Open')} <ArrowRight className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
      </TabsContent>
      </Tabs>
    </div>
  );
}
