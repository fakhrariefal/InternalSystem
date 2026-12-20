import { Download, Eye, Layers, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  StatusLabel,
  TabsContent,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { formatCurrency } from '../../../models/erpLogic';
import type { TablePeriodPreset } from '../../../models/erpUpgrades';
import type { JournalEntry } from '../../../models/types';
import { exportTableToCsv } from '../../../services/exportService';
import {
  isAutoJournalEntry,
  type AccountingBulkSelection,
  type ConfirmDialogPayload,
  type PaginationSummary,
} from './accountingShared';

export interface JournalEntryTableProps {
  items: JournalEntry[];
  filteredJournals: JournalEntry[];
  totalSortedCount: number;
  autoJournalCount: number;
  manualJournalCount: number;
  grniAccountCode: string;
  grniBalanceIdr: number;
  dummyJournalCount: number;
  canWrite: boolean;
  isDirektur: boolean;
  journalSearch: string;
  journalTypeFilter: string;
  journalStatusFilter: string;
  journalSourceFilter: 'ALL' | 'AUTO' | 'MANUAL';
  jnlPeriod: TablePeriodPreset;
  selection: AccountingBulkSelection;
  pagination: PaginationSummary;
  onJournalSearchChange: (val: string) => void;
  onJournalTypeFilterChange: (val: string) => void;
  onJournalStatusFilterChange: (val: string) => void;
  onJournalSourceFilterChange: (val: 'ALL' | 'AUTO' | 'MANUAL') => void;
  onPeriodChange: (val: TablePeriodPreset) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenCreateJournal: () => void;
  onViewJournal: (jrn: JournalEntry) => void;
  onOpenDetailDrawer: (id: string) => void;
  onBulkVoidJournalEntries: ErpController['bulkVoidJournalEntries'];
  onBulkDeleteJournalEntries: ErpController['bulkDeleteJournalEntries'];
  onClearDummyJournalEntries: ErpController['clearDummyJournalEntries'];
  onVoidJournalEntry: ErpController['voidJournalEntry'];
  onDeleteJournalEntry: ErpController['deleteJournalEntry'];
  onRequestConfirm: (payload: ConfirmDialogPayload) => void;
}

export function JournalEntryTable({
  items,
  filteredJournals,
  totalSortedCount,
  autoJournalCount,
  manualJournalCount,
  grniAccountCode,
  grniBalanceIdr,
  dummyJournalCount,
  canWrite,
  isDirektur,
  journalSearch,
  journalTypeFilter,
  journalStatusFilter,
  journalSourceFilter,
  jnlPeriod,
  selection,
  pagination,
  onJournalSearchChange,
  onJournalTypeFilterChange,
  onJournalStatusFilterChange,
  onJournalSourceFilterChange,
  onPeriodChange,
  onPageChange,
  onPageSizeChange,
  onOpenCreateJournal,
  onViewJournal,
  onOpenDetailDrawer,
  onBulkVoidJournalEntries,
  onBulkDeleteJournalEntries,
  onClearDummyJournalEntries,
  onVoidJournalEntry,
  onDeleteJournalEntry,
  onRequestConfirm,
}: JournalEntryTableProps) {
  return (
    <TabsContent value="journals" className="space-y-4">
      <div className="flex flex-col gap-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
            <Input
              aria-label="Cari jurnal umum"
              className="pl-9"
              placeholder="Cari no. jurnal, ref, ket..."
              value={journalSearch}
              onChange={(e) => {
                onJournalSearchChange(e.target.value);
                onPageChange(1);
              }}
            />
          </div>
          <NativeSelect
            aria-label="Filter tipe jurnal"
            value={journalTypeFilter}
            onChange={(e) => {
              onJournalTypeFilterChange(e.target.value);
              onPageChange(1);
            }}
          >
            <option value="ALL">Semua Tipe Jurnal</option>
            <option value="Jurnal Umum">Jurnal Umum</option>
            <option value="Pembelian (AP)">Pembelian (AP)</option>
            <option value="Penjualan (AR)">Penjualan (AR)</option>
            <option value="Kas & Bank">Kas &amp; Bank</option>
            <option value="Penyesuaian">Penyesuaian</option>
          </NativeSelect>
          <NativeSelect
            aria-label="Filter status jurnal"
            value={journalStatusFilter}
            onChange={(e) => {
              onJournalStatusFilterChange(e.target.value);
              onPageChange(1);
            }}
          >
            <option value="ALL">Semua Status</option>
            <option value="Posted">Posted</option>
            <option value="Void">Void</option>
          </NativeSelect>
          <NativeSelect
            aria-label="Filter sumber jurnal"
            value={journalSourceFilter}
            onChange={(e) => {
              onJournalSourceFilterChange(e.target.value as 'ALL' | 'AUTO' | 'MANUAL');
              onPageChange(1);
            }}
          >
            <option value="ALL">Semua Sumber ({totalSortedCount})</option>
            <option value="AUTO">Otomatis DB / Event ({autoJournalCount})</option>
            <option value="MANUAL">Input Manual ({manualJournalCount})</option>
          </NativeSelect>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <DensityToggleButton />
          {isDirektur && dummyJournalCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-red-700 dark:text-rose-400 border-red-200 dark:border-rose-500/25 hover:bg-red-50 dark:hover:bg-rose-500/15 flex-1 sm:flex-none"
              onClick={() =>
                onRequestConfirm({
                  title: 'Hapus Semua Jurnal Dummy Bawaan?',
                  description: `Sebanyak ${dummyJournalCount} jurnal bawaan sistem akan dihapus permanen agar Anda dapat memulai pembukuan perusahaan dari awal.`,
                  confirmLabel: `Hapus ${dummyJournalCount} Jurnal Dummy`,
                  tone: 'danger',
                  onConfirm: async () => {
                    await onClearDummyJournalEntries();
                  },
                })
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Dummy ({dummyJournalCount})
            </Button>
          )}
          {canWrite && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={onOpenCreateJournal}
              className="flex-1 sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              Buat Jurnal Umum
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-white/[0.03] px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#0B1B3A] dark:text-slate-100">
            <Layers className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
            Otomatis Event-Driven DB: <strong>{autoJournalCount}</strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Jurnal Manual: <strong className="text-slate-700 dark:text-slate-300">{manualJournalCount}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">Saldo Akrual GRNI ({grniAccountCode}):</span>
          <strong className={grniBalanceIdr > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}>
            {formatCurrency(grniBalanceIdr)}
          </strong>
        </div>
      </div>

      <PeriodFilterChips
        value={jnlPeriod}
        onChange={(val) => {
          onPeriodChange(val);
          onPageChange(1);
        }}
      />

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="jurnal"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-jrn-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              const picked = filteredJournals.filter((j) => selection.isSelected(j.id));
              exportTableToCsv(
                'Jurnal_Umum_Terpilih',
                ['Tanggal', 'No Jurnal', 'Referensi', 'Tipe', 'Keterangan', 'Debit (IDR)', 'Kredit (IDR)', 'Status'],
                picked.map((j) => [
                  j.entryDate,
                  j.entryNumber,
                  j.referenceNumber || '-',
                  j.journalType,
                  j.description,
                  j.totalDebitIdr,
                  j.totalCreditIdr,
                  j.status,
                ])
              );
              toast.success(`${picked.length} jurnal diekspor ke CSV.`);
            },
          },
          ...(canWrite
            ? [
                {
                  id: 'void-jrn',
                  label: 'Void Terpilih',
                  icon: <RotateCcw className="h-3.5 w-3.5" />,
                  variant: 'outline' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Void',
                  onClick: async () => {
                    const postedIds = filteredJournals
                      .filter((j) => selection.isSelected(j.id) && j.status === 'Posted')
                      .map((j) => j.id);
                    if (postedIds.length === 0) {
                      toast.info('Pilih minimal 1 jurnal berstatus Posted.');
                      return;
                    }
                    const ok = await onBulkVoidJournalEntries(postedIds);
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
          ...(isDirektur
            ? [
                {
                  id: 'delete-jrn',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const ids = Array.from(selection.selectedIds);
                    const ok = await onBulkDeleteJournalEntries(ids);
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile Journal Select All + Cards */}
      {items.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={selection.allVisibleSelected}
              indeterminate={selection.someVisibleSelected}
              onChange={selection.toggleAllVisible}
              ariaLabel="Pilih semua jurnal"
            />
            <span>Pilih Semua ({items.length})</span>
          </label>
          {selection.selectedCount > 0 && (
            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
              {selection.selectedCount} dipilih
            </span>
          )}
        </div>
      )}

      <div className="space-y-3 md:hidden">
        {items.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada dokumen jurnal pada filter saat ini.
            </CardContent>
          </Card>
        ) : (
          items.map((jrn) => (
            <Card
              key={`m_jrn_${jrn.id}`}
              className={`${jrn.status === 'Void' ? 'opacity-65' : ''} ${selection.isSelected(jrn.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}`}
            >
              <CardContent className="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <SelectCheckbox
                      checked={selection.isSelected(jrn.id)}
                      onChange={() => selection.toggleOne(jrn.id)}
                      ariaLabel={`Pilih jurnal ${jrn.entryNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                          {jrn.entryNumber}
                        </span>
                        {isAutoJournalEntry(jrn) ? (
                          <span className="inline-flex items-center rounded border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA] dark:bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#154C7E] dark:text-sky-300">
                            Auto DB{jrn.sourceModule ? ` · ${jrn.sourceModule}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-400">
                            Manual
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {jrn.postingDate || jrn.entryDate}
                        {jrn.referenceNumber ? ` · ${jrn.referenceNumber}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <StatusLabel status={jrn.journalType} tone="info" />
                    <StatusLabel
                      status={jrn.status}
                      tone={jrn.status === 'Posted' ? 'success' : 'danger'}
                    />
                  </div>
                </div>

                <div>
                  <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{jrn.description}</div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {jrn.lines.map((l) => `${l.accountCode} ${l.accountName}`).join(' · ')}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Total Debit</span>
                    <span className="font-mono tabular-nums font-bold text-[#154C7E] dark:text-sky-300">
                      {formatCurrency(jrn.totalDebitIdr)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Total Kredit</span>
                    <span className="font-mono tabular-nums font-bold text-[#8F670D] dark:text-amber-300">
                      {formatCurrency(jrn.totalCreditIdr)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Lihat alur jurnal ${jrn.entryNumber}`}
                    onClick={() => onOpenDetailDrawer(jrn.id)}
                  >
                    Alur
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => onViewJournal(jrn)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Lihat Voucher
                  </Button>
                  {canWrite && jrn.status === 'Posted' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/25 hover:bg-amber-50 dark:hover:bg-amber-500/15"
                      onClick={() =>
                        onRequestConfirm({
                          title: `Void Jurnal ${jrn.entryNumber}?`,
                          description:
                            'Status jurnal akan diubah menjadi Void sehingga tidak lagi dihitung di Buku Besar, Neraca Saldo, dan Laporan Keuangan.',
                          confirmLabel: 'Ya, Void Jurnal',
                          tone: 'warning',
                          onConfirm: async () => {
                            await onVoidJournalEntry(jrn.id);
                          },
                        })
                      }
                    >
                      Void
                    </Button>
                  )}
                  {isDirektur && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Hapus permanen ${jrn.entryNumber}`}
                      className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                      onClick={() =>
                        onRequestConfirm({
                          title: `Hapus Permanen ${jrn.entryNumber}?`,
                          description:
                            'Dokumen jurnal ini akan dihapus permanen dari database dan tidak dapat dikembalikan.',
                          confirmLabel: 'Hapus Permanen',
                          tone: 'danger',
                          onConfirm: async () => {
                            await onDeleteJournalEntry(jrn.id);
                          },
                        })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={(size) => {
            onPageSizeChange(size);
            onPageChange(1);
          }}
        />
      </div>

      {/* Desktop Journal Table */}
      <Card className="hidden md:block">
        <div className="erp-table-scroll max-h-[540px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="py-3 pl-3 pr-1.5 w-9">
                  <SelectCheckbox
                    checked={selection.allVisibleSelected}
                    indeterminate={selection.someVisibleSelected}
                    onChange={selection.toggleAllVisible}
                    ariaLabel="Pilih semua jurnal"
                  />
                </th>
                <th className="py-3 px-2 font-semibold">Tanggal</th>
                <th className="py-3 px-2 font-semibold">No. Jurnal / Ref</th>
                <th className="py-3 px-2 font-semibold">Tipe</th>
                <th className="py-3 px-2 font-semibold">Keterangan &amp; Akun</th>
                <th className="py-3 px-2 font-semibold text-right">Debit (IDR)</th>
                <th className="py-3 px-2 font-semibold text-right">Kredit (IDR)</th>
                <th className="py-3 px-2 font-semibold">Status</th>
                <th className="sticky-action-col py-3 px-2 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Belum ada dokumen jurnal pada filter saat ini.
                  </td>
                </tr>
              ) : (
                items.map((jrn) => (
                  <tr
                    key={jrn.id}
                    className={`${jrn.status === 'Void' ? 'opacity-60' : ''} ${selection.isSelected(jrn.id) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]'}`}
                  >
                    <td className="py-2.5 pl-3 pr-1.5">
                      <SelectCheckbox
                        checked={selection.isSelected(jrn.id)}
                        onChange={() => selection.toggleOne(jrn.id)}
                        ariaLabel={`Pilih jurnal ${jrn.entryNumber}`}
                      />
                    </td>
                    <td className="py-2.5 px-2 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {jrn.postingDate || jrn.entryDate}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                        {jrn.entryNumber}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {jrn.referenceNumber || '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <StatusLabel status={jrn.journalType} tone="info" />
                        {isAutoJournalEntry(jrn) ? (
                          <span className="inline-flex items-center rounded border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA] dark:bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#154C7E] dark:text-sky-300">
                            Auto DB{jrn.sourceModule ? ` · ${jrn.sourceModule}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-400">
                            Manual
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 max-w-[175px]">
                      <div className="font-medium text-[#0B1B3A] dark:text-slate-100 line-clamp-2">
                        {jrn.description}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {jrn.lines.map((l) => `${l.accountCode} ${l.accountName}`).join(' · ')}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium text-[#154C7E] dark:text-sky-300 whitespace-nowrap">
                      {formatCurrency(jrn.totalDebitIdr)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium text-[#8F670D] dark:text-amber-300 whitespace-nowrap">
                      {formatCurrency(jrn.totalCreditIdr)}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <StatusLabel
                        status={jrn.status}
                        tone={jrn.status === 'Posted' ? 'success' : 'danger'}
                      />
                    </td>
                    <td className="sticky-action-col py-2.5 px-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="px-2"
                          aria-label={`Lihat alur jurnal ${jrn.entryNumber}`}
                          onClick={() => onOpenDetailDrawer(jrn.id)}
                        >
                          Alur
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="px-2"
                          onClick={() => onViewJournal(jrn)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Voucher
                        </Button>
                        {canWrite && jrn.status === 'Posted' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="px-2 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/25 hover:bg-amber-50 dark:hover:bg-amber-500/15"
                            onClick={() =>
                              onRequestConfirm({
                                title: `Void Jurnal ${jrn.entryNumber}?`,
                                description:
                                  'Status jurnal akan diubah menjadi Void sehingga tidak lagi dihitung di Buku Besar, Neraca Saldo, dan Laporan Keuangan.',
                                confirmLabel: 'Ya, Void Jurnal',
                                tone: 'warning',
                                onConfirm: async () => {
                                  await onVoidJournalEntry(jrn.id);
                                },
                              })
                            }
                          >
                            Void
                          </Button>
                        )}
                        {isDirektur && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus permanen jurnal ${jrn.entryNumber}`}
                            title="Hapus permanen jurnal"
                            className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                            onClick={() =>
                              onRequestConfirm({
                                title: `Hapus Permanen ${jrn.entryNumber}?`,
                                description:
                                  'Dokumen jurnal ini akan dihapus permanen dari database dan tidak dapat dikembalikan.',
                                confirmLabel: 'Hapus Permanen',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await onDeleteJournalEntry(jrn.id);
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
                ))
              )}
            </tbody>
          </table>
        </div>
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={(size) => {
            onPageSizeChange(size);
            onPageChange(1);
          }}
        />
      </Card>
    </TabsContent>
  );
}

export interface JournalVoucherDetailDialogProps {
  journal: JournalEntry | null;
  canWrite: boolean;
  isDirektur: boolean;
  onClose: () => void;
  onVoidJournalEntry: ErpController['voidJournalEntry'];
  onDeleteJournalEntry: ErpController['deleteJournalEntry'];
  onRequestConfirm: (payload: ConfirmDialogPayload) => void;
}

export function JournalVoucherDetailDialog({
  journal,
  canWrite,
  isDirektur,
  onClose,
  onVoidJournalEntry,
  onDeleteJournalEntry,
  onRequestConfirm,
}: JournalVoucherDetailDialogProps) {
  return (
    <Dialog open={!!journal} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg" structured>
        {journal && (
          <>
            <DialogHeader structured>
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>Voucher Jurnal {journal.entryNumber}</DialogTitle>
                <StatusLabel
                  status={journal.status}
                  tone={journal.status === 'Posted' ? 'success' : 'danger'}
                />
                {isAutoJournalEntry(journal) ? (
                  <span className="inline-flex items-center rounded border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA] dark:bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-[#154C7E] dark:text-sky-300">
                    Otomatis DB{journal.sourceModule ? ` · ${journal.sourceModule}` : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Manual
                  </span>
                )}
              </div>
              <DialogDescription>
                Posting Date: {journal.postingDate || journal.entryDate} · Tipe: {journal.journalType}
                {journal.referenceNumber ? ` · Ref: ${journal.referenceNumber}` : ''}
              </DialogDescription>
            </DialogHeader>

            <DialogBody>
              <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] p-3.5 text-xs space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Keterangan Transaksi
                </div>
                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{journal.description}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Dicatat oleh: {journal.createdByName || journal.createdBy}
                </div>
              </div>

              <div className="border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-x-auto bg-white dark:bg-[#111827]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3.5">Kode</th>
                      <th className="py-2.5 px-3">Nama Akun</th>
                      <th className="py-2.5 px-3">Memo</th>
                      <th className="py-2.5 px-3 text-right">Debit (IDR)</th>
                      <th className="py-2.5 px-3.5 text-right">Kredit (IDR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {journal.lines.map((line, i) => (
                      <tr key={`${line.accountId}_${i}`}>
                        <td className="py-2.5 px-3.5 font-mono font-semibold">{line.accountCode}</td>
                        <td className="py-2.5 px-3 font-medium text-[#0B1B3A] dark:text-slate-100">{line.accountName}</td>
                        <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{line.memo || '-'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#154C7E] dark:text-sky-300">
                          {line.debitIdr > 0 ? formatCurrency(line.debitIdr) : '-'}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-[#8F670D] dark:text-amber-300">
                          {line.creditIdr > 0 ? formatCurrency(line.creditIdr) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-white/[0.03] border-t border-slate-200 dark:border-white/[0.08] font-bold text-[#0B1B3A] dark:text-slate-100">
                    <tr>
                      <td colSpan={3} className="py-2.5 px-3.5 text-right">
                        Total Seimbang
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(journal.totalDebitIdr)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums">
                        {formatCurrency(journal.totalCreditIdr)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                {isDirektur && (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      const target = journal;
                      onClose();
                      onRequestConfirm({
                        title: `Hapus Permanen ${target.entryNumber}?`,
                        description:
                          'Dokumen jurnal beserta seluruh baris mutasinya akan dihapus permanen dari Buku Besar.',
                        confirmLabel: 'Hapus Permanen',
                        tone: 'danger',
                        onConfirm: async () => {
                          await onDeleteJournalEntry(target.id);
                        },
                      });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Hapus Permanen
                  </Button>
                )}
                {canWrite && journal.status === 'Posted' && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/25 hover:bg-amber-50 dark:hover:bg-amber-500/15"
                    onClick={() => {
                      const target = journal;
                      onClose();
                      onRequestConfirm({
                        title: `Void Jurnal ${target.entryNumber}?`,
                        description:
                          'Status jurnal akan diubah menjadi Void sehingga tidak dihitung lagi pada Buku Besar maupun Laporan Keuangan.',
                        confirmLabel: 'Ya, Void Jurnal',
                        tone: 'warning',
                        onConfirm: async () => {
                          await onVoidJournalEntry(target.id);
                        },
                      });
                    }}
                  >
                    Void Jurnal
                  </Button>
                )}
                <Button type="button" variant="default" onClick={onClose}>
                  Tutup
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
