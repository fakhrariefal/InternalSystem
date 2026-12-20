import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  Mail,
  MessageSquare,
  ShoppingCart,
  Target,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusLabel,
} from '../../../components/ui/primitives';
import { formatAgingBucketLabel, useI18n } from '../../../lib/i18n';
import { cn } from '../../../lib/utils';
import {
  convertToIdr,
  formatCompactIdr,
  formatCurrency,
  getTotalProductStock,
  type AgingBucket,
  type BudgetVsActualRow,
  type SmartReminderDraft,
} from '../../../models/erpLogic';
import type {
  AccountingInvoice,
  AppModule,
  ApprovalRequest,
  Product,
  PurchaseOrder,
} from '../../../models/types';

const AGING_BUCKETS: AgingBucket[] = [
  'Belum Jatuh Tempo',
  '1-30 Hari',
  '31-60 Hari',
  '61-90 Hari',
  '> 90 Hari',
];

interface PipelineStat {
  label: string;
  count: number;
  tone: 'neutral' | 'info' | 'warning' | 'success';
}

interface DashboardFinanceDetailsTabProps {
  periodLabel: string;
  rate: number;
  meetingMode: boolean;
  isDashboardOnlyRole: boolean;
  revenueIdr: number;
  grossMarginPct: number;
  netIncomeIdr: number;
  netMarginPct: number;
  cashAndBankIdr: number;
  netWorkingCapitalIdr: number;
  totalStockValueIdr: number;
  totalArIdr: number;
  totalApIdr: number;
  totalAssetsIdr: number;
  totalLiabilitiesIdr: number;
  totalEquityIdr: number;
  isBalanced: boolean;
  productCount: number;
  warehouseCount: number;
  outstandingPoCount: number;
  outstandingPoValueIdr: number;
  outstandingSoCount: number;
  outstandingSoValueIdr: number;
  arAging: Record<AgingBucket, number>;
  apAging: Record<AgingBucket, number>;
  lowStockProducts: Product[];
  outOfStockCount: number;
  overduePos: PurchaseOrder[];
  overdueInvoices: AccountingInvoice[];
  overdueInvoicesTotalIdr: number;
  pendingApprovalItems: {
    pendingReqs: ApprovalRequest[];
    unlinkedSubmittedPos: PurchaseOrder[];
    totalCount: number;
  };
  totalAlertCount: number;
  totalAttentionCount: number;
  poPipelineStats: PipelineStat[];
  soPipelineStats: PipelineStat[];
  totalPoCount: number;
  totalSoCount: number;
  budgetRows: BudgetVsActualRow[];
  reminderDrafts: SmartReminderDraft[];
  canOpenModule: (mod: AppModule) => boolean;
  onNavigateModule: (mod: AppModule) => void;
}

export function DashboardFinanceDetailsTab({
  periodLabel,
  rate,
  meetingMode,
  isDashboardOnlyRole,
  revenueIdr,
  grossMarginPct,
  netIncomeIdr,
  netMarginPct,
  cashAndBankIdr,
  netWorkingCapitalIdr,
  totalStockValueIdr,
  totalArIdr,
  totalApIdr,
  totalAssetsIdr,
  totalLiabilitiesIdr,
  totalEquityIdr,
  isBalanced,
  productCount,
  warehouseCount,
  outstandingPoCount,
  outstandingPoValueIdr,
  outstandingSoCount,
  outstandingSoValueIdr,
  arAging,
  apAging,
  lowStockProducts,
  outOfStockCount,
  overduePos,
  overdueInvoices,
  overdueInvoicesTotalIdr,
  pendingApprovalItems,
  totalAlertCount,
  totalAttentionCount,
  poPipelineStats,
  soPipelineStats,
  totalPoCount,
  totalSoCount,
  budgetRows,
  reminderDrafts,
  canOpenModule,
  onNavigateModule,
}: DashboardFinanceDetailsTabProps) {
  const { lang, tr } = useI18n();
  const [financeTab, setFinanceTab] = useState<'balance' | 'aging'>('balance');
  const [agingLedger, setAgingLedger] = useState<'AR' | 'AP'>('AR');
  const [opsTab, setOpsTab] = useState<'alerts' | 'pipeline'>('alerts');
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);

  const canOpenAccounting = canOpenModule('accounting');
  const canOpenInventory = canOpenModule('inventory');
  const canOpenPurchasing = canOpenModule('purchasing');
  const canOpenSales = canOpenModule('sales');

  const activeAgingSummary = agingLedger === 'AR' ? arAging : apAging;
  const activeAgingTotal = Object.values(activeAgingSummary).reduce((s, v) => s + v, 0);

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

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Executive Briefing Strip */}
      <Card
        className={cn(
          meetingMode
            ? 'bg-[#0B1B3A] text-white border-[#1B5E99] dark:bg-[#0D192E] dark:border-blue-500/40'
            : ''
        )}
      >
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className={meetingMode ? 'text-[#D9AA32]' : 'text-[#1B5E99] dark:text-blue-400'}>
                  {tr('Sorotan Pimpinan & Pemegang Saham', 'Board & Shareholder Highlights')}
                </span>
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
                <span className={meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}>
                  {isBalanced
                    ? tr('Neraca Seimbang', 'Balance Sheet Reconciled')
                    : tr('Perlu Review Selisih Neraca', 'Balance Sheet Review Needed')}
                </span>
              </div>
              <p
                className={cn(
                  'text-xs sm:text-sm leading-relaxed',
                  meetingMode ? 'text-slate-200' : 'text-slate-700 dark:text-slate-300'
                )}
              >
                {tr(
                  `Pada periode ${periodLabel.toLowerCase()}, pendapatan usaha tercatat ${formatCurrency(revenueIdr)} dengan margin kotor ${grossMarginPct.toFixed(1)}% dan laba bersih ${formatCurrency(netIncomeIdr)}. Posisi kas & bank sebesar ${formatCurrency(cashAndBankIdr)} serta modal kerja bersih ${formatCurrency(netWorkingCapitalIdr)}.`,
                  `For ${periodLabel.toLowerCase()}, operating revenue reached ${formatCurrency(revenueIdr)} at a ${grossMarginPct.toFixed(1)}% gross margin and ${formatCurrency(netIncomeIdr)} net income. Cash & bank reserves stand at ${formatCurrency(cashAndBankIdr)} with ${formatCurrency(netWorkingCapitalIdr)} in net working capital.`
                )}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-4 shrink-0 border-t lg:border-t-0 lg:border-l pt-3 lg:pt-0 lg:pl-5 border-slate-200/50 dark:border-slate-700/70">
              <div>
                <div className={cn('text-xs', meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400')}>
                  {tr('Margin Kotor', 'Gross Margin')}
                </div>
                <div className={cn('text-base sm:text-lg font-bold tabular-nums', meetingMode ? 'text-[#D9AA32]' : 'text-[#0B1B3A] dark:text-white')}>
                  {grossMarginPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className={cn('text-xs', meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400')}>
                  {tr('Margin Bersih', 'Net Margin')}
                </div>
                <div className={cn('text-base sm:text-lg font-bold tabular-nums', meetingMode ? 'text-white' : 'text-[#0B1B3A] dark:text-white')}>
                  {netMarginPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className={cn('text-xs', meetingMode ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400')}>
                  {tr('Rasio AR / AP', 'AR / AP Ratio')}
                </div>
                <div className={cn('text-base sm:text-lg font-bold tabular-nums', meetingMode ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-400')}>
                  {totalApIdr > 0 ? `${(totalArIdr / totalApIdr).toFixed(2)}x` : tr('Aman', 'Clear')}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4 Operational Pulse Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          {
            label: tr('Nilai Persediaan', 'Inventory Value'),
            value: formatCompactIdr(totalStockValueIdr, lang),
            sub: `${productCount} SKU · ${warehouseCount} ${tr('gudang', 'warehouses')}`,
            Icon: Boxes,
            iconClass: 'text-[#1B5E99] dark:text-blue-400',
            onClick: canOpenInventory ? () => onNavigateModule('inventory') : undefined,
          },
          {
            label: tr('PO Aktif', 'Open POs'),
            value: `${outstandingPoCount} ${tr('Dok', 'Docs')}`,
            sub: formatCompactIdr(outstandingPoValueIdr, lang),
            Icon: ShoppingCart,
            iconClass: 'text-[#0B1B3A] dark:text-slate-300',
            onClick: canOpenPurchasing ? () => onNavigateModule('purchasing') : undefined,
          },
          {
            label: tr('SO Aktif', 'Open SOs'),
            value: `${outstandingSoCount} ${tr('Order', 'Orders')}`,
            sub: formatCompactIdr(outstandingSoValueIdr, lang),
            Icon: ClipboardList,
            iconClass: 'text-[#B88918] dark:text-[#D9AA32]',
            onClick: canOpenSales ? () => onNavigateModule('sales') : undefined,
          },
          {
            label: tr('Piutang vs Hutang', 'AR vs AP'),
            value: formatCompactIdr(totalArIdr, lang),
            sub: `${tr('Hutang AP', 'AP Due')}: ${formatCompactIdr(totalApIdr, lang)}`,
            Icon: CreditCard,
            iconClass: 'text-[#1B5E99] dark:text-blue-400',
            onClick: canOpenAccounting ? () => onNavigateModule('accounting') : undefined,
          },
        ].map((item) => (
          <div
            key={item.label}
            role={item.onClick ? 'button' : undefined}
            tabIndex={item.onClick ? 0 : undefined}
            onClick={item.onClick}
            onKeyDown={
              item.onClick
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      item.onClick?.();
                    }
                  }
                : undefined
            }
            className={cn(
              'rounded-xl border border-slate-200/85 dark:border-[#1F293B] bg-white dark:bg-[#111827] p-4 transition-colors',
              item.onClick && 'hover:border-[#1B5E99]/40 dark:hover:border-blue-500/40 cursor-pointer'
            )}
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="truncate">{item.label}</span>
              <item.Icon className={cn('h-4 w-4 shrink-0', item.iconClass)} />
            </div>
            <div className="mt-1.5 text-lg font-bold text-[#0B1B3A] dark:text-white tabular-nums truncate">
              {item.value}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {item.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Balance Sheet / Aging + Priority Watchlist */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Balance Sheet & AR/AP Aging */}
        <Card className="xl:col-span-6 flex flex-col">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>
                {financeTab === 'balance'
                  ? tr('Posisi Neraca', 'Balance Sheet Snapshot')
                  : tr('Analisis Umur AR & AP', 'AR & AP Aging Breakdown')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {financeTab === 'balance'
                  ? tr('Aset, Kewajiban & Ekuitas Pemegang Saham', 'Assets, Liabilities & Shareholder Equity')
                  : tr('Sebaran jatuh tempo tagihan aktif', 'Maturity distribution of open invoices')}
              </p>
            </div>
            <div
              role="group"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0D1422] p-0.5 self-start shrink-0"
            >
              <button
                type="button"
                onClick={() => setFinanceTab('balance')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  financeTab === 'balance'
                    ? 'bg-[#0B1B3A] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-400'
                )}
              >
                {tr('Neraca', 'Balance Sheet')}
              </button>
              <button
                type="button"
                onClick={() => setFinanceTab('aging')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  financeTab === 'aging'
                    ? 'bg-[#0B1B3A] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-400'
                )}
              >
                {tr('Umur AR/AP', 'AR/AP Aging')}
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between gap-4 pt-4">
            {financeTab === 'balance' ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {tr('Total Aset', 'Total Assets')}
                    </span>
                    <span className="font-bold tabular-nums text-[#0B1B3A] dark:text-white">
                      {formatCurrency(totalAssetsIdr)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                    {totalAssetsIdr > 0 && (
                      <>
                        <div
                          className="h-full bg-[#1B5E99] dark:bg-blue-500"
                          style={{
                            width: `${Math.min(100, Math.round((totalLiabilitiesIdr / totalAssetsIdr) * 100))}%`,
                          }}
                        />
                        <div
                          className="h-full bg-[#D9AA32]"
                          style={{
                            width: `${Math.max(0, 100 - Math.min(100, Math.round((totalLiabilitiesIdr / totalAssetsIdr) * 100)))}%`,
                          }}
                        />
                      </>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#1B5E99] dark:bg-blue-500" />
                      {tr('Kewajiban', 'Liabilities')}:{' '}
                      <strong className="tabular-nums text-[#0B1B3A] dark:text-slate-100">
                        {formatCompactIdr(totalLiabilitiesIdr, lang)}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#D9AA32]" />
                      {tr('Ekuitas', 'Equity')}:{' '}
                      <strong className="tabular-nums text-[#0B1B3A] dark:text-slate-100">
                        {formatCompactIdr(totalEquityIdr, lang)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-[#1F293B] border-t border-slate-200 dark:border-[#1F293B] text-xs">
                  <div className="py-2.5 flex justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400">{tr('Kas & Rekening Bank', 'Cash & Bank')}</span>
                    <span className="font-semibold tabular-nums text-[#0B1B3A] dark:text-slate-100">{formatCurrency(cashAndBankIdr)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400">{tr('Piutang Usaha (AR)', 'Open Receivables (AR)')}</span>
                    <span className="font-semibold tabular-nums text-[#1B5E99] dark:text-blue-400">{formatCurrency(totalArIdr)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400">{tr('Valuasi Stok Gudang', 'Warehouse Stock Valuation')}</span>
                    <span className="font-semibold tabular-nums text-[#0B1B3A] dark:text-slate-100">{formatCurrency(totalStockValueIdr)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400">{tr('Hutang Supplier (AP)', 'Open Payables (AP)')}</span>
                    <span className="font-semibold tabular-nums text-[#B88918] dark:text-[#D9AA32]">{formatCurrency(totalApIdr)}</span>
                  </div>
                  <div className="py-2.5 flex justify-between gap-2">
                    <span className="font-semibold text-[#0B1B3A] dark:text-white">{tr('Modal Kerja Bersih', 'Net Working Capital')}</span>
                    <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatCurrency(netWorkingCapitalIdr)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <StatusLabel
                    status={isBalanced ? tr('Neraca Seimbang', 'Balanced') : tr('Selisih Neraca', 'Discrepancy')}
                    tone={isBalanced ? 'success' : 'warning'}
                  />
                  {canOpenAccounting && (
                    <button
                      type="button"
                      onClick={() => onNavigateModule('accounting')}
                      className="font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {tr('Detail Laporan', 'Full Statements')} <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0D1422] p-0.5">
                    {(['AR', 'AP'] as const).map((ledger) => (
                      <button
                        key={ledger}
                        type="button"
                        onClick={() => setAgingLedger(ledger)}
                        className={cn(
                          'px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors',
                          agingLedger === ledger
                            ? 'bg-[#1B5E99] dark:bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        )}
                      >
                        {ledger === 'AR' ? tr('Piutang (AR)', 'Receivables (AR)') : tr('Hutang (AP)', 'Payables (AP)')}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs font-bold tabular-nums text-[#0B1B3A] dark:text-white">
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
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {formatAgingBucketLabel(bucket, lang)}
                          </span>
                          <span className="tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(val)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={cn(
                              'h-full rounded-full',
                              !isOverdueBucket
                                ? 'bg-[#1B5E99] dark:bg-blue-500'
                                : bucket === '> 90 Hari'
                                ? 'bg-red-600 dark:bg-red-500'
                                : 'bg-[#D9AA32]'
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Watchlist & Order Pipeline */}
        <Card className="xl:col-span-6 flex flex-col">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>
                {opsTab === 'alerts'
                  ? tr(`Peringatan Prioritas (${totalAlertCount})`, `Priority Watchlist (${totalAlertCount})`)
                  : tr('Pipeline PO & SO', 'PO & SO Pipeline')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {opsTab === 'alerts'
                  ? tr('Item operasional yang memerlukan tindak lanjut', 'Operational items requiring follow-up')
                  : tr('Distribusi status pengadaan dan penjualan', 'Procurement and sales status distribution')}
              </p>
            </div>
            <div
              role="group"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0D1422] p-0.5 self-start shrink-0"
            >
              <button
                type="button"
                onClick={() => setOpsTab('alerts')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  opsTab === 'alerts'
                    ? 'bg-[#0B1B3A] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-400'
                )}
              >
                {tr('Peringatan', 'Alerts')} ({totalAlertCount})
              </button>
              <button
                type="button"
                onClick={() => setOpsTab('pipeline')}
                className={cn(
                  'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
                  opsTab === 'pipeline'
                    ? 'bg-[#0B1B3A] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-400'
                )}
              >
                {tr('Pipeline', 'Pipeline')}
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 space-y-4 pt-4">
            {opsTab === 'alerts' ? (
              totalAlertCount === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                  <p className="text-xs font-semibold text-[#0B1B3A] dark:text-white">
                    {tr('Operasional Terkendali', 'Operations Running Smoothly')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr('Tidak ada stok kritis, PO terlambat, atau invoice jatuh tempo.', 'No low stock, overdue POs, or overdue invoices.')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {lowStockProducts.slice(0, 2).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => canOpenInventory && onNavigateModule('inventory')}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-[#1F293B] hover:bg-[#F4F7FB] dark:hover:bg-[#172033] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">{p.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">{p.sku}</div>
                      </div>
                      <StatusLabel status={`${getTotalProductStock(p)} / min ${p.minStock}`} tone="danger" />
                    </button>
                  ))}
                  {overduePos.slice(0, 2).map((po) => (
                    <button
                      key={po.id}
                      type="button"
                      onClick={() => canOpenPurchasing && onNavigateModule('purchasing')}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-[#1F293B] hover:bg-[#F4F7FB] dark:hover:bg-[#172033] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                          {po.poNumber} · {po.supplierName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {tr('Target', 'ETA')}: {po.expectedDate}
                        </div>
                      </div>
                      <StatusLabel status={po.status} tone="warning" />
                    </button>
                  ))}
                  {overdueInvoices.slice(0, 2).map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => canOpenAccounting && onNavigateModule('accounting')}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-[#1F293B] hover:bg-[#F4F7FB] dark:hover:bg-[#172033] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                          {inv.invoiceNumber} ({inv.ledgerType})
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{inv.counterpartyName}</div>
                      </div>
                      <span className="text-xs font-semibold tabular-nums text-red-700 dark:text-red-400 shrink-0">
                        {formatCompactIdr(convertToIdr(inv.balanceDue, inv.currency, inv.exchangeRate || rate), lang)}
                      </span>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    <span>{tr('Purchase Order', 'Purchase Orders')}</span>
                    <span className="tabular-nums text-slate-500">{totalPoCount} PO</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-[#1F293B] border border-slate-200 dark:border-[#1F293B] rounded-lg">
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
                    <span>{tr('Sales Order', 'Sales Orders')}</span>
                    <span className="tabular-nums text-slate-500">{totalSoCount} SO</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-[#1F293B] border border-slate-200 dark:border-[#1F293B] rounded-lg">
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
              <div className="flex items-center justify-between rounded-lg border border-amber-200 dark:border-amber-500/30 bg-[#FDF7E3] dark:bg-amber-500/10 px-3 py-2 text-xs">
                <span className="flex items-center gap-2 font-medium text-[#8F670D] dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {tr(`${totalAlertCount} item prioritas perlu perhatian.`, `${totalAlertCount} priority items need attention.`)}
                </span>
                <button
                  type="button"
                  onClick={() => setOpsTab('alerts')}
                  className="font-semibold text-[#0B1B3A] dark:text-white hover:underline cursor-pointer"
                >
                  {tr('Tinjau', 'Review')}
                </button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Attention Needed 4-Card Summary */}
      <section
        aria-label={tr('Perlu Perhatian', 'Attention Needed')}
        data-testid="dashboard-attention-section"
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100">
              {tr('Perlu Perhatian', 'Attention Needed')}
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
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {[
            {
              title: tr('Stok Menipis / Habis', 'Low / Out of Stock'),
              count: lowStockProducts.length,
              unit: 'SKU',
              tone: (lowStockProducts.length === 0 ? 'success' : outOfStockCount > 0 ? 'danger' : 'warning') as 'success' | 'danger' | 'warning',
              badge:
                lowStockProducts.length === 0
                  ? tr('Aman', 'Optimal')
                  : outOfStockCount > 0
                  ? tr(`${outOfStockCount} Habis`, `${outOfStockCount} Out`)
                  : tr('Menipis', 'Low Stock'),
              desc: tr('Produk di bawah batas minimum', 'SKUs below minimum stock threshold'),
              actionLabel: canOpenInventory ? tr('Buka Inventory', 'Open Inventory') : undefined,
              onAction: () => onNavigateModule('inventory'),
            },
            {
              title: tr('PO Terlambat', 'Overdue POs'),
              count: overduePos.length,
              unit: 'PO',
              tone: (overduePos.length > 0 ? 'warning' : 'success') as 'warning' | 'success',
              badge: overduePos.length > 0 ? tr('Terlambat', 'Overdue') : tr('Tepat Waktu', 'On Time'),
              desc: tr('Melewati estimasi kirim supplier', 'Past expected supplier delivery date'),
              actionLabel: canOpenPurchasing ? tr('Tindak Lanjut PO', 'Follow Up PO') : undefined,
              onAction: () => onNavigateModule('purchasing'),
            },
            {
              title: tr('Invoice Jatuh Tempo', 'Overdue Invoices'),
              count: overdueInvoices.length,
              unit: overdueInvoices.length > 0 ? formatCompactIdr(overdueInvoicesTotalIdr, lang) : 'Invoice',
              tone: (overdueInvoices.length > 0 ? 'danger' : 'success') as 'danger' | 'success',
              badge: overdueInvoices.length > 0 ? tr('Jatuh Tempo', 'Overdue') : tr('Lancar', 'Current'),
              desc: tr('Tagihan AR/AP melewati jatuh tempo', 'AR/AP invoices past due date'),
              actionLabel: canOpenAccounting ? tr('Ke Akunting', 'Open AR/AP') : undefined,
              onAction: () => onNavigateModule('accounting'),
            },
            {
              title: tr('Menunggu Approval', 'Pending Approval'),
              count: pendingApprovalItems.totalCount,
              unit: tr('Dokumen', 'Docs'),
              tone: (pendingApprovalItems.totalCount > 0 ? 'warning' : 'success') as 'warning' | 'success',
              badge: pendingApprovalItems.totalCount > 0 ? tr('Pending', 'Pending') : tr('Selesai', 'Clear'),
              desc: tr('Pengajuan PO/SO menunggu persetujuan', 'PO/SO awaiting manager sign-off'),
              actionLabel: canOpenModule('system')
                ? tr('Buka Approval', 'Open Approval')
                : canOpenPurchasing
                ? tr('Lihat PO', 'View PO')
                : undefined,
              onAction: () => onNavigateModule(canOpenModule('system') ? 'system' : 'purchasing'),
            },
          ].map((card) => (
            <Card key={card.title} className="p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                    {card.title}
                  </span>
                  <StatusLabel status={card.badge} tone={card.tone} />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold tabular-nums text-[#0B1B3A] dark:text-white">
                    {card.count}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {card.unit}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{card.desc}</p>
              </div>
              {card.actionLabel && (
                <div className="pt-2 border-t border-slate-100 dark:border-[#1F293B] flex justify-end">
                  <button
                    type="button"
                    onClick={card.onAction}
                    className="text-xs font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    {card.actionLabel} <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </Card>
          ))}
        </div>
      </section>

      {/* Budget vs Actual */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[#D9AA32] shrink-0" />
            <div>
              <CardTitle>
                {tr('Target & Realisasi Budget Bulanan', 'Monthly Budget vs Actual')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr('Pencapaian omzet, pagu HPP/OpEx, dan laba bersih.', 'Revenue target attainment, COGS/OpEx caps, and net income.')}
              </p>
            </div>
          </div>
          {canOpenAccounting && !meetingMode && (
            <button
              type="button"
              onClick={() => onNavigateModule('accounting')}
              className="text-xs font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto"
            >
              {tr('Kelola Budget', 'Manage Budget')} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </CardHeader>
        <CardContent>
          {budgetRows.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {tr('Belum ada target budget bulanan.', 'No monthly budget targets configured yet.')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {budgetRows.slice(-3).reverse().map((b) => {
                const pct = Math.min(100, Math.max(0, Math.round(b.revenueAttainmentPercent)));
                const onTrack = b.revenueAttainmentPercent >= 85;
                return (
                  <div
                    key={b.periodKey}
                    className="rounded-xl border border-slate-200 dark:border-[#1F293B] bg-[#F4F7FB]/60 dark:bg-[#0D1422] p-3.5 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0B1B3A] dark:text-white text-sm">{b.monthLabel}</span>
                      <StatusLabel
                        status={`${b.revenueAttainmentPercent.toFixed(1)}%`}
                        tone={onTrack ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span>{tr('Omzet Aktual / Target', 'Actual / Target')}</span>
                        <span className="tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(b.actualRevenueIdr, lang)} / {formatCompactIdr(b.targetRevenueIdr, lang)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            onTrack ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-[#D9AA32]'
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 dark:border-[#1F293B] text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">HPP</span>
                        <span className="tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(b.actualCogsIdr, lang)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">OpEx</span>
                        <span className="tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCompactIdr(b.actualOpexIdr, lang)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 dark:text-slate-400 block">{tr('Laba Bersih', 'Net Inc')}</span>
                        <span
                          className={cn(
                            'tabular-nums font-bold',
                            b.actualNetIncomeIdr >= b.targetNetIncomeIdr
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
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

      {/* Smart Follow-Up Drafts */}
      {!isDashboardOnlyRole && !meetingMode && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <div>
              <CardTitle>
                {tr(`Draft Pengingat Operasional (${reminderDrafts.length})`, `Smart Follow-Up Drafts (${reminderDrafts.length})`)}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr('Tindakan cepat WhatsApp / Email untuk penagihan AR, approval PO, dan restock.', 'Quick WhatsApp / Email drafts for overdue AR, PO approvals, and restocks.')}
              </p>
            </div>
            {canOpenModule('system') && (
              <button
                type="button"
                onClick={() => onNavigateModule('system')}
                className="text-xs font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto"
              >
                {tr('Semua Draft', 'All Drafts')} <ArrowRight className="h-3.5 w-3.5" />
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
                    className="rounded-xl border border-slate-200 dark:border-[#1F293B] bg-white dark:bg-[#0D1422] p-3.5 space-y-2 text-xs flex flex-col justify-between"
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
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {d.recipientName}
                        </span>
                      </div>
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{d.subject}</div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{d.message}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-[#1F293B]">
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
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 min-h-[34px] text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 transition-colors"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          WhatsApp
                        </a>
                      )}
                      {d.mailtoUrl && (
                        <a
                          href={d.mailtoUrl}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#BFD9EF] dark:border-blue-500/30 bg-[#EBF3FA] dark:bg-blue-500/15 px-2.5 min-h-[34px] text-xs font-semibold text-[#154C7E] dark:text-blue-300 hover:bg-[#dcebf7] dark:hover:bg-blue-500/25 transition-colors"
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
                          onClick={() => onNavigateModule(d.targetModule)}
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
    </div>
  );
}
