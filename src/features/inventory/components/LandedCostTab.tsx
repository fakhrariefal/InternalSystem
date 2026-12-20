import { Ship } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
} from '../../../components/ui/primitives';
import {
  allocateLandedCostProportionally,
  buildAutoJournalPreviewForLandedCost,
  formatCurrency,
  validateBalancedJournalLines,
} from '../../../models/erpLogic';
import type {
  GoodsReceipt,
  LandedCost,
  LandedCostAllocationMethod,
  LandedCostCreditAccountType,
} from '../../../models/types';
import { sanitizeDigits } from './inventoryShared';

type LcPreviewAllocation = ReturnType<typeof allocateLandedCostProportionally>;
type LcJournalPreview = ReturnType<typeof buildAutoJournalPreviewForLandedCost>;

export interface LandedCostTabProps {
  canLandedCost: boolean;
  landedCosts: LandedCost[];
  lcGrpoOptions: GoodsReceipt[];
  selectedLcGrpo?: GoodsReceipt;
  setLcGrpoId: Dispatch<SetStateAction<string>>;
  lcPostingDate: string;
  setLcPostingDate: Dispatch<SetStateAction<string>>;
  lcMethod: LandedCostAllocationMethod;
  setLcMethod: Dispatch<SetStateAction<LandedCostAllocationMethod>>;
  lcCreditType: LandedCostCreditAccountType;
  setLcCreditType: Dispatch<SetStateAction<LandedCostCreditAccountType>>;
  lcVendorName: string;
  setLcVendorName: Dispatch<SetStateAction<string>>;
  lcRefNo: string;
  setLcRefNo: Dispatch<SetStateAction<string>>;
  lcCustomsDuty: string;
  setLcCustomsDuty: Dispatch<SetStateAction<string>>;
  lcFreight: string;
  setLcFreight: Dispatch<SetStateAction<string>>;
  lcInsurance: string;
  setLcInsurance: Dispatch<SetStateAction<string>>;
  lcOtherCharges: string;
  setLcOtherCharges: Dispatch<SetStateAction<string>>;
  lcNotes: string;
  setLcNotes: Dispatch<SetStateAction<string>>;
  isPostingLc: boolean;
  setIsPostingLc: Dispatch<SetStateAction<boolean>>;
  lcTotalChargeIdr: number;
  lcPreviewAllocation: LcPreviewAllocation;
  lcJournalPreview: LcJournalPreview;
  onCreateAndPostLandedCost: (payload: {
    goodsReceiptId: string;
    postingDate: string;
    allocationMethod: LandedCostAllocationMethod;
    creditAccountType: LandedCostCreditAccountType;
    vendorName: string;
    referenceNumber: string;
    customsDutyIdr: number;
    freightIdr: number;
    insuranceIdr: number;
    otherChargesIdr: number;
    notes: string;
  }) => Promise<boolean>;
}

export function LandedCostTab({
  canLandedCost,
  landedCosts,
  lcGrpoOptions,
  selectedLcGrpo,
  setLcGrpoId,
  lcPostingDate,
  setLcPostingDate,
  lcMethod,
  setLcMethod,
  lcCreditType,
  setLcCreditType,
  lcVendorName,
  setLcVendorName,
  lcRefNo,
  setLcRefNo,
  lcCustomsDuty,
  setLcCustomsDuty,
  lcFreight,
  setLcFreight,
  lcInsurance,
  setLcInsurance,
  lcOtherCharges,
  setLcOtherCharges,
  lcNotes,
  setLcNotes,
  isPostingLc,
  setIsPostingLc,
  lcTotalChargeIdr,
  lcPreviewAllocation,
  lcJournalPreview,
  onCreateAndPostLandedCost,
}: LandedCostTabProps) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle>Dokumen Landed Cost (Impor &amp; Antar-Pulau — SAP Business One)</CardTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Bebankan Bea Masuk, Ongkos Kapal/Kontainer, Asuransi Kargo, dan Biaya Pelabuhan ke
              dokumen GRPO secara proporsional untuk memperbarui HPP aktual.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setLcCustomsDuty('3500000');
              setLcFreight('2200000');
              setLcInsurance('450000');
              setLcOtherCharges('350000');
              setLcNotes('Bea masuk PIB, freight kontainer LCL Singapura, dan asuransi kargo.');
            }}
          >
            <Ship className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
            Simulasi Biaya Impor
          </Button>
        </CardHeader>
        <CardContent>
          {!canLandedCost ? (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Hanya role Warehouse, Finance, atau Direktur yang dapat memposting dokumen Landed Cost.
            </p>
          ) : lcGrpoOptions.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Belum ada dokumen GRPO / Goods Receipt fisik yang tersedia untuk dibebankan Landed
              Cost.
            </p>
          ) : (
            <form
              className="space-y-5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selectedLcGrpo) return;
                setIsPostingLc(true);
                try {
                  const ok = await onCreateAndPostLandedCost({
                    goodsReceiptId: selectedLcGrpo.id,
                    postingDate: lcPostingDate,
                    allocationMethod: lcMethod,
                    creditAccountType: lcCreditType,
                    vendorName: lcVendorName,
                    referenceNumber: lcRefNo,
                    customsDutyIdr: Number(lcCustomsDuty) || 0,
                    freightIdr: Number(lcFreight) || 0,
                    insuranceIdr: Number(lcInsurance) || 0,
                    otherChargesIdr: Number(lcOtherCharges) || 0,
                    notes: lcNotes,
                  });
                  if (ok) {
                    setLcCustomsDuty('0');
                    setLcFreight('0');
                    setLcInsurance('0');
                    setLcOtherCharges('0');
                    setLcNotes('');
                  }
                } finally {
                  setIsPostingLc(false);
                }
              }}
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="space-y-1">
                  <Label htmlFor="lc-grpo">Dokumen GRPO Referensi *</Label>
                  <NativeSelect
                    id="lc-grpo"
                    value={selectedLcGrpo?.id || ''}
                    onChange={(e) => setLcGrpoId(e.target.value)}
                  >
                    {lcGrpoOptions.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.grpoNumber} — {g.supplierName} ({g.currency})
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lc-posting-date">Tanggal Posting (Periode Akuntansi) *</Label>
                  <Input
                    id="lc-posting-date"
                    type="date"
                    required
                    value={lcPostingDate}
                    onChange={(e) => setLcPostingDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lc-method">Metode Alokasi Proporsional *</Label>
                  <NativeSelect
                    id="lc-method"
                    value={lcMethod}
                    onChange={(e) => setLcMethod(e.target.value as LandedCostAllocationMethod)}
                  >
                    <option value="VALUE">Nilai Barang (FOB / Nilai Beli IDR)</option>
                    <option value="WEIGHT">Berat Total Barang (Kg)</option>
                    <option value="QTY">Kuantitas Unit (Qty)</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lc-credit-type">Akun Lawan Kredit (GL)</Label>
                  <NativeSelect
                    id="lc-credit-type"
                    value={lcCreditType}
                    onChange={(e) =>
                      setLcCreditType(e.target.value as LandedCostCreditAccountType)
                    }
                  >
                    <option value="AP">Hutang Forwarder / Bea Cukai (A/P 2101)</option>
                    <option value="CASH_BANK">Pembayaran Tunai / Transfer (Bank 1102)</option>
                    <option value="GRNI">Akrual Biaya Impor (GRNI 2102)</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lc-vendor">Vendor Forwarder / EMKL / Bea Cukai</Label>
                  <Input
                    id="lc-vendor"
                    required
                    placeholder="PT Samudra Cargo / DJBC"
                    value={lcVendorName}
                    onChange={(e) => setLcVendorName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lc-ref">No. Referensi (PIB / B/L / Invoice EMKL)</Label>
                  <Input
                    id="lc-ref"
                    required
                    placeholder="PIB-2026-... / BL-..."
                    value={lcRefNo}
                    onChange={(e) => setLcRefNo(e.target.value)}
                  />
                </div>
              </div>

              {/* Cost Components */}
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-[#F4F7FB] dark:bg-white/[0.04] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100 uppercase tracking-wider">
                    Komponen Biaya Tambahan (IDR)
                  </span>
                  <span className="text-sm font-mono font-bold text-[#154C7E] dark:text-sky-300">
                    Total Landed Cost: {formatCurrency(lcTotalChargeIdr, 'IDR')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="lc-customs">Bea Masuk &amp; Pungutan Impor</Label>
                    <Input
                      id="lc-customs"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={lcCustomsDuty}
                      onChange={(e) => setLcCustomsDuty(sanitizeDigits(e.target.value) || '0')}
                      className="font-mono tabular-nums text-right bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lc-freight">Ongkir Kapal / Kontainer / Trucking</Label>
                    <Input
                      id="lc-freight"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={lcFreight}
                      onChange={(e) => setLcFreight(sanitizeDigits(e.target.value) || '0')}
                      className="font-mono tabular-nums text-right bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lc-insurance">Asuransi Kargo</Label>
                    <Input
                      id="lc-insurance"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={lcInsurance}
                      onChange={(e) => setLcInsurance(sanitizeDigits(e.target.value) || '0')}
                      className="font-mono tabular-nums text-right bg-white dark:bg-[#111827]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="lc-other">THC / Pelabuhan / Handling Lainnya</Label>
                    <Input
                      id="lc-other"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={lcOtherCharges}
                      onChange={(e) => setLcOtherCharges(sanitizeDigits(e.target.value) || '0')}
                      className="font-mono tabular-nums text-right bg-white dark:bg-[#111827]"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lc-notes">Catatan Pembebanan Biaya</Label>
                  <Input
                    id="lc-notes"
                    placeholder="Catatan B/L, nomor kontainer, atau rincian dokumen impor..."
                    value={lcNotes}
                    onChange={(e) => setLcNotes(e.target.value)}
                    className="bg-white dark:bg-[#111827]"
                  />
                </div>
              </div>

              {/* Live Proportional Allocation Preview */}
              {selectedLcGrpo && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Pratinjau Alokasi Proporsional per Item ({selectedLcGrpo.grpoNumber})
                    </h4>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Metode:{' '}
                      {lcMethod === 'VALUE'
                        ? 'Nilai Barang (IDR)'
                        : lcMethod === 'WEIGHT'
                          ? 'Berat (Kg)'
                          : 'Kuantitas (Unit)'}
                    </span>
                  </div>

                  <div className="border border-slate-200 dark:border-white/[0.08] rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">SKU &amp; Produk</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Qty</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Total Berat</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Nilai Dasar (IDR)</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Rasio</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Alokasi Biaya</th>
                          <th className="py-2.5 px-3 font-semibold text-right">+HPP / Unit</th>
                          <th className="py-2.5 px-3 font-semibold text-right">HPP Baru / Unit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {lcPreviewAllocation.allocations.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-5 text-center text-slate-500 dark:text-slate-400">
                              Masukkan nominal biaya (Bea Masuk / Ongkir / Asuransi / Lainnya) untuk
                              melihat simulasi alokasi HPP.
                            </td>
                          </tr>
                        ) : (
                          lcPreviewAllocation.allocations.map((alloc) => (
                            <tr key={alloc.id}>
                              <td className="py-2 px-3">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {alloc.productName}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {alloc.sku}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {alloc.qty}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {alloc.weightKg.toFixed(2)} Kg
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {formatCurrency(alloc.baseValueIdr, 'IDR')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                                {(alloc.allocationRatio * 100).toFixed(2)}%
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                +{formatCurrency(alloc.allocatedCostIdr, 'IDR')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                +{formatCurrency(alloc.allocatedUnitCostIdr, 'IDR')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                                {formatCurrency(alloc.newUnitCostIdr, 'IDR')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {lcJournalPreview.length > 0 && (
                    <div className="rounded-lg border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA]/60 dark:bg-sky-500/12 p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between font-semibold text-[#0B1B3A] dark:text-slate-100">
                        <span>Pratinjau Jurnal Otomatis (GL Balanced Check)</span>
                        <StatusLabel
                          status={
                            validateBalancedJournalLines(lcJournalPreview).valid
                              ? 'Balanced (Dr = Cr)'
                              : 'Unbalanced'
                          }
                          tone={
                            validateBalancedJournalLines(lcJournalPreview).valid
                              ? 'success'
                              : 'danger'
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        {lcJournalPreview.map((jl, idx) => (
                          <div
                            key={`${jl.accountId}_${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                          >
                            <span className="text-slate-700 dark:text-slate-300">
                              {jl.accountCode} — {jl.accountName}
                            </span>
                            <span>
                              {jl.debitIdr > 0
                                ? `Dr ${formatCurrency(jl.debitIdr, 'IDR')}`
                                : `Cr ${formatCurrency(jl.creditIdr, 'IDR')}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="accent"
                  disabled={isPostingLc || lcTotalChargeIdr <= 0}
                  className="w-full sm:w-auto"
                >
                  <Ship className="h-4 w-4" />
                  {isPostingLc
                    ? 'Memposting & Menghitung HPP...'
                    : 'Posting Landed Cost & Recalculate HPP'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Posted Landed Costs History */}
      <Card>
        <CardHeader>
          <CardTitle>Riwayat Dokumen Landed Cost ({landedCosts.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {landedCosts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              Belum ada dokumen Landed Cost yang diposting.
            </p>
          ) : (
            <div className="space-y-3">
              {landedCosts.map((lc) => (
                <div
                  key={lc.id}
                  className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-sm text-[#0B1B3A] dark:text-slate-100">
                          {lc.landedCostNumber}
                        </span>
                        <StatusLabel status={lc.status} tone="success" />
                        <StatusLabel status={`Alokasi: ${lc.allocationMethod}`} tone="info" />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        GRPO:{' '}
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {lc.goodsReceiptNumber}
                        </span>{' '}
                        · {lc.vendorName || '-'} · Ref:{' '}
                        <span className="font-mono">{lc.referenceBillNo || '-'}</span> · Tgl:{' '}
                        {lc.postingDate}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                        Total Biaya Landed Cost
                      </span>
                      <span className="font-mono text-sm font-bold text-[#154C7E] dark:text-sky-300">
                        {formatCurrency(lc.totalLandedCostIdr, 'IDR')}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5 text-[11px]">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Bea Masuk</span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(lc.customsDutyIdr, 'IDR')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Freight / Kapal</span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(lc.oceanFreightIdr, 'IDR')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Asuransi</span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(lc.insuranceIdr, 'IDR')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Lainnya</span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(lc.otherChargesIdr, 'IDR')}
                      </span>
                    </div>
                  </div>

                  {lc.allocations.length > 0 && (
                    <div className="border border-slate-200 dark:border-white/[0.08] rounded-lg overflow-x-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
                          <tr>
                            <th className="py-2 px-3 font-semibold">SKU &amp; Item</th>
                            <th className="py-2 px-3 font-semibold text-right">Qty</th>
                            <th className="py-2 px-3 font-semibold text-right">Rasio</th>
                            <th className="py-2 px-3 font-semibold text-right">Alokasi (IDR)</th>
                            <th className="py-2 px-3 font-semibold text-right">+HPP / Unit</th>
                            <th className="py-2 px-3 font-semibold text-right">HPP Baru / Unit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                          {lc.allocations.map((al) => (
                            <tr key={al.id}>
                              <td className="py-1.5 px-3">
                                <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                                  {al.sku}
                                </span>{' '}
                                — {al.productName}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono">{al.qty}</td>
                              <td className="py-1.5 px-3 text-right font-mono">
                                {(al.allocationRatio * 100).toFixed(2)}%
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                                +{formatCurrency(al.allocatedCostIdr, 'IDR')}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400">
                                +{formatCurrency(al.allocatedUnitCostIdr, 'IDR')}
                              </td>
                              <td className="py-1.5 px-3 text-right font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                                {formatCurrency(al.newUnitCostIdr, 'IDR')}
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
        </CardContent>
      </Card>
    </div>
  );
}
