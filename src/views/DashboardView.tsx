import { AlertTriangle, Database, LayoutDashboard, MonitorPlay, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { ModuleTabBar } from '../components/SubMenuNav';
import {
  Button,
  Card,
  CardContent,
  Tabs,
  TabsContent,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { DashboardActivityFeedCard } from '../features/dashboard/components/DashboardActivityFeedCard';
import { DashboardFinanceDetailsTab } from '../features/dashboard/components/DashboardFinanceDetailsTab';
import { DashboardKpiRow } from '../features/dashboard/components/DashboardKpiRow';
import { DashboardRecentOrdersCard } from '../features/dashboard/components/DashboardRecentOrdersCard';
import {
  DashboardTopContributionsCard,
  type RankingDimension,
} from '../features/dashboard/components/DashboardTopContributionsCard';
import { ExecutivePresentationDeck } from '../features/dashboard/components/ExecutivePresentationDeck';
import {
  buildCustomer360Summaries,
  computeCrmPipelineSummary,
  DEFAULT_DORMANT_DAYS,
} from '../features/crm/utils/crmHelpers';
import { DashboardTrendChartCard } from '../features/dashboard/components/DashboardTrendChartCard';
import {
  buildDashboardActivityFeed,
  buildRecentOrdersList,
} from '../features/dashboard/utils/dashboardHelpers';
import { useI18n } from '../lib/i18n';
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
  formatCurrency,
  formatMonthKeyLabel,
  getTotalProductStock,
  isCashBankAccount,
  isLowStockProduct,
  isPoOverdue,
  resolvePeriodDateRange,
  summarizeAgingReport,
  type ExecutivePeriodFilter,
} from '../models/erpLogic';
import { computeTrendDeltaPercent } from '../models/erpUpgrades';
import { buildExecutiveBoardPrintDoc } from '../models/printDocumentModel';
import { canAccessModule } from '../models/rbac';
import type { AppModule } from '../models/types';
import { exportExecutiveBoardPdf } from '../services/exportService';

export function DashboardView({ erp }: { erp: ErpController }) {
  const { state, currentUser, setActiveModule } = erp;
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const { getModuleTab, setModuleTab } = useUiPreferences();
  const rate = state.settings.defaultExchangeRateUsdIdr || 16250;

  const rawTab = getModuleTab('dashboard', 'overview');
  const dashboardTab =
    rawTab === 'details' || rawTab === 'operations' || rawTab === 'analytics'
      ? 'details'
      : 'overview';
  const setDashboardTab = (tab: string) => setModuleTab('dashboard', tab);

  const [period, setPeriod] = useState<ExecutivePeriodFilter>('all');
  const [meetingMode, setMeetingMode] = useState(false);
  const [chartMode, setChartMode] = useState<'pnl' | 'trade'>('pnl');
  const [rankingTab, setRankingTab] = useState<RankingDimension>('customers');

  const isDashboardOnlyRole =
    currentUser?.role === 'Angel Investor' || currentUser?.role === 'Viewer';
  const canOpenModule = (mod: AppModule) => canAccessModule(currentUser?.role, mod);
  const canOpenAccounting = canOpenModule('accounting');
  const canOpenReports = canOpenModule('reports');
  const canOpenPurchasing = canOpenModule('purchasing');
  const canOpenSales = canOpenModule('sales');

  const dateRange = useMemo(() => resolvePeriodDateRange(period), [period]);

  const periodLabel = useMemo(() => {
    switch (period) {
      case 'month':
        return tr('Bulan Ini', 'This Month');
      case 'quarter':
        return tr('3 Bulan Terakhir', 'Last 3 Months');
      case '6m':
        return tr('6 Bulan Terakhir', 'Last 6 Months');
      default:
        return tr('Semua Periode', 'All Time');
    }
  }, [period, tr]);

  const incomeStatement = useMemo(
    () =>
      computeIncomeStatement(
        state.chartOfAccounts,
        state.journalEntries,
        dateRange.startDate,
        dateRange.endDate
      ),
    [state.chartOfAccounts, state.journalEntries, dateRange.startDate, dateRange.endDate]
  );

  const balanceSheet = useMemo(
    () => computeBalanceSheet(state.chartOfAccounts, state.journalEntries, dateRange.endDate),
    [state.chartOfAccounts, state.journalEntries, dateRange.endDate]
  );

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

  const monthlyPerf = useMemo(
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

  const sixMonthSeries = useMemo(
    () => buildSixMonthChartSeries(state.purchaseOrders, state.salesOrders, rate, new Date(), lang),
    [state.purchaseOrders, state.salesOrders, rate, lang]
  );

  const cashAndBankIdr = useMemo(
    () =>
      trialBalance.rows
        .filter((r) => isCashBankAccount(r.account))
        .reduce((s, r) => s + r.closingBalanceIdr, 0),
    [trialBalance.rows]
  );

  const totalStockValueIdr = useMemo(
    () => calculateTotalStockValueIdr(state.products, rate),
    [state.products, rate]
  );

  const totalApIdr = useMemo(
    () =>
      state.invoices
        .filter((i) => i.ledgerType === 'AP' && i.balanceDue > 0)
        .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0),
    [state.invoices, rate]
  );

  const totalArIdr = useMemo(
    () =>
      state.invoices
        .filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0)
        .reduce((s, i) => s + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0),
    [state.invoices, rate]
  );

  const netWorkingCapitalIdr = cashAndBankIdr + totalArIdr + totalStockValueIdr - totalApIdr;

  const grossMarginPct =
    incomeStatement.totalRevenueIdr > 0
      ? (incomeStatement.grossProfitIdr / incomeStatement.totalRevenueIdr) * 100
      : 0;
  const netMarginPct =
    incomeStatement.totalRevenueIdr > 0
      ? (incomeStatement.netIncomeIdr / incomeStatement.totalRevenueIdr) * 100
      : 0;

  const contributions = useMemo(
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

  const arAging = useMemo(
    () => summarizeAgingReport(state.invoices, 'AR', rate),
    [state.invoices, rate]
  );
  const apAging = useMemo(
    () => summarizeAgingReport(state.invoices, 'AP', rate),
    [state.invoices, rate]
  );

  const outstandingPos = useMemo(
    () =>
      state.purchaseOrders.filter(
        (p) => !['Closed', 'Cancelled', 'Fully Received'].includes(p.status)
      ),
    [state.purchaseOrders]
  );
  const outstandingPoValueIdr = useMemo(
    () =>
      outstandingPos.reduce(
        (sum, po) => sum + convertToIdr(po.totalAmount, po.currency, po.exchangeRate || rate),
        0
      ),
    [outstandingPos, rate]
  );

  const outstandingSos = useMemo(
    () => state.salesOrders.filter((s) => s.status !== 'Closed'),
    [state.salesOrders]
  );
  const outstandingSoValueIdr = useMemo(
    () =>
      outstandingSos.reduce(
        (sum, so) => sum + convertToIdr(so.totalAmount, so.currency, rate),
        0
      ),
    [outstandingSos, rate]
  );

  const lowStockProducts = useMemo(
    () => state.products.filter(isLowStockProduct),
    [state.products]
  );
  const outOfStockCount = useMemo(
    () => lowStockProducts.filter((p) => getTotalProductStock(p) <= 0).length,
    [lowStockProducts]
  );
  const overduePos = useMemo(
    () => state.purchaseOrders.filter((p) => isPoOverdue(p)),
    [state.purchaseOrders]
  );
  const overdueInvoices = useMemo(
    () => state.invoices.filter((i) => i.status === 'OVERDUE'),
    [state.invoices]
  );
  const overdueInvoicesTotalIdr = useMemo(
    () =>
      overdueInvoices.reduce(
        (sum, inv) => sum + convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || rate),
        0
      ),
    [overdueInvoices, rate]
  );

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

  const totalAlertCount = lowStockProducts.length + overduePos.length + overdueInvoices.length;
  const totalAttentionCount = totalAlertCount + pendingApprovalItems.totalCount;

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

  const chartMonths = useMemo(
    () =>
      monthlyPerf.months.slice(-6).map((m) => ({
        ...m,
        displayLabel: formatMonthKeyLabel(m.monthKey, lang),
      })),
    [monthlyPerf.months, lang]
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

  const activeRankingList =
    rankingTab === 'customers'
      ? contributions.topCustomers
      : rankingTab === 'suppliers'
      ? contributions.topSuppliers
      : contributions.stockByCategory;

  const recentOrders = useMemo(
    () =>
      buildRecentOrdersList({
        purchaseOrders: state.purchaseOrders,
        salesOrders: state.salesOrders,
        usdToIdrRate: rate,
        canAccessPurchasing: canOpenPurchasing,
        canAccessSales: canOpenSales,
        limit: 5,
      }),
    [state.purchaseOrders, state.salesOrders, rate, canOpenPurchasing, canOpenSales]
  );

  const activityFeed = useMemo(
    () =>
      buildDashboardActivityFeed({
        notifications: state.notifications,
        auditLogs: state.auditLogs,
        lowStockProducts,
        overduePos,
        canAccessModule: canOpenModule,
        lang,
        limit: 6,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.notifications, state.auditLogs, lowStockProducts, overduePos, currentUser?.role, lang]
  );

  const poPipelineStats = useMemo(
    () => [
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
    ],
    [state.purchaseOrders, tr]
  );

  const soPipelineStats = useMemo(
    () => [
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
    ],
    [state.salesOrders, tr]
  );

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
    <div className="space-y-5">
      {/* Compact Executive Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold text-[#0B1B3A] dark:text-white tracking-tight">
            {tr('Dashboard Eksekutif', 'Executive Dashboard')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
            <span className="truncate">{state.settings.companyName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              1 USD = {formatCurrency(rate)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Period Filter Segmented Control */}
          <div
            role="group"
            aria-label={tr('Filter periode laporan', 'Report period filter')}
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111827] p-0.5 overflow-x-auto max-w-full"
          >
            {(
              [
                { id: 'month', idLabel: 'Bulan Ini', enLabel: 'This Month' },
                { id: 'quarter', idLabel: '3 Bulan', enLabel: '3M' },
                { id: '6m', idLabel: '6 Bulan', enLabel: '6M' },
                { id: 'all', idLabel: 'Semua', enLabel: 'All' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPeriod(item.id)}
                className={cn(
                  'min-h-[32px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                  period === item.id
                    ? 'bg-[#0B1B3A] text-white dark:bg-blue-600 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white'
                )}
              >
                {lang === 'en' ? item.enLabel : item.idLabel}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant={meetingMode ? 'accent' : 'outline'}
              size="sm"
              onClick={() => setMeetingMode((prev) => !prev)}
            >
              <MonitorPlay className="h-4 w-4" />
              <span className="hidden sm:inline">
                {meetingMode
                  ? tr('Keluar Presentasi', 'Exit Meeting')
                  : tr('Mode Presentasi', 'Meeting Mode')}
              </span>
              <span className="sm:hidden">{tr('Presentasi', 'Present')}</span>
            </Button>

            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleOpenBriefingPreview}
            >
              <Printer className="h-4 w-4" />
              <span>{tr('Cetak', 'Print')}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Empty Supabase Seed Banner */}
      {erp.authMode === 'supabase' &&
        currentUser?.role === 'Direktur' &&
        state.chartOfAccounts.length === 0 &&
        state.warehouses.length === 0 &&
        state.products.length === 0 && (
          <Card className="border-sky-200 dark:border-blue-500/30 bg-sky-50/70 dark:bg-blue-500/10">
            <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#0B1B3A] dark:text-white flex items-center gap-2">
                  <Database className="h-4 w-4 text-[#1B5E99] dark:text-blue-400" />
                  {tr('Database Supabase Perusahaan Masih Kosong', 'Company Supabase Database Is Empty')}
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
                  : tr('Muat Data Awal ERP', 'Load Initial ERP Data')}
              </Button>
            </CardContent>
          </Card>
        )}

      {/* 2 Clean Executive Tabs: Ringkasan (Cockpit) & Perlu Perhatian */}
      <Tabs value={dashboardTab} onValueChange={setDashboardTab}>
        <ModuleTabBar
          lang={lang}
          activeValue={dashboardTab}
          onSelect={setDashboardTab}
          items={[
            {
              value: 'overview',
              label: tr('Ringkasan', 'Overview'),
              icon: LayoutDashboard,
            },
            {
              value: 'details',
              label: tr('Perlu Perhatian', 'Attention'),
              icon: AlertTriangle,
              badge:
                totalAttentionCount > 0
                  ? {
                      count: totalAttentionCount,
                      tone: 'warning',
                      tooltipId: `${totalAttentionCount} item memerlukan perhatian`,
                      tooltipEn: `${totalAttentionCount} items need attention`,
                    }
                  : null,
            },
          ]}
        />

        <TabsContent value="overview" className="space-y-4 sm:space-y-5 mt-4">
          {/* Row 1: 4 Sleek KPI Cards with Full-Width Sparklines */}
          <DashboardKpiRow
            revenueIdr={incomeStatement.totalRevenueIdr}
            grossProfitIdr={incomeStatement.grossProfitIdr}
            grossMarginPct={grossMarginPct}
            netIncomeIdr={incomeStatement.netIncomeIdr}
            netMarginPct={netMarginPct}
            cashAndBankIdr={cashAndBankIdr}
            netWorkingCapitalIdr={netWorkingCapitalIdr}
            trends={kpiTrends}
            sparkSeries={{
              revenue: chartMonths.map((m) => m.revenueIdr),
              grossProfit: chartMonths.map((m) => m.grossProfitIdr),
              netIncome: chartMonths.map((m) => m.netIncomeIdr),
              soTotal: chartMonths.map((m) => m.soTotalIdr),
            }}
            canOpenAccounting={canOpenAccounting}
            canOpenReports={canOpenReports}
            onNavigateModule={setActiveModule}
          />

          {/* Row 2: 60/40 Chart & Top 5 Ranking Split */}
          <section
            aria-label={tr('Grafik dan Peringkat Utama', 'Charts and Top Rankings')}
            data-testid="dashboard-charts-section"
            className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-stretch"
          >
            <div className="xl:col-span-7 min-w-0">
              <DashboardTrendChartCard
                chartMode={chartMode}
                onChartModeChange={setChartMode}
                pnlSeries={chartMonths}
                tradeSeries={sixMonthSeries}
              />
            </div>
            <div className="xl:col-span-5 min-w-0">
              <DashboardTopContributionsCard
                rankingTab={rankingTab}
                onRankingTabChange={setRankingTab}
                items={activeRankingList}
                onResetPeriod={() => setPeriod('all')}
              />
            </div>
          </section>

          {/* Row 3: 55/45 Recent Orders & Activity Feed Split */}
          <section
            aria-label={tr('Order Terbaru dan Aktivitas', 'Recent Orders and Activity')}
            className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-stretch"
          >
            <div className="xl:col-span-7 min-w-0">
              <DashboardRecentOrdersCard
                orders={recentOrders}
                canOpenSales={canOpenSales}
                canOpenPurchasing={canOpenPurchasing}
                onNavigateModule={setActiveModule}
              />
            </div>
            <div className="xl:col-span-5 min-w-0">
              <DashboardActivityFeedCard
                items={activityFeed}
                onNavigateModule={setActiveModule}
                onOpenAttentionTab={() => setDashboardTab('details')}
              />
            </div>
          </section>
        </TabsContent>

        <TabsContent value="details" className="mt-4">
          <DashboardFinanceDetailsTab
            periodLabel={periodLabel}
            rate={rate}
            meetingMode={meetingMode}
            isDashboardOnlyRole={isDashboardOnlyRole}
            revenueIdr={incomeStatement.totalRevenueIdr}
            grossMarginPct={grossMarginPct}
            netIncomeIdr={incomeStatement.netIncomeIdr}
            netMarginPct={netMarginPct}
            cashAndBankIdr={cashAndBankIdr}
            netWorkingCapitalIdr={netWorkingCapitalIdr}
            totalStockValueIdr={totalStockValueIdr}
            totalArIdr={totalArIdr}
            totalApIdr={totalApIdr}
            totalAssetsIdr={balanceSheet.totalAssetsIdr}
            totalLiabilitiesIdr={balanceSheet.totalLiabilitiesIdr}
            totalEquityIdr={balanceSheet.totalEquityIdr}
            isBalanced={balanceSheet.isBalanced}
            productCount={state.products.length}
            warehouseCount={state.warehouses.length}
            outstandingPoCount={outstandingPos.length}
            outstandingPoValueIdr={outstandingPoValueIdr}
            outstandingSoCount={outstandingSos.length}
            outstandingSoValueIdr={outstandingSoValueIdr}
            arAging={arAging}
            apAging={apAging}
            lowStockProducts={lowStockProducts}
            outOfStockCount={outOfStockCount}
            overduePos={overduePos}
            overdueInvoices={overdueInvoices}
            overdueInvoicesTotalIdr={overdueInvoicesTotalIdr}
            pendingApprovalItems={pendingApprovalItems}
            totalAlertCount={totalAlertCount}
            totalAttentionCount={totalAttentionCount}
            poPipelineStats={poPipelineStats}
            soPipelineStats={soPipelineStats}
            totalPoCount={state.purchaseOrders.length}
            totalSoCount={state.salesOrders.length}
            budgetRows={budgetRows}
            reminderDrafts={reminderDrafts}
            canOpenModule={canOpenModule}
            onNavigateModule={setActiveModule}
          />
        </TabsContent>
      </Tabs>

      {/* Full-Screen Investor & Shareholder Presentation Slide Deck */}
      {(() => {
        const crmSummary = computeCrmPipelineSummary(
          state.crmLeads || [],
          state.crmActivities || []
        );
        const dormantBuyerCount = buildCustomer360Summaries({
          customers: state.customers,
          salesOrders: state.salesOrders,
          salesQuotations: state.salesQuotations || [],
          invoices: state.invoices,
          leads: state.crmLeads || [],
          activities: state.crmActivities || [],
          exchangeRateUsdIdr: rate,
          dormantDays: DEFAULT_DORMANT_DAYS,
        }).filter((c) => c.isDormant).length;
        const arCurrentIdr = arAging['Belum Jatuh Tempo'] || 0;
        const arOverdueIdr = Object.entries(arAging)
          .filter(([k]) => k !== 'Belum Jatuh Tempo')
          .reduce((s, [, v]) => s + (Number(v) || 0), 0);
        const apCurrentIdr = apAging['Belum Jatuh Tempo'] || 0;
        const apOverdueIdr = Object.entries(apAging)
          .filter(([k]) => k !== 'Belum Jatuh Tempo')
          .reduce((s, [, v]) => s + (Number(v) || 0), 0);

        return (
          <ExecutivePresentationDeck
            open={meetingMode}
            onClose={() => setMeetingMode(false)}
            onPrintBriefing={handleOpenBriefingPreview}
            lang={lang}
            companyName={state.settings.companyName || 'PT Domestiq Hub Indonesia'}
            tagline={state.settings.tagline}
            presenterName={currentUser?.displayName}
            presenterRole={currentUser?.role}
            periodLabel={periodLabel}
            exchangeRate={rate}
            revenueIdr={incomeStatement.totalRevenueIdr}
            cogsIdr={incomeStatement.totalCogsIdr}
            grossProfitIdr={incomeStatement.grossProfitIdr}
            expensesIdr={incomeStatement.totalExpensesIdr}
            netIncomeIdr={incomeStatement.netIncomeIdr}
            cashAndBankIdr={cashAndBankIdr}
            totalArIdr={totalArIdr}
            totalApIdr={totalApIdr}
            totalStockValueIdr={totalStockValueIdr}
            totalAssetsIdr={balanceSheet.totalAssetsIdr}
            totalLiabilitiesIdr={balanceSheet.totalLiabilitiesIdr}
            totalEquityIdr={balanceSheet.totalEquityIdr}
            isBalanced={balanceSheet.isBalanced}
            pnlSeries={chartMonths.map((m) => ({
              displayLabel: m.displayLabel,
              revenueIdr: m.revenueIdr,
              grossProfitIdr: m.grossProfitIdr,
              netIncomeIdr: m.netIncomeIdr,
            }))}
            tradeSeries={sixMonthSeries.map((m) => ({
              label: m.monthLabel,
              poTotalIdr: m.pembelianIdr,
              soTotalIdr: m.penjualanIdr,
            }))}
            kpiTrends={{
              rev: kpiTrends.rev,
              gp: kpiTrends.gp,
              ni: kpiTrends.ni,
            }}
            topCustomers={contributions.topCustomers.map((c) => ({
              label: c.name,
              valueIdr: c.amountIdr,
              sharePercent: c.sharePercent,
            }))}
            topProducts={contributions.stockByCategory.map((p) => ({
              label: p.name,
              valueIdr: p.amountIdr,
              sharePercent: p.sharePercent,
            }))}
            topSuppliers={contributions.topSuppliers.map((s) => ({
              label: s.name,
              valueIdr: s.amountIdr,
              sharePercent: s.sharePercent,
            }))}
            productCount={state.products.length}
            warehouseCount={state.warehouses.length}
            customerCount={state.customers.length}
            outstandingSoCount={outstandingSos.length}
            outstandingSoValueIdr={outstandingSoValueIdr}
            outstandingPoCount={outstandingPos.length}
            outstandingPoValueIdr={outstandingPoValueIdr}
            arCurrentIdr={arCurrentIdr}
            arOverdueIdr={arOverdueIdr}
            apCurrentIdr={apCurrentIdr}
            apOverdueIdr={apOverdueIdr}
            overdueInvoicesCount={overdueInvoices.length}
            overdueInvoicesTotalIdr={overdueInvoicesTotalIdr}
            lowStockCount={lowStockProducts.length}
            outOfStockCount={outOfStockCount}
            pendingApprovalCount={pendingApprovalItems.totalCount}
            dormantBuyerCount={dormantBuyerCount}
            crmOpenPipelineIdr={crmSummary.openPipelineValueIdr}
            crmWeightedPipelineIdr={crmSummary.weightedPipelineValueIdr}
            crmActiveDealsCount={crmSummary.openCount}
            crmWinRatePct={crmSummary.winRatePercent}
          />
        );
      })()}
    </div>
  );
}
