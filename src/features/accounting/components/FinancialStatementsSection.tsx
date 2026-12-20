import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusLabel,
  TabsContent,
} from '../../../components/ui/primitives';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeTrialBalance,
  formatCompactIdr,
  formatCurrency,
  type AgingBucket,
  type MonthlyPerformanceSummary,
} from '../../../models/erpLogic';
import {
  buildBalanceSheetPrintDoc,
  buildIncomeStatementPrintDoc,
  buildMonthlyPerformancePrintDoc,
  buildTableReportPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import { exportBalanceSheetPdf } from '../../../services/exportService';
import type { CompanySettings } from '../../../models/types';
import { getCategoryTone } from './accountingShared';

export interface FinancialStatementsSectionProps {
  trialBalance: ReturnType<typeof computeTrialBalance>;
  incomeStatement: ReturnType<typeof computeIncomeStatement>;
  balanceSheet: ReturnType<typeof computeBalanceSheet>;
  monthlyPerformance: MonthlyPerformanceSummary;
  companySettings: CompanySettings;
  ledgerStartDate: string;
  ledgerEndDate: string;
  incomePeriodLabel: string;
  onSelectAccountForLedger: (accountId: string) => void;
  onExportTrialBalanceCsv: () => void;
  onExportTrialBalanceExcel: () => void;
  onExportTrialBalancePdf: () => void;
  onExportIncomeStatementCsv: () => void;
  onExportIncomeStatementExcel: () => void;
  onExportIncomeStatementPdf: () => void;
  onExportMonthlyCsv: () => void;
  onExportMonthlyExcel: () => void;
  onExportMonthlyPdf: () => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
}

export function FinancialStatementsSection({
  trialBalance,
  incomeStatement,
  balanceSheet,
  monthlyPerformance,
  companySettings,
  ledgerStartDate,
  ledgerEndDate,
  incomePeriodLabel,
  onSelectAccountForLedger,
  onExportTrialBalanceCsv,
  onExportTrialBalanceExcel,
  onExportTrialBalancePdf,
  onExportIncomeStatementCsv,
  onExportIncomeStatementExcel,
  onExportIncomeStatementPdf,
  onExportMonthlyCsv,
  onExportMonthlyExcel,
  onExportMonthlyPdf,
  onOpenPrintPreview,
}: FinancialStatementsSectionProps) {
  return (
    <TabsContent value="statements" className="space-y-5">
      {/* Trial Balance Card */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle>Neraca Saldo (Trial Balance)</CardTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Verifikasi keseimbangan total saldo akhir Debit dan Kredit seluruh akun aktif.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {trialBalance.isBalanced ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/25 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Seimbang (Balanced)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-red-50 dark:bg-rose-500/12 border border-red-200 dark:border-rose-500/25 px-2.5 py-1 text-xs font-semibold text-red-800 dark:text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                Selisih Terdeteksi
              </span>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onExportTrialBalanceCsv}>
              <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
              CSV
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onExportTrialBalanceExcel}>
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onOpenPrintPreview(
                  buildTableReportPrintDoc({
                    documentTitle: 'NERACA SALDO (TRIAL BALANCE)',
                    documentNumber: `TB-${new Date().toISOString().slice(0, 7).replace('-', '')}`,
                    filenameBase: 'DomestiqHub_Neraca_Saldo',
                    subtitle: `Periode: ${ledgerStartDate || 'Awal'} s/d ${ledgerEndDate || 'Sekarang'} | Status: ${
                      trialBalance.isBalanced ? 'Seimbang (Balanced)' : 'Selisih Terdeteksi'
                    }`,
                    company: companySettings,
                    orientation: 'landscape',
                    columns: [
                      { header: 'Kode', align: 'left', mono: true },
                      { header: 'Nama Akun', align: 'left' },
                      { header: 'Kategori', align: 'left' },
                      { header: 'Saldo Awal', align: 'right', mono: true },
                      { header: 'Mutasi Debit', align: 'right', mono: true },
                      { header: 'Mutasi Kredit', align: 'right', mono: true },
                      { header: 'Akhir Debit', align: 'right', mono: true, bold: true },
                      { header: 'Akhir Kredit', align: 'right', mono: true, bold: true },
                    ],
                    rows: trialBalance.rows.map((r) => [
                      r.account.code,
                      r.account.name,
                      r.account.category,
                      formatCurrency(r.openingBalanceIdr),
                      formatCurrency(r.periodDebitIdr),
                      formatCurrency(r.periodCreditIdr),
                      r.endingDebitIdr > 0 ? formatCurrency(r.endingDebitIdr) : '-',
                      r.endingCreditIdr > 0 ? formatCurrency(r.endingCreditIdr) : '-',
                    ]),
                    totals: [
                      { label: 'Total Mutasi Debit', value: formatCurrency(trialBalance.totalPeriodDebitIdr) },
                      { label: 'Total Mutasi Kredit', value: formatCurrency(trialBalance.totalPeriodCreditIdr) },
                      {
                        label: 'Saldo Akhir (Debit / Kredit)',
                        value: `${formatCurrency(trialBalance.totalEndingDebitIdr)} / ${formatCurrency(trialBalance.totalEndingCreditIdr)}`,
                        isGrandTotal: true,
                      },
                    ],
                  }),
                  onExportTrialBalancePdf
                )
              }
            >
              <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
              Cetak Preview
            </Button>
          </div>
        </CardHeader>

        {/* Mobile Trial Balance Cards */}
        <div className="divide-y divide-slate-100 dark:divide-white/[0.06] md:hidden max-h-[480px] overflow-y-auto">
          {trialBalance.rows.map((r) => (
            <div key={`m_tb_${r.account.id}`} className="p-3.5 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectAccountForLedger(r.account.id)}
                  className="text-left font-semibold text-[#0B1B3A] dark:text-slate-100 cursor-pointer"
                >
                  <span className="font-mono text-[#1B5E99] dark:text-sky-400 mr-1.5">{r.account.code}</span>
                  {r.account.name}
                </button>
                <StatusLabel
                  status={r.account.category}
                  tone={getCategoryTone(r.account.category)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Saldo Akhir Debit</span>
                  <span className="font-mono tabular-nums font-semibold text-[#154C7E] dark:text-sky-300">
                    {r.endingDebitIdr > 0 ? formatCurrency(r.endingDebitIdr) : '-'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Saldo Akhir Kredit</span>
                  <span className="font-mono tabular-nums font-semibold text-[#8F670D] dark:text-amber-300">
                    {r.endingCreditIdr > 0 ? formatCurrency(r.endingCreditIdr) : '-'}
                  </span>
                </div>
              </div>
            </div>
          ))}
          <div className="sticky bottom-0 p-3.5 bg-[#0B1B3A] dark:bg-[#1E293B] dark:border-t dark:border-white/[0.12] text-white grid grid-cols-2 gap-2 text-xs font-semibold">
            <div>
              <span className="text-[10px] text-slate-300 block">Total Akhir Debit</span>
              <span className="font-mono tabular-nums text-[#D9AA32]">
                {formatCurrency(trialBalance.totalEndingDebitIdr)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-300 block">Total Akhir Kredit</span>
              <span className="font-mono tabular-nums text-[#D9AA32]">
                {formatCurrency(trialBalance.totalEndingCreditIdr)}
              </span>
            </div>
          </div>
        </div>

        {/* Desktop Trial Balance Table */}
        <div className="max-h-[480px] overflow-auto hidden md:block">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="py-3 px-4 font-semibold">Kode</th>
                <th className="py-3 px-3 font-semibold">Nama Akun</th>
                <th className="py-3 px-3 font-semibold">Kategori</th>
                <th className="py-3 px-3 font-semibold text-right">Saldo Awal</th>
                <th className="py-3 px-3 font-semibold text-right">Mutasi Debit</th>
                <th className="py-3 px-3 font-semibold text-right">Mutasi Kredit</th>
                <th className="py-3 px-3 font-semibold text-right">Saldo Akhir Debit</th>
                <th className="py-3 px-4 font-semibold text-right">Saldo Akhir Kredit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {trialBalance.rows.map((r) => (
                <tr key={r.account.id} className="hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                    <button
                      type="button"
                      onClick={() => onSelectAccountForLedger(r.account.id)}
                      className="text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                      title="Buka Buku Besar akun ini"
                    >
                      {r.account.code}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 font-medium text-[#0B1B3A] dark:text-slate-100">{r.account.name}</td>
                  <td className="py-2.5 px-3">
                    <StatusLabel
                      status={r.account.category}
                      tone={getCategoryTone(r.account.category)}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {formatCurrency(r.openingBalanceIdr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                    {formatCurrency(r.periodDebitIdr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#8F670D] dark:text-amber-300">
                    {formatCurrency(r.periodCreditIdr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {r.endingDebitIdr > 0 ? formatCurrency(r.endingDebitIdr) : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {r.endingCreditIdr > 0 ? formatCurrency(r.endingCreditIdr) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-[#0B1B3A] dark:bg-[#1E293B] dark:border-t dark:border-white/[0.12] text-white font-semibold">
              <tr>
                <td colSpan={4} className="py-3 px-4 text-right">
                  TOTAL NERACA SALDO
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(trialBalance.totalPeriodDebitIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(trialBalance.totalPeriodCreditIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-[#D9AA32]">
                  {formatCurrency(trialBalance.totalEndingDebitIdr)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-[#D9AA32]">
                  {formatCurrency(trialBalance.totalEndingCreditIdr)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      {/* Income Statement & Balance Sheet Side-by-Side */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Laba Rugi (Income Statement) */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <CardTitle>Laporan Laba Rugi (Income Statement)</CardTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onExportIncomeStatementCsv}
                aria-label="Export Laba Rugi CSV"
              >
                <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onExportIncomeStatementExcel}
                aria-label="Export Laba Rugi Excel"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                Excel
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  onOpenPrintPreview(
                    buildIncomeStatementPrintDoc(incomeStatement, companySettings, incomePeriodLabel),
                    onExportIncomeStatementPdf
                  )
                }
                aria-label="Cetak Preview Laba Rugi"
              >
                <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                Cetak Preview
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div>
              <div className="font-semibold text-[#154C7E] dark:text-sky-300 mb-1.5">
                Pendapatan Usaha
              </div>
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-52 overflow-y-auto">
                {incomeStatement.revenues.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-white/[0.03] font-semibold sticky bottom-0">
                  <span>Total Pendapatan</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(incomeStatement.totalRevenueIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-[#8F670D] dark:text-amber-300 mb-1.5">
                Harga Pokok Penjualan (HPP)
              </div>
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-52 overflow-y-auto">
                {incomeStatement.cogs.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-[#EBF3FA]/60 dark:bg-sky-500/12 font-bold text-[#0B1B3A] dark:text-slate-100 sticky bottom-0">
                  <span>Laba Kotor (Gross Profit)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(incomeStatement.grossProfitIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-red-700 dark:text-rose-400 mb-1.5">
                Beban Operasional
              </div>
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-52 overflow-y-auto">
                {incomeStatement.expenses.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-white/[0.03] font-semibold sticky bottom-0">
                  <span>Total Beban Operasional</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(incomeStatement.totalExpensesIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0B1B3A] dark:bg-[#1E293B] dark:border dark:border-white/[0.12] px-4 py-3 text-white">
              <span className="text-xs sm:text-sm font-semibold">Laba Bersih Periode Berjalan</span>
              <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#D9AA32] shrink-0">
                {formatCurrency(incomeStatement.netIncomeIdr)}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Neraca (Balance Sheet) */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 space-y-0">
            <CardTitle>Neraca / Posisi Keuangan (Balance Sheet)</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <StatusLabel
                status={balanceSheet.isBalanced ? 'Aset = Kewajiban + Ekuitas' : 'Tidak Seimbang'}
                tone={balanceSheet.isBalanced ? 'success' : 'danger'}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const bsPeriod = ledgerEndDate || new Date().toISOString().slice(0, 10);
                  onOpenPrintPreview(
                    buildBalanceSheetPrintDoc(balanceSheet, companySettings, bsPeriod),
                    () => exportBalanceSheetPdf(balanceSheet, companySettings, bsPeriod)
                  );
                }}
                aria-label="Cetak Preview Neraca"
              >
                <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                Cetak Preview
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div>
              <div className="font-semibold text-[#154C7E] dark:text-sky-300 mb-1.5">
                Aset (Assets)
              </div>
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-60 overflow-y-auto">
                {balanceSheet.assets.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-[#EBF3FA]/60 dark:bg-sky-500/12 font-bold text-[#0B1B3A] dark:text-slate-100 sticky bottom-0">
                  <span>Total Aset</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(balanceSheet.totalAssetsIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-[#8F670D] dark:text-amber-300 mb-1.5">
                Kewajiban &amp; Ekuitas (Liabilities &amp; Equity)
              </div>
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-60 overflow-y-auto">
                {balanceSheet.liabilities.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                {balanceSheet.equities.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-[#FDF7E3]/60 dark:bg-amber-500/12 sticky bottom-0">
                  <span className="font-medium text-[#8F670D] dark:text-amber-300">
                    Laba Periode Berjalan (Otomatis Laba Rugi)
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#8F670D] dark:text-amber-300 shrink-0">
                    {formatCurrency(balanceSheet.currentPeriodEarningsIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0B1B3A] dark:bg-[#1E293B] dark:border dark:border-white/[0.12] px-4 py-3 text-white">
              <span className="text-xs sm:text-sm font-semibold">Total Kewajiban &amp; Ekuitas</span>
              <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#D9AA32] shrink-0">
                {formatCurrency(balanceSheet.totalLiabilitiesIdr + balanceSheet.totalEquityIdr)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Performa Bulanan (Monthly Performance) */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle>Performa Bulanan (Monthly Performance)</CardTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Rekapitulasi omzet, HPP, margin kotor, beban operasional, laba bersih, serta nilai PO &amp; SO per bulan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExportMonthlyCsv}
              aria-label="Export Performa Bulanan CSV"
            >
              <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExportMonthlyExcel}
              aria-label="Export Performa Bulanan Excel"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onOpenPrintPreview(
                  buildMonthlyPerformancePrintDoc(monthlyPerformance, companySettings),
                  onExportMonthlyPdf
                )
              }
              aria-label="Cetak Preview Performa Bulanan"
            >
              <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
              Cetak Preview
            </Button>
          </div>
        </CardHeader>

        {/* Mobile Monthly Performance Cards */}
        <div className="divide-y divide-slate-100 dark:divide-white/[0.06] md:hidden max-h-[480px] overflow-y-auto">
          {monthlyPerformance.months.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada transaksi jurnal maupun order untuk dihitung per bulan.
            </div>
          ) : (
            monthlyPerformance.months.map((m) => (
              <div key={`m_mp_${m.monthKey}`} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-[#0B1B3A] dark:text-slate-100">{m.monthLabel}</span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      m.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-rose-400'
                    }`}
                  >
                    Laba: {formatCurrency(m.netIncomeIdr)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Omzet</span>
                    <span className="font-mono tabular-nums font-semibold text-[#154C7E] dark:text-sky-300">
                      {formatCompactIdr(m.revenueIdr)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Margin Kotor</span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      {m.grossMarginPercent.toFixed(1)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Nilai PO ({m.poCount})</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCompactIdr(m.poTotalIdr)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Nilai SO ({m.soCount})</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCompactIdr(m.soTotalIdr)}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Monthly Performance Table */}
        <div className="max-h-[480px] overflow-auto hidden md:block">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="py-3 px-4 font-semibold">Bulan</th>
                <th className="py-3 px-3 font-semibold text-right">Omzet (Revenue)</th>
                <th className="py-3 px-3 font-semibold text-right">HPP (COGS)</th>
                <th className="py-3 px-3 font-semibold text-right">Laba Kotor</th>
                <th className="py-3 px-3 font-semibold text-right">Margin %</th>
                <th className="py-3 px-3 font-semibold text-right">Beban OpEx</th>
                <th className="py-3 px-3 font-semibold text-right">Laba Bersih</th>
                <th className="py-3 px-3 font-semibold text-right">Nilai PO</th>
                <th className="py-3 px-4 font-semibold text-right">Nilai SO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {monthlyPerformance.months.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada transaksi jurnal maupun order untuk dihitung per bulan.
                  </td>
                </tr>
              ) : (
                monthlyPerformance.months.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]">
                    <td className="py-2.5 px-4 font-semibold text-[#0B1B3A] dark:text-slate-100 whitespace-nowrap">
                      {m.monthLabel}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300 font-medium">
                      {formatCurrency(m.revenueIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatCurrency(m.cogsIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(m.grossProfitIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                      {m.grossMarginPercent.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 dark:text-rose-400">
                      {formatCurrency(m.operatingExpensesIdr)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                        m.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-rose-400'
                      }`}
                    >
                      {formatCurrency(m.netIncomeIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <div>{formatCurrency(m.poTotalIdr)}</div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">{m.poCount} PO</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <div>{formatCurrency(m.soTotalIdr)}</div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">{m.soCount} SO</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-[#0B1B3A] dark:bg-[#1E293B] dark:border-t dark:border-white/[0.12] text-white font-semibold">
              <tr>
                <td className="py-3 px-4">TOTAL AKUMULASI</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(monthlyPerformance.totalRevenueIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(monthlyPerformance.totalCogsIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(monthlyPerformance.totalGrossProfitIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-[#D9AA32]">
                  {monthlyPerformance.totalRevenueIdr > 0
                    ? `${((monthlyPerformance.totalGrossProfitIdr / monthlyPerformance.totalRevenueIdr) * 100).toFixed(1)}%`
                    : '0.0%'}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(monthlyPerformance.totalOperatingExpensesIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-[#D9AA32]">
                  {formatCurrency(monthlyPerformance.totalNetIncomeIdr)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatCurrency(monthlyPerformance.totalPoIdr)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {formatCurrency(monthlyPerformance.totalSoIdr)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </TabsContent>
  );
}

export interface AgingReportSectionProps {
  agingBuckets: AgingBucket[];
  apAging: Record<AgingBucket, number>;
  arAging: Record<AgingBucket, number>;
}

export function AgingReportSection({
  agingBuckets,
  apAging,
  arAging,
}: AgingReportSectionProps) {
  return (
    <TabsContent value="aging">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader>
            <CardTitle>Aging Hutang Supplier (AP - Ekuivalen IDR)</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4">Kategori Umur</th>
                  <th className="py-3 px-4 text-right">Nominal Sisa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {agingBuckets.map((b) => (
                  <tr key={b}>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">{b}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(apAging[b], 'IDR')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 dark:bg-white/[0.06] border-t border-slate-200 dark:border-white/[0.08] font-bold text-[#0B1B3A] dark:text-slate-100">
                <tr>
                  <td className="py-3 px-4">Total Hutang (AP)</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatCurrency(
                      agingBuckets.reduce((s, b) => s + apAging[b], 0),
                      'IDR'
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Aging Piutang Customer (AR - Ekuivalen IDR)</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4">Kategori Umur</th>
                  <th className="py-3 px-4 text-right">Nominal Sisa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {agingBuckets.map((b) => (
                  <tr key={b}>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">{b}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(arAging[b], 'IDR')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 dark:bg-white/[0.06] border-t border-slate-200 dark:border-white/[0.08] font-bold text-[#0B1B3A] dark:text-slate-100">
                <tr>
                  <td className="py-3 px-4">Total Piutang (AR)</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {formatCurrency(
                      agingBuckets.reduce((s, b) => s + arAging[b], 0),
                      'IDR'
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </CardContent>
        </Card>
      </div>
    </TabsContent>
  );
}
