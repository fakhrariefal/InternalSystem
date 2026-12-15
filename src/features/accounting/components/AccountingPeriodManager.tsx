import { Calendar, CheckCircle2, Layers, Lock, ShieldCheck, Target, Trash2, Unlock } from 'lucide-react';
import { useState } from 'react';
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
  TabsContent,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { useI18n } from '../../../lib/i18n';
import {
  canTransitionPostingPeriodStatus,
  formatCurrency,
  resolveGlAccountMapping,
  type BudgetVsActualRow,
} from '../../../models/erpLogic';
import type {
  AccountingPeriod,
  ChartAccount,
  GlAccountDetermination,
  MonthlyBudget,
  PostingPeriodStatus,
} from '../../../models/types';
import {
  buildPeriodDefaultsFromMonth,
  getPostingPeriodTone,
  sanitizeIntegerDigits,
  type ConfirmDialogPayload,
} from './accountingShared';

export interface AccountingPeriodManagerProps {
  sortedPostingPeriods: AccountingPeriod[];
  periodStatusCounts: { open: number; locked: number; closed: number };
  sortedAccounts: ChartAccount[];
  cashBankAccounts: ChartAccount[];
  glAccountDeterminations?: GlAccountDetermination;
  resolvedGlMapping: ReturnType<typeof resolveGlAccountMapping>;
  budgets: MonthlyBudget[];
  budgetRows: BudgetVsActualRow[];
  canClosePeriod: boolean;
  canWrite: boolean;
  canWriteBudget: boolean;
  isDirektur: boolean;
  onSavePostingPeriod: ErpController['savePostingPeriod'];
  onTransitionPostingPeriodStatus: ErpController['transitionPostingPeriodStatus'];
  onDeletePostingPeriod: ErpController['deletePostingPeriod'];
  onSaveGlAccountDetermination: ErpController['saveGlAccountDetermination'];
  onSaveBudget: ErpController['saveBudget'];
  onDeleteBudget: ErpController['deleteBudget'];
  onRequestConfirm: (payload: ConfirmDialogPayload) => void;
}

export function AccountingPeriodManager({
  sortedPostingPeriods,
  periodStatusCounts,
  sortedAccounts,
  cashBankAccounts,
  glAccountDeterminations,
  resolvedGlMapping,
  budgets,
  budgetRows,
  canClosePeriod,
  canWrite,
  canWriteBudget,
  isDirektur,
  onSavePostingPeriod,
  onTransitionPostingPeriodStatus,
  onDeletePostingPeriod,
  onSaveGlAccountDetermination,
  onSaveBudget,
  onDeleteBudget,
  onRequestConfirm,
}: AccountingPeriodManagerProps) {
  const { tr } = useI18n();

  const initialPeriodDefaults = buildPeriodDefaultsFromMonth(new Date().toISOString().slice(0, 7));
  const [ppPeriodCode, setPpPeriodCode] = useState(initialPeriodDefaults.periodCode);
  const [ppPeriodName, setPpPeriodName] = useState(initialPeriodDefaults.periodName);
  const [ppStartDate, setPpStartDate] = useState(initialPeriodDefaults.startDate);
  const [ppEndDate, setPpEndDate] = useState(initialPeriodDefaults.endDate);
  const [ppStatus, setPpStatus] = useState<PostingPeriodStatus>('Open');
  const [ppNotes, setPpNotes] = useState('');
  const [ppBusy, setPpBusy] = useState(false);

  const [glDraft, setGlDraft] = useState<Partial<GlAccountDetermination>>({});
  const [glSaving, setGlSaving] = useState(false);

  const [budgetMonth, setBudgetMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [budgetTargetRev, setBudgetTargetRev] = useState('350000000');
  const [budgetMaxCogs, setBudgetMaxCogs] = useState('220000000');
  const [budgetMaxOpex, setBudgetMaxOpex] = useState('45000000');
  const [budgetNotes, setBudgetNotes] = useState('');
  const [budgetBusy, setBudgetBusy] = useState(false);

  return (
    <TabsContent value="closing" className="space-y-5">
      {/* SAP Posting Periods Management Card */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4 text-[#1B5E99]" />
              {tr(
                'Posting Periods (Kontrol Periode Tutup Buku SAP)',
                'Posting Periods (SAP Period Closing Control)'
              )}
            </CardTitle>
            <p className="text-xs text-slate-500 mt-1">
              {tr(
                'Trigger database memblokir otomatis semua INSERT/UPDATE/DELETE transaksi keuangan & stok bila tanggal posting jatuh di periode Locked atau Closed.',
                'Database triggers automatically block financial and stock mutations whose posting date falls in a Locked or Closed period.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
              Open: {periodStatusCounts.open}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
              Locked: {periodStatusCounts.locked}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700">
              Closed Permanen: {periodStatusCounts.closed}
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {canClosePeriod && (
            <form
              className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#10213F] p-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setPpBusy(true);
                try {
                  const ok = await onSavePostingPeriod({
                    periodCode: ppPeriodCode,
                    periodName: ppPeriodName,
                    startDate: ppStartDate,
                    endDate: ppEndDate,
                    status: ppStatus,
                    notes: ppNotes,
                  });
                  if (ok) {
                    setPpNotes('');
                  }
                } finally {
                  setPpBusy(false);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="pp-month-picker">Kode Periode (YYYY-MM)</Label>
                  <Input
                    id="pp-month-picker"
                    type="month"
                    required
                    value={/^\d{4}-\d{2}$/.test(ppPeriodCode) ? ppPeriodCode : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) {
                        const defs = buildPeriodDefaultsFromMonth(val);
                        setPpPeriodCode(defs.periodCode);
                        setPpPeriodName(defs.periodName);
                        setPpStartDate(defs.startDate);
                        setPpEndDate(defs.endDate);
                      }
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pp-name">Nama Periode</Label>
                  <Input
                    id="pp-name"
                    required
                    placeholder="Desember 2026"
                    value={ppPeriodName}
                    onChange={(e) => setPpPeriodName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pp-start">Mulai (Posting Date From)</Label>
                  <Input
                    id="pp-start"
                    type="date"
                    required
                    value={ppStartDate}
                    onChange={(e) => setPpStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pp-end">Akhir (Posting Date To)</Label>
                  <Input
                    id="pp-end"
                    type="date"
                    required
                    value={ppEndDate}
                    onChange={(e) => setPpEndDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pp-status">Status Awal</Label>
                  <NativeSelect
                    id="pp-status"
                    value={ppStatus}
                    onChange={(e) => setPpStatus(e.target.value as PostingPeriodStatus)}
                  >
                    <option value="Open">Open (Terbuka)</option>
                    <option value="Locked">Locked (Kunci Sementara)</option>
                    <option value="Closed">Closed (Tutup Permanen)</option>
                  </NativeSelect>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
                <div className="space-y-1 flex-1">
                  <Label htmlFor="pp-notes">Catatan Tutup Buku / Audit</Label>
                  <Input
                    id="pp-notes"
                    placeholder="Rekonsiliasi bank, stock opname, & SPT Masa final..."
                    value={ppNotes}
                    onChange={(e) => setPpNotes(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="default" size="sm" disabled={ppBusy}>
                  <Calendar className="h-3.5 w-3.5" />
                  {ppBusy ? 'Menyimpan...' : 'Simpan Posting Period'}
                </Button>
              </div>
            </form>
          )}

          {sortedPostingPeriods.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada Posting Period terdaftar. Tambahkan periode bulanan di atas untuk mengaktifkan kontrol tanggal posting.
            </div>
          ) : (
            <>
              {/* Mobile Posting Periods Cards */}
              <div className="space-y-2.5 md:hidden">
                {sortedPostingPeriods.map((period) => (
                  <div
                    key={`m_pp_${period.id}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] p-3.5 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                          {period.periodCode} · {period.periodName}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {period.startDate} s/d {period.endDate}
                        </div>
                      </div>
                      <StatusLabel
                        status={period.status}
                        tone={getPostingPeriodTone(period.status)}
                      />
                    </div>
                    {(period.notes || period.closedByName || period.lockedByName) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        <div>{period.notes || '-'}</div>
                        {(period.closedByName || period.lockedByName) && (
                          <div className="text-[10px]">
                            Oleh {period.closedByName || period.lockedByName} ·{' '}
                            {(period.closedAt || period.lockedAt || '').slice(0, 10)}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {canClosePeriod && period.status === 'Open' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                          onClick={() => void onTransitionPostingPeriodStatus(period.id, 'Locked')}
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Kunci
                        </Button>
                      )}
                      {canClosePeriod && period.status === 'Locked' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                          onClick={() =>
                            void onTransitionPostingPeriodStatus(
                              period.id,
                              'Open',
                              'Dibuka kembali untuk penyesuaian audit'
                            )
                          }
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Buka
                        </Button>
                      )}
                      {canClosePeriod &&
                        period.status !== 'Closed' &&
                        canTransitionPostingPeriodStatus(period.status, 'Closed') && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() =>
                              onRequestConfirm({
                                title: `Tutup Permanen Periode ${period.periodCode}?`,
                                description:
                                  'Periode berstatus Closed akan mengunci permanen seluruh transaksi di rentang tanggal ini pada database trigger dan TIDAK DAPAT dibuka kembali.',
                                confirmLabel: 'Ya, Tutup Permanen',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await onTransitionPostingPeriodStatus(
                                    period.id,
                                    'Closed',
                                    period.notes || 'Tutup buku permanen'
                                  );
                                },
                              })
                            }
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Tutup Permanen
                          </Button>
                        )}
                      {period.status === 'Closed' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400 px-2">
                          <Lock className="h-3 w-3" />
                          Permanen
                        </span>
                      )}
                      {isDirektur && period.status !== 'Closed' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Hapus periode ${period.periodCode}`}
                          onClick={() =>
                            onRequestConfirm({
                              title: `Hapus Posting Period ${period.periodCode}?`,
                              description:
                                'Data periode posting ini akan dihapus permanen dari pengaturan tutup buku.',
                              confirmLabel: 'Hapus',
                              tone: 'danger',
                              onConfirm: async () => {
                                await onDeletePostingPeriod(period.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Posting Periods Table */}
              <div className="hidden md:block border border-slate-200 dark:border-slate-700 rounded-xl overflow-x-auto bg-white dark:bg-[#0D1A33]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">Kode</th>
                      <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">Nama Periode</th>
                      <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">Rentang Tanggal</th>
                      <th className="py-2.5 px-2.5 font-semibold whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-2.5 font-semibold">Audit &amp; Catatan</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right whitespace-nowrap">Aksi Periode</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedPostingPeriods.map((period) => (
                      <tr key={period.id} className="hover:bg-[#F4F7FB] dark:hover:bg-white/5">
                        <td className="py-2.5 px-2.5 font-mono font-bold text-[#0B1B3A] dark:text-slate-100 whitespace-nowrap">
                          {period.periodCode}
                        </td>
                        <td className="py-2.5 px-2.5 font-medium text-[#0B1B3A] dark:text-slate-200 whitespace-nowrap">
                          {period.periodName}
                        </td>
                        <td className="py-2.5 px-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {period.startDate} s/d {period.endDate}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <StatusLabel
                            status={period.status}
                            tone={getPostingPeriodTone(period.status)}
                          />
                        </td>
                        <td className="py-2.5 px-2.5 text-[11px] text-slate-500 dark:text-slate-400 max-w-[190px]">
                          <div className="truncate">{period.notes || '-'}</div>
                          {(period.closedByName || period.lockedByName) && (
                            <div className="text-[10px] text-slate-400 truncate">
                              Oleh {period.closedByName || period.lockedByName} ·{' '}
                              {(period.closedAt || period.lockedAt || '').slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canClosePeriod && period.status === 'Open' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                onClick={() =>
                                  void onTransitionPostingPeriodStatus(period.id, 'Locked')
                                }
                              >
                                <Lock className="h-3.5 w-3.5" />
                                Kunci
                              </Button>
                            )}
                            {canClosePeriod && period.status === 'Locked' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                onClick={() =>
                                  void onTransitionPostingPeriodStatus(
                                    period.id,
                                    'Open',
                                    'Dibuka kembali untuk penyesuaian audit'
                                  )
                                }
                              >
                                <Unlock className="h-3.5 w-3.5" />
                                Buka
                              </Button>
                            )}
                            {canClosePeriod &&
                              period.status !== 'Closed' &&
                              canTransitionPostingPeriodStatus(period.status, 'Closed') && (
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  onClick={() =>
                                    onRequestConfirm({
                                      title: `Tutup Permanen Periode ${period.periodCode}?`,
                                      description:
                                        'Periode berstatus Closed akan mengunci permanen seluruh transaksi di rentang tanggal ini pada database trigger dan TIDAK DAPAT dibuka kembali.',
                                      confirmLabel: 'Ya, Tutup Permanen',
                                      tone: 'danger',
                                      onConfirm: async () => {
                                        await onTransitionPostingPeriodStatus(
                                          period.id,
                                          'Closed',
                                          period.notes || 'Tutup buku permanen'
                                        );
                                      },
                                    })
                                  }
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  Tutup Permanen
                                </Button>
                              )}
                            {period.status === 'Closed' && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400 px-2">
                                <Lock className="h-3 w-3" />
                                Permanen
                              </span>
                            )}
                            {isDirektur && period.status !== 'Closed' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus periode ${period.periodCode}`}
                                title="Hapus posting period"
                                className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                onClick={() =>
                                  onRequestConfirm({
                                    title: `Hapus Posting Period ${period.periodCode}?`,
                                    description:
                                      'Data periode posting ini akan dihapus permanen dari pengaturan tutup buku.',
                                    confirmLabel: 'Hapus',
                                    tone: 'danger',
                                    onConfirm: async () => {
                                      await onDeletePostingPeriod(period.id);
                                    },
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* G/L Account Determination Card */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-[#1B5E99]" />
              {tr(
                'G/L Account Determination (Pemetaan Akun Otomatis)',
                'G/L Account Determination (Auto-Posting Map)'
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-slate-600">
              {tr(
                'Menentukan akun Buku Besar yang didebit/dikredit otomatis oleh RPC database saat posting GRPO, Delivery Order, A/P Invoice, A/R Invoice, Retur, dan Pelunasan.',
                'Maps General Ledger accounts posted automatically by database RPCs across GRPO, Delivery Orders, A/P & A/R Invoices, Returns, and Payments.'
              )}
            </p>
            <form
              className="space-y-3 rounded-lg border border-slate-200 bg-[#F4F7FB] p-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setGlSaving(true);
                try {
                  const ok = await onSaveGlAccountDetermination({
                    inventoryAccountId:
                      glDraft.inventoryAccountId ??
                      glAccountDeterminations?.inventoryAccountId ??
                      resolvedGlMapping.inventory.accountId,
                    grniAccountId:
                      glDraft.grniAccountId ??
                      glAccountDeterminations?.grniAccountId ??
                      resolvedGlMapping.grni.accountId,
                    cogsAccountId:
                      glDraft.cogsAccountId ??
                      glAccountDeterminations?.cogsAccountId ??
                      resolvedGlMapping.cogs.accountId,
                    revenueAccountId:
                      glDraft.revenueAccountId ??
                      glAccountDeterminations?.revenueAccountId ??
                      resolvedGlMapping.revenue.accountId,
                    arAccountId:
                      glDraft.arAccountId ??
                      glAccountDeterminations?.arAccountId ??
                      resolvedGlMapping.ar.accountId,
                    apAccountId:
                      glDraft.apAccountId ??
                      glAccountDeterminations?.apAccountId ??
                      resolvedGlMapping.ap.accountId,
                    ppnMasukanAccountId:
                      glDraft.ppnMasukanAccountId ??
                      glAccountDeterminations?.ppnMasukanAccountId ??
                      resolvedGlMapping.ppnMasukan.accountId,
                    ppnKeluaranAccountId:
                      glDraft.ppnKeluaranAccountId ??
                      glAccountDeterminations?.ppnKeluaranAccountId ??
                      resolvedGlMapping.ppnKeluaran.accountId,
                    realizedFxGainAccountId:
                      glDraft.realizedFxGainAccountId ??
                      glAccountDeterminations?.realizedFxGainAccountId ??
                      resolvedGlMapping.realizedFxGain.accountId,
                    realizedFxLossAccountId:
                      glDraft.realizedFxLossAccountId ??
                      glAccountDeterminations?.realizedFxLossAccountId ??
                      resolvedGlMapping.realizedFxLoss.accountId,
                    unrealizedFxGainAccountId:
                      glDraft.unrealizedFxGainAccountId ??
                      glAccountDeterminations?.unrealizedFxGainAccountId ??
                      resolvedGlMapping.unrealizedFxGain.accountId,
                    defaultCashBankAccountId:
                      glDraft.defaultCashBankAccountId ??
                      glAccountDeterminations?.defaultCashBankAccountId ??
                      cashBankAccounts[0]?.id ??
                      null,
                  });
                  if (ok) setGlDraft({});
                } finally {
                  setGlSaving(false);
                }
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {(
                  [
                    ['inventoryAccountId', 'Inventory Account (GRPO / DO)', resolvedGlMapping.inventory.accountId],
                    ['grniAccountId', 'GRNI (Goods Receipt Not Invoiced)', resolvedGlMapping.grni.accountId],
                    ['cogsAccountId', 'COGS / HPP Penjualan', resolvedGlMapping.cogs.accountId],
                    ['revenueAccountId', 'Revenue / Penjualan', resolvedGlMapping.revenue.accountId],
                    ['arAccountId', 'Piutang Usaha (A/R)', resolvedGlMapping.ar.accountId],
                    ['apAccountId', 'Hutang Usaha (A/P)', resolvedGlMapping.ap.accountId],
                    ['ppnMasukanAccountId', 'PPN Masukan', resolvedGlMapping.ppnMasukan.accountId],
                    ['ppnKeluaranAccountId', 'PPN Keluaran', resolvedGlMapping.ppnKeluaran.accountId],
                    ['realizedFxGainAccountId', 'Realized Forex Gain', resolvedGlMapping.realizedFxGain.accountId],
                    ['realizedFxLossAccountId', 'Realized Forex Loss', resolvedGlMapping.realizedFxLoss.accountId],
                    ['unrealizedFxGainAccountId', 'Unrealized Forex Gain/Loss', resolvedGlMapping.unrealizedFxGain.accountId],
                    ['defaultCashBankAccountId', 'Default Kas / Bank', cashBankAccounts[0]?.id || ''],
                  ] as const
                ).map(([fieldKey, fieldLabel, fallbackAccId]) => {
                  const val =
                    (glDraft[fieldKey] !== undefined
                      ? glDraft[fieldKey]
                      : glAccountDeterminations?.[fieldKey]) || fallbackAccId;
                  return (
                    <div key={fieldKey} className="space-y-1">
                      <Label htmlFor={`gl-${fieldKey}`}>{fieldLabel}</Label>
                      <NativeSelect
                        id={`gl-${fieldKey}`}
                        disabled={!canWrite}
                        value={val}
                        onChange={(e) =>
                          setGlDraft((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                        }
                      >
                        {sortedAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.code} — {acc.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  );
                })}
              </div>
              {canWrite ? (
                <div className="flex justify-end pt-1">
                  <Button type="submit" variant="default" size="sm" disabled={glSaving}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {glSaving ? 'Menyimpan...' : 'Simpan Pemetaan Akun G/L'}
                  </Button>
                </div>
              ) : (
                <div className="text-[11px] text-amber-700">
                  Mode lihat saja (read-only). Hanya Finance/Manager/Direktur yang dapat mengubah pemetaan G/L otomatis.
                </div>
              )}
            </form>
          </CardContent>
        </Card>

        {/* Monthly Budget Form */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="h-4 w-4 text-emerald-700" />
              {tr('Atur Target Omzet & Budget Biaya Bulanan', 'Monthly Revenue Target & Cost Budget')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-slate-600">
              {tr(
                'Budget bulanan otomatis dibandingkan dengan Realisasi Buku Besar (Dashboard Direktur, Angel Investor & Laporan Budget vs Realisasi).',
                'Monthly budgets are automatically compared against General Ledger actuals across the Dashboard and Budget vs Actual Reports.'
              )}
            </p>
            {canWriteBudget ? (
              <form
                className="space-y-3 rounded-lg border border-slate-200 bg-[#F4F7FB] p-3.5"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBudgetBusy(true);
                  try {
                    await onSaveBudget({
                      periodKey: budgetMonth,
                      targetRevenueIdr: Number(budgetTargetRev) || 0,
                      maxCogsIdr: Number(budgetMaxCogs) || 0,
                      maxOpexIdr: Number(budgetMaxOpex) || 0,
                      notes: budgetNotes,
                    });
                  } finally {
                    setBudgetBusy(false);
                  }
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="budget-month">Periode Bulan</Label>
                    <Input
                      id="budget-month"
                      type="month"
                      required
                      value={budgetMonth}
                      onChange={(e) => setBudgetMonth(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="budget-target-rev">Target Omzet / Revenue (IDR)</Label>
                    <Input
                      id="budget-target-rev"
                      inputMode="numeric"
                      required
                      value={budgetTargetRev}
                      onChange={(e) => setBudgetTargetRev(sanitizeIntegerDigits(e.target.value))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="budget-max-cogs">Plafon HPP / COGS (IDR)</Label>
                    <Input
                      id="budget-max-cogs"
                      inputMode="numeric"
                      required
                      value={budgetMaxCogs}
                      onChange={(e) => setBudgetMaxCogs(sanitizeIntegerDigits(e.target.value))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="budget-max-opex">Plafon Beban Operasional (IDR)</Label>
                    <Input
                      id="budget-max-opex"
                      inputMode="numeric"
                      required
                      value={budgetMaxOpex}
                      onChange={(e) => setBudgetMaxOpex(sanitizeIntegerDigits(e.target.value))}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="budget-notes">Catatan Target / Asumsi</Label>
                  <Input
                    id="budget-notes"
                    placeholder="Target ekspansi proyek B2B & tender Q4..."
                    value={budgetNotes}
                    onChange={(e) => setBudgetNotes(e.target.value)}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" variant="accent" size="sm" disabled={budgetBusy}>
                    <Target className="h-3.5 w-3.5" />
                    Simpan Budget Bulanan
                  </Button>
                </div>
              </form>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Role Anda hanya memiliki akses lihat (read-only) untuk pengaturan budget.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Budget vs Actual Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {tr('Perbandingan Target Budget vs Realisasi Buku Besar', 'Monthly Budget vs Ledger Actual')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {budgetRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada budget bulanan yang ditetapkan.
            </div>
          ) : (
            <>
              <div className="space-y-3 p-4 md:hidden max-h-[480px] overflow-y-auto">
                {budgetRows.map((b) => {
                  const budgetDoc = budgets.find((x) => x.periodKey === b.periodKey);
                  return (
                    <div key={`m_bdg_${b.periodKey}`} className="rounded-lg border border-slate-200 p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0B1B3A]">{b.monthLabel}</span>
                        <div className="flex items-center gap-1.5">
                          <StatusLabel
                            status={`${b.revenueAttainmentPercent.toFixed(0)}% Omzet`}
                            tone={b.revenueAttainmentPercent >= 90 ? 'success' : 'warning'}
                          />
                          {isDirektur && budgetDoc && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Hapus target budget ${b.periodKey}`}
                              className="text-red-600 hover:bg-red-50 h-7 w-7"
                              onClick={() =>
                                onRequestConfirm({
                                  title: `Hapus Target Budget ${b.monthLabel}?`,
                                  description:
                                    'Data target omzet & budget biaya bulanan ini akan dihapus permanen.',
                                  confirmLabel: 'Hapus Budget',
                                  tone: 'danger',
                                  onConfirm: async () => {
                                    await onDeleteBudget(budgetDoc.id);
                                  },
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-[10px] text-slate-500 block">Target Omzet</span>
                          <span className="font-mono font-semibold">{formatCurrency(b.targetRevenueIdr)}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">Realisasi Omzet</span>
                          <span className="font-mono font-bold text-[#1B5E99]">{formatCurrency(b.actualRevenueIdr)}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">Target Laba Bersih</span>
                          <span className="font-mono">{formatCurrency(b.targetNetIncomeIdr)}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">Realisasi Laba Bersih</span>
                          <span className={`font-mono font-bold ${b.actualNetIncomeIdr >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                            {formatCurrency(b.actualNetIncomeIdr)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block max-h-[480px] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Periode</th>
                      <th className="py-3 px-3 font-semibold text-right">Target Omzet</th>
                      <th className="py-3 px-3 font-semibold text-right">Realisasi Omzet</th>
                      <th className="py-3 px-3 font-semibold text-right">Capaian</th>
                      <th className="py-3 px-3 font-semibold text-right">Budget HPP / OpEx</th>
                      <th className="py-3 px-3 font-semibold text-right">Realisasi HPP / OpEx</th>
                      <th className="py-3 px-3 font-semibold text-right">Target Net</th>
                      <th className="py-3 px-4 font-semibold text-right">Realisasi Net</th>
                      {isDirektur && <th className="py-3 px-4 font-semibold text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {budgetRows.map((b) => {
                      const budgetDoc = budgets.find((x) => x.periodKey === b.periodKey);
                      return (
                        <tr key={b.periodKey} className="hover:bg-[#F4F7FB]">
                          <td className="py-3 px-4 font-semibold text-[#0B1B3A]">
                            <div>{b.monthLabel}</div>
                            {b.notes && <div className="text-[10px] font-normal text-slate-400">{b.notes}</div>}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            {formatCurrency(b.targetRevenueIdr)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1B5E99]">
                            {formatCurrency(b.actualRevenueIdr)}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <StatusLabel
                              status={`${b.revenueAttainmentPercent.toFixed(1)}%`}
                              tone={b.revenueAttainmentPercent >= 90 ? 'success' : b.revenueAttainmentPercent >= 60 ? 'warning' : 'danger'}
                            />
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatCurrency(b.maxCogsIdr + b.maxOpexIdr)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            {formatCurrency(b.actualCogsIdr + b.actualOpexIdr)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatCurrency(b.targetNetIncomeIdr)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                              b.actualNetIncomeIdr >= b.targetNetIncomeIdr ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {formatCurrency(b.actualNetIncomeIdr)}
                          </td>
                          {isDirektur && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {budgetDoc ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Hapus target budget ${b.periodKey}`}
                                  title="Hapus target budget bulanan"
                                  className="text-red-600 hover:bg-red-50"
                                  onClick={() =>
                                    onRequestConfirm({
                                      title: `Hapus Target Budget ${b.monthLabel}?`,
                                      description:
                                        'Data target omzet & budget biaya bulanan ini akan dihapus permanen.',
                                      confirmLabel: 'Hapus Budget',
                                      tone: 'danger',
                                      onConfirm: async () => {
                                        await onDeleteBudget(budgetDoc.id);
                                      },
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              ) : (
                                <span className="text-[11px] text-slate-400">-</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </TabsContent>
  );
}
