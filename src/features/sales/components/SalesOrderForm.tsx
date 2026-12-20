import { AlertTriangle, Plus, RotateCcw, Tag, Trash2 } from 'lucide-react';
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
  Textarea,
} from '../../../components/ui/primitives';
import { getProductStockBreakdown } from '../../../models/erpUpgrades';
import {
  formatApprovalTriggerReasonLabel,
  formatCurrency,
  getPartnerVerificationStatus,
  isBuyerTopScheme,
  resolveEffectiveUnitPrice,
} from '../../../models/erpLogic';
import {
  computeDueDateFromPaymentTerm,
  getDefaultSalesDeliveryLocation,
  getDefaultSalesOrderTerms,
  INCOTERM_OPTIONS,
  mapCustomerToPaymentTerm,
  PAYMENT_TERM_OPTIONS,
} from '../../../models/orderTerms';
import type {
  ApprovalTriggerReason,
  CurrencyCode,
  Customer,
  ErpState,
  PaymentTermOption,
  Warehouse,
} from '../../../models/types';
import type { DraftOrderRow } from './salesShared';
import { sanitizeDigits } from './salesShared';

export interface SalesOrderApprovalEvalView {
  blocked: boolean;
  blockReason?: string;
  needsApproval: boolean;
  requiredApproverRole: string;
  triggerReasons: ApprovalTriggerReason[];
  triggerSummary: string;
  roleMaxDiscountPercent: number;
}

export interface SalesOrderFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: ErpState;
  rate: number;
  customerId: string;
  setCustomerId: Dispatch<SetStateAction<string>>;
  warehouseId: string;
  setWarehouseId: Dispatch<SetStateAction<string>>;
  currency: CurrencyCode;
  setCurrency: Dispatch<SetStateAction<CurrencyCode>>;
  dueDate: string;
  setDueDate: Dispatch<SetStateAction<string>>;
  notes: string;
  setNotes: Dispatch<SetStateAction<string>>;
  soSourceQuotationId: string;
  setSoSourceQuotationId: Dispatch<SetStateAction<string>>;
  soSourceQuotationNumber: string;
  setSoSourceQuotationNumber: Dispatch<SetStateAction<string>>;
  soPaymentTerm: PaymentTermOption;
  setSoPaymentTerm: Dispatch<SetStateAction<PaymentTermOption>>;
  soPaymentTermCustom: string;
  setSoPaymentTermCustom: Dispatch<SetStateAction<string>>;
  soIncoterm: string;
  setSoIncoterm: Dispatch<SetStateAction<string>>;
  soDeliveryLocation: string;
  setSoDeliveryLocation: Dispatch<SetStateAction<string>>;
  soTerms: string;
  setSoTerms: Dispatch<SetStateAction<string>>;
  draftItems: DraftOrderRow[];
  setDraftItems: Dispatch<SetStateAction<DraftOrderRow[]>>;
  isSubmittingSo: boolean;
  setIsSubmittingSo: Dispatch<SetStateAction<boolean>>;
  effectiveCustomerId: string;
  effectiveWarehouseId: string;
  selectedCustomer?: Customer;
  openArIdr: number;
  overdueArIdr: number;
  roleMaxDiscountPercent: number;
  soApprovalEval: SalesOrderApprovalEvalView;
  buyerEligibility: { allowed: boolean; reason?: string };
  stockCheck: { sufficient: boolean };
  totals: { subtotal: number; taxAmount: number; totalAmount: number };
  companyIsPkp: boolean;
  effectiveTaxRate: number;
  applyContractPricesToItems: (
    items: DraftOrderRow[],
    targetCustomerId: string,
    targetCurr: CurrencyCode
  ) => DraftOrderRow[];
  applyQuotationToCreateSo: (quotationId: string) => void;
  buildManualServiceRow: () => DraftOrderRow;
  onCreateSalesOrder: (payload: {
    customerId: string;
    warehouseId: string;
    currency: CurrencyCode;
    dueDate: string;
    notes: string;
    paymentTerm: PaymentTermOption;
    paymentTermCustom: string;
    incoterm: string;
    deliveryLocation: string;
    termsAndConditions: string;
    quotationId?: string;
    quotationNumber?: string;
    items: DraftOrderRow[];
    confirmImmediately: boolean;
  }) => Promise<boolean>;
}

export function SalesOrderForm({
  open,
  onOpenChange,
  state,
  rate,
  customerId,
  setCustomerId,
  warehouseId,
  setWarehouseId,
  currency,
  setCurrency,
  dueDate,
  setDueDate,
  notes,
  setNotes,
  soSourceQuotationId,
  setSoSourceQuotationId,
  soSourceQuotationNumber,
  setSoSourceQuotationNumber,
  soPaymentTerm,
  setSoPaymentTerm,
  soPaymentTermCustom,
  setSoPaymentTermCustom,
  soIncoterm,
  setSoIncoterm,
  soDeliveryLocation,
  setSoDeliveryLocation,
  soTerms,
  setSoTerms,
  draftItems,
  setDraftItems,
  isSubmittingSo,
  setIsSubmittingSo,
  effectiveCustomerId,
  effectiveWarehouseId,
  selectedCustomer,
  openArIdr,
  overdueArIdr,
  roleMaxDiscountPercent,
  soApprovalEval,
  buyerEligibility,
  stockCheck,
  totals,
  companyIsPkp,
  effectiveTaxRate,
  applyContractPricesToItems,
  applyQuotationToCreateSo,
  buildManualServiceRow,
  onCreateSalesOrder,
}: SalesOrderFormProps) {
  const displayDiscountTotal = draftItems.reduce((sum, row) => {
    const listPrice = Number(row.listPrice ?? 0);
    const unitPrice = Number(row.unitPrice ?? 0);
    const qty = Number(row.qty ?? 0);
    if (listPrice > unitPrice && qty > 0) {
      return sum + (listPrice - unitPrice) * qty;
    }
    return sum;
  }, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" structured>
        <DialogHeader structured>
          <DialogTitle>Buat Sales Order Baru</DialogTitle>
          <DialogDescription>
            Lengkapi tujuan pengiriman, item produk, atau jasa tambahan. Stok gudang diverifikasi otomatis.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            if (isSubmittingSo) return;

            const finalCustomerId = effectiveCustomerId;
            const finalWarehouseId = effectiveWarehouseId;
            if (!finalCustomerId || !finalWarehouseId) {
              toast.error('Data Customer atau Gudang sumber belum tersedia.');
              return;
            }
            if (!dueDate.trim()) {
              toast.error('Tanggal Jatuh Tempo wajib diisi.');
              return;
            }
            if (draftItems.length === 0) {
              toast.error('Minimal 1 item produk/jasa wajib diisi.');
              return;
            }
            const invalidManualIdx = draftItems.findIndex(
              (it) =>
                (it.isManualService ||
                  (it.isService && !state.products.some((p) => p.id === it.productId))) &&
                !(it.productName || '').trim()
            );
            if (invalidManualIdx >= 0) {
              toast.error(`Nama jasa pada baris ke-${invalidManualIdx + 1} wajib diisi.`);
              return;
            }
            const invalidQtyIdx = draftItems.findIndex((it) => !it.qty || it.qty <= 0);
            if (invalidQtyIdx >= 0) {
              toast.error(`Kuantitas pada baris ke-${invalidQtyIdx + 1} harus lebih dari 0.`);
              return;
            }
            if (soPaymentTerm === 'Custom' && !soPaymentTermCustom.trim()) {
              toast.error('Termin pembayaran Custom wajib diisi.');
              return;
            }

            const finalCust = state.customers.find((c) => c.id === finalCustomerId);
            const finalWh = state.warehouses.find((w) => w.id === finalWarehouseId);
            const finalDeliveryLocation =
              soDeliveryLocation.trim() ||
              getDefaultSalesDeliveryLocation(soIncoterm, finalCust, finalWh);

            setIsSubmittingSo(true);
            try {
              const ok = await onCreateSalesOrder({
                customerId: finalCustomerId,
                warehouseId: finalWarehouseId,
                currency,
                dueDate,
                notes,
                paymentTerm: soPaymentTerm,
                paymentTermCustom: soPaymentTermCustom,
                incoterm: soIncoterm,
                deliveryLocation: finalDeliveryLocation,
                termsAndConditions: soTerms,
                quotationId: soSourceQuotationId || undefined,
                quotationNumber: soSourceQuotationNumber || undefined,
                items: draftItems,
                confirmImmediately: stockCheck.sufficient,
              });
              if (ok) {
                onOpenChange(false);
                setNotes('');
                setSoSourceQuotationId('');
                setSoSourceQuotationNumber('');
              }
            } finally {
              setIsSubmittingSo(false);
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
                {state.salesQuotations.filter((q) => q.status !== 'Rejected').length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    <Label
                      htmlFor="so-copy-qt"
                      className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap"
                    >
                      Salin dari Quotation:
                    </Label>
                    <NativeSelect
                      id="so-copy-qt"
                      value={soSourceQuotationId}
                      onChange={(e) => applyQuotationToCreateSo(e.target.value)}
                      className="h-8 min-h-[32px] md:min-h-[32px] text-xs w-56"
                    >
                      <option value="">-- Input Manual (Tanpa Ref. QT) --</option>
                      {state.salesQuotations
                        .filter((q) => q.status !== 'Rejected')
                        .map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.quotationNumber} · {q.customerName}
                          </option>
                        ))}
                    </NativeSelect>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-slate-50/55 p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="so-cus">Customer / Buyer</Label>
                    <NativeSelect
                      id="so-cus"
                      value={customerId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCustomerId(nextId);
                        setDraftItems((prev) => applyContractPricesToItems(prev, nextId, currency));
                        const cus = state.customers.find((c) => c.id === nextId);
                        const wh: Warehouse | undefined = state.warehouses.find(
                          (w) => w.id === warehouseId
                        );
                        if (cus && !soSourceQuotationId) {
                          const mapped = mapCustomerToPaymentTerm(cus);
                          setSoPaymentTerm(mapped.paymentTerm);
                          setSoPaymentTermCustom(mapped.paymentTermCustom);
                          setDueDate(
                            computeDueDateFromPaymentTerm(
                              mapped.paymentTerm,
                              mapped.paymentTermCustom
                            )
                          );
                          setSoDeliveryLocation(
                            getDefaultSalesDeliveryLocation(soIncoterm, cus, wh)
                          );
                        }
                      }}
                    >
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.paymentScheme || `NET ${c.paymentTermDays}`} ·{' '}
                          {getPartnerVerificationStatus(c)})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="so-wh">Gudang Sumber</Label>
                    <NativeSelect
                      id="so-wh"
                      value={warehouseId}
                      onChange={(e) => {
                        const nextWhId = e.target.value;
                        setWarehouseId(nextWhId);
                        if (soIncoterm.startsWith('EXW')) {
                          const wh = state.warehouses.find((w) => w.id === nextWhId);
                          setSoDeliveryLocation(
                            getDefaultSalesDeliveryLocation(soIncoterm, selectedCustomer, wh)
                          );
                        }
                      }}
                    >
                      {state.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="so-due">Jatuh Tempo</Label>
                    <Input
                      id="so-due"
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="so-curr">Mata Uang</Label>
                    <NativeSelect
                      id="so-curr"
                      value={currency}
                      onChange={(e) => {
                        const nextCurr = e.target.value as CurrencyCode;
                        setCurrency(nextCurr);
                        setDraftItems((prev) =>
                          applyContractPricesToItems(prev, customerId, nextCurr)
                        );
                      }}
                    >
                      <option value="IDR">IDR (Rupiah)</option>
                      <option value="USD">USD (Dollar)</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="so-payment-term">Payment Term</Label>
                    <NativeSelect
                      id="so-payment-term"
                      value={soPaymentTerm}
                      onChange={(e) => {
                        const term = e.target.value as PaymentTermOption;
                        setSoPaymentTerm(term);
                        if (term !== 'Custom') {
                          setSoPaymentTermCustom('');
                          setDueDate(computeDueDateFromPaymentTerm(term));
                        }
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
                    <Label htmlFor="so-incoterm">Incoterms</Label>
                    <NativeSelect
                      id="so-incoterm"
                      value={soIncoterm}
                      onChange={(e) => {
                        const nextInc = e.target.value;
                        setSoIncoterm(nextInc);
                        const wh = state.warehouses.find((w) => w.id === warehouseId);
                        setSoDeliveryLocation(
                          getDefaultSalesDeliveryLocation(nextInc, selectedCustomer, wh)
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

                  {soPaymentTerm === 'Custom' && (
                    <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                      <Label htmlFor="so-payment-custom">Detail Payment Term Custom</Label>
                      <Input
                        id="so-payment-custom"
                        required
                        placeholder="Contoh: DP 30% + Pelunasan 70% TOP 21 Hari Kalender setelah BAST"
                        value={soPaymentTermCustom}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSoPaymentTermCustom(val);
                          setDueDate(computeDueDateFromPaymentTerm('Custom', val));
                        }}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                    <Label htmlFor="so-delivery-loc">Lokasi Pengiriman (Incoterms)</Label>
                    <Input
                      id="so-delivery-loc"
                      required
                      placeholder="Alamat gudang pembeli / titik serah terima barang..."
                      value={soDeliveryLocation}
                      onChange={(e) => setSoDeliveryLocation(e.target.value)}
                    />
                  </div>
                </div>

                {selectedCustomer && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.07] text-xs text-slate-600 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Skema Bayar:{' '}
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {selectedCustomer.paymentScheme ||
                            `NET ${selectedCustomer.paymentTermDays} Hari`}
                        </strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        Status:{' '}
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {getPartnerVerificationStatus(selectedCustomer)}
                        </strong>
                      </span>
                      {(soSourceQuotationNumber || selectedCustomer) && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-[11px] text-[#154C7E] dark:text-sky-300 font-medium">
                            {soSourceQuotationNumber
                              ? `Disalin dari ${soSourceQuotationNumber}`
                              : `Default Buyer (${selectedCustomer.code})`}
                          </span>
                        </>
                      )}
                    </div>
                    {isBuyerTopScheme(selectedCustomer) && (
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        AR: {formatCurrency(openArIdr, 'IDR')}
                        {overdueArIdr > 0 && (
                          <span className="text-red-600 dark:text-rose-400 font-semibold">
                            {' '}
                            (Overdue: {formatCurrency(overdueArIdr, 'IDR')})
                          </span>
                        )}{' '}
                        / Limit:{' '}
                        <strong className="text-[#0B1B3A] dark:text-slate-100">
                          {formatCurrency(selectedCustomer.creditLimit, 'IDR')}
                        </strong>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {soApprovalEval.blocked ? (
                <div className="rounded-lg border border-red-200 dark:border-rose-500/25 bg-red-50 dark:bg-rose-500/12 px-3.5 py-2.5 text-xs text-red-800 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Transaksi Diblokir</div>
                    <div>{soApprovalEval.blockReason}</div>
                  </div>
                </div>
              ) : soApprovalEval.needsApproval ? (
                <div className="rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      Memerlukan Approval {soApprovalEval.requiredApproverRole} (Disimpan sebagai
                      Draft &amp; Dikirim ke Approval Center)
                    </div>
                    {soApprovalEval.triggerSummary && (
                      <div className="text-[11px] font-medium">
                        {soApprovalEval.triggerSummary}
                      </div>
                    )}
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {soApprovalEval.triggerReasons.map((r, i) => (
                        <li key={i}>{formatApprovalTriggerReasonLabel(r)}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : !buyerEligibility.allowed ? (
                <div className="rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      Persetujuan Admin / Credit Limit Diperlukan
                    </div>
                    <div>{buyerEligibility.reason}</div>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Section 2: Line Items */}
            <section aria-label="Line Items" className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3A] dark:text-slate-100">
                  2. Line Items — Item Produk &amp; Jasa ({draftItems.length})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDraftItems((prev) => [...prev, buildManualServiceRow()])}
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
                      const p = state.products[0];
                      if (!p) return;
                      const resolved = resolveEffectiveUnitPrice(
                        selectedCustomer,
                        p,
                        1,
                        currency,
                        rate
                      );
                      setDraftItems((prev) => [
                        ...prev,
                        {
                          productId: p.id,
                          qty: 1,
                          unitPrice: resolved.unitPrice,
                          listPrice: resolved.unitPrice,
                          discountPercent: 0,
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
                {/* Desktop Table Header */}
                <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_76px_76px_138px_124px_34px] gap-2.5 px-3.5 py-2.5 bg-slate-50/90 dark:bg-white/[0.04] border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <div>Produk / Jasa Manual</div>
                  <div className="text-right">Qty</div>
                  <div className="text-right">Diskon %</div>
                  <div className="text-right">Harga ({currency})</div>
                  <div className="text-right">Subtotal</div>
                  <div />
                </div>

                <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {draftItems.map((row, idx) => {
                    const prod = state.products.find((p) => p.id === row.productId);
                    const isManualSvc = Boolean(row.isManualService || (row.isService && !prod));
                    const isSvc = Boolean(row.isService || prod?.isService);
                    const avail = prod?.warehouseStocks[effectiveWarehouseId] ?? 0;
                    const breakdown =
                      prod && !isSvc
                        ? getProductStockBreakdown(prod.id, state, effectiveWarehouseId)
                        : null;
                    const lineTotal = (row.qty || 0) * (row.unitPrice || 0);
                    const contractCheck =
                      prod && !isSvc
                        ? resolveEffectiveUnitPrice(
                            selectedCustomer,
                            prod,
                            row.qty || 1,
                            currency,
                            rate
                          )
                        : { isContractPrice: false, unitPrice: row.unitPrice };
                    const baseListPrice = row.listPrice ?? contractCheck.unitPrice ?? row.unitPrice;
                    const rowDiscountPct =
                      row.discountPercent !== undefined
                        ? row.discountPercent
                        : baseListPrice > 0 && row.unitPrice < baseListPrice
                          ? Math.round(((baseListPrice - row.unitPrice) / baseListPrice) * 10000) /
                            100
                          : 0;
                    return (
                      <div
                        key={row.productId && isManualSvc ? row.productId : `so_row_${idx}`}
                        className="p-3.5 md:py-3 md:px-3.5 grid grid-cols-12 md:grid-cols-[minmax(0,1fr)_76px_76px_138px_124px_34px] gap-2.5 items-start"
                      >
                        <div className="col-span-12 md:col-span-1 space-y-1">
                          <div className="flex items-center justify-between md:hidden">
                            <Label className="text-[11px] text-slate-500 dark:text-slate-400">
                              {isManualSvc ? `Service #${idx + 1}` : `Produk #${idx + 1}`}
                            </Label>
                            {draftItems.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Hapus item SO ${idx + 1}`}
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
                              aria-label={`Nama service SO ${idx + 1}`}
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
                              aria-label={`Produk SO ${idx + 1}`}
                              value={row.productId}
                              onChange={(e) => {
                                const pid = e.target.value;
                                const p = state.products.find((pr) => pr.id === pid);
                                const resolved =
                                  p && !p.isService
                                    ? resolveEffectiveUnitPrice(
                                        selectedCustomer,
                                        p,
                                        row.qty || 1,
                                        currency,
                                        rate
                                      )
                                    : undefined;
                                setDraftItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          productId: pid,
                                          isService: Boolean(p?.isService),
                                          isManualService: false,
                                          productName: p?.name,
                                          sku: p?.sku,
                                          uomCode: p?.uomCode,
                                          listPrice:
                                            resolved?.unitPrice ?? p?.sellPrice ?? it.unitPrice,
                                          discountPercent: 0,
                                          unitPrice:
                                            resolved?.unitPrice ?? p?.sellPrice ?? it.unitPrice,
                                        }
                                      : it
                                  )
                                );
                              }}
                            >
                              {state.products.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.sku} — {p.name}
                                  {p.isService
                                    ? ' [Service / Non-Stok]'
                                    : ` (Stok: ${p.warehouseStocks[warehouseId] ?? 0})`}
                                </option>
                              ))}
                            </NativeSelect>
                          )}

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] pl-0.5">
                            {isSvc ? (
                              <span className="text-[#154C7E] dark:text-sky-300 font-medium">
                                Service / Non-Stok · Tidak memengaruhi stok &amp; HPP
                              </span>
                            ) : (
                              <span
                                className={`font-mono ${
                                  avail >= row.qty && (!breakdown || breakdown.available >= row.qty)
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-rose-400 font-semibold'
                                }`}
                              >
                                Gudang: {avail} {prod?.uomCode || ''}
                                {breakdown &&
                                  ` · Direservasi SO: ${breakdown.reserved} · ATP Tersedia: ${breakdown.available}`}
                              </span>
                            )}
                            {contractCheck.isContractPrice && (
                              <span className="inline-flex items-center gap-1 font-medium text-[#8F670D] dark:text-amber-300">
                                <Tag className="h-3 w-3" />
                                Harga kontrak diterapkan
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
                            aria-label={`Qty SO ${idx + 1}`}
                            value={row.qty === 0 ? '' : String(row.qty)}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              const nextQty = clean ? Number(clean) : 0;
                              const resolved =
                                prod && !isSvc
                                  ? resolveEffectiveUnitPrice(
                                      selectedCustomer,
                                      prod,
                                      Math.max(1, nextQty),
                                      currency,
                                      rate
                                    )
                                  : undefined;
                              setDraftItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        qty: nextQty,
                                        unitPrice: resolved?.isContractPrice
                                          ? resolved.unitPrice
                                          : it.unitPrice,
                                      }
                                    : it
                                )
                              );
                            }}
                            className="text-right font-mono tabular-nums"
                          />
                        </div>

                        <div className="col-span-4 md:col-span-1 space-y-1">
                          <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">Diskon %</Label>
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            step="0.5"
                            aria-label={`Diskon SO ${idx + 1}`}
                            value={rowDiscountPct === 0 ? '' : String(rowDiscountPct)}
                            placeholder="0"
                            onChange={(e) => {
                              const rawPct = Number(e.target.value);
                              const pct = Number.isFinite(rawPct)
                                ? Math.max(0, Math.min(100, rawPct))
                                : 0;
                              const listP = baseListPrice > 0 ? baseListPrice : row.unitPrice;
                              const discounted = Math.round(listP * (1 - pct / 100));
                              setDraftItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        listPrice: listP,
                                        discountPercent: pct,
                                        unitPrice: discounted,
                                      }
                                    : it
                                )
                              );
                            }}
                            className={`text-right font-mono tabular-nums ${
                              rowDiscountPct > roleMaxDiscountPercent
                                ? 'border-amber-400 bg-amber-50/70 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200'
                                : ''
                            }`}
                          />
                          {rowDiscountPct > roleMaxDiscountPercent && (
                            <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 text-right">
                              &gt; {roleMaxDiscountPercent}%
                            </div>
                          )}
                        </div>

                        <div className="col-span-4 md:col-span-1 space-y-1">
                          <Label className="text-[11px] text-slate-500 dark:text-slate-400 md:hidden">
                            {isSvc ? `Biaya (${currency})` : `Harga (${currency})`}
                          </Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            aria-label={`Harga SO ${idx + 1}`}
                            value={row.unitPrice === 0 ? '' : String(row.unitPrice)}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              const nextPrice = clean ? Number(clean) : 0;
                              const listP = baseListPrice > 0 ? baseListPrice : nextPrice;
                              const nextDisc =
                                listP > 0 && nextPrice < listP
                                  ? Math.round(((listP - nextPrice) / listP) * 10000) / 100
                                  : 0;
                              setDraftItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        listPrice: listP,
                                        unitPrice: nextPrice,
                                        discountPercent: nextDisc,
                                      }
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
                          <span>{formatCurrency(lineTotal, currency)}</span>
                        </div>

                        <div className="hidden md:flex items-center justify-center md:min-h-[40px]">
                          {draftItems.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Hapus item SO ${idx + 1}`}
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

              {!stockCheck.sufficient && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-300">
                  Stok gudang belum mencukupi untuk sebagian item — order akan disimpan sebagai Draft.
                </div>
              )}
            </section>

            {/* Catatan & Terms & Conditions */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="so-notes">Catatan Order Tambahan (Opsional)</Label>
                <Textarea
                  id="so-notes"
                  placeholder="Instruksi pengiriman internal, jadwal bongkar, atau catatan tambahan..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-[64px]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="so-terms-text">
                    Terms &amp; Conditions (Syarat &amp; Ketentuan B2B)
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSoTerms(getDefaultSalesOrderTerms())}
                    className="h-7 px-2 text-[11px] text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Default B2B
                  </Button>
                </div>
                <Textarea
                  id="so-terms-text"
                  rows={3}
                  value={soTerms}
                  onChange={(e) => setSoTerms(e.target.value)}
                  placeholder="Syarat pembayaran, ketentuan pengiriman, garansi/klaim, dan klausul B2B..."
                  className="bg-white dark:bg-[#111827] text-xs leading-relaxed min-h-[84px]"
                />
              </div>
            </div>

          </DialogBody>

          {/* Section 3: Ringkasan Total (Sticky above action bar) */}
          <OrderTotalSummaryCard
            currency={currency}
            subtotal={totals.subtotal}
            discountAmount={displayDiscountTotal}
            taxAmount={totals.taxAmount}
            totalAmount={totals.totalAmount}
            companyIsPkp={companyIsPkp}
            effectiveTaxRate={effectiveTaxRate}
            extraMeta={
              <span>
                Kesiapan Stok:{' '}
                <strong
                  className={
                    stockCheck.sufficient ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                  }
                >
                  {stockCheck.sufficient
                    ? 'Tersedia (Konfirmasi)'
                    : 'Sebagian Kurang (Draft)'}
                </strong>
              </span>
            }
          />

          <DialogFooter>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {draftItems.length} item ·{' '}
              <span
                className={
                  stockCheck.sufficient
                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                    : 'font-medium text-amber-700 dark:text-amber-400'
                }
              >
                {stockCheck.sufficient ? 'Stok siap konfirmasi' : 'Disimpan sebagai Draft'}
              </span>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmittingSo}
                onClick={() => onOpenChange(false)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={soApprovalEval.blocked || isSubmittingSo}
              >
                {isSubmittingSo
                  ? 'Menyimpan...'
                  : soApprovalEval.needsApproval
                    ? 'Ajukan Draft ke Approval Center'
                    : stockCheck.sufficient
                      ? 'Simpan & Konfirmasi SO'
                      : 'Simpan sebagai Draft'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
