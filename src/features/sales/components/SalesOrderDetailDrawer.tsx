import { Download, MapPin, Printer, Receipt, Trash2, Truck, Upload } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  StatusLabel,
} from '../../../components/ui/primitives';
import { formatCurrency, isSafeDocumentUrl, isServiceOrderItem } from '../../../models/erpLogic';
import {
  getDefaultSalesIncoterm,
  getDefaultSalesOrderTerms,
  resolvePaymentTermDisplay,
} from '../../../models/orderTerms';
import {
  buildSalesInvoicePrintDoc,
  buildSalesOrderPrintDoc,
  buildSuratJalanPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  AccountingInvoice,
  CompanySettings,
  Customer,
  InventoryBatch,
  Product,
  SalesOrder,
  SoStatus,
  Warehouse,
} from '../../../models/types';
import {
  exportSalesInvoicePdf,
  exportSalesOrderCsv,
  exportSalesOrderPdf,
  exportSuratJalanCsv,
  exportSuratJalanPdf,
} from '../../../services/exportService';
import { getSoTone, sanitizeDigits } from './salesShared';

export interface SalesOrderDetailDrawerProps {
  selectedSo?: SalesOrder;
  selectedSoCustomer?: Customer;
  selectedSoInvoice?: AccountingInvoice;
  products: Product[];
  batches?: InventoryBatch[];
  customers: Customer[];
  warehouses: Warehouse[];
  settings: CompanySettings;
  canCreate: boolean;
  canDeliver: boolean;
  canInvoice: boolean;
  canDelete: boolean;
  deliverMode: boolean;
  setDeliverMode: Dispatch<SetStateAction<boolean>>;
  deliverQtys: Record<string, string>;
  setDeliverQtys: Dispatch<SetStateAction<Record<string, string>>>;
  deliverNotes: string;
  setDeliverNotes: Dispatch<SetStateAction<string>>;
  podReceiverName: string;
  setPodReceiverName: Dispatch<SetStateAction<string>>;
  podFile: File | null;
  setPodFile: Dispatch<SetStateAction<File | null>>;
  onClose: () => void;
  onDeliverSalesOrder: (
    soId: string,
    deliverQtys: Record<string, number>,
    notes: string,
    pod?: { receiverName?: string; file?: File | null }
  ) => Promise<void>;
  onTransitionSalesOrder: (soId: string, nextStatus: SoStatus) => Promise<void>;
  onRequestDeleteSo: (so: SalesOrder) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
}

export function SalesOrderDetailDrawer({
  selectedSo,
  selectedSoCustomer,
  selectedSoInvoice,
  products,
  batches = [],
  customers,
  warehouses,
  settings,
  canCreate,
  canDeliver,
  canInvoice,
  canDelete,
  deliverMode,
  setDeliverMode,
  deliverQtys,
  setDeliverQtys,
  deliverNotes,
  setDeliverNotes,
  podReceiverName,
  setPodReceiverName,
  podFile,
  setPodFile,
  onClose,
  onDeliverSalesOrder,
  onTransitionSalesOrder,
  onRequestDeleteSo,
  onOpenPrintPreview,
}: SalesOrderDetailDrawerProps) {
  return (
    <Dialog open={!!selectedSo} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl" structured>
        {selectedSo && (
          <>
            <DialogHeader structured>
              <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                <div>
                  <DialogTitle className="font-mono">{selectedSo.soNumber}</DialogTitle>
                  <DialogDescription>
                    {selectedSo.customerName} · Gudang: {selectedSo.warehouseName}
                  </DialogDescription>
                </div>
                <StatusLabel status={selectedSo.status} tone={getSoTone(selectedSo.status)} />
              </div>
            </DialogHeader>

            <DialogBody>
              {selectedSoCustomer && (
                <div className="rounded-lg border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA]/60 dark:bg-sky-500/12 px-3 py-2.5 text-xs text-[#0B1B3A] dark:text-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <MapPin className="h-4 w-4 text-[#1B5E99] dark:text-sky-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Alamat Pengiriman: </span>
                      <span>
                        {selectedSoCustomer.shippingAddress || selectedSoCustomer.address || '-'}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] font-medium shrink-0">
                    PIC Lapangan:{' '}
                    <strong>
                      {selectedSoCustomer.picWarehouseName ||
                        selectedSoCustomer.contactPerson ||
                        '-'}
                    </strong>{' '}
                    ({selectedSoCustomer.picWarehousePhone || selectedSoCustomer.phone || '-'})
                  </div>
                </div>
              )}

              {/* Mobile Line Items Cards */}
              <div className="space-y-2.5 md:hidden">
                {selectedSo.items.map((it, idx) => {
                  const lineKey = `line_${idx}`;
                  const rem = Math.max(0, it.qty - it.fulfilledQty);
                  const isSvc = isServiceOrderItem(it, products);
                  return (
                    <div
                      key={`m_so_it_${lineKey}_${it.productId}`}
                      className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                            <span>{it.productName}</span>
                            {isSvc && (
                              <span className="inline-flex px-1.5 py-0.5 rounded bg-[#EBF3FA] dark:bg-sky-500/15 text-[#154C7E] dark:text-sky-300 text-[10px] font-semibold">
                                Non-Stok
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{it.sku}</div>
                        </div>
                        <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 shrink-0">
                          {formatCurrency(it.lineTotal, selectedSo.currency)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded bg-[#F4F7FB] dark:bg-white/[0.04] p-2 text-[11px]">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">Order</span>
                          <span className="font-mono font-semibold">
                            {it.qty} {it.uomCode}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 dark:text-slate-400 block">Terkirim</span>
                          <span className="font-mono font-semibold text-[#1B5E99] dark:text-sky-400">
                            {it.fulfilledQty} {it.uomCode}
                          </span>
                        </div>
                      </div>

                      {deliverMode && (
                        <div className="space-y-1 pt-1">
                          <Label className="text-[11px] text-[#0B1B3A] dark:text-slate-100">
                            Kirim Sekarang (Sisa: {rem} {it.uomCode})
                          </Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={deliverQtys[lineKey] ?? deliverQtys[it.productId] ?? '0'}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              const clamped = clean
                                ? String(Math.min(rem, Number(clean)))
                                : '0';
                              setDeliverQtys((prev) => ({
                                ...prev,
                                [lineKey]: clamped,
                              }));
                            }}
                            className="text-right font-mono tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Line Items Table */}
              <div className="hidden md:block border border-slate-200 dark:border-white/[0.08] rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3">Produk</th>
                      <th className="py-2.5 px-3 text-right">Order</th>
                      <th className="py-2.5 px-3 text-right">Terkirim</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                      {deliverMode && <th className="py-2.5 px-3 text-right">Kirim Sekarang</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {selectedSo.items.map((it, idx) => {
                      const lineKey = `line_${idx}`;
                      const rem = Math.max(0, it.qty - it.fulfilledQty);
                      const isSvc = isServiceOrderItem(it, products);
                      return (
                        <tr key={`${lineKey}_${it.productId}`}>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                              <span>{it.productName}</span>
                              {isSvc && (
                                <span className="inline-flex px-1.5 py-0.5 rounded bg-[#EBF3FA] dark:bg-sky-500/15 text-[#154C7E] dark:text-sky-300 text-[10px] font-semibold">
                                  Non-Stok
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{it.sku}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {it.qty} {it.uomCode}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1B5E99] dark:text-sky-400 font-semibold">
                            {it.fulfilledQty} {it.uomCode}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatCurrency(it.lineTotal, selectedSo.currency)}
                          </td>
                          {deliverMode && (
                            <td className="py-2.5 px-3 text-right">
                              <Input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                aria-label={`Qty dikirim ${it.sku} baris ${idx + 1}`}
                                value={deliverQtys[lineKey] ?? deliverQtys[it.productId] ?? '0'}
                                onChange={(e) => {
                                  const clean = sanitizeDigits(e.target.value);
                                  const clamped = clean
                                    ? String(Math.min(rem, Number(clean)))
                                    : '0';
                                  setDeliverQtys((prev) => ({
                                    ...prev,
                                    [lineKey]: clamped,
                                  }));
                                }}
                                className="h-9 w-24 ml-auto text-right font-mono tabular-nums"
                              />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Terms & Conditions + Ringkasan Total inside SO Detail */}
              {!deliverMode && (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(240px,0.8fr)] gap-3.5 items-start">
                  <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold uppercase tracking-wider text-[11px] text-[#0B1B3A] dark:text-slate-100">
                        Terms &amp; Conditions
                      </span>
                      {selectedSo.quotationNumber && (
                        <span className="font-mono text-[11px] font-semibold text-[#154C7E] dark:text-sky-300 bg-[#EBF3FA] dark:bg-sky-500/15 px-2 py-0.5 rounded">
                          Ref. {selectedSo.quotationNumber}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Payment Term: </span>
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {resolvePaymentTermDisplay(
                            selectedSo.paymentTerm,
                            selectedSo.paymentTermCustom,
                            selectedSoCustomer?.paymentScheme || 'CBD'
                          )}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Incoterms: </span>
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {selectedSo.incoterm || getDefaultSalesIncoterm()}
                        </strong>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-500 dark:text-slate-400">Lokasi Pengiriman: </span>
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {selectedSo.deliveryLocation ||
                            selectedSoCustomer?.shippingAddress ||
                            selectedSoCustomer?.address ||
                            '-'}
                        </strong>
                      </div>
                    </div>
                    <div className="whitespace-pre-wrap text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                      {selectedSo.termsAndConditions || getDefaultSalesOrderTerms()}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#D8E2EF] dark:border-white/[0.08] bg-[#F4F7FB] dark:bg-white/[0.04] p-3.5 space-y-1.5 text-xs">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-[#0B1B3A] dark:text-slate-100">
                      Ringkasan Total
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Subtotal</span>
                      <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {formatCurrency(
                          selectedSo.subtotal ?? selectedSo.totalAmount,
                          selectedSo.currency
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>PPN</span>
                      <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {formatCurrency(selectedSo.taxAmount ?? 0, selectedSo.currency)}
                      </span>
                    </div>
                    <div className="border-t border-slate-300 dark:border-white/[0.14] pt-1.5 flex justify-between font-bold text-sm text-[#0B1B3A] dark:text-slate-100">
                      <span>Grand Total</span>
                      <span className="font-mono">
                        {formatCurrency(selectedSo.totalAmount, selectedSo.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {selectedSo.podReceiverName && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      e-POD Terverifikasi — Diterima oleh: {selectedSo.podReceiverName}
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono">
                      {(selectedSo.podTimestamp || '').slice(0, 16).replace('T', ' ')}
                      {selectedSo.podFileName ? ` · Bukti: ${selectedSo.podFileName}` : ''}
                    </div>
                  </div>
                  {isSafeDocumentUrl(selectedSo.podImageUrl) && (
                    <a
                      href={selectedSo.podImageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline shrink-0"
                    >
                      Lihat Foto / Bukti e-POD
                    </a>
                  )}
                </div>
              )}

              {deliverMode && (
                <div className="space-y-3 bg-[#EBF3FA]/60 dark:bg-sky-500/12 border border-[#BFD9EF] dark:border-sky-400/25 rounded-lg p-3.5 sm:p-4">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    Konversi ke Delivery / Goods Issue &amp; e-POD Lapangan
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="so-pod-name" className="text-[11px]">
                        Nama Penerima (e-POD)
                      </Label>
                      <Input
                        id="so-pod-name"
                        placeholder="Nama penerima & jabatan di lokasi..."
                        value={podReceiverName}
                        onChange={(e) => setPodReceiverName(e.target.value)}
                        className="bg-white dark:bg-[#111827]"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="so-pod-file" className="text-[11px]">
                        Upload Foto / Bukti Serah Terima (JPG/PNG/PDF)
                      </Label>
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] px-3 min-h-[40px] text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.05]">
                        <Upload className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400 shrink-0" />
                        <span className="truncate text-slate-600 dark:text-slate-400">
                          {podFile ? podFile.name : 'Pilih foto e-POD / tanda terima...'}
                        </span>
                        <input
                          id="so-pod-file"
                          type="file"
                          accept="image/*,application/pdf"
                          className="sr-only"
                          onChange={(e) => setPodFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                  </div>
                  <Input
                    placeholder="Nomor resi ekspedisi / catatan surat jalan..."
                    value={deliverNotes}
                    onChange={(e) => setDeliverNotes(e.target.value)}
                    className="bg-white dark:bg-[#111827]"
                  />
                  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDeliverMode(false)}
                    >
                      Batal
                    </Button>
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={async () => {
                        const map: Record<string, number> = {};
                        selectedSo.items.forEach((it, idx) => {
                          const lineKey = `line_${idx}`;
                          map[lineKey] =
                            Number(deliverQtys[lineKey] ?? deliverQtys[it.productId] ?? 0) || 0;
                        });
                        await onDeliverSalesOrder(selectedSo.id, map, deliverNotes, {
                          receiverName: podReceiverName.trim() || undefined,
                          file: podFile,
                        });
                        setDeliverMode(false);
                        onClose();
                      }}
                    >
                      <Truck className="h-4 w-4" />
                      Konfirmasi Pengiriman (Kurangi Stok)
                    </Button>
                  </div>
                </div>
              )}
            </DialogBody>

            {!deliverMode && (
              <DialogFooter className="sm:items-center">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const cust = customers.find((c) => c.id === selectedSo.customerId);
                      const wh = warehouses.find((w) => w.id === selectedSo.warehouseId);
                      onOpenPrintPreview(
                        buildSalesOrderPrintDoc(selectedSo, settings, cust, wh),
                        () => exportSalesOrderPdf(selectedSo, settings, cust, wh)
                      );
                    }}
                  >
                    <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                    Preview SO
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => exportSalesOrderCsv(selectedSo)}
                  >
                    <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                    CSV SO
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const cust = customers.find((c) => c.id === selectedSo.customerId);
                      const wh = warehouses.find((w) => w.id === selectedSo.warehouseId);
                      onOpenPrintPreview(
                        buildSuratJalanPrintDoc(selectedSo, settings, cust, wh, undefined, products, batches),
                        () => exportSuratJalanPdf(selectedSo, settings, cust, wh, undefined, products, batches)
                      );
                    }}
                  >
                    <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                    Preview SJ
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => exportSuratJalanCsv(selectedSo)}
                  >
                    <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                    CSV SJ
                  </Button>
                  {selectedSoInvoice && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        onOpenPrintPreview(
                          buildSalesInvoicePrintDoc(
                            selectedSoInvoice,
                            settings,
                            selectedSoCustomer,
                            selectedSo
                          ),
                          () =>
                            exportSalesInvoicePdf(
                              selectedSoInvoice,
                              settings,
                              selectedSoCustomer,
                              selectedSo
                            )
                        )
                      }
                    >
                      <Receipt className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      Preview Invoice
                    </Button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                  {canCreate && selectedSo.status === 'Draft' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onTransitionSalesOrder(selectedSo.id, 'Confirmed')}
                    >
                      Konfirmasi SO
                    </Button>
                  )}
                  {canDeliver &&
                    ['Confirmed', 'Partially Delivered'].includes(selectedSo.status) && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => setDeliverMode(true)}
                      >
                        <Truck className="h-4 w-4" />
                        Proses Pengiriman
                      </Button>
                    )}
                  {canInvoice && selectedSo.status === 'Fully Delivered' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onTransitionSalesOrder(selectedSo.id, 'Invoiced')}
                    >
                      <Receipt className="h-4 w-4" />
                      Terbitkan Invoice AR
                    </Button>
                  )}
                  {canInvoice && selectedSo.status === 'Invoiced' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onTransitionSalesOrder(selectedSo.id, 'Closed')}
                    >
                      Tutup Sales Order
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onRequestDeleteSo(selectedSo)}
                      className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-800 dark:hover:text-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus SO
                    </Button>
                  )}
                </div>
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
