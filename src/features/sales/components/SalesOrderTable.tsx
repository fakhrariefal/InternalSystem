import {
  CheckCircle2,
  Copy,
  Download,
  Plus,
  Printer,
  RotateCcw,
  ShoppingBag,
  Trash2,
  Truck,
} from 'lucide-react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import { EmptyState } from '../../../components/ui/EmptyState';
import { Button, Card, CardContent, StatusLabel } from '../../../components/ui/primitives';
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
import type { CompanySettings, Customer, SalesOrder, Warehouse } from '../../../models/types';
import { exportSalesOrderPdf, exportSuratJalanPdf } from '../../../services/exportService';
import { getSoTone } from './salesShared';

export interface SalesOrderTableProps {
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
  const isFiltered = hasActiveFilter ?? soPeriod !== 'all';

  const handleReset = () => {
    if (onResetFilter) {
      onResetFilter();
      return;
    }
    onSoPeriodChange('all');
  };

  const salesEmptyState = (
    <EmptyState
      icon={<ShoppingBag className="h-6 w-6" />}
      title={
        isFiltered
          ? tr('Tidak Ada Sales Order pada Periode Ini', 'No Sales Orders Match This Period')
          : tr('Belum Ada Data Sales Order', 'No Sales Orders Yet')
      }
      description={
        isFiltered
          ? tr(
              'Belum ada transaksi Sales Order yang tercatat pada filter periode saat ini. Reset filter untuk menampilkan semua order.',
              'No Sales Order transactions were found for the selected period filter. Reset the filter to view all orders.'
            )
          : tr(
              'Buat Sales Order baru untuk mencatat pesanan buyer B2B, mengecek ketersediaan stok, pengiriman, dan penerbitan invoice AR.',
              'Create a new Sales Order to record B2B buyer orders, check stock availability, fulfill delivery, and issue AR invoices.'
            )
      }
      primaryAction={
        isFiltered
          ? {
              label: tr('Tampilkan Semua Periode', 'Show All Periods'),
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodFilterChips value={soPeriod} onChange={onSoPeriodChange} />
        <DensityToggleButton />
      </div>

      {filteredSos.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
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
                className={soSelection.isSelected(so.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}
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
                        <div className="font-mono font-bold text-[#0B1B3A] text-sm">
                          {so.soNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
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
                    <div className="font-semibold text-[#0B1B3A]">{so.customerName}</div>
                    <div className="text-[11px] text-slate-500">Gudang: {so.warehouseName}</div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] px-3 py-2.5">
                    <span className="text-[11px] text-slate-500">Total Order</span>
                    <span className="font-mono tabular-nums font-bold text-[#0B1B3A] text-sm">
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

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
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
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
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
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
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
                            buildSuratJalanPrintDoc(so, settings, cust, wh),
                            () => exportSuratJalanPdf(so, settings, cust, wh)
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
                        className="text-red-600 hover:text-red-700 hover:bg-red-50"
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
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={soSelection.allVisibleSelected}
                    indeterminate={soSelection.someVisibleSelected}
                    onChange={soSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Sales Order"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Nomor SO</th>
                <th className="py-3 px-3 font-semibold">Customer</th>
                <th className="py-3 px-3 font-semibold">Gudang Pengirim</th>
                <th className="py-3 px-3 font-semibold">Jatuh Tempo</th>
                <th className="py-3 px-3 font-semibold text-right">Total</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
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
                      soSelection.isSelected(so.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'
                    }
                  >
                    <td className="py-3 pl-4 pr-2">
                      <SelectCheckbox
                        checked={soSelection.isSelected(so.id)}
                        onChange={() => soSelection.toggleOne(so.id)}
                        ariaLabel={`Pilih SO ${so.soNumber}`}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{so.soNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {so.invoiceNumber
                          ? `Invoice: ${so.invoiceNumber}`
                          : `${so.items.length} item`}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800">{so.customerName}</td>
                    <td className="py-3 px-3 text-slate-600">{so.warehouseName}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600">
                      {so.dueDate || '-'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(so.totalAmount, so.currency)}
                    </td>
                    <td className="py-3 px-3">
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
                          <Copy className="h-3.5 w-3.5 text-[#1B5E99]" />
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
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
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
                            buildSuratJalanPrintDoc(so, settings, cust, wh),
                            () => exportSuratJalanPdf(so, settings, cust, wh)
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
                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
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
