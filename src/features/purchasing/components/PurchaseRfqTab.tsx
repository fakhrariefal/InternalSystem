import { Award, Download, GitCompare, Plus, Printer, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
import { convertToIdr, formatCurrency } from '../../../models/erpLogic';
import { getDefaultRfqOpeningText } from '../../../models/orderTerms';
import {
  buildVendorRfqPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  CompanySettings,
  CurrencyCode,
  Product,
  Supplier,
  VendorRfq,
  Warehouse,
} from '../../../models/types';
import { exportVendorRfqPdf } from '../../../services/exportService';
import type { PurchaseConfirmItemDeletePayload } from './purchasingShared';
import { qPrice, sanitizeDigits } from './purchasingShared';

export interface PurchaseRfqTabProps {
  vendorRfqs: VendorRfq[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  products: Product[];
  settings: CompanySettings;
  rate: number;
  canCreate: boolean;
  canRfq: boolean;
  canDelete: boolean;
  rfqSelection: ReturnType<typeof useBulkSelection>;
  onExportSelectedRfqs: () => void;
  onBulkDeleteVendorRfqs: (ids: string[]) => Promise<unknown>;
  onDeleteVendorRfq: (id: string) => Promise<unknown>;
  onAwardRfqToPo: (rfqId: string, supplierId: string) => Promise<unknown>;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
  onOpenQuoteModal: (rfq: VendorRfq) => void;
  onRequestItemDelete: (payload: PurchaseConfirmItemDeletePayload) => void;
  // Create RFQ Modal state
  rfqCreateOpen: boolean;
  setRfqCreateOpen: Dispatch<SetStateAction<boolean>>;
  rfqTitle: string;
  setRfqTitle: Dispatch<SetStateAction<string>>;
  rfqWarehouseId: string;
  setRfqWarehouseId: Dispatch<SetStateAction<string>>;
  rfqDeadline: string;
  setRfqDeadline: Dispatch<SetStateAction<string>>;
  rfqOpeningText: string;
  setRfqOpeningText: Dispatch<SetStateAction<string>>;
  rfqNotes: string;
  setRfqNotes: Dispatch<SetStateAction<string>>;
  rfqSupplierIds: string[];
  setRfqSupplierIds: Dispatch<SetStateAction<string[]>>;
  rfqItems: Array<{ productId: string; qty: number; unitPrice: number }>;
  setRfqItems: Dispatch<
    SetStateAction<Array<{ productId: string; qty: number; unitPrice: number }>>
  >;
  onSaveVendorRfq: (payload: {
    isNew: boolean;
    title: string;
    warehouseId: string;
    deadlineDate: string;
    openingText: string;
    notes: string;
    invitedSupplierIds: string[];
    items: Array<{ productId: string; qty: number; unitPrice: number }>;
    openImmediately: boolean;
  }) => Promise<boolean>;
  // Quote Modal state
  quoteModalRfq: VendorRfq | null;
  setQuoteModalRfq: Dispatch<SetStateAction<VendorRfq | null>>;
  quoteSupplierId: string;
  setQuoteSupplierId: Dispatch<SetStateAction<string>>;
  quoteCurrency: CurrencyCode;
  setQuoteCurrency: Dispatch<SetStateAction<CurrencyCode>>;
  quoteLeadDays: string;
  setQuoteLeadDays: Dispatch<SetStateAction<string>>;
  quoteNotes: string;
  setQuoteNotes: Dispatch<SetStateAction<string>>;
  quotePrices: Record<string, string>;
  setQuotePrices: Dispatch<SetStateAction<Record<string, string>>>;
  onSubmitVendorRfqQuote: (
    rfqId: string,
    payload: {
      supplierId: string;
      currency: CurrencyCode;
      leadTimeDays: number;
      unitPrices: Record<string, number>;
      notes: string;
    }
  ) => Promise<boolean>;
}

export function PurchaseRfqTab({
  vendorRfqs,
  suppliers,
  warehouses,
  products,
  settings,
  rate,
  canCreate,
  canRfq,
  canDelete,
  rfqSelection,
  onExportSelectedRfqs,
  onBulkDeleteVendorRfqs,
  onDeleteVendorRfq,
  onAwardRfqToPo,
  onOpenPrintPreview,
  onOpenQuoteModal,
  onRequestItemDelete,
  rfqCreateOpen,
  setRfqCreateOpen,
  rfqTitle,
  setRfqTitle,
  rfqWarehouseId,
  setRfqWarehouseId,
  rfqDeadline,
  setRfqDeadline,
  rfqOpeningText,
  setRfqOpeningText,
  rfqNotes,
  setRfqNotes,
  rfqSupplierIds,
  setRfqSupplierIds,
  rfqItems,
  setRfqItems,
  onSaveVendorRfq,
  quoteModalRfq,
  setQuoteModalRfq,
  quoteSupplierId,
  setQuoteSupplierId,
  quoteCurrency,
  setQuoteCurrency,
  quoteLeadDays,
  setQuoteLeadDays,
  quoteNotes,
  setQuoteNotes,
  quotePrices,
  setQuotePrices,
  onSubmitVendorRfqQuote,
}: PurchaseRfqTabProps) {
  return (
    <>
      {vendorRfqs.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={rfqSelection.allVisibleSelected}
              indeterminate={rfqSelection.someVisibleSelected}
              onChange={rfqSelection.toggleAllVisible}
              ariaLabel="Pilih semua Vendor RFQ"
            />
            <span>Pilih Semua RFQ ({vendorRfqs.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={rfqSelection.selectedCount}
        itemLabel="Vendor RFQ"
        onClear={rfqSelection.clearSelection}
        actions={[
          {
            id: 'export-rfq-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedRfqs,
          },
          ...(canDelete
            ? [
                {
                  id: 'delete-rfq-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${rfqSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteVendorRfqs(Array.from(rfqSelection.selectedIds));
                    rfqSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {vendorRfqs.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada permintaan penawaran vendor (RFQ). Klik &ldquo;Buat Vendor RFQ&rdquo; untuk
            memulai perbandingan harga beberapa supplier.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4 max-h-[560px] overflow-y-auto pr-1">
          {vendorRfqs.map((rfq) => {
            const quoteMetrics = rfq.quotes.map((q) => {
              const totalOrigin = rfq.items.reduce(
                (s, it) => s + it.qty * Number(q.unitPrices[it.productId] ?? it.unitPrice),
                0
              );
              const totalIdr = convertToIdr(totalOrigin, q.currency, rate);
              return { quote: q, totalOrigin, totalIdr };
            });
            const minIdr =
              quoteMetrics.length > 0 ? Math.min(...quoteMetrics.map((m) => m.totalIdr)) : 0;
            const minLead =
              quoteMetrics.length > 0
                ? Math.min(...quoteMetrics.map((m) => m.quote.leadTimeDays))
                : 0;

            return (
              <Card
                key={rfq.id}
                className={rfqSelection.isSelected(rfq.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
              >
                <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SelectCheckbox
                        checked={rfqSelection.isSelected(rfq.id)}
                        onChange={() => rfqSelection.toggleOne(rfq.id)}
                        ariaLabel={`Pilih RFQ ${rfq.rfqNumber}`}
                      />
                      <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{rfq.rfqNumber}</span>
                      <StatusLabel
                        status={rfq.status}
                        tone={
                          rfq.status === 'Awarded'
                            ? 'success'
                            : rfq.status === 'Open'
                            ? 'info'
                            : rfq.status === 'Cancelled'
                            ? 'danger'
                            : 'neutral'
                        }
                      />
                      {rfq.awardedPoNumber && (
                        <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          PO Terbit: {rfq.awardedPoNumber}
                        </span>
                      )}
                    </div>
                    <CardTitle className="mt-1">{rfq.title}</CardTitle>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Gudang: {rfq.warehouseName || rfq.warehouseId} · Deadline:{' '}
                      <span className="font-mono">{rfq.deadlineDate}</span> · {rfq.quotes.length}{' '}
                      Penawaran Masuk
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Cetak Preview RFQ ${rfq.rfqNumber}`}
                      onClick={() => {
                        const wh = warehouses.find((w) => w.id === rfq.warehouseId);
                        onOpenPrintPreview(
                          buildVendorRfqPrintDoc(rfq, settings, suppliers, wh),
                          () => exportVendorRfqPdf(rfq, settings, suppliers, wh)
                        );
                      }}
                    >
                      <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                      Cetak Preview
                    </Button>
                    {canRfq && rfq.status !== 'Awarded' && rfq.status !== 'Cancelled' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenQuoteModal(rfq)}
                      >
                        <GitCompare className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                        Input Penawaran Vendor
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus RFQ ${rfq.rfqNumber}`}
                        onClick={() =>
                          onRequestItemDelete({
                            title: 'Hapus Vendor RFQ?',
                            description:
                              'Data RFQ beserta riwayat penawaran vendor akan dihapus permanen.',
                            detail: `${rfq.rfqNumber} — ${rfq.title}`,
                            onConfirm: async () => {
                              await onDeleteVendorRfq(rfq.id);
                            },
                          })
                        }
                        className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus RFQ
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {quoteMetrics.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                      Belum ada penawaran harga vendor tercatat. Klik &ldquo;Input Penawaran
                      Vendor&rdquo; untuk memasukkan harga dari supplier.
                    </div>
                  ) : (
                    <>
                      {/* Mobile quote comparison cards */}
                      <div className="space-y-2.5 md:hidden">
                        {quoteMetrics.map(({ quote, totalOrigin, totalIdr }) => {
                          const isCheapest = totalIdr === minIdr;
                          const isFastest = quote.leadTimeDays === minLead;
                          const isWinner = rfq.awardedSupplierId === quote.supplierId;
                          return (
                            <div
                              key={`m_q_${rfq.id}_${quote.supplierId}`}
                              className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-[#F4F7FB] dark:bg-white/[0.04] p-3 space-y-2 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="font-bold text-[#0B1B3A] dark:text-slate-100">
                                    {quote.supplierName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Lead time: {quote.leadTimeDays} hari · {quote.currency}
                                  </div>
                                </div>
                                <div className="flex flex-col items-end gap-1">
                                  {isCheapest && <StatusLabel status="Termurah" tone="success" />}
                                  {isFastest && <StatusLabel status="Tercepat" tone="info" />}
                                  {isWinner && (
                                    <StatusLabel status="Pemenang (Awarded)" tone="warning" />
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-white/[0.08]">
                                <span className="text-slate-600 dark:text-slate-400">Total Penawaran</span>
                                <span className="font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                                  {formatCurrency(totalOrigin, quote.currency)}
                                </span>
                              </div>
                              {canCreate &&
                                rfq.status !== 'Awarded' &&
                                rfq.status !== 'Cancelled' && (
                                  <Button
                                    type="button"
                                    variant="accent"
                                    size="sm"
                                    className="w-full"
                                    onClick={() => void onAwardRfqToPo(rfq.id, quote.supplierId)}
                                  >
                                    <Award className="h-3.5 w-3.5" />
                                    Award &amp; Buat PO
                                  </Button>
                                )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Comparison Matrix */}
                      <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-white/[0.08] rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                            <tr>
                              <th className="py-2.5 px-3 font-semibold">Supplier</th>
                              {rfq.items.map((it) => (
                                <th
                                  key={it.productId}
                                  className="py-2.5 px-3 font-semibold text-right"
                                >
                                  {it.sku} ({it.qty} {it.uomCode})
                                </th>
                              ))}
                              <th className="py-2.5 px-3 font-semibold text-right">Lead Time</th>
                              <th className="py-2.5 px-3 font-semibold text-right">
                                Total (IDR Eqv)
                              </th>
                              <th className="py-2.5 px-3 font-semibold">Rekomendasi</th>
                              <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                            {quoteMetrics.map(({ quote, totalOrigin, totalIdr }) => {
                              const isCheapest = totalIdr === minIdr;
                              const isFastest = quote.leadTimeDays === minLead;
                              const isWinner = rfq.awardedSupplierId === quote.supplierId;
                              return (
                                <tr key={quote.supplierId} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.04]">
                                  <td className="py-2.5 px-3 font-semibold text-[#0B1B3A] dark:text-slate-100">
                                    <div>{quote.supplierName}</div>
                                    {quote.notes && (
                                      <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                        {quote.notes}
                                      </div>
                                    )}
                                  </td>
                                  {rfq.items.map((it) => (
                                    <td
                                      key={it.productId}
                                      className="py-2.5 px-3 text-right font-mono tabular-nums"
                                    >
                                      {formatCurrency(
                                        Number(qPrice(quote.unitPrices, it.productId, it.unitPrice)),
                                        quote.currency
                                      )}
                                    </td>
                                  ))}
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                    {quote.leadTimeDays} hr
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                                    <div>{formatCurrency(totalOrigin, quote.currency)}</div>
                                    {quote.currency === 'USD' && (
                                      <div className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                                        ≈ {formatCurrency(totalIdr, 'IDR')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 space-x-1">
                                    {isCheapest && <StatusLabel status="Termurah" tone="success" />}
                                    {isFastest && <StatusLabel status="Tercepat" tone="info" />}
                                    {isWinner && <StatusLabel status="Awarded" tone="warning" />}
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {canCreate &&
                                      rfq.status !== 'Awarded' &&
                                      rfq.status !== 'Cancelled' && (
                                        <Button
                                          type="button"
                                          variant="accent"
                                          size="sm"
                                          onClick={() =>
                                            void onAwardRfqToPo(rfq.id, quote.supplierId)
                                          }
                                        >
                                          <Award className="h-3.5 w-3.5" />
                                          Award &amp; Buat PO
                                        </Button>
                                      )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* CREATE VENDOR RFQ MODAL */}
      <Dialog open={rfqCreateOpen} onOpenChange={setRfqCreateOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>Buat Vendor RFQ Baru</DialogTitle>
            <DialogDescription>
              Undang beberapa supplier untuk membandingkan harga dan lead time sebelum menerbitkan
              PO.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onSaveVendorRfq({
                isNew: true,
                title: rfqTitle,
                warehouseId: rfqWarehouseId,
                deadlineDate: rfqDeadline,
                openingText: rfqOpeningText,
                notes: rfqNotes,
                invitedSupplierIds: rfqSupplierIds,
                items: rfqItems,
                openImmediately: true,
              });
              if (ok) {
                setRfqCreateOpen(false);
                setRfqTitle('');
                setRfqOpeningText(getDefaultRfqOpeningText(settings.companyName));
                setRfqNotes('');
              }
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="rfq-title">Judul Permintaan Penawaran</Label>
                  <Input
                    id="rfq-title"
                    required
                    placeholder="Pengadaan Safety & Packaging Q4..."
                    value={rfqTitle}
                    onChange={(e) => setRfqTitle(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rfq-deadline">Batas Waktu</Label>
                  <Input
                    id="rfq-deadline"
                    type="date"
                    required
                    value={rfqDeadline}
                    onChange={(e) => setRfqDeadline(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-3 space-y-1.5">
                  <Label htmlFor="rfq-wh">Gudang Penerima</Label>
                  <NativeSelect
                    id="rfq-wh"
                    value={rfqWarehouseId}
                    onChange={(e) => setRfqWarehouseId(e.target.value)}
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="rfq-opening">Kalimat Pembuka Surat RFQ</Label>
                  <button
                    type="button"
                    onClick={() =>
                      setRfqOpeningText(getDefaultRfqOpeningText(settings.companyName))
                    }
                    className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>
                <Textarea
                  id="rfq-opening"
                  rows={3}
                  maxLength={1000}
                  placeholder="Dengan hormat, kami mengundang Bapak/Ibu untuk mengajukan penawaran harga..."
                  value={rfqOpeningText}
                  onChange={(e) => setRfqOpeningText(e.target.value)}
                  className="text-xs leading-relaxed"
                />
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-2">
                <Label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Supplier yang Diundang ({rfqSupplierIds.length})
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 bg-slate-50/70 dark:bg-white/[0.03] max-h-40 overflow-y-auto">
                  {suppliers.map((sup) => {
                    const checked = rfqSupplierIds.includes(sup.id);
                    return (
                      <label
                        key={sup.id}
                        className="flex items-center gap-2 text-xs cursor-pointer py-0.5"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setRfqSupplierIds((prev) =>
                              e.target.checked
                                ? [...prev, sup.id]
                                : prev.filter((id) => id !== sup.id)
                            );
                          }}
                        />
                        <span className="truncate font-medium text-[#0B1B3A] dark:text-slate-100">{sup.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Item yang Diminta ({rfqItems.length})
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const p = products[0];
                      if (!p) return;
                      setRfqItems((prev) => [
                        ...prev,
                        { productId: p.id, qty: 10, unitPrice: p.buyPrice },
                      ]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Produk
                  </Button>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden bg-white dark:bg-[#111827] divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {rfqItems.map((row, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 grid grid-cols-12 md:grid-cols-[minmax(0,1fr)_96px_36px] gap-2.5 items-center"
                    >
                      <div className="col-span-8 md:col-span-1 space-y-1">
                        <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">Produk</Label>
                        <NativeSelect
                          value={row.productId}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const p = products.find((pr) => pr.id === pid);
                            setRfqItems((prev) =>
                              prev.map((it, i) =>
                                i === idx
                                  ? { ...it, productId: pid, unitPrice: p?.buyPrice ?? 0 }
                                  : it
                              )
                            );
                          }}
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.sku} — {p.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="col-span-3 md:col-span-1 space-y-1">
                        <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">Qty</Label>
                        <Input
                          type="text"
                          inputMode="numeric"
                          value={row.qty === 0 ? '' : String(row.qty)}
                          onChange={(e) => {
                            const clean = sanitizeDigits(e.target.value);
                            setRfqItems((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, qty: clean ? Number(clean) : 0 } : it
                              )
                            );
                          }}
                          className="text-right font-mono tabular-nums"
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        {rfqItems.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus item RFQ ${idx + 1}`}
                            onClick={() => setRfqItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="h-8 w-8 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                <Label htmlFor="rfq-notes">Catatan Spesifikasi</Label>
                <Textarea
                  id="rfq-notes"
                  rows={2}
                  value={rfqNotes}
                  onChange={(e) => setRfqNotes(e.target.value)}
                />
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button type="button" variant="outline" onClick={() => setRfqCreateOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan &amp; Buka RFQ
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* INPUT VENDOR QUOTE DIALOG */}
      <Dialog open={!!quoteModalRfq} onOpenChange={(o) => !o && setQuoteModalRfq(null)}>
        <DialogContent size="lg" structured>
          {quoteModalRfq && (
            <>
              <DialogHeader structured>
                <DialogTitle>Input Penawaran Supplier ({quoteModalRfq.rfqNumber})</DialogTitle>
                <DialogDescription>{quoteModalRfq.title}</DialogDescription>
              </DialogHeader>
              <form
                className="flex flex-col flex-1 min-h-0"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const unitPrices: Record<string, number> = {};
                  quoteModalRfq.items.forEach((it) => {
                    unitPrices[it.productId] =
                      Number(quotePrices[it.productId] ?? it.unitPrice) || 0;
                  });
                  const ok = await onSubmitVendorRfqQuote(quoteModalRfq.id, {
                    supplierId: quoteSupplierId,
                    currency: quoteCurrency,
                    leadTimeDays: Number(quoteLeadDays) || 1,
                    unitPrices,
                    notes: quoteNotes,
                  });
                  if (ok) setQuoteModalRfq(null);
                }}
              >
                <DialogBody>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="qt-sup">Supplier</Label>
                      <NativeSelect
                        id="qt-sup"
                        value={quoteSupplierId}
                        onChange={(e) => {
                          const sid = e.target.value;
                          setQuoteSupplierId(sid);
                          const sup = suppliers.find((s) => s.id === sid);
                          if (sup) setQuoteCurrency(sup.defaultCurrency);
                        }}
                      >
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="qt-curr">Mata Uang</Label>
                      <NativeSelect
                        id="qt-curr"
                        value={quoteCurrency}
                        onChange={(e) => setQuoteCurrency(e.target.value as CurrencyCode)}
                      >
                        <option value="IDR">IDR</option>
                        <option value="USD">USD</option>
                      </NativeSelect>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="qt-lead">Lead Time (Hari)</Label>
                      <Input
                        id="qt-lead"
                        type="text"
                        inputMode="numeric"
                        value={quoteLeadDays}
                        onChange={(e) => setQuoteLeadDays(sanitizeDigits(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                  </div>

                  <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Harga Penawaran per Item ({quoteCurrency})
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden bg-white dark:bg-[#111827] divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {quoteModalRfq.items.map((it) => (
                        <div
                          key={it.productId}
                          className="p-3.5 grid grid-cols-12 gap-3 items-center text-xs"
                        >
                          <div className="col-span-7">
                            <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{it.productName}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {it.sku} · {it.qty} {it.uomCode}
                            </div>
                          </div>
                          <div className="col-span-5">
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={quotePrices[it.productId] ?? ''}
                              onChange={(e) =>
                                setQuotePrices((prev) => ({
                                  ...prev,
                                  [it.productId]: sanitizeDigits(e.target.value),
                                }))
                              }
                              className="text-right font-mono tabular-nums"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                    <Label htmlFor="qt-notes">Catatan Penawaran</Label>
                    <Input
                      id="qt-notes"
                      placeholder="Garansi / syarat pengiriman..."
                      value={quoteNotes}
                      onChange={(e) => setQuoteNotes(e.target.value)}
                    />
                  </div>
                </DialogBody>

                <DialogFooter className="sm:justify-end">
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setQuoteModalRfq(null)}
                    >
                      Batal
                    </Button>
                    <Button type="submit" variant="accent">
                      Simpan Penawaran
                    </Button>
                  </div>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
