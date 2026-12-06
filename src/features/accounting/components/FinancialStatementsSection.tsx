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
  buildTableReportPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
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
            <p className="text-xs text-slate-500 mt-0.5">
              Verifikasi keseimbangan total saldo akhir Debit dan Kredit seluruh akun aktif.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {trialBalance.isBalanced ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Seimbang (Balanced)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-red-50 border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-800">
                <AlertTriangle className="h-3.5 w-3.5" />
                Selisih Terdeteksi
              </span>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onExportTrialBalanceCsv}>
              <Download className="h-3.5 w-3.5 text-slate-700" />
              CSV
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onExportTrialBalanceExcel}>
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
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
              <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
              Cetak Preview
            </Button>
          </div>
        </CardHeader>

        {/* Mobile Trial Balance Cards */}
        <div className="divide-y divide-slate-100 md:hidden max-h-[480px] overflow-y-auto">
          {trialBalance.rows.map((r) => (
            <div key={`m_tb_${r.account.id}`} className="p-3.5 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectAccountForLedger(r.account.id)}
                  className="text-left font-semibold text-[#0B1B3A] cursor-pointer"
                >
                  <span className="font-mono text-[#1B5E99] mr-1.5">{r.account.code}</span>
                  {r.account.name}
                </button>
                <StatusLabel
                  status={r.account.category}
                  tone={getCategoryTone(r.account.category)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-[10px] text-slate-500 block">Saldo Akhir Debit</span>
                  <span className="font-mono tabular-nums font-semibold text-[#154C7E]">
                    {r.endingDebitIdr > 0 ? formatCurrency(r.endingDebitIdr) : '-'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-500 block">Saldo Akhir Kredit</span>
                  <span className="font-mono tabular-nums font-semibold text-[#8F670D]">
                    {r.endingCreditIdr > 0 ? formatCurrency(r.endingCreditIdr) : '-'}
                  </span>
                </div>
              </div>
            </div>
          ))}
          <div className="sticky bottom-0 p-3.5 bg-[#0B1B3A] text-white grid grid-cols-2 gap-2 text-xs font-semibold">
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
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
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
            <tbody className="divide-y divide-slate-100">
              {trialBalance.rows.map((r) => (
                <tr key={r.account.id} className="hover:bg-[#F4F7FB]">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1B3A]">
                    <button
                      type="button"
                      onClick={() => onSelectAccountForLedger(r.account.id)}
                      className="text-[#1B5E99] hover:underline cursor-pointer"
                      title="Buka Buku Besar akun ini"
                    >
                      {r.account.code}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 font-medium text-[#0B1B3A]">{r.account.name}</td>
                  <td className="py-2.5 px-3">
                    <StatusLabel
                      status={r.account.category}
                      tone={getCategoryTone(r.account.category)}
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                    {formatCurrency(r.openingBalanceIdr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#154C7E]">
                    {formatCurrency(r.periodDebitIdr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#8F670D]">
                    {formatCurrency(r.periodCreditIdr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A]">
                    {r.endingDebitIdr > 0 ? formatCurrency(r.endingDebitIdr) : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0B1B3A]">
                    {r.endingCreditIdr > 0 ? formatCurrency(r.endingCreditIdr) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-[#0B1B3A] text-white font-semibold">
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
                <Download className="h-3.5 w-3.5 text-slate-700" />
                CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onExportIncomeStatementExcel}
                aria-label="Export Laba Rugi Excel"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                Excel
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  onOpenPrintPreview(
                    buildTableReportPrintDoc({
                      documentTitle: 'LAPORAN LABA RUGI (INCOME STATEMENT)',
                      documentNumber: `LR-${new Date().toISOString().slice(0, 7).replace('-', '')}`,
                      filenameBase: 'DomestiqHub_Laporan_Laba_Rugi',
                      subtitle: `Periode: ${incomePeriodLabel}`,
                      company: companySettings,
                      orientation: 'portrait',
                      columns: [
                        { header: 'Bagian', align: 'left' },
                        { header: 'Kode', align: 'left', mono: true },
                        { header: 'Pos Akun / Keterangan', align: 'left' },
                        { header: 'Nominal (IDR)', align: 'right', mono: true, bold: true },
                      ],
                      rows: [
                        ...incomeStatement.revenues.map((r) => ['Pendapatan Usaha', r.code, r.name, formatCurrency(r.amountIdr)]),
                        ['Subtotal', '-', 'Total Pendapatan Usaha', formatCurrency(incomeStatement.totalRevenueIdr)],
                        ...incomeStatement.cogs.map((r) => ['HPP', r.code, r.name, formatCurrency(r.amountIdr)]),
                        ['Subtotal', '-', 'Laba Kotor (Gross Profit)', formatCurrency(incomeStatement.grossProfitIdr)],
                        ...incomeStatement.expenses.map((r) => ['Beban Operasional', r.code, r.name, formatCurrency(r.amountIdr)]),
                        ['Subtotal', '-', 'Total Beban Operasional', formatCurrency(incomeStatement.totalExpensesIdr)],
                      ],
                      totals: [
                        { label: 'Total Pendapatan', value: formatCurrency(incomeStatement.totalRevenueIdr) },
                        { label: 'Laba Kotor', value: formatCurrency(incomeStatement.grossProfitIdr) },
                        {
                          label: 'Laba Bersih Periode Berjalan',
                          value: formatCurrency(incomeStatement.netIncomeIdr),
                          isGrandTotal: true,
                          tone: incomeStatement.netIncomeIdr >= 0 ? 'success' : 'accent',
                        },
                      ],
                    }),
                    onExportIncomeStatementPdf
                  )
                }
                aria-label="Cetak Preview Laba Rugi"
              >
                <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                Cetak Preview
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div>
              <div className="font-semibold text-[#154C7E] mb-1.5">
                Pendapatan Usaha
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-52 overflow-y-auto">
                {incomeStatement.revenues.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-slate-50 font-semibold sticky bottom-0">
                  <span>Total Pendapatan</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(incomeStatement.totalRevenueIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-[#8F670D] mb-1.5">
                Harga Pokok Penjualan (HPP)
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-52 overflow-y-auto">
                {incomeStatement.cogs.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-[#EBF3FA]/60 font-bold text-[#0B1B3A] sticky bottom-0">
                  <span>Laba Kotor (Gross Profit)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(incomeStatement.grossProfitIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-red-700 mb-1.5">
                Beban Operasional
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-52 overflow-y-auto">
                {incomeStatement.expenses.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-slate-50 font-semibold sticky bottom-0">
                  <span>Total Beban Operasional</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(incomeStatement.totalExpensesIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0B1B3A] px-4 py-3 text-white">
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
            <StatusLabel
              status={balanceSheet.isBalanced ? 'Aset = Kewajiban + Ekuitas' : 'Tidak Seimbang'}
              tone={balanceSheet.isBalanced ? 'success' : 'danger'}
            />
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div>
              <div className="font-semibold text-[#154C7E] mb-1.5">
                Aset (Assets)
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-60 overflow-y-auto">
                {balanceSheet.assets.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-[#EBF3FA]/60 font-bold text-[#0B1B3A] sticky bottom-0">
                  <span>Total Aset</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(balanceSheet.totalAssetsIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-[#8F670D] mb-1.5">
                Kewajiban &amp; Ekuitas (Liabilities &amp; Equity)
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-60 overflow-y-auto">
                {balanceSheet.liabilities.map((item) => (
                  <div key={item.accountId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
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
                      <span className="font-mono text-slate-500 mr-2">{item.code}</span>
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold shrink-0">
                      {formatCurrency(item.amountIdr)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 px-3 py-2 bg-[#FDF7E3]/60 sticky bottom-0">
                  <span className="font-medium text-[#8F670D]">
                    Laba Periode Berjalan (Otomatis Laba Rugi)
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#8F670D] shrink-0">
                    {formatCurrency(balanceSheet.currentPeriodEarningsIdr)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0B1B3A] px-4 py-3 text-white">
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
            <p className="text-xs text-slate-500 mt-0.5">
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
              <Download className="h-3.5 w-3.5 text-slate-700" />
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExportMonthlyExcel}
              aria-label="Export Performa Bulanan Excel"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onOpenPrintPreview(
                  buildTableReportPrintDoc({
                    documentTitle: 'LAPORAN PERFORMA BULANAN (MONTHLY PERFORMANCE)',
                    documentNumber: `PERF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
                    filenameBase: 'DomestiqHub_Performa_Bulanan',
                    subtitle: `Akumulasi ${monthlyPerformance.months.length} bulan`,
                    company: companySettings,
                    orientation: 'landscape',
                    columns: [
                      { header: 'Bulan', align: 'left', bold: true },
                      { header: 'Omzet (IDR)', align: 'right', mono: true },
                      { header: 'HPP (IDR)', align: 'right', mono: true },
                      { header: 'Laba Kotor', align: 'right', mono: true },
                      { header: 'Margin %', align: 'right', mono: true },
                      { header: 'Beban OpEx', align: 'right', mono: true },
                      { header: 'Laba Bersih', align: 'right', mono: true, bold: true },
                      { header: 'Nilai PO', align: 'right', mono: true },
                      { header: 'Nilai SO', align: 'right', mono: true },
                    ],
                    rows: monthlyPerformance.months.map((m) => [
                      m.monthLabel,
                      formatCurrency(m.revenueIdr),
                      formatCurrency(m.cogsIdr),
                      formatCurrency(m.grossProfitIdr),
                      `${m.grossMarginPercent.toFixed(1)}%`,
                      formatCurrency(m.operatingExpensesIdr),
                      formatCurrency(m.netIncomeIdr),
                      formatCurrency(m.poTotalIdr),
                      formatCurrency(m.soTotalIdr),
                    ]),
                    totals: [
                      { label: 'Total Omzet', value: formatCurrency(monthlyPerformance.totalRevenueIdr) },
                      {
                        label: 'Total Laba Bersih',
                        value: formatCurrency(monthlyPerformance.totalNetIncomeIdr),
                        isGrandTotal: true,
                        tone: monthlyPerformance.totalNetIncomeIdr >= 0 ? 'success' : 'accent',
                      },
                    ],
                  }),
                  onExportMonthlyPdf
                )
              }
              aria-label="Cetak Preview Performa Bulanan"
            >
              <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
              Cetak Preview
            </Button>
          </div>
        </CardHeader>

        {/* Mobile Monthly Performance Cards */}
        <div className="divide-y divide-slate-100 md:hidden max-h-[480px] overflow-y-auto">
          {monthlyPerformance.months.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Belum ada transaksi jurnal maupun order untuk dihitung per bulan.
            </div>
          ) : (
            monthlyPerformance.months.map((m) => (
              <div key={`m_mp_${m.monthKey}`} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-[#0B1B3A]">{m.monthLabel}</span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      m.netIncomeIdr >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    Laba: {formatCurrency(m.netIncomeIdr)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] p-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Omzet</span>
                    <span className="font-mono tabular-nums font-semibold text-[#154C7E]">
                      {formatCompactIdr(m.revenueIdr)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 block">Margin Kotor</span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700">
                      {m.grossMarginPercent.toFixed(1)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Nilai PO ({m.poCount})</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatCompactIdr(m.poTotalIdr)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 block">Nilai SO ({m.soCount})</span>
                    <span className="font-mono tabular-nums text-slate-700">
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
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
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
            <tbody className="divide-y divide-slate-100">
              {monthlyPerformance.months.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Belum ada transaksi jurnal maupun order untuk dihitung per bulan.
                  </td>
                </tr>
              ) : (
                monthlyPerformance.months.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-[#F4F7FB]">
                    <td className="py-2.5 px-4 font-semibold text-[#0B1B3A] whitespace-nowrap">
                      {m.monthLabel}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#154C7E] font-medium">
                      {formatCurrency(m.revenueIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(m.cogsIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A]">
                      {formatCurrency(m.grossProfitIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {m.grossMarginPercent.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700">
                      {formatCurrency(m.operatingExpensesIdr)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                        m.netIncomeIdr >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatCurrency(m.netIncomeIdr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      <div>{formatCurrency(m.poTotalIdr)}</div>
                      <div className="text-[10px] text-slate-400">{m.poCount} PO</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      <div>{formatCurrency(m.soTotalIdr)}</div>
                      <div className="text-[10px] text-slate-400">{m.soCount} SO</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-[#0B1B3A] text-white font-semibold">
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
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">Kategori Umur</th>
                  <th className="py-3 px-4 text-right">Nominal Sisa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agingBuckets.map((b) => (
                  <tr key={b}>
                    <td className="py-3 px-4 font-medium text-slate-800">{b}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(apAging[b], 'IDR')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 border-t border-slate-200 font-bold text-[#0B1B3A]">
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
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">Kategori Umur</th>
                  <th className="py-3 px-4 text-right">Nominal Sisa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agingBuckets.map((b) => (
                  <tr key={b}>
                    <td className="py-3 px-4 font-medium text-slate-800">{b}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(arAging[b], 'IDR')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 border-t border-slate-200 font-bold text-[#0B1B3A]">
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
