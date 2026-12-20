import { Download, Printer, Trash2 } from 'lucide-react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  PeriodFilterChips,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import { Button, Card, CardContent, StatusLabel } from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import type { useServerPaginatedCollection } from '../../../hooks/useServerPaginatedCollection';
import type { TablePeriodPreset } from '../../../models/erpUpgrades';
import {
  buildSuratJalanPrintDoc,
  type PrintableDocumentData,
} from '../../../models/printDocumentModel';
import type {
  CompanySettings,
  Customer,
  InventoryBatch,
  Product,
  SalesOrder,
  StockMovement,
  Warehouse,
} from '../../../models/types';
import { exportSuratJalanPdf } from '../../../services/exportService';
import type { InventoryConfirmDeletePayload } from './inventoryShared';

export interface StockMovementTableProps {
  movPeriod: TablePeriodPreset;
  onMovPeriodChange: (period: TablePeriodPreset) => void;
  filteredMovements: StockMovement[];
  pagedMovements: ReturnType<typeof useServerPaginatedCollection<StockMovement>>;
  movementSelection: ReturnType<typeof useBulkSelection>;
  salesOrders: SalesOrder[];
  customers: Customer[];
  warehouses: Warehouse[];
  products?: Product[];
  batches?: InventoryBatch[];
  settings: CompanySettings;
  canDeleteBatch: boolean;
  onMovPageChange: (page: number) => void;
  onMovPageSizeChange: (size: number) => void;
  onExportSelectedMovements: () => void;
  onBulkDeleteStockMovements: (ids: string[]) => Promise<unknown>;
  onDeleteStockMovement: (id: string) => Promise<unknown>;
  onOpenPrintPreview: (doc: PrintableDocumentData, onDownloadPdf?: () => void) => void;
  onRequestDelete: (payload: InventoryConfirmDeletePayload) => void;
}

export function StockMovementTable({
  movPeriod,
  onMovPeriodChange,
  filteredMovements,
  pagedMovements,
  movementSelection,
  salesOrders,
  customers,
  warehouses,
  products = [],
  batches = [],
  settings,
  canDeleteBatch,
  onMovPageChange,
  onMovPageSizeChange,
  onExportSelectedMovements,
  onBulkDeleteStockMovements,
  onDeleteStockMovement,
  onOpenPrintPreview,
  onRequestDelete,
}: StockMovementTableProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodFilterChips value={movPeriod} onChange={onMovPeriodChange} />
        <DensityToggleButton />
      </div>

      {filteredMovements.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={movementSelection.allVisibleSelected}
              indeterminate={movementSelection.someVisibleSelected}
              onChange={movementSelection.toggleAllVisible}
              ariaLabel="Pilih semua riwayat mutasi stok"
            />
            <span>Pilih Semua ({filteredMovements.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={movementSelection.selectedCount}
        itemLabel="mutasi stok"
        onClear={movementSelection.clearSelection}
        actions={[
          {
            id: 'export-mov-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedMovements,
          },
          ...(canDeleteBatch
            ? [
                {
                  id: 'delete-mov-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${movementSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteStockMovements(Array.from(movementSelection.selectedIds));
                    movementSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile Movements Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedMovements.items.map((m) => {
          const linkedSo =
            m.type === 'GOODS_ISSUE'
              ? salesOrders.find(
                  (s) => s.id === m.referenceId || s.soNumber === m.referenceNumber
                )
              : undefined;
          return (
            <Card
              key={`m_mov_${m.id}`}
              className={movementSelection.isSelected(m.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
            >
              <CardContent className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <SelectCheckbox
                      checked={movementSelection.isSelected(m.id)}
                      onChange={() => movementSelection.toggleOne(m.id)}
                      ariaLabel={`Pilih mutasi ${m.movementNumber}`}
                    />
                    <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 truncate">
                      {m.movementNumber}
                    </div>
                  </div>
                  <StatusLabel
                    status={m.type}
                    tone={
                      m.type === 'GOODS_RECEIPT'
                        ? 'success'
                        : m.type === 'GOODS_ISSUE'
                          ? 'warning'
                          : 'info'
                    }
                  />
                </div>
                <div>
                  <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{m.productName}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{m.productSku}</div>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                  <div className="col-span-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Perubahan</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        m.quantityDelta >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-rose-400'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Stok Akhir</span>
                    <span className="font-mono font-semibold tabular-nums text-[#0B1B3A] dark:text-slate-100">
                      {m.afterQty}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Gudang</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300 truncate block">
                      {m.warehouseName}
                    </span>
                  </div>
                </div>
                {m.notes && <p className="text-[11px] text-slate-500 dark:text-slate-400">{m.notes}</p>}
                {(linkedSo || canDeleteBatch) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {linkedSo && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Cetak Preview Surat Jalan ${m.movementNumber}`}
                        onClick={() => {
                          const cust = customers.find((c) => c.id === linkedSo.customerId);
                          const wh = warehouses.find((w) => w.id === m.warehouseId);
                            onOpenPrintPreview(
                              buildSuratJalanPrintDoc(linkedSo, settings, cust, wh, m, products, batches),
                              () => exportSuratJalanPdf(linkedSo, settings, cust, wh, m, products, batches)
                            );
                        }}
                      >
                        <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                        Cetak Preview
                      </Button>
                    )}
                    {canDeleteBatch && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus riwayat stok ${m.movementNumber}`}
                        onClick={() =>
                          onRequestDelete({
                            title: 'Hapus Riwayat Pergerakan Stok?',
                            description: 'Catatan riwayat mutasi stok akan dihapus permanen.',
                            detail: `${m.movementNumber} · ${m.productName} (${m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta})`,
                            onConfirm: async () => {
                              await onDeleteStockMovement(m.id);
                            },
                          })
                        }
                        className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 ml-auto"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="md:hidden">
        <TablePaginationBar
          totalItems={pagedMovements.totalItems}
          currentPage={pagedMovements.currentPage}
          totalPages={pagedMovements.totalPages}
          pageSize={pagedMovements.pageSize}
          startIndex={pagedMovements.startIndex}
          endIndex={pagedMovements.endIndex}
          onPageChange={onMovPageChange}
          onPageSizeChange={onMovPageSizeChange}
        />
      </div>

      {/* Desktop Movements Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={movementSelection.allVisibleSelected}
                    indeterminate={movementSelection.someVisibleSelected}
                    onChange={movementSelection.toggleAllVisible}
                    ariaLabel="Pilih semua riwayat mutasi stok"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">No. Pergerakan</th>
                <th className="py-3 px-3 font-semibold">Tipe</th>
                <th className="py-3 px-3 font-semibold">Produk</th>
                <th className="py-3 px-3 font-semibold">Gudang</th>
                <th className="py-3 px-3 font-semibold text-right">Perubahan</th>
                <th className="py-3 px-3 font-semibold text-right">Stok Akhir</th>
                <th className="py-3 px-3 font-semibold">Catatan</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">
                  Aksi &amp; Dokumen
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {pagedMovements.items.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada riwayat pergerakan stok gudang.
                  </td>
                </tr>
              )}
              {pagedMovements.items.map((m) => {
                const linkedSo =
                  m.type === 'GOODS_ISSUE'
                    ? salesOrders.find(
                        (s) => s.id === m.referenceId || s.soNumber === m.referenceNumber
                      )
                    : undefined;
                return (
                  <tr
                    key={m.id}
                    className={
                      movementSelection.isSelected(m.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                    }
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <SelectCheckbox
                        checked={movementSelection.isSelected(m.id)}
                        onChange={() => movementSelection.toggleOne(m.id)}
                        ariaLabel={`Pilih mutasi ${m.movementNumber}`}
                      />
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {m.movementNumber}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusLabel
                        status={m.type}
                        tone={
                          m.type === 'GOODS_RECEIPT'
                            ? 'success'
                            : m.type === 'GOODS_ISSUE'
                              ? 'warning'
                              : 'info'
                        }
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{m.productName}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{m.productSku}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                      {m.warehouseName}
                      {m.targetWarehouseName ? ` → ${m.targetWarehouseName}` : ''}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                        m.quantityDelta >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-rose-400'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.afterQty}</td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{m.notes || '-'}</td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                      {linkedSo && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Cetak Preview Surat Jalan ${m.movementNumber}`}
                          onClick={() => {
                            const cust = customers.find((c) => c.id === linkedSo.customerId);
                            const wh = warehouses.find((w) => w.id === m.warehouseId);
                            onOpenPrintPreview(
                              buildSuratJalanPrintDoc(linkedSo, settings, cust, wh, m, products, batches),
                              () => exportSuratJalanPdf(linkedSo, settings, cust, wh, m, products, batches)
                            );
                          }}
                        >
                          <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
                          Cetak Preview
                        </Button>
                      )}
                      {canDeleteBatch && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus riwayat stok ${m.movementNumber}`}
                          onClick={() =>
                            onRequestDelete({
                              title: 'Hapus Riwayat Pergerakan Stok?',
                              description: 'Catatan riwayat mutasi stok akan dihapus permanen.',
                              detail: `${m.movementNumber} · ${m.productName} (${m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta})`,
                              onConfirm: async () => {
                                await onDeleteStockMovement(m.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {!linkedSo && !canDeleteBatch && <span className="text-slate-300">-</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedMovements.totalItems}
            currentPage={pagedMovements.currentPage}
            totalPages={pagedMovements.totalPages}
            pageSize={pagedMovements.pageSize}
            startIndex={pagedMovements.startIndex}
            endIndex={pagedMovements.endIndex}
            onPageChange={onMovPageChange}
            onPageSizeChange={onMovPageSizeChange}
          />
        </div>
      </Card>
    </div>
  );
}
