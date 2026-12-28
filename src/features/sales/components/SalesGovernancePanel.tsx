import {
  Award,
  Lock,
  Percent,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { SegmentedSubToggle } from '../../../components/SubMenuNav';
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
import { useI18n } from '../../../lib/i18n';
import type { EnterpriseProData } from '../../../models/enterpriseProTypes';
import { formatCurrency } from '../../../models/erpShared';
import type { ErpState, UserRole } from '../../../models/types';
import { loadEnterpriseProData, saveEnterpriseProData } from '../../../services/enterpriseProStore';
import {
  computePaidBasisSalesCommissions,
  evaluateCustomerCreditLock,
  evaluateDiscountApprovalMatrix,
} from '../utils/salesGovernance';

type SalesGovSection = 'credit' | 'discount' | 'commission';

interface SalesGovernancePanelProps {
  state: ErpState;
  exchangeRateUsdIdr: number;
  currentRole?: UserRole;
}

export function SalesGovernancePanel({
  state,
  exchangeRateUsdIdr,
  currentRole = 'Sales',
}: SalesGovernancePanelProps) {
  const { lang, tr } = useI18n();
  const companyId = state.settings.id || 'default';
  const canManageQuotas = currentRole === 'Direktur' || currentRole === 'Manager';
  const [section, setSection] = useState<SalesGovSection>('credit');
  const [proData, setProData] = useState<EnterpriseProData>(() =>
    loadEnterpriseProData(companyId, state)
  );

  useEffect(() => {
    setProData(loadEnterpriseProData(companyId, state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const persist = (updater: (prev: EnterpriseProData) => EnterpriseProData) => {
    setProData((prev) => {
      const next = updater(prev);
      saveEnterpriseProData(companyId, next);
      return next;
    });
  };

  // --- Credit Lock Evaluations ---
  const [simCustomerId, setSimCustomerId] = useState(state.customers[0]?.id || '');
  const [simOrderValue, setSimOrderValue] = useState('25000000');

  const creditRows = useMemo(
    () =>
      state.customers
        .filter((c) => c.active !== false)
        .map((customer) =>
          evaluateCustomerCreditLock({
            customer,
            invoices: state.invoices,
            newOrderValueIdr: 0,
            exchangeRateUsdIdr,
          })
        )
        .sort((a, b) => Number(b.blocked) - Number(a.blocked) || b.overdueArIdr - a.overdueArIdr),
    [state.customers, state.invoices, exchangeRateUsdIdr]
  );

  const simCustomer = useMemo(
    () => state.customers.find((c) => c.id === simCustomerId) || state.customers[0],
    [state.customers, simCustomerId]
  );

  const simResult = useMemo(
    () =>
      simCustomer
        ? evaluateCustomerCreditLock({
            customer: simCustomer,
            invoices: state.invoices,
            newOrderValueIdr: Number(simOrderValue) || 0,
            exchangeRateUsdIdr,
          })
        : null,
    [simCustomer, state.invoices, simOrderValue, exchangeRateUsdIdr]
  );

  const blockedCount = creditRows.filter((r) => r.blocked).length;

  // --- Discount Matrix Simulator ---
  const [simRole, setSimRole] = useState<string>(currentRole);
  const [simDiscountPct, setSimDiscountPct] = useState('7.5');

  const discountCheck = useMemo(
    () => evaluateDiscountApprovalMatrix(simRole, Number(simDiscountPct) || 0),
    [simRole, simDiscountPct]
  );

  // --- Paid-Basis Sales Commission ---
  const commissionRows = useMemo(
    () =>
      computePaidBasisSalesCommissions({
        quotas: proData.salesQuotas,
        salesOrders: state.salesOrders,
        invoices: state.invoices,
        exchangeRateUsdIdr,
      }),
    [proData.salesQuotas, state.salesOrders, state.invoices, exchangeRateUsdIdr]
  );

  const handleUpdateQuota = (
    quotaId: string,
    field: 'targetRevenueIdr' | 'commissionRatePercent',
    rawVal: string
  ) => {
    const val = Math.max(0, Number(rawVal) || 0);
    persist((prev) => ({
      ...prev,
      salesQuotas: prev.salesQuotas.map((q) => (q.id === quotaId ? { ...q, [field]: val } : q)),
    }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#D9AA32]" />
            {tr('Tata Kelola Penjualan, Plafon Kredit & Komisi', 'Sales Governance, Credit Lock & Commissions')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tr(
              'Pantau kunci otomatis customer overdue/over-limit, matriks otorisasi diskon bertingkat, serta komisi sales berbasis faktur lunas.',
              'Monitor automatic overdue/credit locks, tiered discount approval matrix, and paid-basis sales commissions.'
            )}
          </p>
        </div>
      </div>

      <SegmentedSubToggle<SalesGovSection>
        lang={lang}
        value={section}
        onChange={setSection}
        options={[
          {
            value: 'credit',
            label: tr('Kredit & Overdue Lock', 'Credit & Overdue'),
            badge:
              blockedCount > 0
                ? {
                    count: blockedCount,
                    tone: 'danger',
                    tooltipId: `${blockedCount} customer terkunci`,
                    tooltipEn: `${blockedCount} customers locked`,
                  }
                : null,
          },
          { value: 'discount', label: tr('Matriks Diskon', 'Discount Matrix') },
          { value: 'commission', label: tr('Kuota & Komisi', 'Quota & Commission') },
        ]}
      />

      {section === 'credit' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{tr('Simulator Kunci Kredit Order Baru', 'New Order Credit Lock Simulator')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div>
                  <Label>{tr('Pilih Customer', 'Customer')}</Label>
                  <NativeSelect value={simCustomerId} onChange={(e) => setSimCustomerId(e.target.value)}>
                    {state.customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('Nilai SO Baru (IDR)', 'New SO Value (IDR)')}</Label>
                  <Input
                    type="number"
                    value={simOrderValue}
                    onChange={(e) => setSimOrderValue(e.target.value)}
                  />
                </div>
                {simResult && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                      simResult.blocked
                        ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
                        : 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300'
                    }`}
                  >
                    {simResult.blocked ? (
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                    )}
                    <div>
                      <div className="font-semibold">
                        {simResult.blocked
                          ? tr('TERKUNCI — Perlu Otorisasi Manager/Direktur', 'LOCKED — Override Approval Required')
                          : tr('AMAN — Plafon Mencukupi', 'CLEAR — Within Credit Limit')}
                      </div>
                      <div className="text-[11px] opacity-90">
                        {simResult.reasons[0] ||
                          tr(
                            `Utilisasi proyeksi: ${simResult.utilizationPct}%`,
                            `Projected utilization: ${simResult.utilizationPct}%`
                          )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Monitoring Plafon & Piutang Jatuh Tempo', 'Customer Credit & Overdue Monitor')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Plafon Kredit', 'Credit Limit')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Piutang Aktif', 'Open AR')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Overdue', 'Overdue')}</th>
                    <th className="text-left px-4 py-2.5 font-medium w-40">{tr('Utilisasi', 'Utilization')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {creditRows.map((row) => (
                    <tr key={row.customerId} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5 font-medium">{row.customerName}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {row.creditLimitIdr > 0
                          ? formatCurrency(row.creditLimitIdr, 'IDR')
                          : tr('Tanpa Limit', 'No Limit')}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatCurrency(row.openArIdr, 'IDR')}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right tabular-nums font-semibold ${
                          row.overdueArIdr > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400'
                        }`}
                      >
                        {formatCurrency(row.overdueArIdr, 'IDR')}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.utilizationPct > 100
                                  ? 'bg-red-500'
                                  : row.utilizationPct > 80
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.min(100, row.utilizationPct)}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-[11px] w-10 text-right">{row.utilizationPct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusLabel
                          status={row.blocked ? tr('Terkunci', 'Locked') : tr('Aman', 'Clear')}
                          tone={row.blocked ? 'danger' : 'success'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'discount' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Percent className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                {tr('Aturan Otorisasi Diskon Bertingkat', 'Tiered Discount Approval Rules')}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Role Pembuat SO', 'Creator Role')}</th>
                    <th className="text-center px-4 py-2.5 font-medium">{tr('Batas Mandiri', 'Self-Approve Limit')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Eskalasi Jika Melebihi', 'Escalation Approver')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  <tr>
                    <td className="px-4 py-3 font-medium">Sales</td>
                    <td className="px-4 py-3 text-center tabular-nums">≤ 5%</td>
                    <td className="px-4 py-3">5.1%–10% → Sales Manager · &gt;10% → Direktur</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium">Manager / Admin</td>
                    <td className="px-4 py-3 text-center tabular-nums">≤ 10%</td>
                    <td className="px-4 py-3">&gt;10% → Direktur</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium">Direktur</td>
                    <td className="px-4 py-3 text-center tabular-nums">{tr('Tanpa Batas', 'Unlimited')}</td>
                    <td className="px-4 py-3 text-emerald-600 dark:text-emerald-400">{tr('Langsung disetujui', 'Auto-approved')}</td>
                  </tr>
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Cek Otorisasi Diskon', 'Live Discount Checker')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>{tr('Role User', 'User Role')}</Label>
                  <NativeSelect value={simRole} onChange={(e) => setSimRole(e.target.value)}>
                    <option value="Sales">Sales</option>
                    <option value="Purchasing">Purchasing</option>
                    <option value="Manager">Manager</option>
                    <option value="Direktur">Direktur</option>
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('Diskon Diajukan (%)', 'Discount (%)')}</Label>
                  <Input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    value={simDiscountPct}
                    onChange={(e) => setSimDiscountPct(e.target.value)}
                  />
                </div>
              </div>
              <div
                className={`rounded-lg border p-3.5 text-xs ${
                  discountCheck.requiresApproval
                    ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300'
                }`}
              >
                <div className="font-semibold">
                  {discountCheck.requiresApproval
                    ? tr(
                        `Perlu Persetujuan: ${discountCheck.approverRole}`,
                        `Approval Required: ${discountCheck.approverRole}`
                      )
                    : tr('Tidak Memerlukan Approval Tambahan', 'No Escalation Required')}
                </div>
                <p className="mt-1 opacity-90">
                  {tr(
                    `Batas mandiri role ${discountCheck.role} adalah ${discountCheck.maxAllowedPct}%.`,
                    `Self-approval cap for ${discountCheck.role} is ${discountCheck.maxAllowedPct}%.`
                  )}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'commission' && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Award className="h-4 w-4 text-[#D9AA32]" />
                {tr('Kuota & Komisi Sales Berbasis Invoice Lunas (PAID)', 'Paid-Basis Sales Quotas & Commissions')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  'Komisi hanya dihitung dari faktur penjualan (AR) yang sudah berstatus PAID agar arus kas perusahaan terlindungi.',
                  'Commissions are calculated strictly from PAID AR invoices to protect company cash flow.'
                )}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => toast.success(tr('Perubahan target & tarif komisi tersimpan otomatis.', 'Quota & commission rates auto-saved.'))}
            >
              {tr('Tersimpan Otomatis', 'Auto-Saved')}
            </Button>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Sales / User', 'Salesperson')}</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Periode', 'Period')}</th>
                  <th className="text-right px-4 py-2.5 font-medium w-44">{tr('Target Bulanan (IDR)', 'Monthly Target (IDR)')}</th>
                  <th className="text-right px-4 py-2.5 font-medium w-28">{tr('Komisi (%)', 'Rate (%)')}</th>
                  <th className="text-right px-4 py-2.5 font-medium">{tr('Realisasi Lunas', 'Paid Revenue')}</th>
                  <th className="text-left px-4 py-2.5 font-medium w-36">{tr('Pencapaian', 'Achievement')}</th>
                  <th className="text-right px-4 py-2.5 font-medium">{tr('Hak Komisi', 'Earned')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                {commissionRows.map((row) => (
                  <tr key={row.quotaId} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{row.userName}</div>
                      <div className="text-[11px] text-slate-500">{row.paidInvoicesCount} invoice PAID</div>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{row.periodKey}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Input
                        type="number"
                        className="h-8 text-right tabular-nums"
                        disabled={!canManageQuotas}
                        value={String(row.targetRevenueIdr)}
                        onChange={(e) => handleUpdateQuota(row.quotaId, 'targetRevenueIdr', e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Input
                        type="number"
                        step="0.25"
                        className="h-8 text-right tabular-nums"
                        disabled={!canManageQuotas}
                        value={String(row.commissionRatePercent)}
                        onChange={(e) => handleUpdateQuota(row.quotaId, 'commissionRatePercent', e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                      {formatCurrency(row.paidRevenueIdr, 'IDR')}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.achievementPct >= 100 ? 'bg-emerald-500' : 'bg-[#1B5E99]'
                            }`}
                            style={{ width: `${Math.min(100, row.achievementPct)}%` }}
                          />
                        </div>
                        <span className="tabular-nums text-[11px] w-10 text-right">{row.achievementPct}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(row.commissionEarnedIdr, 'IDR')}
                    </td>
                  </tr>
                ))}
                {commissionRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      {tr('Belum ada konfigurasi kuota sales.', 'No sales quota configs yet.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
