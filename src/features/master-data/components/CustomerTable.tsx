import { Download, MapPin, Pencil, Plus, Printer, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import { TablePaginationBar } from '../../../components/ui/DataTableEnhancements';
import { Button, Card, CardContent, StatusLabel, TabsContent } from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { formatCurrency, getPartnerVerificationStatus, isBuyerTopScheme } from '../../../models/erpLogic';
import type { PrintableDocumentData } from '../../../models/printDocumentModel';
import { buildBuyerRegistrationPrintDoc, buildSuratJalanPrintDoc } from '../../../models/printDocumentModel';
import type { CompanySettings, Customer, SalesOrder, Warehouse } from '../../../models/types';
import { exportBuyerRegistrationPdf, exportSuratJalanPdf, exportTableToCsv } from '../../../services/exportService';
import {
  getVerificationTone,
  type MasterBulkSelection,
  type PaginationSummary,
} from './masterDataShared';

export interface CustomerTableProps {
  customers: Customer[];
  filteredCustomers: Customer[];
  salesOrders: SalesOrder[];
  warehouses: Warehouse[];
  settings: CompanySettings;
  canWriteBuyer: boolean;
  canApprovePartner: boolean;
  canDeleteMaster: boolean;
  isWarehouseFieldView: boolean;
  selection: MasterBulkSelection;
  pagination: PaginationSummary;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenCreate: () => void;
  onOpenEdit: (customer: Customer) => void;
  onOpenApproveLimit: (customer: Customer) => void;
  onOpenDetailDrawer: (customerId: string) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onPdfExport: () => void | Promise<void>) => void;
  onBulkDeleteCustomers: ErpController['bulkDeleteCustomers'];
  onRequestDelete: (customer: Customer) => void;
}

export function CustomerTable({
  customers,
  filteredCustomers,
  salesOrders,
  warehouses,
  settings,
  canWriteBuyer,
  canApprovePartner,
  canDeleteMaster,
  isWarehouseFieldView,
  selection,
  pagination,
  onPageChange,
  onPageSizeChange,
  onOpenCreate,
  onOpenEdit,
  onOpenApproveLimit,
  onOpenDetailDrawer,
  onOpenPrintPreview,
  onBulkDeleteCustomers,
  onRequestDelete,
}: CustomerTableProps) {
  return (
    <TabsContent value="customers" className="space-y-3">
      {isWarehouseFieldView ? (
        <>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 block">
                Alamat Pengiriman &amp; Kontak PIC Lapangan ({filteredCustomers.length})
              </span>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Akses Read-Only khusus Role Gudang / Operasional untuk pencetakan Surat Jalan.
              </p>
            </div>
            <StatusLabel status="Read-Only Surat Jalan" tone="info" />
          </div>

          <div className="rounded-xl border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA]/60 dark:bg-sky-500/12 p-3.5 text-xs text-[#0B1B3A] dark:text-slate-100 flex items-start gap-2.5">
            <MapPin className="h-4 w-4 text-[#1B5E99] dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              Hanya menampilkan <strong>Alamat Kirim</strong> dan <strong>Kontak PIC Gudang/Lapangan</strong> untuk keperluan logistik &amp; Surat Jalan. Data NPWP, NIB, Credit Limit, dan histori tagihan dibatasi.
            </div>
          </div>

          {/* Mobile Warehouse Read-Only Customer Cards */}
          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {filteredCustomers.map((c) => {
              const latestSo =
                salesOrders.find((so) => so.customerId === c.id && so.status !== 'Draft') ||
                salesOrders.find((so) => so.customerId === c.id);
              return (
                <Card key={`m_wh_cus_${c.id}`}>
                  <CardContent className="p-4 space-y-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 text-sm">{c.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{c.code}</div>
                    </div>
                    <div className="rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5 space-y-1 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block font-medium">Alamat Pengiriman:</span>
                        <span className="text-slate-800 dark:text-slate-200">{c.shippingAddress || c.address || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block font-medium">PIC Lapangan / Gudang:</span>
                        <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {c.picWarehouseName || c.contactPerson || '-'}
                        </span>{' '}
                        · {c.picWarehousePhone || c.phone || '-'}
                      </div>
                    </div>
                    {latestSo ? (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={() => {
                            const wh = warehouses.find((w) => w.id === latestSo.warehouseId);
                            onOpenPrintPreview(
                              buildSuratJalanPrintDoc(latestSo, settings, c, wh),
                              () => exportSuratJalanPdf(latestSo, settings, c, wh)
                            );
                          }}
                        >
                          <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                          Cetak Preview ({latestSo.soNumber})
                        </Button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 text-center py-1">
                        Belum ada Sales Order aktif untuk cetak Surat Jalan.
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop Warehouse Read-Only Customer Table */}
          <Card className="hidden md:block">
            <div className="max-h-[500px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Kode &amp; Buyer</th>
                    <th className="py-3 px-3 font-semibold">Alamat Pengiriman (Drop Point)</th>
                    <th className="py-3 px-3 font-semibold">PIC Lapangan / Gudang</th>
                    <th className="py-3 px-4 font-semibold text-right">Cetak Surat Jalan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada data buyer.
                      </td>
                    </tr>
                  ) : (
                    filteredCustomers.map((c) => {
                      const latestSo =
                        salesOrders.find((so) => so.customerId === c.id && so.status !== 'Draft') ||
                        salesOrders.find((so) => so.customerId === c.id);
                      return (
                        <tr key={`wh_cus_${c.id}`} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.04]">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{c.name}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{c.code}</div>
                          </td>
                          <td className="py-3 px-3 text-slate-700 dark:text-slate-300 max-w-md">
                            {c.shippingAddress || c.address || '-'}
                          </td>
                          <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                            <div className="font-medium text-[#0B1B3A] dark:text-slate-100">
                              {c.picWarehouseName || c.contactPerson || '-'}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {c.picWarehousePhone || c.phone || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {latestSo ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  const wh = warehouses.find((w) => w.id === latestSo.warehouseId);
                                  onOpenPrintPreview(
                                    buildSuratJalanPrintDoc(latestSo, settings, c, wh),
                                    () => exportSuratJalanPdf(latestSo, settings, c, wh)
                                  );
                                }}
                              >
                                <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                                Cetak Preview ({latestSo.soNumber})
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">Belum ada SO</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : (
        <>
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 block">
                Daftar Buyer / Klien B2B ({filteredCustomers.length})
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {canApprovePartner
                  ? 'Sebagai Admin (Direktur), klik Approve & Limit untuk memverifikasi buyer tempo (TOP) dan mengisi Credit Limit.'
                  : 'Pengajuan Buyer skema TOP wajib mencantumkan nomor NIB & NPWP; Credit Limit diisi & disetujui oleh role Admin (Direktur).'}
              </p>
            </div>
            {canWriteBuyer && (
              <Button type="button" size="sm" onClick={onOpenCreate} className="w-full sm:w-auto shrink-0">
                <Plus className="h-4 w-4" />
                Registrasi Buyer
              </Button>
            )}
          </div>

          <BulkActionBar
            selectedCount={selection.selectedCount}
            itemLabel="buyer"
            onClear={selection.clearSelection}
            actions={[
              {
                id: 'export-cus-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: () => {
                  const picked = filteredCustomers.filter((c) => selection.isSelected(c.id));
                  exportTableToCsv(
                    'Master_Buyer_Terpilih',
                    ['Kode', 'Nama Buyer', 'Skema Bayar', 'Limit Kredit (IDR)', 'Status', 'NPWP', 'NIB', 'Alamat Kirim'],
                    picked.map((c) => [
                      c.code,
                      c.name,
                      c.paymentScheme || `TOP ${c.paymentTermDays} Hari`,
                      c.creditLimit || 0,
                      getPartnerVerificationStatus(c),
                      c.npwp || '-',
                      c.nib || '-',
                      c.shippingAddress || c.address || '-',
                    ])
                  );
                  toast.success(`${picked.length} buyer diekspor ke CSV.`);
                },
              },
              ...(canDeleteMaster
                ? [
                    {
                      id: 'delete-cus',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: 'Konfirmasi Hapus',
                      onClick: async () => {
                        const ids = Array.from(selection.selectedIds);
                        const ok = await onBulkDeleteCustomers(ids);
                        if (ok) selection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile Customers Select All + Bounded Scroll Cards */}
          {customers.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <SelectCheckbox
                  checked={selection.allVisibleSelected}
                  indeterminate={selection.someVisibleSelected}
                  onChange={selection.toggleAllVisible}
                  ariaLabel="Pilih semua buyer"
                />
                <span>Pilih Semua ({customers.length})</span>
              </label>
              {selection.selectedCount > 0 && (
                <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
                  {selection.selectedCount} dipilih
                </span>
              )}
            </div>
          )}

          <div className="space-y-3 md:hidden">
            {customers.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada data buyer.
                </CardContent>
              </Card>
            ) : (
              customers.map((c) => {
                const vStatus = getPartnerVerificationStatus(c);
                const schemeLabel =
                  c.paymentScheme ||
                  (c.paymentTermDays >= 30
                    ? 'TOP 30 Hari'
                    : c.paymentTermDays >= 14
                      ? 'TOP 14 Hari'
                      : 'CBD');
                return (
                  <Card
                    key={`m_cus_${c.id}`}
                    className={selection.isSelected(c.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
                  >
                    <CardContent className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <SelectCheckbox
                            checked={selection.isSelected(c.id)}
                            onChange={() => selection.toggleOne(c.id)}
                            ariaLabel={`Pilih buyer ${c.name}`}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 text-sm">{c.name}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {c.code} · {c.taxStatus || 'PKP'} · {schemeLabel}
                            </div>
                          </div>
                        </div>
                        <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                      </div>
                      <div className="rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5 space-y-1 text-[11px]">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Purchasing:</span>{' '}
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {c.picPurchasingName || c.contactPerson || '-'}
                          </span>{' '}
                          ({c.picPurchasingPhone || c.phone || '-'})
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Gudang:</span>{' '}
                          {c.picWarehouseName || '-'} ({c.picWarehousePhone || '-'})
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Finance:</span>{' '}
                          {c.picFinanceName || '-'} ({c.picFinancePhone || '-'})
                        </div>
                        <div className="text-slate-600 dark:text-slate-400 pt-0.5">
                          Alamat Kirim: {c.shippingAddress || c.address || '-'}
                        </div>
                        <div className="font-mono text-slate-500 dark:text-slate-400">
                          NIB: {c.nib || '-'} · NPWP: {c.npwp || '-'}
                        </div>
                        <div className="flex justify-between pt-1">
                          <span className="text-slate-500 dark:text-slate-400">Credit Limit (Admin)</span>
                          <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(c.creditLimit, 'IDR')}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Detail customer ${c.name}`}
                          onClick={() => onOpenDetailDrawer(c.id)}
                        >
                          Detail
                        </Button>
                        {vStatus === 'Verified' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onOpenPrintPreview(
                                buildBuyerRegistrationPrintDoc(c, settings),
                                () => exportBuyerRegistrationPdf(c, settings)
                              )
                            }
                            className="border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Cetak Preview
                          </Button>
                        )}
                        {canApprovePartner && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => onOpenApproveLimit(c)}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {vStatus === 'Verified' ? 'Atur Limit' : 'Approve & Limit'}
                          </Button>
                        )}
                        {canWriteBuyer && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => onOpenEdit(c)}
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
                            onClick={() => onRequestDelete(c)}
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

          {/* Desktop Customers Table */}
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
                        ariaLabel="Pilih semua buyer"
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">Buyer &amp; Alamat</th>
                    <th className="py-3 px-3 font-semibold">3 Kontak PIC (Purch/Gudang/Fin)</th>
                    <th className="py-3 px-3 font-semibold">NPWP &amp; NIB</th>
                    <th className="py-3 px-3 font-semibold text-right">Skema &amp; Credit Limit</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {customers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada data buyer.
                      </td>
                    </tr>
                  ) : (
                    customers.map((c) => {
                      const vStatus = getPartnerVerificationStatus(c);
                      const schemeLabel =
                        c.paymentScheme ||
                        (c.paymentTermDays >= 30
                          ? 'TOP 30 Hari'
                          : c.paymentTermDays >= 14
                            ? 'TOP 14 Hari'
                            : 'CBD');
                      return (
                        <tr
                          key={c.id}
                          className={`align-top ${selection.isSelected(c.id) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'}`}
                        >
                          <td className="py-3 pl-4 pr-2">
                            <SelectCheckbox
                              checked={selection.isSelected(c.id)}
                              onChange={() => selection.toggleOne(c.id)}
                              ariaLabel={`Pilih buyer ${c.name}`}
                            />
                          </td>
                          <td className="py-3 px-3 max-w-[260px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{c.name}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {c.code} · {c.taxStatus || 'PKP'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                              <span className="font-medium text-slate-700 dark:text-slate-300">Kirim:</span>{' '}
                              {c.shippingAddress || c.address || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-400 space-y-0.5 text-[11px]">
                            <div>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">Purch:</span>{' '}
                              {c.picPurchasingName || c.contactPerson || '-'} · {c.picPurchasingPhone || c.phone || '-'}
                            </div>
                            <div>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">Gudang:</span>{' '}
                              {c.picWarehouseName || '-'} · {c.picWarehousePhone || '-'}
                            </div>
                            <div>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">Finance:</span>{' '}
                              {c.picFinanceName || '-'} · {c.picFinancePhone || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                            <div className="font-mono">NPWP: {c.npwp || '-'}</div>
                            <div className="font-mono text-slate-500 dark:text-slate-400">NIB: {c.nib || '-'}</div>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{schemeLabel}</div>
                            <div className="text-[11px] font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                              {c.creditLimit > 0
                                ? formatCurrency(c.creditLimit, 'IDR')
                                : isBuyerTopScheme(c)
                                  ? 'Menunggu Admin'
                                  : formatCurrency(0, 'IDR')}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                          </td>
                          <td className="sticky-action-col py-3 px-4 text-right space-x-1 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Detail customer ${c.name}`}
                              onClick={() => onOpenDetailDrawer(c.id)}
                            >
                              Detail
                            </Button>
                            {vStatus === 'Verified' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  onOpenPrintPreview(
                                    buildBuyerRegistrationPrintDoc(c, settings),
                                    () => exportBuyerRegistrationPdf(c, settings)
                                  )
                                }
                                aria-label={`Cetak bukti registrasi buyer ${c.name}`}
                                className="border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Cetak Preview
                              </Button>
                            )}
                            {canApprovePartner && (
                              <Button
                                type="button"
                                variant="accent"
                                size="sm"
                                onClick={() => onOpenApproveLimit(c)}
                                aria-label={`Approve dan atur credit limit ${c.name}`}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {vStatus === 'Verified' ? 'Limit' : 'Approve'}
                              </Button>
                            )}
                            {canWriteBuyer && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Edit customer ${c.name}`}
                                onClick={() => onOpenEdit(c)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canDeleteMaster && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus customer ${c.name}`}
                                onClick={() => onRequestDelete(c)}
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
        </>
      )}
    </TabsContent>
  );
}
