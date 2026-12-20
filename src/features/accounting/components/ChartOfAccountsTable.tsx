import { Download, Layers, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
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
  Label,
  NativeSelect,
  StatusLabel,
  TabsContent,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { formatCurrency, type TrialBalanceRow } from '../../../models/erpLogic';
import type { AccountCategory, ChartAccount, NormalBalance } from '../../../models/types';
import { exportTableToCsv } from '../../../services/exportService';
import {
  getCategoryTone,
  type AccountingBulkSelection,
  type ConfirmDialogPayload,
} from './accountingShared';

export interface ChartOfAccountsTableProps {
  filteredCoaRows: TrialBalanceRow[];
  coaSearch: string;
  coaCategoryFilter: string;
  canWrite: boolean;
  isDirektur: boolean;
  selection: AccountingBulkSelection;
  onCoaSearchChange: (val: string) => void;
  onCoaCategoryFilterChange: (val: string) => void;
  onOpenCreateCoa: () => void;
  onOpenEditCoa: (acc: ChartAccount) => void;
  onOpenLedgerForAccount: (accountId: string) => void;
  onBulkDeleteChartAccounts: ErpController['bulkDeleteChartAccounts'];
  onDeleteChartAccount: ErpController['deleteChartAccount'];
  onRequestConfirm: (payload: ConfirmDialogPayload) => void;
}

export function ChartOfAccountsTable({
  filteredCoaRows,
  coaSearch,
  coaCategoryFilter,
  canWrite,
  isDirektur,
  selection,
  onCoaSearchChange,
  onCoaCategoryFilterChange,
  onOpenCreateCoa,
  onOpenEditCoa,
  onOpenLedgerForAccount,
  onBulkDeleteChartAccounts,
  onDeleteChartAccount,
  onRequestConfirm,
}: ChartOfAccountsTableProps) {
  return (
    <TabsContent value="coa" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 max-w-lg">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
            <Input
              aria-label="Cari daftar akun"
              className="pl-9"
              placeholder="Cari kode atau nama akun..."
              value={coaSearch}
              onChange={(e) => onCoaSearchChange(e.target.value)}
            />
          </div>
          <NativeSelect
            aria-label="Filter kategori akun"
            value={coaCategoryFilter}
            onChange={(e) => onCoaCategoryFilterChange(e.target.value)}
          >
            <option value="ALL">Semua Kategori</option>
            <option value="Aset">Aset</option>
            <option value="Kewajiban">Kewajiban</option>
            <option value="Ekuitas">Ekuitas</option>
            <option value="Pendapatan">Pendapatan</option>
            <option value="Beban">Beban</option>
          </NativeSelect>
        </div>
        {canWrite && (
          <Button type="button" variant="accent" size="sm" onClick={onOpenCreateCoa}>
            <Plus className="h-4 w-4" />
            Tambah Akun (CoA)
          </Button>
        )}
      </div>

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="akun CoA"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-coa-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              const picked = filteredCoaRows.filter((r) => selection.isSelected(r.account.id));
              exportTableToCsv(
                'Daftar_Akun_CoA_Terpilih',
                ['Kode Akun', 'Nama Akun', 'Kategori', 'Saldo Normal', 'Saldo Berjalan (IDR)', 'Status'],
                picked.map((r) => [
                  r.account.code,
                  r.account.name,
                  r.account.category,
                  r.account.normalBalance,
                  r.closingBalanceIdr,
                  r.account.active ? 'Aktif' : 'Nonaktif',
                ])
              );
              toast.success(`${picked.length} akun CoA diekspor ke CSV.`);
            },
          },
          ...(isDirektur
            ? [
                {
                  id: 'delete-coa',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const ids = Array.from(selection.selectedIds);
                    const ok = await onBulkDeleteChartAccounts(ids);
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile CoA Select All + Bounded Scroll Cards */}
      {filteredCoaRows.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={selection.allVisibleSelected}
              indeterminate={selection.someVisibleSelected}
              onChange={selection.toggleAllVisible}
              ariaLabel="Pilih semua akun CoA"
            />
            <span>Pilih Semua ({filteredCoaRows.length})</span>
          </label>
          {selection.selectedCount > 0 && (
            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
              {selection.selectedCount} dipilih
            </span>
          )}
        </div>
      )}

      <div className="space-y-2.5 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {filteredCoaRows.map((r) => (
          <Card
            key={`m_coa_${r.account.id}`}
            className={selection.isSelected(r.account.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
          >
            <CardContent className="p-3.5 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <SelectCheckbox
                    checked={selection.isSelected(r.account.id)}
                    onChange={() => selection.toggleOne(r.account.id)}
                    ariaLabel={`Pilih akun ${r.account.code}`}
                    className="mt-0.5"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-[#0B1B3A] dark:text-slate-100">
                      <span className="font-mono text-[#1B5E99] dark:text-sky-400 mr-1.5">{r.account.code}</span>
                      {r.account.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Normal: {r.account.normalBalance} · {r.account.active ? 'Aktif' : 'Nonaktif'}
                    </div>
                  </div>
                </div>
                <StatusLabel
                  status={r.account.category}
                  tone={getCategoryTone(r.account.category)}
                />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Saldo Berjalan</span>
                  <span className="font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(r.closingBalanceIdr)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpenLedgerForAccount(r.account.id)}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Buku Besar
                  </Button>
                  {canWrite && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenEditCoa(r.account)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {isDirektur && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus akun ${r.account.code}`}
                      className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 px-2"
                      onClick={() =>
                        onRequestConfirm({
                          title: `Hapus Akun ${r.account.code} — ${r.account.name}?`,
                          description:
                            'Akun CoA ini akan dihapus permanen dari daftar akun perusahaan.',
                          confirmLabel: 'Hapus Akun',
                          tone: 'danger',
                          onConfirm: async () => {
                            await onDeleteChartAccount(r.account.id);
                          },
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Desktop CoA Table */}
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
                    ariaLabel="Pilih semua akun CoA"
                  />
                </th>
                <th className="py-3 px-3 font-semibold">Kode Akun</th>
                <th className="py-3 px-3 font-semibold">Nama Akun</th>
                <th className="py-3 px-3 font-semibold">Kategori</th>
                <th className="py-3 px-3 font-semibold">Saldo Normal</th>
                <th className="py-3 px-3 font-semibold text-right">Saldo Berjalan (IDR)</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filteredCoaRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada akun CoA pada filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredCoaRows.map((r) => (
                  <tr
                    key={r.account.id}
                    className={selection.isSelected(r.account.id) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/[0.06]'}
                  >
                    <td className="py-3 pl-4 pr-2">
                      <SelectCheckbox
                        checked={selection.isSelected(r.account.id)}
                        onChange={() => selection.toggleOne(r.account.id)}
                        ariaLabel={`Pilih akun ${r.account.code}`}
                      />
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                      {r.account.code}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{r.account.name}</div>
                      {r.account.description && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{r.account.description}</div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <StatusLabel
                        status={r.account.category}
                        tone={getCategoryTone(r.account.category)}
                      />
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-400">
                      {r.account.normalBalance}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {formatCurrency(r.closingBalanceIdr)}
                    </td>
                    <td className="py-3 px-3">
                      <StatusLabel
                        status={r.account.active ? 'Aktif' : 'Nonaktif'}
                        tone={r.account.active ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onOpenLedgerForAccount(r.account.id)}
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Buku Besar
                        </Button>
                        {canWrite && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenEditCoa(r.account)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        )}
                        {isDirektur && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Hapus akun ${r.account.code}`}
                            title="Hapus akun CoA"
                            className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                            onClick={() =>
                              onRequestConfirm({
                                title: `Hapus Akun ${r.account.code} — ${r.account.name}?`,
                                description:
                                  'Akun CoA ini akan dihapus permanen dari daftar akun perusahaan.',
                                confirmLabel: 'Hapus Akun',
                                tone: 'danger',
                                onConfirm: async () => {
                                  await onDeleteChartAccount(r.account.id);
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
      </Card>
    </TabsContent>
  );
}

export interface ChartAccountFormDialogProps {
  open: boolean;
  editingAccount: ChartAccount | null;
  onClose: () => void;
  onSaveChartAccount: ErpController['saveChartAccount'];
}

export function ChartAccountFormDialog({
  open,
  editingAccount,
  onClose,
  onSaveChartAccount,
}: ChartAccountFormDialogProps) {
  const isNew = !editingAccount;
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AccountCategory>('Beban');
  const [normalBalance, setNormalBalance] = useState<NormalBalance>('Debit');
  const [openingBalanceIdr, setOpeningBalanceIdr] = useState('0');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (editingAccount) {
      setCode(editingAccount.code);
      setName(editingAccount.name);
      setCategory(editingAccount.category);
      setNormalBalance(editingAccount.normalBalance);
      setOpeningBalanceIdr(String(editingAccount.openingBalanceIdr || 0));
      setDescription(editingAccount.description || '');
      setActive(editingAccount.active);
    } else {
      setCode('');
      setName('');
      setCategory('Beban');
      setNormalBalance('Debit');
      setOpeningBalanceIdr('0');
      setDescription('');
      setActive(true);
    }
  }, [editingAccount, open]);

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent size="md" structured>
        <DialogHeader structured>
          <DialogTitle>
            {isNew ? 'Tambah Akun Buku Besar (CoA)' : `Edit Akun ${code}`}
          </DialogTitle>
          <DialogDescription>
            Kelola klasifikasi akun sesuai standar akuntansi PT Domestiq Hub Indonesia.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await onSaveChartAccount({
              id: editingAccount?.id,
              isNew,
              code,
              name,
              category,
              normalBalance,
              openingBalanceIdr: Number(openingBalanceIdr) || 0,
              description,
              active,
            });
            if (ok) onClose();
          }}
        >
          <DialogBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="coa-code">Kode Akun</Label>
                <Input
                  id="coa-code"
                  required
                  placeholder="Contoh: 6105"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coa-category">Kategori Akun</Label>
                <NativeSelect
                  id="coa-category"
                  value={category}
                  onChange={(e) => {
                    const cat = e.target.value as AccountCategory;
                    const defaultNormal: NormalBalance =
                      cat === 'Aset' || cat === 'Beban' ? 'Debit' : 'Kredit';
                    setCategory(cat);
                    if (isNew) {
                      setNormalBalance(defaultNormal);
                    }
                  }}
                >
                  <option value="Aset">Aset</option>
                  <option value="Kewajiban">Kewajiban</option>
                  <option value="Ekuitas">Ekuitas</option>
                  <option value="Pendapatan">Pendapatan</option>
                  <option value="Beban">Beban</option>
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="coa-name">Nama Akun</Label>
              <Input
                id="coa-name"
                required
                placeholder="Contoh: Beban Pemeliharaan Armada"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="coa-normal">Saldo Normal</Label>
                <NativeSelect
                  id="coa-normal"
                  value={normalBalance}
                  onChange={(e) => setNormalBalance(e.target.value as NormalBalance)}
                >
                  <option value="Debit">Debit</option>
                  <option value="Kredit">Kredit</option>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coa-status">Status Akun</Label>
                <NativeSelect
                  id="coa-status"
                  value={active ? 'active' : 'inactive'}
                  onChange={(e) => setActive(e.target.value === 'active')}
                >
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="coa-desc">Keterangan Akun</Label>
              <Input
                id="coa-desc"
                placeholder="Fungsi atau cakupan pencatatan akun..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </DialogBody>

          <DialogFooter className="sm:justify-end">
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <Button type="button" variant="outline" onClick={onClose}>
                Batal
              </Button>
              <Button type="submit" variant="accent">
                Simpan Akun
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
