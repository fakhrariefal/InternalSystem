import {
  BookOpen,
  CheckCircle2,
  Copy,
  History,
  Layers,
  Lock,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import {
  findMatchingCatalogItemForProduct,
  getCategoryPathLabels,
  getItemGalleryImages,
} from '../models/catalogModel';
import {
  canDeleteDocumentSafely,
  formatApprovalTriggerReasonLabel,
  formatCurrency,
  formatFieldLevelAuditEntries,
  getProductLeadTimeDays,
  isIndentNonStockProduct,
  isLowStockProduct,
} from '../models/erpLogic';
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
import { sanitizeRichHtml } from '../models/richTextSanitizer';
import type { AppModule, ErpState, Product, UserRole } from '../models/types';
import { CatalogProductImage } from './CatalogProductImage';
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

function ProductSuperDetailBody({
  prod,
  state,
}: {
  prod: Product;
  state: ErpState;
}) {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const stock = getProductStockBreakdown(prod.id, state);
  const gallery = getItemGalleryImages({
    imageUrl: prod.imageUrl,
    galleryImages: prod.galleryImages,
  });
  const safePhotoIdx = activePhotoIdx < gallery.length ? activePhotoIdx : 0;
  const activePhotoSrc = gallery[safePhotoIdx] || prod.imageUrl;

  const hierarchyPath = getCategoryPathLabels(
    state.catalogCategories,
    prod.catalogCategoryId,
    prod.subCategoryId,
    prod.subSubCategoryId,
    {
      categoryName: prod.categoryName,
      subCategoryName: prod.subCategoryName,
      subSubCategoryName: prod.subSubCategoryName,
    }
  );

  const linkedCatalog = findMatchingCatalogItemForProduct(prod, state.catalogItems);
  const sanitizedHtml = prod.descriptionHtml ? sanitizeRichHtml(prod.descriptionHtml) : '';

  const marginNominal = prod.sellPrice - prod.buyPrice;
  const marginPct = prod.sellPrice > 0 ? (marginNominal / prod.sellPrice) * 100 : 0;
  const isIndent = isIndentNonStockProduct(prod);
  const leadDays = getProductLeadTimeDays(prod);
  const lowStock = isLowStockProduct(prod);

  const activeWarehouses = state.warehouses.filter((w) => w.active);

  const relatedActivity = [
    ...state.purchaseOrders
      .filter((po) => po.items.some((it) => it.productId === prod.id))
      .map((po) => {
        const line = po.items.find((it) => it.productId === prod.id)!;
        return {
          id: `po_${po.id}`,
          type: 'PO' as const,
          docNumber: po.poNumber,
          partner: po.supplierName || '-',
          qtyLabel: `${line.qty} ${line.uomCode}`,
          status: po.status,
          date: (po.createdAt || '').slice(0, 10),
        };
      }),
    ...state.salesOrders
      .filter((so) => so.items.some((it) => it.productId === prod.id))
      .map((so) => {
        const line = so.items.find((it) => it.productId === prod.id)!;
        return {
          id: `so_${so.id}`,
          type: 'SO' as const,
          docNumber: so.soNumber,
          partner: so.customerName || '-',
          qtyLabel: `${line.qty} ${line.uomCode}`,
          status: so.status,
          date: (so.createdAt || '').slice(0, 10),
        };
      }),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  return (
    <div className="space-y-4 text-xs">
      {/* Gallery Hero & Primary Identity */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5">
        <div className="sm:col-span-5 space-y-2">
          <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-white">
            <CatalogProductImage
              src={activePhotoSrc}
              alt={prod.name}
              categoryName={hierarchyPath[0] || prod.categoryName}
              aspectClassName="aspect-[4/3]"
            />
            {gallery.length > 1 && (
              <span className="absolute bottom-2 right-2 rounded bg-[#0B1B3A]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                Foto {safePhotoIdx + 1} / {gallery.length}
              </span>
            )}
          </div>
          {gallery.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {gallery.map((url, idx) => (
                <button
                  key={`${url}_${idx}`}
                  type="button"
                  onClick={() => setActivePhotoIdx(idx)}
                  aria-label={`Lihat foto ${idx + 1} untuk ${prod.name}`}
                  className={cn(
                    'h-11 w-14 rounded-md overflow-hidden border shrink-0 cursor-pointer transition-all',
                    idx === safePhotoIdx
                      ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/30'
                      : 'border-slate-200 opacity-75 hover:opacity-100'
                  )}
                >
                  <img
                    src={url}
                    alt={`${prod.name} thumbnail ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="sm:col-span-7 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99]">
              {hierarchyPath.join(' › ') || prod.categoryName || 'Belum dikategorikan'}
            </div>
            <h3 className="text-base font-bold text-[#0B1B3A] leading-snug">
              {prod.name}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span className="font-mono font-semibold text-[#0B1B3A]">
                SKU: {prod.sku}
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Satuan: <strong className="text-[#0B1B3A]">{prod.uomCode}</strong></span>
              {prod.brand && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#0B1B3A]">
                    <Tag className="h-3 w-3 text-[#1B5E99]" />
                    {prod.brand}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <StatusLabel
                status={
                  prod.isService
                    ? 'Service / Jasa'
                    : isIndent
                      ? `Tidak Wajib Stok · LT ${leadDays} Hari`
                      : lowStock
                        ? `Stok Kritis (${stock.onHand} ${prod.uomCode})`
                        : `Stok Aman (${stock.onHand} ${prod.uomCode})`
                }
                tone={prod.isService ? 'info' : isIndent ? 'neutral' : lowStock ? 'danger' : 'success'}
              />
              <StatusLabel
                status={prod.active ? 'Aktif di ERP' : 'Non-Aktif'}
                tone={prod.active ? 'success' : 'neutral'}
              />
              <StatusLabel
                status={
                  linkedCatalog
                    ? linkedCatalog.published
                      ? 'Tayang E-Katalog Publik'
                      : 'Draft E-Katalog'
                    : 'Belum di E-Katalog'
                }
                tone={
                  linkedCatalog
                    ? linkedCatalog.published
                      ? 'info'
                      : 'warning'
                    : 'neutral'
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 text-[11px]">
            <div>
              <span className="text-slate-500 block">Kebijakan Stok</span>
              <span className="font-semibold text-[#0B1B3A]">
                {prod.isService
                  ? 'Jasa / Service (Tanpa Gudang)'
                  : isIndent
                    ? `Tidak Wajib Stok (Indent · LT ${leadDays} hr)`
                    : `Wajib Stok Gudang (LT ${leadDays} hr)`}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Pelacakan Batch / Expired</span>
              <span className="font-semibold text-[#0B1B3A]">
                {prod.isService ? 'Tidak Berlaku' : prod.trackSerialOrExpiry ? 'Aktif (Batch/Exp)' : 'Standar FIFO'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Pricing, Margin & Stock KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3.5 border border-slate-200">
        <div>
          <div className="text-slate-500">Harga Beli (HPP)</div>
          <div className="font-bold text-[#0B1B3A] tabular-nums mt-0.5">
            {formatCurrency(prod.buyPrice, prod.currency)}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Harga Jual Standar</div>
          <div className="font-bold text-[#1B5E99] tabular-nums mt-0.5">
            {formatCurrency(prod.sellPrice, prod.currency)}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Estimasi Margin</div>
          <div
            className={cn(
              'font-bold tabular-nums mt-0.5',
              marginNominal >= 0 ? 'text-emerald-700' : 'text-rose-600'
            )}
          >
            {formatCurrency(marginNominal, prod.currency)}{' '}
            <span className="text-[11px] font-semibold">({marginPct.toFixed(1)}%)</span>
          </div>
        </div>
        {!prod.isService && (
          <>
            <div>
              <div className="text-slate-500">Stok Fisik (On Hand)</div>
              <div className="font-bold text-[#0B1B3A] tabular-nums mt-0.5">
                {stock.onHand} {prod.uomCode}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Direservasi (SO)</div>
              <div className="font-bold text-[#8F670D] tabular-nums mt-0.5">
                {stock.reserved} {prod.uomCode}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Tersedia Jual (ATP)</div>
              <div className="font-bold text-emerald-700 tabular-nums mt-0.5">
                {stock.available} {prod.uomCode}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              {isIndent ? (
                <>
                  <span>
                    Kebijakan: <strong className="text-[#0B1B3A]">Tidak Wajib Stok (Indent)</strong>
                  </span>
                  <span>
                    Lead Time Pengadaan:{' '}
                    <strong className="text-[#0B1B3A] tabular-nums">{leadDays} Hari</strong>
                  </span>
                </>
              ) : (
                <>
                  <span>
                    Batas Minimum Stok: <strong className="text-[#0B1B3A] tabular-nums">{prod.minStock} {prod.uomCode}</strong>
                  </span>
                  <span>
                    Batas Maksimum Stok: <strong className="text-[#0B1B3A] tabular-nums">{prod.maxStock} {prod.uomCode}</strong>
                  </span>
                  <span>
                    Lead Time: <strong className="text-[#0B1B3A] tabular-nums">{leadDays} Hari</strong>
                  </span>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Highlights */}
      {prod.highlights && (
        <div className="rounded-xl border border-slate-200 bg-[#F4F7FB] px-3.5 py-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#1B5E99] mb-0.5">
            Highlight / Keunggulan Utama
          </div>
          <div className="text-xs font-medium text-[#0B1B3A]">{prod.highlights}</div>
        </div>
      )}

      {/* Rich HTML or Plain Description */}
      {(sanitizedHtml || prod.description) && (
        <div className="rounded-xl border border-slate-200 p-3.5 space-y-1.5">
          <div className="text-xs font-bold text-[#0B1B3A]">
            Deskripsi &amp; Spesifikasi Produk
          </div>
          {sanitizedHtml ? (
            <div
              className="text-xs text-slate-700 leading-relaxed space-y-1.5 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:text-[#0B1B3A] [&_h4]:text-xs [&_h4]:font-bold [&_h4]:text-[#1B5E99] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />
          ) : (
            <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
              {prod.description}
            </p>
          )}
        </div>
      )}

      {/* Product Variants */}
      {prod.variants && prod.variants.length > 0 && (
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-[#0B1B3A] flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-[#1B5E99]" />
            <span>Daftar Variasi / Tipe ({prod.variants.length})</span>
          </div>
          <table className="w-full text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-1.5 text-left font-semibold">Atribut</th>
                <th className="px-3 py-1.5 text-left font-semibold">Nama Variasi</th>
                <th className="px-3 py-1.5 text-left font-semibold">SKU Varian</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {prod.variants.map((v) => (
                <tr key={v.id}>
                  <td className="px-3 py-1.5 font-medium text-[#1B5E99]">{v.attributeType || 'Tipe'}</td>
                  <td className="px-3 py-1.5 font-semibold text-[#0B1B3A]">{v.name}</td>
                  <td className="px-3 py-1.5 font-mono text-slate-600">{v.sku || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Per-Warehouse Breakdown */}
      {!prod.isService && activeWarehouses.length > 0 && (
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-[#0B1B3A]">
            Rincian Stok per Gudang
          </div>
          <table className="w-full text-xs">
            <thead className="bg-slate-50/70 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-1.5 text-left font-semibold">Gudang</th>
                <th className="px-3 py-1.5 text-right font-semibold">On Hand</th>
                <th className="px-3 py-1.5 text-right font-semibold">Reserved SO</th>
                <th className="px-3 py-1.5 text-right font-semibold">Tersedia (ATP)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeWarehouses.map((wh) => {
                const whStock = getProductStockBreakdown(prod.id, state, wh.id);
                return (
                  <tr key={wh.id}>
                    <td className="px-3 py-1.5">
                      <span className="font-semibold text-[#0B1B3A]">{wh.name}</span>{' '}
                      <span className="font-mono text-[10px] text-slate-500">({wh.code})</span>
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                      {whStock.onHand} {prod.uomCode}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[#8F670D]">
                      {whStock.reserved} {prod.uomCode}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-emerald-700">
                      {whStock.available} {prod.uomCode}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Recent Related PO & SO Activity */}
      <div className="rounded-xl border border-slate-200 overflow-hidden">
        <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-[#0B1B3A]">
          Aktivitas PO &amp; SO Terkait
        </div>
        {relatedActivity.length === 0 ? (
          <div className="px-3.5 py-3 text-xs text-slate-500">
            Belum ada transaksi Purchase Order atau Sales Order untuk produk ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {relatedActivity.map((act) => (
              <div key={act.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[#0B1B3A] truncate">
                    <span className="font-mono text-[#1B5E99] mr-1.5">{act.docNumber}</span>
                    <span>{act.partner}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {act.type === 'PO' ? 'Pembelian' : 'Penjualan'} · {act.qtyLabel} · {act.status}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                  {act.date}
                </span>
              </div>
            ))}
          </div>
        )}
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
  const [viewTab, setViewTab] = useState<'summary' | 'changelog'>('summary');

  useEffect(() => {
    setViewTab('summary');
  }, [drawerTarget?.entityType, drawerTarget?.id]);

  const entityType = drawerTarget?.entityType;
  const id = drawerTarget?.id || '';

  const po = entityType === 'purchase_order' ? state.purchaseOrders.find((x) => x.id === id) : undefined;
  const so = entityType === 'sales_order' ? state.salesOrders.find((x) => x.id === id) : undefined;
  const qt = entityType === 'sales_quotation' ? state.salesQuotations.find((x) => x.id === id) : undefined;
  const rfq = entityType === 'vendor_rfq' ? state.vendorRfqs.find((x) => x.id === id) : undefined;
  const inv = entityType === 'invoice' ? state.invoices.find((x) => x.id === id) : undefined;
  const je = entityType === 'journal_entry' ? state.journalEntries.find((x) => x.id === id) : undefined;
  const prod = entityType === 'product' ? state.products.find((x) => x.id === id) : undefined;
  const sup = entityType === 'supplier' ? state.suppliers.find((x) => x.id === id) : undefined;
  const cust = entityType === 'customer' ? state.customers.find((x) => x.id === id) : undefined;

  const changeLogEntries = useMemo(() => {
    if (!id) return [];
    const identifiers = [
      id,
      po?.poNumber,
      so?.soNumber,
      qt?.quotationNumber,
      rfq?.rfqNumber,
      inv?.invoiceNumber,
      je?.entryNumber,
      prod?.sku,
      sup?.code,
      sup?.name,
      cust?.code,
      cust?.name,
    ].filter((v): v is string => Boolean(v));
    return formatFieldLevelAuditEntries(state.auditLogs, identifiers);
  }, [
    cust?.code,
    cust?.name,
    id,
    inv?.invoiceNumber,
    je?.entryNumber,
    po?.poNumber,
    prod?.sku,
    qt?.quotationNumber,
    rfq?.rfqNumber,
    so?.soNumber,
    state.auditLogs,
    sup?.code,
    sup?.name,
  ]);

  if (!drawerTarget) return null;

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
      const relSo =
        inv.ledgerType === 'AR'
          ? state.salesOrders.find(
              (x) => x.id === inv.referenceOrderId || x.soNumber === inv.referenceOrderNumber
            )
          : undefined;
      const relPo =
        inv.ledgerType === 'AP'
          ? state.purchaseOrders.find(
              (x) => x.id === inv.referenceOrderId || x.poNumber === inv.referenceOrderNumber
            )
          : undefined;
      openPrintPreview(buildSalesInvoicePrintDoc(inv, state.settings, c, relSo, s, relPo));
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
  const linkedApprovalReq =
    po || so
      ? state.approvalRequests.find(
          (r) =>
            r.id === (po?.approvalRequestId || so?.approvalRequestId) ||
            (r.documentId === id &&
              r.documentType === (po ? 'PURCHASE_ORDER' : 'SALES_ORDER'))
        )
      : undefined;
  const activeDocLabel = po?.poNumber || so?.soNumber || inv?.invoiceNumber || je?.entryNumber || '';
  const activeDocStatus = po?.status || so?.status || inv?.status || je?.status;
  const deleteSafety = activeDocStatus
    ? canDeleteDocumentSafely({
        docLabel: activeDocLabel || id,
        status: activeDocStatus,
        paidAmount: inv?.paidAmount,
        fulfilledQtyTotal: (po || so)?.items.reduce((s, it) => s + (Number(it.fulfilledQty) || 0), 0),
      })
    : { allowed: true };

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

        {/* Section Tabs: Ringkasan vs Change Log / Audit Trail */}
        <div className="px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewTab('summary')}
              className={cn(
                'px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer',
                viewTab === 'summary'
                  ? 'border-[#1B5E99] text-[#0B1B3A]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              {tr('Ringkasan Dokumen', 'Document Summary')}
            </button>
            <button
              type="button"
              onClick={() => setViewTab('changelog')}
              className={cn(
                'px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer',
                viewTab === 'changelog'
                  ? 'border-[#1B5E99] text-[#0B1B3A]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              <History className="h-3.5 w-3.5 text-[#1B5E99]" />
              <span>{tr('Change Log / Audit Trail', 'Change Log / Audit Trail')}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-slate-700">
                {changeLogEntries.length}
              </span>
            </button>
          </div>
          {!deleteSafety.allowed && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <Lock className="h-3 w-3 text-[#1B5E99]" />
              Terposting (Reversal Only)
            </span>
          )}
        </div>

        {/* Action Toolbar */}
        {(canPrintCurrent || canCloneCurrent || prod) && (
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
            {prod && findMatchingCatalogItemForProduct(prod, state.catalogItems) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  closeDetailDrawer();
                  onNavigateModule('catalog');
                }}
              >
                <BookOpen className="h-3.5 w-3.5 text-[#1B5E99]" />
                {tr('Lihat di E-Katalog', 'View in E-Catalog')}
              </Button>
            )}
          </div>
        )}

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
          {viewTab === 'changelog' ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-[#F4F7FB] p-3.5 flex items-start justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-[#0B1B3A] flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-[#1B5E99]" />
                    <span>Jejak Perubahan Tingkat Field (Audit Trail)</span>
                  </div>
                  <p className="text-slate-600 mt-0.5">
                    Menampilkan riwayat perubahan field (nilai lama → nilai baru), aktor, dan timestamp yang bersifat immutable.
                  </p>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#1B5E99] tabular-nums shrink-0">
                  {changeLogEntries.length} Entri
                </span>
              </div>

              {changeLogEntries.length === 0 ? (
                <div className="rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                  Belum ada rekaman perubahan field untuk dokumen/data ini. Setiap pembaruan nilai akan tercatat otomatis di sini.
                </div>
              ) : (
                <div className="space-y-3">
                  {changeLogEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[#0B1B3A]">{entry.action}</span>
                            {entry.tableName && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                                {entry.tableName}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Oleh <strong className="text-slate-700">{entry.actorEmail}</strong> ({entry.actorRole})
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                          {(entry.createdAt || '').slice(0, 19).replace('T', ' ')}
                        </span>
                      </div>

                      {entry.summary && (
                        <div className="text-xs text-slate-700 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                          {entry.summary}
                        </div>
                      )}

                      {entry.diffs.length > 0 && (
                        <div className="rounded-lg border border-slate-200 overflow-hidden">
                          <table className="w-full text-[11px]">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-2.5 py-1.5 text-left font-semibold">Field</th>
                                <th className="px-2.5 py-1.5 text-left font-semibold">Nilai Lama (Old)</th>
                                <th className="px-2.5 py-1.5 text-left font-semibold">Nilai Baru (New)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono">
                              {entry.diffs.map((f, fIdx) => (
                                <tr key={`${entry.id}_${f.field}_${fIdx}`}>
                                  <td className="px-2.5 py-1.5 font-semibold text-[#0B1B3A] font-sans">
                                    {f.field}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-red-700 line-through tabular-nums">
                                    {f.oldValue}
                                  </td>
                                  <td className="px-2.5 py-1.5 font-semibold text-emerald-700 tabular-nums">
                                    {f.newValue}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {linkedApprovalReq && (
                <div
                  className={cn(
                    'rounded-xl border p-3 text-xs flex items-start justify-between gap-3',
                    linkedApprovalReq.status === 'Pending'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : linkedApprovalReq.status === 'Approved'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-rose-200 bg-rose-50 text-rose-900'
                  )}
                >
                  <div className="flex items-start gap-2">
                    {linkedApprovalReq.status === 'Approved' ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-bold">
                        Approval {linkedApprovalReq.requestNumber}: {linkedApprovalReq.status} (Otoritas{' '}
                        {linkedApprovalReq.requiredApproverRole})
                      </div>
                      {(linkedApprovalReq.triggerReasons.length > 0 ||
                        linkedApprovalReq.triggerSummary) && (
                        <div className="text-[11px]">
                          Alasan:{' '}
                          {linkedApprovalReq.triggerSummary ||
                            linkedApprovalReq.triggerReasons
                              .map((r) => formatApprovalTriggerReasonLabel(r))
                              .join(' · ')}
                        </div>
                      )}
                      {linkedApprovalReq.decisionNotes && (
                        <div className="text-[11px] italic">
                          Catatan {linkedApprovalReq.decidedByName || linkedApprovalReq.requiredApproverRole}: &ldquo;
                          {linkedApprovalReq.decisionNotes}&rdquo;
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {!deleteSafety.allowed && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-[#1B5E99] shrink-0" />
                  <span>{deleteSafety.reason}</span>
                </div>
              )}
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

          {prod && <ProductSuperDetailBody key={prod.id} prod={prod} state={state} />}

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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
