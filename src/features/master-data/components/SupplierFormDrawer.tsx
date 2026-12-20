import { useEffect, useState } from 'react';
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
import type { ErpController } from '../../../controllers/useErpController';
import { getPartnerVerificationStatus, resolveSupplierTermDays } from '../../../models/erpLogic';
import type {
  CurrencyCode,
  PartnerVerificationStatus,
  Supplier,
  SupplierCategory,
  SupplierPaymentScheme,
  TaxPkpStatus,
} from '../../../models/types';
import {
  sanitizeDigits,
  SUPPLIER_PAYMENT_SCHEMES,
  TAX_PKP_OPTIONS,
} from './masterDataShared';

export interface SupplierFormDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingSupplier: Supplier | null;
  suppliersCount: number;
  supplierCategories: SupplierCategory[];
  canApprovePartner: boolean;
  onSaveSupplier: ErpController['saveSupplier'];
}

export function SupplierFormDrawer({
  open,
  onOpenChange,
  editingSupplier,
  suppliersCount,
  supplierCategories,
  canApprovePartner,
  onSaveSupplier,
}: SupplierFormDrawerProps) {
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [sCode, setSCode] = useState('');
  const [sName, setSName] = useState('');
  const [sCategory, setSCategory] = useState<SupplierCategory>(supplierCategories[0] || 'Safety/MRO');
  const [sNib, setSNib] = useState('');
  const [sNpwp, setSNpwp] = useState('');
  const [sTaxStatus, setSTaxStatus] = useState<TaxPkpStatus>('PKP');
  const [sAddress, setSAddress] = useState('');
  const [sPic, setSPic] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sBank, setSBank] = useState('');
  const [sAccount, setSAccount] = useState('');
  const [sPaymentScheme, setSPaymentScheme] = useState<SupplierPaymentScheme>('TOP');
  const [sTerm, setSTerm] = useState('30');
  const [sCurr, setSCurr] = useState<CurrencyCode>('IDR');
  const [sVerificationStatus, setSVerificationStatus] = useState<PartnerVerificationStatus>('Pending');

  useEffect(() => {
    if (!open) return;
    const sup = editingSupplier;
    setSCode(sup?.code || `SUP-${String(suppliersCount + 1).padStart(3, '0')}`);
    setSName(sup?.name || '');
    setSCategory(sup?.vendorCategory || supplierCategories[0] || 'Safety/MRO');
    setSNib(sup?.nib || '');
    setSNpwp(sup?.npwp || '');
    setSTaxStatus(sup?.taxStatus || 'PKP');
    setSAddress(sup?.address || '');
    setSPic(sup?.contactPerson || '');
    setSPhone(sup?.phone || '');
    setSEmail(sup?.email || '');
    setSBank(sup?.bankName || '');
    setSAccount(sup?.bankAccount || '');
    const inferredScheme: SupplierPaymentScheme =
      sup?.paymentScheme || ((sup?.paymentTermDays ?? 30) > 0 ? 'TOP' : 'CBD');
    setSPaymentScheme(inferredScheme);
    setSTerm(String(sup?.paymentTermDays ?? (inferredScheme === 'TOP' ? 30 : 0)));
    setSCurr(sup?.defaultCurrency || 'IDR');
    setSVerificationStatus(
      sup ? getPartnerVerificationStatus(sup) : canApprovePartner ? 'Verified' : 'Pending'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingSupplier]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" structured>
        <DialogHeader structured>
          <DialogTitle>
            {editingSupplier ? 'Edit Data Supplier' : 'Form Registrasi Supplier Baru'}
          </DialogTitle>
          <DialogDescription>
            Lengkapi identitas perusahaan, kategori vendor, legalitas NIB/NPWP, rekening bank, dan syarat pembayaran.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            setIsSavingSupplier(true);
            try {
              const ok = await onSaveSupplier({
                isNew: !editingSupplier,
                id: editingSupplier?.id || '',
                code: sCode,
                name: sName,
                vendorCategory: sCategory,
                nib: sNib,
                npwp: sNpwp,
                taxStatus: sTaxStatus,
                address: sAddress,
                contactPerson: sPic,
                phone: sPhone,
                email: sEmail,
                bankName: sBank,
                bankAccount: sAccount,
                paymentScheme: sPaymentScheme,
                paymentTermDays: resolveSupplierTermDays(sPaymentScheme, Number(sTerm)),
                defaultCurrency: sCurr,
                verificationStatus: sVerificationStatus,
                active: sVerificationStatus !== 'Blacklisted',
              });
              if (ok) {
                onOpenChange(false);
              }
            } finally {
              setIsSavingSupplier(false);
            }
          }}
        >
          <DialogBody>
            {!canApprovePartner && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                Status awal pendaftaran supplier oleh Staff Purchasing/Manager adalah <strong>Pending</strong>. Transaksi tempo (TOP) atau nilai besar (&gt; Rp 10 jt) memerlukan klik <strong>Approve (Verified)</strong> dari role Admin.
              </div>
            )}

            {/* Section 1: Identitas & Legalitas */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Identitas &amp; Legalitas Perusahaan
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="sup-code">Kode Supplier *</Label>
                  <Input id="sup-code" required value={sCode} onChange={(e) => setSCode(e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="sup-name">Nama PT / CV *</Label>
                  <Input
                    id="sup-name"
                    required
                    placeholder="Contoh: PT Baja Perkasa Industri"
                    value={sName}
                    onChange={(e) => setSName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-cat">Kategori Vendor</Label>
                  <NativeSelect
                    id="sup-cat"
                    value={sCategory}
                    onChange={(e) => setSCategory(e.target.value as SupplierCategory)}
                  >
                    {(sCategory && !supplierCategories.includes(sCategory)
                      ? [...supplierCategories, sCategory]
                      : supplierCategories
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-tax">Status Pajak</Label>
                  <NativeSelect
                    id="sup-tax"
                    value={sTaxStatus}
                    onChange={(e) => setSTaxStatus(e.target.value as TaxPkpStatus)}
                  >
                    {TAX_PKP_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-curr">Currency Default</Label>
                  <NativeSelect
                    id="sup-curr"
                    value={sCurr}
                    onChange={(e) => setSCurr(e.target.value as CurrencyCode)}
                  >
                    <option value="IDR">IDR</option>
                    <option value="USD">USD</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-nib">Nomor NIB</Label>
                  <Input id="sup-nib" placeholder="13 digit NIB" value={sNib} onChange={(e) => setSNib(e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="sup-npwp">Nomor NPWP</Label>
                  <Input
                    id="sup-npwp"
                    placeholder="XX.XXX.XXX.X-XXX.XXX"
                    value={sNpwp}
                    onChange={(e) => setSNpwp(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Alamat & Kontak PIC */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Alamat &amp; Kontak PIC
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-addr">Alamat Perusahaan</Label>
                <Textarea id="sup-addr" rows={2} value={sAddress} onChange={(e) => setSAddress(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="sup-pic">Kontak PIC</Label>
                  <Input id="sup-pic" value={sPic} onChange={(e) => setSPic(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-phone">Telepon / WhatsApp</Label>
                  <Input id="sup-phone" type="tel" value={sPhone} onChange={(e) => setSPhone(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-email">Email</Label>
                  <Input id="sup-email" type="email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} />
                </div>
              </div>
            </div>

            {/* Section 3: Rekening Bank & Syarat Pembayaran */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Rekening Bank &amp; Syarat Pembayaran
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="sup-bank">Nama Bank</Label>
                  <Input id="sup-bank" placeholder="Contoh: Bank Mandiri" value={sBank} onChange={(e) => setSBank(e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="sup-acc">Nomor Rekening &amp; Atas Nama</Label>
                  <Input
                    id="sup-acc"
                    placeholder="Contoh: 1200099118822 a.n PT ..."
                    value={sAccount}
                    onChange={(e) => setSAccount(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-scheme">Syarat Pembayaran</Label>
                  <NativeSelect
                    id="sup-scheme"
                    value={sPaymentScheme}
                    onChange={(e) => {
                      const next = e.target.value as SupplierPaymentScheme;
                      setSPaymentScheme(next);
                      if (next === 'CBD' || next === 'COD') setSTerm('0');
                      else if (Number(sTerm) <= 0) setSTerm('30');
                    }}
                  >
                    {SUPPLIER_PAYMENT_SCHEMES.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc} {sc === 'TOP' ? '(Tempo)' : sc === 'CBD' ? '(Cash Before Delivery)' : '(Cash On Delivery)'}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {sPaymentScheme === 'TOP' ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-term">Term Tempo (Hari)</Label>
                    <Input
                      id="sup-term"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={sTerm}
                      onChange={(e) => setSTerm(sanitizeDigits(e.target.value))}
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label>Term Tempo</Label>
                    <div className="h-10 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 flex items-center text-xs text-slate-600 dark:text-slate-400">
                      0 Hari ({sPaymentScheme})
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="sup-verify">Status Verifikasi</Label>
                  {canApprovePartner ? (
                    <NativeSelect
                      id="sup-verify"
                      value={sVerificationStatus}
                      onChange={(e) => setSVerificationStatus(e.target.value as PartnerVerificationStatus)}
                    >
                      <option value="Pending">Pending</option>
                      <option value="Verified">Verified (Disetujui Admin)</option>
                      <option value="Blacklisted">Blacklisted</option>
                    </NativeSelect>
                  ) : (
                    <div className="h-10 rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3 flex items-center text-xs font-semibold text-amber-800 dark:text-amber-300">
                      {sVerificationStatus} (Dikontrol Admin)
                    </div>
                  )}
                </div>
              </div>
            </div>
          </DialogBody>

          <DialogFooter className="sm:justify-end">
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingSupplier}
                onClick={() => onOpenChange(false)}
              >
                Batal
              </Button>
              <Button type="submit" variant="accent" disabled={isSavingSupplier}>
                {isSavingSupplier ? 'Menyimpan...' : 'Simpan Registrasi Supplier'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
