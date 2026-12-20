import {
  CheckCircle2,
  Copy,
  Download,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import { EmptyState } from '../../../components/ui/EmptyState';
import {
  Button,
  Card,
  CardContent,
  Input,
  NativeSelect,
  StatusLabel,
} from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import type { useServerPaginatedCollection } from '../../../hooks/useServerPaginatedCollection';
import { useI18n } from '../../../lib/i18n';
import type { GlobalSearchEntityType, TablePeriodPreset } from '../../../models/erpUpgrades';
import { formatCurrency } from '../../../models/erpLogic';
import {
  buildSalesOrderPrintDoc,
  buildSuratJalanPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type { CompanySettings, Customer, InventoryBatch, Product, SalesOrder, Warehouse } from '../../../models/types';
import { exportSalesOrderPdf, exportSuratJalanPdf } from '../../../services/exportService';
import { getSoTone } from './salesShared';

const SO_STATUS_FILTER_OPTIONS = [
  { value: 'ALL', labelId: 'Semua Status SO', labelEn: 'All SO Statuses' },
  { value: 'Draft', labelId: 'Draft', labelEn: 'Draft' },
  { value: 'Confirmed', labelId: 'Confirmed (Terkonfirmasi)', labelEn: 'Confirmed' },
  {
    value: 'Partially Delivered',
    labelId: 'Partially Delivered (Kirim Parsial)',
    labelEn: 'Partially Delivered',
  },
  {
    value: 'Fully Delivered',
    labelId: 'Fully Delivered (Terkirim Penuh)',
    labelEn: 'Fully Delivered',
  },
  { value: 'Invoiced', labelId: 'Invoiced (Sudah Ditagih)', labelEn: 'Invoiced' },
  { value: 'Closed', labelId: 'Closed (Selesai)', labelEn: 'Closed' },
];

export interface SalesOrderTableProps {
  soSearch?: string;
  onSoSearchChange?: (value: string) => void;
  soStatusFilter?: string;
  onSoStatusFilterChange?: (status: string) => void;
  soPeriod: TablePeriodPreset;
  onSoPeriodChange: (period: TablePeriodPreset) => void;
  filteredSos: SalesOrder[];
  pagedSos: ReturnType<typeof useServerPaginatedCollection<SalesOrder>>;
  soSelection: ReturnType<typeof useBulkSelection>;
  selectedDraftSoIds: string[];
  canCreate: boolean;
  canDeliver: boolean;
  canDelete: boolean;
  hasActiveFilter?: boolean;
  customers: Customer[];
  warehouses: Warehouse[];
  products?: Product[];
  batches?: InventoryBatch[];
  settings: CompanySettings;
  onSoPageChange: (page: number) => void;
  onSoPageSizeChange: (size: number) => void;
  onExportSelectedSos: () => void;
  onBulkConfirmSalesOrders: (ids: string[]) => Promise<unknown>;
  onBulkDeleteSalesOrders: (ids: string[]) => Promise<unknown>;
  onOpenSoDetail: (so: SalesOrder, openDelivery?: boolean) => void;
  onOpenDetailDrawer: (target: { entityType: GlobalSearchEntityType; id: string }) => void;
  onCloneDraft: (kind: 'so', id: string) => void;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
  onRequestDeleteSo: (so: SalesOrder) => void;
  onCreateSo?: () => void;
  onResetFilter?: () => void;
}

export function SalesOrderTable({
  soSearch = '',
  onSoSearchChange,
  soStatusFilter = 'ALL',
  onSoStatusFilterChange,
  soPeriod,
  onSoPeriodChange,
  filteredSos,
  pagedSos,
  soSelection,
  selectedDraftSoIds,
  canCreate,
  canDeliver,
  canDelete,
  hasActiveFilter,
  customers,
  warehouses,
  products = [],
  batches = [],
  settings,
  onSoPageChange,
  onSoPageSizeChange,
  onExportSelectedSos,
  onBulkConfirmSalesOrders,
  onBulkDeleteSalesOrders,
  onOpenSoDetail,
  onOpenDetailDrawer,
  onCloneDraft,
  onOpenPrintPreview,
  onRequestDeleteSo,
  onCreateSo,
  onResetFilter,
}: SalesOrderTableProps) {
  const { tr } = useI18n();
  const isFiltered =
    hasActiveFilter ??
    (soPeriod !== 'all' || soStatusFilter !== 'ALL' || Boolean(soSearch.trim()));

  const handleReset = () => {
    if (onResetFilter) {
      onResetFilter();
      return;
    }
    onSoSearchChange?.('');
    onSoStatusFilterChange?.('ALL');
    onSoPeriodChange('all');
  };

  const salesEmptyState = (
    <EmptyState
      icon={<ShoppingBag className="h-6 w-6" />}
      title={
        isFiltered
          ? tr('Tidak Ada Sales Order yang Cocok', 'No Sales Orders Match Current Filters')
          : tr('Belum Ada Data Sales Order', 'No Sales Orders Yet')
      }
      description={
        isFiltered
          ? tr(
              'Belum ada transaksi Sales Order yang cocok dengan pencarian, status, atau filter periode saat ini. Reset filter untuk menampilkan semua order.',
              'No Sales Order transactions match your current search, status, or period filters. Reset filters to view all orders.'
            )
          : tr(
              'Buat Sales Order baru untuk mencatat pesanan buyer B2B, mengecek ketersediaan stok, pengiriman, dan penerbitan invoice AR.',
              'Create a new Sales Order to record B2B buyer orders, check stock availability, fulfill delivery, and issue AR invoices.'
            )
      }
      primaryAction={
        isFiltered
          ? {
              label: tr('Reset Filter', 'Reset Filters'),
              onClick: handleReset,
              icon: <RotateCcw className="h-3.5 w-3.5" />,
              variant: 'outline',
            }
          : canCreate && onCreateSo
            ? {
                label: tr('Buat Sales Order', 'Create Sales Order'),
                onClick: onCreateSo,
                icon: <Plus className="h-4 w-4" />,
              }
            : undefined
      }
      secondaryAction={
        isFiltered && canCreate && onCreateSo
          ? {
              label: tr('Buat Sales Order', 'Create Sales Order'),
              onClick: onCreateSo,
              icon: <Plus className="h-4 w-4" />,
              variant: 'accent',
            }
          : undefined
      }
      className="border-0 bg-transparent py-8"
    />
  );

  return (
    <>
      <div
        data-testid="sales-table-toolbar"
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          {onSoSearchChange && (
            <div className="relative w-full sm:w-60 xl:w-64">
              <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                aria-label={tr(
                  'Cari Sales Order (No. SO, customer, invoice, gudang)',
                  'Search Sales Orders (SO No., customer, invoice, warehouse)'
                )}
                placeholder={tr(
                  'Cari No. SO, customer, gudang...',
                  'Search SO No., customer, warehouse...'
                )}
                value={soSearch}
                onChange={(e) => onSoSearchChange(e.target.value)}
                className="pl-9 pr-8 h-9 min-h-[36px] md:min-h-[36px]"
              />
              {soSearch.trim() !== '' && (
                <button
                  type="button"
                  aria-label={tr('Hapus pencarian Sales Order', 'Clear Sales Order search')}
                  onClick={() => onSoSearchChange('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {onSoStatusFilterChange && (
            <div className="w-full sm:w-44 xl:w-48">
              <NativeSelect
                aria-label={tr('Filter status Sales Order', 'Filter Sales Order status')}
                value={soStatusFilter}
                onChange={(e) => onSoStatusFilterChange(e.target.value)}
                className="h-9 min-h-[36px] md:min-h-[36px] text-xs font-medium bg-[#F8FAFC] dark:bg-white/[0.03]"
              >
                {SO_STATUS_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {tr(opt.labelId, opt.labelEn)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}

          <PeriodFilterChips value={soPeriod} onChange={onSoPeriodChange} />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          <DensityToggleButton />
          {canCreate && onCreateSo && (
            <Button type="button" variant="accent" size="sm" onClick={onCreateSo}>
              <Plus className="h-4 w-4" />
              {tr('Buat Sales Order', 'Create Sales Order')}
            </Button>
          )}
        </div>
      </div>

      {filteredSos.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={soSelection.allVisibleSelected}
              indeterminate={soSelection.someVisibleSelected}
              onChange={soSelection.toggleAllVisible}
              ariaLabel="Pilih semua Sales Order"
            />
            <span>Pilih Semua ({filteredSos.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={soSelection.selectedCount}
        itemLabel="Sales Order"
        onClear={soSelection.clearSelection}
        actions={[
          {
            id: 'export-so-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedSos,
          },
          ...(canCreate && selectedDraftSoIds.length > 0
            ? [
                {
                  id: 'confirm-so-bulk',
                  label: `Konfirmasi Draft (${selectedDraftSoIds.length})`,
                  icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                  variant: 'accent' as const,
                  onClick: async () => {
                    await onBulkConfirmSalesOrders(selectedDraftSoIds);
                    soSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canDelete
            ? [
                {
                  id: 'delete-so-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${soSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteSalesOrders(Array.from(soSelection.selectedIds));
                    soSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile SO Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedSos.items.length === 0 ? (
          <Card>
            <CardContent className="p-2">{salesEmptyState}</CardContent>
          </Card>
        ) : (
          pagedSos.items.map((so) => {
            const canShipSo =
              canDeliver && ['Confirmed', 'Partially Delivered'].includes(so.status);
            return (
              <Card
                key={`m_so_${so.id}`}
                className={soSelection.isSelected(so.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
              >
                <CardContent className="p-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <SelectCheckbox
                        checked={soSelection.isSelected(so.id)}
                        onChange={() => soSelection.toggleOne(so.id)}
                        ariaLabel={`Pilih SO ${so.soNumber}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                          {so.soNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {so.invoiceNumber
                            ? `Inv: ${so.invoiceNumber}`
                            : `${so.items.length} item`}{' '}
                          · Tempo {so.dueDate || '-'}
                        </div>
                      </div>
                    </div>
                    <StatusLabel status={so.status} tone={getSoTone(so.status)} />
                  </div>

                  <div className="space-y-1">
                    <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{so.customerName}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Gudang: {so.warehouseName}</div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] px-3 py-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Total Order</span>
                    <span className="font-mono tabular-nums font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">
                      {formatCurrency(so.totalAmount, so.currency)}
                    </span>
                  </div>

                  <div className={canShipSo ? 'grid grid-cols-2 gap-2 pt-1' : 'pt-1'}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={canShipSo ? '' : 'w-full'}
                      onClick={() => onOpenSoDetail(so, false)}
                    >
                      Detail SO
                    </Button>
                    {canShipSo && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        onClick={() => onOpenSoDetail(so, true)}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        Kirim Barang
                      </Button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Alur dokumen SO ${so.soNumber}`}
                        onClick={() =>
                          onOpenDetailDrawer({ entityType: 'sales_order', id: so.id })
                        }
                      >
                        Alur
                      </Button>
                      {canCreate && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Duplikat SO ${so.soNumber}`}
                          onClick={() => onCloneDraft('so', so.id)}
                        >
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview SO ${so.soNumber}`}
                        onClick={() => {
                          const cust = customers.find((c) => c.id === so.customerId);
                          const wh = warehouses.find((w) => w.id === so.warehouseId);
                          onOpenPrintPreview(
                            buildSalesOrderPrintDoc(so, settings, cust, wh),
                            () => exportSalesOrderPdf(so, settings, cust, wh)
                          );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                        Preview SO
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview Surat Jalan ${so.soNumber}`}
                        onClick={() => {
                          const cust = customers.find((c) => c.id === so.customerId);
                          const wh = warehouses.find((w) => w.id === so.warehouseId);
                          onOpenPrintPreview(
                            buildSuratJalanPrintDoc(so, settings, cust, wh, undefined, products, batches),
                            () => exportSuratJalanPdf(so, settings, cust, wh, undefined, products, batches)
                          );
                        }}
                      >
                        <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                        SJ
                      </Button>
                    </div>
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus SO ${so.soNumber}`}
                        onClick={() => onRequestDeleteSo(so)}
                        className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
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
      </div>

      <div className="md:hidden">
        <TablePaginationBar
          totalItems={pagedSos.totalItems}
          currentPage={pagedSos.currentPage}
          totalPages={pagedSos.totalPages}
          pageSize={pagedSos.pageSize}
          startIndex={pagedSos.startIndex}
          endIndex={pagedSos.endIndex}
          onPageChange={onSoPageChange}
          onPageSizeChange={onSoPageSizeChange}
        />
      </div>

      {/* Desktop SO Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={soSelection.allVisibleSelected}
                    indeterminate={soSelection.someVisibleSelected}
                    onChange={soSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Sales Order"
                  />
                </th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Nomor SO</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Customer</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Gudang Pengirim</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Jatuh Tempo</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Total</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">Status</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {pagedSos.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-4">
                    {salesEmptyState}
                  </td>
                </tr>
              ) : (
                pagedSos.items.map((so) => (
                  <tr
                    key={so.id}
                    className={
                      soSelection.isSelected(so.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                    }
                  >
                    <td className="py-3 pl-4 pr-2">
                      <SelectCheckbox
                        checked={soSelection.isSelected(so.id)}
                        onChange={() => soSelection.toggleOne(so.id)}
                        ariaLabel={`Pilih SO ${so.soNumber}`}
                      />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap min-w-[140px]">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{so.soNumber}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {so.invoiceNumber
                          ? `Invoice: ${so.invoiceNumber}`
                          : `${so.items.length} item`}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200 min-w-[165px]">{so.customerName}</td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 min-w-[130px]">{so.warehouseName}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {so.dueDate || '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {formatCurrency(so.totalAmount, so.currency)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusLabel status={so.status} tone={getSoTone(so.status)} />
                    </td>
                    <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap sticky-action-col">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Alur dokumen SO ${so.soNumber}`}
                        onClick={() =>
                          onOpenDetailDrawer({ entityType: 'sales_order', id: so.id })
                        }
                      >
                        Alur
                      </Button>
                      {canCreate && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Duplikat SO ${so.soNumber}`}
                          onClick={() => onCloneDraft('so', so.id)}
                        >
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview SO ${so.soNumber}`}
                        onClick={() => {
                          const cust = customers.find((c) => c.id === so.customerId);
                          const wh = warehouses.find((w) => w.id === so.warehouseId);
                          onOpenPrintPreview(
                            buildSalesOrderPrintDoc(so, settings, cust, wh),
                            () => exportSalesOrderPdf(so, settings, cust, wh)
                          );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                        SO
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Preview Surat Jalan ${so.soNumber}`}
                        onClick={() => {
                          const cust = customers.find((c) => c.id === so.customerId);
                          const wh = warehouses.find((w) => w.id === so.warehouseId);
                          onOpenPrintPreview(
                            buildSuratJalanPrintDoc(so, settings, cust, wh, undefined, products, batches),
                            () => exportSuratJalanPdf(so, settings, cust, wh, undefined, products, batches)
                          );
                        }}
                      >
                        <Truck className="h-3.5 w-3.5 text-[#D9AA32]" />
                        SJ
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenSoDetail(so, false)}
                      >
                        Detail
                      </Button>
                      {canDeliver &&
                        ['Confirmed', 'Partially Delivered'].includes(so.status) && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => onOpenSoDetail(so, true)}
                          >
                            <Truck className="h-3.5 w-3.5" />
                            Kirim Barang
                          </Button>
                        )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus SO ${so.soNumber}`}
                          onClick={() => onRequestDeleteSo(so)}
                          className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedSos.totalItems}
            currentPage={pagedSos.currentPage}
            totalPages={pagedSos.totalPages}
            pageSize={pagedSos.pageSize}
            startIndex={pagedSos.startIndex}
            endIndex={pagedSos.endIndex}
            onPageChange={onSoPageChange}
            onPageSizeChange={onSoPageSizeChange}
          />
        </div>
      </Card>
    </>
  );
}
