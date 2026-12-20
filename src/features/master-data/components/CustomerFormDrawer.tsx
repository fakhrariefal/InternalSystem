import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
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
import {
  formatCurrency,
  getPartnerVerificationStatus,
  isBuyerTopScheme,
  resolveBuyerTermDays,
} from '../../../models/erpLogic';
import type {
  BuyerPaymentScheme,
  Customer,
  PartnerVerificationStatus,
  TaxPkpStatus,
} from '../../../models/types';
import {
  BUYER_PAYMENT_SCHEMES,
  sanitizeDigits,
  TAX_PKP_OPTIONS,
} from './masterDataShared';

export interface CustomerFormDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingCustomer: Customer | null;
  customersCount: number;
  canApprovePartner: boolean;
  onSaveCustomer: ErpController['saveCustomer'];
}

export function CustomerFormDrawer({
  open,
  onOpenChange,
  editingCustomer,
  customersCount,
  canApprovePartner,
  onSaveCustomer,
}: CustomerFormDrawerProps) {
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cNib, setCNib] = useState('');
  const [cNpwp, setCNpwp] = useState('');
  const [cTaxStatus, setCTaxStatus] = useState<TaxPkpStatus>('PKP');
  const [cBillingAddress, setCBillingAddress] = useState('');
  const [cShippingAddress, setCShippingAddress] = useState('');
  const [cPicPurchasingName, setCPicPurchasingName] = useState('');
  const [cPicPurchasingPhone, setCPicPurchasingPhone] = useState('');
  const [cPicWarehouseName, setCPicWarehouseName] = useState('');
  const [cPicWarehousePhone, setCPicWarehousePhone] = useState('');
  const [cPicFinanceName, setCPicFinanceName] = useState('');
  const [cPicFinancePhone, setCPicFinancePhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPaymentScheme, setCPaymentScheme] = useState<BuyerPaymentScheme>('CBD');
  const [cLimit, setCLimit] = useState('0');
  const [cVerificationStatus, setCVerificationStatus] = useState<PartnerVerificationStatus>('Pending');

  useEffect(() => {
    if (!open) return;
    const cus = editingCustomer;
    setCCode(cus?.code || `CUS-${String(customersCount + 1).padStart(3, '0')}`);
    setCName(cus?.name || '');
    setCNib(cus?.nib || '');
    setCNpwp(cus?.npwp || '');
    setCTaxStatus(cus?.taxStatus || 'PKP');
    setCBillingAddress(cus?.billingAddress || cus?.address || '');
    setCShippingAddress(cus?.shippingAddress || cus?.address || '');
    setCPicPurchasingName(cus?.picPurchasingName || cus?.contactPerson || '');
    setCPicPurchasingPhone(cus?.picPurchasingPhone || cus?.phone || '');
    setCPicWarehouseName(cus?.picWarehouseName || '');
    setCPicWarehousePhone(cus?.picWarehousePhone || '');
    setCPicFinanceName(cus?.picFinanceName || '');
    setCPicFinancePhone(cus?.picFinancePhone || '');
    setCEmail(cus?.email || '');
    const inferredScheme: BuyerPaymentScheme =
      cus?.paymentScheme ||
      ((cus?.paymentTermDays ?? 0) >= 30
        ? 'TOP 30 Hari'
        : (cus?.paymentTermDays ?? 0) >= 14
          ? 'TOP 14 Hari'
          : 'CBD');
    setCPaymentScheme(inferredScheme);
    setCLimit(String(cus?.creditLimit ?? (canApprovePartner ? 100000000 : 0)));
    setCVerificationStatus(
      cus ? getPartnerVerificationStatus(cus) : canApprovePartner ? 'Verified' : 'Pending'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingCustomer]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" structured>
        <DialogHeader structured>
          <DialogTitle>
            {editingCustomer ? 'Edit Data Buyer (Klien)' : 'Form Registrasi Buyer (Klien) Baru'}
          </DialogTitle>
          <DialogDescription>
            Lengkapi alamat penagihan, alamat pengiriman, kontak PIC (Purchasing, Gudang, Finance), serta pengajuan skema bayar.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            setIsSavingCustomer(true);
            try {
              const ok = await onSaveCustomer({
                isNew: !editingCustomer,
                id: editingCustomer?.id || '',
                code: cCode,
                name: cName,
                nib: cNib,
                npwp: cNpwp,
                taxStatus: cTaxStatus,
                address: cBillingAddress,
                billingAddress: cBillingAddress,
                shippingAddress: cShippingAddress || cBillingAddress,
                contactPerson: cPicPurchasingName,
                phone: cPicPurchasingPhone,
                email: cEmail,
                picPurchasingName: cPicPurchasingName,
                picPurchasingPhone: cPicPurchasingPhone,
                picWarehouseName: cPicWarehouseName,
                picWarehousePhone: cPicWarehousePhone,
                picFinanceName: cPicFinanceName,
                picFinancePhone: cPicFinancePhone,
                paymentScheme: cPaymentScheme,
                creditLimit: canApprovePartner ? Number(cLimit) || 0 : editingCustomer?.creditLimit ?? 0,
                paymentTermDays: resolveBuyerTermDays(cPaymentScheme),
                verificationStatus: cVerificationStatus,
                active: cVerificationStatus !== 'Blacklisted',
              });
              if (ok) {
                onOpenChange(false);
              }
            } finally {
              setIsSavingCustomer(false);
            }
          }}
        >
          <DialogBody>
            {/* Section 1: Identitas & Skema Bayar */}
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Identitas Perusahaan &amp; Skema Pembayaran
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="cus-code">Kode Buyer *</Label>
                  <Input id="cus-code" required value={cCode} onChange={(e) => setCCode(e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cus-name">Nama Perusahaan Buyer *</Label>
                  <Input
                    id="cus-name"
                    required
                    placeholder="Contoh: PT Nusantara Manufaktur"
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cus-scheme">Pengajuan Skema Bayar</Label>
                  <NativeSelect
                    id="cus-scheme"
                    value={cPaymentScheme}
                    onChange={(e) => setCPaymentScheme(e.target.value as BuyerPaymentScheme)}
                  >
                    {BUYER_PAYMENT_SCHEMES.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc} {sc === 'CBD' ? '(Cash Before Delivery)' : '(Tempo)'}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cus-pkp">Status PKP</Label>
                  <NativeSelect
                    id="cus-pkp"
                    value={cTaxStatus}
                    onChange={(e) => setCTaxStatus(e.target.value as TaxPkpStatus)}
                  >
                    {TAX_PKP_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cus-email">Email Perusahaan</Label>
                  <Input id="cus-email" type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cus-nib">
                    Nomor NIB {cPaymentScheme !== 'CBD' && <span className="text-red-600 dark:text-rose-400">* (Wajib TOP)</span>}
                  </Label>
                  <Input
                    id="cus-nib"
                    required={cPaymentScheme !== 'CBD'}
                    placeholder="13 digit NIB"
                    value={cNib}
                    onChange={(e) => setCNib(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cus-npwp">
                    Nomor NPWP {cPaymentScheme !== 'CBD' && <span className="text-red-600 dark:text-rose-400">* (Wajib TOP)</span>}
                  </Label>
                  <Input
                    id="cus-npwp"
                    required={cPaymentScheme !== 'CBD'}
                    placeholder="XX.XXX.XXX.X-XXX.XXX"
                    value={cNpwp}
                    onChange={(e) => setCNpwp(e.target.value)}
                  />
                </div>
              </div>

              {cPaymentScheme !== 'CBD' && (
                <div className="rounded-lg border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA]/60 dark:bg-sky-500/12 px-3.5 py-2.5 text-xs text-[#0B1B3A] dark:text-slate-100 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                    Ketentuan Pengajuan Skema Tempo ({cPaymentScheme})
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300">
                    Buyer skema tempo (TOP) wajib mengisi NIB &amp; NPWP. Persetujuan <strong>Credit Limit</strong> dilakukan oleh role <strong>Admin (Direktur)</strong> sebelum transaksi diproses.
                  </p>
                </div>
              )}
            </div>

            {/* Section 2: Alamat */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Alamat Tagihan &amp; Pengiriman
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="cus-bill-addr">Alamat Tagihan (Billing) *</Label>
                  <Textarea
                    id="cus-bill-addr"
                    required
                    rows={2}
                    value={cBillingAddress}
                    onChange={(e) => setCBillingAddress(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="cus-ship-addr">Alamat Kirim (Gudang) *</Label>
                    <button
                      type="button"
                      onClick={() => setCShippingAddress(cBillingAddress)}
                      className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Samakan alamat tagihan
                    </button>
                  </div>
                  <Textarea
                    id="cus-ship-addr"
                    required
                    rows={2}
                    value={cShippingAddress}
                    onChange={(e) => setCShippingAddress(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Kontak PIC */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Kontak PIC Buyer (Purchasing, Gudang &amp; Finance)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400">PIC Purchasing</div>
                  <Input
                    aria-label="Nama PIC Purchasing"
                    placeholder="Nama PIC Purchasing"
                    value={cPicPurchasingName}
                    onChange={(e) => setCPicPurchasingName(e.target.value)}
                  />
                  <Input
                    aria-label="Telepon PIC Purchasing"
                    type="tel"
                    placeholder="No. Telp / WA Purchasing"
                    value={cPicPurchasingPhone}
                    onChange={(e) => setCPicPurchasingPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400">PIC Gudang (Surat Jalan)</div>
                  <Input
                    aria-label="Nama PIC Gudang"
                    placeholder="Nama PIC Gudang / Penerima"
                    value={cPicWarehouseName}
                    onChange={(e) => setCPicWarehouseName(e.target.value)}
                  />
                  <Input
                    aria-label="Telepon PIC Gudang"
                    type="tel"
                    placeholder="No. Telp / WA Lapangan"
                    value={cPicWarehousePhone}
                    onChange={(e) => setCPicWarehousePhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400">PIC Finance (Penagihan)</div>
                  <Input
                    aria-label="Nama PIC Finance"
                    placeholder="Nama PIC Finance / AP"
                    value={cPicFinanceName}
                    onChange={(e) => setCPicFinanceName(e.target.value)}
                  />
                  <Input
                    aria-label="Telepon PIC Finance"
                    type="tel"
                    placeholder="No. Telp / WA Finance"
                    value={cPicFinancePhone}
                    onChange={(e) => setCPicFinancePhone(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Credit Limit & Verifikasi */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Limit Kredit &amp; Verifikasi Admin
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="cus-limit" className="flex items-center gap-1.5">
                    Credit Limit (IDR)
                    {!canApprovePartner && <Lock className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />}
                  </Label>
                  {canApprovePartner ? (
                    <Input
                      id="cus-limit"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={cLimit}
                      onChange={(e) => setCLimit(sanitizeDigits(e.target.value))}
                      className="font-mono tabular-nums"
                    />
                  ) : (
                    <div
                      id="cus-limit-locked"
                      className="h-10 rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200"
                    >
                      <span className="font-mono font-semibold">
                        {formatCurrency(editingCustomer?.creditLimit ?? 0, 'IDR')}
                      </span>
                      <span className="text-[11px]">Diisi &amp; disetujui oleh Admin</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cus-verify">Status Verifikasi</Label>
                  {canApprovePartner ? (
                    <NativeSelect
                      id="cus-verify"
                      value={cVerificationStatus}
                      onChange={(e) => setCVerificationStatus(e.target.value as PartnerVerificationStatus)}
                    >
                      <option value="Pending">Pending</option>
                      <option value="Verified">Verified (Disetujui Admin)</option>
                      <option value="Blacklisted">Blacklisted</option>
                    </NativeSelect>
                  ) : (
                    <div className="h-10 rounded-lg border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/12 px-3 flex items-center text-xs font-semibold text-amber-800 dark:text-amber-300">
                      {cVerificationStatus} (Menunggu Approve Admin)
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
                disabled={isSavingCustomer}
                onClick={() => onOpenChange(false)}
              >
                Batal
              </Button>
              <Button type="submit" variant="accent" disabled={isSavingCustomer}>
                {isSavingCustomer ? 'Menyimpan...' : 'Simpan Registrasi Buyer'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface BuyerApproveLimitDialogProps {
  customer: Customer | null;
  onClose: () => void;
  onApproveBuyerWithCreditLimit: ErpController['approveBuyerWithCreditLimit'];
}

export function BuyerApproveLimitDialog({
  customer,
  onClose,
  onApproveBuyerWithCreditLimit,
}: BuyerApproveLimitDialogProps) {
  const [approveBuyerStatus, setApproveBuyerStatus] = useState<PartnerVerificationStatus>('Verified');
  const [approveBuyerCreditLimit, setApproveBuyerCreditLimit] = useState('0');
  const [isApprovingBuyer, setIsApprovingBuyer] = useState(false);

  useEffect(() => {
    if (!customer) return;
    const currentStatus = getPartnerVerificationStatus(customer);
    setApproveBuyerStatus(currentStatus === 'Blacklisted' ? 'Blacklisted' : 'Verified');
    setApproveBuyerCreditLimit(
      String(customer.creditLimit > 0 ? customer.creditLimit : isBuyerTopScheme(customer) ? 100000000 : 0)
    );
  }, [customer]);

  return (
    <Dialog open={!!customer} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md" structured>
        <DialogHeader structured>
          <DialogTitle>Persetujuan Admin &amp; Credit Limit Buyer</DialogTitle>
          <DialogDescription>
            Khusus Role Admin (Direktur) untuk menyetujui (Verified) / memblokir Buyer dan menetapkan Credit Limit skema TOP.
          </DialogDescription>
        </DialogHeader>
        {customer && (
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              setIsApprovingBuyer(true);
              try {
                const ok = await onApproveBuyerWithCreditLimit(customer.id, {
                  verificationStatus: approveBuyerStatus,
                  creditLimit: Number(approveBuyerCreditLimit) || 0,
                });
                if (ok) {
                  onClose();
                }
              } finally {
                setIsApprovingBuyer(false);
              }
            }}
          >
            <DialogBody>
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.04] p-3.5 text-xs space-y-1">
                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 text-sm">
                  {customer.name}
                </div>
                <div className="font-mono text-slate-500 dark:text-slate-400">
                  {customer.code} · Skema:{' '}
                  <strong className="text-[#0B1B3A] dark:text-slate-100">
                    {customer.paymentScheme || `NET ${customer.paymentTermDays} Hari`}
                  </strong>
                </div>
                <div className="font-mono text-slate-600 dark:text-slate-400">
                  NIB: {customer.nib || '-'} · NPWP: {customer.npwp || '-'}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adm-buyer-status">Status Verifikasi Admin</Label>
                <NativeSelect
                  id="adm-buyer-status"
                  value={approveBuyerStatus}
                  onChange={(e) => setApproveBuyerStatus(e.target.value as PartnerVerificationStatus)}
                >
                  <option value="Verified">Verified (Disetujui untuk Transaksi)</option>
                  <option value="Pending">Pending (Tahan Transaksi Tempo)</option>
                  <option value="Blacklisted">Blacklisted (Blokir Total)</option>
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adm-buyer-limit">Credit Limit Disetujui (IDR)</Label>
                <Input
                  id="adm-buyer-limit"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={approveBuyerCreditLimit}
                  onChange={(e) => setApproveBuyerCreditLimit(sanitizeDigits(e.target.value))}
                  className="font-mono tabular-nums"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Preview:{' '}
                  <strong className="text-[#0B1B3A] dark:text-slate-100 font-mono">
                    {formatCurrency(Number(approveBuyerCreditLimit) || 0, 'IDR')}
                  </strong>
                </p>
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isApprovingBuyer}
                  onClick={onClose}
                >
                  Batal
                </Button>
                <Button type="submit" variant="accent" disabled={isApprovingBuyer}>
                  <ShieldCheck className="h-4 w-4" />
                  {isApprovingBuyer ? 'Menyimpan...' : 'Simpan Keputusan Admin'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
