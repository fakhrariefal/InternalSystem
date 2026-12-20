import { Download, RotateCcw, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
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
import { computeLedgerStatement, formatCurrency } from '../../../models/erpLogic';
import type { ChartAccount, JournalEntry } from '../../../models/types';
import { exportTableToCsv } from '../../../services/exportService';
import {
  getCategoryTone,
  type AccountingBulkSelection,
  type ConfirmDialogPayload,
} from './accountingShared';

export interface GeneralLedgerFlatLine {
  entry: JournalEntry;
  accountCode: string;
  accountName: string;
  memo?: string;
  debitIdr: number;
  creditIdr: number;
}

export interface GeneralLedgerSectionProps {
  sortedAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  effectiveAccountId: string;
  ledgerStartDate: string;
  ledgerEndDate: string;
  ledgerSearch: string;
  activeLedgerStatement: ReturnType<typeof computeLedgerStatement> | null;
  filteredLedgerRows: NonNullable<ReturnType<typeof computeLedgerStatement>>['rows'];
  allAccountFlatLines: GeneralLedgerFlatLine[];
  isDirektur: boolean;
  selection: AccountingBulkSelection;
  onSelectedAccountIdChange: (id: string) => void;
  onLedgerStartDateChange: (val: string) => void;
  onLedgerEndDateChange: (val: string) => void;
  onLedgerSearchChange: (val: string) => void;
  onResetFilters: () => void;
  onViewJournal: (journal: JournalEntry) => void;
  onBulkDeleteJournalEntries: ErpController['bulkDeleteJournalEntries'];
  onDeleteJournalEntry: ErpController['deleteJournalEntry'];
  onRequestConfirm: (payload: ConfirmDialogPayload) => void;
}

export function GeneralLedgerSection({
  sortedAccounts,
  journalEntries,
  effectiveAccountId,
  ledgerStartDate,
  ledgerEndDate,
  ledgerSearch,
  activeLedgerStatement,
  filteredLedgerRows,
  allAccountFlatLines,
  isDirektur,
  selection,
  onSelectedAccountIdChange,
  onLedgerStartDateChange,
  onLedgerEndDateChange,
  onLedgerSearchChange,
  onResetFilters,
  onViewJournal,
  onBulkDeleteJournalEntries,
  onDeleteJournalEntry,
  onRequestConfirm,
}: GeneralLedgerSectionProps) {
  return (
    <TabsContent value="ledger" className="space-y-4">
      <Card>
        <CardContent className="p-3.5 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-2 lg:col-span-5 space-y-1">
              <Label htmlFor="gl-account-select">Pilih Akun Buku Besar</Label>
              <NativeSelect
                id="gl-account-select"
                value={effectiveAccountId}
                onChange={(e) => onSelectedAccountIdChange(e.target.value)}
              >
                <option value="ALL">Semua Akun — Mutasi Kronologis</option>
                {sortedAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} — {acc.name} ({acc.category})
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="lg:col-span-2 space-y-1">
              <Label htmlFor="gl-start">Dari Tanggal</Label>
              <Input
                id="gl-start"
                type="date"
                value={ledgerStartDate}
                onChange={(e) => onLedgerStartDateChange(e.target.value)}
              />
            </div>
            <div className="lg:col-span-2 space-y-1">
              <Label htmlFor="gl-end">Sampai Tanggal</Label>
              <Input
                id="gl-end"
                type="date"
                value={ledgerEndDate}
                onChange={(e) => onLedgerEndDateChange(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
                <Input
                  aria-label="Cari transaksi buku besar"
                  className="pl-9"
                  placeholder="Cari jurnal / ket..."
                  value={ledgerSearch}
                  onChange={(e) => onLedgerSearchChange(e.target.value)}
                />
              </div>
              {(ledgerStartDate || ledgerEndDate || ledgerSearch) && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title="Reset filter periode"
                  onClick={onResetFilters}
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="mutasi buku besar"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-gl-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              if (effectiveAccountId !== 'ALL' && activeLedgerStatement) {
                const picked = filteredLedgerRows.filter((_, idx) =>
                  selection.isSelected(`sp:${filteredLedgerRows[idx].entryId}:${idx}`)
                );
                exportTableToCsv(
                  `Buku_Besar_${activeLedgerStatement.account.code}_Terpilih`,
                  ['Tanggal', 'No Jurnal', 'Referensi', 'Keterangan', 'Debit (IDR)', 'Kredit (IDR)', 'Saldo Berjalan (IDR)'],
                  picked.map((r) => [
                    r.entryDate,
                    r.entryNumber,
                    r.referenceNumber || '-',
                    r.memo ? `${r.description} (${r.memo})` : r.description,
                    r.debitIdr,
                    r.creditIdr,
                    r.runningBalanceIdr,
                  ])
                );
                toast.success(`${picked.length} baris mutasi diekspor ke CSV.`);
              } else {
                const picked = allAccountFlatLines.filter((item, idx) =>
                  selection.isSelected(`all:${item.entry.id}:${idx}`)
                );
                exportTableToCsv(
                  'Buku_Besar_Semua_Akun_Terpilih',
                  ['Tanggal', 'No Jurnal', 'Kode Akun', 'Nama Akun', 'Keterangan', 'Memo', 'Debit (IDR)', 'Kredit (IDR)'],
                  picked.map((row) => [
                    row.entry.entryDate,
                    row.entry.entryNumber,
                    row.accountCode,
                    row.accountName,
                    row.entry.description,
                    row.memo || '-',
                    row.debitIdr,
                    row.creditIdr,
                  ])
                );
                toast.success(`${picked.length} baris mutasi diekspor ke CSV.`);
              }
            },
          },
          ...(isDirektur
            ? [
                {
                  id: 'delete-gl-entries',
                  label: 'Hapus Jurnal Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const entryIds = new Set<string>();
                    if (effectiveAccountId !== 'ALL' && activeLedgerStatement) {
                      filteredLedgerRows.forEach((r, idx) => {
                        if (selection.isSelected(`sp:${r.entryId}:${idx}`)) entryIds.add(r.entryId);
                      });
                    } else {
                      allAccountFlatLines.forEach((item, idx) => {
                        if (selection.isSelected(`all:${item.entry.id}:${idx}`)) entryIds.add(item.entry.id);
                      });
                    }
                    const ok = await onBulkDeleteJournalEntries(Array.from(entryIds));
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {effectiveAccountId !== 'ALL' && activeLedgerStatement ? (
        <>
          {/* Account Header & 4 Balance Boxes */}
          <Card>
            <CardContent className="p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-white/[0.06]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="rounded-md bg-[#0B1B3A] px-2.5 py-1 text-xs font-mono font-bold text-[#D9AA32] shrink-0">
                    {activeLedgerStatement.account.code}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100 truncate">
                      {activeLedgerStatement.account.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {activeLedgerStatement.account.category} · Saldo Normal:{' '}
                      {activeLedgerStatement.account.normalBalance}
                    </div>
                  </div>
                </div>
                <StatusLabel
                  status={activeLedgerStatement.account.category}
                  tone={getCategoryTone(activeLedgerStatement.account.category)}
                />
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                <div className="rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] p-3">
                  <div className="text-slate-500 dark:text-slate-400 text-[11px]">Saldo Awal</div>
                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(activeLedgerStatement.openingBalanceIdr)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#EBF3FA]/60 dark:bg-sky-500/12 border border-[#BFD9EF] dark:border-sky-400/25 p-3">
                  <div className="text-[#154C7E] dark:text-sky-300 text-[11px]">Total Debit</div>
                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                    {formatCurrency(activeLedgerStatement.totalDebitIdr)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#FDF7E3]/70 dark:bg-amber-500/10 border border-[#EED58B] dark:border-amber-500/25 p-3">
                  <div className="text-[#8F670D] dark:text-amber-300 text-[11px]">Total Kredit</div>
                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-[#8F670D] dark:text-amber-300">
                    {formatCurrency(activeLedgerStatement.totalCreditIdr)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B1B3A] dark:bg-[#1E293B] dark:border dark:border-white/[0.12] p-3 text-white">
                  <div className="text-slate-300 text-[11px]">Saldo Akhir</div>
                  <div className="mt-1 text-xs sm:text-sm font-bold font-mono tabular-nums text-[#D9AA32]">
                    {formatCurrency(activeLedgerStatement.closingBalanceIdr)}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Mobile Ledger Card List */}
          {filteredLedgerRows.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <SelectCheckbox
                  checked={selection.allVisibleSelected}
                  indeterminate={selection.someVisibleSelected}
                  onChange={selection.toggleAllVisible}
                  ariaLabel="Pilih semua mutasi buku besar"
                />
                <span>Pilih Semua ({filteredLedgerRows.length})</span>
              </label>
              {selection.selectedCount > 0 && (
                <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
                  {selection.selectedCount} dipilih
                </span>
              )}
            </div>
          )}

          <div className="space-y-2.5 md:hidden max-h-[540px] overflow-y-auto pr-1">
            <Card>
              <CardContent className="p-3.5 flex items-center justify-between text-xs bg-slate-50/70 dark:bg-white/[0.03]">
                <div>
                  <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">SALDO AWAL</div>
                  <div className="text-slate-500 dark:text-slate-400">{ledgerStartDate || 'Awal periode'}</div>
                </div>
                <div className="text-right font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                  {formatCurrency(activeLedgerStatement.openingBalanceIdr)}
                </div>
              </CardContent>
            </Card>

            {filteredLedgerRows.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada mutasi transaksi untuk akun ini pada periode yang dipilih.
                </CardContent>
              </Card>
            ) : (
              filteredLedgerRows.map((row, idx) => {
                const parentJournal = journalEntries.find((j) => j.id === row.entryId);
                const selKey = `sp:${row.entryId}:${idx}`;
                return (
                  <Card
                    key={`m_${row.entryId}_${idx}`}
                    className={selection.isSelected(selKey) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
                  >
                    <CardContent className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <SelectCheckbox
                            checked={selection.isSelected(selKey)}
                            onChange={() => selection.toggleOne(selKey)}
                            ariaLabel={`Pilih mutasi ${row.entryNumber}`}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => parentJournal && onViewJournal(parentJournal)}
                              className="font-mono font-bold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              {row.entryNumber}
                            </button>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              {row.entryDate} · {row.journalType}
                              {row.referenceNumber ? ` · ${row.referenceNumber}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">Saldo</div>
                          <div className="font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(row.runningBalanceIdr)}
                          </div>
                        </div>
                      </div>
                      <div className="font-medium text-[#0B1B3A] dark:text-slate-100">{row.description}</div>
                      {row.memo && <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.memo}</div>}
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Debit</span>
                          <span className="font-mono tabular-nums font-semibold text-[#154C7E] dark:text-sky-300">
                            {row.debitIdr > 0 ? formatCurrency(row.debitIdr) : '-'}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Kredit</span>
                          <span className="font-mono tabular-nums font-semibold text-[#8F670D] dark:text-amber-300">
                            {row.creditIdr > 0 ? formatCurrency(row.creditIdr) : '-'}
                          </span>
                        </div>
                      </div>
                      {isDirektur && (
                        <div className="flex justify-end pt-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 px-2"
                            aria-label={`Hapus jurnal ${row.entryNumber}`}
                            onClick={() =>
                              onRequestConfirm({
                                title: `Hapus Permanen ${row.entryNumber}?`,
                                description:
                                  'Dokumen jurnal beserta seluruh baris mutasinya akan dihapus permanen dari Buku Besar.',
                                confirmLabel: 'Hapus Permanen',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await onDeleteJournalEntry(row.entryId);
                                },
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus Jurnal
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          {/* Desktop Specific Account Running Ledger Table */}
          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={selection.allVisibleSelected}
                        indeterminate={selection.someVisibleSelected}
                        onChange={selection.toggleAllVisible}
                        ariaLabel="Pilih semua mutasi buku besar"
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">Tanggal</th>
                    <th className="py-3 px-3 font-semibold">No. Jurnal</th>
                    <th className="py-3 px-3 font-semibold">Jenis</th>
                    <th className="py-3 px-3 font-semibold">Referensi</th>
                    <th className="py-3 px-3 font-semibold">Keterangan &amp; Memo</th>
                    <th className="py-3 px-3 font-semibold text-right">Debit (IDR)</th>
                    <th className="py-3 px-3 font-semibold text-right">Kredit (IDR)</th>
                    <th className="py-3 px-4 font-semibold text-right">Saldo Berjalan</th>
                    {isDirektur && <th className="py-3 px-3 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  <tr className="bg-slate-50/70 dark:bg-white/[0.03] font-medium text-slate-600 dark:text-slate-400">
                    <td className="py-2.5 pl-4 pr-2" />
                    <td className="py-2.5 px-3 font-mono tabular-nums">
                      {ledgerStartDate || '-'}
                    </td>
                    <td className="py-2.5 px-3 font-mono">SALDO AWAL</td>
                    <td className="py-2.5 px-3">-</td>
                    <td className="py-2.5 px-3 font-mono">-</td>
                    <td className="py-2.5 px-3">Saldo Awal Periode Akun {activeLedgerStatement.account.code}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">-</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">-</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(activeLedgerStatement.openingBalanceIdr)}
                    </td>
                    {isDirektur && <td className="py-2.5 px-3" />}
                  </tr>

                  {filteredLedgerRows.length === 0 ? (
                    <tr>
                      <td colSpan={isDirektur ? 10 : 9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                        Belum ada mutasi transaksi untuk akun ini pada periode yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    filteredLedgerRows.map((row, idx) => {
                      const parentJournal = journalEntries.find((j) => j.id === row.entryId);
                      const selKey = `sp:${row.entryId}:${idx}`;
                      return (
                        <tr
                          key={`${row.entryId}_${idx}`}
                          className={selection.isSelected(selKey) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]'}
                        >
                          <td className="py-3 pl-4 pr-2">
                            <SelectCheckbox
                              checked={selection.isSelected(selKey)}
                              onChange={() => selection.toggleOne(selKey)}
                              ariaLabel={`Pilih mutasi ${row.entryNumber}`}
                            />
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.entryDate}
                          </td>
                          <td className="py-3 px-3 font-mono whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => parentJournal && onViewJournal(parentJournal)}
                              className="font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              {row.entryNumber}
                            </button>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <StatusLabel status={row.journalType} tone="info" />
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {row.referenceNumber || '-'}
                          </td>
                          <td className="py-3 px-3 max-w-sm">
                            <div className="font-medium text-[#0B1B3A] dark:text-slate-100">{row.description}</div>
                            {row.memo && <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.memo}</div>}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#154C7E] dark:text-sky-300">
                            {row.debitIdr > 0 ? formatCurrency(row.debitIdr) : '-'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#8F670D] dark:text-amber-300">
                            {row.creditIdr > 0 ? formatCurrency(row.creditIdr) : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(row.runningBalanceIdr)}
                          </td>
                          {isDirektur && (
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus jurnal ${row.entryNumber}`}
                                title="Hapus permanen jurnal"
                                className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                onClick={() =>
                                  onRequestConfirm({
                                    title: `Hapus Permanen ${row.entryNumber}?`,
                                    description:
                                      'Dokumen jurnal beserta seluruh baris mutasinya akan dihapus permanen dari Buku Besar.',
                                    confirmLabel: 'Hapus Permanen',
                                    tone: 'danger',
                                    onConfirm: async () => {
                                      await onDeleteJournalEntry(row.entryId);
                                    },
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="sticky bottom-0 z-10 bg-slate-100 dark:bg-white/[0.06] border-t-2 border-slate-200 dark:border-white/[0.08] font-semibold text-[#0B1B3A] dark:text-slate-100">
                  <tr>
                    <td colSpan={6} className="py-3 px-4 text-right">
                      Total Mutasi &amp; Saldo Akhir ({activeLedgerStatement.account.code})
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                      {formatCurrency(activeLedgerStatement.totalDebitIdr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#8F670D] dark:text-amber-300">
                      {formatCurrency(activeLedgerStatement.totalCreditIdr)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold">
                      {formatCurrency(activeLedgerStatement.closingBalanceIdr)}
                    </td>
                    {isDirektur && <td className="py-3 px-3" />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        </>
      ) : (
        /* ALL ACCOUNTS CHRONOLOGICAL GENERAL LEDGER VIEW */
        <>
          {allAccountFlatLines.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <SelectCheckbox
                  checked={selection.allVisibleSelected}
                  indeterminate={selection.someVisibleSelected}
                  onChange={selection.toggleAllVisible}
                  ariaLabel="Pilih semua mutasi buku besar"
                />
                <span>Pilih Semua ({allAccountFlatLines.length})</span>
              </label>
              {selection.selectedCount > 0 && (
                <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
                  {selection.selectedCount} dipilih
                </span>
              )}
            </div>
          )}

          <div className="space-y-2.5 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {allAccountFlatLines.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada baris mutasi jurnal yang cocok.
                </CardContent>
              </Card>
            ) : (
              allAccountFlatLines.map((item, idx) => {
                const selKey = `all:${item.entry.id}:${idx}`;
                return (
                  <Card
                    key={`m_all_${item.entry.id}_${idx}`}
                    className={selection.isSelected(selKey) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
                  >
                    <CardContent className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <SelectCheckbox
                            checked={selection.isSelected(selKey)}
                            onChange={() => selection.toggleOne(selKey)}
                            ariaLabel={`Pilih mutasi ${item.entry.entryNumber}`}
                          />
                          <button
                            type="button"
                            onClick={() => onViewJournal(item.entry)}
                            className="font-mono font-bold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            {item.entry.entryNumber}
                          </button>
                        </div>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.entry.entryDate}
                        </span>
                      </div>
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                        <span className="font-mono text-[#1B5E99] dark:text-sky-400 mr-1.5">{item.accountCode}</span>
                        {item.accountName}
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">{item.entry.description}</div>
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                        <div>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Debit</span>
                          <span className="font-mono tabular-nums font-semibold text-[#154C7E] dark:text-sky-300">
                            {item.debitIdr > 0 ? formatCurrency(item.debitIdr) : '-'}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Kredit</span>
                          <span className="font-mono tabular-nums font-semibold text-[#8F670D] dark:text-amber-300">
                            {item.creditIdr > 0 ? formatCurrency(item.creditIdr) : '-'}
                          </span>
                        </div>
                      </div>
                      {isDirektur && (
                        <div className="flex justify-end pt-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 px-2"
                            aria-label={`Hapus jurnal ${item.entry.entryNumber}`}
                            onClick={() =>
                              onRequestConfirm({
                                title: `Hapus Permanen ${item.entry.entryNumber}?`,
                                description:
                                  'Dokumen jurnal beserta seluruh baris mutasinya akan dihapus permanen dari Buku Besar.',
                                confirmLabel: 'Hapus Permanen',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await onDeleteJournalEntry(item.entry.id);
                                },
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus Jurnal
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          <Card className="hidden md:block">
            <CardHeader>
              <CardTitle>Buku Besar Umum — Seluruh Mutasi Akun</CardTitle>
            </CardHeader>
            <div className="max-h-[500px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={selection.allVisibleSelected}
                        indeterminate={selection.someVisibleSelected}
                        onChange={selection.toggleAllVisible}
                        ariaLabel="Pilih semua mutasi buku besar"
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">Tanggal</th>
                    <th className="py-3 px-3 font-semibold">No. Jurnal</th>
                    <th className="py-3 px-3 font-semibold">Akun</th>
                    <th className="py-3 px-3 font-semibold">Keterangan</th>
                    <th className="py-3 px-3 font-semibold text-right">Debit (IDR)</th>
                    <th className="py-3 px-4 font-semibold text-right">Kredit (IDR)</th>
                    {isDirektur && <th className="py-3 px-3 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {allAccountFlatLines.length === 0 ? (
                    <tr>
                      <td colSpan={isDirektur ? 8 : 7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada baris mutasi jurnal yang cocok.
                      </td>
                    </tr>
                  ) : (
                    allAccountFlatLines.map((item, idx) => {
                      const selKey = `all:${item.entry.id}:${idx}`;
                      return (
                        <tr
                          key={`${item.entry.id}_${idx}`}
                          className={selection.isSelected(selKey) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]'}
                        >
                          <td className="py-2.5 pl-4 pr-2">
                            <SelectCheckbox
                              checked={selection.isSelected(selKey)}
                              onChange={() => selection.toggleOne(selKey)}
                              ariaLabel={`Pilih mutasi ${item.entry.entryNumber}`}
                            />
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {item.entry.entryDate}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            <button
                              type="button"
                              onClick={() => onViewJournal(item.entry)}
                              className="font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              {item.entry.entryNumber}
                            </button>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 mr-1.5">
                              {item.accountCode}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">{item.accountName}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-[#0B1B3A] dark:text-slate-100">{item.entry.description}</div>
                            {item.memo && <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.memo}</div>}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                            {item.debitIdr > 0 ? formatCurrency(item.debitIdr) : '-'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#8F670D] dark:text-amber-300">
                            {item.creditIdr > 0 ? formatCurrency(item.creditIdr) : '-'}
                          </td>
                          {isDirektur && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus jurnal ${item.entry.entryNumber}`}
                                title="Hapus permanen jurnal"
                                className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                onClick={() =>
                                  onRequestConfirm({
                                    title: `Hapus Permanen ${item.entry.entryNumber}?`,
                                    description:
                                      'Dokumen jurnal beserta seluruh baris mutasinya akan dihapus permanen dari Buku Besar.',
                                    confirmLabel: 'Hapus Permanen',
                                    tone: 'danger',
                                    onConfirm: async () => {
                                      await onDeleteJournalEntry(item.entry.id);
                                    },
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="sticky bottom-0 z-10 bg-slate-100 dark:bg-white/[0.06] border-t-2 border-slate-200 dark:border-white/[0.08] font-semibold text-[#0B1B3A] dark:text-slate-100">
                  <tr>
                    <td colSpan={5} className="py-3 px-4 text-right">
                      Total Mutasi Periode
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                      {formatCurrency(allAccountFlatLines.reduce((s, r) => s + r.debitIdr, 0))}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#8F670D] dark:text-amber-300">
                      {formatCurrency(allAccountFlatLines.reduce((s, r) => s + r.creditIdr, 0))}
                    </td>
                    {isDirektur && <td className="py-3 px-3" />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        </>
      )}
    </TabsContent>
  );
}
