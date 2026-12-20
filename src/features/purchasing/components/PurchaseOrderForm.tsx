import { AlertTriangle, FileCheck2, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { toast } from 'sonner';
import { OrderTotalSummaryCard } from '../../../components/OrderTotalSummaryCard';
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
  NativeSelect,
  StatusLabel,
  Textarea,
} from '../../../components/ui/primitives';
import { formatCurrency, getPartnerVerificationStatus } from '../../../models/erpLogic';
import {
  getDefaultPoDeliveryLocation,
  getDefaultPurchaseOrderTerms,
  INCOTERM_OPTIONS,
  MANDATORY_PO_ATTACHMENT_NOTE,
  PAYMENT_TERM_OPTIONS,
} from '../../../models/orderTerms';
import type {
  CompanySettings,
  CurrencyCode,
  PaymentTermOption,
  Product,
  Supplier,
  Warehouse,
} from '../../../models/types';
import type { DraftPoRow } from './purchasingShared';
import { sanitizeDigits } from './purchasingShared';

export interface PurchaseOrderFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suppliers: Supplier[];
  warehouses: Warehouse[];
  products: Product[];
  settings: CompanySettings;
  supplierId: string;
  setSupplierId: Dispatch<SetStateAction<string>>;
  warehouseId: string;
  setWarehouseId: Dispatch<SetStateAction<string>>;
  currency: CurrencyCode;
  setCurrency: Dispatch<SetStateAction<CurrencyCode>>;
  expectedDate: string;
  setExpectedDate: Dispatch<SetStateAction<string>>;
  notes: string;
  setNotes: Dispatch<SetStateAction<string>>;
  docFile: File | null;
  setDocFile: Dispatch<SetStateAction<File | null>>;
  poPaymentTerm: PaymentTermOption;
  setPoPaymentTerm: Dispatch<SetStateAction<PaymentTermOption>>;
  poPaymentTermCustom: string;
  setPoPaymentTermCustom: Dispatch<SetStateAction<string>>;
  poIncoterm: string;
  setPoIncoterm: Dispatch<SetStateAction<string>>;
  poDeliveryLocation: string;
  setPoDeliveryLocation: Dispatch<SetStateAction<string>>;
  poTerms: string;
  setPoTerms: Dispatch<SetStateAction<string>>;
  draftItems: DraftPoRow[];
  setDraftItems: Dispatch<SetStateAction<DraftPoRow[]>>;
  isSubmittingPo: boolean;
  setIsSubmittingPo: Dispatch<SetStateAction<boolean>>;
  selectedSupplier?: Supplier;
  managerLimitIdr: number;
  previewTotals: { subtotal: number; taxAmount: number; totalAmount: number };
  previewTotalIdr: number;
  previewNeedsDirector: boolean;
  supplierEligibility: { allowed: boolean; reason?: string };
  companyIsPkp: boolean;
  effectiveTaxRate: number;
  applyVendorDefaultsToPo: (
    supId: string,
    whId: string,
    overrideIncoterm?: string,
    resetTermsText?: boolean
  ) => void;
  buildPoManualServiceRow: () => DraftPoRow;
  onCreatePurchaseOrder: (payload: {
    supplierId: string;
    warehouseId: string;
    currency: CurrencyCode;
    expectedDate: string;
    notes: string;
    paymentTerm: PaymentTermOption;
    paymentTermCustom: string;
    incoterm: string;
    deliveryLocation: string;
    termsAndConditions: string;
    items: DraftPoRow[];
    submitImmediately: boolean;
    attachmentFile: File | null;
  }) => Promise<boolean>;
}

export function PurchaseOrderForm({
  open,
  onOpenChange,
  suppliers,
  warehouses,
  products,
  settings,
  supplierId,
  setSupplierId,
  warehouseId,
  setWarehouseId,
  currency,
  setCurrency,
  expectedDate,
  setExpectedDate,
  notes,
  setNotes,
  docFile,
  setDocFile,
  poPaymentTerm,
  setPoPaymentTerm,
  poPaymentTermCustom,
  setPoPaymentTermCustom,
  poIncoterm,
  setPoIncoterm,
  poDeliveryLocation,
  setPoDeliveryLocation,
  poTerms,
  setPoTerms,
  draftItems,
  setDraftItems,
  isSubmittingPo,
  setIsSubmittingPo,
  selectedSupplier,
  managerLimitIdr,
  previewTotals,
  previewTotalIdr,
  previewNeedsDirector,
  supplierEligibility,
  companyIsPkp,
  effectiveTaxRate,
  applyVendorDefaultsToPo,
  buildPoManualServiceRow,
  onCreatePurchaseOrder,
}: PurchaseOrderFormProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" structured>
        <DialogHeader structured>
          <DialogTitle>Buat Purchase Order Baru</DialogTitle>
          <DialogDescription>
            Pilih supplier, gudang tujuan, dan item barang atau jasa operasional yang dipesan.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            if (isSubmittingPo) return;

            const effectiveSupplier = suppliers.find((s) => s.id === supplierId) || suppliers[0];
            const effectiveWarehouse =
              warehouses.find((w) => w.id === warehouseId) || warehouses[0];

            if (!effectiveSupplier || !effectiveWarehouse) {
              toast.error('Data Supplier atau Gudang tujuan belum tersedia di Master Data.');
              return;
            }
            if (!expectedDate) {
              toast.error('Target tanggal pengiriman PO wajib diisi.');
              return;
            }
            if (poPaymentTerm === 'Custom' && !poPaymentTermCustom.trim()) {
              toast.error('Detail Payment Term Custom wajib diisi pada bagian Terms & Conditions.');
              return;
            }
            const effectiveDeliveryLoc =
              poDeliveryLocation.trim() ||
              getDefaultPoDeliveryLocation(
                poIncoterm,
                effectiveSupplier,
                effectiveWarehouse,
                settings
              );
            if (!effectiveDeliveryLoc) {
              toast.error('Lokasi pengiriman (Incoterms) wajib diisi.');
              return;
            }

            const normalizedItems = draftItems.map((row) => {
              if (!row.isManualService && !row.productId && products[0]) {
                return {
                  ...row,
                  productId: products[0].id,
                  unitPrice: row.unitPrice || products[0].buyPrice,
                  isService: Boolean(products[0].isService),
                  productName: products[0].name,
                  sku: products[0].sku,
                  uomCode: products[0].uomCode,
                };
              }
              return row;
            });

            const invalidManualIdx = normalizedItems.findIndex(
              (it) =>
                (it.isManualService ||
                  (it.isService && !products.some((p) => p.id === it.productId))) &&
                !(it.productName || '').trim()
            );
            if (invalidManualIdx >= 0) {
              toast.error(`Tuliskan nama / keterangan jasa pada baris #${invalidManualIdx + 1}.`);
              return;
            }
            const invalidQtyIdx = normalizedItems.findIndex(
              (it) => !Number.isFinite(Number(it.qty)) || Number(it.qty) < 1
            );
            if (invalidQtyIdx >= 0) {
              toast.error(`Qty item pada baris #${invalidQtyIdx + 1} harus minimal 1.`);
              return;
            }

            setIsSubmittingPo(true);
            try {
              const ok = await onCreatePurchaseOrder({
                supplierId: effectiveSupplier.id,
                warehouseId: effectiveWarehouse.id,
                currency,
                expectedDate,
                notes,
                paymentTerm: poPaymentTerm,
                paymentTermCustom: poPaymentTermCustom,
                incoterm: poIncoterm,
                deliveryLocation: effectiveDeliveryLoc,
                termsAndConditions: poTerms,
                items: normalizedItems,
                submitImmediately: true,
                attachmentFile: docFile,
              });
              if (ok) {
                onOpenChange(false);
                setDocFile(null);
                setNotes('');
                if (products[0]) {
                  setDraftItems([
                    {
                      productId: products[0].id,
                      qty: 10,
                      unitPrice: products[0].buyPrice || 100000,
                    },
                  ]);
                }
              }
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Gagal membuat Purchase Order.');
            } finally {
              setIsSubmittingPo(false);
            }
          }}
        >
          <DialogBody>
            {/* Section 1: Informasi Header */}
            <section aria-label="Informasi Header" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3A] dark:text-slate-100">
                  1. Informasi Header
                </h3>
                <StatusLabel
                  status={previewNeedsDirector ? 'Approval Direktur' : 'Approval Manager'}
                  tone={previewNeedsDirector ? 'warning' : 'info'}
                />
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/55 p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="po-sup">Supplier</Label>
                    <NativeSelect
                      id="po-sup"
                      value={supplierId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSupplierId(id);
                        applyVendorDefaultsToPo(id, warehouseId, undefined, false);
                      }}
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.defaultCurrency} · {getPartnerVerificationStatus(s)})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="po-wh">Gudang Tujuan</Label>
                    <NativeSelect
                      id="po-wh"
                      value={warehouseId}
                      onChange={(e) => {
                        const nextWhId = e.target.value;
                        setWarehouseId(nextWhId);
                        if (!poIncoterm.startsWith('EXW')) {
                          const wh = warehouses.find((w) => w.id === nextWhId);
                          setPoDeliveryLocation(
                            getDefaultPoDeliveryLocation(
                              poIncoterm,
                              selectedSupplier,
                              wh,
                              settings
                            )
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

                  <div className="space-y-1.5">
                    <Label htmlFor="po-date">Target Kirim</Label>
                    <Input
                      id="po-date"
                      type="date"
                      required
                      value={expectedDate}
                      onChange={(e) => setExpectedDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-curr">Mata Uang</Label>
                    <NativeSelect
                      id="po-curr"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    >
                      <option value="IDR">IDR (Rupiah)</option>
                      <option value="USD">USD (Dollar)</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-payment-term">Payment Term</Label>
                    <NativeSelect
                      id="po-payment-term"
                      value={poPaymentTerm}
                      onChange={(e) => {
                        const term = e.target.value as PaymentTermOption;
                        setPoPaymentTerm(term);
                        if (term !== 'Custom') setPoPaymentTermCustom('');
                      }}
                    >
                      {PAYMENT_TERM_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="po-incoterm">Incoterms</Label>
                    <NativeSelect
                      id="po-incoterm"
                      value={poIncoterm}
                      onChange={(e) => {
                        const nextIncoterm = e.target.value;
                        setPoIncoterm(nextIncoterm);
                        const wh = warehouses.find((w) => w.id === warehouseId);
                        setPoDeliveryLocation(
                          getDefaultPoDeliveryLocation(nextIncoterm, selectedSupplier, wh, settings)
                        );
                      }}
                    >
                      {INCOTERM_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {poPaymentTerm === 'Custom' && (
                    <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                      <Label htmlFor="po-payment-custom">Detail Payment Term Custom</Label>
                      <Input
                        id="po-payment-custom"
                        required
                        placeholder="Contoh: DP 30% + Pelunasan 70% TOP 21 Hari Kalender setelah BAST"
                        value={poPaymentTermCustom}
                        onChange={(e) => setPoPaymentTermCustom(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                    <Label htmlFor="po-delivery-loc">Lokasi Pengiriman (Incoterms)</Label>
                    <Input
                      id="po-delivery-loc"
                      required
                      placeholder="Alamat gudang pembeli / titik serah terima barang..."
                      value={poDeliveryLocation}
                      onChange={(e) => setPoDeliveryLocation(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.07] text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Batas Approval Manager:{' '}
                    <span className="font-mono tabular-nums font-medium text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(managerLimitIdr, 'IDR')}
                    </span>
                  </span>
                  {selectedSupplier && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Default Master Vendor: <strong className="text-[#0B1B3A] dark:text-slate-100">{selectedSupplier.code}</strong>
                    </span>
                  )}
                </div>
              </div>

              {!supplierEligibility.allowed && (
                <div className="rounded-lg border border-red-200 dark:border-rose-500/25 bg-red-50 dark:bg-rose-500/12 px-3.5 py-2.5 text-xs text-red-800 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Transaksi Membutuhkan Verifikasi Admin</div>
                    <div>{supplierEligibility.reason}</div>
                  </div>
                </div>
              )}
            </section>

            {/* Section 2: Line Items */}
            <section aria-label="Line Items" className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3A] dark:text-slate-100">
                  2. Line Items — Daftar Item &amp; Jasa ({draftItems.length})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDraftItems((prev) => [...prev, buildPoManualServiceRow()])}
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
                      setDraftItems((prev) => [
                        ...prev,
                        {
                          productId: p.id,
                          qty: 1,
                          unitPrice: p.buyPrice,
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
                  <div className="text-right">Harga ({currency})</div>
                  <div className="text-right">Subtotal</div>
                  <div />
                </div>

                <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {draftItems.map((row, idx) => {
                    const prod = products.find((pr) => pr.id === row.productId);
                    const isManualSvc = Boolean(row.isManualService || (row.isService && !prod));
                    const isSvc = Boolean(row.isService || prod?.isService);
                    const lineTotal = (row.qty || 0) * (row.unitPrice || 0);
                    return (
                      <div
                        key={row.productId && isManualSvc ? row.productId : `po_row_${idx}`}
                        className="p-3.5 md:py-3 md:px-3.5 grid grid-cols-12 md:grid-cols-[minmax(0,1fr)_88px_148px_132px_36px] gap-2.5 items-start"
                      >
                        <div className="col-span-12 md:col-span-1 space-y-1">
                          <div className="flex items-center justify-between md:hidden">
                            <Label className="text-[11px] text-slate-500 dark:text-slate-400">
                              {isManualSvc ? `Service #${idx + 1}` : `Item #${idx + 1}`}
                            </Label>
                            {draftItems.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Hapus baris ${idx + 1}`}
                                onClick={() =>
                                  setDraftItems((prev) => prev.filter((_, i) => i !== idx))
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
                              aria-label={`Nama service baris ${idx + 1}`}
                              placeholder="Ketik nama jasa (misal: Jasa pengiriman, angkut, packing)"
                              value={row.productName || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, productName: val } : it))
                                );
                              }}
                            />
                          ) : (
                            <NativeSelect
                              aria-label={`Produk baris ${idx + 1}`}
                              value={row.productId}
                              onChange={(e) => {
                                const pid = e.target.value;
                                const p = products.find((pr) => pr.id === pid);
                                setDraftItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          productId: pid,
                                          unitPrice: p?.buyPrice ?? it.unitPrice,
                                          isService: Boolean(p?.isService),
                                          isManualService: false,
                                          productName: p?.name,
                                          sku: p?.sku,
                                          uomCode: p?.uomCode,
                                        }
                                      : it
                                  )
                                );
                              }}
                            >
                              {products.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.sku} — {p.name}
                                  {p.isService ? ' [Service / Non-Stok]' : ''}
                                </option>
                              ))}
                            </NativeSelect>
                          )}

                          <div className="text-[11px] pl-0.5">
                            {isSvc ? (
                              <span className="text-[#154C7E] dark:text-sky-300 font-medium">
                                Service / Non-Stok · Otomatis masuk Beban Operasional (tidak
                                menambah stok)
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">
                                Barang Stok · {prod?.uomCode || row.uomCode || 'PCS'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="col-span-4 md:col-span-1 space-y-1">
                          <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">Qty</Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            aria-label={`Qty baris ${idx + 1}`}
                            value={row.qty === 0 ? '' : String(row.qty)}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              setDraftItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qty: clean ? Number(clean) : 0 } : it
                                )
                              );
                            }}
                            className="text-right font-mono tabular-nums"
                          />
                        </div>

                        <div className="col-span-8 md:col-span-1 space-y-1">
                          <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">
                            {isSvc ? `Biaya (${currency})` : `Harga (${currency})`}
                          </Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            aria-label={`Harga baris ${idx + 1}`}
                            value={row.unitPrice === 0 ? '' : String(row.unitPrice)}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              setDraftItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, unitPrice: clean ? Number(clean) : 0 } : it
                                )
                              );
                            }}
                            className="text-right font-mono tabular-nums"
                          />
                        </div>

                        <div className="col-span-12 md:col-span-1 flex items-center justify-between md:justify-end md:h-10 text-xs font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100 pt-1 md:pt-0">
                          <span className="text-[11px] font-sans font-normal text-slate-500 dark:text-slate-400 md:hidden">
                            Subtotal baris
                          </span>
                          <span>{formatCurrency(lineTotal, currency)}</span>
                        </div>

                        <div className="hidden md:flex items-center justify-center h-10">
                          {draftItems.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Hapus baris ${idx + 1}`}
                              onClick={() =>
                                setDraftItems((prev) => prev.filter((_, i) => i !== idx))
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
            </section>

            {/* Catatan, Dokumen & Terms & Conditions */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-4">
              <div
                role="note"
                className="rounded-lg border border-amber-300/90 dark:border-amber-500/35 bg-amber-50/90 dark:bg-amber-500/12 px-3.5 py-2.5 text-[11.5px] text-amber-950 dark:text-amber-200 flex items-start gap-2"
              >
                <FileCheck2 className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Catatan Wajib Dokumen Supplier: </span>
                  <span>{MANDATORY_PO_ATTACHMENT_NOTE}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="po-notes">Catatan Pembelian (Opsional)</Label>
                  <Textarea
                    id="po-notes"
                    rows={3}
                    placeholder="Instruksi khusus pengiriman atau detail tambahan internal..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="po-doc">Dokumen Pendukung (Quotation / Proforma)</Label>
                  <label
                    htmlFor="po-doc"
                    className="flex items-center gap-2.5 border border-dashed border-slate-300 dark:border-white/[0.14] rounded-lg p-3.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.05] min-h-[88px]"
                  >
                    <Upload className="h-4 w-4 text-[#1B5E99] dark:text-sky-400 shrink-0" />
                    <span className="truncate">
                      {docFile ? docFile.name : 'Unggah PDF / gambar quotation supplier'}
                    </span>
                    <input
                      id="po-doc"
                      type="file"
                      className="sr-only"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="po-terms-text">
                    Terms &amp; Conditions (Syarat &amp; Ketentuan B2B)
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setPoTerms(getDefaultPurchaseOrderTerms())}
                    className="h-7 px-2 text-[11px] text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Default B2B
                  </Button>
                </div>
                <Textarea
                  id="po-terms-text"
                  rows={3}
                  value={poTerms}
                  onChange={(e) => setPoTerms(e.target.value)}
                  placeholder="Syarat pembayaran, ketentuan pengiriman, garansi/klaim, dan klausul B2B..."
                  className="bg-white dark:bg-[#111827] text-xs leading-relaxed min-h-[84px]"
                />
              </div>
            </div>

          </DialogBody>

          {/* Section 3: Ringkasan Total (Sticky above action bar) */}
          <OrderTotalSummaryCard
            currency={currency}
            subtotal={previewTotals.subtotal}
            discountAmount={0}
            taxAmount={previewTotals.taxAmount}
            totalAmount={previewTotals.totalAmount}
            companyIsPkp={companyIsPkp}
            effectiveTaxRate={effectiveTaxRate}
            extraMeta={
              <>
                {currency === 'USD' && (
                  <span>
                    Estimasi IDR:{' '}
                    <strong className="font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(previewTotalIdr, 'IDR')}
                    </strong>
                  </span>
                )}
                <span>
                  Otoritas Approval:{' '}
                  <strong className="text-[#0B1B3A] dark:text-slate-100">
                    {previewNeedsDirector ? 'Direktur' : 'Manager'}
                  </strong>
                </span>
              </>
            }
          />

          <DialogFooter>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {draftItems.length} item ·{' '}
              <span className="font-medium text-[#0B1B3A] dark:text-slate-100">
                {previewNeedsDirector ? 'Approval Direktur' : 'Approval Manager'}
              </span>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Batal
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={isSubmittingPo || !supplierEligibility.allowed}
              >
                {isSubmittingPo ? 'Menyimpan...' : 'Simpan & Ajukan Approval'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
