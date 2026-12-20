import { CheckCircle2, Download, PackageCheck, Printer, ShieldCheck, Trash2 } from 'lucide-react';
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
import {
  formatCurrency,
  isServiceOrderItem,
  type ThreeWayMatchStatus,
} from '../../../models/erpLogic';
import {
  getDefaultPurchaseOrderTerms,
  MANDATORY_PO_ATTACHMENT_NOTE,
  resolvePaymentTermDisplay,
} from '../../../models/orderTerms';
import {
  buildPurchaseOrderPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  CompanySettings,
  PoStatus,
  Product,
  PurchaseOrder,
  Supplier,
  Warehouse,
} from '../../../models/types';
import { exportPurchaseOrderCsv, exportPurchaseOrderPdf } from '../../../services/exportService';
import { getMatchTone, getPoStatusTone, sanitizeDigits } from './purchasingShared';

export interface ThreeWayMatchSummary {
  status: ThreeWayMatchStatus;
  orderedValueIdr: number;
  receivedValueIdr: number;
  invoicedValueIdr: number;
  reason: string;
}

export interface PurchaseOrderDetailDrawerProps {
  selectedPo?: PurchaseOrder;
  selectedPoMatch: ThreeWayMatchSummary | null;
  selectedPoTotalIdr: number;
  selectedPoNeedsDirector: boolean;
  managerLimitIdr: number;
  products: Product[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  settings: CompanySettings;
  canCreate: boolean;
  canApprove: boolean;
  canApproveDirector: boolean;
  canReceive: boolean;
  canClose: boolean;
  canDelete: boolean;
  receiveMode: boolean;
  setReceiveMode: Dispatch<SetStateAction<boolean>>;
  receiveQtys: Record<string, string>;
  setReceiveQtys: Dispatch<SetStateAction<Record<string, string>>>;
  receiveNotes: string;
  setReceiveNotes: Dispatch<SetStateAction<string>>;
  onClose: () => void;
  onReceiveGoodsFromPo: (
    poId: string,
    receiveQtys: Record<string, number>,
    notes: string
  ) => Promise<void>;
  onTransitionPurchaseOrder: (poId: string, nextStatus: PoStatus) => Promise<void>;
  onRequestDeletePo: (po: PurchaseOrder) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
}

export function PurchaseOrderDetailDrawer({
  selectedPo,
  selectedPoMatch,
  selectedPoTotalIdr,
  selectedPoNeedsDirector,
  managerLimitIdr,
  products,
  suppliers,
  warehouses,
  settings,
  canCreate,
  canApprove,
  canApproveDirector,
  canReceive,
  canClose,
  canDelete,
  receiveMode,
  setReceiveMode,
  receiveQtys,
  setReceiveQtys,
  receiveNotes,
  setReceiveNotes,
  onClose,
  onReceiveGoodsFromPo,
  onTransitionPurchaseOrder,
  onRequestDeletePo,
  onOpenPrintPreview,
}: PurchaseOrderDetailDrawerProps) {
  return (
    <Dialog open={!!selectedPo} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl" structured>
        {selectedPo && (
          <>
            <DialogHeader structured>
              <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                <div>
                  <DialogTitle className="font-mono">{selectedPo.poNumber}</DialogTitle>
                  <DialogDescription>
                    {selectedPo.supplierName} → {selectedPo.warehouseName}
                  </DialogDescription>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusLabel
                    status={selectedPoNeedsDirector ? 'Tier Direktur' : 'Tier Manager'}
                    tone={selectedPoNeedsDirector ? 'warning' : 'info'}
                  />
                  <StatusLabel
                    status={selectedPo.status}
                    tone={getPoStatusTone(selectedPo.status)}
                  />
                </div>
              </div>
            </DialogHeader>

            <DialogBody>
              {/* 3-Way Matching Summary */}
              {selectedPoMatch && (
                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.04] p-3.5 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 inline-flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                      Verifikasi 3-Way Match (PO ↔ Goods Receipt ↔ Tagihan AP)
                    </span>
                    <StatusLabel
                      status={selectedPoMatch.status}
                      tone={getMatchTone(selectedPoMatch.status)}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-[11px]">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block font-sans">Nilai PO</span>
                      <strong>{formatCurrency(selectedPoMatch.orderedValueIdr, 'IDR')}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block font-sans">Nilai Goods Receipt</span>
                      <strong>{formatCurrency(selectedPoMatch.receivedValueIdr, 'IDR')}</strong>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500 dark:text-slate-400 block font-sans">Nilai Invoice AP</span>
                      <strong>{formatCurrency(selectedPoMatch.invoicedValueIdr, 'IDR')}</strong>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">{selectedPoMatch.reason}</p>
                </div>
              )}

              {/* Mobile Line Items Cards */}
              <div className="space-y-2.5 md:hidden">
                {selectedPo.items.map((it, idx) => {
                  const remaining = Math.max(0, it.qty - it.fulfilledQty);
                  const isSvc = isServiceOrderItem(it, products);
                  const lineKey = `line_${idx}`;
                  return (
                    <div
                      key={`m_po_it_${idx}_${it.productId}`}
                      className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {it.productName}
                            {isSvc && (
                              <span className="ml-1.5 text-[11px] font-medium text-[#154C7E] dark:text-sky-300">
                                · Service / Non-Stok
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{it.sku}</div>
                        </div>
                        <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 shrink-0">
                          {formatCurrency(it.lineTotal, selectedPo.currency)}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded bg-slate-50 dark:bg-white/[0.03] p-2 text-[11px]">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">Order</span>
                          <span className="font-mono font-semibold">
                            {it.qty} {it.uomCode}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block">Diterima</span>
                          <span className="font-mono font-semibold text-[#1B5E99] dark:text-sky-400">
                            {it.fulfilledQty} {it.uomCode}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 dark:text-slate-400 block">Harga</span>
                          <span className="font-mono">
                            {formatCurrency(it.unitPrice, selectedPo.currency)}
                          </span>
                        </div>
                      </div>

                      {receiveMode && (
                        <div className="space-y-1 pt-1">
                          <Label className="text-[11px] text-[#0B1B3A] dark:text-slate-100">
                            Terima Sekarang (Sisa: {remaining} {it.uomCode})
                          </Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            aria-label={`Qty diterima mobile ${it.sku}`}
                            value={receiveQtys[lineKey] ?? receiveQtys[it.productId] ?? '0'}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              const clamped = clean
                                ? String(Math.min(remaining, Number(clean)))
                                : '0';
                              setReceiveQtys((prev) => ({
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
              <div className="hidden md:block border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3.5 font-semibold">SKU &amp; Item</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Order</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Diterima</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Harga</th>
                      <th className="py-2.5 px-3.5 font-semibold text-right">Total</th>
                      {receiveMode && (
                        <th className="py-2.5 px-3.5 font-semibold text-right">Terima Sekarang</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {selectedPo.items.map((it, idx) => {
                      const remaining = Math.max(0, it.qty - it.fulfilledQty);
                      const isSvc = isServiceOrderItem(it, products);
                      const lineKey = `line_${idx}`;
                      return (
                        <tr key={`${idx}_${it.productId}`}>
                          <td className="py-2.5 px-3.5">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {it.productName}
                              {isSvc && (
                                <span className="ml-1.5 text-[11px] font-medium text-[#154C7E] dark:text-sky-300">
                                  · Non-Stok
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
                            {formatCurrency(it.unitPrice, selectedPo.currency)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-medium">
                            {formatCurrency(it.lineTotal, selectedPo.currency)}
                          </td>
                          {receiveMode && (
                            <td className="py-2.5 px-3.5 text-right">
                              <Input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                aria-label={`Qty diterima ${it.sku}`}
                                value={receiveQtys[lineKey] ?? receiveQtys[it.productId] ?? '0'}
                                onChange={(e) => {
                                  const clean = sanitizeDigits(e.target.value);
                                  const clamped = clean
                                    ? String(Math.min(remaining, Number(clean)))
                                    : '0';
                                  setReceiveQtys((prev) => ({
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

              {/* Terms & Conditions + Totals Summary inside PO Detail */}
              {!receiveMode && (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(240px,0.8fr)] gap-3.5 items-start">
                  <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3.5 space-y-2 text-xs">
                    <div className="font-bold uppercase tracking-wider text-[11px] text-[#0B1B3A] dark:text-slate-100">
                      Terms &amp; Conditions
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Payment Term: </span>
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {resolvePaymentTermDisplay(
                            selectedPo.paymentTerm,
                            selectedPo.paymentTermCustom,
                            'TOP 30 Hari Kalender'
                          )}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Incoterms: </span>
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {selectedPo.incoterm || 'DDP - Franco Lokasi Pembeli'}
                        </strong>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-500 dark:text-slate-400">Lokasi Pengiriman: </span>
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {selectedPo.deliveryLocation || selectedPo.warehouseName || '-'}
                        </strong>
                      </div>
                    </div>
                    <div className="rounded-md border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/12 px-2.5 py-1.5 text-[11px] font-medium text-amber-950 dark:text-amber-200">
                      <strong>Catatan Wajib:</strong> {MANDATORY_PO_ATTACHMENT_NOTE}
                    </div>
                    <div className="whitespace-pre-wrap text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                      {selectedPo.termsAndConditions || getDefaultPurchaseOrderTerms()}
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
                          selectedPo.subtotal ?? selectedPo.totalAmount,
                          selectedPo.currency
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>PPN</span>
                      <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {formatCurrency(selectedPo.taxAmount ?? 0, selectedPo.currency)}
                      </span>
                    </div>
                    <div className="border-t border-slate-300 dark:border-white/[0.14] pt-1.5 flex justify-between font-bold text-sm text-[#0B1B3A] dark:text-slate-100">
                      <span>Grand Total</span>
                      <span className="font-mono">
                        {formatCurrency(selectedPo.totalAmount, selectedPo.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {selectedPo.status === 'Submitted' &&
                selectedPoNeedsDirector &&
                !canApproveDirector && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                    Nilai PO ({formatCurrency(selectedPoTotalIdr, 'IDR')}) melampaui batas approval
                    Manager ({formatCurrency(managerLimitIdr, 'IDR')}). Menunggu persetujuan{' '}
                    <strong>Direktur</strong>.
                  </div>
                )}

              {receiveMode && (
                <div className="space-y-3 bg-[#EBF3FA]/60 dark:bg-sky-500/12 border border-[#BFD9EF] dark:border-sky-400/25 rounded-xl p-4">
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    Konversi ke Goods Receipt (Penerimaan Parsial / Penuh)
                  </div>
                  <Input
                    placeholder="Catatan penerimaan barang / nomor surat jalan supplier"
                    value={receiveNotes}
                    onChange={(e) => setReceiveNotes(e.target.value)}
                    className="bg-white dark:bg-[#111827]"
                  />
                  <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setReceiveMode(false)}
                    >
                      Batal GR
                    </Button>
                    <Button
                      type="button"
                      variant="accent"
                      size="sm"
                      onClick={async () => {
                        const map: Record<string, number> = {};
                        Object.entries(receiveQtys).forEach(([k, v]) => {
                          map[k] = Number(v) || 0;
                        });
                        await onReceiveGoodsFromPo(selectedPo.id, map, receiveNotes);
                        setReceiveMode(false);
                        onClose();
                      }}
                    >
                      <PackageCheck className="h-4 w-4" />
                      Konfirmasi Goods Receipt &amp; Buat AP
                    </Button>
                  </div>
                </div>
              )}

              {/* Activity History Log */}
              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Riwayat Aktivitas PO
                </div>
                <div className="space-y-1.5">
                  {(selectedPo.logs || []).map((lg) => (
                    <div
                      key={lg.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-white/[0.03] px-3 py-2 rounded-lg"
                    >
                      <span>
                        <strong className="text-slate-800 dark:text-slate-200">{lg.action}</strong> — {lg.actorName}
                        {lg.note ? ` (${lg.note})` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                        {(lg.timestamp || '').slice(0, 16).replace('T', ' ') || '-'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </DialogBody>

            {!receiveMode && (
              <DialogFooter className="sm:items-center">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const sup = suppliers.find((s) => s.id === selectedPo.supplierId);
                      const wh = warehouses.find((w) => w.id === selectedPo.warehouseId);
                      onOpenPrintPreview(
                        buildPurchaseOrderPrintDoc(selectedPo, settings, sup, wh),
                        () => exportPurchaseOrderPdf(selectedPo, settings, sup, wh)
                      );
                    }}
                  >
                    <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                    Cetak Preview
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => exportPurchaseOrderCsv(selectedPo)}
                  >
                    <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                    CSV PO
                  </Button>
                </div>

                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                  {canCreate && selectedPo.status === 'Draft' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onTransitionPurchaseOrder(selectedPo.id, 'Submitted')}
                    >
                      Ajukan Approval
                    </Button>
                  )}
                  {canApprove && selectedPo.status === 'Submitted' && (
                    <Button
                      type="button"
                      variant={selectedPoNeedsDirector ? 'gold' : 'accent'}
                      size="sm"
                      disabled={selectedPoNeedsDirector && !canApproveDirector}
                      onClick={() =>
                        void onTransitionPurchaseOrder(selectedPo.id, 'Approved by Manager')
                      }
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {selectedPoNeedsDirector ? 'Setujui Direktur' : 'Setujui Manager'}
                    </Button>
                  )}
                  {canCreate && selectedPo.status === 'Approved by Manager' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onTransitionPurchaseOrder(selectedPo.id, 'Ordered')}
                    >
                      Tandai Ordered ke Supplier
                    </Button>
                  )}
                  {canReceive &&
                    ['Approved by Manager', 'Ordered', 'Partially Received'].includes(
                      selectedPo.status
                    ) && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => setReceiveMode(true)}
                      >
                        <PackageCheck className="h-4 w-4" />
                        Proses Goods Receipt
                      </Button>
                    )}
                  {canClose && selectedPo.status === 'Fully Received' && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void onTransitionPurchaseOrder(selectedPo.id, 'Closed')}
                    >
                      Tutup PO (Closed)
                    </Button>
                  )}
                  {(canCreate || canApprove) &&
                    !['Closed', 'Cancelled', 'Fully Received'].includes(selectedPo.status) && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          void onTransitionPurchaseOrder(selectedPo.id, 'Cancelled')
                        }
                      >
                        Batalkan PO
                      </Button>
                    )}
                  {canDelete && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onRequestDeletePo(selectedPo)}
                      className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-800 dark:hover:text-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus PO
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
