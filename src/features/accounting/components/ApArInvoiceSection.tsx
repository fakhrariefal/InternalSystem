import {
  CreditCard,
  Download,
  FileSpreadsheet,
  Pencil,
  Printer,
  Receipt,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
  TabsContent,
  Textarea,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { useI18n } from '../../../lib/i18n';
import {
  computeThreeWayMatchStatus,
  convertToIdr,
  formatCompactIdr,
  formatCurrency,
} from '../../../models/erpLogic';
import { computeInvoiceStatus } from '../utils/accountingCalculations';
import {
  buildEfakturCsvExport,
  filterByPeriodPreset,
  matchBankTransactionsToInvoices,
  parseBankStatementCsv,
  type BankInvoiceMatch,
  type PphSummary,
  type TablePeriodPreset,
} from '../../../models/erpUpgrades';
import {
  buildPaymentReceiptPrintDoc,
  buildSalesInvoicePrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  AccountingInvoice,
  ChartAccount,
  CompanySettings,
  Customer,
  PurchaseOrder,
  SalesOrder,
  Supplier,
} from '../../../models/types';
import {
  exportPaymentReceiptPdf,
  exportSalesInvoicePdf,
  exportTableToCsv,
} from '../../../services/exportService';
import {
  getInvTone,
  type AccountingBulkSelection,
  type ConfirmDialogPayload,
  type PaginationSummary,
} from './accountingShared';

export interface ApArInvoiceSectionProps {
  items: AccountingInvoice[];
  allInvoices: AccountingInvoice[];
  customers: Customer[];
  suppliers: Supplier[];
  salesOrders: SalesOrder[];
  purchaseOrders: PurchaseOrder[];
  sortedAccounts: ChartAccount[];
  cashBankAccounts: ChartAccount[];
  accountById: Map<string, ChartAccount>;
  companySettings: CompanySettings;
  rate: number;
  pphSummary: PphSummary;
  canWrite: boolean;
  isDirektur: boolean;
  invoiceLedgerFilter: 'ALL' | 'AP' | 'AR';
  invoiceStatusFilter: string;
  invPeriod: TablePeriodPreset;
  selection: AccountingBulkSelection;
  pagination: PaginationSummary;
  onInvoiceLedgerFilterChange: (val: 'ALL' | 'AP' | 'AR') => void;
  onInvoiceStatusFilterChange: (val: string) => void;
  onPeriodChange: (val: TablePeriodPreset) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenDetailDrawer: (id: string) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
  onRecordInvoicePayment: ErpController['recordInvoicePayment'];
  onUpdateInvoiceTaxNumber: ErpController['updateInvoiceTaxNumber'];
  onDeleteInvoice: ErpController['deleteInvoice'];
  onBulkDeleteInvoices: ErpController['bulkDeleteInvoices'];
  onRequestConfirm: (payload: ConfirmDialogPayload) => void;
}

export function ApArInvoiceSection({
  items,
  allInvoices,
  customers,
  suppliers,
  salesOrders,
  purchaseOrders,
  sortedAccounts,
  cashBankAccounts,
  accountById,
  companySettings,
  rate,
  pphSummary,
  canWrite,
  isDirektur,
  invoiceLedgerFilter,
  invoiceStatusFilter,
  invPeriod,
  selection,
  pagination,
  onInvoiceLedgerFilterChange,
  onInvoiceStatusFilterChange,
  onPeriodChange,
  onPageChange,
  onPageSizeChange,
  onOpenDetailDrawer,
  onOpenPrintPreview,
  onRecordInvoicePayment,
  onUpdateInvoiceTaxNumber,
  onDeleteInvoice,
  onBulkDeleteInvoices,
  onRequestConfirm,
}: ApArInvoiceSectionProps) {
  const { lang } = useI18n();

  // Payment Recording state
  const [payInvoice, setPayInvoice] = useState<AccountingInvoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payAccountId, setPayAccountId] = useState('');
  const [payMethod, setPayMethod] = useState('Transfer Bank');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Tax Invoice & Receipt modals
  const [taxModalInv, setTaxModalInv] = useState<{ inv: AccountingInvoice; taxNo: string } | null>(null);
  const [receiptModalInv, setReceiptModalInv] = useState<AccountingInvoice | null>(null);

  // Bank Statement CSV Import & Semi-Automatic Reconciliation
  const [bankImportOpen, setBankImportOpen] = useState(false);
  const [bankCsvText, setBankCsvText] = useState('');
  const [bankCashAccountId, setBankCashAccountId] = useState('');
  const [selectedBankRowIds, setSelectedBankRowIds] = useState<string[]>([]);
  const [bankPostingBusy, setBankPostingBusy] = useState(false);

  const bankMatches = useMemo<BankInvoiceMatch[]>(() => {
    const parsedRows = parseBankStatementCsv(bankCsvText);
    return matchBankTransactionsToInvoices(parsedRows, allInvoices);
  }, [bankCsvText, allInvoices]);

  const openPaymentModal = (inv: AccountingInvoice) => {
    const defaultCashAcc =
      cashBankAccounts.find((a) => a.id === 'coa_1102' || a.code === '1102') ||
      cashBankAccounts[0] ||
      sortedAccounts.find((a) => a.active);
    setPayInvoice(inv);
    setPayAmount(String(inv.balanceDue));
    setPayAccountId(defaultCashAcc?.id || '');
    const accNameLower = (defaultCashAcc?.name || '').toLowerCase();
    setPayMethod(accNameLower.includes('kas') ? 'Kas Tunai' : 'Transfer Bank');
    setPayRef(`TRX-${Date.now().toString().slice(-6)}`);
    setPayNotes('');
  };

  return (
    <TabsContent value="invoices" className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-md flex-1">
          <NativeSelect
            aria-label="Filter jenis ledger invoice"
            value={invoiceLedgerFilter}
            onChange={(e) => {
              onInvoiceLedgerFilterChange(e.target.value as 'ALL' | 'AP' | 'AR');
              onPageChange(1);
            }}
          >
            <option value="ALL">Semua Tagihan (AP &amp; AR)</option>
            <option value="AP">Hutang Supplier (AP)</option>
            <option value="AR">Piutang Customer (AR)</option>
          </NativeSelect>
          <NativeSelect
            aria-label="Filter status invoice"
            value={invoiceStatusFilter}
            onChange={(e) => {
              onInvoiceStatusFilterChange(e.target.value);
              onPageChange(1);
            }}
          >
            <option value="ALL">Semua Status</option>
            <option value="UNPAID">UNPAID</option>
            <option value="PARTIAL">PARTIAL</option>
            <option value="OVERDUE">OVERDUE</option>
            <option value="PAID">PAID</option>
          </NativeSelect>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DensityToggleButton />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const ef = buildEfakturCsvExport(
                allInvoices.filter((i) => {
                  if (invoiceLedgerFilter !== 'ALL' && i.ledgerType !== invoiceLedgerFilter) return false;
                  if (invoiceStatusFilter !== 'ALL' && i.status !== invoiceStatusFilter) return false;
                  if (!filterByPeriodPreset(i.issueDate || i.createdAt, invPeriod)) return false;
                  return true;
                }),
                customers,
                suppliers,
                companySettings
              );
              exportTableToCsv('DomestiqHub_eFaktur_Coretax', ef.headers, ef.rows);
              toast.success(`Export e-Faktur / Coretax (${ef.rows.length} invoice) berhasil.`);
            }}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
            Export e-Faktur / Coretax CSV
          </Button>
          {canWrite && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => {
                const defaultBank =
                  cashBankAccounts.find((a) => a.code === '1102') || cashBankAccounts[0];
                setBankCashAccountId(defaultBank?.id || '');
                setBankImportOpen(true);
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              Import Mutasi Bank (CSV)
            </Button>
          )}
        </div>
      </div>

      <PeriodFilterChips
        value={invPeriod}
        onChange={(val) => {
          onPeriodChange(val);
          onPageChange(1);
        }}
      />

      {/* PPh 23 Jasa Summary Strip */}
      <Card className="bg-slate-50/70 dark:bg-white/[0.03]">
        <CardContent className="p-3 sm:p-3.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div>
              <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                Estimasi Rekonsiliasi PPh Pasal 23 Jasa (Tarif 2%)
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Akumulasi otomatis item Jasa / Non-Stok dari Purchase Order &amp; Sales Order aktif.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">Pembelian Jasa</span>
                <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                  {formatCompactIdr(pphSummary.servicePurchaseTotalIdr, lang)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">Penjualan Jasa</span>
                <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                  {formatCompactIdr(pphSummary.serviceSalesTotalIdr, lang)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">PPh 23 Terutang</span>
                <span className="font-mono font-bold text-[#8F670D] dark:text-amber-300 tabular-nums">
                  {formatCurrency(pphSummary.estimatedPph23PayableIdr, 'IDR')}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">Kredit PPh 23</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatCurrency(pphSummary.estimatedPph23CreditIdr, 'IDR')}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="invoice"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-inv-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              const picked = items.filter((inv) => selection.isSelected(inv.id));
              exportTableToCsv(
                'Hutang_Piutang_Terpilih',
                ['Nomor Invoice', 'Jenis', 'Partner', 'Ref Order', 'Jatuh Tempo', 'Mata Uang', 'Total', 'Dibayar', 'Sisa', 'Status'],
                picked.map((inv) => [
                  inv.invoiceNumber || '-',
                  inv.ledgerType || '-',
                  inv.counterpartyName || '-',
                  inv.referenceOrderNumber || '-',
                  inv.dueDate || '-',
                  inv.currency || 'IDR',
                  inv.totalAmount ?? 0,
                  inv.paidAmount ?? 0,
                  inv.balanceDue ?? 0,
                  inv.status || '-',
                ])
              );
              toast.success(`${picked.length} invoice diekspor ke CSV.`);
            },
          },
          ...(isDirektur
            ? [
                {
                  id: 'delete-inv',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const ids = Array.from(selection.selectedIds);
                    const ok = await onBulkDeleteInvoices(ids);
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile AP/AR Select All + Cards */}
      {items.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={selection.allVisibleSelected}
              indeterminate={selection.someVisibleSelected}
              onChange={selection.toggleAllVisible}
              ariaLabel="Pilih semua invoice"
            />
            <span>Pilih Semua ({items.length})</span>
          </label>
          {selection.selectedCount > 0 && (
            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
              {selection.selectedCount} dipilih
            </span>
          )}
        </div>
      )}

      <div className="space-y-3 md:hidden">
        {items.map((inv) => {
          const idrBalance = convertToIdr(
            inv.balanceDue,
            inv.currency,
            inv.exchangeRate || rate
          );
          const linkedCustomer =
            inv.ledgerType === 'AR'
              ? customers.find((c) => c.id === inv.counterpartyId)
              : undefined;
          const linkedSupplier =
            inv.ledgerType === 'AP'
              ? suppliers.find((s) => s.id === inv.counterpartyId)
              : undefined;
          const linkedSo =
            inv.ledgerType === 'AR'
              ? salesOrders.find(
                  (s) => s.id === inv.referenceOrderId || s.soNumber === inv.referenceOrderNumber
                )
              : undefined;
          const linkedPo =
            inv.ledgerType === 'AP'
              ? purchaseOrders.find(
                  (p) => p.id === inv.referenceOrderId || p.poNumber === inv.referenceOrderNumber
                )
              : undefined;
          return (
            <Card
              key={`m_inv_${inv.id}`}
              className={selection.isSelected(inv.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
            >
              <CardContent className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <SelectCheckbox
                      checked={selection.isSelected(inv.id)}
                      onChange={() => selection.toggleOne(inv.id)}
                      ariaLabel={`Pilih invoice ${inv.invoiceNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                        {inv.invoiceNumber}
                      </div>
                      <div className="font-medium text-slate-700 dark:text-slate-300">{inv.counterpartyName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {inv.referenceOrderNumber || '-'} · Jatuh Tempo: {inv.dueDate}
                      </div>
                      {inv.ledgerType === 'AR' && (
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                          <span>FP: {inv.taxInvoiceNumber || linkedSo?.taxInvoiceNumber || '-'}</span>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() =>
                                setTaxModalInv({
                                  inv,
                                  taxNo: inv.taxInvoiceNumber || linkedSo?.taxInvoiceNumber || '',
                                })
                              }
                              className="inline-flex items-center text-[#1B5E99] dark:text-sky-400 hover:underline"
                              title="Edit No. Faktur Pajak"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusLabel status={inv.status} tone={getInvTone(inv.status)} />
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {inv.ledgerType === 'AP' ? 'AP (Hutang)' : 'AR (Piutang)'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Total Tagihan</span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatCurrency(inv.totalAmount, inv.currency)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Sisa Tagihan</span>
                    <span className="font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(inv.balanceDue, inv.currency)}
                    </span>
                    {inv.currency === 'USD' && inv.balanceDue > 0 && (
                      <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                        ≈ {formatCurrency(idrBalance, 'IDR')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Lihat alur invoice ${inv.invoiceNumber}`}
                    onClick={() => onOpenDetailDrawer(inv.id)}
                  >
                    Alur
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    aria-label={`Cetak Preview Invoice ${inv.invoiceNumber}`}
                    onClick={() =>
                      onOpenPrintPreview(
                        buildSalesInvoicePrintDoc(
                          inv,
                          companySettings,
                          linkedCustomer,
                          linkedSo,
                          linkedSupplier,
                          linkedPo
                        ),
                        () =>
                          exportSalesInvoicePdf(
                            inv,
                            companySettings,
                            linkedCustomer,
                            linkedSo,
                            linkedSupplier,
                            linkedPo
                          )
                      )
                    }
                  >
                    <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                    Cetak Preview
                  </Button>
                  {(inv.payments || []).length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => setReceiptModalInv(inv)}
                    >
                      <Receipt className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      Kwitansi ({(inv.payments || []).length})
                    </Button>
                  )}
                  {canWrite && inv.balanceDue > 0 && (
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      className="flex-1"
                      onClick={() => openPaymentModal(inv)}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      Catat Pembayaran
                    </Button>
                  )}
                  {isDirektur && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus invoice ${inv.invoiceNumber}`}
                      className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 px-2"
                      onClick={() =>
                        onRequestConfirm({
                          title: `Hapus Invoice ${inv.invoiceNumber}?`,
                          description:
                            'Catatan tagihan beserta riwayat cicilan pada invoice ini akan dihapus permanen.',
                          confirmLabel: 'Hapus Invoice',
                          tone: 'danger',
                          onConfirm: async () => {
                            await onDeleteInvoice(inv.id);
                          },
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={(size) => {
            onPageSizeChange(size);
            onPageChange(1);
          }}
        />
      </div>

      {/* Desktop AP/AR Table */}
      <Card className="hidden md:block">
        <div className="erp-table-scroll max-h-[540px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="py-3 pl-3 pr-1.5 w-9">
                  <SelectCheckbox
                    checked={selection.allVisibleSelected}
                    indeterminate={selection.someVisibleSelected}
                    onChange={selection.toggleAllVisible}
                    ariaLabel="Pilih semua invoice"
                  />
                </th>
                <th className="py-3 px-1.5 font-semibold whitespace-nowrap">Nomor Invoice</th>
                <th className="py-3 px-1.5 font-semibold whitespace-nowrap">Jenis</th>
                <th className="py-3 px-1.5 font-semibold">Partner</th>
                <th className="py-3 px-1.5 font-semibold whitespace-nowrap">Ref / Tempo</th>
                <th className="py-3 px-1.5 font-semibold text-right whitespace-nowrap">Total / Dibayar</th>
                <th className="py-3 px-1.5 font-semibold text-right whitespace-nowrap">Sisa (IDR Eqv)</th>
                <th className="py-3 px-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="sticky-action-col py-3 px-2 font-semibold text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada tagihan AP/AR pada filter saat ini.
                  </td>
                </tr>
              ) : (
                items.map((inv) => {
                  const idrBalance = convertToIdr(
                    inv.balanceDue,
                    inv.currency,
                    inv.exchangeRate || rate
                  );
                  const linkedCustomer =
                    inv.ledgerType === 'AR'
                      ? customers.find((c) => c.id === inv.counterpartyId)
                      : undefined;
                  const linkedSupplier =
                    inv.ledgerType === 'AP'
                      ? suppliers.find((s) => s.id === inv.counterpartyId)
                      : undefined;
                  const linkedSo =
                    inv.ledgerType === 'AR'
                      ? salesOrders.find(
                          (s) => s.id === inv.referenceOrderId || s.soNumber === inv.referenceOrderNumber
                        )
                      : undefined;
                  const linkedPo =
                    inv.ledgerType === 'AP'
                      ? purchaseOrders.find(
                          (p) => p.id === inv.referenceOrderId || p.poNumber === inv.referenceOrderNumber
                        )
                      : undefined;
                  return (
                    <tr
                      key={inv.id}
                      className={selection.isSelected(inv.id) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]'}
                    >
                      <td className="py-3 pl-3 pr-1.5">
                        <SelectCheckbox
                          checked={selection.isSelected(inv.id)}
                          onChange={() => selection.toggleOne(inv.id)}
                          ariaLabel={`Pilih invoice ${inv.invoiceNumber}`}
                        />
                      </td>
                      <td className="py-3 px-1.5 font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-1.5 whitespace-nowrap">
                        <StatusLabel
                          status={inv.ledgerType === 'AP' ? 'AP (Hutang)' : 'AR (Piutang)'}
                          tone={inv.ledgerType === 'AP' ? 'warning' : 'info'}
                        />
                      </td>
                      <td className="py-3 px-1.5 font-medium text-slate-800 dark:text-slate-200 max-w-[130px]">
                        <div className="line-clamp-2">{inv.counterpartyName}</div>
                      </td>
                      <td className="py-3 px-1.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <div>{inv.referenceOrderNumber || '-'}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">Tempo: {inv.dueDate}</div>
                        {inv.ledgerType === 'AR' && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                            <span>FP: {inv.taxInvoiceNumber || linkedSo?.taxInvoiceNumber || '-'}</span>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTaxModalInv({
                                    inv,
                                    taxNo: inv.taxInvoiceNumber || linkedSo?.taxInvoiceNumber || '',
                                  })
                                }
                                className="text-[#1B5E99] dark:text-sky-400 hover:underline"
                                title="Edit No. Seri Faktur Pajak"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{formatCurrency(inv.totalAmount, inv.currency)}</div>
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          Bayar: {formatCurrency(inv.paidAmount, inv.currency)}
                        </div>
                      </td>
                      <td className="py-3 px-1.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        <div>{formatCurrency(inv.balanceDue, inv.currency)}</div>
                        {inv.currency === 'USD' && inv.balanceDue > 0 && (
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">
                            ≈ {formatCurrency(idrBalance, 'IDR')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        {(() => {
                          const liveStatus = computeInvoiceStatus(
                            inv.totalAmount,
                            inv.paidAmount,
                            inv.dueDate
                          ).status;
                          return <StatusLabel status={liveStatus} tone={getInvTone(liveStatus)} />;
                        })()}
                      </td>
                      <td className="sticky-action-col py-2.5 px-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="px-1.5 text-[11px]"
                            aria-label={`Lihat alur invoice ${inv.invoiceNumber}`}
                            onClick={() => onOpenDetailDrawer(inv.id)}
                          >
                            Alur
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="px-1.5 text-[11px]"
                            aria-label={`Cetak Preview Invoice ${inv.invoiceNumber}`}
                            title="Tampilkan Pratinjau, Cetak A4 & Unduh PDF"
                            onClick={() =>
                              onOpenPrintPreview(
                                buildSalesInvoicePrintDoc(
                                  inv,
                                  companySettings,
                                  linkedCustomer,
                                  linkedSo,
                                  linkedSupplier,
                                  linkedPo
                                ),
                                () =>
                                  exportSalesInvoicePdf(
                                    inv,
                                    companySettings,
                                    linkedCustomer,
                                    linkedSo,
                                    linkedSupplier,
                                    linkedPo
                                  )
                              )
                            }
                          >
                            <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                            PDF
                          </Button>
                          {(inv.payments || []).length > 0 && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="px-1.5 text-[11px]"
                              title="Cetak Kwitansi Pembayaran"
                              onClick={() => setReceiptModalInv(inv)}
                            >
                              <Receipt className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                              Kwitansi
                            </Button>
                          )}
                          {canWrite && inv.balanceDue > 0 ? (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              className="px-1.5 text-[11px]"
                              onClick={() => openPaymentModal(inv)}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              Bayar
                            </Button>
                          ) : inv.balanceDue <= 0 ? (
                            <span className="inline-flex items-center px-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              Lunas
                            </span>
                          ) : null}
                          {isDirektur && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Hapus invoice ${inv.invoiceNumber}`}
                              title="Hapus invoice permanen"
                              className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                              onClick={() =>
                                onRequestConfirm({
                                  title: `Hapus Invoice ${inv.invoiceNumber}?`,
                                  description:
                                    'Catatan tagihan beserta riwayat cicilan pada invoice ini akan dihapus permanen.',
                                  confirmLabel: 'Hapus Invoice',
                                  tone: 'danger',
                                  onConfirm: async () => {
                                    await onDeleteInvoice(inv.id);
                                  },
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={(size) => {
            onPageSizeChange(size);
            onPageChange(1);
          }}
        />
      </Card>

      {/* AP / AR PAYMENT RECORDING MODAL */}
      <Dialog open={!!payInvoice} onOpenChange={(open) => !open && setPayInvoice(null)}>
        <DialogContent size="lg" structured>
          {payInvoice && (
            <>
              <DialogHeader structured>
                <DialogTitle>Catat Pembayaran {payInvoice.invoiceNumber}</DialogTitle>
                <DialogDescription>
                  {payInvoice.counterpartyName} · Sisa tagihan:{' '}
                  <strong className="font-mono">
                    {formatCurrency(payInvoice.balanceDue, payInvoice.currency)}
                  </strong>
                  . Jurnal Kas/Bank otomatis tercatat ke Buku Besar sesuai akun yang dipilih.
                </DialogDescription>
              </DialogHeader>
              <form
                className="flex flex-col flex-1 min-h-0"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const selectableCashAccounts =
                    cashBankAccounts.length > 0
                      ? cashBankAccounts
                      : sortedAccounts.filter((a) => a.active);
                  const chosenAcc =
                    selectableCashAccounts.find((a) => a.id === payAccountId) ||
                    selectableCashAccounts[0];
                  const paymentLabel = chosenAcc
                    ? `${payMethod} · ${chosenAcc.code} ${chosenAcc.name}`
                    : payMethod;
                  const ok = await onRecordInvoicePayment(payInvoice.id, {
                    amount: Number(payAmount),
                    paymentMethod: paymentLabel,
                    cashBankAccountId: chosenAcc?.id,
                    referenceNo: payRef,
                    notes: payNotes,
                  });
                  if (ok) {
                    setPayInvoice(null);
                  }
                }}
              >
                <DialogBody>
                  {(() => {
                    if (payInvoice.ledgerType !== 'AP') return null;
                    const linkedPo = purchaseOrders.find(
                      (p) =>
                        p.id === payInvoice.referenceOrderId ||
                        p.poNumber === payInvoice.referenceOrderNumber
                    );
                    if (!linkedPo) return null;
                    const match = computeThreeWayMatchStatus(linkedPo, allInvoices, rate);
                    const isOk = match.status === 'MATCHED';
                    const isVar = match.status === 'VARIANCE';
                    return (
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                          isOk
                            ? 'border-emerald-200 dark:border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
                            : isVar
                              ? 'border-red-200 dark:border-rose-500/25 bg-red-50 dark:bg-rose-500/12 text-red-800 dark:text-rose-300'
                              : 'border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>3-Way Match ({linkedPo.poNumber})</span>
                          <StatusLabel
                            status={match.status}
                            tone={isOk ? 'success' : isVar ? 'danger' : 'info'}
                          />
                        </div>
                        <p className="mt-1 text-[11px]">{match.reason}</p>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pay-amount">
                        Nominal Pembayaran ({payInvoice.currency}) — Mendukung Partial Payment
                      </Label>
                      <Input
                        id="pay-amount"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min={0.01}
                        max={payInvoice.balanceDue}
                        required
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pay-account">Akun Kas / Bank</Label>
                      <NativeSelect
                        id="pay-account"
                        required
                        value={payAccountId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setPayAccountId(nextId);
                          const nextAcc = accountById.get(nextId);
                          if (nextAcc) {
                            const lowerName = nextAcc.name.toLowerCase();
                            if (lowerName.includes('kas') || lowerName.includes('tunai')) {
                              setPayMethod('Kas Tunai');
                            } else if (payMethod === 'Kas Tunai') {
                              setPayMethod('Transfer Bank');
                            }
                          }
                        }}
                      >
                        {(cashBankAccounts.length > 0
                          ? cashBankAccounts
                          : sortedAccounts.filter((a) => a.active)
                        ).map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.code} — {acc.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pay-method">Metode Pembayaran</Label>
                      <NativeSelect
                        id="pay-method"
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value)}
                      >
                        <option value="Transfer Bank">Transfer Bank</option>
                        <option value="Transfer Virtual Account">Transfer Virtual Account</option>
                        <option value="Giro / Cek">Giro / Cek</option>
                        <option value="Kas Tunai">Kas Tunai</option>
                        <option value="QRIS / Lainnya">QRIS / Lainnya</option>
                      </NativeSelect>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pay-ref">Nomor Referensi Transaksi *</Label>
                      <Input
                        id="pay-ref"
                        required
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pay-notes">Catatan</Label>
                      <Input
                        id="pay-notes"
                        placeholder="Pembayaran termin / pelunasan..."
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                      />
                    </div>
                  </div>

                  {(payInvoice.payments || []).length > 0 && (
                    <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Riwayat Cicilan
                      </div>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {(payInvoice.payments || []).map((pm) => (
                          <div
                            key={pm.id}
                            className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-white/[0.03] px-3 py-2 rounded-lg"
                          >
                            <span className="truncate">
                              {pm.paymentMethod} ({pm.referenceNo})
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-mono font-medium text-[#0B1B3A] dark:text-slate-100">
                                {formatCurrency(pm.amount, pm.currency)}
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() =>
                                  onOpenPrintPreview(
                                    buildPaymentReceiptPrintDoc(payInvoice, pm, companySettings),
                                    () => exportPaymentReceiptPdf(payInvoice, pm, companySettings)
                                  )
                                }
                              >
                                <Printer className="h-3 w-3 text-[#0B1B3A] dark:text-slate-100" />
                                Cetak Preview
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </DialogBody>

                <DialogFooter className="sm:justify-end">
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                    <Button type="button" variant="outline" onClick={() => setPayInvoice(null)}>
                      Batal
                    </Button>
                    <Button type="submit" variant="accent">
                      Simpan Pembayaran &amp; Posting Jurnal
                    </Button>
                  </div>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* EDIT NOMOR SERI FAKTUR PAJAK (AR INVOICE) */}
      <Dialog open={!!taxModalInv} onOpenChange={(open) => !open && setTaxModalInv(null)}>
        <DialogContent size="sm" structured>
          {taxModalInv && (
            <>
              <DialogHeader structured>
                <DialogTitle>Faktur Pajak — {taxModalInv.inv.invoiceNumber}</DialogTitle>
                <DialogDescription>
                  Dicetak pada Invoice Resmi PKP dan direkap di Laporan Rekonsiliasi PPN.
                </DialogDescription>
              </DialogHeader>
              <form
                className="flex flex-col flex-1 min-h-0"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await onUpdateInvoiceTaxNumber(taxModalInv.inv.id, taxModalInv.taxNo);
                  if (ok) setTaxModalInv(null);
                }}
              >
                <DialogBody>
                  <div className="space-y-1.5">
                    <Label htmlFor="tax-invoice-number">No. Seri Faktur Pajak (e-Faktur)</Label>
                    <Input
                      id="tax-invoice-number"
                      placeholder="010.004-26.00000123"
                      value={taxModalInv.taxNo}
                      onChange={(e) =>
                        setTaxModalInv((prev) => (prev ? { ...prev, taxNo: e.target.value } : null))
                      }
                    />
                  </div>
                </DialogBody>
                <DialogFooter className="sm:justify-end">
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                    <Button type="button" variant="outline" onClick={() => setTaxModalInv(null)}>
                      Batal
                    </Button>
                    <Button type="submit" variant="accent">
                      Simpan No. Faktur Pajak
                    </Button>
                  </div>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* RIWAYAT PEMBAYARAN & CETAK KWITANSI PDF */}
      <Dialog open={!!receiptModalInv} onOpenChange={(open) => !open && setReceiptModalInv(null)}>
        <DialogContent size="md" structured>
          {receiptModalInv && (
            <>
              <DialogHeader structured>
                <DialogTitle>Kwitansi Pembayaran — {receiptModalInv.invoiceNumber}</DialogTitle>
                <DialogDescription>
                  {receiptModalInv.counterpartyName} · Total Tagihan{' '}
                  <strong className="font-mono">
                    {formatCurrency(receiptModalInv.totalAmount, receiptModalInv.currency)}
                  </strong>
                </DialogDescription>
              </DialogHeader>
              <DialogBody>
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {(receiptModalInv.payments || []).length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada pembayaran tercatat.</p>
                  ) : (
                    (receiptModalInv.payments || []).map((pm) => (
                      <div
                        key={pm.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {pm.paymentMethod} · Ref: <span className="font-mono">{pm.referenceNo || '-'}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Tanggal {(pm.paidAt || '').slice(0, 10)} · Nominal{' '}
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                              {formatCurrency(pm.amount, pm.currency)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onOpenPrintPreview(
                                buildPaymentReceiptPrintDoc(receiptModalInv, pm, companySettings),
                                () => exportPaymentReceiptPdf(receiptModalInv, pm, companySettings)
                              )
                            }
                          >
                            <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                            Cetak Preview
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </DialogBody>
              <DialogFooter className="sm:justify-end">
                <Button type="button" variant="outline" onClick={() => setReceiptModalInv(null)} className="sm:ml-auto">
                  Tutup
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* IMPORT MUTASI BANK CSV & REKONSILIASI AR/AP */}
      <Dialog
        open={bankImportOpen}
        onOpenChange={(open) => {
          if (!open) setBankImportOpen(false);
        }}
      >
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>Import Mutasi Bank (CSV) &amp; Rekonsiliasi AR/AP</DialogTitle>
            <DialogDescription>
              Unggah file mutasi rekening (BCA / Mandiri / BNI format CSV) untuk pencocokan semi-otomatis dengan tagihan AR/AP terbuka.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div className="space-y-1.5">
                <Label htmlFor="bank-csv-file">Pilih File Mutasi (.csv)</Label>
                <Input
                  id="bank-csv-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const txt = await file.text();
                    setBankCsvText(txt);
                    const autoIds = matchBankTransactionsToInvoices(
                      parseBankStatementCsv(txt),
                      allInvoices
                    )
                      .filter((m) => m.matchedInvoice)
                      .map((m) => m.bankRow.id);
                    setSelectedBankRowIds(autoIds);
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bank-coa-select">Akun Kas / Bank Penerima</Label>
                <NativeSelect
                  id="bank-coa-select"
                  value={bankCashAccountId}
                  onChange={(e) => setBankCashAccountId(e.target.value)}
                >
                  {(cashBankAccounts.length > 0 ? cashBankAccounts : sortedAccounts.filter((a) => a.active)).map(
                    (acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </option>
                    )
                  )}
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="bank-csv-textarea">Atau Tempel Data CSV Mutasi Bank</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const openInv = allInvoices.find((i) => i.balanceDue > 0);
                    const sampleInvNo = openInv ? openInv.invoiceNumber : 'INV-AR-2026-0001';
                    const sampleDir = openInv?.ledgerType === 'AP' ? 'DB' : 'CR';
                    const sampleAmt = openInv ? Math.round(openInv.balanceDue) : 25000000;
                    const sample = [
                      'Tanggal,Keterangan,Type,Nominal',
                      `${new Date().toISOString().slice(0, 10)},TRSF PEMBAYARAN ${sampleInvNo},${sampleDir},${sampleAmt}`,
                    ].join('\n');
                    setBankCsvText(sample);
                    const autoIds = matchBankTransactionsToInvoices(
                      parseBankStatementCsv(sample),
                      allInvoices
                    )
                      .filter((m) => m.matchedInvoice)
                      .map((m) => m.bankRow.id);
                    setSelectedBankRowIds(autoIds);
                  }}
                >
                  Muat Contoh Mutasi
                </Button>
              </div>
              <Textarea
                id="bank-csv-textarea"
                rows={4}
                value={bankCsvText}
                onChange={(e) => {
                  const val = e.target.value;
                  setBankCsvText(val);
                  const autoIds = matchBankTransactionsToInvoices(
                    parseBankStatementCsv(val),
                    allInvoices
                  )
                    .filter((m) => m.matchedInvoice)
                    .map((m) => m.bankRow.id);
                  setSelectedBankRowIds(autoIds);
                }}
                placeholder="Tanggal,Keterangan,Type,Nominal&#10;2026-11-28,TRSF E-BANKING INV-AR-2026-0001,CR,12500000"
                className="font-mono text-xs"
              />
            </div>

            {bankMatches.length > 0 && (
              <div className="border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-hidden">
                <div className="bg-slate-50 dark:bg-white/[0.03] px-3.5 py-2 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                  <span>Hasil Pencocokan Semi-Otomatis ({bankMatches.length} transaksi)</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {bankMatches.filter((m) => m.matchedInvoice).length} cocok
                  </span>
                </div>
                <div className="max-h-60 overflow-auto divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {bankMatches.map((m) => {
                    const checked = selectedBankRowIds.includes(m.bankRow.id);
                    const inv = m.matchedInvoice;
                    return (
                      <div key={m.bankRow.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={!inv}
                            checked={checked && Boolean(inv)}
                            onChange={() => {
                              setSelectedBankRowIds((prev) =>
                                prev.includes(m.bankRow.id)
                                  ? prev.filter((id) => id !== m.bankRow.id)
                                  : [...prev, m.bankRow.id]
                              );
                            }}
                            aria-label={`Pilih mutasi ${m.bankRow.description}`}
                            className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-white/[0.14]"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#0B1B3A] dark:text-slate-100 truncate">
                              {m.bankRow.description}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {m.bankRow.date} · {m.bankRow.direction === 'CR' ? 'Kredit Masuk (AR)' : 'Debit Keluar (AP)'} ·{' '}
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {formatCurrency(m.bankRow.amount, 'IDR')}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {inv ? (
                            <div className="text-right">
                              <div className="font-mono font-semibold text-[#1B5E99] dark:text-sky-400">
                                {inv.invoiceNumber}
                              </div>
                              <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                {m.matchConfidence === 'exact_ref' ? 'Cocok No. Invoice' : 'Cocok Nominal'}
                              </div>
                            </div>
                          ) : (
                            <StatusLabel status="Tidak Cocok" tone="neutral" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={bankPostingBusy}
              onClick={() => setBankImportOpen(false)}
            >
              Tutup
            </Button>
            <Button
              type="button"
              variant="accent"
              disabled={bankPostingBusy || selectedBankRowIds.length === 0}
              onClick={async () => {
                const chosenAcc =
                  cashBankAccounts.find((a) => a.id === bankCashAccountId) ||
                  cashBankAccounts[0] ||
                  sortedAccounts.find((a) => a.active);
                const toPost = bankMatches.filter(
                  (m) => m.matchedInvoice && selectedBankRowIds.includes(m.bankRow.id)
                );
                if (toPost.length === 0) return;
                setBankPostingBusy(true);
                let okCount = 0;
                try {
                  for (const m of toPost) {
                    const inv = m.matchedInvoice!;
                    const payAmt = Math.min(m.bankRow.amount, inv.balanceDue);
                    if (payAmt <= 0) continue;
                    const ok = await onRecordInvoicePayment(inv.id, {
                      amount: payAmt,
                      paymentMethod: chosenAcc
                        ? `Transfer Bank · ${chosenAcc.code} ${chosenAcc.name}`
                        : 'Transfer Bank',
                      cashBankAccountId: chosenAcc?.id,
                      referenceNo: m.bankRow.referenceHint || `MUTASI-${m.bankRow.date}`,
                      notes: m.bankRow.description,
                    });
                    if (ok) okCount += 1;
                  }
                  if (okCount > 0) {
                    toast.success(`${okCount} pembayaran invoice dari mutasi bank berhasil diposting.`);
                    setBankImportOpen(false);
                    setBankCsvText('');
                    setSelectedBankRowIds([]);
                  }
                } finally {
                  setBankPostingBusy(false);
                }
              }}
            >
              {bankPostingBusy
                ? 'Memposting...'
                : `Posting Pembayaran Terpilih (${selectedBankRowIds.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TabsContent>
  );
}
