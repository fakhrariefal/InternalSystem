import { AlertTriangle, Plus, Trash2, Upload } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { toast } from 'sonner';
import { OrderTermsFormSection } from '../../../components/OrderTermsFormSection';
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
            {/* Section 1: Header Info */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Informasi Pembelian
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="space-y-1.5 col-span-2">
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
                <div className="space-y-1.5 col-span-2">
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
                <div className="space-y-1.5 col-span-1 lg:col-span-2">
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
                <div className="space-y-1.5 col-span-1 lg:col-span-2">
                  <Label htmlFor="po-date">Target Kirim</Label>
                  <Input
                    id="po-date"
                    type="date"
                    required
                    value={expectedDate}
                    onChange={(e) => setExpectedDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600">
                <span>
                  Otoritas Approval (Batas Manager:{' '}
                  <span className="font-mono font-medium text-[#0B1B3A]">
                    {formatCurrency(managerLimitIdr, 'IDR')}
                  </span>
                  )
                </span>
                <StatusLabel
                  status={previewNeedsDirector ? 'Approval Direktur' : 'Approval Manager'}
                  tone={previewNeedsDirector ? 'warning' : 'info'}
                />
              </div>

              {!supplierEligibility.allowed && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Transaksi Membutuhkan Verifikasi Admin</div>
                    <div>{supplierEligibility.reason}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Section 2: Items & Services */}
            <div className="border-t border-slate-100 pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Daftar Item &amp; Jasa ({draftItems.length})
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDraftItems((prev) => [...prev, buildPoManualServiceRow()])}
                    className="border-[#BFD9EF] text-[#154C7E] hover:bg-[#EBF3FA]"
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

              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_88px_148px_132px_36px] gap-2.5 px-3.5 py-2.5 bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <div>Produk / Jasa Manual</div>
                  <div className="text-right">Qty</div>
                  <div className="text-right">Harga ({currency})</div>
                  <div className="text-right">Subtotal</div>
                  <div />
                </div>

                <div className="divide-y divide-slate-100">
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
                            <Label className="text-[11px] text-slate-500">
                              {isManualSvc ? `Service #${idx + 1}` : `Item #${idx + 1}`}
                            </Label>
                            {draftItems.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Hapus baris ${idx + 1}`}
                                onClick={() =>
                                  setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-xs font-medium text-red-600 hover:underline cursor-pointer"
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
                              <span className="text-[#154C7E] font-medium">
                                Service / Non-Stok · Otomatis masuk Beban Operasional (tidak
                                menambah stok)
                              </span>
                            ) : (
                              <span className="text-slate-500">
                                Barang Stok · {prod?.uomCode || row.uomCode || 'PCS'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="col-span-4 md:col-span-1 space-y-1">
                          <Label className="text-[11px] text-slate-500 md:hidden">Qty</Label>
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
                          <Label className="text-[11px] text-slate-500 md:hidden">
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

                        <div className="col-span-12 md:col-span-1 flex items-center justify-between md:justify-end md:h-10 text-xs font-mono tabular-nums font-semibold text-[#0B1B3A] pt-1 md:pt-0">
                          <span className="text-[11px] font-sans font-normal text-slate-500 md:hidden">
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
                              className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50"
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

            {/* Section 3: Notes & Attachment */}
            <div className="border-t border-slate-100 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  className="flex items-center gap-2.5 border border-dashed border-slate-300 rounded-lg p-3.5 text-xs text-slate-600 cursor-pointer hover:bg-slate-50 min-h-[82px]"
                >
                  <Upload className="h-4 w-4 text-[#1B5E99] shrink-0" />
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

            {/* Section 4: Footer Left (Terms & Conditions) + Right (Ringkasan Total) */}
            <OrderTermsFormSection
              idPrefix="po"
              docType="PURCHASE_ORDER"
              paymentTerm={poPaymentTerm}
              onPaymentTermChange={(term) => {
                setPoPaymentTerm(term);
                if (term !== 'Custom') setPoPaymentTermCustom('');
              }}
              paymentTermCustom={poPaymentTermCustom}
              onPaymentTermCustomChange={setPoPaymentTermCustom}
              incoterm={poIncoterm}
              onIncotermChange={(nextIncoterm) => {
                setPoIncoterm(nextIncoterm);
                const wh = warehouses.find((w) => w.id === warehouseId);
                setPoDeliveryLocation(
                  getDefaultPoDeliveryLocation(nextIncoterm, selectedSupplier, wh, settings)
                );
              }}
              deliveryLocation={poDeliveryLocation}
              onDeliveryLocationChange={setPoDeliveryLocation}
              termsAndConditions={poTerms}
              onTermsAndConditionsChange={setPoTerms}
              sourceBadge={
                selectedSupplier ? `Default Master Vendor (${selectedSupplier.code})` : undefined
              }
              onResetDefaultTerms={() => setPoTerms(getDefaultPurchaseOrderTerms())}
              currency={currency}
              subtotal={previewTotals.subtotal}
              taxAmount={previewTotals.taxAmount}
              totalAmount={previewTotals.totalAmount}
              companyIsPkp={companyIsPkp}
              effectiveTaxRate={effectiveTaxRate}
              extraTotalsNode={
                <div className="space-y-1 text-slate-600">
                  {currency === 'USD' && (
                    <div className="flex items-center justify-between gap-2">
                      <span>Estimasi IDR</span>
                      <strong className="font-mono text-[#0B1B3A]">
                        {formatCurrency(previewTotalIdr, 'IDR')}
                      </strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span>Otoritas Approval</span>
                    <span className="font-semibold text-[#0B1B3A]">
                      {previewNeedsDirector ? 'Direktur' : 'Manager'}
                    </span>
                  </div>
                </div>
              }
            />
          </DialogBody>

          <DialogFooter>
            <div className="text-xs text-slate-600 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span>
                  Subtotal:{' '}
                  <strong className="font-mono text-[#0B1B3A]">
                    {formatCurrency(previewTotals.subtotal, currency)}
                  </strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  {companyIsPkp ? `PPN (${effectiveTaxRate}%):` : 'PPN (Non-PKP · 0%):'}{' '}
                  <strong className="font-mono text-[#0B1B3A]">
                    {formatCurrency(previewTotals.taxAmount, currency)}
                  </strong>
                </span>
              </div>
              <div className="text-sm font-bold text-[#0B1B3A] font-mono tabular-nums">
                Grand Total: {formatCurrency(previewTotals.totalAmount, currency)}
              </div>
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
