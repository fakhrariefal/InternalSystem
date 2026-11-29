import { CheckCircle2, Copy, Printer, X } from 'lucide-react';
import React from 'react';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import { formatCurrency } from '../models/erpLogic';
import { getProductStockBreakdown } from '../models/erpUpgrades';
import {
  buildBuyerRegistrationPrintDoc,
  buildPurchaseOrderPrintDoc,
  buildSalesInvoicePrintDoc,
  buildSalesOrderPrintDoc,
  buildSalesQuotationPrintDoc,
  buildSupplierRegistrationPrintDoc,
  buildVendorRfqPrintDoc,
} from '../models/printDocumentModel';
import { hasPermission } from '../models/rbac';
import type { AppModule, ErpState, UserRole } from '../models/types';
import { usePrintDocument } from './PrintableDocumentModal';
import { Button, StatusLabel } from './ui/primitives';

interface DocumentDetailDrawerProps {
  state: ErpState;
  userRole: UserRole;
  onNavigateModule: (mod: AppModule) => void;
}

function StepperTrack({
  steps,
  activeStepIndex,
  cancelled,
}: {
  steps: string[];
  activeStepIndex: number;
  cancelled?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-[#F4F7FB] p-3">
      <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
        {steps.map((label, idx) => {
          const isCompleted = !cancelled && idx < activeStepIndex;
          const isCurrent = !cancelled && idx === activeStepIndex;
          return (
            <div key={label} className="flex items-center gap-1.5 min-w-fit flex-1">
              <div className="flex flex-col items-center gap-1 text-center min-w-[68px]">
                <div
                  className={cn(
                    'h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold border transition-colors',
                    cancelled
                      ? 'bg-red-50 border-red-300 text-red-700'
                      : isCompleted
                        ? 'bg-[#1B5E99] border-[#1B5E99] text-white'
                        : isCurrent
                          ? 'bg-[#0B1B3A] border-[#D9AA32] text-[#D9AA32]'
                          : 'bg-white border-slate-300 text-slate-400'
                  )}
                >
                  {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                </div>
                <span
                  className={cn(
                    'text-[10px] font-semibold leading-tight',
                    isCurrent || isCompleted ? 'text-[#0B1B3A]' : 'text-slate-400'
                  )}
                >
                  {label}
                </span>
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={cn(
                    'h-0.5 flex-1 min-w-[14px] -mt-4',
                    isCompleted ? 'bg-[#1B5E99]' : 'bg-slate-200'
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DocumentDetailDrawer({
  state,
  userRole,
  onNavigateModule,
}: DocumentDetailDrawerProps) {
  const { tr } = useI18n();
  const { drawerTarget, closeDetailDrawer, triggerCloneDraft } = useUiPreferences();
  const { openPrintPreview } = usePrintDocument();

  if (!drawerTarget) return null;

  const { entityType, id } = drawerTarget;

  const po = entityType === 'purchase_order' ? state.purchaseOrders.find((x) => x.id === id) : undefined;
  const so = entityType === 'sales_order' ? state.salesOrders.find((x) => x.id === id) : undefined;
  const qt = entityType === 'sales_quotation' ? state.salesQuotations.find((x) => x.id === id) : undefined;
  const rfq = entityType === 'vendor_rfq' ? state.vendorRfqs.find((x) => x.id === id) : undefined;
  const inv = entityType === 'invoice' ? state.invoices.find((x) => x.id === id) : undefined;
  const je = entityType === 'journal_entry' ? state.journalEntries.find((x) => x.id === id) : undefined;
  const prod = entityType === 'product' ? state.products.find((x) => x.id === id) : undefined;
  const sup = entityType === 'supplier' ? state.suppliers.find((x) => x.id === id) : undefined;
  const cust = entityType === 'customer' ? state.customers.find((x) => x.id === id) : undefined;

  const title =
    po?.poNumber ||
    so?.soNumber ||
    qt?.quotationNumber ||
    rfq?.rfqNumber ||
    inv?.invoiceNumber ||
    je?.entryNumber ||
    (prod ? `${prod.sku} — ${prod.name}` : undefined) ||
    (sup ? `${sup.code} — ${sup.name}` : undefined) ||
    (cust ? `${cust.code} — ${cust.name}` : undefined) ||
    tr('Detail Dokumen', 'Document Detail');

  const canWritePo = hasPermission(userRole, 'po:create');
  const canWriteSo = hasPermission(userRole, 'so:create');

  const handlePrint = () => {
    if (po) {
      const s = state.suppliers.find((x) => x.id === po.supplierId);
      const w = state.warehouses.find((x) => x.id === po.warehouseId);
      openPrintPreview(buildPurchaseOrderPrintDoc(po, state.settings, s, w));
    } else if (so) {
      const c = state.customers.find((x) => x.id === so.customerId);
      const w = state.warehouses.find((x) => x.id === so.warehouseId);
      openPrintPreview(buildSalesOrderPrintDoc(so, state.settings, c, w));
    } else if (qt) {
      const c = state.customers.find((x) => x.id === qt.customerId);
      const w = state.warehouses.find((x) => x.id === qt.warehouseId);
      openPrintPreview(buildSalesQuotationPrintDoc(qt, state.settings, c, w));
    } else if (rfq) {
      const w = state.warehouses.find((x) => x.id === rfq.warehouseId);
      openPrintPreview(buildVendorRfqPrintDoc(rfq, state.settings, state.suppliers, w));
    } else if (inv) {
      const c = inv.ledgerType === 'AR' ? state.customers.find((x) => x.id === inv.counterpartyId) : undefined;
      const s = inv.ledgerType === 'AP' ? state.suppliers.find((x) => x.id === inv.counterpartyId) : undefined;
      const relSo = inv.referenceOrderId
        ? state.salesOrders.find((x) => x.id === inv.referenceOrderId)
        : undefined;
      openPrintPreview(buildSalesInvoicePrintDoc(inv, state.settings, c, relSo, s));
    } else if (sup) {
      openPrintPreview(buildSupplierRegistrationPrintDoc(sup, state.settings));
    } else if (cust) {
      openPrintPreview(buildBuyerRegistrationPrintDoc(cust, state.settings));
    }
  };

  const handleClone = () => {
    if (po) {
      triggerCloneDraft('po', po.id);
      closeDetailDrawer();
      onNavigateModule('purchasing');
    } else if (so) {
      triggerCloneDraft('so', so.id);
      closeDetailDrawer();
      onNavigateModule('sales');
    } else if (qt) {
      triggerCloneDraft('quotation', qt.id);
      closeDetailDrawer();
      onNavigateModule('sales');
    }
  };

  const renderPoStepper = () => {
    if (!po) return null;
    const steps = ['Draft', 'Submitted', 'Approved', 'Ordered', 'Goods Receipt', 'Closed'];
    const mapIdx: Record<string, number> = {
      Draft: 0,
      Submitted: 1,
      'Approved by Manager': 2,
      Ordered: 3,
      'Partially Received': 4,
      'Fully Received': 4,
      Closed: 5,
    };
    return (
      <StepperTrack
        steps={steps}
        activeStepIndex={mapIdx[po.status] ?? 0}
        cancelled={po.status === 'Cancelled'}
      />
    );
  };

  const renderSoStepper = () => {
    if (!so) return null;
    const steps = ['Draft', 'Confirmed', 'Delivered', 'Invoiced', 'Closed'];
    const mapIdx: Record<string, number> = {
      Draft: 0,
      Confirmed: 1,
      'Partially Delivered': 2,
      'Fully Delivered': 2,
      Invoiced: 3,
      Closed: 4,
    };
    return <StepperTrack steps={steps} activeStepIndex={mapIdx[so.status] ?? 0} />;
  };

  const renderInvoiceStepper = () => {
    if (!inv) return null;
    const steps = ['Terbit', 'Sebagian', 'Lunas (Paid)'];
    const idx = inv.status === 'PAID' ? 2 : inv.status === 'PARTIAL' ? 1 : 0;
    return <StepperTrack steps={steps} activeStepIndex={idx} />;
  };

  const renderItemsTable = (
    items: Array<{
      productId: string;
      sku: string;
      productName: string;
      uomCode: string;
      qty: number;
      fulfilledQty: number;
      unitPrice: number;
      lineTotal: number;
    }>,
    currency: 'IDR' | 'USD'
  ) => (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-[#0B1B3A]">
        {tr('Rincian Item & Kuantitas', 'Line Items & Fulfillment')}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">SKU / Produk</th>
              <th className="px-3 py-2 text-right font-semibold">Qty</th>
              <th className="px-3 py-2 text-right font-semibold">Terpenuhi</th>
              <th className="px-3 py-2 text-right font-semibold">Harga</th>
              <th className="px-3 py-2 text-right font-semibold">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item, idx) => (
              <tr key={`${item.productId}-${idx}`}>
                <td className="px-3 py-2">
                  <div className="font-mono text-[11px] font-semibold text-[#1B5E99]">{item.sku}</div>
                  <div className="text-[#0B1B3A] font-medium">{item.productName}</div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {item.qty} {item.uomCode}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                  {item.fulfilledQty} {item.uomCode}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrency(item.unitPrice, currency)}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {formatCurrency(item.lineTotal, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const canPrintCurrent = Boolean(po || so || qt || rfq || inv || sup || cust);
  const canCloneCurrent = Boolean((po && canWritePo) || ((so || qt) && canWriteSo));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0B1B3A]/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={closeDetailDrawer}
    >
      <div
        className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0B1B3A] text-white border-b-2 border-[#D9AA32] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-[#D9AA32] font-semibold">
              {tr('Detail Cepat Dokumen', 'Document Detail Drawer')}
            </div>
            <h2 className="text-base sm:text-lg font-bold truncate">{title}</h2>
          </div>
          <button
            type="button"
            onClick={closeDetailDrawer}
            aria-label={tr('Tutup panel detail', 'Close detail drawer')}
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action Toolbar */}
        {(canPrintCurrent || canCloneCurrent) && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0">
            {canPrintCurrent && (
              <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="h-3.5 w-3.5" />
                {tr('Cetak / PDF', 'Print / PDF')}
              </Button>
            )}
            {canCloneCurrent && (
              <Button type="button" variant="outline" size="sm" onClick={handleClone}>
                <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
                {tr('Duplikat ke Draft Baru', 'Clone to New Draft')}
              </Button>
            )}
          </div>
        )}

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
          {po && (
            <>
              {renderPoStepper()}
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-500">Supplier</div>
                  <div className="font-semibold text-[#0B1B3A]">{po.supplierName || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Gudang Tujuan</div>
                  <div className="font-semibold text-[#0B1B3A]">{po.warehouseName || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Syarat Pembayaran</div>
                  <div className="font-semibold text-[#0B1B3A]">{po.paymentTerm || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Total PO</div>
                  <div className="font-bold text-[#1B5E99] tabular-nums">
                    {formatCurrency(po.totalAmount, po.currency)}
                  </div>
                </div>
              </div>
              {renderItemsTable(po.items, po.currency)}
              {po.logs && po.logs.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                  <div className="text-xs font-bold text-[#0B1B3A]">
                    {tr('Riwayat Persetujuan & Aktivitas', 'Approval & Activity Timeline')}
                  </div>
                  <div className="space-y-1.5">
                    {po.logs.map((log) => (
                      <div key={log.id} className="text-xs flex items-start justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-b-0">
                        <div>
                          <span className="font-semibold text-[#0B1B3A]">{log.action}</span>{' '}
                          <span className="text-slate-500">oleh {log.actorName}</span>
                          {log.note && <div className="text-slate-600">{log.note}</div>}
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {log.timestamp.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {so && (
            <>
              {renderSoStepper()}
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-500">Customer / Buyer</div>
                  <div className="font-semibold text-[#0B1B3A]">{so.customerName || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Gudang Asal</div>
                  <div className="font-semibold text-[#0B1B3A]">{so.warehouseName || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Invoice / Faktur Pajak</div>
                  <div className="font-semibold text-[#0B1B3A]">
                    {so.invoiceNumber || '-'} {so.taxInvoiceNumber ? `(${so.taxInvoiceNumber})` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total SO</div>
                  <div className="font-bold text-[#1B5E99] tabular-nums">
                    {formatCurrency(so.totalAmount, so.currency)}
                  </div>
                </div>
              </div>
              {renderItemsTable(so.items, so.currency)}
            </>
          )}

          {qt && (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-500">Customer</div>
                  <div className="font-semibold text-[#0B1B3A]">{qt.customerName || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Status / Berlaku s/d</div>
                  <div className="font-semibold text-[#0B1B3A]">
                    {qt.status} · {qt.validUntil}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Lead Time</div>
                  <div className="font-semibold text-[#0B1B3A]">{qt.leadTime || '-'}</div>
                </div>
                <div>
                  <div className="text-slate-500">Total Penawaran</div>
                  <div className="font-bold text-[#1B5E99] tabular-nums">
                    {formatCurrency(qt.totalAmount, qt.currency)}
                  </div>
                </div>
              </div>
              {renderItemsTable(qt.items, qt.currency)}
            </>
          )}

          {rfq && (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-500">Judul RFQ</div>
                  <div className="font-semibold text-[#0B1B3A]">{rfq.title}</div>
                </div>
                <div>
                  <div className="text-slate-500">Deadline / Status</div>
                  <div className="font-semibold text-[#0B1B3A]">
                    {rfq.deadlineDate} · {rfq.status}
                  </div>
                </div>
              </div>
              {renderItemsTable(rfq.items, 'IDR')}
            </>
          )}

          {inv && (
            <>
              {renderInvoiceStepper()}
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-500">Jenis / Partner</div>
                  <div className="font-semibold text-[#0B1B3A]">
                    {inv.ledgerType === 'AR' ? 'Piutang (AR)' : 'Hutang (AP)'} — {inv.counterpartyName || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Referensi / Faktur Pajak</div>
                  <div className="font-semibold text-[#0B1B3A]">
                    {inv.referenceOrderNumber || '-'} {inv.taxInvoiceNumber ? `· ${inv.taxInvoiceNumber}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total Tagihan</div>
                  <div className="font-bold text-[#0B1B3A] tabular-nums">
                    {formatCurrency(inv.totalAmount, inv.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Sisa Tagihan (Balance Due)</div>
                  <div className="font-bold text-[#1B5E99] tabular-nums">
                    {formatCurrency(inv.balanceDue, inv.currency)}
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <div className="text-xs font-bold text-[#0B1B3A]">
                  {tr('Riwayat Pembayaran', 'Payment History')}
                </div>
                {!inv.payments || inv.payments.length === 0 ? (
                  <p className="text-xs text-slate-500">{tr('Belum ada pembayaran tercatat.', 'No payments recorded yet.')}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {inv.payments.map((p) => (
                      <div key={p.id} className="py-2 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-[#0B1B3A]">{p.paymentMethod}</div>
                          <div className="text-slate-500">
                            {p.referenceNo || '-'} · {p.paidAt.slice(0, 10)}
                          </div>
                        </div>
                        <div className="font-bold text-emerald-700 tabular-nums">
                          {formatCurrency(p.amount, p.currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {je && (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                <div>
                  <div className="text-slate-500">Tanggal / Jenis</div>
                  <div className="font-semibold text-[#0B1B3A]">
                    {je.entryDate} · {je.journalType}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Status</div>
                  <div>
                    <StatusLabel
                      status={je.status}
                      tone={je.status === 'Posted' ? 'success' : 'danger'}
                    />
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-slate-500">Deskripsi</div>
                  <div className="font-medium text-[#0B1B3A]">{je.description}</div>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Akun CoA</th>
                      <th className="px-3 py-2 text-right">Debit (IDR)</th>
                      <th className="px-3 py-2 text-right">Kredit (IDR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {je.lines.map((line, i) => (
                      <tr key={`${line.accountId}-${i}`}>
                        <td className="px-3 py-2">
                          <span className="font-mono font-semibold text-[#1B5E99]">{line.accountCode}</span>{' '}
                          <span className="text-[#0B1B3A]">{line.accountName}</span>
                          {line.memo && <div className="text-[11px] text-slate-500">{line.memo}</div>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {line.debitIdr > 0 ? formatCurrency(line.debitIdr, 'IDR') : '-'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {line.creditIdr > 0 ? formatCurrency(line.creditIdr, 'IDR') : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {prod && (() => {
            const stock = getProductStockBreakdown(prod.id, state);
            return (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3.5 border border-slate-200">
                  <div>
                    <div className="text-slate-500">Harga Beli</div>
                    <div className="font-bold text-[#0B1B3A] tabular-nums">
                      {formatCurrency(prod.buyPrice, prod.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Harga Jual</div>
                    <div className="font-bold text-[#1B5E99] tabular-nums">
                      {formatCurrency(prod.sellPrice, prod.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Kategori / Satuan</div>
                    <div className="font-semibold text-[#0B1B3A]">
                      {prod.categoryName || '-'} · {prod.uomCode}
                    </div>
                  </div>
                  {!prod.isService && (
                    <>
                      <div>
                        <div className="text-slate-500">Stok Fisik (On Hand)</div>
                        <div className="font-bold text-[#0B1B3A] tabular-nums">
                          {stock.onHand} {prod.uomCode}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Direservasi (SO)</div>
                        <div className="font-bold text-[#8F670D] tabular-nums">
                          {stock.reserved} {prod.uomCode}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Tersedia Jual (ATP)</div>
                        <div className="font-bold text-emerald-700 tabular-nums">
                          {stock.available} {prod.uomCode}
                        </div>
                      </div>
                    </>
                  )}
                </div>
                {prod.description && (
                  <div className="rounded-xl border border-slate-200 p-3.5">
                    <div className="font-semibold text-[#0B1B3A] mb-1">Deskripsi</div>
                    <p className="text-slate-600">{prod.description}</p>
                  </div>
                )}
              </div>
            );
          })()}

          {sup && (
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
              <div>
                <div className="text-slate-500">Kategori / Verifikasi</div>
                <div className="font-semibold text-[#0B1B3A]">
                  {sup.vendorCategory || '-'} · {sup.verificationStatus || 'Pending'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">NPWP / Pajak</div>
                <div className="font-semibold text-[#0B1B3A]">
                  {sup.npwp || '-'} ({sup.taxStatus || 'PKP'})
                </div>
              </div>
              <div>
                <div className="text-slate-500">Skema Bayar</div>
                <div className="font-semibold text-[#0B1B3A]">
                  {sup.paymentScheme || 'TOP'} ({sup.paymentTermDays} hari)
                </div>
              </div>
              <div>
                <div className="text-slate-500">Kontak PIC</div>
                <div className="font-semibold text-[#0B1B3A]">
                  {sup.contactPerson || '-'} · {sup.phone || '-'}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-slate-500">Alamat</div>
                <div className="font-medium text-[#0B1B3A]">{sup.address || '-'}</div>
              </div>
            </div>
          )}

          {cust && (
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5 border border-slate-200">
              <div>
                <div className="text-slate-500">Status Verifikasi</div>
                <div className="font-semibold text-[#0B1B3A]">{cust.verificationStatus || 'Pending'}</div>
              </div>
              <div>
                <div className="text-slate-500">Credit Limit</div>
                <div className="font-bold text-[#1B5E99] tabular-nums">
                  {formatCurrency(cust.creditLimit, 'IDR')}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Skema Bayar</div>
                <div className="font-semibold text-[#0B1B3A]">
                  {cust.paymentScheme || 'CBD'} ({cust.paymentTermDays} hari)
                </div>
              </div>
              <div>
                <div className="text-slate-500">NPWP</div>
                <div className="font-semibold text-[#0B1B3A]">{cust.npwp || '-'}</div>
              </div>
              <div className="col-span-2">
                <div className="text-slate-500">Alamat Pengiriman</div>
                <div className="font-medium text-[#0B1B3A]">
                  {cust.shippingAddress || cust.address || '-'}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
