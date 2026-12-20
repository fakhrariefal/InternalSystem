import { Ban, Download, Lock, Pencil, Plus, Printer, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import { TablePaginationBar } from '../../../components/ui/DataTableEnhancements';
import { Button, Card, CardContent, StatusLabel, TabsContent } from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { useI18n } from '../../../lib/i18n';
import { getPartnerVerificationStatus } from '../../../models/erpLogic';
import type { PrintableDocumentData } from '../../../models/printDocumentModel';
import { buildSupplierRegistrationPrintDoc } from '../../../models/printDocumentModel';
import type { CompanySettings, Supplier } from '../../../models/types';
import { exportSupplierRegistrationPdf, exportTableToCsv } from '../../../services/exportService';
import {
  getVerificationTone,
  type MasterBulkSelection,
  type PaginationSummary,
} from './masterDataShared';

export interface SupplierTableProps {
  suppliers: Supplier[];
  filteredSuppliers: Supplier[];
  settings: CompanySettings;
  canWriteSupplier: boolean;
  canApprovePartner: boolean;
  canDeleteMaster: boolean;
  isWarehouseFieldView: boolean;
  selection: MasterBulkSelection;
  pagination: PaginationSummary;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenCreate: () => void;
  onOpenEdit: (supplier: Supplier) => void;
  onOpenImportCsv: () => void;
  onOpenDetailDrawer: (supplierId: string) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onPdfExport: () => void | Promise<void>) => void;
  onVerifySupplier: ErpController['verifySupplier'];
  onBulkVerifySuppliers: ErpController['bulkVerifySuppliers'];
  onBulkDeleteSuppliers: ErpController['bulkDeleteSuppliers'];
  onRequestDelete: (supplier: Supplier) => void;
}

export function SupplierTable({
  suppliers,
  filteredSuppliers,
  settings,
  canWriteSupplier,
  canApprovePartner,
  canDeleteMaster,
  isWarehouseFieldView,
  selection,
  pagination,
  onPageChange,
  onPageSizeChange,
  onOpenCreate,
  onOpenEdit,
  onOpenImportCsv,
  onOpenDetailDrawer,
  onOpenPrintPreview,
  onVerifySupplier,
  onBulkVerifySuppliers,
  onBulkDeleteSuppliers,
  onRequestDelete,
}: SupplierTableProps) {
  const { tr } = useI18n();

  return (
    <TabsContent value="suppliers" className="space-y-3">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 block">
            {tr('Daftar Supplier', 'Supplier Directory')} ({filteredSuppliers.length})
          </span>
          {!isWarehouseFieldView && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {canApprovePartner
                ? 'Sebagai Admin (Direktur), Anda memiliki kendali penuh tombol Approve (Verified) / Blacklist supplier.'
                : 'Staff Purchasing dapat mendaftarkan supplier baru (status awal Pending). Transaksi tempo / nilai > Rp 10 jt menunggu Approve Admin.'}
            </p>
          )}
        </div>
        {canWriteSupplier && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Import CSV Supplier"
              onClick={onOpenImportCsv}
            >
              <Upload className="h-3.5 w-3.5" />
              Import CSV
            </Button>
            <Button type="button" size="sm" onClick={onOpenCreate} className="w-full sm:w-auto shrink-0">
              <Plus className="h-4 w-4" />
              Registrasi Supplier
            </Button>
          </div>
        )}
      </div>

      {isWarehouseFieldView && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50/80 dark:bg-amber-500/12 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <Lock className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Mode Gudang / Operasional (Read-Only):</span> Informasi legalitas pajak (NPWP/NIB), rekening bank, dan syarat pembayaran disembunyikan untuk keamanan finansial.
          </div>
        </div>
      )}

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="supplier"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-sup-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              const picked = filteredSuppliers.filter((s) => selection.isSelected(s.id));
              if (isWarehouseFieldView) {
                exportTableToCsv(
                  'Supplier_Lapangan_Terpilih',
                  ['Kode', 'Nama Supplier', 'Kategori', 'PIC', 'Telepon', 'Alamat'],
                  picked.map((s) => [s.code, s.name, s.vendorCategory || '-', s.contactPerson || '-', s.phone || '-', s.address || '-'])
                );
              } else {
                exportTableToCsv(
                  'Master_Supplier_Terpilih',
                  ['Kode', 'Nama Supplier', 'Kategori', 'Status', 'NPWP', 'Bank', 'No Rekening', 'Syarat Bayar'],
                  picked.map((s) => [
                    s.code,
                    s.name,
                    s.vendorCategory || '-',
                    getPartnerVerificationStatus(s),
                    s.npwp || '-',
                    s.bankName || '-',
                    s.bankAccount || '-',
                    s.paymentScheme || `TOP ${s.paymentTermDays} Hari`,
                  ])
                );
              }
              toast.success(`${picked.length} supplier diekspor ke CSV.`);
            },
          },
          ...(canApprovePartner
            ? [
                {
                  id: 'approve-sup',
                  label: 'Approve Terpilih',
                  icon: <ShieldCheck className="h-3.5 w-3.5" />,
                  variant: 'accent' as const,
                  onClick: async () => {
                    const pendingIds = filteredSuppliers
                      .filter(
                        (s) =>
                          selection.isSelected(s.id) &&
                          getPartnerVerificationStatus(s) !== 'Verified'
                      )
                      .map((s) => s.id);
                    if (pendingIds.length === 0) {
                      toast.info('Semua supplier terpilih sudah berstatus Verified.');
                      return;
                    }
                    const ok = await onBulkVerifySuppliers(pendingIds, 'Verified');
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canDeleteMaster
            ? [
                {
                  id: 'delete-sup',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const ids = Array.from(selection.selectedIds);
                    const ok = await onBulkDeleteSuppliers(ids);
                    if (ok) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile Suppliers Select All + Bounded Scroll Cards */}
      {suppliers.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={selection.allVisibleSelected}
              indeterminate={selection.someVisibleSelected}
              onChange={selection.toggleAllVisible}
              ariaLabel="Pilih semua supplier"
            />
            <span>Pilih Semua ({suppliers.length})</span>
          </label>
          {selection.selectedCount > 0 && (
            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
              {selection.selectedCount} dipilih
            </span>
          )}
        </div>
      )}

      <div className="space-y-3 md:hidden">
        {suppliers.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data supplier.
            </CardContent>
          </Card>
        ) : (
          suppliers.map((s) => {
            const vStatus = getPartnerVerificationStatus(s);
            const schemeLabel =
              s.paymentScheme === 'CBD' || s.paymentScheme === 'COD'
                ? s.paymentScheme
                : `TOP · NET ${s.paymentTermDays} Hari`;
            return (
              <Card
                key={`m_sup_${s.id}`}
                className={selection.isSelected(s.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
              >
                <CardContent className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <SelectCheckbox
                        checked={selection.isSelected(s.id)}
                        onChange={() => selection.toggleOne(s.id)}
                        ariaLabel={`Pilih supplier ${s.name}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 text-sm">{s.name}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {s.code} · {s.vendorCategory || 'Safety/MRO'}
                        </div>
                      </div>
                    </div>
                    {!isWarehouseFieldView && (
                      <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                    )}
                  </div>

                  <div className="rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5 space-y-1 text-[11px]">
                    <div>
                      PIC: <span className="font-medium text-slate-800 dark:text-slate-200">{s.contactPerson || '-'}</span> · {s.phone || '-'}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">{s.address || '-'}</div>
                    {!isWarehouseFieldView && (
                      <>
                        <div className="font-mono text-slate-600 dark:text-slate-400 pt-0.5">
                          NIB: {s.nib || '-'} · NPWP: {s.npwp || '-'} ({s.taxStatus || 'PKP'})
                        </div>
                        <div>
                          Bank: {s.bankName || '-'} ({s.bankAccount || '-'})
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-slate-500 dark:text-slate-400">Syarat Pembayaran</span>
                          <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {schemeLabel} ({s.defaultCurrency})
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Detail supplier ${s.name}`}
                      onClick={() => onOpenDetailDrawer(s.id)}
                    >
                      Detail
                    </Button>
                    {!isWarehouseFieldView && vStatus === 'Verified' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          onOpenPrintPreview(
                            buildSupplierRegistrationPrintDoc(s, settings),
                            () => exportSupplierRegistrationPdf(s, settings)
                          )
                        }
                        className="border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Cetak Preview
                      </Button>
                    )}
                    {canApprovePartner && vStatus !== 'Verified' && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => void onVerifySupplier(s.id, 'Verified')}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Approve
                      </Button>
                    )}
                    {canApprovePartner && vStatus !== 'Blacklisted' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void onVerifySupplier(s.id, 'Blacklisted')}
                        className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Blacklist
                      </Button>
                    )}
                    {canWriteSupplier && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => onOpenEdit(s)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    )}
                    {canDeleteMaster && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onRequestDelete(s)}
                        className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      </div>

      {/* Desktop Suppliers Table */}
      <Card className="hidden md:block">
        <div className="erp-table-scroll max-h-[540px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={selection.allVisibleSelected}
                    indeterminate={selection.someVisibleSelected}
                    onChange={selection.toggleAllVisible}
                    ariaLabel="Pilih semua supplier"
                  />
                </th>
                <th className="py-3 px-3 font-semibold">Supplier &amp; Kategori</th>
                <th className="py-3 px-3 font-semibold">
                  {isWarehouseFieldView ? 'Kontak & Alamat' : 'Legalitas & Pajak'}
                </th>
                {!isWarehouseFieldView && <th className="py-3 px-3 font-semibold">Rekening Bank</th>}
                {!isWarehouseFieldView && <th className="py-3 px-3 font-semibold">Syarat Bayar</th>}
                {!isWarehouseFieldView && <th className="py-3 px-3 font-semibold">Status Verifikasi</th>}
                <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {suppliers.length === 0 ? (
                <tr>
                  <td
                    colSpan={isWarehouseFieldView ? 4 : 7}
                    className="py-8 text-center text-slate-500 dark:text-slate-400"
                  >
                    Belum ada data supplier.
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => {
                  const vStatus = getPartnerVerificationStatus(s);
                  const schemeLabel =
                    s.paymentScheme === 'CBD' || s.paymentScheme === 'COD'
                      ? s.paymentScheme
                      : `TOP · NET ${s.paymentTermDays} Hari`;
                  return (
                    <tr
                      key={s.id}
                      className={`align-top ${selection.isSelected(s.id) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'}`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <SelectCheckbox
                          checked={selection.isSelected(s.id)}
                          onChange={() => selection.toggleOne(s.id)}
                          ariaLabel={`Pilih supplier ${s.name}`}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{s.name}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {s.code} · {s.vendorCategory || 'Safety/MRO'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {s.contactPerson || '-'} · {s.phone || '-'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                        {isWarehouseFieldView ? (
                          <div>{s.address || '-'}</div>
                        ) : (
                          <div className="space-y-1">
                            <div className="text-[11px]">
                              <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">{s.taxStatus || 'PKP'}</span> ·{' '}
                              <span className="font-mono">NPWP: {s.npwp || '-'}</span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">NIB: {s.nib || '-'}</div>
                          </div>
                        )}
                      </td>
                      {!isWarehouseFieldView && (
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{s.bankName || '-'}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{s.bankAccount || '-'}</div>
                        </td>
                      )}
                      {!isWarehouseFieldView && (
                        <td className="py-3 px-3 tabular-nums">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{schemeLabel}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{s.defaultCurrency}</div>
                        </td>
                      )}
                      {!isWarehouseFieldView && (
                        <td className="py-3 px-3">
                          <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                        </td>
                      )}
                      <td className="sticky-action-col py-3 px-4 text-right space-x-1 whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Detail supplier ${s.name}`}
                          onClick={() => onOpenDetailDrawer(s.id)}
                        >
                          Detail
                        </Button>
                        {!isWarehouseFieldView && vStatus === 'Verified' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onOpenPrintPreview(
                                buildSupplierRegistrationPrintDoc(s, settings),
                                () => exportSupplierRegistrationPdf(s, settings)
                              )
                            }
                            aria-label={`Cetak bukti registrasi supplier ${s.name}`}
                            className="border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Cetak Preview
                          </Button>
                        )}
                        {canApprovePartner && vStatus !== 'Verified' && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => void onVerifySupplier(s.id, 'Verified')}
                            aria-label={`Approve supplier ${s.name}`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                        )}
                        {canApprovePartner && vStatus !== 'Blacklisted' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void onVerifySupplier(s.id, 'Blacklisted')}
                            aria-label={`Blacklist supplier ${s.name}`}
                            className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canWriteSupplier && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Edit supplier ${s.name}`}
                            onClick={() => onOpenEdit(s)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canDeleteMaster && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus supplier ${s.name}`}
                            onClick={() => onRequestDelete(s)}
                            className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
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
          onPageSizeChange={onPageSizeChange}
        />
      </Card>
    </TabsContent>
  );
}
