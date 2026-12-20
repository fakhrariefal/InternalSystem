import { Copy, Download, Plus, Printer, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { toast } from 'sonner';
import { OrderTermsFormSection } from '../../../components/OrderTermsFormSection';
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
  Textarea,
} from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import type { useServerPaginatedCollection } from '../../../hooks/useServerPaginatedCollection';
import type { GlobalSearchEntityType, TablePeriodPreset } from '../../../models/erpUpgrades';
import { formatCurrency, resolveEffectiveUnitPrice } from '../../../models/erpLogic';
import {
  computeValidityPeriodLabel,
  getDefaultQuotationOpeningText,
  getDefaultQuotationTerms,
  getDefaultSalesDeliveryLocation,
  mapCustomerToPaymentTerm,
} from '../../../models/orderTerms';
import {
  buildSalesQuotationPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  CompanySettings,
  CurrencyCode,
  Customer,
  PaymentTermOption,
  Product,
  QuotationStatus,
  SalesQuotation,
  Warehouse,
} from '../../../models/types';
import { exportSalesQuotationPdf } from '../../../services/exportService';
import type { DraftOrderRow, SalesConfirmItemDeletePayload } from './salesShared';
import { getQuotationTone, sanitizeDigits } from './salesShared';

export interface SalesQuotationTabProps {
  canCreate: boolean;
  canQuotation: boolean;
  canDelete: boolean;
  customers: Customer[];
  warehouses: Warehouse[];
  products: Product[];
  settings: CompanySettings;
  rate: number;
  companyIsPkp: boolean;
  effectiveTaxRate: number;
  qtPeriod: TablePeriodPreset;
  onQtPeriodChange: (period: TablePeriodPreset) => void;
  filteredQts: SalesQuotation[];
  pagedQts: ReturnType<typeof useServerPaginatedCollection<SalesQuotation>>;
  qtSelection: ReturnType<typeof useBulkSelection>;
  selectedDraftQtIds: string[];
  selectedRejectableQtIds: string[];
  onQtPageChange: (page: number) => void;
  onQtPageSizeChange: (size: number) => void;
  onExportSelectedQts: () => void;
  onOpenQuotationModal: () => void;
  onOpenDetailDrawer: (target: { entityType: GlobalSearchEntityType; id: string }) => void;
  onCloneDraft: (kind: 'quotation', id: string) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
  onUpdateQuotationStatus: (id: string, status: QuotationStatus) => Promise<unknown>;
  onBulkUpdateQuotationStatuses: (ids: string[], status: QuotationStatus) => Promise<unknown>;
  onConvertQuotationToSo: (id: string) => Promise<unknown>;
  onDeleteSalesQuotation: (id: string) => Promise<unknown>;
  onBulkDeleteQuotations: (ids: string[]) => Promise<unknown>;
  onRequestItemDelete: (payload: SalesConfirmItemDeletePayload) => void;
  // Quotation modal state
  qtOpen: boolean;
  setQtOpen: Dispatch<SetStateAction<boolean>>;
  isSubmittingQt: boolean;
  setIsSubmittingQt: Dispatch<SetStateAction<boolean>>;
  qtCustomerId: string;
  setQtCustomerId: Dispatch<SetStateAction<string>>;
  qtWarehouseId: string;
  setQtWarehouseId: Dispatch<SetStateAction<string>>;
  qtCurrency: CurrencyCode;
  setQtCurrency: Dispatch<SetStateAction<CurrencyCode>>;
  qtValidUntil: string;
  setQtValidUntil: Dispatch<SetStateAction<string>>;
  qtNotes: string;
  setQtNotes: Dispatch<SetStateAction<string>>;
  qtPaymentTerm: PaymentTermOption;
  setQtPaymentTerm: Dispatch<SetStateAction<PaymentTermOption>>;
  qtPaymentTermCustom: string;
  setQtPaymentTermCustom: Dispatch<SetStateAction<string>>;
  qtIncoterm: string;
  setQtIncoterm: Dispatch<SetStateAction<string>>;
  qtDeliveryLocation: string;
  setQtDeliveryLocation: Dispatch<SetStateAction<string>>;
  qtValidityPeriod: string;
  setQtValidityPeriod: Dispatch<SetStateAction<string>>;
  qtLeadTime: string;
  setQtLeadTime: Dispatch<SetStateAction<string>>;
  qtTerms: string;
  setQtTerms: Dispatch<SetStateAction<string>>;
  qtOpeningText: string;
  setQtOpeningText: Dispatch<SetStateAction<string>>;
  qtItems: DraftOrderRow[];
  setQtItems: Dispatch<SetStateAction<DraftOrderRow[]>>;
  effectiveQtCustomerId: string;
  effectiveQtWarehouseId: string;
  qtTotals: { subtotal: number; taxAmount: number; totalAmount: number };
  applyContractPricesToItems: (
    items: DraftOrderRow[],
    targetCustomerId: string,
    targetCurr: CurrencyCode
  ) => DraftOrderRow[];
  buildManualServiceRow: () => DraftOrderRow;
  onSaveSalesQuotation: (payload: {
    isNew: boolean;
    customerId: string;
    warehouseId: string;
    currency: CurrencyCode;
    validUntil: string;
    notes: string;
    paymentTerm: PaymentTermOption;
    paymentTermCustom: string;
    incoterm: string;
    deliveryLocation: string;
    validityPeriod: string;
    leadTime: string;
    termsAndConditions: string;
    openingText: string;
    items: DraftOrderRow[];
    sendImmediately: boolean;
  }) => Promise<boolean>;
}

export function SalesQuotationTab({
  canCreate,
  canQuotation,
  canDelete,
  customers,
  warehouses,
  products,
  settings,
  rate,
  companyIsPkp,
  effectiveTaxRate,
  qtPeriod,
  onQtPeriodChange,
  filteredQts,
  pagedQts,
  qtSelection,
  selectedDraftQtIds,
  selectedRejectableQtIds,
  onQtPageChange,
  onQtPageSizeChange,
  onExportSelectedQts,
  onOpenQuotationModal,
  onOpenDetailDrawer,
  onCloneDraft,
  onOpenPrintPreview,
  onUpdateQuotationStatus,
  onBulkUpdateQuotationStatuses,
  onConvertQuotationToSo,
  onDeleteSalesQuotation,
  onBulkDeleteQuotations,
  onRequestItemDelete,
  qtOpen,
  setQtOpen,
  isSubmittingQt,
  setIsSubmittingQt,
  qtCustomerId,
  setQtCustomerId,
  qtWarehouseId,
  setQtWarehouseId,
  qtCurrency,
  setQtCurrency,
  qtValidUntil,
  setQtValidUntil,
  qtNotes,
  setQtNotes,
  qtPaymentTerm,
  setQtPaymentTerm,
  qtPaymentTermCustom,
  setQtPaymentTermCustom,
  qtIncoterm,
  setQtIncoterm,
  qtDeliveryLocation,
  setQtDeliveryLocation,
  qtValidityPeriod,
  setQtValidityPeriod,
  qtLeadTime,
  setQtLeadTime,
  qtTerms,
  setQtTerms,
  qtOpeningText,
  setQtOpeningText,
  qtItems,
  setQtItems,
  effectiveQtCustomerId,
  effectiveQtWarehouseId,
  qtTotals,
  applyContractPricesToItems,
  buildManualServiceRow,
  onSaveSalesQuotation,
}: SalesQuotationTabProps) {
  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5">
        <div>
          <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
            Penawaran Harga Resmi (Sales Quotation)
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Terapkan harga kontrak buyer otomatis, ekspor PDF dengan QR verifikasi, dan konversi 1
            klik menjadi Sales Order.
          </div>
        </div>
        {canQuotation && (
          <Button
            type="button"
            variant="accent"
            size="sm"
            onClick={onOpenQuotationModal}
            className="w-full sm:w-auto shrink-0"
          >
            <Plus className="h-4 w-4" />
            Buat Quotation
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodFilterChips value={qtPeriod} onChange={onQtPeriodChange} />
        <DensityToggleButton />
      </div>

      {filteredQts.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={qtSelection.allVisibleSelected}
              indeterminate={qtSelection.someVisibleSelected}
              onChange={qtSelection.toggleAllVisible}
              ariaLabel="Pilih semua Sales Quotation"
            />
            <span>Pilih Semua ({filteredQts.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={qtSelection.selectedCount}
        itemLabel="Quotation"
        onClear={qtSelection.clearSelection}
        actions={[
          {
            id: 'export-qt-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedQts,
          },
          ...(canQuotation && selectedDraftQtIds.length > 0
            ? [
                {
                  id: 'send-qt-bulk',
                  label: `Tandai Sent (${selectedDraftQtIds.length})`,
                  variant: 'outline' as const,
                  onClick: async () => {
                    await onBulkUpdateQuotationStatuses(selectedDraftQtIds, 'Sent');
                    qtSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canQuotation && selectedRejectableQtIds.length > 0
            ? [
                {
                  id: 'reject-qt-bulk',
                  label: `Tandai Rejected (${selectedRejectableQtIds.length})`,
                  variant: 'outline' as const,
                  onClick: async () => {
                    await onBulkUpdateQuotationStatuses(selectedRejectableQtIds, 'Rejected');
                    qtSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canDelete
            ? [
                {
                  id: 'delete-qt-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${qtSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteQuotations(Array.from(qtSelection.selectedIds));
                    qtSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedQts.items.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data penawaran harga (Quotation).
            </CardContent>
          </Card>
        ) : (
          pagedQts.items.map((qt) => (
            <Card
              key={`m_qt_${qt.id}`}
              className={qtSelection.isSelected(qt.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
            >
              <CardContent className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <SelectCheckbox
                      checked={qtSelection.isSelected(qt.id)}
                      onChange={() => qtSelection.toggleOne(qt.id)}
                      ariaLabel={`Pilih Quotation ${qt.quotationNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                        {qt.quotationNumber}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Berlaku s/d {qt.validUntil}
                      </div>
                    </div>
                  </div>
                  <StatusLabel status={qt.status} tone={getQuotationTone(qt.status)} />
                </div>
                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{qt.customerName}</div>
                <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                  <span className="text-slate-500 dark:text-slate-400">{qt.items.length} item</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(qt.totalAmount, qt.currency)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Alur quotation ${qt.quotationNumber}`}
                    onClick={() =>
                      onOpenDetailDrawer({ entityType: 'sales_quotation', id: qt.id })
                    }
                  >
                    Alur
                  </Button>
                  {canQuotation && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Duplikat quotation ${qt.quotationNumber}`}
                      onClick={() => onCloneDraft('quotation', qt.id)}
                    >
                      <Copy className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                      Duplikat
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Cetak Preview Quotation ${qt.quotationNumber}`}
                    onClick={() => {
                      const cust = customers.find((c) => c.id === qt.customerId);
                      const wh = warehouses.find((w) => w.id === qt.warehouseId);
                      onOpenPrintPreview(
                        buildSalesQuotationPrintDoc(qt, settings, cust, wh),
                        () => exportSalesQuotationPdf(qt, settings, cust, wh)
                      );
                    }}
                  >
                    <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                    Cetak
                  </Button>
                  {canQuotation && qt.status === 'Draft' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void onUpdateQuotationStatus(qt.id, 'Sent')}
                    >
                      Tandai Sent
                    </Button>
                  )}
                  {canQuotation && qt.status === 'Sent' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void onUpdateQuotationStatus(qt.id, 'Accepted')}
                    >
                      Accept
                    </Button>
                  )}
                  {canCreate && qt.status !== 'Converted' && qt.status !== 'Rejected' && (
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={() => void onConvertQuotationToSo(qt.id)}
                    >
                      Konversi ke SO
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus quotation ${qt.quotationNumber}`}
                      onClick={() =>
                        onRequestItemDelete({
                          title: 'Hapus Sales Quotation?',
                          description: 'Dokumen penawaran harga ini akan dihapus permanen.',
                          detail: `${qt.quotationNumber} · ${qt.customerName} (${qt.status})`,
                          onConfirm: async () => {
                            await onDeleteSalesQuotation(qt.id);
                          },
                        })
                      }
                      className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 ml-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <div className="md:hidden">
        <TablePaginationBar
          totalItems={pagedQts.totalItems}
          currentPage={pagedQts.currentPage}
          totalPages={pagedQts.totalPages}
          pageSize={pagedQts.pageSize}
          startIndex={pagedQts.startIndex}
          endIndex={pagedQts.endIndex}
          onPageChange={onQtPageChange}
          onPageSizeChange={onQtPageSizeChange}
        />
      </div>

      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={qtSelection.allVisibleSelected}
                    indeterminate={qtSelection.someVisibleSelected}
                    onChange={qtSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Sales Quotation"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">No. Quotation</th>
                <th className="py-3 px-3 font-semibold">Buyer / Customer</th>
                <th className="py-3 px-3 font-semibold">Gudang</th>
                <th className="py-3 px-3 font-semibold">Berlaku s/d</th>
                <th className="py-3 px-3 font-semibold text-right">Total</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {pagedQts.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada data Quotation.
                  </td>
                </tr>
              ) : (
                pagedQts.items.map((qt) => (
                  <tr
                    key={qt.id}
                    className={
                      qtSelection.isSelected(qt.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                    }
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <SelectCheckbox
                        checked={qtSelection.isSelected(qt.id)}
                        onChange={() => qtSelection.toggleOne(qt.id)}
                        ariaLabel={`Pilih Quotation ${qt.quotationNumber}`}
                      />
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {qt.quotationNumber}
                      </div>
                      {qt.convertedSoNumber && (
                        <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                          → {qt.convertedSoNumber}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">{qt.customerName}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{qt.warehouseName}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {qt.validUntil}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(qt.totalAmount, qt.currency)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusLabel status={qt.status} tone={getQuotationTone(qt.status)} />
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Alur quotation ${qt.quotationNumber}`}
                        onClick={() =>
                          onOpenDetailDrawer({ entityType: 'sales_quotation', id: qt.id })
                        }
                      >
                        Alur
                      </Button>
                      {canQuotation && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Duplikat quotation ${qt.quotationNumber}`}
                          onClick={() => onCloneDraft('quotation', qt.id)}
                        >
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Cetak Preview Quotation ${qt.quotationNumber}`}
                        onClick={() => {
                          const cust = customers.find((c) => c.id === qt.customerId);
                          const wh = warehouses.find((w) => w.id === qt.warehouseId);
                          onOpenPrintPreview(
                            buildSalesQuotationPrintDoc(qt, settings, cust, wh),
                            () => exportSalesQuotationPdf(qt, settings, cust, wh)
                          );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                        Cetak
                      </Button>
                      {canQuotation && qt.status === 'Draft' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void onUpdateQuotationStatus(qt.id, 'Sent')}
                        >
                          Sent
                        </Button>
                      )}
                      {canQuotation && qt.status === 'Sent' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void onUpdateQuotationStatus(qt.id, 'Accepted')}
                        >
                          Accept
                        </Button>
                      )}
                      {canCreate && qt.status !== 'Converted' && qt.status !== 'Rejected' && (
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          onClick={() => void onConvertQuotationToSo(qt.id)}
                        >
                          Konversi ke SO
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus quotation ${qt.quotationNumber}`}
                          onClick={() =>
                            onRequestItemDelete({
                              title: 'Hapus Sales Quotation?',
                              description: 'Dokumen penawaran harga ini akan dihapus permanen.',
                              detail: `${qt.quotationNumber} · ${qt.customerName} (${qt.status})`,
                              onConfirm: async () => {
                                await onDeleteSalesQuotation(qt.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedQts.totalItems}
            currentPage={pagedQts.currentPage}
            totalPages={pagedQts.totalPages}
            pageSize={pagedQts.pageSize}
            startIndex={pagedQts.startIndex}
            endIndex={pagedQts.endIndex}
            onPageChange={onQtPageChange}
            onPageSizeChange={onQtPageSizeChange}
          />
        </div>
      </Card>

      {/* CREATE QUOTATION MODAL */}
      <Dialog open={qtOpen} onOpenChange={setQtOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>Buat Penawaran Harga (Sales Quotation)</DialogTitle>
            <DialogDescription>
              Harga kontrak khusus buyer otomatis diterapkan bila berlaku. Tambahkan produk atau jasa
              manual.
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              if (isSubmittingQt) return;
              const finalCusId = effectiveQtCustomerId;
              const finalWhId = effectiveQtWarehouseId;
              if (!finalCusId || !finalWhId) {
                toast.error('Data Customer atau Gudang sumber belum tersedia.');
                return;
              }
              if (!qtValidUntil.trim()) {
                toast.error('Tanggal Berlaku Hingga wajib diisi.');
                return;
              }
              if (qtItems.length === 0) {
                toast.error('Minimal 1 item penawaran wajib diisi.');
                return;
              }
              const invalidManualIdx = qtItems.findIndex(
                (it) =>
                  (it.isManualService ||
                    (it.isService && !products.some((p) => p.id === it.productId))) &&
                  !(it.productName || '').trim()
              );
              if (invalidManualIdx >= 0) {
                toast.error(`Nama jasa pada baris ke-${invalidManualIdx + 1} wajib diisi.`);
                return;
              }
              const invalidQtyIdx = qtItems.findIndex((it) => !it.qty || it.qty <= 0);
              if (invalidQtyIdx >= 0) {
                toast.error(
                  `Kuantitas penawaran pada baris ke-${invalidQtyIdx + 1} harus lebih dari 0.`
                );
                return;
              }
              const cus = customers.find((c) => c.id === finalCusId);
              const wh = warehouses.find((w) => w.id === finalWhId);
              const finalDeliveryLoc =
                qtDeliveryLocation.trim() ||
                getDefaultSalesDeliveryLocation(qtIncoterm, cus, wh);

              setIsSubmittingQt(true);
              try {
                const ok = await onSaveSalesQuotation({
                  isNew: true,
                  customerId: finalCusId,
                  warehouseId: finalWhId,
                  currency: qtCurrency,
                  validUntil: qtValidUntil,
                  notes: qtNotes,
                  paymentTerm: qtPaymentTerm,
                  paymentTermCustom: qtPaymentTermCustom,
                  incoterm: qtIncoterm,
                  deliveryLocation: finalDeliveryLoc,
                  validityPeriod: qtValidityPeriod,
                  leadTime: qtLeadTime,
                  termsAndConditions: qtTerms,
                  openingText: qtOpeningText,
                  items: qtItems,
                  sendImmediately: true,
                });
                if (ok) setQtOpen(false);
              } finally {
                setIsSubmittingQt(false);
              }
            }}
          >
            <DialogBody>
              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Informasi Penawaran
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="qt-cus">Buyer / Customer</Label>
                    <NativeSelect
                      id="qt-cus"
                      value={qtCustomerId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setQtCustomerId(cid);
                        setQtItems((prev) => applyContractPricesToItems(prev, cid, qtCurrency));
                        const cus = customers.find((c) => c.id === cid);
                        const wh = warehouses.find((w) => w.id === qtWarehouseId);
                        if (cus) {
                          const mapped = mapCustomerToPaymentTerm(cus);
                          setQtPaymentTerm(mapped.paymentTerm);
                          setQtPaymentTermCustom(mapped.paymentTermCustom);
                          setQtDeliveryLocation(
                            getDefaultSalesDeliveryLocation(qtIncoterm, cus, wh)
                          );
                        }
                      }}
                    >
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="qt-wh">Gudang Sumber</Label>
                    <NativeSelect
                      id="qt-wh"
                      value={qtWarehouseId}
                      onChange={(e) => {
                        const nextWhId = e.target.value;
                        setQtWarehouseId(nextWhId);
                        if (qtIncoterm.startsWith('EXW')) {
                          const cus = customers.find((c) => c.id === qtCustomerId);
                          const wh = warehouses.find((w) => w.id === nextWhId);
                          setQtDeliveryLocation(
                            getDefaultSalesDeliveryLocation(qtIncoterm, cus, wh)
                          );
                        }
                      }}
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
                    <Label htmlFor="qt-curr">Mata Uang</Label>
                    <NativeSelect
                      id="qt-curr"
                      value={qtCurrency}
                      onChange={(e) => {
                        const nextCurr = e.target.value as CurrencyCode;
                        setQtCurrency(nextCurr);
                        setQtItems((prev) =>
                          applyContractPricesToItems(prev, qtCustomerId, nextCurr)
                        );
                      }}
                    >
                      <option value="IDR">IDR (Rupiah)</option>
                      <option value="USD">USD (Dollar)</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
                    <Label htmlFor="qt-valid">Berlaku Hingga</Label>
                    <Input
                      id="qt-valid"
                      type="date"
                      required
                      value={qtValidUntil}
                      onChange={(e) => {
                        const nextValid = e.target.value;
                        setQtValidUntil(nextValid);
                        const todayIso = new Date().toISOString().slice(0, 10);
                        setQtValidityPeriod(computeValidityPeriodLabel(todayIso, nextValid));
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="qt-opening">Kalimat Pembuka Surat Penawaran</Label>
                  <button
                    type="button"
                    onClick={() =>
                      setQtOpeningText(getDefaultQuotationOpeningText(settings.companyName))
                    }
                    className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>
                <Textarea
                  id="qt-opening"
                  rows={3}
                  maxLength={1000}
                  placeholder="Dengan hormat, bersama surat ini kami menyampaikan penawaran harga resmi..."
                  value={qtOpeningText}
                  onChange={(e) => setQtOpeningText(e.target.value)}
                  className="text-xs leading-relaxed"
                />
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Item Penawaran &amp; Jasa ({qtItems.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setQtItems((prev) => [...prev, buildManualServiceRow()])}
                      className="border-[#BFD9EF] dark:border-sky-400/25 text-[#154C7E] dark:text-sky-300 hover:bg-[#EBF3FA] dark:hover:bg-sky-500/20"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Service
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const p = products[0];
                        if (!p) return;
                        const cus = customers.find((c) => c.id === qtCustomerId);
                        const res = resolveEffectiveUnitPrice(cus, p, 1, qtCurrency, rate);
                        setQtItems((prev) => [
                          ...prev,
                          {
                            productId: p.id,
                            qty: 1,
                            unitPrice: res.unitPrice,
                            isService: Boolean(p.isService),
                            isManualService: false,
                            productName: p.name,
                            sku: p.sku,
                            uomCode: p.uomCode,
                          },
                        ]);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Produk
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden bg-white dark:bg-[#111827]">
                  <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_88px_148px_132px_36px] gap-2.5 px-3.5 py-2.5 bg-slate-50/90 dark:bg-white/[0.04] border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <div>Produk / Jasa Manual</div>
                    <div className="text-right">Qty</div>
                    <div className="text-right">Harga ({qtCurrency})</div>
                    <div className="text-right">Subtotal</div>
                    <div />
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {qtItems.map((row, idx) => {
                      const prod = products.find((p) => p.id === row.productId);
                      const isManualSvc = Boolean(row.isManualService || (row.isService && !prod));
                      const isSvc = Boolean(row.isService || prod?.isService);
                      const lineTotal = (row.qty || 0) * (row.unitPrice || 0);
                      return (
                        <div
                          key={row.productId && isManualSvc ? row.productId : `qt_it_${idx}`}
                          className="p-3.5 md:py-3 md:px-3.5 grid grid-cols-12 md:grid-cols-[minmax(0,1fr)_88px_148px_132px_36px] gap-2.5 items-start"
                        >
                          <div className="col-span-12 md:col-span-1 space-y-1">
                            <div className="flex items-center justify-between md:hidden">
                              <Label className="text-[11px] text-slate-500 dark:text-slate-400">
                                {isManualSvc ? `Service #${idx + 1}` : `Produk #${idx + 1}`}
                              </Label>
                              {qtItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQtItems((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-xs font-medium text-red-600 dark:text-rose-400 hover:underline cursor-pointer"
                                >
                                  Hapus
                                </button>
                              )}
                            </div>

                            {isManualSvc ? (
                              <Input
                                required
                                placeholder="Ketik nama jasa (misal: Jasa pengiriman, angkut, packing)"
                                value={row.productName || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQtItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, productName: val } : it
                                    )
                                  );
                                }}
                              />
                            ) : (
                              <NativeSelect
                                value={row.productId}
                                onChange={(e) => {
                                  const pid = e.target.value;
                                  const foundProd = products.find((p) => p.id === pid);
                                  const cus = customers.find((c) => c.id === qtCustomerId);
                                  const res =
                                    foundProd && !foundProd.isService
                                      ? resolveEffectiveUnitPrice(
                                          cus,
                                          foundProd,
                                          row.qty || 1,
                                          qtCurrency,
                                          rate
                                        )
                                      : undefined;
                                  setQtItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? {
                                            ...it,
                                            productId: pid,
                                            isService: Boolean(foundProd?.isService),
                                            isManualService: false,
                                            productName: foundProd?.name,
                                            sku: foundProd?.sku,
                                            uomCode: foundProd?.uomCode,
                                            unitPrice:
                                              res?.unitPrice ??
                                              foundProd?.sellPrice ??
                                              it.unitPrice,
                                          }
                                        : it
                                    )
                                  );
                                }}
                              >
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.sku} — {p.name}{' '}
                                    {p.isService ? '[Service / Non-Stok]' : ''}
                                  </option>
                                ))}
                              </NativeSelect>
                            )}

                            {isSvc && (
                              <div className="text-[11px] text-[#154C7E] dark:text-sky-300 font-medium pl-0.5">
                                Service / Non-Stok · Tidak memengaruhi stok &amp; HPP
                              </div>
                            )}
                          </div>

                          <div className="col-span-4 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">Qty</Label>
                            <Input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={row.qty === 0 ? '' : String(row.qty)}
                              onChange={(e) => {
                                const clean = sanitizeDigits(e.target.value);
                                const nextQty = clean ? Number(clean) : 0;
                                const cus = customers.find((c) => c.id === qtCustomerId);
                                const res =
                                  prod && !isSvc
                                    ? resolveEffectiveUnitPrice(
                                        cus,
                                        prod,
                                        Math.max(1, nextQty),
                                        qtCurrency,
                                        rate
                                      )
                                    : undefined;
                                setQtItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          qty: nextQty,
                                          unitPrice: res?.isContractPrice
                                            ? res.unitPrice
                                            : it.unitPrice,
                                        }
                                      : it
                                  )
                                );
                              }}
                              className="text-right font-mono tabular-nums"
                            />
                          </div>

                          <div className="col-span-8 md:col-span-1 space-y-1">
                            <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">
                              {isSvc ? `Biaya (${qtCurrency})` : `Harga (${qtCurrency})`}
                            </Label>
                            <Input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={row.unitPrice === 0 ? '' : String(row.unitPrice)}
                              onChange={(e) => {
                                const clean = sanitizeDigits(e.target.value);
                                setQtItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? { ...it, unitPrice: clean ? Number(clean) : 0 }
                                      : it
                                  )
                                );
                              }}
                              className="text-right font-mono tabular-nums"
                            />
                          </div>

                          <div className="col-span-12 md:col-span-1 flex items-center justify-between md:justify-end md:min-h-[40px] pt-1 md:pt-0 text-xs font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                            <span className="text-slate-500 dark:text-slate-400 font-sans font-normal md:hidden">
                              Subtotal
                            </span>
                            <span>{formatCurrency(lineTotal, qtCurrency)}</span>
                          </div>

                          <div className="hidden md:flex items-center justify-center md:min-h-[40px]">
                            {qtItems.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus item quotation ${idx + 1}`}
                                onClick={() =>
                                  setQtItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="h-8 w-8 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                <Label htmlFor="qt-notes">Catatan Tambahan Penawaran (Opsional)</Label>
                <Textarea
                  id="qt-notes"
                  placeholder="Catatan tambahan khusus penawaran untuk buyer..."
                  value={qtNotes}
                  onChange={(e) => setQtNotes(e.target.value)}
                  className="min-h-[64px]"
                />
              </div>

              {/* Footer Left (Terms & Conditions + Validity Period + Lead Time) + Right (Ringkasan Total) */}
              <OrderTermsFormSection
                idPrefix="qt"
                docType="QUOTATION"
                paymentTerm={qtPaymentTerm}
                onPaymentTermChange={(term) => {
                  setQtPaymentTerm(term);
                  if (term !== 'Custom') setQtPaymentTermCustom('');
                }}
                paymentTermCustom={qtPaymentTermCustom}
                onPaymentTermCustomChange={setQtPaymentTermCustom}
                incoterm={qtIncoterm}
                onIncotermChange={(nextInc) => {
                  setQtIncoterm(nextInc);
                  const cus = customers.find((c) => c.id === qtCustomerId);
                  const wh = warehouses.find((w) => w.id === qtWarehouseId);
                  setQtDeliveryLocation(getDefaultSalesDeliveryLocation(nextInc, cus, wh));
                }}
                deliveryLocation={qtDeliveryLocation}
                onDeliveryLocationChange={setQtDeliveryLocation}
                validityPeriod={qtValidityPeriod}
                onValidityPeriodChange={setQtValidityPeriod}
                leadTime={qtLeadTime}
                onLeadTimeChange={setQtLeadTime}
                termsAndConditions={qtTerms}
                onTermsAndConditionsChange={setQtTerms}
                sourceBadge="Penawaran B2B Standar"
                onResetDefaultTerms={() => setQtTerms(getDefaultQuotationTerms())}
                currency={qtCurrency}
                subtotal={qtTotals.subtotal}
                taxAmount={qtTotals.taxAmount}
                totalAmount={qtTotals.totalAmount}
                companyIsPkp={companyIsPkp}
                effectiveTaxRate={effectiveTaxRate}
              />
            </DialogBody>

            <DialogFooter>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  Subtotal:{' '}
                  <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(qtTotals.subtotal, qtCurrency)}
                  </strong>
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  {companyIsPkp ? `PPN (${effectiveTaxRate}%)` : 'PPN (Non-PKP · 0%)'}:{' '}
                  <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(qtTotals.taxAmount, qtCurrency)}
                  </strong>
                </span>
                <span className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums">
                  Total: {formatCurrency(qtTotals.totalAmount, qtCurrency)}
                </span>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 shrink-0">
                <Button type="button" variant="outline" onClick={() => setQtOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent" disabled={isSubmittingQt}>
                  {isSubmittingQt ? 'Menyimpan...' : 'Simpan & Terbitkan Quotation'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
